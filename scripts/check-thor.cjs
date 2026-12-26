// Optional Chrome integration test. Install Playwright outside the repo and pass local
// ROM copies as arguments. With no ROMs the test uses a synthetic canvas instead.
// Run one part with ONLY=1920@2. The parts are independent, so they can run at the same time.
// The server's model transport is a stub. No frames are logged or written to disk.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { startApp, fakeFetch } = require("../test/helpers");

const roms = process.argv.slice(2);
const errors = [];
const requests = [];
let empty = false;
let studying = false;
let releaseCheck;
const mock = fakeFetch(async ({ url, body }) => {
  const [prompt, image] = body.contents[0].parts;
  const check = url.includes("gemini-3.8-flash:");
  let result;
  if (image) {
    requests.push({ check, image: image.inline_data.data, prompt: prompt.text });
    if (check && releaseCheck) await releaseCheck.promise;
    result = { detectedLanguage: "Japanese", regions: empty ? [] : [{
      kind: "dialogue", original: "空へ！", translation: check ? "Towards the sky!" : "To the sky!",
      words: [{ w: "空", r: "sora", k: "そら" }, { w: "へ", r: "he" }],
    }] };
    if (studying) {
      const next = prompt.text.includes("Prior dialogue");
      const [original, translation, w, r] = next
        ? ["回家。", "go home.", "回家", "huí jiā"] : ["下雨，", "If it rains,", "下雨", "xià yǔ"];
      result = { detectedLanguage: "Chinese (Simplified)", continuesPrevious: next,
        joinedTranslation: next ? "Go home if it rains." : "",
        regions: [{ kind: "dialogue", original, translation, words: [{ w, r, g: "hint" }] }] };
    }
  } else {
    assert.match(prompt.text, /Explain the word/);
    const word = /expression "([^"]+)"/.exec(prompt.text)[1], chinese = prompt.text.includes("studying Chinese"), reading = /it is read "([^"]+)"/.exec(prompt.text)?.[1] || "sora";
    result = { meaning: "sky", reading, examples: [
      { text: `${word}${chinese ? "在这里吗" : "はここです"}。`.repeat(16), translation: "An example ".repeat(15) },
      { text: `${word}${chinese ? "很好看呢" : "がすきです"}。`.repeat(18), translation: "More text ".repeat(18) },
    ] };
  }
  return { json: { candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] } };
});

async function page(browser, width, scale) {
  const p = await browser.newPage({
    viewport: { width: Math.round(width / scale), height: Math.round(1080 / scale) },
    deviceScaleFactor: scale, hasTouch: true, colorScheme: "dark",
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  p.setDefaultTimeout(10000);
  return p;
}

// With the panel connected the buttons leave after a few seconds. A tap brings them back.
async function bar(p) {
  await p.tap("#screen");
  await p.waitForSelector(".bar");
}
// Press buttons of the virtual pad, one after the other.
const PAD = { A: 1, B: 0, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, L3: 10, R3: 11 };
async function press(p, ...names) {
  for (const name of names) await p.evaluate((i) => {
    window.held = i; gpad.poll();
    window.held = -1; gpad.poll();
  }, PAD[name]);
}
// Every control of the open page can be reached with the D-pad alone.
async function reachable(p, root, label) {
  const missing = await p.evaluate((root) => {
    const box = document.querySelector(root);
    const nav = Lingo.padFocus(() => [box]);
    const all = [...box.querySelectorAll("button, select, input:not([type=file]), summary, a[href], label.btn")].filter((n) => !n.disabled && n.checkVisibility());
    all.forEach((n, i) => { n.dataset.stop = i; });
    const seen = new Set([0]), todo = [0];
    while (todo.length) {
      const from = todo.pop();
      for (const key of ["UP", "DOWN", "LEFT", "RIGHT"]) {
        nav.start(`[data-stop="${from}"]`);
        nav.key(key);
        const to = Number(document.querySelector(".padfocus").dataset.stop);
        if (!seen.has(to)) { seen.add(to); todo.push(to); }
      }
    }
    nav.clear();
    return all.filter((n, i) => !seen.has(i)).map((n) => n.id || n.textContent);
  }, root);
  assert.deepEqual(missing, [], label + ": reachable with the D-pad");
}

// F7. Before a game: one button and the two languages, also for a gamepad.
async function firstStart(p) {
  const shown = await p.evaluate(() => [...document.querySelectorAll("button, select, summary, a, label.btn, .dpad")]
    .filter((n) => n.checkVisibility()).map((n) => n.id || n.htmlFor));
  assert.deepEqual(shown, ["rom", "src", "dst"]);
  assert.ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));
  await reachable(p, "#empty", "First start");
}

// Settings stored by an older version keep their meaning. Only the old default of the word meanings changes, once.
async function oldSettings(p, base) {
  await p.goto(base);
  for (const [learn, originalFirst, mode] of [[true, false, "readings"], [false, false, "translation"], [true, true, "first"], [false, true, "first"]]) {
    await p.evaluate((old) => localStorage.setItem("gbat-prefs", JSON.stringify(old)),
      { learn, originalFirst, gloss: true, waitText: false, context: true, keys: false, theme: "light", speed: 2, text: 1.25, zh: "zhuyin", dst: "French", voiceDefault: 2, voice: false, layoutVersion: 1 });
    await p.reload();
    await p.waitForFunction(() => pairCode && gba.mmu.bios && serverCfg);
    assert.deepEqual(await p.evaluate(() => [showMode(), prefs.learn, prefs.originalFirst, prefs.gloss, prefs.waitText, prefs.context, prefs.keys, prefs.theme, prefs.speed, prefs.text, prefs.zh, prefs.dst, prefs.voice]),
      [mode, learn, originalFirst, false, false, true, false, "light", 2, 1.25, "zhuyin", "French", false]);
  }
  await p.evaluate(() => setPref("gloss", true));
  await p.reload();
  assert.equal(await p.evaluate(() => prefs.gloss), true, "a new choice stays");
  await p.evaluate(() => localStorage.clear());
}

// Without a second screen the gamepad opens the words beside or below the game.
async function wordsBeside(p) {
  await press(p, "R3");
  assert.ok(await p.evaluate(() => padWords && document.querySelector(".padfocus")?.matches("#out .w")));
  await press(p, "A");
  await p.waitForSelector("#wordpanel .wp-ex");
  await reachable(p, "aside", "Side panel");
  await press(p, "B");
  assert.ok(await p.evaluate(() => !padWords && !document.querySelector(".padfocus") && !scrollY));
  await p.evaluate(() => closeWord());
}

// F6. Only the game, as large as the screen allows. A tap brings the buttons back.
async function hiddenBar(p) {
  await p.waitForSelector("main.nobar");
  await p.waitForSelector(".bar", { state: "hidden" });
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const [height, best, top, bottom] = await p.evaluate(() => {
    const r = document.querySelector("#screen").getBoundingClientRect();
    return [r.height, Math.min(innerHeight, innerWidth / 1.5), r.top, innerHeight - r.bottom];
  });
  assert.ok(Math.abs(height - best) < 1.5, "the game uses the free height: " + [height, best]);
  assert.ok(Math.abs(top - bottom) < 1.5 && top > -1, "the game is in the middle");
  await bar(p);
  await fit(p);
}

// F5, F6. The menu and the words of the second screen, with nothing but a gamepad.
async function gamepadOnly(main, panel) {
  const marked = (p) => p.evaluate(() => { const n = document.querySelector(".padfocus"); return n && (n.dataset.toggle || n.dataset.val || n.id || n.className); });
  await main.waitForSelector("main.nobar");
  await press(main, "L3");
  await main.waitForSelector("#menu");
  assert.equal(await marked(main), "readings");
  await press(main, "RIGHT", "A");
  assert.equal(await main.evaluate(() => prefs.originalFirst), true);
  await press(main, "LEFT", "LEFT", "A");
  assert.deepEqual(await main.evaluate(() => [prefs.originalFirst, prefs.learn]), [false, false]);
  // Translation: the readings leave the line, its words stay.
  await panel.waitForFunction(() => document.querySelector("#pout .w") && !document.querySelector("#pout .rd"));
  await press(main, "RIGHT", "A");
  await panel.waitForSelector("#pout .rd");
  await press(main, "DOWN");
  assert.equal(await marked(main), "voice");
  await press(main, "A", "A");
  await reachable(main, "#menu", "Menu");
  for (let i = 0; i < 9 && await marked(main) !== "morebtn"; i++) await press(main, "DOWN");
  await press(main, "A");
  await main.waitForSelector("#menumore");
  assert.equal(await marked(main), "waitText");
  await reachable(main, "#menu", "More");
  await main.evaluate(() => document.querySelectorAll("#menumore details").forEach((d) => { d.open = true; }));
  await reachable(main, "#menu", "More, all open");
  await main.evaluate(() => document.querySelectorAll("#menumore details").forEach((d) => { d.open = false; }));
  await press(main, "B");
  assert.equal(await marked(main), "morebtn");
  await press(main, "B");
  await main.waitForSelector("#menu", { state: "hidden" });
  assert.ok(await main.isVisible(".bar"), "the menu brings the bar back");

  await press(main, "R3");
  await panel.waitForSelector("#pout .w.padfocus");
  await press(main, "A");
  await panel.waitForSelector("#pword .wp-ex");
  assert.ok(await panel.locator("#pout .w.padfocus").count(), "the mark survives the new card");
  const saved = await main.evaluate(() => vocab.length);
  await panel.waitForFunction(() => document.querySelector("#pword .save"));
  for (let i = 0; i < 4 && !/save/.test(await marked(panel)); i++) {
    const seen = await marked(panel);
    await press(main, i ? "RIGHT" : "DOWN");
    await panel.waitForFunction((old) => { const n = document.querySelector(".padfocus"); return n && (n.id || n.className) !== old; }, seen).catch(() => {});
  }
  assert.match(await marked(panel), /save/);
  const label = await panel.textContent("#pword .save");
  await press(main, "A");
  await main.waitForFunction((n) => vocab.length !== n, saved);
  await panel.waitForFunction((old) => document.querySelector("#pword .save").textContent !== old, label);
  await press(main, "A");
  await main.waitForFunction((n) => vocab.length === n, saved);
  assert.equal(await main.evaluate(() => gba.keypad.currentDown), await main.evaluate(() => { gpad.releaseAll(); return gba.keypad.currentDown; }));
  await press(main, "B");
  await panel.waitForSelector(".padfocus", { state: "detached" });
  await reachable(panel, "body", "Panel");
  await panel.click("#pword button[title=Close]");
  await panel.click("#settingsbtn");
  await panel.click("#psettings summary");
  await reachable(panel, "#psettings", "Panel settings");
  await panel.click("#psettings summary");
  await panel.click("#psetclose");
}

async function fit(p) {
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await p.evaluate(() => {
    const rect = document.querySelector("#screen").getBoundingClientRect();
    const bar = document.querySelector(".bar").getBoundingClientRect();
    return rect.top >= 0 && rect.height > 100 && rect.bottom <= innerHeight && rect.right <= innerWidth &&
      bar.bottom <= innerHeight + 1 && bar.right <= innerWidth;
  }), "game and toolbar fit the visible screen");
}

async function load(p, rom) {
  if (!rom) {
    await p.evaluate(() => {
      gba.hasRom = () => true;
      applyPrefs();
      frameCanvas.getContext("2d").fillRect(20, 20, 100, 40);
    });
    return;
  }
  await p.setInputFiles("#rom", rom);
  await p.waitForFunction(() => gba.hasRom());
  // Step through the opening with the standard controller mapping, then let 1x resume.
  await p.evaluate(() => {
    function advance(button, n) {
      window.held = button;
      gpad.poll();
      for (let i = 0; i < n; i++) gba.advanceFrame();
    }
    for (let i = 1; i <= 38; i++) {
      advance(i <= 12 && i % 3 === 0 ? 9 : 1, 10);
      advance(-1, 18);
    }
    if (!gba.hasRom() || frameCanvas.toDataURL().length < 2000) throw Error("No rendered game frame");
  });
}

async function card(p, root, word) {
  const contrast = await p.locator(word + " .wt").first().evaluate((face) => {
    const luminance = (rgb) => rgb.match(/\d+/g).slice(0, 3).reduce((sum, channel, i) => {
      const c = Number(channel) / 255;
      const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
    const fg = luminance(getComputedStyle(face).color);
    const bg = luminance(getComputedStyle(face.closest(".region")).backgroundColor);
    return (fg + 0.05) / (bg + 0.05);
  });
  assert.ok(contrast >= 4.5, "Japanese word is legible on a dark card");
  await p.locator(word).first().click();
  await p.waitForSelector(root + " .wp-ex");
  const save = p.locator(root + " .save");
  // F3. One example, and the others after a tap.
  assert.equal(await p.locator(root + " .wp-ex").count(), 1);
  if (await p.locator(root + " .more").count()) {
    await p.click(root + " .more");
    assert.equal(await p.locator(root + " .wp-ex").count(), 2);
  }
  assert.ok(await save.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight &&
      document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === button;
  }), "Save stays in view above long examples");
  await save.click();
}

// Stub at the browser boundary so intentional HTTP errors do not pollute the console.
async function billing(p, prefix) {
  const link = "https://aistudio.google.com/projects?project=test";
  await p.evaluate((billingUrl) => {
    const original = window.fetch;
    window.restoreFetch = () => { window.fetch = original; };
    window.fetch = (url, opts) => /\/api\/(ask|tts|word)$/.test(url)
      ? Promise.resolve(Response.json({ code: "gemini_billing", billingUrl }, { status: 402 }))
      : original(url, opts);
    window.speechSynthesis.speak = () => { window.fallback = true; };
  }, link);
  const dialog = prefix ? "#pbilling" : "#help";
  async function dismiss() {
    await p.waitForSelector(dialog + " a");
    assert.equal(await p.getAttribute(dialog + " a", "href"), link);
    await p.click(prefix ? "#pbilling button" : "#helpclose");
  }
  await p.locator("#" + prefix + "out .w").last().click();
  await dismiss();
  await p.locator(prefix ? "#pword .ico" : "#wordpanel .ico").first().click();
  await dismiss();
  assert.ok(await p.evaluate(() => window.fallback));
  if (prefix) await p.locator("#pword .ico").last().click(); // the tabs wait until the word closes
  await p.click(prefix ? "[aria-controls=paskbox]" : "#askbox summary");
  const input = "#" + prefix + "askinput";
  await p.fill(input, "Why?");
  await p.press(input, "Enter");
  await dismiss();
  await p.evaluate(() => window.restoreFetch());
}

async function study(main, panel, rom) {
  studying = true;
  requests.length = 0;
  await main.click("#menubtn");
  await main.click("#morebtn");
  await main.click('[data-toggle="context"]');
  await main.click("#resume");
  await panel.click("#settingsbtn");
  await panel.click('#pshow [data-val="first"]');
  await panel.click("#psetclose");
  await main.waitForFunction(() => prefs.originalFirst);
  await main.selectOption("#dst", "Spanish"); // not in the cache yet
  await main.evaluate(() => {
    setPref("roiPreset", "full");
    $("translate").click();
    if (!waiting || busy) throw Error("Translate skipped the quiet interval");
    $("translate").click();
  });
  await main.waitForFunction(() => !waiting && !busy);
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0].prompt, /Prior dialogue/);
  await panel.waitForFunction(() => document.querySelector("#pout .study")?.textContent.includes("下雨"));
  for (const [p, out] of [[panel, "#pout"], [main, "#out"]]) {
    assert.equal(await p.locator(out + " .rd, " + out + " .t").count(), 0);
    assert.doesNotMatch(await p.textContent(out), /If it rains|hint|xià/);
  }
  assert.equal(await panel.locator("#phist .pht").count(), 0);
  await main.evaluate(() => {
    window.held = 11; gpad.poll(); gpad.poll();
    window.held = -1; gpad.poll();
  });
  await panel.waitForSelector("#pout .study .rd");
  assert.doesNotMatch(await panel.textContent("#pout"), /If it rains|hint/);
  for (const [page, out, word] of [[main, "#out", "#wordpanel"], [panel, "#pout", "#pword"]]) {
    await page.click(out + " .study button.w");
    await page.waitForSelector(word + " .wp-ex");
    assert.doesNotMatch(await page.textContent(out), /If it rains|hint/);
    await page.locator(word + " .wp-head .ico").last().click();
  }
  await main.click("#out .study .step-label");
  await panel.waitForSelector("#pout .t");
  assert.equal(await panel.textContent("#pout .t"), "If it rains,");

  await main.evaluate((real) => {
    if (real) {
      window.held = 1; gpad.poll();
      for (let i = 0; i < 10; i++) gba.advanceFrame();
      window.held = -1; gpad.poll();
    } else frameCanvas.getContext("2d").fillRect(5, 120, 55, 10);
  }, !!rom);
  await panel.click("#ptranslate");
  await panel.waitForFunction(() => document.querySelector("#pout .study")?.textContent.includes("回家"));
  assert.equal(requests.length, 2);
  assert.match(requests[1].prompt, /\["下雨，"\]/);
  assert.doesNotMatch(requests[1].prompt, /If it rains/);
  await panel.click("#pout .study");
  await main.waitForSelector("#out .study .rd");
  await panel.waitForSelector("#pout .study .rd");
  await panel.click("#pout .study .step-label");
  await main.waitForSelector("#out .page-only");
  await panel.waitForSelector("#pout .page-only");
  assert.equal(await panel.textContent("#pout .t"), "Go home if it rains.");
  assert.deepEqual(await main.evaluate(() => entries.slice(-2).map((e) => e.data.original)), ["下雨，", "回家。"]);
  await panel.locator("#pout button.w").first().click();
  await panel.waitForSelector("#pword .wp-ex");
  await panel.click("#pword .save");
  await main.waitForFunction(() => vocab[0]?.term === "下雨");
  assert.ok(await main.evaluate(() => vocab[0].screenshot === entries.at(-2).thumb));
  await panel.locator("#pout button.w").last().click();
  await panel.waitForSelector("#pword .wp-ex");
  await panel.click("#pword .save");
  await main.waitForFunction(() => vocab[0]?.term === "回家" && vocab[0].example === "下雨，回家。");
  assert.equal(await main.evaluate(() => vocab[0].exampleTr), "Go home if it rains.");

  if (!rom) {
    // N2. Make the frame comparison miss a repeat, before and after a review.
    const move = (x) => main.evaluate(async (left) => {
      frameCanvas.getContext("2d").fillRect(left, 120, 45, 10);
      await doTranslate();
      return entries[cur].data.joined?.original;
    }, x);
    assert.equal(await move(70), "下雨，回家。");
    assert.match(requests.at(-1).prompt, /下雨，.*回家。/);
    await main.click("#pfirst");
    await main.click("#out .actions button:last-child");
    await main.click("#plast");
    await main.click("#out .recheck");
    await main.waitForFunction(() => entries[cur].checked && !checking);
    assert.equal(await main.textContent("#out .t"), "Go home if it rains.");
    assert.match(requests.at(-1).prompt, /\["下雨，"\]/);
    assert.equal(await move(130), "下雨，回家。");
    assert.ok(await main.evaluate(() => entries[cur].checked));
    await main.evaluate(() => doTranslate());
    assert.ok(await main.isVisible("#out .t"));
    await panel.waitForFunction((at) => Number(document.querySelector("#pout").dataset.entryAt) === at,
      await main.evaluate(() => entries[cur].at));
    assert.ok(await panel.isVisible("#pout .t"));
  }
  if (rom) {
    await main.evaluate(async () => { await putState("manual"); await loadManual(); });
    assert.equal(await main.evaluate(() => conversation.snapshot().lines.length), 0);
    await main.evaluate(() => doTranslate());
    assert.equal(await main.evaluate(() => conversation.snapshot().lines.length), 1);
    // Reloading a ROM starts a fresh conversation, even with the same game code.
    const before = await main.evaluate(() => session);
    await main.setInputFiles("#rom", rom);
    await main.waitForFunction((id) => session !== id && gba.hasRom(), before);
    assert.equal(await main.evaluate(() => conversation.snapshot().lines.length), 0);
    await main.evaluate(() => doTranslate());
  }
  await main.click("#pclear");
  await main.click("#askactions .primary");
  await main.waitForFunction(() => !entries.length && !conversation.snapshot().lines.length);
  studying = false;
}

// Synthetic frames with controlled responses exercise review races on both screens.
async function reviewChecks(main, panel) {
  await main.click("#menubtn");
  await main.click("#morebtn");
  // The same value as the automatic one gives control back to Automatic.
  await main.click('[data-toggle="touch"]');
  assert.equal(await main.evaluate(() => prefs.touch), null);
  await main.click("#menuback");
  await main.click("#sect-screen summary");
  await main.click('[data-pref="side"] [data-val="null"]');
  await main.click("#resume");
  await main.waitForSelector("#pad", { state: "hidden" });
  await main.waitForSelector("aside", { state: "hidden" });
  await bar(main);
  await main.click("#sidebtn");
  await main.evaluate(() => {
    setPref("context", false);
    setPref("originalFirst", false);
    setPref("waitText", false);
    const original = window.fetch;
    window.traces = [];
    window.fetch = async (url, opts) => {
      if (!url.endsWith("/api/translate")) return original(url, opts);
      const { check, imageBase64 } = JSON.parse(opts.body);
      const id = window.traces.push({ check, imageBase64 });
      if (id === 3) {
        return Response.json({ code: "model_missing", model: "test-large", error: "Missing model" }, { status: 404 });
      }
      if (id === 4) return Response.json({ regions: [] });
      if (id === 6) await new Promise((resolve) => { window.completeReview = resolve; });
      const line = ({ 2: "two", 7: "three", 9: "mistranscribed" })[id] || "one";
      const result = { original: line, translation: check ? "reviewed" : "ordinary" };
      return Response.json({ ...result, confidence: 1, detectedLanguage: "English",
        regions: [{ ...result, kind: "dialogue", words: [{ w: line }] }] });
    };
    window.captureLine = (x) => {
      frameCanvas.getContext("2d").fillRect(x, 100, 4, 4);
      return doTranslate();
    };
  });
  await main.evaluate(() => captureLine(1));
  await main.evaluate(() => captureLine(10));
  const order = await main.evaluate(() => entries.map((e) => e.at));
  await panel.waitForFunction((at) => Number(document.querySelector("#pout").dataset.entryAt) === at, order[1]);
  await panel.click("#pprev");
  await main.click("#pprev");
  await panel.click("#pout button.w");
  await main.click("#out button.w");
  await main.waitForSelector("#wordpanel .wp-ex");
  await panel.waitForSelector("#pword .wp-ex");

  // L2. Both the help retry and the panel retry must re-use the checked frame.
  await panel.dispatchEvent("#pout .recheck", "click"); // the open word card hides it
  await main.waitForSelector("#help");
  assert.equal(await main.textContent("#helptitle"), "test-large is not installed.");
  assert.match(await main.textContent("#helpsteps"), /ollama pull test-large/);
  await main.click("#helpretry");
  await main.waitForFunction(() => traces.length === 4 && !checking);
  await panel.waitForFunction(() => document.querySelector("#pstatus").textContent.includes("No text found."));
  assert.ok(await panel.isHidden("#ptrystrong"));
  await panel.click("#ptryagain");
  await main.waitForFunction(() => traces.length === 5 && !checking);
  assert.ok(await main.evaluate(() => traces.slice(2).every((r) => r.check && r.imageBase64 === traces[0].imageBase64)));

  // L1. The old entry remains in place and the selected word stays open.
  await panel.waitForFunction(() => document.querySelector("#pout .t").textContent === "reviewed");
  assert.deepEqual(await main.evaluate(() => entries.map((e) => e.at)), order);
  assert.equal(await main.evaluate(() => cur), 0);
  assert.ok(await main.isVisible("#wordpanel"));
  assert.ok(await panel.isVisible("#pword"));
  await main.click("#out .recheck");
  await main.waitForFunction(() => !!window.completeReview);
  assert.ok(await main.isEnabled("#translate"));
  await main.evaluate(() => captureLine(40));
  await main.waitForFunction(() => entries.length === 3);
  await main.evaluate(() => completeReview());
  await main.waitForFunction(() => !checking);
  assert.deepEqual(await main.evaluate(() => [cur, ...entries.map((e) => e.data.original)]), [2, "one", "two", "three"]);

  // M3. A normal recapture of an already checked line keeps the better result.
  await main.evaluate(() => captureLine(70));
  assert.deepEqual(await main.evaluate(() => [entries.length, entries[cur].data.translation]), [3, "reviewed"]);
  await panel.waitForFunction((at) => Number(document.querySelector("#pout").dataset.entryAt) === at,
    await main.evaluate(() => entries[cur].at));
  assert.equal(await panel.textContent("#pout .t"), "reviewed");
  await main.evaluate(() => doTranslate());
  assert.deepEqual(await main.evaluate(() => [entries.length, entries[cur].data.original, entries[cur].data.translation]),
    [3, "one", "reviewed"]);

  // M3. Clearing context must not cancel an in-flight translation. Clearing
  // history must release the controls immediately and discard the late answer.
  await main.evaluate(async () => {
    setPref("context", true);
    for (const action of ["language", "delete", "clear"]) {
      let release;
      const original = window.fetch;
      window.fetch = (url, opts) => url.endsWith("/api/translate")
        ? new Promise((resolve) => { release = () => resolve(Response.json({
          original: action, translation: "done", confidence: 1,
          regions: [{ kind: "dialogue", original: action, translation: "done" }],
        })); }) : original(url, opts);
      const pending = captureLine(action === "language" ? 80 : action === "delete" ? 90 : 100);
      if (!busy) throw Error("Missing in-flight request");
      if (action === "language") {
        $("dst").value = "French";
        $("dst").dispatchEvent(new Event("change"));
      } else if (action === "delete") {
        $("pfirst").click();
        $("out").querySelector(".actions button:last-child").click();
      } else {
        const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
        $("pclear").click();
        await tick();
        $("askactions").firstChild.click();
        await tick();
        if (busy || $("translate").disabled || lastStatus.msg) throw Error("Clear did not reset");
      }
      release();
      await pending;
      window.fetch = original;
      if (conversation.pages.length || busy || lastStatus.msg === t("translating")) throw Error("Stale context or status");
      if (action === "clear" ? entries.length : entries[cur]?.data.original !== action) throw Error("Lost result: " + action);
      if (action === "language" && entries[cur].dst !== "Spanish") throw Error("Changed request language");
    }
  });
}

async function checkRecovery(main, panel) {
  // N2. Check without learning aids, then request them on the same line.
  await main.evaluate(() => {
    setPref("context", false);
    setPref("learn", false);
    const original = window.fetch;
    window.reviews = [];
    window.fetch = async (url, opts) => {
      if (!url.endsWith("/api/translate")) return original(url, opts);
      const { check, imageBase64, learn } = JSON.parse(opts.body);
      if (check) reviews.push(imageBase64);
      if (check && window.delayCheck) {
        window.delayCheck = false;
        return new Promise((resolve) => { window.failCheck = (empty) => resolve(empty
          ? Response.json({ regions: [] })
          : Response.json({ error: "review unavailable" }, { status: 400 })); });
      }
      if (!check && window.delayNormal) {
        window.delayNormal = false;
        await new Promise((resolve) => { window.finishNormal = resolve; });
      }
      const line = check ? "river" : window.nextLine;
      const result = { original: line, translation: check ? "checked" : "ordinary" };
      return Response.json({ ...result, confidence: 1, detectedLanguage: "English",
        regions: [{ ...result, kind: "dialogue", ...(learn ? { words: [{ w: line }] } : {}) }] });
    };
    window.nextLine = "river";
    return captureLine(110);
  });
  await main.click("#out .recheck");
  await main.waitForFunction(() => entries[cur].checked && !checking);
  assert.equal(await main.locator("#out button.w").count(), 0);
  await main.evaluate(() => { setPref("learn", true); return doTranslate(); });
  await panel.waitForSelector("#pout button.w:has-text('river')");
  for (const [page, out] of [[main, "#out"], [panel, "#pout"]]) {
    assert.equal(await page.textContent(out + " .t"), "checked");
    assert.equal(await page.textContent(out + " .wt"), "river");
  }

  // N3. Exercise both completion orders and both empty answers and HTTP errors.
  for (const early of [false, true]) {
    await main.evaluate((early) => {
      window.failCheck = window.finishNormal = null;
      window.delayCheck = true;
      window.delayNormal = early;
      window.nextLine = early ? "mountain" : "lake";
      checkEntry(entries[0]);
    }, early);
    await main.waitForFunction(() => !!window.failCheck);
    await main.evaluate((early) => { captureLine(early ? 130 : 120); }, early);
    if (early) await main.waitForFunction(() => !!window.finishNormal);
    else await main.waitForFunction(() => !busy);
    await main.evaluate((early) => failCheck(early), early);
    await main.waitForFunction(() => !checking);
    if (early) await main.evaluate(() => finishNormal());
    await main.waitForFunction(() => !busy);
    await panel.waitForSelector("#ptryagain:enabled");
    for (const [page, prefix] of [[main, ""], [panel, "p"]]) {
      assert.match(await page.textContent("#" + prefix + "status"), early ? /No text found/ : /review unavailable/);
      assert.equal(await page.textContent("#" + prefix + "out .wt"), early ? "mountain" : "lake");
      assert.ok(await page.isEnabled("#" + prefix + "tryagain"));
    }
    await (early ? main.click("#tryagain") : panel.click("#ptryagain"));
    await main.waitForFunction(() => !pendingRetry && !checking);
    await panel.waitForSelector("#ptryagain", { state: "hidden" });
    assert.ok(await main.evaluate(() => reviews.every((image) => image === reviews[0])));
  }
  assert.equal(await main.evaluate(() => reviews.length), 5);
}

// Exercise the paired panel at the actual CSS viewport and device pixel ratio.
async function readability(main, panel) {
  const fixtures = [
    ["Chinese (Simplified)", [{ w: "灯塔", r: "dēng tǎ", n: "deng1 ta3", g: "lighthouse" },
      { w: "旁边", r: "páng biān", n: "pang2 bian1", g: "beside" }, { w: "有", r: "yǒu", n: "you3", g: "there is" },
      { w: "小路", r: "xiǎo lù", n: "xiao3 lu4", g: "path" }]],
    ["Japanese", [{ w: "山", r: "yama", k: "やま", g: "mountain" }, { w: "に", r: "ni", g: "on" },
      { w: "月", r: "tsuki", k: "つき", g: "moon" }, { w: "が", r: "ga", g: "subject" },
      { w: "出た", r: "deta", k: "でた", g: "appeared" }]],
  ];
  await panel.route("**/api/word", (route) => {
    const { word } = route.request().postDataJSON();
    const item = fixtures.flatMap(([, words]) => words).find((w) => w.w === word);
    const meaning = word === "小路" ? "A narrow path next to the lighthouse. ".repeat(7) : item.g;
    return route.fulfill({ json: { word, reading: item.r, meaning, examples: [
      { text: "An example of this word in a line.", reading: "a reading of this line", translation: "The translation of this line." },
      { text: "Another example.", translation: "Another translation." },
    ] } });
  });
  await panel.click("#settingsbtn");
  await panel.click("#psettings summary");
  await panel.click('[data-pswitch="gloss"]'); // off by default (F1): this part measures the fullest card
  await panel.click("#psetclose");
  const sizes = '[data-ppref="text"] button';
  for (const [index, size] of [1, 1.25, 1.5].entries()) {
    await panel.click("#settingsbtn");
    assert.deepEqual(await panel.locator(sizes).allTextContents(), ["Normal", "Large", "Extra large"]);
    await panel.locator(sizes).nth(index).click();
    await panel.click("#psetclose");
    await panel.reload();
    await panel.waitForSelector("#app");
    assert.equal(await panel.locator(sizes + ".on").getAttribute("data-val"), String(size));
    for (const [lang, words] of fixtures) {
      for (const count of [1, 10]) {
        const at = await main.evaluate(({ lang, words, count }) => {
          setPref("originalFirst", false);
          const original = (words.map((w) => w.w).join("") + "。").repeat(count);
          const translation = "A short line. ".repeat(count).trim();
          const region = { kind: "dialogue", original, translation, words: Array(count).fill(words).flat() };
          const data = { detectedLanguage: lang, original, translation, confidence: 0.87, regions: [region] };
          const at = Date.now();
          entries = [entries.at(-1) || { at: 1, data }, { at, src: lang, dst: "English", data }];
          cur = 1;
          publishState(true);
          return at;
        }, { lang, words, count });
        await panel.waitForFunction((at) => Number(document.querySelector("#pout").dataset.entryAt) === at, at);
        await panel.evaluate(() => window.scrollTo(0, 0));
        await panel.evaluate(({ size, count }) => {
          const get = (s) => document.querySelector(s);
          const rect = (s) => get(s).getBoundingClientRect();
          const font = (s) => parseFloat(getComputedStyle(get(s)).fontSize);
          if (rect("#pout .region").top > 70 || !get("#pstatus").hidden || document.body.innerText.includes("87%"))
            throw Error("Status crowds dialogue");
          if (font(".wt") < 33 * size || font(".rd") < 23 * size || font(".g") < 17 * size ||
              font(".rd") <= font("#pout .t") || font(".rd") >= font(".wt")) throw Error("Reading size");
          if (document.documentElement.scrollWidth > innerWidth ||
              [...document.querySelectorAll("#pout .w")].some((w) => w.scrollWidth > w.clientWidth + 1 && !w.matches(".marked")) ||
              [...document.querySelectorAll("#pout .separator, #pout .wt, #pout .rd")].some((n) => n.getBoundingClientRect().right > rect("#pout .region").right))
            throw Error("Horizontal overflow");
          if (count > 1 && rect("#pout .o").height <= 2 * rect("#pout .w").height) throw Error("Missing wraps");
          // F4. A mark touches the characters and moves the next word by less than half a character.
          for (const mark of document.querySelectorAll("#pout .separator")) {
            const face = mark.previousElementSibling, word = face?.getBoundingClientRect(), r = mark.getBoundingClientRect();
            if (!word || Math.abs(r.left - word.right) > 1 || r.top > word.bottom || r.bottom < word.top) throw Error("Detached punctuation");
            if (r.width > .55 * parseFloat(getComputedStyle(face).fontSize)) throw Error("Wide punctuation " + r.width);
          }
          // F2. Only the reading has a color.
          const color = getComputedStyle(get("#pout .region")).color;
          if ([...document.querySelectorAll("#pout .wt")].some((n) => n.children.length || getComputedStyle(n).color !== color)) throw Error("Colored characters");
        }, { size, count });
        const tokens = panel.locator("#pout .w");
        for (const i of count === 1 ? [0] : [0, words.length * count - 1]) {
          await tokens.nth(i).tap();
          await panel.waitForSelector("#pword .wp-ex");
          const word = words[i % words.length];
          if (word.w === "小路") {
            assert.match(await panel.textContent("#pword"), /A narrow path/);
            if (await panel.locator(".wp-detail").count()) assert.equal(await panel.textContent(".wp-meaning"), word.g);
          } else assert.equal(await panel.textContent(".wp-meaning"), word.g);
          assert.equal(await panel.textContent(".wp-meta"), word.n ? word.r : word.k || "");
          await panel.evaluate(() => {
            const rect = (s) => document.querySelector(s).getBoundingClientRect();
            const middle = (r) => r.y + r.height / 2;
            for (const s of [".wp-word", ".wp-meaning", ".wp-meta", "#pword .save", "#ptranslate", "#preplay"]) {
              const r = rect(s);
              const row = s.startsWith(".wp") || s === "#pword .save" ? ".wp-head" : ".ph";
              if (r.top < 0 || r.bottom > innerHeight || r.right > innerWidth || r.left < 0 ||
                  Math.abs(middle(r) - middle(rect(row))) > 2 ||
                  !document.elementFromPoint(r.x + r.width / 2, middle(r))?.closest(s))
                throw Error("Off screen or obscured: " + s);
            }
          });
          // F3. The whole card and the whole translation are in view, one below the other.
          if (size === 1 && count === 1) await panel.evaluate(() => {
            const all = (s) => { const r = document.querySelector(s).getBoundingClientRect();
              if (r.top < document.querySelector(".ph").getBoundingClientRect().bottom || r.bottom > innerHeight) throw Error("Cut: " + s + [r.top, r.bottom, innerHeight]); return r; };
            if (all("#pout .t").bottom > all("#pword").top) throw Error("The word card covers the translation");
            if ([...document.querySelectorAll("#pword, #pword *")].some((n) => n.scrollHeight > n.clientHeight + 2 && getComputedStyle(n).overflowY !== "visible")) throw Error("Cut text");
          });
        }
        await panel.locator("#pword .ico").last().click();
      }
    }
  }
}

// The menu covers the screen, scrolls to its end, and shows the languages and the status.
async function menu(p) {
  await bar(p);
  await p.click("#menubtn");
  const inside = (selector) => p.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth &&
      !!hit?.closest(s);
  }, selector);
  await p.evaluate(() => setStatus("Saved"));
  assert.deepEqual(await p.evaluate(() => { const r = $("menu").getBoundingClientRect(); return [r.x, r.y, r.width >= innerWidth - 1, r.height]; }),
    [0, 0, true, await p.evaluate(() => innerHeight)]);
  for (const s of ["#resume", "#src", "#dst", "#status"]) assert.ok(await inside(s), s + " is visible in the menu");
  await p.click("#morebtn");
  assert.ok(await p.isHidden("#roicustom"));
  await p.locator("#menumore > :last-child").scrollIntoViewIfNeeded();
  for (const s of ["#menumore > :last-child", "#menuback", "#resume", "#status"]) assert.ok(await inside(s), s + " after scrolling");
  assert.ok(await p.evaluate(() => $("menu").scrollWidth <= $("menu").clientWidth && !$("menu").parentElement.closest("[hidden]")));
  await p.click("#resume");
  await p.waitForSelector("#menu", { state: "hidden" });
}

async function scenario(browser, base, width, scale, rom) {
  const main = await page(browser, width, scale);
  const panel = await page(browser, width === 1920 ? 1240 : 1920, scale);
  try {
    await oldSettings(panel, base);
    await main.goto(base);
    await main.waitForFunction(() => pairCode && gba.mmu.bios && serverCfg);
    await firstStart(main);
    await load(main, rom);
    await main.waitForSelector("#pad");
    assert.equal(await main.evaluate(() => prefs.roiPreset), "full");
    await fit(main);
    await main.evaluate(() => {
      setPref("voice", false);
      window.held = -1;
      navigator.getGamepads = () => [{ id: "Virtual standard pad", mapping: "standard", connected: true,
        axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === window.held })) }];
    });
    await main.waitForSelector("#pad", { state: "hidden" });
    await panel.goto(base + "/panel?code=" + await main.evaluate(() => pairCode));
    await main.waitForSelector("main.noside");
    await hiddenBar(main);
    // With touch controls the bar leaves too, and playing does not bring it back.
    await main.evaluate(() => setPref("touch", true));
    await main.waitForSelector("main.nobar");
    await main.tap('.pbtn[data-k="A"]');
    assert.ok(await main.isHidden(".bar") && await main.isVisible("#pad"));
    assert.ok(await main.evaluate(() => document.querySelector("#pad").getBoundingClientRect().bottom <= innerHeight));
    await main.evaluate(() => setPref("touch", null));
    await menu(main);
    await fit(main);
    requests.length = 0;
    await panel.click("#ptranslate");
    // Without the side panel the status is on top of the game.
    await main.waitForSelector("#gamenotice #status");
    await panel.waitForSelector("#pout .w");
    assert.equal(requests.length, 1);
    assert.doesNotMatch(await main.textContent("#status"), /confidence|confianza|%/i);
    assert.equal(await panel.textContent("#pout .separator"), "！");
    await card(panel, "#pword", "#pout .w");
    await main.waitForFunction(() => vocab.length === 1);
    assert.ok(await main.evaluate(() => vocab[0].example === "空へ！" && vocab[0].reading === "そら" && vocab[0].exampleReading.replace(/\s/g, "") === "そらへ" &&
      vocab[0].audioText === vocab[0].example && vocab[0].screenshot === entries[cur].thumb));
    await panel.waitForSelector("#pvocab .vex .ico", { state: "attached" });
    await gamepadOnly(main, panel);
    await bar(main);
    await main.click("#sidebtn");
    await main.click("#menubtn");
    await main.click("#morebtn");
    await main.click('[data-toggle="touch"]');
    await main.click("#resume");
    await main.waitForSelector("#pad");
    await main.waitForSelector("aside");
    await wordsBeside(main);
    await card(main, "#wordpanel", "#out .w");
    await main.waitForFunction(() => !vocab.length);
    // Keep an identical line in just one history slot on an ordinary recapture, too.
    await main.evaluate(() => doTranslate());
    await panel.waitForFunction((at) => Number(document.querySelector("#pout").dataset.entryAt) === at,
      await main.evaluate(() => entries[cur].at));
    assert.equal(await main.evaluate(() => entries.length), 1);
    // Either an image cache hit or a fresh frame is valid.
    const beforeCheck = requests.length;

    // Check an earlier frame even if gameplay has advanced. The initial result stays readable.
    let release;
    releaseCheck = { promise: new Promise((resolve) => { release = resolve; }) };
    await panel.click("#pout .recheck");
    await panel.waitForFunction(() => document.querySelector("#pstatus").textContent.includes("Checking"));
    assert.equal(await panel.textContent("#pout .t"), "To the sky!");
    release();
    releaseCheck = null;
    await panel.waitForFunction(() => document.querySelector("#pout .t").textContent === "Towards the sky!");
    assert.equal(requests.length, beforeCheck + 1);
    assert.ok(requests.at(-1).check && requests.at(-1).image === requests.at(-2).image);
    assert.equal(await main.evaluate(() => entries.length), 1);

    // Force a new custom crop and full frame, independent of the translation cache.
    requests.length = 0;
    empty = true;
    await main.evaluate(() => {
      setPref("roiPreset", "custom");
      $("dst").value = "French";
      $("dst").dispatchEvent(new Event("change"));
    });
    await main.click("#translate");
    await panel.waitForSelector("#pretry");
    assert.equal(requests.length, 2);
    const firstId = await main.evaluate(() => pendingRetry.id);
    await panel.click("#ptryagain");
    await main.waitForFunction((id) => pendingRetry && pendingRetry.id !== id && !busy, firstId);
    await panel.waitForSelector("#pretry");
    await panel.waitForFunction(() => document.querySelector("#pstatus").textContent.includes("No text found."));
    empty = false;
    await main.click("#trystrong");
    await main.waitForFunction(() => !busy && entries.length === 2);
    assert.equal(requests.length, 4);
    assert.ok(requests[3].check && requests[1].image === requests[3].image);
    assert.equal(await main.evaluate(() => serverCfg.geminiModel), "gemini-3.5-flash-lite");
    assert.equal(await main.isVisible("#pad"), true);
    assert.equal(await main.isVisible("aside"), true);
    if (scale === 1) {
      await panel.waitForSelector("#pout .w");
      await billing(main, "");
      await billing(panel, "p");
    }
    await study(main, panel, rom);
    if (!rom && scale === 1) {
      await reviewChecks(main, panel);
      await checkRecovery(main, panel);
    }
    if (!rom) await readability(main, panel);
    assert.deepEqual(errors, []);
    console.log("Passed", width, "x 1080 at scale", scale);
  } finally {
    await panel.close();
    await main.close();
  }
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [i, rom] of (roms.length ? roms : [null]).entries()) {
      if (rom) console.log("Game", i + 1);
      for (const width of [1920, 1240]) {
        for (const scale of [1, 1.5, 2, 2.5]) {
          if (process.env.ONLY && process.env.ONLY !== width + "@" + scale) continue;
          const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: "mock" }, fetchImpl: mock });
          try { await scenario(browser, base, width, scale, rom); }
          finally { await close(); }
        }
      }
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e, errors); process.exitCode = 1; });
