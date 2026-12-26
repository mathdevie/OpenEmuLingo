// Writes compact, checked indexes of the optional dictionaries outside git.
//   node scripts/build-dictionaries.cjs zh /path/to/cedict_1_0_ts_utf-8_mdbg.txt.gz
//   node scripts/build-dictionaries.cjs ja [/path/to/jmdict-eng-X.Y.Z.json.tgz]
// MDBG does not permit scripted access, so you download CC-CEDICT yourself in a browser.
// Without a file, JMdict comes from the current jmdict-simplified release on GitHub.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { Readable } = require("stream");
const zlib = require("zlib");
const { parseCedict } = require("../lib/dictionary/chinese");
const { addJmdictEntry, joinEntries } = require("../lib/dictionary/japanese");
const { writeIndex } = require("../lib/dictionary/index-file");
const { FILES } = require("../lib/dictionary");

const dir = process.env.DICTIONARY_DIR || path.join(__dirname, "..", ".cache", "dictionaries");
const CEDICT_PAGE = "https://www.mdbg.net/chinese/dictionary?page=cc-cedict";
const RELEASE = process.env.JMDICT_RELEASE_URL || "https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest";
const TIMEOUT = 120000;
const MAX_PACKED = 64 * 1024 * 1024;
const MAX_TEXT = 512 * 1024 * 1024;
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const incomplete = (name, why) => new Error(`This is not a complete ${name} file (${why})`);

async function download(url, limit) {
  const r = await fetch(url, { headers: { "User-Agent": "dictionary-build" }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > limit) throw new Error(`${url}: larger than ${limit} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function readLocal(file) {
  if (fs.statSync(file).size > MAX_TEXT) throw new Error(`${file}: larger than ${MAX_TEXT} bytes`);
  return fs.readFileSync(file);
}
const isGzip = (raw) => raw[0] === 0x1f && raw[1] === 0x8b;
const isZip = (raw) => raw.toString("latin1", 0, 2) === "PK";

const builders = {
  async zh(file = process.env.CEDICT_FILE) {
    if (!file) throw new Error(`Download "cedict_1_0_ts_utf-8_mdbg.txt.gz" in your browser from ${CEDICT_PAGE} and add its path: node scripts/build-dictionaries.cjs zh <file>`);
    const raw = readLocal(file);
    if (isZip(raw)) throw new Error("Unpack the .zip file first, or use the .txt.gz file");
    const text = (isGzip(raw) ? zlib.gunzipSync(raw, { maxOutputLength: MAX_TEXT }) : raw).toString("utf8");
    const edition = /^#! date=(\d{4}-\d\d-\d\d)/m.exec(text)?.[1];
    const declared = Number(/^#! entries=(\d+)/m.exec(text)?.[1]);
    const count = (text.match(/^\S+ \S+ \[[^\]]+\] \/.*\/\r?$/gm) || []).length;
    if (!edition || !declared || count !== declared) throw incomplete("CC-CEDICT", `${count} of ${declared || "?"} entries`);
    return { raw, count, entries: parseCedict(text), notes: {
      source: `CC-CEDICT, ${CEDICT_PAGE}`, edition,
      credit: "CC-CEDICT contributors, published by MDBG. Based on CEDICT, Copyright (C) 1997, 1998 Paul Andrew Denisowski",
      licence: "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/",
      changes: "Definitions removed. Readings merged by headword, classified and sorted by OpenEmuLingo",
    } };
  },

  async ja(file = process.env.JMDICT_FILE) {
    let raw;
    if (file) raw = readLocal(file);
    else {
      const release = JSON.parse(await download(RELEASE, 4 * 1024 * 1024));
      const asset = release.assets?.find((a) => /^jmdict-eng-\d.*\.json\.tgz$/.test(a.name));
      if (!asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest || "") || !(asset.size > 0)) throw new Error("No JMdict release with a checksum found");
      raw = await download(asset.browser_download_url, Math.min(MAX_PACKED, asset.size));
      if (raw.length !== asset.size || "sha256:" + sha256(raw) !== asset.digest) throw incomplete("JMdict", "size or SHA-256 differs");
    }
    if (isZip(raw)) throw new Error("Unpack the .zip file first, or use the .json.tgz file");
    // The archive holds one file with one entry per line. Read it as a stream: parsed whole, it needs 1 GB.
    const entries = new Map();
    let edition;
    let count = 0;
    let size = 0;
    let closed = false;
    const input = isGzip(raw) ? Readable.from([raw]).pipe(zlib.createGunzip()) : Readable.from([raw]);
    // readline does not report errors of its input.
    let failure;
    input.on("error", (e) => { failure = e; lines.close(); });
    const lines = readline.createInterface({ input, crlfDelay: Infinity });
    for await (const line of lines) {
      if ((size += line.length) > MAX_TEXT) throw new Error("The JMdict file is too large");
      edition ||= /^"dictDate": "(\d{4}-\d\d-\d\d)"/.exec(line)?.[1];
      if (!line.startsWith('{"id":')) continue;
      closed = /\}\]$/.test(line);
      addJmdictEntry(entries, JSON.parse(line.replace(/(?<=\})[,\]]$/, "")));
      count++;
    }
    if (failure) throw incomplete("JMdict", failure.message);
    // The file does not state its number of entries. It has more than 200,000 and closes the list.
    if (!edition || !closed || count < Number(process.env.JMDICT_MIN_ENTRIES || 200000)) throw incomplete("JMdict", `${count} entries`);
    return { raw, count, entries: joinEntries(entries), notes: {
      source: "JMdict, https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project, as jmdict-simplified, https://github.com/scriptin/jmdict-simplified", edition,
      credit: "JMdict, Copyright (C) James William Breen and The Electronic Dictionary Research and Development Group",
      licence: "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/ and https://www.edrdg.org/edrdg/licence.html",
      changes: "Definitions reduced to a few English keywords for verbs, adjectives and common words. Spellings, readings and word classes sorted by OpenEmuLingo",
    } };
  },
};

// The notices travel with the indexes, for example in a package or a container volume.
const NOTICES = `Dictionary indexes for OpenEmuLingo
These files are adapted databases, separate from the program. You can share them under the same licence
if you keep this notice. They come without any warranty.

cc-cedict.tsv
  Source: CC-CEDICT, ${CEDICT_PAGE}
  Credit: CC-CEDICT contributors, published by MDBG. Based on CEDICT, Copyright (C) 1997, 1998 Paul Andrew Denisowski
  Licence: Creative Commons Attribution-ShareAlike 4.0 International, https://creativecommons.org/licenses/by-sa/4.0/
  Changes: definitions removed; readings merged by headword, classified and sorted

jmdict.tsv
  Source: JMdict, https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project
  Conversion: jmdict-simplified by scriptin and contributors, https://github.com/scriptin/jmdict-simplified
  Credit: this file uses the JMdict/EDICT dictionary files. They are the property of James William Breen and the
  Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence.
  Licence: https://www.edrdg.org/edrdg/licence.html (Creative Commons Attribution-ShareAlike 4.0 International,
  https://creativecommons.org/licenses/by-sa/4.0/)
  Changes: definitions reduced to a few English keywords; spellings, readings and word classes sorted

The first lines of each index give its edition. Update the indexes each month.
`;

async function main() {
  const [lang, file] = process.argv.slice(2);
  if (lang && !builders[lang]) throw new Error(`Unknown dictionary: ${lang}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const chosen of lang ? [lang] : Object.keys(builders)) {
    if (!lang && chosen === "zh" && !process.env.CEDICT_FILE) {
      console.log(`cc-cedict.tsv: not changed. Download CC-CEDICT in your browser from ${CEDICT_PAGE}, then run: node scripts/build-dictionaries.cjs zh <file>`);
      continue;
    }
    const { raw, count, entries, notes } = await builders[chosen](file);
    const size = writeIndex(path.join(dir, FILES[chosen]), { ...notes, original: `${count} entries, ${raw.length} bytes, SHA-256 ${sha256(raw)}` }, entries);
    fs.writeFileSync(path.join(dir, "NOTICES.txt"), NOTICES);
    console.log(`${FILES[chosen]}: ${entries.size} keys from ${count} entries, ${(size / 1e6).toFixed(1)} MB, edition ${notes.edition}`);
  }
}

main().catch((e) => { console.error("Dictionary build failed. " + e.message); process.exit(1); });
