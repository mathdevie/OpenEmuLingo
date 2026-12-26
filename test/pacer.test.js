const { test } = require("node:test");
const assert = require("node:assert/strict");
const P = require("../public/pacer.js");

test("frame pacer paces GBA to 59.73 fps at both 60 Hz and 120 Hz", () => {
  // 1) 60 Hz display: 600 rAF ticks over 10 seconds -> ~597 GBA frames
  const p60 = P.createFramePacer();
  let steps60 = 0;
  for (let i = 0; i < 600; i++) steps60 += p60.tick(i * (1000 / 60), 1);
  assert.ok(steps60 >= 596 && steps60 <= 599, `expected ~597 frames at 60Hz, got ${steps60}`);

  // 2) 120 Hz display (AYN Thor top screen): 1200 rAF ticks over 10 seconds -> ~597 GBA frames (NOT 1200!)
  const p120 = P.createFramePacer();
  let steps120 = 0;
  let zeroTicks = 0;
  for (let i = 0; i < 1200; i++) {
    const s = p120.tick(i * (1000 / 120), 1);
    if (s === 0) zeroTicks++;
    assert.ok(s === 0 || s === 1, `120Hz 1x tick should step 0 or 1, got ${s}`);
    steps120 += s;
  }
  assert.ok(steps120 >= 596 && steps120 <= 599, `expected ~597 frames at 120Hz, got ${steps120}`);
  assert.ok(zeroTicks >= 595, `expected ~600 skipped rAF ticks at 120Hz, got ${zeroTicks}`);

  // 3) 2x speed at 120 Hz -> ~1194 GBA frames over 10 seconds
  const p2x = P.createFramePacer();
  let steps2x = 0;
  for (let i = 0; i < 1200; i++) steps2x += p2x.tick(i * (1000 / 120), 2);
  assert.ok(steps2x >= 1192 && steps2x <= 1197, `expected ~1194 frames at 2x, got ${steps2x}`);
});

test("frame pacer clamps large background/pause deltas and never spirals", () => {
  const p = P.createFramePacer({ maxDeltaMs: 100, maxSteps: 6 });
  assert.equal(p.tick(1000, 1), 1);
  // Simulate 30 seconds suspended -> clamped to <= maxSteps (6) and accumulator does not spiral
  const jump = p.tick(31000, 1);
  assert.ok(jump >= 1 && jump <= 6, `expected clamped steps <= 6, got ${jump}`);
  // Next normal 60 Hz frame steps cleanly (0 or 1, not a catch-up burst)
  const after = p.tick(31016.7, 1);
  assert.ok(after === 0 || after === 1, `expected normal step after clamp, got ${after}`);
  // Reset clears accumulator
  p.reset();
  assert.equal(p.accumulator, 0);
  assert.equal(p.tick(50000, 1), 1);
});

test("lifecycleState pauses on hidden/freeze/menuOpen, but stays running with focus hint on blur", () => {
  // Active top screen, focused
  assert.deepEqual(P.lifecycleState({ hasRom: true, menuOpen: false, visibilityState: "visible", frozen: false, blurred: false }), { shouldRun: true, showFocusHint: false });
  // Android multi-resume: user taps /panel on bottom screen -> top screen blurs while still visible -> keeps running + shows hint
  assert.deepEqual(P.lifecycleState({ hasRom: true, menuOpen: false, visibilityState: "visible", frozen: false, blurred: true }), { shouldRun: true, showFocusHint: true });
  // Page hidden -> pauses & hides hint
  assert.deepEqual(P.lifecycleState({ hasRom: true, menuOpen: false, visibilityState: "hidden", frozen: false, blurred: true }), { shouldRun: false, showFocusHint: false });
  // Page frozen -> pauses & hides hint
  assert.deepEqual(P.lifecycleState({ hasRom: true, menuOpen: false, visibilityState: "visible", frozen: true, blurred: true }), { shouldRun: false, showFocusHint: false });
  // Pause menu open or no ROM -> paused, no blur hint
  assert.deepEqual(P.lifecycleState({ hasRom: true, menuOpen: true, visibilityState: "visible", frozen: false, blurred: true }), { shouldRun: false, showFocusHint: false });
  assert.deepEqual(P.lifecycleState({ hasRom: false, menuOpen: false, visibilityState: "visible", frozen: false, blurred: true }), { shouldRun: false, showFocusHint: false });
});
