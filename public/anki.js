// Rich Anki sentence-mining export: TSV formatter, pure-JS uncompressed ZIP writer (STORE + CRC32),
// storage-bounded card helpers, and optional AnkiConnect push (opt-in only). Zero dependencies.
// Shared by the browser (window.LingoAnki) and node --test (require).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LingoAnki = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_THUMB_CARDS = 40;
  const MAX_THUMB_CHARS = 32000; // ~24 KB base64 per card thumbnail
  const MAX_TOTAL_THUMB_CHARS = 900000; // stays comfortably under browser 5 MB localStorage quota
  const DEFAULT_ANKICONNECT_URL = "http://127.0.0.1:8765";
  const DEFAULT_DECK = "OpenEmuLingo";
  const DEFAULT_MODEL = "Basic";

  // ---- CRC32 (IEEE 802.3) + pure-JS STORE ZIP writer
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(str) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(String(str));
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(String(str), "utf8"));
    const out = [];
    for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
    return new Uint8Array(out);
  }

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) return new Uint8Array(data);
    return encodeUtf8(data == null ? "" : String(data));
  }

  // Writes a standards-compliant uncompressed ZIP archive (method 0 = STORE, UTF-8 filename flag 0x0800).
  function createZip(files) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

    for (const f of files || []) {
      const nameBytes = encodeUtf8(String(f.name || "file"));
      const data = toBytes(f.data);
      const crc = crc32(data);
      const size = data.length;

      // Local File Header (30 bytes + filename + data)
      const local = new Uint8Array(30 + nameBytes.length + size);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true); // version needed 2.0
      lv.setUint16(6, 0x0800, true); // UTF-8 filename
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      local.set(data, 30 + nameBytes.length);
      locals.push(local);

      // Central Directory Header (46 bytes + filename)
      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true); // version made by
      cv.setUint16(6, 20, true); // version needed
      cv.setUint16(8, 0x0800, true); // UTF-8
      cv.setUint16(10, 0, true); // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centrals.push(central);

      offset += local.length;
    }

    const centralOffset = offset;
    const centralSize = centrals.reduce((sum, c) => sum + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, centrals.length, true);
    ev.setUint16(10, centrals.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const out = new Uint8Array(centralOffset + centralSize + eocd.length);
    let pos = 0;
    for (const part of locals) { out.set(part, pos); pos += part.length; }
    for (const part of centrals) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);
    return out;
  }

  // ---- Card normalization & storage budget
  function cleanStr(s, max = 500, { keepNewlines = false } = {}) {
    const raw = String(s == null ? "" : s).replace(/\r\n|\r/g, "\n");
    if (keepNewlines) {
      return raw.split("\n").map((l) => l.replace(/[\t ]+/g, " ").trim()).filter(Boolean).join("\n").slice(0, max);
    }
    return raw.replace(/\s+/g, " ").trim().slice(0, max);
  }

  function validThumb(dataUrl, maxChars = MAX_THUMB_CHARS) {
    const s = String(dataUrl || "").trim();
    if (!s || s.length > maxChars) return "";
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : "";
  }

  // Compare readings without changing their display or the original saved data.
  const kana = {};
  for (const row of [
    "あいうえお a i u e o", "かきくけこ ka ki ku ke ko", "がぎぐげご ga gi gu ge go",
    "さしすせそ sa shi su se so", "ざじずぜぞ za ji zu ze zo", "たちつてと ta chi tsu te to",
    "だぢづでど da ji zu de do", "なにぬねの na ni nu ne no", "はひふへほ ha hi fu he ho",
    "ばびぶべぼ ba bi bu be bo", "ぱぴぷぺぽ pa pi pu pe po", "まみむめも ma mi mu me mo",
    "やゆよ ya yu yo", "らりるれろ ra ri ru re ro", "わをんゔ wa wo n vu",
  ]) {
    const [letters, ...sounds] = row.split(" ");
    [...letters].forEach((ch, i) => { kana[ch] = sounds[i]; });
  }
  // Loanwords often use a small vowel to change the preceding consonant.
  const combinations = {
    "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo", "ふゅ": "fyu",
    "ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo", "ゔゅ": "vyu",
    "てぃ": "ti", "でぃ": "di", "とぅ": "tu", "どぅ": "du", "てゅ": "tyu", "でゅ": "dyu",
    "うぃ": "wi", "うぇ": "we", "うぉ": "wo", "いぇ": "ye",
    "しぇ": "she", "ちぇ": "che", "じぇ": "je",
    "つぁ": "tsa", "つぃ": "tsi", "つぇ": "tse", "つぉ": "tso",
  };
  const longVowels = { aa: "ā", uu: "ū", ee: "ē", oo: "ō", ou: "ō" };
  function readingKey(value) {
    const chars = [...String(value || "").normalize("NFKC").toLowerCase()
      .replace(/[\s'’ʼ·-]/gu, "").replace(/[ァ-ヶ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 96))];
    let result = "";
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i], next = kana[chars[i + 1]];
      const pair = combinations[ch + chars[i + 1]];
      if (pair) {
        result += pair;
        i++;
        continue;
      }
      const small = "ぁぃぅぇぉっ".indexOf(ch);
      let sound = kana[ch] ?? (small >= 0 ? ["a", "i", "u", "e", "o", ""][small] : ch);
      if (ch === "っ" && next) sound = next.startsWith("ch") ? "t" : next[0];
      if (ch === "ー" && result) sound = result.at(-1);
      const glide = "ゃゅょ".indexOf(chars[i + 1]);
      if (glide >= 0 && sound.endsWith("i")) {
        sound = sound.slice(0, -1) + (/^(sh|ch|j)i$/.test(sound) ? "" : "y") + "auo"[glide];
        i++;
      }
      result += sound;
    }
    // Hepburn commonly shortens long vowels in kana (きょう → kyō) but writes ii in full (おおきい → ōkii),
    // and some writers use m before b, m and p (しんぶん → shimbun).
    // Keep accented pinyin intact, including every tone mark.
    if (/^[a-z]+$/.test(result)) result = result.replace(/aa|uu|ee|oo|ou/g, (v) => longVowels[v]);
    return result.replace(/ī/g, "ii").replace(/m(?=[bmp])/g, "n");
  }

  const HAN = /\p{Script=Han}/u, KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

  // こんにちは: kana spells the sound "wa" with は.
  const spoken = (reading) => readingKey(reading).replace(/ha$|he$|wo$/, (v) => ({ ha: "wa", he: "e", wo: "o" })[v]);
  // Do two spellings, such as kana and romaji, say the same?
  const sameReading = (term, a, b) => (/[はへを]$/u.test(term) ? spoken(a) === spoken(b) : readingKey(a) === readingKey(b));

  const termOf = (card) => String(card.term || card.w || "").normalize("NFC").trim().toLowerCase();
  const senseOf = (card) => String(card.sense || card.meaning || card.g || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  function readingOf(card) {
    const reading = card.reading || card.r || card.k;
    return /.[はへを]$/u.test(termOf(card)) ? spoken(reading) : readingKey(reading);
  }
  const cardKey = (card) => JSON.stringify([termOf(card), readingOf(card), senseOf(card)]);

  // One card for one word: 行 xíng and háng are two words, and so are 开 "open" and 开 "drive".
  // A missing reading or meaning fits every card of the word. Two meanings are the same if they share a word.
  const FILLER = new Set("a an the to be of for in on at it is marks marker marked marca indica el la los las un una de del en es ser se lo".split(" "));
  function sameCard(a, b) {
    if (termOf(a) !== termOf(b)) return false;
    const [r1, r2, s1, s2] = [readingOf(a), readingOf(b), senseOf(a), senseOf(b)];
    if (r1 && r2 && r1 !== r2) return false;
    if (!s1 || !s2 || s1 === s2) return true;
    if (HAN.test(s1 + s2)) return s1.includes(s2) || s2.includes(s1);
    const words = new Set(s1.split(" "));
    return s2.split(" ").some((w) => words.has(w) && !FILLER.has(w));
  }

  // Changes from one word list to the next, or null when the full list is safer.
  function vocabDelta(before, after) {
    const index = (list) => new Map(list.map((c) => [cardKey(c), JSON.stringify(c)]));
    const a = index(before), b = index(after);
    if (a.size !== before.length || b.size !== after.length) return null; // two cards with one key
    const set = after.filter((c) => a.get(cardKey(c)) !== JSON.stringify(c));
    if (set.length > 20) return null;
    const delta = { set, del: [...a.keys()].filter((key) => !b.has(key)) };
    // A word that returns to its old place (undo) needs the full list to keep the order.
    return applyVocabDelta(before, delta).every((c, i) => cardKey(c) === cardKey(after[i])) ? delta : null;
  }

  function applyVocabDelta(list, { set = [], del = [] }) {
    const gone = new Set(del), changed = new Map((Array.isArray(set) ? set : []).map((c) => [cardKey(c), c]));
    const out = list.filter((c) => !gone.has(cardKey(c))).map((c) => {
      const next = changed.get(cardKey(c));
      if (next) changed.delete(cardKey(c));
      return next || c;
    });
    return [...changed.values(), ...out];
  }

  // The one choice between the word of the line and the answer of the lookup. Both screens and Anki use it.
  // The line comes first. The lookup fills a missing reading, or replaces pinyin from the dictionary.
  function wordView(word, answer) {
    const w = word.w || word.term || "";
    const text = (v) => (typeof v === "string" ? v : "");
    const about = answer && (!answer.word || answer.word === w) ? answer : {};
    // The answer knows that this は is a particle, and the line did not say it.
    const particle = /[はへを]$/u.test(w) && /particle|partícula|助詞|助词/i.test(about.partOfSpeech || "");
    const own = !word.local && !(particle && about.reading) && (word.r || word.reading || word.k);
    const from = !own && about.reading ? about : word;
    const dict = from.dict && typeof from.dict === "object" ? from.dict : {};
    // The dictionary knows the form of the word. Without it, the model says one.
    const formed = [word.dict, answer?.dict].find((d) => text(d?.form));
    const form = formed?.form || text(word.b) || text(answer?.base);
    const view = { w, r: text(from.r) || text(from.reading), k: text(from.k) || text(about.kana), n: text(from.n) || text(from.readingNumbered),
      local: from === word && !!word.local, form: form === w ? "" : form, formKana: form === answer?.base ? text(answer.baseKana) : "",
      grammar: Array.isArray(formed?.grammar) ? formed.grammar : [],
      readings: Array.isArray(dict.readings) ? dict.readings.filter((r) => typeof r === "string" && r) : [] };
    // The field that the dictionary disputes: pinyin or romaji (r), or kana (k).
    view.field = view.k && (dict.field === "k" || !view.r) ? "k" : "r";
    return view;
  }

  // The reading that a card keeps: pinyin, kana or romaji. A missing one stays a gap: kana and romaji never mix.
  function cardReading(view, aids) {
    if (view.n || !(HAN.test(view.w) || KANA.test(view.w))) return view.r || view.k;
    if (aids?.ja === "romaji") return view.r;
    if (aids?.ja !== "furigana") return view.r || view.k;
    if (view.k || HAN.test(view.w)) return view.k;
    return (/^(?:wa|e|o)$/.test(view.r) && { "は": "わ", "へ": "え", "を": "お" }[view.w]) || view.w;
  }

  // If the disputed field is not the one on the card, show both sides of it.
  function disputed(view, aids) {
    const listed = view.readings.join(" / "), given = view[view.field];
    const hidden = aids?.ja === "furigana" && !view.n && /[a-z]/i.test(given);
    return listed && !hidden && view.field !== (view.r ? "r" : "k") ? `${given} ≠ ${listed}` : listed;
  }

  // The lookup explains the word. Only the captured region supplies the example and its media.
  function gameCard(word, region, entry, answer, { aids, history = [] } = {}) {
    const detail = answer && (!answer.word || answer.word === (word.w || word.term)) ? answer : {};
    const sourceAt = word.sourceAt ?? entry.at;
    const source = sourceAt === entry.at ? entry : history.find((e) => e.at === sourceAt);
    const view = wordView(word, detail);
    const views = (region.words || []).map((w) => (w === word ? view : wordView(w)));
    // A sentence keeps its spelling (は), a single particle shows its sound (わ).
    const inLine = (v) => (aids?.ja === "furigana" && !v.n && KANA.test(v.w) && !v.k ? v.w : cardReading(v, aids) || v.w) + (disputed(v, aids) && ` (≠ ${disputed(v, aids)})`);
    const exampleReading = views.map(inLine).join(" ");
    return {
      term: view.w, meaning: detail.meaning || word.g || word.meaning || "", sense: word.g || "",
      reading: cardReading(view, aids), localReading: view.local,
      dictReading: disputed(view, aids), dictForm: view.form,
      partOfSpeech: detail.partOfSpeech || word.partOfSpeech || "",
      example: region.original, exampleTr: region.translation,
      exampleReading: exampleReading === views.map((v) => v.w).join(" ") ? "" : exampleReading,
      note: detail.note || region.note || "",
      lang: entry.src === "auto" ? entry.data.detectedLanguage : entry.src,
      entryAt: sourceAt, screenshot: source?.thumb || "",
      audioText: region.original || view.w, audioVoice: entry.audioVoice || "",
    };
  }

  function normalizeCard(raw) {
    const v = raw && typeof raw === "object" ? raw : {};
    const card = {
      term: cleanStr(v.term, 120),
      meaning: cleanStr(v.meaning, 400),
      reading: cleanStr(v.reading, 120),
      partOfSpeech: cleanStr(v.partOfSpeech, 60),
      example: cleanStr(v.example || v.sentence, 600, { keepNewlines: true }),
      exampleTr: cleanStr(v.exampleTr || v.translation, 600, { keepNewlines: true }),
      note: cleanStr(v.note || v.notes, 400, { keepNewlines: true }),
      lang: cleanStr(v.lang || v.language, 40),
      at: Number(v.at) || Date.now(),
    };
    if (v.sense) card.sense = cleanStr(v.sense, 120);
    if (v.exampleReading) card.exampleReading = cleanStr(v.exampleReading, 1200);
    if (v.dictReading) card.dictReading = cleanStr(v.dictReading, 120);
    if (v.dictForm) card.dictForm = cleanStr(v.dictForm, 120);
    if (v.localReading === true && card.reading) card.localReading = true;
    const thumb = validThumb(v.screenshot);
    if (thumb) card.screenshot = thumb;
    if (v.audioText) card.audioText = cleanStr(v.audioText, 600);
    if (v.audioVoice) card.audioVoice = cleanStr(v.audioVoice, 60);
    return card;
  }

  // A later lookup corrects the saved card of the same line if its pinyin was missing or local.
  // Returns the new list, or null when there is nothing to correct.
  function correctCard(cards, item) {
    if (!item?.reading || item.localReading) return null;
    const at = cards.findIndex((v) => v.example === item.example && (v.localReading || !v.reading) && sameCard({ ...v, reading: "" }, item));
    if (at < 0 || cards.some((v, i) => i !== at && sameCard(v, item))) return null;
    const { localReading, dictReading, ...card } = cards[at];
    return cards.map((v, i) => (i === at ? normalizeCard({ ...card, reading: item.reading, dictReading: item.dictReading,
      dictForm: item.dictForm || card.dictForm, exampleReading: item.exampleReading || card.exampleReading }) : v));
  }

  // A disputed reading always travels with the dictionary's one.
  const fullReading = (v, label = "dictionary") => (v.reading === v.term ? "" : v.reading || "") + (v.dictReading ? ` (${label}: ${v.dictReading})` : "");

  const formNote = (v) => (v.dictForm ? `${v.term} → ${v.dictForm}` : "");

  // Enforces thumbnail storage budgets while preserving EVERY saved text card (including legacy lists >200 items).
  function capVocab(list, { maxThumbCards = MAX_THUMB_CARDS, maxTotalThumbChars = MAX_TOTAL_THUMB_CHARS } = {}) {
    const out = [];
    let thumbCount = 0;
    let thumbChars = 0;
    for (const item of Array.isArray(list) ? list : []) {
      const c = normalizeCard(item);
      if (!c.term) continue;
      if (c.screenshot) {
        if (thumbCount >= maxThumbCards || thumbChars + c.screenshot.length > maxTotalThumbChars) {
          delete c.screenshot;
        } else {
          thumbCount++;
          thumbChars += c.screenshot.length;
        }
      }
      out.push(c);
    }
    return out;
  }

  function stripScreenshots(list) {
    return (Array.isArray(list) ? list : []).map((v) => {
      const c = { ...v };
      delete c.screenshot;
      return c;
    });
  }

  // ---- Base64 / data URL helpers
  function base64ToBytes(b64) {
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function parseDataUrl(url) {
    const m = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(url || ""));
    if (!m) return null;
    const mime = m[1].toLowerCase();
    const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg";
    return { mime, ext, base64: m[2], bytes: base64ToBytes(m[2]) };
  }

  // ---- Anki TSV formatting & escaping
  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function tsvCell(s, { html = true } = {}) {
    const cleaned = String(s == null ? "" : s).replace(/\t+/g, " ");
    if (!html) return cleaned.replace(/[\r\n]+/g, " ").trim();
    return escapeHtml(cleaned).replace(/\r\n|\r|\n/g, "<br>").trim();
  }

  // Classic 2-column plain TSV (backward compatible; quotes leading '#' so Anki won't skip row as a comment)
  function formatPlainTsv(cards) {
    const f = (s) => String(s || "").replace(/[\t\r\n]+/g, " ").trim();
    return (Array.isArray(cards) ? cards : []).map((v) => {
      let front = f((v.term || "") + (fullReading(v) && " (" + fullReading(v) + ")"));
      if (front.startsWith("#")) front = '"' + front.replace(/"/g, '""') + '"';
      const back = f((v.meaning || "") + (v.partOfSpeech ? " [" + v.partOfSpeech + "]" : "") + (v.dictForm ? " (" + formNote(v) + ")" : "") + (v.example ? " — " + v.example + (v.exampleReading ? " (" + v.exampleReading + ")" : "") + (v.exampleTr ? " = " + v.exampleTr : "") : ""));
      return [front, back].join("\t");
    }).join("\n");
  }

  // Rich 8-column Anki TSV with #separator:tab & #html:true headers and media references.
  function formatAnkiTsv(cards, { includeHeaders = true, mediaByIndex = new Map() } = {}) {
    const lines = [];
    if (includeHeaders) {
      lines.push("#separator:tab");
      lines.push("#html:true");
      lines.push("#columns:Expression\tReading\tMeaning\tSentence\tTranslation\tNotes\tImage\tAudio");
    }
    const list = Array.isArray(cards) ? cards : [];
    list.forEach((raw, idx) => {
      const v = normalizeCard(raw);
      const m = mediaByIndex.get(idx) || {};
      const meaning = v.meaning + (v.partOfSpeech ? ` [${v.partOfSpeech}]` : "");
      const imgTag = m.image ? `<img src="${escapeHtml(m.image)}">` : "";
      const audioTag = m.audio ? `[sound:${m.audio}]` : "";
      let expr = tsvCell(v.term);
      // Escape leading '#' as an HTML entity so Anki's importer never skips the card as a comment/directive line.
      if (expr.startsWith("#")) expr = "&#35;" + expr.slice(1);
      lines.push([
        expr,
        tsvCell(fullReading(v)),
        tsvCell(meaning),
        tsvCell(v.example) + (v.exampleReading ? "<br>" + tsvCell(v.exampleReading) : ""),
        tsvCell(v.exampleTr),
        tsvCell([formNote(v), v.note].filter(Boolean).join("\n")),
        imgTag,
        audioTag,
      ].join("\t"));
    });
    return lines.join("\n") + "\n";
  }

  function mediaPrefix(card, idx) {
    const slug = String(card.at || idx + 1).replace(/[^0-9a-z]/gi, "").slice(-8);
    return `openemulingo-${String(idx + 1).padStart(3, "0")}-${slug}`;
  }

  // Builds deck.tsv + screenshots + optional fetched TTS WAV files bundled into an uncompressed ZIP.
  async function buildAnkiBundle(cards, { fetchAudio = null } = {}) {
    const list = (Array.isArray(cards) ? cards : []).map(normalizeCard).filter((c) => c.term);
    const mediaByIndex = new Map();
    const mediaFiles = [];

    for (let i = 0; i < list.length; i++) {
      const card = list[i];
      const prefix = mediaPrefix(card, i);
      const refs = {};
      if (card.screenshot) {
        const parsed = parseDataUrl(card.screenshot);
        if (parsed) {
          const name = prefix + parsed.ext;
          refs.image = name;
          mediaFiles.push({ name, data: parsed.bytes, base64: parsed.base64, mime: parsed.mime });
        }
      }
      if (typeof fetchAudio === "function") {
        const speechText = card.audioText || card.example || card.term;
        if (speechText) {
          try {
            const got = await fetchAudio({ text: speechText, voice: card.audioVoice || "", language: card.lang || "" });
            if (got && got.bytes && got.bytes.length) {
              const ext = got.type === "audio/mpeg" ? ".mp3" : got.type === "audio/ogg" ? ".ogg" : ".wav";
              const name = prefix + ext;
              refs.audio = name;
              mediaFiles.push({ name, data: toBytes(got.bytes), base64: bytesToBase64(toBytes(got.bytes)), mime: got.type || "audio/wav" });
            }
          } catch {}
        }
      }
      if (refs.image || refs.audio) mediaByIndex.set(i, refs);
    }

    const tsv = formatAnkiTsv(list, { includeHeaders: true, mediaByIndex });
    const zip = createZip([{ name: "deck.tsv", data: encodeUtf8(tsv) }, ...mediaFiles.map((f) => ({ name: f.name, data: f.data }))]);
    return { tsv, media: mediaFiles, mediaByIndex, zip, count: list.length };
  }

  // ---- Optional AnkiConnect push (version 6; opt-in only)
  function buildAnkiConnectNote(raw, { deck = DEFAULT_DECK, model = DEFAULT_MODEL, image = "", audio = "" } = {}) {
    const v = normalizeCard(raw);
    const frontParts = [`<b>${escapeHtml(v.term)}</b>`];
    if (fullReading(v)) frontParts.push(`<div class="reading">${escapeHtml(fullReading(v))}</div>`);
    if (v.example) frontParts.push(`<div class="sentence">${escapeHtml(v.example)}</div>`);
    if (v.exampleReading) frontParts.push(`<div class="reading">${escapeHtml(v.exampleReading)}</div>`);
    if (image) frontParts.push(`<div><img src="${escapeHtml(image)}"></div>`);
    if (audio) frontParts.push(`[sound:${audio}]`);

    const backParts = [];
    if (v.meaning || v.partOfSpeech) {
      backParts.push(`<div>${escapeHtml(v.meaning)}${v.partOfSpeech ? ` <i>[${escapeHtml(v.partOfSpeech)}]</i>` : ""}</div>`);
    }
    if (v.dictForm) backParts.push(`<div>${escapeHtml(formNote(v))}</div>`);
    if (v.exampleTr) backParts.push(`<div class="translation">${escapeHtml(v.exampleTr)}</div>`);
    if (v.note) backParts.push(`<div class="note">${escapeHtml(v.note)}</div>`);

    return {
      deckName: String(deck || DEFAULT_DECK).trim() || DEFAULT_DECK,
      modelName: String(model || DEFAULT_MODEL).trim() || DEFAULT_MODEL,
      fields: {
        Front: frontParts.join("<br>"),
        Back: backParts.join("<br>") || escapeHtml(v.meaning || v.term),
      },
      options: { allowDuplicate: false },
      tags: ["openemulingo", ...(v.lang ? [v.lang.toLowerCase().replace(/[^a-z0-9]+/g, "-")] : [])],
    };
  }

  async function ankiConnectCall(url, action, params, fetchImpl) {
    let r;
    try {
      r = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, version: 6, params }),
      });
    } catch {
      throw Object.assign(
        new Error("Could not reach AnkiConnect at " + url + ". Open Anki with AnkiConnect enabled, add this origin to webCorsOriginList, or use Export Anki (.zip)."),
        { code: "ankiconnect_unreachable" },
      );
    }
    if (!r.ok) throw Object.assign(new Error("AnkiConnect HTTP " + r.status), { code: "ankiconnect_http", status: r.status });
    const j = await r.json().catch(() => null);
    if (!j || typeof j !== "object") throw Object.assign(new Error("Invalid response from AnkiConnect"), { code: "ankiconnect_bad_response" });
    if (j.error) throw Object.assign(new Error(String(j.error)), { code: /duplicate/i.test(String(j.error)) ? "duplicate" : "ankiconnect_error" });
    return j.result;
  }

  async function pushToAnkiConnect(cards, { url = DEFAULT_ANKICONNECT_URL, deck = DEFAULT_DECK, model = DEFAULT_MODEL, fetchImpl = fetch, fetchAudio = null } = {}) {
    const endpoint = String(url || DEFAULT_ANKICONNECT_URL).trim();
    const targetDeck = String(deck || DEFAULT_DECK).trim() || DEFAULT_DECK;
    const targetModel = String(model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    const list = (Array.isArray(cards) ? cards : []).map(normalizeCard).filter((c) => c.term);
    if (!list.length) return { added: 0, duplicates: 0, failed: 0, errors: [], mediaStored: 0, hasError: false };

    // Verify the target note type exists BEFORE creating decks or uploading media (zero orphaned media files).
    const models = await ankiConnectCall(endpoint, "modelNames", {}, fetchImpl);
    if (Array.isArray(models) && !models.includes(targetModel)) {
      throw Object.assign(
        new Error(`Anki note type "${targetModel}" was not found. Available: ${models.slice(0, 8).join(", ") || "none"}.`),
        { code: "ankiconnect_model_missing" },
      );
    }

    // Ensure the target deck exists idempotently BEFORE uploading any media so failures don't leave orphaned media files.
    await ankiConnectCall(endpoint, "createDeck", { deck: targetDeck }, fetchImpl);

    const bundle = await buildAnkiBundle(list, { fetchAudio });
    for (const m of bundle.media) {
      await ankiConnectCall(endpoint, "storeMediaFile", { filename: m.name, data: m.base64 }, fetchImpl);
    }

    let added = 0;
    let duplicates = 0;
    let failed = 0;
    const errors = [];
    for (let i = 0; i < list.length; i++) {
      const refs = bundle.mediaByIndex.get(i) || {};
      const note = buildAnkiConnectNote(list[i], { deck: targetDeck, model: targetModel, image: refs.image || "", audio: refs.audio || "" });
      try {
        await ankiConnectCall(endpoint, "addNote", { note }, fetchImpl);
        added++;
      } catch (e) {
        if (e.code === "ankiconnect_unreachable") throw e;
        if (e.code === "duplicate") duplicates++;
        else { failed++; errors.push(e.message); }
      }
    }
    return { added, duplicates, failed, errors, mediaStored: bundle.media.length, hasError: failed > 0 };
  }

  function formatAnkiConnectStatus(res, labels = {}) {
    const vars = {
      added: res.added || 0,
      dup: res.duplicates || 0,
      failed: res.failed || 0,
      err: (res.errors && res.errors[0]) || "",
    };
    const isErr = Boolean(res.failed > 0);
    const tpl = isErr
      ? (labels.partial || "AnkiConnect: {added} added, {dup} duplicates, {failed} failed ({err}).")
      : (labels.done || "AnkiConnect: {added} added, {dup} duplicates.");
    let message = tpl;
    for (const k of Object.keys(vars)) message = message.replaceAll("{" + k + "}", String(vars[k]));
    return { message, isErr };
  }

  return {
    MAX_THUMB_CARDS, MAX_THUMB_CHARS, MAX_TOTAL_THUMB_CHARS,
    DEFAULT_ANKICONNECT_URL, DEFAULT_DECK, DEFAULT_MODEL,
    crc32, createZip, cardKey, sameCard, sameReading, vocabDelta, applyVocabDelta, readingKey, wordView, cardReading, disputed, gameCard, normalizeCard, correctCard, fullReading, capVocab, stripScreenshots, validThumb, parseDataUrl, base64ToBytes, bytesToBase64,
    escapeHtml, tsvCell, formatPlainTsv, formatAnkiTsv, buildAnkiBundle,
    buildAnkiConnectNote, pushToAnkiConnect, formatAnkiConnectStatus,
  };
});
