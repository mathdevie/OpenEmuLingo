// Bounded two-tier (in-memory LRU + persistent disk) cache for synthesized TTS audio.
// Zero external dependencies. Atomic writes (temp file + rename) and header validation prevent corrupt cache hits.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const EXT_BY_TYPE = { "audio/wav": ".wav", "audio/mpeg": ".mp3", "audio/ogg": ".ogg" };
const TYPE_BY_EXT = { ".wav": "audio/wav", ".mp3": "audio/mpeg", ".ogg": "audio/ogg" };

function ttsCacheKey({ text = "", voice = "", language = "", model = "", style = "" }) {
  const normLang = String(language || "").trim().toLowerCase();
  return crypto.createHash("sha256")
    .update(JSON.stringify({ v: 1, text, voice, language: normLang, model, style }))
    .digest("hex");
}

function isValidCachedAudio(buf, type) {
  if (!Buffer.isBuffer(buf) || !buf.length) return false;
  if (type === "audio/wav") {
    return buf.length >= 44
      && buf.subarray(0, 4).toString("ascii") === "RIFF"
      && buf.subarray(8, 12).toString("ascii") === "WAVE";
  }
  if (type === "audio/mpeg") {
    const isId3 = buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const isMpegSync = buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return isId3 || isMpegSync;
  }
  if (type === "audio/ogg") return buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "OggS";
  return false;
}

class TtsCache {
  constructor({
    dir = "",
    maxEntries = 200,
    maxBytes = 64 * 1024 * 1024,
    memMaxEntries = 100,
    memMaxBytes = 32 * 1024 * 1024,
  } = {}) {
    const cleanedDir = String(dir || "").trim();
    this.dir = cleanedDir && cleanedDir.toLowerCase() !== "none" ? cleanedDir : "";
    this.maxEntries = Math.max(1, Number(maxEntries) || 200);
    this.maxBytes = Math.max(1024, Number(maxBytes) || 64 * 1024 * 1024);
    this.memMaxEntries = Math.max(1, Number(memMaxEntries) || 100);
    this.memMaxBytes = Math.max(1024, Number(memMaxBytes) || 32 * 1024 * 1024);
    this.mem = new Map();
    this.memBytes = 0;
    this.seq = 0;
  }

  _putMem(key, audio) {
    if (this.mem.has(key)) {
      this.memBytes -= this.mem.get(key).body.length;
      this.mem.delete(key);
    }
    if (audio.body.length > this.memMaxBytes) return;
    this.mem.set(key, audio);
    this.memBytes += audio.body.length;
    while (this.mem.size > this.memMaxEntries || this.memBytes > this.memMaxBytes) {
      const [k, v] = this.mem.entries().next().value;
      this.mem.delete(k);
      this.memBytes -= v.body.length;
    }
  }

  get(key) {
    if (this.mem.has(key)) {
      const hit = this.mem.get(key);
      this.mem.delete(key);
      this.mem.set(key, hit);
      return { ...hit, source: "memory" };
    }
    if (!this.dir) return null;
    for (const [ext, type] of Object.entries(TYPE_BY_EXT)) {
      const file = path.join(this.dir, key + ext);
      let buf;
      try {
        buf = fs.readFileSync(file);
      } catch {
        continue;
      }
      if (!isValidCachedAudio(buf, type)) {
        try { fs.unlinkSync(file); } catch {}
        return null;
      }
      try {
        const now = new Date();
        fs.utimesSync(file, now, now);
      } catch {}
      const hit = { body: buf, type };
      this._putMem(key, hit);
      return { ...hit, source: "disk" };
    }
    return null;
  }

  set(key, audio) {
    if (!audio || !isValidCachedAudio(audio.body, audio.type)) return false;
    this._putMem(key, audio);
    if (!this.dir) return true;
    const ext = EXT_BY_TYPE[audio.type];
    if (!ext || audio.body.length > this.maxBytes) return false;
    const target = path.join(this.dir, key + ext);
    const tmp = path.join(this.dir, `.${key}.${process.pid}.${++this.seq}.tmp`);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(tmp, audio.body);
      fs.renameSync(tmp, target);
      this.pruneDisk();
      return true;
    } catch {
      try { fs.unlinkSync(tmp); } catch {}
      return false;
    }
  }

  pruneDisk() {
    if (!this.dir) return;
    let names;
    try { names = fs.readdirSync(this.dir); }
    catch { return; }
    const entries = [];
    let totalBytes = 0;
    for (const name of names) {
      const ext = path.extname(name);
      if (!TYPE_BY_EXT[ext]) continue;
      const full = path.join(this.dir, name);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        entries.push({ full, mtimeMs: st.mtimeMs, size: st.size });
        totalBytes += st.size;
      } catch {}
    }
    if (entries.length <= this.maxEntries && totalBytes <= this.maxBytes) return;
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let count = entries.length;
    for (const item of entries) {
      if (count <= this.maxEntries && totalBytes <= this.maxBytes) break;
      try {
        fs.unlinkSync(item.full);
        count--;
        totalBytes -= item.size;
      } catch {}
    }
  }
}

module.exports = { TtsCache, ttsCacheKey, isValidCachedAudio, EXT_BY_TYPE, TYPE_BY_EXT };
