// A backup is checked completely before anything changes, and an import is one transaction.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Backup = require("../public/backup.js");
const Anki = require("../public/anki.js");
const S = require("../public/store.js");
const { Disk, makeStorage } = require("./fake-idb.js");

const TINY_JPG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]).toString("base64");
const NOW = Date.UTC(2026, 0, 10), DAY = 864e5;
const A = "g-aaaaaaaaaaaaaaaa", B = "g-bbbbbbbbbbbbbbbb", C = "g-cccccccccccccccc";
const sram = (n, size = 0x8000) => new Uint8Array(size).fill(n);
const state = (n) => ({ version: 1, romCode: "TEST", state: { mmu: { ram: new Uint16Array(0x20000).fill(n), iram: new Uint16Array(0x4000) }, buf: new Uint8Array([n]).buffer } });
const save = (id, n, at = NOW - DAY, more) => ({ id, code: "TEST", name: "a.gba", at, data: sram(n), ...more });
const saved = (id, n, at = NOW - DAY) => ({ id, code: "TEST", name: "a.gba", at, state: state(n) });
const line = (text, more) => ({ at: NOW - 5, src: "auto", dst: "English", data: { original: text, translation: "t" }, ...more });

async function device({ saves = [], states = [], old = [], words = [], history = [], storage = makeStorage() } = {}, disk = new Disk()) {
  const idb = disk.tab(), store = new S.Store(idb, Math.random().toString(36));
  await store.open();
  await store.claim();
  await store.write((on) => {
    for (const r of saves) on("saves").put({ ...r, rev: 1 }, r.id);
    for (const r of states) on("states").put(r, r.id);
    for (const r of old) on("old").put(r, S.oldKey(r));
    on("lists").put(words, "words");
    on("lists").put(history, "history");
  });
  const all = async () => {
    const out = {};
    for (const name of ["saves", "states", "old"]) out[name] = await store.all(name);
    return { ...out, words: await store.read("lists", "words"), history: await store.read("lists", "history") };
  };
  return { disk, idb, store, storage, all,
    file: (now = NOW, server) => Backup.exportText(store, storage, server, now),
    take: (text, opts) => Backup.importText(store, text, { now: NOW, ...opts }) };
}
// A file of an older release.
const v1 = (more) => JSON.stringify({ schemaVersion: 1, app: "OpenEmuLingo", exportedAt: new Date(NOW - DAY).toISOString(), vocab: [], history: [], settings: { prefs: {} }, saves: { sram: [], states: [] }, ...more });
const v1sram = (key, bytes, savedAt) => ({ key: S.OLD_PREFIX + key, encoding: "base64", data: Buffer.from(bytes).toString("base64"), byteLength: bytes.length, ...(savedAt ? { savedAt } : {}) });
const edit = (text, change) => { const file = JSON.parse(text); change(file); return JSON.stringify(file); };

test("everything travels to a new device, and back with Replace", async () => {
  const from = await device({ saves: [save(A, 1)], states: [saved(A, 2)], old: [{ kind: "save", code: "TEST", at: 0, data: sram(3) }, { kind: "state", code: "TEST", at: 0, fp: "g-1", state: state(4) }],
    words: [{ term: "川", meaning: "river", reading: "かわ", screenshot: TINY_JPG, at: NOW - 9 }], history: [line("one", { romId: A, checked: true })],
    storage: makeStorage({ "gbat-prefs": JSON.stringify({ ui: "es", speed: 2 }), "gbat-panel-prefs": JSON.stringify({ zh: "zhuyin" }) }) });
  const text = await from.file(NOW, { provider: "gemini", ttsVoice: "Puck" });
  for (const replace of [false, true]) {
    const to = await device(replace ? { saves: [save(B, 9)], words: [{ term: "空", meaning: "sky" }] } : {});
    assert.deepEqual(await to.take(text, { replace }), { words: 1, history: 1, saves: 4, kept: 0 });
    const got = await to.all(), want = await from.all();
    assert.deepEqual([got.saves, got.states, got.old, got.history], [want.saves, want.states, want.old, want.history]);
    assert.deepEqual([got.words.length, got.words[0].screenshot], [1, TINY_JPG]);
    assert.deepEqual(await Backup.applySettings(to.store, to.storage), { provider: "gemini", ttsVoice: "Puck" });
    assert.deepEqual([JSON.parse(to.storage.getItem("gbat-prefs")).speed, JSON.parse(to.storage.getItem("gbat-panel-prefs")).zh], [2, "zhuyin"]);
    assert.equal(await Backup.applySettings(to.store, to.storage), null, "once");
    await to.store.putSave(save(A, 5), 1); // the game goes on
  }
});

test("every exported file can be imported: many words, large data and wrong clocks", async () => {
  const words = Array.from({ length: 6000 }, (_, i) => ({ term: "word" + i, meaning: "m".repeat(200), at: [NOW + 400 * DAY, 5, undefined, NOW - 9][i % 4] }));
  const from = await device({ words, history: [line("a", { at: 0 }), line("b", { at: NOW + 9 * DAY }), line("c", { at: undefined })],
    saves: [save(A, 1, NOW + 100 * DAY), save(B, 2, 12345), ...Array.from({ length: 30 }, (_, i) => save("g-" + String(i).padStart(16, "0"), 3, 0, { data: sram(3, 0x20000) }))],
    states: Array.from({ length: 12 }, (_, i) => saved("g-" + String(i).padStart(16, "0"), 3)) });
  const to = await device();
  const res = await to.take(await from.file());
  assert.deepEqual([res.words, res.history, res.saves], [6000, 3, 44]);
  assert.equal((await to.store.read("saves", A)).at, 0, "nobody knows this date");
  assert.equal(new Set((await to.all()).history.map((e) => e.at)).size, 3);
});

test("a backup never holds or accepts a key, a password or a pairing code", async () => {
  const secret = "AIzaFAKE_NEVER_EXPORT_000000000000000";
  const from = await device({ storage: makeStorage({ "gbat-gemini-key": secret, "gbat-pair": "K7QM2P", "gbat-prefs": JSON.stringify({ ui: "en", keys: true, geminiApiKey: secret, password: secret }) }) });
  const text = await from.file(NOW, { provider: "gemini", geminiApiKey: secret });
  assert.ok(!text.includes(secret) && !text.includes("K7QM2P"));
  assert.equal(JSON.parse(text).settings.prefs.keys, true);
  const to = await device({ storage: makeStorage({ "gbat-gemini-key": "mine" }) });
  await to.take(edit(text, (f) => { Object.assign(f.settings.prefs, { geminiApiKey: "x", token: "x" }); f.settings.server.geminiApiKey = "x"; }));
  assert.ok(!("geminiApiKey" in await Backup.applySettings(to.store, to.storage)));
  assert.deepEqual([to.storage.getItem("gbat-gemini-key"), /token|geminiApiKey/.test(to.storage.getItem("gbat-prefs"))], ["mine", false]);
});

test("a damaged or incomplete file changes nothing, and the message names the part", async () => {
  const to = await device({ saves: [save(A, 1, NOW - 9 * DAY)], states: [saved(A, 1, NOW - 9 * DAY)], words: [{ term: "川", meaning: "river" }] });
  const from = await device({ saves: [save(A, 2)], states: [saved(A, 2)], words: [{ term: "空", meaning: "sky" }], history: [line("x")] });
  const good = await from.file(), before = S.toText(await to.all());
  const bin = (bytes) => ({ __bin: "Uint8Array", data: Buffer.from(bytes).toString("base64") });
  const bad = {
    file: ["", "{", "[]", "null", good.slice(0, -40), edit(good, (f) => { f.app = "Other"; }), edit(good, (f) => { delete f.exportedAt; })],
    version: [edit(good, (f) => { f.schemaVersion = 3; }), edit(good, (f) => { delete f.schemaVersion; })],
    words: [edit(good, (f) => { delete f.words; }), edit(good, (f) => { f.words = [{ meaning: "no word" }]; }), edit(good, (f) => { f.words[0].at = NOW + 9 * DAY; })],
    history: [edit(good, (f) => { delete f.history; }), edit(good, (f) => { f.history[0].data = "x"; }), edit(good, (f) => { f.history[0].at = "yesterday"; })],
    settings: [edit(good, (f) => { delete f.settings; }), edit(good, (f) => { f.settings.prefs = 5; })],
    saves: [(f) => { delete f.saves; }, (f) => { delete f.old; }, (f) => { f.saves[0].data = bin([]); }, (f) => { f.saves[0].data = bin(sram(2, 100)); },
      (f) => { f.saves[0].data = bin(sram(2, 0x9000)); }, (f) => { f.saves[0].data = bin(sram(255)); }, (f) => { delete f.saves[0].data; }, (f) => { f.saves[0].data = bin(sram(2, 0x20000)); },
      (f) => { f.saves.push(f.saves[0]); }, (f) => { f.saves[0].id = "TEST"; }, (f) => { f.saves[0].at = NOW + 2 * DAY; }, (f) => { f.saves[0].at = 5; }, (f) => { f.saves[0].at = "2026"; }].map((c) => edit(good, c)),
    states: [(f) => { delete f.states; }, (f) => { f.states[0].state.version = 2; }, (f) => { delete f.states[0].state.state.mmu; }, (f) => { f.states[0].state.state.mmu.ram = bin([1]); },
      (f) => { f.states.push(f.states[0]); }].map((c) => edit(good, c)),
  };
  for (const [part, files] of Object.entries(bad)) for (const [i, text] of files.entries()) for (const replace of [false, true]) {
    if (replace && part === "saves" && i === 7) continue; // another size is wrong only beside a save of the same game
    await assert.rejects(to.take(text, { replace, choose: async () => true }), { part }, part + " " + i);
  }
  // Damaged base64 is not a shorter save.
  await assert.rejects(to.take(good.replace(/("__bin":"Uint8Array","data":")..../, "$1!!!!")), { part: "file" });
  assert.equal(S.toText(await to.all()), before);
});

test("a damaged file of an older release changes nothing", async () => {
  const to = await device({ saves: [save(A, 1)] }), before = S.toText(await to.all());
  const { version, romCode, state: inner } = state(1);
  const record = (more) => JSON.parse(S.toText({ key: A + ":manual", data: { version, romCode, state: inner, savedAt: NOW - 9 * DAY, ...more } }));
  for (const [part, more] of [
    ["saves", { saves: undefined }], ["saves", { saves: { states: [] } }], ["states", { saves: { sram: [] } }], ["words", { vocab: undefined }], ["words", { vocab: {} }], ["history", { history: undefined }], ["settings", { settings: undefined }],
    ["saves", { saves: { sram: [v1sram("TEST." + A, new Uint8Array(0))], states: [] } }], ["saves", { saves: { sram: [v1sram("TEST." + A, sram(3, 5))], states: [] } }],
    ["saves", { saves: { sram: [{ ...v1sram("TEST." + A, sram(3)), byteLength: 9 }], states: [] } }], ["saves", { saves: { sram: [{ ...v1sram("TEST." + A, sram(3)), key: "gbat-gemini-key" }], states: [] } }],
    ["saves", { saves: { sram: [v1sram("TEST", sram(3)), v1sram("TEST", sram(4))], states: [] } }], ["saves", { saves: { sram: [v1sram("TEST", sram(3), NOW + 9 * DAY)], states: [] } }],
    ["states", { saves: { sram: [], states: [record({ version: 7 })] } }], ["states", { saves: { sram: [], states: [record(), record()] } }],
  ]) await assert.rejects(to.take(v1(more)), { part }, JSON.stringify(more)?.slice(0, 90));
  assert.equal(S.toText(await to.all()), before);
  await to.take(v1({ saves: { sram: [], states: [record()] } }));
  assert.equal((await to.store.read("states", A)).at, NOW - 9 * DAY);
});

test("an old backup without the version of a game replaces nothing. The player says later which game it is for", async () => {
  const to = await device({ saves: [save(A, 1, NOW - 9 * DAY)] });
  const res = await to.take(v1({ saves: { sram: [v1sram("TEST", sram(7), NOW - 2 * DAY), v1sram("BLNK", sram(255))], states: [] } }), { choose: () => assert.fail("no question here") });
  assert.deepEqual([res.saves, (await to.store.read("saves", A)).data[0]], [1, 1]);
  for (const id of [A, B]) {
    const found = await to.store.candidates({ id, code: "TEST", oldId: "", size: 0x8000 });
    assert.ok(found.some((o) => o.data[0] === 7 && o.at === NOW - 2 * DAY));
  }
  // The same file again adds nothing.
  await to.take(v1({ saves: { sram: [v1sram("TEST", sram(7), NOW - 2 * DAY)], states: [] } }));
  assert.equal((await to.all()).old.length, 1);
});

test("Merge keeps the newer save, takes a newer one, and asks when the dates cannot tell", async () => {
  const run = async (mine, theirs, answer, change) => {
    const to = await device({ saves: [save(A, 1, mine)], states: [saved(A, 1, mine)] });
    const from = await device({ saves: [save(A, 2, theirs)], states: [saved(A, 2, theirs)] });
    const asked = [];
    let text = await from.file();
    if (change) text = edit(text, change);
    const res = await to.take(text, { choose: async (part) => { asked.push(part); return answer; } });
    const s = await to.store.read("saves", A), st = await to.store.read("states", A);
    assert.equal(s.data[0], st.state.state.mmu.ram[0]);
    return [s.data[0] === 2 ? "backup" : "mine", s.rev, asked.length, res.kept];
  };
  const early = NOW - 3 * DAY, late = NOW - 2 * DAY;
  assert.deepEqual(await run(late, early), ["mine", 1, 0, 2]);
  assert.deepEqual(await run(early, late), ["backup", 2, 0, 0]);
  assert.deepEqual(await run(late, late, true), ["backup", 2, 2, 0], "the same date");
  assert.deepEqual(await run(late, late, false), ["mine", 1, 2, 2]);
  assert.deepEqual(await run(0, late, true), ["backup", 2, 2, 0]);
  assert.deepEqual(await run(late, 0, null), ["mine", 1, 2, 2], "closing the question keeps the save of this device");
  // The clock of the other device is ahead: its dates cannot be compared.
  assert.deepEqual(await run(early, late, false, (f) => { f.exportedAt = new Date(NOW + 30 * DAY).toISOString(); }), ["mine", 1, 2, 2]);
  // The same content is not a conflict.
  const to = await device({ saves: [save(A, 1, 0)] }), from = await device({ saves: [save(A, 1, 0)] });
  assert.deepEqual(await to.take(await from.file(), { choose: () => assert.fail("the same") }), { words: 0, history: 0, saves: 0, kept: 0 });
});

test("words and lines: Merge adds, Replace replaces", async () => {
  const mine = [{ term: "行", reading: "háng", meaning: "row", at: NOW - 3 }], theirs = [{ term: "行", reading: "xíng", meaning: "OK", at: NOW - 2 }, { term: "行", reading: "háng", meaning: "a row", at: NOW - 1 }];
  const from = await device({ words: theirs, history: [line("A B", { at: NOW - 1, data: { original: "A B", translation: "new" } }), line("C", { romId: "two" })] });
  const text = await from.file();
  const to = await device({ words: mine, history: [line("A  B")] });
  assert.deepEqual(await to.take(text), { words: 1, history: 1, saves: 0, kept: 0 });
  let got = await to.all();
  assert.deepEqual(got.words.map((w) => w.meaning), ["OK", "row"], "the card of this device stays");
  assert.deepEqual(got.history.map((e) => e.data.translation), ["t", "new"]);
  await to.take(text, { replace: true });
  got = await to.all();
  assert.deepEqual([got.words.length, got.history.length], [2, 2]);
  // The same word with another meaning is another card.
  const drive = await (await device({ words: [{ term: "开", reading: "kāi", meaning: "to drive", sense: "drive", at: NOW }] })).file();
  const open = await device({ words: [{ term: "开", reading: "kāi", meaning: "to open", sense: "open", at: NOW }] });
  assert.equal((await open.take(drive)).words, 1);
  assert.equal((await open.take(drive)).words, 0);
});

for (const replace of [false, true]) test((replace ? "Replace" : "Merge") + " is one transaction: a tab that closes at any step leaves all or nothing", async () => {
  const from = await device({ saves: [save(A, 2), save(C, 2)], states: [saved(A, 2)], words: [{ term: "空", meaning: "sky", at: NOW - 7 }], history: [line("x")] });
  const text = await from.file();
  let after;
  for (let n = 0; n < 200; n++) {
    const to = await device({ saves: [save(A, 1, NOW - 9 * DAY), save(B, 1)], states: [saved(A, 1, NOW - 9 * DAY)], words: [{ term: "川", meaning: "river", at: NOW - 8 }] });
    const before = S.toText(await to.all());
    const idb = to.disk.tab({ closeAt: n }), store = new S.Store(idb, to.store.tab);
    const done = await Promise.race([(async () => { await store.open(); await Backup.importText(store, text, { replace, now: NOW }); return true; })(), idb.gone.then(() => false)]);
    const left = S.toText(await to.all());
    if (left !== before) {
      const all = await to.all();
      assert.deepEqual(all.saves.map((s) => [s.id, s.data[0]]), replace ? [[A, 2], [C, 2]] : [[A, 2], [B, 1], [C, 2]]);
      assert.deepEqual([all.states[0].state.state.mmu.ram[0], all.words.length, all.history.length], [2, replace ? 1 : 2, 1]);
      after ??= left;
      assert.equal(left, after);
      assert.ok(await to.store.read("meta", "settings"), "the settings follow at the next start");
    }
    if (done) return assert.ok(after && n > 5);
  }
  assert.fail("the import never ends");
});

test("full storage during an import changes nothing", async () => {
  const from = await device({ saves: [save(A, 2), save(C, 2, NOW - DAY, { data: sram(2, 0x20000) })] });
  const text = await from.file();
  for (const replace of [false, true]) {
    const to = await device({ saves: [save(A, 1, NOW - 9 * DAY)] }), before = S.toText(await to.all());
    to.disk.quota = 0x12000;
    await assert.rejects(to.take(text, { replace }), { name: "QuotaExceededError" });
    assert.equal(S.toText(await to.all()), before);
  }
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
  assert.deepEqual(Backup.pickAllowed({ hkTranslate: "HOME" }, Backup.PREFS_ALLOWLIST), { hkTranslate: "HOME" });
});

test("learning settings accept booleans only and never restore a conversation from preferences", () => {
  const settings = { context: true, waitText: false, originalFirst: true };
  assert.deepEqual(Backup.pickAllowed({ ...settings, conversation: ["older"] }, Backup.PREFS_ALLOWLIST), settings);
  assert.deepEqual(Backup.pickAllowed({ context: "false", waitText: 0, originalFirst: {} }, Backup.PREFS_ALLOWLIST), {});
});

test("a card keeps the captured sentence, picture and voice in Anki and in a backup", async () => {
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
  const to = await device();
  await to.take(await (await device({ words: [item] })).file());
  const [card] = await to.store.read("lists", "words");
  assert.deepEqual([card.example, card.exampleTr, card.exampleReading, card.screenshot, card.audioText, card.audioVoice],
    [region.original, region.translation, "xíng ma", TINY_JPG, region.original, "Puck"]);
});

test("duplicate lines keep the latest capture, or the checked one, and stay separate across games, speakers and languages", () => {
  const first = { at: 1, romId: "one", src: "Japanese", dst: "English", data: { original: "A  B", translation: "old" } };
  const last = { ...first, at: 8, data: { original: "A B", translation: "new" } };
  const entries = [last, { ...first, at: 2, dst: "French" }, { ...first, at: 3, romId: "two" },
    { ...first, at: 4, data: { ...first.data, regions: [{ kind: "speaker", original: "Name" }] } }, first];
  assert.deepEqual(Backup.dedupeHistory(entries).map((e) => e.at), [2, 3, 4, 8]);
  const checked = { ...first, checked: true };
  for (const both of [[last, checked], [checked, last]]) assert.deepEqual(Backup.dedupeHistory(both), [checked]);
  // A line without a game stays beside the one of a game: nobody knows if they belong together.
  const { romId, ...old } = first;
  assert.equal(Backup.dedupeHistory([old, first]).length, 2);
});

test("M1 old visible defaults migrate, explicit settings stay", async () => {
  const migrated = Backup.migrateLayout({ touch: true, side: true });
  assert.deepEqual(migrated, { touch: null, side: null, layoutVersion: 1, glossDefault: 1 });
  assert.equal(Backup.migrateLayout({ side: false }).side, false);
  assert.equal(Backup.migrateLayout({ ...migrated, touch: true }).touch, true);
  const to = await device();
  await to.take(v1({ settings: { prefs: { touch: true, side: true } } }));
  await Backup.applySettings(to.store, to.storage);
  assert.deepEqual(JSON.parse(to.storage.getItem("gbat-prefs")), migrated);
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
