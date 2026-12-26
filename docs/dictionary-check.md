# Optional dictionary checks

The model gives the readings. Offline dictionaries can check them on the server and link a
Japanese word to its dictionary form. No game text,
screenshot or key leaves the computer for this, and the app works the same without it.

## Install and update

```bash
node scripts/build-dictionaries.cjs        # both, or add zh or ja for one
```

This downloads CC-CEDICT (4 MB) from MDBG and JMdict (12 MB) from the weekly jmdict-simplified
release, and writes compact indexes in `.cache/dictionaries`, outside git. Run it again each month. A running server uses the new index
at the next translation. A failed build keeps the last good index. Delete the folder to remove
the feature. Set `DICTIONARY_DIR` to use another folder, or set it empty to switch the check off.

## What the learner sees

- **The dictionary agrees, or has no entry:** nothing.
- **It disagrees:** the word gets one `≠`. The word card shows both readings, for example
  `AI: xiāng zǐ · Dictionary: xiāng zi`. The model's reading is never replaced. A saved card and its
  Anki export keep both.
- **The model gave no pinyin for a line:** the dictionary supplies it, but only where it lists one
  usable reading. Other characters stay blank. These words have no short meaning until you tap them.
- **A Japanese word stands in another form:** the word card shows one line, for example
  `食べました → 食べる · polite past`. There is no mark on the word. The saved card keeps both forms.
- **Sources**, in the menu and in the panel settings, shows the credits and the edition dates.

## Chinese rules

[CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) is indexed by Traditional and
Simplified headword. A word that is not a headword is divided into the fewest headwords. Any listed
reading is accepted. These are accepted too:

- tone changes of 一 and 不, and a third tone before another third tone, where the next syllable permits them
- a full or neutral tone on direction and place words such as 来, 去, 上 and 里, and on 个
- a neutral second syllable in a doubled word, and both spellings of 儿
- a Taiwan pronunciation, unless the text is known to be Simplified

The check cannot find a wrong reading that is listed for the same character, such as a name.

## Japanese rules

[JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) is indexed by kanji and
kana spelling, with its reading restrictions. The deinflection rules are from
[Yomitan](https://github.com/yomidevs/yomitan).

- The dictionary form keeps the script of the line: `たべました → たべる`.
- When several words fit, such as した "did" or "below", the English meaning from the model decides.
  Without a clear answer nothing is shown.
- An attached particle or helper verb is divided off for the lookup only: `そらへ → そら`.
- は, へ and を at the end of a word are romanized as spoken (wa, e, o), unless JMdict lists the whole
  word as a noun. This replaces the short list of words that the app uses without the index.
- Kanji readings are compared with every listed reading, with 来る and voiced compounds (ほん, ぼん)
  included. A name that is explained by its own sound is skipped.

Known limits: a wrong form is possible when the model's meaning is wrong. Kana words are not checked
for misread kana. Names have no dictionary of their own.

### Test material

[japanese-forms.json](../test/japanese-forms.json) has 42 inflected and 12 plain forms, written for this
check. All 42 link in kanji and in kana, and the 12 do not change. Rules were adjusted on that set.
On 30 other forms, 29 linked in each spelling, one stayed silent and none was wrong. No native speaker
reviewed the material.

## Cost

Measured on an Apple M4 with Node 24, for one screen of 40 words, 200 times.

| Dictionary | Index | Server memory | First check | Later checks, median / p95 | Server start |
| --- | ---: | ---: | ---: | ---: | --- |
| Chinese | 4.8 MB | +6 MB | 4–6 ms | 0.5 / 0.7 ms | unchanged, 18–23 ms |
| Japanese | 20.1 MB | +29 MB | 14–15 ms | 0.9 / 1.1 ms | unchanged, 19–20 ms |

An index is loaded at the first translation that needs it. Network time is not included.

## Files and licence

The header of each index gives the source, edition, credit, licence and changes. If you give an index
to others, keep it as a separate file under the same licence.

- **CC-CEDICT** is by its contributors, published by MDBG, under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The index has readings only.
- **JMdict** is the property of James William Breen and the
  [Electronic Dictionary Research and Development Group](https://www.edrdg.org/) (EDRDG), and is used
  under the [Group's licence](https://www.edrdg.org/edrdg/licence.html), CC BY-SA 4.0. The index has
  spellings, readings, word classes and a few English keywords for verbs and adjectives. The Group asks
  for a regular update, so rebuild it each month.
- **Yomitan** rules are GPL-3.0-or-later, by the Yomitan Authors. The three files in
  `lib/dictionary/yomitan` keep their headers and state the changes. See `LICENSE` for the text.
