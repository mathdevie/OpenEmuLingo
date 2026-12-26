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
  // Short names for the Yomitan rules. A rule without a name here is left out.
  const GRAMMAR = {
    en: { "-ます": "polite", "-た": "past", "-て": "te-form", negative: "negative", "-ん": "negative", "-ぬ": "negative", "-ず": "without doing", passive: "passive",
      causative: "make or let", "short causative": "make or let", potential: "can", "potential or passive": "can or passive", imperative: "command", "-なさい": "command",
      volitional: "let's", "-ば": "if", "-たら": "if, when", "-ゃ": "if", "-たり": "doing things like", "-いる": "ongoing", "-たい": "want to", "-すぎる": "too much", "-過ぎる": "too much",
      "-そう": "looks like", "-しまう": "completely", "-ちゃう": "completely", "-ちまう": "completely", "-く": "adverb", "-さ": "noun", "-おく": "in advance", "-がる": "seems to feel" },
    es: { "-ます": "cortés", "-た": "pasado", "-て": "forma te", negative: "negativo", "-ん": "negativo", "-ぬ": "negativo", "-ず": "sin hacer", passive: "pasiva",
      causative: "hacer que", "short causative": "hacer que", potential: "poder", "potential or passive": "poder o pasiva", imperative: "orden", "-なさい": "orden",
      volitional: "vamos a", "-ば": "si", "-たら": "si, cuando", "-ゃ": "si", "-たり": "cosas como", "-いる": "en curso", "-たい": "querer", "-すぎる": "demasiado", "-過ぎる": "demasiado",
      "-そう": "parece", "-しまう": "por completo", "-ちゃう": "por completo", "-ちまう": "por completo", "-く": "adverbio", "-さ": "sustantivo", "-おく": "de antemano", "-がる": "parece sentir" },
  };
  const t = (k) => (T[document.documentElement.lang] || T.en)[k];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Saved history and imported backups are untrusted, so check the shape.
  const readingsOf = (word) => (Array.isArray(word?.dict?.readings) ? word.dict.readings.filter((r) => typeof r === "string" && r) : []);

  function grammarLine(rules) {
    const names = GRAMMAR[document.documentElement.lang] || GRAMMAR.en;
    return (Array.isArray(rules) ? rules : []).filter((rule, i) => Object.hasOwn(names, rule) && (rule !== "-て" || i === rules.length - 1))
      .map((rule) => names[rule]).slice(0, 3).join(names === GRAMMAR.en ? " " : ", ");
  }

  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  function shown(reading, numbered, aids) {
    if (KANA.test(reading)) return aids?.ja === "romaji" ? root.LingoAnki.readingKey(reading) : reading;
    return aids?.zh === "zhuyin" && C.markedToNumbered(reading) ? C.toZhuyin(numbered || C.markedToNumbered(reading)) : reading;
  }

  function mark(button, word) {
    const readings = readingsOf(word);
    if (!readings.length) return;
    button.classList.add("differs");
    button.setAttribute("aria-description", `${t("dictionary")}: ${readings.join(" / ")}`);
  }

  // Under the word: its dictionary form if the line has another one, and
  // both readings if they disagree. "answer" is the reply of the word lookup.
  function show(head, word, aids, answer) {
    for (const old of head.parentElement.querySelectorAll(".wp-dict")) old.remove();
    const own = word.dict || !answer ? word : answer;
    const lines = [];
    const form = own.dict?.form;
    if (typeof form === "string" && form) {
      const grammar = grammarLine(own.dict.grammar);
      lines.push(`${word.w} → ${form}${grammar && " · " + grammar}`);
    }
    const readings = readingsOf(own);
    if (readings.length) {
      const reading = (aids?.ja !== "romaji" && own.k) || own.r || own.reading || own.k || "";
      lines.push(`${t("ai")}: ${shown(reading, own.n || own.readingNumbered, aids)} · ` +
        `${t("dictionary")}: ${readings.map((r) => shown(r, "", aids)).join(" / ")}`);
    }
    head.after(...lines.map((line) => el("div", "wp-dict", line)));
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

  root.LingoDictionary = { mark, show, savedReading };
})(window);
