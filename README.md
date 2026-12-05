# Vocab Trainer

A static vocabulary trainer for French (the 5000 most frequent words) and Chinese (HSK 3.0, levels 1–6, 5384 words), with per-user progress stored in Supabase. The first screen asks which language to practise; "Switch language" in the top bar goes back to it. Progress is kept separately for each language.

## Files

- `index.html` — application UI
- `style.css` — styling
- `5000_wordlist_french.csv` — the French word list
- `hsk_wordlist_chinese.csv` — the Chinese word list, built by `tools/build_hsk_wordlist.py`
- `js/languages.js` — the languages on offer: word list, problem type, title
- `js/app.js` — controller: the UI state machine, language choice, login, wiring
- `js/learner.js` — what the user knows: level belief and memory strengths
- `js/scheduler.js` — which item comes next
- `js/problems/` — problem types: how an item is asked and graded (`translation.js` for French, `chinese.js` for Chinese)
- `js/storage.js` — progress in Supabase
- `js/view.js` — renders the UI state into the DOM
- `js/wordlist.js` — loads the word list into items
- `supabase/` — SQL migrations, to run in the Supabase SQL editor
- `tools/build_hsk_wordlist.py` — builds the Chinese word list from the official HSK 3.0 list and CC-CEDICT meanings

The scripts are ES modules, so the app has to be served over HTTP (as for loading the CSV anyway), e.g. `python3 -m http.server`.

## Architecture

- **One UI state.** The screen is described by a single object `ui` in `js/app.js` (`language`, `login`, `loading`, `error`, `empty`, `question`, `feedback`), changed only through `setUi()`, which redraws everything via `render()` in `js/view.js`. The allowed transitions are listed at the top of `js/app.js`.
- **No phases.** The learner has no placement or training mode; every answer goes through the same update.
- **Items vs. problems.** The learner model and the scheduler only see *items* (`id`, `pos`, `type`) and right/wrong answers. How an item is shown and graded is up to its *problem type*.

### Adding a language

1. Add the word list, ordered by difficulty, with a `rank` and a `word_en` (English prompt) column.
2. Add a problem type for it (see below), unless an existing one fits.
3. Add an entry to `LANGUAGES` in `js/languages.js`. Its `id` is stored with the progress, so never change it afterwards.
4. If speech should use a specific locale, add it to `SPEECH_LOCALES` in `js/view.js`.

### Adding a problem type

1. Create `js/problems/<name>.js` exporting an object with `id`, `answerLang`, `present(item, { isNew })`, `grade(item, input)` and `reveal(item)`. The contract is documented in `js/problems/index.js`; `translation.js` is the reference.
2. Register it in `PROBLEM_TYPES` in `js/problems/index.js`.
3. Load items with `type` set to its `id`, e.g. question-and-answer items `{ id, pos, type: "qa", question, answer }`.

Things to decide when adding a new item source: ids must stay unique within a language, since `(lang, word_id)` is the key of stored progress; and the level estimate assumes items are ordered by difficulty (`pos`).

## Word list format (French)

A CSV file with a header row and these columns:

```csv
rank,word_fr,word_en,tag,phrase_fr,phrase_en
5,être,to be; being,"nm,v", tout le monde veut être beau , everybody wants to be beautiful
```

- `rank` — frequency rank; words are introduced in this order
- `tag` — comma-separated word types such as `nm`, `nf`, `v`, `adj(f)`; the labels are defined in `TAGS` in `js/problems/translation.js`
- Fields containing commas must be quoted. Surrounding spaces are trimmed.

Stored progress refers to words by their row position in this file, so add new words at the end rather than inserting them.

## Word list format (Chinese)

```csv
rank,hanzi,traditional,pinyin,word_en,tag,hsk
16,我们,我們,wǒmen,we; us; ourselves; our,Pron,1
```

- `hanzi` — simplified characters; `traditional` only where they differ
- `pinyin` — with tone marks, as in the official HSK list
- `word_en` — English meanings from CC-CEDICT, cut to about 60 characters
- `tag` — parts of speech from the HSK list (`N`, `V`, `Adj`, `M`, …); labels in `TAGS` in `js/problems/chinese.js`
- `hsk` — HSK 3.0 level (1–6), shown as a tag and used for the level in the stats line

Words are ordered by HSK level, then by corpus frequency within the level. Words that can be read in two ways are separate entries (还 hái "still" and 还 huán "to return"). To rebuild the list, download the two sources named at the top of `tools/build_hsk_wordlist.py` and run it. Stored progress refers to words by their row position, so once the list is in use, add new words at the end rather than rebuilding it in a different order.

## How training works

Time is counted in answers, not days: words only fade while the user practises. There is no placement test and there are no phases: every answer updates the same estimates, and one rule picks the next word.

### The level: which words did the user know before?

The *level* L is the rank up to which the user knew words before training. Knowledge fades around it like an inverse sigmoid:
`P(known | L) = sigmoid((L − rank) / 300)`.

The app keeps a probability for every possible level (from below 0 for a complete beginner to beyond 5000 for someone who knows everything). It starts flat and is updated by Bayes with the first answer to every word, allowing 5% for slips and lucky guesses. Later answers to a word are about memory, not prior knowledge, and don't change the level.

### Memory: how well does the user know a word now?

Each answered word has a strength x and the answer count t when it was last asked:
`p(correct) = sigmoid(x − 0.5 · ln(1 + answers since t))`, so the longer a word isn't shown, the likelier it is forgotten (power-law forgetting).

- **Correct first answer:** x is the log-odds that the user knew the word, given the level (Bayes), and the memory counts as old, so it barely fades. A frequent word answered correctly practically never comes back.
- **Wrong answer (first or later):** the word wasn't known; seeing the answer forms a new memory with x = −2, whatever came before. A word just failed is likely failed again, so it comes back soon (median 8 answers in simulation).
- **Correct later answer:** `x ← x + 2 · (1 − p)` (Elo update): the more surprising the success, the more x grows. Wrong, then correct, comes back after about 40 answers; a correct answer at p = 0.7 multiplies the time until the word is likely forgotten by about 3.3.

The strength after a wrong answer is the one trade-off setting: in simulation, raising it spaces failed words out more but fewer words get learned (−3: 127 words per 1500 answers, −2: 116, 0: 79).

### Which word comes next?

The word with the highest `usefulness × P(not known now)`, among words that are not resting. After each answer a word rests for a random 4–10 answers, so words answered wrongly together don't keep coming back in the same order.

- **Usefulness** is `1/√(rank + 1)`. Not 1/rank: that is so steep that the few most frequent words would be asked over and over.
- **P(not known)** comes from memory for answered words. For the others it comes from a level drawn at random from the level belief (Thompson sampling). While the level is uncertain the draws vary, so words across the plausible range are tried and the estimate settles within about 50 answers; once it is certain, the choice depends only on usefulness and memory.

Once a question is answered, the answer is read aloud with the browser's built-in speech synthesis (Chrome uses its "Google français" and "Google 普通话（中国大陆）" voices); 🔊 plays it again. Chinese is read from the characters, not the pinyin, which speech synthesis pronounces wrongly.

Pressing Check with an empty answer means "I don't know": the answer is shown and counts as wrong.

### Answer checking: Chinese

The English meaning is shown; the answer can be typed in pinyin or in characters (simplified or traditional). Pinyin is checked without tones and spaces: `nihao`, `ni3 hao3` and `nǐ hǎo` all count for 你好. Tones are optional; if some are typed (as numbers or marks) and don't match, the answer still counts, with a reminder ("Mind the tones"). Neutral tones have no number (`wo3men` or `wo3men5`). ü can be typed as `ü`, `v` or `u:`; plain `u` counts too, with a reminder. The feedback shows the characters, the pinyin with tone marks and, where different, the traditional characters.

### Answer checking: French

Answer checking ignores case and extra spaces. Accents are not required: `garcon` counts as correct for `garçon` and `ecole` for `école`, with a reminder of the accented spelling. Any other spelling mistake counts as wrong. If several French words share the same English prompt, the others are shown as a hint ("Not: …"), and typing one of them asks for another try instead of counting as wrong.

## Supabase tables

Both tables have a `lang` column (`fr`, `zh`; see `js/languages.js`), added by `supabase/2026-12-05_progress_per_language.sql`; rows from before it are French.

- `word_progress` — `user_id`, `lang`, `word_id`, `score`, `application_time`, `memory_age`, `updated_at`; unique on `(user_id, lang, word_id)`. One row per word the user has been asked: `score` is the strength x, `application_time` the answer count when the word was last asked, `memory_age` the age of the memory. Rows without `memory_age` come from the previous model (score = stability) and are converted on load; rows with `application_time = -1` are ignored.
- `user_training_state` — `user_id`, `lang`, unique on `(user_id, lang)`; `application_time` (the user's total answer count), `level_low` (the estimated level, rounded), `level_high` (not used).

## GitHub Pages

1. Create a GitHub repository.
2. Upload `index.html`, `style.css`, the `js/` folder, `5000_wordlist_french.csv` and `hsk_wordlist_chinese.csv`.
3. In GitHub, open **Settings → Pages**.
4. Select **Deploy from a branch**.
5. Select your main branch and `/ (root)`.
6. Save.
