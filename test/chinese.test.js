const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../public/chinese.js");
const { normalize, buildPrompt } = require("../server");
const { startApp, postJSON, fakeFetch } = require("./helpers");

test("tone numbers <-> tone marks", () => {
  assert.equal(C.numberedToMarked("ni3 hao3"), "nǐ hǎo");
  assert.equal(C.numberedToMarked("ni3hao3ma5"), "nǐ hǎo ma");
  assert.equal(C.numberedToMarked("lv4 nu:3 xue2 dou1 liu2 gui4"), "lǜ nǚ xué dōu liú guì");
  assert.equal(C.markedToNumbered("nǐ hǎo"), "ni3 hao3");
  assert.equal(C.markedToNumbered("nǐhǎo"), "ni3 hao3");
  assert.equal(C.markedToNumbered("zhōngguó"), "zhong1 guo2");
  assert.equal(C.markedToNumbered("Xī'ān"), "xi1 an1");
  assert.equal(C.markedToNumbered("māma"), "ma1 ma5");
  assert.deepEqual(C.tonesOf("ni3 hao3 ma5"), [3, 3, 5]);
  assert.equal(C.toneOf("ma0"), 5);
});

test("Zhuyin from numbered pinyin", () => {
  assert.equal(C.toZhuyin("ni3 hao3"), "ㄋㄧˇ ㄏㄠˇ");
  assert.equal(C.toZhuyin("zhi1 shi4"), "ㄓ ㄕˋ");
  assert.equal(C.toZhuyin("xue2 yu3 lv4"), "ㄒㄩㄝˊ ㄩˇ ㄌㄩˋ");
  assert.equal(C.toZhuyin("de5"), "˙ㄉㄜ");
  assert.equal(C.toZhuyin("wo3 men5"), "ㄨㄛˇ ˙ㄇㄣ");
  assert.equal(C.toZhuyin("jiong3 yuan2 er2"), "ㄐㄩㄥˇ ㄩㄢˊ ㄦˊ");
});

test("language helpers", () => {
  assert.ok(C.isChineseLang("Chinese (Simplified)"));
  assert.ok(C.isChineseLang("Chinese (Traditional)"));
  assert.ok(C.isTraditional("Chinese (Traditional)"));
  assert.ok(!C.isTraditional("Chinese (Simplified)"));
  assert.ok(C.looksChinese("你好"));
  assert.ok(!C.looksChinese("こんにちは世界"));
  assert.deepEqual(C.hanChars("你好!"), ["你", "好"]);
});

test("completeReading fills pinyin both ways and spaces unspaced marked pinyin", () => {
  assert.deepEqual(C.completeReading({ w: "你好", r: "nǐ hǎo" }), { w: "你好", r: "nǐ hǎo", n: "ni3 hao3" });
  assert.deepEqual(C.completeReading({ w: "你好", n: "ni3hao3" }), { w: "你好", r: "nǐ hǎo", n: "ni3 hao3" });
  assert.deepEqual(C.completeReading({ w: "你好", r: "ni3 hao3" }), { w: "你好", r: "nǐ hǎo", n: "ni3 hao3" });
  assert.deepEqual(C.completeReading({ w: "开始", r: "kāishǐ" }), { w: "开始", r: "kāi shǐ", n: "kai1 shi3" });
});

test("normalize parses Chinese words with pinyin + tone numbers, and segmented Chinese translations", () => {
  const raw = JSON.stringify({
    detectedLanguage: "Chinese",
    confidence: 0.92,
    regions: [
      { kind: "speaker", original: "老师", translation: "Teacher" },
      {
        kind: "dialogue",
        original: "你好！我们走吧 ▼",
        translation: "Hello! Let's go.",
        words: [
          { w: "你好", g: "hello", r: "nǐ hǎo" },
          { w: "我们", g: "we", n: "wo3 men5" },
          { w: "走", g: "go", r: "zou3" }, // tone number put in r by the model
          { w: "吧", g: "(suggestion)", r: "ba", n: "ba5" },
          { w: "▼", g: "", r: "" },
        ],
        note: "**吧** softens a suggestion.",
        vocab: [{ term: "我们", meaning: "we", reading: "wǒmen", kind: "word" }],
      },
    ],
  });
  const out = normalize(raw);
  assert.equal(out.regions.length, 2);
  const d = out.regions[1];
  assert.equal(d.original, "你好！我们走吧");
  assert.deepEqual(d.words.map((w) => [w.w, w.r, w.n]), [
    ["你好", "nǐ hǎo", "ni3 hao3"],
    ["我们", "wǒ men", "wo3 men5"],
    ["走", "zǒu", "zou3"],
    ["吧", "ba", "ba5"],
  ]);
  assert.equal(d.note, "吧 softens a suggestion.");
  assert.equal(out.regions[0].words, undefined); // speakers get no learning fields

  const zhTarget = normalize(JSON.stringify({ regions: [{ kind: "dialogue", original: "Hello!", translation: "你好！", words: [{ w: "Hello", g: "你好", r: "" }], tw: [{ w: "你好", r: "nǐhǎo", g: "hello" }] }] }));
  assert.deepEqual(zhTarget.regions[0].tw, [{ w: "你好", g: "hello", r: "nǐ hǎo", n: "ni3 hao3" }]);
  assert.equal(zhTarget.regions[0].words[0].n, undefined);
});

test("Japanese words keep furigana (k) and romaji (r), and macrons like tōkyō are not treated as Chinese", () => {
  const out = normalize(JSON.stringify({ regions: [{ kind: "dialogue", original: "日本へ行く", translation: "Go to Japan", words: [{ w: "日本", g: "Japan", r: "nihon", k: "にほん" }, { w: "へ", g: "to", r: "e", k: "へ" }] }] }));
  assert.equal(out.regions[0].words[0].k, "にほん");
  assert.equal(out.regions[0].words[1].k, undefined); // kana-only word: no furigana needed

  // Low #1 regression: Japanese kanji-only word with Hepburn macron (tōkyō) and no k must not fabricate Chinese n or split r
  const jp = normalize(JSON.stringify({
    detectedLanguage: "Japanese",
    confidence: 0.9,
    regions: [{
      kind: "dialogue",
      original: "東京へ行く",
      translation: "去东京",
      words: [{ w: "東京", g: "Tokyo", r: "tōkyō" }, { w: "へ行く", g: "go to", r: "e iku" }],
      tw: [{ w: "去", r: "qù", g: "go" }, { w: "东京", r: "dōngjīng", g: "Tokyo" }],
    }],
  }));
  assert.deepEqual(jp.regions[0].words[0], { w: "東京", g: "Tokyo", r: "tōkyō" });
  assert.equal(jp.regions[0].words[0].n, undefined);
  // Chinese target translation (tw) still gets pinyin spacing + tone numbers
  assert.deepEqual(jp.regions[0].tw[1], { w: "东京", g: "Tokyo", r: "dōng jīng", n: "dong1 jing1" });

  // Explicit sourceLanguage="Japanese" on a kanji-only sign (no kana in original, empty detectedLanguage)
  const jpSign = normalize(JSON.stringify({
    detectedLanguage: "",
    confidence: 0.85,
    regions: [{ kind: "other", original: "東京", translation: "Tokyo", words: [{ w: "東京", g: "Tokyo", r: "tōkyō" }] }],
  }), { sourceLanguage: "Japanese" });
  assert.deepEqual(jpSign.regions[0].words[0], { w: "東京", g: "Tokyo", r: "tōkyō" });
  assert.equal(jpSign.regions[0].words[0].n, undefined);

  // Nit #1 regression: explicit sourceLanguage="Japanese" wins even if model mislabels detectedLanguage="Chinese"
  const jpMisdetected = normalize(JSON.stringify({
    detectedLanguage: "Chinese",
    confidence: 0.85,
    regions: [{ kind: "dialogue", original: "東京", translation: "Tokyo", words: [{ w: "東京", g: "Tokyo", r: "tōkyō" }] }],
  }), { sourceLanguage: "Japanese" });
  assert.deepEqual(jpMisdetected.regions[0].words[0], { w: "東京", g: "Tokyo", r: "tōkyō" });
  assert.equal(jpMisdetected.regions[0].words[0].n, undefined);

  // While sourceLanguage="auto" + detectedLanguage="Chinese" still adds Chinese tone numbers
  const autoZh = normalize(JSON.stringify({
    detectedLanguage: "Chinese",
    confidence: 0.9,
    regions: [{ kind: "dialogue", original: "东京", translation: "Tokyo", words: [{ w: "东京", g: "Tokyo", r: "dōngjīng" }] }],
  }), { sourceLanguage: "auto" });
  assert.deepEqual(autoZh.regions[0].words[0], { w: "东京", g: "Tokyo", r: "dōng jīng", n: "dong1 jing1" });
});

test("prompts treat Chinese (Simplified/Traditional) as first-class languages", () => {
  const simp = buildPrompt("English", "Chinese (Simplified)", true);
  assert.match(simp, /Simplified Chinese characters/);
  assert.match(simp, /"tw"/);
  const trad = buildPrompt("Chinese (Traditional)", "English", true);
  assert.match(trad, /Traditional Chinese characters/);
  assert.match(trad, /tone numbers/);
  assert.doesNotMatch(trad, /"tw"/);
  const auto = buildPrompt("auto", "Spanish", true);
  assert.match(auto, /Hanyu Pinyin/);
  assert.match(auto, /furigana/);
  assert.doesNotMatch(buildPrompt("auto", "Spanish", false), /Pinyin/);
});

test("/api/word returns pinyin with tone numbers for Chinese words", async () => {
  const f = fakeFetch(() => ({ json: { message: { content: JSON.stringify({ word: "朋友", reading: "péngyou", partOfSpeech: "noun", meaning: "friend", examples: [{ text: "他是我的朋友。", translation: "He is my friend." }] }) } } }));
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/word", { word: "朋友", sentence: "你是我的朋友", sourceLanguage: "Chinese (Simplified)", targetLanguage: "English" });
    assert.equal(r.status, 200);
    assert.equal(r.json.reading, "péng you");
    assert.equal(r.json.readingNumbered, "peng2 you5");
    assert.match(f.calls[0].body.messages[0].content, /readingNumbered/);
  } finally { await close(); }
});

test("/api/word does not fabricate Chinese readingNumbered for Japanese kanji words", async () => {
  const f = fakeFetch(() => ({ json: { message: { content: JSON.stringify({ word: "先生", reading: "sensei", partOfSpeech: "noun", meaning: "teacher", examples: [{ text: "先生に聞いた。", translation: "I asked the teacher." }] }) } } }));
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/word", { word: "先生", sentence: "先生は優しいです", sourceLanguage: "Japanese", targetLanguage: "English" });
    assert.equal(r.status, 200);
    assert.equal(r.json.reading, "sensei");
    assert.equal(r.json.readingNumbered, undefined);
    assert.doesNotMatch(f.calls[0].body.messages[0].content, /For Chinese, "reading"/);

    // auto source with Japanese sentence containing kana must also not fabricate readingNumbered
    const r2 = await postJSON(base, "/api/word", { word: "先生", sentence: "先生は優しいです", sourceLanguage: "auto", targetLanguage: "English" });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.reading, "sensei");
    assert.equal(r2.json.readingNumbered, undefined);
  } finally { await close(); }
});

test("live-test regressions: ISO detectedLanguage normalization, kana-only furigana stripping, and hybrid tone-mark+number pinyin", () => {
  // 1) ISO codes from Gemini ("ja", "zh-tw", "en-US") normalize to canonical language names
  const jaIso = normalize(JSON.stringify({
    detectedLanguage: "ja",
    confidence: 1,
    regions: [{
      kind: "dialogue",
      original: "はかせと よばれる",
      translation: "Called professor",
      // 2) Kana-only words where model puts kanji into "k" must NOT keep kanji as furigana!
      words: [
        { w: "はかせ", g: "professor", r: "hakase", k: "博士" },
        { w: "よばれる", g: "called", r: "yobareru", k: "呼ばれる" },
        { w: "博士", g: "professor", r: "hakase", k: "はかせ" },
      ],
    }],
  }));
  assert.equal(jaIso.detectedLanguage, "Japanese");
  assert.equal(jaIso.regions[0].words[0].k, undefined); // kana word must not show kanji as furigana
  assert.equal(jaIso.regions[0].words[1].k, undefined);
  assert.equal(jaIso.regions[0].words[2].k, "はかせ"); // true kanji word keeps kana furigana

  assert.equal(normalize(JSON.stringify({ detectedLanguage: "zh-TW", regions: [] })).detectedLanguage, "Chinese (Traditional)");
  assert.equal(normalize(JSON.stringify({ detectedLanguage: "zh-CN", regions: [] })).detectedLanguage, "Chinese (Simplified)");
  assert.equal(normalize(JSON.stringify({ detectedLanguage: "en-US", regions: [] })).detectedLanguage, "English");

  // 3) Hybrid tone-mark + tone-number pinyin ("huan2 yíng2") must not truncate "yíng2" into "ng2"
  assert.deepEqual(C.numberedSyllables("huan2 yíng2"), ["huan2", "ying2"]);
  assert.deepEqual(C.completeReading({ w: "欢迎", r: "huán yíng", n: "huan2 yíng2" }), {
    w: "欢迎", r: "huán yíng", n: "huan2 ying2",
  });
  assert.equal(C.toZhuyin("huan2 ying2"), "ㄏㄨㄢˊ ㄧㄥˊ");
});

test("romaji corrects split Japanese particles without altering other words", () => {
  const words = [["はは", "haha"], ["は", "ha"], ["へや", "heya"], ["へ", "he"], ["を", "wo"], ["こんにちは", "konnichiwa"]];
  const data = normalize(JSON.stringify({ detectedLanguage: "jpn", regions: [{
    original: "はははへやへをこんにちは", words: words.map(([w, r]) => ({ w, r })),
  }] }));
  assert.deepEqual(data.regions[0].words.map((w) => w.r), ["haha", "wa", "heya", "e", "o", "konnichiwa"]);
});

test("uppercase tone marks and rhotic endings keep pinyin and Zhuyin aligned", () => {
  assert.equal(C.markedToNumbered("Ài Ōu"), "ai4 ou1");
  assert.equal(C.markedToNumbered("Nǎr"), "nar3");
  assert.equal(C.toZhuyin("hua1r nar3 er2"), "ㄏㄨㄚㄦ ㄋㄚㄦˇ ㄦˊ");
  assert.equal(C.completeReading({ w: "哪儿", r: "Nǎr", n: "na3" }).n, "nar3");
});

test("L5 particle correction respects lexical glosses and safely attached particles", () => {
  const words = [
    { w: "は", r: "ha", g: "tooth" }, { w: "は", r: "ha", pos: "noun" },
    { w: "は", r: "ha", pos: "particle" }, { w: "ぼくは", r: "bokuha", g: "I" },
    { w: "には", r: "niha" }, { w: "学校へ", r: "gakkōhe", g: "school + directional particle" },
    { w: "木の葉", r: "konoha" }, { w: "はは", r: "haha", g: "mother" },
    { w: "こんにちは", r: "konnichiha", g: "hello" },
  ];
  const data = normalize(JSON.stringify({ detectedLanguage: "Japanese", regions: [{ original: "例", words }] }));
  assert.deepEqual(data.regions[0].words.map((w) => C.particleReading(w)),
    ["ha", "ha", "wa", "bokuwa", "niwa", "gakkōe", "konoha", "haha", "konnichiha"]);
});

test("L9 adjacent accented vowels split before ér and preserve erhua", () => {
  for (const r of ["nǚér", "nǚ'ér", "NǙÉR"]) {
    const word = C.completeReading({ w: "女儿", r });
    assert.equal(word.n, "nü3 er2");
    assert.equal(C.toZhuyin(word.n), "ㄋㄩˇ ㄦˊ");
  }
  assert.equal(C.markedToNumbered("huār"), "huar1");
});

test("C5 N1 standalone particles default to spoken readings across gloss languages", () => {
  const words = ["subject marker", "is", "marqueur de thème", "Themapartikel", "은/는"]
    .map((g) => ({ w: "は", r: "ha", g }));
  words.push({ w: "へ", r: "he", pos: "postposition", g: "vers" },
    { w: "を", r: "wo", pos: "marker", g: "을/를" });
  const result = normalize(JSON.stringify({ detectedLanguage: "Japanese", regions: [{ original: "例", words }] }));
  assert.deepEqual(result.regions[0].words.map((w) => w.r), ["wa", "wa", "wa", "wa", "wa", "e", "o"]);
  for (const [w, r, g] of [["は", "ha", "tooth"], ["は", "ha", "leaf"], ["は", "ha", "刃"],
    ["へ", "he", "flatulence"], ["を", "wo", "letter"]]) {
    assert.equal(C.particleReading({ w, r, g }), r);
    assert.equal(C.particleReading({ w, r, partOfSpeech: "noun" }), r);
  }
});

test("C5 L5 attached particles require a safe stem or explicit particle data", () => {
  for (const [w, r, g, expected] of [
    ["そらへ", "sorahe", "to the sky", "sorae"], ["むらへ", "mura he", "to the village", "mura e"],
    ["きみは", "kimiha", "you", "kimiwa"], ["おれは", "oreha", "I", "orewa"],
    ["はは", "haha", "mother", "haha"], ["このは", "konoha", "leaf", "konoha"],
    ["ふたば", "futaba", "sprout", "futaba"], ["へのへ", "henohe", "", "henohe"],
  ]) assert.equal(C.particleReading({ w, r, g }), expected);
  assert.equal(C.particleReading({ w: "そらへ", r: "sorahe", pos: "proper noun" }), "sorahe");
});

test("C5 L9 mixed marked and numbered syllables preserve independent ér in 幼儿", () => {
  for (const reading of ["yòu er2", "you4 ér", "you4ér", "yòuer2", "yòu'ér2", "YÒU ÉR2"]) {
    assert.deepEqual(C.numberedSyllables(reading), ["you4", "er2"]);
    const word = C.completeReading({ w: "幼儿", r: reading });
    assert.equal(word.n, "you4 er2");
    assert.equal(word.r, "yòu ér");
    assert.equal(C.toZhuyin(word.n), "ㄧㄡˋ ㄦˊ");
  }
  for (const n of ["you4 ér", "yòu er2", "you4", "your4", "you4 r5"]) {
    const raw = { detectedLanguage: "Chinese", regions: [{ original: "幼儿", words: [{ w: "幼儿", r: "yòuér", n }] }] };
    assert.equal(normalize(JSON.stringify(raw)).regions[0].words[0].n, "you4 er2");
  }
  assert.equal(C.completeReading({ w: "花儿", r: "huār", n: "hua1 r5" }).n, "huar1");
  assert.equal(C.completeReading({ w: "女兒", r: "nǚér", n: "nü3 ér" }).n, "nü3 er2");
});
