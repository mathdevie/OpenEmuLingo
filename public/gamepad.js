// Gamepad support (W3C Gamepad API, "standard" mapping) for the GBA emulator.
// Works with the AYN Thor's built-in controls, Xbox/PlayStation/8BitDo pads, etc.
// Shared by the browser (window.LingoGamepad) and the node tests (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoGamepad = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // W3C standard mapping indices (positional: SOUTH is the bottom face button, whatever its label says)
  const STD = { SOUTH: 0, EAST: 1, WEST: 2, NORTH: 3, L1: 4, R1: 5, L2: 6, R2: 7, SELECT: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, HOME: 16 };

  // Nintendo (AYN Thor default): A is the right face button, B the bottom one — like a real GBA.
  // Xbox: A is the bottom face button, B the right one.
  const LAYOUTS = {
    nintendo: { A: STD.EAST, B: STD.SOUTH, X: STD.NORTH, Y: STD.WEST },
    xbox: { A: STD.SOUTH, B: STD.EAST, X: STD.WEST, Y: STD.NORTH },
  };

  // Buttons that can be bound to app actions (none of them is used by the GBA itself).
  const HOTKEYS = ["none", "L2", "R2", "L3", "R3", "X", "Y", "HOME"];
  const DEFAULT_HOTKEYS = { translate: "L2", replay: "R2" };
  // The first free button of each list. Never a game key or a shortcut the player chose.
  // reveal: the next step of a line, then its words. menu: the menu.
  function studyHotkeys(translate, replay) {
    const free = (list, ...used) => list.find((key) => !used.includes(key));
    const reveal = free(["R3", "L3", "X"], translate, replay);
    return { translate, replay, reveal, menu: free(["L3", "X", "Y", "HOME"], translate, replay, reveal) };
  }

  // Non-standard Android controllers often map analog L2/R2 triggers to axes 4 and 5.
  const DEFAULT_TRIGGER_AXES = { L2: 4, R2: 5 };

  function hotkeyIndex(name, layout) {
    if (name === "X" || name === "Y") return (LAYOUTS[layout] || LAYOUTS.nintendo)[name];
    return name in STD ? STD[name] : -1;
  }

  const isDown = (b, threshold = 0.5) => !!b && (b.pressed === true || (typeof b === "number" ? b : b.value || 0) > threshold);

  // Checks an analog trigger axis in either 0..1 (rest 0) or -1..1 (rest -1) range without false triggers at rest.
  // An axis is only classified as bipolar (-1..1) if it is observed resting <= -0.9 without first resting near 0.
  const BIPOLAR_PRESS_MIN = 0.15; // deadzone margin above raw 0 so centered stick drift (±0.05) never fires
  function axisTriggerDown(pad, axisIndex, { threshold = 0.5, axisMeta = null } = {}) {
    if (!pad || !pad.axes || axisIndex < 0 || axisIndex >= pad.axes.length) return false;
    const val = Number(pad.axes[axisIndex]);
    if (!Number.isFinite(val)) return false;
    let isBipolar = false;
    if (axisMeta) {
      let meta = axisMeta.get(axisIndex);
      if (!meta) {
        meta = { initialized: false, seenRestZero: false, negRestStreak: 0, bipolar: false };
        axisMeta.set(axisIndex, meta);
      }
      if (!meta.initialized) {
        meta.initialized = true;
        if (val <= -0.9) {
          meta.bipolar = true;
          meta.negRestStreak = 1;
        } else if (Math.abs(val) <= 0.25) {
          meta.seenRestZero = true;
        }
      } else if (!meta.bipolar) {
        if (Math.abs(val) <= 0.25) {
          meta.seenRestZero = true;
          meta.negRestStreak = 0;
        } else if (!meta.seenRestZero && val <= -0.9) {
          meta.negRestStreak += 1;
          if (meta.negRestStreak >= 3) meta.bipolar = true;
        } else {
          meta.negRestStreak = 0;
        }
      }
      isBipolar = meta.bipolar;
    }
    if (isBipolar) {
      const normalized = (val + 1) / 2;
      return val > BIPOLAR_PRESS_MIN && normalized > threshold;
    }
    return val > threshold;
  }

  // Returns the GBA keys held on this pad: Set of "A","B","L","R","START","SELECT","UP","DOWN","LEFT","RIGHT".
  function readKeys(pad, { layout = "nintendo", deadzone = 0.5 } = {}) {
    const keys = new Set();
    if (!pad || !pad.buttons) return keys;
    const L = LAYOUTS[layout] || LAYOUTS.nintendo;
    const b = (i) => isDown(pad.buttons[i]);
    if (b(L.A)) keys.add("A");
    if (b(L.B)) keys.add("B");
    if (b(STD.L1)) keys.add("L");
    if (b(STD.R1)) keys.add("R");
    if (b(STD.START)) keys.add("START");
    if (b(STD.SELECT)) keys.add("SELECT");
    if (b(STD.UP)) keys.add("UP");
    if (b(STD.DOWN)) keys.add("DOWN");
    if (b(STD.LEFT)) keys.add("LEFT");
    if (b(STD.RIGHT)) keys.add("RIGHT");
    const ax = pad.axes || [];
    // left analog stick -> D-pad (diagonals allowed)
    const x = Number(ax[0]) || 0, y = Number(ax[1]) || 0;
    if (x < -deadzone) keys.add("LEFT");
    if (x > deadzone) keys.add("RIGHT");
    if (y < -deadzone) keys.add("UP");
    if (y > deadzone) keys.add("DOWN");
    // non-standard Android mappings often expose the D-pad as a hat on axes 6/7
    if (pad.mapping !== "standard" && ax.length >= 8) {
      if (ax[6] < -deadzone) keys.add("LEFT");
      if (ax[6] > deadzone) keys.add("RIGHT");
      if (ax[7] < -deadzone) keys.add("UP");
      if (ax[7] > deadzone) keys.add("DOWN");
    }
    return keys;
  }

  // { translate: true/false, replay: true/false } for the configured hotkeys.
  // Supports standard buttons[6]/buttons[7] (digital or analog > 0.5) and axis fallback on non-standard pads.
  function readHotkeys(pad, hotkeys = DEFAULT_HOTKEYS, layout = "nintendo", { threshold = 0.5, triggerAxes = DEFAULT_TRIGGER_AXES, axisMeta = null } = {}) {
    const out = {};
    const axes = triggerAxes || DEFAULT_TRIGGER_AXES;
    for (const action of Object.keys(hotkeys)) {
      const name = hotkeys[action];
      const i = hotkeyIndex(name, layout);
      const hasBtn = i >= 0 && !!pad && !!pad.buttons && pad.buttons[i] !== undefined;
      let active = hasBtn && isDown(pad.buttons[i], threshold);
      if (!active && pad && (name === "L2" || name === "R2") && (pad.mapping !== "standard" || !hasBtn)) {
        const axIdx = typeof axes[name] === "number" ? axes[name] : -1;
        active = axisTriggerDown(pad, axIdx, { threshold, axisMeta });
      }
      out[action] = active;
    }
    return out;
  }

  // Picks the pad to use: the first connected one, preferring the standard mapping.
  function pickPad(list) {
    const pads = Array.from(list || []).filter((p) => p && p.connected !== false);
    return pads.find((p) => p.mapping === "standard") || pads[0] || null;
  }

  function prettyName(id) {
    const s = String(id || "").replace(/\s*\((?:STANDARD GAMEPAD\s*)?Vendor:.*\)\s*$/i, "").replace(/\s{2,}/g, " ").trim();
    return s || "Gamepad";
  }

  // Polls navigator.getGamepads() every animation frame and reports changes.
  //   onKey(name, down)      a GBA key changed
  //   onHotkey(action)       a hotkey was pressed (edge-triggered)
  //   onStatus({connected, id, name, mapping})
  class GamepadManager {
    constructor({ getPads, onKey = () => {}, onHotkey = () => {}, onStatus = () => {}, layout = "nintendo", hotkeys = DEFAULT_HOTKEYS } = {}) {
      this.getPads = getPads || (() => {
        try {
          return typeof navigator !== "undefined" && typeof navigator.getGamepads === "function" ? (navigator.getGamepads() || []) : [];
        } catch { return []; }
      });
      this.onKey = onKey;
      this.onHotkey = onHotkey;
      this.onStatus = onStatus;
      this.layout = layout;
      this.hotkeys = { ...hotkeys };
      this.held = new Set();
      this.hot = {};
      this.axisMeta = new Map();
      this.status = { connected: false, id: "", name: "", mapping: "" };
      this.running = false;
    }
    setOptions({ layout, hotkeys } = {}) {
      if (layout) this.layout = layout;
      if (hotkeys) this.hotkeys = { ...this.hotkeys, ...hotkeys };
    }
    poll() {
      let pad = null;
      try { pad = pickPad(this.getPads()); } catch {}
      const st = pad ? { connected: true, id: pad.id || "", name: prettyName(pad.id), mapping: pad.mapping || "" } : { connected: false, id: "", name: "", mapping: "" };
      if (st.connected !== this.status.connected || st.id !== this.status.id) {
        this.status = st;
        this.axisMeta.clear();
        this.onStatus(st);
      }
      const keys = readKeys(pad, { layout: this.layout });
      for (const k of this.held) if (!keys.has(k)) this.onKey(k, false);
      for (const k of keys) if (!this.held.has(k)) this.onKey(k, true);
      this.held = keys;
      const hot = readHotkeys(pad, this.hotkeys, this.layout, { axisMeta: this.axisMeta });
      for (const a of Object.keys(hot)) if (hot[a] && !this.hot[a]) this.onHotkey(a);
      this.hot = hot;
    }
    releaseAll() {
      for (const k of this.held) this.onKey(k, false);
      this.held = new Set();
    }
    start() {
      if (this.running || typeof window === "undefined") return;
      this.running = true;
      const loop = () => {
        if (!this.running) return;
        this.poll();
        this.raf = requestAnimationFrame(loop);
      };
      const wake = () => this.poll();
      window.addEventListener("gamepadconnected", wake);
      window.addEventListener("gamepaddisconnected", wake);
      loop();
    }
    stop() {
      this.running = false;
      if (this.raf) cancelAnimationFrame(this.raf);
      this.releaseAll();
    }
  }

  return { studyHotkeys, STD, LAYOUTS, HOTKEYS, DEFAULT_HOTKEYS, DEFAULT_TRIGGER_AXES, hotkeyIndex, axisTriggerDown, readKeys, readHotkeys, pickPad, prettyName, GamepadManager };
});
