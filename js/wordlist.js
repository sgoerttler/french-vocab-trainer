/*
  Loads the word list into learnable items.

  Every item the trainer works with has:
    id    stable id, used by stored progress
    pos   position in frequency order (0 = most frequent), used by the level model
    type  the problem type that asks it (see problems/index.js)
  plus whatever fields its problem type needs.
*/

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else inQuotes = false;
    } else if (c === '"' && field === "") {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }

  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizePrompt(value) {
  return value.toLowerCase().trim().replace(/\s+/g, " ");
}

// Every CSV has the columns rank and word_en (the English prompt), plus what
// its problem type needs (see README). Returns the words sorted by rank, each
// with `alternatives`: the other words sharing the same English prompt.
export async function loadWordlist(url, type) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const [header, ...rows] = parseCsv(await response.text());
  const columns = header.map(name => name.trim());

  const words = rows
    .filter(row => row.some(value => value.trim()))
    .map((row, index) => {
      const fields = Object.fromEntries(
        columns.map((name, i) => [name, (row[i] ?? "").trim()])
      );
      return {
        ...fields,
        // The id is the CSV row position, which is what stored progress refers to.
        id: String(index),
        type,
        rank: Number(fields.rank) || index + 1
      };
    })
    .sort((a, b) => a.rank - b.rank);

  const byPrompt = new Map();
  words.forEach((word, pos) => {
    word.pos = pos;
    const key = normalizePrompt(word.word_en);
    if (!byPrompt.has(key)) byPrompt.set(key, []);
    byPrompt.get(key).push(word);
  });

  for (const word of words) {
    word.alternatives = byPrompt.get(normalizePrompt(word.word_en))
      .filter(other => other !== word);
  }
  return words;
}
