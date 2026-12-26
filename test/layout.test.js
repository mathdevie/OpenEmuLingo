// Exercise the real CSS and control measurements without a browser automation dependency.
// The optional Playwright matrix also runs the emulator, actual DPRs and pairing.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { startApp } = require("./helpers");

const chrome = [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  path.join(process.env.PROGRAMFILES || "", "Google/Chrome/Application/chrome.exe"),
].find((file) => file && fs.existsSync(file));

// Runs in the parent of the app iframe. Keep the word lookup in memory so --dump-dom can finish without a provider.
async function measure() {
  const frame = document.querySelector("iframe");
  const w = frame.contentWindow;
  const doc = frame.contentDocument;
  const rect = (selector) => doc.querySelector(selector).getBoundingClientRect();
  if (!doc.querySelector('[data-pref="side"] [data-val="null"].on')) throw Error("Legacy side should start in Automatic mode");
  if (w.eval("prefs.touch") !== null) throw Error("Legacy touch should start in Automatic mode");
  if (doc.querySelectorAll("#menu [data-toggle=touch], #menu [data-pref=touch]").length !== 1) throw Error("Touch controls appear twice");
  // F7. Before a game: one button and the two languages.
  const seen = () => [...doc.querySelectorAll("button, select, summary, a, label.btn, .dpad")].filter((n) => n.checkVisibility());
  if (seen().map((n) => n.id || n.htmlFor).join() !== "rom,src,dst") throw Error("First start shows " + seen().length);
  w.eval("gba.hasRom = () => true; applyPrefs()");
  const fetch = w.fetch;
  w.fetch = (url, opts) => url.endsWith("/api/word")
    ? Promise.resolve({ ok: true, json: async () => ({ meaning: "river",
      examples: Array.from({ length: 24 }, () => ({ text: "A long example sentence.", translation: "Some extra text." })),
    }) }) : fetch(url, opts);
  const results = [];
  for (const width of [1920, 1240]) {
    for (const scale of [1, 1.5, 2, 2.5]) {
      frame.width = Math.round(width / scale);
      frame.height = Math.round(1080 / scale);
      for (const shown of [false, true]) {
        w.setPref("side", shown);
        w.setPref("touch", shown);
        w.fitScreen();
        const game = rect("#screen"), bar = rect(".bar");
        if (game.top < 0 || game.height < 100 || game.bottom > w.innerHeight ||
            game.right > w.innerWidth || bar.bottom > w.innerHeight + 1 || bar.right > w.innerWidth ||
            (rect("#pad").height > 0) !== shown || (rect("aside").width > 0) !== shown) {
          throw Error("Viewport overflow at " + [width, scale, shown]);
        }
        if (shown) {
          const word = { w: "川", r: "kawa" };
          await w.openWord(word, { original: word.w, words: [word] }, { src: "Japanese", dst: "English" });
          const panel = doc.querySelector("#wordpanel");
          const save = panel.querySelector(".save");
          if (panel.querySelectorAll(".wp-ex").length !== 1) throw Error("One example first");
          panel.querySelector(".more").click();
          if (panel.querySelectorAll(".wp-ex").length !== 24) throw Error("All examples after More");
          for (const scroll of ["start", "end"]) {
            panel.scrollIntoView({ block: scroll });
            const r = save.getBoundingClientRect();
            const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (r.top < 0 || r.bottom > w.innerHeight || r.left < 0 || r.right > w.innerWidth || hit !== save) {
              throw Error("Save off-screen or covered at " + [width, scale, scroll]);
            }
          }
          w.closeWord();
          w.scrollTo(0, 0);
        }
        // H1. The menu covers the screen and scrolls to its end. The languages and the status stay in view.
        w.setStatus("Saved");
        w.openMenu();
        const menu = doc.querySelector("#menu");
        const visible = (selector) => {
          const r = rect(selector);
          return r.height > 0 && r.top >= 0 && r.bottom <= w.innerHeight && r.left >= 0 && r.right <= w.innerWidth &&
            !!doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(selector);
        };
        const m = menu.getBoundingClientRect();
        if (m.top !== 0 || m.height !== w.innerHeight || menu.scrollWidth > menu.clientWidth ||
            !["#resume", "#src", "#dst", "#status"].every(visible)) throw Error("Menu hidden at " + [width, scale, shown]);
        if (seen().filter((n) => menu.contains(n) && n.matches("[role=switch]")).length !== 1) throw Error("Only one switch on the first page");
        menu.scrollTop = menu.scrollHeight;
        if (!["#resume", "#status", "#morebtn"].every(visible)) throw Error("Menu end hidden at " + [width, scale, shown]);
        doc.querySelector("#morebtn").click();
        if (menu.scrollTop || rect("#roicustom").height) throw Error("More starts at the top, without crop fields");
        menu.scrollTop = menu.scrollHeight;
        if (!["#resume", "#menuback", "#status", "#menumore > :last-child"].every(visible)) throw Error("Menu end hidden at " + [width, scale, shown]);
        w.closeMenu();
        results.push(true);
      }
    }
  }
  w.setPref("theme", "dark");
  const card = w.card({ kind: "dialogue", original: "A", translation: "B" }, { original: "C", translation: "D" }, {});
  doc.querySelector("#out").append(card);
  function luminance(rgb) {
    return rgb.match(/\d+/g).slice(0, 3).reduce((sum, channel, i) => {
      const c = Number(channel) / 255;
      const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  }
  const fg = luminance(w.getComputedStyle(card.querySelector(".speaker b")).color);
  const bg = luminance(w.getComputedStyle(card).backgroundColor);
  if ((fg + 0.05) / (bg + 0.05) < 4.5) throw Error("Speaker contrast below 4.5");
  for (const theme of ["light", "dark"]) {
    w.setPref("theme", theme);
    for (let tone = 1; tone <= 4; tone++) {
      const mark = doc.createElement("span");
      mark.className = "t" + tone;
      card.append(mark);
      const [x, y] = [w.getComputedStyle(mark).color, w.getComputedStyle(card).backgroundColor].map(luminance).sort((a, b) => b - a);
      if ((x + 0.05) / (y + 0.05) < 4.5) throw Error("Tone " + tone + " contrast below 4.5 in " + theme + ": " + (x + 0.05) / (y + 0.05));
    }
  }
  return results.length;
}

test("Thor viewports fit the controls, word Save stays reachable, dark speaker names meet 4.5:1", {
  skip: chrome ? false : "Install Chrome or set CHROME_BIN for the layout smoke test",
}, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lingo-layout-"));
  const { base, app, close } = await startApp({ fetchImpl: async () => { throw Error("Models disabled"); } });
  // Serve the test harness on the same origin as the unmodified app.
  const [serve] = app.server.listeners("request");
  app.server.off("request", serve).on("request", (req, res) => {
    if (req.url !== "/layout") return serve(req, res);
    res.setHeader("Content-Type", "text/html");
    res.end(`<!doctype html><script>
      localStorage.setItem("gbat-prefs", JSON.stringify({ touch: true, side: true }));
    </script><iframe src="/"></iframe><output></output><script>
      window.onload = async () => {
        const output = document.querySelector("output");
        try { output.textContent = await (${measure})(); }
        catch (e) { output.textContent = e.message; }
      };
    </script>`);
  });
  try {
    const { stdout } = await promisify(execFile)(chrome, ["--headless", "--no-first-run", "--disable-background-networking",
      "--user-data-dir=" + profile, "--dump-dom", base + "/layout"], { timeout: 20000 });
    assert.equal(stdout.match(/<output>(.*?)<\/output>/)?.[1], "16");
  } finally {
    await close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("C6 N3 README includes both scale-2 Thor layouts and identifies the hardware uncertainty", () => {
  const root = path.join(__dirname, "..");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.match(readme, /simulate \*\*scale 2\*\*/);
  assert.match(readme, /actual display scale on a physical Thor\s+has not been verified/);
  for (const width of [1240, 1920]) {
    assert.ok(readme.includes((width / 2) + " × 540"));
    for (const screen of ["game", "panel"]) {
      const file = "docs/thor-" + screen + "-" + width + ".png";
      assert.ok(readme.includes("(" + file + ")"));
      const png = fs.readFileSync(path.join(root, file));
      assert.equal(png.toString("ascii", 12, 16), "IHDR");
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, 1080]);
    }
  }
});
