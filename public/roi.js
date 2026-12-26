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

  return { capture, translateCapture, GBA_W, GBA_H, MIN_W, MIN_H, PRESETS, clampRoi, resolveRoi, isFull, cropCanvas };
});
