// Links a Japanese word to its JMdict dictionary form and checks kanji readings.
// Deinflection uses the rules in ./yomitan (GPL-3.0-or-later, see the file headers).
const { readingKey } = require("../../public/anki.js");
const { englishWords, isEnglish } = require("./english");

const KANJI = /\p{Script=Han}/u;
const fold = (s) => s.replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96));

// ---- Index. One line per spelling, records joined by "|":
//   entry number, flags, deinflection rules, readings of a kanji spelling, English keywords of verbs, adjectives and common words
//   "~" marks a rare reading: accepted, but not shown
//   flags: c = common, p = no noun sense (particles and set phrases), x = archaic or irregular
const RULE = (pos) => (/^v1/.test(pos) ? "v1" : /^v5/.test(pos) ? "v5" : /^vs(-|$)/.test(pos) ? "vs" : pos === "vk" || pos === "vz" ? pos : /^(adj-i|adj-ix|aux-adj)$/.test(pos) ? "adj-i" : "");
const IRREGULAR = /^(ik|iK|sk|sK|ok|oK|rk|rK|io)$/;

function addJmdictEntry(entries, { id, kanji, kana, sense }) {
  const pos = [...new Set(sense.flatMap((s) => s.partOfSpeech))];
  const rules = [...new Set(pos.map(RULE).filter(Boolean))];
  const noun = pos.some((p) => /^(n|pn|num|ctr|n-.*)$/.test(p));
  const old = sense.every((s) => s.misc.some((m) => /^(arch|obs|rare)$/.test(m)));
  const common = [...kanji, ...kana].some((form) => form.common);
  const words = rules.length || common ? englishWords(sense.slice(0, 4).flatMap((s) => s.gloss.slice(0, 3).map((g) => g.text))).slice(0, 8) : [];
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
const PARTICLES = ["は", "が", "を", "に", "へ", "と", "で", "も", "の", "や", "か", "ね", "よ", "な", "わ", "ぞ", "ぜ", "さ", "だ",
  "には", "では", "とは", "へは", "にも", "でも", "から", "まで", "より", "だけ", "など", "です", "からは", "までは", "だった", "でした"];
const HELPERS = new Set(["くれる", "くださる", "ください", "もらう", "いただく", "あげる", "やる", "みる", "いく", "くる", "ほしい"]);
// Dialect and classical forms look like many ordinary words, so they are not used.
const UNUSUAL = /^(kansai-ben|n-slang|imperative negative slang|volitional slang|-ふ|-き|-む|-ぬ|-ざる|-え|-げ|-まい|-んばかり|-んとする)/;
const VOICE = /potential|passive|causative/;
// A potential verb has no command and no "let's": あけなさい is only from あける, not from あく.
const COMMAND = /^(imperative|-なさい|volitional)$/;

const isPlainVerb = (p) => !p.grammars[0].length && (p.tail || p.rules.some((r) => r !== "vs"));
const bare = (p) => p.grammars.every((g) => g.join() === "continuative");

// Romaji without the differences between spelling systems: long vowels, si/shi, n/m.
const loose = (text) => readingKey(text).normalize("NFD").replace(/[^a-z]/g, "").replace(/ou/g, "o").replace(/([aiueo])\1+/g, "$1")
  .replace(/sy(?=[auo])/g, "sh").replace(/ty(?=[auo])/g, "ch").replace(/zy(?=[auo])/g, "j").replace(/jy(?=[auo])/g, "j").replace(/si/g, "shi").replace(/ti/g, "chi")
  .replace(/tu/g, "tsu").replace(/(?<![sc])hu/g, "fu").replace(/zi/g, "ji").replace(/dzu|du/g, "zu").replace(/m(?=[bp])/g, "n").replace(/tch/g, "cch");

// A name can look like any word: みずは, あきた, 明. The model often marks it in its meaning.
function isName(word, text) {
  const gloss = String(word.g || "");
  if (/proper|\bname\b|propio|propre|eigen|固有|专有|專有|고유/i.test(word.pos || "")) return true;
  if (/\([^)]*\bname\b[^)]*\)|\b(given|proper|first|family|last|female|male|girl'?s|boy'?s|person'?s|character'?s|place) name\b/i.test(gloss)) return true;
  if (/^\p{Lu}\p{Ll}+$/u.test(gloss.trim())) return true;
  const sounds = [word.r, word.k, text].map((x) => loose(x || "")).filter((x) => x.length > 2);
  const parts = gloss.split(/[^\p{L}\p{M}'-]+/u).map(loose);
  return sounds.some((x) => parts.includes(x) || parts.join("") === x);
}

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
    const out = new Map();
    const suru = this.transformer.getConditionFlagsFromPartsOfSpeech(["vs"]);
    for (const { text: form, conditions, trace } of this.transformer.transform(text)) {
      const grammar = trace.map((t) => t.transform);
      if (grammar.some((g) => UNUSUAL.test(g)) || (grammar.includes("potential") && grammar.some((g) => COMMAND.test(g)))) continue;
      const add = (records, tail = "") => {
        for (const record of records) {
          if (record.old) continue;
          const key = form + record.id;
          if (!out.has(key)) out.set(key, { ...record, form, tail, grammars: [] });
          out.get(key).grammars.push(grammar);
        }
      };
      add(this.records(form).filter((r) => !conditions || conditions & this.transformer.getConditionFlagsFromPartsOfSpeech(r.rules)));
      // JMdict lists 勉強 with "takes する", not 勉強する.
      if (form.length > 2 && form.endsWith("する") && (!conditions || conditions & suru)) {
        add(this.records(form.slice(0, -2)).filter((r) => r.rules.includes("vs")), "する");
      }
    }
    return [...out.values()];
  }

  // Is this form the potential, passive or causative of another verb? 呼ばれる is the passive of 呼ぶ.
  voices(form, base) {
    return this.parses(form).filter((p) => p.form === base).flatMap((p) => p.grammars.flat()).filter((step) => VOICE.test(step));
  }

  // The parses of the one dictionary form that the text can have here, or [] when that is not certain.
  // "meaning" has the English words of the model's gloss. Only it can choose between several forms.
  choose(parses, meaning, needsMeaning = false) {
    // An uncommon verb is no reason to doubt the potential of a common one.
    parses = parses.filter((p) => p.common || !p.grammars.every((g) => g.includes("potential")));
    const forms = new Map();
    for (const p of parses) forms.set(p.form, [...(forms.get(p.form) || []), p]);
    if (forms.size === 1 && !needsMeaning) return parses;
    const names = [...forms.keys()];
    // われた is from われる, or from わる "can break". The meanings are too close to choose.
    if (names.some((a) => names.some((b) => a !== b && this.voices(a, b).includes("potential")))) return [];
    // Keywords stand in the dictionary's order.
    const places = (name) => forms.get(name).map((p) => p.words.flatMap((w, i) => (meaning.has(w) ? [i] : [])));
    const clear = names.filter((name) => places(name).some((at) => at[0] === 0 || at.length > 1));
    // 呼ばれる has its own entry with the meaning of 呼ぶ. Then the simple verb is the dictionary form.
    // Not for causatives: 動かす is another verb than 動く.
    const chosen = clear.filter((name) => !clear.some((base) => base !== name && this.voices(name, base).some((step) => /passive/.test(step))));
    if (chosen.length) return chosen.length === 1 ? forms.get(chosen[0]) : [];
    const fitting = names.filter((name) => places(name).some((at) => at.length));
    return fitting.length === 1 && places(fitting[0]).some((at) => at[0] < 4) ? forms.get(fitting[0]) : [];
  }

  // Finds the dictionary form. Particles and helper verbs are divided off for the lookup only.
  lookup(text, meaning, given) {
    const parses = this.heard(this.parses(text), text, given);
    const inflected = parses.filter((p) => p.grammars[0].length);
    // An uncommon set phrase can also be a verb and a particle: 探しに.
    const plain = parses.filter((p) => !p.grammars[0].length && !(p.phrase && !p.common && !p.rules.length));
    if (plain.length) {
      // した can be "below" or "did". A verb or adjective in its plain form stays as it is.
      if (!inflected.length || plain.some(isPlainVerb)) return { text, parses: plain, form: text };
      // A noun can come from its verb with the same meaning: はなし "talk". It stays as it is.
      const chosen = this.choose(inflected.filter((p) => !bare(p)), meaning, true);
      return chosen.length ? this.result(text, chosen) : null;
    }
    if (inflected.length) {
      const chosen = this.choose(inflected, meaning, inflected.every(bare));
      return chosen.length ? this.result(text, chosen) : null;
    }
    // なまえは is "name" and は, but みずは can be a name: the meaning must fit the word before the particle.
    const divided = new Map();
    for (const particle of PARTICLES) {
      if (!text.endsWith(particle) || text.length === particle.length) continue;
      const stem = text.slice(0, -particle.length);
      const all = this.parses(stem);
      const verbs = all.filter(isPlainVerb);
      const chosen = this.choose(verbs.length ? verbs : all.filter((p) => !parses.length || p.grammars[0].length), meaning, true);
      if (chosen.length) divided.set(stem, { ...this.result(stem, chosen), particle });
    }
    if (divided.size) return divided.size === 1 ? [...divided.values()][0] : null;
    // 教えてくれた: the learner looks up 教える. The helper verb after て is another word.
    const helper = /^(.+[てで])(\p{Script=Hiragana}+)$/u.exec(text);
    if (helper && this.parses(helper[2]).some((p) => HELPERS.has(p.form))) {
      const chosen = this.choose(this.parses(helper[1]).filter((p) => p.grammars[0].length), meaning);
      if (chosen.length) return { ...this.result(helper[1], chosen), grammar: [], particle: helper[2] };
    }
    return null;
  }

  result(text, chosen) {
    const paths = new Set(chosen.flatMap((p) => p.grammars.map((g) => g.join(" "))));
    return { text, parses: chosen, form: chosen[0].form, grammar: paths.size === 1 ? chosen[0].grammars[0] : [] };
  }

  // 入った read はいった is only from 入る はいる. With no match at all, keep every parse to show the difference.
  heard(parses, text, given) {
    if (!given || !KANJI.test(text)) return parses;
    const same = parses.filter((p) => this.spoken(p, text).some((r) => agrees(r, given)));
    return same.length ? same : parses;
  }

  // Kana readings of the text as written, from the reading of its dictionary form.
  spoken(parse, text) {
    const form = parse.form;
    const tail = parse.tail;
    const readings = parse.readings.map((r) => r + tail);
    if (!parse.grammars[0].length) return readings;
    let shared = 0;
    while (shared < form.length && form[shared] === text[shared]) shared++;
    const ending = fold(form.slice(shared));
    const written = text.slice(shared);
    if (KANJI.test(ending + written)) return [];
    // いい has no other forms: 良かった is only よかった.
    return readings.filter((r) => fold(r).endsWith(ending) && !/^~?いい$/.test(r)).flatMap((r) => {
      const stem = r.slice(0, r.length - ending.length);
      if (r.replace("~", "") === "くる") return [(/^(な|ら|れ(?!ば)|よ|い$|さ|ず|ぬ)/.test(written) ? "こ" : /^(る|れば)/.test(written) ? "く" : "き") + written];
      return [stem + written];
    });
  }

  // The dictionary readings if a kanji word differs from all of them, else null. "field" says that the kana differ.
  disagreement(word, { text, parses, particle }, meaning) {
    if (!KANJI.test(text) || particle) return null;
    if (!parses.some((p) => p.grammars[0].length || isPlainVerb(p))) {
      // A single kanji, a number or a name has more readings than the dictionary lists.
      if ([...text].length < 2 || /[一二三四五六七八九十百千万何]/.test(text) || !this.choose(parses, meaning, true).length) return null;
    }
    const possible = parses.flatMap((p) => this.spoken(p, text).map((r) => ({ reading: r.replace("~", ""), common: p.common && !r.startsWith("~"), usual: !r.startsWith("~") })));
    const kana = String(word.k || "").replace(/[\s・]/gu, "");
    const field = !possible.length ? "" : kana && !possible.some((p) => agrees(p.reading, kana)) ? "k"
      : word.r && !possible.some((p) => agrees(p.reading, word.r)) ? "r" : "";
    if (!field) return null;
    const best = possible.filter((p) => p.common).length ? possible.filter((p) => p.common) : possible.filter((p) => p.usual);
    const readings = [...new Map(best.map((p) => [fold(p.reading), p.reading]).reverse()).values()].reverse().slice(0, 2);
    return readings.length ? { readings, ...(field === "k" ? { field } : {}) } : null;
  }

  // Returns a copy with the dictionary's findings, or the same word when there are none.
  // The model's own fields never change.
  check(word, language = "") {
    const text = String(word.w || "").normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, "");
    if (!/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text) || [...text].length > 24 || isName(word, text)) return word;
    const meaning = new Set(isEnglish(language) ? englishWords([word.g || ""]) : []);
    const found = this.lookup(text, meaning, word.k || word.r);
    if (!found) return word;
    const form = found.form === text ? "" : found.form;
    const different = this.disagreement(word, found, meaning) || this.particleSound(word, found);
    if (!different && !form) return word;
    const ids = new Set(found.parses.map((p) => p.id));
    return { ...word, dict: {
      ...(form ? { form, ...(found.grammar.length ? { grammar: found.grammar } : {}), ...(ids.size === 1 && !different ? { entry: [...ids][0] } : {}) } : {}),
      ...different,
    } };
  }

  // The particles は and へ are read wa and e. The meaning has already proved that this is a particle.
  particleSound(word, { particle }) {
    const [sound, written] = { は: ["wa", /ha$/i], へ: ["e", /he$/i] }[particle?.slice(-1)] || [];
    return sound && written.test(word.r || "") ? { readings: [word.r.replace(written, sound)] } : null;
  }
}

// Compound words often voice the first consonant: 本 can be ほん, ぼん or ぽん.
const voiced = (kana) => [kana, ...["かがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとど", "はばひびふぶへべほぼ", "はぱひぴふぷへぺほぽ"].flatMap((pairs) => {
  const at = pairs.indexOf(fold(kana)[0]);
  return at >= 0 && at % 2 === 0 ? [pairs[at + 1] + kana.slice(1)] : [];
})];
// Kana must be the same. Romaji can be in any usual spelling.
const agrees = (listed, given) => voiced(listed.replace("~", "")).some((r) => (/[a-z]/i.test(given) ? loose(r) === loose(given) : readingKey(r) === readingKey(given)));

module.exports = { addJmdictEntry, joinEntries, JapaneseDictionary };
