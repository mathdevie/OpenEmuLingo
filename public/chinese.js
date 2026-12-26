// Chinese helpers shared by the browser (window.LingoChinese) and server.js (require).
// Pinyin with tone marks <-> tone numbers, tone lookup (for tone colors) and Zhuyin (Bopomofo).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoChinese = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LANG_ALIASES = {
    ja: "Japanese", jp: "Japanese", jpn: "Japanese", "ja-jp": "Japanese",
    en: "English", eng: "English", "en-us": "English", "en-gb": "English",
    es: "Spanish", spa: "Spanish", "es-es": "Spanish", "es-mx": "Spanish",
    fr: "French", fra: "French", "fr-fr": "French",
    de: "German", deu: "German", "de-de": "German",
    it: "Italian", ita: "Italian", "it-it": "Italian",
    pt: "Portuguese", por: "Portuguese", "pt-pt": "Portuguese", "pt-br": "Portuguese",
    ko: "Korean", kor: "Korean", "ko-kr": "Korean",
    zh: "Chinese (Simplified)", "zh-cn": "Chinese (Simplified)", "zh-hans": "Chinese (Simplified)", "zh-sg": "Chinese (Simplified)",
    "zh-tw": "Chinese (Traditional)", "zh-hant": "Chinese (Traditional)", "zh-hk": "Chinese (Traditional)",
  };
  function normalizeLanguageName(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    const key = s.toLowerCase().replace(/_/g, "-");
    return Object.hasOwn(LANG_ALIASES, key) ? LANG_ALIASES[key] : s;
  }

  // Icons that aren't text (▼ "continue", ♥, ♪, arrows, ★): the voice would read them aloud.
  // Units and signs such as ℃, ° or ™ are text.
  const SYMBOLS = /(?![©®°™℃℉№℡\u3200-\u33FF])[\p{So}\p{Cf}\uFE0F\u2190-\u21FF]/gu;
  const stripSymbols = (v) => String(v ?? "").replace(SYMBOLS, "").replace(/\s{2,}/g, " ").trim();

  // は, へ and を are read wa, e and o only as particles. Only the model knows that: the same kana can be a noun,
  // and a translated meaning proves nothing. Without its mark the reading stays as it is.
  function particleReading(word) {
    const sound = { "は": "wa", "へ": "e", "を": "o" }[String(word.w || "").slice(-1)];
    if (!sound || !/particle|partícula|助詞|助词/i.test(word.pos || "")) return word.r;
    return word.w.length === 1 ? sound : (word.r || "").replace(/(?:ha|he|wo)$/i, sound);
  }

  const MARKS = { a: "āáǎà", e: "ēéěè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", "ü": "ǖǘǚǜ" };
  const UNMARK = {}; // "ǎ" -> ["a", 3]
  for (const base of Object.keys(MARKS)) [...MARKS[base]].forEach((ch, i) => { UNMARK[ch] = [base, i + 1]; });

  const HAN = /\p{Script=Han}/u;
  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const HANGUL = /\p{Script=Hangul}/u;
  const isHan = (ch) => HAN.test(ch);
  const hanChars = (s) => [...String(s || "")].filter(isHan);
  // Han characters without kana/hangul: Chinese (Japanese mixes kanji with kana).
  const looksChinese = (s) => HAN.test(s) && !KANA.test(s) && !HANGUL.test(s);
  const isChineseLang = (name) => /chinese|mandarin|中文|汉语|漢語|^zh\b/i.test(String(name || ""));
  const isTraditional = (name) => /tradition|繁/i.test(String(name || ""));
  const isJapaneseLang = (name) => /japanese|日本語|^ja\b/i.test(String(name || ""));
  const isKoreanLang = (name) => /korean|한국어|^ko\b/i.test(String(name || ""));

  const clean = (s) => String(s || "").toLowerCase().replace(/u:/g, "ü").replace(/v/g, "ü");
  const stripToneMarks = (s) => [...String(s || "").normalize("NFC")].map((ch) => (UNMARK[ch.toLowerCase()] ? UNMARK[ch.toLowerCase()][0] : ch)).join("");

  // "hao3" -> "hǎo"; "lü4" / "lv4" / "lu:4" -> "lǜ"; tone 5 (or 0) -> no mark
  function markSyllable(syl) {
    const m = /^([a-zü:]+?)([0-5])$/i.exec(String(syl || "").trim());
    if (!m) return syl;
    const body = clean(m[1]);
    const tone = Number(m[2]);
    if (tone === 0 || tone === 5) return body;
    let idx = body.search(/[ae]/);
    if (idx < 0) idx = body.indexOf("ou");
    if (idx < 0) {
      for (let i = body.length - 1; i >= 0; i--) if ("aeiouü".includes(body[i])) { idx = i; break; }
    }
    if (idx < 0) return body;
    return body.slice(0, idx) + MARKS[body[idx]][tone - 1] + body.slice(idx + 1);
  }

  // Split on explicit tone numbers first. A marked syllable beside a numbered
  // one still carries its own tone, even without a space (you4ér, yòuer2).
  function numberedSyllables(str) {
    const input = String(str || "").normalize("NFC").toLowerCase()
      .replace(/([0-5])r(?![\p{L}\d])/gu, "r$1");
    const result = [];
    for (const [, body, digit] of input.matchAll(/([a-zü:āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+)([0-5]?)/gu)) {
      if (body === stripToneMarks(body)) {
        if (digit) result.push(body + digit);
        continue;
      }
      const parts = splitMarked(body).map(unmarkSyllable).filter(Boolean);
      if (digit && parts.length) parts[parts.length - 1] = parts.at(-1).slice(0, -1) + digit;
      result.push(...parts);
    }
    return result;
  }

  function numberedToMarked(str) {
    return numberedSyllables(str).map(markSyllable).join(" ");
  }

  // "hǎo" -> "hao3"; unmarked -> tone 5
  function unmarkSyllable(syl) {
    let tone = 5;
    let out = "";
    for (const ch of String(syl || "").normalize("NFC").toLowerCase()) {
      if (UNMARK[ch]) { out += UNMARK[ch][0]; tone = UNMARK[ch][1]; }
      else out += ch;
    }
    out = clean(out).replace(/[^a-zü]/g, "");
    return out ? out + tone : "";
  }

  const INITIAL = "(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?";
  const FINAL = "(?:iang|iong|uang|ueng|iao|ian|ing|ong|uai|uan|üan|ang|eng|ai|ei|ao|ou|an|en|er|ia|ie|in|iu|io|ua|uo|ui|un|üe|ün|ue|a|o|e|i|u|ü|ng|m|n)";
  const SYL_RE = new RegExp("^" + INITIAL + FINAL, "i");

  // Splits marked pinyin written without spaces ("nǐhǎo" -> ["nǐ","hǎo"]). Spaces/apostrophes are honored.
  function splitMarked(str) {
    const out = [];
    for (const token of String(str || "").normalize("NFC").split(/[\s'’\-·,.!?;:，。！？、]+/).filter(Boolean)) {
      const base = [...token].map((ch) => (UNMARK[ch.toLowerCase()] ? UNMARK[ch.toLowerCase()][0] : ch)).join("").toLowerCase().replace(/v/g, "ü");
      const chars = [...token];
      let i = 0;
      while (i < base.length) {
        const m = SYL_RE.exec(base.slice(i));
        if (!m || !m[0]) { out.push(chars.slice(i).join("")); break; }
        let len = m[0].length;
        // A syllable cannot contain two marked vowels (nǚér = nǚ + ér).
        let toneSeen = false;
        for (let j = 0; j < len; j++) {
          if (!UNMARK[chars[i + j].toLowerCase()]) continue;
          if (toneSeen) { len = j; break; }
          toneSeen = true;
        }
        const next = base[i + len];
        // "xian" + "e" ... : a final -n/-ng followed by a vowel belongs to the next syllable
        if (next && "aeiouü".includes(next) && len > 1) {
          if (base.slice(i, i + len).endsWith("ng")) len -= 1;
          else if (base[i + len - 1] === "n") len -= 1;
        }
        if (base[i + len] === "r" && i + len + 1 === base.length) len++; // huār
        out.push(chars.slice(i, i + len).join(""));
        i += len;
      }
    }
    return out;
  }

  function markedToNumbered(str) {
    return splitMarked(str).map(unmarkSyllable).filter(Boolean).join(" ");
  }

  const toneOf = (syl) => {
    const m = /([0-5])$/.exec(String(syl || ""));
    if (!m) return 5;
    const t = Number(m[1]);
    return t === 0 ? 5 : t;
  };
  const tonesOf = (numbered) => numberedSyllables(numbered).map(toneOf);

  // ---- Zhuyin / Bopomofo
  const Z_INIT = { b: "ㄅ", p: "ㄆ", m: "ㄇ", f: "ㄈ", d: "ㄉ", t: "ㄊ", n: "ㄋ", l: "ㄌ", g: "ㄍ", k: "ㄎ", h: "ㄏ", j: "ㄐ", q: "ㄑ", x: "ㄒ", zh: "ㄓ", ch: "ㄔ", sh: "ㄕ", r: "ㄖ", z: "ㄗ", c: "ㄘ", s: "ㄙ" };
  const Z_FINAL = {
    a: "ㄚ", o: "ㄛ", e: "ㄜ", "ê": "ㄝ", ai: "ㄞ", ei: "ㄟ", ao: "ㄠ", ou: "ㄡ", an: "ㄢ", en: "ㄣ", ang: "ㄤ", eng: "ㄥ", ong: "ㄨㄥ", er: "ㄦ",
    i: "ㄧ", ia: "ㄧㄚ", io: "ㄧㄛ", ie: "ㄧㄝ", iao: "ㄧㄠ", iu: "ㄧㄡ", iou: "ㄧㄡ", ian: "ㄧㄢ", in: "ㄧㄣ", iang: "ㄧㄤ", ing: "ㄧㄥ", iong: "ㄩㄥ",
    u: "ㄨ", ua: "ㄨㄚ", uo: "ㄨㄛ", uai: "ㄨㄞ", ui: "ㄨㄟ", uei: "ㄨㄟ", uan: "ㄨㄢ", un: "ㄨㄣ", uen: "ㄨㄣ", uang: "ㄨㄤ", ueng: "ㄨㄥ",
    "ü": "ㄩ", "üe": "ㄩㄝ", "üan": "ㄩㄢ", "ün": "ㄩㄣ",
  };
  const Z_YW = { yi: "i", ya: "ia", yo: "io", ye: "ie", yao: "iao", you: "iou", yan: "ian", yin: "in", yang: "iang", ying: "ing", yong: "iong", yu: "ü", yue: "üe", yuan: "üan", yun: "ün", wu: "u", wa: "ua", wo: "uo", wai: "uai", wei: "uei", wan: "uan", wen: "uen", wang: "uang", weng: "ueng" };
  const Z_TONE = ["", "", "ˊ", "ˇ", "ˋ"];

  function zhuyinSyllable(numbered) {
    const m = /^([a-zü:]+?)([0-5])?$/i.exec(String(numbered || "").trim());
    if (!m) return numbered;
    const body = clean(m[1]);
    const erhua = body.length > 1 && body !== "er" && body.endsWith("r");
    const s = erhua ? body.slice(0, -1) : body;
    const tone = m[2] ? toneOf(m[2]) : 5;
    let init = "";
    let fin = s;
    if (Z_YW[s]) fin = Z_YW[s];
    else {
      const im = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])/.exec(s);
      if (im) { init = im[1]; fin = s.slice(init.length); }
      if ("jqx".includes(init) && fin[0] === "u") fin = "ü" + fin.slice(1);
    }
    let z;
    if (init && fin === "i" && ["zh", "ch", "sh", "r", "z", "c", "s"].includes(init)) z = Z_INIT[init]; // zhi, chi, si...
    else if (!fin) z = Z_INIT[init] || s;
    else if (Z_FINAL[fin] === undefined) return markSyllable(s + tone); // unknown: keep pinyin
    else z = (init ? Z_INIT[init] : "") + Z_FINAL[fin];
    if (erhua) z += "ㄦ";
    return tone === 5 ? "˙" + z : z + Z_TONE[tone];
  }

  const toZhuyin = (numbered) => numberedSyllables(numbered).map(zhuyinSyllable).join(" ");

  // Tone changes in speech (bú yào, yí ge) are written with the dictionary tone (bù yào, yī ge),
  // so a word has the same pinyin and colour in every sentence. Neutral tones stay.
  function dictionaryTones(word, syllables) {
    const han = hanChars(word);
    const erhua = /[儿兒]$/.test(word) && han.length === syllables.length + 1;
    if (han.length !== syllables.length && !erhua) return syllables;
    return syllables.map((s, i) => han[i] === "不" ? s.replace(/^bu2$/, "bu4") : han[i] === "一" ? s.replace(/^yi[24]$/, "yi1") : s);
  }

  // 儿 is a syllable of its own in 女儿. In 哪儿 it is only a final r.
  const OWN_ER = /(?:[女幼婴嬰孤胎少健男宠寵育弃棄]|混血|新生)[儿兒]/u;
  const isRhotic = (s) => /r[0-5]$/.test(s) && !/^er[0-5]$/.test(s);
  // One syllable for each character. A final r is only right beside 儿, which then has no syllable of its own.
  function fits(text, syllables) {
    const chars = [...text.replace(/[\p{P}\p{S}\s]/gu, "")];
    if (!syllables.length || (syllables.some(isRhotic) && OWN_ER.test(text))) return false;
    if (!chars.every(isHan)) return syllables.length >= hanChars(text).length; // letters and digits cannot be counted
    let next = 0;
    for (let i = 0; i < chars.length; i++) {
      const syllable = syllables[next++];
      if (!syllable) return false;
      if (isRhotic(syllable) && !/[儿兒]/.test(chars[++i] || "")) return false;
    }
    return next === syllables.length;
  }

  // Few words have no tone. A longer reading without any mark is an incomplete one.
  const NEUTRAL = /^[的地得了着著吗嗎呢吧啊呀哇啦嘛哦喔]$/u;

  // Makes both forms of a word {w, r (pinyin with marks), n (tone numbers)} from the one that fits its characters.
  // The learner sees the marks, so they come first. If nothing fits, the word has no reading.
  function completeReading(word) {
    const r = String(word.r || "").trim();
    const marked = r !== stripToneMarks(r);
    const written = splitMarked(r);
    const candidates = [/\d/.test(r) ? numberedSyllables(r) : marked ? written.map(unmarkSyllable).filter(Boolean) : [],
      numberedSyllables(word.n), NEUTRAL.test(word.w) && !marked ? written.map(unmarkSyllable).filter(Boolean) : []];
    // "hua1 r5" is huar1.
    const joined = candidates.map((list) => list.map(clean).reduce((out, s) => {
      if (/^r[05]$/.test(s) && out.length) out.push(out.pop().replace(/([0-5])$/, "r$1")); else out.push(s);
      return out;
    }, []));
    const at = joined.findIndex((list) => fits(String(word.w || ""), list));
    if (at < 0) return { ...word, r: "", n: "" };
    const n = dictionaryTones(word.w, joined[at]).join(" ");
    const same = marked && !/\d/.test(r) && written.map(unmarkSyllable).join(" ") === n;
    return { ...word, r: !same ? numberedToMarked(n) : /\s/.test(r) ? r : written.join(" "), n };
  }

  return {
    normalizeLanguageName, particleReading, stripSymbols,
    isHan, hanChars, looksChinese, isChineseLang, isTraditional, isJapaneseLang, isKoreanLang,
    markSyllable, unmarkSyllable, numberedSyllables, numberedToMarked, markedToNumbered, splitMarked,
    toneOf, tonesOf, zhuyinSyllable, toZhuyin, completeReading,
  };
});
