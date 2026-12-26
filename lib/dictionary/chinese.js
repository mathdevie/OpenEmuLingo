// Checks pinyin against CC-CEDICT and supplies it when the model returned none.
const Pinyin = require("../../public/chinese.js");

// Index payload: readings joined by "|", each with a one-letter class.
//   m = main, r = rare (names, variants), t = Taiwan pronunciation
function parseCedict(text) {
  const entries = new Map();
  const add = (key, reading, kind) => {
    if (!Pinyin.hanChars(key).length || /xx/.test(reading)) return;
    if (!entries.has(key)) entries.set(key, new Map());
    const readings = entries.get(key);
    const old = readings.get(reading);
    if (!old || "trm".indexOf(kind) > "trm".indexOf(old)) readings.set(reading, kind);
  };
  const clean = (s) => s.toLowerCase().replace(/u:/g, "ü").trim();
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+) (\S+) \[([^\]]+)\] \/(.*)\/$/.exec(line);
    if (!m) continue;
    const [, traditional, simplified, pinyin, gloss] = m;
    const senses = gloss.split("/");
    const rare = /^[A-Z]/.test(pinyin) || senses.every((s) => /^(?:\((?:old|archaic)\) |(?:old |archaic |erroneous |Japanese )?variant of |surname )/.test(s));
    const size = pinyin.trim().split(/\s+/).length;
    for (const key of new Set([traditional, simplified])) {
      add(key, clean(pinyin), rare ? "r" : "m");
      for (const [, label, other] of gloss.matchAll(/(\S+) pr\. \[([^\]]+)\]/g)) {
        if (other.trim().split(/\s+/).length === size) add(key, clean(other), label === "Taiwan" ? "t" : "r");
      }
    }
  }
  return new Map([...entries].map(([key, readings]) => [key, [...readings].map(([r, kind]) => kind + r).join("|")]));
}

const isHan = Pinyin.isHan;
const toneOf = (syllable) => Number(syllable.slice(-1));

// Complements and place words may keep their full tone or lose it.
const FULL = { 来: "lai2", 來: "lai2", 去: "qu4", 上: "shang4", 下: "xia4", 进: "jin4", 進: "jin4", 出: "chu1", 回: "hui2",
  过: "guo4", 過: "guo4", 起: "qi3", 开: "kai1", 開: "kai1", 里: "li3", 裡: "li3", 裏: "li3", 边: "bian1", 邊: "bian1", 面: "mian4", 个: "ge4", 個: "ge4", 见: "jian4", 見: "jian4" };

// Written forms that agree with one dictionary syllable at place "at" of the sentence.
// "next" has the possible tones of the next syllable, or null when it is not known.
function spokenForms(text, at, s, next) {
  const ch = text[at];
  const base = s.slice(0, -1);
  const tone = toneOf(s);
  const forms = new Set([s]);
  const before = (...tones) => !next || tones.some((t) => next.has(t));
  if (ch === "一" && base === "yi") {
    forms.add("yi1");
    if (before(4, 5)) forms.add("yi2");
    if (before(1, 2, 3, 5)) forms.add("yi4");
    if (at > 0) forms.add("yi5");
  }
  if (ch === "不" && base === "bu") {
    forms.add("bu4");
    if (before(4, 5)) forms.add("bu2");
    if (at > 0) forms.add("bu5");
  }
  if (tone === 3 && before(3)) forms.add(base + 2);
  if (FULL[ch]?.slice(0, -1) === base && at > 0) {
    if (tone === 5) forms.add(FULL[ch]);
    if (s === FULL[ch]) forms.add(base + 5);
  }
  // 看看, 看一看, 看了看. The ideographic space stands for a context that is not known.
  if (at > 0 && (text[at - 1] === ch || text[at - 1] === "\u3000" || (/[一不了]/.test(text[at - 1]) && text[at - 2] === ch))) forms.add(base + 5);
  const marked = [...forms].map(Pinyin.markSyllable);
  if (s === "r5") marked.push("er", "ér");
  return marked;
}

// Compare whole words, not syllables: "fāngàn" has two possible divisions.
const flat = (reading) => String(reading || "").normalize("NFC").toLowerCase().replace(/u:|v/g, "ü").replace(/[^\p{L}]/gu, "");
const loose = (reading) => reading.replace(/ü/g, "u").replace(/[ǖǘǚǜ]/g, (c) => "ūúǔù"["ǖǘǚǜ".indexOf(c)]);

// Every combination of one syllable per character, or none if a character is unknown or there are too many.
const combine = (sets) => (sets.reduce((n, s) => n * s.size, 1) > MAX_OPTIONS ? []
  : sets.reduce((lists, set) => lists.flatMap((l) => [...set].map((s) => [...l, s])), [[]]));

const MAX_HAN = 16;
const MAX_OPTIONS = 256;

class ChineseDictionary {
  constructor(index) { this.index = index; }

  readings(word) {
    const payload = this.index.get(word);
    return payload ? payload.split("|").map((r) => ({ kind: r[0], syllables: r.slice(1).split(" ") }))
      .filter((r) => r.syllables.length === [...word].length) : [];
  }

  // Fewest dictionary words that cover the text. On a tie prefer even lengths, then a longer first word.
  segment(text) {
    const chars = [...text];
    const best = [{ cost: 0, words: [] }];
    for (let end = 1; end <= chars.length; end++) {
      for (let start = Math.max(0, end - 8); start < end; start++) {
        if (!best[start]) continue;
        const word = chars.slice(start, end).join("");
        const known = this.index.get(word) !== null;
        if (!known && end - start > 1) continue;
        const cost = best[start].cost + 1000 + (end - start) ** 2 + (known ? 0 : 5000);
        if (!best[end] || cost <= best[end].cost) best[end] = { cost, words: [...best[start].words, word] };
      }
    }
    return best[chars.length].words;
  }

  // Every listed reading of the word, or of the words that it is made of.
  options(word, taiwan) {
    const pieces = this.index.get(word) !== null ? [word] : this.segment(word);
    let options = [{ kind: "m", syllables: [] }];
    for (const piece of pieces) {
      const readings = this.readings(piece).filter((r) => taiwan || r.kind !== "t");
      if (!readings.length || options.length * readings.length > MAX_OPTIONS) return [];
      options = options.flatMap((o) => readings.map((r) => ({
        kind: r.kind === "m" ? o.kind : r.kind, syllables: [...o.syllables, ...r.syllables],
      })));
    }
    return options;
  }

  // Every reading, as a list of syllables, that the word can have here. A word can also be two words that stand
  // side by side (都会 "city" or "can all"), so the usual reading of a common word is accepted too.
  patterns(word, taiwan) {
    const chars = [...word];
    const listed = this.readings(word).filter((r) => taiwan || r.kind !== "t");
    if (listed.length) return listed.flatMap(({ syllables }) => combine(syllables.map((s, i) => new Set(chars.length > 1 && COMMON[chars[i]] ? [s, COMMON[chars[i]]] : [s]))));
    // Not a headword: accept each reading that the character has alone or in a word around it.
    const sets = chars.map(() => new Set());
    for (let start = 0; start < chars.length; start++) {
      for (let end = start + 1; end <= Math.min(chars.length, start + 8); end++) {
        for (const r of this.readings(chars.slice(start, end).join(""))) {
          if (taiwan || r.kind !== "t") r.syllables.forEach((s, i) => sets[start + i].add(s));
        }
      }
    }
    return combine(sets);
  }

  // Tones that the character can have, for the tone changes of the character before it.
  tones(ch) { return isHan(ch || "") ? this.readings(ch).map((r) => toneOf(r.syllables[0])) : []; }

  // The dictionary readings if the word differs from all of them, else null. "field" says that only the numbers differ.
  // "before" and "after" are the text around the word, "next" is the model's reading of what follows.
  disagreement(word, { before = "", after = "", next = "", taiwan = false } = {}) {
    const chars = [...word.w];
    if (!word.r || chars.length > MAX_HAN || !chars.every(isHan)) return null;
    const patterns = this.patterns(word.w, taiwan);
    if (!patterns.length) return null;
    const text = [...before, ...chars];
    const following = new Set([...Pinyin.tonesOf(Pinyin.markedToNumbered(next)).slice(0, 1), ...this.tones([...after][0])]);
    const agrees = (reading, fold = (s) => s) => patterns.some((syllables) => {
      const pattern = syllables.map((s, i) => {
        let tones = following.size ? following : null;
        if (i + 1 < syllables.length) {
          tones = new Set([toneOf(syllables[i + 1])]);
          // A neutral syllable still has the effect of its full tone: 想想, 哪里.
          if (tones.has(5)) this.tones(chars[i + 1]).forEach((t) => tones.add(t));
        }
        return "(?:" + spokenForms(text, text.length - chars.length + i, s, tones).join("|") + ")";
      }).join("");
      return new RegExp("^" + fold(pattern) + "$").test(fold(flat(reading)));
    });
    // "n" drives Zhuyin and tone colours. Models often drop its ü dots.
    const field = !agrees(word.r) ? "r" : word.n && !agrees(Pinyin.numberedToMarked(word.n), loose) ? "n" : "";
    if (!field) return null;
    const given = Pinyin.numberedSyllables(field === "n" ? word.n : Pinyin.markedToNumbered(word.r));
    const gap = (a, b = "") => (a === b ? 0 : a.slice(0, -1) === b.slice(0, -1) ? 1 : 2);
    const distance = ({ kind, syllables }) => syllables.reduce((n, s, i) => n + gap(s, given[i]), kind === "m" ? 0 : 0.5);
    const ranked = this.options(word.w, taiwan).map((o) => [distance(o), o.syllables.join(" ")]).sort((a, b) => a[0] - b[0]);
    // A single character can have several unrelated readings. A longer word needs only the closest.
    const readings = [...new Set(ranked.map(([, r]) => (field === "n" ? r : Pinyin.numberedToMarked(r))))].slice(0, chars.length === 1 ? 2 : 1);
    return readings.length ? { readings, ...(field === "n" ? { field } : {}) } : null;
  }

  // The only listed reading, or "" when there is a choice, also between a word and a name.
  only(word, taiwan) {
    const listed = this.readings(word).filter((r) => taiwan || r.kind !== "t");
    const reading = listed.length === 1 ? listed[0].syllables : [];
    // 都会 is one word (dū huì) or two (dōu huì).
    if (reading.length > 1 && [...word].some((ch, i) => COMMON[ch] && COMMON[ch] !== reading[i])) return "";
    return reading.join(" ");
  }

  supply(word, taiwan = true) {
    const n = this.only(word, taiwan);
    return { w: word, g: "", r: n && Pinyin.numberedToMarked(n), ...(n ? { n } : {}), local: true };
  }

  // Words of a line that the model gave without word help.
  words(text, { taiwan = true, translation = "" } = {}) {
    return (text.match(/\p{Script=Han}+/gu) || []).flatMap((run) => {
      const chars = [...run];
      let at = 0;
      return this.segment(run).map((w) => {
        const start = at;
        at += [...w].length;
        // 会|计算 or 会计|算: when another word crosses this one, its reading is not certain.
        if (this.crossed(chars, start, at) && [...w].some((ch) => !this.only(ch, taiwan))) return { w, g: "", r: "", local: true };
        // "In the truck": 中 at the end of a place or time label.
        if (w === "中" && start > 1 && at === chars.length && /\b(in|inside|within|during)\b/i.test(translation)) return { ...this.supply(w), r: "zhōng", n: "zhong1" };
        return this.supply(w, taiwan);
      });
    });
  }

  crossed(chars, start, end) {
    if (end - start < 2) return false;
    const listed = (a, b) => b <= chars.length && this.index.get(chars.slice(a, b).join("")) !== null;
    for (let a = Math.max(0, start - 7); a < end; a++) {
      for (let b = a + 2; b <= Math.min(chars.length, a + 8); b++) {
        if (((a < start && b > start && b < end) || (a > start && b > end)) && listed(a, b)) return true;
      }
    }
    return false;
  }
}

// Usual readings of very common words that have other readings too. Never used to supply a reading:
// they only stop the check where a compound can also be two separate words.
const COMMON = Object.assign(Object.create(null), { 的: "de5", 了: "le5", 着: "zhe5", 著: "zhe5", 得: "de5", 中: "zhong1", 和: "he2",
  都: "dou1", 还: "hai2", 還: "hai2", 好: "hao3", 会: "hui4", 會: "hui4", 看: "kan4" });

module.exports = { parseCedict, ChineseDictionary };
