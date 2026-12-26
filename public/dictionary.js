// What the learner sees from the offline dictionaries, on both screens.
// Nothing at all when the dictionary agrees or has no entry.
(function (root) {
  "use strict";
  const C = root.LingoChinese;

  const T = {
    en: { ai: "AI", dictionary: "Dictionary", sources: "Sources", missing: "not installed",
      zh: "Chinese readings", changes: "Definitions removed, readings re-indexed." },
    es: { ai: "IA", dictionary: "Diccionario", sources: "Fuentes", missing: "no instalado",
      zh: "Lecturas del chino", changes: "Sin definiciones, lecturas reindexadas." },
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

  function shown(reading, numbered, aids) {
    return aids?.zh === "zhuyin" && C.markedToNumbered(reading) ? C.toZhuyin(numbered || C.markedToNumbered(reading)) : reading;
  }

  function mark(button, word) {
    const readings = readingsOf(word);
    if (!readings.length) return;
    button.classList.add("differs");
    button.setAttribute("aria-description", `${t("dictionary")}: ${readings.join(" / ")}`);
  }

  // One line under the word: both readings, only when they disagree.
  function show(head, word, aids) {
    head.parentElement.querySelector(".wp-dict")?.remove();
    const readings = readingsOf(word);
    if (!readings.length) return;
    const own = word.r || word.reading || "";
    head.after(el("div", "wp-dict", `${t("ai")}: ${shown(own, word.n || word.readingNumbered, aids)} · ` +
      `${t("dictionary")}: ${readings.map((r) => shown(r, "", aids)).join(" / ")}`));
  }

  const savedReading = (card) => root.LingoAnki.fullReading(card, t("dictionary").toLowerCase());

  const SOURCES = [
    { lang: "zh", name: "CC-CEDICT", by: "MDBG", url: "https://www.mdbg.net/chinese/dictionary?page=cc-cedict",
      licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/" },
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
        `${t(s.lang)} · ${editions[s.lang] || t("missing")}. ${t("changes")}`);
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
