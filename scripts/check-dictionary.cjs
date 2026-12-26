// Optional Chrome check of the dictionary interface on both Thor panel sizes at scale 2.
// Install Playwright outside the repo. Synthetic text, a stub model and a hand-written index.
//   node scripts/check-dictionary.cjs [folder for screenshots]
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { startApp, fakeFetch } = require("../test/helpers");
const { tempDir, ...fixtures } = require("../test/dictionary-fixtures");

const shots = process.argv[2];
const errors = [];
const SCALE = 2;
// Game width, panel width. PANEL=1240 or PANEL=1920 checks only one, so that two processes can share the work.
const layouts = [[1920, 1240], [1240, 1920]].filter(([, panel]) => !process.env.PANEL || panel === Number(process.env.PANEL));

const line = (lang, original, translation, words, vocab) => ({ detectedLanguage: lang,
  regions: [{ kind: "dialogue", original, translation, words, vocab }] });
const samples = {
  zhAgrees: line("Chinese (Simplified)", "天气不好。", "The weather is bad.",
    [{ w: "天气", r: "tiān qì", n: "tian1 qi4", g: "weather" }, { w: "不好", r: "bù hǎo", n: "bu4 hao3", g: "bad" }], [{ term: "天气", reading: "tiān qì", meaning: "weather" }]),
  zhDiffers: line("Chinese (Simplified)", "箱子不重。", "The box is not heavy.",
    [{ w: "箱子", r: "xiāng zǐ", n: "xiang1 zi3", g: "box" }, { w: "不", r: "bú", n: "bu2", g: "not" }, { w: "重", r: "zhòng", n: "zhong4", g: "heavy" }],
    [{ term: "箱子", reading: "xiāng zǐ", meaning: "box" }]),
  jaAgrees: line("Japanese", "山は高い。", "The mountain is high.",
    [{ w: "山", r: "yama", k: "やま", g: "mountain" }, { w: "は", r: "wa", g: "topic" }, { w: "高い", r: "takai", k: "たかい", g: "high" }], [{ term: "山", reading: "yama", meaning: "mountain" }]),
  zhNumbers: line("Chinese (Simplified)", "天气不好。", "The weather is bad.",
    [{ w: "天气", r: "tiān qì", n: "tian1 qi1", g: "weather" }, { w: "不好", r: "bù hǎo", n: "bu4 hao3", g: "bad" }], []),
  // Two lines, because the server keeps the answer of a lookup.
  zhLocal0: line("Chinese (Simplified)", "仇很好。", "Qiu is well."),
  zhLocal1: line("Chinese (Simplified)", "仇不好。", "Qiu is not well."),
  jaName: line("Japanese", "みずは、行きました。", "Mizuha went.",
    [{ w: "みずは", r: "mizuha", g: "Mizuha" }, { w: "行きました", r: "ikimashita", k: "いきました", g: "went" }], [{ term: "みずは", reading: "mizuha", meaning: "Mizuha" }]),
  jaDiffers: line("Japanese", "友達と行きました。", "I went with a friend.",
    [{ w: "友達", r: "yuutachi", k: "ゆうたち", g: "friend" }, { w: "と", r: "to", g: "with" }, { w: "行きました", r: "ikimashita", k: "いきました", g: "went" }], []),
};

let sample = "";
let waiting = Promise.resolve();
const model = fakeFetch(async ({ body }) => {
  const text = body.contents[0].parts[0].text;
  const word = /word or expression "([^"]+)"/.exec(text)?.[1];
  if (word) await waiting;
  // The lookup can give another reading than the line. Both screens must still show the same.
  const known = word && ((samples[sample].regions[0].words || []).find((w) => w.w === word) || { r: "Qiú", n: "qiu2", g: "a surname" });
  const value = word ? { word, reading: known.r, readingNumbered: known.n || "", meaning: known.g, partOfSpeech: "word",
    examples: [{ text: "Example. ".repeat(12), translation: "Example. ".repeat(12) }] } : samples[sample];
  return { json: { candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] } };
});

async function open(browser, url, width) {
  const p = await browser.newPage({ viewport: { width: width / SCALE, height: 1080 / SCALE }, deviceScaleFactor: SCALE, hasTouch: true, colorScheme: "dark" });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  p.setDefaultTimeout(8000);
  await p.goto(url);
  return p;
}

async function session(browser, base, [gameWidth, panelWidth]) {
  const main = await open(browser, base, gameWidth);
  await main.waitForFunction(() => pairCode && serverUp);
  const panel = await open(browser, base + "/panel?code=" + await main.evaluate(() => pairCode), panelWidth);
  await panel.waitForSelector("#app:not([hidden])");
  await main.evaluate(() => { gba.hasRom = () => true; $("dst").value = "English"; });
  // The game page hides its own column beside a second screen. Test both.
  await main.waitForFunction(() => panelCount > 0);
  await main.evaluate(() => setPref("side", true));
  let n = 0;
  return { main, panel, async translate(name) {
    sample = name;
    // A new picture each time: the server caches replies by image.
    const at = await main.evaluate(async ({ seed, sample }) => {
      const j = await Lingo.postJSON("/api/translate", { imageBase64: btoa(sample + seed), sourceLanguage: "auto", targetLanguage: "English", learn: true });
      const at = Date.now();
      entries = [{ at, src: "auto", dst: "English", data: j }];
      cur = 0;
      renderEntry();
      publishState(true);
      return at;
    }, { seed: gameWidth + "-" + n++, sample: name });
    await panel.waitForFunction((at) => Number(document.querySelector("#pout").dataset.entryAt) === at, at);
  } };
}

const settle = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function shot(p, name) {
  if (shots) await p.screenshot({ path: path.join(shots, name + ".png") });
}
async function noOverflow(p, what) {
  await settle(p);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll("#pout .w, #out .w")].every((w) => w.scrollWidth <= w.clientWidth + 1)), what + " fits its width");
}
// The line must be inside the screen, and nothing may lie on top of it.
const visible = (p, selector) => p.locator(selector).evaluate((e) => {
  const r = e.getBoundingClientRect();
  return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && e.contains(document.elementFromPoint(r.x + 5, r.y + r.height / 2));
});

async function check(browser, withIndex, without, layout) {
  const tag = "panel-" + layout[1];
  const [a, b] = await Promise.all([session(browser, withIndex, layout), session(browser, without, layout)]);
  const screens = (s) => [[s.main, "#out", "#wordpanel"], [s.panel, "#pout", "#pword"]];

  // Agreement: exactly the same picture with and without the dictionary, also in the word card.
  for (const name of Object.keys(samples).filter((k) => k.endsWith("Agrees"))) {
    await a.translate(name);
    await b.translate(name);
    for (const [i, [p, out, card]] of screens(a).entries()) {
      const [q] = screens(b)[i];
      for (const x of [p, q]) {
        await x.locator(out + " .w").first().click();
        await x.waitForSelector(card + " .wp-ex");
        await settle(x);
      }
      const view = (x) => x.evaluate(([out, card]) => [out, card].map((s) => document.querySelector(s).outerHTML.replace(/data-entry-at="\d+"/, "")), [out, card]);
      assert.deepEqual(await view(p), await view(q), name + ": same content");
      const [left, right] = [await p.locator(out).screenshot(), await q.locator(out).screenshot()];
      assert.ok(left.equals(right), name + ": same pixels");
      await p.locator(card + " .wp-head .ico").last().click();
      await q.locator(card + " .wp-head .ico").last().click();
    }
  }

  // Disagreement: one marker on the word, and both readings in the card.
  await a.translate("zhDiffers");
  for (const [p, out, card] of screens(a)) {
    const where = out + " " + tag;
    assert.deepEqual(await p.locator(out + " .w.differs .wt").allTextContents(), ["箱子"], where);
    assert.equal(await p.locator(out + " .chip.differs").count(), 1, where);
    assert.equal(await p.locator(out + " .w.differs").getAttribute("aria-description"), "Dictionary: xiāng zi");
    await noOverflow(p, where);
    assert.ok(await p.locator(out + " .w.differs").evaluate((w) => {
      const text = document.createRange();
      return [...w.children].every((c) => { text.selectNodeContents(c); return text.getBoundingClientRect().right <= w.getBoundingClientRect().right - 14; });
    }), "the marker covers no tone mark, " + where);
    await shot(p, `${tag}-${out.slice(1)}-marker`);
    await p.locator(out + " .w.differs").tap();
    await p.waitForSelector(card + " .wp-ex");
    await settle(p);
    assert.equal(await p.textContent(card + " .wp-dict"), "AI: xiāng zǐ · Dictionary: xiāng zi");
    assert.equal(await p.locator(card + " .wp-dict").count(), 1);
    if (out === "#out") await p.locator(card).scrollIntoViewIfNeeded();
    assert.ok(await visible(p, card + " .wp-dict"), "both readings are on screen, " + where);
    await noOverflow(p, where + " card");
    await shot(p, `${tag}-${out.slice(1)}-card`);
  }
  await a.panel.locator("#pword .save").tap();
  await a.main.waitForFunction(() => vocab.length === 1);
  assert.deepEqual(await a.main.evaluate(() => [vocab[0].reading, vocab[0].dictReading]), ["xiāng zǐ", "xiāng zi"]);
  assert.match(await a.main.textContent("#vocablist .rd"), /xiāng zǐ \(dictionary: xiāng zi\)/);
  await a.panel.waitForFunction(() => /\(dictionary: xiāng zi\)/.test(document.querySelector("#pvocab").textContent));

  // Zhuyin shows the same two readings in Zhuyin.
  await a.main.evaluate(() => { setPref("zh", "zhuyin"); });
  await a.main.locator("#out .w.differs").click();
  assert.match(await a.main.textContent("#wordpanel .wp-dict"), /AI: ㄒㄧㄤ ㄗˇ · Dictionary: ㄒㄧㄤ ˙ㄗ/);
  await a.main.evaluate(() => { setPref("zh", "pinyin"); });

  // Only the tone numbers are wrong: the card shows the numbers, not the same pinyin twice.
  await a.translate("zhNumbers");
  for (const [p, out, card] of screens(a)) {
    await p.locator(out + " .w.differs").tap();
    await p.waitForSelector(card + " .wp-ex");
    assert.equal(await p.textContent(card + " .wp-dict"), "AI: tian1 qi1 · Dictionary: tian1 qi4", out);
  }

  // No pinyin for a word that can be a name. The card is saved first, and the lookup then completes it.
  let answer;
  for (const [i, [p, out, card]] of screens(a).entries()) {
    waiting = new Promise((resolve) => { answer = resolve; });
    if (i) await a.main.evaluate(() => { vocab.splice(vocab.findIndex((v) => v.term === "仇"), 1); vocabVer++; persist(); });
    await a.translate("zhLocal" + i);
    assert.equal(await p.locator(out + " .w", { hasText: "仇" }).locator(".rd").count(), 0, "no guess for 仇, " + out);
    await p.locator(out + " .w", { hasText: "仇" }).tap();
    await p.locator(card + " .save").tap();
    await a.main.waitForFunction(() => vocab.some((v) => v.term === "仇"));
    assert.equal(await a.main.evaluate(() => vocab.find((v) => v.term === "仇").reading), "");
    answer();
    await p.waitForSelector(card + " .wp-ex");
    await a.main.waitForFunction(() => vocab.find((v) => v.term === "仇").reading === "Qiú");
    assert.equal(await a.main.evaluate(() => vocab.filter((v) => v.term === "仇").length), 1);
    assert.match(await p.textContent(card + " .wp-meta"), /Qiú/);
    await p.waitForFunction((save) => /Saved/.test(document.querySelector(save).textContent), card + " .save");
  }

  // A name stays as the model gave it, on the word, on the chip and in the card.
  await a.translate("jaName");
  for (const [p, out, card] of screens(a)) {
    assert.equal(await p.locator(out + " .differs").count(), 0);
    await p.locator(out + " .w", { hasText: "みずは" }).tap();
    await p.waitForSelector(card + " .wp-ex");
    await settle(p);
    assert.equal(await p.locator(card + " .wp-dict").count(), 0, "no dictionary line for a name, " + out);
    assert.match(await p.textContent(card + " .wp-meta"), /mizuha/);
    if (out === "#pout") await shot(p, `${tag}-name`);
  }

  // Japanese: the dictionary form is only in the card, never a mark on the word.
  await a.translate("jaDiffers");
  for (const [p, out, card] of screens(a)) {
    const where = out + " " + tag;
    assert.deepEqual(await p.locator(out + " .w.differs .wt").allTextContents(), ["友達"], where);
    await p.locator(out + " .w", { hasText: "友達" }).tap();
    await p.waitForSelector(card + " .wp-ex");
    assert.deepEqual(await p.locator(card + " .wp-dict").allTextContents(), ["AI: ゆうたち · Dictionary: ともだち"]);
    await p.locator(out + " .w", { hasText: "行きました" }).tap();
    await p.waitForSelector(card + " .wp-ex");
    await settle(p);
    assert.deepEqual(await p.locator(card + " .wp-dict").allTextContents(), ["行きました → 行く · polite past"]);
    if (out === "#out") await p.locator(card).scrollIntoViewIfNeeded();
    assert.ok(await visible(p, card + " .wp-dict"), "the dictionary form is on screen, " + where);
    await noOverflow(p, where + " Japanese card");
    await shot(p, `${tag}-${out.slice(1)}-japanese`);
  }
  await a.panel.locator("#pword .save").tap();
  await a.main.waitForFunction(() => vocab.some((v) => v.term === "行きました"));
  assert.deepEqual(await a.main.evaluate(() => [vocab[0].term, vocab[0].dictForm]), ["行きました", "行く"]);
  assert.match(await a.main.textContent("#vocablist"), /行きました ikimashita → 行く/);
  await a.main.evaluate(() => { setPref("ja", "romaji"); });
  await a.main.locator("#out .w.differs").click();
  assert.equal(await a.main.textContent("#wordpanel .wp-dict"), "AI: yūtachi · Dictionary: tomodachi");
  await a.main.evaluate(() => { setPref("ja", "furigana"); setPref("ui", "es"); });
  await a.main.locator("#out .w", { hasText: "行きました" }).click();
  assert.equal(await a.main.textContent("#wordpanel .wp-dict"), "行きました → 行く · cortés, pasado");
  await a.main.evaluate(() => { setPref("ui", "en"); });

  // A line saved before this feature, or a damaged import: no error, and the lookup still adds the form.
  await a.main.evaluate(() => {
    entries[0].data.regions[0].words.forEach((w, i) => { if (i) delete w.dict; else w.dict = { readings: "x", form: 5 }; });
    renderEntry();
  });
  assert.equal(await a.main.locator("#out .w.differs").count(), 0);
  await a.main.locator("#out .w", { hasText: "行きました" }).click();
  await a.main.waitForSelector("#wordpanel .wp-dict");
  assert.equal(await a.main.textContent("#wordpanel .wp-dict"), "行きました → 行く · polite past");
  await a.main.locator("#wordpanel .wp-head .ico").last().click();

  // Credits, on both screens.
  await a.main.click("#menubtn");
  await a.main.locator("#menu [data-sources] > summary").click();
  await a.panel.click("#settingsbtn");
  await a.panel.locator("#psettings [data-sources] > summary").click();
  for (const p of [a.main, a.panel]) {
    await p.waitForSelector("[data-sources] .sources");
    assert.match(await p.textContent(".sources"), /CC-CEDICT · MDBG · CC BY-SA 4\.0.*2026-01-01.*JMdict · James William Breen, EDRDG · EDRDG, CC BY-SA 4\.0.*2026-02-02.*Yomitan.*GPL-3\.0/);
    await p.locator(".sources").scrollIntoViewIfNeeded();
    await noOverflow(p, "Sources");
  }
  await shot(a.main, `${tag}-game-sources`);
  await shot(a.panel, `${tag}-sources`);
  await Promise.all([a, b].flatMap((s) => [s.main.close(), s.panel.close()]));
}

(async () => {
  const dir = tempDir();
  for (const [name, build] of Object.entries(fixtures)) if (name.startsWith("build")) build(dir);
  const env = { PROVIDER: "gemini", GEMINI_API_KEY: "stub" };
  const withIndex = await startApp({ env: { ...env, DICTIONARY_DIR: dir }, fetchImpl: model });
  const without = await startApp({ env, fetchImpl: model });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const layout of layouts) {
      await check(browser, withIndex.base, without.base, layout);
      console.log(`Panel ${layout[1]}x1080, game ${layout[0]}x1080, scale ${SCALE}: OK`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await Promise.all([withIndex.close(), without.close()]);
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
