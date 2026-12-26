// Full backup & import bundle (origin migration) for OpenEmuLingo.
// Captures vocabulary, dialogue history, non-secret preferences, and GBA saves/save states
// into a single versioned JSON file (schemaVersion: 1). Zero dependencies.
// Shared by the browser (window.LingoBackup) and node --test (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./anki.js"), require("./gamepad.js"), require("./saves.js"));
  else root.LingoBackup = factory(root.LingoAnki, root.LingoGamepad, root.LingoSaves);
})(typeof self !== "undefined" ? self : this, function (Anki, Gamepad, Saves) {
  "use strict";

  const SCHEMA_VERSION = 1;
  const APP_NAME = "OpenEmuLingo";
  const SRAM_PREFIX = Saves.PREFIX;
  const IDB_NAME = "gba-translator";
  const IDB_STORE = "states";
  const MAX_BUNDLE_CHARS = 32 * 1024 * 1024; // 32 MiB hard safety cap
  const MAX_VOCAB_COUNT = 50000;
  const MAX_HISTORY_COUNT = 5000;
  const HISTORY_STORE_CAP = 50;
  const MAX_SAVES_COUNT = 200;

  // Explicit allowlists for exported/imported preferences (secrets are NEVER included).
  const PREFS_ALLOWLIST = [
    "ui", "src", "dst", "sound", "voice", "voiceDefault", "learn", "waitText", "context", "originalFirst", "gloss", "glossDefault", "keys", "touch",
    "speed", "text", "theme", "panel", "side", "layoutVersion", "gpLayout", "hkTranslate", "hkReplay",
    "tts", "zh", "ja", "tones", "roiPreset", "roiCustom", "acUrl", "acDeck", "acModel",
  ];
  const PANEL_PREFS_ALLOWLIST = [
    "zh", "ja", "tones", "gloss", "glossDefault", "voiceOn", "text", "acUrl", "acDeck", "acModel",
  ];
  const SERVER_CFG_ALLOWLIST = [
    "provider", "geminiModel", "geminiCheckModel", "ollamaCheckModel", "ttsModel", "ttsVoice",
  ];
  const SECRET_KEY_RE = /(api[_-]?key|secret|token|password|passwd|auth|credential|cookie|private[_-]?key|gemini[_-]?key)/i;
  const PAIR_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // matches lib/sessions.js CODE_ALPHABET (no 0/O, 1/I/L)
  const PAIR_CODE_RE = new RegExp("^[" + PAIR_CODE_ALPHABET + "]{6}$");
  const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

  const TYPED_ARRAYS = {
    Uint8Array: { Ctor: Uint8Array, elemBytes: 1 },
    Int8Array: { Ctor: Int8Array, elemBytes: 1 },
    Uint8ClampedArray: { Ctor: Uint8ClampedArray, elemBytes: 1 },
    Uint16Array: { Ctor: Uint16Array, elemBytes: 2 },
    Int16Array: { Ctor: Int16Array, elemBytes: 2 },
    Uint32Array: { Ctor: Uint32Array, elemBytes: 4 },
    Int32Array: { Ctor: Int32Array, elemBytes: 4 },
    Float32Array: { Ctor: Float32Array, elemBytes: 4 },
    Float64Array: { Ctor: Float64Array, elemBytes: 8 },
  };

  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof ArrayBuffer) && !ArrayBuffer.isView(v);
  }

  function bytesToBase64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof Buffer !== "undefined") return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function isValidBase64(str) {
    if (typeof str !== "string") return false;
    const s = str.trim();
    if (s.length === 0) return true;
    if (s.length % 4 !== 0) return false;
    return BASE64_RE.test(s);
  }

  function base64ToBytes(str) {
    if (!isValidBase64(str)) throw new Error("Invalid base64 payload");
    const s = str.trim();
    if (!s) return new Uint8Array(0);
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(s, "base64"));
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function base64ByteLength(str) {
    const s = String(str || "").trim();
    if (!s) return 0;
    const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((s.length * 3) / 4) - pad);
  }

  // ---- Binary-safe deep serialization for IndexedDB save states (preserves TypedArray & ArrayBuffer types)
  function encodeBinaryValue(val, stats) {
    if (val === null || val === undefined || typeof val === "boolean" || typeof val === "number" || typeof val === "string") {
      return val;
    }
    if (val instanceof ArrayBuffer) {
      const u8 = new Uint8Array(val);
      if (stats) stats.byteLength += u8.byteLength;
      return { __bin: "ArrayBuffer", encoding: "base64", byteLength: u8.byteLength, data: bytesToBase64(u8) };
    }
    if (ArrayBuffer.isView(val)) {
      const u8 = new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
      if (stats) stats.byteLength += u8.byteLength;
      const typeName = val instanceof DataView ? "DataView" : (val.constructor && val.constructor.name) || "Uint8Array";
      return { __bin: typeName, encoding: "base64", byteLength: u8.byteLength, data: bytesToBase64(u8) };
    }
    if (Array.isArray(val)) {
      return val.map((item) => encodeBinaryValue(item, stats));
    }
    if (typeof val === "object") {
      const out = {};
      for (const k of Object.keys(val)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
        out[k] = encodeBinaryValue(val[k], stats);
      }
      return out;
    }
    return undefined;
  }

  function decodeBinaryValue(val, depth = 0) {
    if (depth > 32) throw new Error("Save state structure exceeds maximum nesting depth");
    if (val === null || val === undefined || typeof val === "boolean" || typeof val === "number" || typeof val === "string") {
      return val;
    }
    if (Array.isArray(val)) {
      return val.map((item) => decodeBinaryValue(item, depth + 1));
    }
    if (isPlainObject(val)) {
      if (typeof val.__bin === "string") {
        if (val.encoding !== "base64" || typeof val.data !== "string" || !isValidBase64(val.data)) {
          throw new Error(`Invalid binary block for ${val.__bin}`);
        }
        const bytes = base64ToBytes(val.data);
        if (val.byteLength !== undefined && Number(val.byteLength) !== bytes.byteLength) {
          throw new Error(`Byte length mismatch for ${val.__bin}`);
        }
        if (val.__bin === "ArrayBuffer") {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }
        if (val.__bin === "DataView") {
          const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          return new DataView(ab);
        }
        const info = TYPED_ARRAYS[val.__bin];
        if (!info) throw new Error(`Unsupported binary type: ${val.__bin}`);
        if (bytes.byteLength % info.elemBytes !== 0) {
          throw new Error(`Unaligned byte length ${bytes.byteLength} for ${val.__bin}`);
        }
        const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        return new info.Ctor(ab);
      }
      const out = {};
      for (const k of Object.keys(val)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
        out[k] = decodeBinaryValue(val[k], depth + 1);
      }
      return out;
    }
    return val;
  }

  const HOTKEY_LIST = (Gamepad && Array.isArray(Gamepad.HOTKEYS) && Gamepad.HOTKEYS.length)
    ? Gamepad.HOTKEYS
    : ["none", "L2", "R2", "L3", "R3", "X", "Y", "HOME"];

  const ENUM_SETS = {
    ui: new Set(["en", "es"]),
    src: new Set(["auto", "Japanese", "English", "Spanish", "French", "German", "Italian", "Portuguese", "Korean", "Chinese (Simplified)", "Chinese (Traditional)"]),
    dst: new Set(["Spanish", "English", "Japanese", "French", "German", "Italian", "Portuguese", "Korean", "Chinese (Simplified)", "Chinese (Traditional)"]),
    theme: new Set(["auto", "light", "dark"]),
    panel: new Set(["beside", "below"]),
    gpLayout: new Set(["nintendo", "xbox"]),
    hkTranslate: new Set(HOTKEY_LIST),
    hkReplay: new Set(HOTKEY_LIST),
    tts: new Set(["auto", "gemini", "browser"]),
    zh: new Set(["pinyin", "zhuyin", "off"]),
    ja: new Set(["furigana", "romaji", "off"]),
    roiPreset: new Set(["full", "bottom", "top", "custom"]),
    voiceOn: new Set(["here", "main"]),
    provider: new Set(["ollama", "gemini"]),
  };
  const BOOL_KEYS = new Set(["sound", "voice", "learn", "waitText", "context", "originalFirst", "gloss", "keys", "touch", "side", "tones"]);
  const SPEED_VALUES = new Set([0.5, 1, 2, 3]);
  const MODEL_ID_RE = /^[A-Za-z0-9._:/-]{1,80}$/;
  const VOICE_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

  // ---- Preference filtering (strict allowlist + secret denylist + enum/range/URL validation)
  function sanitizeRoiCustom(v) {
    if (!isPlainObject(v)) return null;
    const x = Number(v.x), y = Number(v.y), w = Number(v.w), h = Number(v.h);
    if (![x, y, w, h].every(Number.isFinite)) return null;
    const rx = Math.round(x), ry = Math.round(y), rw = Math.round(w), rh = Math.round(h);
    if (rx < 0 || ry < 0 || rw < 16 || rh < 12 || rx + rw > 240 || ry + rh > 160) return null;
    return { x: rx, y: ry, w: rw, h: rh };
  }

  function sanitizeHttpUrl(v) {
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (!s || s.length > 200) return null;
    try {
      const u = new URL(s);
      if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) return null;
      return s;
    } catch { return null; }
  }

  function sanitizeShortText(v, max = 120) {
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (!s || s.length > max || /[\x00-\x1f\x7f]/.test(s)) return null;
    return s;
  }

  // Older releases persisted the effective "shown" defaults on unrelated changes.
  // An unversioned true cannot be distinguished from an override. Keep explicit hides.
  function migrateLayout(raw) {
    const prefs = { ...raw };
    if (prefs.layoutVersion !== 1) {
      for (const key of ["touch", "side"]) if (prefs[key] === true) prefs[key] = null;
    }
    prefs.layoutVersion = 1;
    return migrateGloss(prefs);
  }

  // Word meanings are off by default since glossDefault 1. Before, every device had stored "on" as the default,
  // so that value is dropped once. A choice made after that stays.
  function migrateGloss(raw) {
    const prefs = { ...raw };
    if (prefs.glossDefault !== 1 && prefs.gloss === true) delete prefs.gloss;
    prefs.glossDefault = 1;
    return prefs;
  }

  function validateSetting(k, v) {
    if (k === "layoutVersion" || k === "glossDefault") return v === 1 ? 1 : undefined;
    if ((k === "touch" || k === "side") && v === null) return null;
    if (v === undefined || v === null || typeof v === "function") return undefined;
    if (k === "roiCustom") return sanitizeRoiCustom(v) ?? undefined;
    if (ENUM_SETS[k]) return typeof v === "string" && ENUM_SETS[k].has(v) ? v : undefined;
    if (BOOL_KEYS.has(k)) return typeof v === "boolean" ? v : undefined;
    if (k === "speed") return typeof v === "number" && Number.isFinite(v) && SPEED_VALUES.has(v) ? v : undefined;
    if (k === "text") return typeof v === "number" && Number.isFinite(v) && v >= 0.5 && v <= 2 ? v : undefined;
    if (k === "voiceDefault") return typeof v === "number" && Number.isInteger(v) && (v === 1 || v === 2) ? v : undefined;
    if (k === "acUrl") return sanitizeHttpUrl(v) ?? undefined;
    if (k === "acDeck" || k === "acModel") return sanitizeShortText(v, 120) ?? undefined;
    if (["geminiModel", "geminiCheckModel", "ollamaCheckModel", "ttsModel"].includes(k)) {
      return typeof v === "string" && MODEL_ID_RE.test(v.trim()) ? v.trim() : undefined;
    }
    if (k === "ttsVoice") {
      return typeof v === "string" && VOICE_NAME_RE.test(v.trim()) ? v.trim() : undefined;
    }
    return undefined;
  }

  function pickAllowed(src, allowlist) {
    const out = {};
    if (!isPlainObject(src)) return out;
    for (const k of allowlist) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      if (SECRET_KEY_RE.test(k)) continue;
      const valid = validateSetting(k, src[k]);
      if (valid !== undefined) out[k] = valid;
    }
    return out;
  }

  // ---- Storage helpers
  function storageKeys(storage) {
    if (!storage) return [];
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      const keys = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (typeof k === "string") keys.push(k);
      }
      return keys;
    }
    return Object.keys(storage).filter((k) => typeof storage[k] === "string");
  }

  function storageGet(storage, key) {
    if (!storage) return null;
    try {
      if (typeof storage.getItem === "function") return storage.getItem(key);
      return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null;
    } catch { return null; }
  }

  function storageSet(storage, key, val) {
    if (!storage) return;
    if (typeof storage.setItem === "function") storage.setItem(key, val);
    else storage[key] = val;
  }

  function storageRemove(storage, key) {
    if (!storage) return;
    if (typeof storage.removeItem === "function") storage.removeItem(key);
    else delete storage[key];
  }

  function parseJsonSafe(raw, fallback) {
    if (typeof raw !== "string" || !raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch { return fallback; }
  }

  // Default browser IndexedDB adapter for database "gba-translator" / store "states"
  function createBrowserStatesStore(idbApi) {
    const idb = idbApi || (typeof indexedDB !== "undefined" ? indexedDB : null);
    if (!idb) return null;
    const openDb = () => new Promise((resolve, reject) => {
      const req = idb.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return {
      async getAll() {
        const db = await openDb();
        try {
          return await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, "readonly");
            const st = tx.objectStore(IDB_STORE);
            const items = [];
            const cur = st.openCursor();
            cur.onsuccess = () => {
              const c = cur.result;
              if (c) { items.push({ key: String(c.key), value: c.value }); c.continue(); }
            };
            tx.oncomplete = () => resolve(items);
            tx.onerror = tx.onabort = () => reject(tx.error);
          });
        } finally { db.close(); }
      },
      async put(key, value) {
        const db = await openDb();
        try {
          await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, "readwrite");
            tx.objectStore(IDB_STORE).put(value, key);
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error);
          });
        } finally { db.close(); }
      },
      // One transaction: either every state is replaced or none is.
      async replaceAll(records) {
        const db = await openDb();
        try {
          await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, "readwrite");
            const st = tx.objectStore(IDB_STORE);
            st.clear();
            for (const rec of records) st.put(rec.value, rec.key);
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error);
          });
        } finally { db.close(); }
      },
    };
  }

  function normalizeHistoryEntry(raw) {
    if (!isPlainObject(raw) || !isPlainObject(raw.data)) return null;
    const at = Number(raw.at);
    return {
      at: Number.isFinite(at) && at > 0 ? at : Date.now(),
      src: typeof raw.src === "string" ? raw.src.slice(0, 40) : "auto",
      dst: typeof raw.dst === "string" ? raw.dst.slice(0, 40) : "English",
      ...(typeof raw.romId === "string" ? { romId: raw.romId.slice(0, 60) } : {}),
      ...(raw.checked === true ? { checked: true } : {}),
      data: raw.data,
    };
  }

  function historyKey(e, rom = e.romId || "") {
    const d = e.data;
    const compact = (value) => String(value || "").trim().replace(/\s+/g, " ");
    const text = compact(d.original);
    const speakers = (Array.isArray(d.regions) ? d.regions : []).filter((r) => r?.kind === "speaker").map((r) => compact(r.original));
    return JSON.stringify([rom, e.src, e.dst, speakers, text || [e.at, d.translation]]);
  }

  // Legacy entries have no ROM fingerprint. Match only when exactly one game fits.
  function historyKeys(entries) {
    const games = new Map();
    for (const e of entries) {
      if (!e.romId) continue;
      const key = historyKey(e, "");
      if (!games.has(key)) games.set(key, e.romId);
      else if (games.get(key) !== e.romId) games.set(key, "");
    }
    return (e) => historyKey(e, e.romId || games.get(historyKey(e, "")) || "");
  }

  function dedupeHistory(entries) {
    const list = (Array.isArray(entries) ? entries : []).filter((e) => e?.data);
    const keyOf = historyKeys(list);
    // Prefer a reviewed result, then a known game, then the most recent capture.
    const rank = (e) => (e.checked ? 2 : 0) + (e.romId ? 1 : 0);
    const latest = new Map();
    for (const entry of list) {
      const key = keyOf(entry);
      const old = latest.get(key);
      if (!old || rank(entry) > rank(old) || (rank(entry) === rank(old) && entry.at >= old.at)) {
        latest.set(key, entry);
      }
    }
    return [...latest.values()].sort((a, b) => a.at - b.at).slice(-HISTORY_STORE_CAP);
  }

  function normalizeCard(raw) {
    if (Anki && typeof Anki.normalizeCard === "function") return Anki.normalizeCard(raw);
    const v = isPlainObject(raw) ? raw : {};
    return {
      term: String(v.term || "").trim().slice(0, 120),
      meaning: String(v.meaning || "").trim().slice(0, 400),
      reading: String(v.reading || "").trim().slice(0, 120),
      partOfSpeech: String(v.partOfSpeech || "").trim().slice(0, 60),
      example: String(v.example || "").trim().slice(0, 600),
      exampleTr: String(v.exampleTr || "").trim().slice(0, 600),
      note: String(v.note || "").trim().slice(0, 400),
      lang: String(v.lang || "").trim().slice(0, 40),
      at: Number(v.at) || Date.now(),
    };
  }

  // ---- Export
  async function exportBundle({
    storage = typeof localStorage !== "undefined" ? localStorage : null,
    statesStore,
    vocab: vocabOverride,
    history: historyOverride,
    prefs: prefsOverride,
    panelPrefs: panelPrefsOverride,
    serverConfig = null,
    now = () => new Date().toISOString(),
    onWarning = () => {}, // a backup without its save states must not look complete
  } = {}) {
    const rawVocab = Array.isArray(vocabOverride)
      ? vocabOverride
      : parseJsonSafe(storageGet(storage, "gbat-vocab"), []);
    const vocab = (Array.isArray(rawVocab) ? rawVocab : []).map(normalizeCard).filter((c) => c.term);

    const rawHistory = Array.isArray(historyOverride)
      ? historyOverride
      : parseJsonSafe(storageGet(storage, "gbat-entries"), []);
    const history = (Array.isArray(rawHistory) ? rawHistory : [])
      .map(normalizeHistoryEntry)
      .filter(Boolean);

    const rawPrefs = isPlainObject(prefsOverride)
      ? prefsOverride
      : parseJsonSafe(storageGet(storage, "gbat-prefs"), {});
    const prefs = pickAllowed(migrateLayout(rawPrefs), PREFS_ALLOWLIST);

    const rawPanelPrefs = isPlainObject(panelPrefsOverride)
      ? panelPrefsOverride
      : parseJsonSafe(storageGet(storage, "gbat-panel-prefs"), null);
    const panelPrefs = rawPanelPrefs ? pickAllowed(rawPanelPrefs, PANEL_PREFS_ALLOWLIST) : undefined;

    const rawPair = String(storageGet(storage, "gbat-pair") || "").trim().toUpperCase();
    const pairCode = PAIR_CODE_RE.test(rawPair) ? rawPair : undefined;

    const server = serverConfig ? pickAllowed(serverConfig, SERVER_CFG_ALLOWLIST) : undefined;

    const settings = { prefs };
    if (panelPrefs && Object.keys(panelPrefs).length) settings.panelPrefs = panelPrefs;
    if (pairCode) settings.pairCode = pairCode;
    if (server && Object.keys(server).length) settings.server = server;

    // Collect GBA SRAM saves stored in localStorage under com.endrift.gbajs.<ROMCODE>
    const sram = [];
    for (const k of storageKeys(storage)) {
      if (!k.startsWith(SRAM_PREFIX)) continue;
      const val = storageGet(storage, k);
      if (typeof val !== "string" || !val || !isValidBase64(val)) continue;
      sram.push({
        key: k,
        encoding: "base64",
        byteLength: base64ByteLength(val),
        ...(Saves.timeOf(storage, k) ? { savedAt: Saves.timeOf(storage, k) } : {}),
        data: val.trim(),
      });
    }
    sram.sort((a, b) => a.key.localeCompare(b.key));

    // Collect GBA save states stored in IndexedDB ("gba-translator" / "states")
    const states = [];
    const store = statesStore !== undefined ? statesStore : createBrowserStatesStore();
    if (store && typeof store.getAll === "function") {
      try {
        const records = await store.getAll();
        for (const rec of Array.isArray(records) ? records : []) {
          if (!rec || typeof rec.key !== "string" || !rec.key || !isPlainObject(rec.value)) continue;
          const stats = { byteLength: 0 };
          const encoded = encodeBinaryValue(rec.value, stats);
          states.push({
            key: rec.key,
            savedAt: Number(rec.value.savedAt) || 0,
            romCode: typeof rec.value.romCode === "string" ? rec.value.romCode : "",
            version: Number(rec.value.version) || 1,
            encoding: "typed-json-v1",
            byteLength: stats.byteLength,
            data: encoded,
          });
        }
        states.sort((a, b) => a.key.localeCompare(b.key));
      } catch (e) {
        onWarning("Could not read the save states: " + (e && e.message || "IndexedDB error"));
      }
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      app: APP_NAME,
      exportedAt: String(now()),
      vocab,
      history,
      settings,
      saves: { sram, states },
    };
  }

  // ---- Strict Validation (runs completely in memory before ANY mutation)
  function validateBundle(input, { maxBytes = MAX_BUNDLE_CHARS } = {}) {
    let rawObj = input;
    if (typeof input === "string") {
      if (!input.trim()) return { ok: false, error: "Backup file is empty." };
      if (input.length > maxBytes) {
        return { ok: false, error: `Backup file exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MiB).` };
      }
      try { rawObj = JSON.parse(input); }
      catch (e) { return { ok: false, error: `Invalid JSON: ${e.message}` }; }
    }
    if (!isPlainObject(rawObj)) {
      return { ok: false, error: "Backup root must be a JSON object." };
    }
    if (rawObj.app !== APP_NAME) {
      return { ok: false, error: `Unrecognized backup format (expected app "${APP_NAME}").` };
    }
    if (rawObj.schemaVersion !== SCHEMA_VERSION) {
      return { ok: false, error: `Unsupported backup schemaVersion: ${String(rawObj.schemaVersion)} (expected ${SCHEMA_VERSION}).` };
    }
    if (rawObj.exportedAt !== undefined && typeof rawObj.exportedAt !== "string") {
      return { ok: false, error: "Invalid exportedAt timestamp." };
    }

    // Validate vocab
    if (!Array.isArray(rawObj.vocab)) {
      return { ok: false, error: "Backup section \"vocab\" must be an array." };
    }
    if (rawObj.vocab.length > MAX_VOCAB_COUNT) {
      return { ok: false, error: `Too many vocabulary entries (${rawObj.vocab.length} > ${MAX_VOCAB_COUNT}).` };
    }
    const vocab = [];
    for (let i = 0; i < rawObj.vocab.length; i++) {
      const item = rawObj.vocab[i];
      if (!isPlainObject(item) || typeof item.term !== "string" || !item.term.trim()) {
        return { ok: false, error: `Invalid vocabulary card at index ${i} (missing term).` };
      }
      vocab.push(normalizeCard(item));
    }

    // Validate history
    if (!Array.isArray(rawObj.history)) {
      return { ok: false, error: "Backup section \"history\" must be an array." };
    }
    if (rawObj.history.length > MAX_HISTORY_COUNT) {
      return { ok: false, error: `Too many dialogue history entries (${rawObj.history.length} > ${MAX_HISTORY_COUNT}).` };
    }
    const history = [];
    for (let i = 0; i < rawObj.history.length; i++) {
      const entry = normalizeHistoryEntry(rawObj.history[i]);
      if (!entry) return { ok: false, error: `Invalid dialogue history entry at index ${i}.` };
      history.push(entry);
    }

    // Validate settings
    if (rawObj.settings !== undefined && !isPlainObject(rawObj.settings)) {
      return { ok: false, error: "Backup section \"settings\" must be an object." };
    }
    const rawSettings = rawObj.settings || {};
    if (rawSettings.prefs !== undefined && !isPlainObject(rawSettings.prefs)) {
      return { ok: false, error: "Backup \"settings.prefs\" must be an object." };
    }
    if (rawSettings.panelPrefs !== undefined && !isPlainObject(rawSettings.panelPrefs)) {
      return { ok: false, error: "Backup \"settings.panelPrefs\" must be an object." };
    }
    if (rawSettings.server !== undefined && !isPlainObject(rawSettings.server)) {
      return { ok: false, error: "Backup \"settings.server\" must be an object." };
    }
    if (rawSettings.pairCode !== undefined && typeof rawSettings.pairCode !== "string") {
      return { ok: false, error: "Backup \"settings.pairCode\" must be a string." };
    }
    const settings = {
      prefs: pickAllowed(rawSettings.prefs || {}, PREFS_ALLOWLIST),
      panelPrefs: rawSettings.panelPrefs ? pickAllowed(rawSettings.panelPrefs, PANEL_PREFS_ALLOWLIST) : null,
      pairCode: rawSettings.pairCode && PAIR_CODE_RE.test(rawSettings.pairCode.trim().toUpperCase())
        ? rawSettings.pairCode.trim().toUpperCase()
        : "",
      server: rawSettings.server ? pickAllowed(rawSettings.server, SERVER_CFG_ALLOWLIST) : null,
    };

    // Validate saves (SRAM + IndexedDB save states) and decode binary states upfront so corrupt files fail cleanly
    if (rawObj.saves !== undefined && !isPlainObject(rawObj.saves)) {
      return { ok: false, error: "Backup section \"saves\" must be an object." };
    }
    const rawSaves = rawObj.saves || {};
    const rawSram = rawSaves.sram === undefined ? [] : rawSaves.sram;
    const rawStates = rawSaves.states === undefined ? [] : rawSaves.states;
    if (!Array.isArray(rawSram)) return { ok: false, error: "Backup \"saves.sram\" must be an array." };
    if (!Array.isArray(rawStates)) return { ok: false, error: "Backup \"saves.states\" must be an array." };
    if (rawSram.length + rawStates.length > MAX_SAVES_COUNT) {
      return { ok: false, error: `Too many save entries (${rawSram.length + rawStates.length} > ${MAX_SAVES_COUNT}).` };
    }

    const sram = [];
    for (let i = 0; i < rawSram.length; i++) {
      const item = rawSram[i];
      if (!isPlainObject(item) || typeof item.key !== "string" || !item.key.startsWith(SRAM_PREFIX)) {
        return { ok: false, error: `Invalid SRAM save key at index ${i} (must start with "${SRAM_PREFIX}").` };
      }
      if (item.encoding !== "base64" || typeof item.data !== "string" || !isValidBase64(item.data)) {
        return { ok: false, error: `Invalid base64 SRAM data for "${item.key}".` };
      }
      const actualBytes = base64ByteLength(item.data);
      if (item.byteLength !== undefined && Number(item.byteLength) !== actualBytes) {
        return { ok: false, error: `SRAM byteLength mismatch for "${item.key}".` };
      }
      sram.push({ key: item.key, data: item.data.trim(), byteLength: actualBytes, savedAt: Number(item.savedAt) || 0 });
    }

    const states = [];
    for (let i = 0; i < rawStates.length; i++) {
      const item = rawStates[i];
      if (!isPlainObject(item) || typeof item.key !== "string" || !item.key.trim() || !isPlainObject(item.data)) {
        return { ok: false, error: `Invalid save state at index ${i}.` };
      }
      let decoded;
      try { decoded = decodeBinaryValue(item.data); }
      catch (e) { return { ok: false, error: `Corrupt save state "${item.key}": ${e.message}` }; }
      states.push({ key: item.key.trim(), value: decoded });
    }

    return {
      ok: true,
      bundle: {
        schemaVersion: SCHEMA_VERSION,
        app: APP_NAME,
        exportedAt: rawObj.exportedAt || "",
        vocab,
        history,
        settings,
        saves: { sram, states },
      },
    };
  }

  // ---- Merge helpers
  const vkey = (card) => Anki.cardKey(card);

  function mergeCard(existing, incoming) {
    const merged = { ...existing };
    let changed = false;
    const textFields = ["meaning", "reading", "dictReading", "dictForm", "partOfSpeech", "note", "lang"];
    const sameLine = !existing.example || incoming.example === existing.example;
    if (sameLine) textFields.push("example", "exampleTr", "exampleReading", "audioText", "audioVoice");
    for (const f of textFields) {
      if (!merged[f] && incoming[f]) {
        merged[f] = incoming[f];
        changed = true;
      }
    }
    // Preserve existing screenshot if present; adopt imported screenshot when existing has none.
    if (sameLine && !merged.screenshot && incoming.screenshot) {
      merged.screenshot = incoming.screenshot;
      changed = true;
    }
    return { card: merged, changed };
  }

  function mergeVocabLists(existingList, importedList, mode) {
    const existing = mode === "merge" && Array.isArray(existingList)
      ? existingList.map(normalizeCard).filter((c) => c.term) : [];
    // Resolve a missing reading in either direction, only for one possible pronunciation.
    const readings = new Map();
    for (const card of [...existing, ...importedList]) {
      if (!card.reading) continue;
      const spelling = vkey({ term: card.term });
      if (!readings.has(spelling)) readings.set(spelling, vkey(card));
      else if (readings.get(spelling) !== vkey(card)) readings.set(spelling, null);
    }
    const keyOf = (card) => card.reading ? vkey(card) : readings.get(vkey(card)) || vkey(card);
    // A merge must never collapse two existing cards and discard their distinct examples.
    const out = existing;
    const byKey = new Map(out.map((card, idx) => [keyOf(card), idx]));
    let vocabAdded = 0, vocabUpdated = 0;
    const originalCount = out.length;
    for (const inc of importedList) {
      const k = keyOf(inc);
      if (byKey.has(k)) {
        const idx = byKey.get(k);
        const { card, changed } = mergeCard(out[idx], inc);
        if (changed) {
          out[idx] = card;
          if (idx < originalCount) vocabUpdated++;
        }
      } else {
        byKey.set(k, out.length);
        out.push(inc);
        vocabAdded++;
      }
    }
    return { cards: [...out.slice(originalCount), ...out.slice(0, originalCount)], vocabAdded, vocabUpdated };
  }

  function mergeHistoryLists(existingList, importedList, mode) {
    const existing = mode === "replace" ? [] : (Array.isArray(existingList) ? existingList : []).map(normalizeHistoryEntry).filter(Boolean);
    const all = [...existing, ...importedList];
    const keyOf = historyKeys(all);
    const seen = new Set(existing.map(keyOf));
    const entries = dedupeHistory(all);
    return { entries, historyAdded: entries.filter((e) => !seen.has(keyOf(e))).length };
  }

  // The save on this device that an imported entry would replace or hide, or null.
  function localSave(storage, key, bundleKeys) {
    const at = (k) => ({ key: k, data: storageGet(storage, k), at: Saves.timeOf(storage, k) });
    if (storageGet(storage, key)) return at(key);
    const { code, id } = Saves.parseKey(key);
    // Before its first own save, a version still reads the old shared entry.
    if (id) return storageGet(storage, Saves.oldKey(code)) ? at(Saves.oldKey(code)) : null;
    // An old shared entry has no effect here once a version has its own save.
    const own = code && !bundleKeys.some((k) => { const o = Saves.parseKey(k); return o.id && o.code === code; })
      ? Saves.versions(storage, code)[0] : null;
    return own ? at(own.key) : null;
  }

  // Merge never replaces a newer save. When the dates cannot tell, the player decides. No answer keeps this device's save.
  async function pickNewer({ name, kind, localAt, backupAt, exportedAt }, resolveSave) {
    if (localAt && backupAt) return backupAt > localAt;
    return typeof resolveSave === "function" && await resolveSave({ name, kind, localAt, backupAt, exportedAt }) === true;
  }

  async function mergeSaves(storage, saves, exportedAt, resolveSave) {
    const writes = [];
    let kept = 0;
    const bundleKeys = saves.map((s) => s.key);
    for (const s of saves) {
      const local = localSave(storage, s.key, bundleKeys);
      if (!local) { writes.push(s); continue; }
      if (local.data === s.data) continue;
      const { code, id } = Saves.parseKey(s.key);
      if (await pickNewer({ name: code, kind: "save", localAt: local.at, backupAt: s.savedAt, exportedAt }, resolveSave)) {
        // An old backup knows only the cartridge code. Put it where the game reads it.
        writes.push(id ? s : { ...s, key: local.key });
      } else kept++;
    }
    return { writes, kept };
  }

  async function mergeStates(store, states, exportedAt, resolveSave) {
    const local = new Map((await store.getAll()).map((r) => [r.key, r.value]));
    const writes = [];
    let kept = 0;
    for (const st of states) {
      const mine = local.get(st.key);
      if (!mine) { writes.push(st); continue; }
      const localAt = Number(mine.savedAt) || 0, backupAt = Number(st.value.savedAt) || 0;
      if (localAt && localAt === backupAt) continue;
      if (await pickNewer({ name: String(mine.romCode || ""), kind: "state", localAt, backupAt, exportedAt }, resolveSave)) writes.push(st);
      else kept++;
    }
    return { writes, kept };
  }

  async function replaceStates(store, records) {
    if (typeof store.replaceAll === "function") return store.replaceAll(records);
    const before = await store.getAll();
    const fill = async (list) => { await store.clear(); for (const r of list) await store.put(r.key, r.value); };
    try { await fill(records); } catch (e) { await fill(before); throw e; }
  }

  // Everything an import may change in localStorage, to put it back when a step fails.
  function snapshotStorage(storage) {
    const keys = ["gbat-vocab", "gbat-entries", "gbat-prefs", "gbat-panel-prefs", "gbat-pair", Saves.TIMES];
    const mine = () => [...keys, ...storageKeys(storage).filter((k) => k.startsWith(SRAM_PREFIX))];
    const before = mine().map((k) => [k, storageGet(storage, k)]);
    return () => {
      for (const k of mine()) storageRemove(storage, k); // first free the space
      for (const [k, v] of before) if (v !== null && v !== undefined) storageSet(storage, k, v);
    };
  }

  // ---- Import (validates first -> never mutates storage on invalid/corrupt input)
  async function importBundle(input, {
    mode = "merge",
    storage = typeof localStorage !== "undefined" ? localStorage : null,
    statesStore,
    defaultPrefs = {},
    preservePairCode = "",
    maxBytes = MAX_BUNDLE_CHARS,
    resolveSave,
  } = {}) {
    if (mode !== "merge" && mode !== "replace") {
      return { ok: false, error: `Invalid import mode: ${String(mode)} (expected "merge" or "replace").` };
    }
    const checked = validateBundle(input, { maxBytes });
    if (!checked.ok) return { ok: false, error: checked.error };
    const { bundle } = checked;
    const warnings = [];
    const store = statesStore !== undefined ? statesStore : createBrowserStatesStore();

    // Ask about every save first. A cancelled or failed question then leaves this device as it was.
    let sram = { writes: bundle.saves.sram, kept: 0 };
    let states = { writes: bundle.saves.states, kept: 0 };
    if (mode === "merge") {
      if (storage) sram = await mergeSaves(storage, bundle.saves.sram, bundle.exportedAt, resolveSave);
      if (store && states.writes.length) {
        try { states = await mergeStates(store, bundle.saves.states, bundle.exportedAt, resolveSave); }
        catch (e) { return { ok: false, error: "Could not read the save states on this device: " + (e && e.message || "IndexedDB error") }; }
      }
    }
    const restore = storage ? snapshotStorage(storage) : () => {};

    // 1) Compute merged/replaced vocab & history in memory
    const curVocab = parseJsonSafe(storageGet(storage, "gbat-vocab"), []);
    const curHistory = parseJsonSafe(storageGet(storage, "gbat-entries"), []);
    const { cards: mergedVocab, vocabAdded, vocabUpdated } = mergeVocabLists(curVocab, bundle.vocab, mode);
    const { entries: nextHistory, historyAdded } = mergeHistoryLists(curHistory, bundle.history, mode);

    // 2) Persist vocab using quota-safe oldest-first thumbnail eviction (never misreport success)
    let finalVocab = mergedVocab;
    if (storage) {
      if (Anki && typeof Anki.persistVocab === "function") {
        const res = Anki.persistVocab(storage, "gbat-vocab", mergedVocab);
        finalVocab = res.cards;
        if (!res.saved) {
          return {
            ok: false,
            error: "Browser storage full: vocabulary could not be saved.",
            warnings,
          };
        }
        if (res.droppedThumbs > 0) {
          warnings.push(`Dropped ${res.droppedThumbs} older screenshot(s) to fit browser storage quota.`);
        }
      } else {
        try { storageSet(storage, "gbat-vocab", JSON.stringify(mergedVocab)); }
        catch { return { ok: false, error: "Browser storage full: vocabulary could not be saved.", warnings }; }
      }
    }

    // 3) Persist dialogue history (isolated from vocab)
    let savedHistory = nextHistory;
    if (storage) {
      try {
        storageSet(storage, "gbat-entries", JSON.stringify(nextHistory));
      } catch {
        warnings.push("Browser storage full: dialogue history could not be saved.");
        savedHistory = parseJsonSafe(storageGet(storage, "gbat-entries"), []);
      }
    }

    // 4) Persist settings (strict allowlist; never touches API keys)
    const curPrefs = parseJsonSafe(storageGet(storage, "gbat-prefs"), {});
    const basePrefs = mode === "replace" ? pickAllowed(defaultPrefs, PREFS_ALLOWLIST) : pickAllowed(curPrefs, PREFS_ALLOWLIST);
    const nextPrefs = { ...migrateLayout(basePrefs), ...migrateLayout(bundle.settings.prefs) };
    let settingsRestored = Object.keys(bundle.settings.prefs).length;
    if (storage) {
      try {
        storageSet(storage, "gbat-prefs", JSON.stringify(nextPrefs));
      } catch {
        warnings.push("Browser storage full: preferences could not be saved.");
        settingsRestored = 0;
      }
    }
    if (bundle.settings.panelPrefs && Object.keys(bundle.settings.panelPrefs).length) {
      const curPanel = mode === "replace" ? {} : pickAllowed(parseJsonSafe(storageGet(storage, "gbat-panel-prefs"), {}), PANEL_PREFS_ALLOWLIST);
      const nextPanel = { ...migrateGloss(curPanel), ...migrateGloss(bundle.settings.panelPrefs) };
      if (storage) {
        try {
          storageSet(storage, "gbat-panel-prefs", JSON.stringify(nextPanel));
          settingsRestored += Object.keys(bundle.settings.panelPrefs).length;
        } catch {
          warnings.push("Browser storage full: panel preferences could not be saved.");
        }
      } else {
        settingsRestored += Object.keys(bundle.settings.panelPrefs).length;
      }
    }
    // Keep active pairing session code consistent when caller preserves it; otherwise restore bundle's code.
    let restoredPairCode = "";
    const activePair = typeof preservePairCode === "string" ? preservePairCode.trim().toUpperCase() : "";
    if (PAIR_CODE_RE.test(activePair)) {
      restoredPairCode = activePair;
      if (storage) {
        try { storageSet(storage, "gbat-pair", activePair); } catch {}
      }
    } else if (bundle.settings.pairCode) {
      restoredPairCode = bundle.settings.pairCode;
      if (storage) {
        try { storageSet(storage, "gbat-pair", restoredPairCode); settingsRestored++; }
        catch {}
      } else {
        settingsRestored++;
      }
    }

    // 5) Game saves. In Replace mode a save that does not fit cancels the import and restores this device.
    let savesRestored = 0;
    const undone = (what) => {
      restore();
      return { ok: false, error: what + " Nothing was changed.", warnings };
    };
    if (storage) {
      if (mode === "replace") {
        for (const k of storageKeys(storage)) if (k.startsWith(SRAM_PREFIX)) storageRemove(storage, k);
        storageRemove(storage, Saves.TIMES);
      }
      for (const s of sram.writes) {
        try {
          storageSet(storage, s.key, s.data);
          Saves.setTime(storage, s.key, s.savedAt); // no date stays "unknown", so a later merge asks
          savesRestored++;
        } catch {
          if (mode === "replace") return undone("Browser storage full: the game saves do not fit.");
          warnings.push(`Could not store SRAM save "${s.key}" (storage quota exceeded).`);
        }
      }
    }

    // 6) Save states (IndexedDB "gba-translator" / "states")
    if (store && typeof store.put === "function") {
      try {
        if (mode === "replace") {
          await replaceStates(store, states.writes);
          savesRestored += states.writes.length;
        } else {
          for (const st of states.writes) {
            await store.put(st.key, st.value);
            savesRestored++;
          }
        }
      } catch (e) {
        const why = e && e.message ? e.message : "IndexedDB error";
        if (mode === "replace") return undone(`Could not store the save states: ${why}.`);
        warnings.push(`Could not store save state(s): ${why}`);
      }
    } else if (bundle.saves.states.length > 0) {
      warnings.push("IndexedDB unavailable: save states were skipped.");
    }

    return {
      ok: true,
      mode,
      vocabAdded,
      vocabUpdated,
      historyAdded,
      settingsRestored,
      savesRestored,
      savesKept: sram.kept + states.kept,
      warnings,
      vocab: finalVocab,
      history: savedHistory,
      prefs: nextPrefs,
      pairCode: restoredPairCode,
      serverSettings: bundle.settings.server || null,
    };
  }

  return {
    SCHEMA_VERSION,
    APP_NAME,
    SRAM_PREFIX,
    IDB_NAME,
    IDB_STORE,
    MAX_BUNDLE_CHARS,
    PAIR_CODE_ALPHABET,
    PAIR_CODE_RE,
    PREFS_ALLOWLIST,
    PANEL_PREFS_ALLOWLIST,
    SERVER_CFG_ALLOWLIST,
    encodeBinaryValue,
    decodeBinaryValue,
    pickAllowed, migrateLayout, dedupeHistory, historyKey,
    createBrowserStatesStore,
    exportBundle,
    validateBundle,
    importBundle,
  };
});
