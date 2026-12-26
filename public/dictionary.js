// What the learner sees from the offline dictionaries, on both screens.
// Nothing at all when the dictionary agrees, has no entry or is not installed.
(function (root) {
  "use strict";
  const C = root.LingoChinese;

  const T = {
    en: { ai: "AI", dictionary: "Dictionary", from: "from",
      zh: "Chinese readings", ja: "Japanese forms and readings", rules: "Japanese word forms", changes: "Shortened and re-indexed.", modified: "Modified." },
    es: { ai: "IA", dictionary: "Diccionario", from: "de",
      zh: "Lecturas del chino", ja: "Formas y lecturas del japonés", rules: "Formas de palabras japonesas", changes: "Abreviado y reindexado.", modified: "Modificado." },
  };
  // Only negation, tense and a few certain names are translated. Other forms have several meanings:
  // 行かれた can be passive or honorific, 結婚している is a state. They keep their Japanese name.
  const GRAMMAR = {
    en: { "-ます": "polite", negative: "negative", "-ん": "negative", "-ず": "negative", "-た": "past", "-て": "te-form", imperative: "command", "-なさい": "command", "-ば": "if" },
    es: { "-ます": "cortés", negative: "negativo", "-ん": "negativo", "-ず": "negativo", "-た": "pasado", "-て": "forma te", imperative: "orden", "-なさい": "orden", "-ば": "si" },
  };
  const FORMS = { passive: "れる・られる", potential: "potential", "potential or passive": "られる", causative: "せる・させる", "short causative": "す・さす", volitional: "う・よう",
    "-たら": "たら", "-たり": "たり", "-いる": "ている", "-たい": "たい", "-すぎる": "すぎる", "-過ぎる": "過ぎる", "-そう": "そう", "-しまう": "てしまう", "-ちゃう": "ちゃう",
    "-ちまう": "ちまう", "-く": "く", "-さ": "さ", "-おく": "ておく", "-がる": "がる" };
  const ORDER = ["-ます", "negative", "-ん", "-ず", "-た"];
  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const t = (k) => (T[document.documentElement.lang] || T.en)[k];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Politeness, negation and tense come first. If a step has no name here, the line has no grammar.
  function grammarLine(rules) {
    const names = GRAMMAR[document.documentElement.lang] || GRAMMAR.en;
    // て in the middle only joins the next part.
    const steps = rules.filter((rule, i) => rule !== "-て" || i === rules.length - 1);
    const known = (rule) => typeof rule === "string" && (Object.hasOwn(names, rule) || Object.hasOwn(FORMS, rule));
    if (!steps.every(known) || steps.filter((rule) => names[rule] === names.negative).length > 1) return "";
    const first = ORDER.filter((rule) => steps.includes(rule));
    const rest = steps.filter((rule) => !first.includes(rule));
    return [first.map((rule) => names[rule]).join(names === GRAMMAR.en ? " " : ", "),
      ...rest.map((rule) => names[rule] || FORMS[rule])].filter(Boolean).join(", ");
  }

  // Both sides of a dispute, in the same script.
  function sides(view, aids) {
    const given = view[view.field];
    const latin = /[a-z]/i.test(given);
    const write = (reading) => {
      if (KANA.test(reading)) return latin || aids?.ja === "romaji" ? root.LingoAnki.readingKey(reading) : reading;
      return aids?.zh === "zhuyin" && !KANA.test(view.w) && C.markedToNumbered(reading) ? C.toZhuyin(C.markedToNumbered(reading)) : reading;
    };
    const hidden = latin && aids?.ja === "furigana" && !view.n; // no romaji beside kana
    return hidden ? ["", view.readings.join(" / ")] : [write(given), view.readings.map(write).join(" / ")];
  }

  function mark(button, word) {
    const view = root.LingoAnki.wordView(word);
    if (!view.readings.length) return;
    button.classList.add("differs");
    button.setAttribute("aria-description", `${t("dictionary")}: ${view.readings.join(" / ")}`);
  }

  // Under the word: both readings, only if they disagree.
  function show(head, view, aids) {
    head.parentElement.querySelector(".wp-dict")?.remove();
    if (!view.readings.length) return;
    const [given, listed] = sides(view, aids);
    head.after(el("div", "wp-dict", `${given ? `${t("ai")}: ${given} · ` : ""}${t("dictionary")}: ${listed}`));
  }

  // "from 出る（でる）, past" when the line has another form of the word.
  function form(view, aids) {
    if (!view.form) return "";
    const kana = aids?.ja === "furigana" && view.formKana;
    return [`${t("from")} ${view.form}${kana ? `（${kana}）` : ""}`, grammarLine(view.grammar)].filter(Boolean).join(", ");
  }

  // The reading in the word card, the same on both screens. A word that is its own reading needs none.
  function reading(view, aids) {
    const kept = root.LingoAnki.cardReading(view, aids);
    return (view.n && root.Lingo.readingFor(view, aids)) || (kept === view.w ? "" : kept);
  }

  const savedReading = (card) => root.LingoAnki.fullReading(card, t("dictionary").toLowerCase());

  const SOURCES = [
    { lang: "zh", name: "CC-CEDICT", by: "MDBG", url: "https://www.mdbg.net/chinese/dictionary?page=cc-cedict",
      licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/" },
    { lang: "ja", name: "JMdict", by: "James William Breen, EDRDG", url: "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
      licence: "EDRDG, CC BY-SA 4.0", licenceUrl: "https://www.edrdg.org/edrdg/licence.html" },
    { lang: "ja", name: "Yomitan", by: "Yomitan Authors", url: "https://github.com/yomidevs/yomitan", licence: "GPL-3.0", licenceUrl: "https://www.gnu.org/licenses/gpl-3.0.html" },
  ];

  function link(text, url) {
    const a = el("a", "link", text);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }

  // The credits of the installed dictionaries. Without one, nothing is shown.
  async function sources() {
    const editions = await fetch(root.Lingo.API + "/api/dictionaries").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const used = SOURCES.filter((s) => editions[s.lang]);
    const box = document.querySelector("[data-sources]");
    box.hidden = !used.length;
    box.ontoggle = () => box.replaceChildren(box.firstElementChild, ...used.map((s) => {
      const row = el("p", "hint");
      row.append(link(s.name, s.url), ` · ${s.by} · `, link(s.licence, s.licenceUrl), el("br"),
        s.name === "Yomitan" ? `${t("rules")}. ${t("modified")}` : `${t(s.lang)} · ${editions[s.lang]}. ${t("changes")}`);
      return row;
    }));
  }

  root.LingoDictionary = { mark, show, form, reading, savedReading, grammarLine, sources };
})(window);
