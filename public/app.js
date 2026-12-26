// Flujo (igual que el de Emulingo):
//   1) pulsar Traducir / Espacio
//   2) copiar el canvas de 240x160 a uno de 720x480 SIN suavizado y exportarlo a PNG base64
//   3) POST /api/translate { imageBase64, requestId, sourceLanguage, targetLanguage }
//   4) el servidor devuelve { original, translation, detectedLanguage, confidence, regions[] }
//   5) mostrar cada región (speaker / dialogue / choice) en el panel

const $ = (id) => document.getElementById(id);
const { el, icon, iconButton, stripSymbols, hasText } = Lingo;
Lingo.fillIcons();
const canvas = $("screen");

// ---------- Idioma de la interfaz (inglés por defecto) ----------
// {nombre} se sustituye por los parámetros de t(). Para añadir un idioma basta otra entrada aquí.
const I18N = {
  en: {
    originalFirst: "Original first", showReading: "Show readings", showMeaning: "Show meaning",
    pageOnly: "This page only", waitText: "Wait for text", context: "Use previous lines",
    settling: "Waiting for text. Tap again to capture now.", hold2x: "hold: 2×", hide: "Hide",
    saveTitle: "Save state", loadTitle: "Load state", save: "Save", load: "Load", translate: "Translate",
    space: "Space", sound: "Sound", menu: "Menu", resume: "Resume", translation: "Translation", gloss: "Word meanings",
    voice: "Voice", automatic: "Automatic", keys: "Keyboard help", touchPad: "Touch controls",
    fullscreen: "Fullscreen", off: "Off", speed: "Speed", textSize: "Text size", normal: "Normal",
    theme: "Theme", auto: "Auto", light: "Light", dark: "Dark", uiLang: "Language", more: "More", back: "Back", note: "Note",
    saveState: "Save state", loadState: "Load state", startOver: "Start over", firstGame: "Load a game", loadRom: "Load game",
    loadSav: "Load .sav", downloadSav: "Download .sav", from: "From", to: "To", oldest: "Oldest", newest: "Newest",
    deleteAll: "Delete all", confirmDeleteAll: "Delete all {n} lines?",
    helpServerTitle: "No connection to the server", helpOllamaTitle: "Ollama is not running",
    helpModelTitle: "Model not installed", missingCheck: "{model} is not installed.", stepInstall: "Install Ollama.",
    stepInstallBtn: "Download Ollama", stepPull: "Download the model (a few GB):",
    stepServe: "Start the server in the project folder:", stepServeNote: "Keep it running while you play.",
    stepStartOllama: "Open the Ollama app, or run:", copy: "Copy", copied: "Copied", tryAgain: "Try again",
    vocabTitle: "Words", sourceCode: "Source code", sources: "Dictionaries", clear: "Delete all", "lang.auto": "Auto",
    "lang.Japanese": "Japanese", "lang.English": "English", "lang.Spanish": "Spanish", "lang.French": "French",
    "lang.German": "German", "lang.Italian": "Italian", "lang.Portuguese": "Portuguese", "lang.Korean": "Korean",
    "lang.Chinese (Simplified)": "Chinese (Simplified)", "lang.Chinese (Traditional)": "Chinese (Traditional)",
    badRom: "This is not a GBA game.", needRom: "Load a game first.", noSramYet: "No save yet.",
    savLoaded: "Save loaded.", stateSaved: "State saved.", stateSaveFail: "State not saved: {err}",
    noState: "No saved state.", stateLoadFail: "The state did not load.", stateLoaded: "State loaded ({time}).",
    restarted: "Started over.", tooFast: "Too many requests. Wait a few seconds.",
    transFail: "Translation failed ({status}). {err}", noServer: "No connection to {url}.",
    badResp: "Unreadable answer.", noText: "No text found.", checkModel: "Check model", checkAgain: "Check again",
    checking: "Checking…", checkFailed: "Check failed. {reason}", tryStrong: "Use check model",
    translating: "Translating…", vocabEmpty: "Tap a word, then Save.", noWordsSaved: "No words yet.",
    confirmClear: "Delete all {n} words?", remove: "Remove", listen: "Listen", close: "Close",
    lookingUp: "Looking up…", also: "Also: ", saveVocab: "Save", saved: "Saved",
    delTitle: "Delete line", sidePanel: "Side panel", show: "Show", secondScreen: "Second screen",
    secondScreenHint: "Open this address on the other screen:", pairCode: "Code", newCode: "New code",
    openPanelHere: "Open in a new tab", panelOn: "connected", serverOffline: "offline", gamepad: "Gamepad",
    gpLayout: "Layout", hkTranslate: "Translate", hkReplay: "Voice", hkNone: "None",
    gpHint: "Press a button to connect.", gpKeys: "Menu: {menu}. Words: {words}.", gpWords: "B: back to the game.", gpDisconnected: "Gamepad disconnected.",
    aiVoice: "AI & voice", engine: "Translate with", geminiKey: "Gemini key", saveKey: "Save", forgetKey: "Forget",
    rememberKey: "Remember on this device", keyEnv: "set on the server", keyUi: "set", keyNone: "not set",
    keySaved: "Key saved.", keyForgot: "Key removed.", geminiModel: "Gemini model", geminiTtsModel: "Voice model",
    custom: "Custom…", voiceEngine: "Voice", browserVoice: "Browser", geminiVoice: "Gemini voice",
    aiHint: "The key stays in the server's memory. Get one at aistudio.google.com.",
    configFail: "Setting not saved: {err}", voiceSample: "Hello. This is the voice.", readingAids: "Readings",
    chineseAid: "Chinese", toneColors: "Tone colors", japaneseAid: "Japanese", askTutor: "Tutor",
    askPlaceholder: "Ask about this line", ask: "Ask", thinking: "Thinking…", helpGeminiTitle: "Gemini key needed",
    stepGeminiKey: "Get a key.", stepGeminiKeyBtn: "Open AI Studio",
    stepGeminiPaste: "Paste it in Menu → More → AI & voice, or run:",
    stepGeminiOllama: "Or choose Ollama in Menu → More → AI & voice.", helpBillingTitle: "Gemini credit is used up",
    stepBillingOpen: "Add credit in Google AI Studio.", stepBillingBtn: "Open billing",
    lanHttpsHint: "Over http, the browser may block the gamepad. Moving to https starts with empty storage: export a backup first.",
    roiTitle: "Capture area", roiFull: "Full", roiBottom: "Bottom", roiTop: "Top", roiCustom: "Custom",
    roiReset: "Reset", focusHint: "Tap here to play", exportAnkiZip: "Export for Anki", exportAnkiTsv: "Text only",
    sendAnkiConnect: "Send to Anki", ankiConnectSettings: "AnkiConnect", acUrl: "URL", acDeck: "Deck",
    acModel: "Note type", acHint: "Needs Anki on a computer. Add this page to webCorsOriginList in AnkiConnect.",
    acSending: "Sending…", acDone: "{added} added, {dup} already there.",
    acPartial: "{added} added, {dup} already there, {failed} failed ({err}).", acErr: "Not sent: {err}",
    zipExported: "Words exported: {n}", backupTitle: "Backup", backupMerge: "Merge", backupReplace: "Replace", backupExport: "Export",
    backupImport: "Import", backupHint: "Words, lines, settings and saves. No keys.",
    backupExported: "Backup exported. Words: {v}. Saves: {s}.",
    backupImported: "Imported. Words: {va}. Lines: {h}. Saves: {sv}.", backupErr: "Backup failed: {err}",
    badFile: "This backup is damaged or incomplete ({part}). Nothing was changed.", badVersion: "This backup is from a newer version. Nothing was changed.",
    "part.file": "file", "part.words": "words", "part.history": "lines", "part.settings": "settings", "part.saves": "saves", "part.states": "save states",
    undo: "Undo", cancel: "Cancel", replace: "Replace", keepMine: "Keep mine",
    useBackup: "Use backup", exportFirst: "Export first",
    storageFull: "Storage is full or blocked. The last change was not kept.",
    saveFull: "The game save was not kept: storage is full or blocked.",
    otherTab: "Open in another tab.", useHere: "Use here", copyFail: "Your old saves could not be copied. They are still there. Reload to try again.",
    whichSave: "Which save is for {name}?", whichState: "Which save state is for {name}?", oldSave: "Old save", ownSave: "This version", none: "None",
    askUnsaved: "The save of this game is not stored. Load another game anyway?", askRestart: "Start over? Unsaved progress is lost.", askSav: "Replace the current save with {name}?",
    badSav: "This save does not fit the game.",
    askConflict: "{name}: two different saves.\nThis device: {here}\nBackup: {there}", noDate: "no date",
    stateWord: "save state", askReplace: "Replace everything on this device?\nIt has {s} game saves and {w} words.",
    savesKept: "Newer saves kept: {n}.", gameRestarted: "The game restarted with its new save.",
    lineDeleted: "Line deleted.", wordRemoved: "{term} removed.", undone: "Restored.",
  },
  es: {
    originalFirst: "Original primero", showReading: "Ver lecturas", showMeaning: "Ver significado",
    pageOnly: "Solo esta página", waitText: "Esperar texto", context: "Usar líneas anteriores",
    settling: "Esperando texto. Toca otra vez para capturar.", hold2x: "mantener: 2×", hide: "Ocultar", saveTitle: "Guardar estado", loadTitle: "Cargar estado", save: "Guardar", load: "Cargar",
    translate: "Traducir", space: "Espacio", sound: "Sonido", menu: "Menú", resume: "Reanudar",
    translation: "Traducción", gloss: "Significados", voice: "Voz", automatic: "Automático",
    keys: "Ayuda de teclado", touchPad: "Controles táctiles", fullscreen: "Pantalla completa", off: "No",
    speed: "Velocidad", textSize: "Tamaño de texto", normal: "Normal", theme: "Tema", auto: "Auto", light: "Claro",
    dark: "Oscuro", uiLang: "Idioma", more: "Más", back: "Atrás", note: "Nota", saveState: "Guardar estado", loadState: "Cargar estado",
    startOver: "Empezar de cero", firstGame: "Cargar un juego", loadRom: "Cargar juego", loadSav: "Cargar .sav",
    downloadSav: "Bajar .sav", from: "De", to: "A", oldest: "Más antigua", newest: "Más reciente",
    deleteAll: "Borrar todo", confirmDeleteAll: "¿Borrar las {n} líneas?",
    helpServerTitle: "Sin conexión con el servidor", helpOllamaTitle: "Ollama no está activo",
    helpModelTitle: "Modelo no instalado", missingCheck: "{model} no está instalado.", stepInstall: "Instala Ollama.",
    stepInstallBtn: "Descargar Ollama", stepPull: "Descarga el modelo (unos GB):",
    stepServe: "Inicia el servidor en la carpeta del proyecto:", stepServeNote: "Déjalo abierto mientras juegas.",
    stepStartOllama: "Abre la app de Ollama o ejecuta:", copy: "Copiar", copied: "Copiado", tryAgain: "Reintentar",
    vocabTitle: "Palabras", sourceCode: "Código fuente", sources: "Diccionarios", clear: "Borrar todo", "lang.auto": "Auto",
    "lang.Japanese": "Japonés", "lang.English": "Inglés", "lang.Spanish": "Español", "lang.French": "Francés",
    "lang.German": "Alemán", "lang.Italian": "Italiano", "lang.Portuguese": "Portugués", "lang.Korean": "Coreano",
    "lang.Chinese (Simplified)": "Chino (simplificado)", "lang.Chinese (Traditional)": "Chino (tradicional)",
    badRom: "No es un juego de GBA.", needRom: "Carga primero un juego.", noSramYet: "Aún no hay partida.",
    savLoaded: "Partida cargada.", stateSaved: "Estado guardado.", stateSaveFail: "Estado no guardado: {err}",
    noState: "No hay estado guardado.", stateLoadFail: "El estado no se cargó.",
    stateLoaded: "Estado cargado ({time}).", restarted: "Partida nueva.",
    tooFast: "Demasiadas peticiones. Espera unos segundos.", transFail: "Falló la traducción ({status}). {err}",
    noServer: "Sin conexión con {url}.", badResp: "Respuesta ilegible.", noText: "No hay texto.",
    checkModel: "Modelo de revisión", checkAgain: "Revisar", checking: "Revisando…",
    checkFailed: "Falló la revisión. {reason}", tryStrong: "Usar modelo de revisión", translating: "Traduciendo…",
    vocabEmpty: "Toca una palabra y luego Guardar.", noWordsSaved: "Aún no hay palabras.",
    confirmClear: "¿Borrar las {n} palabras?", remove: "Quitar", listen: "Escuchar", close: "Cerrar",
    lookingUp: "Buscando…", also: "También: ", saveVocab: "Guardar", saved: "Guardada",
    delTitle: "Borrar línea", sidePanel: "Panel lateral", show: "Mostrar", secondScreen: "Segunda pantalla",
    secondScreenHint: "Abre esta dirección en la otra pantalla:", pairCode: "Código", newCode: "Nuevo código",
    openPanelHere: "Abrir en otra pestaña", panelOn: "conectada", serverOffline: "sin conexión", gamepad: "Mando",
    gpLayout: "Distribución", hkTranslate: "Traducir", hkReplay: "Voz", hkNone: "Ninguno",
    gpHint: "Pulsa un botón para conectar.", gpKeys: "Menú: {menu}. Palabras: {words}.", gpWords: "B: volver al juego.", gpDisconnected: "Mando desconectado.",
    aiVoice: "IA y voz", engine: "Traducir con", geminiKey: "Clave de Gemini", saveKey: "Guardar",
    forgetKey: "Olvidar", rememberKey: "Recordar en este dispositivo", keyEnv: "puesta en el servidor",
    keyUi: "puesta", keyNone: "sin clave", keySaved: "Clave guardada.", keyForgot: "Clave borrada.",
    geminiModel: "Modelo de Gemini", geminiTtsModel: "Modelo de voz", custom: "Otro…", voiceEngine: "Voz",
    browserVoice: "Navegador", geminiVoice: "Voz de Gemini",
    aiHint: "La clave queda en la memoria del servidor. Consíguela en aistudio.google.com.",
    configFail: "Ajuste no guardado: {err}", voiceSample: "Hola. Esta es la voz.", readingAids: "Lecturas",
    chineseAid: "Chino", toneColors: "Colores de tono", japaneseAid: "Japonés", askTutor: "Tutor",
    askPlaceholder: "Pregunta sobre esta línea", ask: "Preguntar", thinking: "Pensando…",
    helpGeminiTitle: "Falta la clave de Gemini", stepGeminiKey: "Consigue una clave.",
    stepGeminiKeyBtn: "Abrir AI Studio", stepGeminiPaste: "Pégala en Menú → Más → IA y voz o ejecuta:",
    stepGeminiOllama: "O elige Ollama en Menú → Más → IA y voz.", helpBillingTitle: "Se agotó el crédito de Gemini",
    stepBillingOpen: "Añade crédito en Google AI Studio.", stepBillingBtn: "Abrir facturación",
    lanHttpsHint: "Con http, el navegador puede bloquear el mando. Al pasar a https el almacenamiento empieza vacío: exporta antes una copia.",
    roiTitle: "Zona de captura", roiFull: "Completa", roiBottom: "Abajo", roiTop: "Arriba", roiCustom: "Propia",
    roiReset: "Restablecer", focusHint: "Toca aquí para jugar", exportAnkiZip: "Exportar a Anki",
    exportAnkiTsv: "Solo texto", sendAnkiConnect: "Enviar a Anki", ankiConnectSettings: "AnkiConnect", acUrl: "URL",
    acDeck: "Mazo", acModel: "Tipo de nota",
    acHint: "Necesita Anki en un ordenador. Añade esta página a webCorsOriginList en AnkiConnect.",
    acSending: "Enviando…", acDone: "{added} añadidas, {dup} ya estaban.",
    acPartial: "{added} añadidas, {dup} ya estaban, {failed} fallidas ({err}).", acErr: "No enviado: {err}",
    zipExported: "Palabras exportadas: {n}", backupTitle: "Copia", backupMerge: "Combinar", backupReplace: "Reemplazar", backupExport: "Exportar",
    backupImport: "Importar", backupHint: "Palabras, líneas, ajustes y partidas. Sin claves.",
    backupExported: "Copia exportada. Palabras: {v}. Partidas: {s}.",
    backupImported: "Importado. Palabras: {va}. Líneas: {h}. Partidas: {sv}.", backupErr: "Falló la copia: {err}",
    badFile: "Esta copia está dañada o incompleta ({part}). No se cambió nada.", badVersion: "Esta copia es de una versión más nueva. No se cambió nada.",
    "part.file": "archivo", "part.words": "palabras", "part.history": "líneas", "part.settings": "ajustes", "part.saves": "partidas", "part.states": "estados guardados",
    undo: "Deshacer", cancel: "Cancelar", replace: "Reemplazar",
    keepMine: "Conservar la mía", useBackup: "Usar la copia", exportFirst: "Exportar antes",
    storageFull: "No hay espacio o está bloqueado. El último cambio no se guardó.",
    saveFull: "La partida no se guardó: no hay espacio o está bloqueado.",
    otherTab: "Abierto en otra pestaña.", useHere: "Usar aquí", copyFail: "No se pudieron copiar tus partidas antiguas. Siguen ahí. Recarga para reintentar.",
    whichSave: "¿Qué partida es de {name}?", whichState: "¿Qué estado guardado es de {name}?", oldSave: "Partida antigua", ownSave: "Esta versión", none: "Ninguna",
    askUnsaved: "La partida de este juego no está guardada. ¿Cargar otro juego?", askRestart: "¿Empezar de cero? Se pierde lo no guardado.", askSav: "¿Reemplazar la partida actual por {name}?",
    badSav: "Esta partida no es para este juego.",
    askConflict: "{name}: dos partidas distintas.\nEste dispositivo: {here}\nCopia: {there}", noDate: "sin fecha",
    stateWord: "estado guardado",
    askReplace: "¿Reemplazar todo en este dispositivo?\nTiene {s} partidas y {w} palabras.",
    savesKept: "Partidas más recientes conservadas: {n}.",
    gameRestarted: "El juego se reinició con su nueva partida.", lineDeleted: "Línea borrada.",
    wordRemoved: "{term}: quitada.", undone: "Restaurado.",
  },
};
// t() lee prefs.ui al llamarse, así que cambiar de idioma no exige recargar.
function t(key, vars) {
  const dict = I18N[prefs.ui] || I18N.en;
  let s = dict[key] ?? I18N.en[key] ?? key;
  if (vars) for (const k in vars) s = s.replaceAll("{" + k + "}", vars[k]);
  return s;
}
function applyI18n() {
  document.documentElement.lang = prefs.ui;
  document.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((n) => { n.title = t(n.dataset.i18nTitle); });
  document.querySelectorAll("#src option, #dst option").forEach((o) => { o.textContent = t("lang." + o.value); });
}

let gba = null;
let frameCanvas = null;
let romBuffer = null; // ROM en memoria, para poder reiniciarla al cargar un save
let romName = "";

// ---------- Velocidad del juego (59.73 fps reales, compatible con pantallas de 120 Hz como AYN Thor) ----------
// Acumulador basado en performance.now() (ver public/pacer.js): evita acelerar a 2× en pantallas de 120 Hz
// y acota saltos grandes tras suspender o pausar.
let boost = false; // Alt pulsado: 2× mientras se mantenga. No toca prefs.speed, así al soltar vuelve a lo que tenías.
const speedNow = () => (boost ? 2 : prefs.speed);
function installFrameLoop() {
  const pacer = LingoPacer.createFramePacer();
  let gen = 0; // cada pausa invalida los ticks que seguían esperando, para no duplicar el bucle al reanudar
  const origPause = gba.pause;
  gba.pause = function () {
    gen++;
    pacer.reset();
    return origPause.apply(this, arguments);
  };
  window.queueFrame = (f) => {
    const myGen = gen;
    let done = false;
    let raf = 0;
    let to = 0;
    const tick = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      clearTimeout(to);
      if (myGen !== gen) return;
      const steps = pacer.tick(performance.now(), speedNow());
      if (steps <= 0) return window.queueFrame(f); // 120 Hz (tick impar) o ½×: todavía no toca un frame GBA nuevo
      for (let i = 1; i < steps && !gba.paused; i++) {
        gba.advanceFrame();
      }
      f(); // runFunc de gbajs: vuelve a encolarse y avanza el frame final del tick
    };
    raf = requestAnimationFrame(tick);
    to = setTimeout(tick, 34); // por si rAF se retrasa
  };
}

// ---------- Emulador ----------
function startEmulator() {
  gba = new GameBoyAdvance();
  installFrameLoop();
  gba.keypad.eatInput = true;
  gba.setLogger((level, err) => console.error(err));
  // El emulador dibuja en un canvas oculto de 240x160 reales; en cada frame lo copiamos
  // al canvas visible (que el CSS agranda sin suavizar). Así la captura siempre es 240x160 exactos.
  frameCanvas = document.createElement("canvas");
  frameCanvas.width = 240;
  frameCanvas.height = 160;
  gba.setCanvasDirect(frameCanvas);
  const view = canvas.getContext("2d");
  gba.video.drawCallback = () => view.drawImage(frameCanvas, 0, 0);
  gba.logLevel = gba.LOG_ERROR;
  gba.retrieveSavedata = () => {
    if (!game?.data) return false;
    gba.setSavedata(game.data.slice().buffer);
    return true;
  };
  gba.storeSavedata = keepSave;
  fetch("resources/bios.bin")
    .then((r) => r.arrayBuffer())
    .then((bios) => gba.setBios(bios));
}

// Chrome crea el AudioContext "suspended" hasta que hay un gesto del usuario; gbajs nunca llama a resume().
function unlockAudio() {
  const ctx = gba && gba.audio && gba.audio.context;
  if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
}
["pointerdown", "keydown", "touchstart"].forEach((ev) => window.addEventListener(ev, unlockAudio));

// Measure the actual controls, including wrapped toolbars at high device scale.
const mainBox = document.querySelector("main");
const controls = [$("keybar"), $("pad"), document.querySelector(".bar")];
function fitScreen() {
  const height = controls.reduce((sum, node) => node.offsetHeight
    ? sum + node.offsetHeight + parseFloat(getComputedStyle(node).marginTop) : sum, 0);
  const padding = parseFloat(getComputedStyle(mainBox).paddingTop);
  document.documentElement.style.setProperty("--controls", Math.ceil(height + 2 * padding) + "px");
}
const controlObserver = new ResizeObserver(fitScreen);
controls.forEach((node) => controlObserver.observe(node));
window.addEventListener("resize", fitScreen);

// ---------- Preferencias + menú ----------
const DEFAULTS = {
  ui: "en", src: "auto", dst: null, sound: true, voice: true, learn: true, gloss: false, keys: true, touch: null, speed: 1, text: 1, theme: "auto",
  side: null, waitText: true, context: false, originalFirst: false, gpLayout: "nintendo", hkTranslate: "L2", hkReplay: "R2", tts: "auto", zh: "pinyin", ja: "furigana", tones: true,
  roiPreset: "full", roiCustom: { x: 0, y: 99, w: 240, h: 61 },
  acUrl: "http://127.0.0.1:8765", acDeck: "OpenEmuLingo", acModel: "Basic",
};
let prefs = { ...DEFAULTS };
let storedPrefs = {};
try { storedPrefs = JSON.parse(localStorage.getItem("gbat-prefs") || "{}"); } catch {}
Object.assign(prefs, LingoBackup.migrateLayout(storedPrefs));
// Migración: antes la voz automática venía desactivada y savePrefs() guardaba ese false. Se activa una sola vez
// (marca voiceDefault en lo GUARDADO, no en DEFAULTS); si luego la apagas, queda apagada.
if (storedPrefs.voiceDefault !== 2) prefs.voice = true;
prefs.voiceDefault = 2;
// "Chinese" became two languages: Simplified and Traditional.
for (const k of ["src", "dst"]) if (prefs[k] === "Chinese") prefs[k] = "Chinese (Simplified)";
// One choice in the menu, two stored settings: older settings and backups keep their meaning.
const SHOW = { translation: { learn: false, originalFirst: false }, readings: { learn: true, originalFirst: false }, first: { originalFirst: true } };
const showMode = () => (prefs.originalFirst ? "first" : prefs.learn ? "readings" : "translation");
function setShow(mode) {
  for (const [k, v] of Object.entries(SHOW[mode] || {})) if (prefs[k] !== v) setPref(k, v);
}
const savePrefs = () => {
  try { localStorage.setItem("gbat-prefs", JSON.stringify(prefs)); }
  catch { setStatus(t("storageFull"), true); }
};
// Null follows the interface language until the player picks one.
const targetLanguage = () => prefs.dst || (prefs.ui === "es" ? "Spanish" : "English");
function fillLanguages() {
  const values = { src: prefs.src, dst: targetLanguage() };
  for (const [k, v] of Object.entries(values)) if ([...$(k).options].some((o) => o.value === v)) $(k).value = v;
}
const parseVal = (v) => { try { return JSON.parse(v); } catch { return v; } };

// Null means automatic. Versioned explicit choices always win.
function visiblePref(key) {
  return prefs[key] ?? automatic(key);
}
function automatic(key) {
  if (key === "touch") return !gpStatus.connected && window.matchMedia("(pointer: coarse)").matches;
  if (key === "side") return !panelCount;
}
// Back to what Automatic would show means Automatic again, so one switch is enough.
function togglePref(key) {
  const next = !visiblePref(key);
  setPref(key, automatic(key) === next ? null : next);
}
const hasGame = () => !!(gba && gba.hasRom());
function applyPrefs() {
  const root = document.documentElement;
  if (prefs.theme === "auto") delete root.dataset.theme; else root.dataset.theme = prefs.theme;
  root.style.setProperty("--ts", prefs.text);
  mainBox.classList.toggle("noside", !visiblePref("side"));
  mainBox.classList.toggle("nogame", !hasGame()); // first start: a button and the languages
  syncBar();
  placeShared();
  $("sidebtn").setAttribute("aria-pressed", String(!!visiblePref("side")));
  $("sidebtn").classList.toggle("on", !visiblePref("side"));
  document.querySelectorAll("[data-pref-select]").forEach((s) => { s.value = prefs[s.dataset.prefSelect]; });
  $("keybar").hidden = !prefs.keys;
  $("pad").hidden = !visiblePref("touch");
  if (!visiblePref("touch")) releasePad();
  $("padturbo").classList.toggle("on", boost);
  $("soundbtn").replaceChildren(icon(prefs.sound ? "voice" : "mute"));
  $("boost").hidden = !boost;
  if (gba) {
    const a = gba.audio;
    a.masterVolume = prefs.sound ? 1 : 0;
    // El sonido NO se silencia al cambiar la velocidad: se consume al mismo ritmo al que el juego lo produce
    // (a 2× suena más rápido y agudo, como un avance rápido), así el buffer no se desborda ni se corta.
    if (a.baseResampleRatio === undefined) a.baseResampleRatio = a.resampleRatio;
    a.resampleRatio = a.baseResampleRatio * speedNow();
  }
  const turn = (item, on) => { item.classList.toggle("on", !!on); item.setAttribute("aria-checked", String(!!on)); };
  document.querySelectorAll("[data-toggle]").forEach((item) => turn(item, visiblePref(item.dataset.toggle)));
  turn($("fs"), document.fullscreenElement);
  document.querySelectorAll("#showmode button").forEach((b) => b.classList.toggle("on", b.dataset.val === showMode()));
  document.querySelectorAll(".seg[data-pref]").forEach((seg) => {
    seg.querySelectorAll("button").forEach((b) =>
      b.classList.toggle("on", parseVal(b.dataset.val) === prefs[seg.dataset.pref]));
  });
}
function setPref(k, v) {
  const target = targetLanguage();
  if (["context", "src", "dst"].includes(k) && prefs[k] !== v) clearContext();
  if (k === "waitText" && !v) waiting?.finish();
  prefs[k] = v;
  if (k === "originalFirst") {
    stages = new WeakMap();
    speaker.stop();
    renderEntry();
  }
  savePrefs();
  if (k === "ui") { // cambiar de idioma: repintar todo lo que tiene texto
    applyI18n();
    fillLanguages();
    if (target !== targetLanguage()) clearContext();
    renderEntry();
    renderVocab();
    syncRun();
    refreshStateInfo();
    fillHotkeySelects();
    renderGamepad();
    renderConfig();
    renderScreenInfo();
    renderRoi();
    mountAsk();
    if (!busy) setStatus("");
  }
  applyPrefs();
  if (["learn", "gloss", "zh", "ja", "tones"].includes(k)) renderEntry(); // cambian el aspecto de la tarjeta actual
  if (k === "gpLayout" || k === "hkTranslate" || k === "hkReplay") gpad.setOptions({ layout: prefs.gpLayout, hotkeys: LingoGamepad.studyHotkeys(prefs.hkTranslate, prefs.hkReplay) }), renderGamepad();
  if (k === "roiPreset" || k === "roiCustom") renderRoi();
  publishState();
}

// Los idiomas De / A se recuerdan entre visitas (localStorage, dentro de gbat-prefs).
for (const k of ["src", "dst"]) $(k).addEventListener("change", (e) => setPref(k, e.target.value));

document.querySelectorAll("[data-toggle]").forEach((tile) =>
  tile.addEventListener("click", () => togglePref(tile.dataset.toggle)));
document.querySelectorAll(".seg[data-pref] button").forEach((b) =>
  b.addEventListener("click", () => setPref(b.parentElement.dataset.pref, parseVal(b.dataset.val))));
document.querySelectorAll("#showmode button").forEach((b) => b.addEventListener("click", () => setShow(b.dataset.val)));
$("soundbtn").addEventListener("click", () => setPref("sound", !prefs.sound));
$("sidebtn").addEventListener("click", () => togglePref("side"));
document.querySelectorAll("[data-pref-select]").forEach((s) => s.addEventListener("change", () => setPref(s.dataset.prefSelect, s.value)));
$("keyclose").addEventListener("click", () => setPref("keys", false));
$("fs").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.querySelector(".screen-wrap").requestFullscreen().catch(() => {});
});
document.addEventListener("fullscreenchange", applyPrefs);

// The languages and the status exist once. They go where the player can see them:
// the open menu, the side panel, or on top of the game when the side panel is not beside it.
function placeShared() {
  const aside = document.querySelector("aside");
  const beside = !document.fullscreenElement && aside.offsetWidth > 0 && aside.offsetLeft >= $("screen").offsetWidth;
  const move = (id, place) => { if ($(id).parentElement !== $(place)) $(place).append($(id)); };
  move("langs", menuOpen ? "menulangs" : hasGame() ? "sidelangs" : "startlangs");
  move("notice", menuOpen ? "menunotice" : beside ? "sidenotice" : "gamenotice");
}
window.addEventListener("resize", () => placeShared());

// With the second screen connected the game gets the whole screen. A tap or the menu brings the buttons back.
const BAR_MS = 4000;
let barTimer = 0;
const canHideBar = () => panelCount > 0 && hasGame() && !visiblePref("side") && !menuOpen;
function syncBar(show = false) {
  const hide = canHideBar();
  if (show || !hide) {
    clearTimeout(barTimer);
    barTimer = 0;
    mainBox.classList.remove("nobar");
  }
  if (hide && !barTimer && !mainBox.classList.contains("nobar")) barTimer = setTimeout(() => {
    barTimer = 0;
    mainBox.classList.toggle("nobar", canHideBar());
  }, BAR_MS);
}
window.addEventListener("pointerdown", (e) => {
  padNav.clear(); // a finger needs no mark
  if (!$("pad").contains(e.target)) syncBar(true);
});

// A short question with named buttons. Closing it without a button gives null.
let asked = Promise.resolve();
function ask(text, actions) {
  const next = asked.then(() => new Promise((resolve) => {
    const box = $("ask");
    let answer = null;
    $("asktext").textContent = text;
    $("askactions").replaceChildren(...actions.map(([label, value], i) => {
      const b = el("button", "btn" + (i ? "" : " primary"), label);
      b.addEventListener("click", () => { answer = value; box.close(); });
      return b;
    }));
    box.addEventListener("close", () => { padNav.clear(); syncRun(); resolve(answer); }, { once: true });
    gpad.releaseAll();
    padNav.clear(); // the first button press only marks an answer
    box.showModal();
    syncRun(); // the game waits for the answer
  }));
  asked = next;
  return next;
}
const sure = (text, label) => ask(text, [[label, true], [t("cancel"), null]]);

// Mantener Alt = juego a 2×; al soltarlo vuelve a la velocidad elegida (1× por defecto).
function setBoost(on) {
  if (boost === on) return;
  boost = on;
  applyPrefs();
}
window.addEventListener("keydown", (e) => {
  if (e.key !== "Alt") return;
  e.preventDefault(); // Alt suelto activa la barra de menús del navegador en Windows
  if (!e.repeat) setBoost(true);
});
window.addEventListener("keyup", (e) => {
  if (e.key !== "Alt") return;
  e.preventDefault();
  setBoost(false);
});
// si la ventana pierde el foco con Alt pulsado (Alt+Tab) nunca llegará el keyup: se suelta aquí
window.addEventListener("blur", () => setBoost(false));
document.addEventListener("visibilitychange", () => { if (document.hidden) setBoost(false); });

// ---------- Controles táctiles ----------
// Escriben directamente en el registro de teclas del emulador (como si fueran el teclado).
const KEYBIT = { A: 0, B: 1, SELECT: 2, START: 3, RIGHT: 4, LEFT: 5, UP: 6, DOWN: 7, R: 8, L: 9 };
const padHeld = new Set(); // teclas que mantiene el dedo ahora mismo
function padKey(name, down) {
  if (!gba || !(name in KEYBIT)) return;
  gba.keypad.setSourceBit("touch", KEYBIT[name], down);
  if (down) padHeld.add(name); else padHeld.delete(name);
}
function releasePad() { [...padHeld].forEach((k) => padKey(k, false)); document.querySelectorAll(".pbtn.down").forEach((b) => b.classList.remove("down")); }
const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch {} };

document.querySelectorAll(".pbtn").forEach((b) => {
  const k = b.dataset.k;
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    unlockAudio();
    b.setPointerCapture(e.pointerId);
    b.classList.add("down");
    buzz();
    if (k === "TURBO") return setBoost(!boost);
    padKey(k, true);
  });
  const up = () => { b.classList.remove("down"); if (k !== "TURBO") padKey(k, false); };
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
});

// La cruceta es una sola zona: según dónde esté el dedo se activan una o dos direcciones (diagonales),
// y se puede deslizar de una a otra sin levantarlo.
const dpad = $("dpad");
let dpadPointer = null;
function dpadUpdate(e) {
  const r = dpad.getBoundingClientRect();
  const dx = (e.clientX - r.left) / r.width - 0.5, dy = (e.clientY - r.top) / r.height - 0.5;
  const dead = 0.12;
  const want = { LEFT: dx < -dead, RIGHT: dx > dead, UP: dy < -dead, DOWN: dy > dead };
  for (const d of ["LEFT", "RIGHT", "UP", "DOWN"]) {
    if (want[d] !== padHeld.has(d)) padKey(d, want[d]);
    dpad.classList.toggle(d.toLowerCase(), want[d]);
  }
}
function dpadRelease() {
  dpadPointer = null;
  for (const d of ["LEFT", "RIGHT", "UP", "DOWN"]) { padKey(d, false); dpad.classList.remove(d.toLowerCase()); }
}
dpad.addEventListener("pointerdown", (e) => { e.preventDefault(); unlockAudio(); dpadPointer = e.pointerId; dpad.setPointerCapture(e.pointerId); buzz(); dpadUpdate(e); });
dpad.addEventListener("pointermove", (e) => { if (e.pointerId === dpadPointer) dpadUpdate(e); });
dpad.addEventListener("pointerup", dpadRelease);
dpad.addEventListener("pointercancel", dpadRelease);
$("pad").addEventListener("contextmenu", (e) => e.preventDefault());
$("pad").addEventListener("selectstart", (e) => e.preventDefault());
$("pad").addEventListener("touchstart", (e) => e.preventDefault(), { passive: false }); // sin scroll, zoom ni selección al jugar
// si se pierde el foco con un dedo apoyado, nunca llegará el "soltar": se sueltan todas aquí
window.addEventListener("blur", () => { dpadRelease(); releasePad(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { dpadRelease(); releasePad(); } });

// Una sola función decide si el juego corre: ni menú abierto ni ventana oculta/congelada.
// En multi-resume (AYN Thor) perder el foco al tocar /panel NO pausa el juego: solo muestra un aviso discreto.
let menuOpen = false;
let pageFrozen = false;
let windowBlurred = false;
function syncRun() {
  const { shouldRun, showFocusHint } = LingoPacer.lifecycleState({
    hasRom: Boolean(gba && romBuffer),
    menuOpen: menuOpen || padWords || $("ask").open,
    visibilityState: document.visibilityState || (document.hidden ? "hidden" : "visible"),
    frozen: pageFrozen,
    blurred: windowBlurred,
  });
  $("focushint").hidden = !showFocusHint;
  if (!gba || !romBuffer) return;
  if (shouldRun && gba.paused) { unlockAudio(); gba.runStable(); }
  else if (!shouldRun && !gba.paused) gba.pause();
}
function clearBlurHint() {
  if (!windowBlurred) return;
  windowBlurred = false;
  syncRun();
}
window.addEventListener("blur", () => { windowBlurred = true; syncRun(); });
window.addEventListener("focus", clearBlurHint);
window.addEventListener("pointerdown", clearBlurHint, true);
window.addEventListener("keydown", clearBlurHint, true);
document.addEventListener("freeze", () => {
  pageFrozen = true;
  dpadRelease(); releasePad(); setBoost(false);
  if (typeof gpad !== "undefined") gpad.releaseAll();
  syncRun();
});
document.addEventListener("resume", () => {
  pageFrozen = false;
  syncRun();
  if (typeof resyncMain === "function") resyncMain();
});
function menuPage(more) {
  $("menumain").hidden = more;
  $("menumore").hidden = $("menuback").hidden = !more;
  $("menutitle").textContent = more ? t("more") : romName.replace(/\.gba$/i, "") || t("menu");
  $("menu").scrollTop = 0;
}
$("morebtn").addEventListener("click", () => menuPage(true));
$("menuback").addEventListener("click", () => menuPage(false));
function openMenu() {
  leaveWords();
  menuOpen = true;
  if (typeof gpad !== "undefined") gpad.releaseAll();
  $("menu").hidden = false;
  menuPage(false);
  placeShared();
  syncBar();
  syncRun();
  refreshStateInfo();
  if (typeof renderRoi === "function") renderRoi();
}
function closeMenu() {
  menuOpen = false;
  $("menu").hidden = true;
  padNav.clear();
  placeShared();
  syncBar(true);
  syncRun();
  if (typeof renderRoi === "function") renderRoi();
  canvas.focus();
}
$("menubtn").addEventListener("click", () => (menuOpen ? closeMenu() : openMenu()));
$("resume").addEventListener("click", closeMenu);
document.addEventListener("visibilitychange", () => {
  syncRun();
  if (document.visibilityState === "visible" && typeof resyncMain === "function") resyncMain();
});
window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || $("ask").open || !$("help").hidden) return;
  if (menuOpen) closeMenu();
  else if (hasGame()) openMenu();
});

const when = (at) => (at ? new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "");
$("rom").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) loadRom(file);
});

// ---------- The one tab in use, and its database (see store.js) ----------
const tabId = Lingo.uuid();
const store = new LingoStore.Store(indexedDB, tabId);
const tabs = new LingoStore.Tabs(tabId, stopTab);
let stopped = false;
let copyFailed = false;
// Another tab took over: save first, then do nothing more.
async function stopTab() {
  if (stopped) return;
  stopped = true;
  await flushSave();
  if (gba && !gba.paused) gba.pause();
  cancelPairRetry();
  events?.close();
  askOtherTab().then(async () => {
    await tabs.take(store, true).catch(() => {});
    location.reload(); // with the saves and words of the other tab
  });
}
async function askOtherTab() {
  do if ($("ask").open) $("ask").close(); while (!await ask(t("otherTab"), [[t("useHere"), true]]));
}
// A sleeping tab does not hear that another one took over.
async function checkTab() {
  if (tabs.active && store.db && await store.read("meta", "tab").catch(() => tabId) !== tabId) tabs.stop();
}
window.addEventListener("pageshow", checkTab);
document.addEventListener("visibilitychange", () => { if (document.hidden) finishSave(); else checkTab(); });
function notStored(e, text = t("storageFull")) {
  if (e.otherTab) return tabs.active && tabs.stop();
  console.error(e);
  setStatus(text, true);
}

// ---------- Game saves ----------
// The running game: { id, code, name, rev (of the stored save), data, at, waiting (not stored yet) }.
let game = null;
let writing = null;
let saveWarned = false;
function keepSave() {
  const data = new Uint8Array(gba.mmu.save.buffer.slice(0));
  if (!game || stopped || LingoStore.isBlank(data)) return; // a cartridge that is being erased
  Object.assign(game, { data, at: Date.now(), waiting: true });
  writeSave();
}
// One write at a time. Only the newest save waits.
function writeSave() {
  return (writing ||= (async () => {
    while (game?.waiting) {
      const g = game;
      const { id, code, name, at, data } = g;
      g.waiting = false;
      try { await store.putSave({ id, code, name, at, data }, g.rev); g.rev++; saveWarned = false; }
      catch (e) { g.waiting = true; notStored(e, t("saveFull")); if (!e.otherTab) offerSav(); break; }
    }
    writing = null;
  })());
}
async function offerSav() {
  if (saveWarned) return;
  saveWarned = true;
  if (await ask(t("saveFull"), [[t("downloadSav"), true], [t("close"), null]])) downloadSav();
}
// The game may be in the middle of a save. Let it finish that.
function finishSave() {
  if (!game || !gba.hasRom()) return;
  for (let i = 0; i < 300 && (gba.seenSave || gba.mmu.saveNeedsFlush()); i++) gba.advanceFrame();
}
async function flushSave() {
  finishSave();
  await writing;
  if (game?.waiting) await writeSave();
}
// Old saves and states do not say for which version of a game they are. The player says it, one time.
async function askOwner() {
  const found = await store.candidates({ ...game, size: gba.mmu.save.buffer.byteLength });
  let changed = false;
  for (const kind of ["save", "state"]) {
    const offered = found.filter((o) => o.kind === kind).sort((a, b) => b.at - a.at);
    if (!offered.length) continue;
    const own = kind === "save" ? game.data && game : await store.read("states", game.id);
    const label = (o, name) => name + " · " + (when(o.at) || t("noDate"));
    const answer = await ask(t(kind === "save" ? "whichSave" : "whichState", { name: game.name }), [
      ...(own ? [[label(own, t("ownSave")), "own"]] : []), ...offered.map((o) => [label(o, o.name || t("oldSave")), o]), ...(own ? [] : [[t("none"), "none"]])]);
    if (!answer) continue; // closed without an answer: ask again next time
    const chosen = typeof answer === "object" ? [answer] : [];
    await store.answer(game, offered, chosen);
    if (kind === "save" && chosen.length) changed = true;
  }
  if (changed) await readSave();
  return changed;
}
async function readSave() {
  const save = await store.read("saves", game.id);
  Object.assign(game, { rev: save?.rev || 0, at: save?.at || 0, waiting: false,
    data: save && LingoStore.fitSave(save.data, gba.mmu.save.buffer.byteLength) });
}
let loading = Promise.resolve();
function loadRom(file) {
  unlockAudio();
  return (loading = loading.then(() => openRom(file)).catch((e) => { console.error(e); setStatus(e.message, true); }));
}
async function openRom(file) {
  await ready;
  if (copyFailed) return setStatus(t("copyFail"), true);
  const buf = await file.arrayBuffer();
  if (buf.byteLength < 0xC0 || new Uint8Array(buf)[0xB2] !== 0x96) return setStatus(t("badRom"), true); // the running game stays
  await flushSave();
  if (stopped) return;
  if (game?.waiting && !await sure(t("askUnsaved"), t("loadRom"))) return;
  resetConversation();
  gba.pause();
  romBuffer = null; // nothing runs until its save is here
  game = null;
  gba.setRom(buf.slice(0)); // without a save: it tells which kind it needs
  game = { id: LingoStore.fingerprint(buf), oldId: LingoStore.oldFingerprint(buf), code: gba.rom.code, name: file.name, rev: 0 };
  try {
    await readSave();
    await askOwner();
  } catch (e) { notStored(e); }
  romBuffer = buf;
  romName = file.name;
  romId = game.id;
  gba.retrieveSavedata();
  unlockAudio();
  applyPrefs(); // the first start gives way to the game
  // La ROM siempre arranca desde cero: los save states se cargan solo a mano (Load / Ctrl+L).
  closeMenu(); // cierra el menú (si estaba abierto) y arranca vía syncRun()
}
// The game reads its save when it starts.
function restartRom() {
  resetConversation();
  gba.pause();
  gba.setRom(romBuffer.slice(0));
}

$("sav").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!romBuffer) return setStatus(t("needRom"), true);
  const data = LingoStore.fitSave(new Uint8Array(await file.arrayBuffer()), gba.mmu.save.buffer.byteLength);
  if (!data) return setStatus(t("badSav"), true);
  finishSave();
  if (game.data && !await sure(t("askSav", { name: file.name }), t("replace"))) return;
  game.data = data;
  restartRom();
  keepSave();
  await flushSave();
  if (!game.waiting) setStatus(t("savLoaded"));
  unlockAudio();
  closeMenu();
});

function downloadSav() {
  if (!game) return setStatus(t("noSramYet"), true);
  Lingo.downloadBlob(new Blob([gba.mmu.save.buffer]), (game.code || "game") + ".sav");
}
$("dlsave").addEventListener("click", downloadSav);

// ---------- Save states (instantáneas completas, como el Save de Emulingo) ----------
// One for each version of a game (botón Save / Ctrl+S): nada se guarda ni se carga solo.
let romId = "";
const readState = () => store.read("states", romId);
const clock = (at) => (at ? new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : t("noDate"));

// Reinicia la ROM y vuelca el estado encima (lo que no se guarda, como los canales de audio, se reconstruye).
function applyState(s) {
  restartRom();
  try {
    gba.loadState(s);
    return true;
  } catch (e) {
    console.error("No se pudo restaurar el estado, se arranca de cero:", e);
    gba.setRom(romBuffer.slice(0));
    return false;
  }
}

async function saveManual() {
  if (!romBuffer) return setStatus(t("needRom"), true);
  try {
    const { id, code, name } = game;
    const next = { id, code, name, at: Date.now(), state: gba.saveState() };
    const before = await readState();
    await store.write((on) => on("states").put(next, id));
    setStatus(t("stateSaved"));
    if (before) offerUndo(async () => {
      await store.write((on) => on("states").put(before, id));
      refreshStateInfo();
    });
  } catch (e) { if (e.otherTab) notStored(e); else setStatus(t("stateSaveFail", { err: e.message }), true); }
}

async function loadManual() {
  if (!romBuffer) return setStatus(t("needRom"), true);
  const s = await readState().catch(() => null);
  if (!s) return setStatus(t("noState"), true);
  if (!applyState(s.state)) return setStatus(t("stateLoadFail"), true);
  setStatus(t("stateLoaded", { time: clock(s.at) }));
  closeMenu();
}

async function restartGame() {
  if (!romBuffer) return;
  if (!await sure(t("askRestart"), t("startOver"))) return;
  restartRom();
  setStatus(t("restarted"));
  closeMenu();
}

async function refreshStateInfo() {
  const el = $("stateinfo");
  if (!romBuffer) return (el.textContent = "");
  const m = await readState().catch(() => null);
  el.textContent = m ? clock(m.at) : "";
}

$("savestate").addEventListener("click", saveManual);
$("loadstate").addEventListener("click", loadManual);
$("menusave").addEventListener("click", async () => { await saveManual(); refreshStateInfo(); });
$("menuload").addEventListener("click", loadManual);
$("restart").addEventListener("click", restartGame);

// ---------- Captura (con recorte ROI opcional) ----------
function currentRoi() {
  return LingoRoi.resolveRoi({ preset: prefs.roiPreset, custom: prefs.roiCustom });
}
function renderRoi() {
  const r = currentRoi();
  const isFull = LingoRoi.isFull(r);
  const labelKey = prefs.roiPreset === "bottom" ? "roiBottom" : prefs.roiPreset === "top" ? "roiTop" : prefs.roiPreset === "custom" ? "roiCustom" : "roiFull";
  $("roiinfo").textContent = ["top", "bottom"].includes(prefs.roiPreset) ? t(labelKey) : isFull ? t("roiFull") : `${t(labelKey)} · ${r.w}×${r.h}`;
  $("roicustom").hidden = prefs.roiPreset !== "custom";
  const c = LingoRoi.clampRoi(prefs.roiCustom) || LingoRoi.PRESETS.bottom;
  if ($("roix") && document.activeElement !== $("roix")) $("roix").value = c.x;
  if ($("roiy") && document.activeElement !== $("roiy")) $("roiy").value = c.y;
  if ($("roiw") && document.activeElement !== $("roiw")) $("roiw").value = c.w;
  if ($("roih") && document.activeElement !== $("roih")) $("roih").value = c.h;
  const ov = $("roioverlay");
  const box = $("roibox");
  const showBox = prefs.roiPreset === "custom" && (!isFull || menuOpen);
  ov.hidden = !showBox;
  // The menu covers the game, so the crop is shown there too.
  if (menuOpen && prefs.roiPreset === "custom" && frameCanvas) {
    const view = $("roipreview").getContext("2d");
    view.drawImage(frameCanvas, 0, 0);
    view.strokeStyle = "#ffd166";
    view.strokeRect(r.x + .5, r.y + .5, r.w - 1, r.h - 1);
  }
  if (showBox) {
    box.style.left = (r.x / LingoRoi.GBA_W) * 100 + "%";
    box.style.top = (r.y / LingoRoi.GBA_H) * 100 + "%";
    box.style.width = (r.w / LingoRoi.GBA_W) * 100 + "%";
    box.style.height = (r.h / LingoRoi.GBA_H) * 100 + "%";
  }
}
for (const id of ["roix", "roiy", "roiw", "roih"]) {
  $(id).addEventListener("change", () => {
    const next = LingoRoi.clampRoi({
      x: $("roix").value,
      y: $("roiy").value,
      w: $("roiw").value,
      h: $("roih").value,
    });
    if (next) setPref("roiCustom", next);
    else renderRoi();
  });
}
$("roireset").addEventListener("click", () => {
  prefs.roiCustom = { ...LingoRoi.PRESETS.bottom };
  setPref("roiPreset", "full");
});

// ---------- Copia de seguridad y migración de origen (public/backup.js) ----------
let backupMode = "merge";
function setBackupStatus(msg, isErr = false) {
  const box = $("backupstatus");
  if (!box) return;
  box.hidden = !msg;
  box.textContent = msg || "";
  box.className = "ac-status" + (isErr ? " err" : "");
}
document.querySelectorAll("#backupmode button").forEach((b) => b.addEventListener("click", () => {
  backupMode = b.dataset.bmode === "replace" ? "replace" : "merge";
  document.querySelectorAll("#backupmode button").forEach((x) => x.classList.toggle("on", x.dataset.bmode === backupMode));
}));
async function exportBackup() {
  $("backupexport").disabled = true;
  try {
    await flushSave();
    const text = await LingoBackup.exportText(store, localStorage, serverCfg);
    Lingo.downloadBlob(new Blob([text], { type: "application/json;charset=utf-8" }), "openemulingo-backup.json");
    const [saves, states] = await Promise.all([store.all("saves"), store.all("states")]);
    setBackupStatus(t("backupExported", { v: vocab.length, s: saves.length + states.length }));
    return true;
  } catch (e) {
    setBackupStatus(backupError(e), true);
    return false;
  } finally {
    $("backupexport").disabled = false;
  }
}
function backupError(e) {
  if (e.otherTab) notStored(e);
  if (!e.part) return t("backupErr", { err: e.message });
  return e.part === "version" ? t("badVersion") : t("badFile", { part: t("part." + e.part) });
}
$("backupexport").addEventListener("click", exportBackup);
// Two saves without comparable dates: only the player knows which one matters.
function askConflict(part, mine, theirs) {
  const title = (theirs.name || mine.name || theirs.code || "?") + (part === "states" ? " (" + t("stateWord") + ")" : "");
  return ask(t("askConflict", { name: title, here: when(mine.at) || t("noDate"), there: when(theirs.at) || t("noDate") }), [[t("keepMine"), false], [t("useBackup"), true]]);
}
async function confirmReplace() {
  const count = (await Promise.all(["saves", "states", "old"].map((name) => store.all(name)))).flat().length;
  const text = t("askReplace", { s: count, w: vocab.length });
  const choices = [[t("exportFirst"), "export"], [t("replace"), true], [t("cancel"), null]];
  const answer = await ask(text, choices);
  if (answer !== "export") return answer;
  return await exportBackup() && ask(text, choices.slice(1)); // no export, no Replace
}
$("backupimport").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    LingoBackup.readFile(text);
    const replace = backupMode === "replace";
    if (replace && !await confirmReplace()) return;
    await flushSave();
    const res = await LingoBackup.importText(store, text, { replace, choose: askConflict });
    const server = await LingoBackup.applySettings(store, localStorage);
    await loadLists();
    resetConversation();
    // A running game still holds its old save and would write it over the imported one.
    let restarted = false;
    if (game) {
      const { rev } = game;
      await readSave();
      restarted = await askOwner() || game.rev !== rev;
      if (restarted) restartRom();
    }
    prefs = { ...DEFAULTS, ...LingoBackup.readSettings(localStorage).prefs };
    fillLanguages();
    for (const [id, key] of [["acurl", "acUrl"], ["acdeck", "acDeck"], ["acmodel", "acModel"]]) {
      $(id).value = prefs[key] || DEFAULTS[key];
    }
    gpad.setOptions({ layout: prefs.gpLayout, hotkeys: LingoGamepad.studyHotkeys(prefs.hkTranslate, prefs.hkReplay) });
    applyI18n();
    applyPrefs();
    renderVocab();
    renderEntry();
    renderRoi();
    fillHotkeySelects();
    renderGamepad();
    renderScreenInfo();
    refreshStateInfo();
    mountAsk();
    if (serverCfg && server && Object.keys(server).length) await saveConfig(server);
    publishState(true);
    setBackupStatus([t("backupImported", { va: res.words, h: res.history, sv: res.saves }),
      res.kept && t("savesKept", { n: res.kept }), restarted && t("gameRestarted")].filter(Boolean).join(" "));
  } catch (err) {
    setBackupStatus(backupError(err), true);
  }
});

function captureThumbnail() {
  try {
    const { canvas: out } = LingoRoi.cropCanvas(frameCanvas, { preset: "full" }, { scale: 1 });
    const jpg = out.toDataURL("image/jpeg", 0.72);
    return LingoAnki.validThumb(jpg);
  } catch { return ""; }
}

// ---------- API base (see lingo-common.js): same origin, or localhost:3000 on GitHub Pages, or ?api= ----------
const API = Lingo.API;

// ---------- Cliente de /api/translate ----------
class TranslationError extends Error {
  constructor(msg, retryable = false, code = null, model = null) {
    super(msg);
    this.retryable = retryable;
    this.code = code; // "server_down" | "ollama_down" | "model_missing" | null
    this.model = model;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = () => Lingo.uuid();

function post(imageBase64, requestId, src, dst, options) {
  return fetch(API + "/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64, requestId, sourceLanguage: src, targetLanguage: dst, ...options }),
  });
}

async function translateImage(imageBase64, src, dst, options) {
  const requestId = uid();
  let r;
  try {
    r = await post(imageBase64, requestId, src, dst, options);
  } catch {
    await sleep(750); // un reintento si falla la red (el servidor une las peticiones iguales)
    try { r = await post(imageBase64, requestId, src, dst, options); }
    catch { throw new TranslationError(t("noServer", { url: API || location.origin }), true, "server_down"); }
  }
  if (r.status === 429) throw new TranslationError(t("tooFast"), true);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw Object.assign(new TranslationError(t("transFail", { status: r.status, err: j.error || "" }), r.status >= 500, j.code || null, j.model || null), { billingUrl: j.billingUrl });
  }
  const data = await r.json().catch(() => null);
  if (!data) throw new TranslationError(t("badResp"), true);
  return data;
}

// ---------- UI ----------
let lastStatus = { msg: "", err: false };
function setStatus(msg, isErr = false, done = false) {
  $("status").textContent = msg;
  $("status").className = isErr ? "err" : "";
  lastStatus = { msg, err: isErr, done };
  undoLast = null;
  $("undo").hidden = true;
  showNotice(isErr ? 10000 : 4000);
  publishState();
}
// A message leaves by itself, on both screens. An error only stops covering the game.
let noticeTimer = 0;
function showNotice(ms) {
  clearTimeout(noticeTimer);
  $("notice").classList.remove("gone");
  if (!lastStatus.msg && !undoLast) return;
  noticeTimer = setTimeout(() => {
    if (busy || waiting || checking) showNotice(1000);
    else if (lastStatus.err) $("notice").classList.add("gone");
    else setStatus("");
  }, ms);
}
let undoLast = null;
function offerUndo(action) {
  undoLast = action;
  lastStatus.undo = true;
  $("undo").hidden = false;
  showNotice(10000);
  publishState();
}
async function undo() {
  const action = undoLast;
  if (!action) return;
  undoLast = null;
  try { await action(); setStatus(t("undone")); } catch (e) { setStatus(e.message, true); }
}
$("undo").addEventListener("click", undo);

// ---------- Entradas con paginador, tarjetas de aprendizaje, panel de palabra y vocabulario ----------
// Todo el texto del modelo entra con textContent (nunca innerHTML).
// Raw frames live only as long as their in-memory history entries, never in backups or SSE.
const captures = new WeakMap();
let pendingRetry = null;
let waiting = null;
let session = 0;
let conversation = new LingoLearning.Conversation();
let stages = new WeakMap();
let contextVersion = 0;
function clearContext() {
  contextVersion++;
  conversation = new LingoLearning.Conversation();
}
function resetConversation() {
  clearContext();
  session++;
  busy = false;
  checking = null;
  $("translate").disabled = false;
  const check = $("out").querySelector(".recheck");
  if (check) check.disabled = false;
  setStatus("");
  waiting?.finish();
  waiting = null;
  clearRetry();
}
function stageFor(entry) {
  return prefs.originalFirst ? stages.get(entry) || 0 : 2;
}
function reveal(entry, expected, next) {
  if (!entry || expected >= 2 || stageFor(entry) !== expected) return;
  stages.set(entry, next === 2 || (next === 1 && !expected) ? next : Lingo.nextStage(entry.data, expected, aids()));
  if (!expected) speakEntry(entry);
  if (entry === entries[cur]) renderEntry();
  publishState(true);
}
let entries = []; // { at, src, dst, data }
let cur = -1;
let vocab = []; // { term, meaning, reading, partOfSpeech, example, exampleTr, note, lang, screenshot?, audioText?, audioVoice? }
let vocabCount = 0;
let vocabVer = "";
const bumpVocab = () => { vocabVer = tabId + "-" + ++vocabCount; };
bumpVocab();
async function loadLists() {
  const [words, history] = await Promise.all([store.read("lists", "words"), store.read("lists", "history")]);
  vocab = LingoAnki.capVocab(words);
  entries = LingoBackup.dedupeHistory(history);
  cur = entries.length - 1;
  bumpVocab();
}
// "list" gives the newest version: at the start, the stored one has to arrive first.
const storeList = (name, list) => ready.then(() => store.write((on) => on("lists").put(list(), name))).catch((e) => notStored(e));
function persist() {
  storeList("history", () => entries.map(({ thumb, ...rest }) => rest));
  publishState();
}
function changeVocab(change) {
  vocab = LingoAnki.capVocab(change(vocab));
  storeList("words", () => vocab);
  bumpVocab();
  renderVocab();
  markSaved();
  publishState();
}
// -- vocabulario
const isSaved = (item) => vocab.some((v) => LingoAnki.cardKey(v) === LingoAnki.cardKey(item));
function toggleVocab(item) {
  const key = LingoAnki.cardKey(item);
  const want = !isSaved(item);
  const at = (list) => list.findIndex((v) => LingoAnki.cardKey(v) === key);
  const add = (card, index) => (list) => (at(list) >= 0 ? list : [...list.slice(0, index), card, ...list.slice(index)]);
  if (want) return changeVocab(add(LingoAnki.normalizeCard({ ...item, at: Date.now() }), 0));
  const index = at(vocab), card = vocab[index];
  changeVocab((list) => list.filter((_, i) => i !== at(list)));
  setStatus(t("wordRemoved", { term: card.term }));
  offerUndo(() => changeVocab(add(card, index)));
}
function markSaved() {
  for (const b of document.querySelectorAll("#wordpanel .save")) {
    const on = vocab.some((v) => LingoAnki.cardKey(v) === b.dataset.cardKey);
    b.textContent = on ? t("saved") : t("saveVocab");
  }
}
function correctSaved(item) {
  if (LingoAnki.correctCard(vocab, item)) changeVocab((list) => LingoAnki.correctCard(list, item) || list);
}
function renderVocab() {
  $("vocabn").textContent = vocab.length || "";
  document.querySelector("#vocabbox .vocabtools").hidden = $("ankicfg").hidden = !vocab.length;
  const list = $("vocablist");
  list.replaceChildren();
  if (!vocab.length) list.append(el("p", "empty", t("vocabEmpty")));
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
    x.addEventListener("click", () => toggleVocab(v));
    row.append(main, x);
    list.append(row);
  }
}
function setAcStatus(msg, isErr = false) {
  const box = $("acstatus");
  box.hidden = !msg;
  box.textContent = msg || "";
  box.className = "ac-status" + (isErr ? " err" : "");
}
// Exporta paquete Anki completo (.zip: deck.tsv + capturas + audio TTS ya cacheado).
$("vocabzip").addEventListener("click", async () => {
  if (!vocab.length) return setStatus(t("noWordsSaved"), true);
  $("vocabzip").disabled = true;
  try {
    const bundle = await Lingo.exportAnkiZip(vocab, { includeAudio: !!serverCfg });
    setStatus(t("zipExported", { n: bundle.count, m: bundle.media.length }));
  } finally {
    $("vocabzip").disabled = false;
  }
});
// Exporta solo texto TSV: en Anki, Archivo → Importar.
$("vocabcsv").addEventListener("click", () => {
  if (!vocab.length) return setStatus(t("noWordsSaved"), true);
  Lingo.exportAnki(vocab);
});
$("vocabac").addEventListener("click", async () => {
  if (!vocab.length) return setStatus(t("noWordsSaved"), true);
  $("vocabac").disabled = true;
  setAcStatus(t("acSending"));
  try {
    const res = await Lingo.pushAnkiConnect(vocab, {
      url: prefs.acUrl, deck: prefs.acDeck, model: prefs.acModel,
      includeAudio: !!serverCfg,
    });
    const st = LingoAnki.formatAnkiConnectStatus(res, { done: t("acDone"), partial: t("acPartial") });
    setAcStatus(st.message, st.isErr);
  } catch (e) {
    setAcStatus(t("acErr", { err: e.message }), true);
  } finally {
    $("vocabac").disabled = false;
  }
});
for (const [id, key] of [["acurl", "acUrl"], ["acdeck", "acDeck"], ["acmodel", "acModel"]]) {
  $(id).value = prefs[key] || "";
  $(id).addEventListener("change", () => setPref(key, $(id).value.trim() || DEFAULTS[key]));
}
$("vocabclear").addEventListener("click", async () => {
  if (vocab.length && await sure(t("confirmClear", { n: vocab.length }), t("clear"))) { setAcStatus(""); changeVocab(() => []); }
});

// -- pronunciación: voz de Gemini (POST /api/tts) si el servidor tiene clave; si no, la del navegador
const speaker = Lingo.createSpeaker({
  getEngine: () => prefs.tts,
  getVoice: () => (serverCfg && serverCfg.ttsVoice) || "",
  serverHasTts: () => !!(serverCfg && serverCfg.tts),
  onInfo: showBilling,
});
function say(text, langName) {
  speaker.say(text, langName);
}

// -- panel con el detalle de una palabra (significado, otros usos y ejemplos)
let wordReq = 0;
function closeWord() {
  wordReq++;
  $("wordpanel").hidden = true;
  document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
}
async function fetchWord(w, r, e) {
  const sourceLanguage = e.src === "auto" ? e.data.detectedLanguage || "auto" : e.src;
  try { return await Lingo.lookupWord(w, r, sourceLanguage, e.dst); }
  catch (err) { throw err.status ? err : new Error(t("noServer", { url: API || location.origin })); }
}
async function openWord(token, r, e, btn) {
  const word = token.w;
  const panel = $("wordpanel");
  const id = ++wordReq;
  document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
  if (btn) btn.classList.add("sel");
  panel.hidden = false;
  panel.replaceChildren();
  const lang = e.src === "auto" ? e.data.detectedLanguage : e.src;
  const head = el("div", "wp-head");
  const listen = iconButton("voice", t("listen"), () => say(word, lang));
  const close = iconButton("close", t("close"), closeWord);
  const save = el("button", "btn save");
  let item, view;
  const show = (d) => {
    view = LingoAnki.wordView(token, d);
    item = LingoAnki.gameCard(token, r, e, d, { aids: aids(), history: entries });
    save.dataset.cardKey = LingoAnki.cardKey(item);
    save.textContent = isSaved(item) ? t("saved") : t("saveVocab");
    LingoDictionary.show(head, view, aids());
  };
  save.addEventListener("click", () => toggleVocab(item));
  head.append(el("b", "wp-word", word), save, listen, close);
  const body = el("div", "wp-body", t("lookingUp"));
  panel.append(head, body);
  show();
  panel.scrollTop = 0;
  head.scrollIntoView({ block: "nearest" });
  try {
    const d = await fetchWord(token, r, e);
    if (id !== wordReq) return; // el usuario ya tocó otra palabra
    body.replaceChildren();
    show(d);
    correctSaved(item);
    const meta = [LingoDictionary.reading(view, aids()), d.partOfSpeech, LingoDictionary.form(view, aids())].filter(Boolean).join(" · ");
    if (meta) body.append(el("div", "wp-meta", meta));
    if (d.meaning) body.append(el("div", "wp-meaning", d.meaning));
    Lingo.wordMore(body, d, { t, row: (ex) => Lingo.exampleRow(ex, aids(), () => say(ex.text, lang), t("listen")) });
    panel.scrollIntoView({ block: "nearest" });
  } catch (err) {
    if (id !== wordReq) return;
    showBilling(err);
    body.className = "wp-body err";
    body.textContent = err.message;
  }
}

// -- tarjeta de una región (speaker + original con glosas + traducción + nota + palabras clave)
function card(r, speaker, e) {
  const c = el("div", "region " + r.kind);
  if (speaker) {
    const s = el("div", "speaker");
    s.append(el("b", null, speaker.original), el("span", null, " " + speaker.translation));
    c.append(s);
  }
  const o = el("div", "o");
  const words = (r.words || []).filter((w) => hasText(w.w)); // un icono suelto no es una palabra
  if (words.length) {
    Lingo.appendWords(o, r.original, words, (w, marks) =>
      Lingo.wordButton(w, { ...marks, aids: shownAids(), gloss: prefs.gloss, layout: "classic", onClick: (_, btn) => openWord(w, r, e, btn) }));
  } else {
    o.textContent = stripSymbols(r.original);
  }
  c.append(o);
  // traducción al chino: segmentada, con pinyin/zhuyin y colores de tono (para aprender chino desde otro idioma)
  const tw = (r.tw || []).filter((w) => hasText(w.w));
  if (tw.length) {
    const row = el("div", "o tw");
    const back = e.src === "auto" ? e.data.detectedLanguage || "English" : e.src;
    const pseudoR = { original: r.translation, translation: r.original, words: tw };
    const pseudoE = { ...e, src: e.dst, dst: back, data: { detectedLanguage: e.dst } };
    Lingo.appendWords(row, r.translation, tw, (w, marks) =>
      Lingo.wordButton(w, { ...marks, aids: shownAids(), gloss: prefs.gloss, layout: "stack", onClick: (_, btn) => openWord(w, pseudoR, pseudoE, btn) }));
    c.append(row, el("div", "t small", stripSymbols(r.translation)));
  } else {
    c.append(el("div", "t", stripSymbols(r.translation)));
  }
  const foot = el("div", "foot");
  if (r.note) foot.append(Lingo.noteBox(r.note, t("note")));
  c.append(foot);
  return c;
}

function renderEntry(keepWord = false) {
  const out = $("out");
  out.replaceChildren();
  if (!keepWord) closeWord();
  $("pager").hidden = !entries.length;
  if (!entries.length) return;
  cur = Math.max(0, Math.min(cur, entries.length - 1));
  $("ppos").textContent = cur + 1 + " / " + entries.length;
  $("pfirst").disabled = $("pprev").disabled = cur === 0;
  $("pnext").disabled = $("plast").disabled = cur === entries.length - 1;
  const e = entries[cur];
  const stage = stageFor(e);
  Lingo.renderDialogue(out, e.data, { stage, reveal: (next) => reveal(e, stage, next), aids: aids(), t,
    openWord: (w, r, btn) => openWord(w, r, e, btn),
    card: (r, speaker) => card(r, speaker, e) });
  const row = el("div", "actions");
  const rep = iconButton("voice", t("listen"), replayVoice);
  const del = iconButton("trash", t("delTitle"), () => {
    contextVersion++; // Ignore in-flight capture context that may include the deleted line.
    const index = cur, [gone] = entries.slice(cur, cur + 1);
    const joins = entries.map((entry) => [entry, { ...entry.data }]); // a deletion also splits joined lines
    conversation.forget(gone, entries);
    entries.splice(index, 1);
    cur = Math.min(cur, entries.length - 1);
    persist();
    renderEntry();
    setStatus(t("lineDeleted"));
    offerUndo(() => {
      for (const [entry, data] of joins) if (!entry.checked || data.translation === entry.data.translation) entry.data = data;
      entries.splice(index, 0, gone);
      cur = entries.indexOf(gone);
      persist();
      renderEntry();
    });
  });
  if (captures.has(e)) {
    const check = el("button", "quiet recheck", t("checkAgain"));
    check.disabled = busy || !!checking;
    check.addEventListener("click", () => checkEntry(e));
    row.append(check);
  }
  row.append(rep, del);
  ([...out.querySelectorAll(".foot")].pop() || out).append(row);
  publishState();
}
function addEntry(data, shot, { previous, snapshot, frame, check }) {
  const { src, dst, thumb, audioVoice, romId } = shot;
  // A review is an edit to one history slot. Keep its identity, order and reveal stage.
  if (previous) {
    const visibleJoin = entries[cur]?.data.joined;
    previous.data = LingoLearning.withWordHelp(data, previous.data);
    previous.checked = true;
    // A deletion during a check can shorten the saved prompt, and a reset removes it.
    const current = conversation.snapshots.get(previous);
    if (current && prefs.context) conversation.remember(previous, current, previous, entries);
    captures.set(previous, shot);
    persist();
    if (previous === entries[cur] || visibleJoin !== entries[cur]?.data.joined) renderEntry(true);
    return previous;
  }

  const fresh = { at: Date.now(), src, dst, data, thumb, audioVoice, romId, checked: !!check };
  // The check may even have corrected the transcription. An identical image still
  // belongs to the reviewed entry. A normal recapture must not downgrade it.
  const key = LingoBackup.historyKey(fresh);
  // Movement can defeat the pixel comparison. Once the text is known,
  // a repeat of the last joined page still belongs to its original prompt.
  const last = conversation.pages.at(-1);
  if (prefs.context && shot.contextVersion === contextVersion && last?.data.joined &&
      LingoBackup.historyKey(last) === key) {
    snapshot = conversation.snapshots.get(last);
    fresh.data = { ...data, continuesPrevious: true, joinedTranslation: last.data.joinedTranslation };
  }
  const retained = !check && entries.find((e) => {
    if (!e.checked && e !== checking) return false;
    if (LingoBackup.historyKey(e) === key) return true;
    const saved = captures.get(e);
    return e.romId === romId && e.src === src && e.dst === dst &&
      saved?.image === shot.image && saved.focus === shot.focus;
  });
  // Ordinary captures still follow live play on both screens. Reuse the checked
  // translation without carrying over a joined sentence from an earlier context.
  if (retained && retained !== checking) {
    fresh.data = { ...LingoLearning.withWordHelp(retained.data, data) };
    delete fresh.data.joined;
    const original = conversation.snapshots.get(retained);
    if (!original || JSON.stringify(original.lines) !== JSON.stringify(snapshot?.lines)) {
      delete fresh.data.joinedTranslation;
      delete fresh.data.continuesPrevious;
    }
    fresh.checked = true;
  }
  const entry = retained && retained === checking ? retained : fresh;
  if (entry === checking) {
    // Word help may arrive before the stronger answer.
    entry.data = LingoLearning.withWordHelp(entry.data, data);
  } else {
    if (prefs.originalFirst) {
      const match = retained || entries.find((e) => LingoBackup.historyKey(e) === key);
      if (match) stages.set(entry, stageFor(match));
    }
    entries = LingoBackup.dedupeHistory([...entries, entry]);
    if (prefs.context && shot.contextVersion === contextVersion) {
      conversation.remember(entry, snapshot);
      conversation.frame = frame;
    }
    captures.set(entry, shot);
  }
  cur = entries.indexOf(entry);
  persist();
  renderEntry();
  return entry;
}
$("pfirst").addEventListener("click", () => { cur = 0; renderEntry(); });
$("pprev").addEventListener("click", () => { cur--; renderEntry(); });
$("pnext").addEventListener("click", () => { cur++; renderEntry(); });
$("plast").addEventListener("click", () => { cur = entries.length - 1; renderEntry(); });
$("pclear").addEventListener("click", async () => {
  if (entries.length && await sure(t("confirmDeleteAll", { n: entries.length }), t("deleteAll"))) { resetConversation(); entries = []; cur = -1; persist(); renderEntry(); setStatus(""); }
});

let busy = false;
let checking = null;
let latestRequest = 0;
function clearRetry() {
  pendingRetry = null;
  $("retry").hidden = true;
}
async function doTranslate() {
  if (busy) return;
  if (waiting) return waiting.finish();
  if (!gba || !gba.hasRom()) return setStatus(t("needRom"), true);
  latestRequest++;
  clearRetry();
  const area = { preset: prefs.roiPreset, custom: prefs.roiCustom };
  if (prefs.waitText) {
    const task = waiting = LingoRoi.waitForText(frameCanvas, area);
    setStatus(t("settling"));
    publishState(true);
    await task.done;
    if (waiting !== task) return; // the player changed game or loaded a different state
    waiting = null;
  }
  const shot = LingoRoi.capture(frameCanvas, area);
  const last = conversation.pages.at(-1);
  // A blinking arrow can change PNG bytes on an otherwise identical repeat.
  const frame = prefs.context ? new Uint32Array(frameCanvas.getContext("2d").getImageData(0, 0, 240, 160).data.buffer) : null;
  const repeat = last && conversation.frame && !LingoRoi.textChanged(conversation.frame, frame, 240);
  const snapshot = repeat ? conversation.snapshots.get(last) : conversation.snapshot();
  return runCapture({ ...shot, src: prefs.src, dst: targetLanguage(), learn: prefs.learn || prefs.originalFirst,
    thumb: captureThumbnail(), romId, audioVoice: serverCfg?.ttsVoice || "", contextVersion }, { snapshot, frame });
}
function checkEntry(entry) {
  const shot = captures.get(entry);
  if (shot) return runCapture(shot, { check: true, previous: entry, snapshot: conversation.snapshots.get(entry) });
}
function offerRetry(shot, options, reason) {
  // A background check owns its retry even if a newer capture is still
  // settling or returns empty. Keep the original frame and check options.
  if (!options.check && pendingRetry?.options.check) return;
  const message = options.check ? t("checkFailed", { reason }) : reason;
  pendingRetry = { shot, options, message, id: uid() };
  $("retry").hidden = false;
  $("tryagain").disabled = !!(busy || waiting);
  $("trystrong").hidden = !!options.check;
  setStatus(message, true);
}
function retryCapture(stronger = false) {
  if (!pendingRetry) return;
  const { shot, options } = pendingRetry;
  return runCapture(shot, stronger ? { ...options, check: true } : options);
}
$("tryagain").addEventListener("click", () => retryCapture(false));
$("trystrong").addEventListener("click", () => retryCapture(true));

async function runCapture(shot, options) {
  const { previous, check = false, snapshot } = options;
  if (busy || waiting || (check && checking)) return;
  const request = ++latestRequest;
  const started = session;
  const context = snapshot?.lines || [];
  if (previous) checking = previous;
  else busy = true;
  if (check || !pendingRetry?.options.check) clearRetry();
  $("translate").disabled = busy;
  const button = $("out").querySelector(".recheck");
  if (button) button.disabled = true;
  if (!pendingRetry?.options.check) setStatus(t(check ? "checking" : "translating"));
  try {
    const result = await LingoRoi.translateCapture(shot, (image, focus) => {
      if (started !== session) throw new Error("Session changed");
      return translateImage(image, shot.src, shot.dst, { check, focus, learn: shot.learn, context });
    });
    if (started !== session) return;
    const { data } = result;
    if (previous && !entries.includes(previous)) {
      if (request === latestRequest) setStatus("");
      return;
    }
    if (!data.original && !data.translation) {
      if (check || request === latestRequest) offerRetry(result.shot, options, t("noText"));
      return;
    }
    const entry = addEntry(data, result.shot, options);
    if (request !== latestRequest) return;
    if (!previous && !prefs.originalFirst) speakEntry(entry);
    if (pendingRetry?.options.check) setStatus(pendingRetry.message, true);
    else setStatus("");
  } catch (e) {
    if (started !== session) return;
    if (previous && !entries.includes(previous)) {
      if (request === latestRequest) setStatus("");
      return;
    }
    if (check) {
      const reason = e.code === "model_missing" ? t("missingCheck", { model: e.model }) : e.message;
      offerRetry(shot, options, reason);
    }
    if (request !== latestRequest) return;
    if (!check) setStatus(pendingRetry?.options.check ? e.message + " " + pendingRetry.message : e.message, true);
    if (["server_down", "ollama_down", "model_missing"].includes(e.code)) showHelp(e.code, e.model);
    if (["gemini_key_missing", "gemini_bad_key"].includes(e.code)) showHelp("gemini");
    showBilling(e);
  } finally {
    // A canceled response must not re-enable controls owned by the new game.
    if (started === session) {
      if (previous) checking = null;
      else busy = false;
      $("translate").disabled = busy;
      $("tryagain").disabled = !!(busy || waiting);
      const current = $("out").querySelector(".recheck");
      if (current) current.disabled = busy || !!checking;
      publishState();
    }
  }
}

// ---------- Ayuda cuando el servidor / Ollama / el modelo no responden ----------
const DEFAULT_MODEL = "gemma4:e4b";
function helpStep(text, { cmd, link, note } = {}) {
  const li = el("li", "", text);
  if (link) { const a = el("a", "link", link.label); a.href = link.href; a.target = "_blank"; a.rel = "noopener"; li.append(document.createElement("br"), a); }
  if (cmd) {
    const row = el("div", "cmd");
    const code = el("code", "", cmd);
    const b = el("button", "copy", t("copy"));
    b.addEventListener("click", async () => {
      if (await Lingo.copyText(cmd)) { b.textContent = t("copied"); setTimeout(() => (b.textContent = t("copy")), 1500); }
    });
    row.append(code, b);
    li.append(row);
  }
  if (note) li.append(el("small", "", note));
  return li;
}
function showBilling(error) {
  if (error.code === "gemini_billing") showHelp(error.code, null, Lingo.billingUrl(error));
}
function showHelp(kind, model, billingUrl) {
  $("helpretry").hidden = kind === "gemini_billing";
  model = model || DEFAULT_MODEL;
  const steps = $("helpsteps");
  steps.replaceChildren();
  const pull = { cmd: "ollama pull " + model };
  if (kind === "gemini") {
    $("helptitle").textContent = t("helpGeminiTitle");
    steps.append(
      helpStep(t("stepGeminiKey"), { link: { href: "https://aistudio.google.com/apikey", label: t("stepGeminiKeyBtn") } }),
      helpStep(t("stepGeminiPaste"), { cmd: "GEMINI_API_KEY=your_key PROVIDER=gemini node server.js" }),
      helpStep(t("stepGeminiOllama")),
    );
  } else if (kind === "gemini_billing") {
    $("helptitle").textContent = t("helpBillingTitle");
    steps.append(
      helpStep(t("stepBillingOpen"), { link: billingUrl && { href: billingUrl, label: t("stepBillingBtn") } }),
      helpStep(t("stepGeminiOllama")),
    );
  } else if (kind === "server_down") {
    $("helptitle").textContent = t("helpServerTitle");
    steps.append(
      helpStep(t("stepInstall"), { link: { href: "https://ollama.com/download", label: t("stepInstallBtn") } }),
      helpStep(t("stepPull"), pull),
      helpStep(t("stepServe"), { cmd: (API && new URL(API).origin !== location.origin ? "ALLOWED_ORIGINS=" + location.origin + " " : "") + "node server.js", note: t("stepServeNote") }),
    );
  } else if (kind === "ollama_down") {
    $("helptitle").textContent = t("helpOllamaTitle");
    steps.append(
      helpStep(t("stepStartOllama"), { cmd: "ollama serve" }),
      helpStep(t("stepPull"), pull),
    );
  } else {
    $("helptitle").textContent = pendingRetry?.options.check ? t("missingCheck", { model }) : t("helpModelTitle");
    steps.append(helpStep(t("stepPull"), pull));
  }
  gpad.releaseAll();
  padNav.clear();
  $("help").hidden = false;
  ($("helpretry").hidden ? $("helpclose") : $("helpretry")).focus();
}
const closeHelp = () => { $("help").hidden = true; };
$("helpclose").addEventListener("click", closeHelp);
$("helpretry").addEventListener("click", () => { closeHelp(); if (pendingRetry) retryCapture(); else doTranslate(); });
$("help").addEventListener("click", (e) => { if (e.target === $("help")) closeHelp(); });

// Voz automática: lee el texto ORIGINAL del juego con la voz del idioma de entrada (no el de la traducción):
// sirve para oír cómo suena lo que estás aprendiendo. Con "De: Auto" se usa el idioma que detectó el modelo.
function speakEntry(e, force = false) {
  if (!e || (!force && !prefs.voice)) return;
  const d = e.data;
  const regions = Lingo.displayRegions(d);
  const text = regions.filter((r) => r.kind !== "speaker").map((r) => r.original).filter(Boolean).join(". ");
  if (!text) return;
  speaker.say(text, e.src === "auto" ? d.detectedLanguage : e.src, undefined, { automatic: !force });
}
function replayVoice() {
  speakEntry(entries[cur], true);
}

$("translate").addEventListener("click", doTranslate);
window.addEventListener("keydown", (e) => {
  const typing = /SELECT|INPUT|TEXTAREA/.test(e.target.tagName);
  if ($("ask").open) return;
  if (!$("help").hidden) { if (e.key === "Escape") closeHelp(); return; } // con el modal abierto no se juega ni se traduce
  if (e.code === "Space" && !typing && !menuOpen) {
    e.preventDefault();
    if (!e.repeat) doTranslate();
  } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
    e.preventDefault(); // evita el "Guardar página" del navegador
    saveManual();
  } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyL") {
    e.preventDefault(); // evita que el navegador salte a la barra de direcciones
    loadManual();
  }
});

// ---------- Ayudas de lectura (pinyin/zhuyin + colores de tono, furigana/romaji) ----------
const aids = () => ({ zh: prefs.zh, ja: prefs.ja, tones: prefs.tones });
// "Show: Translation" hides the readings of the line. A saved word still gets its reading.
const shownAids = () => (showMode() === "translation" ? { zh: "off", ja: "off" } : aids());

// ---------- Mando (AYN Thor, Xbox, 8BitDo...) ----------
// gamepad.js lee la API Gamepad (mapeo estándar W3C) y avisa de cada cambio; aquí se pulsan/sueltan los bits
// del registro de teclas del emulador, igual que hace el teclado, así que mando, teclado y táctil conviven.
let gpStatus = { connected: false, name: "" };
// While a menu, a question or the words are open, the D-pad moves between controls: A presses one, B goes back.
let padWords = false;
const padRoots = () => $("ask").open ? [$("ask")] : !$("help").hidden ? [$("help")] : menuOpen ? [$("menu")]
  : !hasGame() ? [$("empty")] : [$("gamenotice"), document.querySelector("aside")];
const padNav = Lingo.padFocus(padRoots);
let padKeys = 0;
let padSent = null; // the last button for the second screen
const wordsOnPanel = () => panelCount > 0 && !visiblePref("side");
function enterWords() {
  if (!panelCount && !visiblePref("side")) return;
  gpad.releaseAll();
  padWords = true;
  syncRun(); // the game waits
  setStatus(t("gpWords"));
  if (wordsOnPanel()) sendPad(""); else padNav.start("#out .w");
}
function leaveWords() {
  if (!padWords) return;
  padWords = false;
  padNav.clear();
  sendPad("");
  window.scrollTo(0, 0);
  syncRun();
}
function sendPad(key) {
  padSent = padWords && wordsOnPanel() ? { n: tabId + ++padKeys, key } : null;
  publishState(true);
}
function padPress(name) {
  if (name === "B") {
    if ($("ask").open) $("ask").close();
    else if (!$("help").hidden) closeHelp();
    else if (menuOpen && !$("menumore").hidden) { menuPage(false); padNav.start("#morebtn"); }
    else if (menuOpen) closeMenu();
    else leaveWords();
  } else if (/^(A|UP|DOWN|LEFT|RIGHT)$/.test(name)) {
    if (padWords && wordsOnPanel() && !$("ask").open && $("help").hidden) return sendPad(name);
    const page = $("menumore").hidden;
    padNav.key(name);
    if (menuOpen && page !== $("menumore").hidden) padNav.start("#menumore .row");
  }
}
function gpKey(name, down) {
  if (!gba || !(name in KEYBIT)) return;
  if (down && (menuOpen || padWords || !hasGame() || $("ask").open || !$("help").hidden)) return padPress(name);
  gba.keypad.setSourceBit("gamepad", KEYBIT[name], down);
}
const gpad = new LingoGamepad.GamepadManager({
  layout: prefs.gpLayout,
  hotkeys: LingoGamepad.studyHotkeys(prefs.hkTranslate, prefs.hkReplay),
  onKey: gpKey,
  onHotkey: (action) => {
    if (!$("help").hidden || $("ask").open || !hasGame()) return;
    if (action === "menu") {
      if (menuOpen) return closeMenu();
      openMenu();
      return padNav.start("#showmode .on");
    }
    if (menuOpen) return;
    unlockAudio();
    if (action === "translate") doTranslate();
    else if (action === "replay") replayVoice();
    else if (action === "reveal") {
      if (padWords) leaveWords();
      else if (entries[cur] && stageFor(entries[cur]) < 2) reveal(entries[cur], stageFor(entries[cur]));
      else enterWords();
    }
  },
  onStatus: (s) => {
    gpStatus = s;
    applyPrefs();
    renderGamepad();
    if (!s.connected) setStatus(t("gpDisconnected"));
  },
});
function renderGamepad() {
  $("gpinfo").textContent = gpStatus.name;
  const keys = LingoGamepad.studyHotkeys(prefs.hkTranslate, prefs.hkReplay);
  $("gphint").textContent = gpStatus.connected ? t("gpKeys", { menu: keys.menu, words: keys.reveal }) : t("gpHint");
}
function fillHotkeySelects() {
  document.querySelectorAll("[data-pref-select]").forEach((s) => {
    s.replaceChildren(...LingoGamepad.HOTKEYS.map((h) => { const o = el("option", null, h === "none" ? t("hkNone") : h); o.value = h; return o; }));
    s.value = prefs[s.dataset.prefSelect];
  });
}
window.addEventListener("blur", () => gpad.releaseAll());

// ---------- Configuración del servidor: motor, clave/modelo de Gemini y voz ----------
// La clave se envía al servidor, que la guarda en memoria y nunca la devuelve. "Recordar en este dispositivo" la
// guarda también en este navegador para reenviarla si el servidor se reinicia.
let serverCfg = null;
async function loadConfig() {
  try {
    const r = await fetch(API + "/api/config");
    if (!r.ok) throw new Error(r.status);
    serverCfg = await r.json();
    const remembered = Lingo.rememberedKey(); // only for the server it was typed for
    if (remembered && !serverCfg.hasGeminiKey) serverCfg = await Lingo.postJSON("/api/config", { geminiApiKey: remembered });
  } catch { serverCfg = null; }
  renderConfig();
  publishState();
  LingoDictionary.sources();
}
async function saveConfig(patch) {
  try {
    serverCfg = await Lingo.postJSON("/api/config", patch);
    renderConfig();
    publishState();
    return true;
  } catch (e) {
    setStatus(t("configFail", { err: e.message }), true);
    return false;
  }
}
function renderConfig() {
  const c = serverCfg;
  const sect = $("sect-ai");
  sect.classList.toggle("offline", !c);
  $("gkeyremember").checked = !!Lingo.rememberedKey();
  if (!c) { $("aiinfo").textContent = t("serverOffline"); $("keyinfo").textContent = ""; return; }
  $("aiinfo").textContent = c.provider === "gemini" ? "Gemini · " + c.geminiModel : "Ollama · " + c.ollamaModel;
  document.querySelectorAll("#provseg button").forEach((b) => b.classList.toggle("on", b.dataset.prov === c.provider));
  $("keyinfo").textContent = c.keySource === "env" ? t("keyEnv") : c.keySource === "ui" ? t("keyUi") : t("keyNone");
  $("checkmodel").value = c[c.provider + "CheckModel"];
  const sel = $("gmodel");
  const custom = !c.geminiModels.includes(c.geminiModel);
  sel.replaceChildren(...c.geminiModels.map((m) => { const o = el("option", null, m); o.value = m; return o; }), Object.assign(el("option", null, t("custom")), { value: "custom" }));
  sel.value = custom ? "custom" : c.geminiModel;
  $("gmodelcustom").hidden = !custom;
  if (custom) $("gmodelcustom").value = c.geminiModel;
  const ts = $("gttsmodel");
  const ttsModels = c.ttsModels && c.ttsModels.length ? [...c.ttsModels] : [c.ttsModel];
  if (c.ttsModel && !ttsModels.includes(c.ttsModel)) ttsModels.push(c.ttsModel);
  ts.replaceChildren(...ttsModels.map((m) => { const o = el("option", null, m); o.value = m; return o; }));
  ts.value = c.ttsModel;
  const vs = $("gvoice");
  vs.replaceChildren(...c.ttsVoices.map((v) => { const o = el("option", null, v); o.value = v; return o; }));
  vs.value = c.ttsVoice;
}
document.querySelectorAll("#provseg button").forEach((b) => b.addEventListener("click", () => saveConfig({ provider: b.dataset.prov })));
$("gkeyform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const k = $("gkey").value.trim();
  if (!k) return;
  const remember = $("gkeyremember").checked;
  if (await saveConfig({ geminiApiKey: k })) {
    const kept = Lingo.rememberKey(remember ? k : "");
    $("gkeyremember").checked = remember && kept;
    $("gkey").value = "";
    if (kept) setStatus(t("keySaved")); else setStatus(t("storageFull"), true);
  }
});
$("gkeyclear").addEventListener("click", async () => {
  Lingo.rememberKey("");
  if (await saveConfig({ geminiApiKey: "" })) setStatus(t("keyForgot"));
});
$("gkeyremember").addEventListener("change", (e) => { if (!e.target.checked) Lingo.rememberKey(""); });
$("gmodel").addEventListener("change", (e) => {
  if (e.target.value === "custom") { $("gmodelcustom").hidden = false; $("gmodelcustom").focus(); return; }
  saveConfig({ geminiModel: e.target.value });
});
$("checkmodel").addEventListener("change", async (e) => {
  if (serverCfg && !await saveConfig({ [serverCfg.provider + "CheckModel"]: e.target.value.trim() })) renderConfig();
});
$("gmodelcustom").addEventListener("change", (e) => { const v = e.target.value.trim(); if (v) saveConfig({ geminiModel: v }); });
$("gttsmodel").addEventListener("change", (e) => saveConfig({ ttsModel: e.target.value }));
$("gvoice").addEventListener("change", (e) => saveConfig({ ttsVoice: e.target.value }));
$("voicetest").addEventListener("click", () => say(t("voiceSample"), prefs.ui === "es" ? "Spanish" : "English"));

// ---------- Segunda pantalla (/panel): AYN Thor (pantalla inferior), móvil o tablet ----------
// Esta pestaña crea una sesión con un código corto, escucha órdenes del panel por SSE (Traducir, Guardar palabra...)
// y publica su estado (traducciones, vocabulario, estado) cada vez que cambia.
let pairCode = "";
try { pairCode = localStorage.getItem("gbat-pair") || ""; } catch {}
let panelCount = 0;
let serverUp = false;
let events = null;
let lanUrl = "";
let pubTimer = 0;
let pairRetryTimer = 0;
let pairing = null;
let sentVocab = null; // the words the server has
function cancelPairRetry() {
  if (pairRetryTimer) { clearTimeout(pairRetryTimer); pairRetryTimer = 0; }
}
function startPairing(fresh = false) {
  cancelPairRetry();
  if (stopped) return;
  if (pairing) return pairing;
  pairing = (async () => {
    try {
      const j = await Lingo.postJSON("/api/session", { code: fresh ? "" : pairCode });
      pairCode = j.code;
      try { localStorage.setItem("gbat-pair", pairCode); } catch {}
      serverUp = true;
      sentVocab = null;
      connectEvents();
      publishState(true);
    } catch {
      serverUp = false;
      cancelPairRetry();
      pairRetryTimer = setTimeout(() => { pairRetryTimer = 0; startPairing(); }, 5000); // el servidor puede arrancar después que la página
    }
    renderScreenInfo();
    pairing = null;
  })();
  return pairing;
}
function connectEvents() {
  if (stopped) return;
  if (events) events.close();
  const es = (events = new EventSource(API + "/api/session/" + encodeURIComponent(pairCode) + "/events?role=main&client=" + tabId));
  es.addEventListener("open", () => { serverUp = true; sentVocab = null; cancelPairRetry(); renderScreenInfo(); publishState(true); });
  es.addEventListener("presence", (ev) => { const before = panelCount; try { panelCount = JSON.parse(ev.data).panel || 0; } catch {} if (!before !== !panelCount) leaveWords(); applyPrefs(); renderScreenInfo(); });
  es.addEventListener("command", (ev) => { try { onCommand(JSON.parse(ev.data)); } catch (e) { console.error(e); } });
  es.addEventListener("error", () => {
    panelCount = 0;
    leaveWords();
    applyPrefs();
    serverUp = es.readyState === EventSource.OPEN;
    renderScreenInfo();
    // CLOSED = el servidor respondió con error (p. ej. se reinició y ya no conoce el código): se vuelve a crear
    if (es.readyState === EventSource.CLOSED && events === es) {
      cancelPairRetry();
      pairRetryTimer = setTimeout(() => { pairRetryTimer = 0; startPairing(); }, 2000);
    }
  });
}
function resyncMain() {
  cancelPairRetry();
  if (!pairCode) return startPairing();
  if (!events || events.readyState === EventSource.CLOSED) return startPairing();
  publishState(true);
}
window.addEventListener("online", resyncMain);
function onCommand(cmd) {
  const d = cmd.data || {};
  if (cmd.action === "translate") doTranslate();
  else if (cmd.action === "replay") replayVoice();
  else if (cmd.action === "reveal") reveal(entries.find((e) => e.at === d.entryAt), d.stage, d.next);
  else if (cmd.action === "undo") undo();
  else if (cmd.action === "show") setShow(d.mode);
  else if (cmd.action === "check" && d.entryAt) checkEntry(entries.find((e) => e.at === d.entryAt));
  else if (["retry", "check"].includes(cmd.action) && pendingRetry && d.retryId === pendingRetry.id) retryCapture(cmd.action === "check");
  else if (cmd.action === "saveWord" && d.term && !isSaved(d)) {
    const match = entries.find((x) => x.at === d.entryAt);
    toggleVocab({ ...d, screenshot: match?.thumb || "", audioText: d.example || d.term, audioVoice: match?.audioVoice || "" });
    renderEntry();
  } else if (cmd.action === "correctWord" && d.term) {
    correctSaved(d);
  } else if (cmd.action === "removeWord" && d.term && isSaved(d)) {
    toggleVocab(d);
    renderEntry();
  }
}
function publishState(now = false) {
  if (stopped || !pairCode || !serverUp) return;
  clearTimeout(pubTimer);
  pubTimer = setTimeout(() => {
    const start = Math.max(0, entries.length - 20);
    // Only the words that changed. The server asks for the full list when it needs it.
    const words = { ver: vocabVer, list: vocab };
    const delta = sentVocab && sentVocab.ver !== words.ver && LingoAnki.vocabDelta(sentVocab.list, words.list);
    const state = {
      entries: entries.slice(start).map((entry) => {
        const { thumb, ...rest } = entry;
        return { ...rest, canCheck: captures.has(entry), stage: stageFor(entry) };
      }), cur: cur - start, total: entries.length,
      show: showMode(), pad: padSent, status: lastStatus, retryId: pendingRetry?.id, retryCheck: !!pendingRetry?.options.check,
      busy, waiting: !!waiting, checking: !!checking, vocabVer: words.ver,
      ...(sentVocab?.ver === words.ver ? {} : delta ? { vocabDelta: { base: sentVocab.ver, ...delta } } : { vocab: words.list }),
      src: prefs.src, dst: targetLanguage(), ui: prefs.ui, tts: prefs.tts,
      serverTts: !!(serverCfg && serverCfg.tts), ttsVoice: (serverCfg && serverCfg.ttsVoice) || "",
      rom: romName, hasRom: !!romBuffer, gamepad: gpStatus,
    };
    if (stopped) return;
    Lingo.postJSON("/api/publish", { code: pairCode, client: tabId, state }).then((r) => {
      if (r.needVocab) { sentVocab = null; publishState(true); }
      else sentVocab = words;
    }, (e) => {
      if (e.status === 404) { sentVocab = null; startPairing(); }
    });
  }, now ? 0 : 150);
}
async function loadNetworkInfo() {
  try {
    const r = await fetch(API + "/api/network-info");
    const j = await r.json();
    lanUrl = j.url || "";
  } catch { lanUrl = ""; }
  renderScreenInfo();
}
// The address of this page also works on the other screen, unless it means this computer only.
function panelLink() {
  let base = API || location.origin;
  if (Lingo.isLocalHost(new URL(base).hostname)) base = lanUrl || base;
  return base.replace(/\/+$/, "") + "/panel" + (pairCode ? "?code=" + pairCode : "");
}
function renderScreenInfo() {
  $("paircode").textContent = pairCode || "····";
  $("panelurl").textContent = serverUp ? panelLink() : t("serverOffline");
  $("panelopen").href = "panel.html" + (pairCode ? "?code=" + pairCode : "") + (API ? (pairCode ? "&" : "?") + "api=" + encodeURIComponent(API) : "");
  $("scrinfo").textContent = !serverUp ? t("serverOffline") : panelCount ? t("panelOn") : "";
}
$("newcode").addEventListener("click", () => startPairing(true));
$("panelcopy").addEventListener("click", async (e) => {
  if (await Lingo.copyText(panelLink())) { e.target.textContent = t("copied"); setTimeout(() => (e.target.textContent = t("copy")), 1500); }
});
$("lanhint").hidden = !Lingo.isInsecureLan();

// ---------- Tutor: preguntas rápidas sobre el diálogo actual (POST /api/ask) ----------
function askContext() {
  const e = entries[cur];
  if (!e) return {};
  const source = e.src === "auto" ? e.data.detectedLanguage : e.src;
  return { original: e.data.original, translation: e.data.translation, sourceLanguage: source, targetLanguage: e.dst };
}
function mountAsk() {
  $("askwrap").replaceChildren(Lingo.askBox({
    getContext: askContext, onError: showBilling,
    inputId: "askinput",
    labels: { placeholder: t("askPlaceholder"), ask: t("ask"), thinking: t("thinking"), offline: t("noServer", { url: API || location.origin }) },
  }));
}

applyI18n();
fillLanguages();
renderEntry();
renderVocab();
applyPrefs();
startEmulator();
applyPrefs(); // otra vez: ahora gba existe y puede recibir volumen y velocidad
fillHotkeySelects();
renderGamepad();
renderScreenInfo();
renderRoi();
mountAsk();
gpad.start();
const ready = (async () => {
  try {
    await store.open();
    const other = await tabs.other();
    if (other) await askOtherTab();
    await tabs.take(store, other);
  } catch (e) { return notStored(e); } // the game can run, and each save says that it is not kept
  try {
    await LingoStore.copyOldData(store, localStorage, indexedDB);
  } catch (e) {
    copyFailed = true;
    store.db = null; // nothing may be written before the old data
    return notStored(e, t("copyFail"));
  }
  const server = await LingoBackup.applySettings(store, localStorage); // of an import that did not finish
  if (server) {
    if (Object.keys(server).length) await Lingo.postJSON("/api/config", server).catch(() => {});
    return location.reload();
  }
  await loadLists();
  renderEntry();
  renderVocab();
})();
loadConfig();
loadNetworkInfo();
ready.then(() => startPairing());
