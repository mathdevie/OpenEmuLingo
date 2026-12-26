// Original test sentences and a hand-written excerpt in CC-CEDICT format. No game text.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parseCedict, ChineseDictionary } = require("../lib/dictionary/chinese");
const { IndexFile } = require("../lib/dictionary/index-file");
const { FILES } = require("../lib/dictionary");
const { startApp, postJSON, fakeFetch } = require("./helpers");
const { CEDICT, tempDir, buildChinese: build } = require("./dictionary-fixtures");
const Anki = require("../public/anki.js");
const Backup = require("../public/backup.js");


function dictionary(t) {
  return new ChineseDictionary(new IndexFile(fs.readFileSync(build(tempDir(t)))));
}

test("index finds the first, last and every other key, and nothing else", (t) => {
  const file = build(tempDir(t));
  const index = new IndexFile(fs.readFileSync(file));
  for (const [key, payload] of parseCedict(CEDICT)) assert.equal(index.get(key), payload);
  for (const key of ["", "箱子箱", "一一", "鿿", "a", "#"]) assert.equal(index.get(key), null);
  assert.equal(index.meta.edition, "2026-01-01");
  assert.throws(() => new IndexFile(Buffer.from("# format: 2\n一\tyi1\n")));
  assert.throws(() => new IndexFile(Buffer.from("# format: 1\n一\tyi")), "a truncated file is refused");
});

test("correct readings, spoken tone changes and spelling variants raise no flag", (t) => {
  const d = dictionary(t);
  for (const [w, r, next] of [
    ["箱子", "xiāng zi"], ["箱子", "Xiāngzi"], ["你好", "nǐ hǎo"], ["你好", "ní hǎo"],
    ["不", "bù", "yào"], ["不", "bú", "yào"], ["不要", "bú yào"], ["不好", "bù hǎo"],
    ["一个", "yí gè"], ["一个", "yī gè"], ["一个", "yí ge"], ["一", "yì", "zhāng"], ["看一看", "kàn yi kàn"], ["好不好", "hǎo bu hǎo"],
    ["看看", "kàn kan"], ["西安", "Xī'ān"], ["方案", "fāngàn"], ["绿色", "lǜsè"], ["绿色", "lǜ sè"],
    ["花儿", "huār"], ["花儿", "huā r"], ["女儿", "nǚ ér"], ["走下去", "zǒu xià qu"], ["走下去", "zǒu xià qù"], ["起来", "qǐ lái"],
    ["行", "háng"], ["重", "chóng"], ["箱子票", "xiāng zi piào"], ["箱子票", "xiāng zǐ piào"], ["雨傘", "yǔ sǎn"], ["雨伞", "yú sǎn"],
  ]) assert.equal(d.disagreement({ w, r }, { next }), null, `${w} ${r}`);
  assert.equal(d.disagreement({ w: "绿", r: "lǜ", n: "lu4" }), null, "numbered pinyin without the dots");
});

test("wrong tones and wrong syllables show the closest listed reading", (t) => {
  const d = dictionary(t);
  for (const [w, r, expected, next] of [
    ["箱子", "xiāng zǐ", "xiāng zi"], ["雨伞", "yǔ sàn", "yǔ sǎn"], ["嘴", "a", "zuǐ"], ["天气", "tiān qī", "tiān qì"],
    ["不好", "bú hǎo", "bù hǎo"], ["一", "yì", "yī", "gè"], ["重量", "chóng liàng", "zhòng liàng"],
    ["箱子票", "xiàng zǐ piào", "xiāng zi piào"], ["你好", "nǐ", "nǐ hǎo"], ["绿", "lù", "lǜ"],
  ]) assert.deepEqual(d.disagreement({ w, r }, { next }), { readings: [expected] }, `${w} ${r}`);
  assert.deepEqual(d.disagreement({ w: "重", r: "zhōng" }).readings, ["zhòng", "chóng"], "one character can have two readings");
  assert.deepEqual(d.disagreement({ w: "天气", r: "tiān qì", n: "tian1 qi1" }), { readings: ["tian1 qi4"], field: "n" }, "Zhuyin and tone colours use the numbers");
});

test("unknown text, missing readings and mixed scripts stay silent", (t) => {
  const d = dictionary(t);
  for (const word of [{ w: "鿿", r: "a" }, { w: "箱子" }, { w: "箱子", r: "" }, { w: "AI", r: "AI" }, { w: "3个", r: "sān gè" }, { w: "行".repeat(40), r: "x" }]) {
    assert.equal(d.disagreement(word), null);
  }
});

test("a Taiwan pronunciation is accepted unless the text is Simplified", (t) => {
  const d = dictionary(t);
  assert.equal(d.disagreement({ w: "研究", r: "yán jiù" }, { taiwan: true }), null);
  assert.deepEqual(d.disagreement({ w: "研究", r: "yán jiù" }), { readings: ["yán jiū"] });
});

test("local pinyin is supplied only when the dictionary can decide", (t) => {
  const d = dictionary(t);
  assert.deepEqual(d.words("天气 3 箱子！").map((w) => [w.w, w.r, w.n, w.local]), [["天气", "tiān qì", "tian1 qi4", true], ["箱子", "xiāng zi", "xiang1 zi5", true]]);
  assert.deepEqual(d.words("重 得").map((w) => [w.w, w.r, w.n]), [["重", "", undefined], ["得", "", undefined]]);
  assert.deepEqual(d.words("成为了").map((w) => [w.w, w.r]), [["成为", ""], ["了", ""]], "成为 and 为了 overlap");
});

const reply = (value) => fakeFetch(() => ({ json: { message: { content: JSON.stringify(value) } } }));
const screen = {
  detectedLanguage: "Chinese (Simplified)",
  regions: [
    { kind: "dialogue", original: "箱子不要！", translation: "No box!", words: [{ w: "箱子", r: "xiāng zǐ", n: "xiang1 zi3" }, { w: "不要", r: "bú yào" }],
      vocab: [{ term: "箱子", meaning: "box", reading: "xiāng zǐ" }] },
    { kind: "other", original: "天气 0", translation: "Weather 0" },
  ],
};
const ask = { imageBase64: "AAAA", sourceLanguage: "Chinese (Simplified)", targetLanguage: "English", learn: true };

test("translate adds the dictionary reading and never edits the model's", async (t) => {
  const dir = tempDir(t);
  const { app, base, close } = await startApp({ env: { DICTIONARY_DIR: dir }, fetchImpl: reply(screen) });
  t.after(close);
  const before = (await postJSON(base, "/api/translate", ask)).json;
  assert.doesNotMatch(JSON.stringify(before), /"dict"|"local"/, "without an index the reply is unchanged");
  assert.equal(before.regions[1].words, undefined);
  assert.deepEqual(await (await fetch(base + "/api/dictionaries")).json(), {});

  build(dir); // no restart, and the cached model reply is reused
  const after = (await postJSON(base, "/api/translate", ask)).json;
  const [box, no] = after.regions[0].words;
  assert.deepEqual([box.r, box.n, box.dict], ["xiāng zǐ", "xiang1 zi3", { readings: ["xiāng zi"] }]);
  assert.equal(no.dict, undefined);
  assert.deepEqual(after.regions[0].vocab[0].dict, { readings: ["xiāng zi"] });
  assert.equal(after.regions[1].words[0].r, "tiān qì");
  const plain = structuredClone(after);
  delete plain.regions[0].words[0].dict;
  delete plain.regions[0].vocab[0].dict;
  delete plain.regions[1].words;
  assert.deepEqual(plain, before);
  assert.deepEqual(await (await fetch(base + "/api/dictionaries")).json(), { zh: "2026-01-01" });
  const quick = (await postJSON(base, "/api/translate", { ...ask, learn: false })).json;
  assert.equal(quick.regions[1].words, undefined, "no word help unless it was requested");
  assert.equal(app.server.listening, true);
});

test("local pinyin never hides word help with meanings", () => {
  const { withWordHelp } = require("../public/learning.js");
  const region = { kind: "dialogue", original: "天气", translation: "Weather" };
  const local = [{ w: "天气", g: "", r: "tiān qì", local: true }];
  const full = [{ w: "天气", g: "weather", r: "tiān qì" }];
  const merge = (a, b) => withWordHelp({ regions: [{ ...region, words: a }] }, { regions: [{ ...region, words: b }] }).regions[0].words;
  assert.equal(merge(local, full), full);
  assert.equal(merge(full, local), full);
  assert.equal(merge(undefined, local), local);
});

test("a damaged index is reported once and the app keeps working", async (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, FILES.zh), "broken");
  const errors = [];
  const { base, close } = await startApp({ env: { DICTIONARY_DIR: dir }, fetchImpl: reply(screen), log: { error: (m) => errors.push(m) } });
  t.after(close);
  for (let i = 0; i < 2; i++) assert.equal((await postJSON(base, "/api/translate", ask)).status, 200);
  assert.equal(errors.length, 1);
});

test("Japanese text gets no pinyin, Chinese translations are checked", async (t) => {
  const dir = tempDir(t);
  build(dir);
  const { base, close } = await startApp({ env: { DICTIONARY_DIR: dir }, fetchImpl: reply({
    detectedLanguage: "Japanese",
    regions: [{ kind: "dialogue", original: "箱子", translation: "箱子", words: [{ w: "箱子", r: "kouri", k: "こうり" }], tw: [{ w: "箱子", r: "xiāng zǐ" }] },
      { kind: "other", original: "天气", translation: "" }],
  }) });
  t.after(close);
  const { regions } = (await postJSON(base, "/api/translate", { ...ask, sourceLanguage: "auto", targetLanguage: "Chinese (Simplified)" })).json;
  assert.equal(regions[0].words[0].dict, undefined);
  assert.equal(regions[1].words, undefined);
  assert.deepEqual(regions[0].tw[0].dict, { readings: ["xiāng zi"] });
});

test("the word lookup is checked too", async (t) => {
  const dir = tempDir(t);
  build(dir);
  const { base, close } = await startApp({ env: { DICTIONARY_DIR: dir }, fetchImpl: reply({ word: "箱子", reading: "xiāng zǐ", meaning: "box" }) });
  t.after(close);
  const { json } = await postJSON(base, "/api/word", { word: "箱子", sourceLanguage: "Chinese (Simplified)" });
  assert.deepEqual([json.reading, json.dict], ["xiāng zǐ", { readings: ["xiāng zi"] }]);
});

test("saved cards keep both readings through storage, backup and export", async () => {
  const word = { w: "箱子", r: "xiāng zǐ", g: "box", dict: { readings: ["xiāng zi"] } };
  const card = Anki.normalizeCard(Anki.gameCard(word, { original: "箱子！", translation: "Box!", words: [word] }, { src: "Chinese (Simplified)", at: 1 }));
  assert.deepEqual([card.reading, card.dictReading, card.exampleReading], ["xiāng zǐ", "xiāng zi", "xiāng zǐ (≠ xiāng zi)"]);
  assert.equal(Anki.cardKey(card), Anki.cardKey({ term: "箱子", reading: "xiāng zǐ" }), "old cards still match");
  assert.match(Anki.formatAnkiTsv([card]), /\txiāng zǐ \(dictionary: xiāng zi\)\t/);
  assert.match(Anki.formatPlainTsv([card]), /^箱子 \(xiāng zǐ \(dictionary: xiāng zi\)\)/);
  const map = new Map([["gbat-vocab", JSON.stringify([{ term: "箱子", reading: "xiāng zǐ", at: 5 }])]]);
  const storage = { get length() { return map.size; }, key: (i) => [...map.keys()][i], getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  const statesStore = { getAll: async () => [], put: async () => {}, clear: async () => {} };
  const bundle = await Backup.exportBundle({ storage, statesStore, vocab: [card] });
  const restored = await Backup.importBundle(typeof bundle === "string" ? bundle : JSON.stringify(bundle.bundle || bundle), { mode: "merge", storage, statesStore });
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.vocab.map((v) => [v.reading, v.dictReading]), [["xiāng zǐ", "xiāng zi"]]);
  const old = Anki.normalizeCard({ term: "箱子", reading: "xiāng zǐ" });
  assert.equal("dictReading" in old, false);
  assert.doesNotMatch(Anki.formatAnkiTsv([old]), /dictionary/);
});
