// Second-screen companion panel (/panel): AYN Thor bottom screen, phone or tablet.
// Follows the main emulator tab in real time (SSE) and can ask it to translate. See lib/sessions.js.
(function () {
  "use strict";
  const { API, el, stripSymbols, hasText, postJSON } = Lingo;
  const $ = (id) => document.getElementById(id);

  const T = {
    en: {
      originalFirst: "Original first", showReading: "Show readings", showMeaning: "Show meaning", pageOnly: "This page only",
      pairTitle: "Connect to OpenEmuLingo", pairIntro: "Enter the pairing code shown in the main screen: Menu → Second screen.", connect: "Connect",
      badCode: "That code is not active. Check the code on the main screen (Menu → Second screen).", offline: "Can't reach the server.",
      checkAgain: "Check again (slower)", tryAgain: "Try again", tryStrong: "Check with the stronger model (slower)",
      billing: "Gemini credit is used up.", billingLink: "Open AI Studio billing",
      translate: "Translate", replay: "Voice", saveWord: "Save", savedWord: "Saved", latest: "Latest",
      waiting: "Waiting for the first translation… Press Translate here or on the main screen.",
      askTutor: "Ask the tutor", askPlaceholder: "Ask about this dialogue (grammar, a word…)", ask: "Ask", thinking: "Thinking…",
      history: "Dialogue history", vocab: "Saved vocabulary", exportAnki: "Export for Anki",
      exportAnkiZip: "Export Anki (.zip)", exportAnkiTsv: "Export TSV", sendAnkiConnect: "AnkiConnect",
      ankiConnectSettings: "AnkiConnect settings (optional)", acUrl: "URL", acDeck: "Deck", acModel: "Note type",
      acHint: "On-demand only (never called automatically). Configure AnkiConnect webCorsOriginList or use Export Anki (.zip).",
      acSending: "Sending to AnkiConnect…", acDone: "AnkiConnect: {added} added, {dup} duplicates.", acPartial: "AnkiConnect: {added} added, {dup} duplicates, {failed} failed ({err}).", acErr: "AnkiConnect failed: {err}",
      zipExported: "Exported {n} card(s) ({m} media file(s)) to openemulingo-anki.zip",
      vocabEmpty: "Tap a word, then Save.",
      settings: "Panel settings", chinese: "Chinese reading", tones: "Tone colors", japanese: "Japanese reading", glosses: "Glosses",
      normal: "Normal", large: "Large", extraLarge: "Extra large",
      voiceOn: "Voice plays on", thisScreen: "This screen", mainScreen: "Main screen", textSize: "Text size", pairCode: "Code", changeCode: "Change code",
      close: "Close", on: "On", off: "Off", connected: "Connected · {code}", mainOffline: "Main screen offline · {code}", connecting: "Connecting…",
      lookingUp: "Looking it up…", also: "Also: ", examples: "Examples", remove: "Remove", noMain: "The main screen is not connected.", sent: "Sent to the main screen",
      undo: "Undo", tooMany: "Too many wrong codes. Wait one minute.",
      listen: "Listen", tapWord: "Tap a word for its meaning",
      lanHttpsHint: "Plain HTTP on LAN: enable HTTPS (Tailscale Serve or mkcert) or Chrome's #unsafely-treat-insecure-origin-as-secure flag for full Gamepad API, Wake Lock, and PWA install on AYN Thor. Storage (localStorage/IndexedDB) is per-origin when switching http:// to https://.",
    },
    es: {
      originalFirst: "Original primero", showReading: "Ver lecturas", showMeaning: "Ver significado", pageOnly: "Solo esta página",
      pairTitle: "Conectar con OpenEmuLingo", pairIntro: "Escribe el código que aparece en la pantalla principal: Menú → Segunda pantalla.", connect: "Conectar",
      badCode: "Ese código no está activo. Revisa el código en la pantalla principal (Menú → Segunda pantalla).", offline: "No se puede conectar con el servidor.",
      checkAgain: "Revisar (más lento)", tryAgain: "Reintentar", tryStrong: "Revisar con el modelo avanzado (más lento)",
      billing: "Se agotó el crédito de Gemini.", billingLink: "Abrir facturación de AI Studio",
      translate: "Traducir", replay: "Voz", saveWord: "Guardar", savedWord: "Guardada", latest: "Última",
      waiting: "Esperando la primera traducción… Pulsa Traducir aquí o en la pantalla principal.",
      askTutor: "Preguntar al tutor", askPlaceholder: "Pregunta sobre este diálogo (gramática, una palabra…)", ask: "Preguntar", thinking: "Pensando…",
      history: "Historial de diálogos", vocab: "Vocabulario guardado", exportAnki: "Exportar para Anki",
      exportAnkiZip: "Exportar Anki (.zip)", exportAnkiTsv: "Exportar TSV", sendAnkiConnect: "AnkiConnect",
      ankiConnectSettings: "Ajustes de AnkiConnect (opcional)", acUrl: "URL", acDeck: "Mazo", acModel: "Tipo de nota",
      acHint: "Solo bajo demanda (nunca se llama automáticamente). Configura webCorsOriginList en AnkiConnect o usa Exportar Anki (.zip).",
      acSending: "Enviando a AnkiConnect…", acDone: "AnkiConnect: {added} añadidas, {dup} duplicadas.", acPartial: "AnkiConnect: {added} añadidas, {dup} duplicadas, {failed} fallidas ({err}).", acErr: "Error de AnkiConnect: {err}",
      zipExported: "Exportadas {n} tarjeta(s) ({m} archivo(s) multimedia) en openemulingo-anki.zip",
      vocabEmpty: "Toca una palabra y luego Guardar.",
      settings: "Ajustes del panel", chinese: "Lectura del chino", tones: "Colores de tono", japanese: "Lectura del japonés", glosses: "Glosas",
      normal: "Normal", large: "Grande", extraLarge: "Muy grande",
      voiceOn: "La voz suena en", thisScreen: "Esta pantalla", mainScreen: "Pantalla principal", textSize: "Tamaño de texto", pairCode: "Código", changeCode: "Cambiar código",
      close: "Cerrar", on: "Sí", off: "No", connected: "Conectado · {code}", mainOffline: "Pantalla principal desconectada · {code}", connecting: "Conectando…",
      lookingUp: "Buscando información…", also: "También: ", examples: "Ejemplos", remove: "Quitar", noMain: "La pantalla principal no está conectada.", sent: "Enviado a la pantalla principal",
      undo: "Deshacer", tooMany: "Demasiados códigos incorrectos. Espera un minuto.",
      listen: "Escuchar", tapWord: "Toca una palabra para ver su significado",
      lanHttpsHint: "HTTP sin cifrar en LAN: activa HTTPS (Tailscale Serve o mkcert) o la opción #unsafely-treat-insecure-origin-as-secure de Chrome para Gamepad API, Wake Lock e instalación PWA completos en AYN Thor. El almacenamiento (localStorage/IndexedDB) es por origen al pasar de http:// a https://.",
    },
  };
  let state = null; // last state published by the main tab
  const lang = () => (state && T[state.ui] ? state.ui : (navigator.language || "en").startsWith("es") ? "es" : "en");
  function t(k, vars) {
    let s = (T[lang()] || T.en)[k] ?? T.en[k] ?? k;
    if (vars) for (const v in vars) s = s.replaceAll("{" + v + "}", vars[v]);
    return s;
  }
  function applyT() {
    document.documentElement.lang = lang();
    document.querySelectorAll("[data-t]").forEach((n) => { n.textContent = t(n.dataset.t); });
  }

  // ---- panel prefs (this device only)
  const PDEF = { zh: "pinyin", ja: "furigana", tones: true, gloss: true, voiceOn: "here", text: 1, acUrl: "http://127.0.0.1:8765", acDeck: "OpenEmuLingo", acModel: "Basic" };
  let pp = { ...PDEF };
  try { Object.assign(pp, JSON.parse(localStorage.getItem("gbat-panel-prefs") || "{}")); } catch {}
  if (![1, 1.25, 1.5].includes(pp.text)) pp.text = PDEF.text;
  const parseVal = (v) => { try { return JSON.parse(v); } catch { return v; } };
  function applyPP() {
    document.documentElement.style.setProperty("--ts", pp.text);
    document.querySelectorAll(".seg[data-ppref] button").forEach((b) => b.classList.toggle("on", parseVal(b.dataset.val) === pp[b.parentElement.dataset.ppref]));
  }
  document.querySelectorAll(".seg[data-ppref] button").forEach((b) => b.addEventListener("click", () => {
    pp[b.parentElement.dataset.ppref] = parseVal(b.dataset.val);
    localStorage.setItem("gbat-panel-prefs", JSON.stringify(pp));
    applyPP();
    renderCurrent();
  }));
  const aids = () => ({ zh: pp.zh, ja: pp.ja, tones: pp.tones });

  // ---- pairing
  const norm = (c) => String(c || "").trim().toUpperCase().replace(/[\s-]/g, "");
  let code = norm(new URLSearchParams(location.search).get("code") || localStorage.getItem("gbat-panel-code") || "");
  let es = null;
  let mainOnline = false;
  let lastEventId = "";
  let joinTimer = 0;
  let joinSeq = 0;
  function cancelJoin() {
    if (joinTimer) { clearTimeout(joinTimer); joinTimer = 0; }
  }

  function showPair(err) {
    cancelJoin();
    $("pair").hidden = false;
    $("app").hidden = true;
    $("pairinput").value = code;
    $("pairerr").hidden = !err;
    $("pairerr").textContent = err || "";
    setConn("off", t("connecting"));
    $("conntext").textContent = "";
    setTimeout(() => $("pairinput").focus(), 50);
  }
  $("pairform").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = norm($("pairinput").value);
    if (c) join(c);
  });

  async function join(c) {
    cancelJoin();
    const seq = ++joinSeq;
    code = c;
    let snap = null;
    try {
      const r = await fetch(API + "/api/session/" + encodeURIComponent(c));
      if (seq !== joinSeq) return;
      if (r.status === 404) return showPair(t("badCode"));
      if (r.status === 429) return showPair(t("tooMany"));
      if (!r.ok) throw new Error();
      snap = await r.json().catch(() => null);
    } catch {
      if (seq !== joinSeq) return;
      showPair(t("offline"));
      joinTimer = setTimeout(() => { joinTimer = 0; if (seq === joinSeq && code === c) join(c); }, 4000);
      return;
    }
    try { localStorage.setItem("gbat-panel-code", c); } catch {}
    const u = new URL(location.href);
    u.searchParams.set("code", c);
    history.replaceState(null, "", u);
    $("pair").hidden = true;
    $("app").hidden = false;
    $("pcode").textContent = c;
    if (snap && snap.state) onState(snap.state, snap.eventId);
    loadConfig();
    connect();
  }

  function setConn(kind, text) {
    $("conn").className = "conn " + kind;
    $("conntext").textContent = text;
  }

  function connect() {
    if (es) es.close();
    setConn("off", t("connecting"));
    const qs = "?role=panel" + (lastEventId ? "&lastEventId=" + encodeURIComponent(lastEventId) : "");
    const src = (es = new EventSource(API + "/api/session/" + encodeURIComponent(code) + "/events" + qs));
    src.addEventListener("open", () => { loadConfig(); });
    src.addEventListener("state", (ev) => {
      try {
        const evId = String(ev.lastEventId || "");
        if (evId && evId === lastEventId && state) return; // skip redundant immediate re-render after join()
        const next = withVocab(JSON.parse(ev.data));
        if (next) onState(next, evId); else resync(); // a change to a word list this panel does not have
      } catch (e) { console.error(e); }
    });
    src.addEventListener("presence", (ev) => {
      try { mainOnline = JSON.parse(ev.data).main > 0; } catch {}
      setConn(mainOnline ? "on" : "warn", t(mainOnline ? "connected" : "mainOffline", { code }));
    });
    src.addEventListener("error", () => {
      setConn("off", t("connecting"));
      // CLOSED: the server answered with an error (unknown code after a restart, for example)
      if (src.readyState === EventSource.CLOSED && es === src) {
        cancelJoin();
        const retryCode = code;
        const seq = joinSeq;
        joinTimer = setTimeout(() => { joinTimer = 0; if (seq === joinSeq && code === retryCode) join(retryCode); }, 2500);
      }
    });
  }

  // Immediate state resync on Android multi-window visibility/resume/online without duplicate EventSources.
  async function resync() {
    if (!code || !$("pair").hidden) return;
    cancelJoin();
    const activeCode = code;
    const seq = joinSeq;
    try {
      const r = await fetch(API + "/api/session/" + encodeURIComponent(activeCode));
      if (seq !== joinSeq || code !== activeCode) return;
      if (r.status === 404) { if (es) { es.close(); es = null; } return showPair(t("badCode")); }
      if (r.ok) {
        const snap = await r.json().catch(() => null);
        if (snap) {
          mainOnline = !!(snap.presence && snap.presence.main > 0);
          setConn(mainOnline ? "on" : "warn", t(mainOnline ? "connected" : "mainOffline", { code: activeCode }));
          if (snap.state && (!state || String(snap.eventId || "") !== lastEventId)) onState(snap.state, String(snap.eventId || ""));
        }
      }
    } catch {}
    if (seq !== joinSeq || code !== activeCode) return;
    if (!es || es.readyState === EventSource.CLOSED) connect();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") resync(); });
  document.addEventListener("resume", () => { resync(); });
  window.addEventListener("online", () => { resync(); });

  // ---- commands to the main tab
  async function command(action, data) {
    try {
      await postJSON("/api/command", { code, action, data });
      return true;
    } catch (e) {
      setStatus(e.status === 409 ? t("noMain") : e.message || t("offline"), true);
      return false;
    }
  }
  function setStatus(msg, err = false) {
    $("pstatus").hidden = !msg;
    $("pstatus").textContent = msg || "";
    $("pstatus").className = "pstatus" + (err ? " err" : "");
  }

  // ---- voice (local playback: the device you're touching; or ask the main tab)
  let cfg = null;
  function loadConfig() {
    return fetch(API + "/api/config").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) cfg = j; }).catch(() => {});
  }
  loadConfig();
  function showBilling(error) {
    if (error.code !== "gemini_billing") return;
    const url = Lingo.billingUrl(error);
    $("pbillinglink").hidden = !url;
    if (url) $("pbillinglink").href = url;
    $("pbilling").showModal();
  }
  const speaker = Lingo.createSpeaker({
    onInfo: showBilling,
    getEngine: () => (state && state.tts) || "auto",
    getVoice: () => (state && typeof state.ttsVoice === "string" && state.ttsVoice ? state.ttsVoice : (cfg && cfg.ttsVoice) || ""),
    serverHasTts: () => (state && typeof state.serverTts === "boolean" ? state.serverTts : !!(cfg && cfg.tts)),
  });
  const entryLang = (e) => (e.src === "auto" ? e.data.detectedLanguage : e.src);
  function replay() {
    if (pp.voiceOn === "main") return command("replay");
    const e = viewed();
    if (!e) return;
    const regions = Lingo.displayRegions(e.data);
    const text = regions.filter((r) => r.kind !== "speaker").map((r) => r.original).filter(Boolean).join(". ");
    speaker.say(text, entryLang(e));
  }

  // ---- rendering
  let view = -1; // index into state.entries; -1 = follow the latest
  let selected = null; // { item } word ready for "Save word"
  const entriesOf = () => (state && Array.isArray(state.entries) ? state.entries : []);
  const viewed = () => {
    const list = entriesOf();
    if (!list.length) return null;
    return list[view < 0 ? list.length - 1 : Math.min(view, list.length - 1)];
  };
  const isSaved = (item) => (state?.vocab || []).some((v) => LingoAnki.cardKey(v) === LingoAnki.cardKey(item));

  // The main screen sends only the words that changed.
  function withVocab(s) {
    if (s.vocab !== undefined) return s;
    const { vocabDelta, ...rest } = s;
    if (!vocabDelta && s.vocabVer === undefined) return { ...rest, vocab: state?.vocab };
    if (!Array.isArray(state?.vocab) || state.vocabVer !== (vocabDelta ? vocabDelta.base : s.vocabVer)) return null;
    return { ...rest, vocab: vocabDelta ? LingoAnki.applyVocabDelta(state.vocab, vocabDelta) : state.vocab };
  }

  let lastCount = 0;
  function onState(s, evId = "") {
    if (evId) lastEventId = String(evId);
    const prevLen = entriesOf().length;
    const prevAt = prevLen ? entriesOf()[prevLen - 1].at : 0;
    state = s;
    const list = entriesOf();
    const newest = list.length ? list[list.length - 1].at : 0;
    if (s.originalFirst && selected && viewed()?.stage === 0) closeWord();
    $("pfirstmode").checked = !!s.originalFirst;
    if (newest !== prevAt || list.length !== lastCount) { view = -1; closeWord(); }
    lastCount = list.length;
    applyT();
    applyPP();
    const st = s.status || {};
    setStatus(st.done ? "" : st.msg, st.err);
    $("ptranslate").disabled = !!s.busy;
    $("pundo").hidden = !st.undo;
    $("pretry").hidden = !s.retryId;
    $("ptryagain").disabled = !!(s.busy || s.waiting);
    $("ptrystrong").hidden = !!s.retryCheck;
    renderCurrent();
    renderHistory();
    renderVocab();
    mountAsk();
  }

  function tokenButton(w, r, e) {
    const button = Lingo.wordButton(w, { aids: aids(), gloss: pp.gloss, layout: "stack",
      onClick: (_, b) => openWord(w, r, e, b) });
    // Preserve the selected reading across state updates, even for homographs.
    if (selected?.example === r.original && LingoAnki.cardKey({ term: w.w, reading: Lingo.cardReading(w, aids()) }) === LingoAnki.cardKey(selected)) {
      button.classList.add("sel");
    }
    return button;
  }

  function card(r, speaker, e) {
    const c = el("div", "region " + r.kind);
    if (speaker) {
      const s = el("div", "speaker");
      s.append(el("b", null, speaker.original), el("span", null, " " + speaker.translation));
      c.append(s);
    }
    const words = (r.words || []).filter((w) => hasText(w.w));
    const o = el("div", "o");
    if (words.length) Lingo.appendWords(o, r.original, words, (w) => tokenButton(w, r, e));
    else o.textContent = stripSymbols(r.original);
    c.append(o);
    const tw = (r.tw || []).filter((w) => hasText(w.w));
    if (tw.length) {
      const row = el("div", "o tw big");
      const back = e.src === "auto" ? e.data.detectedLanguage || "English" : e.src;
      const translated = { original: r.translation, translation: r.original, words: tw };
      const reverse = { ...e, src: e.dst, dst: back, data: { detectedLanguage: e.dst } };
      Lingo.appendWords(row, r.translation, tw, (w) => tokenButton(w, translated, reverse));
      c.append(row, el("div", "t small", stripSymbols(r.translation)));
    } else c.append(el("div", "t big", stripSymbols(r.translation)));
    if (r.note) c.append(el("div", "note", "💡 " + r.note));
    if (r.vocab && r.vocab.length) {
      const chips = el("div", "chips");
      for (const v of r.vocab.filter((v) => hasText(v.term))) {
        const on = isSaved(v);
        const b = el("button", "chip" + (on ? " on" : ""), (on ? "✓ " : "+ ") + v.term);
        b.title = [v.reading, v.partOfSpeech, v.meaning].filter(Boolean).join(" · ");
        b.addEventListener("click", () => {
          const item = Lingo.gameCard(v, r, e, {}, { aids: aids() });
          command(isSaved(v) ? "removeWord" : "saveWord", item);
        });
        chips.append(b);
      }
      c.append(chips);
    }
    return c;
  }

  function renderCurrent() {
    const out = $("pout");
    const list = entriesOf();
    const e = viewed();
    $("pnav").hidden = list.length < 2;
    if (!e) { out.replaceChildren(el("p", "pempty", t("waiting"))); return; }
    const idx = view < 0 ? list.length - 1 : Math.min(view, list.length - 1);
    $("ppos").textContent = idx + 1 + " / " + list.length;
    $("pprev").disabled = idx === 0;
    $("pnext").disabled = idx === list.length - 1;
    $("plive").disabled = view < 0;
    out.replaceChildren();
    out.dataset.entryAt = e.at;
    const stage = e.stage ?? 2;
    Lingo.renderDialogue(out, e.data, { stage, aids: aids(), t,
      reveal: (next) => command("reveal", { entryAt: e.at, stage, next }),
      openWord: (w, r, btn) => openWord(w, r, e, btn),
      card: (r, speaker) => card(r, speaker, e) });
    // Keep a closing mark on the same flex line as its word.
    for (const mark of out.querySelectorAll(".o > .w + .separator")) {
      if (!/^[。，、！？：；」』）!?.,:;]+$/u.test(mark.textContent)) continue;
      const word = mark.previousElementSibling;
      const group = el("span", "with-mark");
      word.before(group);
      group.append(word, mark);
    }
    if (e.canCheck) {
      const check = el("button", "btn sm recheck", t("checkAgain"));
      check.disabled = state.busy || state.checking;
      check.addEventListener("click", () => command("check", { entryAt: e.at }));
      (out.querySelector(".region:last-child .chips") || out).append(check);
    }
    if (stage === 2) out.append(el("p", "hint", t("tapWord")));
  }
  $("pprev").addEventListener("click", () => { const n = entriesOf().length; view = Math.max(0, (view < 0 ? n - 1 : view) - 1); closeWord(); renderCurrent(); });
  $("pnext").addEventListener("click", () => { const n = entriesOf().length; const v = (view < 0 ? n - 1 : view) + 1; view = v >= n - 1 ? -1 : v; closeWord(); renderCurrent(); });
  $("plive").addEventListener("click", () => { view = -1; closeWord(); renderCurrent(); });

  function renderHistory() {
    const list = entriesOf();
    $("phistn").textContent = state && state.total ? state.total : list.length;
    const ol = $("phist");
    ol.replaceChildren();
    list.map((e, i) => [e, i]).reverse().forEach(([e, i]) => {
      const li = el("li");
      const b = el("button", "phitem" + ((view < 0 ? list.length - 1 : view) === i ? " sel" : ""));
      if ((e.stage ?? 2) === 2) b.append(el("span", "pht", stripSymbols(e.data.translation || "").slice(0, 120) || "…"));
      b.append(el("span", "pho", stripSymbols(e.data.original || "").slice(0, 80)));
      b.addEventListener("click", () => { view = i === list.length - 1 ? -1 : i; closeWord(); renderCurrent(); renderHistory(); window.scrollTo({ top: 0, behavior: "smooth" }); });
      li.append(b);
      ol.append(li);
    });
  }

  function renderVocab() {
    const vocab = (state && state.vocab) || [];
    $("pvocabn").textContent = vocab.length;
    const box = $("pvocab");
    box.replaceChildren();
    if (!vocab.length) box.append(el("p", "empty", t("vocabEmpty")));
    for (const v of vocab) {
      const row = el("div", "vitem");
      if (v.screenshot) {
        const img = el("img", "vthumb");
        img.src = v.screenshot;
        img.alt = v.term;
        row.append(img);
      }
      const main = el("div", "vmain");
      main.append(el("b", null, v.term));
      if (v.reading && v.reading !== v.term) main.append(el("span", "rd", " " + v.reading));
      main.append(el("div", "vm", v.meaning || ""));
      if (v.example) main.append(Lingo.savedSentence(v, speaker, t("listen")));
      if (v.exampleReading) main.append(el("div", "rd", v.exampleReading));
      if (v.exampleTr) main.append(el("div", "vm", v.exampleTr));
      const x = el("button", "x", "×");
      x.title = t("remove");
      x.addEventListener("click", () => command("removeWord", { term: v.term, reading: v.reading }));
      row.append(main, x);
      box.append(row);
    }
    updateSaveBtn();
  }
  function setPacStatus(msg, isErr = false) {
    const box = $("pacstatus");
    box.hidden = !msg;
    box.textContent = msg || "";
    box.className = "ac-status" + (isErr ? " err" : "");
  }
  $("pankizip").addEventListener("click", async () => {
    const v = (state && state.vocab) || [];
    if (!v.length) return;
    $("pankizip").disabled = true;
    try {
      const bundle = await Lingo.exportAnkiZip(v, { includeAudio: true });
      setStatus(t("zipExported", { n: bundle.count, m: bundle.media.length }));
    } finally {
      $("pankizip").disabled = false;
    }
  });
  $("panki").addEventListener("click", () => { const v = (state && state.vocab) || []; if (v.length) Lingo.exportAnki(v); });
  $("pankiac").addEventListener("click", async () => {
    const v = (state && state.vocab) || [];
    if (!v.length) return;
    $("pankiac").disabled = true;
    setPacStatus(t("acSending"));
    try {
      const res = await Lingo.pushAnkiConnect(v, {
        url: pp.acUrl, deck: pp.acDeck, model: pp.acModel,
        includeAudio: true,
      });
      const st = LingoAnki.formatAnkiConnectStatus(res, { done: t("acDone"), partial: t("acPartial") });
      setPacStatus(st.message, st.isErr);
    } catch (e) {
      setPacStatus(t("acErr", { err: e.message }), true);
    } finally {
      $("pankiac").disabled = false;
    }
  });
  for (const [id, key] of [["pacurl", "acUrl"], ["pacdeck", "acDeck"], ["pacmodel", "acModel"]]) {
    $(id).value = pp[key] || PDEF[key];
    $(id).addEventListener("change", () => {
      pp[key] = $(id).value.trim() || PDEF[key];
      localStorage.setItem("gbat-panel-prefs", JSON.stringify(pp));
    });
  }

  // ---- word detail
  let wordReq = 0;
  // The reading of the tapped word, in the chosen script. The lookup only fills a gap.
  function shownReading(w, d) {
    const own = w.n || !d?.readingNumbered ? w : { w: d.word, r: d.reading, n: d.readingNumbered };
    return (own.n && Lingo.readingFor(own, aids())) || (selected.reading !== w.w ? selected.reading : "");
  }
  function closeWord() {
    wordReq++;
    selected = null;
    $("pword").hidden = true;
    document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
    updateSaveBtn();
  }
  function updateSaveBtn() {
    const b = $("psave");
    b.disabled = !selected;
    const saved = selected && isSaved(selected);
    b.classList.toggle("on", !!saved);
    b.querySelector("[data-t]").textContent = saved ? t("savedWord") : t("saveWord");
    const save = $("pword").querySelector(".save");
    if (save) save.textContent = b.querySelector("[data-t]").textContent;
  }
  async function openWord(w, r, e, btn) {
    const id = ++wordReq;
    document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
    if (btn) btn.classList.add("sel");
    const wl = entryLang(e);
    selected = Lingo.gameCard(w, r, e, {}, { aids: aids() });
    updateSaveBtn();
    const panel = $("pword");
    panel.hidden = false;
    panel.replaceChildren();
    const head = el("div", "wp-head");
    const listen = el("button", "ico", "🔊");
    listen.title = t("listen");
    listen.addEventListener("click", () => speaker.say(w.w, wl));
    const close = el("button", "ico", "×");
    close.title = t("close");
    close.addEventListener("click", closeWord);
    const save = el("button", "btn save");
    save.addEventListener("click", toggleSelected);
    const meta = el("span", "wp-meta", shownReading(w));
    const meaning = el("span", "wp-meaning", selected.meaning || "");
    head.append(el("b", "wp-word", w.w), meta, meaning, save, listen, close);
    const body = el("div", "wp-body", t("lookingUp"));
    panel.append(head, body);
    updateSaveBtn();
    panel.scrollTop = 0;
    btn?.scrollIntoView({ block: "nearest" });
    try {
      const d = await Lingo.lookupWord(w, r, wl, e.dst);
      if (id !== wordReq) return;
      body.replaceChildren();
      selected = Lingo.gameCard(w, r, e, d, { aids: aids() });
      updateSaveBtn();
      meta.textContent = shownReading(w, d);
      meaning.textContent = selected.meaning || "";
      // Keep Save and the short contextual gloss visible even for paragraph-length answers.
      if (meaning.scrollHeight > meaning.clientHeight && w.g && w.g !== selected.meaning) {
        body.append(el("div", "wp-detail", selected.meaning));
        meaning.textContent = w.g;
      }
      if (d.partOfSpeech) body.append(el("div", "wp-other", d.partOfSpeech));
      if (d.otherMeanings) body.append(el("div", "wp-other", t("also") + d.otherMeanings));
      if (d.examples && d.examples.length) {
        body.append(el("div", "wp-h", t("examples")));
        for (const ex of d.examples) {
          const row = el("div", "wp-ex");
          const line = el("div", "wp-ext", ex.text);
          line.addEventListener("click", () => speaker.say(ex.text, wl));
          row.append(line);
          if (ex.translation) row.append(el("div", "wp-exm", ex.translation));
          body.append(row);
        }
      }
      if (d.note) body.append(el("div", "note", "💡 " + d.note));
    } catch (err) {
      if (id !== wordReq) return;
      showBilling(err);
      body.className = "wp-body err";
      body.textContent = err.message || t("offline");
    }
  }

  // ---- tutor
  function mountAsk() {
    const wrap = $("paskwrap");
    if (wrap.dataset.lang === lang()) return;
    wrap.dataset.lang = lang();
    wrap.replaceChildren(Lingo.askBox({
      inputId: "paskinput", onError: showBilling,
      getContext: () => {
        const e = viewed();
        if (!e) return {};
        return { original: e.data.original, translation: e.data.translation, sourceLanguage: entryLang(e), targetLanguage: e.dst };
      },
      labels: { placeholder: t("askPlaceholder"), ask: t("ask"), thinking: t("thinking"), offline: t("offline") },
    }));
  }

  // ---- buttons
  $("ptranslate").addEventListener("click", async () => { if (await command("translate")) setStatus(t("sent")); });
  $("pfirstmode").addEventListener("change", (ev) => command("originalFirst", { enabled: ev.target.checked }));
  $("preplay").addEventListener("click", replay);
  function toggleSelected() {
    if (selected) command(isSaved(selected) ? "removeWord" : "saveWord", selected);
  }
  $("psave").addEventListener("click", toggleSelected);
  $("pundo").addEventListener("click", () => command("undo"));
  $("ptryagain").addEventListener("click", () => command("retry", { retryId: state.retryId }));
  $("ptrystrong").addEventListener("click", () => command("check", { retryId: state.retryId }));
  $("settingsbtn").addEventListener("click", () => { $("psettings").hidden = false; });
  $("psetclose").addEventListener("click", () => { $("psettings").hidden = true; });
  $("psettings").addEventListener("click", (e) => { if (e.target === $("psettings")) $("psettings").hidden = true; });
  $("punpair").addEventListener("click", () => { $("psettings").hidden = true; joinSeq++; cancelJoin(); if (es) { es.close(); es = null; } code = ""; lastEventId = ""; localStorage.removeItem("gbat-panel-code"); showPair(""); });

  const LAN_HINT_KEY = "gbat-lan-hint-dismissed";
  function updateLanHint() {
    let dismissed = false;
    try { dismissed = localStorage.getItem(LAN_HINT_KEY) === "1"; } catch {}
    $("planhint").hidden = dismissed || !Lingo.isInsecureLan();
  }
  $("planhintx").addEventListener("click", () => {
    try { localStorage.setItem(LAN_HINT_KEY, "1"); } catch {}
    updateLanHint();
  });

  applyT();
  applyPP();
  updateLanHint();
  mountAsk();
  if (code) join(code); else showPair("");
})();
