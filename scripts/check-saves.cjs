// Optional Chrome test of the player's data with the real emulator, localStorage and IndexedDB.
// Needs Playwright, like check-thor.cjs. The games are generated here and contain only an endless loop.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { startApp, fakeFetch } = require("../test/helpers");
const Saves = require("../public/saves.js");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lingo-saves-"));
function rom(name, { code = "TEST", patch = 0 } = {}) {
  const b = Buffer.alloc(0x10000);
  b.writeUInt32LE(0xEAFFFFFE, 0); // b .
  b.write(code, 0xAC, "latin1");
  b[0xB2] = 0x96;
  b.write("SRAM_V113", 0x200, "latin1");
  b[4094] = patch; // the old fingerprint did not see this byte
  fs.writeFileSync(path.join(dir, name), b);
  const { buffer } = new Uint8Array(b);
  return { file: path.join(dir, name), id: Saves.fingerprint(buffer), old: Saves.oldFingerprint(buffer) };
}
const A = rom("Red.gba"), B = rom("Red patched.gba", { patch: 1 });
const sav = (n) => Buffer.alloc(0x8000, n);
const file = (n) => ({ name: n + ".sav", mimeType: "application/octet-stream", buffer: sav(n) });
const key = "com.endrift.gbajs.TEST";

(async () => {
  const mock = fakeFetch(() => ({ json: { message: { content: "{}" } } }));
  const { base, close } = await startApp({ fetchImpl: mock });
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  async function visit(context, seed) {
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => errors.push(e.message));
    if (seed) { await p.goto(base + "/panel.html"); await p.evaluate(seed.run, seed.arg); }
    await p.goto(base);
    await p.waitForFunction(() => pairCode && gba.mmu.bios && serverCfg);
    return p;
  }
  const load = async (p, r) => { const n = await p.evaluate(() => session); await p.setInputFiles("#rom", r.file); return n; };
  const loaded = (p, r) => p.waitForFunction((id) => romId === id && gba.hasRom() && !gba.paused, r.id);
  const first = (p) => p.evaluate(() => new Uint8Array(gba.mmu.save.buffer)[0]);
  const stored = (p, k) => p.evaluate((name) => { const v = localStorage.getItem(name); return v && atob(v).charCodeAt(0); }, k);
  const answer = async (p, label) => { await p.waitForSelector("#ask[open]"); const text = await p.textContent("#asktext"); await p.locator("#askactions button", { hasText: label }).click(); return text; };
  const write = (p, n) => p.evaluate((v) => { gba.mmu.save.store8(0, v); gba.storeSavedata(); }, n);
  const ownKey = (r) => key + "." + r.id;

  async function migration() {
    const context = await browser.newContext();
    const seed = { arg: { key, data: sav(7).toString("base64") }, run: ({ key, data }) => localStorage.setItem(key, data) };
    const p = await visit(context, seed);
    await load(p, A); await loaded(p, A);
    assert.equal(await first(p), 7, "the old save is in the game");
    await write(p, 8);
    assert.deepEqual([await stored(p, ownKey(A)), await stored(p, key)], [8, 7]);
    // The patched version shares the code. It starts from the old save and is offered the newer one.
    await load(p, B);
    assert.match(await answer(p, "No"), /Another version/);
    await loaded(p, B);
    assert.equal(await first(p), 7);
    await write(p, 9);
    assert.deepEqual([await stored(p, ownKey(A)), await stored(p, ownKey(B)), await stored(p, key)], [8, 9, 7]);
    await p.reload();
    await p.waitForFunction(() => pairCode && gba.mmu.bios);
    await load(p, A); await loaded(p, A);
    assert.equal(await first(p), 8, "each version reads its own save");
    assert.ok(await p.isHidden("#ask"), "no question when the version has a save");
    // A wrong file leaves the running game alone.
    await p.setInputFiles("#rom", { name: "x.gba", mimeType: "application/octet-stream", buffer: Buffer.alloc(300) });
    await p.waitForFunction(() => $("status").className === "err");
    assert.equal(await first(p), 8);
    await context.close();
  }

  async function copyAndSav() {
    const context = await browser.newContext();
    const p = await visit(context);
    await load(p, A); await loaded(p, A);
    await p.setInputFiles("#sav", file(3));
    await p.waitForFunction((k) => localStorage.getItem(k), ownKey(A));
    assert.equal(await first(p), 3);
    await load(p, B);
    await answer(p, "Copy it");
    await loaded(p, B);
    assert.deepEqual([await first(p), await stored(p, ownKey(B)), await stored(p, ownKey(A))], [3, 3, 3]);
    // Replacing a save asks. Cancel keeps it.
    await p.setInputFiles("#sav", file(4));
    assert.match(await answer(p, "Cancel"), /4\.sav/);
    assert.equal(await stored(p, ownKey(B)), 3);
    await p.setInputFiles("#sav", file(4));
    await answer(p, "Replace");
    await p.waitForFunction((k) => atob(localStorage.getItem(k)).charCodeAt(0) === 4, ownKey(B));
    assert.equal(await first(p), 4);
    await p.setInputFiles("#sav", { ...file(4), buffer: Buffer.alloc(100) });
    await p.waitForFunction(() => /not a .sav/.test($("status").textContent));
    assert.equal(await stored(p, ownKey(B)), 4);
    // Start over asks and keeps the save of the game.
    await p.click("#menubtn");
    await p.click("#morebtn");
    const before = await p.evaluate(() => session);
    await p.click("#restart");
    await answer(p, "Cancel");
    assert.equal(await p.evaluate(() => session), before);
    await p.click("#restart");
    await answer(p, "Start over");
    await p.waitForFunction((n) => session !== n, before);
    assert.equal(await first(p), 4);
    // Full storage: the player is told, and the last good save stays.
    await p.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("com.")) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); }; });
    await write(p, 5);
    assert.match(await p.textContent("#status"), /Storage is full/);
    assert.equal(await stored(p, ownKey(B)), 4);
    await context.close();
  }

  async function states() {
    const context = await browser.newContext();
    const p = await visit(context);
    await load(p, A); await loaded(p, A);
    // A state of an older release has the old fingerprint in its key.
    await p.evaluate(async (old) => {
      new Uint8Array(gba.mmu.save.buffer)[0] = 21;
      const s = { ...gba.saveState(), savedAt: 1000 };
      new Uint8Array(gba.mmu.save.buffer)[0] = 0;
      await idb("readwrite", (st) => st.put(s, old + ":manual"));
    }, A.old);
    await p.evaluate(() => loadManual());
    assert.equal(await p.evaluate(() => lastStatus.err), false, "the old state loads");
    await p.evaluate(() => saveManual());
    const all = () => p.evaluate(() => idb("readonly", (st) => st.getAllKeys()));
    assert.deepEqual((await all()).sort(), [A.old + ":manual", A.id + ":manual"].sort(), "both states exist");
    assert.ok(await p.isVisible("#undo"));
    await p.click("#undo");
    await p.waitForFunction(() => $("undo").hidden && !lastStatus.err);
    assert.deepEqual(await all(), [A.old + ":manual"], "undo removes only the new one");
    assert.equal(await p.evaluate(async () => (await getState("manual")).savedAt), 1000);
    // Overwrite and undo gives the earlier state back.
    const at = await p.evaluate(async () => { await saveManual(); const { savedAt } = await getState("manual"); await new Promise((r) => setTimeout(r, 5)); await saveManual(); return savedAt; });
    assert.ok(await p.evaluate(async () => (await getState("manual")).savedAt) > at);
    await p.evaluate(() => undo());
    assert.equal(await p.evaluate(async () => (await getState("manual")).savedAt), at);
    await context.close();
  }

  async function backup() {
    const context = await browser.newContext({ acceptDownloads: true });
    const p = await visit(context);
    await load(p, A); await loaded(p, A);
    await write(p, 11);
    await p.evaluate(async () => { await saveManual(); toggleVocab({ term: "川", meaning: "river", reading: "かわ" }); });
    await p.click("#menubtn");
    await p.click("#morebtn");
    await p.click("#sect-backup summary");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#backupexport")]);
    const old = path.join(dir, "backup.json");
    await download.saveAs(old);
    await write(p, 12); // the device goes on
    const stateAt = await p.evaluate(async () => { await new Promise((r) => setTimeout(r, 5)); await saveManual(); return (await getState("manual")).savedAt; });
    // Merge: the newer save and state stay.
    await p.setInputFiles("#backupimport", old);
    await p.waitForFunction(() => /Imported/.test($("backupstatus").textContent));
    assert.match(await p.textContent("#backupstatus"), /Newer saves kept: 2/);
    assert.equal(await stored(p, ownKey(A)), 12);
    assert.equal(await p.evaluate(async () => (await getState("manual")).savedAt), stateAt);
    // Without a date the player decides, and the running game does not write its old save back.
    const file2 = JSON.parse(fs.readFileSync(old, "utf8"));
    delete file2.saves.sram[0].savedAt;
    const undated = path.join(dir, "undated.json");
    fs.writeFileSync(undated, JSON.stringify(file2));
    await p.setInputFiles("#backupimport", undated);
    assert.match(await answer(p, "Use backup"), /two different saves/);
    await p.waitForFunction((k) => atob(localStorage.getItem(k)).charCodeAt(0) === 11, ownKey(A));
    await p.waitForFunction(() => /restarted/.test($("backupstatus").textContent));
    assert.equal(await first(p), 11);
    // Replace: Cancel changes nothing, the export is offered first.
    await write(p, 13);
    await p.click('[data-bmode="replace"]');
    const snapshot = () => p.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    const all = await snapshot();
    await p.setInputFiles("#backupimport", old);
    const [again] = await Promise.all([p.waitForEvent("download"), answer(p, "Export first")]);
    await again.saveAs(path.join(dir, "again.json"));
    assert.match(await answer(p, "Cancel"), /2 game saves and 1 words/);
    assert.equal(await snapshot(), all);
    await p.setInputFiles("#backupimport", old);
    await answer(p, "Replace");
    await p.waitForFunction((k) => atob(localStorage.getItem(k)).charCodeAt(0) === 11, ownKey(A));
    // And the exported file brings the newest save back.
    await p.click('[data-bmode="merge"]');
    await p.setInputFiles("#backupimport", path.join(dir, "again.json"));
    await p.waitForFunction((k) => atob(localStorage.getItem(k)).charCodeAt(0) === 13, ownKey(A));
    await context.close();
  }

  async function twoTabs() {
    const context = await browser.newContext();
    const one = await visit(context), two = await visit(context);
    await one.evaluate(() => toggleVocab({ term: "山", meaning: "mountain" }));
    await two.waitForFunction(() => vocab.length === 1);
    await Promise.all([one.evaluate(() => toggleVocab({ term: "川", meaning: "river" })), two.evaluate(() => toggleVocab({ term: "空", meaning: "sky" }))]);
    await one.evaluate(() => persist());
    for (const p of [one, two]) await p.waitForFunction(() => vocab.length === 3);
    await one.evaluate(() => toggleVocab(vocab.find((v) => v.term === "山")));
    await one.evaluate(() => undo());
    await two.waitForFunction(() => vocab.length === 3);
    // Both tabs share a code. A tap on the panel reaches only the tab in use.
    const panel = await context.newPage();
    await panel.goto(base + "/panel?code=" + await one.evaluate(() => pairCode));
    await panel.waitForSelector("#app");
    assert.equal(await one.evaluate(() => pairCode), await two.evaluate(() => pairCode));
    for (const p of [one, two]) await p.evaluate(() => { window.taps = 0; onCommand = () => { taps++; }; });
    await two.bringToFront();
    await two.locator("body").click({ position: { x: 1, y: 1 } });
    await two.evaluate(() => publishState(true));
    await two.waitForTimeout(100);
    await panel.click("#ptranslate");
    await two.waitForFunction(() => taps === 1);
    assert.equal(await one.evaluate(() => taps), 0);
    await context.close();
  }

  const only = process.argv.slice(2);
  try {
    const results = await Promise.allSettled([migration, copyAndSav, states, backup, twoTabs]
      .filter((f) => !only.length || only.includes(f.name))
      .map(async (f) => { try { await f(); console.log("Passed", f.name); } catch (e) { console.error("Failed", f.name, e); throw e; } }));
    assert.deepEqual(errors, []);
    if (results.some((r) => r.status === "rejected")) process.exitCode = 1;
  } finally {
    await browser.close();
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
