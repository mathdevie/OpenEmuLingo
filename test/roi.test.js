const { test } = require("node:test");
const assert = require("node:assert/strict");
const Roi = require("../public/roi.js");

test("ROI presets cover Full Screen, Bottom Dialog (~38%), and Top Dialog (~38%)", () => {
  assert.deepEqual(Roi.resolveRoi({ preset: "full" }), { x: 0, y: 0, w: 240, h: 160 });
  assert.deepEqual(Roi.resolveRoi({ preset: "bottom" }), { x: 0, y: 99, w: 240, h: 61 });
  assert.deepEqual(Roi.resolveRoi({ preset: "top" }), { x: 0, y: 0, w: 240, h: 61 });
  assert.equal(Roi.isFull(Roi.PRESETS.full), true);
  assert.equal(Roi.isFull(Roi.PRESETS.bottom), false);
});

test("clampRoi clamps custom bounds to 240x160 and rejects invalid/empty regions", () => {
  assert.deepEqual(Roi.clampRoi({ x: 10, y: 100, w: 200, h: 50 }), { x: 10, y: 100, w: 200, h: 50 });
  assert.deepEqual(Roi.clampRoi({ x: -10, y: 120, w: 500, h: 100 }), { x: 0, y: 120, w: 240, h: 40 });
  assert.deepEqual(Roi.clampRoi({ x: 10.4, y: 99.6, w: 120.2, h: 40.7 }), { x: 10, y: 100, w: 120, h: 41 });
  assert.equal(Roi.clampRoi(null), null);
  assert.equal(Roi.clampRoi({ x: 0, y: 0, w: 0, h: 50 }), null);
  assert.equal(Roi.clampRoi({ x: 0, y: 0, w: 10, h: 50 }), null); // narrower than MIN_W
  assert.equal(Roi.clampRoi({ x: 0, y: 0, w: 50, h: 8 }), null); // shorter than MIN_H
  assert.equal(Roi.clampRoi({ x: "abc", y: 0, w: 100, h: 50 }), null);
});

test("resolveRoi falls back safely to Full Screen when custom ROI is invalid or empty", () => {
  assert.deepEqual(Roi.resolveRoi({ preset: "custom", custom: { x: 0, y: 0, w: 0, h: 0 } }), { x: 0, y: 0, w: 240, h: 160 });
  assert.deepEqual(Roi.resolveRoi({ preset: "custom", custom: null }), { x: 0, y: 0, w: 240, h: 160 });
  assert.deepEqual(Roi.resolveRoi({ preset: "unknown" }), { x: 0, y: 0, w: 240, h: 160 });
  assert.deepEqual(Roi.resolveRoi({ preset: "custom", custom: { x: 8, y: 96, w: 224, h: 56 } }), { x: 8, y: 96, w: 224, h: 56 });
});

test("cropCanvas crops source canvas to clamped ROI at 3x scale with pixel-crisp smoothing off", () => {
  const draws = [];
  const makeCanvas = () => ({
    width: 0,
    height: 0,
    getContext() {
      return {
        imageSmoothingEnabled: true,
        drawImage(...args) { draws.push({ smoothing: this.imageSmoothingEnabled, args }); },
      };
    },
  });
  const src = { tag: "gba-frame" };

  const full = Roi.cropCanvas(src, { preset: "full" }, { scale: 3, createCanvas: makeCanvas });
  assert.equal(full.width, 720);
  assert.equal(full.height, 480);
  assert.deepEqual(draws[0], { smoothing: false, args: [src, 0, 0, 240, 160, 0, 0, 720, 480] });

  const bottom = Roi.cropCanvas(src, { preset: "bottom" }, { scale: 3, createCanvas: makeCanvas });
  assert.equal(bottom.width, 720);
  assert.equal(bottom.height, 183);
  assert.deepEqual(draws[1], { smoothing: false, args: [src, 0, 99, 240, 61, 0, 0, 720, 183] });

  const custom = Roi.cropCanvas(src, { preset: "custom", custom: { x: 20, y: 100, w: 200, h: 50 } }, { scale: 3, createCanvas: makeCanvas });
  assert.equal(custom.width, 600);
  assert.equal(custom.height, 150);
  assert.deepEqual(draws[2], { smoothing: false, args: [src, 20, 100, 200, 50, 0, 0, 600, 150] });

  // Invalid custom ROI falls back to full 720x480
  const fallback = Roi.cropCanvas(src, { preset: "custom", custom: { x: 0, y: 0, w: -5, h: 50 } }, { scale: 3, createCanvas: makeCanvas });
  assert.equal(fallback.width, 720);
  assert.equal(fallback.height, 480);
});

test("full and dialogue presets keep choices and status text on both edges", () => {
  const options = { createCanvas: () => ({
    getContext: () => ({ drawImage() {} }),
    toDataURL() { return this.width + "x" + this.height; },
  }) };
  for (const preset of ["full", "top", "bottom"]) {
    const shot = Roi.capture({}, { preset }, options);
    assert.equal(shot.image, "720x480");
    assert.equal(shot.focus, preset === "full" ? "" : preset);
  }
  const custom = Roi.capture({}, { preset: "custom", custom: Roi.PRESETS.bottom }, options);
  assert.equal(custom.image, "720x183");
  assert.equal(custom.full, "720x480");
});

test("an empty crop retries the same full frame once, a full or successful result never retries", async () => {
  const calls = [];
  const empty = async (image) => { calls.push(image); return { original: "", translation: "" }; };
  const shot = { image: "crop", full: "frame" };
  const fallback = await Roi.translateCapture(shot, empty);
  assert.deepEqual(calls, ["crop", "frame"]);
  await Roi.translateCapture(fallback.shot, empty);
  assert.deepEqual(calls, ["crop", "frame", "frame"]);
  const hit = await Roi.translateCapture(shot, async (image) => ({ original: image }));
  assert.equal(hit.data.original, "crop");
  assert.equal(hit.shot, shot);
});

test("M2 stable scenes and repeated cursor blinks settle quickly, second press always wins", async () => {
  const blink = (time, draw) => { if (time % 100) draw(225, 125, 5, 9); };
  assert.equal(await waitTime(() => {}), 250);
  assert.equal(await waitTime(blink), 300);
  assert.equal(await waitTime(blink, 50), 50);
  assert.ok(await waitTime((time, draw) => draw(time / 10, 4, 10, 10)) <= 900);
});

test("M2 small advancing kana at eight or twelve frames per character extend the wait only while printing", async () => {
  for (const frames of [8, 12]) {
    const print = (time, draw) => {
      if (time % 100) draw(225, 125, 5, 9);
      for (let i = 1; i <= 10 && i * frames * 1000 / 60 <= time; i++) draw(i * 8, 126, 4, 5);
    };
    const elapsed = await waitTime(print);
    assert.ok(elapsed >= 10 * frames * 1000 / 60 + 250 && elapsed < 10 * frames * 1000 / 60 + 301);
    assert.equal(await waitTime(print, 1050), 1050);
  }
  assert.equal(await waitTime((time, draw) => draw(0, 60, time / 25, 4)), 2500);
});

test("wait respects top and custom text areas", async () => {
  for (const preset of ["top", "custom"]) {
    const cfg = { preset, custom: { x: 4, y: 58, w: 230, h: 48 } };
    const frame = { getContext: () => ({ getImageData(x, y, w, h) {
      assert.deepEqual({ x, y, w, h }, Roi.resolveRoi(cfg));
      return { data: new Uint32Array(w * h) };
    } }) };
    const task = Roi.waitForText(frame, cfg);
    task.finish();
    await task.done;
  }
});

async function waitTime(draw, interrupt = Infinity) {
  let time = 0, pending;
  const frame = { getContext: () => ({ getImageData(x, y, w, h) {
    const data = new Uint32Array(w * h);
    draw(time, (left, top, width, height) => {
      for (let j = top; j < top + height; j++) {
        if (j >= y && j < y + h) data.fill(1, (j - y) * w + left - x, (j - y) * w + left - x + width);
      }
    });
    return { data };
  } }) };
  const task = Roi.waitForText(frame, { preset: "full" }, {
    now: () => time, schedule: (callback, ms) => { pending = () => { time += ms; callback(); }; },
    cancel: () => { pending = null; },
  });
  while (pending) {
    pending();
    if (time >= interrupt) task.finish();
    assert.ok(time <= 3000);
  }
  await task.done;
  return time;
}

test("M1 Full Screen follows text at the top, middle and bottom", async () => {
  for (const y of [10, 78, 123]) {
    const elapsed = await waitTime((time, draw) => {
      for (let i = 1; i <= 5 && i * 100 <= time; i++) draw(i * 12, y, 9, 10);
    });
    assert.ok(elapsed >= 650 && elapsed < 900);
  }
});
