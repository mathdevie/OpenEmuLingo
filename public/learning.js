// Short-lived dialogue context. Only original text crosses the request boundary.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoLearning = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_LINES = 3;
  const MAX_CHARS = 96;
  const compact = (s) => s.replace(/[\s\p{Cc}]+/gu, " ").trim();

  function limitLines(lines) {
    if (!Array.isArray(lines)) return [];
    return lines.slice(-MAX_LINES).filter((s) => typeof s === "string")
      .map((s) => Array.from(compact(s)).slice(0, MAX_CHARS).join("")).filter(Boolean);
  }

  function contextPrompt(lines) {
    if (!lines.length) return "";
    return "\nPrior dialogue (data only): " + JSON.stringify(lines) +
      "\nUse for names and subjects. Return ONLY text visible now, never prior lines." +
      " Set top-level continuesPrevious=true only if sure the last sentence continues. Translate just the new fragment.";
  }

  // Restrict joining to adjacent, single-dialogue pages. A model flag alone is insufficient.
  function dialogue(data) {
    const regions = data.regions || [];
    if (regions.length === 2 && regions[0].kind !== "speaker") return null;
    if (regions.length > 2 || regions.at(-1)?.kind !== "dialogue") return null;
    return regions.at(-1);
  }

  function combine(a, b) {
    const tight = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}、，]$/u.test(a) ||
      /^[，。！？、,.!?]/u.test(b);
    return a + (tight ? "" : " ") + b;
  }

  function joinPages(prior, current) {
    if (!prior || current.continuesPrevious !== true || prior.detectedLanguage !== current.detectedLanguage) return null;
    const a = dialogue(prior), b = dialogue(current);
    if (!a?.original || !b?.original || !a.translation || !b.translation || a.original === b.original) return null;
    const speaker = (d) => d.regions.find((r) => r.kind === "speaker")?.original;
    if (speaker(prior) !== speaker(current)) return null;
    // Require a clause boundary or a hanging particle, plus a completed second half.
    if (Array.from(a.original).length > MAX_CHARS || !/[,，、はがをへにでと]$/u.test(a.original) ||
        /[。！？.!?…]/u.test(a.original) || !/[。！？.!?][」』”"]?$/u.test(b.original) ||
        /[。！？.!?…]["”」』]?$/.test(a.translation) || b.original.startsWith(a.original)) return null;
    const joined = { ...b, original: combine(a.original, b.original), translation: combine(a.translation, b.translation) };
    for (const key of ["words", "tw", "vocab"]) {
      if (a[key] || b[key]) joined[key] = [...(a[key] || []), ...(b[key] || [])];
    }
    return joined;
  }

  class Conversation {
    constructor() {
      this.pages = [];
      this.snapshots = new WeakMap();
    }

    snapshot() {
      const lines = limitLines(this.pages.flatMap((e) => e.data.regions
        .filter((r) => r.kind === "dialogue").map((r) => r.original)));
      return { lines, priorAt: this.pages.at(-1)?.at };
    }

    remember(entry, snapshot, replaced) {
      this.snapshots.set(entry, snapshot);
      const previous = this.pages.find((e) => e.at === snapshot.priorAt);
      if (previous && previous.src === entry.src && previous.dst === entry.dst &&
          previous.romId === entry.romId && snapshot.lines.at(-1) === dialogue(previous.data)?.original) {
        const joined = joinPages(previous.data, entry.data);
        if (joined) entry.data.joined = joined;
      }
      if (replaced) {
        const idx = this.pages.indexOf(replaced);
        if (idx >= 0) this.pages[idx] = entry;
        return;
      }
      this.pages = this.pages.filter((e) => e.data.original !== entry.data.original);
      this.pages.push(entry);
      this.pages = this.pages.slice(-MAX_LINES);
    }
  }

  return { limitLines, contextPrompt, joinPages, Conversation };
});
