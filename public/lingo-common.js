// Browser helpers shared by the main page (app.js) and the second-screen panel (panel.js):
// API base, DOM helper, voice (Gemini TTS with Web Speech fallback), reading aids and Anki export.
(function (root) {
  "use strict";
  const C = root.LingoChinese;

  // ---- API base: same origin when served by server.js; localhost:3000 when hosted on GitHub Pages.
  // Override with ?api=http://host:port (saved in localStorage); ?api= (empty) clears it.
  const API = (() => {
    try {
      const q = new URLSearchParams(location.search).get("api");
      if (q !== null) { q ? localStorage.setItem("gbat-api", q) : localStorage.removeItem("gbat-api"); }
      const saved = localStorage.getItem("gbat-api");
      if (saved) return saved.replace(/\/+$/, "");
    } catch {}
    return location.hostname.endsWith(".github.io") ? "http://localhost:3000" : "";
  })();

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const SYMBOLS = /[\p{So}\p{Cf}\uFE0F\u2190-\u21FF]/gu;
  const stripSymbols = (v) => String(v ?? "").replace(SYMBOLS, "").replace(/\s{2,}/g, " ").trim();
  const hasText = (v) => /[\p{L}\p{N}]/u.test(v);

  async function postJSON(path, body) {
    const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "HTTP " + r.status), { status: r.status, code: j.code });
    return j;
  }

  // ---- Voice
  const VOICE_LANG = {
    Spanish: "es-ES", English: "en-US", French: "fr-FR", German: "de-DE", Italian: "it-IT", Portuguese: "pt-PT",
    Japanese: "ja-JP", Korean: "ko-KR", Chinese: "zh-CN", "Chinese (Simplified)": "zh-CN", "Chinese (Traditional)": "zh-TW", Mandarin: "zh-CN",
  };
  function voiceLang(name) {
    const n = String(name || "").trim().toLowerCase();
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
    function stop() {
      seq++;
      if (audio) { audio.pause(); audio = null; }
      if (root.speechSynthesis) speechSynthesis.cancel();
    }
    async function say(text, lang) {
      text = stripSymbols(text);
      if (!text) return;
      last = { text, lang };
      stop();
      const id = seq;
      const engine = getEngine();
      const tryGemini = engine === "gemini" || (engine === "auto" && serverHasTts());
      if (tryGemini) {
        const voice = getVoice() || "";
        const key = voice + "|" + text;
        try {
          let url = cache.get(key);
          if (!url) {
            const r = await fetch(API + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: voice || undefined, language: lang }) });
            if (!r.ok) {
              const j = await r.json().catch(() => ({}));
              throw Object.assign(new Error(j.error || "TTS " + r.status), { code: j.code });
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
          onInfo(e);
        }
      }
      return browserSay(text, lang) ? "browser" : null; // graceful fallback
    }
    return { say, stop, replay: () => (last ? say(last.text, last.lang) : null), get last() { return last; } };
  }

  // ---- Reading aids
  // aids = { zh: "pinyin"|"zhuyin"|"off", ja: "furigana"|"romaji"|"off", tones: true|false }
  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  function readingFor(w, aids = {}) {
    if (!w) return "";
    if (w.n && C) {
      if (aids.zh === "off") return "";
      return aids.zh === "zhuyin" ? C.toZhuyin(w.n) : w.r || C.numberedToMarked(w.n);
    }
    if (w.k || KANA.test(w.w || "")) {
      if (aids.ja === "off") return "";
      if (aids.ja === "romaji") return w.r || "";
      return w.k || ""; // furigana only when there is kanji
    }
    return w.r || "";
  }

  // Word text with one span per Han character colored by tone (t1..t5), when pinyin lines up.
  function toneText(text, numbered, on = true) {
    const span = el("span", "wt");
    const syl = on && C && numbered ? C.numberedSyllables(numbered) : [];
    const chars = [...String(text || "")];
    const han = chars.filter((ch) => C && C.isHan(ch));
    if (!syl.length || han.length !== syl.length) { span.textContent = text; return span; }
    let i = 0;
    for (const ch of chars) {
      if (C.isHan(ch)) span.append(el("span", "t" + C.toneOf(syl[i++]), ch));
      else span.append(document.createTextNode(ch));
    }
    return span;
  }

  // Reading line colored by tone too (one span per syllable).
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
  function wordButton(w, { aids = {}, gloss = true, layout = "classic", onClick } = {}) {
    const b = el("button", "w" + (w.n ? " zh" : ""));
    b.type = "button";
    const reading = readingFor(w, aids);
    const rd = reading ? toneReading(reading, w.n, aids.tones !== false, aids.zh === "zhuyin") : null;
    const face = toneText(w.w, w.n, aids.tones !== false);
    const g = gloss ? el("span", "g", w.g || "\u00a0") : null;
    if (layout === "stack") { if (rd) b.append(rd); b.append(face); if (g) b.append(g); }
    else { if (g) b.append(g); b.append(face); if (rd) b.append(rd); }
    if (onClick) b.addEventListener("click", () => onClick(w, b));
    return b;
  }

  // ---- Anki export (tab separated: front / back). In Anki: File → Import.
  function exportAnki(vocab, filename = "vocabulary-anki.txt") {
    const f = (s) => String(s || "").replace(/[\t\r\n]+/g, " ").trim();
    const lines = vocab.map((v) => [f(v.term + (v.reading ? " (" + v.reading + ")" : "")), f((v.meaning || "") + (v.partOfSpeech ? " [" + v.partOfSpeech + "]" : "") + (v.example ? " — " + v.example + (v.exampleTr ? " = " + v.exampleTr : "") : ""))].join("\t"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
    a.download = filename;
    a.click();
  }

  // ---- Tutor Q&A box (POST /api/ask)
  function askBox({ getContext, labels = {} }) {
    const box = el("form", "ask");
    const input = el("input");
    input.type = "text";
    input.maxLength = 500;
    input.placeholder = labels.placeholder || "Ask about this dialogue…";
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
        out.replaceChildren(el("div", "ask-q", "❓ " + question), el("div", "ask-a", j.answer));
        input.value = "";
      } catch (err) {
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

  root.Lingo = { API, el, stripSymbols, hasText, postJSON, VOICE_LANG, voiceLang, browserSay, createSpeaker, readingFor, toneText, toneReading, wordButton, exportAnki, askBox };
})(window);
