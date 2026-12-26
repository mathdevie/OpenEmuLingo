// Hand-written excerpts in the dictionaries' formats, for tests only. Not the real dictionaries.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseCedict } = require("../lib/dictionary/chinese");
const { writeIndex } = require("../lib/dictionary/index-file");
const { FILES } = require("../lib/dictionary");

const CEDICT = `# test
箱子 箱子 [xiang1 zi5] /box/
行 行 [xing2] /to go/
行 行 [hang2] /row/
李 李 [Li3] /surname Li/
李 李 [li3] /plum/
雨傘 雨伞 [yu3 san3] /umbrella/
不 不 [bu4] /not/
要 要 [yao4] /to want/
好 好 [hao3] /good/
好 好 [hao4] /to be fond of/
一 一 [yi1] /one/
個 个 [ge4] /measure word/
看 看 [kan4] /to look/
你 你 [ni3] /you/
你好 你好 [ni3 hao3] /hello/
西安 西安 [Xi1 an1] /city/
方案 方案 [fang1 an4] /plan/
綠 绿 [lu:4] /green/
色 色 [se4] /color/
花兒 花儿 [hua1 r5] /flower/
女兒 女儿 [nu:3 er2] /daughter/
研究 研究 [yan2 jiu1] /to study; Taiwan pr. [yan2 jiu4]/
走 走 [zou3] /to walk/
下去 下去 [xia4 qu4] /to go down/
起來 起来 [qi3 lai5] /to rise/
重 重 [chong2] /again/
重 重 [zhong4] /heavy/
重量 重量 [zhong4 liang4] /weight/
嘴 嘴 [zui3] /mouth/
天氣 天气 [tian1 qi4] /weather/
成為 成为 [cheng2 wei2] /to become/
為了 为了 [wei4 le5] /for/
成 成 [cheng2] /to succeed/
了 了 [le5] /particle/
了 了 [liao3] /to finish/
得 得 [de5] /particle/
得 得 [dei3] /must/
票 票 [piao4] /ticket/
`;

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oel-dict-"));
  t?.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function buildChinese(dir) {
  const file = path.join(dir, FILES.zh);
  writeIndex(file, { source: "test", edition: "2026-01-01" }, parseCedict(CEDICT));
  return file;
}

module.exports = { CEDICT, tempDir, buildChinese };
