// Links a Japanese word to its JMdict dictionary form and checks kanji readings.
// Deinflection uses the rules in ./yomitan (GPL-3.0-or-later, see the file headers).
const { readingKey } = require("../../public/anki.js");
const { englishWords } = require("./english");

const KANJI = /\p{Script=Han}/u;
const fold = (s) => s.replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96));

// ---- Index. One line per spelling, records joined by "|":
//   entry number, flags, deinflection rules, readings of a kanji spelling, English keywords of verbs and adjectives
//   "~" marks a rare reading: accepted, but not shown
//   flags: c = common, p = no noun sense (particles and set phrases), x = archaic or irregular
const RULE = (pos) => (/^v1/.test(pos) ? "v1" : /^v5/.test(pos) ? "v5" : /^vs(-|$)/.test(pos) ? "vs" : pos === "vk" || pos === "vz" ? pos : /^(adj-i|adj-ix|aux-adj)$/.test(pos) ? "adj-i" : "");
const IRREGULAR = /^(ik|iK|sk|sK|ok|oK|rk|rK|io)$/;

function addJmdictEntry(entries, { id, kanji, kana, sense }) {
  const pos = [...new Set(sense.flatMap((s) => s.partOfSpeech))];
  const rules = [...new Set(pos.map(RULE).filter(Boolean))];
  const noun = pos.some((p) => /^(n|pn|num|ctr|n-.*)$/.test(p));
  const old = sense.every((s) => s.misc.some((m) => /^(arch|obs|rare)$/.test(m)));
  const words = rules.length ? englishWords(sense.slice(0, 4).flatMap((s) => s.gloss.slice(0, 3).map((g) => g.text))).slice(0, 8) : [];
  const irregular = (form) => form.tags.some((t) => IRREGULAR.test(t));
  const add = (form, readings) => {
    const key = fold(form.text.normalize("NFKC"));
    const flags = (form.common ? "c" : "") + (noun ? "" : "p") + (old || irregular(form) ? "x" : "");
    if (!entries.has(key)) entries.set(key, []);
    entries.get(key).push([id, flags, rules.join("+"), readings.join("/"), words.join("+")].join(","));
  };
  for (const form of kana) add(form, []);
  for (const form of kanji) {
    const readings = kana.filter((k) => k.appliesToKanji.some((x) => x === "*" || x === form.text));
    const usual = readings.some((k) => k.common);
    add(form, readings.map((k) => (irregular(k) || (usual && !k.common) ? "~" : "") + k.text));
  }
}

const joinEntries = (entries) => new Map([...entries].map(([key, records]) => [key, records.join("|")]));

// ---- Lookup
// Shortest first, so that the longest stem wins: あには is あに + は.
const PARTICLES = ["は", "が", "を", "に", "へ", "と", "で", "も", "の", "や", "か", "ね", "よ", "な", "わ", "ぞ", "ぜ", "さ", "だ",
  "には", "では", "とは", "へは", "にも", "でも", "から", "まで", "より", "だけ", "など", "です", "からは", "までは", "だった", "でした"];
const HELPERS = new Set(["くれる", "くださる", "ください", "もらう", "いただく", "あげる", "やる", "みる", "いく", "くる", "ほしい"]);
// Dialect and classical rules only apply when nothing else fits.
const UNUSUAL = /^(kansai-ben|n-slang|imperative negative slang|volitional slang|-ふ|-き|-む|-ぬ|-ざる|-え|-げ|-まい|-んばかり|-んとする)/;

class JapaneseDictionary {
  static async create(index) {
    const [{ LanguageTransformer }, { japaneseTransforms }] = await Promise.all([
      import("./yomitan/language-transformer.mjs"), import("./yomitan/japanese-transforms.mjs"),
    ]);
    const transformer = new LanguageTransformer();
    transformer.addDescriptor(japaneseTransforms);
    return new JapaneseDictionary(index, transformer);
  }

  constructor(index, transformer) {
    this.index = index;
    this.transformer = transformer;
  }

  records(text) {
    const payload = text && this.index.get(fold(text));
    return payload ? payload.split("|").map((record) => {
      const [id, flags, rules, readings, words] = record.split(",");
      return { id, common: flags.includes("c"), phrase: flags.includes("p"), old: flags.includes("x"), rules: rules ? rules.split("+") : [],
        readings: readings ? readings.split("/") : [], words: words ? words.split("+") : [] };
    }) : [];
  }

  // Every dictionary entry that the text can be a form of.
  parses(text) {
    const out = [];
    const seen = new Set();
    const suru = this.transformer.getConditionFlagsFromPartsOfSpeech(["vs"]);
    for (const { text: form, conditions, trace } of this.transformer.transform(text)) {
      const grammar = trace.map((t) => t.transform);
      const add = (records, tail = "") => {
        for (const record of records) {
          const key = form + record.id;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ ...record, form, tail, grammar });
        }
      };
      add(this.records(form).filter((r) => !conditions || conditions & this.transformer.getConditionFlagsFromPartsOfSpeech(r.rules)));
      // JMdict lists 勉強 with "takes する", not 勉強する.
      if (form.length > 2 && form.endsWith("する") && (!conditions || conditions & suru)) {
        add(this.records(form.slice(0, -2)).filter((r) => r.rules.includes("vs")), "する");
      }
    }
    return out;
  }

  // The one dictionary form of the text, or null when it is unknown or ambiguous.
  resolve(text, gloss) {
    const parses = this.parses(text);
    if (!parses.length) return null;
    const meaning = new Set(englishWords([gloss || ""]));
    // Keywords stand in the dictionary's order. One late match is not evidence.
    const fits = (p) => {
      const at = p.words.flatMap((w, i) => (meaning.has(w) ? [i] : []));
      return at.length > 1 || at[0] < 4 ? at.length * 10 - at[0] : 0;
    };
    const plain = parses.filter((p) => !p.grammar.length && !p.old);
    const inflected = parses.filter((p) => p.grammar.length && !p.old);
    const usual = inflected.filter((p) => p.common && !p.grammar.some((g) => UNUSUAL.test(g)));
    const inPlainForm = plain.some((p) => p.rules.some((r) => r !== "vs") || p.tail);
    if (plain.length) {
      // した can be "below" or "did". Leave it alone unless the meaning selects the verb.
      const phraseOnly = plain.every((p) => p.phrase && !p.rules.length);
      const verb = inPlainForm ? [] : usual.filter(fits);
      if (!verb.length && !(phraseOnly && usual.length && !plain.some((p) => p.common))) return { form: text, grammar: [], parses: plain };
      return this.choose(verb.length ? verb : usual, fits, parses);
    }
    return this.choose(usual.length ? usual : inflected, fits, parses);
  }

  choose(candidates, fits, parses) {
    if (!candidates.length) return null;
    const top = Math.max(...candidates.map(fits));
    let best = candidates.filter((p) => fits(p) === top);
    const steps = Math.min(...best.map((p) => p.grammar.length));
    best = best.filter((p) => p.grammar.length === steps);
    const forms = new Set(best.map((p) => p.form));
    if (forms.size > 1) return null;
    const ids = new Set(best.map((p) => p.id));
    return { form: best[0].form, grammar: best[0].grammar, id: ids.size === 1 ? best[0].id : undefined, parses };
  }

  // Divide off particles for the lookup only: なまえは → なまえ.
  lookup(word) {
    const text = String(word.w || "").normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, "");
    if (!/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text) || [...text].length > 24) return null;
    const whole = this.resolve(text, word.g);
    // An uncommon set phrase can still be a verb and a particle: 探しに.
    const phrase = whole && whole.parses.every((p) => p.phrase && !p.common && !p.rules.length);
    if (!phrase && (whole || this.parses(text).length)) return whole && { ...whole, text, particle: "" };
    for (const particle of PARTICLES) {
      if (!text.endsWith(particle) || text.length === particle.length) continue;
      const stem = text.slice(0, -particle.length);
      const found = this.resolve(stem, word.g);
      if (found && (!phrase || found.grammar.length)) return { ...found, text: stem, particle };
    }
    if (whole) return { ...whole, text, particle: "" };
    // 教えてくれた: the learner looks up 教える. The helper verb after て is another word.
    const helper = /^(.+[てで])(\p{Script=Hiragana}+)$/u.exec(text);
    if (helper && this.parses(helper[2]).some((p) => HELPERS.has(p.form))) {
      const found = this.resolve(helper[1], word.g);
      if (found?.grammar.length) return { ...found, grammar: [], text: helper[1], particle: helper[2] };
    }
    return null;
  }

  // は, へ and を as particles are read wa, e and o. Nouns such as はは keep their sound.
  particleReading(word) {
    const text = String(word.w || "").trim();
    const sound = { は: ["wa", /ha$/i], へ: ["e", /he$/i], を: ["o", /wo$/i] }[text.slice(-1)];
    if (!sound || text.length < 2 || !word.r || !sound[1].test(word.r)) return word.r;
    const listed = this.records(text).filter((r) => !r.old);
    const stem = text.slice(0, -1);
    const particle = listed.length ? listed.every((r) => r.phrase) : this.lookup({ w: stem, g: word.g }) !== null || this.parses(stem).length > 0;
    return particle ? word.r.replace(sound[1], sound[0]) : word.r;
  }

  // Kana readings of the text as written, from the reading of its dictionary form.
  spoken(parse, text) {
    const form = parse.form;
    const tail = parse.tail;
    const readings = parse.readings.map((r) => r + tail);
    if (!parse.grammar.length) return readings;
    let shared = 0;
    while (shared < form.length && form[shared] === text[shared]) shared++;
    const ending = fold(form.slice(shared));
    const written = text.slice(shared);
    if (KANJI.test(ending + written)) return [];
    return readings.filter((r) => fold(r).endsWith(ending)).flatMap((r) => {
      const stem = r.slice(0, r.length - ending.length);
      if (r.replace("~", "") === "くる") return [(/^(な|ら|れ(?!ば)|よ|い$|さ|ず|ぬ)/.test(written) ? "こ" : /^(る|れば)/.test(written) ? "く" : "き") + written];
      return [stem + written];
    });
  }

  // Dictionary readings of a kanji word when none agrees with the model, else null.
  disagreement(word, found) {
    const { text, particle } = found;
    if (!KANJI.test(text)) return null;
    let given = String(word.k || "").replace(/[\s・]/gu, "");
    if (given && !given.endsWith(particle)) return null;
    if (given) given = given.slice(0, given.length - particle.length);
    else if (particle || !word.r) return null;
    else given = word.r;
    // A name glossed by its own sound is not the common word with the same kanji.
    const sound = readingKey(given);
    if (sound && readingKey(word.g || "").includes(sound)) return null;
    // Compound words often voice the first consonant: 本 can be ほん, ぼん or ぽん.
    const voiced = (kana) => [kana, ...["かがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとど", "はばひびふぶへべほぼ", "はぱひぴふぷへぺほぽ"].flatMap((pairs) => {
      const at = pairs.indexOf(fold(kana)[0]);
      return at >= 0 && at % 2 === 0 ? [pairs[at + 1] + kana.slice(1)] : [];
    })];
    const possible = found.parses.flatMap((p) => this.spoken(p, text).map((r) => ({
      reading: r.replace("~", ""), usual: !p.old && !r.startsWith("~"), common: p.common && !r.startsWith("~") })));
    if (!possible.length || possible.some(({ reading }) => voiced(reading).some((r) => readingKey(r) === sound))) return null;
    const best = possible.filter((p) => p.common).length ? possible.filter((p) => p.common) : possible.filter((p) => p.usual);
    const shown = new Map(best.map((p) => [fold(p.reading), p.reading]).reverse());
    return shown.size ? [...shown.values()].reverse().slice(0, 2) : null;
  }

  // Returns a copy with the dictionary's findings, or the same word when there are none.
  check(word) {
    const r = this.particleReading(word);
    const spoken = r === word.r ? word : { ...word, r };
    const found = this.lookup(word);
    if (!found) return spoken;
    const readings = this.disagreement(word, found);
    const form = found.form !== String(word.w).normalize("NFKC").trim() ? found.form : "";
    if (!readings && !form) return spoken;
    return { ...spoken, dict: {
      ...(form ? { form, ...(found.grammar.length ? { grammar: found.grammar } : {}), ...(found.id ? { entry: found.id } : {}) } : {}),
      ...(readings ? { readings } : {}),
    } };
  }
}

module.exports = { addJmdictEntry, joinEntries, JapaneseDictionary };
