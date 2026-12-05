/*
  The languages the trainer offers. Everything language-specific that is not
  part of a problem type lives here; the learner model, the scheduler and
  storage work the same for every language.

    id          stored with the progress (word_progress.lang), so a user's
                French and Chinese progress are kept apart. Never change it.
    name        shown on the language screen
    title       shown as the page heading
    wordlist    CSV file with the items, ordered by difficulty
    problem     the problem type that asks the items (see problems/index.js)
    levelText   the estimated level, in words, for the stats line
*/

export const LANGUAGES = [
  {
    id: "fr",
    name: "Français",
    english: "French",
    title: "French-English",
    wordlist: "5000_wordlist_french.csv",
    problem: "translation",
    levelText: (level) => `rank ${level}`
  },
  {
    id: "zh",
    name: "中文",
    english: "Chinese",
    title: "Chinese-English",
    wordlist: "hsk_wordlist_chinese.csv",
    problem: "chinese",
    // The HSK level of the words around the estimated level.
    levelText: (level, items) => {
      const item = items[Math.min(Math.max(level, 0), items.length - 1)];
      return item ? `HSK ${item.hsk} (word ${level})` : `word ${level}`;
    }
  }
];

export function languageById(id) {
  return LANGUAGES.find(language => language.id === id) ?? null;
}
