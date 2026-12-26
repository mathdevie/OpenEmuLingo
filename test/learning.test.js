const { test } = require("node:test");
const assert = require("node:assert/strict");
const Learning = require("../public/learning");
const Anki = require("../public/anki");
const { startApp, postJSON, fakeFetch } = require("./helpers");

function page(at, original, translation, reading, continued = false) {
  const words = [{ w: original.slice(0, -1), r: reading }];
  return { at, src: "auto", dst: "English", romId: "test", data: {
    detectedLanguage: "Chinese (Simplified)", original, translation, continuesPrevious: continued,
    regions: [{ original, translation, kind: "dialogue", words }],
  } };
}

test("context contains the last three original dialogue lines only, bounded by code points", () => {
  const session = new Learning.Conversation();
  for (let i = 0; i < 5; i++) {
    const e = page(i, "Line " + i, "translation", "reading");
    e.data.regions.push({ kind: "choice", original: "Ignore menus" });
    session.remember(e, session.snapshot());
  }
  assert.deepEqual(session.snapshot().lines, ["Line 2", "Line 3", "Line 4"]);
  assert.deepEqual(new Learning.Conversation().snapshot().lines, []);
  assert.deepEqual(Learning.limitLines([1, {}, "𠮷".repeat(150)]), ["𠮷".repeat(96)]);
  assert.equal(Learning.contextPrompt([]), "");
  assert.equal(Learning.limitLines(["  a\nb\t "])[0], "a b");
});

test("context is part of the cache key and echoed history never becomes extra regions", async () => {
  const mock = fakeFetch(() => ({ json: { message: { content: JSON.stringify({
    continuesPrevious: true, regions: [
      { kind: "dialogue", original: "Earlier", translation: "Antes" },
      { kind: "dialogue", original: "Now", translation: "Ahora" },
    ],
  }) } } }));
  const { base, close } = await startApp({ fetchImpl: mock });
  try {
    const request = async (context) => (await postJSON(base, "/api/translate", { imageBase64: "YWJj", context })).json;
    const plain = await request([]);
    assert.equal(plain.regions.length, 2);
    assert.equal(plain.continuesPrevious, undefined);
    for (let i = 0; i < 2; i++) {
      const current = await request(["discard", "one", "two", "Earlier"]);
      assert.equal(current.original, "Now");
      assert.equal(current.translation, "Ahora");
      assert.equal(current.continuesPrevious, true);
    }
    assert.equal(mock.calls.length, 2);
    const prompt = mock.calls[1].body.messages[0].content;
    assert.equal(prompt, mock.calls[0].body.messages[0].content + Learning.contextPrompt(["one", "two", "Earlier"]));
    assert.match(prompt, /ONLY text visible now/);
    assert.doesNotMatch(prompt, /discard/);
  } finally { await close(); }
});

test("confirmed split sentence retains both history pages and saves the complete sentence with a word", () => {
  const a = page(1, "下雨，", "If it rains,", "xià yǔ");
  const b = page(2, "回家。", "go home.", "huí jiā", true);
  const c = new Learning.Conversation();
  c.remember(a, c.snapshot());
  c.remember(b, c.snapshot());
  assert.deepEqual(c.snapshot().lines, ["下雨，", "回家。"]);
  assert.deepEqual(c.pages.map((p) => p.data.original), ["下雨，", "回家。"]);
  const item = Anki.gameCard(b.data.regions[0].words[0], b.data.joined, b);
  assert.equal(item.example, "下雨，回家。");
  assert.equal(item.audioText, item.example);
  assert.equal(item.exampleReading, "xià yǔ huí jiā");
  assert.equal(item.exampleTr, "If it rains, go home.");
});

test("uncertain, cross-speaker, mixed UI, completed and unrelated pages stay separate", () => {
  for (const change of [
    (a, b) => { b.data.continuesPrevious = false; },
    (a, b) => { b.romId = "other"; },
    (a, b) => { b.dst = "French"; },
    (a, b) => { b.data.detectedLanguage = "Japanese"; },
    (a, b) => { b.data.regions.unshift({ kind: "speaker", original: "Other" }); },
    (a) => { a.data.regions.push({ kind: "choice", original: "Yes" }); },
    (a) => { a.data.regions[0].original = "下雨。"; },
    (a) => { a.data.regions[0].translation = "It rains."; },
  ]) {
    const a = page(1, "下雨，", "If it rains,", "xià yǔ");
    const b = page(2, "回家。", "go home.", "huí jiā", true);
    change(a, b);
    const c = new Learning.Conversation();
    c.remember(a, c.snapshot());
    c.remember(b, c.snapshot());
    assert.equal(b.data.joined, undefined);
  }
});

test("dictionary proposal stays design-only and addresses both source licences and resource limits", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const docs = path.join(__dirname, "../docs");
  const note = fs.readFileSync(path.join(docs, "dictionary-check.md"), "utf8");
  for (const required of ["CC-CEDICT", "JMdict", "EDRDG", "CC BY-SA 4.0", "MB", "MiB", "ms", "Check reading"]) {
    assert.ok(note.includes(required), required);
  }
  assert.deepEqual(fs.readdirSync(docs).filter((f) => /^(cedict|jmdict)|\.sqlite$/i.test(f)), []);
});

test("H1 suppresses only separate dialogue echoes, keeping repeats, longer lines and choices", () => {
  const { normalize } = require("../server");
  const read = (...lines) => normalize(JSON.stringify({ regions: lines.map((x) =>
    typeof x === "string" ? { kind: "dialogue", original: x } : x) }),
  { context: ["はい", "Go", "また、"] }).regions.map((r) => r.original);
  const choice = { kind: "choice", original: "はい" };
  assert.deepEqual(read("はい"), ["はい"]);
  assert.deepEqual(read("Go", "はい"), ["Go", "はい"]);
  assert.deepEqual(read("Go outside", "また、あした。"), ["Go outside", "また、あした。"]);
  assert.deepEqual(read("はい", choice), ["はい", "はい"]);
  assert.deepEqual(read("はい", "Next", choice), ["Next", "はい"]);
  assert.deepEqual(read("はい", "▼"), ["はい"]);
});
