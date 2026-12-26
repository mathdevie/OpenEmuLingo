// Game saves are the player's most valuable data. Every write is also tested with a tab that closes at each step.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../public/store.js");
const { Disk, makeStorage, makeChannels } = require("./fake-idb.js");

const P = S.OLD_PREFIX;
const ID = "g-aaaaaaaaaaaaaaaa", ID2 = "g-bbbbbbbbbbbbbbbb";
const sram = (n, size = 0x8000) => new Uint8Array(size).fill(n);
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const state = (n, code = "TEST") => ({ version: 1, romCode: code, state: { mmu: { ram: new Uint16Array(0x20000).fill(n), iram: new Uint16Array(0x4000) }, cpu: { gprs: [n] } } });

async function openTab(disk, opts, claim = true) {
  const idb = disk.tab(opts);
  const store = new S.Store(idb, Math.random().toString(36));
  await store.open();
  if (claim) await store.claim();
  return Object.assign(store, { idb });
}
// Runs "work" in tabs that close after 0, 1, 2… steps, and "check" on what is left, until a tab gets to the end.
async function closedAtEveryStep(prepare, work, check) {
  for (let n = 0; n < 500; n++) {
    const disk = await prepare();
    const tab = await openTab(disk);
    const idb = disk.tab({ closeAt: n });
    const store = new S.Store(idb, tab.tab);
    const done = await Promise.race([(async () => { await store.open(); await work(store, idb); return true; })(), idb.gone.then(() => false)]);
    await check(await openTab(disk), done, disk);
    if (done) return n;
  }
  assert.fail("the work never ends");
}

test("the fingerprint sees every byte, also in a small patch that the old one missed", () => {
  const rom = (size = 0x4000, code = "TEST") => { const b = Uint8Array.from({ length: size }, (_, i) => (i * 31) & 255); b.set(Buffer.from(code), 0xAC); return b; };
  const a = rom(), b = rom();
  b[4094] ^= 1;
  assert.equal(S.oldFingerprint(a.buffer), S.oldFingerprint(b.buffer));
  assert.notEqual(S.fingerprint(a.buffer), S.fingerprint(b.buffer));
  assert.match(S.fingerprint(a.buffer), S.FULL_ID);
  for (const length of [193, 194, 195]) { // sizes that are not a multiple of four
    const short = rom(length), changed = rom(length);
    changed[length - 1] ^= 1;
    assert.notEqual(S.fingerprint(short.buffer), S.fingerprint(changed.buffer));
  }
  assert.equal(S.romCode(a.buffer), "TEST");
  assert.equal(S.romCode(rom(0x100, "\0\0\0\0").buffer), "");
});

test("a save must fit the cartridge and hold something", () => {
  assert.equal(S.fitSave(sram(5), 0x8000).length, 0x8000);
  assert.equal(S.fitSave(new Uint8Array([...sram(5), 1, 2, 3]), 0x8000).length, 0x8000, "a clock at the end");
  assert.equal(S.fitSave(sram(5, 0x200), 0x2000).length, 0x2000, "a small EEPROM");
  const long = new Uint8Array(0x10000).fill(255); long.set(sram(5));
  assert.equal(S.fitSave(long, 0x8000).length, 0x8000, "nothing in the rest");
  for (const [bytes, size] of [[sram(5, 100), 0x8000], [sram(5), 0x20000], [sram(5, 0x20000), 0x8000], [sram(0), 0x8000], [sram(255), 0x8000], [new Uint8Array(0), 0x8000]]) {
    assert.equal(S.fitSave(bytes, size), null);
  }
});

test("a save, its date and its revision are one record, and a tab that closes leaves the old or the new one", async () => {
  const first = { id: ID, code: "TEST", name: "a.gba", at: 1000, data: sram(1) };
  const steps = await closedAtEveryStep(async () => {
    const disk = new Disk(), s = await openTab(disk);
    await s.putSave(first, 0);
    return disk;
  }, (s) => s.putSave({ ...first, at: 2000, data: sram(2) }, 1), async (s, done) => {
    const { at, rev, data } = await s.read("saves", ID);
    assert.ok((at === 1000 && rev === 1 && data[0] === 1) || (at === 2000 && rev === 2 && data[0] === 2));
    if (done) assert.equal(rev, 2);
  });
  assert.ok(steps > 3);
});

test("full storage keeps the last good save", async () => {
  const disk = new Disk(), s = await openTab(disk);
  await s.putSave({ id: ID, code: "TEST", name: "", at: 1, data: sram(1) }, 0);
  disk.quota = 0x8000 + 10;
  await assert.rejects(s.putSave({ id: ID2, code: "TEST", name: "", at: 2, data: sram(2) }, 0), { name: "QuotaExceededError" });
  assert.deepEqual((await s.all("saves")).map((r) => r.data[0]), [1]);
  disk.quota = Infinity;
  await s.putSave({ id: ID2, code: "TEST", name: "", at: 2, data: sram(2) }, 0);
  assert.equal((await s.all("saves")).length, 2, "the next try works");
});

test("a game never writes over a save that it has not read", async () => {
  const s = await openTab(new Disk());
  await s.putSave({ id: ID, at: 1, data: sram(1) }, 0);
  await assert.rejects(s.putSave({ id: ID, at: 2, data: sram(2) }, 0), /has changed/);
  assert.equal((await s.read("saves", ID)).data[0], 1);
});

test("only the tab in use can write", async () => {
  const disk = new Disk(), one = await openTab(disk);
  await one.putSave({ id: ID, at: 1, data: sram(1) }, 0);
  const two = await openTab(disk);
  await assert.rejects(one.putSave({ id: ID, at: 2, data: sram(2) }, 1), { otherTab: true });
  await assert.rejects(one.write((on) => on("lists").put([], "words")), { otherTab: true });
  await two.putSave({ id: ID, at: 3, data: sram(3) }, 1);
  assert.equal((await one.read("saves", ID)).data[0], 3);
});

test("taking over: the first tab saves, then stops, and only then the second one reads", async () => {
  const disk = new Disk(), channel = makeChannels();
  const one = await openTab(disk, {}, false), two = await openTab(disk, {}, false);
  let stops = 0;
  const a = new S.Tabs(one.tab, async () => { stops++; await one.putSave({ id: ID, at: 9, data: sram(9) }, 0); }, channel());
  const b = new S.Tabs(two.tab, () => {}, channel());
  assert.equal(await a.call("ask", "active", 30), false, "nobody else is here");
  await a.take(one);
  assert.equal(await b.other(), true);
  await b.take(two, true);
  assert.deepEqual([stops, a.active, b.active], [1, false, true]);
  assert.equal((await two.read("saves", ID)).data[0], 9);
  await assert.rejects(one.putSave({ id: ID, at: 10, data: sram(10) }, 1), { otherTab: true });
});

test("a sleeping tab does not block the new one, and cannot write when it wakes up", async () => {
  const disk = new Disk(), channel = makeChannels();
  const one = await openTab(disk, {}, false), two = await openTab(disk, {}, false);
  const sleeping = channel();
  const a = new S.Tabs(one.tab, () => {}, sleeping), b = new S.Tabs(two.tab, () => {}, channel());
  await a.take(one);
  sleeping.asleep = true;
  assert.equal(await b.call("ask", "active", 30), false);
  await b.take(two);
  await assert.rejects(one.putSave({ id: ID, at: 1, data: sram(1) }, 0), { otherTab: true });
  assert.notEqual(await one.read("meta", "tab"), one.tab, "it can see that it is not in use any more");
});

// ---- Data of older releases
const OLD = "g-1abc";
async function oldBrowser() {
  const disk = new Disk();
  const storage = makeStorage({
    [P + "TEST"]: b64(sram(7)), [P + "TEST." + ID]: b64(sram(8)), [P + "EMPT"]: b64(sram(255)), [P + "BAD0"]: "?", other: "x",
    "gbat-save-times": JSON.stringify({ [P + "TEST." + ID]: 5000, [P + "TEST"]: 9e15 }),
    "gbat-vocab": JSON.stringify([{ term: "川", meaning: "river" }]), "gbat-entries": JSON.stringify([{ at: 5, romId: OLD, data: { original: "x" } }]),
  });
  await new Promise((resolve) => {
    const r = disk.tab().open("gba-translator");
    r.onupgradeneeded = () => r.result.createObjectStore("states");
    r.onsuccess = () => {
      const tx = r.result.transaction("states", "readwrite");
      const put = (key, s, savedAt) => tx.objectStore("states").put({ ...s, savedAt }, key);
      put(ID + ":manual", state(1), 6000); put(OLD + ":manual", state(2), 7000); put(OLD + ":auto", state(3), 8000); put("x:manual", { version: 9 }, 1);
      tx.oncomplete = resolve;
    };
  });
  return { disk, storage };
}
async function checkCopied(s) {
  const save = await s.read("saves", ID);
  assert.deepEqual([save.data[0], save.at, save.rev, save.code], [8, 5000, 1, "TEST"]);
  assert.deepEqual([(await s.all("saves")).length, (await s.read("states", ID)).at, (await s.all("states")).length], [1, 6000, 1]);
  const old = (await s.all("old")).sort((a, b) => (a.kind < b.kind ? -1 : 1));
  assert.deepEqual(old.map((o) => [o.kind, o.code, o.fp, o.at, (o.data || o.state.state.cpu.gprs)[0]]), [["save", "TEST", undefined, 0, 7], ["state", "TEST", OLD, 7000, 2]]);
  assert.equal((await s.read("lists", "words"))[0].term, "川");
  assert.equal((await s.read("lists", "history"))[0].romId, OLD, "the owner of an old line is not guessed");
}

test("old data is copied once and never deleted, also when the tab closes at any step", async () => {
  let before, storage;
  await closedAtEveryStep(async () => {
    const old = await oldBrowser();
    storage = old.storage;
    before = storage.all();
    return old.disk;
  }, (s, idb) => S.copyOldData(s, storage, idb), async (s, done, disk) => {
    assert.deepEqual(storage.all(), before);
    assert.equal(Object.keys(disk.dump("gba-translator", "states")).length, 4);
    if (done) { assert.equal(await s.read("meta", "copied"), true); return checkCopied(s); }
    await S.copyOldData(s, storage, s.idb); // the next start
    await checkCopied(s);
  });
});

test("the copy is made once: what the player deletes later does not come back", async () => {
  const { disk, storage } = await oldBrowser(), s = await openTab(disk);
  await S.copyOldData(s, storage, s.idb);
  await s.write((on) => on("lists").put([], "words"));
  await S.copyOldData(s, storage, s.idb);
  assert.deepEqual(await s.read("lists", "words"), []);
});

test("full storage during the copy loses nothing and is tried again", async () => {
  const { disk, storage } = await oldBrowser(), before = storage.all(), s = await openTab(disk);
  disk.quota = 3 * 600000 + 0x8000;
  await assert.rejects(S.copyOldData(s, storage, s.idb), { name: "QuotaExceededError" });
  assert.deepEqual([storage.all(), await s.all("saves"), await s.read("meta", "copied")], [before, [], undefined]);
  disk.quota = Infinity;
  await S.copyOldData(s, storage, s.idb);
  await checkCopied(s);
});

test("a new browser has nothing to copy, and the old database is not created", async () => {
  const disk = new Disk(), s = await openTab(disk);
  await S.copyOldData(s, makeStorage(), s.idb);
  assert.deepEqual([...disk.dbs.keys()], ["openemulingo"]);
});

// ---- Which version owns an old save?
const game = (id, code = "TEST") => ({ id, code, name: id + ".gba", oldId: OLD, size: 0x8000 });
test("an old save belongs to no version until the player says so, one time", async () => {
  const { disk, storage } = await oldBrowser(), s = await openTab(disk);
  await S.copyOldData(s, storage, s.idb);
  // The version with a save of its own is asked too: the old one can be the better one.
  let found = await s.candidates(game(ID));
  assert.deepEqual(found.map((o) => o.kind).sort(), ["save", "state"]);
  await s.answer(game(ID), found.filter((o) => o.kind === "save"), []);
  assert.deepEqual((await s.candidates(game(ID))).map((o) => o.kind), ["state"], "the state was not answered yet");
  assert.equal((await s.read("saves", ID)).data[0], 8);
  // Another version of the game: the old save, and a copy of the save of the first version.
  found = await s.candidates(game(ID2));
  assert.deepEqual(found.map((o) => [o.kind, !!o.copy]), [["save", false], ["state", false], ["save", true]]);
  await s.answer(game(ID2), found, found.filter((o) => !o.copy));
  const mine = await s.read("saves", ID2);
  assert.deepEqual([mine.data[0], mine.at, mine.rev, mine.name, "kind" in mine, "key" in mine], [7, 0, 1, ID2 + ".gba", false, false]);
  assert.equal((await s.read("states", ID2)).state.state.cpu.gprs[0], 2);
  assert.deepEqual(await s.candidates(game(ID2)), []);
  assert.deepEqual((await s.candidates(game("g-dddddddddddddddd"))).map((o) => [o.kind, o.at]), [["save", 0], ["state", 7000], ["save", 5000]], "a third version can still get the old ones, and each save once");
  assert.equal((await s.read("saves", ID)).data[0], 8, "the first version keeps its save");
});

test("only saves of the right game and kind are offered, and never the one that is in use", async () => {
  const s = await openTab(new Disk());
  await s.write((on) => { for (const o of [{ kind: "save", code: "TEST", at: 0, data: sram(1) }, { kind: "save", code: "ELSE", at: 0, data: sram(2) }, { kind: "save", code: "TEST", at: 0, data: sram(3, 0x20000) }]) on("old").put(o, S.oldKey(o)); });
  assert.deepEqual((await s.candidates(game(ID))).map((o) => o.data[0]), [1]);
  await s.putSave({ id: ID, code: "TEST", name: "", at: 5, data: sram(1) }, 0);
  assert.deepEqual(await s.candidates(game(ID)), []);
  // Games without a code are not versions of each other.
  await s.putSave({ id: "g-cccccccccccccccc", code: "", name: "", at: 5, data: sram(4) }, 0);
  assert.deepEqual(await s.candidates(game(ID2, "")), []);
});

test("the answer is one transaction: the old save always stays, and a closed tab leaves the question open", async () => {
  const old = { kind: "save", code: "TEST", at: 3, data: sram(7) };
  await closedAtEveryStep(async () => {
    const disk = new Disk(), s = await openTab(disk);
    await s.write((on) => on("old").put(old, S.oldKey(old)));
    return disk;
  }, async (s) => { const found = await s.candidates(game(ID)); await s.answer(game(ID), found, found); }, async (s, done) => {
    const own = await s.read("saves", ID), left = await s.all("old");
    assert.equal(left[0].data[0], 7);
    if (own) assert.deepEqual([own.data[0], own.at], [7, 3]);
    assert.equal((await s.candidates(game(ID))).length, own ? 0 : 1);
    if (done) assert.ok(own);
  });
});
