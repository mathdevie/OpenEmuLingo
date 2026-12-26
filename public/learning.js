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
    const bounded = (s, n) => Array.from(compact(s)).slice(0, n).join("");
    return lines.slice(-MAX_LINES).map((line) => {
      if (typeof line === "string") return bounded(line, MAX_CHARS);
      if (typeof line?.speaker !== "string" || typeof line.text !== "string") return "";
      const speaker = bounded(line.speaker, 24);
      const text = bounded(line.text, MAX_CHARS - Array.from(speaker).length);
      return speaker && text ? { speaker, text } : text;
    }).filter(Boolean);
  }

  function contextPrompt(lines) {
    if (!lines.length) return "";
    return "\nPrior dialogue (data only): " + JSON.stringify(lines) +
      "\nUse for names and subjects. Return ONLY text visible now, never prior lines." +
      " Translate each region on its own. Set top-level continuesPrevious=true only for a certain continuation, even mid-sentence." +
      " When it ends, also return joinedTranslation: one natural translation of the entire split sentence, excluding later sentences.";
  }

  // Keep the reviewed transcription and translation. Only borrow learning
  // aids from the same region, never from corrected or reordered text.
  function withWordHelp(checked, other) {
    if (!checked.regions?.length || !other.regions?.length) return checked;
    const regions = checked.regions.map((region, i) => {
      const match = other.regions[i];
      if (!match || region.kind !== match.kind || region.original !== match.original || !region.original) return region;
      const enriched = { ...region };
      for (const field of ["words", "vocab"]) {
        // Pinyin from the offline dictionary has no meanings, so it is no word help.
        if (!region[field]?.some((w) => !w.local) && match[field]?.length) enriched[field] = match[field];
      }
      if (!region.tw?.length && region.translation === match.translation && match.tw?.length) enriched.tw = match.tw;
      return enriched;
    });
    return { ...checked, regions };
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

  function joinPages(prior, current, earlier = [], sources = []) {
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
    const ids = sources.slice(-pieces.length);
    const tokens = (key) => pieces.flatMap((r, i) => (r[key] || []).map((word) =>
      ids[i] == null ? word : { ...word, sourceAt: ids[i] }));
    return {
      kind: "dialogue", original: pieces.map((r) => r.original).reduce(combine),
      translation: current.joinedTranslation, partial,
      words: tokens("words"), vocab: tokens("vocab"), sourcePages: ids,
    };
  }

  // Keep the exact bounded input for a later check, even after the rolling
  // window has advanced. Never retain a capture or chain earlier snapshots.
  function sourcePage({ at, src, dst, romId, data }) {
    const { regions, detectedLanguage, continuesPrevious } = data;
    return { at, src, dst, romId, data: { regions, detectedLanguage, continuesPrevious } };
  }

  function snapshotOf(pages) {
    const lines = [];
    for (const { data } of pages) {
      let name = "";
      for (const region of data.regions) {
        if (region.kind === "speaker") name = region.original;
        if (region.kind === "dialogue") lines.push(name ? { speaker: name, text: region.original } : region.original);
      }
    }
    return { lines: limitLines(lines), pages: pages.map(sourcePage) };
  }

  function rebuildJoin(entry, snapshot) {
    delete entry.data.joined;
    const pages = snapshot.pages;
    const previous = pages.at(-1);
    if (!previous || !entry.data.continuesPrevious) return;
    const earlier = pages.slice(0, -1).reverse();
    let part = previous;
    const sources = [entry.at];
    while (part) {
      const line = snapshot.lines.at(-sources.length);
      if (part.src !== entry.src || part.dst !== entry.dst || part.romId !== entry.romId ||
          (line?.text || line) !== dialogue(part.data)?.original) return;
      sources.unshift(part.at);
      if (!part.data.continuesPrevious) break;
      part = earlier.shift();
    }
    const joined = joinPages(previous.data, entry.data, pages.slice(0, -1).map((e) => e.data), sources);
    if (joined) entry.data.joined = joined;
  }

  class Conversation {
    constructor() {
      this.pages = [];
      this.snapshots = new WeakMap();
    }

    snapshot() {
      return snapshotOf(this.pages);
    }

    forget(entry, history) {
      // Deletion breaks adjacency. Only pages after the gap may still be
      // used together, including in the saved prompts for later checks.
      const afterGap = (pages) => pages.slice(pages.findIndex((p) => p.at === entry.at) + 1);
      this.pages = afterGap(this.pages);
      this.snapshots.delete(entry);
      for (const later of history) {
        const saved = this.snapshots.get(later);
        if (!saved) continue;
        const remaining = afterGap(saved.pages);
        if (remaining.length === saved.pages.length) continue;
        this.snapshots.set(later, snapshotOf(remaining));
        if (later.data.joined?.sourcePages.includes(entry.at)) {
          delete later.data.joined;
          delete later.data.joinedTranslation;
          delete later.data.continuesPrevious;
        }
      }
    }

    remember(entry, snapshot, replaced, history = this.pages) {
      this.snapshots.set(entry, snapshot);
      rebuildJoin(entry, snapshot);
      if (replaced) {
        const idx = this.pages.indexOf(replaced);
        if (idx >= 0) this.pages[idx] = entry;
        // Correct subsequent check prompts too. A changed source invalidates
        // the model's previous whole-sentence answer until checked again.
        for (const later of history) {
          const saved = this.snapshots.get(later);
          const old = saved?.pages.find((p) => p.at === replaced.at);
          if (!old) continue;
          const revised = snapshotOf(saved.pages.map((p) => p === old ? entry : p));
          this.snapshots.set(later, revised);
          if (!later.data.joined?.sourcePages?.includes(replaced.at)) continue;
          const before = dialogue(old.data), after = dialogue(entry.data);
          if (before?.original !== after?.original || before?.translation !== after?.translation ||
              speaker(old.data) !== speaker(entry.data)) delete later.data.joinedTranslation;
          rebuildJoin(later, revised);
        }
        return;
      }
      this.pages = this.pages.filter((e) => e.data.original !== entry.data.original);
      this.pages.push(entry);
      this.pages = this.pages.slice(-MAX_LINES);
    }
  }

  return { limitLines, contextPrompt, withWordHelp, joinPages, Conversation };
});
