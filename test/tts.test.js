const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { startApp, postJSON, fakeFetch } = require("./helpers");
const { pcmToWav, parsePcmMime, toPlayableAudio } = require("../lib/wav");
const { TtsCache, ttsCacheKey, isValidCachedAudio } = require("../lib/tts-cache");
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

test("persistent disk TTS cache survives server restarts, evicts oldest, and recovers from corrupt/unwritable disk", async () => {
  const KEY = "AIzaFAKE_tts_disk_00000000000000000";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oel-tts-cache-"));
  const cacheDir = path.join(tmpDir, "tts");
  try {
    // 1) Server #1 synthesizes & writes audio to disk
    const f1 = fakeFetch(() => ttsWavReply());
    const s1 = await startApp({ env: { GEMINI_API_KEY: KEY, TTS_CACHE_DIR: cacheDir }, fetchImpl: f1 });
    try {
      const r1 = await fetch(s1.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好，世界", language: "Chinese (Simplified)" }) });
      assert.equal(r1.status, 200);
      assert.equal(r1.headers.get("x-tts-cache"), "miss");
      const b1 = Buffer.from(await r1.arrayBuffer());
      assert.ok(b1.equals(WAV_RIFF));
      assert.equal(f1.calls.length, 1);
    } finally { await s1.close(); }

    // 2) Fresh Server #2 with empty RAM loads from disk with zero Gemini calls
    const f2 = fakeFetch(() => ttsWavReply());
    const s2 = await startApp({ env: { GEMINI_API_KEY: KEY, TTS_CACHE_DIR: cacheDir }, fetchImpl: f2 });
    try {
      const r2 = await fetch(s2.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好，世界", language: "Chinese (Simplified)" }) });
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get("x-tts-cache"), "hit");
      const b2 = Buffer.from(await r2.arrayBuffer());
      assert.ok(b2.equals(WAV_RIFF));
      assert.equal(f2.calls.length, 0);
    } finally { await s2.close(); }

    // 3) Corrupt disk file is discarded and falls back cleanly to synthesis
    const key = ttsCacheKey({ text: "你好，世界", voice: "Kore", language: "Chinese (Simplified)", model: "gemini-3.8-flash-lite-tts", style: "" });
    fs.writeFileSync(path.join(cacheDir, key + ".wav"), Buffer.from("CORRUPT_DATA"));
    const f3 = fakeFetch(() => ttsWavReply());
    const s3 = await startApp({ env: { GEMINI_API_KEY: KEY, TTS_CACHE_DIR: cacheDir }, fetchImpl: f3 });
    try {
      const r3 = await fetch(s3.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好，世界", language: "Chinese (Simplified)" }) });
      assert.equal(r3.status, 200);
      assert.equal(r3.headers.get("x-tts-cache"), "miss");
      const b3 = Buffer.from(await r3.arrayBuffer());
      assert.ok(b3.equals(WAV_RIFF));
      assert.equal(f3.calls.length, 1);
    } finally { await s3.close(); }

    // 4) Unwritable disk cache path (pointing at an existing file) falls back gracefully without failing the request
    const blockingFile = path.join(tmpDir, "not-a-dir");
    fs.writeFileSync(blockingFile, "x");
    const f4 = fakeFetch(() => ttsWavReply());
    const s4 = await startApp({ env: { GEMINI_API_KEY: KEY, TTS_CACHE_DIR: blockingFile }, fetchImpl: f4 });
    try {
      const r4 = await fetch(s4.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "Fallback test" }) });
      assert.equal(r4.status, 200);
      assert.ok(Buffer.from(await r4.arrayBuffer()).equals(WAV_RIFF));
    } finally { await s4.close(); }

    // 5) Eviction enforces maxEntries and maxBytes caps on disk
    const evictDir = path.join(tmpDir, "evict");
    const cache = new TtsCache({ dir: evictDir, maxEntries: 2, maxBytes: WAV_RIFF.length * 2 + 100 });
    const k1 = ttsCacheKey({ text: "one", voice: "Kore", model: "m" });
    const k2 = ttsCacheKey({ text: "two", voice: "Kore", model: "m" });
    const k3 = ttsCacheKey({ text: "three", voice: "Kore", model: "m" });
    cache.set(k1, { body: WAV_RIFF, type: "audio/wav" });
    fs.utimesSync(path.join(evictDir, k1 + ".wav"), new Date(1000), new Date(1000));
    cache.set(k2, { body: WAV_RIFF, type: "audio/wav" });
    fs.utimesSync(path.join(evictDir, k2 + ".wav"), new Date(2000), new Date(2000));
    cache.set(k3, { body: WAV_RIFF, type: "audio/wav" });
    const files = fs.readdirSync(evictDir).filter((n) => n.endsWith(".wav"));
    assert.equal(files.length, 2);
    assert.equal(files.includes(k1 + ".wav"), false); // oldest evicted
    assert.equal(files.includes(k2 + ".wav"), true);
    assert.equal(files.includes(k3 + ".wav"), true);

    // 6) Nit #2: independent maxBytes eviction (high maxEntries, tight maxBytes allowing only 2 WAV files)
    const byteDir = path.join(tmpDir, "evict-bytes");
    const byteCache = new TtsCache({ dir: byteDir, maxEntries: 10, maxBytes: WAV_RIFF.length * 2 + 10 });
    byteCache.set(k1, { body: WAV_RIFF, type: "audio/wav" });
    fs.utimesSync(path.join(byteDir, k1 + ".wav"), new Date(1000), new Date(1000));
    byteCache.set(k2, { body: WAV_RIFF, type: "audio/wav" });
    fs.utimesSync(path.join(byteDir, k2 + ".wav"), new Date(2000), new Date(2000));
    byteCache.set(k3, { body: WAV_RIFF, type: "audio/wav" });
    const byteFiles = fs.readdirSync(byteDir).filter((n) => n.endsWith(".wav"));
    assert.equal(byteFiles.length, 2);
    assert.equal(byteFiles.includes(k1 + ".wav"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("TTS cache nits: MP3 header validation and case-insensitive language key normalization", async () => {
  // Nit #1: MP3 requires ID3 header or MPEG frame sync
  assert.equal(isValidCachedAudio(Buffer.from([0x49, 0x44, 0x33, 0x03]), "audio/mpeg"), true); // ID3
  assert.equal(isValidCachedAudio(Buffer.from([0xff, 0xfb, 0x90, 0x00]), "audio/mpeg"), true); // MPEG sync
  assert.equal(isValidCachedAudio(Buffer.from("XYZ123"), "audio/mpeg"), false); // random bytes rejected

  // Nit #3: language normalized case-insensitively in ttsCacheKey and /api/tts
  assert.equal(
    ttsCacheKey({ text: "你好", voice: "Kore", language: "Chinese (Simplified)", model: "m" }),
    ttsCacheKey({ text: "你好", voice: "Kore", language: "  chinese (simplified)  ", model: "m" }),
  );
  const f = fakeFetch(() => ttsWavReply());
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: "AIzaFAKE_lang_norm_0000000000000000" }, fetchImpl: f });
  try {
    const r1 = await fetch(base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好", language: "Chinese (Simplified)" }) });
    assert.equal(r1.headers.get("x-tts-cache"), "miss");
    await r1.arrayBuffer();
    const r2 = await fetch(base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "你好", language: "  CHINESE (SIMPLIFIED) " }) });
    assert.equal(r2.headers.get("x-tts-cache"), "hit");
    await r2.arrayBuffer();
    assert.equal(f.calls.length, 1);
  } finally { await close(); }
});

test("POST /api/tts with cacheOnly: true returns cached audio without calling Gemini and 204 on miss (Low #4)", async () => {
  const KEY = "AIzaFAKE_cache_only_000000000000000";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oel-tts-cacheonly-"));
  const cacheDir = path.join(tmpDir, "tts");
  try {
    // 1) With GEMINI_API_KEY set: cacheOnly miss returns 204 No Content (X-TTS-Cache: miss) with ZERO Gemini calls
    const f1 = fakeFetch(() => ttsWavReply());
    const s1 = await startApp({ env: { GEMINI_API_KEY: KEY, TTS_CACHE_DIR: cacheDir }, fetchImpl: f1 });
    try {
      const miss = await fetch(s1.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "uncached line", cacheOnly: true }) });
      assert.equal(miss.status, 204);
      assert.equal(miss.headers.get("x-tts-cache"), "miss");
      assert.equal((await miss.arrayBuffer()).byteLength, 0);
      assert.equal(f1.calls.length, 0);

      // Synthesize once normally -> populates cache
      const synth = await fetch(s1.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "cached line" }) });
      assert.equal(synth.status, 200);
      await synth.arrayBuffer();
      assert.equal(f1.calls.length, 1);

      // cacheOnly hit returns 200 audio/wav with zero additional Gemini calls
      const hit = await fetch(s1.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "cached line", cacheOnly: true }) });
      assert.equal(hit.status, 200);
      assert.equal(hit.headers.get("x-tts-cache"), "hit");
      assert.ok(Buffer.from(await hit.arrayBuffer()).equals(WAV_RIFF));
      assert.equal(f1.calls.length, 1);
    } finally { await s1.close(); }

    // 2) Fresh server WITHOUT GEMINI_API_KEY still serves cached disk audio for cacheOnly: true and 204s on miss
    const f2 = fakeFetch(() => ttsWavReply());
    const s2 = await startApp({ env: { TTS_CACHE_DIR: cacheDir }, fetchImpl: f2 });
    try {
      const hitNoKey = await fetch(s2.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "cached line", cacheOnly: true }) });
      assert.equal(hitNoKey.status, 200);
      assert.equal(hitNoKey.headers.get("x-tts-cache"), "hit");
      assert.ok(Buffer.from(await hitNoKey.arrayBuffer()).equals(WAV_RIFF));

      const missNoKey = await fetch(s2.base + "/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "not on disk", cacheOnly: true }) });
      assert.equal(missNoKey.status, 204);
      assert.equal(missNoKey.headers.get("x-tts-cache"), "miss");
      assert.equal(f2.calls.length, 0);
    } finally { await s2.close(); }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("POST /api/tts maps Gemini HTTP 402 to gemini_billing with AI Studio billing link and no key leak", async () => {
  const SECRET = "AIzaFAKE_tts402_000000000000000000000";
  const f = fakeFetch(() => ({ status: 402, json: { error: { message: "Prepayment credits depleted: " + SECRET } } }));
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: SECRET }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/tts", { text: "こんにちは" });
    assert.equal(r.status, 402);
    assert.equal(r.json.code, "gemini_billing");
    assert.equal(r.json.billingUrl, "https://aistudio.google.com/projects");
    assert.match(r.json.error, /credit is used up/i);
    assert.equal(JSON.stringify(r.json).includes(SECRET), false);
  } finally { await close(); }
});
