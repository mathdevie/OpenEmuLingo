# Optional dictionary checks

Design only. No dictionary files, lookup service or runtime downloads are included.

## Local check

Build a separate, versioned SQLite index per language offline. Stream source records into
a temporary database, test it and atomically replace the last known good version. The local
Node server would open it read-only on first lookup. Batch distinct tokens for one screen
in one request. Keep the emulator usable if the index is missing, outdated or slow.
No screenshots, game lines or keys go to a dictionary website.

- **Chinese** — Index both CC-CEDICT headwords. Compare NFC pinyin as syllables with
  numbered tones, normalizing case, ü/v/u: and neutral 0/5. Keep multiple pronunciations.
  Treat sandhi and erhua as possible contextual variants.
- **Japanese** — Use the Japanese/English JMdict file. Index written forms and kana, respecting
  [reading and sense restrictions](https://www.edrdg.org/jmdict/jmdict_dtd_h.html)
  (`re_restr`, `re_nokanji`, `stagk`, `stagr`). Compare kana after width and script
  normalization. Try a dictionary form only with a compatible inflection and part of speech.
  Keep particle pronunciation distinct from spelling.

In the expanded word card show **Reading listed** for an allowed pair, **Check reading**
for a known spelling with a different reading, or **Unverified** for unknowns, possible names
and ambiguous analyses. Show alternatives, source and edition on tap. A listed reading alone
cannot validate a meaning. Never silently change a capture, saved reading or audio.
In Original first mode, wait until the learner reveals the meaning.

## Size and latency budget

These are planning estimates for a readings-only index, excluding glosses and raw source files.
At roughly 100 bytes per indexed spelling/reading pair including lookup overhead, budget
15–30 MB for 150–300k Chinese pairs and 30–60 MB for 300–600k Japanese pairs.
Cap the SQLite page cache at 4 MiB per open file and keep at most 1 MiB of recent results.
Measure actual process memory separately from the OS file cache. Aim for zero startup load,
under 200 ms for a cold first batch and under 30 ms warm at p95. Before shipping, measure
file size, RSS change and 100 batches of 40 words on the host. Include LAN time separately.

## Distribution and maintenance

- Credit CC-CEDICT contributors and link the [MDBG release and terms](https://www.mdbg.net/chinese/dictionary?page=cc-cedict).
- Credit JMdict, James William Breen and the Electronic Dictionary Research and Development
  Group. Include the [project documentation](https://www.edrdg.org/jmdict/j_jmdict.html)
  and [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) with the package. Acknowledge
  sources in docs, publicity, a permanent Sources view and each dictionary display. Provide
  a monthly refresh process. Check separate rights before adding other translation languages.
- Both sources above specify [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Preserve notices and attribution, link the licence, date each source and describe changes.
  Distribute adapted indexes separately under the same licence without additional restrictions.
  Include applicable credits and terms with exported dictionary material.

Before release, test synthetic homographs, restricted readings, inflections, missing files
and stale editions. Verify that disagreement markers remain accessible without color and
that choosing a different reading requires explicit confirmation.
