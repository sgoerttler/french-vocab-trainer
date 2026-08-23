# French Vocab Trainer

A static French vocabulary trainer using a five-box Karteikasten system.

## Files

- `index.html` — application UI
- `style.css` — styling
- `app.js` — trainer logic and local progress storage
- `vocabulary.json` — **not included here**; add your own vocabulary file

## vocabulary.json format

The app expects an array like:

```json
[
  {
    "rank": 1,
    "word_fr": "être",
    "word_en": "to be",
    "tag": "verb",
    "phrase_fr": "Je suis français.",
    "phrase_en": "I am French."
  },
  {
    "rank": 2,
    "word_fr": "avoir",
    "word_en": "to have",
    "tag": "verb",
    "phrase_fr": "J'ai une voiture.",
    "phrase_en": "I have a car."
  }
]
```

Your fields are therefore:

- `rank`
- `word_fr`
- `word_en`
- `tag`
- `phrase_fr`
- `phrase_en`

The app also accepts:

```json
{
  "words": [
    ...
  ]
}
```

## Karteikasten behaviour

- Box 1 has a maximum of 50 cards.
- New cards are introduced in `rank` order.
- Correct answer: card advances one box.
- Incorrect answer: card returns to Box 1.
- Box 5 is the final/mastered box.
- Cards are randomly selected within the currently selected box.

The current implementation treats accents as equivalent when checking answers. For example, `etre` is accepted for `être`.

## Progress storage

For this GitHub Pages version, progress is stored in the browser using `localStorage`.

This means progress is specific to the browser/device. It does **not** sync between computers or phones.

The storage format is intentionally simple so that a future Supabase backend can replace local storage without changing the vocabulary format.

## GitHub Pages

1. Create a GitHub repository.
2. Upload `index.html`, `style.css`, `app.js`, and your `vocabulary.json`.
3. In GitHub, open **Settings → Pages**.
4. Select **Deploy from a branch**.
5. Select your main branch and `/ (root)`.
6. Save.

Your trainer should then be available at the GitHub Pages URL for the repository.
