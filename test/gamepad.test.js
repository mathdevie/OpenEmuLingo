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
