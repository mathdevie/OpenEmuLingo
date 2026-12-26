// Read-only dictionary index: one byte-sorted text file, "key<TAB>payload" per line, after "# " notes.
// It stays one Buffer and is searched in place, so nothing is parsed at load time.
const fs = require("fs");
const crypto = require("crypto");

const NEWLINE = 10;
const HASH = 35;
const FORMAT = "2";
const digest = (data) => crypto.createHash("sha256").update(data).digest("hex");

class IndexFile {
  constructor(buffer) {
    this.buffer = buffer;
    this.meta = {};
    let start = 0;
    while (buffer[start] === HASH) {
      const end = buffer.indexOf(NEWLINE, start);
      if (end < 0) break;
      const m = /^# ([a-z0-9]+): (.*)$/.exec(buffer.toString("utf8", start, end));
      if (m) this.meta[m[1]] = m[2];
      start = end + 1;
    }
    this.start = start;
    if (this.meta.format !== FORMAT) throw new Error("unsupported index, build it again");
    if (this.meta.sha256 !== digest(buffer.subarray(start))) throw new Error("damaged index, build it again");
  }

  get(key) {
    const { buffer } = this;
    const wanted = Buffer.from(key + "\t");
    let lo = this.start;
    let hi = buffer.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const line = Math.max(lo, buffer.lastIndexOf(NEWLINE, mid - 1) + 1);
      const end = buffer.indexOf(NEWLINE, mid);
      const order = buffer.compare(wanted, 0, wanted.length, line, Math.min(line + wanted.length, end));
      if (order === 0) return buffer.toString("utf8", line + wanted.length, end);
      if (order < 0) lo = end + 1;
      else hi = line;
    }
    return null;
  }
}

// Write beside the old index, read it back and check it, then rename: a failed build keeps the last good file.
function writeIndex(file, notes, entries) {
  const lines = Buffer.concat([...entries].map(([key, payload]) => Buffer.from(`${key}\t${payload}\n`)).sort(Buffer.compare));
  const header = Object.entries({ format: FORMAT, ...notes, entries: entries.size, sha256: digest(lines) }).map(([k, v]) => `# ${k}: ${v}\n`).join("");
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, Buffer.concat([Buffer.from(header), lines]));
    const index = new IndexFile(fs.readFileSync(temporary));
    for (const [key, payload] of entries) {
      if (/[\t\n]/.test(key + payload) || index.get(key) !== payload) throw new Error("Index check failed");
    }
    fs.renameSync(temporary, file);
    return index.buffer.length;
  } finally { fs.rmSync(temporary, { force: true }); }
}

module.exports = { IndexFile, writeIndex };
