// OpenEmuLingo server: serves /public and the AI endpoints. No npm dependencies (Node 18+).
//
//   node server.js                       Ollama (local, default) with gemma4:e4b
//   PROVIDER=gemini GEMINI_API_KEY=...   Gemini API in the cloud (or set the key in Menu → AI & voice)
//
// Endpoints
//   POST /api/translate   screenshot -> regions (original, translation, glosses, readings)
//   POST /api/word        word details (meaning, examples)
//   POST /api/ask         short tutor answer about the current dialogue
//   POST /api/tts         Gemini native-audio TTS -> audio/wav (503 when no key: the browser falls back to Web Speech)
//   GET/POST /api/config  provider / Gemini model / voice (the key is write-only, never returned or logged)
//   GET  /api/dictionaries  editions of the optional offline dictionaries (see docs/dictionary-check.md)
//   GET  /api/network-info  LAN URLs for the second screen (AYN Thor bottom screen, phone, tablet)
//   POST /api/session, GET /api/events, POST /api/publish, POST /api/command   second-screen pairing + SSE sync
//   GET  /panel           companion panel page
const crypto = require("crypto");
const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Sessions, Attempts, isValidCode, normalizeCode, parseHeartbeatMs } = require("./lib/sessions");
const gemini = require("./lib/gemini");
const { TtsCache, ttsCacheKey } = require("./lib/tts-cache");
const Chinese = require("./public/chinese.js");
const Learning = require("./public/learning.js");
const Anki = require("./public/anki.js");
const { Dictionaries } = require("./lib/dictionary");

const PUBLIC = path.join(__dirname, "public");
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".bin": "application/octet-stream", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json",
};
const DEFAULT_OLLAMA_MODEL = "gemma4:e4b";

// ---------------------------------------------------------------- config
function createConfig(env = process.env) {
  const key = String(env.GEMINI_API_KEY || "").trim();
  return {
    provider: env.PROVIDER === "gemini" ? "gemini" : "ollama",
    ollamaUrl: env.OLLAMA_URL || "http://localhost:11434",
    ollamaModel: env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL,
    envKey: key,
    uiKey: "",
    geminiModel: gemini.isValidModel(env.GEMINI_MODEL) ? env.GEMINI_MODEL : gemini.DEFAULT_MODEL,
    geminiCheckModel: gemini.isValidModel(env.GEMINI_CHECK_MODEL) ? env.GEMINI_CHECK_MODEL : "gemini-3.8-flash",
    ollamaCheckModel: env.OLLAMA_CHECK_MODEL || "gemma4:26b",
    ttsModel: gemini.isValidModel(env.GEMINI_TTS_MODEL) ? env.GEMINI_TTS_MODEL : gemini.DEFAULT_TTS_MODEL,
    ttsVoice: gemini.TTS_VOICES.includes(env.GEMINI_TTS_VOICE) ? env.GEMINI_TTS_VOICE : gemini.DEFAULT_VOICE,
  };
}
const geminiKey = (c) => c.uiKey || c.envKey;

function publicConfig(c) {
  return {
    provider: c.provider,
    ollamaModel: c.ollamaModel,
    geminiModel: c.geminiModel,
    geminiModels: gemini.GEMINI_MODELS,
    geminiCheckModel: c.geminiCheckModel,
    ollamaCheckModel: c.ollamaCheckModel,
    hasGeminiKey: !!geminiKey(c),
    keySource: c.uiKey ? "ui" : c.envKey ? "env" : null,
    ttsModel: c.ttsModel,
    ttsModels: gemini.TTS_MODELS,
    ttsVoice: c.ttsVoice,
    ttsVoices: gemini.TTS_VOICES,
    tts: !!geminiKey(c),
  };
}

function updateConfig(c, body) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (body.provider !== undefined) {
    if (!["ollama", "gemini"].includes(body.provider)) throw bad("provider must be ollama or gemini");
    c.provider = body.provider;
  }
  if (body.geminiApiKey !== undefined) {
    const k = String(body.geminiApiKey || "").trim();
    if (k && (k.length > 200 || /\s/.test(k))) throw bad("That doesn't look like an API key");
    c.uiKey = k; // empty string = forget the key typed in the UI (the env key, if any, applies again)
  }
  if (body.geminiModel !== undefined) {
    if (!gemini.isValidModel(body.geminiModel)) throw bad("Invalid model name");
    c.geminiModel = body.geminiModel;
  }
  if (body.geminiCheckModel !== undefined) {
    if (!gemini.isValidModel(body.geminiCheckModel)) throw bad("Invalid Gemini check model");
    c.geminiCheckModel = body.geminiCheckModel;
  }
  if (body.ollamaCheckModel !== undefined) {
    if (typeof body.ollamaCheckModel !== "string" || !/^[\w][\w.:/-]{0,79}$/.test(body.ollamaCheckModel)) throw bad("Invalid Ollama check model");
    c.ollamaCheckModel = body.ollamaCheckModel;
  }
  if (body.ttsModel !== undefined) {
    if (!gemini.isValidModel(body.ttsModel)) throw bad("Invalid TTS model name");
    c.ttsModel = body.ttsModel;
  }
  if (body.ttsVoice !== undefined) {
    if (!gemini.TTS_VOICES.includes(body.ttsVoice)) throw bad("Unknown voice");
    c.ttsVoice = body.ttsVoice;
  }
  return publicConfig(c);
}

// ---------------------------------------------------------------- prompts
const isZh = Chinese.isChineseLang;
function chineseScript(lang) {
  return Chinese.isTraditional(lang) ? "Traditional Chinese characters (繁體字)" : "Simplified Chinese characters (简体字)";
}

const PINYIN = 'Hanyu Pinyin with tone marks, one syllable for each character, one space between syllables, always the dictionary tones (不要 = "bù yào", 一个 = "yī gè"). Write 儿 as a final r only when it is pronounced so (哪儿 = "nǎr", but 女儿 = "nǚ ér")';

// Reading aids asked for in "words" depend on the language of the game text.
function readingRules(source) {
  const zh = '- Chinese text: "r" = ' + PINYIN + ', and "n" = the same with tone numbers (e.g. "ni3 hao3", "nar3"; neutral tone = 5). "r" and "n" must belong to exactly the characters in "w". Split Chinese into real words (词), not single characters.';
  const ja = '- Japanese text: EVERY particle is its own word (は, が, を, に, へ, で, と, の, も, か, ね, よ, から, まで); the particles は, へ, を read wa, e, o. Keep a verb or adjective together with its endings (食べました, 行かなかった, 見ている). "pos" = "particle" for each particle, else "". "r" = Hepburn romaji, "k" = hiragana reading (furigana) ONLY if "w" contains kanji, else "" (never put kanji in "k"), and "b" = the dictionary form if it is different from "w" (食べました: 食べる), else "".';
  const ko = '- Korean text: "r" = Revised Romanization.';
  const latin = '- Latin-script text: "r" = "".';
  if (source === "auto") return [zh, ja, ko, latin].join("\n");
  if (isZh(source)) return zh;
  if (Chinese.isJapaneseLang(source)) return ja;
  if (Chinese.isKoreanLang(source)) return ko;
  return latin;
}

// All fields of a word that the rules ask for, in the shape of the answer.
function wordShape(source) {
  const zh = source === "auto" || isZh(source), ja = source === "auto" || Chinese.isJapaneseLang(source);
  return `{"w":"...","g":"...","r":"..."${zh ? ',"n":"..."' : ""}${ja ? ',"k":"...","b":"...","pos":"..."' : ""}}`;
}

function learnPrompt(source, target) {
  const lang = source === "auto" ? "the language of the text" : source;
  const zhTarget = isZh(target)
    ? `\n- "tw": the ${target} translation split, in order, into words (词): [{"w":"<word of the translation>","r":"<pinyin with tone marks, spaces between syllables>","n":"<pinyin with tone numbers, e.g. ni3 hao3>","g":"<very short gloss in ${source === "auto" ? "the language of the original text" : source}>"}]`
    : "";
  return `
For every "dialogue" and "choice" region ALSO add these fields (never for "speaker"). Write all explanations in ${target}:
- "words": the original text split, in order, into words or short fixed expressions: [{"w":"<exact original word>","g":"<${target} meaning in this line, 1 to 3 words>","r":"<reading, see below>"}]. For a particle or another grammar word, "g" is its job in 1 to 3 ${target} words, like "marks topic".
${readingRules(source)}
- "note": the ONE grammar or usage point that someone learning ${lang} needs to understand this line, at most 15 words, written in ${target}, not in ${lang}, plain text without markdown. Use "" for a simple line.${zhTarget}`;
}

function buildPrompt(source, target, learn) {
  const zhOut = isZh(target) ? ` Write the translation in ${chineseScript(target)}.` : "";
  const zhIn = isZh(source) ? ` The game text is in ${chineseScript(source)}.` : "";
  return `You are reading a screenshot of a Game Boy Advance game (240x160 upscaled).
Find every piece of readable on-screen text that belongs to the game UI or story:
- "speaker": the name label of whoever is talking
- "dialogue": the main text box
- "choice": menu options the player can pick
- "other": any other text (HUD, signs, etc.)
Ignore decorations. Keep the original text exactly as written, line breaks as spaces.
Transcribe EVERY word of each text box completely, including ALL-CAPS names and the last words of a line; never cut a sentence short.
List each distinct piece of text only ONCE; never repeat an entry. Ignore pictures, signs, sprites and drawn emoticons (like T_T, ^_^ or O_O): they are not text.\nDo NOT transcribe non-text symbols: the little "continue" arrow (▼), cursors, hearts, music notes, stars, box borders or any other icon. Only real words, numbers and punctuation.
Translate each region into ${target}.${zhOut} Source language: ${source === "auto" ? "detect it" : source}.${zhIn}${learn ? learnPrompt(source, target) : ""}
Answer ONLY with JSON in this shape:
{"detectedLanguage":"<English language name, e.g. Japanese, English, Spanish, Chinese (Simplified)>","confidence":<0..1>,
 "regions":[{"kind":"speaker|dialogue|choice|other","original":"...","translation":"..."${learn ? ',"words":[' + wordShape(source) + '],"note":"..."' : ""}${learn && isZh(target) ? ',"tw":[{"w":"...","r":"...","n":"...","g":"..."}]' : ""}}]}
If there is no readable text, return {"detectedLanguage":"","confidence":0,"regions":[]}.`;
}

// ---------------------------------------------------------------- normalize model output
const { stripSymbols } = Chinese;
const hasText = (v) => /[\p{L}\p{N}]/u.test(v);

// Drawings read as text ("T-T", "A.A", "O_O"): only single Latin letters separated by symbols, no digits.
function isJunk(original) {
  const o = String(original || "");
  if (!o || /[^\p{Script=Latin}\p{P}\p{S}\s]/u.test(o) || /\d/.test(o)) return false;
  if (/^\p{L}(?:\s*\/\s*\p{L})+$/u.test(o)) return false; // "A / B" is a choice, not a drawing
  const words = o.match(/\p{L}+/gu) || [];
  return words.length >= 2 && words.every((w) => w.length === 1);
}

const parseJSON = (raw) => {
  try { return JSON.parse(String(raw || "").replace(/^```json\s*|```$/g, "").trim()); } catch { return {}; }
};
const sanitize = (v, n = 120) => stripSymbols(String(v ?? "").replace(/[*_`#]/g, "")).slice(0, n);
const list = (a) => (Array.isArray(a) ? a : []);

const { normalizeLanguageName } = Chinese;

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
const WORDS = new RegExp(`[${CJK}ー]{1,2}|[^\\s${CJK}\\p{P}\\p{S}][^\\s${CJK}]*`, "gu"); // two characters count as one word
const sentences = (s) => s.split(/(?<=[。！？])|(?<=[.!?]["”»')]?)(?<!\b(?:e\.g|i\.e|etc|vs|p\. ?ej|Mr|Mrs|Dr|Sr|Sra)\.)\s+(?=[^\p{Ll}])/u).map((x) => x.trim()).filter(Boolean);

// A note is one short point: the first sentence, or nothing if that one is long.
function shortNote(text) {
  const first = sentences(text)[0] || "";
  return (first.match(WORDS) || []).length <= 15 ? first : "";
}

// Small models like to greet and to praise. "about" has the question and the line: a word from there can be the answer.
const OPENING = new RegExp("^[¡\\s]*((?:hi|hello|hey|hola|buen[oa]s(?: d[ií]as| tardes| noches)?)(?: there| again| de nuevo)?" +
  "|(?:what an? |that(?:'s| is) an? |qu[eé] |es una |esa es una )?(?:very |really |muy )?(?:great|good|nice|excellent|interesting|fantastic|buena|gran|excelente|interesante)" +
  " (?:question|job|work|point|observation|pregunta|trabajo|observaci[oó]n)[^.!?,]{0,30}" +
  "|well done|great|excellent|perfect|awesome|bravo|sure|of course|certainly|absolutely|bien hecho|muy bien|excelente|perfecto|genial|claro(?: que s[ií])?|por supuesto|con gusto)[,.!…:]+\\s*", "i");
const CLOSING = /^¡?(?:keep (?:it up|going)|(?:good|great|nice) (?:job|work)|well done|happy (?:learning|gaming)|sigue as[ií]|buen trabajo|bien hecho|let me know|feel free|(?:i )?hope (?:this|that) helps|espero que (?:esto )?(?:te )?ayude|av[ií]same|no dudes)(?!\p{L})/iu;
const CHEER = /加油|頑張|がんば|화이팅|파이팅/u;
const GREETING = /你好|您好|こんにち|こんばん|おはよう|안녕|もしもし|喂/u;
function tutorAnswer(text, about = "") {
  let out = text.replace(/[*#`]/g, "").replace(/\s+/g, " ").trim();
  const known = about.toLowerCase(), greeting = GREETING.test(about);
  for (let m; (m = OPENING.exec(out)) && m[0].length < out.length;) {
    if (known.includes(m[1].toLowerCase()) || (greeting && /^(?:h|buen[oa]s)/i.test(m[1]))) break;
    out = out.slice(m[0].length);
    out = out[0].toUpperCase() + out.slice(1);
  }
  const all = sentences(out), kept = all.filter((s, i) => !i || CHEER.test(about) || !CLOSING.test(s));
  return kept.slice(0, 3).reduce((a, b) => a + (/[。！？]$/.test(a) ? "" : " ") + b, "").trim().slice(0, 900);
}

// Text in the script of another language is no explanation and no example.
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u, HANGUL = /\p{Script=Hangul}/u;
function inLanguage(text, lang, { sentence = false } = {}) {
  if (!hasText(text) || lang === "auto") return true;
  if (isZh(lang)) return Chinese.looksChinese(text);
  if (Chinese.isJapaneseLang(lang)) return KANA.test(text) || (!sentence && Chinese.looksChinese(text));
  if (Chinese.isKoreanLang(lang)) return HANGUL.test(text);
  return /\p{Script=Latin}/u.test(text);
}

// Does the sentence use the word? "car" is not in "scary", and 行 (xíng) is not in 银行 (yín háng).
function usesWord(sentence, word, numbered = "") {
  const edge = /^[\p{Script=Latin}\p{N}].*[\p{Script=Latin}\p{N}]$|^[\p{Script=Latin}\p{N}]$/u.test(word) ? "[\\p{Script=Latin}\\p{N}]" : "(?!)";
  if (!new RegExp(`(?<!${edge})${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!${edge})`, "iu").test(sentence.text)) return false;
  if (!numbered || !sentence.reading) return true;
  const chars = Chinese.hanChars(sentence.text).join(""), syllables = Chinese.markedToNumbered(sentence.reading).split(" ");
  if (chars.length !== syllables.length || !Chinese.looksChinese(word)) return true;
  const size = Chinese.hanChars(word).length;
  for (let i = chars.indexOf(word); i >= 0; i = chars.indexOf(word, i + 1)) if (syllables.slice(i, i + size).join(" ") === numbered) return true;
  return false;
}

// The reading of an example: pinyin for Chinese, kana for Japanese. A reading that does not fit is left out.
function exampleReading(text, reading, japanese) {
  if (!reading || reading === text) return "";
  if (japanese || KANA.test(text + reading)) return /\p{Script=Han}/u.test(text) && KANA.test(reading) && !/[\p{Script=Han}\p{Script=Latin}]/u.test(reading) ? reading : "";
  return Chinese.looksChinese(text) ? Chinese.completeReading({ w: text, r: reading }).r : reading;
}

// Dictionary form of a Japanese word, only when it is another form.
function baseForm(word, base) {
  if (!base || base === word || !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+$/u.test(base)) return "";
  const kanji = Chinese.hanChars(word), other = Chinese.hanChars(base);
  return kanji.length && other.length && !other.some((ch) => kanji.includes(ch)) ? "" : base; // another word
}

// One word of a line. Chinese words get both pinyin forms (tone marks for display, numbers for tone colors).
function normWord(p, { chinese = false, japanese = false } = {}) {
  const w = { w: sanitize(p?.w, 60), g: sanitize(p?.g), r: sanitize(p?.r, 80) };
  const pos = sanitize(p?.pos || p?.partOfSpeech, 40);
  if (pos) w.pos = pos;
  if (chinese && Chinese.looksChinese(w.w)) {
    const { r, n } = Chinese.completeReading({ ...w, n: sanitize(p?.n, 80) });
    return { ...w, r, ...(n ? { n } : {}) };
  }
  if (!japanese) return w;
  w.r = Chinese.particleReading(w);
  // Kana is a reading only for a word with kanji. If it says another thing than the romaji, one of them is wrong.
  const k = sanitize(p?.k, 60);
  const reading = !Chinese.isHan(w.w) ? (/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(w.w) ? w.w : "") : /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(k) ? k : "";
  if (reading && w.r && !Anki.sameReading(w.w, reading, w.r)) w.r = "";
  else if (reading && reading !== w.w) w.k = reading;
  const b = baseForm(w.w, sanitize(p?.b, 60));
  if (b) w.b = b;
  return w;
}

function normalize(raw, { sourceLanguage = "auto", targetLanguage = "auto", context = [] } = {}) {
  const data = parseJSON(raw);
  const detected = normalizeLanguageName(data.detectedLanguage);
  const regions = list(data.regions)
    .map((x) => {
      const kind = ["speaker", "dialogue", "choice"].includes(x?.kind) ? x.kind : "other";
      const r = { kind, original: stripSymbols(x?.original), translation: stripSymbols(x?.translation) };
      if (kind !== "speaker") {
        const language = sourceLanguage === "auto" ? detected : sourceLanguage;
        const japanese = Chinese.isJapaneseLang(language) || (!language && KANA.test(r.original));
        const chinese = isZh(language) || (sourceLanguage === "auto" && !japanese && !Chinese.isKoreanLang(language) && Chinese.looksChinese(r.original));
        const words = list(x?.words).map((p) => normWord(p, { chinese, japanese })).filter((p) => hasText(p.w)).slice(0, 80);
        const tw = list(x?.tw).map((p) => normWord(p, { chinese: true })).filter((p) => hasText(p.w)).slice(0, 80);
        const note = shortNote(sanitize(x?.note, 300));
        if (words.length) r.words = words;
        if (tw.length) r.tw = tw;
        if (note && inLanguage(note, targetLanguage)) r.note = note;
      }
      return r;
    })
    .filter((x) => x.original || x.translation)
    .filter((x) => !isJunk(x.original));
  // An exact repeat may itself be the current line. Only suppress a separate
  // echo when a different, readable dialogue region survived normalization.
  const echoed = (r) => r.kind === "dialogue" && context.some((line) => (line.text || line) === r.original.replace(/\s+/g, " "));
  const hasNewDialogue = regions.some((r) => r.kind === "dialogue" && hasText(r.original) && !echoed(r));
  // small models sometimes loop and repeat a region: keep the first one
  const seen = new Set();
  const unique = regions.filter((x) => {
    if (hasNewDialogue && echoed(x)) return false;
    const k = x.kind + "|" + x.original.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const join = (kinds, f) => unique.filter((x) => kinds.includes(x.kind)).map((x) => x[f]).join("\n");
  return {
    original: join(["dialogue", "choice", "other"], "original"),
    translation: join(["dialogue", "choice", "other"], "translation"),
    detectedLanguage: detected,
    confidence: Math.max(0, Math.min(1, Number(data.confidence) || 0)),
    regions: unique,
    ...(context.length && data.continuesPrevious === true ? {
      continuesPrevious: true,
      ...(typeof data.joinedTranslation === "string" && data.joinedTranslation.trim()
        ? { joinedTranslation: sanitize(data.joinedTranslation, 1200) } : {}),
    } : {}),
  };
}

// ---------------------------------------------------------------- optional HTTPS
function loadTlsOptions(env = process.env) {
  const keyPath = String(env.HTTPS_KEY || "").trim();
  const certPath = String(env.HTTPS_CERT || "").trim();
  if (!keyPath && !certPath) return null;
  if (!keyPath || !certPath) {
    throw new Error("Both HTTPS_KEY and HTTPS_CERT must be set to enable HTTPS.");
  }
  let key;
  let cert;
  try { key = fs.readFileSync(keyPath); }
  catch (e) { throw new Error(`Could not read HTTPS_KEY (${keyPath}): ${e.message}`); }
  try { cert = fs.readFileSync(certPath); }
  catch (e) { throw new Error(`Could not read HTTPS_CERT (${certPath}): ${e.message}`); }
  return { key, cert };
}

function translateCacheKey({ b64, sourceLanguage, targetLanguage, learn, provider, model, focus = "", context = [] }) {
  return crypto.createHash("sha256")
    .update(JSON.stringify({ v: 1, provider, model, focus, context, sourceLanguage, targetLanguage, learn: !!learn }))
    .update("\0")
    .update(b64)
    .digest("hex");
}

// ---------------------------------------------------------------- app
function createApp({ env = process.env, fetchImpl = (...a) => fetch(...a), networkInterfaces = os.networkInterfaces, sessions, heartbeatMs, ttsCache, translateCacheMax = 200, log = console } = {}) {
  const tls = loadTlsOptions(env);
  const isHttps = !!tls;
  const scheme = isHttps ? "https" : "http";
  const config = createConfig(env);
  const hb = heartbeatMs !== undefined ? parseHeartbeatMs(heartbeatMs) : parseHeartbeatMs(env.SSE_HEARTBEAT_MS);
  sessions = sessions || new Sessions({ heartbeatMs: hb });
  ttsCache = ttsCache || new TtsCache({
    dir: env.TTS_CACHE_DIR !== undefined ? env.TTS_CACHE_DIR : path.join(__dirname, ".cache", "tts"),
    maxEntries: Number(env.TTS_CACHE_MAX_ENTRIES) || 200,
    maxBytes: Number(env.TTS_CACHE_MAX_BYTES) || 64 * 1024 * 1024,
  });
  const dictionaries = new Dictionaries({ dir: env.DICTIONARY_DIR !== undefined ? env.DICTIONARY_DIR : path.join(__dirname, ".cache", "dictionaries"), log });
  const ALLOWED = (env.ALLOWED_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean);
  let port = Number(env.PORT) || 3000;

  const ALLOWED_HOSTS = [os.hostname().toLowerCase(), ...ALLOWED.map((o) => { try { return new URL(o).hostname; } catch { return ""; } })].filter(Boolean);
  const attempts = new Attempts();

  // One model call per question: a second tap, tab or retry waits for the call already running.
  const running = new Map();
  function once(key, call) {
    if (!running.has(key)) running.set(key, call().finally(() => running.delete(key)));
    return running.get(key);
  }

  // ---- model calls
  async function callOllama(b64, prompt, model = config.ollamaModel) {
    const base = config.ollamaUrl;
    const ask = (extra) =>
      fetchImpl(base + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          format: "json",
          keep_alive: "30m", // keep the model loaded between translations
          options: { temperature: 0.1, top_k: 64, top_p: 0.95, repeat_penalty: 1.1 },
          messages: [{ role: "user", content: prompt, ...(b64 ? { images: [b64] } : {}) }],
          ...extra,
        }),
      });
    // Gemma 4 thinks by default: turn it off so it answers in seconds.
    let r = await ask({ think: false }).catch(() => {
      throw Object.assign(new Error("Could not connect to Ollama at " + base + " (is it running?)"), { status: 503, code: "ollama_down", model });
    });
    if (r.status === 400) r = await ask({}); // Ollama versions without "think"
    if (r.status === 404) throw Object.assign(new Error("Model not installed: run  ollama pull " + model), { status: 404, code: "model_missing", model });
    if (!r.ok) throw Object.assign(new Error("ollama " + r.status), { status: r.status });
    return (await r.json()).message?.content || "";
  }
  const callGemini = (b64, prompt, model = config.geminiModel) => gemini.generate({ key: geminiKey(config), model, prompt, imageBase64: b64, fetchImpl });
  const callModel = (b64, prompt, model) => (config.provider === "gemini" ? callGemini(b64, prompt, model) : callOllama(b64, prompt, model));

  // ---- /api/translate (SHA-256 content-hash LRU cache; empty results aren't cached so they can be retried)
  const byImage = new Map();
  const maxImageCache = Math.max(1, Number(translateCacheMax) || 200);
  async function handleTranslate(body) {
    const { imageBase64, sourceLanguage = "auto", targetLanguage = "English" } = body;
    const learn = body.learn === true;
    if (typeof imageBase64 !== "string" || !imageBase64) throw Object.assign(new Error("imageBase64 required"), { status: 400 });
    const src = String(sourceLanguage).slice(0, 40);
    const dst = String(targetLanguage).slice(0, 40);
    const b64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    // A check applies to this request only. Never switch providers or change the session default.
    const model = body.check === true ? config[config.provider + "CheckModel"] : config[config.provider + "Model"];
    const focus = ["top", "bottom"].includes(body.focus) ? body.focus : "";
    const context = Learning.limitLines(body.context);
    const key = translateCacheKey({ b64, focus, context, sourceLanguage: src, targetLanguage: dst, learn, provider: config.provider, model });
    if (byImage.has(key)) {
      const hit = byImage.get(key);
      byImage.delete(key);
      byImage.set(key, hit);
      return hit;
    }
    const hint = focus ? "\nFocus on the " + focus + " dialogue box. Include choices, yes/no menus and status text anywhere on the full frame." : "";
    const prompt = buildPrompt(src, dst, learn) + hint + Learning.contextPrompt(context);
    return once("translate|" + key, async () => {
      const out = normalize(await callModel(b64, prompt, model), { sourceLanguage: src, targetLanguage: dst, context });
      if (out.regions.length > 0) {
        byImage.set(key, out);
        while (byImage.size > maxImageCache) byImage.delete(byImage.keys().next().value);
      }
      return out;
    });
  }

  // ---- /api/word (text only: fast)
  const clean = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
  const byWord = new Map();
  async function handleWord(body) {
    const word = clean(body.word, 80);
    if (!word) throw Object.assign(new Error("word required"), { status: 400 });
    const sentence = clean(body.sentence, 400);
    const translation = clean(body.translation, 400);
    // The same characters can be two words in one line (行 háng / xíng). These say which one was tapped.
    const reading = clean(body.reading, 80);
    const meaning = clean(body.meaning, 120);
    const source = clean(body.sourceLanguage, 40) || "auto";
    const target = clean(body.targetLanguage, 40) || "English";
    const model = config.provider === "gemini" ? config.geminiModel : config.ollamaModel;
    const key = JSON.stringify([word, reading, meaning, sentence, source, target, config.provider, model]);
    if (byWord.has(key)) return byWord.get(key);
    return once("word|" + key, async () => {
      const lang = source === "auto" ? "the language of the sentence" : source;
      const askChinese = isZh(source) || (source === "auto" && Chinese.looksChinese(sentence || word));
      const askJapanese = Chinese.isJapaneseLang(source) || (source === "auto" && /[ぁ-んァ-ン]/u.test(sentence + word));
      const rules = askChinese
        ? `"reading" is ${PINYIN}, and "readingNumbered" the same with tone numbers (ni3 hao3). The "reading" of each example is its pinyin in the same style.`
        : askJapanese
          ? '"reading" is Hepburn romaji and "kana" the same in hiragana. "base" is the dictionary form if it is different from the word (食べました: 食べる), else "", and "baseKana" its hiragana. The "reading" of each example is the whole sentence in hiragana, without kanji or romaji.'
          : 'The "reading" of each example is its romanization, or "" for Latin script.';
      const prompt = `The learner is studying ${lang} through a video game.
Explain the word or expression "${word}" as used in this sentence: "${sentence}"${translation ? ` (translation: "${translation}")` : ""}.${reading ? ` Here it is read "${reading}".` : ""}${meaning ? ` Here it means "${meaning}".` : ""}
Write every explanation in ${target}; write the example sentences in ${lang}. ${rules}
Be brief. No greeting, no praise, no filler.
Answer ONLY with JSON:
{"word":"${word}","reading":"<pronunciation or romanization if the script is not Latin, else empty>",${askChinese ? '"readingNumbered":"<pinyin with tone numbers>",' : ""}${askJapanese ? '"kana":"<hiragana>","base":"<dictionary form or empty>","baseKana":"<its hiragana or empty>",' : ""}"partOfSpeech":"<noun, verb, particle...>",
 "meaning":"<what it means in THIS sentence, at most 6 words; for a particle its job in 1 to 3 words, like 'marks topic'>","otherMeanings":"<other common meanings, short, or empty>",
 "examples":[{"text":"<new sentence with the word>","reading":"<its reading>","translation":"<in ${target}>"}],"note":"<one usage point, at most 15 words, or empty>"}
Give exactly 2 examples: short, natural, with common everyday words. Each contains "${word}"${askJapanese ? " or its dictionary form" : ""}.`;
      const d = parseJSON(await callModel(null, prompt));
      // The answer must be about the tapped word with its reading in the line. If not, only the line itself is safe.
      const language = askJapanese ? "Japanese" : askChinese ? "Chinese" : source;
      const text = (v, n) => { const s = clean(v, n); return inLanguage(s, target) ? s : ""; };
      const plain = (v) => v.replace(/[\p{P}\p{S}\s]/gu, "").toLowerCase();
      let out = { word, reading: clean(d.reading, 80), partOfSpeech: clean(d.partOfSpeech, 60) };
      let line = { w: word, r: reading, pos: out.partOfSpeech };
      let agrees = !d.word || plain(clean(d.word, 80)) === plain(word);
      if (askChinese && Chinese.looksChinese(word)) {
        const { r, n } = Chinese.completeReading({ w: word, r: out.reading, n: clean(d.readingNumbered, 80) });
        line = Chinese.completeReading(line);
        agrees &&= !line.n || !n || line.n === n;
        out.reading = r;
        if (n) out.readingNumbered = n;
      } else if (askJapanese) {
        const kana = (v) => (/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(v) ? v : "");
        out.reading = Chinese.particleReading({ w: word, r: out.reading, pos: out.partOfSpeech });
        line.r = Chinese.particleReading(line);
        agrees &&= !reading || !out.reading || Anki.sameReading(word, line.r, out.reading);
        const own = Chinese.hanChars(word).length ? kana(clean(d.kana, 80)) : "";
        const base = baseForm(word, clean(d.base, 80)), baseKana = base && kana(clean(d.baseKana, 80));
        if (own && Anki.sameReading(word, own, line.r || out.reading || own)) out.kana = own;
        else if (own && !line.r) out.reading = ""; // kana and romaji say different things
        if (base) out.base = base;
        if (baseKana && baseKana !== base && baseKana.endsWith(/\P{Script=Han}*$/u.exec(base)[0])) out.baseKana = baseKana;
      }
      if (agrees) {
        Object.assign(out, { meaning: text(d.meaning, 300) || meaning, otherMeanings: text(d.otherMeanings, 300), note: shortNote(text(d.note, 300)) });
        out.examples = list(d.examples).map((e) => {
          const shown = clean(e?.text, 200), said = exampleReading(shown, clean(e?.reading, 300), askJapanese), translation = text(e?.translation, 200);
          return { text: shown, translation: translation === shown ? "" : translation, ...(said ? { reading: said } : {}) };
        }).filter((e) => e.text && inLanguage(e.text, language, { sentence: true }) &&
          [word, out.base].some((v) => v && usesWord(e, v, v === word ? out.readingNumbered || line.n : ""))).slice(0, 2);
      } else {
        out = { word, reading: line.r || "", ...(line.n ? { readingNumbered: line.n } : {}), partOfSpeech: "", meaning, otherMeanings: "", note: "", examples: [] };
      }
      if (!out.meaning && !out.examples.length) throw Object.assign(new Error("The model returned no useful information. Try again."), { status: 502 });
      byWord.set(key, out);
      if (byWord.size > 500) byWord.delete(byWord.keys().next().value);
      return out;
    });
  }

  // ---- /api/ask: quick tutor answer about the current dialogue (Gemini when a key is set, else the active provider)
  const byAsk = new Map();
  async function handleAsk(body) {
    const question = clean(body.question, 500);
    if (!question) throw Object.assign(new Error("question required"), { status: 400 });
    const ctx = body.context || {};
    const original = clean(ctx.original, 800);
    const translation = clean(ctx.translation, 800);
    const source = clean(ctx.sourceLanguage, 40) || "auto";
    const answerLang = clean(body.answerLanguage || ctx.targetLanguage, 40) || "English";
    const lang = source === "auto" ? "the language of the game" : source;
    const useGemini = !!geminiKey(config) || config.provider === "gemini";
    const askProvider = useGemini ? "gemini" : "ollama";
    const askModel = useGemini ? config.geminiModel : config.ollamaModel;
    const key = JSON.stringify([question, original, source, answerLang, askProvider, askModel]);
    if (byAsk.has(key)) return byAsk.get(key);
    return once("ask|" + key, async () => {
      const prompt = `You are a language tutor. The learner is playing a video game in ${lang} and reads explanations in ${answerLang}.
${original ? `Current dialogue (original): "${original}"\n` : ""}${translation ? `Translation: "${translation}"\n` : ""}Learner's question: "${question}"
Answer in ${answerLang}, directly, in at most 3 short sentences, plain text without markdown. No greeting, no praise, no offer of more help. If you are not sure, say so. When you quote Chinese, add pinyin with tone marks. When you quote Japanese with kanji, add its reading in kana, not romaji.
Answer ONLY with JSON: {"answer":"<your answer>"}`;
      const raw = useGemini ? await callGemini(null, prompt) : await callOllama(null, prompt);
      const d = parseJSON(raw);
      let answer = typeof d.answer === "string" ? d.answer : "";
      if (!answer && raw && !/^\s*[{[]/.test(raw)) answer = raw; // a model that ignored the JSON format
      answer = tutorAnswer(answer, [question, original, translation].join(" "));
      if (!answer) throw Object.assign(new Error("The tutor returned no answer. Try rephrasing."), { status: 502 });
      const out = { answer, provider: useGemini ? "gemini" : "ollama" };
      byAsk.set(key, out);
      if (byAsk.size > 200) byAsk.delete(byAsk.keys().next().value);
      return out;
    });
  }

  // ---- /api/tts: Gemini native audio, cached in memory + bounded disk cache
  async function handleTts(body) {
    const text = stripSymbols(body.text).slice(0, 1000);
    if (!text || !hasText(text)) throw Object.assign(new Error("text required"), { status: 400 });
    const cacheOnly = body.cacheOnly === true;
    const voice = gemini.TTS_VOICES.includes(body.voice) ? body.voice : config.ttsVoice;
    const language = clean(body.language, 40);
    const style = clean(body.style, 80);
    const key = ttsCacheKey({ text, voice, language, model: config.ttsModel, style });
    const cached = ttsCache.get(key);
    if (cached) return { ...cached, cached: true };
    if (cacheOnly) return { body: Buffer.alloc(0), type: "", cached: false, cacheMiss: true };
    if (!geminiKey(config)) throw Object.assign(new Error("Gemini TTS needs a Gemini API key; using the browser voice instead."), { status: 503, code: "tts_unavailable" });
    const audio = await gemini.tts({ key: geminiKey(config), text, voice, model: config.ttsModel, fetchImpl });
    ttsCache.set(key, audio);
    return { ...audio, cached: false };
  }

  // ---- LAN info for the second screen
  // In Docker the only address is the container's own. Report none: the page then uses the address it was opened with.
  const inDocker = env.IN_DOCKER === "1";
  function lanAddresses() {
    if (inDocker) return [];
    const out = [];
    const ifs = networkInterfaces() || {};
    for (const name of Object.keys(ifs)) {
      for (const a of ifs[name] || []) {
        const v4 = a.family === "IPv4" || a.family === 4;
        if (v4 && !a.internal && !a.address.startsWith("169.254.")) out.push({ name, address: a.address });
      }
    }
    const rank = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
    return out.sort((a, b) => rank(a.address) - rank(b.address));
  }
  function networkInfo(host) {
    const ips = lanAddresses();
    const urls = ips.map((x) => `${scheme}://${x.address}:${port}`);
    return { host, port, scheme, https: isHttps, hostname: os.hostname(), addresses: ips, urls, url: urls[0] || (inDocker ? "" : `${scheme}://localhost:${port}`), panelPath: "/panel" };
  }

  // ---- HTTP plumbing
  const isLoopback = (h) => /^(?:localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(h);
  // A website can point its own name at this computer (DNS rebinding) and then count as "same origin".
  // It cannot do that with an IP address or with a name that only exists on a private network.
  function hostAllowed(req) {
    let h;
    try { h = new URL("http://" + (req.headers.host || "localhost")).hostname.replace(/\.$/, ""); } catch { return false; }
    return isLoopback(h) || /^\[.*\]$|^\d+\.\d+\.\d+\.\d+$/.test(h) || !h.includes(".") ||
      /\.(?:local|lan|internal|home\.arpa|ts\.net)$/.test(h) || ALLOWED_HOSTS.includes(h);
  }
  function originAllowed(req) {
    const o = req.headers.origin;
    if (!o || ALLOWED.includes(o)) return true;
    try {
      const u = new URL(o);
      return isLoopback(u.hostname) || u.host === new URL(u.protocol + "//" + req.headers.host).host;
    } catch { return false; } // includes the "null" origin of a sandboxed page
  }
  function applyCors(req, res) {
    const o = req.headers.origin;
    if (!o || !originAllowed(req)) return;
    res.setHeader("Access-Control-Allow-Origin", o);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Last-Event-ID");
    res.setHeader("Access-Control-Allow-Private-Network", "true"); // Chrome: public page -> localhost
  }
  async function readJson(req, limit) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > limit) throw Object.assign(new Error("too big"), { status: 413 });
      chunks.push(c);
    }
    let parsed;
    try { parsed = JSON.parse(Buffer.concat(chunks).toString() || "{}"); }
    catch { throw Object.assign(new Error("invalid JSON"), { status: 400 }); }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw Object.assign(new Error("JSON body must be an object"), { status: 400 });
    }
    return parsed;
  }

  const POST_ROUTES = {
    // Dictionary checks run after the model cache, so a new index applies at once.
    "/api/translate": [8e6, async (b) => { const out = await handleTranslate(b); return b.learn === true ? dictionaries.annotate(out, { ...b, targetLanguage: b.targetLanguage || "English" }) : out; }],
    "/api/word": [64e3, async (b) => dictionaries.annotateWord(await handleWord(b), { ...b, word: clean(b.word, 80), sentence: clean(b.sentence, 400), sourceLanguage: clean(b.sourceLanguage, 40), targetLanguage: clean(b.targetLanguage, 40) || "English" })],
    "/api/ask": [64e3, handleAsk],
    "/api/config": [16e3, async (b) => updateConfig(config, b)],
    "/api/session": [4e3, async (b, req) => {
      // Restoring a remembered code is normal once per restart. Trying many codes is a search.
      if (isValidCode(b.code) && !sessions.get(b.code)) attempts.fail(req.socket.remoteAddress);
      const s = sessions.create(b.code); return { code: s.code, panelPath: "/panel?code=" + s.code, presence: sessions.presence(s), eventId: s.stateId }; }],
    "/api/publish": [3e6, async (b) => { const out = sessions.publish(b.code, b.state && typeof b.state === "object" ? b.state : {}, { client: clean(b.client, 60) }); const s = sessions.get(b.code); return { ...out, eventId: s ? s.stateId : "" }; }],
    "/api/command": [64e3, async (b) => ({ delivered: sessions.command(b.code, String(b.action || ""), b.data) })],
  };

  const handleRequest = async (req, res) => {
    const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
    applyCors(req, res);
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    try {
      let url;
      try { url = new URL(req.url, "http://x"); }
      catch { throw Object.assign(new Error("invalid URL"), { status: 400 }); }
      const p = url.pathname;
      if (p.startsWith("/api/")) {
        if (!hostAllowed(req)) throw Object.assign(new Error("This address is not allowed. Add it to ALLOWED_ORIGINS."), { status: 403, code: "bad_host" });
        if (!originAllowed(req)) throw Object.assign(new Error("This website is not allowed. Add it to ALLOWED_ORIGINS."), { status: 403, code: "bad_origin" });
        // A page on another site can only send JSON after a CORS check. Plain text and forms skip that check.
        if (req.method === "POST" && !/^application\/json\s*(?:;|$)/i.test(req.headers["content-type"] || "")) {
          throw Object.assign(new Error("Send application/json"), { status: 415, code: "json_required" });
        }
        if (/^\/api\/(?:session|events|publish|command)\b/.test(p)) attempts.check(req.socket.remoteAddress);
      }
      if (req.method === "POST" && p === "/api/tts") {
        const out = await handleTts(await readJson(req, 16e3));
        if (out.cacheMiss) {
          res.writeHead(204, { "Cache-Control": "no-store", "X-TTS-Cache": "miss" });
          return res.end();
        }
        res.writeHead(200, { "Content-Type": out.type, "Content-Length": out.body.length, "Cache-Control": "private, max-age=86400", "X-TTS-Cache": out.cached ? "hit" : "miss" });
        return res.end(out.body);
      }
      if (req.method === "POST" && POST_ROUTES[p]) {
        const [limit, fn] = POST_ROUTES[p];
        return send(200, await fn(await readJson(req, limit), req));
      }
      if (req.method === "GET" && p === "/api/config") return send(200, publicConfig(config));
      if (req.method === "GET" && p === "/api/dictionaries") return send(200, await dictionaries.sources());
      if (req.method === "GET" && p === "/api/health") return send(200, { ok: true });
      if (req.method === "GET" && p === "/api/network-info") return send(200, networkInfo(server.boundHost || "0.0.0.0"));
      if (req.method === "GET" && p === "/api/session") {
        const code = normalizeCode(url.searchParams.get("code"));
        const snap = isValidCode(code) && sessions.snapshot(code);
        if (!snap) throw Object.assign(new Error("Unknown pairing code"), { status: 404, code: "bad_code" });
        return send(200, snap);
      }
      if (req.method === "GET" && p.startsWith("/api/session/")) {
        const rest = p.slice("/api/session/".length).split("/").filter(Boolean);
        const code = normalizeCode(rest[0]);
        if (rest.length === 1) {
          const snap = isValidCode(code) && sessions.snapshot(code);
          if (!snap) throw Object.assign(new Error("Unknown pairing code"), { status: 404, code: "bad_code" });
          return send(200, snap);
        }
        if (rest.length === 2 && rest[1] === "events") {
          sessions.attach(code, url.searchParams.get("role") || "panel", req, res, { lastEventId: url.searchParams.get("lastEventId") ?? undefined, client: clean(url.searchParams.get("client"), 60) });
          return;
        }
      }
      if (req.method === "GET" && p === "/api/events") {
        sessions.attach(url.searchParams.get("code"), url.searchParams.get("role") || "panel", req, res, { lastEventId: url.searchParams.get("lastEventId") ?? undefined, client: clean(url.searchParams.get("client"), 60) });
        return;
      }
      if (p.startsWith("/api/")) return send(404, { error: "not found" });
      if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

      // static files
      let f;
      try { f = decodeURIComponent(p); }
      catch { throw Object.assign(new Error("invalid URL"), { status: 400 }); }
      if (f === "/") f = "/index.html";
      if (f === "/panel" || f === "/panel/") f = "/panel.html";
      const file = path.normalize(path.join(PUBLIC, f));
      if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" }); // always revalidate locally
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (res.headersSent) { try { res.end(); } catch {} return; }
      if (e.code === "bad_code") attempts.fail(req.socket.remoteAddress);
      const message = gemini.redact(e.message, config.uiKey, config.envKey);
      log.error && log.error(message);
      const status = e.status === 429 ? 429 : e.status && e.status < 500 ? e.status : e.status === 503 ? 503 : 502;
      send(status, { error: message, code: e.code, model: e.model, ...(e.billingUrl ? { billingUrl: e.billingUrl } : {}) });
    }
  };

  const server = isHttps ? https.createServer(tls, handleRequest) : http.createServer(handleRequest);

  function listen(p = port, host = env.HOST || "0.0.0.0") {
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(p, host, () => {
        port = server.address().port;
        server.boundHost = host;
        resolve(server);
      });
    });
  }
  function close() {
    sessions.close(); // ends open SSE streams, otherwise server.close() would wait for them forever
    if (server.closeAllConnections) server.closeAllConnections();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, listen, close, config, sessions, ttsCache, networkInfo, handlers: { handleTranslate, handleWord, handleAsk, handleTts } };
}

if (require.main === module) {
  let app;
  try { app = createApp(); }
  catch (e) { console.error("Could not start the server:", e.message); process.exit(1); }
  const host = process.env.HOST || "0.0.0.0";
  app.listen(Number(process.env.PORT) || 3000, host).then(() => {
    const c = app.config;
    const info = app.networkInfo(host);
    const keyNote = geminiKey(c) ? `set (${c.envKey ? "env" : "ui"})` : "not set";
    console.log(`OpenEmuLingo  ${info.scheme}://localhost:${info.port}  (provider: ${c.provider}, ${c.provider === "gemini" ? c.geminiModel : c.ollamaModel}; Gemini key: ${keyNote})`);
    if (host === "0.0.0.0" || host === "::") for (const u of info.urls) console.log(`  LAN:   ${u}   second screen: ${u}/panel`);
  }).catch((e) => {
    console.error("Could not start the server:", e.message);
    process.exit(1);
  });
}

module.exports = { createApp, createConfig, publicConfig, updateConfig, loadTlsOptions, translateCacheKey, buildPrompt, normalize, shortNote, tutorAnswer, normalizeLanguageName, isJunk, stripSymbols };
