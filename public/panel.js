// Second-screen companion panel (/panel): AYN Thor bottom screen, phone or tablet.
// Follows the main emulator tab in real time (SSE) and can ask it to translate. See lib/sessions.js.
(function () {
  "use strict";
  const { API, el, iconButton, stripSymbols, hasText, postJSON } = Lingo;
  Lingo.fillIcons();
  const $ = (id) => document.getElementById(id);

  const T = {
    en: {
      originalFirst: "Original first", showReading: "Show readings", showMeaning: "Show meaning",
      pageOnly: "This page only", checkAgain: "Check again", tryAgain: "Try again", tryStrong: "Use check model",
      translate: "Translate", askTutor: "Tutor", askPlaceholder: "Ask about this line", ask: "Ask",
      thinking: "Thinking…", exportAnkiZip: "Export for Anki", exportAnkiTsv: "Text only",
      sendAnkiConnect: "Send to Anki", ankiConnectSettings: "AnkiConnect", acUrl: "URL", acDeck: "Deck",
      acModel: "Note type", acHint: "Needs Anki on a computer. Add this page to webCorsOriginList in AnkiConnect.",
      acSending: "Sending…", acDone: "{added} added, {dup} already there.",
      acPartial: "{added} added, {dup} already there, {failed} failed ({err}).", acErr: "Not sent: {err}",
      zipExported: "Words exported: {n}", vocabEmpty: "Tap a word, then Save.", normal: "Normal",
      textSize: "Text size", pairCode: "Code", close: "Close", off: "Off", lookingUp: "Looking up…",
      also: "Also: ", sources: "Dictionaries", remove: "Remove", undo: "Undo", listen: "Listen", pairTitle: "Connect",
      pairIntro: "Enter the code from the main screen: Menu → Second screen.", connect: "Connect",
      badCode: "This code is not active.", tooMany: "Too many wrong codes. Wait one minute.",
      offline: "No connection.", connecting: "Connecting…", mainOffline: "Main screen offline",
      noMain: "The main screen is not connected.", billing: "Gemini credit is used up.", billingLink: "Open billing",
      replay: "Voice", saveWord: "Save", savedWord: "Saved", latest: "Latest", waiting: "Tap Translate.",
      history: "History", vocab: "Words", settings: "Settings", chinese: "Chinese", tones: "Tone colors",
      show: "Show", translation: "Translation", readings: "Readings", more: "More", note: "Note",
      japanese: "Japanese", glosses: "Word meanings", large: "Large", extraLarge: "Extra large",
      voiceOn: "Voice from", thisScreen: "This screen", mainScreen: "Main screen", changeCode: "Change",
    },
    es: {
      originalFirst: "Original primero", showReading: "Ver lecturas", showMeaning: "Ver significado",
      pageOnly: "Solo esta página", checkAgain: "Revisar", tryAgain: "Reintentar",
      tryStrong: "Usar modelo de revisión", translate: "Traducir", askTutor: "Tutor",
      askPlaceholder: "Pregunta sobre esta línea", ask: "Preguntar", thinking: "Pensando…",
      exportAnkiZip: "Exportar a Anki", exportAnkiTsv: "Solo texto", sendAnkiConnect: "Enviar a Anki",
      ankiConnectSettings: "AnkiConnect", acUrl: "URL", acDeck: "Mazo", acModel: "Tipo de nota",
      acHint: "Necesita Anki en un ordenador. Añade esta página a webCorsOriginList en AnkiConnect.",
      acSending: "Enviando…", acDone: "{added} añadidas, {dup} ya estaban.",
      acPartial: "{added} añadidas, {dup} ya estaban, {failed} fallidas ({err}).", acErr: "No enviado: {err}",
      zipExported: "Palabras exportadas: {n}", vocabEmpty: "Toca una palabra y luego Guardar.", normal: "Normal",
      textSize: "Tamaño de texto", pairCode: "Código", close: "Cerrar", off: "No", lookingUp: "Buscando…",
      also: "También: ", sources: "Diccionarios", remove: "Quitar", undo: "Deshacer", listen: "Escuchar",
      pairTitle: "Conectar", pairIntro: "Escribe el código de la pantalla principal: Menú → Segunda pantalla.",
      connect: "Conectar", badCode: "Este código no está activo.",
      tooMany: "Demasiados códigos incorrectos. Espera un minuto.", offline: "Sin conexión.",
      connecting: "Conectando…", mainOffline: "Pantalla principal sin conexión",
      noMain: "La pantalla principal no está conectada.", billing: "Se agotó el crédito de Gemini.",
      billingLink: "Abrir facturación", replay: "Voz", saveWord: "Guardar", savedWord: "Guardada", latest: "Última",
      show: "Mostrar", translation: "Traducción", readings: "Lecturas", more: "Más", note: "Nota",
      waiting: "Toca Traducir.", history: "Historial", vocab: "Palabras", settings: "Ajustes", chinese: "Chino",
      tones: "Colores de tono", japanese: "Japonés", glosses: "Significados", large: "Grande",
      extraLarge: "Muy grande", voiceOn: "Voz desde", thisScreen: "Esta pantalla", mainScreen: "Pantalla principal",
      changeCode: "Cambiar",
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
    document.querySelectorAll("[data-t-title]").forEach((n) => { n.title = t(n.dataset.tTitle); });
  }

  // ---- panel prefs (this device only)
  const PDEF = { zh: "pinyin", ja: "furigana", tones: true, gloss: false, voiceOn: "here", text: 1, acUrl: "http://127.0.0.1:8765", acDeck: "OpenEmuLingo", acModel: "Basic" };
  let pp = { ...PDEF };
  try { Object.assign(pp, JSON.parse(localStorage.getItem("gbat-panel-prefs") || "{}")); } catch {}
  // Once: the old default "on" was stored on every device (see migrateGloss in backup.js).
  if (pp.glossDefault !== 1) pp.gloss = false;
  pp.glossDefault = 1;
  if (![1, 1.25, 1.5].includes(pp.text)) pp.text = PDEF.text;
  const parseVal = (v) => { try { return JSON.parse(v); } catch { return v; } };
  function applyPP() {
    document.documentElement.style.setProperty("--ts", pp.text);
    document.querySelectorAll(".seg[data-ppref] button").forEach((b) => b.classList.toggle("on", parseVal(b.dataset.val) === pp[b.parentElement.dataset.ppref]));
    document.querySelectorAll("[data-pswitch]").forEach((b) => {
      b.classList.toggle("on", !!pp[b.dataset.pswitch]);
      b.setAttribute("aria-checked", String(!!pp[b.dataset.pswitch]));
    });
  }
  function setPP(key, value) {
    pp[key] = value;
    localStorage.setItem("gbat-panel-prefs", JSON.stringify(pp));
    applyPP();
    renderCurrent();
  }
  document.querySelectorAll("[data-pswitch]").forEach((b) => b.addEventListener("click", () => setPP(b.dataset.pswitch, !pp[b.dataset.pswitch])));
  document.querySelectorAll(".seg[data-ppref] button").forEach((b) => b.addEventListener("click", () => setPP(b.parentElement.dataset.ppref, parseVal(b.dataset.val))));
  const aids = () => ({ zh: pp.zh, ja: pp.ja, tones: pp.tones });
  // "Show: Translation" hides the readings of the line. A saved word still gets its reading.
  const shownAids = () => (state?.show === "translation" ? { zh: "off", ja: "off" } : aids());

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
      setConn(mainOnline ? "on" : "warn", mainOnline ? "" : t("mainOffline"));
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
          setConn(mainOnline ? "on" : "warn", mainOnline ? "" : t("mainOffline"));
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
    return fetch(API + "/api/config").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) cfg = j; }).catch(() => {}).then(LingoDictionary.sources);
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
    if (s.show === "first" && selected && viewed()?.stage === 0) closeWord();
    for (const b of $("pshow").children) b.classList.toggle("on", b.dataset.val === s.show);
    if (newest !== prevAt || list.length !== lastCount) { view = -1; closeWord(); }
    lastCount = list.length;
    applyT();
    applyPP();
    const st = s.status || {};
    setStatus(st.msg, st.err);
    $("ptranslate").disabled = !!s.busy;
    $("pundo").hidden = !st.undo;
    $("pretry").hidden = !s.retryId;
    $("ptryagain").disabled = !!(s.busy || s.waiting);
    $("ptrystrong").hidden = !!s.retryCheck;
    renderCurrent();
    renderHistory();
    renderVocab();
    mountAsk();
    onPad(s.pad);
  }

  // The gamepad of the main screen moves through this screen while the player looks at the words.
  const padNav = Lingo.padFocus(() => [[$("pbilling"), $("psettings")].find((box) => box.checkVisibility()) || document.body]);
  let padSeen = "";
  function onPad(pad) {
    if (!pad) { if (padSeen) padNav.clear(); padSeen = ""; return; }
    if (!padSeen) padNav.start("#pout .w");
    else if (pad.n !== padSeen && pad.key) padNav.key(pad.key);
    else padNav.paint();
    padSeen = pad.n;
  }
  window.addEventListener("pointerdown", () => padNav.clear());

  function tokenButton(w, r, e, marks) {
    const button = Lingo.wordButton(w, { ...marks, aids: shownAids(), gloss: pp.gloss, layout: "stack",
      onClick: (_, b) => openWord(w, r, e, b) });
    // Preserve the selected reading across state updates, even for homographs.
    if (selected?.example === r.original && LingoAnki.cardKey({ term: w.w, reading: LingoAnki.cardReading(LingoAnki.wordView(w), aids()) }) === LingoAnki.cardKey(selected)) {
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
    if (words.length) Lingo.appendWords(o, r.original, words, (w, marks) => tokenButton(w, r, e, marks));
    else o.textContent = stripSymbols(r.original);
    c.append(o);
    const tw = (r.tw || []).filter((w) => hasText(w.w));
    if (tw.length) {
      const row = el("div", "o tw big");
      const back = e.src === "auto" ? e.data.detectedLanguage || "English" : e.src;
      const translated = { original: r.translation, translation: r.original, words: tw };
      const reverse = { ...e, src: e.dst, dst: back, data: { detectedLanguage: e.dst } };
      Lingo.appendWords(row, r.translation, tw, (w, marks) => tokenButton(w, translated, reverse, marks));
      c.append(row, el("div", "t small", stripSymbols(r.translation)));
    } else c.append(el("div", "t big", stripSymbols(r.translation)));
    const foot = el("div", "foot");
    if (r.note) foot.append(Lingo.noteBox(r.note, t("note")));
    c.append(foot);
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
    $("plive").hidden = view < 0;
    out.replaceChildren();
    out.dataset.entryAt = e.at;
    const stage = e.stage ?? 2;
    Lingo.renderDialogue(out, e.data, { stage, aids: aids(), t,
      reveal: (next) => command("reveal", { entryAt: e.at, stage, next }),
      openWord: (w, r, btn) => openWord(w, r, e, btn),
      card: (r, speaker) => card(r, speaker, e) });
    if (e.canCheck) {
      const check = el("button", "quiet recheck", t("checkAgain"));
      check.disabled = state.busy || state.checking;
      check.addEventListener("click", () => command("check", { entryAt: e.at }));
      ([...out.querySelectorAll(".foot")].pop() || out).append(check);
    }
  }
  $("pprev").addEventListener("click", () => { const n = entriesOf().length; view = Math.max(0, (view < 0 ? n - 1 : view) - 1); closeWord(); renderCurrent(); });
  $("pnext").addEventListener("click", () => { const n = entriesOf().length; const v = (view < 0 ? n - 1 : view) + 1; view = v >= n - 1 ? -1 : v; closeWord(); renderCurrent(); });
  $("plive").addEventListener("click", () => { view = -1; closeWord(); renderCurrent(); });

  function renderHistory() {
    const list = entriesOf();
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
    $("pvocabn").textContent = vocab.length || "";
    document.querySelector("#pvocabbox .vocabtools").hidden = $("pankicfg").hidden = !vocab.length;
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
      const reading = LingoDictionary.savedReading(v);
      if (reading) main.append(el("span", "rd", " " + reading));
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
  function closeWord() {
    wordReq++;
    selected = null;
    $("pword").hidden = true;
    document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
    updateSaveBtn();
  }
  function updateSaveBtn() {
    const save = $("pword").querySelector(".save");
    if (save && selected) save.textContent = t(isSaved(selected) ? "savedWord" : "saveWord");
  }
  async function openWord(w, r, e, btn) {
    const id = ++wordReq;
    document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
    if (btn) btn.classList.add("sel");
    const wl = entryLang(e);
    let view;
    const show = (d) => {
      view = LingoAnki.wordView(w, d);
      selected = LingoAnki.gameCard(w, r, e, d, { aids: aids() });
    };
    show();
    const incomplete = !selected.reading || selected.localReading;
    updateSaveBtn();
    const panel = $("pword");
    panel.hidden = false;
    panel.replaceChildren();
    const head = el("div", "wp-head");
    const listen = iconButton("voice", t("listen"), () => speaker.say(w.w, wl));
    const close = iconButton("close", t("close"), closeWord);
    const save = el("button", "btn save");
    save.addEventListener("click", toggleSelected);
    const meta = el("span", "wp-meta", LingoDictionary.reading(view, aids()));
    const meaning = el("span", "wp-meaning", selected.meaning || "");
    head.append(el("b", "wp-word", w.w), meta, meaning, save, listen, close);
    const body = el("div", "wp-body", t("lookingUp"));
    panel.append(head, body);
    LingoDictionary.show(head, view, aids());
    updateSaveBtn();
    panel.scrollTop = 0;
    panel.scrollIntoView({ block: "nearest" });
    try {
      const d = await Lingo.lookupWord(w, r, wl, e.dst);
      if (id !== wordReq) return;
      body.replaceChildren();
      show(d);
      updateSaveBtn();
      LingoDictionary.show(head, view, aids());
      // The main tab has the saved cards, and decides. No message if it is away: nothing was asked.
      if (incomplete) postJSON("/api/command", { code, action: "correctWord", data: selected }).catch(() => {});
      meta.textContent = LingoDictionary.reading(view, aids());
      meaning.textContent = selected.meaning || "";
      // A long answer goes below the short meaning, so Save stays beside the word.
      if (selected.meaning?.length > 60 && w.g && w.g !== selected.meaning) {
        body.append(el("div", "wp-detail", selected.meaning));
        meaning.textContent = w.g;
      }
      const kind = [d.partOfSpeech, LingoDictionary.form(view, aids())].filter(Boolean).join(" · ");
      if (kind) body.append(el("div", "wp-other", kind));
      Lingo.wordMore(body, d, { t, row: (ex) => Lingo.exampleRow(ex, aids(), () => speaker.say(ex.text, wl), t("listen")) });
      panel.scrollIntoView({ block: "nearest" });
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

  // ---- history, words and tutor: closed until asked for, one at a time
  const tabs = [...document.querySelectorAll(".tabs > button")];
  const openTab = (id) => tabs.forEach((b) => {
    const box = $(b.getAttribute("aria-controls")), open = box.id === id;
    b.setAttribute("aria-expanded", String(open));
    box.hidden = !open;
    if (open) box.scrollIntoView({ block: "nearest" });
  });
  tabs.forEach((b) => b.addEventListener("click", () => openTab(b.getAttribute("aria-expanded") === "true" ? "" : b.getAttribute("aria-controls"))));
  openTab("");

  // ---- buttons
  $("ptranslate").addEventListener("click", () => command("translate"));
  for (const b of $("pshow").children) b.addEventListener("click", () => command("show", { mode: b.dataset.val }));
  $("preplay").addEventListener("click", replay);
  function toggleSelected() {
    if (selected) command(isSaved(selected) ? "removeWord" : "saveWord", selected);
  }
  $("pundo").addEventListener("click", () => command("undo"));
  $("ptryagain").addEventListener("click", () => command("retry", { retryId: state.retryId }));
  $("ptrystrong").addEventListener("click", () => command("check", { retryId: state.retryId }));
  $("settingsbtn").addEventListener("click", () => { $("psettings").hidden = false; });
  $("psetclose").addEventListener("click", () => { $("psettings").hidden = true; });
  $("psettings").addEventListener("click", (e) => { if (e.target === $("psettings")) $("psettings").hidden = true; });
  $("punpair").addEventListener("click", () => { $("psettings").hidden = true; joinSeq++; cancelJoin(); if (es) { es.close(); es = null; } code = ""; lastEventId = ""; localStorage.removeItem("gbat-panel-code"); showPair(""); });

  applyT();
  applyPP();
  mountAsk();
  if (code) join(code); else showPair("");
})();
