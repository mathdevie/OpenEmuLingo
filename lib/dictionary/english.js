// Reduces English glosses to a few base words. Used only to choose between Japanese
// words that sound the same, for example した "did" (する) and した "below".
const IRREGULAR = Object.fromEntries(`do did done does doing|go went gone goes|be was were been is are am being|have had has|buy bought|eat ate eaten|drink drank drunk
see saw seen|come came|say said|write wrote written|read|know knew known|think thought|take took taken|give gave given|get got gotten|make made|win won|run ran running
meet met|hear heard|find found|leave left|sell sold|tell told|speak spoke spoken|sleep slept|stand stood|sit sat sitting|hold held|bring brought|teach taught|catch caught
fall fell fallen|rise rose risen|fly flew flown|swim swam swum swimming|sing sang sung|begin began begun beginning|break broke broken|choose chose chosen|forget forgot forgotten
throw threw thrown|wear wore worn|ride rode ridden|drive drove driven|build built|lose lost|send sent|spend spent|feel felt|keep kept|fight fought|cut cutting|put putting
grow grew grown|lie lay lain lying|die died dying|steal stole stolen|wake woke woken|stop stopped stopping|become became|understand understood|hide hid hidden|shine shone|dig dug`
  .split(/[|\n]/).flatMap((row) => { const [base, ...forms] = row.split(" "); return forms.map((f) => [f, base]); }));
const EMPTY = new Set("a an the to of in on at for with by from as and or not no it its one ones someone something somebody oneself e g i esp etc that this which who will would can could may let please up down out into very s".split(" "));

function base(word) {
  if (Object.hasOwn(IRREGULAR, word)) word = IRREGULAR[word];
  else if (word.length > 4) {
    const [suffix, instead] = [["ies", "y"], ["ied", "y"], ["ing", ""], ["ed", ""], ["es", ""], ["s", ""]]
      .find(([ending]) => word.endsWith(ending) && word.length - ending.length > 2) || ["", ""];
    word = word.slice(0, word.length - suffix.length) + instead;
  }
  return word.length > 3 ? word.replace(/([^aeiou])\1$/, "$1").replace(/e$/, "") : word;
}

function englishWords(glosses) {
  const out = new Set();
  for (const gloss of glosses) {
    const words = (gloss.toLowerCase().replace(/\([^)]*\)/g, " ").match(/[a-z]+/g) || []).map(base).filter((w) => !EMPTY.has(w));
    // "to be tired" is about "tired". Only a bare "to be" keeps the verb.
    for (const w of words) if (w !== "be" || words.length === 1) out.add(w);
  }
  return [...out];
}

const isEnglish = (language) => /^en(glish)?\b/i.test(String(language || "").trim());

module.exports = { englishWords, isEnglish };
