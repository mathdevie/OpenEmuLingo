// Downloads the optional dictionaries and writes compact, readings-only indexes outside git.
//   node scripts/build-dictionaries.cjs [zh] [ja]     both by default; run it again each month
// A local copy can replace a download: CEDICT_FILE=/path/cedict.txt.gz
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { parseCedict } = require("../lib/dictionary/chinese");
const { writeIndex } = require("../lib/dictionary/index-file");
const { FILES } = require("../lib/dictionary");

const dir = process.env.DICTIONARY_DIR || path.join(__dirname, "..", ".cache", "dictionaries");

async function download(url) {
  const r = await fetch(url, { headers: { "User-Agent": "dictionary-build" } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const builders = {
  async zh() {
    const file = process.env.CEDICT_FILE;
    const raw = file ? fs.readFileSync(file) : await download("https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz");
    const text = zlib.gunzipSync(raw).toString("utf8");
    const edition = /^#! date=(\d{4}-\d\d-\d\d)/m.exec(text)?.[1];
    const entries = parseCedict(text);
    if (!edition || entries.size < 100000) throw new Error("This is not a complete CC-CEDICT file");
    return { entries, notes: {
      source: "CC-CEDICT, https://www.mdbg.net/chinese/dictionary?page=cc-cedict", edition,
      credit: "CC-CEDICT contributors, published by MDBG. Based on CEDICT, Copyright (C) 1997, 1998 Paul Andrew Denisowski",
      licence: "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/",
      changes: "Definitions removed. Readings merged by headword, classified and sorted by OpenEmuLingo",
    } };
  },
};

async function main() {
  const chosen = process.argv.slice(2);
  for (const lang of chosen) if (!builders[lang]) throw new Error(`Unknown dictionary: ${lang}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const lang of chosen.length ? chosen : Object.keys(builders)) {
    const { entries, notes } = await builders[lang]();
    const size = writeIndex(path.join(dir, FILES[lang]), notes, entries);
    console.log(`${FILES[lang]}: ${entries.size} entries, ${(size / 1e6).toFixed(1)} MB, edition ${notes.edition}`);
  }
}

main().catch((e) => { console.error("Dictionary build failed. " + e.message); process.exit(1); });
