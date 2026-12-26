// Read-only dictionary index: one byte-sorted text file, "key<TAB>payload" per line, after "# " notes.
// It stays one Buffer and is searched in place, so nothing is parsed at load time.
const fs = require("fs");

const NEWLINE = 10;
const HASH = 35;

class IndexFile {
  constructor(buffer) {
    this.buffer = buffer;
    this.meta = {};
    let start = 0;
    while (buffer[start] === HASH) {
      const end = buffer.indexOf(NEWLINE, start);
      if (end < 0) break;
      const m = /^# ([a-z]+): (.*)$/.exec(buffer.toString("utf8", start, end));
      if (m) this.meta[m[1]] = m[2];
      start = end + 1;
    }
    this.start = start;
    if (this.meta.format !== "1" || buffer.at(-1) !== NEWLINE) throw new Error("Unsupported dictionary index");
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

// Write beside the old index, check it, then rename: a failed build keeps the last good file.
function writeIndex(file, notes, entries) {
  const header = Object.entries({ format: 1, ...notes }).map(([k, v]) => `# ${k}: ${v}\n`).join("");
  const lines = [...entries].map(([key, payload]) => Buffer.from(`${key}\t${payload}\n`)).sort(Buffer.compare);
  const buffer = Buffer.concat([Buffer.from(header), ...lines]);
  const index = new IndexFile(buffer);
  for (const [key, payload] of entries) {
    if (/[\t\n]/.test(key + payload) || index.get(key) !== payload) throw new Error("Index check failed");
  }
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, buffer);
    fs.renameSync(temporary, file);
  } finally { fs.rmSync(temporary, { force: true }); }
  return buffer.length;
}

module.exports = { IndexFile, writeIndex };
