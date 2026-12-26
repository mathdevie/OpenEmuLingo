// GBA textbox Region-of-Interest (ROI) crop helpers (240x160 native frame).
// Shared by the browser (window.LingoRoi) and the node --test suite (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoRoi = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const GBA_W = 240;
  const GBA_H = 160;
  const MIN_W = 16;
  const MIN_H = 12;

  // Presets in GBA native pixels (bottom/top ≈ 38% of 160px = 61px).
  const PRESETS = {
    full: Object.freeze({ x: 0, y: 0, w: GBA_W, h: GBA_H }),
    bottom: Object.freeze({ x: 0, y: 99, w: GBA_W, h: 61 }),
    top: Object.freeze({ x: 0, y: 0, w: GBA_W, h: 61 }),
  };

  function clampRoi(rect) {
    if (!rect || typeof rect !== "object") return null;
    const rawX = Number(rect.x);
    const rawY = Number(rect.y);
    const rawW = Number(rect.w);
    const rawH = Number(rect.h);
    if (![rawX, rawY, rawW, rawH].every(Number.isFinite)) return null;
    if (rawW <= 0 || rawH <= 0) return null;
    const x = Math.max(0, Math.min(GBA_W - 1, Math.round(rawX)));
    const y = Math.max(0, Math.min(GBA_H - 1, Math.round(rawY)));
    const w = Math.max(0, Math.min(GBA_W - x, Math.round(rawW)));
    const h = Math.max(0, Math.min(GBA_H - y, Math.round(rawH)));
    if (w < MIN_W || h < MIN_H) return null;
    return { x, y, w, h };
  }

  function resolveRoi(cfg) {
    const preset = cfg && typeof cfg.preset === "string" ? cfg.preset : "full";
    if (preset === "bottom" || preset === "top") return { ...PRESETS[preset] };
    if (preset === "custom") return clampRoi(cfg && cfg.custom) || { ...PRESETS.full };
    return { ...PRESETS.full };
  }

  function isFull(rect) {
    return !!rect && rect.x === 0 && rect.y === 0 && rect.w === GBA_W && rect.h === GBA_H;
  }

  function cropCanvas(srcCanvas, roiCfg, { scale = 3, createCanvas } = {}) {
    const roi = resolveRoi(roiCfg);
    const s = Math.max(1, Math.round(Number(scale) || 3));
    const width = roi.w * s;
    const height = roi.h * s;
    const make = createCanvas || (() => document.createElement("canvas"));
    const out = make(width, height);
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(srcCanvas, roi.x, roi.y, roi.w, roi.h, 0, 0, width, height);
    return { canvas: out, roi, width, height };
  }

  // Compare native pixels in the dialogue area only. A single flickering cursor
  // (up to 10×9 with at most 52 changed pixels) must not restart the quiet period.
  function textChanged(a, b, width) {
    let left = width, right = -1, first = -1, count = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      const x = i % width, y = Math.floor(i / width);
      if (first < 0) first = y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      if (++count > 52 || right - left >= 10 || y - first >= 9) return true;
    }
    return false;
  }

  // Follow newly painted pixels in horizontal text bands. A cursor reuses
  // its pixels, while printed glyphs persist and advance along the same row.
  function printTracker(first, width) {
    const seen = new Uint8Array(first.length);
    const erased = new Uint8Array(width);
    const bands = Array.from({ length: Math.ceil(first.length / width / 16) }, () => ({}));
    let last = first;
    return (next) => {
      let changed = false, advancing = false;
      for (let row = 0; row < bands.length; row++) {
        const band = bands[row];
        const end = Math.min(next.length, (row + 1) * width * 16);
        erased.fill(0);
        let fresh = 0, left = width, right = -1, anchor = -1;
        for (let i = row * width * 16; i < end; i++) {
          if (last[i] === next[i]) continue;
          if (seen[i]) {
            if (next[i] === first[i]) erased[i % width]++;
            continue;
          }
          seen[i] = 1;
          fresh++;
          left = Math.min(left, i % width);
          if (i % width > right) { right = i % width; anchor = i; }
        }
        // Ignore noise and broad scene changes. A moving sprite erases
        // earlier pixels, so it cannot earn a longer printing deadline.
        if (fresh < 2 || fresh > 16 * 64) continue;
        let removed = 0;
        for (let x = Math.max(0, left - 24); x <= Math.min(width - 1, right + 24); x++) removed += erased[x];
        if (removed >= fresh) continue;
        changed = true;
        if (right > band.right && right - band.right <= 48 && next[band.anchor] === band.ink) advancing = true;
        Object.assign(band, { right, anchor, ink: next[anchor] });
      }
      last = next;
      return { changed, advancing };
    };
  }

  function waitForText(frame, cfg, { now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout } = {}) {
    const { x, y, w, h } = resolveRoi(cfg);
    const ctx = frame.getContext("2d");
    const sample = () => new Uint32Array(ctx.getImageData(x, y, w, h).data.buffer);
    const track = printTracker(sample(), w);
    const start = now();
    let deadline = start + 900, changed = start, timer, resolve;
    const done = new Promise((accept) => { resolve = accept; });
    function finish() { cancel(timer); resolve(); }
    function poll() {
      const time = now();
      const activity = track(sample());
      if (activity.changed) changed = time;
      // Renew only on progress. Keep a hard cap even for an endless ticker.
      if (activity.advancing) deadline = Math.min(start + 2500, Math.max(deadline, time + 350));
      if (time >= deadline || time - changed >= 250) return finish();
      timer = schedule(poll, Math.min(50, deadline - time));
    }
    timer = schedule(poll, 50);
    return { done, finish };
  }

  // Top/bottom are focus hints. Keep the opposite edge for choices and status text.
  // Freeze both versions before the first request so a fallback never captures a later frame.
  function capture(frame, cfg, options) {
    const png = (area) => cropCanvas(frame, area, options).canvas.toDataURL("image/png");
    const full = png({ preset: "full" });
    const focus = ["top", "bottom"].includes(cfg.preset) ? cfg.preset : "";
    const cropped = cfg.preset === "custom" && !isFull(resolveRoi(cfg));
    return { full, image: cropped ? png(cfg) : full, focus };
  }

  async function translateCapture(shot, send) {
    const first = await send(shot.image, shot.focus);
    if (first.original || first.translation || shot.image === shot.full) return { data: first, shot };
    const full = { ...shot, image: shot.full, focus: "" };
    return { data: await send(full.image, ""), shot: full };
  }

  return { textChanged, waitForText, capture, translateCapture, GBA_W, GBA_H, MIN_W, MIN_H, PRESETS, clampRoi, resolveRoi, isFull, cropCanvas };
});
