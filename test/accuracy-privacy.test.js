const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const report = read("docs/accuracy/README.md");

test("public accuracy report uses anonymous sample labels and omits inventory details", () => {
  const rows = report.split("## Compatibility")[1].split("The smoke test")[0].split("\n").filter((line) => /^\| .* \| .* \| (?:\d|—)/.test(line));
  assert.equal(rows.length, 12);
  for (const row of rows) assert.match(row, /^\| (Chinese|Japanese|Unknown) game [A-Z] \|/);
  assert.doesNotMatch(report, /inventory|collection|\.(gba|7z|sav)\b/i);
});

test("screen notes contain error categories only", () => {
  const notes = report.split("### Error types")[1].split("### Voice")[0];
  const rows = notes.split("\n").filter((line) => /^\| [CJ]\d/.test(line));
  assert.equal(rows.flatMap((line) => line.match(/[CJ]\d\d/g)).length, 18);
  for (const row of rows) for (const tag of row.split("|")[2].trim().toLowerCase().split(", ")) {
    assert.match(tag, /^(name translation|segmentation|gloss|grammatical intent|empty result|character substitution|invented name|missing tokens and readings \(8 items\)|tone|punctuation|particle reading|kana insertion and deletion|reading)$/);
  }
});

test("metrics contain only anonymous screen IDs, models and numbers, scripts take private paths as arguments", () => {
  const [header, ...rows] = read("docs/accuracy/metrics.csv").trim().split(/\r?\n/);
  assert.equal(header.split(",").length, 14);
  assert.equal(rows.length, 31);
  for (const row of rows) assert.match(row, /^[CJ]\d\d,3\.[58]-flash(-lite)?(,\d*){12}$/);
  const script = read("scripts/check-thor.cjs");
  assert.match(script, /process\.argv\.slice\(2\)/);
  assert.doesNotMatch(script, /\/Users\/|\/home\/|\.gba\b|\.sav\b|inventory|collection size/i);
});
