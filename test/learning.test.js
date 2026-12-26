const { test } = require("node:test");
const assert = require("node:assert/strict");
const Learning = require("../public/learning");
const Anki = require("../public/anki");
const { startApp, postJSON, fakeFetch } = require("./helpers");

function page(at, original, translation, reading, continued = false) {
  const words = [{ w: original.slice(0, -1), r: reading }];
  return { at, src: "auto", dst: "English", romId: "test", data: {
    detectedLanguage: "Chinese (Simplified)", original, translation, continuesPrevious: continued,
    joinedTranslation: continued ? "Go home if it rains." : "",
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
  assert.equal(item.exampleTr, "Go home if it rains.");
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

test("M4 joins all three confirmed pages using one model translation and refuses a truncated chain", () => {
  const c = new Learning.Conversation();
  const a = page(1, "下雨，", "If it rains,", "a");
  const b = page(2, "天冷，", "and it's cold,", "b", true);
  const end = page(3, "回家。", "go home.", "c", true);
  end.data.joinedTranslation = "Go home in cold, rainy weather.";
  for (const e of [a, b, end]) c.remember(e, c.snapshot());
  assert.equal(b.data.joined, undefined);
  assert.equal(end.data.joined.original, "下雨，天冷，回家。");
  assert.equal(end.data.joined.translation, end.data.joinedTranslation);
  assert.equal(end.data.joined.words.length, 3);
  assert.equal(Learning.joinPages(b.data, end.data), null);
  const more = page(4, "风大，", "and windy,", "d", true);
  assert.equal(Learning.joinPages(more.data, end.data, [a.data, b.data]), null);
});

test("M4 rejects ambiguous kana endings and missing whole-sentence translations", () => {
  for (const [a, b] of [["こんにちは", "げんき ですか？"], ["おとうと", "どこに いるの？"]]) {
    assert.equal(Learning.joinPages(page(1, a, "A").data, page(2, b, "B", "", true).data), null);
  }
  const end = page(2, "回家。", "go home.", "b", true);
  delete end.data.joinedTranslation;
  assert.equal(Learning.joinPages(page(1, "下雨，", "If it rains,").data, end.data), null);
});

test("M4 a second sentence stays on its page and out of the joined example and words", () => {
  const first = page(1, "下雨，", "If it rains,", "a");
  const last = page(2, "回家。再见！", "go home. Bye!", "b", true);
  last.data.regions[0].words = [{ w: "回家" }, { w: "再见" }];
  const joined = Learning.joinPages(first.data, last.data);
  assert.equal(joined.original, "下雨，回家。");
  assert.deepEqual(joined.words.map((w) => w.w), ["下雨", "回家"]);
  assert.ok(joined.partial);
  assert.equal(last.data.original, "回家。再见！");
  const { normalize } = require("../server");
  assert.match(Learning.contextPrompt(["下雨，"]), /joinedTranslation/);
  const answer = JSON.stringify(last.data);
  assert.equal(normalize(answer, { context: ["下雨，"] }).joinedTranslation, "Go home if it rains.");
  assert.equal(normalize(answer).joinedTranslation, undefined);
});

test("joined words and vocabulary refer to their own page on the main screen and panel", () => {
  const c = new Learning.Conversation();
  const a = page(1, "下雨，", "If it rains,", "a");
  const b = page(2, "回家。", "go home.", "b", true);
  a.thumb = "first";
  b.thumb = "second";
  a.data.regions[0].vocab = [{ term: "雨" }];
  for (const e of [a, b]) c.remember(e, c.snapshot());
  const r = b.data.joined;
  for (const word of [r.words[0], r.vocab[0]]) {
    assert.equal(Anki.gameCard(word, r, b, {}, [a, b]).screenshot, "first");
    const remote = Anki.gameCard(word, r, b);
    assert.equal(remote.entryAt, a.at);
    assert.equal(remote.screenshot, "");
    assert.equal(remote.example, "下雨，回家。");
  }
  assert.equal(Anki.gameCard(r.words[1], r, b).screenshot, "second");
});

test("checking older pages restores a confirmed join and invalidates a corrected source", () => {
  const c = new Learning.Conversation();
  const a = page(1, "下雨，", "If it rains,", "a");
  const b = page(2, "回家。", "go home.", "b", true);
  const history = [a, b, ...[3, 4, 5].map((n) => page(n, String(n), "test"))];
  for (const e of history) c.remember(e, c.snapshot());
  const check = (e) => c.remember(e, c.snapshots.get(e), e, history);
  delete b.data.joined;
  b.data.joinedTranslation = "Return home if it rains.";
  check(b);
  assert.equal(b.data.joined.translation, b.data.joinedTranslation);
  a.data = page(1, "下雪，", "If it snows,", "x").data;
  check(a);
  assert.equal(b.data.joined, undefined);
  assert.equal(b.data.joinedTranslation, undefined);
  assert.deepEqual(c.snapshots.get(b).lines, ["下雪，"]);
  b.data.joinedTranslation = "Return home if it snows.";
  check(b);
  assert.equal(b.data.joined.original, "下雪，回家。");
  assert.deepEqual(c.snapshot().lines, ["3", "4", "5"]);
});

test("speaker names share the original line budget and survive prompt normalization", async () => {
  const c = new Learning.Conversation();
  const a = page(1, "雨".repeat(120), "translation", "reading");
  a.data.regions.unshift({ kind: "speaker", original: "空", translation: "Sky" });
  c.remember(a, c.snapshot());
  const context = c.snapshot().lines;
  assert.deepEqual(context, [{ speaker: "空", text: "雨".repeat(95) }]);
  const mock = fakeFetch(() => ({ json: { message: { content: JSON.stringify({ regions: [
    { kind: "dialogue", original: "雨".repeat(95) }, { kind: "dialogue", original: "New" },
  ] }) } } }));
  const { base, close } = await startApp({ fetchImpl: mock });
  try {
    const { json } = await postJSON(base, "/api/translate", { imageBase64: "YWJj", context });
    assert.equal(json.original, "New");
    assert.ok(mock.calls[0].body.messages[0].content.endsWith(Learning.contextPrompt(context)));
  } finally { await close(); }
});

test("C5 N2 checked translations gain missing word help only from matching text", () => {
  const checked = page(1, "雨", "the rain", "").data;
  const other = page(2, "雨", "rain", "a").data;
  const r = checked.regions[0];
  const word = { w: "雨", r: "yǔ" };
  delete r.words;
  Object.assign(other.regions[0], { words: [word], vocab: [{ term: "雨" }], tw: [{ w: "rain" }] });
  const result = Learning.withWordHelp(checked, other);
  assert.equal(result.translation, "the rain");
  assert.equal(result.regions[0].translation, "the rain");
  assert.deepEqual(result.regions[0].words, [word]);
  assert.deepEqual(result.regions[0].vocab, [{ term: "雨" }]);
  assert.equal(result.regions[0].tw, undefined);
  assert.equal(r.words, undefined);
  const richer = { ...r, words: [{ ...word, g: "rain" }] };
  assert.deepEqual(Learning.withWordHelp({ regions: [richer] }, other).regions[0].words, richer.words);
  other.regions[0].original = "雪";
  assert.equal(Learning.withWordHelp(checked, other).regions[0].words, undefined);
});

test("N2 deleting unrelated history preserves the prompt for a join, deleting a source breaks it", () => {
  const c = new Learning.Conversation();
  const old = page(1, "晴天。", "Clear.", "a");
  const first = page(2, "下雨，", "If it rains,", "b");
  const end = page(3, "回家。", "go home.", "c", true);
  const history = [old, first, end, page(4, "四。", "Four."), page(5, "五。", "Five.")];
  for (const entry of history) c.remember(entry, c.snapshot());
  c.forget(old, history);
  assert.deepEqual(c.snapshots.get(end).lines, ["下雨，"]);
  end.data = page(3, "回家。", "go home.", "c", true).data;
  c.remember(end, c.snapshots.get(end), end, history);
  assert.equal(end.data.joined.original, "下雨，回家。");
  c.forget(first, history);
  assert.equal(end.data.joined, undefined);
  assert.deepEqual(c.snapshots.get(end).lines, []);
  assert.deepEqual(c.snapshots.get(history[3]).lines, ["回家。"]);
});
