// Client-side helper regression tests (lingo-common.js toneReading + speaker config refresh).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Chinese = require("../public/chinese.js");
const Anki = require("../public/anki.js");

function loadLingo(extraGlobals = {}) {
  const mkNode = (tag) => ({
    tagName: tag, className: "", textContent: "", children: [],
    addEventListener(event, callback) { this[event] = callback; },
    append(...nodes) { this.children.push(...nodes); },
  });
  const sandbox = {
    location: { search: "", hostname: "localhost", origin: "http://localhost:3000" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { createElement: mkNode, createTextNode: (t) => ({ nodeType: 3, textContent: t }) },
    LingoChinese: Chinese,
    URL, URLSearchParams, LingoAnki: Anki,
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/lingo-common.js"), "utf8"), sandbox);
  return sandbox.Lingo;
}

test("Lingo.toneReading colors unspaced marked pinyin syllables", () => {
  const Lingo = loadLingo();
  const node = Lingo.toneReading("kāishǐ", "kai1 shi3", true, false);
  const spans = node.children.filter((c) => c.tagName === "span");
  assert.equal(spans.length, 2);
  assert.deepEqual(spans.map((s) => [s.className, s.textContent]), [["t1", "kāi"], ["t3", "shǐ"]]);
});

test("Lingo.createSpeaker reads updated voice and serverHasTts dynamically", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, blob: async () => new Blob([Buffer.alloc(4)]) };
  };
  const fakeUrl = { createObjectURL: () => "blob:fake", revokeObjectURL() {} };
  const fakeAudio = class { constructor(u) { this.u = u; } pause() {} async play() {} };
  let serverTts = false;
  let voice = "Kore";
  let spokeBrowser = 0;
  const Lingo = loadLingo({
    fetch: fakeFetch,
    URL: fakeUrl,
    Audio: fakeAudio,
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    speechSynthesis: { cancel() {}, speak() { spokeBrowser++; } },
  });
  const speaker = Lingo.createSpeaker({
    getEngine: () => "auto",
    getVoice: () => voice,
    serverHasTts: () => serverTts,
  });

  // Before Gemini key is configured -> browser fallback
  assert.equal(await speaker.say("你好", "Chinese (Simplified)"), "browser");
  assert.equal(spokeBrowser, 1);
  assert.equal(calls.length, 0);

  // After main tab updates config (key added + voice changed to Puck) -> Gemini TTS with Puck
  serverTts = true;
  voice = "Puck";
  assert.equal(await speaker.say("你好", "Chinese (Simplified)"), "gemini");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.voice, "Puck");

  // A saved card keeps its own voice even after a settings change.
  assert.equal(await speaker.say("你好", "Chinese (Simplified)", "Kore"), "gemini");
  assert.deepEqual(calls[1].body, { text: "你好", language: "Chinese (Simplified)", voice: "Kore" });
});

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test("Lingo.uuid generates valid RFC 4122 v4 UUIDs with randomUUID, getRandomValues, and fallback", () => {
  // 1) crypto.randomUUID present
  const L1 = loadLingo({ crypto: { randomUUID: () => "12345678-1234-4123-8123-123456789abc" } });
  assert.equal(L1.uuid(), "12345678-1234-4123-8123-123456789abc");

  // 2) crypto.randomUUID undefined -> crypto.getRandomValues fallback
  let grvCalled = 0;
  const L2 = loadLingo({
    crypto: {
      getRandomValues(arr) {
        grvCalled++;
        for (let i = 0; i < arr.length; i++) arr[i] = (i * 17 + 5) & 0xff;
        return arr;
      },
    },
  });
  const id2 = L2.uuid();
  assert.equal(grvCalled, 1);
  assert.match(id2, UUID_V4_RE);

  // 3) no crypto at all -> non-throwing fallback still valid RFC 4122 v4
  const L3 = loadLingo({ crypto: undefined });
  const id3 = L3.uuid();
  assert.match(id3, UUID_V4_RE);
});

test("Lingo.copyText uses navigator.clipboard in secure context and falls back to execCommand('copy')", async () => {
  // 1) Secure context with navigator.clipboard.writeText
  let written = "";
  const L1 = loadLingo({
    isSecureContext: true,
    navigator: { clipboard: { writeText: async (s) => { written = s; } } },
  });
  assert.equal(await L1.copyText("http://192.168.1.20:3000/panel?code=K7QM"), true);
  assert.equal(written, "http://192.168.1.20:3000/panel?code=K7QM");

  // 2) Insecure LAN context where navigator.clipboard is undefined -> textarea + document.execCommand('copy')
  const appended = [];
  const removed = [];
  let copiedVal = "";
  const doc = {
    body: {
      appendChild(n) { appended.push(n); },
      removeChild(n) { removed.push(n); },
    },
    createElement(tag) {
      return {
        tagName: tag, value: "", style: {}, attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        focus() {},
        select() { copiedVal = this.value; },
        setSelectionRange() {},
      };
    },
    execCommand(cmd) { return cmd === "copy" && copiedVal.length > 0; },
  };
  const L2 = loadLingo({ isSecureContext: false, navigator: {}, document: doc });
  assert.equal(await L2.copyText("node server.js"), true);
  assert.equal(copiedVal, "node server.js");
  assert.equal(appended.length, 1);
  assert.equal(removed.length, 1);

  // 3) execCommand('copy') throws -> still removes the temporary <textarea> in finally and returns false
  const appendedThrow = [];
  const removedThrow = [];
  const docThrow = {
    body: {
      appendChild(n) { appendedThrow.push(n); },
      removeChild(n) { removedThrow.push(n); },
    },
    createElement(tag) {
      return {
        tagName: tag, value: "", style: {},
        setAttribute() {}, focus() {}, select() {}, setSelectionRange() {},
      };
    },
    execCommand() { throw new Error("copy blocked"); },
  };
  const LThrow = loadLingo({ isSecureContext: false, navigator: {}, document: docThrow });
  assert.equal(await LThrow.copyText("should clean up"), false);
  assert.equal(appendedThrow.length, 1);
  assert.equal(removedThrow.length, 1);
  assert.equal(removedThrow[0], appendedThrow[0]);

  // 4) Neither available -> returns false without throwing
  const L3 = loadLingo({ isSecureContext: false, navigator: {}, document: {} });
  assert.equal(await L3.copyText("nope"), false);
});

test("Lingo.isInsecureLan and Lingo.capabilities guard restricted APIs safely", () => {
  const L1 = loadLingo({ isSecureContext: false, location: { protocol: "http:", hostname: "192.168.1.50" }, navigator: {}, crypto: {} });
  assert.equal(L1.isInsecureLan(), true);
  assert.deepEqual({ ...L1.capabilities() }, {
    secureContext: false, gamepad: false, wakeLock: false, serviceWorker: false, storage: false, subtle: false, clipboard: false,
  });

  const L2 = loadLingo({ isSecureContext: false, location: { protocol: "http:", hostname: "localhost" }, navigator: {} });
  assert.equal(L2.isInsecureLan(), false);

  const L3 = loadLingo({ isSecureContext: true, location: { protocol: "https:", hostname: "192.168.1.50" }, navigator: { getGamepads: () => [] }, crypto: { subtle: {} } });
  assert.equal(L3.isInsecureLan(), false);
  assert.equal(L3.capabilities().gamepad, true);
  assert.equal(L3.capabilities().subtle, true);
});

test("Lingo.fetchTtsAudio sends cacheOnly: true by default and returns null cleanly on 204 miss (Low #4)", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (body.text === "miss") return { ok: true, status: 204 };
    return {
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === "content-type" ? "audio/wav" : null) },
      arrayBuffer: async () => new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer,
    };
  };
  const Lingo = loadLingo({ fetch: fakeFetch });
  const miss = await Lingo.fetchTtsAudio({ text: "miss" });
  assert.equal(miss, null);
  assert.equal(calls[0].body.cacheOnly, true);

  const hit = await Lingo.fetchTtsAudio({ text: "你好", voice: "Kore", language: "Chinese (Simplified)" });
  assert.equal(hit.type, "audio/wav");
  assert.equal(hit.bytes.length, 4);
  assert.equal(calls[1].body.cacheOnly, true);
});

test("Lingo.voiceLang recognizes ISO language codes as well as full language names", () => {
  const Lingo = loadLingo();
  assert.equal(Lingo.voiceLang("ja"), "ja-JP");
  assert.equal(Lingo.voiceLang("Japanese"), "ja-JP");
  assert.equal(Lingo.voiceLang("zh-TW"), "zh-TW");
  assert.equal(Lingo.voiceLang("zh-CN"), "zh-CN");
  assert.equal(Lingo.voiceLang("en"), "en-US");
  assert.equal(Lingo.voiceLang("ko"), "ko-KR");
});

test("reading lines keep punctuation beside its word and respect Japanese word boundaries", () => {
  const Lingo = loadLingo();
  const text = (node) => node.children?.length ? node.children.map(text) : node.textContent;
  const line = (original, ...words) => {
    const row = { children: [], append(...nodes) { this.children.push(...nodes.map(text)); } };
    Lingo.appendWords(row, original, words.map((w) => ({ w })), (w, { open, close }) => ({ textContent: open + "[" + w.w + "]" + close }));
    return row.children;
  };
  assert.deepEqual(line("「花儿，哪儿？」", "花儿", "哪儿"), ["「[花儿]，", "[哪儿]？」"], "marks touch their word");
  assert.deepEqual(line("走。「来……！」", "走", "来"), ["[走]。", "「[来]……！」"]);
  assert.deepEqual(line("A 100 B", "A", "B"), ["[A]", "100", "[B]"], "text without a word keeps its place");
  assert.equal(Lingo.readingFor({ w: "哪儿", n: "nar3" }, { zh: "zhuyin" }), "ㄋㄚㄦˇ");
  assert.equal(Lingo.readingFor({ w: "は", r: "ha" }, { ja: "romaji" }), "ha", "the page corrects nothing");
  assert.equal(Lingo.readingFor({ w: "東京", r: "tōkyō" }, { ja: "furigana" }), "", "a gap, no romaji");
  assert.equal(Lingo.readingFor({ w: "東京", k: "とうきょう" }, { ja: "romaji" }), "");
  assert.equal(Lingo.readingFor({ w: "안녕", r: "annyeong" }, { ja: "furigana" }), "annyeong");
  assert.equal(Lingo.readingFor({ w: "はな", r: "hana" }, { ja: "romaji" }), "hana");
});

test("voice locale aliases match the server including Hong Kong and Singapore", () => {
  const Lingo = loadLingo();
  for (const [alias, voice] of Object.entries({ jpn: "ja-JP", eng: "en-US", spa: "es-ES", kor: "ko-KR",
    "en-US": "en-US", "es-MX": "es-ES", "pt-BR": "pt-PT", "zh-SG": "zh-CN", zh_HK: "zh-TW" })) {
    assert.equal(Lingo.voiceLang(alias), voice);
  }
});

test("billing errors retain the server link and TTS still falls back to browser speech", async () => {
  const billingUrl = "https://aistudio.google.com/projects?project=demo";
  const error = { code: "gemini_billing", billingUrl };
  let info, spoken;
  const Lingo = loadLingo({
    fetch: async () => ({ ok: false, status: 402, json: async () => error }),
    SpeechSynthesisUtterance: class {},
    speechSynthesis: { cancel() {}, speak(u) { spoken = u.lang; } },
  });
  assert.equal(Lingo.billingUrl({ ...error, billingUrl: "https://aistudio.google.com.invalid" }), "");
  for (const path of ["/api/word", "/api/ask"]) {
    await assert.rejects(Lingo.postJSON(path, {}), (e) => Lingo.billingUrl(e) === billingUrl);
  }
  const speaker = Lingo.createSpeaker({ getEngine: () => "gemini", onInfo: (e) => { info = e; } });
  assert.equal(await speaker.say("Hi", "eng"), "browser");
  assert.equal(spoken, "en-US");
  assert.equal(Lingo.billingUrl(info), billingUrl);
});

test("original-first stages keep readings, speaker translations, glosses and meanings out until revealed", () => {
  const Lingo = loadLingo();
  const data = { regions: [
    { kind: "speaker", original: "A", translation: "speaker meaning" },
    { kind: "dialogue", original: "水！", translation: "water", words: [{ w: "水", r: "shuǐ", n: "shui3", g: "hint" }] },
  ] };
  let stage = 0;
  const render = () => {
    const out = Lingo.el("div");
    Lingo.renderDialogue(out, data, { stage, aids: { zh: "pinyin" }, t: (key) => key,
      reveal: () => { stage++; },
      card: (r, speaker) => Lingo.el("div", "", r.translation + " " + speaker.translation) });
    return out.children[0];
  };
  const text = (node) => node.textContent + (node.children || []).map(text).join("");
  const first = render();
  assert.equal(text(first), "A水！showReading");
  first.click();
  const second = render();
  assert.equal(text(second), "Ashuǐ水！showMeaning");
  second.children.at(-1).click();
  assert.equal(text(render()), "water speaker meaning");
});

test("M2 repeated automatic speech after a billing error falls back silently, manual replay still informs", async () => {
  let warnings = 0, spoken = 0, calls = 0;
  const Lingo = loadLingo({
    fetch: async () => {
      calls++;
      return { ok: false, status: 402, json: async () => ({ code: "gemini_billing" }) };
    },
    SpeechSynthesisUtterance: class {},
    speechSynthesis: { cancel() {}, speak() { spoken++; } },
  });
  const speaker = Lingo.createSpeaker({ serverHasTts: () => true, onInfo: () => { warnings++; } });
  for (const line of ["one", "two", "three"]) await speaker.say(line, "English", undefined, { automatic: true });
  assert.deepEqual([warnings, calls, spoken], [1, 1, 3]);
  await speaker.replay();
  assert.deepEqual([warnings, calls, spoken], [2, 2, 4]);
});

test("C6 N1 kana-only lines keep tappable words without adding unwanted readings", () => {
  const Lingo = loadLingo();
  const kana = { w: "ひと", r: "hito", g: "person" };
  const data = { regions: [{ original: "ひと", translation: "hidden", words: [kana] }] };
  assert.equal(Lingo.nextStage(data, 0, { ja: "furigana" }), 1);
  assert.equal(Lingo.nextStage(data, 0, { ja: "off" }), 1);
  assert.equal(Lingo.nextStage({ detectedLanguage: "Japanese", original: "ひと" }, 0, {}), 2);
  const words = [{ w: "hello" }];
  assert.equal(Lingo.nextStage({ detectedLanguage: "English", regions: [{ words }] }, 0, {}), 2);
  assert.equal(Lingo.nextStage({ detectedLanguage: "Chinese", regions: [{ words: [{ w: "人" }] }] }, 0, {}), 1);
  assert.equal(Lingo.nextStage({ original: "A" }, 0, {}), 2);
  assert.equal(Lingo.nextStage(data, 0, { ja: "romaji" }), 1);
  let next;
  const initial = Lingo.el("div");
  Lingo.renderDialogue(initial, data, { stage: 0, aids: { ja: "furigana" }, t: (s) => s,
    reveal: (stage) => { next = stage; } });
  initial.children[0].click();
  assert.equal(next, 1);
  const out = Lingo.el("div");
  let selected, revealed;
  Lingo.renderDialogue(out, data, { stage: 1, aids: { ja: "furigana" }, t: (s) => s,
    openWord: (w) => { selected = w; }, reveal: (next) => { revealed = next; } });
  const study = out.children[0];
  const text = (node) => node.textContent + (node.children || []).map(text).join("");
  assert.equal(text(study), "ひとshowMeaning");
  study.children[0].children[0].click();
  assert.equal(selected, kana);
  assert.equal(revealed, undefined);
  study.children.at(-1).click();
  assert.equal(revealed, 2);
});

test("E3 examples and dictionary forms follow the reading settings", () => {
  const Lingo = loadLingo();
  const shown = (ex, aids) => Lingo.exampleRow(ex, aids, () => {}, "Listen").children.map((c) => c.textContent);
  const zh = { text: "你好。", reading: "nǐ hǎo", translation: "Hello." }, ja = { text: "月が出る。", reading: "つきがでる。", translation: "The moon comes out." };
  assert.deepEqual(shown(zh, { zh: "pinyin", ja: "off" }), ["你好。", "nǐ hǎo", "Hello."]);
  assert.deepEqual(shown(zh, { zh: "zhuyin" }), ["你好。", "ㄋㄧˇ ㄏㄠˇ", "Hello."]);
  assert.deepEqual(shown(zh, { zh: "off" }), ["你好。", "Hello."]);
  assert.deepEqual(shown(ja, { zh: "off", ja: "furigana" }), ["月が出る。", "つきがでる。", "The moon comes out."]);
  assert.deepEqual(shown(ja, { ja: "off" }), ["月が出る。", "The moon comes out."]);
  assert.deepEqual(shown({ text: "Hola." }, {}), ["Hola."]);
  const window = { LingoChinese: Chinese, LingoAnki: Anki, Lingo };
  const form = (lang, word, answer, aids) => {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "public", "dictionary.js"), "utf8"), { window, document: { documentElement: { lang } } });
    return window.LingoDictionary.form(Anki.wordView(word, answer), aids);
  };
  const answer = { base: "出る", baseKana: "でる" }, known = { form: "出る", grammar: ["-た"] };
  assert.equal(form("en", { w: "出た" }, answer, { ja: "furigana" }), "from 出る（でる）");
  assert.equal(form("en", { w: "出た", b: "出る" }, {}, { ja: "romaji" }), "from 出る");
  assert.equal(form("en", { w: "出る" }, answer, {}), "");
  // One line: the dictionary decides the form and adds the grammar, the model adds the kana.
  assert.equal(form("en", { w: "出た", b: "出す", dict: known }, answer, { ja: "furigana" }), "from 出る（でる）, past");
  assert.equal(form("es", { w: "出た", dict: known }, {}, { ja: "furigana" }), "de 出る, pasado");
});

test("F2 tone colors are on the reading only, and F1 a word has no meaning unless it is asked for", () => {
  const Lingo = loadLingo();
  const all = (node) => [node, ...(node.children || []).flatMap(all)];
  const word = { w: "小路", r: "xiǎo lù", n: "xiao3 lu4", g: "path" };
  const show = (options) => all(Lingo.wordButton(word, { aids: { zh: "pinyin" }, close: "。", ...options })).filter((n) => n.className);
  const classes = (nodes) => nodes.map((n) => n.className);
  assert.deepEqual(classes(show({ layout: "stack" })), ["w zh marked", "rd", "t3", "t4", "wl", "wt", "separator"]);
  assert.equal(show({}).find((n) => n.className === "wt").textContent, "小路");
  assert.ok(classes(show({ gloss: true })).includes("g"));
});

test("F3 a word card shows one example, and the rest after a tap", () => {
  const Lingo = loadLingo();
  const body = Lingo.el("div");
  Lingo.wordMore(body, { examples: [{ text: "one" }, { text: "two" }], otherMeanings: "trail", note: "tip" },
    { t: (key) => key, row: (ex) => Lingo.el("p", "wp-ex", ex.text) });
  assert.deepEqual(body.children.map((n) => n.textContent), ["one", "more"]);
  const single = Lingo.el("div");
  Lingo.wordMore(single, { examples: [{ text: "one" }] }, { t: (key) => key, row: (ex) => Lingo.el("p", "", ex.text) });
  assert.deepEqual(single.children.map((n) => n.textContent), ["one"]);
});
