// Original test sentences and a hand-written word list. No game text.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { addJmdictEntry, joinEntries, JapaneseDictionary } = require("../lib/dictionary/japanese");
const { IndexFile } = require("../lib/dictionary/index-file");
const { FILES } = require("../lib/dictionary");
const { englishWords } = require("../lib/dictionary/english");
const { tempDir, buildJapanese } = require("./dictionary-fixtures");
const { startApp, postJSON, fakeFetch } = require("./helpers");
const Anki = require("../public/anki.js");
const forms = require("./japanese-forms.json");

const load = (file) => JapaneseDictionary.create(new IndexFile(fs.readFileSync(file)));
const dictionary = (t) => load(buildJapanese(tempDir(t)));

function checkForms(d) {
  assert.equal(forms.inflected.length, 42);
  assert.equal(forms.plain.length, 12);
  for (const [kanji, kana, form, formKana, g] of forms.inflected) {
    assert.equal(d.check({ w: kanji, g }).dict?.form, form, kanji);
    assert.equal(d.check({ w: kana, g }).dict?.form, formKana, kana);
  }
  for (const [kanji, kana, g] of forms.plain) for (const w of [kanji, kana]) assert.equal(d.check({ w, g }).dict, undefined, w);
}

test("42 inflected forms link in both spellings and 12 plain forms do not change", async (t) => {
  checkForms(await dictionary(t));
});

const installed = path.join(__dirname, "..", ".cache", "dictionaries", FILES.ja);
test("the same forms with the full JMdict index", { skip: !fs.existsSync(installed) && "run scripts/build-dictionaries.cjs first" }, async () => {
  checkForms(await load(installed));
});

test("grammar steps stand in the order of the word", async (t) => {
  const d = await dictionary(t);
  assert.deepEqual(d.check({ w: "食べました" }).dict, { form: "食べる", grammar: ["-ます", "-た"], entry: "1" });
  assert.deepEqual(d.check({ w: "知りませんでした" }).dict.grammar, ["-ます", "negative", "-た"]);
  assert.deepEqual(d.check({ w: "教えてくれた" }).dict.grammar, undefined, "the helper verb is another word");
});

test("words that sound the same need the meaning, and stay silent without it", async (t) => {
  const d = await dictionary(t);
  assert.equal(d.check({ w: "した", g: "did" }).dict.form, "する");
  assert.equal(d.check({ w: "した", g: "below" }).dict, undefined);
  assert.equal(d.check({ w: "した" }).dict, undefined);
  assert.equal(d.check({ w: "いった", g: "said" }).dict.form, "いう");
  assert.equal(d.check({ w: "いった", g: "went" }).dict.form, "いく");
  assert.equal(d.check({ w: "いった", g: "fue" }).dict, undefined, "a meaning in another language decides nothing");
  assert.deepEqual(englishWords(["was sitting", "(polite) to be tired", "to be"]), ["sit", "tir", "be"]);
});

test("attached particles are divided off for the lookup only", async (t) => {
  const d = await dictionary(t);
  for (const [w, form] of [["山は", "山"], ["そらへ", "そら"], ["あには", "あに"], ["やまからは", "やま"], ["しずかな", "しずか"]]) {
    const out = d.check({ w });
    assert.deepEqual([out.w, out.dict.form], [w, form]);
  }
  for (const w of ["には", "こんにちは", "から", "ABC", "ぬぬぬぬ", "山".repeat(30), ""]) assert.equal(d.check({ w }).dict, undefined, w);
});

test("particles are read as spoken, nouns keep their sound", async (t) => {
  const d = await dictionary(t);
  for (const [w, r, expected] of [["そらへ", "sora he", "sora e"], ["やまは", "yama ha", "yama wa"], ["あには", "aniha", "aniwa"], ["やまを", "yama wo", "yama o"],
    ["には", "niha", "niwa"], ["からは", "karaha", "karawa"], ["こんにちは", "konnichiha", "konnichiwa"],
    ["はは", "haha", "haha"], ["きのは", "ki no ha", "ki no ha"], ["ぬぬは", "nunuha", "nunuha"], ["やまは", "yama wa", "yama wa"]]) {
    assert.equal(d.check({ w, r }).r, expected, w);
  }
});

test("kanji readings: only a real disagreement is shown", async (t) => {
  const d = await dictionary(t);
  for (const [w, k] of [["食べました", "たべました"], ["今日", "こんにち"], ["来ない", "こない"], ["来た", "きた"], ["来れば", "くれば"], ["本", "ぼん"], ["本", "ほん"],
    ["山は", "やまは"], ["勉強した", "べんきょうした"], ["友達", "トモダチ"]]) assert.equal(d.check({ w, k }).dict?.readings, undefined, `${w} ${k}`);
  for (const [w, k, shown] of [["食べました", "のべました", "たべました"], ["来ない", "きない", "こない"], ["村", "もり", "むら"], ["山は", "かわは", "やま"], ["勉強した", "べんきゅうした", "べんきょうした"]]) {
    const out = d.check({ w, k });
    assert.deepEqual([out.k, out.dict.readings], [k, [shown]], w);
  }
  assert.deepEqual(d.check({ w: "村", r: "mori" }).dict.readings, ["むら"], "romaji alone is enough");
  assert.equal(d.check({ w: "村", r: "mura" }).dict, undefined);
  assert.equal(d.check({ w: "光", r: "Hikaru", g: "Hikaru" }).dict, undefined, "a name is not the common word");
});

test("reading restrictions and irregular spellings of JMdict are respected", async (t) => {
  const entries = new Map();
  addJmdictEntry(entries, { id: "9", kanji: [{ text: "甲乙", common: true, tags: [] }, { text: "甲己", common: false, tags: ["iK"] }],
    kana: [{ text: "かう", common: true, tags: [], appliesToKanji: ["甲乙"] }, { text: "かき", common: false, tags: ["ik"], appliesToKanji: ["*"] }],
    sense: [{ partOfSpeech: ["n"], misc: [], gloss: [{ text: "x" }] }] });
  const index = joinEntries(entries);
  assert.equal(index.get("甲乙"), "9,c,,かう/~かき,");
  assert.equal(index.get("甲己"), "9,x,,~かき,");
  const d = await JapaneseDictionary.create({ get: (k) => index.get(k) ?? null });
  assert.equal(d.check({ w: "甲乙", k: "かき" }).dict, undefined);
  assert.deepEqual(d.check({ w: "甲乙", k: "くく" }).dict.readings, ["かう"]);
});

const reply = (value) => fakeFetch(() => ({ json: { message: { content: JSON.stringify(value) } } }));

test("translate and word lookup add the dictionary form, and keep the word of the line", async (t) => {
  const dir = tempDir(t);
  buildJapanese(dir);
  const screen = { detectedLanguage: "Japanese", regions: [{ kind: "dialogue", original: "そらへ 行きました。", translation: "I went to the sky.",
    words: [{ w: "そらへ", r: "sora he", g: "to the sky" }, { w: "行きました", r: "ikimashita", k: "いきました", g: "went" }],
    vocab: [{ term: "行きました", meaning: "went", reading: "ikimashita" }] }] };
  const on = await startApp({ env: { DICTIONARY_DIR: dir }, fetchImpl: reply(screen) });
  const off = await startApp({ fetchImpl: reply(screen) });
  t.after(() => Promise.all([on.close(), off.close()]));
  const ask = { imageBase64: "AAAA", sourceLanguage: "auto", targetLanguage: "English", learn: true };
  const { regions: [r] } = (await postJSON(on.base, "/api/translate", ask)).json;
  assert.deepEqual(r.words.map((w) => [w.w, w.r, w.dict.form]), [["そらへ", "sora e", "そら"], ["行きました", "ikimashita", "行く"]]);
  assert.equal(r.vocab[0].dict.form, "行く");
  assert.doesNotMatch(JSON.stringify((await postJSON(off.base, "/api/translate", ask)).json), /"dict"/);

  const word = await startApp({ env: { DICTIONARY_DIR: dir }, fetchImpl: reply({ word: "行く", reading: "iku", meaning: "went" }) });
  t.after(word.close);
  const { json } = await postJSON(word.base, "/api/word", { word: "行きました", sourceLanguage: "Japanese" });
  assert.deepEqual([json.word, json.dict.form], ["行く", "行く"]);
});

test("saved cards keep the word of the line and its dictionary form", () => {
  const word = { w: "行きました", r: "ikimashita", g: "went", dict: { form: "行く", grammar: ["-ます", "-た"] } };
  const card = Anki.normalizeCard(Anki.gameCard(word, { original: "行きました。", translation: "I went.", words: [word], note: "A tip." }, { src: "Japanese", at: 1 }));
  assert.deepEqual([card.term, card.dictForm], ["行きました", "行く"]);
  assert.equal(Anki.cardKey(card), Anki.cardKey({ term: "行きました", reading: "ikimashita" }));
  assert.match(Anki.formatAnkiTsv([card]), /\t行きました → 行く<br>A tip\.\t/);
  assert.match(Anki.formatPlainTsv([card]), /\(行きました → 行く\)/);
  assert.match(Anki.buildAnkiConnectNote(card).fields.Back, /行きました → 行く/);
  const old = Anki.normalizeCard({ term: "行きました", note: "A tip." });
  assert.equal("dictForm" in old, false);
  assert.match(Anki.formatAnkiTsv([old]), /\tA tip\.\t/);
});
