// Optional offline dictionaries. Every lookup is local; without an index the app works as before.
const fs = require("fs/promises");
const path = require("path");
const Pinyin = require("../../public/chinese.js");
const { IndexFile } = require("./index-file");
const { ChineseDictionary } = require("./chinese");

const FILES = { zh: "cc-cedict.tsv" };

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
      const loading = fs.readFile(file).then((buffer) => {
        const index = new IndexFile(buffer);
        return { meta: index.meta, dictionary: new ChineseDictionary(index) };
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

  async annotateWord(word, language) {
    if (!Pinyin.isChineseLang(language) && !word.readingNumbered) return word;
    const zh = await this.open("zh");
    if (!zh) return word;
    return withReadings(word, zh.dictionary.disagreement({ w: word.word, r: word.reading, n: word.readingNumbered }, scope(language)));
  }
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
