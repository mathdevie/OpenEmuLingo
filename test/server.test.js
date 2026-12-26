const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const https = require("node:https");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { startApp, postJSON, fakeFetch } = require("./helpers");

test("serves the main page, the /panel route and static assets", async () => {
  const { base, close } = await startApp();
  try {
    let r = await fetch(base + "/");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/html/);
    assert.match(await r.text(), /id="screen"/);

    r = await fetch(base + "/panel");
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /panel\.js/);
    assert.match(html, /id="pairform"/);

    r = await fetch(base + "/panel?code=ABCD");
    assert.equal(r.status, 200);

    for (const f of ["/app.js", "/panel.js", "/gamepad.js", "/chinese.js", "/roi.js", "/pacer.js", "/anki.js", "/lingo-common.js", "/panel.css"]) {
      r = await fetch(base + f);
      assert.equal(r.status, 200, f);
      await r.arrayBuffer();
    }
  } finally { await close(); }
});

test("blocks path traversal and unknown routes", async () => {
  const { base, close } = await startApp();
  try {
    let r = await fetch(base + "/..%2fserver.js");
    assert.equal(r.status, 404);
    await r.text();
    r = await fetch(base + "/%2e%2e/%2e%2e/etc/passwd");
    assert.equal(r.status, 404);
    await r.text();
    r = await fetch(base + "/api/nope");
    assert.equal(r.status, 404);
    await r.text();
  } finally { await close(); }
});

test("GET /api/network-info lists LAN URLs for the second screen", async () => {
  const { base, close } = await startApp();
  try {
    const r = await fetch(base + "/api/network-info");
    const j = await r.json();
    assert.equal(r.status, 200);
    const port = new URL(base).port;
    assert.equal(j.scheme, "http");
    assert.equal(j.https, false);
    assert.deepEqual(j.urls, [`http://192.168.1.50:${port}`]); // internal 127.0.0.1 is skipped
    assert.equal(j.url, `http://192.168.1.50:${port}`);
    assert.equal(j.panelPath, "/panel");
  } finally { await close(); }
});

test("server binds to 0.0.0.0 by default and honours HOST/PORT", async () => {
  const { createApp } = require("../server");
  const app = createApp({ env: {}, log: { error() {} } });
  await app.listen(0);
  try {
    assert.equal(app.server.address().address, "0.0.0.0");
  } finally { await app.close(); }
  const app2 = createApp({ env: { HOST: "127.0.0.1" }, log: { error() {} } });
  await app2.listen(0);
  try {
    assert.equal(app2.server.address().address, "127.0.0.1");
  } finally { await app2.close(); }
});

test("/api/config never returns or echoes the Gemini key", async () => {
  const SECRET = "AIzaTESTKEY_not_real_0123456789abcdef";
  const { base, close } = await startApp({ env: {} });
  try {
    let r = await fetch(base + "/api/config");
    let j = await r.json();
    assert.equal(j.provider, "ollama");
    assert.equal(j.hasGeminiKey, false);
    assert.equal(j.geminiModel, "gemini-3.5-flash-lite");
    assert.deepEqual(j.geminiModels, ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-helium"]);
    assert.equal(j.ttsModel, "gemini-3.8-flash-lite-tts");
    assert.deepEqual(j.ttsModels, ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]);

    const p = await postJSON(base, "/api/config", { provider: "gemini", geminiApiKey: SECRET, geminiModel: "gemini-3.8-flash", ttsModel: "gemini-3.8-flash-tts", ttsVoice: "Puck" });
    assert.equal(p.status, 200);
    assert.equal(p.json.hasGeminiKey, true);
    assert.equal(p.json.keySource, "ui");
    assert.equal(p.json.provider, "gemini");
    assert.equal(p.json.geminiModel, "gemini-3.8-flash");
    assert.equal(p.json.ttsModel, "gemini-3.8-flash-tts");
    assert.equal(p.json.ttsVoice, "Puck");
    assert.ok(!p.text.includes(SECRET));

    r = await fetch(base + "/api/config");
    assert.ok(!(await r.text()).includes(SECRET));

    // custom model ids are allowed, but nothing that could escape the URL path
    assert.equal((await postJSON(base, "/api/config", { geminiModel: "gemini-3.8-flash-preview-01" })).status, 200);
    assert.equal((await postJSON(base, "/api/config", { geminiModel: "../../evil" })).status, 400);
    assert.equal((await postJSON(base, "/api/config", { ttsModel: "../bad" })).status, 400);
    assert.equal((await postJSON(base, "/api/config", { provider: "openai" })).status, 400);
    assert.equal((await postJSON(base, "/api/config", { ttsVoice: "Nope" })).status, 400);

    const cleared = await postJSON(base, "/api/config", { geminiApiKey: "" });
    assert.equal(cleared.json.hasGeminiKey, false);
  } finally { await close(); }
});

test("GEMINI_API_KEY from env counts as configured", async () => {
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: "AIzaENVKEY_fake_123456789012345", PROVIDER: "gemini", GEMINI_MODEL: "gemini-3.6-flash" } });
  try {
    const j = await (await fetch(base + "/api/config")).json();
    assert.equal(j.hasGeminiKey, true);
    assert.equal(j.keySource, "env");
    assert.equal(j.provider, "gemini");
    assert.equal(j.geminiModel, "gemini-3.6-flash");
  } finally { await close(); }
});

test("CORS: localhost and allowed origins only, GET included", async () => {
  const { base, close } = await startApp({ env: { ALLOWED_ORIGINS: "https://me.github.io" } });
  try {
    let r = await fetch(base + "/api/config", { method: "OPTIONS", headers: { Origin: "https://me.github.io" } });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get("access-control-allow-origin"), "https://me.github.io");
    assert.match(r.headers.get("access-control-allow-methods"), /GET/);
    r = await fetch(base + "/api/config", { headers: { Origin: "https://evil.example" } });
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    await r.text();
  } finally { await close(); }
});

test("POST /api/translate with Ollama keeps working (prompt, think:false, normalization)", async () => {
  const f = fakeFetch(({ body }) => {
    assert.equal(body.model, "gemma4:e4b");
    assert.equal(body.think, false);
    assert.ok(body.messages[0].images[0].length > 0);
    return { json: { message: { content: JSON.stringify({ detectedLanguage: "English", confidence: 0.9, regions: [{ kind: "dialogue", original: "Hello ▼", translation: "Hola" }, { kind: "dialogue", original: "Hello ▼", translation: "Hola" }] }) } } };
  });
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/translate", { imageBase64: "data:image/png;base64,AAAA", sourceLanguage: "English", targetLanguage: "Spanish" });
    assert.equal(r.status, 200);
    assert.equal(r.json.original, "Hello");
    assert.equal(r.json.regions.length, 1); // duplicate removed, ▼ stripped
    assert.equal(f.calls[0].url, "http://localhost:11434/api/chat");
  } finally { await close(); }
});

test("Ollama down -> 503 with ollama_down code (help dialog)", async () => {
  const f = async () => { throw new Error("ECONNREFUSED"); };
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/translate", { imageBase64: "AAAA" });
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "ollama_down");
  } finally { await close(); }
});

test("POST /api/translate with Gemini sends the image, API key header, and omits deprecated sampling params", async () => {
  const KEY = "AIzaFAKE_for_tests_000000000000000";
  const f = fakeFetch(({ url, init, body }) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    assert.equal(init.headers["x-goog-api-key"], KEY);
    assert.ok(!url.includes(KEY));
    assert.deepEqual(body.generationConfig, { responseMimeType: "application/json" });
    assert.equal("temperature" in body.generationConfig, false);
    assert.equal("top_p" in body.generationConfig, false);
    assert.equal("top_k" in body.generationConfig, false);
    assert.equal(body.contents[0].parts[1].inline_data.mime_type, "image/png");
    return { json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ detectedLanguage: "Japanese", confidence: 0.8, regions: [{ kind: "dialogue", original: "こんにちは", translation: "Hello" }] }) }] } }] } };
  });
  const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: KEY }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/translate", { imageBase64: "QUJD", targetLanguage: "English" });
    assert.equal(r.status, 200);
    assert.equal(r.json.translation, "Hello");
  } finally { await close(); }
});

test("Gemini selected without a key -> 401 gemini_key_missing (no network call)", async () => {
  const f = fakeFetch(() => ({ json: {} }));
  const { base, close } = await startApp({ env: { PROVIDER: "gemini" }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/translate", { imageBase64: "QUJD" });
    assert.equal(r.status, 401);
    assert.equal(r.json.code, "gemini_key_missing");
    assert.equal(f.calls.length, 0);
  } finally { await close(); }
});

test("Gemini errors are mapped and never leak the key", async () => {
  const KEY = "AIzaLEAKCHECK_00000000000000000000";
  const f = fakeFetch(() => ({ status: 400, json: { error: { message: "API key not valid. Please pass a valid API key. " + KEY } } }));
  const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: KEY }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/translate", { imageBase64: "QUJD" });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "gemini_bad_key");
    assert.ok(!r.text.includes(KEY));
  } finally { await close(); }
});

test("POST /api/ask answers with Gemini when a key is set (even if Ollama translates)", async () => {
  const f = fakeFetch(({ url, body }) => {
    assert.match(url, /gemini-3\.5-flash-lite:generateContent$/);
    assert.equal("temperature" in (body.generationConfig || {}), false);
    const prompt = body.contents[0].parts[0].text;
    assert.match(prompt, /你好/);
    assert.match(prompt, /Why is it/);
    assert.match(prompt, /Answer in English/);
    return { json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ answer: "你好 (nǐ hǎo) is a greeting." }) }] } }] } };
  });
  const { base, close } = await startApp({ env: { GEMINI_API_KEY: "AIzaFAKE_ask_0000000000000000000" }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/ask", { question: "Why is it 你好?", context: { original: "你好", translation: "Hello", sourceLanguage: "Chinese (Simplified)", targetLanguage: "English" } });
    assert.equal(r.status, 200);
    assert.equal(r.json.answer, "你好 (nǐ hǎo) is a greeting.");
    assert.equal(r.json.provider, "gemini");
    assert.equal((await postJSON(base, "/api/ask", { question: "" })).status, 400);
  } finally { await close(); }
});

test("POST /api/ask falls back to Ollama without a Gemini key", async () => {
  const f = fakeFetch(({ url }) => {
    assert.match(url, /11434\/api\/chat$/);
    return { json: { message: { content: '{"answer":"It means hello."}' } } };
  });
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/ask", { question: "What does it mean?", context: { original: "Hola" } });
    assert.equal(r.status, 200);
    assert.equal(r.json.provider, "ollama");
  } finally { await close(); }
});

test("malformed request-target and bad percent-encoding return 400 without crashing the server", async () => {
  const { app, base, close } = await startApp();
  try {
    const port = app.server.address().port;
    const rawResp = await new Promise((resolve, reject) => {
      const sock = net.connect(port, "127.0.0.1", () => {
        sock.write("GET http://[invalid HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
      });
      let data = "";
      sock.on("data", (c) => (data += c));
      sock.on("end", () => resolve(data));
      sock.on("error", reject);
    });
    assert.match(rawResp, /^HTTP\/1\.1 400 /);

    // bad percent-encoding -> 400 (not 502)
    const badPct = await fetch(base + "/%E0%A4%A");
    assert.equal(badPct.status, 400);
    await badPct.text();

    // server stays healthy after malformed requests
    const ok = await fetch(base + "/api/health");
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
  } finally { await close(); }
});

test("non-object JSON bodies return 400 instead of 502", async () => {
  const { base, close } = await startApp();
  try {
    for (const raw of ["null", "[]", "\"hello\"", "42"]) {
      for (const path of ["/api/config", "/api/translate", "/api/word", "/api/ask"]) {
        const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: raw });
        assert.equal(r.status, 400, `${path} with ${raw}`);
        await r.text();
      }
    }
  } finally { await close(); }
});

test("/api/word and /api/ask cache keys include provider and model", async () => {
  const KEY = "AIzaFAKE_cache_0000000000000000000";
  let n = 0;
  const f = fakeFetch(({ url }) => {
    n++;
    if (url.includes("/api/chat")) {
      return { json: { message: { content: JSON.stringify({ answer: "ollama-" + n, word: "hola", meaning: "hello-" + n, examples: [] }) } } };
    }
    return { json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ answer: "gemini-" + n, word: "hola", meaning: "hello-" + n, examples: [] }) }] } }] } };
  });
  const { base, close } = await startApp({ env: {}, fetchImpl: f });
  try {
    // 1) /api/ask on Ollama, then add Gemini key -> must not hit Ollama cache; then change Gemini model -> must not hit flash cache
    const a1 = await postJSON(base, "/api/ask", { question: "Q", context: { original: "Hola" } });
    assert.equal(a1.json.provider, "ollama");
    assert.equal(f.calls.length, 1);

    await postJSON(base, "/api/config", { provider: "gemini", geminiApiKey: KEY, geminiModel: "gemini-3.5-flash-lite" });
    const a2 = await postJSON(base, "/api/ask", { question: "Q", context: { original: "Hola" } });
    assert.equal(a2.json.provider, "gemini");
    assert.equal(f.calls.length, 2);

    await postJSON(base, "/api/config", { geminiModel: "gemini-3.8-flash" });
    const a3 = await postJSON(base, "/api/ask", { question: "Q", context: { original: "Hola" } });
    assert.notEqual(a3.json.answer, a2.json.answer);
    assert.equal(f.calls.length, 3);

    // 2) /api/word on gemini-3.8-flash vs gemini-3.5-flash-lite -> distinct cache entries
    const w1 = await postJSON(base, "/api/word", { word: "hola", sentence: "Hola", sourceLanguage: "Spanish", targetLanguage: "English" });
    assert.equal(f.calls.length, 4);
    await postJSON(base, "/api/config", { geminiModel: "gemini-3.5-flash-lite" });
    const w2 = await postJSON(base, "/api/word", { word: "hola", sentence: "Hola", sourceLanguage: "Spanish", targetLanguage: "English" });
    assert.notEqual(w2.json.meaning, w1.json.meaning);
    assert.equal(f.calls.length, 5);
  } finally { await close(); }
});

test("optional HTTPS_KEY / HTTPS_CERT starts an HTTPS listener and reports https:// in /api/network-info", async () => {
  const { createApp } = require("../server");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oel-https-test-"));
  const keyFile = path.join(tmpDir, "key.pem");
  const certFile = path.join(tmpDir, "cert.pem");
  try {
    // Reject partial or unreadable config clearly
    assert.throws(() => createApp({ env: { HTTPS_KEY: keyFile }, log: { error() {} } }), /Both HTTPS_KEY and HTTPS_CERT/);
    assert.throws(() => createApp({ env: { HTTPS_CERT: certFile }, log: { error() {} } }), /Both HTTPS_KEY and HTTPS_CERT/);
    assert.throws(() => createApp({ env: { HTTPS_KEY: keyFile, HTTPS_CERT: certFile }, log: { error() {} } }), /Could not read HTTPS_KEY/);

    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes",
      "-keyout", keyFile, "-out", certFile, "-days", "1", "-subj", "/CN=localhost",
    ], { stdio: "ignore" });

    // Readable key + missing cert throws clear error
    assert.throws(() => createApp({ env: { HTTPS_KEY: keyFile, HTTPS_CERT: path.join(tmpDir, "missing.pem") }, log: { error() {} } }), /Could not read HTTPS_CERT/);

    const app = createApp({
      env: { HTTPS_KEY: keyFile, HTTPS_CERT: certFile },
      log: { error() {} },
      networkInterfaces: () => ({ en0: [{ family: "IPv4", address: "192.168.1.50", internal: false }] }),
    });
    await app.listen(0, "127.0.0.1");
    try {
      const port = app.server.address().port;
      const getJson = (reqPath) => new Promise((resolve, reject) => {
        https.get({ host: "127.0.0.1", port, path: reqPath, rejectUnauthorized: false }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
        }).on("error", reject);
      });
      const info = await getJson("/api/network-info");
      assert.equal(info.status, 200);
      assert.equal(info.json.scheme, "https");
      assert.equal(info.json.https, true);
      assert.deepEqual(info.json.urls, [`https://192.168.1.50:${port}`]);
      assert.equal(info.json.url, `https://192.168.1.50:${port}`);

      const health = await getJson("/api/health");
      assert.equal(health.status, 200);
      assert.deepEqual(health.json, { ok: true });
    } finally {
      await app.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("SHA-256 translation cache distinguishes identical-length/same-tail images, isolates params, and bounds entries", async () => {
  const KEY = "AIzaFAKE_sha256_000000000000000000";
  let n = 0;
  const f = fakeFetch(() => {
    n++;
    return {
      json: {
        candidates: [{ content: { parts: [{ text: JSON.stringify({ detectedLanguage: "English", confidence: 0.9, regions: [{ kind: "dialogue", original: "line-" + n, translation: "tr-" + n }] }) }] } }],
      },
    };
  });
  const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: KEY }, translateCacheMax: 2, fetchImpl: f });
  try {
    const tail = "A".repeat(64);
    const img1 = "1111" + tail;
    const img2 = "2222" + tail; // same length & identical last 64 chars as img1!
    const img3 = "3333" + tail;

    // 1) img1 vs img2 -> distinct SHA-256 digest (cache miss, must call model twice)
    const r1 = await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "English", targetLanguage: "Spanish", learn: true });
    const r2 = await postJSON(base, "/api/translate", { imageBase64: img2, sourceLanguage: "English", targetLanguage: "Spanish", learn: true });
    assert.equal(f.calls.length, 2);
    assert.notEqual(r1.json.translation, r2.json.translation);

    // 2) identical request -> cache hit (no new model call)
    const r1Hit = await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "English", targetLanguage: "Spanish", learn: true });
    assert.equal(f.calls.length, 2);
    assert.equal(r1Hit.json.translation, r1.json.translation);

    // 3) changing targetLanguage / sourceLanguage / learn / model -> cache misses
    await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "English", targetLanguage: "French", learn: true });
    assert.equal(f.calls.length, 3);
    await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "auto", targetLanguage: "French", learn: true });
    assert.equal(f.calls.length, 4);
    await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "auto", targetLanguage: "French", learn: false });
    assert.equal(f.calls.length, 5);
    await postJSON(base, "/api/config", { geminiModel: "gemini-3.8-flash" });
    await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "auto", targetLanguage: "French", learn: false });
    assert.equal(f.calls.length, 6);

    // 4) LRU eviction with translateCacheMax = 2:
    // Fill cache with img2 then img3 (both on gemini-3.8-flash), then re-request img1 -> evicted, must miss!
    await postJSON(base, "/api/translate", { imageBase64: img2, sourceLanguage: "auto", targetLanguage: "French", learn: false });
    assert.equal(f.calls.length, 7);
    await postJSON(base, "/api/translate", { imageBase64: img3, sourceLanguage: "auto", targetLanguage: "French", learn: false });
    assert.equal(f.calls.length, 8);
    // img1 was evicted when img3 was added (cap = 2: img2, img3)
    await postJSON(base, "/api/translate", { imageBase64: img1, sourceLanguage: "auto", targetLanguage: "French", learn: false });
    assert.equal(f.calls.length, 9);
  } finally { await close(); }
});

test("Gemini HTTP 402 maps to gemini_billing with AI Studio billing link and never leaks the key", async () => {
  const SECRET = "AIzaFAKE_billing402_00000000000000000";
  const f = fakeFetch(() => ({
    status: 402,
    json: { error: { message: "Your prepayment credits are depleted for " + SECRET } },
  }));
  const { base, close } = await startApp({ env: { PROVIDER: "gemini", GEMINI_API_KEY: SECRET }, fetchImpl: f });
  try {
    const r = await postJSON(base, "/api/translate", { imageBase64: "QUJD" });
    assert.equal(r.status, 402);
    assert.equal(r.json.code, "gemini_billing");
    assert.equal(r.json.billingUrl, "https://aistudio.google.com/projects");
    assert.match(r.json.error, /credit is used up/i);
    assert.match(r.json.error, /https:\/\/aistudio\.google\.com\/projects/);
    assert.equal(JSON.stringify(r.json).includes(SECRET), false);
  } finally { await close(); }
});

test("only explicit checks select the configured stronger model, with independent model and focus caches", async () => {
  const text = JSON.stringify({ regions: [{ kind: "choice", original: "Yes", translation: "Sí" }] });
  for (const provider of ["gemini", "ollama"]) {
    const mock = fakeFetch(() => ({ json: provider === "gemini"
      ? { candidates: [{ content: { parts: [{ text }] } }] } : { message: { content: text } } }));
    const { base, close } = await startApp({ env: { PROVIDER: provider, GEMINI_API_KEY: "mock" }, fetchImpl: mock });
    try {
      const field = provider + "CheckModel";
      assert.equal((await postJSON(base, "/api/config", { [field]: "bad model" })).status, 400);
      assert.equal((await postJSON(base, "/api/config", { [field]: "slow-model" })).status, 200);
      for (const options of [{}, { check: true }, {}, { focus: "top" }, { focus: "bottom" }]) {
        assert.equal((await postJSON(base, "/api/translate", { imageBase64: "YWJj", ...options })).status, 200);
      }
      assert.equal(mock.calls.length, 4);
      const models = mock.calls.map((c) => provider === "gemini" ? c.url.split("/models/")[1].split(":")[0] : c.body.model);
      assert.deepEqual(models, [models[0], "slow-model", models[0], models[0]]);
      assert.notEqual(models[0], "slow-model");
      assert.match(JSON.stringify(mock.calls[2].body), /top dialogue box.*yes\/no menus and status/);
      if (provider === "ollama") assert.ok(mock.calls.every((c) => c.url.startsWith("http://localhost:11434/")));
    } finally { await close(); }
  }
});
