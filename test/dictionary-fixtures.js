// Hand-written excerpts in the dictionaries' formats, for tests only. Not the real dictionaries.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseCedict } = require("../lib/dictionary/chinese");
const { addJmdictEntry, joinEntries } = require("../lib/dictionary/japanese");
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
子 子 [zi3] /child/
聽 听 [ting1] /to listen/
想 想 [xiang3] /to think/
肯 肯 [ken3] /to be willing/
會 会 [hui4] /can/
會 会 [kuai4] /to balance an account/
會計 会计 [kuai4 ji4] /accountant/
計算 计算 [ji4 suan4] /to calculate/
很 很 [hen3] /very/
我 我 [wo3] /I/
還 还 [hai2] /still/
還 还 [huan2] /to return/
中 中 [zhong1] /within/
中 中 [zhong4] /to hit/
和 和 [he2] /and/
和 和 [huo4] /to mix/
着 着 [zhe5] /particle/
着 着 [zhao2] /to touch/
看 看 [kan1] /to look after/
區 区 [qu1] /area/
區 区 [Ou1] /surname Ou/
仇 仇 [chou2] /hatred/
仇 仇 [Qiu2] /surname Qiu/
都 都 [dou1] /all/
都 都 [du1] /capital/
都會 都会 [du1 hui4] /city/
貨車 货车 [huo4 che1] /truck/
沒有 没有 [mei2 you3] /not have/
還有 还有 [hai2 you3] /there is still/
`;

// kanji spelling (or -), kana, word class, common or rare, meaning
const JMDICT = `
食べる たべる v1 c to eat
飲む のむ v5m c to drink
行く いく v5k-s c to go
言う いう v5u c to say
入る いる v5r c to enter; to go in
入る はいる v5r c to enter; to come in
来る くる vk c to come
勉強 べんきょう n,vs c study
見る みる v1 c to see; to watch
買う かう v5u c to buy
勝つ かつ v5t c to win
刈る かる v5r c to mow; to cut
割る わる v5r c to divide; to cut; to break
割れる われる v1 c to break; to be smashed
折れる おれる v1 c to break; to be folded
切る きる v5r c to cut
切れる きれる v1 c to break; to snap; to expire
枯れる かれる v1 c to wither
立つ たつ v5t c to stand
立てる たてる v1 c to stand up; to raise
建てる たてる v1 c to build
借りる かりる v1 c to borrow
結婚 けっこん n,vs c marriage
要る いる v5r c to need
水 みず n c water
音 おと n c sound
明 めい n c brightness
一 いち n c one
歩 ふ n c pawn
時計 とけい n c clock
名前 なまえ n c name
世界 せかい n c world
動く うごく v5k c to move
動かす うごかす v5s c to move; to shift
待つ まつ v5t c to wait
泳ぐ およぐ v5g c to swim
書く かく v5k c to write
話す はなす v5s c to talk
急ぐ いそぐ v5g c to hurry
死ぬ しぬ v5n c to die
遊ぶ あそぶ v5b c to play
読む よむ v5m c to read
帰る かえる v5r c to return; to come home
忘れる わすれる v1 c to forget
出かける でかける v1 c to go out
開ける あける v1 c to open
走る はしる v5r c to run
着く つく v5k c to arrive
歌う うたう v5u c to sing
寝る ねる v1 c to sleep; to fall asleep
教える おしえる v1 c to teach
呼ぶ よぶ v5b c to call
隠れる かくれる v1 c to hide
作る つくる v5r c to make
降りる おりる v1 c to get off; to descend
折る おる v5r c to break; to fold; to turn off
高い たかい adj-i c high
寒い さむい adj-i c cold
楽しい たのしい adj-i c fun
新しい あたらしい adj-i c new
早い はやい adj-i c early; fast
優しい やさしい adj-i c kind
助ける たすける v1 c to help
知る しる v5r c to know
座る すわる v5r c to sit
笑う わらう v5u c to laugh
探す さがす v5s c to look for
探しに さがしに exp r in order to look for
下さい ください exp c please
- くれる v1 c to give
- する vs-i c to do
下 した n c below
山 やま n c mountain
静か しずか adj-na,n c quiet
友達 ともだち n c friend
- ゆっくり adv c slowly
鳥 とり n c bird
母 はは n c mother
兄 あに n c older brother
空 そら n c sky
本 ほん n c book
光 ひかり n c light
今日 きょう/こんにち n c today
村 むら n c village
- こんにちは int c hello
- は prt c topic
- から prt c from
- には exp,prt c for
木の葉 このは/きのは n c leaf`;

function buildJapanese(dir) {
  const entries = new Map();
  JMDICT.trim().split("\n").forEach((row, i) => {
    const [kanji, kana, pos, common, ...gloss] = row.split(" ");
    addJmdictEntry(entries, { id: String(i + 1),
      kanji: kanji === "-" ? [] : [{ text: kanji, common: common === "c", tags: [] }],
      kana: kana.split("/").map((text) => ({ text, common: common === "c", tags: [], appliesToKanji: ["*"] })),
      sense: [{ partOfSpeech: pos.split(","), misc: [], gloss: gloss.join(" ").split("; ").map((text) => ({ text })) }] });
  });
  const file = path.join(dir, FILES.ja);
  writeIndex(file, { source: "test", edition: "2026-02-02" }, joinEntries(entries));
  return file;
}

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

module.exports = { CEDICT, tempDir, buildChinese, buildJapanese };
