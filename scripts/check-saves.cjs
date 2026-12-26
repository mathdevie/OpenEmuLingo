// Optional Chrome test of the player's data with the real emulator, IndexedDB and tabs.
// Needs Playwright, like check-thor.cjs. The games are generated here and contain only an endless loop.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { startApp, fakeFetch } = require("../test/helpers");
const Saves = require("../public/store.js");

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
const sav = (n, size = 0x8000) => Buffer.alloc(size, n);
const file = (n, size) => ({ name: n + ".sav", mimeType: "application/octet-stream", buffer: sav(n, size) });
const OLD = "com.endrift.gbajs.";

(async () => {
  const mock = fakeFetch(() => ({ json: { message: { content: "{}" } } }));
  const { base, close } = await startApp({ fetchImpl: mock });
  // A name of the home network: plain HTTP without Web Locks and other secure features.
  const browser = await chromium.launch({ channel: "chrome", args: ["--host-resolver-rules=MAP game.lan 127.0.0.1"] });
  const lan = base.replace("127.0.0.1", "game.lan");
  const errors = [];
  async function visit(context, { seed, url = base, wait = true } = {}) {
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => errors.push(e.message));
    if (seed) { await p.goto(url + "/panel.html"); await p.evaluate(seed.run, seed.arg); }
    await p.goto(url);
    if (wait) await started(p);
    return p;
  }
  // Also for conditions that wait themselves. A page that reloads is asked again.
  async function until(p, condition) {
    for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (await p.evaluate(condition).catch(() => false)) return;
    throw new Error("timeout: " + condition);
  }
  const started = (p) => until(p, async () => { await ready; return tabs.active && !stopped && serverUp && gba.mmu.bios && !!serverCfg; });
  const load = (p, r) => p.setInputFiles("#rom", r.file);
  const loaded = (p, r) => p.waitForFunction((id) => romId === id && gba.hasRom() && !gba.paused, r.id);
  const first = (p) => p.evaluate(() => new Uint8Array(gba.mmu.save.buffer)[0]);
  const stored = (p, r) => p.evaluate(async (id) => (await store.read("saves", id))?.data[0], r.id);
  const question = async (p) => { await p.waitForSelector("#ask[open]"); return [await p.textContent("#asktext"), await p.locator("#askactions button").allTextContents()]; };
  const answer = async (p, label) => { const [text] = await question(p); await p.locator("#askactions button", { hasText: label }).click(); return text; };
  // As the game does it: a byte in the cartridge, then the core stores it when the writing is quiet.
  const write = (p, n) => p.evaluate(async (v) => { gba.mmu.save.store8(0, v); gba.mmu.save.writePending = true; await flushSave(); }, n);
  // The browser of a player with an older release.
  const oldPlayer = (r) => ({ arg: { r, save: sav(7).toString("base64"), other: sav(6).toString("base64") }, run: async ({ r, save, other }) => {
    localStorage.setItem("com.endrift.gbajs.TEST", save);
    localStorage.setItem("com.endrift.gbajs.MORE", other);
    localStorage.setItem("gbat-save-times", JSON.stringify({ "com.endrift.gbajs.TEST": Date.UTC(2025, 4, 6) }));
    localStorage.setItem("gbat-vocab", JSON.stringify([{ term: "川", meaning: "river" }]));
    localStorage.setItem("gbat-entries", JSON.stringify([{ at: 5, src: "auto", dst: "English", data: { original: "Hi", translation: "Hola", regions: [] } }]));
    const state = { version: 1, romCode: "TEST", savedAt: Date.UTC(2025, 4, 7), state: { mmu: { ram: new Uint16Array(0x20000).fill(3), iram: new Uint16Array(0x4000) } } };
    await new Promise((resolve, reject) => {
      const q = indexedDB.open("gba-translator", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("states");
      q.onsuccess = () => { const tx = q.result.transaction("states", "readwrite"); tx.objectStore("states").put(state, r.old + ":manual"); tx.oncomplete = () => { q.result.close(); resolve(); }; };
      q.onerror = reject;
    });
  } });
  const oldEntries = (p) => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => /^com|vocab|entries/.test(k)).sort()));

  async function migration() {
    const context = await browser.newContext();
    const p = await visit(context, { seed: oldPlayer(A) });
    const before = await oldEntries(p);
    assert.deepEqual(await p.evaluate(() => [vocab.length, entries.length]), [1, 1]);
    // Nobody knows which version the old save is for. The player is asked one time.
    await load(p, A);
    const [text, buttons] = await question(p);
    assert.match(text, /Which save is for Red\.gba/);
    assert.match(buttons[0], /Old save · .*2025/);
    assert.deepEqual([buttons.length, buttons[1]], [2, "None"]);
    assert.ok(await p.evaluate(() => !romBuffer), "the game waits");
    await p.locator("#askactions button").first().click();
    assert.match(await answer(p, "Old save"), /Which save state/);
    await loaded(p, A);
    assert.equal(await first(p), 7);
    assert.ok(await p.evaluate(async () => (await readState()).state.state.mmu.ram[0] === 3));
    await write(p, 8);
    assert.equal(await stored(p, A), 8);
    // Another version: the old save, or the newer one of the first version. Closing the question asks again later.
    await load(p, B);
    assert.equal((await question(p))[1].length, 3);
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => /save state/.test($("asktext").textContent));
    await p.keyboard.press("Escape");
    await loaded(p, B);
    assert.equal(await first(p), 0);
    await load(p, B);
    await answer(p, "Red.gba");
    await answer(p, "None");
    await loaded(p, B);
    assert.equal(await first(p), 8);
    await write(p, 9);
    await p.reload();
    await started(p);
    await load(p, A); await loaded(p, A);
    assert.equal(await first(p), 8, "each version reads its own save");
    await load(p, B); await loaded(p, B);
    assert.equal(await first(p), 9);
    assert.equal(await oldEntries(p), before, "the old entries stay");
    // A wrong file leaves the running game alone.
    await p.setInputFiles("#rom", { name: "x.gba", mimeType: "application/octet-stream", buffer: Buffer.alloc(300) });
    await p.waitForFunction(() => $("status").className === "err");
    assert.equal(await first(p), 9);
    await context.close();
  }

  // The tab closes at different moments of the first start. The next start must have everything.
  async function closedMigration() {
    for (const ms of [0, 5, 320, 335, 350, 380]) {
      const context = await browser.newContext();
      const keep = await context.newPage(); // the browser itself stays open
      await visit(context, { seed: oldPlayer(A), wait: false }).then(async (p) => { await p.waitForTimeout(ms); await p.close(); });
      await keep.close();
      const p = await visit(context);
      const got = await p.evaluate(async () => [vocab.length, entries.length, (await store.all("old")).length, Object.keys(localStorage).filter((k) => k.startsWith("com.")).length]);
      assert.deepEqual(got, [1, 1, 3, 2], "closed after " + ms + " ms");
      await context.close();
    }
  }

  // A tab that closes while it writes leaves a complete save: its bytes and its date belong together.
  async function closedWrites() {
    const context = await browser.newContext();
    let last = 0;
    for (const ms of [0, 3, 7, 12, 20, 31]) {
      const p = await visit(context);
      await load(p, A); await loaded(p, A);
      const got = await p.evaluate(async () => { const s = await store.read("saves", romId); return s ? [s.data[0], new Set(s.data).size, s.at, s.rev] : null; });
      if (got) { assert.deepEqual(got.slice(0, 3), [got[3] % 250 + 1, 1, got[3] * 1000], "one whole save"); assert.ok(got[3] >= last); last = got[3]; }
      await p.evaluate(() => { window.go = async () => { for (;;) { const rev = game.rev + 1; await store.putSave({ id: romId, code: "TEST", name: "", at: rev * 1000, data: new Uint8Array(0x8000).fill(rev % 250 + 1) }, game.rev); game.rev = rev; } }; go().catch(() => {}); });
      await p.waitForTimeout(ms);
      await p.close();
    }
    assert.ok(last > 0);
    await context.close();
  }

  async function savFiles() {
    const context = await browser.newContext({ acceptDownloads: true });
    const p = await visit(context);
    await load(p, A); await loaded(p, A);
    await p.setInputFiles("#sav", file(3));
    await p.waitForFunction(() => /Save loaded/.test($("status").textContent));
    assert.deepEqual([await first(p), await stored(p, A)], [3, 3]);
    // Replacing a save asks. Cancel keeps it.
    await p.setInputFiles("#sav", file(4));
    assert.match(await answer(p, "Cancel"), /4\.sav/);
    assert.equal(await stored(p, A), 3);
    await p.setInputFiles("#sav", file(4));
    await answer(p, "Replace");
    await until(p, async () => (await store.read("saves", romId)).data[0] === 4);
    assert.equal(await first(p), 4);
    // Empty, short, or for another cartridge: refused.
    for (const wrong of [file(4, 100), file(255), file(5, 0x20000)]) {
      await p.evaluate(() => setStatus(""));
      await p.setInputFiles("#sav", wrong);
      await p.waitForFunction(() => /does not fit/.test($("status").textContent));
    }
    assert.equal(await stored(p, A), 4);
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
    await context.close();
  }

  async function fullStorage() {
    const context = await browser.newContext({ acceptDownloads: true });
    const cdp = await context.newCDPSession(await context.newPage());
    const quota = (n) => cdp.send("Storage.overrideQuotaForOrigin", { origin: new URL(base).origin, ...(n ? { quotaSize: n } : {}) });
    await quota(400e3); // before the first write: Chrome remembers the free space for a while
    const p = await visit(context);
    await load(p, A); await loaded(p, A);
    await write(p, 4);
    // Pictures, or another page of this address, take the rest.
    const full = await p.evaluate(async () => {
      const noise = () => crypto.getRandomValues(new Uint8Array(3e4));
      for (let n = 0; n < 50; n++) try { await store.write((on) => on("lists").put(noise(), "other" + n)); } catch (e) { return e.name; }
    });
    assert.equal(full, "QuotaExceededError");
    await write(p, 5);
    assert.match(await p.textContent("#status"), /not kept: storage is full/);
    assert.equal(await stored(p, A), 4, "the last good save stays");
    const [text, buttons] = await question(p);
    assert.deepEqual([/storage is full/.test(text), buttons], [true, ["Download .sav", "Close"]]);
    const [download] = await Promise.all([p.waitForEvent("download"), answer(p, "Download .sav")]);
    await download.saveAs(path.join(dir, "full.sav"));
    assert.equal(fs.readFileSync(path.join(dir, "full.sav"))[0], 5);
    await write(p, 6); // one message, not one for each save
    assert.ok(await p.isHidden("#ask"));
    // Another game would forget it, so that asks.
    await load(p, B);
    assert.match(await answer(p, "Cancel"), /not stored/);
    assert.equal(await first(p), 6);
    await quota(0);
    await write(p, 7);
    assert.equal(await stored(p, A), 7);
    await context.close();
  }

  async function states() {
    const context = await browser.newContext();
    const p = await visit(context);
    await load(p, A); await loaded(p, A);
    await p.evaluate(() => saveManual());
    assert.ok(await p.isHidden("#undo"));
    const at = await p.evaluate(async () => { const { at } = await readState(); await new Promise((r) => setTimeout(r, 5)); await saveManual(); return at; });
    assert.ok(await p.evaluate(async () => (await readState()).at) > at);
    await p.click("#undo");
    await p.waitForFunction(() => $("undo").hidden && !lastStatus.err);
    assert.equal(await p.evaluate(async () => (await readState()).at), at, "undo gives the earlier state back");
    await p.evaluate(() => loadManual());
    assert.equal(await p.evaluate(() => lastStatus.err), false);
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
    const stateAt = await p.evaluate(async () => { await new Promise((r) => setTimeout(r, 5)); await saveManual(); return (await readState()).at; });
    // Merge: the newer save and state stay.
    await p.setInputFiles("#backupimport", old);
    await p.waitForFunction(() => /Imported/.test($("backupstatus").textContent));
    assert.match(await p.textContent("#backupstatus"), /Newer saves kept: 2/);
    assert.equal(await stored(p, A), 12);
    assert.equal(await p.evaluate(async () => (await readState()).at), stateAt);
    // Without a date the player decides, and the running game does not write its old save back.
    const change = (name, fn) => { const f = JSON.parse(fs.readFileSync(old, "utf8")); fn(f); fs.writeFileSync(path.join(dir, name), JSON.stringify(f)); return path.join(dir, name); };
    await p.setInputFiles("#backupimport", change("undated.json", (f) => { f.saves[0].at = 0; }));
    assert.match(await answer(p, "Use backup"), /two different saves/);
    await p.waitForFunction(() => /restarted/.test($("backupstatus").textContent));
    assert.deepEqual([await stored(p, A), await first(p)], [11, 11]);
    await write(p, 13);
    assert.equal(await stored(p, A), 13, "the game goes on from the imported save");
    // The tab closed after the import and before its settings: the next start applies them.
    const other = await context.newPage();
    await other.goto(base + "/robots.txt");
    await p.evaluate(() => store.write((on) => on("meta").put({ prefs: { speed: 2 }, panelPrefs: {}, server: {} }, "settings")));
    await p.reload();
    await until(p, async () => { await ready; return tabs.active && prefs.speed === 2; });
    await started(p);
    await load(p, A); await loaded(p, A);
    assert.equal(await first(p), 13);
    await p.click("#menubtn");
    await p.click("#morebtn");
    await p.click("#sect-backup summary");
    await other.close();
    // A damaged file changes nothing and names the part.
    await p.click('[data-bmode="replace"]');
    const snapshot = () => p.evaluate(async () => LingoStore.toText([await store.all("saves"), await store.all("states"), await store.read("lists", "words")]));
    const all = await snapshot();
    await p.setInputFiles("#backupimport", change("bad.json", (f) => { f.saves[0].data.data = ""; }));
    await p.waitForFunction(() => /damaged or incomplete \(saves\)/.test($("backupstatus").textContent));
    // Replace: the export is offered first. If it fails, the import stops.
    await p.setInputFiles("#backupimport", old);
    await p.evaluate(() => { window.realExport = LingoBackup.exportText; LingoBackup.exportText = async () => { throw new Error("disk"); }; });
    await answer(p, "Export first");
    await p.waitForFunction(() => /disk/.test($("backupstatus").textContent));
    assert.ok(await p.isHidden("#ask"));
    await p.evaluate(() => { LingoBackup.exportText = realExport; });
    await p.setInputFiles("#backupimport", old);
    const [again] = await Promise.all([p.waitForEvent("download"), answer(p, "Export first")]);
    await again.saveAs(path.join(dir, "again.json"));
    assert.match(await answer(p, "Cancel"), /2 game saves and 1 words/);
    assert.equal(await snapshot(), all);
    await p.setInputFiles("#backupimport", old);
    await answer(p, "Replace");
    await until(p, async () => (await store.read("saves", romId)).data[0] === 11);
    // And the exported file brings the newest save back.
    await p.click('[data-bmode="merge"]');
    await p.setInputFiles("#backupimport", path.join(dir, "again.json"));
    await until(p, async () => (await store.read("saves", romId)).data[0] === 13);
    // A file of an older release does not say the version: it replaces nothing and asks for the running game.
    const v1 = path.join(dir, "v1.json");
    fs.writeFileSync(v1, JSON.stringify({ schemaVersion: 1, app: "OpenEmuLingo", exportedAt: new Date().toISOString(), vocab: [], history: [], settings: { prefs: {} },
      saves: { sram: [{ key: OLD + "TEST", encoding: "base64", data: sav(21).toString("base64"), byteLength: 0x8000 }], states: [] } }));
    await p.setInputFiles("#backupimport", v1);
    assert.match((await question(p))[1].join(), /This version.*Old save/);
    await answer(p, "This version");
    await p.waitForFunction(() => /Imported/.test($("backupstatus").textContent));
    assert.equal(await stored(p, A), 13);
    await context.close();
  }

  // One tab in use, also on plain HTTP.
  async function twoTabs() {
    const context = await browser.newContext();
    const one = await visit(context, { url: lan });
    assert.deepEqual(await one.evaluate(() => [isSecureContext, "locks" in navigator]), [false, false]);
    assert.match(await one.textContent("#panelurl"), /^http:\/\/game\.lan:\d+\/panel/, "the address of this browser");
    await load(one, A); await loaded(one, A);
    await write(one, 31);
    await one.evaluate(() => toggleVocab({ term: "山", meaning: "mountain" }));
    const two = await visit(context, { url: lan, wait: false });
    assert.deepEqual(await question(two), ["Open in another tab.", ["Use here"]]);
    await two.keyboard.press("Escape");
    assert.deepEqual((await question(two))[1], ["Use here"], "no way around it");
    assert.equal(await one.evaluate(() => stopped), false);
    // The panel belongs to no tab.
    const panel = await context.newPage();
    await panel.goto(lan + "/panel?code=" + await one.evaluate(() => pairCode));
    await panel.waitForSelector("#app");
    // The game in the first tab is in the middle of a save.
    await one.evaluate(() => { gba.mmu.save.store8(0, 32); gba.mmu.save.writePending = true; gba.seenSave = true; });
    await answer(two, "Use here");
    await started(two);
    assert.equal(await stored(two, A), 32, "the first tab saved, then stopped");
    assert.deepEqual(await two.evaluate(() => vocab.map((v) => v.term)), ["山"]);
    assert.deepEqual([await one.evaluate(() => [stopped, gba.paused, events.readyState]), await question(one)], [[true, true, 2], ["Open in another tab.", ["Use here"]]]);
    await assert.rejects(one.evaluate(() => store.putSave({ id: romId, data: new Uint8Array(0x8000).fill(1) }, 2)));
    // Words and taps of the panel go to the tab in use.
    await two.evaluate(() => { toggleVocab({ term: "空", meaning: "sky" }); window.taps = 0; onCommand = () => { taps++; }; });
    await panel.click("#ptranslate");
    await two.waitForFunction(() => taps === 1);
    // And back again.
    await answer(one, "Use here");
    await started(one);
    assert.equal(await one.evaluate(() => vocab.length), 2);
    await two.waitForSelector("#ask[open]");
    await load(one, A); await loaded(one, A);
    assert.equal(await first(one), 32);
    await context.close();
  }

  const only = process.argv.slice(2);
  try {
    const results = await Promise.allSettled([migration, closedMigration, closedWrites, savFiles, fullStorage, states, backup, twoTabs]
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
