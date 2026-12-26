# Chinese and Japanese accuracy on the browser GBA emulator

Part B of [issue 12](https://github.com/mathdevie/OpenEmuLingo/issues/12), measured at `d21a607`. The owner requested real games first and narrowed the scope during the initial scan. This report covers the final 12-file shortlist. No ROMs, saves, captures, transcripts, model output or keys are included. The private references were read from enlarged captures and checked against all 21 images by a second model before inference.

## Compatibility

The inventory had 269 GBA files in the supplied folder and one additional Japanese game. The archive was byte-identical after decompression to the loose file. File names and cartridge codes were used to shortlist candidates. Languages below come from the opening dialogue. Multiple builds share cartridge codes, so each ran from a copy in its own browser context. Every file contained the same FLASH1M_V103 marker.

| Build or label | Code | Observed language | Text box | FPS at 1× |
| --- | --- | --- | --- | ---: |
| Emerald ChS20120719 | BPEE | Simplified Chinese | wide green | 59.9 |
| Emerald ChS2.4 | BPEJ | Simplified Chinese | narrow green, condensed glyphs | 60.0 |
| Emerald +Chi (no suffix) | BPEE | Simplified Chinese | plain white | 60.0 |
| Leaf Green ChS t2 | BPEE | Simplified Chinese | wide green, Emerald opening | 59.9 |
| Digimon Adventure | BPEE | Simplified Chinese | dark border | 59.0 |
| Flora Sky ChS2.2 | BPEE | Simplified Chinese | green border | 60.0 |
| Resolute Beta 1 ChS | BPEE | Simplified Chinese | blue border | 59.9 |
| FireRed Rev 1 | BPRJ | Japanese | rounded blue | 60.0 |
| Emerald J | BPEJ | Japanese | compact green | 58.9 |
| Emerald +ChS (no version) | BPEJ | Japanese | compact green | 59.0 |
| Altair a1 | BPEJ | Japanese | compact green | 59.9 |
| Flora Sky ChS20140210 | BPEE | unknown | illegal instruction at startup | — |

The smoke test loaded copies via the app's file input in Chrome and used a virtual standard gamepad. It advanced 1,428 frames with scripted input, then measured the normal frame loop over about one second after warmup. These are brief samples on the Mac. All 11 playable builds had nonzero Web Audio output. Their IndexedDB save states produced identical frames three steps after restoration. A separate disposable 128 KiB flash buffer survived an emulator reset byte for byte on all 11. That storage check cannot establish whether a game's own save routine works.

The two Japanese titles in the detailed test and ChS20120719 offered a saved game after restarting. ChS2.4 reported a save failure, wrote no persistent save and had no Continue option on restart. Its app save state still worked. Native saves on the remaining titles were not tested.

All 11 opening text boxes fit the lower crop (native rows 99–159). The upper choices and status panel in C07 and C09 fall outside it. Use full screen for menus. No physical handheld, long-run performance or different save technology was tested.

## Accuracy protocol

* C01–C10 are ChS20120719, C11–C15 are ChS2.4. J01–J03 repeat FireRed captures 05, 06 and 14 from issue 11. J04–J06 use Japanese Emerald. The two Chinese fonts and the two Japanese fonts differ in spacing or width.
* Full 720×480 PNGs went through the app's translation route with the source language specified, English output and learning aids on. No translations were cached. The default went first. The comparison used the same PNG bytes for eight Chinese and two Japanese screens. Times include the local HTTP round trip and normalization.
* Character accuracy is one minus total Levenshtein edits divided by reference length. Count letters and digits after NFKC, dropping spacing, punctuation and icons. Count all UI regions. Also report an exact screen check retaining punctuation after width and whitespace normalization. Punctuation code points are conventional transcriptions of bitmap glyphs.
* Exact split requires the entire ordered list of reference tokens, ignoring punctuation. Short expressions can be useful even when they differ from that list. A missing region fails any affected screen check. Reading and English meaning were reviewed separately from segmentation.
* Reading passes require coverage of the whole screen. For Chinese, compare tone-marked pinyin per reference Han character, ignoring case and syllable spacing. Allow contextual tone changes and the full or neutral directional suffix. Use the reviewed mainland neutral-tone and name readings for scoring. Latin initials, digits and the clock are excluded from pinyin. For Japanese, check the Hepburn reading against the kana, including particle pronunciation. Long vowels may be spelled out. None of the six Japanese references require kanji readings.
* Meaning requires names, grammatical intent and significant distinctions to survive. Localized names and sentence fragments are fine where the source permits them. These are human-style judgments from model review on a small, deliberately varied set, with one sample per model and screen.

## Results

[Per-screen measurements](metrics.csv) use 1 for pass and 0 for fail. Empty pinyin columns apply to Japanese. The matched set was C02, C03, C05, C08–C11, C14, J02 and J05. The two models were gemini-3.5-flash-lite and gemini-3.8-flash.

| Sample | Character edits / length | Exact content | With punctuation | Exact split | Reading | Meaning | Median / max, seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lite, Chinese | 13/279 | 13/15 | 10/15 | 6/15 | 10/15 | 11/15 | 1.972 / 2.195 |
| Lite, Japanese | 2/128 | 5/6 | 5/6 | 0/6 | 2/6 | 5/6 | 1.519 / 1.801 |
| Lite, matched | 5/210 | 8/10 | 8/10 | 2/10 | 4/10 | 7/10 | 1.973 / 2.127 |
| Flash, matched | 0/210 | 10/10 | 9/10 | 2/10 | 9/10 | 9/10 | 9.455 / 15.155 |

Lite supplied correct aligned pinyin for 249/271 characters overall. On the matched Chinese subset Lite scored 141/153 and Flash scored 144/153. Nine missing readings on both models were in the same status panel. Word grouping differed frequently on both models, especially around particles, compound terms and inflected forms.

### Discrepancies by screen

| Screens | Observation |
| --- | --- |
| C03 | Both English translations collapsed a full name and its abbreviation into one term. Lite split the name and glossed its first half literally. Flash attached an aspect marker to the verb. |
| C04 | Lite changed a description of a completed change into an instruction. |
| C05 | Both grouped a negation and copula. Flash also joined the opening phrase. |
| C07 | Lite returned no regions for a choice menu and question. This screen was outside the paired set. |
| C08 | Lite replaced the player initials and final particle with three unrelated characters and invented a name. Both grouped a directional complement, and Flash grouped a modifier with its particle. |
| C09 | Both read the menu numbers and translated the status block but supplied no tokens for its eight reference items. |
| C10 | Lite gave the last syllable of the luggage term a full third tone. Flash grouped the possessive. |
| C11 | Lite gave the last syllable of a name fourth tone instead of the reference third tone and grouped a title. Flash grouped the introduction. |
| C12, C13, C15 | Lite changed punctuation. It also joined a number and classifier on C13 and a verb and directional complement on C15. |
| C14 | Both grouped an adverb with a verb and an aspect marker with a verb. Flash changed periods and joined two more modifier groups. |
| J01 | Lite attached the directional particle to a noun and read it literally. |
| J02 | Lite inserted a small kana in a name and dropped a kana in a pronoun. The English name, readings, and quotation gloss were wrong. It joined the possessive, topic, pronoun group and quotation particle. Flash recovered the text and name, though its English fragment was awkward. |
| J03 | Lite used keyboard-style romanization for the object particle and grouped the contracted verb and the ending. |
| J04 | Lite joined the possessive and topic particles to nouns. |
| J05 | Both grouped the topic particle and verb endings. Lite also grouped the title and read the topic particle literally. |
| J06 | Lite joined the verb and listing suffix. |

### Voice and tutor

Two Mandarin requests using gemini-3.8-flash-lite-tts and Kore returned non-silent WAVs, played to completion in a browser and replayed byte-for-byte from cache. Generation took 1.483 and 1.643 seconds. The two tutor requests took 0.735 and 0.744 seconds. Both selected the correct reading. Only one explanation was fully correct, since the other introduced an unrelated character into the word analysis.

The total was 35 outbound calls, including 21 baseline translations, 10 comparisons, two voice generations and two tutor answers. The server was local to the Mac and shut down after the run. There were no retries. The voice replays were cache-only.

**Recommendation.** Keep Lite as the default for interactive play. Use Flash for names and uncertain readings before studying or saving a word. It corrected both name errors on the matched screens at roughly 4.8 times the median wait. The small matched sample does not establish a general accuracy rate, and the empty choice screen was never tested on Flash.
