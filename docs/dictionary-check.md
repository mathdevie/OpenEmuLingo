# Optional dictionary checks

The model gives the readings. Offline dictionaries can check them on the server and link a
Japanese word to its dictionary form. No game text,
screenshot or key leaves the computer for this, and the app works the same without it.

## Install and update

MDBG does not permit scripted access to its site, so you download CC-CEDICT yourself. JMdict comes from
the current [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) release on GitHub.

1. In your browser, open [the CC-CEDICT page](https://www.mdbg.net/chinese/dictionary?page=cc-cedict)
   and download `cedict_1_0_ts_utf-8_mdbg.txt.gz`.
2. Build the indexes. You can do only one of them.

```bash
node scripts/build-dictionaries.cjs zh ~/Downloads/cedict_1_0_ts_utf-8_mdbg.txt.gz
node scripts/build-dictionaries.cjs ja
```

The compact indexes go in `.cache/dictionaries`, outside git. Do this again each month. A running server
uses a new index at the next translation. Delete the folder to remove the feature. Set `DICTIONARY_DIR`
to use another folder, or set it empty to switch the check off.

A build replaces an index only after all checks pass: the entry count that CC-CEDICT declares, the size and
SHA-256 of the GitHub release, and the finished index, which is read back. Downloads have a time and a
size limit. An index carries its own SHA-256. The server ignores a damaged one, writes one line in its log,
and translates as usual.

In a container, mount the folder read-only and set the variable:

```yaml
    environment:
      DICTIONARY_DIR: /dictionaries
    volumes:
      - ./.cache/dictionaries:/dictionaries:ro
```

## What the learner sees

The rule for all of this: **when the dictionary cannot decide, it shows nothing.** A missing link is better
than a wrong one.

- **The dictionary agrees, has no entry, or cannot decide:** nothing.
- **It disagrees:** the word gets one `≠`. The word card shows both readings, for example
  `AI: xiāng zǐ · Dictionary: xiāng zi`, in the form that differs (pinyin, tone numbers, kana or romaji).
  The model's reading is never changed. A saved card and its Anki export keep both.
- **The model gave no pinyin for a line:** the dictionary supplies it for words with one listed reading.
  Other words stay blank. When you tap a word, the lookup gives its reading and also corrects a card that
  you saved before.
- **A Japanese word stands in another form:** the word card shows one line, for example
  `食べました → 食べる · polite past`. There is no mark on the word. The saved card keeps both forms.
- **Sources**, in the menu and in the panel settings, shows the credits and the edition dates.

The game page, the panel and the Anki export use one function (`wordView` in `public/anki.js`), so they
show the same reading and the same dispute.

## Chinese rules

[CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) is indexed by Traditional and
Simplified headword. Any listed reading is accepted, also a surname. These are accepted too:

- tone changes of 一 and 不, and a third tone before another third tone, also when the next syllable is in
  the next word. On a key-word button the text of the line gives the next syllable.
- a neutral 一 or 不 after another word (听一听, 会不会), and a neutral second syllable in a doubled word
- a full or neutral tone on direction and place words such as 来, 去, 上 and 里, and on 个
- both spellings of 儿, and a Taiwan pronunciation unless the text is known to be Simplified
- the usual readings of 的, 了, 着, 得, 中, 和, 都, 还, 好, 会 and 看 inside a compound, because 都会 can be
  "city" (dū huì) or "can all" (dōu huì)
- in a word that is not a headword, every reading that a character has alone or in a word around it

Pinyin is supplied only for a word with one listed reading. It stays blank when another headword crosses
the word (会计 and 计算 in 会计算) or when the word can be two words, as above. The one exception is 中 at the end of
a label whose English translation says "in", "inside", "within" or "during".

The check cannot find a wrong reading that is listed for the same character, such as a name.

## Japanese rules

[JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) is indexed by kanji and
kana spelling, with its reading restrictions. The deinflection rules are from
[Yomitan](https://github.com/yomidevs/yomitan).

- A word that the model marks as a name, or explains by its own sound or by one capitalized word, is not
  checked at all.
- A given reading chooses the entry first: 入った read はいった is only from はいる.
- If only one dictionary form is possible, it is linked. If several are possible, the English meaning must
  clearly fit one of them. For other target languages, nothing is shown.
- われた can be from われる or from わる "can break". The meanings are too close, so nothing is shown. This also
  hides some clear cases, such as 開けた and 届けた.
- A particle is divided off only if the English meaning fits the word before it. なまえは "name" is linked to
  なまえ, but みずは without "water" can be a name.
- When a particle は or へ is written "ha" or "he" in romaji, the card shows the spoken form beside it.
- Kanji readings are compared for verbs and adjectives, and for longer nouns whose English meaning fits. A
  single kanji and number words are not compared: they have more readings than the dictionary lists.
- The grammar line starts with politeness, negation and tense. Forms with several meanings keep their
  Japanese name, for example `past, れる・られる` for 行かれた, which can be passive or honorific. If a part
  has no name, the line has no grammar.

Known limits: a wrong form is possible when the model's meaning is wrong, or when the true word is not in
JMdict. Kana words are not checked for misread kana. Names have no dictionary of their own.

### Test material

[japanese-forms.json](../test/japanese-forms.json) has 42 inflected and 12 plain forms, written for this
check. All 42 link in kanji and in kana, and the 12 do not change. Rules were adjusted on that set.
[dictionary-review.test.js](../test/dictionary-review.test.js) has every example of the first independent
review. No native speaker reviewed the material.

[dictionary-sentences.json](../test/dictionary-sentences.json) has 120 new sentences by an author (an AI
agent) who did not know the rules. The rules were fixed before each set was written. Results of the first run:

| Set | Wrong | Correct | Nothing shown |
| --- | --- | --- | --- |
| Chinese 1–40, correct readings checked | 0 false markers in 594 checks | | |
| Chinese 1–40, pinyin supplied | 0 of 483 characters | 356, one with an optional neutral tone | 127 |
| Japanese 1–40, dictionary forms | **1** (動かすと → 動く) | 60 of 79 | 18 |
| Japanese 41–80, after that correction | 0 | 56 of 74 | 18 |

In the 40 Chinese sentences, 37 of 40 planted wrong readings were found. In the Japanese ones, 19 of 38.
No correct Japanese reading got a marker. Without an English meaning, 58 of 153 Japanese forms were linked,
none wrongly.

## Cost

Measured on an Apple M4 with Node 24, for one screen of 40 words, 200 times.

| Dictionary | Index | Server memory | First check | Later checks, median / p95 | Server start |
| --- | ---: | ---: | ---: | ---: | --- |
| Chinese | 4.8 MB | +11 MB | 7–9 ms | 0.8 / 0.9 ms | unchanged, 20–23 ms |
| Japanese | 21.0 MB | +30 MB | 22–28 ms | 1.2 / 1.4 ms | unchanged, 19–20 ms |

An index is loaded and its SHA-256 is checked at the first translation that needs it. Network time is not included.

## Files and licence

The header of each index gives the source, edition, credit, licence and changes. The build also writes
`NOTICES.txt` in the same folder. If you give the indexes to others, for example in a package or an image,
keep them as separate files, with that notice, under the same licence.

- **CC-CEDICT** is by its contributors, published by MDBG, under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The index has readings only.
- **JMdict** is the property of James William Breen and the
  [Electronic Dictionary Research and Development Group](https://www.edrdg.org/) (EDRDG), and is used
  under the [Group's licence](https://www.edrdg.org/edrdg/licence.html), CC BY-SA 4.0. The index has
  spellings, readings, word classes and a few English keywords. The Group asks
  for a regular update, so rebuild it each month.
- **Yomitan** rules are GPL-3.0-or-later, by the Yomitan Authors. The three files in
  `lib/dictionary/yomitan` keep their headers and state the changes. See `LICENSE` for the text.
