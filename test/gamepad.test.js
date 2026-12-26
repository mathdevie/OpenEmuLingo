const { test } = require("node:test");
const assert = require("node:assert/strict");
const G = require("../public/gamepad.js");

// builds a fake W3C Gamepad with the given buttons pressed (indices) and axes
function pad(pressed = [], axes = [0, 0, 0, 0], extra = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 }));
  return { id: "AYN Thor Controller (STANDARD GAMEPAD Vendor: 2020 Product: 3001)", mapping: "standard", connected: true, buttons, axes, ...extra };
}
const keys = (p, layout) => [...G.readKeys(p, { layout })].sort();

test("Nintendo layout (AYN Thor default): A = right face button, B = bottom", () => {
  assert.deepEqual(keys(pad([G.STD.EAST]), "nintendo"), ["A"]);
  assert.deepEqual(keys(pad([G.STD.SOUTH]), "nintendo"), ["B"]);
});

test("Xbox layout: A = bottom face button, B = right", () => {
  assert.deepEqual(keys(pad([G.STD.SOUTH]), "xbox"), ["A"]);
  assert.deepEqual(keys(pad([G.STD.EAST]), "xbox"), ["B"]);
});

test("D-pad, shoulders, Start/Select map to the GBA", () => {
  assert.deepEqual(keys(pad([12, 13, 14, 15])), ["DOWN", "LEFT", "RIGHT", "UP"]);
  assert.deepEqual(keys(pad([4, 5, 8, 9])), ["L", "R", "SELECT", "START"]);
  assert.deepEqual(keys(pad([6, 7, 10, 11])), []); // triggers and stick clicks are free for hotkeys
});

test("left analog stick drives the D-pad with a dead zone and diagonals", () => {
  assert.deepEqual(keys(pad([], [0.2, -0.3])), []);
  assert.deepEqual(keys(pad([], [-0.9, 0])), ["LEFT"]);
  assert.deepEqual(keys(pad([], [0.8, 0.8])), ["DOWN", "RIGHT"]);
  assert.deepEqual(keys(pad([], [0, -1])), ["UP"]);
});

test("analog trigger values count as pressed above 0.5", () => {
  const p = pad();
  p.buttons[6] = { pressed: false, value: 0.7 };
  assert.deepEqual(G.readHotkeys(p, { translate: "L2", replay: "R2" }), { translate: true, replay: false });
});

test("non-standard Android mapping: hat on axes 6/7 works as D-pad", () => {
  const p = pad([], [0, 0, 0, 0, 0, 0, 1, -1], { mapping: "" });
  assert.deepEqual(keys(p), ["RIGHT", "UP"]);
});

test("X/Y hotkeys follow the layout", () => {
  assert.equal(G.hotkeyIndex("X", "nintendo"), G.STD.NORTH);
  assert.equal(G.hotkeyIndex("X", "xbox"), G.STD.WEST);
  assert.equal(G.hotkeyIndex("none", "xbox"), -1);
  assert.deepEqual(G.readHotkeys(pad([G.STD.NORTH]), { translate: "X" }, "nintendo"), { translate: true });
});

test("GamepadManager reports key edges, hotkey presses once, and connection status", () => {
  let current = [];
  const log = [];
  const m = new G.GamepadManager({
    getPads: () => current,
    onKey: (k, down) => log.push((down ? "+" : "-") + k),
    onHotkey: (a) => log.push("hot:" + a),
    onStatus: (s) => log.push("status:" + (s.connected ? s.name : "none")),
  });
  m.poll();
  assert.deepEqual(log, []);
  current = [null, pad([G.STD.EAST, 12])];
  m.poll();
  assert.deepEqual(log.splice(0), ["status:AYN Thor Controller", "+A", "+UP"]);
  m.poll(); // still held: nothing new
  assert.deepEqual(log, []);
  current = [pad([12, 6])]; // A released, L2 (translate) pressed
  m.poll();
  assert.deepEqual(log.splice(0), ["-A", "hot:translate"]);
  m.poll(); // L2 held: no repeat
  assert.deepEqual(log, []);
  m.setOptions({ layout: "xbox", hotkeys: { replay: "R3" } });
  current = [pad([11])];
  m.poll();
  assert.deepEqual(log.splice(0), ["-UP", "hot:replay"]);
  current = [];
  m.poll();
  assert.deepEqual(log.splice(0), ["status:none"]);
});

test("pickPad prefers a standard-mapped, connected pad", () => {
  const odd = { id: "odd", mapping: "", connected: true, buttons: [], axes: [] };
  const std = pad();
  const gone = { ...pad(), connected: false };
  assert.equal(G.pickPad([odd, gone, std]), std);
  assert.equal(G.pickPad([odd]), odd);
  assert.equal(G.pickPad([null, gone]), null);
  assert.equal(G.prettyName("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)"), "Xbox Wireless Controller");
});

test("GameBoyAdvanceKeypad merges keyboard, touch, and gamepad inputs without clobbering", () => {
  const Keypad = require("../public/js/keypad.js");
  const kp = new Keypad();
  const isDown = (bit) => (kp.currentDown & (1 << bit)) === 0;

  assert.equal(kp.currentDown, 0x03FF);
  // Hold A on touch, then press and release A on gamepad -> A must remain held
  kp.setSourceBit("touch", kp.A, true);
  assert.equal(isDown(kp.A), true);
  kp.setSourceBit("gamepad", kp.A, true);
  kp.setSourceBit("gamepad", kp.A, false);
  assert.equal(isDown(kp.A), true);

  // Release touch A -> now A is released
  kp.setSourceBit("touch", kp.A, false);
  assert.equal(isDown(kp.A), false);

  // Hold A on gamepad, press and release Z (A) on keyboard -> A remains held
  kp.setSourceBit("gamepad", kp.A, true);
  kp.keyboardHandler({ type: "keydown", keyCode: kp.KEYCODE_A, preventDefault() {} });
  kp.keyboardHandler({ type: "keyup", keyCode: kp.KEYCODE_A, preventDefault() {} });
  assert.equal(isDown(kp.A), true);

  // Clearing keyboard source does not release gamepad A
  kp.keyboardHandler({ type: "keydown", keyCode: kp.KEYCODE_B, preventDefault() {} });
  assert.equal(isDown(kp.B), true);
  kp.clearSource("keyboard");
  assert.equal(isDown(kp.B), false);
  assert.equal(isDown(kp.A), true);

  kp.clearSource("gamepad");
  assert.equal(kp.currentDown, 0x03FF);
});

test("L2/R2 axis trigger fallback supports 0..1 and resting-at--1 ranges without false triggers and debounces edges", () => {
  const mkAndroidPad = (axes, buttons = Array.from({ length: 6 }, () => ({ pressed: false, value: 0 }))) => ({
    id: "Android Gamepad",
    mapping: "",
    connected: true,
    buttons,
    axes,
  });

  // 1) 0..1 axis range (rest = 0): no trigger at rest, triggers above 0.5
  assert.deepEqual(G.readHotkeys(mkAndroidPad([0, 0, 0, 0, 0, 0])), { translate: false, replay: false });
  assert.deepEqual(G.readHotkeys(mkAndroidPad([0, 0, 0, 0, 0.75, 0.2])), { translate: true, replay: false });
  assert.deepEqual(G.readHotkeys(mkAndroidPad([0, 0, 0, 0, 0.1, 0.85])), { translate: false, replay: true });

  // 2) -1..1 axis range (rest = -1): no false triggers at rest, fires once per press, re-arms on release
  let current = [mkAndroidPad([0, 0, 0, 0, -1, -1])];
  const fired = [];
  const mgr = new G.GamepadManager({ getPads: () => current, onHotkey: (a) => fired.push(a) });
  mgr.poll(); // rest at -1 -> must NOT fire
  assert.deepEqual(fired, []);
  current = [mkAndroidPad([0, 0, 0, 0, 0.2, -1])]; // L2 pushed past halfway -> normalized (0.2+1)/2 = 0.6 > 0.5 -> fires once
  mgr.poll();
  assert.deepEqual(fired, ["translate"]);
  current = [mkAndroidPad([0, 0, 0, 0, 0.95, -1])]; // still held -> debounced, no duplicate fire
  mgr.poll();
  assert.deepEqual(fired, ["translate"]);
  current = [mkAndroidPad([0, 0, 0, 0, -1, 0.3])]; // L2 released, R2 pressed -> fires replay once
  mgr.poll();
  assert.deepEqual(fired, ["translate", "replay"]);
  current = [mkAndroidPad([0, 0, 0, 0, 0.2, 0.3])]; // L2 pressed again, R2 still held -> fires translate only
  mgr.poll();
  assert.deepEqual(fired, ["translate", "replay", "translate"]);

  // 3) Standard-mapped pad with buttons[6]/buttons[7] does NOT falsely trigger from axes[4]/axes[5]
  const stdPad = pad([], [0, 0, 0, 0, 1, 1]);
  assert.deepEqual(G.readHotkeys(stdPad), { translate: false, replay: false });
});

test("centered stick drift after a transient negative push never falsely triggers L2/R2 fallback (Low #1)", () => {
  const mkStickPad = (ax4) => ({
    id: "Android Non-Standard Stick",
    mapping: "",
    connected: true,
    buttons: Array.from({ length: 6 }, () => ({ pressed: false, value: 0 })),
    axes: [0, 0, 0, 0, ax4, 0],
  });
  let current = [];
  const fired = [];
  const mgr = new G.GamepadManager({ getPads: () => current, onHotkey: (a) => fired.push(a) });
  for (const v of [0, -0.9, 0, 0.03, -0.02, 0.04]) {
    current = [mkStickPad(v)];
    mgr.poll();
  }
  assert.deepEqual(fired, []);

  // Even a bipolar trigger resting at -1 requires a clean deadzone margin above 0 (drift ±0.05 must not fire)
  const fired2 = [];
  let cur2 = [mkStickPad(-1)];
  const mgr2 = new G.GamepadManager({ getPads: () => cur2, onHotkey: (a) => fired2.push(a) });
  mgr2.poll();
  for (const v of [-0.05, 0, 0.03, 0.05]) {
    cur2 = [mkStickPad(v)];
    mgr2.poll();
  }
  assert.deepEqual(fired2, []);
  cur2 = [mkStickPad(0.25)];
  mgr2.poll();
  assert.deepEqual(fired2, ["translate"]);
});

test("study reveal and menu use spare buttons, never a GBA button or an existing shortcut", () => {
  for (const [translate, replay, reveal, menu] of [["L2", "R2", "R3", "L3"], ["R3", "R2", "L3", "X"], ["R3", "L3", "X", "Y"], ["X", "L3", "R3", "Y"]]) {
    const keys = G.studyHotkeys(translate, replay);
    assert.deepEqual([keys.reveal, keys.menu], [reveal, menu]);
    if (!(reveal in G.STD)) continue;
    const p = pad([G.STD[reveal]]);
    assert.equal(G.readKeys(p).size, 0);
    assert.deepEqual(G.readHotkeys(p, keys), { translate: false, replay: false, reveal: true, menu: false });
  }
});
