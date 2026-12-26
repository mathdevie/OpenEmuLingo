// Gemini API (Google AI Studio key) helpers: text/vision generation and native-audio TTS.
// fetch is injectable so tests can run without network or a real key. Keys are never logged.

const { toPlayableAudio } = require("./wav");

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
const BILLING_URL = "https://aistudio.google.com/projects";
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-helium"];
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const TTS_MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
const DEFAULT_TTS_MODEL = "gemini-3.8-flash-lite-tts";
const TTS_VOICES = [
  "Kore", "Puck", "Charon", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr", "Callirrhoe", "Autonoe",
  "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi",
  "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi",
  "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
];
const DEFAULT_VOICE = "Kore";

// Model names go into the URL path: only allow what real model ids look like.
const isValidModel = (m) => typeof m === "string" && /^[a-z0-9][a-z0-9.\-_]{1,80}$/i.test(m);

const err = (message, extra) => Object.assign(new Error(message), extra);

function requireKey(key) {
  if (!key) throw err("Gemini API key missing: set GEMINI_API_KEY or paste a key in Menu → AI & voice.", { status: 401, code: "gemini_key_missing" });
}

// Hide a key in any text that can reach a response or a log: the exact key in use, plus anything key-shaped.
const KEY_SHAPES = /AIza[\w-]{10,}|AQ\.[\w.-]{10,}|((?:api[_-]?key|key|access_token|token)["']?\s*[=:]\s*["']?)[^\s"'&,;]{6,}|(Bearer\s+)[\w.~+/=-]{6,}/gi;
function redact(text, ...keys) {
  let out = String(text ?? "");
  for (const key of keys) {
    if (!key || key.length < 4) continue;
    for (const form of new Set([key, encodeURIComponent(key), Buffer.from(key).toString("base64").replace(/=+$/, "")])) {
      out = out.split(form).join("[key]");
    }
  }
  return out.replace(KEY_SHAPES, (_, named, bearer) => (named || bearer || "") + "[key]");
}

async function geminiError(r, key) {
  let detail = "";
  try {
    const j = await r.json();
    detail = j?.error?.message || "";
  } catch {}
  detail = redact(detail, key).slice(0, 240); // before the cut, so half a key cannot survive it
  if (r.status === 402) {
    return err(
      "Gemini credit is used up. Add credit or check billing in Google AI Studio (" + BILLING_URL + "), or switch back to Ollama.",
      { status: 402, code: "gemini_billing", billingUrl: BILLING_URL },
    );
  }
  const code = r.status === 400 && /api key/i.test(detail) ? "gemini_bad_key" : r.status === 403 ? "gemini_bad_key" : r.status === 429 ? "rate_limited" : "gemini_error";
  return err("Gemini " + r.status + (detail ? ": " + detail : ""), { status: r.status === 403 ? 401 : r.status, code });
}

function buildGenerateRequest(prompt, imageBase64, { json = true } = {}) {
  const parts = [{ text: prompt }];
  if (imageBase64) parts.push({ inline_data: { mime_type: "image/png", data: imageBase64 } });
  // Gemini 3.5+ deprecates temperature / top_p / top_k in generationConfig.
  const req = { contents: [{ role: "user", parts }] };
  if (json) req.generationConfig = { responseMimeType: "application/json" };
  return req;
}

async function generate({ key, model = DEFAULT_MODEL, prompt, imageBase64 = null, json = true, fetchImpl = fetch }) {
  requireKey(key);
  if (!isValidModel(model)) throw err("Invalid Gemini model name", { status: 400 });
  const r = await fetchImpl(API_BASE + encodeURIComponent(model) + ":generateContent", {
    redirect: "error", // the key stays with this address
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(buildGenerateRequest(prompt, imageBase64, { json })),
  }).catch(() => { throw err("Could not reach the Gemini API (are you online?)", { status: 503, code: "gemini_unreachable" }); });
  if (!r.ok) throw await geminiError(r, key);
  const j = await r.json();
  return j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
}

function buildTtsRequest(text, voice = DEFAULT_VOICE) {
  return {
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  };
}

// Returns { body: Buffer (playable), type: "audio/wav" | ... }
async function tts({ key, text, voice = DEFAULT_VOICE, model = DEFAULT_TTS_MODEL, fetchImpl = fetch }) {
  requireKey(key);
  if (!isValidModel(model)) throw err("Invalid Gemini TTS model name", { status: 400 });
  if (!TTS_VOICES.includes(voice)) voice = DEFAULT_VOICE;
  const r = await fetchImpl(API_BASE + encodeURIComponent(model) + ":generateContent", {
    redirect: "error", // the key stays with this address
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(buildTtsRequest(text, voice)),
  }).catch(() => { throw err("Could not reach the Gemini API (are you online?)", { status: 503, code: "gemini_unreachable" }); });
  if (!r.ok) throw await geminiError(r, key);
  const j = await r.json();
  const part = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data || p.inline_data?.data);
  const inline = part && (part.inlineData || part.inline_data);
  if (!inline) throw err("Gemini returned no audio", { status: 502, code: "tts_empty" });
  const rawAudio = Buffer.from(inline.data, "base64");
  if (!rawAudio.length) throw err("Gemini returned empty audio", { status: 502, code: "tts_empty" });
  return toPlayableAudio(rawAudio, inline.mimeType || inline.mime_type || "");
}

module.exports = {
  BILLING_URL, GEMINI_MODELS, DEFAULT_MODEL, TTS_MODELS, DEFAULT_TTS_MODEL, TTS_VOICES, DEFAULT_VOICE,
  isValidModel, redact, buildGenerateRequest, buildTtsRequest, generate, tts,
};
