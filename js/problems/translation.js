/*
  Problem type "translation": show the English word, type the French one.

  Accents are not required, so answers can be typed quickly: "garcon" counts
  as "garçon", with a reminder of the accented spelling. If several French
  words share the English prompt, the others are listed as a hint, and typing
  one of them asks for another try instead of counting as wrong.
*/

const TAGS = {
  det:    { label: "determiner",                 color: "#E5C3A6" },
  pro:    { label: "pronoun",                    color: "#9DBEF9" },
  prep:   { label: "preposition",                color: "#F9B78B" },
  conj:   { label: "conjunction",                color: "#FAD88A" },
  intj:   { label: "interjection",               color: "#F6A0A0" },
  adv:    { label: "adverb",                     color: "#83DCE9" },
  v:      { label: "verb",                       color: "#88DDBF" },
  nm:     { label: "noun, masculine",            color: "#B1B3F8" },
  nf:     { label: "noun, feminine",             color: "#F7A0AE" },
  nmpl:   { label: "noun, masculine plural",     color: "#C5A7F3" },
  nfpl:   { label: "noun, feminine plural",      color: "#C5A7F3" },
  nmi:    { label: "noun, masculine invariable", color: "#B1B3F8" },
  nmfi:   { label: "noun, m/f invariable",       color: "#B1B3F8" },
  adj:    { label: "adjective",                  color: "#F6A7C8" },
  adjf:   { label: "adjective, feminine",        color: "#F6A7C8" },
  adjpl:  { label: "adjective, plural",          color: "#F6A7C8" },
  adji:   { label: "adjective, invariable",      color: "#F6A7C8" },
  adjipl: { label: "adjective, invariable plural", color: "#F6A7C8" },
  nadj:   { label: "noun / adjective",           color: "#D4A9FB" },
  nadjf:  { label: "noun / adjective, feminine", color: "#D4A9FB" },
  nadjpl: { label: "noun / adjective, plural",   color: "#D4A9FB" }
};

function tagsOf(tagText = "") {
  return tagText.split(",")
    .map(raw => raw.trim())
    .filter(Boolean)
    .map(raw => {
      const tag = TAGS[raw.replace(/[()]/g, "")];
      return { label: tag?.label ?? raw, color: tag?.color ?? "#ddd" };
    });
}

function normalize(value) {
  return value
    .normalize("NFC")
    .toLowerCase()
    .trim()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, " ");
}

function stripAccents(value) {
  return value
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function result(word, correct, title, input = "") {
  return {
    kind: "answered",
    correct,
    title,
    answer: word.word_fr,
    yourAnswer: input.trim(),
    detail: word.phrase_fr
  };
}

export const translation = {
  id: "translation",
  answerLang: "fr",

  present(word, { isNew }) {
    const others = word.alternatives.map(other => other.word_fr);
    return {
      label: isNew ? "New word: translate into French" : "Translate into French",
      prompt: word.word_en,
      context: word.phrase_en,
      hint: others.length ? `Not: ${others.join(", ")}` : "",
      tags: tagsOf(word.tag)
    };
  },

  grade(word, input) {
    const given = normalize(input);
    if (given === normalize(word.word_fr)) return result(word, true, "Correct!");

    const loose = stripAccents(given);
    if (loose === stripAccents(normalize(word.word_fr))) {
      return result(word, true, "Correct! Mind the accents:", input);
    }

    const alternative = word.alternatives
      .find(other => stripAccents(normalize(other.word_fr)) === loose);
    if (alternative) {
      return {
        kind: "retry",
        message: `“${alternative.word_fr}” fits too, but a different word is wanted here. Try again.`
      };
    }

    return result(word, false, "Not quite. The answer is:", input);
  },

  reveal(word) {
    return result(word, false, "The answer is:");
  }
};
