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
      " Translate each region on its own. Set top-level continuesPrevious=true only for a certain continuation, even mid-sentence." +
      " When it ends, also return joinedTranslation: one natural translation of the entire split sentence, excluding later sentences.";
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

  const speaker = (data) => data.regions.find((r) => r.kind === "speaker")?.original;
  const sentenceEnd = /[。！？.!?]+[」』”"]?/u;

  function openClause(r) {
    if (!r?.original || !r.translation || Array.from(r.original).length > MAX_CHARS ||
        /[。！？.!?…]/u.test(r.original) || /[。！？.!?…]["”」』]?$/.test(r.translation)) return false;
    // A final kana alone may belong to a word (こんにちは, おとうと).
    return /[,，、]$/u.test(r.original) ||
      /[はがをへにでと]$/u.test(r.original) && r.words?.at(-1)?.w === r.original.at(-1) &&
        /particle|partícula|助詞|助词/i.test(r.words.at(-1).pos || r.words.at(-1).g || "");
  }

  function joinPages(prior, current, earlier = []) {
    if (!prior || !current.continuesPrevious || !current.joinedTranslation) return null;
    const final = dialogue(current);
    if (!final?.translation || !final.original) return null;
    const end = sentenceEnd.exec(final.original);
    if (!end || end.index === 0 || final.original.includes("…")) return null;
    const prefix = final.original.slice(0, end.index + end[0].length);
    const pieces = [];
    let page = prior;
    // Follow every confirmed link, never silently truncate a longer sentence.
    while (page) {
      const part = dialogue(page);
      if (pieces.length >= MAX_LINES - 1 || !openClause(part) || speaker(page) !== speaker(current) ||
          page.detectedLanguage !== current.detectedLanguage || prefix.startsWith(part.original)) return null;
      pieces.unshift(part);
      if (!page.continuesPrevious) break;
      page = earlier.at(-pieces.length);
      if (!page) return null;
    }
    const partial = prefix.length !== final.original.length;
    const words = [];
    let offset = 0;
    for (const word of final.words || []) {
      const index = final.original.indexOf(word.w, offset);
      if (index < 0 || index + word.w.length > prefix.length) break;
      words.push(word);
      offset = index + word.w.length;
    }
    pieces.push({ ...final, original: prefix, words, vocab: partial ? [] : final.vocab });
    return {
      kind: "dialogue", original: pieces.map((r) => r.original).reduce(combine),
      translation: current.joinedTranslation, partial,
      words: pieces.flatMap((r) => r.words || []), vocab: pieces.flatMap((r) => r.vocab || []),
    };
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
        const earlier = this.pages.slice(0, this.pages.indexOf(previous));
        const joined = joinPages(previous.data, entry.data, earlier.map((e) => e.data));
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
