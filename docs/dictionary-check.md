# Optional dictionary checks

The model gives the readings. An offline dictionary can check them on the server. No game text,
screenshot or key leaves the computer for this, and the app works the same without it.

## Install and update

```bash
node scripts/build-dictionaries.cjs
```

This downloads the dictionary from its official source and writes a compact index in
`.cache/dictionaries`, outside git. Run it again each month. A running server uses the new index
at the next translation. A failed build keeps the last good index. Delete the folder to remove
the feature. Set `DICTIONARY_DIR` to use another folder, or set it empty to switch the check off.

## What the learner sees

- **The dictionary agrees, or has no entry:** nothing.
- **It disagrees:** the word gets one `≠`. The word card shows both readings, for example
  `AI: xiāng zǐ · Dictionary: xiāng zi`. The model's reading is never replaced. A saved card and its
  Anki export keep both.
- **The model gave no pinyin for a line:** the dictionary supplies it, but only where it lists one
  usable reading. Other characters stay blank. These words have no short meaning until you tap them.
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

## Cost

Measured on an Apple M4 with Node 24, for one screen of 40 words, 200 times.

| Dictionary | Index | Server memory | First check | Later checks, median / p95 | Server start |
| --- | ---: | ---: | ---: | ---: | --- |
| Chinese | 4.8 MB | +6.3 MB | 4–6 ms | 0.5 / 0.7 ms | unchanged, 18–23 ms |

The index is loaded at the first translation that needs it. Network time is not included.

## Files and licence

The index has readings only, no definitions. Its header gives the source, edition, credit, licence
and changes. CC-CEDICT is by its contributors, published by MDBG, under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep the index as a separate file
and under the same licence if you give it to others.
