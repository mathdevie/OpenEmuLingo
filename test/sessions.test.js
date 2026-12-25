const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startApp, postJSON, sse } = require("./helpers");
const { Sessions, isValidCode, normalizeCode, randomCode, CODE_ALPHABET } = require("../lib/sessions");

test("pairing codes are short, unambiguous and normalized", () => {
  for (let i = 0; i < 200; i++) {
    const c = randomCode();
    assert.equal(c.length, 4);
    assert.ok(isValidCode(c), c);
    assert.ok(![..."01OIL"].some((x) => c.includes(x)));
  }
  assert.equal(normalizeCode(" k7-qm "), "K7QM");
  assert.ok(isValidCode("k7qm"));
  assert.ok(!isValidCode("K7Q"));
  assert.ok(!isValidCode("K0QM")); // 0 is not in the alphabet
  assert.ok(!CODE_ALPHABET.includes("O"));
});

test("Sessions.create reuses a remembered code and evicts idle sessions when full", () => {
  let now = 1000;
  const s = new Sessions({ maxSessions: 2, heartbeatMs: 0, now: () => now });
  const a = s.create("abcd");
  assert.equal(a.code, "ABCD");
  assert.equal(s.create("ABCD"), a);
  now += 10;
  const b = s.create();
  assert.notEqual(b.code, "ABCD");
  now += 10;
  s.create("WXYZ"); // full: the oldest idle one (ABCD) is dropped
  assert.equal(s.get("ABCD"), null);
  assert.ok(s.get("WXYZ"));
  s.close();
});

test("main <-> panel sync over SSE: state, presence and remote translate", async () => {
  const { base, close } = await startApp();
  const streams = [];
  try {
    const { json: sess } = await postJSON(base, "/api/session", {});
    assert.ok(isValidCode(sess.code));
    assert.equal(sess.panelPath, "/panel?code=" + sess.code);

    // the panel can check a code before connecting
    assert.equal((await fetch(base + "/api/session?code=" + sess.code)).status, 200);
    const bad = await fetch(base + "/api/session?code=ZZZZ");
    assert.equal(bad.status, 404);
    await bad.text();

    const main = sse(`${base}/api/events?role=main&code=${sess.code}`);
    streams.push(main);
    await main.ready;
    await main.next("presence", (p) => p.main === 1);

    // a panel that is not connected yet will get the latest state when it joins
    const state = { entries: [{ at: 1, src: "auto", dst: "English", data: { original: "你好", translation: "Hello", regions: [] } }], cur: 0, vocab: [], status: { msg: "Done" } };
    const pub = await postJSON(base, "/api/publish", { code: sess.code, state });
    assert.equal(pub.status, 200);
    assert.equal(pub.json.delivered, 0);

    const panel = sse(`${base}/api/events?role=panel&code=${sess.code.toLowerCase()}`);
    streams.push(panel);
    await panel.ready;
    const first = await panel.next("state");
    assert.equal(first.data.entries[0].data.original, "你好");
    await main.next("presence", (p) => p.panel === 1);

    // live updates reach the panel
    await postJSON(base, "/api/publish", { code: sess.code, state: { ...state, status: { msg: "Translating…" }, busy: true } });
    const live = await panel.next("state", (s) => s.busy === true);
    assert.equal(live.data.status.msg, "Translating…");

    // the panel triggers capture+translate on the main tab
    const cmd = await postJSON(base, "/api/command", { code: sess.code, action: "translate" });
    assert.equal(cmd.status, 200);
    assert.equal(cmd.json.delivered, 1);
    const got = await main.next("command");
    assert.equal(got.data.action, "translate");

    // save a word from the panel
    await postJSON(base, "/api/command", { code: sess.code, action: "saveWord", data: { term: "你好", meaning: "hello" } });
    const save = await main.next("command", (c) => c.action === "saveWord");
    assert.equal(save.data.data.term, "你好");

    // unknown actions are rejected
    assert.equal((await postJSON(base, "/api/command", { code: sess.code, action: "rm -rf" })).status, 400);

    // main leaves -> panel sees it, and commands get 409
    main.close();
    await panel.next("presence", (p) => p.main === 0);
    const offline = await postJSON(base, "/api/command", { code: sess.code, action: "translate" });
    assert.equal(offline.status, 409);
    assert.equal(offline.json.code, "main_offline");
  } finally {
    streams.forEach((s) => s.close());
    await close();
  }
});

test("SSE with an unknown code is a 404 (the panel shows the pairing form)", async () => {
  const { base, close } = await startApp();
  try {
    const s = sse(`${base}/api/events?role=panel&code=QQQQ`);
    await assert.rejects(s.ready, (e) => e.status === 404);
    assert.equal((await postJSON(base, "/api/publish", { code: "QQQQ", state: {} })).status, 404);
    const r = await fetch(`${base}/api/events?role=spy&code=QQQQ`);
    assert.equal(r.status, 404); // unknown code is checked first
    await r.text();
  } finally { await close(); }
});

test("POST /api/session keeps the code the main tab remembers (bookmarked /panel URLs survive restarts)", async () => {
  const { base, close } = await startApp();
  try {
    const r = await postJSON(base, "/api/session", { code: "k7qm" });
    assert.equal(r.json.code, "K7QM");
    const again = await postJSON(base, "/api/session", { code: "K7QM" });
    assert.equal(again.json.code, "K7QM");
    const junk = await postJSON(base, "/api/session", { code: "<script>" });
    assert.ok(isValidCode(junk.json.code));
    assert.notEqual(junk.json.code, "K7QM");
  } finally { await close(); }
});
