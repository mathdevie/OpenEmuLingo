// PCM (16-bit little endian) -> WAV. Gemini TTS returns raw PCM ("audio/L16;codec=pcm;rate=24000"),
// which browsers can't play directly: a 44-byte RIFF header makes it a normal audio/wav file.

// Reads the sample rate / channels out of a mime type such as "audio/L16;codec=pcm;rate=24000".
function parsePcmMime(mime) {
  const m = String(mime || "").toLowerCase();
  const num = (key, def) => {
    const hit = m.match(new RegExp("(?:^|;)\\s*" + key + "=(\\d+)"));
    const v = hit ? Number(hit[1]) : 0;
    return v > 0 ? v : def;
  };
  const bits = /l(8|16|24|32)\b/.exec(m);
  return {
    sampleRate: num("rate", 24000),
    channels: num("channels", 1),
    bitsPerSample: bits ? Number(bits[1]) : 16,
  };
}

function pcmToWav(pcm, { sampleRate = 24000, channels = 1, bitsPerSample = 16 } = {}) {
  sampleRate = sampleRate > 0 ? sampleRate : 24000;
  channels = channels > 0 ? channels : 1;
  bitsPerSample = bitsPerSample > 0 ? bitsPerSample : 16;
  const data = Buffer.isBuffer(pcm) ? pcm : Buffer.from(pcm);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // size of the fmt chunk
  header.writeUInt16LE(1, 20); // 1 = PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28); // byte rate
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

// Gemini 3.8 unary TTS returns complete RIFF/WAV ("audio/wav") by default; older/streaming PCM
// returns headerless L16 ("audio/L16" / "audio/pcm"). Only non-RIFF raw PCM gets a 44-byte header.
function toPlayableAudio(buf, mime) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const m = String(mime || "").toLowerCase();
  const isWav = data.length >= 12
    && data.subarray(0, 4).toString("ascii") === "RIFF"
    && data.subarray(8, 12).toString("ascii") === "WAVE";
  if (isWav) return { body: data, type: "audio/wav" };
  if (m.startsWith("audio/mpeg") || m.startsWith("audio/mp3")) return { body: data, type: "audio/mpeg" };
  if (m.startsWith("audio/ogg")) return { body: data, type: "audio/ogg" };
  return { body: pcmToWav(data, parsePcmMime(m)), type: "audio/wav" };
}

module.exports = { parsePcmMime, pcmToWav, toPlayableAudio };
