// What the learner sees from the offline dictionaries, on both screens.
// Nothing at all when the dictionary agrees or has no entry.
(function (root) {
  "use strict";
  const C = root.LingoChinese;

  const T = {
    en: { ai: "AI", dictionary: "Dictionary", sources: "Sources", missing: "not installed",
      zh: "Chinese readings", ja: "Japanese forms and readings", rules: "Japanese word forms", changes: "Shortened and re-indexed.", modified: "Modified." },
    es: { ai: "IA", dictionary: "Diccionario", sources: "Fuentes", missing: "no instalado",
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
      if (aids?.zh !== "zhuyin" || KANA.test(view.w) || !C.markedToNumbered(reading)) return reading;
      return C.toZhuyin(view.field === "n" ? reading : C.markedToNumbered(reading));
    };
    const pair = [write(given), view.readings.map(write).join(" / ")];
    return pair[0] === pair[1] ? [given, view.readings.join(" / ")] : pair;
  }

  function mark(button, word) {
    const view = root.LingoAnki.wordView(word);
    if (!view.readings.length) return;
    button.classList.add("differs");
    button.setAttribute("aria-description", `${t("dictionary")}: ${view.readings.join(" / ")}`);
  }

  // Under the word: its dictionary form if the line has another one, and both readings if they disagree.
  function show(head, word, aids, answer) {
    for (const old of head.parentElement.querySelectorAll(".wp-dict")) old.remove();
    const view = root.LingoAnki.wordView(word, answer);
    const lines = [];
    if (view.form) {
      const grammar = grammarLine(view.grammar);
      lines.push(`${view.w} → ${view.form}${grammar && " · " + grammar}`);
    }
    if (view.readings.length) {
      const [given, listed] = sides(view, aids);
      lines.push(`${t("ai")}: ${given} · ${t("dictionary")}: ${listed}`);
    }
    head.after(...lines.map((line) => el("div", "wp-dict", line)));
  }

  // The reading in the word card, the same on both screens.
  function reading(word, aids, answer) {
    const view = root.LingoAnki.wordView(word, answer);
    return (view.n && root.Lingo.readingFor(view, aids)) || view.r || view.k;
  }

  const savedReading = (card) => root.LingoAnki.fullReading(card, t("dictionary").toLowerCase()) + (card.dictForm ? ` → ${card.dictForm}` : "");

  const SOURCES = [
    { lang: "zh", name: "CC-CEDICT", by: "MDBG", url: "https://www.mdbg.net/chinese/dictionary?page=cc-cedict",
      licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/" },
    { lang: "ja", name: "JMdict", by: "James William Breen, EDRDG", url: "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
      licence: "EDRDG, CC BY-SA 4.0", licenceUrl: "https://www.edrdg.org/edrdg/licence.html" },
    { name: "Yomitan", by: "Yomitan Authors", url: "https://github.com/yomidevs/yomitan", licence: "GPL-3.0", licenceUrl: "https://www.gnu.org/licenses/gpl-3.0.html" },
  ];

  function link(text, url) {
    const a = el("a", "link", text);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }

  // The credits are always there, also without a server or an index.
  async function renderSources(box) {
    const editions = await fetch(root.Lingo.API + "/api/dictionaries").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const list = el("div", "sources");
    for (const s of SOURCES) {
      const row = el("p");
      row.append(link(s.name, s.url), ` · ${s.by} · `, link(s.licence, s.licenceUrl), el("br"),
        s.lang ? `${t(s.lang)} · ${editions[s.lang] || t("missing")}. ${t("changes")}` : `${t("rules")}. ${t("modified")}`);
      list.append(row);
    }
    box.querySelector(".sources")?.remove();
    box.append(list);
  }

  for (const box of document.querySelectorAll("[data-sources]")) {
    const title = el("span");
    const summary = el("summary");
    summary.append(title);
    box.append(summary);
    const label = () => { title.textContent = t("sources"); };
    label();
    new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    box.addEventListener("toggle", () => { if (box.open) renderSources(box); });
  }

  root.LingoDictionary = { mark, show, reading, savedReading, grammarLine };
})(window);
