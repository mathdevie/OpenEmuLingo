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

// Runs in the parent of the app iframe. Synchronous measurements finish before --dump-dom.
function measure() {
  const frame = document.querySelector("iframe");
  const w = frame.contentWindow;
  const doc = frame.contentDocument;
  const rect = (selector) => doc.querySelector(selector).getBoundingClientRect();
  for (const key of ["touch", "side"]) {
    if (!doc.querySelector('[data-pref="' + key + '"] [data-val="null"].on')) {
      throw Error("Legacy " + key + " should start in Automatic mode");
    }
  }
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
  return results.length;
}

test("Thor viewports fit the screen and controls, dark speaker names meet 4.5:1", {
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
      window.onload = () => {
        const output = document.querySelector("output");
        try { output.textContent = (${measure})(); }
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
