const { test } = require("node:test");
const assert = require("node:assert/strict");
const Backup = require("../public/backup.js");
const Anki = require("../public/anki.js");

function makeStorage(initial = {}, { maxValueChars = Infinity } = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      const s = String(v);
      if (s.length > maxValueChars) throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" });
      map.set(k, s);
    },
    removeItem(k) { map.delete(k); },
    snapshot() { return Object.fromEntries(map.entries()); },
  };
}

function makeStatesStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    async getAll() { return [...map.entries()].map(([key, value]) => ({ key, value })); },
    async put(key, value) { map.set(key, value); },
    async replaceAll(records) { map.clear(); for (const r of records) map.set(r.key, r.value); },
    get(key) { return map.get(key); },
    keys() { return [...map.keys()].sort(); },
  };
}

const TINY_JPG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]).toString("base64");
const SRAM_BYTES = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04]);
const SRAM_B64 = SRAM_BYTES.toString("base64");

test("exportBundle + importBundle round-trips vocab, history, settings, SRAM, and binary IndexedDB save states", async () => {
  const srcStorage = makeStorage({
    "gbat-vocab": JSON.stringify([
      { term: "岛屿", reading: "dǎo yǔ", meaning: "island", example: "这个岛屿很美。", exampleTr: "This island is beautiful.", screenshot: TINY_JPG, at: 1001 },
      { term: "船长", reading: "chuán zhǎng", meaning: "captain", at: 1002 },
    ]),
    "gbat-entries": JSON.stringify([
      { at: 1001, src: "Chinese (Simplified)", dst: "English", data: { original: "这个岛屿很美。", translation: "This island is beautiful.", regions: [] } },
    ]),
    "gbat-prefs": JSON.stringify({
      ui: "es", dst: "English", speed: 2, roiPreset: "bottom", roiCustom: { x: 4, y: 100, w: 232, h: 56 },
      acUrl: "http://192.168.1.20:8765", acDeck: "ThorDeck", acModel: "Basic",
      gpLayout: "nintendo", hkTranslate: "L2", hkReplay: "R2",
    }),
    "gbat-panel-prefs": JSON.stringify({ zh: "zhuyin", tones: true, text: 1.25 }),
    "gbat-pair": "K7QM2P",
    "com.endrift.gbajs.AGB1": SRAM_B64,
  });
  const saveStateObj = {
    version: 1,
    romCode: "AGB1",
    savedAt: 1700000123456,
    state: {
      mmu: { ram: new Uint16Array([0x1234, 0xabcd, 0x00ff]), iram: new Uint16Array([7, 8]) },
      video: { vram: new Uint8Array([1, 2, 3, 4]), buf: new Uint8Array([9, 10]).buffer },
    },
  };
  const srcStates = makeStatesStore({ "romA:manual": saveStateObj });

  const bundle = await Backup.exportBundle({
    storage: srcStorage,
    statesStore: srcStates,
    serverConfig: { provider: "gemini", geminiModel: "gemini-3.5-flash-lite", ttsModel: "gemini-3.8-flash-lite-tts", ttsVoice: "Puck" },
    now: () => "2026-12-26T04:00:00.000Z",
  });

  assert.equal(bundle.schemaVersion, 1);
  assert.equal(bundle.app, "OpenEmuLingo");
  assert.equal(bundle.exportedAt, "2026-12-26T04:00:00.000Z");
  assert.equal(bundle.vocab.length, 2);
  assert.equal(bundle.vocab[0].screenshot, TINY_JPG);
  assert.equal(bundle.history.length, 1);
  assert.equal(bundle.settings.prefs.roiPreset, "bottom");
  assert.equal(bundle.settings.prefs.acDeck, "ThorDeck");
  assert.equal(bundle.settings.panelPrefs.zh, "zhuyin");
  assert.equal(bundle.settings.pairCode, "K7QM2P");
  assert.deepEqual(bundle.settings.server, {
    provider: "gemini", geminiModel: "gemini-3.5-flash-lite", ttsModel: "gemini-3.8-flash-lite-tts", ttsVoice: "Puck",
  });
  assert.equal(bundle.saves.sram.length, 1);
  assert.equal(bundle.saves.sram[0].key, "com.endrift.gbajs.AGB1");
  assert.equal(bundle.saves.sram[0].byteLength, SRAM_BYTES.length);
  assert.equal(bundle.saves.sram[0].data, SRAM_B64);
  assert.equal(bundle.saves.states.length, 1);
  assert.equal(bundle.saves.states[0].key, "romA:manual");
  assert.equal(bundle.saves.states[0].byteLength, 3 * 2 + 2 * 2 + 4 + 2);

  // Import into a brand-new origin (empty storage + empty IndexedDB)
  const jsonText = JSON.stringify(bundle);
  const dstStorage = makeStorage();
  const dstStates = makeStatesStore();
  const res = await Backup.importBundle(jsonText, { mode: "merge", storage: dstStorage, statesStore: dstStates });
  assert.equal(res.ok, true);
  assert.equal(res.vocabAdded, 2);
  assert.equal(res.vocabUpdated, 0);
  assert.equal(res.historyAdded, 1);
  assert.equal(res.savesRestored, 2);
  assert.equal(res.warnings.length, 0);

  assert.equal(JSON.parse(dstStorage.getItem("gbat-vocab")).length, 2);
  assert.equal(JSON.parse(dstStorage.getItem("gbat-vocab"))[0].screenshot, TINY_JPG);
  assert.equal(JSON.parse(dstStorage.getItem("gbat-entries")).length, 1);
  assert.equal(JSON.parse(dstStorage.getItem("gbat-prefs")).acDeck, "ThorDeck");
  assert.equal(JSON.parse(dstStorage.getItem("gbat-panel-prefs")).zh, "zhuyin");
  assert.equal(dstStorage.getItem("gbat-pair"), "K7QM2P");
  assert.equal(dstStorage.getItem("com.endrift.gbajs.AGB1"), SRAM_B64);

  const restoredState = dstStates.get("romA:manual");
  assert.equal(restoredState.romCode, "AGB1");
  assert.ok(restoredState.state.mmu.ram instanceof Uint16Array);
  assert.deepEqual([...restoredState.state.mmu.ram], [0x1234, 0xabcd, 0x00ff]);
  assert.ok(restoredState.state.video.vram instanceof Uint8Array);
  assert.deepEqual([...restoredState.state.video.vram], [1, 2, 3, 4]);
  assert.ok(restoredState.state.video.buf instanceof ArrayBuffer);
  assert.deepEqual([...new Uint8Array(restoredState.state.video.buf)], [9, 10]);
});

test("exportBundle and importBundle strictly exclude API keys, tokens, passwords, and secrets", async () => {
  const SECRET = "AIzaFAKE_NEVER_EXPORT_000000000000000";
  const storage = makeStorage({
    "gbat-gemini-key": SECRET,
    "gbat-prefs": JSON.stringify({
      ui: "en",
      geminiApiKey: SECRET,
      apiKey: "tok_secret_123",
      password: "hunter2",
      authToken: "bearer_xyz",
      keys: true, // non-secret keyboard-bar toggle MUST remain allowed
    }),
    "gbat-vocab": "[]",
    "gbat-entries": "[]",
  });
  const bundle = await Backup.exportBundle({
    storage,
    statesStore: makeStatesStore(),
    serverConfig: { provider: "gemini", geminiApiKey: SECRET, envKey: true, ttsVoice: "Kore" },
  });
  const serialized = JSON.stringify(bundle);
  assert.equal(serialized.includes(SECRET), false);
  assert.equal(serialized.includes("tok_secret_123"), false);
  assert.equal(serialized.includes("hunter2"), false);
  assert.equal(serialized.includes("bearer_xyz"), false);
  assert.equal(bundle.settings.prefs.keys, true);
  assert.equal("geminiApiKey" in bundle.settings.prefs, false);
  assert.equal("geminiApiKey" in bundle.settings.server, false);

  // Importing a crafted bundle containing secret keys strips them and never touches gbat-gemini-key
  const dstStorage = makeStorage({ "gbat-gemini-key": "EXISTING_LOCAL_KEY" });
  const crafted = {
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [],
    history: [],
    settings: { prefs: { ui: "es", geminiApiKey: "INJECTED", token: "INJECTED" } },
    saves: { sram: [], states: [] },
  };
  const res = await Backup.importBundle(crafted, { storage: dstStorage, statesStore: makeStatesStore() });
  assert.equal(res.ok, true);
  assert.equal(dstStorage.getItem("gbat-gemini-key"), "EXISTING_LOCAL_KEY");
  const savedPrefs = JSON.parse(dstStorage.getItem("gbat-prefs"));
  assert.equal(savedPrefs.ui, "es");
  assert.equal("geminiApiKey" in savedPrefs, false);
  assert.equal("token" in savedPrefs, false);
});

test("validateBundle and importBundle reject invalid/corrupt files without mutating existing storage", async () => {
  const existingStorage = makeStorage({
    "gbat-vocab": JSON.stringify([{ term: "existing", meaning: "safe", at: 1 }]),
    "gbat-entries": JSON.stringify([{ at: 1, src: "auto", dst: "English", data: { original: "hi", translation: "hi" } }]),
    "gbat-prefs": JSON.stringify({ ui: "en", dst: "Spanish" }),
    "com.endrift.gbajs.SAFE": SRAM_B64,
  });
  const existingStates = makeStatesStore({ "safe:manual": { version: 1, romCode: "SAFE", state: {} } });
  const beforeSnap = existingStorage.snapshot();

  const badInputs = [
    "",
    "{not json",
    "[]",
    JSON.stringify({ schemaVersion: 1, app: "OtherApp", vocab: [], history: [] }),
    JSON.stringify({ schemaVersion: 99, app: "OpenEmuLingo", vocab: [], history: [] }),
    JSON.stringify({ schemaVersion: 1, app: "OpenEmuLingo", vocab: "not-array", history: [] }),
    JSON.stringify({ schemaVersion: 1, app: "OpenEmuLingo", vocab: [{ meaning: "no term" }], history: [] }),
    JSON.stringify({ schemaVersion: 1, app: "OpenEmuLingo", vocab: [], history: [{ at: 1 }] }),
    // Attempt to write non-SRAM key via saves.sram (security guard)
    JSON.stringify({
      schemaVersion: 1, app: "OpenEmuLingo", vocab: [], history: [],
      saves: { sram: [{ key: "gbat-gemini-key", encoding: "base64", data: SRAM_B64 }], states: [] },
    }),
    // Corrupt base64 / mismatched byteLength in SRAM
    JSON.stringify({
      schemaVersion: 1, app: "OpenEmuLingo", vocab: [], history: [],
      saves: { sram: [{ key: "com.endrift.gbajs.BAD1", encoding: "base64", byteLength: 999, data: SRAM_B64 }], states: [] },
    }),
    // Unaligned Uint16Array byteLength in save state
    JSON.stringify({
      schemaVersion: 1, app: "OpenEmuLingo", vocab: [], history: [],
      saves: {
        sram: [],
        states: [{ key: "bad:manual", data: { ram: { __bin: "Uint16Array", encoding: "base64", byteLength: 3, data: Buffer.from([1, 2, 3]).toString("base64") } } }],
      },
    }),
  ];

  for (const bad of badInputs) {
    const res = await Backup.importBundle(bad, { mode: "replace", storage: existingStorage, statesStore: existingStates });
    assert.equal(res.ok, false, `Expected failure for input: ${bad.slice(0, 60)}`);
    assert.ok(typeof res.error === "string" && res.error.length > 0);
  }
  // Size cap rejection
  const tooBig = await Backup.importBundle(JSON.stringify({ schemaVersion: 1, app: "OpenEmuLingo", vocab: [], history: [] }), {
    storage: existingStorage, statesStore: existingStates, maxBytes: 10,
  });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.error, /maximum allowed size/i);

  // Verify ZERO mutation across all rejected imports
  assert.deepEqual(existingStorage.snapshot(), beforeSnap);
  assert.deepEqual(existingStates.keys(), ["safe:manual"]);
});

test("importBundle Merge vs Replace semantics for vocab, history, settings, and saves", async () => {
  const incoming = {
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [
      { term: "岛屿", reading: "dǎo yǔ", meaning: "island", example: "岛屿例句", at: 20 },
      { term: "新词", meaning: "new word", screenshot: TINY_JPG, at: 21 },
    ],
    history: [
      { at: 10, src: "auto", dst: "English", data: { original: "line1", translation: "t1" } }, // duplicate of existing
      { at: 20, src: "auto", dst: "English", data: { original: "line2", translation: "t2" } }, // new
    ],
    settings: { prefs: { dst: "Japanese", roiPreset: "top" } },
    saves: {
      sram: [{ key: "com.endrift.gbajs.NEW1", encoding: "base64", byteLength: SRAM_BYTES.length, data: SRAM_B64 }],
      states: [{ key: "newRom:manual", data: { version: 1, romCode: "NEW1", state: {} } }],
    },
  };

  // 1) MERGE mode: preserves existing richer thumbnail & other game saves, enriches missing fields, deduplicates history
  const mergeStorage = makeStorage({
    "gbat-vocab": JSON.stringify([{ term: "岛屿", meaning: "island", screenshot: TINY_JPG, at: 10 }]),
    "gbat-entries": JSON.stringify([{ at: 10, src: "auto", dst: "English", data: { original: "line1", translation: "t1" } }]),
    "gbat-prefs": JSON.stringify({ ui: "es", dst: "English", speed: 2 }),
    "com.endrift.gbajs.OLD1": SRAM_B64,
  });
  const mergeStates = makeStatesStore({ "oldRom:manual": { version: 1, romCode: "OLD1", state: {} } });

  const mRes = await Backup.importBundle(incoming, { mode: "merge", storage: mergeStorage, statesStore: mergeStates });
  assert.equal(mRes.ok, true);
  assert.equal(mRes.vocabAdded, 1); // 新词
  assert.equal(mRes.vocabUpdated, 1); // 岛屿 gained reading & example
  assert.equal(mRes.historyAdded, 1); // line2 only
  assert.equal(mRes.savesRestored, 2);

  const mergedVocab = JSON.parse(mergeStorage.getItem("gbat-vocab"));
  assert.equal(mergedVocab.length, 2);
  const island = mergedVocab.find((v) => v.term === "岛屿");
  assert.equal(island.screenshot, TINY_JPG); // existing richer thumbnail preserved!
  assert.equal(island.reading, "dǎo yǔ"); // missing field enriched!
  assert.equal(island.example, "岛屿例句");
  assert.equal(JSON.parse(mergeStorage.getItem("gbat-entries")).length, 2);
  const mergedPrefs = JSON.parse(mergeStorage.getItem("gbat-prefs"));
  assert.equal(mergedPrefs.ui, "es"); // existing pref preserved
  assert.equal(mergedPrefs.speed, 2);
  assert.equal(mergedPrefs.dst, "Japanese"); // imported pref applied
  assert.equal(mergeStorage.getItem("com.endrift.gbajs.OLD1"), SRAM_B64); // other game untouched
  assert.equal(mergeStorage.getItem("com.endrift.gbajs.NEW1"), SRAM_B64);
  assert.deepEqual(mergeStates.keys(), ["newRom:manual", "oldRom:manual"]);

  // 2) REPLACE mode: overwrites vocab, history, settings (from defaults), SRAM, and save states
  const replaceStorage = makeStorage({
    "gbat-vocab": JSON.stringify([{ term: "oldOnly", meaning: "gone", at: 1 }]),
    "gbat-entries": JSON.stringify([{ at: 1, src: "auto", dst: "English", data: { original: "old", translation: "old" } }]),
    "gbat-prefs": JSON.stringify({ ui: "es", speed: 3 }),
    "com.endrift.gbajs.OLD1": SRAM_B64,
  });
  const replaceStates = makeStatesStore({ "oldRom:manual": { version: 1, romCode: "OLD1", state: {} } });

  const rRes = await Backup.importBundle(incoming, {
    mode: "replace",
    storage: replaceStorage,
    statesStore: replaceStates,
    defaultPrefs: { ui: "en", speed: 1, dst: "Spanish" },
  });
  assert.equal(rRes.ok, true);
  assert.equal(rRes.vocabAdded, 2);
  assert.equal(rRes.vocabUpdated, 0);
  assert.equal(rRes.historyAdded, 2);
  assert.equal(JSON.parse(replaceStorage.getItem("gbat-vocab")).some((v) => v.term === "oldOnly"), false);
  assert.equal(JSON.parse(replaceStorage.getItem("gbat-entries")).length, 2);
  const replacedPrefs = JSON.parse(replaceStorage.getItem("gbat-prefs"));
  assert.equal(replacedPrefs.ui, "en"); // reset to defaultPrefs
  assert.equal(replacedPrefs.speed, 1);
  assert.equal(replacedPrefs.dst, "Japanese");
  assert.equal(replaceStorage.getItem("com.endrift.gbajs.OLD1"), null); // old SRAM removed
  assert.equal(replaceStorage.getItem("com.endrift.gbajs.NEW1"), SRAM_B64);
  assert.deepEqual(replaceStates.keys(), ["newRom:manual"]); // old state cleared
});

test("importBundle uses quota-safe vocab persistence and never misreports success when storage is full", async () => {
  const bundle = {
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [
      { term: "newest", meaning: "1", screenshot: TINY_JPG, at: 2 },
      { term: "oldest", meaning: "2", screenshot: TINY_JPG, at: 1 },
    ],
    history: [],
    settings: { prefs: {} },
    saves: { sram: [], states: [] },
  };
  // 1) Tight quota: fits 1 screenshot + 2 text cards -> drops oldest screenshot and reports warning
  const oneThumbLen = JSON.stringify([
    Anki.normalizeCard(bundle.vocab[0]),
    { ...Anki.normalizeCard(bundle.vocab[1]), screenshot: undefined },
  ]).length;
  const tightStorage = makeStorage({}, { maxValueChars: oneThumbLen + 5 });
  const tightRes = await Backup.importBundle(bundle, { storage: tightStorage, statesStore: makeStatesStore() });
  assert.equal(tightRes.ok, true);
  assert.equal(tightRes.warnings.length, 1);
  assert.match(tightRes.warnings[0], /Dropped 1 older screenshot/);

  // 2) Full storage: even text-only vocab fails -> returns ok: false (never misreports success)
  const fullStorage = makeStorage({}, { maxValueChars: 10 });
  const fullRes = await Backup.importBundle(bundle, { storage: fullStorage, statesStore: makeStatesStore() });
  assert.equal(fullRes.ok, false);
  assert.match(fullRes.error, /storage full/i);
});

test("importBundle keeps gbat-pair and active pairCode consistent via preservePairCode (Nit #1)", async () => {
  const incoming = {
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [],
    history: [],
    settings: { prefs: { ui: "en" }, pairCode: "K7QM2P" },
    saves: { sram: [], states: [] },
  };

  // 1) Active session code "B8JK3R" preserved -> localStorage["gbat-pair"] stays "B8JK3R" (no divergence from live SSE session)
  const liveStorage = makeStorage({ "gbat-pair": "B8JK3R" });
  const liveRes = await Backup.importBundle(incoming, {
    mode: "replace",
    storage: liveStorage,
    statesStore: makeStatesStore(),
    preservePairCode: "B8JK3R",
  });
  assert.equal(liveRes.ok, true);
  assert.equal(liveRes.pairCode, "B8JK3R");
  assert.equal(liveStorage.getItem("gbat-pair"), "B8JK3R");

  // 2) No active session code -> bundle's pairCode "K7QM2P" is restored cleanly
  const coldStorage = makeStorage();
  const coldRes = await Backup.importBundle(incoming, {
    mode: "merge",
    storage: coldStorage,
    statesStore: makeStatesStore(),
    preservePairCode: "",
  });
  assert.equal(coldRes.ok, true);
  assert.equal(coldRes.pairCode, "K7QM2P");
  assert.equal(coldStorage.getItem("gbat-pair"), "K7QM2P");
});

test("pickAllowed validates enums, numeric ranges, ROI bounds, and URL shapes on import (Nit #2)", async () => {
  const dirtyPrefs = {
    ui: "fr", // invalid enum (only en/es)
    src: "Klingon", // invalid enum
    dst: "English", // valid
    theme: "neon", // invalid enum
    panel: "floating", // invalid enum
    gpLayout: "atari", // invalid enum
    hkTranslate: "Z99", // invalid enum
    hkReplay: "R2", // valid
    tts: "whisper", // invalid enum
    zh: "bopomofo", // invalid enum
    ja: "kanji", // invalid enum
    roiPreset: "diagonal", // invalid enum
    roiCustom: { x: -10, y: 0, w: 300, h: 10 }, // out of 240x160 bounds
    speed: 99, // out of allowed speed set
    text: -5, // out of [0.5, 2] range
    sound: "yes", // wrong type (must be boolean)
    tones: true, // valid boolean
    acUrl: "javascript:alert(1)", // dangerous non-http(s) URL
    acDeck: "   ", // blank string
    acModel: "Basic\nInjected", // control char rejected
  };
  const clean = Backup.pickAllowed(dirtyPrefs, Backup.PREFS_ALLOWLIST);
  assert.deepEqual(clean, { dst: "English", hkReplay: "R2", tones: true });

  // Also test non-URL strings, file:// URLs, and NaN/Infinity
  const badUrls = Backup.pickAllowed({ acUrl: "not-a-url", speed: Infinity, text: NaN }, Backup.PREFS_ALLOWLIST);
  assert.deepEqual(badUrls, {});
  const fileUrl = Backup.pickAllowed({ acUrl: "file:///etc/passwd" }, Backup.PREFS_ALLOWLIST);
  assert.deepEqual(fileUrl, {});
  const goodUrl = Backup.pickAllowed({ acUrl: "http://192.168.1.20:8765", speed: 2, text: 1.25, roiCustom: { x: 8, y: 96, w: 224, h: 60 } }, Backup.PREFS_ALLOWLIST);
  assert.deepEqual(goodUrl, { acUrl: "http://192.168.1.20:8765", speed: 2, text: 1.25, roiCustom: { x: 8, y: 96, w: 224, h: 60 } });

  // Invalid values in an imported bundle fall back safely to existing/default prefs without writing raw junk to localStorage
  const storage = makeStorage({ "gbat-prefs": JSON.stringify({ ui: "es", speed: 1, text: 1, roiPreset: "bottom", acUrl: "http://127.0.0.1:8765" }) });
  const res = await Backup.importBundle({
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [],
    history: [],
    settings: {
      prefs: dirtyPrefs,
      server: { provider: "openai", geminiModel: "bad model with spaces", ttsVoice: "123invalid" },
    },
    saves: { sram: [], states: [] },
  }, { mode: "merge", storage, statesStore: makeStatesStore() });
  assert.equal(res.ok, true);
  const stored = JSON.parse(storage.getItem("gbat-prefs"));
  assert.equal(stored.ui, "es");
  assert.equal(stored.speed, 1);
  assert.equal(stored.text, 1);
  assert.equal(stored.roiPreset, "bottom");
  assert.equal(stored.acUrl, "http://127.0.0.1:8765");
  assert.equal(stored.dst, "English");
  assert.deepEqual(res.serverSettings, {});
});

test("backup import preserves hkTranslate/hkReplay HOME and enforces server CODE_ALPHABET on pairCode (bbf945b Low #1 & Nit #1)", async () => {
  const { CODE_ALPHABET } = require("../lib/sessions.js");
  const Gamepad = require("../public/gamepad.js");

  // Low #1: "HOME" (and every LingoGamepad.HOTKEYS value) survives backup import for hkTranslate & hkReplay
  assert.ok(Gamepad.HOTKEYS.includes("HOME"));
  const homeStorage = makeStorage();
  const homeRes = await Backup.importBundle({
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [],
    history: [],
    settings: { prefs: { hkTranslate: "HOME", hkReplay: "HOME" } },
    saves: { sram: [], states: [] },
  }, { mode: "merge", storage: homeStorage, statesStore: makeStatesStore() });
  assert.equal(homeRes.ok, true);
  const homePrefs = JSON.parse(homeStorage.getItem("gbat-prefs"));
  assert.equal(homePrefs.hkTranslate, "HOME");
  assert.equal(homePrefs.hkReplay, "HOME");

  // Nit #1: PAIR_CODE_ALPHABET matches lib/sessions.js CODE_ALPHABET (no 0/O, 1/I/L)
  assert.equal(Backup.PAIR_CODE_ALPHABET, CODE_ALPHABET);
  for (const badCode of ["LLLLLL", "KL7M2P", "I23456", "O23456", "023456", "123456", "K7QM"]) {
    assert.equal(Backup.PAIR_CODE_RE.test(badCode), false, `expected ${badCode} rejected`);
    const st = makeStorage();
    const res = await Backup.importBundle({
      schemaVersion: 1,
      app: "OpenEmuLingo",
      vocab: [],
      history: [],
      settings: { prefs: {}, pairCode: badCode },
      saves: { sram: [], states: [] },
    }, { mode: "merge", storage: st, statesStore: makeStatesStore() });
    assert.equal(res.ok, true);
    assert.equal(res.pairCode, "");
    assert.equal(st.getItem("gbat-pair"), null);
    assert.equal(res.settingsRestored, 0);
  }

  // Valid code using only CODE_ALPHABET characters is accepted & persisted
  const okStorage = makeStorage();
  const okRes = await Backup.importBundle({
    schemaVersion: 1,
    app: "OpenEmuLingo",
    vocab: [],
    history: [],
    settings: { prefs: {}, pairCode: "K7QM2P" },
    saves: { sram: [], states: [] },
  }, { mode: "merge", storage: okStorage, statesStore: makeStatesStore() });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.pairCode, "K7QM2P");
  assert.equal(okStorage.getItem("gbat-pair"), "K7QM2P");
  assert.equal(okRes.settingsRestored, 1);
});

test("lookup saves the captured sentence and media and keeps different readings through v1 imports", async () => {
  const word = { w: "行", r: "xíng" };
  const region = { original: "行吗？", translation: "Is that OK?", words: [word, { w: "吗", r: "ma" }] };
  const entry = { src: "auto", data: { detectedLanguage: "Chinese (Simplified)" }, thumb: TINY_JPG, audioVoice: "Puck" };
  const item = Anki.gameCard(word, region, entry, { meaning: "OK", examples: [{ text: "Made up", translation: "Other" }] });
  const audioRequests = [];
  const deck = await Anki.buildAnkiBundle([item], { fetchAudio: async (req) => {
    audioRequests.push(req);
    return { type: "audio/wav", bytes: new Uint8Array([1, 2, 3]) };
  } });
  assert.deepEqual(audioRequests, [{ text: region.original, voice: "Puck", language: entry.data.detectedLanguage }]);
  assert.match(deck.tsv, /行吗？<br>xíng ma/);
  assert.doesNotMatch(deck.tsv, /Made up/);
  assert.equal(deck.media.length, 2);
  const other = { term: word.w, reading: "háng", meaning: "row" };
  const legacy = { term: "车", example: "old", at: 123 };
  assert.notEqual(Anki.cardKey(item), Anki.cardKey(other));
  const bundle = await Backup.exportBundle({
    storage: makeStorage({ "gbat-vocab": JSON.stringify([item, other, legacy]) }), statesStore: makeStatesStore(),
  });
  assert.equal(bundle.schemaVersion, 1);
  for (const mode of ["merge", "replace"]) {
    const storage = makeStorage({ "gbat-vocab": JSON.stringify([other]) });
    await Backup.importBundle(JSON.stringify(bundle), { mode, storage, statesStore: makeStatesStore() });
    const cards = JSON.parse(storage.getItem("gbat-vocab"));
    assert.equal(cards.length, 3);
    const saved = cards.find((v) => v.reading === word.r);
    assert.equal(saved.example, region.original);
    assert.equal(saved.exampleTr, region.translation);
    assert.equal(saved.exampleReading, "xíng ma");
    assert.equal(saved.screenshot, TINY_JPG);
    assert.equal(saved.audioText, region.original);
    assert.equal(saved.audioVoice, "Puck");
    assert.equal(cards.find((v) => v.term === legacy.term).example, "old");
  }
});

test("duplicate lines keep the latest complete capture and remain separate across games, speakers and languages", async () => {
  const first = { at: 1, romId: "one", src: "Japanese", dst: "English", data: { original: "A  B", translation: "old" } };
  const last = { ...first, at: 8, data: { original: "A B", translation: "new" } };
  const entries = [last, { ...first, at: 2, dst: "French" }, { ...first, at: 3, romId: "two" },
    { ...first, at: 4, data: { ...first.data, regions: [{ kind: "speaker", original: "Name" }] } }, first];
  assert.deepEqual(Backup.dedupeHistory(entries).map((e) => e.at), [2, 3, 4, 8]);
  const bundle = await Backup.exportBundle({
    storage: makeStorage({ "gbat-entries": JSON.stringify(entries) }), statesStore: makeStatesStore(),
  });
  const storage = makeStorage({ "gbat-entries": JSON.stringify([first]) });
  await Backup.importBundle(JSON.stringify(bundle), { mode: "merge", storage, statesStore: makeStatesStore() });
  const history = JSON.parse(storage.getItem("gbat-entries"));
  assert.equal(history.length, 4);
  assert.equal(history.at(-1).data.translation, "new");
});

test("learning settings accept booleans only and never restore a conversation from preferences", () => {
  const settings = { context: true, waitText: false, originalFirst: true };
  assert.deepEqual(Backup.pickAllowed({ ...settings, conversation: ["older"] }, Backup.PREFS_ALLOWLIST), settings);
  assert.deepEqual(Backup.pickAllowed({ context: "false", waitText: 0, originalFirst: {} }, Backup.PREFS_ALLOWLIST), {});
});

test("M1 old visible defaults migrate on startup and import, explicit settings and Automatic round-trip", async () => {
  const legacy = { touch: true, side: true };
  const migrated = Backup.migrateLayout(legacy);
  assert.deepEqual(migrated, { touch: null, side: null, layoutVersion: 1, glossDefault: 1 });
  assert.equal(Backup.migrateLayout({ side: false }).side, false);
  assert.equal(Backup.migrateLayout({ ...migrated, touch: true }).touch, true);
  const storage = makeStorage();
  const statesStore = makeStatesStore();
  const bundle = await Backup.exportBundle({ storage, statesStore });
  bundle.settings.prefs = legacy;
  for (const mode of ["merge", "replace"]) {
    const imported = await Backup.importBundle(bundle, { mode, storage, statesStore });
    assert.deepEqual(imported.prefs, migrated);
  }
  storage.setItem("gbat-prefs", JSON.stringify({ ...migrated, side: true }));
  const saved = await Backup.exportBundle({ storage, statesStore });
  const result = await Backup.importBundle(saved, { storage, statesStore });
  assert.deepEqual(result.prefs, { ...migrated, side: true });
});

test("M3 normal captures cannot downgrade a checked line, including after backup restore", async () => {
  const checked = { at: 1, checked: true, romId: "game", src: "auto", dst: "English",
    data: { original: "one", translation: "checked" } };
  const normal = { ...checked, at: 3, checked: false, data: { ...checked.data, translation: "normal" } };
  for (const entries of [[normal, checked], [checked, normal]]) {
    assert.deepEqual(Backup.dedupeHistory(entries), [checked]);
  }
  const statesStore = makeStatesStore();
  const bundle = await Backup.exportBundle({ storage: makeStorage(), statesStore, history: [checked] });
  const storage = makeStorage({ "gbat-entries": JSON.stringify([normal]) });
  const result = await Backup.importBundle(bundle, { storage, statesStore });
  assert.deepEqual(result.history, [checked]);
});

test("L3 merge history without a fingerprint only when one game matches", () => {
  const old = { at: 1, src: "auto", dst: "English", data: { original: "A" } };
  const one = { ...old, romId: "one", at: 2 };
  const two = { ...old, romId: "two", at: 3 };
  assert.deepEqual(Backup.dedupeHistory([old, one]), [one]);
  assert.deepEqual(Backup.dedupeHistory([two, one, old]), [old, one, two]);
  assert.equal(Backup.dedupeHistory([old, { ...one, dst: "French" }]).length, 2);
});

test("L4 import enriches a missing reading in either direction and preserves ambiguous readings", async () => {
  const old = { term: "行", meaning: "legacy" };
  const x = { term: "行", reading: "xíng" }, h = { term: "行", reading: "háng" };
  async function restore(existing, incoming, mode = "merge") {
    const storage = makeStorage({ "gbat-vocab": JSON.stringify(existing) });
    const statesStore = makeStatesStore();
    const bundle = await Backup.exportBundle({ storage, statesStore, vocab: incoming });
    return (await Backup.importBundle(bundle, { storage, statesStore, mode })).vocab;
  }
  for (const cards of [await restore([x], [old]), await restore([old], [x]), await restore([], [x, old], "replace"),
    await restore([], [old, x], "replace")]) {
    assert.equal(cards.length, 1);
    assert.equal(cards[0].reading, "xíng");
    assert.equal(cards[0].meaning, "legacy");
  }
  assert.equal((await restore([x, h], [old])).length, 3);
  const variants = [{ term: "可爱", reading: "kě'ài", example: "one" },
    { term: "可爱", reading: "kě ài", example: "two" }];
  assert.equal((await restore([], variants)).length, 1);
  assert.deepEqual((await restore(variants, [])).map((c) => c.example), ["one", "two"]);
});

test("F1 the old stored default of word meanings goes away once, a later choice stays", () => {
  const { migrateLayout } = Backup;
  assert.equal("gloss" in migrateLayout({ gloss: true }), false);
  assert.equal(migrateLayout({ gloss: false }).gloss, false);
  assert.equal(migrateLayout({ ...migrateLayout({ gloss: true }), gloss: true }).gloss, true);
  for (const learn of [true, false]) for (const originalFirst of [true, false]) {
    const kept = migrateLayout({ learn, originalFirst, zh: "zhuyin", text: 1.25 });
    assert.deepEqual([kept.learn, kept.originalFirst, kept.zh, kept.text], [learn, originalFirst, "zhuyin", 1.25]);
  }
  assert.deepEqual(Backup.pickAllowed({ gloss: true, glossDefault: 1 }, Backup.PANEL_PREFS_ALLOWLIST), { gloss: true, glossDefault: 1 });
});
