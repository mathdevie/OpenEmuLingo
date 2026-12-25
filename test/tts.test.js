const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startApp, postJSON, fakeFetch } = require("./helpers");
const { pcmToWav, parsePcmMime, toPlayableAudio } = require("../lib/wav");
const gemini = require("../lib/gemini");

test("parsePcmMime reads rate/channels from Gemini's mime type and rejects zero", () => {
  assert.deepEqual(parsePcmMime("audio/L16;codec=pcm;rate=24000"), { sampleRate: 24000, channels: 1, bitsPerSample: 16 });
  assert.deepEqual(parsePcmMime("audio/L16;rate=16000;channels=2"), { sampleRate: 16000, channels: 2, bitsPerSample: 16 });
  assert.deepEqual(parsePcmMime("audio/L16;rate=0;channels=0"), { sampleRate: 24000, channels: 1, bitsPerSample: 16 });
  assert.equal(parsePcmMime("").sampleRate, 24000);
  const wav = pcmToWav(Buffer.alloc(4), { sampleRate: 0, channels: 0, bitsPerSample: 0 });
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
});

test("pcmToWav writes a valid 44-byte RIFF/WAVE header", () => {
  const pcm = Buffer.alloc(4800, 1); // 0.1 s of 24 kHz mono 16-bit
  const wav = pcmToWav(pcm, { sampleRate: 24000 });
  assert.equal(wav.length, 44 + pcm.length);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), 36 + pcm.length);
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.toString("ascii", 12, 16), "fmt ");
  assert.equal(wav.readUInt16LE(20), 1); // PCM
  assert.equal(wav.readUInt16LE(22), 1); // mono
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(28), 48000); // byte rate
  assert.equal(wav.readUInt16LE(32), 2); // block align
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString("ascii", 36, 40), "data");
  assert.equal(wav.readUInt32LE(40), pcm.length);
  assert.ok(wav.subarray(44).equals(pcm));
});

test("toPlayableAudio passes RIFF WAV intact without double-wrapping and wraps raw PCM", () => {
  const riff = pcmToWav(Buffer.alloc(10, 3));
  const outWav = toPlayableAudio(riff, "audio/wav");
  assert.equal(outWav.type, "audio/wav");
  assert.equal(outWav.body.length, riff.length);
  assert.ok(outWav.body.equals(riff));
  // RIFF-prefixed payload passes through intact even without mimeType
  const outNoMime = toPlayableAudio(riff, "");
  assert.equal(outNoMime.type, "audio/wav");
  assert.equal(outNoMime.body.length, riff.length);
  assert.ok(outNoMime.body.equals(riff));
  // Non-WAVE RIFF container (e.g. RIFF....WEBP) must NOT pass through as audio/wav
  const webp = Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 1234", "latin1");
  const wrappedWebp = toPlayableAudio(webp, "audio/wav");
  assert.equal(wrappedWebp.type, "audio/wav");
  assert.equal(wrappedWebp.body.length, 44 + webp.length);
  assert.equal(wrappedWebp.body.subarray(8, 12).toString("ascii"), "WAVE");
  // Non-RIFF audio/wav or audio/pcm or audio/L16 gets a 44-byte WAV header
  assert.equal(toPlayableAudio(Buffer.alloc(10), "audio/L16;rate=24000").body.length, 54);
  assert.equal(toPlayableAudio(Buffer.alloc(10), "audio/pcm;rate=24000").body.length, 54);
  assert.equal(toPlayableAudio(Buffer.alloc(10), "audio/wav").body.length, 54);
  assert.equal(toPlayableAudio(Buffer.from("ID3"), "audio/mpeg").type, "audio/mpeg");
});

test("buildGenerateRequest omits deprecated temperature / top_p / top_k sampling params", () => {
  const req = gemini.buildGenerateRequest("Translate this", "QUJD", { json: true });
  assert.deepEqual(req.generationConfig, { responseMimeType: "application/json" });
  assert.equal("temperature" in req.generationConfig, false);
  assert.equal("top_p" in req.generationConfig, false);
  assert.equal("top_k" in req.generationConfig, false);
  const plain = gemini.buildGenerateRequest("Hello", null, { json: false });
  assert.equal(plain.generationConfig, undefined);
});

test("buildTtsRequest sends verbatim text with AUDIO modality and chosen voice", () => {
  const req = gemini.buildTtsRequest("你好，世界", "Puck");
  assert.deepEqual(req.generationConfig.responseModalities, ["AUDIO"]);
  assert.equal(req.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Puck");
  assert.equal(req.contents[0].parts[0].text, "你好，世界");
});

const PCM = Buffer.alloc(2400, 7);
const WAV_RIFF = pcmToWav(PCM, { sampleRate: 24000 });
const ttsPcmReply = () => ({ json: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: PCM.toString("base64") } }] } }] } });
const ttsWavReply = () => ({ json: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: WAV_RIFF.toString("base64") } }] } }] } });

test("POST /api/tts returns audio/wav from Gemini (raw PCM wrapped) and caches it in memory", async () => {
  const KEY = "AIzaFAKE_tts_0000000000000000000000";
  const f = fakeFetch(({ url, init, body }) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent");
    assert.equal(init.headers["x-goog-api-key"], KEY);
    assert.deepEqual(body.generationConfig.responseModalities, ["AUDIO"]);
    assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Kore");
    return ttsPcmReply();
  });
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: KEY }, fetchImpl: f });
  try {
    let r = await fetch(base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好，世界 ▼" }) });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "audio/wav");
    assert.equal(r.headers.get("x-tts-cache"), "miss");
    const wav = Buffer.from(await r.arrayBuffer());
    assert.equal(wav.toString("ascii", 0, 4), "RIFF");
    assert.equal(wav.readUInt32LE(24), 24000);
    assert.equal(wav.length, 44 + PCM.length);
    assert.equal(f.calls[0].body.contents[0].parts[0].text, "你好，世界"); // icons stripped before speaking

    r = await fetch(base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好，世界" }) });
    assert.equal(r.headers.get("x-tts-cache"), "hit");
    await r.arrayBuffer();
    assert.equal(f.calls.length, 1);

    // a different voice is a different cache entry; unknown voices fall back to the configured one
    r = await fetch(base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好，世界", voice: "Puck" }) });
    await r.arrayBuffer();
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[1].body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Puck");
  } finally { await close(); }
});

test("POST /api/tts passes Gemini 3.8 RIFF audio/wav through without double-wrapping", async () => {
  const KEY = "AIzaFAKE_tts_wav_000000000000000000";
  const f = fakeFetch(({ url, body }) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent");
    assert.equal(body.contents[0].parts[0].text, "Welcome aboard!");
    return ttsWavReply();
  });
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: KEY, GEMINI_TTS_MODEL: "gemini-3.8-flash-tts" }, fetchImpl: f });
  try {
    const r = await fetch(base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Welcome aboard!" }) });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "audio/wav");
    const body = Buffer.from(await r.arrayBuffer());
    assert.equal(body.length, WAV_RIFF.length); // not 44 + WAV_RIFF.length (no double RIFF header)
    assert.ok(body.equals(WAV_RIFF));
    assert.equal(body.subarray(44, 48).toString("ascii") === "RIFF", false);
  } finally { await close(); }
});

test("POST /api/tts without a key -> 503 tts_unavailable (browser Web Speech fallback)", async () => {
  const f = fakeFetch(() => ttsPcmReply());
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/tts", { text: "hello" });
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "tts_unavailable");
    assert.equal(f.calls.length, 0);
    assert.equal((await postJSON(base, "/api/tts", { text: "▼♥" })).status, 400);
  } finally { await close(); }
});

test("POST /api/tts surfaces Gemini failures as JSON errors", async () => {
  const f = fakeFetch(() => ({ json: { candidates: [{ content: { parts: [{ text: "no audio here" }] } }] } }));
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: "AIzaFAKE_tts2_000000000000000000000" }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/tts", { text: "hello" });
    assert.equal(r.status, 502);
    assert.equal(r.json.code, "tts_empty");
  } finally { await close(); }
});
