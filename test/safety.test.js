// Requests, pairing codes, readings, and one request for each tap.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const vm = require("node:vm");
const Chinese = require("../public/chinese.js");
const Anki = require("../public/anki.js");
const { redact } = require("../lib/gemini");
const { Attempts } = require("../lib/sessions");
const { startApp, postJSON, sse, fakeFetch } = require("./helpers");

const source = fs.readFileSync(path.join(__dirname, "../public/lingo-common.js"), "utf8");
function openPage(href, store = {}, { answer = false, fetchImpl } = {}) {
  const asked = [], seen = [];
  const sandbox = {
    location: new URL(href), URL, URLSearchParams, LingoChinese: Chinese, LingoAnki: Anki,
    localStorage: { getItem: (k) => store[k] ?? null, setItem(k, v) { store[k] = String(v); }, removeItem(k) { delete store[k]; } },
    history: { replaceState: (_, __, url) => seen.push(String(url)) },
    confirm: (text) => { asked.push(text); return answer; },
    fetch: fetchImpl,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox);
  return { Lingo: sandbox.Lingo, asked, seen, store };
}

test("H2 server address", () => {
  const page = "http://localhost:3000/";
  for (const local of ["http://localhost:4000", "http://127.0.0.1:4000", page.slice(0, -1)]) {
    const p = openPage(page + "?api=" + encodeURIComponent(local));
    assert.deepEqual([p.Lingo.API, p.asked.length], [local, 0]);
  }
  const link = page + "?api=http%3A%2F%2F192.168.1.9%3A3000";
  let p = openPage(link);
  assert.deepEqual([p.Lingo.API, p.asked.length, p.store], ["", 1, {}], "no answer or No changes nothing");
  assert.match(p.asked[0], /192\.168\.1\.9:3000/);
  assert.deepEqual(p.seen, [page], "a reload does not ask again");
  p = openPage(link, {}, { answer: true });
  assert.equal(p.Lingo.API, "http://192.168.1.9:3000");
  // The accepted address stays, without a second question.
  p = openPage(page, p.store);
  assert.deepEqual([p.Lingo.API, p.asked.length], ["http://192.168.1.9:3000", 0]);
  // An empty value goes back to normal.
  p = openPage(page + "?api=", p.store);
  assert.equal(p.Lingo.API, "");
  for (const bad of ["javascript:alert(1)", "//evil.example", "file:///x", "nonsense"]) {
    p = openPage(page + "?api=" + encodeURIComponent(bad), {}, { answer: true });
    assert.deepEqual([p.Lingo.API, p.asked.length], ["", 0]);
  }
  p = openPage(page, { "gbat-api": "https://other.example" });
  assert.deepEqual([p.Lingo.API, p.asked.length, p.store], ["", 1, {}]);
});

test("H2 remembered key", () => {
  const page = "http://localhost:3000/";
  const store = {};
  assert.ok(openPage(page, store).Lingo.rememberKey("secret"));
  assert.equal(openPage(page, store).Lingo.rememberedKey(), "secret");
  const other = openPage(page + "?api=http%3A%2F%2F192.168.1.9%3A3000", store, { answer: true });
  assert.equal(other.Lingo.API, "http://192.168.1.9:3000");
  assert.equal(other.Lingo.rememberedKey(), "");
  assert.equal(openPage(page, store).Lingo.rememberedKey(), "");
  assert.equal(openPage(page + "?api=", store).Lingo.rememberedKey(), "secret");
  // Without a server beside it, nobody knows where it belongs. The player types it again.
  assert.equal(openPage(page, { "gbat-gemini-key": "old" }).Lingo.rememberedKey(), "");
});

function raw(base, { path: p = "/api/config", method = "POST", headers = {}, body = "" } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + p, { method, headers: { "Content-Length": Buffer.byteLength(body), ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c)).on("end", () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

test("M1 only JSON from known pages reaches the server", async () => {
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: "" } });
  const json = { "Content-Type": "application/json" };
  const body = JSON.stringify({ geminiApiKey: "from-elsewhere" });
  try {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "text/plain; application/json", undefined]) {
      const r = await raw(base, { headers: type ? { "Content-Type": type } : {}, body });
      assert.equal(r.status, 415, String(type));
    }
    for (const Origin of ["https://evil.example", "null", "http://192.168.1.50.evil.example"]) {
      const r = await raw(base, { headers: { ...json, Origin }, body });
      assert.deepEqual([r.status, r.headers["access-control-allow-origin"]], [403, undefined], Origin);
      assert.equal((await raw(base, { method: "GET", headers: { Origin } })).status, 403);
    }
    // A public name that points at this computer.
    for (const Host of ["evil.example", "evil.example:3000", "192.168.1.50.nip.io"]) {
      assert.equal((await raw(base, { headers: { ...json, Host, Origin: "http://" + Host }, body })).status, 403, Host);
    }
    const config = await (await fetch(base + "/api/config")).json();
    assert.equal(config.hasGeminiKey, false, "the key did not change");
  } finally { await close(); }
});

test("M1 the LAN, Docker and Tailscale addresses still work", async () => {
  const { base, close } = await startApp({ env: { ALLOWED_ORIGINS: "https://play.example.org" } });
  try {
    for (const Host of ["localhost:3000", "192.168.1.50:3000", "172.17.0.2:3000", "[fd00::5]:3000", "openemulingo:3000", "thor.local:3000", "pc.tail1234.ts.net", "play.example.org"]) {
      for (const Origin of [undefined, "http://" + Host]) {
        const r = await raw(base, { headers: { "Content-Type": "application/json; charset=utf-8", Host, ...(Origin ? { Origin } : {}) }, body: "{}" });
        assert.equal(r.status, 200, Host + " " + Origin);
      }
    }
    // HTTPS in front of the server (Tailscale Serve): the page is https, the request arrives as http.
    const r = await raw(base, { headers: { "Content-Type": "application/json", Host: "pc.tail1234.ts.net", Origin: "https://pc.tail1234.ts.net" }, body: "{}" });
    assert.equal(r.status, 200);
  } finally { await close(); }
  const plain = await startApp();
  try {
    const r = await raw(plain.base, { headers: { "Content-Type": "application/json", Origin: "https://darkxex.github.io" }, body: "{}" });
    assert.equal(r.status, 403, "no website is allowed by default");
  } finally { await plain.close(); }
});

test("M2 ten wrong pairing codes stop the search for a minute", async () => {
  const { base, close } = await startApp();
  try {
    const { json } = await postJSON(base, "/api/session", {});
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await fetch(base + "/api/session/AAAAA" + "ABCDEFGHJKMN"[i])).status);
    assert.deepEqual(statuses, [...Array(10).fill(404), 429, 429]);
    assert.equal((await fetch(base + "/api/session/" + json.code)).status, 429, "a right guess gives nothing away now");
    assert.equal((await fetch(base + "/api/config")).status, 200, "the game itself goes on");
  } finally { await close(); }
  let now = 0;
  const a = new Attempts({ max: 2, windowMs: 100, now: () => now });
  a.fail("x"); a.fail("x");
  assert.throws(() => a.check("x"), { status: 429 });
  a.check("y");
  now = 100;
  a.check("x");
});

test("Low: a key is hidden in every form", () => {
  const key = "AQ.Ab8_mixed-Shape/of+key";
  for (const form of [key, encodeURIComponent(key), Buffer.from(key).toString("base64")]) {
    assert.ok(!redact("failed: " + form + " end", key).includes(form));
  }
  const unknown = redact("url?key=abcdef123456&x=1 Authorization: Bearer zzzzzz999 AIzaSyA-1234567890 AQ.Ab8RN6Lxxxxxxx");
  for (const part of ["abcdef123456", "zzzzzz999", "AIzaSyA", "Ab8RN6L"]) assert.ok(!unknown.includes(part), unknown);
  assert.equal(redact("The keyboard layout is unknown."), "The keyboard layout is unknown.");
});

test("Low: a network error of the provider does not show the key", async () => {
  const KEY = "odd-shaped-key-000111";
  const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: KEY }, fetchImpl: async () => { throw new Error("socket " + KEY); } });
  try {
    for (const [route, body] of [["translate", { imageBase64: "QUJD" }], ["word", { word: "a" }], ["ask", { question: "b" }], ["tts", { text: "c" }]]) {
      const r = await postJSON(base, "/api/" + route, body);
      assert.ok(r.status >= 400);
      assert.ok(!r.text.includes(KEY), route);
    }
  } finally { await close(); }
});

test("a request with a key does not follow a redirect", async () => {
  const inits = [], fetchImpl = async (_, init) => { inits.push(init); return { ok: true, json: async () => ({ candidates: [] }) }; };
  await openPage("http://localhost:3000/", {}, { fetchImpl }).Lingo.postJSON("/api/config", { geminiApiKey: "k" });
  const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: "odd-shaped-key" }, fetchImpl });
  try { for (const [route, body] of [["word", { word: "a" }], ["tts", { text: "c" }]]) await postJSON(base, "/api/" + route, body); } finally { await close(); }
  assert.ok(inits.length >= 3);
  assert.ok(inits.every((i) => i.redirect === "error"));
});

const answer = (value) => ({ json: { message: { content: JSON.stringify(value) } } });

test("M3 one spelling with two readings gives two answers, on the page and on the server", async () => {
  const f = fakeFetch(({ body }) => {
    const prompt = body.messages[0].content;
    return answer({ word: "行", reading: prompt.includes('"háng"') ? "háng" : "xíng", meaning: prompt.includes('"háng"') ? "row" : "OK" });
  });
  const { base, close } = await startApp({ fetchImpl: f });
  try {
    const { Lingo } = openPage(base + "/", {}, { fetchImpl: (url, init) => fetch(new URL(url, base), init) });
    const region = { original: "行，第一行。", translation: "OK, row one." };
    const ok = { w: "行", r: "xíng", n: "xing2", g: "OK" }, row = { w: "行", r: "háng", n: "hang2", g: "row" };
    const [a, b, again] = await Promise.all([ok, row, ok].map((w) => Lingo.lookupWord(w, region, "Chinese (Simplified)", "English")));
    assert.deepEqual([a.meaning, b.meaning, again.meaning], ["OK", "row", "OK"]);
    assert.equal(f.calls.length, 2);
    // A new page gets both from the server cache.
    const { Lingo: second } = openPage(base + "/", {}, { fetchImpl: (url, init) => fetch(new URL(url, base), init) });
    assert.equal((await second.lookupWord(row, region, "Chinese (Simplified)", "English")).meaning, "row");
    assert.equal(f.calls.length, 2);
  } finally { await close(); }
});

test("M4 cards use kana while Furigana is selected", () => {
  const word = { w: "川", r: "kawa", k: "かわ", g: "river" };
  const region = { original: "川へ", translation: "To the river", words: [word, { w: "へ", r: "e" }] };
  const entry = { src: "Japanese", dst: "English", data: {} };
  const card = (w, ja, detail) => Anki.gameCard(w, region, entry, detail, { aids: { ja } });
  assert.deepEqual([card(word, "furigana").reading, card(word, "romaji").reading], ["かわ", "kawa"]);
  assert.match(card(word, "furigana").exampleReading, /かわ/);
  assert.doesNotMatch(card(word, "furigana").exampleReading, /[a-z]/);
  assert.equal(card({ w: "へ", r: "e" }, "furigana").reading, "え");
  assert.equal(card({ w: "山", r: "yama" }, "furigana", { kana: "やま" }).reading, "やま");
  // Saved with one setting, recognised with the other.
  assert.equal(Anki.cardKey(card(word, "furigana")), Anki.cardKey(card(word, "romaji")));
});

test("M5 the colour follows the pinyin that is shown, and 不 and 一 keep one spelling", () => {
  const read = (w, r, n) => { const x = Chinese.completeReading({ w, r, n }); return [x.r, x.n]; };
  assert.deepEqual(read("好", "hǎo", "hao4"), ["hǎo", "hao3"]);
  assert.deepEqual(read("不要", "bú yào", "bu2 yao4"), ["bù yào", "bu4 yao4"]);
  assert.deepEqual(read("一个", "yí gè", "yi2 ge4"), ["yī gè", "yi1 ge4"]);
  assert.deepEqual(read("好不好", "hǎo bu hǎo", "hao3 bu5 hao3")[1], "hao3 bu5 hao3");
});

test("M6 one tap gives one model call, also from two pages at the same time", async () => {
  const f = fakeFetch(async ({ body }) => {
    await new Promise((r) => setTimeout(r, 30));
    if (body.messages[0].images) return answer({ regions: [{ kind: "dialogue", original: "Hello.", translation: "Hola." }] });
    return answer({ meaning: "m", answer: "a" });
  });
  const { base, close } = await startApp({ fetchImpl: f });
  try {
    for (const [route, body] of [["translate", { imageBase64: "QUJD" }], ["word", { word: "川" }], ["ask", { question: "Why?" }]]) {
      f.calls.length = 0;
      const both = await Promise.all([1, 2].map(() => postJSON(base, "/api/" + route, body)));
      assert.deepEqual(both.map((r) => r.status), [200, 200]);
      assert.equal(f.calls.length, 1, route);
    }
  } finally { await close(); }
});

test("M6 a command goes only to the tab in use", async () => {
  const { base, close } = await startApp({ env: { SSE_HEARTBEAT_MS: "0" } });
  const open = [];
  try {
    const { json: { code } } = await postJSON(base, "/api/session", {});
    const listen = async (role, client = "") => { const s = sse(`${base}/api/session/${code}/events?role=${role}&client=${client}`); open.push(s); await s.ready; return s; };
    const a = await listen("main", "a"), b = await listen("main", "b"), panel = await listen("panel");
    for (const [client, tab] of [["a", a], ["b", b]]) {
      await postJSON(base, "/api/publish", { code, client, state: { rom: client, vocab: [], vocabVer: client } });
      await panel.next("state", (s) => s.rom === client);
      await postJSON(base, "/api/command", { code, action: "translate" });
      await tab.next("command");
    }
    assert.equal([...a.events, ...b.events].filter((e) => e.event === "command").length, 2);
  } finally { open.forEach((s) => s.close()); await close(); }
});

test("Low: only the changed word travels to the panel", async () => {
  const card = (term) => ({ term, meaning: term + "!", reading: "" });
  const before = Array.from({ length: 50 }, (_, i) => card("w" + i));
  const after = [card("new"), ...before.slice(0, 10), ...before.slice(11)];
  const delta = Anki.vocabDelta(before, after);
  assert.deepEqual([delta.set.map((c) => c.term), delta.del.length], [["new"], 1]);
  assert.deepEqual(Anki.applyVocabDelta(before, delta), after);
  assert.equal(Anki.vocabDelta(after, before), null, "an undo in the middle of the list needs the full list");

  const { base, close } = await startApp({ env: { SSE_HEARTBEAT_MS: "0" } });
  let panel;
  try {
    const { json: { code } } = await postJSON(base, "/api/session", {});
    const publish = async (state) => (await postJSON(base, "/api/publish", { code, client: "a", state })).json;
    assert.equal((await publish({ vocabVer: "2", vocabDelta: { base: "1", ...delta } })).needVocab, true);
    await publish({ vocab: before, vocabVer: "1" });
    panel = sse(`${base}/api/session/${code}/events?role=panel`);
    await panel.ready;
    await panel.next("state");
    await publish({ vocabVer: "2", vocabDelta: { base: "1", ...delta } });
    const { data } = await panel.next("state", (s) => s.vocabVer === "2");
    assert.equal(data.vocab, undefined);
    assert.equal(data.vocabDelta.set.length, 1);
    const snapshot = await (await fetch(`${base}/api/session/${code}`)).json();
    assert.deepEqual((snapshot.state || snapshot).vocab.map((c) => c.term), after.map((c) => c.term));
    assert.equal((await publish({ vocabVer: "9", vocabDelta: { base: "7", set: [], del: [] } })).needVocab, true);
  } finally { panel?.close(); await close(); }
});

test("Low: ℃ and A / B stay, Japanese spellings share one card", async () => {
  assert.equal(Chinese.stripSymbols("25℃ ▼"), "25℃");
  const f = fakeFetch(() => answer({ regions: [{ kind: "choice", original: "A / B", translation: "A / B" }, { kind: "dialogue", original: "25℃", translation: "25℃" }] }));
  const { base, close } = await startApp({ fetchImpl: f });
  try {
    const { json } = await postJSON(base, "/api/translate", { imageBase64: "QUJD" });
    assert.deepEqual(json.regions.map((r) => r.original), ["A / B", "25℃"]);
  } finally { await close(); }
  const { Lingo } = openPage("http://localhost:3000/");
  for (const [w, r] of [["まちへ", "machi e"], ["いえへ", "ie e"]]) {
    assert.equal(Lingo.readingFor({ w, r: r.replace(" e", "he") }, { ja: "romaji" }).replace(/\s/g, ""), r.replace(/\s/g, ""));
  }
  for (const [term, kana, romaji] of [["大きい", "おおきい", "ōkii"], ["新聞", "しんぶん", "shimbun"], ["新聞", "しんぶん", "shinbun"], ["まちへ", "まちへ", "machie"]]) {
    assert.equal(Anki.cardKey({ term, reading: kana }), Anki.cardKey({ term, reading: romaji }), term);
  }
});
