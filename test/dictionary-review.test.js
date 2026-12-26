// Every example of the independent review in issue 16 (batch D2), in the order of the report.
// Each runs on the hand-written excerpt and, if they are installed, on the full dictionaries.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");
const { execFile } = require("node:child_process");
const { Dictionaries, FILES } = require("../lib/dictionary");
const { tempDir, buildChinese, buildJapanese, CEDICT } = require("./dictionary-fixtures");
const { startApp, postJSON, fakeFetch } = require("./helpers");
const Anki = require("../public/anki.js");
const Chinese = require("../public/chinese.js");

const installed = path.join(__dirname, "..", ".cache", "dictionaries");
const quiet = { error() {} };
function each(name, run) {
  test(name, async (t) => {
    const dir = tempDir(t);
    buildChinese(dir);
    buildJapanese(dir);
    await run(new Dictionaries({ dir, log: quiet }), t);
  });
  const full = Object.values(FILES).every((f) => fs.existsSync(path.join(installed, f)));
  test(name + " (full dictionaries)", { skip: !full && "run scripts/build-dictionaries.cjs first" }, (t) => run(new Dictionaries({ dir: installed, log: quiet }), t));
}

const japanese = async (d, words, targetLanguage = "English") => (await d.annotate({ detectedLanguage: "Japanese", regions: [{ kind: "dialogue", original: "…", translation: "", words,
  vocab: words.map((w) => ({ term: w.w, reading: w.r || w.k || "", meaning: w.g || "", partOfSpeech: w.pos || "" })) }] }, { targetLanguage })).regions[0];
const chinese = async (d, pairs) => (await d.annotate({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: pairs.map(([w]) => w).join(""), translation: "",
  words: pairs.map(([w, r]) => ({ w, r })), vocab: pairs.map(([term, reading]) => ({ term, reading, meaning: "" })) }] }, { targetLanguage: "English" })).regions[0];

each("H1: a possible name gets no other reading, no link and no marker", async (d) => {
  const names = [["みずは", "mizuha", "Mizuha"], ["おとは", "otoha", "Otoha"], ["明", "Akira", "Akira", "あきら"], ["一", "Hajime", "Hajime", "はじめ"], ["歩", "Ayumi", "Ayumi", "あゆみ"]];
  for (const [w, r, name, k] of names) {
    for (const g of [name, "", "(name)", "a girl's name", "Misty", name + " (topic)", name.toLowerCase() + "!"]) {
      const word = { w, r, g, ...(k ? { k } : {}) };
      const region = await japanese(d, [word]);
      assert.deepEqual(region.words, [word], `${w} ${g}`);
      assert.deepEqual([region.vocab[0].reading, region.vocab[0].dict], [r, undefined], `${w} ${g} chip`);
      const answer = { word: w, reading: r, meaning: g || "The person who speaks here.", partOfSpeech: "proper noun" };
      for (const partOfSpeech of ["proper noun", "noun", ""]) {
        assert.deepEqual(await d.annotateWord({ ...answer, partOfSpeech }, { word: w, sourceLanguage: "Japanese", targetLanguage: "English" }), { ...answer, partOfSpeech });
      }
    }
  }
});

each("H2: no dictionary form if more than one verb is possible", async (d) => {
  const cases = { われた: ["broke", "was divided", "could break", "split"], おれた: ["broke", "folded", "could fold"], きれた: ["was cut", "expired", "could cut"],
    かれた: ["withered", "was mowed", "could mow"], たてた: ["built", "stood up", "could stand"] };
  for (const [w, glosses] of Object.entries(cases)) {
    for (const g of [...glosses, ""]) assert.equal((await japanese(d, [{ w, g }])).words[0].dict, undefined, `${w} ${g}`);
    for (const g of glosses) assert.equal((await d.annotateWord({ word: w, meaning: g }, { word: w, sourceLanguage: "Japanese", targetLanguage: "English" })).dict, undefined);
  }
  assert.equal((await japanese(d, [{ w: "いった", g: "went" }])).words[0].dict.form, "いく");
  // The same letters are no evidence in another language.
  for (const language of ["Spanish", "French", "German", "Chinese (Simplified)"]) assert.equal((await japanese(d, [{ w: "いった", g: "went" }], language)).words[0].dict, undefined, language);
});

each("H2: a verb with its own entry is not the causative of another verb", async (d) => {
  for (const [w, form] of [["動かすと", "動かす"], ["動かす", undefined], ["動かした", undefined], ["うごかすと", "うごかす"], ["動いた", "動く"]]) {
    assert.equal((await japanese(d, [{ w, g: "moved" }])).words[0].dict?.form, form, w);
  }
});

each("H3: local pinyin only for one possible reading", async (d) => {
  const supplied = async (text, translation = "") => (await d.annotate({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: text, translation }] }, { targetLanguage: "English" }))
    .regions[0].words.map((w) => [w.w, w.r]);
  for (const ch of "还中和好着看区仇") assert.deepEqual(await supplied(ch), [[ch, ""]], ch);
  assert.deepEqual(await supplied("还有"), [["还有", "hái yǒu"]], "a longer word fixes the reading");
  assert.deepEqual(await supplied("都会"), [["都会", ""]], "one word or two words");
  assert.ok((await supplied("会计算")).every(([w, r]) => !w.includes("会") || !r), "会计 and 计算 cross");
  assert.deepEqual(await supplied("货车中 天气", "In the truck. Weather"), [["货车", "huò chē"], ["中", "zhōng"], ["天气", "tiān qì"]]);
  assert.deepEqual(await supplied("货车中 天气", "Weather"), [["货车", "huò chē"], ["中", ""], ["天气", "tiān qì"]]);
  assert.deepEqual((await supplied("没有中", "He did not win.")).at(-1), ["中", ""]);
});

test("H3: a later lookup corrects the saved card", () => {
  const region = { original: "仇来了", translation: "Qiu is here" };
  const entry = { src: "Chinese (Simplified)", at: 1 };
  for (const token of [{ w: "仇", g: "", r: "", local: true }, { w: "仇", g: "", r: "chóu", n: "chou2", local: true }]) {
    region.words = [token];
    const saved = Anki.normalizeCard(Anki.gameCard(token, region, entry));
    const other = Anki.normalizeCard({ term: "仇", reading: "chóu", example: "another line" });
    const item = Anki.gameCard(token, region, entry, { word: "仇", reading: "Qiú", readingNumbered: "qiu2", meaning: "a surname" });
    const [kept, fixed] = Anki.correctCard([other, saved], item);
    assert.deepEqual(kept, other, "a card of another line stays");
    assert.deepEqual([fixed.reading, fixed.exampleReading, fixed.localReading, fixed.at], ["Qiú", "Qiú", undefined, saved.at]);
    assert.equal(Anki.correctCard([fixed], item), null);
  }
  const model = Anki.normalizeCard({ term: "仇", reading: "chóu", example: region.original });
  assert.equal(Anki.correctCard([model], { ...model, reading: "Qiú" }), null, "a reading of the model is never replaced");
});

function page(lang = "en") {
  const window = { LingoChinese: Chinese, LingoAnki: Anki, Lingo: { readingFor: (w) => w.r } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "public", "dictionary.js"), "utf8"),
    { window, document: { documentElement: { lang }, querySelectorAll: () => [] } });
  return window.LingoDictionary;
}

each("H4: the grammar line keeps negation and tense, and claims nothing uncertain", async (d) => {
  const line = async (w, lang, g = "") => page(lang).grammarLine((await japanese(d, [{ w, g }])).words[0].dict.grammar || []);
  assert.equal(await line("食べさせられませんでした"), "polite negative past, せる・させる, られる");
  assert.equal(await line("書かれていません"), "polite negative, れる・られる, ている");
  assert.equal(await line("借りられませんでした"), "polite negative past, られる");
  assert.equal(await line("行かれた"), "past, れる・られる");
  assert.equal(await line("結婚している"), "ている");
  assert.equal(await line("食べました"), "polite past");
  assert.equal(await line("食べました", "es"), "cortés, pasado");
  assert.equal(await line("食べさせられませんでした", "es"), "cortés, negativo, pasado, せる・させる, られる");
  const { grammarLine } = page();
  assert.equal(grammarLine(["-ます", "an unknown rule", "-た"]), "", "no half line");
  assert.equal(grammarLine(["negative", "-ん"]), "", "two negations");
  assert.equal(grammarLine(["constructor", 5]), "");
});

each("M1: correct tone changes across words and on the chips", async (d) => {
  for (const pairs of [[["听", "tīng"], ["一", "yi"], ["听", "tīng"]], [["听一听", "tīng yi tīng"]], [["听", "tīng"], ["一听", "yì tīng"]], [["想", "xiǎng"], ["一", "yi"], ["想", "xiang"]],
    [["想一想", "xiǎng yi xiǎng"]], [["肯", "kěn"], ["不", "bu"], ["肯", "kěn"]], [["肯不肯", "kěn bu kěn"]], [["会", "huì"], ["不", "bu"], ["会", "huì"]], [["会不会", "huì bú huì"]],
    [["很", "hén"], ["好", "hǎo"]], [["我", "wó"], ["很", "hén"], ["好", "hǎo"]], [["你", "ní"], ["想", "xiǎng"]]]) {
    const { words, vocab } = await chinese(d, pairs);
    assert.deepEqual([...words, ...vocab].filter((w) => w.dict), [], pairs.join(" "));
  }
  for (const pairs of [[["很", "hén"], ["看", "kàn"]], [["听", "tíng"], ["一", "yi"], ["听", "tīng"]]]) {
    const { words, vocab } = await chinese(d, pairs);
    assert.ok(words[0].dict && vocab[0].dict, "a wrong tone is still found: " + pairs[0]);
  }
  const { dict } = await d.annotateWord({ word: "很", reading: "hén" }, { word: "很", sentence: "我很好", sourceLanguage: "Chinese (Simplified)" });
  assert.equal(dict, undefined);
});

each("M2: a dispute shows the form that disagrees", async (d) => {
  const { words: [weather] } = await d.annotate({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: "天气", translation: "",
    words: [{ w: "天气", r: "tiān qì", n: "tian1 qi1" }] }] }, {}).then((x) => x.regions[0]);
  assert.deepEqual(weather.dict, { readings: ["tian1 qi4"], field: "n" });
  assert.equal(Anki.disputed(Anki.wordView(weather)), "tian1 qi1 ≠ tian1 qi4");
  const { words } = await japanese(d, [{ w: "友達", k: "ともだち", r: "yuutachi", g: "friend" }, { w: "友達", k: "ゆうたち", r: "tomodachi", g: "friend" }]);
  assert.deepEqual(words.map((w) => Anki.disputed(Anki.wordView(w))), ["ともだち", "ゆうたち ≠ ともだち"]);
  for (const word of [weather, ...words]) {
    for (const aids of [{}, { zh: "zhuyin", ja: "romaji" }]) {
      let line;
      const dictionary = shownIn((text) => { line = text; });
      dictionary.show({ parentElement: { querySelectorAll: () => [] }, after: () => {} }, word, aids);
      const [, ai, listed] = /^AI: (.+) · Dictionary: (.+)$/.exec(line);
      assert.notEqual(ai, listed, line);
    }
  }
});
function shownIn(write) {
  const window = { LingoChinese: Chinese, LingoAnki: Anki };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "public", "dictionary.js"), "utf8"), { window,
    document: { documentElement: { lang: "en" }, querySelectorAll: () => [], createElement: () => ({ set textContent(v) { write(v); } }) } });
  return window.LingoDictionary;
}

test("M3: the game page, the panel and Anki use one view of a word", () => {
  const answer = { word: "箱子", reading: "xiāng zi", readingNumbered: "xiang1 zi5" };
  const wrong = { w: "箱子", r: "xiāng zǐ", n: "xiang1 zi3", dict: { readings: ["xiāng zi"] } };
  const view = Anki.wordView(wrong, answer);
  assert.deepEqual([view.r, view.readings], ["xiāng zǐ", ["xiāng zi"]], "the line and its marker stay");
  const disputedAnswer = { ...answer, reading: "xiàng zi", dict: { readings: ["xiāng zi"] } };
  assert.deepEqual(Anki.wordView({ w: "箱子", r: "xiāng zi" }, disputedAnswer).readings, [], "the reading of the lookup is not shown, so neither is its dispute");
  const taken = Anki.wordView({ w: "箱子", r: "", local: true }, disputedAnswer);
  assert.deepEqual([taken.r, taken.readings], ["xiàng zi", ["xiāng zi"]]);
  assert.equal(Anki.wordView({ w: "行きました" }, { word: "行く", reading: "iku" }).r, "", "the reading of another form");
  for (const file of ["app.js", "panel.js"]) {
    const text = fs.readFileSync(path.join(__dirname, "..", "public", file), "utf8");
    assert.match(text, /LingoDictionary\.show\(head, \w+, aids\(\), d\)/);
    assert.match(text, /LingoDictionary\.reading\(\w+, aids\(\), d\)/);
    assert.doesNotMatch(text, /\.dict\b/, file + " has no rule of its own");
  }
});

each("M4: the reading chooses the entry before the meaning", async (d) => {
  const entry = async (word) => (await japanese(d, [word])).words[0].dict.entry;
  const [enter, need, unknown] = [await entry({ w: "入った", k: "はいった", g: "was needed" }), await entry({ w: "入った", k: "いった", g: "entered" }), await entry({ w: "入った", g: "entered" })];
  assert.ok(enter && need);
  assert.notEqual(enter, need);
  assert.equal(await entry({ w: "入った", r: "haitta", g: "went in" }), enter);
  assert.equal(unknown, undefined, "no entry without a reading");
});

// 120 sentences by an author who did not know the rules. A missing link or marker is acceptable, a wrong one is not.
const sentences = require("./dictionary-sentences.json");
const hasFull = Object.values(FILES).every((f) => fs.existsSync(path.join(installed, f)));
const plain = (region) => JSON.stringify(region, (key, value) => (key === "dict" ? undefined : value));
const letters = (reading) => reading.normalize("NFC").toLowerCase().replace(/[^\p{L}]/gu, "");

test("unseen Chinese sentences: no false marker, no changed reading, no wrong pinyin", { skip: !hasFull && "run scripts/build-dictionaries.cjs first" }, async () => {
  const d = new Dictionaries({ dir: installed, log: quiet });
  let found = 0;
  for (const { text, translation, words, mistake } of sentences.chinese) {
    const annotate = async (region) => (await d.annotate({ detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: text, translation, ...region }] }, { targetLanguage: "English" })).regions[0];
    for (const field of ["r", "c"]) {
      const region = await annotate({ words: words.map((w) => ({ w: w.w, r: w[field], g: w.g })), vocab: words.map((w) => ({ term: w.w, reading: w[field], meaning: w.g })) });
      assert.deepEqual([...region.words, ...region.vocab].filter((w) => w.dict), [], text);
    }
    // Compare per run of characters, because the dictionary can divide the words in another place.
    const truth = ["c", "r"].map((field) => words.flatMap((w) => {
      const syllables = w[field].split(" ").flatMap((x) => (/.r$/.test(x) ? [x.slice(0, -1), "r"] : [x]));
      return [...w.w].filter(Chinese.isHan).map((ch, i) => ch + letters(syllables[i]));
    }));
    const supplied = (await annotate({})).words.flatMap((w) => [...w.w].map((ch, i) => ch + (w.r ? letters(w.r.split(" ")[i]) : "?")));
    // CC-CEDICT gives 后面 the optional neutral tone.
    supplied.forEach((x, i) => assert.ok(x.endsWith("?") || truth.some((t) => t[i] === x) || x === "面mian", `${text} ${x} ${truth[0][i]}`));
    const wrong = await annotate({ words: words.map((w, i) => ({ w: w.w, r: i === mistake.i ? mistake.r : w.r, g: w.g })) });
    if (wrong.words[mistake.i].dict) found++;
  }
  assert.ok(found >= 37, `${found} of 40 mistakes found`);
});

test("unseen Japanese sentences: no wrong dictionary form, no false marker, no changed reading", { skip: !hasFull && "run scripts/build-dictionaries.cjs first" }, async () => {
  const d = new Dictionaries({ dir: installed, log: quiet });
  let linked = 0;
  for (const { text, words } of [...sentences.japanese, ...sentences.japaneseSecond]) {
    for (const [language, gloss] of [["English", (w) => w.g], ["Spanish", () => ""]]) {
      const input = words.map((w) => ({ w: w.w, r: w.r, ...(w.k ? { k: w.k } : {}), g: gloss(w) }));
      const region = await japanese(d, input, language);
      assert.equal(plain(region.words), JSON.stringify(input), text);
      for (const [i, w] of words.entries()) {
        const lookup = await d.annotateWord({ word: w.w, reading: w.r, meaning: gloss(w) }, { word: w.w, sentence: text, sourceLanguage: "Japanese", targetLanguage: language });
        for (const { dict } of [region.words[i], region.vocab[i], lookup]) {
          assert.equal(dict?.readings, undefined, `${text} ${w.w}`);
          if (dict?.form) assert.equal(dict.form, w.form.normalize("NFKC"), `${text} ${w.w}`);
        }
        if (region.words[i].dict?.form && language === "English") linked++;
      }
    }
  }
  assert.ok(linked >= 116, `${linked} words linked`);
});

// ---- Build and installation
const script = path.join(__dirname, "..", "scripts", "build-dictionaries.cjs");
const build = (args, env) => new Promise((resolve) => execFile(process.execPath, [script, ...args], { env: { PATH: process.env.PATH, ...env } },
  (error, stdout, stderr) => resolve({ code: error ? error.code : 0, out: stdout + stderr })));
const cedict = (declared) => `#! entries=${declared}\n#! date=2026-03-03T00:00:00Z\n` + CEDICT;
const total = CEDICT.trim().split("\n").length - 1;
const jmdict = (n) => `{\n"dictDate": "2026-04-04",\n"words": [\n` + Array.from({ length: n }, (_, i) => JSON.stringify({ id: String(i), kanji: [], kana: [{ common: true, text: "か" + "な".repeat(i), tags: [], appliesToKanji: ["*"] }],
  sense: [{ partOfSpeech: ["n"], misc: [], gloss: [{ text: "x" }] }] })).join(",\n") + "]\n}";

test("M5: an incomplete dictionary file never replaces a good index", async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "input");
  const env = { DICTIONARY_DIR: path.join(dir, "out"), JMDICT_MIN_ENTRIES: "3" };
  const index = (lang) => fs.readFileSync(path.join(env.DICTIONARY_DIR, FILES[lang]), "utf8");
  fs.writeFileSync(file, zlib.gzipSync(cedict(total)));
  assert.equal((await build(["zh", file], env)).code, 0);
  const good = index("zh");
  assert.match(good, new RegExp(`^# original: ${total} entries, \\d+ bytes, SHA-256 [0-9a-f]{64}$`, "m"));
  const lines = cedict(total).trim().split("\n");
  const bad = [cedict(total + 1), lines.slice(0, -1).join("\n") + "\n", zlib.gzipSync(cedict(total)).subarray(0, -200), CEDICT, "PK\u0003\u0004", ""];
  for (const text of bad) {
    fs.writeFileSync(file, text);
    assert.equal((await build(["zh", file], env)).code, 1);
    assert.equal(index("zh"), good);
  }
  fs.writeFileSync(file, jmdict(4));
  assert.equal((await build(["ja", file], env)).code, 0);
  const goodJapanese = index("ja");
  for (const text of [jmdict(2), jmdict(4).slice(0, -3), jmdict(4).slice(0, -40), jmdict(5).split("\n").slice(0, -2).join("\n"), zlib.gzipSync(jmdict(4)).subarray(0, -9)]) {
    fs.writeFileSync(file, text);
    assert.equal((await build(["ja", file], env)).code, 1, JSON.stringify(text.slice(-30)));
    assert.equal(index("ja"), goodJapanese);
  }
  assert.deepEqual(fs.readdirSync(env.DICTIONARY_DIR).sort(), ["NOTICES.txt", ...Object.values(FILES)].sort(), "no temporary file is left");
});

test("M5, M7: JMdict is checked against the size and SHA-256 of its release; CC-CEDICT is never downloaded", async (t) => {
  const dir = tempDir(t);
  const data = zlib.gzipSync(jmdict(4));
  const right = { size: data.length, digest: "sha256:" + crypto.createHash("sha256").update(data).digest("hex") };
  let asset;
  const server = http.createServer((req, res) => (req.url === "/file" ? res.end(data)
    : res.end(JSON.stringify({ assets: [{ name: "jmdict-eng-1.0.json.tgz", browser_download_url: `http://127.0.0.1:${server.address().port}/file`, ...asset }] }))));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = { DICTIONARY_DIR: dir, JMDICT_MIN_ENTRIES: "3", JMDICT_RELEASE_URL: `http://127.0.0.1:${server.address().port}/` };
  for (const wrong of [{ ...right, digest: undefined }, { ...right, digest: "sha256:" + "0".repeat(64) }, { ...right, size: data.length + 1 }, { ...right, size: data.length - 1 }]) {
    asset = wrong;
    assert.equal((await build(["ja"], env)).code, 1);
    assert.equal(fs.existsSync(path.join(dir, FILES.ja)), false);
  }
  asset = right;
  const both = await build([], env);
  assert.equal(both.code, 0, both.out);
  assert.match(both.out, /cc-cedict\.tsv: not changed\. Download CC-CEDICT in your browser[^]*jmdict\.tsv: 4 keys/);
  const chinese = await build(["zh"], env);
  assert.deepEqual([chinese.code, /in your browser from https:\/\/www\.mdbg\.net/.test(chinese.out)], [1, true]);
  assert.doesNotMatch(fs.readFileSync(script, "utf8"), /mdbg\.net\/chinese\/export/);
});

test("M6: a damaged index or a failed check never costs the translation", async (t) => {
  const dir = tempDir(t);
  const reply = { detectedLanguage: "Chinese (Simplified)", regions: [{ kind: "dialogue", original: "箱子", translation: "Box", words: [{ w: "箱子", r: "xiāng zǐ" }] }], word: "箱子", reading: "xiāng zǐ", meaning: "box" };
  const errors = [];
  const { base, close } = await startApp({ env: { DICTIONARY_DIR: dir }, log: { error: (m) => errors.push(m) }, fetchImpl: fakeFetch(() => ({ json: { message: { content: JSON.stringify(reply) } } })) });
  t.after(close);
  const both = async () => {
    const translated = await postJSON(base, "/api/translate", { imageBase64: "AAAA", sourceLanguage: "auto", targetLanguage: "English", learn: true });
    const word = await postJSON(base, "/api/word", { word: "箱子", sourceLanguage: "Chinese (Simplified)" });
    assert.deepEqual([translated.status, word.status], [200, 200]);
    return [translated.json.regions[0].words[0].dict, word.json.dict];
  };
  const file = buildChinese(dir);
  assert.ok((await both()).every(Boolean));
  const good = fs.readFileSync(file);
  const flipped = Buffer.from(good);
  flipped[flipped.lastIndexOf("箱子") + 8] ^= 1;
  for (const [i, bytes] of [flipped, good.subarray(0, good.length >> 1), Buffer.alloc(9000), Buffer.alloc(0)].entries()) {
    fs.writeFileSync(file, bytes);
    fs.utimesSync(file, 1000 + i, 1000 + i);
    assert.deepEqual(await both(), [undefined, undefined]);
  }
  assert.equal(errors.length, 4, "each damaged file is reported once");
  const d = new Dictionaries({ dir, log: quiet });
  d.open = async () => ({ dictionary: new Proxy({}, { get() { throw new Error("broken"); } }) });
  const data = { detectedLanguage: "Chinese (Simplified)", regions: reply.regions };
  assert.equal(await d.annotate(data, {}), data);
  assert.equal(await d.annotateWord(reply, { sourceLanguage: "Japanese" }), reply);
});

test("licence notices travel with the indexes", async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "input");
  fs.writeFileSync(file, cedict(total));
  assert.equal((await build(["zh", file], { DICTIONARY_DIR: dir })).code, 0);
  const notices = fs.readFileSync(path.join(dir, "NOTICES.txt"), "utf8");
  for (const text of ["CC-CEDICT", "MDBG", "Paul Andrew Denisowski", "https://creativecommons.org/licenses/by-sa/4.0/", "JMdict", "James William Breen", "Electronic Dictionary Research and Development Group",
    "https://www.edrdg.org/edrdg/licence.html", "https://github.com/scriptin/jmdict-simplified", "Changes:", "without any warranty"]) assert.ok(notices.replace(/\s+/g, " ").includes(text), text);
});
