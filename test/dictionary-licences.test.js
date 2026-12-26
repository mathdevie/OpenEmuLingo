const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("dictionary data stays outside git and every source is credited in the docs and in the app", () => {
  assert.match(read(".gitignore"), /^\.cache\/$/m);
  assert.match(read("server.js"), /DICTIONARY_DIR : path\.join\(__dirname, "\.cache", "dictionaries"\)/);
  for (const folder of ["docs", "lib/dictionary", "public", "scripts"]) {
    assert.deepEqual(fs.readdirSync(path.join(root, folder)).filter((f) => /cedict|jmdict|\.(tsv|sqlite|gz|tgz|zip)$/i.test(f)), []);
  }
  for (const text of [read("docs/dictionary-check.md"), read("public/dictionary.js"), read("scripts/build-dictionaries.cjs")]) {
    for (const required of ["JMdict", "EDRDG", "James William Breen", "https://www.edrdg.org/edrdg/licence.html"]) {
      assert.ok(text.includes(required) || (required === "EDRDG" && text.includes("Electronic Dictionary Research and Development Group")), required);
    }
  }
  for (const file of ["japanese-transforms", "language-transformer", "language-transforms"]) {
    const text = read(`lib/dictionary/yomitan/${file}.mjs`);
    assert.match(text, /Yomitan Authors[^]*GNU General Public License[^]*Modified for OpenEmuLingo on \d{4}-\d\d-\d\d/);
  }
  assert.match(read("README.md"), /Yomitan.*[^]*GPL-3\.0/);
  for (const text of [read("docs/dictionary-check.md"), read("public/dictionary.js"), read("scripts/build-dictionaries.cjs")]) {
    for (const required of ["CC-CEDICT", "MDBG", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"]) {
      assert.ok(text.includes(required), required);
    }
  }
  for (const page of ["public/index.html", "public/panel.html"]) assert.match(read(page), /<details class="sect" data-sources hidden>/);
  assert.equal(JSON.parse(read("package.json")).dependencies, undefined);
});
