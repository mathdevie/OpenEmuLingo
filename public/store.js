// Game saves, save states, words and history, all in one IndexedDB database.
// Every change is one transaction: all of it is stored, or nothing. Only the tab in use can write.
// Shared by the browser (window.LingoStore) and node --test (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./anki.js"));
  else root.LingoStore = factory(root.LingoAnki);
})(typeof self !== "undefined" ? self : this, function (Anki) {
  "use strict";

  // saves, states: one record for each version of a game, by its fingerprint.
  //   { id, code, name, at (0 = no date), rev, data: Uint8Array } and { id, code, name, at, state }
  // old: saves and states of older releases that do not say their version. The player is asked once.
  // lists: "words" and "history". meta: "tab" (in use), "copied", "settings" (of an import), "asked:<id>".
  const STORES = ["saves", "states", "old", "lists", "meta"];
  const OLD_PREFIX = "com.endrift.gbajs.";
  const FULL_ID = /^[0-9a-z]+-[0-9a-f]{16}$/;

  // ---- Games
  // Every byte counts: a small patch must not look like the original game.
  function fingerprint(buffer) {
    const words = new Uint32Array(buffer, 0, buffer.byteLength >> 2);
    const tail = new Uint8Array(buffer, words.length * 4);
    let a = 0x811c9dc5 ^ buffer.byteLength, b = 0x9e3779b9;
    const mix = (v) => {
      a = Math.imul(a ^ v, 0x01000193);
      a ^= a >>> 15;
      b = Math.imul(b + v | 0, 0x85ebca77);
      b = b << 13 | b >>> 19;
    };
    for (let i = 0; i < words.length; i++) mix(words[i]);
    for (const v of tail) mix(v);
    const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
    return buffer.byteLength.toString(36) + "-" + hex(a) + hex(b);
  }

  // The sampled fingerprint of older releases. Two versions of a game can share it.
  function oldFingerprint(buffer) {
    const v = new Uint8Array(buffer);
    let h = 2166136261 ^ v.length;
    for (let i = 0; i < v.length; i += 4093) h = Math.imul(h ^ v[i], 16777619) >>> 0;
    return v.length.toString(36) + "-" + h.toString(36);
  }

  // Same rule as the emulator core: four letters, or fewer when a zero comes first.
  function romCode(buffer) {
    let code = "";
    for (const c of new Uint8Array(buffer, 0xAC, 4)) {
      if (!c) break;
      code += String.fromCharCode(c);
    }
    return code;
  }

  // The bytes of a save in a size that a cartridge has, or null. Some programs add a few bytes for the clock.
  const SIZES = [0x20000, 0x10000, 0x8000, 0x2000, 0x200];
  function cleanSave(bytes) {
    const size = SIZES.find((n) => bytes.length >= n && bytes.length < n + 0x200);
    return size ? bytes.slice(0, size) : null;
  }
  // The bytes for a cartridge of this size, or null when the save is for another kind.
  // Some programs write a larger file with nothing in the rest, and only 512 bytes for a small EEPROM.
  function fitSave(bytes, size) {
    if (size === 0x2000 && bytes.length >= 0x200 && bytes.length < 0x400) {
      const out = new Uint8Array(size).fill(255);
      out.set(bytes.subarray(0, 0x200));
      return isBlank(out) ? null : out;
    }
    const rest = bytes.subarray(size);
    return bytes.length < size || (rest.length >= 0x200 && !isBlank(rest)) || isBlank(bytes.subarray(0, size)) ? null : bytes.slice(0, size);
  }
  // A cartridge that was never saved holds only 00 or FF.
  const isBlank = (bytes) => (bytes[0] === 0 || bytes[0] === 255) && bytes.every((v) => v === bytes[0]);

  // An old record: { kind: "save" | "state", code, fp (states), at, data | state }. The same one always gets the same key.
  const oldKey = (o) => [o.kind, o.code, o.fp || "", o.at, o.data ? fingerprint(o.data.slice().buffer) : ""].join(":");

  // ---- Database
  function openDb(idb, name, stores) {
    return new Promise((resolve, reject) => {
      const r = idb.open(name, 1);
      // Without a list of stores, the database is only read. Do not create it.
      r.onupgradeneeded = () => { if (stores) for (const s of stores) r.result.createObjectStore(s); else r.transaction.abort(); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  const done = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  class Store {
    constructor(idb, tab) {
      this.idb = idb;
      this.tab = tab;
    }
    async open() { this.db = await openDb(this.idb, "openemulingo", STORES); }
    async read(name, key) { return this.db && done(this.db.transaction(name).objectStore(name).get(key)); }
    async all(name) { return this.db ? done(this.db.transaction(name).objectStore(name).getAll()) : []; }

    // change(on) gets on(name) => object store. It must not wait for anything else.
    write(change, { claim = false } = {}) {
      return new Promise((resolve, reject) => {
        if (!this.db) throw new Error("no storage");
        const tx = this.db.transaction(STORES, "readwrite", { durability: "strict" });
        const on = (name) => tx.objectStore(name);
        let why;
        const stop = (error) => { why = error; tx.abort(); };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(why || tx.error || new Error("not stored"));
        on("meta").get("tab").onsuccess = (e) => {
          if (!claim && e.target.result !== this.tab) return stop(Object.assign(new Error("another tab is in use"), { otherTab: true }));
          try { change(on, stop); } catch (error) { stop(error); }
        };
      });
    }
    // From now on this tab writes, and no other.
    claim() { return this.write((on) => on("meta").put(this.tab, "tab"), { claim: true }); }

    // The save, its date and its revision. "rev" is the stored one that this save follows:
    // a running game never writes over a save that it has not read.
    putSave(save, rev) {
      return this.write((on, stop) => {
        on("saves").get(save.id).onsuccess = (e) => {
          if ((e.target.result?.rev || 0) !== rev) return stop(new Error("the stored save has changed"));
          on("saves").put({ ...save, rev: rev + 1 }, save.id);
        };
      });
    }

    // Saves and states that can belong to this game, and that the player was not asked about yet.
    // Nothing in them says for which version they are, so the app does not choose.
    async candidates({ id, code, oldId, size }) {
      const [own, others, old, asked = []] = await Promise.all([this.read("saves", id), this.all("saves"), this.all("old"), this.read("meta", "asked:" + id)]);
      const found = old.filter((o) => (o.kind === "save" ? o.code === code : o.fp === oldId)).map((o) => ({ ...o, key: oldKey(o) }));
      // A new version of a game can continue with the save of another one.
      if (!own && code) for (const s of others) if (s.code === code) found.push({ ...s, kind: "save", copy: true, key: "copy:" + s.id });
      const known = own ? [own] : [];
      return found.filter((o) => {
        if (asked.includes(o.key)) return false;
        if (o.kind === "state") return true;
        return fitSave(o.data, size) && !known.some((k) => same(k.data, o.data)) && known.push(o);
      });
    }
    // The answer: this game gets a copy of the chosen records, and is not asked about any of them again.
    // The old records stay, for another version of the game.
    async answer({ id, code, name }, offered, chosen) {
      const asked = await this.read("meta", "asked:" + id) || [];
      await this.write((on) => {
        for (const { key, kind, copy, fp, ...o } of chosen) {
          const store = on(kind === "save" ? "saves" : "states");
          store.get(id).onsuccess = (e) => store.put({ ...o, id, code, name, rev: (e.target.result?.rev || 0) + 1 }, id);
        }
        on("meta").put([...asked, ...offered.map((o) => o.key)], "asked:" + id);
      });
    }
  }

  // ---- Data of older releases
  const parse = (storage, key) => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
  const isState = (s) => s?.version === 1 && typeof s.romCode === "string" && s.state?.mmu?.ram?.length === 0x20000 && s.state.mmu.iram?.length === 0x4000;

  // Saves by "code" or "code.fingerprint", and states by "fingerprint:manual", also from a backup.
  function sortOld(saves, states) {
    const out = { saves: [], states: [], old: [] };
    for (const { key, at, data } of saves) {
      const m = /^(.*?)(?:\.([0-9a-z]+-[0-9a-f]{16}))?$/.exec(key.slice(OLD_PREFIX.length));
      if (m[2]) out.saves.push({ id: m[2], code: m[1], name: "", at, rev: 1, data });
      else out.old.push({ kind: "save", code: m[1], at, data });
    }
    for (const { key, at, state } of states) {
      const [fp, slot] = key.split(":");
      if (slot !== "manual") continue;
      if (FULL_ID.test(fp)) out.states.push({ id: fp, code: state.romCode, name: "", at, state });
      else out.old.push({ kind: "state", code: state.romCode, fp, at, state });
    }
    return out;
  }

  async function oldData(storage, idb, now = Date.now()) {
    const date = (at) => (at > 0 && at <= now ? at : 0);
    const times = parse(storage, "gbat-save-times") || {};
    const saves = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key.startsWith(OLD_PREFIX)) continue;
      let data = null;
      try { data = cleanSave(Anki.base64ToBytes(storage.getItem(key))); } catch {}
      if (data && !isBlank(data)) saves.push({ key, at: date(times[key]), data });
    }
    const states = [];
    const db = await openDb(idb, "gba-translator").catch(() => null);
    if (db) {
      const store = db.transaction("states").objectStore("states");
      const [keys, list] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
      db.close();
      list.forEach(({ savedAt, ...state }, i) => { if (isState(state)) states.push({ key: String(keys[i]), at: date(savedAt), state }); });
    }
    const list = (key) => { const v = parse(storage, key); return Array.isArray(v) && v.length ? v : null; };
    return { ...sortOld(saves, states), words: list("gbat-vocab"), history: list("gbat-entries") };
  }

  // Once: copies the data of older releases, and reads the copy back. The old entries stay where they are.
  // If a tab closes on the way, the next start does it again.
  async function copyOldData(store, storage, idb) {
    if (await store.read("meta", "copied")) return;
    const found = await oldData(storage, idb);
    const records = [];
    for (const name of ["saves", "states"]) for (const r of found[name]) records.push([name, r.id, r]);
    for (const o of found.old) records.push(["old", oldKey(o), o]);
    for (const name of ["words", "history"]) if (found[name]) records.push(["lists", name, found[name]]);
    if (records.length) {
      await store.write((on) => {
        for (const [name, key, value] of records) on(name).put(value, key);
      });
      for (const [name, key, value] of records) {
        if (!same(await store.read(name, key), value)) throw new Error("the copy is not the same");
      }
    }
    await store.write((on) => on("meta").put(true, "copied"));
  }

  // ---- One text for a record with binary parts, for backups and for comparisons.
  const BINARY = Object.fromEntries([Uint8Array, Int8Array, Uint8ClampedArray, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array]
    .map((type) => [type.name, type]));
  function toText(value) {
    return JSON.stringify(value, (_, v) => {
      if (v instanceof ArrayBuffer) return { __bin: "ArrayBuffer", data: Anki.bytesToBase64(new Uint8Array(v)) };
      return ArrayBuffer.isView(v) ? { __bin: v.constructor.name, data: Anki.bytesToBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
    });
  }
  function fromText(text) {
    return JSON.parse(text, (_, v) => {
      if (typeof v?.__bin !== "string") return v;
      const { buffer } = strictBytes(v.data, v.byteLength);
      if (v.__bin === "ArrayBuffer") return buffer;
      if (!Object.hasOwn(BINARY, v.__bin)) throw new Error("unknown binary type");
      return new BINARY[v.__bin](buffer);
    });
  }
  // Damaged base64 must not pass as a shorter save.
  function strictBytes(data, length) {
    if (typeof data !== "string" || data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new Error("damaged data");
    const bytes = Uint8Array.from(Anki.base64ToBytes(data)); // with a buffer of its own
    if (length !== undefined && length !== bytes.length) throw new Error("damaged data");
    return bytes;
  }
  const same = (a, b) => toText(a) === toText(b);

  // ---- One tab in use. BroadcastChannel also works on plain HTTP, where Web Locks do not.
  class Tabs {
    // release: saves everything and stops this tab. It is called when another tab takes over.
    constructor(tab, release, channel = new BroadcastChannel("openemulingo")) {
      Object.assign(this, { tab, release, channel, active: false, waiting: new Set() });
      channel.onmessage = async ({ data: { type, from } }) => {
        if (type === "ask" && this.active) this.say("active");
        if (type === "release" && this.active) { await this.stop(); this.say("released"); }
        if (type === "claimed" && this.active) this.stop();
        for (const w of this.waiting) if (w.type === type) w.found(from);
      };
    }
    say(type) { this.channel.postMessage({ type, from: this.tab }); }
    stop() { this.active = false; return this.release(); }
    // Asks the other tabs. True when one answers with that word in time: a closed or sleeping tab does not.
    call(type, answer, ms) {
      return new Promise((resolve) => {
        const w = { type: answer, found: () => end(true) };
        const timer = setTimeout(() => end(false), ms);
        const end = (yes) => { clearTimeout(timer); this.waiting.delete(w); resolve(yes); };
        this.waiting.add(w);
        this.say(type);
      });
    }
    other() { return this.call("ask", "active", 500); }
    // The other tab saves first. Then this one is the only one that can write.
    async take(store, ask = false) {
      if (ask) await this.call("release", "released", 3000);
      await store.claim();
      this.active = true;
      this.say("claimed");
    }
  }

  return { OLD_PREFIX, FULL_ID, fingerprint, oldFingerprint, romCode, cleanSave, fitSave, isBlank, isState, oldKey, sortOld, Store, Tabs, copyOldData, toText, fromText, strictBytes, same };
});
