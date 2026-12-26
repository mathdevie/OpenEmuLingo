# Chinese and Japanese accuracy on the browser GBA emulator

Part B of [issue 12](https://github.com/mathdevie/OpenEmuLingo/issues/12), measured at `d21a607`. The compatibility sample covered 12 games. No ROMs, saves, captures, transcripts, model output or keys are included. The private references were read from enlarged captures and checked against all 21 images by a second model before inference.

## Compatibility

Languages were checked in opening dialogue. Each test ran in a separate browser context. All samples used the same flash save type.

| Sample | Text box or startup result | FPS at 1× |
| --- | --- | ---: |
| Chinese game A | wide green | 59.9 |
| Chinese game B | narrow green, condensed glyphs | 60.0 |
| Chinese game C | plain white | 60.0 |
| Chinese game D | wide green | 59.9 |
| Chinese game E | dark border | 59.0 |
| Chinese game F | green border | 60.0 |
| Chinese game G | blue border | 59.9 |
| Japanese game A | rounded blue | 60.0 |
| Japanese game B | compact green | 58.9 |
| Japanese game C | compact green | 59.0 |
| Japanese game D | compact green | 59.9 |
| Unknown game A | illegal instruction at startup | — |

The smoke test loaded copies via the app's file input in Chrome and used a virtual standard gamepad. It advanced 1,428 frames with scripted input, then measured the normal frame loop over about one second after warmup. These are brief samples on the Mac. All 11 playable builds had nonzero Web Audio output. Their IndexedDB save states produced identical frames three steps after restoration. A separate disposable 128 KiB flash buffer survived an emulator reset byte for byte on all 11. That storage check cannot establish whether a game's own save routine works.

Native saves survived restart on Chinese game A and Japanese games A and B. Chinese game B failed the native save test but its app save state worked. Other native saves were untested.

All 11 opening text boxes fit the lower crop (native rows 99–159). The crop missed UI regions on C07 and C09. No physical handheld, long-run performance or different save technology was tested.

## Accuracy protocol

* C01–C10 and C11–C15 correspond to Chinese games A and B (Simplified Chinese). J01–J03 and J04–J06 correspond to Japanese games A and B. Each pair uses different fonts.
* Full 720×480 PNGs went through the app's translation route with the source language specified, English output and learning aids on. No translations were cached. The default went first. The comparison used the same PNG bytes for eight Chinese and two Japanese screens. Times include the local HTTP round trip and normalization.
* Character accuracy is one minus total Levenshtein edits divided by reference length. Count letters and digits after NFKC, dropping spacing, punctuation and icons. Count all UI regions. Also report an exact screen check retaining punctuation after width and whitespace normalization. Punctuation code points are conventional transcriptions of bitmap glyphs.
* Exact split requires the entire ordered list of reference tokens, ignoring punctuation. Short expressions can be useful even when they differ from that list. A missing region fails any affected screen check. Reading and English meaning were reviewed separately from segmentation.
* Reading passes require coverage of the whole screen. For Chinese, compare tone-marked pinyin per reference Han character, ignoring case and syllable spacing. Allow contextual tone changes and the full or neutral directional suffix. Use the reviewed mainland neutral-tone and name readings for scoring. Latin letters and digits are excluded from pinyin. For Japanese, check the Hepburn reading against the kana, including particle pronunciation. Long vowels may be spelled out. None of the six Japanese references require kanji readings.
* Meaning requires names, grammatical intent and significant distinctions to survive. Localized names and sentence fragments are fine where the source permits them. These are human-style judgments from model review on a small, deliberately varied set, with one sample per model and screen.

## Results

[Per-screen measurements](metrics.csv) use 1 for pass and 0 for fail. Empty pinyin columns apply to Japanese. The matched set was C02, C03, C05, C08–C11, C14, J02 and J05. The two models were gemini-3.5-flash-lite and gemini-3.8-flash.

| Sample | Character edits / length | Exact content | With punctuation | Exact split | Reading | Meaning | Median / max, seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lite, Chinese | 13/279 | 13/15 | 10/15 | 6/15 | 9/15 | 11/15 | 1.972 / 2.195 |
| Lite, Japanese | 2/128 | 5/6 | 5/6 | 0/6 | 2/6 | 5/6 | 1.519 / 1.801 |
| Lite, matched | 5/210 | 8/10 | 8/10 | 2/10 | 4/10 | 7/10 | 1.973 / 2.127 |
| Flash, matched | 0/210 | 10/10 | 9/10 | 2/10 | 9/10 | 9/10 | 9.455 / 15.155 |

Lite supplied correct aligned pinyin for 248/271 characters overall. On the matched Chinese subset Lite scored 141/153 and Flash scored 144/153. Nine missing readings on both models were in one UI region. Word grouping differed frequently on both models, especially around particles, compound terms and inflected forms.

**Correction, 2026-12-26.** The first version missed one wrong tone on C13. The Lite figures for Chinese were 249/271 characters and 10/15 screens. They are now 248/271 and 9/15. C13 is not in the matched set, so those rows do not change.

### Error types

| Screens | Error types |
| --- | --- |
| C03 | Name translation, segmentation, gloss |
| C04 | Grammatical intent |
| C05 | Segmentation |
| C07 | Empty result |
| C08 | Character substitution, invented name, segmentation |
| C09 | Missing tokens and readings (8 items) |
| C10, C11 | Tone, segmentation |
| C12, C15 | Punctuation, segmentation |
| C13 | Tone, punctuation, segmentation |
| C14 | Segmentation, punctuation |
| J01 | Particle reading, segmentation |
| J02 | Kana insertion and deletion, name translation, reading, gloss, segmentation |
| J03 | Particle reading, segmentation |
| J04 | Segmentation |
| J05 | Segmentation, particle reading |
| J06 | Segmentation |

### Voice and tutor

Two Mandarin requests using gemini-3.8-flash-lite-tts and Kore returned non-silent WAVs, played to completion in a browser and replayed byte-for-byte from cache. Generation took 1.483 and 1.643 seconds. The two tutor requests took 0.735 and 0.744 seconds. Both selected the correct reading. Only one explanation was fully correct, since the other introduced an unrelated character into the word analysis.

The total was 35 outbound calls, including 21 baseline translations, 10 comparisons, two voice generations and two tutor answers. The server was local to the Mac and shut down after the run. There were no retries. The voice replays were cache-only.

**Recommendation.** Keep Lite as the default for interactive play. Use Flash for names and uncertain readings before studying or saving a word. It corrected both name errors on the matched screens at roughly 4.8 times the median wait. The small matched sample does not establish a general accuracy rate, and the empty choice screen was never tested on Flash.
