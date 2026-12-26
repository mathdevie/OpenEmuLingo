// Backup file: words, history, settings, game saves and save states of one device in one JSON file.
// The whole file is checked before anything changes. Then the import is one transaction (see store.js).
// Shared by the browser (window.LingoBackup) and node --test (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./anki.js"), require("./gamepad.js"), require("./store.js"));
  else root.LingoBackup = factory(root.LingoAnki, root.LingoGamepad, root.LingoStore);
})(typeof self !== "undefined" ? self : this, function (Anki, Gamepad, S) {
  "use strict";

  const APP = "OpenEmuLingo";
  const VERSION = 2; // 1 is the file of older releases. It can be imported.
  const MAX_HISTORY = 50;
  const DAY = 864e5;
  const FIRST_DATE = Date.UTC(2000);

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
  const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof ArrayBuffer) && !ArrayBuffer.isView(v);

  const ENUM_SETS = {
    ui: new Set(["en", "es"]),
    src: new Set(["auto", "Japanese", "English", "Spanish", "French", "German", "Italian", "Portuguese", "Korean", "Chinese (Simplified)", "Chinese (Traditional)"]),
    dst: new Set(["Spanish", "English", "Japanese", "French", "German", "Italian", "Portuguese", "Korean", "Chinese (Simplified)", "Chinese (Traditional)"]),
    theme: new Set(["auto", "light", "dark"]),
    panel: new Set(["beside", "below"]),
    gpLayout: new Set(["nintendo", "xbox"]),
    hkTranslate: new Set(Gamepad.HOTKEYS),
    hkReplay: new Set(Gamepad.HOTKEYS),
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

  // ---- Settings: only known names with known values. A key or a password has no name here.
  function sanitizeRoiCustom(v) {
    if (!isObject(v)) return null;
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
    if (!isObject(src)) return out;
    for (const k of allowlist) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      const valid = validateSetting(k, src[k]);
      if (valid !== undefined) out[k] = valid;
    }
    return out;
  }

  // ---- History
  function historyKey(e) {
    const d = e.data;
    const compact = (value) => String(value || "").trim().replace(/\s+/g, " ");
    const text = compact(d.original);
    const speakers = (Array.isArray(d.regions) ? d.regions : []).filter((r) => r?.kind === "speaker").map((r) => compact(r.original));
    return JSON.stringify([e.romId || "", e.src, e.dst, speakers, text || [e.at, d.translation]]);
  }

  // One entry for each line of a game: the checked one, or else the latest.
  function dedupeHistory(entries) {
    const latest = new Map();
    for (const entry of (Array.isArray(entries) ? entries : []).filter((e) => isObject(e?.data))) {
      const key = historyKey(entry), old = latest.get(key);
      if (!old || (entry.checked && !old.checked) || (!entry.checked === !old.checked && entry.at >= old.at)) latest.set(key, entry);
    }
    return [...latest.values()].sort((a, b) => a.at - b.at).slice(-MAX_HISTORY);
  }

  // ---- Settings in localStorage. The page needs them before the database is open.
  const parse = (storage, key) => { try { const v = JSON.parse(storage.getItem(key)); return isObject(v) ? v : {}; } catch { return {}; } };
  function readSettings(storage, server) {
    return {
      prefs: pickAllowed(migrateLayout(parse(storage, "gbat-prefs")), PREFS_ALLOWLIST),
      panelPrefs: pickAllowed(migrateGloss(parse(storage, "gbat-panel-prefs")), PANEL_PREFS_ALLOWLIST),
      server: pickAllowed(server, SERVER_CFG_ALLOWLIST),
    };
  }
  // The settings of an import wait in the database until they are here. Returns those of the server.
  async function applySettings(store, storage) {
    const s = await store.read("meta", "settings");
    if (!s) return null;
    storage.setItem("gbat-prefs", JSON.stringify(migrateLayout({ ...(s.replace ? {} : parse(storage, "gbat-prefs")), ...s.prefs })));
    storage.setItem("gbat-panel-prefs", JSON.stringify(migrateGloss({ ...(s.replace ? {} : parse(storage, "gbat-panel-prefs")), ...s.panelPrefs })));
    await store.write((on) => on("meta").delete("settings"));
    return s.server;
  }

  // ---- Export
  async function exportText(store, storage, server, now = Date.now()) {
    const [saves, states, old, words, history] = await Promise.all([store.all("saves"), store.all("states"), store.all("old"), store.read("lists", "words"), store.read("lists", "history")]);
    // A clock that was wrong leaves an impossible date. Then nobody knows the date.
    const dated = (list) => list.map((r) => (r.at > FIRST_DATE && r.at <= now ? r : { ...r, at: 0 }));
    const text = S.toText({ app: APP, schemaVersion: VERSION, exportedAt: new Date(now).toISOString(), words: dated(words || []), history: dated(history || []),
      settings: readSettings(storage, server), saves: dated(saves), states: dated(states), old: dated(old) });
    readFile(text, now); // a file that cannot be imported is not a backup
    return text;
  }

  // ---- Check of a file. "part" names what is wrong: file, version, words, history, settings, saves or states.
  function readFile(text, now = Date.now()) {
    const need = (ok, part) => { if (!ok) throw Object.assign(new Error("damaged backup: " + part), { part }); };
    let file;
    try { file = S.fromText(text); } catch { need(false, "file"); }
    need(isObject(file) && file.app === APP, "file");
    need(file.schemaVersion === 1 || file.schemaVersion === VERSION, "version");
    const exported = Date.parse(file.exportedAt);
    need(exported > 0, "file");
    const date = (at, part) => {
      need(at === undefined || at === 0 || (Number.isFinite(at) && at > FIRST_DATE && at <= exported + DAY), part);
      return at || 0;
    };
    const list = (v, part) => { need(Array.isArray(v) && v.every(isObject), part); return v; };
    const old = file.schemaVersion === 1;

    const words = list(old ? file.vocab : file.words, "words").map((w) => {
      need(typeof w.term === "string" && w.term.trim(), "words");
      return Anki.normalizeCard({ ...w, at: date(w.at, "words") });
    });
    const history = list(file.history, "history").map((e, i, all) => {
      need(isObject(e.data), "history");
      const text = (v, other) => (typeof v === "string" ? v.slice(0, 60) : other);
      return { at: date(e.at, "history") || exported - all.length + i, src: text(e.src, "auto"), dst: text(e.dst, "English"),
        ...(e.romId ? { romId: text(e.romId, "") } : {}), ...(e.checked === true ? { checked: true } : {}), data: e.data };
    });
    need(isObject(file.settings) && ["prefs", "panelPrefs", "server"].every((k) => file.settings[k] === undefined || isObject(file.settings[k])), "settings");
    const { prefs, panelPrefs, server } = file.settings;
    const settings = { prefs: pickAllowed(prefs, PREFS_ALLOWLIST), panelPrefs: pickAllowed(panelPrefs, PANEL_PREFS_ALLOWLIST),
      server: pickAllowed(server, SERVER_CFG_ALLOWLIST) };

    // Names and dates of a record, then its content.
    const game = (r, part) => {
      need(typeof r.code === "string" && r.code.length <= 4 && (r.name === undefined || typeof r.name === "string"), part);
      return { code: r.code, name: r.name || "", at: date(r.at, part) };
    };
    const bytes = (v) => {
      const data = v instanceof Uint8Array ? S.cleanSave(v) : null;
      need(data, "saves");
      return data;
    };
    const state = (v) => { need(S.isState(v), "states"); return v; };
    let found;
    if (old) {
      need(isObject(file.saves), "saves");
      const sram = list(file.saves.sram, "saves").map((s) => {
        need(typeof s.key === "string" && s.key.startsWith(S.OLD_PREFIX), "saves");
        let data;
        try { data = S.strictBytes(s.data, s.byteLength); } catch { need(false, "saves"); }
        return { key: s.key, at: date(s.savedAt, "saves"), data: bytes(data) };
      });
      const states = list(file.saves.states, "states").map((s) => {
        need(typeof s.key === "string" && isObject(s.data), "states");
        const { savedAt, ...data } = s.data;
        return { key: s.key, at: date(savedAt, "states"), state: state(data) };
      });
      need(new Set(sram.map((s) => s.key)).size === sram.length, "saves");
      need(new Set(states.map((s) => s.key)).size === states.length, "states");
      found = S.sortOld(sram.filter((s) => !S.isBlank(s.data)), states);
    } else {
      const id = (r, part) => { need(S.FULL_ID.test(r.id), part); return r.id; };
      found = {
        saves: list(file.saves, "saves").map((r) => ({ id: id(r, "saves"), ...game(r, "saves"), data: bytes(r.data) })),
        states: list(file.states, "states").map((r) => ({ id: id(r, "states"), ...game(r, "states"), state: state(r.state) })),
        old: list(file.old, "saves").map((r) => {
          const { name, ...rest } = game(r, "saves");
          need(r.kind === "save" || (r.kind === "state" && typeof r.fp === "string"), "saves");
          return r.kind === "save" ? { kind: r.kind, ...rest, data: bytes(r.data) } : { kind: r.kind, ...rest, fp: r.fp, state: state(r.state) };
        }),
      };
      need(found.saves.every((r) => !S.isBlank(r.data)), "saves");
    }
    for (const part of ["saves", "states"]) need(new Set(found[part].map((r) => r.id)).size === found[part].length, part);
    // Without a clock that both devices agree on, the dates say nothing about which save is newer.
    return { words, history, settings, ...found, comparable: exported <= now + DAY };
  }

  // ---- Import
  // choose(part, mine, theirs): asked when the dates cannot decide. True takes the one of the backup.
  async function importText(store, text, { replace = false, choose = async () => false, now = Date.now() } = {}) {
    const file = readFile(text, now);
    const put = { saves: [], states: [] };
    const revs = new Map();
    let kept = 0;
    for (const part of ["saves", "states"]) {
      for (const theirs of file[part]) {
        const mine = await store.read(part, theirs.id);
        if (part === "saves") revs.set(theirs.id, mine?.rev || 0);
        if (mine && !replace) {
          if (part === "saves" && mine.data.length !== theirs.data.length) throw Object.assign(new Error("another save type"), { part });
          const content = (r) => (part === "saves" ? r.data : r.state);
          if (S.same(content(mine), content(theirs))) continue;
          const decided = file.comparable && mine.at && theirs.at && mine.at !== theirs.at;
          if (!(decided ? theirs.at > mine.at : await choose(part, mine, theirs) === true)) { kept++; continue; }
        }
        put[part].push(theirs);
      }
    }
    const [myWords, myHistory] = replace ? [[], []] : [await store.read("lists", "words") || [], await store.read("lists", "history") || []];
    const known = new Set(myWords.map(Anki.cardKey));
    const added = file.words.filter((w) => !known.has(Anki.cardKey(w)) && known.add(Anki.cardKey(w)));
    const history = dedupeHistory([...myHistory, ...file.history]);
    await store.write((on) => {
      if (replace) {
        for (const name of ["saves", "states", "old", "meta"]) on(name).clear();
        on("meta").put(store.tab, "tab");
        on("meta").put(true, "copied");
      }
      for (const r of put.saves) on("saves").put({ ...r, rev: revs.get(r.id) + 1 }, r.id);
      for (const r of put.states) on("states").put(r, r.id);
      for (const o of file.old) on("old").put(o, S.oldKey(o));
      on("lists").put(Anki.capVocab([...added, ...myWords]), "words");
      on("lists").put(history, "history");
      on("meta").put({ ...file.settings, replace }, "settings");
    });
    return { words: added.length, history: history.length - (replace ? 0 : dedupeHistory(myHistory).length), saves: put.saves.length + put.states.length + file.old.length, kept };
  }

  return { pickAllowed, PREFS_ALLOWLIST, PANEL_PREFS_ALLOWLIST, migrateLayout, migrateGloss, historyKey, dedupeHistory, readSettings, applySettings, exportText, readFile, importText };
});
