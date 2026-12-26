// Docker setup. No Docker engine is needed: the files named by COPY run in a child process with the image's settings.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { startApp, postJSON } = require("./helpers");
const { tempDir, buildChinese } = require("./dictionary-fixtures");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const rows = (f) => read(f).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const dockerfile = rows("Dockerfile");
const all = (word) => dockerfile.filter((l) => l.startsWith(word + " ")).map((l) => l.slice(word.length + 1));
const copied = all("COPY").flatMap((l) => l.split(/\s+/).slice(0, -1)).map((f) => f.replace(/^\.\//, ""));
const imageEnv = Object.fromEntries(all("ENV").flatMap((l) => l.split(/\s+/)).map((p) => p.split("=")));
const KEY = "fake-key-for-docker-test";

test("image runs as a non-root user, has a health check and installs nothing from npm", () => {
  assert.deepEqual(all("USER"), ["node"]);
  assert.ok(dockerfile.indexOf("USER node") < dockerfile.findIndex((l) => l.startsWith("CMD ")));
  assert.match(all("HEALTHCHECK").join(), /127\.0\.0\.1:3000\/api\/health/);
  assert.doesNotMatch(dockerfile.join("\n"), /\b(npm|npx|yarn|pnpm)\b/);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test("compose restarts the server, keeps the voice cache and mounts the dictionaries read-only", () => {
  const yaml = read("compose.yaml");
  assert.match(yaml, /^ {4}restart: unless-stopped$/m);
  assert.match(yaml, /^ {4}env_file: \.env$/m);
  assert.deepEqual(yaml.match(/^ {6}- [\w./]+:\/.*$/gm), ["      - data:/data", "      - ./.cache/dictionaries:/dictionaries:ro"]);
  assert.match(yaml, /^ {6}DICTIONARY_DIR: \/dictionaries$/m);
  assert.ok(imageEnv.TTS_CACHE_DIR.startsWith("/data/"));
});

test("the key stays out of git, the build context and the image files", () => {
  const ignored = (f) => spawnSync("git", ["check-ignore", "-q", "--no-index", f], { cwd: ROOT }).status === 0;
  assert.ok(ignored(".env"));
  assert.ok(ignored(".env.local"));
  assert.ok(!ignored(".env.example"));
  assert.deepEqual(rows(".env.example"), ["GEMINI_API_KEY="]);

  const rules = rows(".dockerignore");
  assert.equal(rules[0], "*");
  assert.deepEqual(rules.filter((r) => r.startsWith("!")).map((r) => r.slice(1)).sort(), [...copied].sort());
  const lastAllow = rules.findLastIndex((r) => r.startsWith("!"));
  for (const r of ["**/.env*", "**/*.pem", "**/*.gba", "**/*.sav"]) assert.ok(rules.indexOf(r) > lastAllow, r);
  for (const f of ["Dockerfile", "compose.yaml"]) assert.doesNotMatch(read(f), /API_KEY/);
});

test("in Docker the server reports no container address, so the page uses its own", async () => {
  const { base, close } = await startApp({ env: { IN_DOCKER: "1" } });
  try {
    const info = await (await fetch(base + "/api/network-info")).json();
    assert.equal(info.url, "");
    assert.deepEqual(info.urls, []);
    assert.deepEqual(info.addresses, []);
  } finally { await close(); }
});

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// One "container": a fresh copy of the image files, plus a data directory that outlives it.
async function runImage(tmp, name, data, dictionaries) {
  const app = path.join(tmp, name);
  for (const f of copied) fs.cpSync(path.join(ROOT, f), path.join(app, f), { recursive: true });
  const port = await freePort();
  const child = spawn(process.execPath, ["-r", path.join(tmp, "mock.js"), "server.js"], {
    cwd: app,
    env: { ...imageEnv, TTS_CACHE_DIR: path.join(data, "tts"), DICTIONARY_DIR: dictionaries, HOST: "127.0.0.1", PORT: String(port), GEMINI_API_KEY: KEY },
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const base = "http://127.0.0.1:" + port;
  const healthPath = new URL(/http:[^"\s]+/.exec(all("HEALTHCHECK").join())[0]).pathname;
  for (let i = 0; ; i++) {
    try { if ((await fetch(base + healthPath)).ok) break; } catch {}
    if (i > 100 || child.exitCode !== null) { child.kill(); throw new Error("server did not start: " + log); }
    await new Promise((r) => setTimeout(r, 50));
  }
  return { base, child, log: () => log, stop: () => new Promise((r) => { child.once("exit", r); child.kill("SIGTERM"); }) };
}

test("image files alone serve the app, keep voice audio across an update and never log the key", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oel-docker-"));
  const data = path.join(tmp, "data");
  // Mock Gemini: voice requests work, all others fail.
  fs.writeFileSync(path.join(tmp, "mock.js"), `globalThis.fetch = async (url, init) => {
    if (init.headers["x-goog-api-key"] !== ${JSON.stringify(KEY)}) throw new Error("no key");
    if (!url.includes("-tts:")) return new Response(JSON.stringify({ error: { message: "mock failure" } }), { status: 500 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: "AAAAAA==" } }] } }] }));
  };`);
  const running = [];
  try {
    const one = await runImage(tmp, "v1", data, path.join(tmp, "no-such-folder"));
    running.push(one);
    for (const p of ["/", "/panel", "/app.js", "/resources/bios.bin"]) assert.equal((await fetch(one.base + p)).status, 200, p);
    const editions = async (s) => (await fetch(s.base + "/api/dictionaries")).json();
    assert.deepEqual(await editions(one), {}, "starts without dictionaries");
    const cfg = await (await fetch(one.base + "/api/config")).text();
    assert.match(cfg, /"provider":"gemini"/);
    assert.match(cfg, /"keySource":"env"/);
    assert.ok(!cfg.includes(KEY));
    const failed = await postJSON(one.base, "/api/translate", { imageBase64: "AAAA" });
    assert.equal(failed.status, 502);
    assert.ok(!failed.text.includes(KEY));
    const speak = (s) => fetch(s.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Hello" }) });
    assert.equal((await speak(one)).headers.get("x-tts-cache"), "miss");
    await one.stop();

    // The mount is read-only: the server must not write there.
    const mounted = tempDir();
    buildChinese(mounted);
    fs.chmodSync(mounted, 0o555);
    const two = await runImage(tmp, "v2", data, mounted);
    running.push(two);
    assert.equal((await speak(two)).headers.get("x-tts-cache"), "hit");
    assert.deepEqual(Object.keys(await editions(two)), ["zh"]);
    assert.equal((await postJSON(two.base, "/api/word", { word: "天气", sourceLanguage: "Chinese (Simplified)" })).status, 502);
    await two.stop();
    fs.chmodSync(mounted, 0o755);
    fs.rmSync(mounted, { recursive: true });
    assert.match(one.log(), /mock failure/);
    for (const s of running) assert.ok(!s.log().includes(KEY));
  } finally {
    for (const s of running) s.child.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
