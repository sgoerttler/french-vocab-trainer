/*
  Problem type "chinese": show the English meaning, type the Chinese word,
  in pinyin or in characters.

  Pinyin is checked without tones, so "nihao", "ni hao", "ni3hao3" and
  "nǐ hǎo" all count for 你好. Tones are optional: if some are typed (as
  numbers or as marks) and they don't match, the answer still counts, with a
  reminder of the right ones. ü can be typed as ü, v or u:; plain u counts
  too, with a reminder. Neutral tones have no number (5 and 0 are ignored).

  The answer is shown and read out in characters: speech synthesis reads
  pinyin wrongly. Words sharing the English prompt are listed as a hint, and
  typing one of them asks for another try, as in translation.js.

  Items: { hanzi, traditional, pinyin (with tone marks), word_en, tag, hsk }.
*/

const TAGS = {
  N:      { label: "noun",         color: "#B1B3F8" },
  V:      { label: "verb",         color: "#88DDBF" },
  Adj:    { label: "adjective",    color: "#F6A7C8" },
  Adv:    { label: "adverb",       color: "#83DCE9" },
  M:      { label: "measure word", color: "#E5C3A6" },
  Num:    { label: "numeral",      color: "#E5C3A6" },
  Pron:   { label: "pronoun",      color: "#9DBEF9" },
  Prep:   { label: "preposition",  color: "#F9B78B" },
  Conj:   { label: "conjunction",  color: "#FAD88A" },
  Aux:    { label: "particle",     color: "#D4A9FB" },
  Intj:   { label: "interjection", color: "#F6A0A0" },
  Prefix: { label: "prefix",       color: "#C5A7F3" },
  Suffix: { label: "suffix",       color: "#C5A7F3" }
};

const HSK_COLOR = "#eee";

function tagsOf(word) {
  const tags = (word.tag ?? "").split(",")
    .map(raw => raw.trim())
    .filter(Boolean)
    .map(raw => ({ label: TAGS[raw]?.label ?? raw, color: TAGS[raw]?.color ?? "#ddd" }));
  return word.hsk ? [{ label: `HSK ${word.hsk}`, color: HSK_COLOR }, ...tags] : tags;
}

const TONE_MARKS = { "\u0304": "1", "\u0301": "2", "\u030C": "3", "\u0300": "4" };
const HANZI = /\p{Script=Han}/u;

// Letters only, without tones: "Nǚ'ér" -> "nver", "lu:4" -> "lv".
function syllables(value) {
  return value
    .normalize("NFD")
    .toLowerCase()
    .replace(/u\u0308|u:/g, "v")
    .replace(/[^a-z]/g, "");
}

// The tones in order, as digits; neutral tones are left out: "nǐ hǎo" -> "33".
function tones(value) {
  let result = "";
  for (const c of value.normalize("NFD")) {
    if (TONE_MARKS[c]) result += TONE_MARKS[c];
    else if (c >= "1" && c <= "4") result += c;
  }
  return result;
}

const looseU = (value) => value.replace(/v/g, "u");
const compact = (value) => value.replace(/\s+/g, "");

function writtenAs(word) {
  return [word.hanzi, word.traditional].filter(Boolean);
}

function label(word) {
  return `${word.hanzi} (${word.pinyin})`;
}

// How the input matches the word: "exact", "tones" (tones typed but wrong),
// "u" (u typed for ü) or null.
function match(word, input) {
  if (HANZI.test(input)) {
    return writtenAs(word).includes(compact(input)) ? "exact" : null;
  }
  const given = syllables(input);
  const wanted = syllables(word.pinyin);
  if (!given) return null;
  if (given === wanted) {
    const typedTones = tones(input);
    return !typedTones || typedTones === tones(word.pinyin) ? "exact" : "tones";
  }
  return looseU(given) === looseU(wanted) ? "u" : null;
}

const TITLES = {
  exact: "Correct!",
  tones: "Correct! Mind the tones:",
  u: "Correct! Mind the ü:"
};

function result(word, correct, title, input = "") {
  const traditional = word.traditional ? ` · traditional ${word.traditional}` : "";
  return {
    kind: "answered",
    correct,
    title,
    answer: word.hanzi,          // shown large and read out
    yourAnswer: input.trim(),
    detail: `${word.pinyin}${traditional}`
  };
}

export const chinese = {
  id: "chinese",
  answerLang: "zh",

  present(word, { isNew }) {
    const others = word.alternatives.map(label);
    return {
      label: isNew ? "New word: say it in Chinese (pinyin or characters)" : "Say it in Chinese (pinyin or characters)",
      prompt: word.word_en,
      context: "",
      hint: others.length ? `Not: ${others.join(", ")}` : "",
      tags: tagsOf(word)
    };
  },

  grade(word, input) {
    const how = match(word, input);
    if (how === "exact") return result(word, true, TITLES.exact);
    if (how) return result(word, true, TITLES[how], input);

    const alternative = word.alternatives.find(other => match(other, input));
    if (alternative) {
      return {
        kind: "retry",
        message: `“${label(alternative)}” fits too, but a different word is wanted here. Try again.`
      };
    }

    return result(word, false, "Not quite. The answer is:", input);
  },

  reveal(word) {
    return result(word, false, "The answer is:");
  }
};
