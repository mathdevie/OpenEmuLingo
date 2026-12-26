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

// Written forms that agree with one dictionary syllable in its place in the sentence.
function spokenForms(chars, syllables, i, next, hasPrevious) {
  const ch = chars[i];
  const s = syllables[i];
  const base = s.slice(0, -1);
  const tone = toneOf(s);
  const after = i + 1 < syllables.length ? toneOf(syllables[i + 1]) : next;
  const forms = new Set([s]);
  const doubled = i > 0 && chars[i - 1] === chars[i + 1];
  if (ch === "一" && base === "yi") {
    forms.add("yi1");
    if (!after || after >= 4) forms.add("yi2");
    if (!after || after !== 4) forms.add("yi4");
    if (doubled) forms.add("yi5");
  }
  if (ch === "不" && base === "bu") {
    forms.add("bu4");
    if (!after || after >= 4) forms.add("bu2");
    if (doubled) forms.add("bu5");
  }
  if (tone === 3 && after === 3) forms.add(base + 2);
  if (FULL[ch]?.slice(0, -1) === base && (i > 0 || hasPrevious)) {
    if (tone === 5) forms.add(FULL[ch]);
    if (s === FULL[ch]) forms.add(base + 5);
  }
  if (i > 0 && chars[i - 1] === ch) forms.add(base + 5);
  const marked = [...forms].map(Pinyin.markSyllable);
  if (s === "r5") marked.push("er", "ér");
  return marked;
}

// Compare whole words, not syllables: "fāngàn" has two possible divisions.
const flat = (reading) => String(reading || "").normalize("NFC").toLowerCase().replace(/u:|v/g, "ü").replace(/[^\p{L}]/gu, "");
const loose = (reading) => reading.replace(/ü/g, "u").replace(/[ǖǘǚǜ]/g, (c) => "ūúǔù"["ǖǘǚǜ".indexOf(c)]);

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

  // Dictionary readings when none of them agrees with the model, else null.
  disagreement(word, { next = "", hasPrevious = false, taiwan = false } = {}) {
    const chars = [...word.w];
    if (!word.r || chars.length > MAX_HAN || !chars.every(isHan)) return null;
    const options = this.options(word.w, taiwan);
    if (!options.length) return null;
    const following = Pinyin.tonesOf(Pinyin.markedToNumbered(next))[0];
    const agrees = (reading, fold = (s) => s) => options.some(({ syllables }) => {
      const pattern = syllables.map((_, i) => "(?:" + spokenForms(chars, syllables, i, following, hasPrevious).join("|") + ")").join("");
      return new RegExp("^" + fold(pattern) + "$").test(fold(flat(reading)));
    });
    // "n" drives Zhuyin and tone colours. Models often drop its ü dots.
    if (agrees(word.r) && (!word.n || agrees(Pinyin.numberedToMarked(word.n), loose))) return null;
    const given = Pinyin.numberedSyllables(word.n || Pinyin.markedToNumbered(word.r));
    const gap = (a, b = "") => (a === b ? 0 : a.slice(0, -1) === b.slice(0, -1) ? 1 : 2);
    const distance = ({ kind, syllables }) => syllables.reduce((n, s, i) => n + gap(s, given[i]), kind === "m" ? 0 : 0.5);
    const ranked = options.map((o) => [distance(o), o.syllables.join(" ")]).sort((a, b) => a[0] - b[0]);
    // A single character can have several unrelated readings. A longer word needs only the closest.
    return [...new Set(ranked.map(([, r]) => Pinyin.numberedToMarked(r)))].slice(0, chars.length === 1 ? 2 : 1);
  }

  // One reading, or "" when the dictionary alone cannot decide.
  only(word) {
    if (Object.hasOwn(STANDALONE, word)) return STANDALONE[word];
    const listed = this.readings(word);
    const main = listed.filter((r) => r.kind === "m");
    const usable = main.length ? main : listed.filter((r) => r.kind === "r");
    return usable.length === 1 ? usable[0].syllables.join(" ") : "";
  }

  supply(word) {
    const n = this.only(word);
    return { w: word, g: "", r: n && Pinyin.numberedToMarked(n), ...(n ? { n } : {}), local: true };
  }

  words(text) {
    return (text.match(/\p{Script=Han}+/gu) || []).flatMap((run) => this.segment(run)).map((w) => this.supply(w));
  }
}

// Characters with several listed readings but one normal reading as a word of their own.
// Leave out the undecidable ones (得, 地, 长, 行, 为, 只…): no pinyin is better than wrong pinyin.
const STANDALONE = { 的: "de5", 了: "le5", 着: "zhe5", 著: "zhe5", 吗: "ma5", 嗎: "ma5", 吧: "ba5", 呢: "ne5", 啊: "a5",
  中: "zhong1", 上: "shang4", 下: "xia4", 不: "bu4", 一: "yi1", 和: "he2", 都: "dou1", 还: "hai2", 還: "hai2", 也: "ye3", 有: "you3", 是: "shi4",
  我: "wo3", 你: "ni3", 他: "ta1", 她: "ta1", 它: "ta1", 这: "zhe4", 這: "zhe4", 那: "na4", 哪: "na3", 个: "ge4", 個: "ge4",
  好: "hao3", 大: "da4", 会: "hui4", 會: "hui4", 要: "yao4", 去: "qu4", 来: "lai2", 來: "lai2", 到: "dao4", 过: "guo4", 過: "guo4", 说: "shuo1", 說: "shuo1",
  叫: "jiao4", 在: "zai4", 很: "hen3", 跟: "gen1", 对: "dui4", 對: "dui4", 给: "gei3", 給: "gei3", 看: "kan4", 打: "da3", 里: "li3", 裡: "li3", 女: "nü3", 男: "nan2" };

module.exports = { parseCedict, ChineseDictionary };
