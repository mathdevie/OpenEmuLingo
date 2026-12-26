const { test } = require("node:test");
const assert = require("node:assert/strict");
const Anki = require("../public/anki.js");
const { pcmToWav } = require("../lib/wav");

// Minimal ZIP reader to verify STORE archives, Central Directory, EOCD, UTF-8 names, and CRC32.
function readZip(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Locate EOCD at the end (no comment -> last 22 bytes)
  const eocdOff = bytes.length - 22;
  assert.equal(view.getUint32(eocdOff, true), 0x06054b50, "EOCD signature");
  const count = view.getUint16(eocdOff + 10, true);
  const cdSize = view.getUint32(eocdOff + 12, true);
  const cdOff = view.getUint32(eocdOff + 16, true);
  assert.equal(cdOff + cdSize, eocdOff, "Central Directory ends at EOCD");

  const entries = new Map();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(p, true), 0x02014b50, "Central Directory header signature");
    const method = view.getUint16(p + 10, true);
    assert.equal(method, 0, "STORE method");
    const crc = view.getUint32(p + 16, true);
    const compSize = view.getUint32(p + 20, true);
    const uncompSize = view.getUint32(p + 24, true);
    assert.equal(compSize, uncompSize);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOff = view.getUint32(p + 42, true);
    const name = Buffer.from(bytes.subarray(p + 46, p + 46 + nameLen)).toString("utf8");

    assert.equal(view.getUint32(localOff, true), 0x04034b50, "Local header signature");
    const localNameLen = view.getUint16(localOff + 26, true);
    const localExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const data = bytes.subarray(dataStart, dataStart + compSize);
    assert.equal(Anki.crc32(data), crc, `CRC32 mismatch for ${name}`);
    entries.set(name, Buffer.from(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  assert.equal(entries.size, count);
  return entries;
}

const TINY_JPG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]).toString("base64");
const TINY_WAV = pcmToWav(Buffer.alloc(32, 4), { sampleRate: 24000 });

test("formatAnkiTsv writes Anki headers, escapes tabs/newlines/HTML, and links media", () => {
  const mediaByIndex = new Map([[0, { image: "openemulingo-001.jpg", audio: "openemulingo-001.wav" }]]);
  const tsv = Anki.formatAnkiTsv([
    {
      term: "你好\t<tag>",
      reading: "nǐ hǎo",
      meaning: "hello & \"hi\"",
      partOfSpeech: "greeting",
      example: "你好！\n欢迎",
      exampleTr: "Hello!\r\nWelcome",
      note: "Polite greeting",
    },
  ], { includeHeaders: true, mediaByIndex });
  const lines = tsv.trim().split("\n");
  assert.equal(lines[0], "#separator:tab");
  assert.equal(lines[1], "#html:true");
  assert.match(lines[2], /^#columns:Expression\tReading\tMeaning/);
  const cols = lines[3].split("\t");
  assert.equal(cols.length, 8);
  assert.equal(cols[0], "你好 &lt;tag&gt;");
  assert.equal(cols[1], "nǐ hǎo");
  assert.equal(cols[2], "hello &amp; &quot;hi&quot; [greeting]");
  assert.equal(cols[3], "你好！<br>欢迎");
  assert.equal(cols[4], "Hello!<br>Welcome");
  assert.equal(cols[5], "Polite greeting");
  assert.equal(cols[6], '<img src="openemulingo-001.jpg">');
  assert.equal(cols[7], "[sound:openemulingo-001.wav]");

  // Backward-compatible classic 2-column plain TSV
  const plain = Anki.formatPlainTsv([{ term: "朋友", reading: "péng you", meaning: "friend" }]);
  assert.equal(plain, "朋友 (péng you)\tfriend");
});

test("buildAnkiBundle creates a valid STORE ZIP with deck.tsv, screenshot, and TTS audio", async () => {
  const bundle = await Anki.buildAnkiBundle([
    { term: "岛屿", reading: "dǎo yǔ", meaning: "island", example: "这个岛屿很美。", exampleTr: "This island is beautiful.", lang: "Chinese (Simplified)", screenshot: TINY_JPG, at: 1700000001 },
    { term: "船长", reading: "chuán zhǎng", meaning: "captain", at: 1700000002 },
  ], {
    fetchAudio: async ({ text }) => (text.includes("岛屿") ? { bytes: TINY_WAV, type: "audio/wav" } : null),
  });
  assert.equal(bundle.count, 2);
  assert.equal(bundle.media.length, 2); // 1 jpg + 1 wav

  const extracted = readZip(bundle.zip);
  assert.ok(extracted.has("deck.tsv"));
  const deckText = extracted.get("deck.tsv").toString("utf8");
  assert.match(deckText, /^#separator:tab\n#html:true\n/);
  const imgName = bundle.media.find((m) => m.name.endsWith(".jpg")).name;
  const wavName = bundle.media.find((m) => m.name.endsWith(".wav")).name;
  assert.ok(deckText.includes(`<img src="${imgName}">`));
  assert.ok(deckText.includes(`[sound:${wavName}]`));
  assert.equal(extracted.get(wavName).length, TINY_WAV.length);
  assert.ok(extracted.get(wavName).equals(TINY_WAV));
  assert.equal(extracted.get(imgName)[0], 0xff);
  assert.equal(extracted.get(imgName)[1], 0xd8);
});

test("pushToAnkiConnect sends storeMediaFile + addNote, counts duplicates, and maps unreachable/CORS errors", async () => {
  // 1) Success + duplicate handling
  const calls = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (body.action === "storeMediaFile") return new Response(JSON.stringify({ result: body.params.filename, error: null }), { status: 200 });
    if (body.action === "addNote") {
      if (body.params.note.fields.Front.includes("船长")) {
        return new Response(JSON.stringify({ result: null, error: "cannot create note because it is a duplicate" }), { status: 200 });
      }
      return new Response(JSON.stringify({ result: 12345, error: null }), { status: 200 });
    }
    throw new Error("unexpected action");
  };
  const res = await Anki.pushToAnkiConnect([
    { term: "岛屿", reading: "dǎo yǔ", meaning: "island", example: "岛屿", exampleTr: "island", screenshot: TINY_JPG, lang: "Chinese (Simplified)", at: 1 },
    { term: "船长", reading: "chuán zhǎng", meaning: "captain", at: 2 },
  ], { url: "http://127.0.0.1:8765", deck: "GBA Deck", model: "Basic", fetchImpl: fakeFetch });

  assert.equal(res.added, 1);
  assert.equal(res.duplicates, 1);
  assert.equal(res.failed, 0);
  assert.equal(res.mediaStored, 1);
  assert.equal(calls[0].body.action, "storeMediaFile");
  assert.equal(calls[0].body.version, 6);
  assert.equal(calls[1].body.action, "addNote");
  assert.equal(calls[1].body.params.note.deckName, "GBA Deck");
  assert.equal(calls[1].body.params.note.modelName, "Basic");
  assert.match(calls[1].body.params.note.fields.Front, /<img src="openemulingo-001-/);

  // 2) Unreachable / CORS error provides clear guidance
  const failingFetch = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(
    () => Anki.pushToAnkiConnect([{ term: "你好", meaning: "hello" }], { fetchImpl: failingFetch }),
    (err) => err.code === "ankiconnect_unreachable" && /webCorsOriginList/.test(err.message) && /\.zip/.test(err.message),
  );
});

test("capVocab enforces card/thumbnail storage caps and preserves backward-compatible legacy cards", () => {
  const bigThumb = "data:image/jpeg;base64," + "A".repeat(40000); // exceeds MAX_THUMB_CHARS
  const legacy = [
    { term: "legacy1", meaning: "old card without screenshot" },
    { term: "rich1", meaning: "has thumb", screenshot: TINY_JPG },
    { term: "rich2", meaning: "has thumb 2", screenshot: TINY_JPG },
    { term: "oversized", meaning: "thumb rejected", screenshot: bigThumb },
  ];
  const capped = Anki.capVocab(legacy, { maxCards: 3, maxThumbCards: 1, maxTotalThumbChars: 10000 });
  assert.equal(capped.length, 3);
  assert.equal(capped[0].term, "legacy1");
  assert.equal(capped[0].screenshot, undefined);
  assert.equal(capped[1].screenshot, TINY_JPG);
  assert.equal(capped[2].screenshot, undefined); // dropped because maxThumbCards = 1

  const checkedOversized = Anki.normalizeCard(legacy[3]);
  assert.equal(checkedOversized.screenshot, undefined);

  const stripped = Anki.stripScreenshots(capped);
  assert.equal(stripped.every((c) => !c.screenshot), true);
  assert.equal(stripped[1].term, "rich1");
});
