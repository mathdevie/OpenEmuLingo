// GBA 59.73 fps frame pacer (for 60 Hz and 120 Hz displays like AYN Thor) and multi-resume lifecycle state.
// Shared by the browser (window.LingoPacer) and node --test (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoPacer = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Hardware GBA vertical refresh rate: 16,777,216 Hz / 280,896 cycles ≈ 59.7275 fps.
  const GBA_FPS = 59.7275;
  const GBA_FRAME_MS = 1000 / GBA_FPS;
  const MAX_DELTA_MS = 100; // clamp large background/pause gaps so the loop never spirals on resume
  const MAX_STEPS_PER_TICK = 6;

  function createFramePacer({ frameMs = GBA_FRAME_MS, maxDeltaMs = MAX_DELTA_MS, maxSteps = MAX_STEPS_PER_TICK } = {}) {
    let acc = 0;
    let last = null;
    return {
      reset() {
        acc = 0;
        last = null;
      },
      tick(nowMs, speed = 1) {
        const sp = Number(speed) > 0 ? Number(speed) : 1;
        if (last === null) {
          last = nowMs;
          acc += frameMs * sp;
        } else {
          const raw = nowMs - last;
          last = nowMs;
          const delta = raw > 0 ? Math.min(raw, maxDeltaMs) : 0;
          acc += delta * sp;
        }
        let steps = Math.floor(acc / frameMs);
        if (steps > maxSteps) {
          steps = maxSteps;
          acc = 0;
        } else {
          acc -= steps * frameMs;
        }
        return steps;
      },
      get accumulator() { return acc; },
    };
  }

  // Android multi-resume keeps the top screen visible when tapping /panel on the bottom screen:
  // only pause on menuOpen, hidden visibility, or Page Lifecycle freeze — never on blur alone.
  function lifecycleState({ hasRom = false, menuOpen = false, visibilityState = "visible", frozen = false, blurred = false } = {}) {
    const hidden = visibilityState === "hidden";
    const shouldRun = Boolean(hasRom && !menuOpen && !hidden && !frozen);
    const showFocusHint = Boolean(shouldRun && blurred);
    return { shouldRun, showFocusHint };
  }

  return { GBA_FPS, GBA_FRAME_MS, MAX_DELTA_MS, MAX_STEPS_PER_TICK, createFramePacer, lifecycleState };
});
