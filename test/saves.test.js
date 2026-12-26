// Game saves are the player's most valuable data. Every step that moves one is tested here.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Saves = require("../public/saves.js");
const Backup = require("../public/backup.js");

const P = Saves.PREFIX;
const b64 = (text) => Buffer.from(text.padEnd(12)).toString("base64");

function makeStorage(initial = {}, quota = Infinity) {
  const map = new Map(Object.entries(initial));
  const size = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      const had = map.has(k), old = map.get(k);
      map.set(k, String(v));
      if (size() <= quota) return;
      if (had) map.set(k, old); else map.delete(k);
      throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
    },
    removeItem(k) { map.delete(k); },
    all() { return Object.fromEntries(map); },
  };
}

function makeStates(initial = {}, { failWrites = false } = {}) {
  let map = new Map(Object.entries(initial));
  const check = () => { if (failWrites) throw new Error("disk error"); };
  return {
    async getAll() { return [...map].map(([key, value]) => ({ key, value })); },
    async put(key, value) { check(); map.set(key, value); },
    async replaceAll(records) { check(); map = new Map(records.map((r) => [r.key, r.value])); },
    all() { return Object.fromEntries(map); },
  };
}

function rom(size = 0x4000, code = "TEST") {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) bytes[i] = (i * 31) & 255;
  bytes.set(Buffer.from(code), 0xAC);
  return bytes;
}
const bundle = (saves, exportedAt = "2026-01-02T00:00:00.000Z") => ({
  schemaVersion: 1, app: "OpenEmuLingo", exportedAt, vocab: [], history: [], settings: { prefs: {} },
  saves: { sram: [], states: [], ...saves },
});
const sram = (key, data, savedAt) => ({ key, encoding: "base64", data, ...(savedAt ? { savedAt } : {}) });

test("H3 the fingerprint sees every byte, also in a small patch that the old one missed", () => {
  const a = rom(), b = rom();
  b[4094] ^= 1; // between two bytes that the old fingerprint sampled
  assert.equal(Saves.oldFingerprint(a.buffer), Saves.oldFingerprint(b.buffer));
  assert.notEqual(Saves.fingerprint(a.buffer), Saves.fingerprint(b.buffer));
  assert.equal(Saves.fingerprint(a.buffer), Saves.fingerprint(rom().buffer));
  for (const length of [193, 194, 195]) { // sizes that are not a multiple of four
    const short = rom(length), changed = rom(length);
    changed[length - 1] ^= 1;
    assert.notEqual(Saves.fingerprint(short.buffer), Saves.fingerprint(changed.buffer));
  }
  assert.equal(Saves.romCode(a.buffer), "TEST");
  assert.equal(Saves.romCode(rom(0x100, "\0\0\0\0").buffer), "");
});

test("H3 two versions with one cartridge code keep separate saves", () => {
  const s = makeStorage();
  const one = Saves.fingerprint(rom().buffer);
  const patched = rom(); patched[9000] ^= 1;
  const two = Saves.fingerprint(patched.buffer);
  assert.ok(Saves.store(s, "TEST", one, b64("first"), 1000));
  assert.ok(Saves.store(s, "TEST", two, b64("second"), 2000));
  assert.equal(Saves.find(s, "TEST", one).data, b64("first"));
  assert.equal(Saves.find(s, "TEST", two).data, b64("second"));
  assert.deepEqual(Saves.versions(s, "TEST").map((v) => v.at), [2000, 1000]);
});

test("H3 an old save is read, kept after the first new save, and never written again", () => {
  const s = makeStorage({ [P + "TEST"]: b64("years ago") });
  const id = Saves.fingerprint(rom().buffer);
  assert.deepEqual([Saves.find(s, "TEST", id).data, Saves.find(s, "TEST", id).source], [b64("years ago"), "old"]);
  assert.deepEqual(Object.keys(s.all()), [P + "TEST"], "reading changes nothing");
  assert.ok(Saves.store(s, "TEST", id, b64("today")));
  assert.equal(Saves.find(s, "TEST", id).data, b64("today"));
  assert.equal(s.getItem(P + "TEST"), b64("years ago"), "the old entry stays");
});

test("H3 a new version is offered the save of another version, but does not take it", () => {
  const s = makeStorage();
  Saves.store(s, "TEST", "1-aaaaaaaaaaaaaaaa", b64("v1"), 5);
  const found = Saves.find(s, "TEST", "1-bbbbbbbbbbbbbbbb");
  assert.deepEqual([found.data, found.source, found.other.data, found.other.at], ["", "", b64("v1"), 5]);
  // Homebrew without a code: unrelated games must not see each other.
  Saves.store(s, "", "1-aaaaaaaaaaaaaaaa", b64("tetris"), 5);
  assert.equal(Saves.find(s, "", "1-bbbbbbbbbbbbbbbb").other, null);
});

test("H3 full storage reports failure and loses nothing", () => {
  const old = b64("years ago"), id = "1-aaaaaaaaaaaaaaaa";
  // Too full for a second copy: the old entry gives its space, as older releases did.
  const tight = makeStorage({ [P + "TEST"]: old }, 60);
  assert.ok(Saves.store(tight, "TEST", id, b64("today")));
  assert.equal(Saves.find(tight, "TEST", id).data, b64("today"));
  // Too full for the new save at all: the old one is back.
  const full = makeStorage({ [P + "TEST"]: old }, 40);
  assert.equal(Saves.store(full, "TEST", id, b64("today")), false);
  assert.equal(full.getItem(P + "TEST"), old);
  // An earlier save of the same version survives a failed write.
  const own = makeStorage({ [Saves.ownKey("TEST", id)]: old }, 70);
  assert.equal(Saves.store(own, "TEST", id, "x".repeat(80)), false);
  assert.equal(Saves.find(own, "TEST", id).data, old);
  // A write that does not read back is a failure.
  const lying = { ...makeStorage(), length: 0, getItem: () => null, setItem() {} };
  assert.equal(Saves.store(lying, "TEST", id, old), false);
});

test("H4 merge keeps the newer save, takes a newer backup, and asks when the dates cannot tell", async () => {
  const id = "1-aaaaaaaaaaaaaaaa", key = Saves.ownKey("TEST", id);
  const run = async (localAt, backupAt, answer) => {
    const s = makeStorage();
    Saves.store(s, "TEST", id, b64("mine"), localAt || 1);
    if (!localAt) s.removeItem(Saves.TIMES);
    const asked = [];
    const res = await Backup.importBundle(bundle({ sram: [sram(key, b64("backup"), backupAt)] }), {
      storage: s, statesStore: makeStates(), resolveSave: async (q) => { asked.push(q); return answer; },
    });
    assert.equal(res.ok, true);
    return [s.getItem(key) === b64("backup") ? "backup" : "mine", asked.length, res.savesKept];
  };
  assert.deepEqual(await run(2000, 1000), ["mine", 0, 1]);
  assert.deepEqual(await run(1000, 2000), ["backup", 0, 0]);
  assert.deepEqual(await run(0, 2000, true), ["backup", 1, 0]);
  assert.deepEqual(await run(2000, 0, false), ["mine", 1, 1]);
  assert.deepEqual(await run(2000, 0, null), ["mine", 1, 1], "closing the question keeps this device's save");
});

test("H4 an old backup and a new device talk about the same save", async () => {
  const id = "1-aaaaaaaaaaaaaaaa", own = Saves.ownKey("TEST", id);
  // The device already has a save of its own. The old shared entry would be invisible, so the question is about both.
  const s = makeStorage();
  Saves.store(s, "TEST", id, b64("mine"), 2000);
  const asked = [];
  let res = await Backup.importBundle(bundle({ sram: [sram(P + "TEST", b64("old backup"))] }),
    { storage: s, statesStore: makeStates(), resolveSave: async (q) => { asked.push(q); return true; } });
  assert.equal(asked[0].name, "TEST");
  assert.deepEqual([Saves.find(s, "TEST", id).data, res.savesRestored], [b64("old backup"), 1]);
  // A new device: the old entry is imported under its old name and the game reads it.
  const empty = makeStorage();
  res = await Backup.importBundle(bundle({ sram: [sram(P + "TEST", b64("old backup"))] }), { storage: empty, statesStore: makeStates() });
  assert.deepEqual([Saves.find(empty, "TEST", id).data, Saves.find(empty, "TEST", id).source], [b64("old backup"), "old"]);
  // An old shared save on the device is not hidden by an imported one without a question.
  const shared = makeStorage({ [P + "TEST"]: b64("mine") });
  res = await Backup.importBundle(bundle({ sram: [sram(own, b64("backup"), 5)] }), { storage: shared, statesStore: makeStates() });
  assert.deepEqual([Saves.find(shared, "TEST", id).data, res.savesKept], [b64("mine"), 1]);
});

test("H4 a game without a cartridge code survives export and import with its date", async () => {
  const a = makeStorage(), id = "1-aaaaaaaaaaaaaaaa";
  Saves.store(a, "", id, b64("homebrew"), 1234);
  a.setItem(P, b64("older homebrew"));
  const file = await Backup.exportBundle({ storage: a, statesStore: makeStates() });
  const b = makeStorage();
  const res = await Backup.importBundle(JSON.stringify(file), { storage: b, statesStore: makeStates() });
  assert.deepEqual([res.ok, res.savesRestored], [true, 2]);
  assert.equal(b.getItem(P), b64("older homebrew"));
  assert.equal(Saves.timeOf(b, Saves.ownKey("", id)), 1234);
  assert.equal(Saves.find(b, "", id).data, b64("homebrew"));
});

test("H4 merge keeps the newer save state", async () => {
  const state = (savedAt, tag) => ({ version: 1, romCode: "TEST", savedAt, tag });
  const states = makeStates({ "a:manual": state(2000, "mine"), "b:manual": state(1000, "mine") });
  const rec = (key, savedAt) => ({ key, savedAt, data: state(savedAt, "backup") });
  const res = await Backup.importBundle(bundle({ states: [rec("a:manual", 1000), rec("b:manual", 2000), rec("c:manual", 1)] }),
    { storage: makeStorage(), statesStore: states });
  assert.deepEqual(Object.values(states.all()).map((s) => s.tag), ["mine", "backup", "backup"]);
  assert.deepEqual([res.savesRestored, res.savesKept], [2, 1]);
});

test("H4 Replace restores everything when the saves do not fit or a state cannot be written", async () => {
  const id = "1-aaaaaaaaaaaaaaaa";
  const before = { "gbat-vocab": '[{"term":"川","meaning":"river"}]', "gbat-prefs": '{"ui":"es"}', [P + "TEST"]: b64("old"), [Saves.ownKey("TEST", id)]: b64("mine"), [Saves.TIMES]: JSON.stringify({ [Saves.ownKey("TEST", id)]: 7 }) };
  const big = Buffer.alloc(900).toString("base64");
  const full = makeStorage(before, 700);
  const states = makeStates({ "a:manual": { savedAt: 1 } });
  let res = await Backup.importBundle(bundle({ sram: [sram(P + "NEW1", big)] }), { mode: "replace", storage: full, statesStore: states });
  assert.equal(res.ok, false);
  assert.match(res.error, /Nothing was changed/);
  assert.deepEqual(full.all(), before);
  assert.deepEqual(states.all(), { "a:manual": { savedAt: 1 } });

  const s = makeStorage(before);
  const broken = makeStates({ "a:manual": { savedAt: 1 } }, { failWrites: true });
  res = await Backup.importBundle(bundle({ sram: [sram(P + "NEW1", b64("new"))], states: [{ key: "n:manual", data: { savedAt: 2 } }] }),
    { mode: "replace", storage: s, statesStore: broken });
  assert.equal(res.ok, false);
  assert.deepEqual(s.all(), before);
  assert.deepEqual(broken.all(), { "a:manual": { savedAt: 1 } });
});

test("H4 a backup that cannot read the save states says so", async () => {
  const warnings = [];
  const file = await Backup.exportBundle({ storage: makeStorage({ [P + "TEST"]: b64("x") }), onWarning: (w) => warnings.push(w),
    statesStore: { async getAll() { throw new Error("blocked"); } } });
  assert.equal(file.saves.sram.length, 1);
  assert.match(warnings[0], /save states.*blocked/);
});
