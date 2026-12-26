// Flujo (igual que el de Emulingo):
//   1) pulsar Traducir / Espacio
//   2) copiar el canvas de 240x160 a uno de 720x480 SIN suavizado y exportarlo a PNG base64
//   3) POST /api/translate { imageBase64, requestId, sourceLanguage, targetLanguage }
//   4) el servidor devuelve { original, translation, detectedLanguage, confidence, regions[] }
//   5) mostrar cada región (speaker / dialogue / choice) en el panel

const $ = (id) => document.getElementById(id);
const canvas = $("screen");

// ---------- Idioma de la interfaz (inglés por defecto) ----------
// {nombre} se sustituye por los parámetros de t(). Para añadir un idioma basta otra entrada aquí.
const I18N = {
  en: {
    originalFirst: "Original first", showReading: "Show readings", showMeaning: "Show meaning", pageOnly: "This page only",
    waitText: "Wait for complete text", context: "Conversation context", settling: "Waiting for text… Press Translate again to capture now.",
    studyHint: "Context sends up to three prior lines to your translation provider and enables sentence joining. Original first reveals readings, then meaning, by tap or an unused stick click (R3 or L3).",
    hold2x: "hold = 2× speed", empty1: "Load a .gba ROM to start", empty2: "(click here)", hide: "Hide",
    saveTitle: "Save game state", loadTitle: "Load saved state", save: "Save", load: "Load",
    translate: "Translate", space: "Space", sound: "Sound", menu: "Menu", resume: "Resume",
    playing: "Playing", paused: "Paused", learn: "Learning mode", gloss: "Glosses", voice: "Auto voice",
    automatic: "Automatic", keys: "Keys", touchPad: "Touch controls", fullscreen: "Fullscreen", on: "On", off: "Off", speed: "Game speed", textSize: "Text size",
    normal: "Normal", theme: "Theme", auto: "Auto", light: "Light", dark: "Dark", panel: "Panel",
    beside: "Beside", below: "Below", uiLang: "Interface language", game: "Game", saveState: "Save state",
    loadState: "Load state", startOver: "Start over", files: "Files", loadRom: "Load ROM", loadSav: "Load .sav",
    downloadSav: "Download .sav", from: "From", to: "To", oldest: "Oldest", newest: "Newest", deleteAll: "🗑 Delete all", deleteAllTip: "Delete all saved dialogs", confirmDeleteAll: "Delete all {n} saved dialogs? This can't be undone.",
    helpServerTitle: "Can't reach the translation server", helpOllamaTitle: "Ollama isn't running", helpModelTitle: "Model not installed",
    helpServerIntro: "OpenEmuLingo translates with an AI model that runs on your computer, and the app can't reach it. Follow these steps:",
    helpOllamaIntro: "The translation server is running, but it can't connect to Ollama.",
    missingCheck: "The stronger Ollama model {model} is not installed. Install it below or choose another check model in Menu → AI & voice.",
    helpModelIntro: "Ollama is running, but the model OpenEmuLingo uses isn't installed yet.",
    stepInstall: "Install Ollama (skip this if you already have it).", stepInstallBtn: "Download Ollama",
    stepPull: "Download the model (only needed once; it takes a few GB).", stepServe: "Start the translation server from the project folder:",
    stepServeNote: "Keep it running while you play. It listens at {url}.", stepStartOllama: "Start Ollama: open the Ollama app, or run:",
    stepStartNote: "If it says the port is in use, Ollama is already running.", stepRetry: "Come back here and press Try again.",
    copy: "Copy", copied: "Copied", tryAgain: "Try again",
    vocabTitle: "Saved vocabulary", exportAnki: "Export for Anki", sourceCode: "Source code on GitHub", clear: "Clear", ready: "Ready",
    "lang.auto": "Auto", "lang.Japanese": "Japanese", "lang.English": "English", "lang.Spanish": "Spanish",
    "lang.French": "French", "lang.German": "German", "lang.Italian": "Italian", "lang.Portuguese": "Portuguese",
    "lang.Korean": "Korean", "lang.Chinese": "Chinese",
    badRom: "Invalid ROM", playingRom: "Playing · {name}",
    needRomThenSave: "Load the ROM first, then the save", noSramYet: "This game has no save yet",
    savLoaded: "Save loaded · {name}", needRom: "Load a ROM first", stateSaved: "State saved · {time}",
    stateSaveFail: "Could not save the state: {err}", noState: "No saved state for this game yet",
    stateLoadFail: "The saved state could not be loaded", stateLoaded: "State loaded · saved at {time}",
    restarted: "Game restarted from scratch · {name}", noStates: "(no states)",
    tooFast: "You're going too fast: wait a few seconds.", transFail: "Translation failed ({status}). {err}",
    noServer: "Can't reach the translation server at {url}. Run \"node server.js\" and make sure Ollama is running.",
    badResp: "Unreadable server response.", noText: "No readable text found on screen.",
    checkModel: "Stronger model for Check again", checkAgain: "Check again (slower)", checking: "Checking with the stronger model… This takes longer.",
    checkFailed: "Check failed. {reason}", tryAgain: "Try again", tryStrong: "Check with the stronger model (slower)",
    translating: "Translating…", done: "Done · {lang}",
    vocabEmpty: "Tap “+” on a key word to save it here.", noWordsSaved: "You haven't saved any words yet",
    confirmClear: "Delete all saved vocabulary?", remove: "Remove", listen: "Listen", close: "Close",
    lookingUp: "Looking it up…", also: "Also: ", examples: "Examples", clickListen: "Click to listen",
    saveVocab: "+ Save to vocabulary", saved: "✓ Saved", wordFail: "Could not get the information ({status})",
    wordTip: "Tap for meaning and examples", delTitle: "Delete this translation",
    "lang.Chinese (Simplified)": "Chinese (Simplified)", "lang.Chinese (Traditional)": "Chinese (Traditional)",
    sidePanel: "Side panel", show: "Show", secondScreen: "Second screen",
    secondScreenHint: "Open this address on the AYN Thor bottom screen, or on a phone/tablet on the same Wi-Fi, to follow translations there:",
    pairCode: "Pairing code", newCode: "New code", openPanelHere: "Open the panel in a new tab", panelNone: "no panel", panelCount: "{n} connected", serverOffline: "server offline",
    gamepad: "Gamepad", gpLayout: "Button layout", hkTranslate: "Translate button", hkReplay: "Replay voice button", hkNone: "None",
    gpHint: "Press any button so the browser detects the gamepad. AYN Thor: Nintendo layout (A right, B bottom). The left stick also works as the D-pad.",
    gpNone: "not detected", gpConnected: "Gamepad connected · {name}", gpDisconnected: "Gamepad disconnected",
    aiVoice: "AI & voice", engine: "Translation engine", geminiKey: "Gemini API key", saveKey: "Save", forgetKey: "Forget", rememberKey: "Remember on this device",
    keyEnv: "(from GEMINI_API_KEY)", keyUi: "(set)", keyNone: "(not set)", keySaved: "Gemini key saved", keyForgot: "Gemini key removed",
    geminiModel: "Gemini model", geminiTtsModel: "Gemini TTS model", custom: "Custom…", voiceEngine: "Voice", browserVoice: "Browser", geminiVoice: "Gemini voice",
    aiHint: "The key stays in the server's memory and is never shown again. Get one at aistudio.google.com. Ollama keeps working as before.",
    configFail: "Could not save the setting: {err}", voiceSample: "Hello! This is how I will read the game text.",
    readingAids: "Reading aids", chineseAid: "Chinese", toneColors: "Tone colors", japaneseAid: "Japanese",
    askTutor: "Ask the tutor", askPlaceholder: "Ask about this dialogue (grammar, a word…)", ask: "Ask", thinking: "Thinking…",
    replay: "Replay voice", remoteTranslate: "Translate requested from the second screen",
    helpGeminiTitle: "Gemini API key needed", helpGeminiIntro: "The Gemini API is selected, but there is no valid key.",
    stepGeminiKey: "Get a free key in Google AI Studio.", stepGeminiKeyBtn: "Open AI Studio",
    stepGeminiPaste: "Paste it in Menu → AI & voice, or start the server with:", stepGeminiOllama: "Or switch the engine back to Ollama in Menu → AI & voice.",
    helpBillingTitle: "Gemini credit is used up", helpBillingIntro: "Your Google AI Studio Gemini prepayment credit is depleted (HTTP 402).",
    stepBillingOpen: "Add credit or check project billing in Google AI Studio.", stepBillingBtn: "Open AI Studio billing",
    lanHttpsHint: "Plain HTTP on LAN: enable HTTPS (Tailscale Serve or mkcert) or Chrome's #unsafely-treat-insecure-origin-as-secure flag for full Gamepad API, Wake Lock, and PWA install on AYN Thor. Storage (localStorage/IndexedDB) is per-origin when switching http:// to https://.",
    roiTitle: "Textbox crop (ROI)", roiPreset: "Capture area", roiFull: "Full Screen", roiBottom: "Bottom Dialog", roiTop: "Top Dialog", roiCustom: "Custom", roiReset: "Reset",
    roiHint: "Full Screen is the default. Top and Bottom focus on dialogue but keep menus in view. Only Custom crops the image. An empty crop retries once in full.",
    focusHint: "Tap top screen for controls",
    exportAnkiZip: "Export Anki (.zip)", exportAnkiTsv: "Export TSV", sendAnkiConnect: "AnkiConnect",
    ankiConnectSettings: "AnkiConnect settings (optional)", acUrl: "URL", acDeck: "Deck", acModel: "Note type",
    acHint: "On-demand only (never called automatically). Requires Anki desktop with AnkiConnect and this origin in webCorsOriginList, or use Export Anki (.zip).",
    acSending: "Sending to AnkiConnect…", acDone: "AnkiConnect: {added} added, {dup} duplicates.", acPartial: "AnkiConnect: {added} added, {dup} duplicates, {failed} failed ({err}).", acErr: "AnkiConnect failed: {err}",
    zipExported: "Exported {n} card(s) ({m} media file(s)) to openemulingo-anki.zip",
    vocabThumbsDropped: "Storage tight: dropped {n} older screenshot(s) to keep all vocabulary saved.",
    vocabPersistFail: "Browser storage full: vocabulary changes could not be saved.",
    backupTitle: "Backup & restore", backupMode: "Import mode", backupMerge: "Merge", backupReplace: "Replace",
    backupActions: "Full bundle (.json)", backupExport: "Export Backup", backupImport: "Import Backup",
    backupHint: "Migrates vocabulary, dialogue history, settings, and GBA saves/save states between origins (e.g. http:// to https://). API keys are never exported.",
    backupExported: "Exported backup: {v} vocab, {h} history, {s} save(s). API keys excluded.",
    backupImported: "Imported ({mode}): +{va} vocab ({vu} updated), +{h} history, {st} setting(s), {sv} save(s).",
    backupErr: "Backup import failed: {err}",
  },
  es: {
    originalFirst: "Original primero", showReading: "Ver lecturas", showMeaning: "Ver significado", pageOnly: "Solo esta página",
    waitText: "Esperar al texto completo", context: "Contexto de conversación", settling: "Esperando el texto… Pulsa Traducir otra vez para capturar ahora.",
    studyHint: "El contexto envía hasta tres líneas anteriores al proveedor y permite unir frases. En Original primero, toca o pulsa un stick libre (R3 o L3) para ver las lecturas y luego el significado.",
    hold2x: "mantener = velocidad 2×", empty1: "Carga una ROM .gba para empezar", empty2: "(clic aquí)", hide: "Ocultar",
    saveTitle: "Guardar estado de la partida", loadTitle: "Cargar el estado guardado", save: "Guardar", load: "Cargar",
    translate: "Traducir", space: "Espacio", sound: "Sonido", menu: "Menú", resume: "Reanudar",
    playing: "Jugando", paused: "Pausado", learn: "Modo aprendizaje", gloss: "Glosas", voice: "Voz auto",
    automatic: "Automático", keys: "Teclas", touchPad: "Controles táctiles", fullscreen: "Pantalla completa", on: "Activado", off: "Desactivado", speed: "Velocidad",
    textSize: "Tamaño de texto", normal: "Normal", theme: "Tema", auto: "Auto", light: "Claro", dark: "Oscuro",
    panel: "Panel", beside: "Al lado", below: "Debajo", uiLang: "Idioma de la interfaz", game: "Partida",
    saveState: "Guardar estado", loadState: "Cargar estado", startOver: "Empezar de cero", files: "Archivos",
    loadRom: "Cargar ROM", loadSav: "Cargar .sav", downloadSav: "Bajar .sav", from: "De", to: "A",
    helpServerTitle: "No se puede conectar con el servidor de traducción", helpOllamaTitle: "Ollama no está activo", helpModelTitle: "Modelo no instalado",
    helpServerIntro: "OpenEmuLingo traduce con un modelo de IA que corre en tu computadora y la app no puede conectarse. Sigue estos pasos:",
    helpOllamaIntro: "El servidor de traducción está activo, pero no puede conectarse a Ollama.",
    missingCheck: "El modelo avanzado de Ollama {model} no está instalado. Instálalo o elige otro modelo de revisión en Menú → IA y voz.",
    helpModelIntro: "Ollama está activo, pero el modelo que usa OpenEmuLingo todavía no está instalado.",
    stepInstall: "Instala Ollama (omítelo si ya lo tienes).", stepInstallBtn: "Descargar Ollama",
    stepPull: "Descarga el modelo (solo una vez; pesa unos GB).", stepServe: "Inicia el servidor de traducción desde la carpeta del proyecto:",
    stepServeNote: "Déjalo abierto mientras juegas. Escucha en {url}.", stepStartOllama: "Inicia Ollama: abre la app de Ollama o ejecuta:",
    stepStartNote: "Si dice que el puerto está en uso, Ollama ya está corriendo.", stepRetry: "Vuelve aquí y pulsa Reintentar.",
    copy: "Copiar", copied: "Copiado", tryAgain: "Reintentar",
    oldest: "Más antigua", newest: "Más reciente", deleteAll: "🗑 Borrar todo", deleteAllTip: "Borrar todos los diálogos guardados", confirmDeleteAll: "¿Borrar los {n} diálogos guardados? No se puede deshacer.", vocabTitle: "Vocabulario guardado",
    exportAnki: "Exportar para Anki", sourceCode: "Código fuente en GitHub", clear: "Vaciar", ready: "Listo",
    "lang.auto": "Auto", "lang.Japanese": "Japonés", "lang.English": "Inglés", "lang.Spanish": "Español",
    "lang.French": "Francés", "lang.German": "Alemán", "lang.Italian": "Italiano", "lang.Portuguese": "Portugués",
    "lang.Korean": "Coreano", "lang.Chinese": "Chino",
    badRom: "ROM inválida", playingRom: "Jugando · {name}",
    needRomThenSave: "Carga primero la ROM y luego el save", noSramYet: "Este juego aún no tiene save",
    savLoaded: "Save cargado · {name}", needRom: "Carga primero una ROM", stateSaved: "Estado guardado · {time}",
    stateSaveFail: "No se pudo guardar el estado: {err}", noState: "Todavía no hay un estado guardado para este juego",
    stateLoadFail: "El estado guardado no se pudo cargar", stateLoaded: "Estado cargado · guardado a las {time}",
    restarted: "Juego reiniciado desde cero · {name}", noStates: "(sin estados)",
    tooFast: "Vas muy rápido: espera unos segundos.", transFail: "Falló la traducción ({status}). {err}",
    noServer: "No se pudo conectar con el servidor de traducción en {url}. Ejecuta \"node server.js\" y verifica que Ollama esté activo.",
    badResp: "Respuesta ilegible del servidor.", noText: "No se encontró texto legible en la pantalla.",
    checkModel: "Modelo avanzado para revisar", checkAgain: "Revisar (más lento)", checking: "Revisando con el modelo avanzado… Esto tarda más.",
    checkFailed: "Falló la revisión. {reason}", tryAgain: "Reintentar", tryStrong: "Revisar con el modelo avanzado (más lento)",
    translating: "Traduciendo…", done: "Listo · {lang}",
    vocabEmpty: "Toca «+» en una palabra clave para guardarla aquí.", noWordsSaved: "Todavía no has guardado palabras",
    confirmClear: "¿Borrar todo el vocabulario guardado?", remove: "Quitar", listen: "Escuchar", close: "Cerrar",
    lookingUp: "Buscando información…", also: "También: ", examples: "Ejemplos", clickListen: "Clic para escuchar",
    saveVocab: "+ Guardar en vocabulario", saved: "✓ Guardada", wordFail: "No se pudo obtener la información ({status})",
    wordTip: "Toca para ver significado y ejemplos", delTitle: "Borrar esta traducción",
    "lang.Chinese (Simplified)": "Chino (simplificado)", "lang.Chinese (Traditional)": "Chino (tradicional)",
    sidePanel: "Panel lateral", show: "Mostrar", secondScreen: "Segunda pantalla",
    secondScreenHint: "Abre esta dirección en la pantalla inferior de la AYN Thor, o en un móvil/tablet en la misma Wi-Fi, para seguir las traducciones allí:",
    pairCode: "Código de emparejamiento", newCode: "Nuevo código", openPanelHere: "Abrir el panel en otra pestaña", panelNone: "sin panel", panelCount: "{n} conectado(s)", serverOffline: "servidor apagado",
    gamepad: "Mando", gpLayout: "Distribución de botones", hkTranslate: "Botón de traducir", hkReplay: "Botón de repetir voz", hkNone: "Ninguno",
    gpHint: "Pulsa cualquier botón para que el navegador detecte el mando. AYN Thor: distribución Nintendo (A derecha, B abajo). El stick izquierdo también funciona como cruceta.",
    gpNone: "no detectado", gpConnected: "Mando conectado · {name}", gpDisconnected: "Mando desconectado",
    aiVoice: "IA y voz", engine: "Motor de traducción", geminiKey: "Clave de la API de Gemini", saveKey: "Guardar", forgetKey: "Olvidar", rememberKey: "Recordar en este dispositivo",
    keyEnv: "(de GEMINI_API_KEY)", keyUi: "(configurada)", keyNone: "(sin clave)", keySaved: "Clave de Gemini guardada", keyForgot: "Clave de Gemini eliminada",
    geminiModel: "Modelo de Gemini", geminiTtsModel: "Modelo TTS de Gemini", custom: "Otro…", voiceEngine: "Voz", browserVoice: "Navegador", geminiVoice: "Voz de Gemini",
    aiHint: "La clave se guarda solo en la memoria del servidor y nunca se vuelve a mostrar. Consíguela en aistudio.google.com. Ollama sigue funcionando igual.",
    configFail: "No se pudo guardar el ajuste: {err}", voiceSample: "¡Hola! Así voy a leer el texto del juego.",
    readingAids: "Ayudas de lectura", chineseAid: "Chino", toneColors: "Colores de tono", japaneseAid: "Japonés",
    askTutor: "Preguntar al tutor", askPlaceholder: "Pregunta sobre este diálogo (gramática, una palabra…)", ask: "Preguntar", thinking: "Pensando…",
    replay: "Repetir voz", remoteTranslate: "Traducción pedida desde la segunda pantalla",
    helpGeminiTitle: "Falta la clave de la API de Gemini", helpGeminiIntro: "Está elegida la API de Gemini, pero no hay una clave válida.",
    stepGeminiKey: "Consigue una clave gratis en Google AI Studio.", stepGeminiKeyBtn: "Abrir AI Studio",
    stepGeminiPaste: "Pégala en Menú → IA y voz, o inicia el servidor con:", stepGeminiOllama: "O vuelve a elegir Ollama en Menú → IA y voz.",
    helpBillingTitle: "Crédito de Gemini agotado", helpBillingIntro: "Se agotó tu crédito prepago de Gemini en Google AI Studio (HTTP 402).",
    stepBillingOpen: "Añade crédito o revisa la facturación de tu proyecto en Google AI Studio.", stepBillingBtn: "Abrir facturación de AI Studio",
    lanHttpsHint: "HTTP sin cifrar en LAN: activa HTTPS (Tailscale Serve o mkcert) o la opción #unsafely-treat-insecure-origin-as-secure de Chrome para Gamepad API, Wake Lock e instalación PWA completos en AYN Thor. El almacenamiento (localStorage/IndexedDB) es por origen al pasar de http:// a https://.",
    roiTitle: "Recorte de diálogo (ROI)", roiPreset: "Zona de captura", roiFull: "Pantalla completa", roiBottom: "Diálogo inferior", roiTop: "Diálogo superior", roiCustom: "Personalizado", roiReset: "Restablecer",
    roiHint: "Pantalla completa por defecto. Superior e inferior priorizan el diálogo sin ocultar menús. Solo Personalizado recorta la imagen. Si no hay texto se reintenta una vez a pantalla completa.",
    focusHint: "Toca la pantalla superior para usar los controles",
    exportAnkiZip: "Exportar Anki (.zip)", exportAnkiTsv: "Exportar TSV", sendAnkiConnect: "AnkiConnect",
    ankiConnectSettings: "Ajustes de AnkiConnect (opcional)", acUrl: "URL", acDeck: "Mazo", acModel: "Tipo de nota",
    acHint: "Solo bajo demanda (nunca se llama automáticamente). Requiere Anki de escritorio con AnkiConnect y este origen en webCorsOriginList, o usa Exportar Anki (.zip).",
    acSending: "Enviando a AnkiConnect…", acDone: "AnkiConnect: {added} añadidas, {dup} duplicadas.", acPartial: "AnkiConnect: {added} añadidas, {dup} duplicadas, {failed} fallidas ({err}).", acErr: "Error de AnkiConnect: {err}",
    zipExported: "Exportadas {n} tarjeta(s) ({m} archivo(s) multimedia) en openemulingo-anki.zip",
    vocabThumbsDropped: "Poco espacio: se quitaron {n} captura(s) antigua(s) para conservar todo el vocabulario.",
    vocabPersistFail: "Almacenamiento lleno: no se pudieron guardar los cambios del vocabulario.",
    backupTitle: "Copia y restauración", backupMode: "Modo de importación", backupMerge: "Combinar", backupReplace: "Reemplazar",
    backupActions: "Paquete completo (.json)", backupExport: "Exportar copia", backupImport: "Importar copia",
    backupHint: "Migra vocabulario, historial, ajustes y partidas/estados GBA entre orígenes (p. ej. de http:// a https://). Nunca se exportan claves API.",
    backupExported: "Copia exportada: {v} palabras, {h} diálogos, {s} partida(s). Claves API excluidas.",
    backupImported: "Importado ({mode}): +{va} palabras ({vu} act.), +{h} diálogos, {st} ajuste(s), {sv} partida(s).",
    backupErr: "Error al importar la copia: {err}",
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
const controls = [$("keybar"), $("pad"), document.querySelector(".bar")];
function fitScreen() {
  const height = controls.reduce((sum, node) => node.offsetHeight
    ? sum + node.offsetHeight + parseFloat(getComputedStyle(node).marginTop) : sum, 0);
  const padding = parseFloat(getComputedStyle(document.querySelector("main")).paddingTop);
  document.documentElement.style.setProperty("--controls", Math.ceil(height + 2 * padding) + "px");
}
const controlObserver = new ResizeObserver(fitScreen);
controls.forEach((node) => controlObserver.observe(node));
window.addEventListener("resize", fitScreen);

// ---------- Preferencias + menú ----------
const DEFAULTS = {
  ui: "en", src: "auto", dst: "Spanish", sound: true, voice: true, learn: true, gloss: true, keys: true, touch: null, speed: 1, text: 1, theme: "auto", panel: "beside",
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
const savePrefs = () => localStorage.setItem("gbat-prefs", JSON.stringify(prefs));
const parseVal = (v) => { try { return JSON.parse(v); } catch { return v; } };

// Null means automatic. Versioned explicit choices always win.
function visiblePref(key) {
  if (prefs[key] != null) return prefs[key];
  if (key === "touch") return !gpStatus.connected && window.matchMedia("(pointer: coarse)").matches;
  if (key === "side") return !panelCount;
}
function applyPrefs() {
  const root = document.documentElement;
  if (prefs.theme === "auto") delete root.dataset.theme; else root.dataset.theme = prefs.theme;
  root.style.setProperty("--ts", prefs.text);
  document.querySelector("main").classList.toggle("below", prefs.panel === "below");
  document.querySelector("main").classList.toggle("noside", !visiblePref("side"));
  $("sidebtn").setAttribute("aria-pressed", String(!!visiblePref("side")));
  $("sidebtn").classList.toggle("on", !visiblePref("side"));
  document.querySelectorAll("[data-pref-select]").forEach((s) => { s.value = prefs[s.dataset.prefSelect]; });
  $("keybar").hidden = !prefs.keys;
  $("pad").hidden = !visiblePref("touch");
  if (!visiblePref("touch")) releasePad();
  $("padturbo").classList.toggle("on", boost);
  $("soundbtn").textContent = prefs.sound ? "🔊" : "🔇";
  $("boost").hidden = !boost;
  if (gba) {
    const a = gba.audio;
    a.masterVolume = prefs.sound ? 1 : 0;
    // El sonido NO se silencia al cambiar la velocidad: se consume al mismo ritmo al que el juego lo produce
    // (a 2× suena más rápido y agudo, como un avance rápido), así el buffer no se desborda ni se corta.
    if (a.baseResampleRatio === undefined) a.baseResampleRatio = a.resampleRatio;
    a.resampleRatio = a.baseResampleRatio * speedNow();
  }
  document.querySelectorAll("[data-toggle]").forEach((tile) => {
    const on = !!visiblePref(tile.dataset.toggle);
    tile.classList.toggle("on", on);
    tile.querySelector("small").textContent = on ? t("on") : t("off");
  });
  $("fs").querySelector("small").textContent = document.fullscreenElement ? t("on") : t("off");
  $("fs").classList.toggle("on", !!document.fullscreenElement);
  document.querySelectorAll(".seg[data-pref]").forEach((seg) => {
    seg.querySelectorAll("button").forEach((b) =>
      b.classList.toggle("on", parseVal(b.dataset.val) === prefs[seg.dataset.pref]));
  });
}
function setPref(k, v) {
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
    if (!busy) setStatus(t("ready"));
  }
  applyPrefs();
  if (k === "gloss" || k === "zh" || k === "ja" || k === "tones") renderEntry(); // cambian el aspecto de la tarjeta actual
  if (k === "gpLayout" || k === "hkTranslate" || k === "hkReplay") gpad.setOptions({ layout: prefs.gpLayout, hotkeys: LingoGamepad.studyHotkeys(prefs.hkTranslate, prefs.hkReplay) });
  if (k === "roiPreset" || k === "roiCustom") renderRoi();
  publishState();
}

// Los idiomas De / A se recuerdan entre visitas (localStorage, dentro de gbat-prefs).
for (const k of ["src", "dst"]) $(k).addEventListener("change", (e) => setPref(k, e.target.value));

document.querySelectorAll("[data-toggle]").forEach((tile) =>
  tile.addEventListener("click", () => setPref(tile.dataset.toggle, !visiblePref(tile.dataset.toggle))));
document.querySelectorAll(".seg[data-pref] button").forEach((b) =>
  b.addEventListener("click", () => setPref(b.parentElement.dataset.pref, parseVal(b.dataset.val))));
$("soundbtn").addEventListener("click", () => setPref("sound", !prefs.sound));
$("sidebtn").addEventListener("click", () => setPref("side", !visiblePref("side")));
document.querySelectorAll("[data-pref-select]").forEach((s) => s.addEventListener("change", () => setPref(s.dataset.prefSelect, s.value)));
$("keyclose").addEventListener("click", () => setPref("keys", false));
$("fs").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.querySelector(".screen-wrap").requestFullscreen().catch(() => {});
});
document.addEventListener("fullscreenchange", applyPrefs);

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
    menuOpen,
    visibilityState: document.visibilityState || (document.hidden ? "hidden" : "visible"),
    frozen: pageFrozen,
    blurred: windowBlurred,
  });
  $("focushint").hidden = !showFocusHint;
  if (!gba || !romBuffer) {
    $("menu").querySelector(".menu-head small").textContent = t("paused");
    return;
  }
  if (shouldRun && gba.paused) { unlockAudio(); gba.runStable(); }
  else if (!shouldRun && !gba.paused) gba.pause();
  $("menu").querySelector(".menu-head small").textContent = shouldRun ? t("playing") : t("paused");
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
function openMenu() {
  menuOpen = true;
  if (typeof gpad !== "undefined") gpad.releaseAll();
  $("menu").hidden = false;
  $("menutitle").textContent = romName || "OpenEmuLingo";
  syncRun();
  refreshStateInfo();
  if (typeof renderRoi === "function") renderRoi();
}
function closeMenu() {
  menuOpen = false;
  $("menu").hidden = true;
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
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && menuOpen) closeMenu(); });

$("rom").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  unlockAudio();
  file.arrayBuffer().then((buf) => {
    resetConversation();
    romBuffer = buf;
    romName = file.name;
    gba.pause();
    const ok = gba.setRom(buf.slice(0));
    if (!ok) return setStatus(t("badRom"), true);
    romId = fingerprint(buf);
    unlockAudio();
    $("empty").style.display = "none";
    setStatus(t("playingRom", { name: file.name }));
    // La ROM siempre arranca desde cero: los save states se cargan solo a mano (Load / Ctrl+L).
    idb("readwrite", (st) => st.delete(stateKey("auto"))).catch(() => {}); // limpia autosaves de versiones anteriores
    closeMenu(); // cierra el menú (si estaba abierto) y arranca vía syncRun()
  });
  e.target.value = "";
});

// El juego lee la SRAM al arrancar, así que un .sav cargado en caliente no se vería:
// reiniciamos la ROM, inyectamos el save y volvemos a arrancar.
$("sav").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!romBuffer) return setStatus(t("needRomThenSave"), true);
  const data = await file.arrayBuffer();
  resetConversation();
  gba.pause();
  if (!gba.setRom(romBuffer.slice(0))) return setStatus(t("badRom"), true);
  gba.setSavedata(data);
  gba.storeSavedata(); // lo guarda también en localStorage para próximas sesiones
  unlockAudio();
  setStatus(t("savLoaded", { name: romName }));
  closeMenu();
});

$("dlsave").addEventListener("click", () => {
  const sram = gba.mmu && gba.mmu.save;
  if (!sram) return setStatus(t("noSramYet"), true);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([sram.buffer]));
  a.download = (gba.rom && gba.rom.code ? gba.rom.code : "game") + ".sav";
  a.click();
});

// ---------- Save states (instantáneas completas, como el Save de Emulingo) ----------
// Se guardan en IndexedDB (aguanta cientos de KB por estado, localStorage no). Dos ranuras por ROM:
// Solo la ranura "manual" (botón Save / Ctrl+S): nada se guarda ni se carga solo.
let romId = "";
function fingerprint(buf) { // identifica la ROM: tamaño + muestreo de bytes (distingue parches y versiones)
  const v = new Uint8Array(buf);
  let h = 2166136261 ^ v.length;
  for (let i = 0; i < v.length; i += 4093) h = Math.imul(h ^ v[i], 16777619) >>> 0;
  return v.length.toString(36) + "-" + h.toString(36);
}
const stateDB = new Promise((res, rej) => {
  const r = indexedDB.open("gba-translator", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("states");
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const idb = (mode, fn) => stateDB.then((db) => new Promise((res, rej) => {
  const tx = db.transaction("states", mode);
  const req = fn(tx.objectStore("states"));
  tx.oncomplete = () => res(req.result);
  tx.onerror = tx.onabort = () => rej(tx.error);
}));
const stateKey = (slot) => romId + ":" + slot;
const getState = (slot) => idb("readonly", (st) => st.get(stateKey(slot)));
const putState = (slot) => {
  const s = gba.saveState();
  s.savedAt = Date.now();
  return idb("readwrite", (st) => st.put(s, stateKey(slot)));
};
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// Reinicia la ROM y vuelca el estado encima (lo que no se guarda, como los canales de audio, se reconstruye).
function applyState(s) {
  resetConversation();
  gba.pause();
  gba.setRom(romBuffer.slice(0));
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
    await putState("manual");
    setStatus(t("stateSaved", { time: clock(Date.now()) }));
  } catch (e) { setStatus(t("stateSaveFail", { err: e.message }), true); }
}

async function loadManual() {
  if (!romBuffer) return setStatus(t("needRom"), true);
  const s = await getState("manual").catch(() => null);
  if (!s) return setStatus(t("noState"), true);
  if (!applyState(s)) return setStatus(t("stateLoadFail"), true);
  setStatus(t("stateLoaded", { time: clock(s.savedAt) }));
  closeMenu();
}

async function restartGame() {
  if (!romBuffer) return;
  resetConversation();
  gba.pause();
  gba.setRom(romBuffer.slice(0));
  setStatus(t("restarted", { name: romName }));
  closeMenu();
}

async function refreshStateInfo() {
  const el = $("stateinfo");
  if (!romBuffer) return (el.textContent = "");
  const m = await getState("manual").catch(() => null);
  el.textContent = m ? "(" + clock(m.savedAt) + ")" : t("noStates");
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
$("backupexport").addEventListener("click", async () => {
  $("backupexport").disabled = true;
  try {
    const bundle = await LingoBackup.exportBundle({
      storage: localStorage,
      vocab,
      history: entries.map(({ thumb, ...rest }) => rest),
      prefs,
      serverConfig: serverCfg,
    });
    const json = JSON.stringify(bundle, null, 2);
    Lingo.downloadBlob(new Blob([json], { type: "application/json;charset=utf-8" }), "openemulingo-backup.json");
    const savesCount = (bundle.saves.sram ? bundle.saves.sram.length : 0) + (bundle.saves.states ? bundle.saves.states.length : 0);
    setBackupStatus(t("backupExported", { v: bundle.vocab.length, h: bundle.history.length, s: savesCount }));
  } catch (e) {
    setBackupStatus(t("backupErr", { err: e.message }), true);
  } finally {
    $("backupexport").disabled = false;
  }
});
$("backupimport").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const res = await LingoBackup.importBundle(text, {
      mode: backupMode,
      storage: localStorage,
      defaultPrefs: DEFAULTS,
      preservePairCode: pairCode,
    });
    if (!res.ok) {
      setBackupStatus(t("backupErr", { err: res.error }), true);
      return;
    }
    if (!pairCode && res.pairCode) pairCode = res.pairCode;
    vocab = res.vocab;
    vocabVer++;
    entries = res.history;
    resetConversation();
    cur = entries.length - 1;
    prefs = { ...DEFAULTS, ...res.prefs };
    for (const k of ["src", "dst"]) if ([...$(k).options].some((o) => o.value === prefs[k])) $(k).value = prefs[k];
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
    if (res.serverSettings && serverCfg) {
      await saveConfig(res.serverSettings);
    }
    lastPublishedVocabVer = 0;
    publishState(true);
    let msg = t("backupImported", {
      mode: backupMode === "replace" ? t("backupReplace") : t("backupMerge"),
      va: res.vocabAdded, vu: res.vocabUpdated, h: res.historyAdded,
      st: res.settingsRestored, sv: res.savesRestored,
    });
    if (res.warnings && res.warnings.length) msg += " " + res.warnings.join(" ");
    setBackupStatus(msg, false);
  } catch (err) {
    setBackupStatus(t("backupErr", { err: err.message }), true);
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
    await sleep(750); // un reintento si falla la red
    try { r = await post(imageBase64, requestId, src, dst, options); }
    catch { throw new TranslationError(t("noServer", { url: API || location.origin }), true, "server_down"); }
  }
  if (r.status >= 500) { await sleep(750); r = await post(imageBase64, requestId, src, dst, options); }
  for (let i = 0; r.status === 409 && i < 4; i++) { await sleep(750); r = await post(imageBase64, requestId, src, dst, options); }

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
  publishState();
}

// ---------- Entradas con paginador, tarjetas de aprendizaje, panel de palabra y vocabulario ----------
// Todo el texto del modelo entra con textContent (nunca innerHTML).
const loadJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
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
  setStatus(t("ready"));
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
let entries = LingoBackup.dedupeHistory(loadJSON("gbat-entries", [])); // { at, src, dst, data }
let cur = entries.length - 1;
let vocab = LingoAnki.capVocab(loadJSON("gbat-vocab", [])); // { term, meaning, reading, partOfSpeech, example, exampleTr, note, lang, screenshot?, audioText?, audioVoice? }
let vocabVer = 1;
let lastPublishedVocabVer = 0;
function persist() {
  try {
    localStorage.setItem("gbat-entries", JSON.stringify(entries.map(({ thumb, ...rest }) => rest)));
  } catch {}
  const res = LingoAnki.persistVocab(localStorage, "gbat-vocab", vocab);
  vocab = res.cards;
  if (res.droppedThumbs > 0) vocabVer++;
  const st = LingoAnki.formatPersistStatus(res, {
    fail: t("vocabPersistFail"),
    dropped: t("vocabThumbsDropped"),
  });
  if (st) {
    $("status").textContent = st.message;
    $("status").className = st.isErr ? "err" : "";
    lastStatus = { msg: st.message, err: st.isErr };
  }
  publishState();
}
// Iconos que no son texto (▼ de "continuar", ♥, ♪, flechas...). El servidor ya los filtra, pero esto limpia también
// lo guardado antes y lo que se pronuncia: sin ello la voz dice "triángulo apuntando hacia abajo".
const SYMBOLS = /[\p{So}\p{Cf}\uFE0F\u2190-\u21FF]/gu;
const stripSymbols = (v) => String(v ?? "").replace(SYMBOLS, "").replace(/\s{2,}/g, " ").trim();
const hasText = (v) => /[\p{L}\p{N}]/u.test(v);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// -- vocabulario
const isSaved = (item) => vocab.some((v) => LingoAnki.cardKey(v) === LingoAnki.cardKey(item));
function toggleVocab(item) {
  const i = vocab.findIndex((v) => LingoAnki.cardKey(v) === LingoAnki.cardKey(item));
  if (i >= 0) vocab.splice(i, 1);
  else vocab.unshift(LingoAnki.normalizeCard({ ...item, at: Date.now() }));
  vocabVer++;
  persist();
  renderVocab();
  const key = LingoAnki.cardKey(item);
  for (const b of document.querySelectorAll("#out .chip, #wordpanel .save")) {
    if (b.dataset.cardKey !== key) continue;
    if (b.classList.contains("chip")) {
      b.textContent = (i < 0 ? "✓ " : "+ ") + item.term;
      b.classList.toggle("on", i < 0);
    } else b.textContent = i < 0 ? t("saved") : t("saveVocab");
  }
}
function correctSaved(item) {
  const next = LingoAnki.correctCard(vocab, item);
  if (!next) return;
  vocab.splice(0, vocab.length, ...next);
  vocabVer++;
  persist();
  renderVocab();
}
function renderVocab() {
  $("vocabn").textContent = vocab.length;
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
$("vocabclear").addEventListener("click", () => {
  if (vocab.length && confirm(t("confirmClear"))) { vocab = []; vocabVer++; setAcStatus(""); persist(); renderVocab(); }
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
const wordCache = new Map();
function closeWord() {
  wordReq++;
  $("wordpanel").hidden = true;
  document.querySelectorAll(".w.sel").forEach((b) => b.classList.remove("sel"));
}
async function fetchWord(word, r, e) {
  const sourceLanguage = e.src === "auto" ? e.data.detectedLanguage || "auto" : e.src;
  const key = [word, r.original, sourceLanguage, e.dst].join("|");
  if (wordCache.has(key)) return wordCache.get(key);
  const res = await fetch(API + "/api/word", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ word, sentence: r.original, translation: r.translation, sourceLanguage, targetLanguage: e.dst }),
  }).catch(() => { throw new Error(t("noServer", { url: API || location.origin })); });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || t("wordFail", { status: res.status })), { code: j.code, billingUrl: j.billingUrl });
  wordCache.set(key, j);
  return j;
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
  const listen = el("button", "ico", "🔊");
  listen.title = t("listen");
  listen.addEventListener("click", () => say(word, lang));
  const close = el("button", "ico", "×");
  close.title = t("close");
  close.addEventListener("click", closeWord);
  let item = LingoAnki.gameCard(token, r, e, {}, entries);
  const save = el("button", "btn save");
  const refresh = () => {
    save.dataset.cardKey = LingoAnki.cardKey(item);
    save.textContent = isSaved(item) ? t("saved") : t("saveVocab");
  };
  refresh();
  save.addEventListener("click", () => toggleVocab(item));
  head.append(el("b", "wp-word", word), save, listen, close);
  const body = el("div", "wp-body", t("lookingUp"));
  panel.append(head, body);
  LingoDictionary.show(head, token, aids());
  panel.scrollTop = 0;
  head.scrollIntoView({ block: "nearest" });
  try {
    const d = await fetchWord(word, r, e);
    if (id !== wordReq) return; // el usuario ya tocó otra palabra
    body.replaceChildren();
    item = LingoAnki.gameCard(token, r, e, d, entries);
    correctSaved(item);
    refresh();
    LingoDictionary.show(head, token, aids(), d);
    const meta = [LingoDictionary.reading(token, aids(), d), d.partOfSpeech].filter(Boolean).join(" · ");
    if (meta) body.append(el("div", "wp-meta", meta));
    if (d.meaning) body.append(el("div", "wp-meaning", d.meaning));
    if (d.otherMeanings) body.append(el("div", "wp-other", t("also") + d.otherMeanings));
    if (d.examples.length) {
      body.append(el("div", "wp-h", t("examples")));
      for (const ex of d.examples) {
        const row = el("div", "wp-ex");
        const line = el("div", "wp-ext", ex.text);
        line.title = t("clickListen");
        line.addEventListener("click", () => say(ex.text, lang));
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
    body.textContent = err.message;
  }
}

// -- tarjeta de una región (speaker + original con glosas + traducción + nota + palabras clave)
function card(r, speaker, e) {
  const c = el("div", "region " + r.kind);
  if (speaker) {
    const s = el("div", "speaker");
    s.append(el("b", null, "👤 " + speaker.original), el("span", null, " " + speaker.translation));
    c.append(s);
  }
  const o = el("div", "o");
  const words = (r.words || []).filter((w) => hasText(w.w)); // un icono suelto no es una palabra
  if (words.length) {
    Lingo.appendWords(o, r.original, words, (w) => {
      const b = Lingo.wordButton(w, { aids: aids(), gloss: prefs.gloss, layout: "classic", onClick: (_, btn) => openWord(w, r, e, btn) });
      b.title = t("wordTip");
      return b;
    });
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
    Lingo.appendWords(row, r.translation, tw, (w) => {
      const b = Lingo.wordButton(w, { aids: aids(), gloss: prefs.gloss, layout: "stack", onClick: (_, btn) => openWord(w, pseudoR, pseudoE, btn) });
      b.title = t("wordTip");
      return b;
    });
    c.append(row, el("div", "t small", stripSymbols(r.translation)));
  } else {
    c.append(el("div", "t", stripSymbols(r.translation)));
  }
  if (r.note) c.append(el("div", "note", "💡 " + r.note));
  if (r.vocab && r.vocab.length) {
    const chips = el("div", "chips");
    for (const v of r.vocab.filter((v) => hasText(v.term))) {
      const b = el("button", "chip" + (isSaved(v) ? " on" : ""), (isSaved(v) ? "✓ " : "+ ") + v.term);
      b.type = "button";
      b.title = [v.reading, v.partOfSpeech, v.meaning].filter(Boolean).join(" · ");
      b.dataset.cardKey = LingoAnki.cardKey(v);
      LingoDictionary.mark(b, v);
      b.addEventListener("click", () => toggleVocab(LingoAnki.gameCard(v, r, e, {}, entries)));
      chips.append(b);
    }
    c.append(chips);
  }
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
  const rep = el("button", "ico", "🗣");
  rep.title = t("replay");
  rep.addEventListener("click", replayVoice);
  const del = el("button", "ico", "🗑");
  del.title = t("delTitle");
  del.addEventListener("click", () => {
    contextVersion++; // Ignore in-flight capture context that may include the deleted line.
    conversation.forget(entries[cur], entries);
    entries.splice(cur, 1);
    cur = Math.min(cur, entries.length - 1);
    persist();
    renderEntry();
  });
  if (captures.has(e)) {
    const check = el("button", "btn sm recheck", t("checkAgain"));
    check.disabled = busy || !!checking;
    check.addEventListener("click", () => checkEntry(e));
    row.append(check);
  }
  row.append(rep, del);
  out.append(row);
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
$("pclear").addEventListener("click", () => {
  if (entries.length && confirm(t("confirmDeleteAll", { n: entries.length }))) { resetConversation(); entries = []; cur = -1; persist(); renderEntry(); setStatus(t("ready")); }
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
  return runCapture({ ...shot, src: $("src").value, dst: $("dst").value, learn: prefs.learn || prefs.originalFirst,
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
      if (request === latestRequest) setStatus(t("ready"));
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
    else setStatus(t("done", { lang: entry.data.detectedLanguage || "?" }), false, true);
  } catch (e) {
    if (started !== session) return;
    if (previous && !entries.includes(previous)) {
      if (request === latestRequest) setStatus(t("ready"));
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
    $("helpintro").textContent = t("helpGeminiIntro");
    steps.append(
      helpStep(t("stepGeminiKey"), { link: { href: "https://aistudio.google.com/apikey", label: t("stepGeminiKeyBtn") } }),
      helpStep(t("stepGeminiPaste"), { cmd: "GEMINI_API_KEY=your_key PROVIDER=gemini node server.js" }),
      helpStep(t("stepGeminiOllama")),
    );
  } else if (kind === "gemini_billing") {
    $("helptitle").textContent = t("helpBillingTitle");
    $("helpintro").textContent = t("helpBillingIntro");
    steps.append(
      helpStep(t("stepBillingOpen"), { link: billingUrl && { href: billingUrl, label: t("stepBillingBtn") } }),
      helpStep(t("stepGeminiOllama")),
    );
  } else if (kind === "server_down") {
    $("helptitle").textContent = t("helpServerTitle");
    $("helpintro").textContent = t("helpServerIntro");
    steps.append(
      helpStep(t("stepInstall"), { link: { href: "https://ollama.com/download", label: t("stepInstallBtn") } }),
      helpStep(t("stepPull"), pull),
      helpStep(t("stepServe"), { cmd: "node server.js", note: t("stepServeNote", { url: API || location.origin }) }),
    );
  } else if (kind === "ollama_down") {
    $("helptitle").textContent = t("helpOllamaTitle");
    $("helpintro").textContent = t("helpOllamaIntro");
    steps.append(
      helpStep(t("stepStartOllama"), { cmd: "ollama serve", note: t("stepStartNote") }),
      helpStep(t("stepPull"), pull),
    );
  } else {
    $("helptitle").textContent = t("helpModelTitle");
    $("helpintro").textContent = pendingRetry?.options.check ? t("missingCheck", { model }) : t("helpModelIntro");
    steps.append(helpStep(t("stepPull"), pull));
  }
  if (!$("helpretry").hidden) steps.append(helpStep(t("stepRetry")));
  if (typeof gpad !== "undefined") gpad.releaseAll();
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

// ---------- Mando (AYN Thor, Xbox, 8BitDo...) ----------
// gamepad.js lee la API Gamepad (mapeo estándar W3C) y avisa de cada cambio; aquí se pulsan/sueltan los bits
// del registro de teclas del emulador, igual que hace el teclado, así que mando, teclado y táctil conviven.
let gpStatus = { connected: false, name: "" };
function gpKey(name, down) {
  if (!gba || !(name in KEYBIT)) return;
  if (down && (menuOpen || !$("help").hidden)) return;
  gba.keypad.setSourceBit("gamepad", KEYBIT[name], down);
}
const gpad = new LingoGamepad.GamepadManager({
  layout: prefs.gpLayout,
  hotkeys: LingoGamepad.studyHotkeys(prefs.hkTranslate, prefs.hkReplay),
  onKey: gpKey,
  onHotkey: (action) => {
    if (!$("help").hidden || menuOpen) return;
    unlockAudio();
    if (action === "translate") doTranslate();
    else if (action === "replay") replayVoice();
    else if (action === "reveal") reveal(entries[cur], stageFor(entries[cur]));
  },
  onStatus: (s) => {
    gpStatus = s;
    applyPrefs();
    renderGamepad();
    setStatus(s.connected ? t("gpConnected", { name: s.name }) : t("gpDisconnected"));
  },
});
function renderGamepad() {
  const pill = $("gpstat");
  pill.classList.toggle("on", gpStatus.connected);
  pill.classList.toggle("off", !gpStatus.connected);
  pill.querySelector(".pt").textContent = gpStatus.connected ? (gpStatus.name.length > 16 ? gpStatus.name.slice(0, 15) + "…" : gpStatus.name) : "";
  pill.title = t("gamepad") + ": " + (gpStatus.connected ? gpStatus.name : t("gpNone"));
  $("gpinfo").textContent = gpStatus.connected ? gpStatus.name : t("gpNone");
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
const KEY_STORE = "gbat-gemini-key";
async function loadConfig() {
  try {
    const r = await fetch(API + "/api/config");
    if (!r.ok) throw new Error(r.status);
    serverCfg = await r.json();
    const remembered = localStorage.getItem(KEY_STORE);
    if (remembered && !serverCfg.hasGeminiKey) serverCfg = await Lingo.postJSON("/api/config", { geminiApiKey: remembered });
  } catch { serverCfg = null; }
  renderConfig();
  publishState();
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
  $("gkeyremember").checked = !!localStorage.getItem(KEY_STORE);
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
    if (remember) localStorage.setItem(KEY_STORE, k);
    else localStorage.removeItem(KEY_STORE);
    $("gkeyremember").checked = remember;
    $("gkey").value = "";
    setStatus(t("keySaved"));
  }
});
$("gkeyclear").addEventListener("click", async () => {
  localStorage.removeItem(KEY_STORE);
  if (await saveConfig({ geminiApiKey: "" })) setStatus(t("keyForgot"));
});
$("gkeyremember").addEventListener("change", (e) => { if (!e.target.checked) localStorage.removeItem(KEY_STORE); });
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
function cancelPairRetry() {
  if (pairRetryTimer) { clearTimeout(pairRetryTimer); pairRetryTimer = 0; }
}
function startPairing(fresh = false) {
  cancelPairRetry();
  if (pairing) return pairing;
  pairing = (async () => {
    try {
      const j = await Lingo.postJSON("/api/session", { code: fresh ? "" : pairCode });
      pairCode = j.code;
      try { localStorage.setItem("gbat-pair", pairCode); } catch {}
      serverUp = true;
      lastPublishedVocabVer = 0;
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
  if (events) events.close();
  const es = (events = new EventSource(API + "/api/session/" + encodeURIComponent(pairCode) + "/events?role=main"));
  es.addEventListener("open", () => { serverUp = true; lastPublishedVocabVer = 0; cancelPairRetry(); renderScreenInfo(); publishState(true); });
  es.addEventListener("presence", (ev) => { try { panelCount = JSON.parse(ev.data).panel || 0; } catch {} applyPrefs(); renderScreenInfo(); });
  es.addEventListener("command", (ev) => { try { onCommand(JSON.parse(ev.data)); } catch (e) { console.error(e); } });
  es.addEventListener("error", () => {
    panelCount = 0;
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
  if (cmd.action === "translate") { setStatus(t("remoteTranslate")); doTranslate(); }
  else if (cmd.action === "replay") replayVoice();
  else if (cmd.action === "reveal") reveal(entries.find((e) => e.at === d.entryAt), d.stage, d.next);
  else if (cmd.action === "originalFirst" && typeof d.enabled === "boolean") setPref("originalFirst", d.enabled);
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
  if (!pairCode || !serverUp) return;
  clearTimeout(pubTimer);
  pubTimer = setTimeout(() => {
    const start = Math.max(0, entries.length - 20);
    const sendVocabVer = vocabVer;
    const includeVocab = sendVocabVer !== lastPublishedVocabVer;
    const state = {
      entries: entries.slice(start).map((entry) => {
        const { thumb, ...rest } = entry;
        return { ...rest, canCheck: captures.has(entry), stage: stageFor(entry) };
      }), cur: cur - start, total: entries.length,
      originalFirst: prefs.originalFirst, status: lastStatus, retryId: pendingRetry?.id, retryCheck: !!pendingRetry?.options.check,
      busy, waiting: !!waiting, checking: !!checking, vocabVer: sendVocabVer,
      ...(includeVocab ? { vocab } : {}),
      src: prefs.src, dst: prefs.dst, ui: prefs.ui, aids: aids(), gloss: prefs.gloss, tts: prefs.tts,
      serverTts: !!(serverCfg && serverCfg.tts), ttsVoice: (serverCfg && serverCfg.ttsVoice) || "",
      rom: romName, hasRom: !!romBuffer, gamepad: gpStatus,
    };
    fetch(API + "/api/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pairCode, state }) })
      .then((r) => {
        if (r.status === 404) { lastPublishedVocabVer = 0; startPairing(); }
        else if (r.ok && includeVocab) { lastPublishedVocabVer = Math.max(lastPublishedVocabVer, sendVocabVer); }
      })
      .catch(() => {});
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
function panelLink() {
  const base = lanUrl || (API || location.origin);
  return base.replace(/\/+$/, "") + "/panel" + (pairCode ? "?code=" + pairCode : "");
}
function renderScreenInfo() {
  $("paircode").textContent = pairCode || "····";
  $("panelurl").textContent = serverUp ? panelLink() : t("serverOffline");
  $("panelopen").href = "panel.html" + (pairCode ? "?code=" + pairCode : "") + (API ? (pairCode ? "&" : "?") + "api=" + encodeURIComponent(API) : "");
  const info = !serverUp ? t("serverOffline") : panelCount ? t("panelCount", { n: panelCount }) : t("panelNone");
  $("scrinfo").textContent = pairCode ? pairCode + " · " + info : info;
  const pill = $("panelstat");
  pill.classList.toggle("on", panelCount > 0);
  pill.classList.toggle("off", !panelCount);
  pill.querySelector(".pt").textContent = panelCount ? String(panelCount) : "";
  pill.title = t("secondScreen") + ": " + info;
}
$("newcode").addEventListener("click", () => startPairing(true));
$("panelcopy").addEventListener("click", async (e) => {
  if (await Lingo.copyText(panelLink())) { e.target.textContent = t("copied"); setTimeout(() => (e.target.textContent = t("copy")), 1500); }
});
const LAN_HINT_KEY = "gbat-lan-hint-dismissed";
function updateLanHint() {
  let dismissed = false;
  try { dismissed = localStorage.getItem(LAN_HINT_KEY) === "1"; } catch {}
  const show = !dismissed && Lingo.isInsecureLan();
  $("lanhint").hidden = !show;
  $("lanhintmenu").hidden = !show;
}
document.querySelectorAll("[data-dismiss-lan]").forEach((b) => b.addEventListener("click", () => {
  try { localStorage.setItem(LAN_HINT_KEY, "1"); } catch {}
  updateLanHint();
}));
$("panelstat").addEventListener("click", () => { openMenu(); $("sect-screen").open = true; });
$("gpstat").addEventListener("click", () => { openMenu(); $("sect-gamepad").open = true; });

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
// restaura los idiomas De / A elegidos en visitas anteriores (si siguen existiendo en la lista)
for (const k of ["src", "dst"]) if ([...$(k).options].some((o) => o.value === prefs[k])) $(k).value = prefs[k];
setStatus(t("ready"));
renderEntry();
renderVocab();
applyPrefs();
startEmulator();
applyPrefs(); // otra vez: ahora gba existe y puede recibir volumen y velocidad
fillHotkeySelects();
renderGamepad();
renderScreenInfo();
renderRoi();
updateLanHint();
mountAsk();
gpad.start();
loadConfig();
loadNetworkInfo();
startPairing();
