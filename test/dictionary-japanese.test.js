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

const load = async (file) => {
  const d = await JapaneseDictionary.create(new IndexFile(fs.readFileSync(file)));
  return { check: (word, language = "English") => d.check(word, language) };
};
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
  assert.equal(d.check({ w: "いった", g: "fue" }, "Spanish").dict, undefined, "a meaning in another language decides nothing");
  assert.equal(d.check({ w: "いった", g: "went" }, "Spanish").dict, undefined);
  assert.deepEqual(englishWords(["was sitting", "(polite) to be tired", "to be", "called", "to call"]), ["sit", "tir", "be", "cal"]);
});

test("a particle is divided off only if the meaning fits the word before it", async (t) => {
  const d = await dictionary(t);
  for (const [w, form, g] of [["山は", "山", "mountain"], ["そらへ", "そら", "to the sky"], ["あには", "あに", "older brother"], ["やまからは", "やま", "from the mountain"], ["しずかな", "しずか", "quiet"]]) {
    const out = d.check({ w, g });
    assert.deepEqual([out.w, out.dict.form], [w, form]);
    assert.equal(d.check({ w }).dict, undefined, w + " without a meaning");
    assert.equal(d.check({ w, g: "Misty" }).dict, undefined, w + " as a name");
  }
  for (const w of ["には", "こんにちは", "から", "ABC", "ぬぬぬぬ", "山".repeat(30), ""]) assert.equal(d.check({ w }).dict, undefined, w);
});

test("the model's romaji never changes; a spoken particle is shown beside it", async (t) => {
  const d = await dictionary(t);
  for (const [w, r, g, shown] of [["せかいへ", "sekai he", "to the world", "sekai e"], ["やまは", "yama ha", "mountain", "yama wa"], ["やまは", "yama wa", "mountain"],
    ["やまを", "yama wo", "mountain"], ["やまは", "yama ha", ""], ["はは", "haha", "mother"], ["きのは", "ki no ha", "leaf"], ["ぬぬは", "nunuha", ""]]) {
    const out = d.check({ w, r, g });
    assert.deepEqual([out.r, out.dict?.readings], [r, shown && [shown]], `${w} ${r}`);
  }
});

test("kanji readings: only a real disagreement is shown", async (t) => {
  const d = await dictionary(t);
  for (const [w, k, g] of [["食べました", "たべました", "ate"], ["今日", "こんにち", "today"], ["来ない", "こない"], ["来た", "きた"], ["来れば", "くれば"], ["本", "ぼん", "book"], ["本", "ほん", "book"],
    ["山は", "やまは", "mountain"], ["勉強した", "べんきょうした"], ["友達", "トモダチ", "friend"]]) assert.equal(d.check({ w, k, g }).dict?.readings, undefined, `${w} ${k}`);
  for (const [w, k, shown, g] of [["食べました", "のべました", "たべました"], ["来ない", "きない", "こない"], ["友達", "ゆうたち", "ともだち", "friend"], ["勉強した", "べんきゅうした", "べんきょうした"]]) {
    const out = d.check({ w, k, g });
    assert.deepEqual([out.k, out.dict.readings, out.dict.field], [k, [shown], "k"], w);
  }
  assert.deepEqual(d.check({ w: "友達", r: "yuutachi", g: "friend" }).dict, { readings: ["ともだち"] }, "romaji alone is enough");
  for (const r of ["tomodachi", "tomodati", "Tomodachi"]) assert.equal(d.check({ w: "友達", r, g: "friend" }).dict, undefined, r);
  for (const word of [{ w: "友達", k: "ゆうたち" }, { w: "友達", k: "ゆうたち", g: "amigo" }, { w: "村", k: "もり", g: "village" }, { w: "光", r: "Hikaru", g: "Hikaru" }]) {
    assert.equal(d.check(word).dict, undefined, "a name or a bound reading is possible: " + JSON.stringify(word));
  }
});

test("reading restrictions and irregular spellings of JMdict are respected", async (t) => {
  const entries = new Map();
  addJmdictEntry(entries, { id: "9", kanji: [{ text: "甲乙", common: true, tags: [] }, { text: "甲己", common: false, tags: ["iK"] }],
    kana: [{ text: "かう", common: true, tags: [], appliesToKanji: ["甲乙"] }, { text: "かき", common: false, tags: ["ik"], appliesToKanji: ["*"] }],
    sense: [{ partOfSpeech: ["n"], misc: [], gloss: [{ text: "gem" }] }] });
  const index = joinEntries(entries);
  assert.equal(index.get("甲乙"), "9,c,,かう/~かき,gem");
  assert.equal(index.get("甲己"), "9,x,,~かき,gem");
  const d = await JapaneseDictionary.create({ get: (k) => index.get(k) ?? null });
  assert.equal(d.check({ w: "甲乙", k: "かき", g: "gem" }, "English").dict, undefined);
  assert.deepEqual(d.check({ w: "甲乙", k: "くく", g: "gem" }, "English").dict.readings, ["かう"]);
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
