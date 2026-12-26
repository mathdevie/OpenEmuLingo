// Optional offline dictionaries. Every lookup is local; without an index the app works as before.
const fs = require("fs/promises");
const path = require("path");
const Pinyin = require("../../public/chinese.js");
const { IndexFile } = require("./index-file");
const { ChineseDictionary } = require("./chinese");
const { JapaneseDictionary } = require("./japanese");

const FILES = { zh: "cc-cedict.tsv", ja: "jmdict.tsv" };

class Dictionaries {
  constructor({ dir, log = console }) {
    this.dir = dir;
    this.log = log;
    this.loaded = {};
  }

  // Load on first use, and again after a monthly rebuild. No restart is necessary.
  async open(lang) {
    if (!this.dir) return null;
    const file = path.join(this.dir, FILES[lang]);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat) return (this.loaded[lang] = null);
    const version = stat.mtimeMs + ":" + stat.size;
    if (this.loaded[lang]?.version !== version) {
      const loading = fs.readFile(file).then(async (buffer) => {
        const index = new IndexFile(buffer);
        return { meta: index.meta, dictionary: lang === "zh" ? new ChineseDictionary(index) : await JapaneseDictionary.create(index) };
      }).catch((e) => {
        this.log.error?.(`Dictionary ${FILES[lang]}: ${e.message}`);
        return null;
      });
      this.loaded[lang] = { version, loading };
    }
    return this.loaded[lang].loading;
  }

  async sources() {
    const out = {};
    for (const lang of Object.keys(FILES)) {
      const opened = await this.open(lang);
      if (opened) out[lang] = opened.meta.edition;
    }
    return out;
  }

  // Returns a copy. The model's own words and readings are never replaced.
  async annotate(data, { sourceLanguage = "auto", targetLanguage = "" } = {}) {
    const language = sourceLanguage === "auto" ? data.detectedLanguage : sourceLanguage;
    if (Pinyin.isJapaneseLang(language) || (sourceLanguage === "auto" && !language && data.regions.some((r) => KANA.test(r.original)))) {
      const ja = await this.open("ja");
      if (ja) data = { ...data, regions: data.regions.map((r) => checkJapanese(ja.dictionary, r)) };
    }
    const other = Pinyin.isJapaneseLang(language) || Pinyin.isKoreanLang(language);
    const chinese = (text) => Pinyin.isChineseLang(language) || (sourceLanguage === "auto" && !other && Pinyin.looksChinese(text));
    const zhTarget = Pinyin.isChineseLang(targetLanguage);
    if (!zhTarget && !data.regions.some((r) => chinese(r.original))) return data;
    const zh = await this.open("zh");
    if (!zh) return data;
    const regions = data.regions.map((region) => {
      const r = { ...region };
      if (chinese(r.original) && r.kind !== "speaker") {
        r.words = r.words ? checkChinese(zh.dictionary, r.words, language) : zh.dictionary.words(r.original);
        if (!r.words.length) delete r.words;
        if (r.vocab) r.vocab = r.vocab.map((v) => withReadings(v, zh.dictionary.disagreement({ w: v.term, r: v.reading }, scope(language))));
      }
      if (zhTarget && r.tw) r.tw = checkChinese(zh.dictionary, r.tw, targetLanguage);
      return r;
    });
    return { ...data, regions };
  }

  // "asked" is the word as it stands in the game line.
  async annotateWord(word, language, asked = word.word) {
    if (Pinyin.isJapaneseLang(language) || KANA.test(asked)) {
      const { dict } = (await this.open("ja"))?.dictionary.check({ w: asked, g: word.meaning }) || {};
      return dict ? { ...word, dict } : word;
    }
    if (!Pinyin.isChineseLang(language) && !word.readingNumbered) return word;
    const zh = await this.open("zh");
    if (!zh) return word;
    return withReadings(word, zh.dictionary.disagreement({ w: word.word, r: word.reading, n: word.readingNumbered }, scope(language)));
  }
}

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

function checkJapanese(dictionary, region) {
  const r = { ...region };
  if (r.words) r.words = r.words.map((w) => dictionary.check(w));
  if (r.vocab) {
    r.vocab = r.vocab.map((v) => {
      const { r: reading, dict } = dictionary.check({ w: v.term, r: v.reading, g: v.meaning });
      return { ...v, reading, ...(dict ? { dict } : {}) };
    });
  }
  return r;
}

const withReadings = (word, readings) => (readings ? { ...word, dict: { readings } } : word);
// Taiwan readings are listed separately. Only text known to be Simplified excludes them.
const scope = (language) => ({ taiwan: !/simplified|简/i.test(language || "") });

function checkChinese(dictionary, words, language) {
  return words.map((word, i) => {
    if (!word.r && Pinyin.looksChinese(word.w)) {
      const { r, n } = dictionary.supply(word.w);
      return n ? { ...word, r, n, local: true } : word;
    }
    return withReadings(word, dictionary.disagreement(word, { ...scope(language), next: words[i + 1]?.r, hasPrevious: i > 0 }));
  });
}

module.exports = { Dictionaries, FILES };
