// Chinese helpers shared by the browser (window.LingoChinese) and server.js (require).
// Pinyin with tone marks <-> tone numbers, tone lookup (for tone colors) and Zhuyin (Bopomofo).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoChinese = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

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
  const stripToneMarks = (s) => [...String(s || "").normalize("NFC")].map((ch) => (UNMARK[ch] ? UNMARK[ch][0] : ch)).join("");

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

  // Splits a numbered string ("ni3 hao3", "ni3hao3", "ni3-hao3", or hybrid "huan2 yíng2") into syllables.
  function numberedSyllables(str) {
    return stripToneMarks(str).match(/[a-zü:v]+[0-5]/gi) || [];
  }

  function numberedToMarked(str) {
    return numberedSyllables(str).map(markSyllable).join(" ");
  }

  // "hǎo" -> "hao3"; unmarked -> tone 5
  function unmarkSyllable(syl) {
    let tone = 5;
    let out = "";
    for (const ch of String(syl || "").normalize("NFC")) {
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
      const base = [...token].map((ch) => (UNMARK[ch] ? UNMARK[ch][0] : ch)).join("").toLowerCase().replace(/v/g, "ü");
      const chars = [...token];
      let i = 0;
      while (i < base.length) {
        const m = SYL_RE.exec(base.slice(i));
        if (!m || !m[0]) { out.push(chars.slice(i).join("")); break; }
        let len = m[0].length;
        const next = base[i + len];
        // "xian" + "e" ... : a final -n/-ng followed by a vowel belongs to the next syllable
        if (next && "aeiouü".includes(next) && len > 1) {
          if (base.slice(i, i + len).endsWith("ng")) len -= 1;
          else if (base[i + len - 1] === "n") len -= 1;
        }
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
    const s = clean(m[1]);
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
    return tone === 5 ? "˙" + z : z + Z_TONE[tone];
  }

  const toZhuyin = (numbered) => numberedSyllables(numbered).map(zhuyinSyllable).join(" ");

  // Completes a word {w, r (pinyin with marks), n (numbered)} so both forms exist and agree.
  function completeReading(word) {
    const w = { ...word };
    const r = String(w.r || "").trim();
    let n = String(w.n || "").trim();
    if (n && !numberedSyllables(n).length) n = "";
    // some models put tone numbers into r
    if (!n && /[a-zü]\d/i.test(r)) n = numberedSyllables(r).join(" ");
    if (!n && r) n = markedToNumbered(r);
    if (n) n = numberedSyllables(n).map((x) => clean(x)).join(" ");
    w.n = n;
    if (n && (!r || /\d/.test(r))) {
      w.r = numberedToMarked(n);
    } else if (n && r && !/\s/.test(r) && numberedSyllables(n).length > 1) {
      const parts = splitMarked(r);
      w.r = parts.length === numberedSyllables(n).length ? parts.join(" ") : numberedToMarked(n);
    } else {
      w.r = r;
    }
    return w;
  }

  return {
    isHan, hanChars, looksChinese, isChineseLang, isTraditional, isJapaneseLang, isKoreanLang,
    markSyllable, unmarkSyllable, numberedSyllables, numberedToMarked, markedToNumbered, splitMarked,
    toneOf, tonesOf, zhuyinSyllable, toZhuyin, completeReading,
  };
});
