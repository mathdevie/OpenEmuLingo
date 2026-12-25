// Client-side helper regression tests (lingo-common.js toneReading + speaker config refresh).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Chinese = require("../public/chinese.js");

function loadLingo(extraGlobals = {}) {
  const mkNode = (tag) => ({
    tagName: tag, className: "", textContent: "", children: [],
    append(...nodes) { this.children.push(...nodes); },
  });
  const sandbox = {
    location: { search: "", hostname: "localhost", origin: "http://localhost:3000" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { createElement: mkNode, createTextNode: (t) => ({ nodeType: 3, textContent: t }) },
    LingoChinese: Chinese,
    URL,
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/lingo-common.js"), "utf8"), sandbox);
  return sandbox.Lingo;
}

test("Lingo.toneReading colors unspaced marked pinyin syllables", () => {
  const Lingo = loadLingo();
  const node = Lingo.toneReading("kāishǐ", "kai1 shi3", true, false);
  const spans = node.children.filter((c) => c.tagName === "span");
  assert.equal(spans.length, 2);
  assert.deepEqual(spans.map((s) => [s.className, s.textContent]), [["t1", "kāi"], ["t3", "shǐ"]]);
});

test("Lingo.createSpeaker reads updated voice and serverHasTts dynamically", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, blob: async () => new Blob([Buffer.alloc(4)]) };
  };
  const fakeUrl = { createObjectURL: () => "blob:fake", revokeObjectURL() {} };
  const fakeAudio = class { constructor(u) { this.u = u; } pause() {} async play() {} };
  let serverTts = false;
  let voice = "Kore";
  let spokeBrowser = 0;
  const Lingo = loadLingo({
    fetch: fakeFetch,
    URL: fakeUrl,
    Audio: fakeAudio,
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    speechSynthesis: { cancel() {}, speak() { spokeBrowser++; } },
  });
  const speaker = Lingo.createSpeaker({
    getEngine: () => "auto",
    getVoice: () => voice,
    serverHasTts: () => serverTts,
  });

  // Before Gemini key is configured -> browser fallback
  assert.equal(await speaker.say("你好", "Chinese (Simplified)"), "browser");
  assert.equal(spokeBrowser, 1);
  assert.equal(calls.length, 0);

  // After main tab updates config (key added + voice changed to Puck) -> Gemini TTS with Puck
  serverTts = true;
  voice = "Puck";
  assert.equal(await speaker.say("你好", "Chinese (Simplified)"), "gemini");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.voice, "Puck");
});
