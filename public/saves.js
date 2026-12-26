// In-game saves (SRAM) in localStorage, one entry for each version of a game.
// Older releases used only the four-letter cartridge code, so two versions of a game shared one entry.
// That old entry is read until the version in use has written its own, and it is not deleted.
// Shared by the browser (window.LingoSaves) and node --test (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoSaves = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const PREFIX = "com.endrift.gbajs.";
  const TIMES = "gbat-save-times"; // { key: milliseconds }. The entries themselves stay plain base64.
  const OWN_RE = /^(.*)\.([0-9a-z]+-[0-9a-f]{16})$/;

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

  // The sampled fingerprint of older releases. Save states still use it as a second place to look.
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

  const oldKey = (code) => PREFIX + code;
  const ownKey = (code, id) => PREFIX + code + "." + id;
  function parseKey(key) {
    const rest = String(key).slice(PREFIX.length);
    const own = OWN_RE.exec(rest);
    return own ? { code: own[1], id: own[2] } : { code: rest, id: "" };
  }

  function times(storage) {
    try {
      const map = JSON.parse(storage.getItem(TIMES) || "{}");
      return map && typeof map === "object" && !Array.isArray(map) ? map : {};
    } catch { return {}; }
  }
  const timeOf = (storage, key) => Number(times(storage)[key]) || 0;
  function setTime(storage, key, at) {
    const map = times(storage);
    if (at) map[key] = at; else delete map[key];
    try { storage.setItem(TIMES, JSON.stringify(map)); } catch {}
  }

  // Entries that versions of this game wrote themselves, newest first.
  function versions(storage, code) {
    const out = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(PREFIX)) continue;
      const info = parseKey(key);
      if (info.id && info.code === code) out.push({ key, at: timeOf(storage, key) });
    }
    return out.sort((x, y) => y.at - x.at);
  }

  // What the game will read, and a save of another version when there is a choice to make.
  function find(storage, code, id) {
    const key = ownKey(code, id);
    const own = storage.getItem(key);
    if (own) return { key, data: own, source: "own", other: null };
    const old = storage.getItem(oldKey(code)) || "";
    // Games without a code are not versions of each other.
    const other = code ? versions(storage, code)[0] : null;
    const data = other && storage.getItem(other.key);
    return { key, data: old, source: old ? "old" : "", other: data && data !== old ? { ...other, data } : null };
  }

  // Writes, reads back, and reports the truth. Nothing is lost when it returns false.
  function store(storage, code, id, data, now = Date.now()) {
    const key = ownKey(code, id);
    const write = () => {
      try { storage.setItem(key, data); } catch { return false; }
      return storage.getItem(key) === data;
    };
    let ok = write();
    const old = ok ? null : storage.getItem(oldKey(code));
    if (old) {
      // Storage is full. Older releases replaced the old entry here, so only now it gives its space to the new one.
      storage.removeItem(oldKey(code));
      ok = write();
      if (!ok) try { storage.setItem(oldKey(code), old); } catch {}
    }
    if (ok) setTime(storage, key, now);
    return ok;
  }

  return { PREFIX, TIMES, fingerprint, oldFingerprint, romCode, oldKey, ownKey, parseKey, times, timeOf, setTime, versions, find, store };
});
