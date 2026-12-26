// Browser helpers shared by the main page (app.js) and the second-screen panel (panel.js):
// API base, DOM helper, voice (Gemini TTS with Web Speech fallback), reading aids and Anki export.
(function (root) {
  "use strict";
  const C = root.LingoChinese;

  // ---- API base: same origin when served by server.js; localhost:3000 when hosted on GitHub Pages.
  // Override with ?api=http://host:port (saved in localStorage); ?api= (empty) clears it.
  // An address on another computer needs a confirmation.
  const HOME = location.hostname.endsWith(".github.io") ? "http://localhost:3000" : "";
  const read = (key) => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
  const write = (key, value) => { try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); return true; } catch { return false; } };

  // Only the parts that name a server. "" for anything that is not http(s).
  function serverAddress(raw) {
    try {
      const u = new URL(raw);
      return /^https?:$/.test(u.protocol) && u.hostname ? (u.origin + u.pathname).replace(/\/+$/, "") : "";
    } catch { return ""; }
  }
  function approved(address) {
    const u = new URL(address);
    if (isLocalHost(u.hostname) || u.origin === location.origin || read("gbat-api-ok") === address) return true;
    let es = false;
    try { es = JSON.parse(read("gbat-prefs") || "{}").ui === "es"; } catch {}
    const yes = typeof root.confirm === "function" && root.confirm(es
      ? "¿Usar el servidor " + u.host + "?\n\nRecibirá las imágenes y los textos de tus juegos. Acepta solo si es tuyo."
      : "Use the server " + u.host + "?\n\nIt will receive the images and text of your games. Accept only if it is yours.");
    if (yes) write("gbat-api-ok", address);
    return yes;
  }
  const API = (() => {
    const q = new URLSearchParams(location.search).get("api");
    if (q !== null) {
      const address = serverAddress(q);
      if (!q) write("gbat-api", "");
      else if (address && approved(address)) { write("gbat-api", address); return address; }
      try { // do not ask again on reload
        const u = new URL(location.href);
        u.searchParams.delete("api");
        history.replaceState(null, "", u);
      } catch {}
    }
    const saved = serverAddress(read("gbat-api"));
    if (saved && approved(saved)) return saved;
    write("gbat-api", "");
    return HOME;
  })();

  // ---- "Remember on this device": stored together with the server it was typed for.
  const KEY_STORE = "gbat-gemini-key";
  const SERVER = API || location.origin;
  function rememberedKey() {
    const server = read(KEY_STORE + "-server");
    // Keys saved by older releases have no server. They were typed for the normal address.
    return (server ? server === SERVER : API === HOME) ? read(KEY_STORE) : "";
  }
  function rememberKey(key) {
    // Remove the old key first, so it can never be left beside the new address.
    return write(KEY_STORE, "") && write(KEY_STORE + "-server", key && SERVER) && write(KEY_STORE, key);
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // One set of line icons for both screens: <i data-icon="save"></i> in the page, icon("save") in code.
  const ICONS = {
    translate: "M2 5h13M8 2v3m4 0C11 11 7 15 3 17m2-9 6 7m1 6 5-13 5 13m-8-4h6",
    voice: "M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q6 7 0 14",
    mute: "M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6",
    save: "M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7",
    load: "M3 5h7l2 3h9v11H3z",
    side: "M3 5h18v14H3zM14 5v14",
    menu: "M4 6h16M4 12h16M4 18h16",
    settings: "M4 7h9m5 0h2M4 17h2m5 0h9M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M6 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
    back: "M15 5l-7 7 7 7",
    close: "M6 6l12 12M18 6 6 18",
  };
  function icon(name) {
    const i = el("i", "icon");
    i.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICONS[name] + '"/></svg>'; // only the constants above
    return i;
  }
  function iconButton(name, label, onClick) {
    const b = el("button", "ico");
    b.type = "button";
    b.title = label;
    b.append(icon(name));
    b.addEventListener("click", onClick);
    return b;
  }
  const fillIcons = () => document.querySelectorAll("i[data-icon]").forEach((i) => i.replaceWith(icon(i.dataset.icon)));

  const { stripSymbols } = C;
  const hasText = (v) => /[\p{L}\p{N}]/u.test(v);

  // ---- Secure-context safe helpers (plain http:// LAN origins have isSecureContext === false)
  function bytesToUuidV4(b) {
    b[6] = (b[6] & 0x0f) | 0x40; // RFC 4122 version 4
    b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant 1
    let hex = "";
    for (let i = 0; i < 16; i++) hex += b[i].toString(16).padStart(2, "0");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function uuid() {
    try {
      const c = root.crypto || (typeof crypto !== "undefined" ? crypto : null);
      if (c && typeof c.randomUUID === "function") return c.randomUUID();
      if (c && typeof c.getRandomValues === "function") {
        const b = new Uint8Array(16);
        c.getRandomValues(b);
        return bytesToUuidV4(b);
      }
    } catch {}
    const b = new Uint8Array(16);
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    return bytesToUuidV4(b);
  }

  async function copyText(text) {
    const str = String(text ?? "");
    try {
      const nav = root.navigator || (typeof navigator !== "undefined" ? navigator : null);
      if (root.isSecureContext !== false && nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
        await nav.clipboard.writeText(str);
        return true;
      }
    } catch {}
    try {
      const doc = root.document || (typeof document !== "undefined" ? document : null);
      if (!doc || !doc.body || typeof doc.execCommand !== "function") return false;
      const ta = doc.createElement("textarea");
      ta.value = str;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      doc.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        if (typeof ta.setSelectionRange === "function") ta.setSelectionRange(0, str.length);
        return !!doc.execCommand("copy");
      } finally {
        doc.body.removeChild(ta);
      }
    } catch { return false; }
  }

  function isLocalHost(host) {
    const h = String(host || "").toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h.endsWith(".localhost");
  }

  function isInsecureLan(win = root) {
    try {
      if (!win || win.isSecureContext !== false) return false;
      const loc = win.location || {};
      if (loc.protocol && loc.protocol !== "http:") return false;
      return !isLocalHost(loc.hostname);
    } catch { return false; }
  }

  // Safe feature detection for restricted APIs (never throws when isSecureContext === false or API is absent).
  function capabilities(win = root) {
    const nav = (win && win.navigator) || {};
    const c = (win && win.crypto) || {};
    const secure = !!(win && win.isSecureContext);
    const has = (fn) => { try { return !!fn(); } catch { return false; } };
    return {
      secureContext: secure,
      gamepad: has(() => typeof nav.getGamepads === "function"),
      wakeLock: has(() => secure && !!nav.wakeLock && typeof nav.wakeLock.request === "function"),
      serviceWorker: has(() => secure && !!nav.serviceWorker && typeof nav.serviceWorker.register === "function"),
      storage: has(() => !!nav.storage && typeof nav.storage.persist === "function"),
      subtle: has(() => secure && !!c.subtle),
      clipboard: has(() => secure && !!nav.clipboard && typeof nav.clipboard.writeText === "function"),
    };
  }

  // Only offer the billing link supplied by the server, and only on the AI Studio origin.
  function billingUrl(error) {
    if (error?.code !== "gemini_billing") return "";
    try {
      const url = new URL(error.billingUrl);
      return url.origin === "https://aistudio.google.com" ? url.href : "";
    } catch { return ""; }
  }

  async function postJSON(path, body) {
    const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "HTTP " + r.status), { status: r.status, code: j.code, billingUrl: j.billingUrl });
    return j;
  }

  // ---- Voice
  const VOICE_LANG = {
    Spanish: "es-ES", English: "en-US", French: "fr-FR", German: "de-DE", Italian: "it-IT", Portuguese: "pt-PT",
    Japanese: "ja-JP", Korean: "ko-KR", Chinese: "zh-CN", "Chinese (Simplified)": "zh-CN", "Chinese (Traditional)": "zh-TW", Mandarin: "zh-CN",
  };
  function voiceLang(name) {
    const n = (C ? C.normalizeLanguageName(name) : String(name || "").trim()).toLowerCase();
    if (!n) return "";
    const exact = Object.keys(VOICE_LANG).find((k) => k.toLowerCase() === n);
    if (exact) return VOICE_LANG[exact];
    if (C && C.isChineseLang(n)) return C.isTraditional(n) ? "zh-TW" : "zh-CN";
    const part = Object.keys(VOICE_LANG).find((k) => n.includes(k.toLowerCase()));
    return part ? VOICE_LANG[part] : "";
  }

  function browserSay(text, lang) {
    if (!root.speechSynthesis || !text) return false;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const code = voiceLang(lang);
    if (code) u.lang = code;
    speechSynthesis.speak(u);
    return true;
  }

  // engine: "auto" (Gemini when the server has a key, else browser) | "gemini" | "browser"
  function createSpeaker({ getEngine = () => "auto", getVoice = () => "", serverHasTts = () => false, onInfo = () => {} } = {}) {
    const cache = new Map(); // voice|text -> blob URL
    let audio = null;
    let seq = 0;
    let last = null;
    let autoBillingShown = false;
    function stop() {
      seq++;
      if (audio) { audio.pause(); audio = null; }
      if (root.speechSynthesis) speechSynthesis.cancel();
    }
    async function say(text, lang, savedVoice, { automatic = false } = {}) {
      text = stripSymbols(text);
      if (!text) return;
      last = { text, lang, savedVoice };
      stop();
      const id = seq;
      const engine = getEngine();
      const tryGemini = engine === "gemini" || (engine === "auto" && serverHasTts());
      if (tryGemini && !(automatic && autoBillingShown)) {
        const voice = savedVoice || getVoice() || "";
        const key = voice + "|" + text;
        try {
          let url = cache.get(key);
          if (!url) {
            const r = await fetch(API + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: voice || undefined, language: lang }) });
            if (!r.ok) {
              const j = await r.json().catch(() => ({}));
              throw Object.assign(new Error(j.error || "TTS " + r.status), { code: j.code, billingUrl: j.billingUrl });
            }
            url = URL.createObjectURL(await r.blob());
            cache.set(key, url);
            if (cache.size > 60) { const [k, u] = cache.entries().next().value; URL.revokeObjectURL(u); cache.delete(k); }
          }
          if (id !== seq) return;
          audio = new Audio(url);
          await audio.play();
          return "gemini";
        } catch (e) {
          if (id !== seq) return;
          if (automatic && e.code === "gemini_billing") autoBillingShown = true;
          onInfo(e);
        }
      }
      return browserSay(text, lang) ? "browser" : null; // graceful fallback
    }
    return { say, stop, replay: () => (last ? say(last.text, last.lang, last.savedVoice) : null), get last() { return last; } };
  }

  function savedSentence(card, speaker, label) {
    const line = el("div", "vex", card.example);
    if (card.audioText === card.example) {
      line.append(iconButton("voice", label, () => speaker.say(card.audioText, card.lang, card.audioVoice)));
    }
    return line;
  }

  // ---- Reading aids
  // aids = { zh: "pinyin"|"zhuyin"|"off", ja: "furigana"|"romaji"|"off", tones: true|false }
  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  // Saved lines can hold pinyin and tone numbers that disagree. The shown pinyin decides (see chinese.js).
  const pinyin = (w) => (w && w.n && C ? C.completeReading(w) : w);

  function readingFor(w, aids = {}) {
    if (!w) return "";
    w = pinyin(w);
    if (w.n && C) {
      if (aids.zh === "off") return "";
      return aids.zh === "zhuyin" ? C.toZhuyin(w.n) : w.r || C.numberedToMarked(w.n);
    }
    if (w.k || KANA.test(w.w || "")) {
      if (aids.ja === "off") return "";
      if (aids.ja === "romaji") return C?.particleReading(w) || w.r || "";
      return w.k || ""; // furigana only when there is kanji
    }
    return w.r || "";
  }

  // The reading a card keeps: pinyin, or kana while Furigana is selected.
  function cardReading(w, aids = {}) {
    if (w.n) return pinyin(w).r;
    if (aids.ja !== "furigana") return w.r || w.k || "";
    if (w.k) return w.k;
    if (!KANA.test(w.w || "") || C.hanChars(w.w).length) return w.r || "";
    const spoken = { "は": "わ", "へ": "え", "を": "お" }[w.w];
    return spoken && /^(?:wa|e|o)$/.test(C.particleReading(w) || "") ? spoken : w.w;
  }
  function gameCard(w, region, entry, detail = {}, { aids, history } = {}) {
    const furigana = aids?.ja === "furigana";
    // A sentence keeps its spelling (は), a single particle shows its sound (わ).
    const token = (x) => ({ ...x, r: furigana && !x.n && (x.k || KANA.test(x.w || "")) ? x.k || x.w : cardReading(x, aids) });
    const words = region.words || [];
    const plain = furigana && !words.some((x) => C.hanChars(x.w).length) && words.some((x) => KANA.test(x.w || ""));
    // Kanji without furigana in the line: the lookup may know its kana.
    const kana = furigana && !w.k && C.hanChars(w.w || w.term).length && detail.kana;
    return root.LingoAnki.gameCard({ ...w, r: kana || cardReading(w, aids) },
      { ...region, words: plain ? [] : words.map(token) }, entry, detail, history);
  }

  // "from 出る（でる）" when the line has another form of the word.
  function baseForm(w, detail, aids = {}, label) {
    const base = w.b || detail.base;
    if (!base || base === w.w) return "";
    const kana = aids.ja === "furigana" && base === detail.base && detail.baseKana;
    return label.replace("{form}", base + (kana ? `（${kana}）` : ""));
  }

  // An example with its pinyin, zhuyin or kana. A tap on the sentence reads it aloud.
  function exampleRow(ex, aids = {}, onListen, label) {
    const chinese = C.looksChinese(ex.text);
    const reading = !ex.reading || (KANA.test(ex.reading) ? aids.ja : chinese && aids.zh) === "off" ? ""
      : chinese && aids.zh === "zhuyin" ? C.toZhuyin(C.markedToNumbered(ex.reading)) : ex.reading;
    const row = el("div", "wp-ex");
    const line = el("div", "wp-ext", ex.text);
    line.title = label;
    line.addEventListener("click", onListen);
    row.append(line);
    if (reading) row.append(el("div", "wp-exr", reading));
    if (ex.translation) row.append(el("div", "wp-exm", ex.translation));
    return row;
  }

  // The rest of a word card: one example, and all else after a tap.
  function wordMore(body, d, { row, t }) {
    const [first, ...others] = d.examples || [];
    if (first) body.append(row(first));
    const rest = [d.otherMeanings && el("div", "wp-other", t("also") + d.otherMeanings), ...others.map(row),
      d.note && el("div", "wp-note", d.note)].filter(Boolean);
    if (!rest.length) return;
    const more = el("button", "quiet more", t("more"));
    more.type = "button";
    more.addEventListener("click", () => {
      more.replaceWith(...rest);
      body.parentElement.scrollIntoView({ block: "nearest" });
    });
    body.append(more);
  }

  // The grammar note of a line. It opens on request, and stays open when the card is drawn again.
  let openNote = "";
  function noteBox(text, label) {
    const box = el("details", "note");
    box.open = openNote === text;
    box.append(el("summary", "quiet", label), el("div", null, text));
    box.addEventListener("toggle", () => { openNote = box.open ? text : openNote === text ? "" : openNote; });
    return box;
  }

  // Moves through the controls of a screen with the D-pad. A presses the marked one.
  // A new drawing of the card replaces its elements: the mark then goes to the same one, such as the third word.
  const CONTROLS = "button, select, input:not([type=file]), summary, a[href], label.btn";
  function padFocus(roots) {
    let index = -1;
    let node = null, kind = "", nth = 0;
    const kindOf = (n) => n.id || n.className.split(" ")[0] || n.tagName;
    const items = () => roots().flatMap((root) => [...root.querySelectorAll(CONTROLS)])
      .filter((n) => !n.disabled && n.checkVisibility());
    // The controls, with index on the marked one.
    function sync() {
      const list = items();
      if (index < 0 || !list.length) return list;
      let at = list.indexOf(node);
      if (at < 0) at = list.indexOf(list.filter((n) => kindOf(n) === kind)[nth]);
      index = at >= 0 ? at : Math.min(index, list.length - 1);
      return list;
    }
    function paint(scroll) {
      for (const n of document.querySelectorAll(".padfocus")) n.classList.remove("padfocus");
      const list = sync();
      if (index < 0 || !list.length) return;
      mark(list);
      node.classList.add("padfocus");
      if (scroll) node.scrollIntoView({ block: "nearest" });
    }
    function mark(list) {
      node = list[index];
      kind = kindOf(node);
      nth = list.filter((n) => kindOf(n) === kind).indexOf(node);
    }
    function move(name, list) {
      const sideways = name === "LEFT" || name === "RIGHT", sign = name === "RIGHT" || name === "DOWN" ? 1 : -1;
      // [start, end] along the way, and across it
      const box = (n) => { const r = n.getBoundingClientRect(); const x = [r.left, r.right], y = [r.top, r.bottom]; return sideways ? [x, y] : [y, x]; };
      const gap = (a, b) => Math.max(0, a[0] - b[1], b[0] - a[1]);
      const middle = (a) => (a[0] + a[1]) / 2;
      const from = box(list[index]);
      let best = Infinity, next = index;
      list.forEach((n, i) => {
        const to = box(n), aside = gap(from[1], to[1]);
        // A row or a column ends at its edge.
        if (i === index || (middle(to[0]) - middle(from[0])) * sign <= 1 || (sideways ? aside > 0 : gap(from[0], to[0]) === 0 && aside > 0)) return;
        // The next row first, then the nearest control in it.
        const cost = 20 * gap(from[0], to[0]) + aside + Math.abs(middle(to[0]) - middle(from[0])) / 100 + Math.abs(middle(to[1]) - middle(from[1])) / 1000;
        if (cost < best) { best = cost; next = i; }
      });
      index = next;
      mark(list);
    }
    return {
      start(selector) {
        const list = items();
        index = Math.max(0, list.findIndex((n) => selector && n.matches(selector)));
        if (list.length) mark(list); else index = -1;
        paint(true);
      },
      clear() { index = -1; paint(); },
      paint,
      key(name) {
        const list = sync();
        if (index < 0 || !list.length) return this.start();
        mark(list);
        if (name !== "A") move(name, list);
        else if (node.tagName === "SELECT") {
          node.selectedIndex = (node.selectedIndex + 1) % node.options.length;
          node.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (node.matches("input:not([type=checkbox])")) node.focus();
        else node.click();
        paint(true);
      },
    };
  }

  // One request for each word in its line, also when it is tapped twice.
  const lookups = new Map();
  function lookupWord(w, region, language, target) {
    const body = { word: w.w, reading: pinyin(w).r || w.k || "", meaning: w.g || "", sentence: region.original,
      translation: region.translation, sourceLanguage: language || "auto", targetLanguage: target };
    const key = JSON.stringify(body);
    if (!lookups.has(key)) {
      const answer = postJSON("/api/word", body);
      lookups.set(key, answer);
      answer.catch(() => lookups.delete(key)); // a failed lookup can be tried again
      if (lookups.size > 300) lookups.delete(lookups.keys().next().value);
    }
    return lookups.get(key);
  }

  // The reading carries the tone colors, one span for each syllable. The characters keep the text color.
  function toneReading(reading, numbered, on = true, zhuyin = false) {
    const span = el("span", "rd");
    const syl = on && C && numbered ? C.numberedSyllables(numbered) : [];
    let parts = String(reading || "").split(/\s+/).filter(Boolean);
    if (syl.length && parts.length !== syl.length && !zhuyin && C && C.splitMarked) {
      const split = C.splitMarked(reading);
      if (split.length === syl.length) parts = split;
    }
    if (!syl.length || parts.length !== syl.length) { span.textContent = reading; return span; }
    parts.forEach((p, i) => {
      if (i) span.append(document.createTextNode(" "));
      span.append(el("span", "t" + C.toneOf(syl[i]), p));
    });
    return span;
  }

  // A clickable word block. layout "stack" (panel): reading / word / gloss. layout "classic" (main): gloss / word / reading.
  // open and close are the marks that touch the word, as in 「行こう」.
  function wordButton(word, { aids = {}, gloss = false, layout = "classic", onClick, open, close } = {}) {
    const w = pinyin(word);
    const b = el("button", "w" + (w.n ? " zh" : "") + (open ? " opened" : "") + (close ? " marked" : ""));
    b.type = "button";
    const reading = readingFor(w, aids);
    const rd = reading ? toneReading(reading, w.n, aids.tones !== false, aids.zh === "zhuyin") : null;
    const face = el("span", "wl");
    const long = (marks) => (marks.length > 1 ? " long" : "");
    if (open) face.append(el("span", "separator open" + long(open), open));
    face.append(el("span", "wt", w.w));
    if (close) face.append(el("span", "separator" + long(close), close));
    const g = gloss ? el("span", "g", w.g || "\u00a0") : null;
    if (layout === "stack") { if (rd) b.append(rd); b.append(face); if (g) b.append(g); }
    else { if (g) b.append(g); b.append(face); if (rd) b.append(rd); }
    if (onClick) b.addEventListener("click", () => onClick(word, b));
    return b;
  }

  // Keep the original separators in place, even when the model omits them from words.
  // Marks go to the word they touch: 。 to the one before, 「 to the one after.
  function appendWords(row, text, words, button) {
    const line = stripSymbols(text);
    const gaps = [];
    let offset = 0;
    for (const w of words) {
      const at = line.indexOf(w.w, offset);
      if (at < 0) {
        // If a chip paraphrases the source, keep the exact line available too.
        row.replaceChildren(el("span", "source-line", line), ...words.map((x) => button(x)));
        return;
      }
      gaps.push(line.slice(offset, at).trim());
      offset = at + w.w.length;
    }
    gaps.push(line.slice(offset).trim());
    const marks = gaps.map((gap, i) => {
      const close = i ? gap.match(/^[。，、！？：；…」』）〉》】”’!?.,:;)\]]*/u)[0] : "";
      const open = i < words.length ? gap.slice(close.length).match(/[「『（〈《【“‘¿¡(\[]*$/u)[0] : "";
      return { close, open, rest: gap.slice(close.length, gap.length - open.length).trim() };
    });
    const nodes = [];
    marks.forEach(({ rest }, i) => {
      if (rest) nodes.push(el("span", "separator alone", rest));
      if (i < words.length) nodes.push(button(words[i], { open: marks[i].open, close: marks[i + 1].close }));
    });
    row.append(...nodes);
  }

  // Keep the original pages in history. A confirmed continuation changes only
  // the displayed dialogue (and hence the sentence used by word lookups).
  function displayRegions(data) {
    const pages = data.regions?.length ? data.regions : [{ kind: "dialogue", original: data.original, translation: data.translation }];
    return data.joined ? pages.map((r) => r.kind === "dialogue" ? data.joined : r) : pages;
  }

  function nextStage(data, stage, aids) {
    // Kana need no furigana, but the learner can still tap them before
    // revealing the sentence. Reading preferences only affect the annotation.
    const language = data.detectedLanguage;
    const supportsReadings = C?.isJapaneseLang(language) || C?.isChineseLang(language) || C?.isKoreanLang(language);
    return stage === 0 && displayRegions(data).some((r) =>
      r.words?.some((w) => hasText(w.w) && (supportsReadings || KANA.test(w.w) || w.n || w.k || readingFor(w, aids)))) ? 1 : 2;
  }

  function renderDialogue(out, data, { stage, reveal, aids, t, card, openWord }) {
    const regions = displayRegions(data);
    if (stage < 2) {
      // Word lookups and revealing the sentence are independent actions.
      const next = nextStage(data, stage, aids);
      const study = el(stage ? "div" : "button", "region study");
      for (const r of regions) {
        const row = el("span", r.kind === "speaker" ? "speaker" : "o");
        if (stage === 1 && r.words?.length) {
          appendWords(row, r.original, r.words, (w, marks) => wordButton(w, {
            ...marks, aids, layout: "stack", onClick: (_, btn) => openWord(w, r, btn),
          }));
        } else row.textContent = stripSymbols(r.original);
        study.append(row);
      }
      const label = el(stage ? "button" : "span", "step-label", t(next === 1 ? "showReading" : "showMeaning"));
      const target = stage ? label : study;
      target.type = "button";
      target.addEventListener("click", () => reveal(next));
      study.append(label);
      out.append(study);
      return;
    }
    let speaker = null;
    for (const region of regions) {
      if (region.kind === "speaker") {
        if (speaker) out.append(card(speaker, null));
        speaker = region;
      } else {
        out.append(card(region, speaker));
        speaker = null;
      }
    }
    if (speaker) out.append(card(speaker, null));
    if (data.joined) {
      const page = el("details", "page-only");
      page.open = !!data.joined.partial;
      page.append(el("summary", null, t("pageOnly")), el("div", null, data.original), el("div", null, data.translation));
      out.append(page);
    }
  }

  // ---- Anki export: rich ZIP bundle (TSV + media), text-only TSV, and optional AnkiConnect push.
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // Fetches cached TTS audio from /api/tts (cacheOnly: true by default so exports never trigger bulk TTS API calls).
  async function fetchTtsAudio({ text, voice = "", language = "", cacheOnly = true }) {
    const cleaned = stripSymbols(text);
    if (!cleaned || !hasText(cleaned)) return null;
    try {
      const r = await fetch(API + "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleaned, voice: voice || undefined, language: language || undefined, cacheOnly: !!cacheOnly }),
      });
      if (!r.ok || r.status === 204) return null;
      const bytes = new Uint8Array(await r.arrayBuffer());
      const type = (r.headers.get("content-type") || "audio/wav").split(";")[0].trim();
      return bytes.length ? { bytes, type } : null;
    } catch { return null; }
  }

  function exportAnki(vocab, filename = "vocabulary-anki.tsv") {
    const content = root.LingoAnki ? root.LingoAnki.formatAnkiTsv(vocab) : (() => {
      const f = (s) => String(s || "").replace(/[\t\r\n]+/g, " ").trim();
      return vocab.map((v) => [f(v.term + (v.reading ? " (" + v.reading + ")" : "")), f((v.meaning || "") + (v.partOfSpeech ? " [" + v.partOfSpeech + "]" : "") + (v.example ? " — " + v.example + (v.exampleTr ? " = " + v.exampleTr : "") : ""))].join("\t")).join("\n");
    })();
    downloadBlob(new Blob([content], { type: "text/tab-separated-values;charset=utf-8" }), filename);
  }

  async function exportAnkiZip(vocab, { includeAudio = true, filename = "openemulingo-anki.zip" } = {}) {
    if (!root.LingoAnki) return exportAnki(vocab);
    const bundle = await root.LingoAnki.buildAnkiBundle(vocab, {
      fetchAudio: includeAudio ? (opts) => fetchTtsAudio({ ...opts, cacheOnly: true }) : null,
    });
    downloadBlob(new Blob([bundle.zip], { type: "application/zip" }), filename);
    return bundle;
  }

  async function pushAnkiConnect(vocab, { url, deck, model, includeAudio = true } = {}) {
    if (!root.LingoAnki) throw new Error("Anki module unavailable");
    return root.LingoAnki.pushToAnkiConnect(vocab, {
      url, deck, model,
      fetchAudio: includeAudio ? (opts) => fetchTtsAudio({ ...opts, cacheOnly: true }) : null,
    });
  }

  // ---- Tutor Q&A box (POST /api/ask)
  function askBox({ getContext, labels = {}, inputId = "askinput", onError = () => {} }) {
    const box = el("form", "ask");
    const input = el("input");
    input.type = "text";
    input.id = inputId;
    input.name = inputId;
    input.maxLength = 500;
    input.placeholder = labels.placeholder || "Ask about this line";
    input.setAttribute("aria-label", input.placeholder);
    input.setAttribute("enterkeyhint", "send");
    const btn = el("button", "btn", labels.ask || "Ask");
    btn.type = "submit";
    const out = el("div", "ask-out");
    out.hidden = true;
    const row = el("div", "ask-row");
    row.append(input, btn);
    box.append(row, out);
    box.addEventListener("submit", async (e) => {
      e.preventDefault();
      const question = input.value.trim();
      if (!question) return;
      btn.disabled = true;
      out.hidden = false;
      out.className = "ask-out";
      out.textContent = labels.thinking || "Thinking…";
      try {
        const ctx = getContext() || {};
        const j = await postJSON("/api/ask", { question, context: ctx, answerLanguage: ctx.targetLanguage });
        out.replaceChildren(el("div", "ask-q", question), el("div", "ask-a", j.answer));
        input.value = "";
      } catch (err) {
        onError(err);
        out.className = "ask-out err";
        out.textContent = err.status ? err.message : labels.offline || "Can't reach the server.";
      } finally {
        btn.disabled = false;
      }
    });
    // keys typed here must not reach the emulator / shortcuts
    input.addEventListener("keydown", (e) => e.stopPropagation());
    input.addEventListener("keyup", (e) => e.stopPropagation());
    return box;
  }

  root.Lingo = { API, el, icon, iconButton, fillIcons, stripSymbols, hasText, uuid, copyText, isLocalHost, isInsecureLan, capabilities, billingUrl, postJSON, VOICE_LANG, voiceLang, browserSay, createSpeaker, savedSentence, rememberedKey, rememberKey, readingFor, cardReading, gameCard, baseForm, exampleRow, wordMore, noteBox, padFocus, lookupWord, toneReading, wordButton, appendWords, displayRegions, nextStage, renderDialogue, downloadBlob, fetchTtsAudio, exportAnki, exportAnkiZip, pushAnkiConnect, askBox };
})(window);
