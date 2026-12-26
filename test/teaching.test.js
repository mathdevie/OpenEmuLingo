// Batch E3: what the learner reads. The model answers here are mocks.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../public/chinese.js");
const Learning = require("../public/learning.js");
const Anki = require("../public/anki.js");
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
    { w: "月", k: "つき", r: "tsuki", g: "moon", b: "月" }, { w: "を", r: "wo", g: "marks object", b: "", pos: "particle" },
    { w: "見ました", k: "みました", r: "mimashita", g: "saw", b: "見る" }, { w: "見た", g: "saw", b: "to see" },
  ]);
  assert.deepEqual(words.map((w) => w.b), [undefined, undefined, "見る", undefined]);
  assert.equal(words[1].r, "o");
});

test("E3 a page that ends in a particle still joins the next page with a short job as its meaning", () => {
  const first = line("ぼくは", [{ w: "ぼく", r: "boku", g: "I" }, { w: "は", r: "ha", g: "marks topic", pos: "particle" }]);
  const page = (region, more) => ({ detectedLanguage: "Japanese", regions: [region], ...more });
  const next = { kind: "dialogue", original: "いえへかえる。", translation: "go home.", words: [] };
  const joined = Learning.joinPages(page({ ...first, translation: "I" }), page(next, { continuesPrevious: true, joinedTranslation: "I go home." }));
  assert.equal(joined?.original, "ぼくはいえへかえる。");
});

test("G3 one syllable for each character, a final r only beside 儿, and complete marked pinyin first", () => {
  for (const [w, r, n, shown, numbers] of [
    ["哪儿", "nǎr", "", "nǎr", "nar3"], ["哪儿", "nǎ", "nar3", "nǎr", "nar3"], ["哪儿", "Nǎr", "na3 r5", "Nǎr", "nar3"], ["花儿", "", "hua1 r5", "huār", "huar1"],
    ["一会儿", "yí huìr", "", "yī huìr", "yi1 huir4"], ["儿子", "ér zi", "", "ér zi", "er2 zi5"], ["女儿", "nǚ ér", "nü3 r5", "nǚ ér", "nü3 er2"], ["女儿", "nǚ", "nü3 er2", "nǚ ér", "nü3 er2"],
    // The marked pinyin is complete, so the numbers do not change it.
    ["长大", "zhǎng dà", "chang2 da4", "zhǎng dà", "zhang3 da4"], ["吗", "ma", "", "ma", "ma5"], ["你好", "ni hao", "ni3 hao3", "nǐ hǎo", "ni3 hao3"],
    // Nothing fits: no reading is better than a wrong one.
    ["哪儿", "nǎ", "na3", "", ""], ["女儿", "nǚr", "", "", ""], ["那", "nàr", "nar4", "", ""], ["那里", "nàr", "", "", ""], ["灯塔", "dēng", "deng1", "", ""], ["行", "xíng dòng", "", "", ""],
    ["你好", "ni hao", "", "", ""], ["行", "xing", "", "", ""],
  ]) {
    const got = C.completeReading({ w, r, n });
    assert.deepEqual([got.r, got.n], [shown, numbers], [w, r, n].join(" "));
  }
  const read = (w, r) => normalize(JSON.stringify({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: w, translation: "x", words: [{ w, r, g: "g" }] }] })).regions[0].words[0];
  assert.deepEqual([read("灯塔", "dēng").r, read("灯塔", "dēng").n], ["", undefined], "a reading of another word is left out");
  assert.equal(read("灯塔", "dēng tǎ").n, "deng1 ta3");
  assert.equal(read("花儿开", "huār kāi").r, "huār kāi");
  assert.equal(read("3个", "sān gè").r, "sān gè", "digits cannot be counted");
  assert.deepEqual([read("那花儿", "nàr huā").r, read("那花儿", "nà huār").r], ["", "nà huār"], "the r is at its place");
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
  assert.equal(shortNote("Casual. Only for friends."), "Casual.", "one note");
  assert.equal(shortNote("Use it, e.g. Mina さん, for people. " + words(12)), "Use it, e.g. Mina さん, for people.");
  assert.equal(shortNote("表示新情况。" + "这是一个很长的说明".repeat(5)), "表示新情况。");
  assert.equal(shortNote(""), "");
});

test("E3 the tutor answers in three sentences without praise", async () => {
  assert.equal(tutorAnswer("Great question! It marks the topic. Two. Three. Four."), "It marks the topic. Two. Three.");
  assert.equal(tutorAnswer("¡Buena pregunta! Marca el tema."), "Marca el tema.");
  for (const text of ["Hello! It marks the topic.", "Hi there! Great question! It marks the topic.", "Hello, it marks the topic.", "Sure! That's a good question. It marks the topic.", "Of course! It marks the topic. Keep it up!",
    "Excellent observation! It marks the topic. Let me know if you have more questions."]) assert.equal(tutorAnswer(text, "Why は? I go."), "It marks the topic.", text);
  for (const text of ["¡Hola! Marca el tema.", "¡Claro! ¡Qué buena pregunta! Marca el tema.", "Hola, marca el tema. ¡Sigue así!", "Muy bien. Marca el tema. ¡Buen trabajo!", "¡Buenos días! Es una excelente pregunta. Marca el tema."]) assert.equal(tutorAnswer(text, "¿Por qué は?"), "Marca el tema.", text);
  // A greeting or an exclamation can be the answer. Yes and no always are.
  for (const [text, about] of [["Hello! It is a greeting.", "What does 你好 mean?"], ["Great! It shows joy.", "What does 太好了 mean? Great!"], ["It means do your best. Keep it up!", "加油"], ["Literally rain. I hope it rains.", ""], ["Hello!", ""], ["Yes. It marks the topic.", ""], ["Sí, marca el tema.", ""], ["High tone. It rises.", ""], ["Good is the meaning.", ""]]) assert.equal(tutorAnswer(text, about), text);
  assert.equal(tutorAnswer("表示主题。用在名词后。不确定。第四句。"), "表示主题。用在名词后。不确定。");
  const d = await ask("/api/ask", { question: "Why は?", context: { original: "ぼくは行く。", sourceLanguage: "Japanese", targetLanguage: "English" } }, { answer: "**は** marks the topic." });
  assert.equal(d.answer, "は marks the topic.");
  for (const part of [/at most 3 short sentences/, /No greeting, no praise/, /not sure, say so/, /in kana, not romaji/]) assert.match(d.prompt, part);
});

test("G3 the example in the prompt has every field that the rules ask for", () => {
  const fields = (source, target = "English") => {
    const prompt = buildPrompt(source, target, true), shape = prompt.slice(prompt.lastIndexOf('"words":[{')).split("}")[0];
    const asked = ["w", "g", "r", "n", "k", "b", "pos"].filter((f) => new RegExp(`"${f}" ?[=:]|"r" = Hanyu.*"${f}"`).test(prompt.slice(0, prompt.lastIndexOf("Answer ONLY"))));
    assert.deepEqual([...shape.matchAll(/"(\w+)":"\.\.\."/g)].map((m) => m[1]).sort(), asked.sort(), source);
    assert.match(prompt, /"note":"\.\.\."/);
    return asked.length;
  };
  assert.deepEqual(["Japanese", "Chinese (Simplified)", "Korean", "auto"].map((s) => fields(s)), [6, 4, 3, 7]);
  assert.match(buildPrompt("Japanese", "Chinese (Simplified)", true), /"tw":\[\{"w":"\.\.\.","r":"\.\.\.","n":"\.\.\.","g":"\.\.\."\}\]/);
});

test("G3 a word card is about the tapped word and its reading, or shows only the line", async () => {
  const zh = { word: "行", reading: "háng", meaning: "row", sentence: "第一行", sourceLanguage: "Chinese (Simplified)", targetLanguage: "English" };
  const answer = { word: "行", reading: "háng", readingNumbered: "hang2", meaning: "row, line", partOfSpeech: "noun", note: "A note.", otherMeanings: "trade", examples: [{ text: "第二行。", reading: "dì èr háng", translation: "The second row." }] };
  const good = await ask("/api/word", zh, answer);
  assert.deepEqual([good.meaning, good.reading, good.examples.length], ["row, line", "háng", 1]);
  const safe = { word: "行", reading: "háng", readingNumbered: "hang2", partOfSpeech: "", meaning: "row", otherMeanings: "", note: "", examples: [] };
  for (const other of [{ reading: "xíng", readingNumbered: "xing2", meaning: "to walk" }, { word: "银行", reading: "yín háng", readingNumbered: "" }, { word: "走" }]) {
    const { status, prompt, ...d } = await ask("/api/word", zh, { ...answer, ...other });
    assert.deepEqual([status, d], [200, safe], JSON.stringify(other));
  }
  // An unreadable reading is left out, the rest stays.
  assert.deepEqual((({ reading, meaning }) => [reading, meaning])(await ask("/api/word", zh, { ...answer, reading: "háng xíng", readingNumbered: "" })), ["", "row, line"]);
  const ja = { word: "人", reading: "hito", meaning: "person", sentence: "人がいる。", sourceLanguage: "Japanese", targetLanguage: "English" };
  assert.deepEqual((({ reading, kana, meaning }) => [reading, kana, meaning])(await ask("/api/word", ja, { word: "人", reading: "hito", kana: "ひと", meaning: "human" })), ["hito", "ひと", "human"]);
  assert.deepEqual((({ reading, kana, meaning }) => [reading, kana, meaning])(await ask("/api/word", ja, { word: "人", reading: "nin", kana: "にん", meaning: "counter for people" })), ["hito", undefined, "person"]);
  assert.deepEqual((({ reading, kana }) => [reading, kana])(await ask("/api/word", { ...ja, reading: "" }, { word: "人", reading: "hito", kana: "にん", meaning: "human" })), ["", undefined]);
  assert.deepEqual((({ base, baseKana }) => [base, baseKana])(await ask("/api/word", { ...ja, word: "食べた", reading: "tabeta" }, { word: "食べた", reading: "tabeta", meaning: "ate", base: "飲む", baseKana: "のむ" })), [undefined, undefined]);
  // The lookup marks the particle that the line did not.
  const wa = await ask("/api/word", { word: "は", reading: "ha", meaning: "marks topic", sentence: "ぼくは", sourceLanguage: "Japanese", targetLanguage: "English" }, { word: "は", reading: "ha", partOfSpeech: "particle", meaning: "marks topic" });
  assert.equal(wa.reading, "wa");
  assert.equal(Anki.wordView({ w: "は", r: "ha" }, wa).r, "wa");
  assert.equal(Anki.wordView({ w: "は", r: "ha" }, { ...wa, partOfSpeech: "noun", reading: "ha" }).r, "ha");
  // An answer for another word never gets on a card.
  assert.equal(Anki.gameCard({ w: "行", r: "háng", n: "hang2", g: "row" }, { original: "行", translation: "row" }, { src: "Chinese" }, { word: "走", meaning: "to walk", note: "x" }).meaning, "row");
});

test("G3 examples have the word and are in the right language", async () => {
  const get = async (word, source, examples, more = {}, target = "English") => (await ask("/api/word", { word, meaning: "x", sentence: word, sourceLanguage: source, targetLanguage: target }, { word, meaning: "means this", examples: examples.map((e) => ({ translation: "A sentence.", ...e })), ...more })).examples.map((e) => e.text);
  assert.deepEqual(await get("car", "English", [{ text: "The movie is scary." }, { text: "A red Car!" }], { meaning: "coche" }, "Spanish"), ["A red Car!"]);
  assert.deepEqual(await get("TV", "Japanese", [{ text: "TVを見る。" }]), ["TVを見る。"]);
  assert.deepEqual(await get("水", "Japanese", [{ text: "I drink water." }, { text: "我喝水。" }, { text: "水をのむ。" }]), ["水をのむ。"]);
  assert.deepEqual(await get("水", "Chinese (Simplified)", [{ text: "水をのむ。" }, { text: "他喝茶。" }, { text: "我喝水。" }]), ["我喝水。"]);
  assert.deepEqual(await get("行", "Chinese (Simplified)", [{ text: "我去银行。", reading: "wǒ qù yín háng" }, { text: "行吗？", reading: "xíng ma" }], { reading: "xíng", readingNumbered: "xing2" }), ["行吗？"]);
  assert.deepEqual(await get("出た", "Japanese", [{ text: "月が出る。" }, { text: "店に入る。" }], { base: "出る" }), ["月が出る。"]);
  const d = await ask("/api/word", { word: "水", meaning: "water", sentence: "水", sourceLanguage: "Chinese (Simplified)", targetLanguage: "English" }, { word: "水", meaning: "可以喝的东西", note: "很常用。", examples: [{ text: "我喝水。", translation: "我喝水。" }] });
  assert.deepEqual([d.meaning, d.note, d.examples], ["water", "", [{ text: "我喝水。", translation: "" }]]);
  const { regions: [r] } = normalize(JSON.stringify({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: "水", translation: "Water", note: "很常用。" }] }), { targetLanguage: "English" });
  assert.equal(r.note, undefined);
});

test("G3 Furigana never mixes with romaji: a missing reading is a gap", () => {
  const words = [{ w: "東京", r: "tōkyō" }, { w: "へ", r: "e", pos: "particle" }, { w: "行く", r: "iku", k: "いく" }];
  const region = { original: "東京へ行く", translation: "x", words }, entry = { src: "Japanese", at: 1 };
  const card = (w, ja) => Anki.gameCard(w, region, entry, undefined, { aids: { ja } });
  assert.deepEqual([card(words[0], "furigana").reading, card(words[2], "furigana").reading, card(words[0], "romaji").reading], ["", "いく", "tōkyō"]);
  assert.doesNotMatch(JSON.stringify(words.map((w) => { const { reading, exampleReading, dictReading } = card({ ...w }, "furigana"); return [reading, exampleReading, dictReading]; })), /[a-zō]/);
  assert.equal(card({ w: "行く", k: "いく" }, "romaji").reading, "");
  assert.equal(Anki.cardReading(Anki.wordView({ w: "사랑", r: "sarang" }), { ja: "furigana" }), "sarang");
  const disputed = Anki.wordView({ w: "米", r: "bei", dict: { readings: ["こめ"] } });
  assert.equal(Anki.disputed(disputed, { ja: "furigana" }), "こめ");
});

test("G3 the same word with another meaning is another card", () => {
  const card = (g, meaning = g, more) => Anki.normalizeCard({ term: "开", reading: "kāi", sense: g, meaning, ...more });
  const open = card("open"), same = (a, b) => { assert.equal(Anki.sameCard(a, b), Anki.sameCard(b, a)); return Anki.sameCard(a, b); };
  assert.equal(same(open, card("drive")), false);
  assert.ok(same(open, card("to open", "open a door")));
  assert.ok(same(open, { w: "开", r: "kāi", n: "kai1", g: "open" }));
  assert.ok(same(open, { term: "开" }), "a card of an older release without reading or meaning");
  assert.equal(same(card("to drive"), card("to start")), false, "small words do not count");
  assert.ok(same(card("打开"), card("打开（门）")));
  const list = [open, card("drive")];
  assert.equal(new Set(list.map(Anki.cardKey)).size, 2);
  const delta = Anki.vocabDelta([open], [card("drive"), open]);
  assert.deepEqual(Anki.applyVocabDelta([open], delta).map((c) => c.sense), ["drive", "open"]);
  // The lookup words the meaning in its own way. The card stays the same one.
  const item = Anki.gameCard({ w: "开", r: "kāi", n: "kai1", g: "drive" }, { original: "开车", translation: "x" }, { src: "Chinese" }, { word: "开", meaning: "operate a vehicle" });
  assert.deepEqual([same(item, card("drive")), same(item, open), item.meaning], [true, false, "operate a vehicle"]);
});
