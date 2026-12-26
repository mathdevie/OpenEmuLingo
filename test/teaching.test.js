// Batch E3: what the learner reads. The model answers here are mocks.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../public/chinese.js");
const Learning = require("../public/learning.js");
const { buildPrompt, normalize, shortNote, tutorAnswer } = require("../server");
const { startApp, fakeFetch, postJSON } = require("./helpers");

const line = (original, words, extra = {}) => normalize(JSON.stringify({
  detectedLanguage: "Japanese", confidence: 1, regions: [{ kind: "dialogue", original, translation: "x", words, ...extra }],
})).regions[0];

// One answer for each request, and the prompts that were sent.
async function ask(path, body, answer) {
  const prompts = [];
  const f = fakeFetch(({ body: b }) => { prompts.push(b.messages[0].content); return { json: { message: { content: JSON.stringify(answer) } } }; });
  const { base, close } = await startApp({ fetchImpl: f });
  try { const r = await postJSON(base, path, body); return { ...r.json, status: r.status, prompt: prompts[0] }; }
  finally { await close(); }
}

test("E3 prompts ask for every particle, whole verbs, dictionary forms and short text", () => {
  const ja = buildPrompt("Japanese", "Spanish", true);
  for (const part of [/EVERY particle/, /verb or adjective together with its endings/, /"b" = the dictionary form/, /marks topic/, /at most 15 words/]) assert.match(ja, part);
  assert.doesNotMatch(ja, /vocab|Pinyin/);
  const zh = buildPrompt("Chinese (Simplified)", "English", true);
  for (const part of [/dictionary tones/, /exactly the characters in "w"/, /女儿 = "nǚ ér"/, /哪儿 = "nǎr"/]) assert.match(zh, part);
  assert.doesNotMatch(buildPrompt("Japanese", "English", false), /particle|marks topic/);
});

test("E3 Japanese words keep a different dictionary form only", () => {
  const { words } = line("月を見ました。", [
    { w: "月", k: "つき", r: "tsuki", g: "moon", b: "月" }, { w: "を", r: "wo", g: "marks object", b: "" },
    { w: "見ました", k: "みました", r: "mimashita", g: "saw", b: "見る" }, { w: "見た", g: "saw", b: "to see" },
  ]);
  assert.deepEqual(words.map((w) => w.b), [undefined, undefined, "見る", undefined]);
  assert.equal(words[1].r, "o");
});

test("E3 a page that ends in a particle still joins the next page with a short job as its meaning", () => {
  const first = line("ぼくは", [{ w: "ぼく", r: "boku", g: "I" }, { w: "は", r: "ha", g: "marks topic" }]);
  assert.equal(first.words[1].pos, "particle");
  const page = (region, more) => ({ detectedLanguage: "Japanese", regions: [region], ...more });
  const next = { kind: "dialogue", original: "いえへかえる。", translation: "go home.", words: [] };
  const joined = Learning.joinPages(page({ ...first, translation: "I" }), page(next, { continuesPrevious: true, joinedTranslation: "I go home." }));
  assert.equal(joined?.original, "ぼくはいえへかえる。");
  for (const [w, g] of [["は", "tooth"], ["が", "moth"], ["と", "door"], ["に", "two"]]) assert.equal(line(w, [{ w, g }]).words[0].pos, undefined, w);
});

test("E3 pinyin belongs to its characters, with 儿 as a final r only where it is spoken", () => {
  for (const [w, r, shown, n] of [
    ["哪儿", "nǎ ér", "nǎr", "nar3"], ["哪儿", "nǎ", "nǎr", "nar3"], ["这儿", "zhèr", "zhèr", "zher4"],
    ["一会儿", "yí huì er", "yī huìr", "yi1 huir4"], ["女儿", "nǚr", "nǚ ér", "nü3 er2"], ["女儿", "nǚ", "nǚ ér", "nü3 er2"],
    ["女儿", "nǚ ér", "nǚ ér", "nü3 er2"], ["混血儿", "hùn xuèr", "hùn xuè ér", "hun4 xue4 er2"], ["儿子", "ér zi", "ér zi", "er2 zi5"],
  ]) {
    const got = C.completeReading({ w, r });
    assert.deepEqual([got.r, got.n], [shown, n], w + " " + r);
  }
  const read = (w, r) => normalize(JSON.stringify({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: w, translation: "x", words: [{ w, r, g: "g" }] }] })).regions[0].words[0];
  assert.deepEqual([read("灯塔", "dēng").r, read("灯塔", "dēng").n], ["", undefined], "a reading of another word is left out");
  assert.equal(read("灯塔", "dēng tǎ").n, "deng1 ta3");
  assert.equal(read("花儿开", "huār kāi").r, "huār kāi");
  assert.equal(read("3个", "sān gè").r, "sān gè", "digits cannot be counted");
});

test("E3 a Japanese word comes with kana, its dictionary form and two examples in kana", async () => {
  const d = await ask("/api/word", { word: "出た", sentence: "月が出た。", sourceLanguage: "Japanese", targetLanguage: "English" }, {
    word: "出た", reading: "deta", kana: "でた", base: "出る", baseKana: "でる", partOfSpeech: "verb", meaning: "came out",
    note: "Use が for the thing that comes out. It is one of the very first verbs that every learner of Japanese meets in stories.",
    examples: [{ text: "月が出る。", reading: "つきがでる。", translation: "The moon comes out." }, { text: "店を出た。", reading: "mise o deta", translation: "I left the shop." }, { text: "三つ目。", translation: "Third." }],
  });
  assert.deepEqual([d.kana, d.base, d.baseKana], ["でた", "出る", "でる"]);
  assert.deepEqual(d.examples, [{ text: "月が出る。", translation: "The moon comes out.", reading: "つきがでる。" }, { text: "店を出た。", translation: "I left the shop." }]);
  assert.equal(d.note, "Use が for the thing that comes out.");
  assert.match(d.prompt, /exactly 2 examples/);
  assert.match(d.prompt, /whole sentence in hiragana/);
  assert.doesNotMatch(d.prompt, /Pinyin|readingNumbered/);
  const same = await ask("/api/word", { word: "山", sentence: "山だ。", sourceLanguage: "auto", targetLanguage: "English" }, { meaning: "mountain", kana: "yama", base: "山", examples: [] });
  assert.deepEqual([same.kana, same.base], [undefined, undefined]);
});

test("E3 Chinese examples show pinyin with dictionary tones or none", async () => {
  const d = await ask("/api/word", { word: "不要", sentence: "不要走。", sourceLanguage: "Chinese (Simplified)", targetLanguage: "English" }, {
    word: "不要", reading: "bú yào", readingNumbered: "bu2 yao4", meaning: "don't", examples: [{ text: "不要哭。", reading: "bú yào kū", translation: "Don't cry." }, { text: "我不要水。", reading: "wǒ yào shuǐ", translation: "I don't want water." }],
  });
  assert.deepEqual([d.reading, d.readingNumbered], ["bù yào", "bu4 yao4"]);
  assert.deepEqual(d.examples.map((e) => e.reading), ["bù yào kū", undefined]);
  assert.doesNotMatch(d.prompt, /"kana"|"base"/);
});

test("E3 a note is one point of at most 15 words", () => {
  const words = (n) => "Word" + " word".repeat(n - 1) + ".";
  assert.equal(shortNote(words(15)), words(15));
  assert.equal(shortNote(words(16)), "");
  assert.equal(shortNote("Short point. " + words(16)), "Short point.");
  assert.equal(shortNote("Use it, e.g. Mina さん, for people. " + words(12)), "Use it, e.g. Mina さん, for people.");
  assert.equal(shortNote("表示新情况。" + "这是一个很长的说明".repeat(5)), "表示新情况。");
  assert.equal(shortNote(""), "");
});

test("E3 the tutor answers in three sentences without praise", async () => {
  assert.equal(tutorAnswer("Great question! It marks the topic. Two. Three. Four."), "It marks the topic. Two. Three.");
  assert.equal(tutorAnswer("¡Buena pregunta! Marca el tema."), "Marca el tema.");
  assert.equal(tutorAnswer("Hello! It is a greeting."), "Hello! It is a greeting.", "a greeting can be the answer");
  assert.equal(tutorAnswer("表示主题。用在名词后。不确定。第四句。"), "表示主题。用在名词后。不确定。");
  const d = await ask("/api/ask", { question: "Why は?", context: { original: "ぼくは行く。", sourceLanguage: "Japanese", targetLanguage: "English" } }, { answer: "**は** marks the topic." });
  assert.equal(d.answer, "は marks the topic.");
  for (const part of [/at most 3 short sentences/, /No greeting, no praise/, /not sure, say so/, /in kana, not romaji/]) assert.match(d.prompt, part);
});
