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

  // Nit #5: leading '#' in Expression must not be treated as a comment/directive line by Anki
  const hashTsv = Anki.formatAnkiTsv([{ term: "#1 boss", meaning: "first boss" }], { includeHeaders: true });
  const hashDataRow = hashTsv.trim().split("\n")[3];
  assert.equal(hashDataRow.startsWith("#"), false);
  assert.equal(hashDataRow.split("\t")[0], "&#35;1 boss");
  const hashPlain = Anki.formatPlainTsv([{ term: "#1 boss", meaning: "first boss" }]);
  assert.equal(hashPlain.startsWith("#"), false);
  assert.equal(hashPlain, '"#1 boss"\tfirst boss');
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

test("pushToAnkiConnect checks modelNames, creates deck first, sends storeMediaFile + addNote, reports failures, and maps unreachable/CORS errors", async () => {
  // 1) Success + duplicate + partial failure handling (modelNames -> createDeck -> storeMediaFile -> addNote)
  const calls = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (body.action === "modelNames") return new Response(JSON.stringify({ result: ["Basic", "Cloze"], error: null }), { status: 200 });
    if (body.action === "createDeck") return new Response(JSON.stringify({ result: 999, error: null }), { status: 200 });
    if (body.action === "storeMediaFile") return new Response(JSON.stringify({ result: body.params.filename, error: null }), { status: 200 });
    if (body.action === "addNote") {
      if (body.params.note.fields.Front.includes("船长")) {
        return new Response(JSON.stringify({ result: null, error: "cannot create note because it is a duplicate" }), { status: 200 });
      }
      if (body.params.note.fields.Front.includes("BadModel")) {
        return new Response(JSON.stringify({ result: null, error: "note rejected by deck policy" }), { status: 200 });
      }
      return new Response(JSON.stringify({ result: 12345, error: null }), { status: 200 });
    }
    throw new Error("unexpected action: " + body.action);
  };
  const res = await Anki.pushToAnkiConnect([
    { term: "岛屿", reading: "dǎo yǔ", meaning: "island", example: "岛屿", exampleTr: "island", screenshot: TINY_JPG, lang: "Chinese (Simplified)", at: 1 },
    { term: "船长", reading: "chuán zhǎng", meaning: "captain", at: 2 },
    { term: "BadModel", meaning: "should fail", at: 3 },
  ], { url: "http://127.0.0.1:8765", deck: "GBA Deck", model: "Basic", fetchImpl: fakeFetch });

  assert.equal(res.added, 1);
  assert.equal(res.duplicates, 1);
  assert.equal(res.failed, 1);
  assert.equal(res.hasError, true);
  assert.equal(res.errors[0], "note rejected by deck policy");
  assert.equal(res.mediaStored, 1);
  assert.equal(calls[0].body.action, "modelNames");
  assert.equal(calls[1].body.action, "createDeck");
  assert.equal(calls[1].body.params.deck, "GBA Deck");
  assert.equal(calls[2].body.action, "storeMediaFile");
  assert.equal(calls[2].body.version, 6);
  assert.equal(calls[3].body.action, "addNote");
  assert.equal(calls[3].body.params.note.deckName, "GBA Deck");
  assert.equal(calls[3].body.params.note.modelName, "Basic");
  assert.match(calls[3].body.params.note.fields.Front, /<img src="openemulingo-001-/);

  const partialStatus = Anki.formatAnkiConnectStatus(res);
  assert.equal(partialStatus.isErr, true);
  assert.match(partialStatus.message, /1 failed/);
  assert.match(partialStatus.message, /note rejected by deck policy/);

  const okStatus = Anki.formatAnkiConnectStatus({ added: 2, duplicates: 1, failed: 0, errors: [] });
  assert.equal(okStatus.isErr, false);
  assert.match(okStatus.message, /2 added, 1 duplicates/);

  // 2) Nit #2: Missing note type aborts BEFORE createDeck / storeMediaFile (zero orphan media uploads)
  const missingModelCalls = [];
  const missingModelFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    missingModelCalls.push(body.action);
    if (body.action === "modelNames") return new Response(JSON.stringify({ result: ["Basic", "Cloze"], error: null }), { status: 200 });
    throw new Error("should not call " + body.action);
  };
  await assert.rejects(
    () => Anki.pushToAnkiConnect([{ term: "岛屿", meaning: "island", screenshot: TINY_JPG }], { model: "MissingNoteType", fetchImpl: missingModelFetch }),
    (err) => err.code === "ankiconnect_model_missing" && /MissingNoteType/.test(err.message),
  );
  assert.deepEqual(missingModelCalls, ["modelNames"]);

  // 3) Failing createDeck aborts BEFORE uploading any media (zero orphaned media files)
  const abortCalls = [];
  const failDeckFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    abortCalls.push(body.action);
    if (body.action === "modelNames") return new Response(JSON.stringify({ result: ["Basic"], error: null }), { status: 200 });
    return new Response(JSON.stringify({ result: null, error: "deck creation denied" }), { status: 200 });
  };
  await assert.rejects(
    () => Anki.pushToAnkiConnect([{ term: "岛屿", meaning: "island", screenshot: TINY_JPG }], { fetchImpl: failDeckFetch }),
    /deck creation denied/,
  );
  assert.deepEqual(abortCalls, ["modelNames", "createDeck"]);

  // 4) Unreachable / CORS error provides clear guidance
  const failingFetch = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(
    () => Anki.pushToAnkiConnect([{ term: "你好", meaning: "hello" }], { fetchImpl: failingFetch }),
    (err) => err.code === "ankiconnect_unreachable" && /webCorsOriginList/.test(err.message) && /\.zip/.test(err.message),
  );
});

test("capVocab never deletes saved text cards beyond 200 and only bounds screenshots (Medium #1)", () => {
  const bigThumb = "data:image/jpeg;base64," + "A".repeat(40000); // exceeds MAX_THUMB_CHARS
  const many = Array.from({ length: 250 }, (_, i) => ({
    term: `word-${i + 1}`,
    meaning: `meaning-${i + 1}`,
    ...(i < 60 ? { screenshot: TINY_JPG } : {}),
  }));
  const capped = Anki.capVocab(many);
  assert.equal(capped.length, 250); // all 250 saved text cards preserved
  assert.equal(capped[249].term, "word-250");
  const withThumbs = capped.filter((c) => !!c.screenshot);
  assert.equal(withThumbs.length, Anki.MAX_THUMB_CARDS);
  assert.equal(capped[0].screenshot, TINY_JPG); // newest keeps screenshot
  assert.equal(capped[Anki.MAX_THUMB_CARDS].screenshot, undefined); // older screenshots evicted

  const checkedOversized = Anki.normalizeCard({ term: "oversized", meaning: "x", screenshot: bigThumb });
  assert.equal(checkedOversized.screenshot, undefined);

  const stripped = Anki.stripScreenshots(capped);
  assert.equal(stripped.every((c) => !c.screenshot), true);
  assert.equal(stripped.length, 250);
});

test("persistVocab evicts screenshots oldest-first on quota errors without losing text cards (Low #3)", () => {
  const cards = [
    { term: "newest", meaning: "1", screenshot: TINY_JPG, at: 3 },
    { term: "middle", meaning: "2", screenshot: TINY_JPG, at: 2 },
    { term: "oldest", meaning: "3", screenshot: TINY_JPG, at: 1 },
  ];
  // Measure JSON size with 1 screenshot kept (newest) vs 2 screenshots
  const oneThumbBytes = JSON.stringify([
    Anki.normalizeCard(cards[0]),
    { ...Anki.normalizeCard(cards[1]), screenshot: undefined },
    { ...Anki.normalizeCard(cards[2]), screenshot: undefined },
  ]).length;
  let stored = "";
  const quotaStorage = {
    setItem(k, v) {
      if (v.length > oneThumbBytes + 5) throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" });
      stored = v;
    },
  };
  const res = Anki.persistVocab(quotaStorage, "gbat-vocab", cards);
  assert.equal(res.saved, true);
  assert.equal(res.droppedThumbs, 2); // oldest + middle dropped, newest preserved
  assert.equal(res.cards.length, 3);
  assert.equal(res.cards[0].screenshot, TINY_JPG);
  assert.equal(res.cards[1].screenshot, undefined);
  assert.equal(res.cards[2].screenshot, undefined);
  assert.equal(JSON.parse(stored).length, 3);

  // Even if quota rejects text-only payload, returns saved: false cleanly without throwing
  const tinyStorage = { setItem() { throw new Error("QuotaExceededError"); } };
  const failRes = Anki.persistVocab(tinyStorage, "gbat-vocab", cards);
  assert.equal(failRes.saved, false);
  assert.equal(failRes.droppedThumbs, 3);
  assert.equal(failRes.cards.length, 3);

  // Low #1: !saved takes precedence over droppedThumbs > 0 so UI shows error banner instead of tight-storage info
  const failStatus = Anki.formatPersistStatus({ saved: false, droppedThumbs: 1 });
  assert.equal(failStatus.isErr, true);
  assert.match(failStatus.message, /could not be saved/i);

  const dropStatus = Anki.formatPersistStatus({ saved: true, droppedThumbs: 2 });
  assert.equal(dropStatus.isErr, false);
  assert.match(dropStatus.message, /dropped 2 older screenshot/i);

  assert.equal(Anki.formatPersistStatus({ saved: true, droppedThumbs: 0 }), null);
});

test("M4 card identity ignores reading notation but preserves different pronunciations", () => {
  const key = (term, reading) => Anki.cardKey({ term, reading });
  for (const reading of ["kě'ài", "kě’ài", "kě ài"]) assert.equal(key("可爱", reading), key("可爱", "kěài"));
  assert.equal(key("食べる", "たべる"), key("食べる", "taberu"));
  assert.equal(key("切手", "キッテ"), key("切手", "kitte"));
  assert.equal(key("今日", "きょう"), key("今日", "kyou"));
  assert.equal(key("東京", "とうきょう"), key("東京", "Tōkyō"));
  assert.equal(key("学校", "がっこう"), key("学校", "gakkō"));
  assert.notEqual(key("行", "xíng"), key("行", "háng"));
  assert.notEqual(key("买", "mǎi"), key("买", "mài"));
});

test("C5 M4 kana and Hepburn share Save state for long vowels and loanwords", () => {
  for (const [term, kana, romaji] of [
    ["ケーキ", "ケーキ", "kēki"], ["お母さん", "おかあさん", "okāsan"], ["ファイル", "ファイル", "fairu"],
    ["ティー", "ﾃｨｰ", "tī"], ["コーヒー", "こーひー", "kōhī"], ["チェス", "チェス", "chesu"],
  ]) {
    const saved = Anki.gameCard({ w: term, r: kana }, { original: term }, { src: "Japanese" });
    assert.equal(Anki.cardKey(saved), Anki.cardKey({ term, reading: romaji }));
    assert.equal(Anki.cardKey({ w: term, k: kana }), Anki.cardKey({ w: term, r: romaji }));
  }
  for (const [term, a, b] of [["おばさん", "おばさん", "obāsan"], ["妈", "mā", "mǎ"], ["行", "xíng", "háng"]]) {
    assert.notEqual(Anki.cardKey({ term, reading: a }), Anki.cardKey({ term, reading: b }));
  }
});
