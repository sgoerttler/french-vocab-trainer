/*
  French-English Flashcard Box
  Expected vocabulary.json format:

  [
    {
      "rank": 1,
      "word_fr": "être",
      "word_en": "to be",
      "tag": "verb",
      "phrase_fr": "Je suis français.",
      "phrase_en": "I am French."
    }
  ]

  Optional alternative: if your JSON is an object containing an array,
  the loader also accepts:
  { "words": [ ... ] }

  Karteikasten rules:
  - Box 1 has a maximum of 50 cards.
  - A correct answer moves a card forward one box.
  - A wrong answer returns the card to Box 1.
  - Box 5 is the final/mastered box.
  - New words are introduced by rank order.
*/

const STORAGE_KEY = "french-vocab-trainer-v1";
const BOX_CAPACITY = 50;
const TOTAL_BOXES = 5;
const supabaseDb = window.supabase.createClient(
  "https://yoavlfdxqsngsgzuhxzy.supabase.co",
  "sb_publishable_zhLpe6jD4nIpJF0zJMXUjw_NmryPc2P"
);

let vocabulary = [];
let state = {
  cards: {},        // word id -> { box: 1..5 }
  nextIndex: 0
};
let selectedBox = 1;
let currentWord = null;
let answered = false;

const $ = (id) => document.getElementById(id);

async function loadVocabulary() {
  try {
    const response = await fetch("5000_wordlist_french.csv", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.text();
    const rows = data.split("\n").slice(1); // Skip header
    vocabulary = rows.map(row => {
      const [rank, word_fr, word_en, tag, phrase_fr, phrase_en] =
        row
          .replace(/"([^"]*)"/g, (_, content) => `"${content.replace(/,/g, '~')}"`)
          .split(",")
          .map(value => value.replace(/~/g, ",").replace(/^"|"$/g, ""));
      return { rank, word_fr, word_en, tag, phrase_fr, phrase_en };
    });

    vocabulary = vocabulary
      .map((word, index) => ({
        ...word,
        _id: String(word.id ?? word.rank ?? index + 1),
        rank: Number(word.rank ?? index + 1)
      }))
      .sort((a, b) => a.rank - b.rank);

    await loadState();
    fillBoxOne();
    updateUI();
    nextCard();
  } catch (error) {
    console.error(error);
    $("status").textContent =
      "Could not load 5000_wordlist_french.csv. Make sure it is in the same folder as index.html.";
  }
}

async function loadState() {
  try {
    const {
      data: { user },
      error: userError
    } = await supabaseDb.auth.getUser();
    console.log("Loaded user:", user);
    console.log("User error:", userError);

    if (userError) throw userError;

    if (!user) {
      throw new Error("User is not logged in.");
    }

    const { data, error } = await supabaseDb
      .from("word_progress")
      .select("word_id, box");

    if (error) throw error;

    state.cards = {};

    for (const row of data) {
      state.cards[String(row.word_id)] = {
        box: row.box
      };
    }

    // Remove references to words that no longer exist
    const validIds = new Set(vocabulary.map(w => w._id));

    for (const id of Object.keys(state.cards)) {
      if (!validIds.has(id)) {
        delete state.cards[id];
      }
    }

    // Save the first unused rank position.
    state.nextIndex = vocabulary.findIndex(
      word => !state.cards[word._id]
    );

    if (state.nextIndex === -1) {
      state.nextIndex = vocabulary.length;
    }

  } catch (error) {
    console.error("Could not load progress:", error);
    throw error;
  }
}

async function saveState() {
  try {
    const {
      data: { user },
      error: userError
    } = await supabaseDb.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error("User is not logged in.");

    const rows = Object.entries(state.cards).map(([word_id, progress]) => ({
      user_id: user.id,
      word_id: word_id,
      box: progress.box
    }));

    if (rows.length === 0) return;

    const { error } = await supabaseDb
      .from("word_progress")
      .upsert(rows, {
        onConflict: "user_id,word_id"
      });

    if (error) throw error;

    console.log("Progress saved");
  } catch (error) {
    console.error("Could not save progress:", error);
  }
}

async function saveCardProgress(wordId, box) {
  const {
    data: { user },
    error: userError
  } = await supabaseDb.auth.getUser();

  if (userError) throw userError;
  if (!user) throw new Error("User is not logged in.");

  const { error } = await supabaseDb
    .from("word_progress")
    .upsert({
      user_id: user.id,
      word_id: String(wordId),
      box: box,
      updated_at: new Date().toISOString()
    });

  if (error) throw error;
}

function getBoxCounts() {
  const counts = [0, 0, 0, 0, 0];

  for (const word of vocabulary) {
    const record = state.cards[word._id];
    if (record && record.box >= 1 && record.box <= TOTAL_BOXES) {
      counts[record.box - 1]++;
    }
  }

  return counts;
}

function fillBoxOne() {
  let counts = getBoxCounts();
  let available = BOX_CAPACITY - counts[0];

  while (available > 0 && state.nextIndex < vocabulary.length) {
    const word = vocabulary[state.nextIndex++];
    if (!state.cards[word._id]) {
      state.cards[word._id] = { box: 1 };
      available--;
    }
  }
}

function getWordsInBox(box) {
  return vocabulary.filter(word => state.cards[word._id]?.box === box);
}

function chooseCard(words) {
  if (!words.length) return null;

  // Random selection prevents the same rank order from repeating every time.
  return words[Math.floor(Math.random() * words.length)];
}

function nextCard() {
  answered = false;
  $("result").classList.add("hidden");
  $("answerForm").classList.remove("hidden");

  const words = getWordsInBox(selectedBox);
  currentWord = chooseCard(words);

  if (!currentWord) {
    $("questionArea").classList.add("hidden");
    $("emptyState").classList.remove("hidden");
    updateUI();
    return;
  }

  $("questionArea").classList.remove("hidden");
  $("emptyState").classList.add("hidden");

  $("tag").textContent = currentWord.tag || "";
  $("tag").style.display = currentWord.tag ? "inline-block" : "none";
  const tagMap = {
  det: "determiner",
  adj: "adjective",
  pro: "pronoun",
  nm: "noun masculine",
  nf: "noun feminine",
  npl: "noun plural",
  v: "verb",
  adv: "adverb",
  conj: "conjunction",
  prep: "preposition",
  interj: "interjection"
};
const tag = document.getElementById("tag").textContent;
console.log("Current word tag:", tag);

document.getElementById("tag").innerHTML = tag
  .split(",")
  .map(t => `<span class="tag-pill">${tagMap[t.trim()] ?? t.trim()}</span>`)
  .join("");
  $("wordEn").textContent = currentWord.word_en || "";
  $("phraseEn").textContent = currentWord.phrase_en || "";

  $("answer").value = "";
  $("answer").disabled = false;
  $("answer").focus();
}

function normalizeAnswer(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ");
}

function answersMatch(user, correct) {
  return normalizeAnswer(user) === normalizeAnswer(correct);
}

function checkAnswer(event) {
  event.preventDefault();
  if (!currentWord || answered) return;

  const userAnswer = $("answer").value;
  if (!userAnswer.trim()) return;

  answered = true;
  const correct = answersMatch(userAnswer, currentWord.word_fr);

  const record = state.cards[currentWord._id];
  if (!record) return;

  if (correct) {
    record.box = Math.min(TOTAL_BOXES, record.box + 1);
    showResult(true);
  } else {
    record.box = 1;
    showResult(false);
  }

  saveCardProgress(currentWord._id, currentWord.box);
  fillBoxOne();
  updateUI();

  $("answer").disabled = true;
}

function showResult(correct) {
  $("result").classList.remove("hidden", "correct", "wrong");
  $("result").classList.add(correct ? "correct" : "wrong");

  $("resultTitle").textContent = correct
    ? "Correct!"
    : "Not quite — back to Box 1.";

  $("correctAnswer").textContent = currentWord.word_fr || "";

  const phrase = currentWord.phrase_fr || "";
  $("correctPhrase").textContent = phrase
    ? phrase
    : "";

  $("answerForm").classList.add("hidden");
  $("nextBtn").focus();
}

function updateUI() {
  const counts = getBoxCounts();

  for (let i = 1; i <= TOTAL_BOXES; i++) {
    $(`count${i}`).textContent = counts[i - 1];
    const button = document.querySelector(`.box[data-box="${i}"]`);
    button.classList.toggle("active", selectedBox === i);
  }

  $("boxLabel").textContent = `Box ${selectedBox}`;
  $("sessionLabel").textContent =
    `${counts[selectedBox - 1]} card${counts[selectedBox - 1] === 1 ? "" : "s"}`;
  $("capacityText").textContent =
    `${counts[selectedBox - 1]} / ${BOX_CAPACITY}`;

  const remaining = vocabulary.length - Object.keys(state.cards).length;
  $("status").textContent = remaining > 0
    ? `${remaining.toLocaleString()} word${remaining === 1 ? "" : "s"} waiting to be introduced.`
    : `${vocabulary.length.toLocaleString()} words available.`;
}

function resetProgress() {
  const confirmed = confirm(
    "Reset all learning progress? This cannot be undone."
  );
  if (!confirmed) return;

  localStorage.removeItem(STORAGE_KEY);
  state = { cards: {}, nextIndex: 0 };
  fillBoxOne();
  updateUI();
  nextCard();
}

function showLogin() {
  $("authScreen").classList.remove("hidden");
  $("app").classList.add("hidden");
}

async function showApp(user) {
  $("authScreen").classList.add("hidden");
  $("app").classList.remove("hidden");

  $("loggedInControls").classList.remove("hidden");
  $("userEmail").textContent = user.email || "";

  await loadVocabulary();
}

document.querySelectorAll(".box").forEach(button => {
  button.addEventListener("click", () => {
    selectedBox = Number(button.dataset.box);
    nextCard();
    updateUI();
  });
});

$("answerForm").addEventListener("submit", checkAnswer);

$("nextBtn").addEventListener("click", () => {
  nextCard();
});

$("skipBtn").addEventListener("click", () => {
  if (!currentWord || answered) return;
  nextCard();
});

$("introduceBtn").addEventListener("click", () => {
  fillBoxOne();
  selectedBox = 1;
  updateUI();
  nextCard();
});

$("resetBtn").addEventListener("click", resetProgress);

$("logoutBtn").addEventListener("click", async () => {
  $("authMessage").textContent = "Signed out successfully!";
  saveState();
  const { error } = await supabaseDb.auth.signOut();

  if (error) {
    console.error(error);
  } else {
    showLogin();
  }
});

$("signupBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  const password = $("password").value;
  // const supabase = window.supabase.createClient(
  //   "https://yoavlfdxqsngsgzuhxzy.supabase.co",
  //   "sb_publishable_zhLpe6jD4nIpJF0zJMXUjw_NmryPc2P"
  // );

  if (!email || !password) {
    $("authMessage").textContent =
      "Enter an email and password first.";
    return;
  }

  if (password.length < 6) {
    $("authMessage").textContent =
      "Password must be at least 6 characters.";
    return;
  }

  $("authMessage").textContent = "Creating account...";

  const { data, error } = await supabaseDb.auth.signUp({
    email,
    password
  });

  if (error) {
    console.error(error);
    $("authMessage").textContent = error.message;
    return;
  }

  // If email confirmation is enabled in Supabase,
  // the user needs to confirm their email first.
  if (data.user && !data.session) {
    $("authMessage").textContent =
      "Account created! Check your email to confirm your account.";
  } else {
    $("authMessage").textContent =
      "Account created. You are now logged in.";
  }
});

$("signinBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  const password = $("password").value;

  // const supabase = window.supabase.createClient(
  //   "https://yoavlfdxqsngsgzuhxzy.supabase.co",
  //   "sb_publishable_zhLpe6jD4nIpJF0zJMXUjw_NmryPc2P"
  // );

  if (!email || !password) {
    $("authMessage").textContent =
      "Enter an email and password first.";
    return;
  }

  $("authMessage").textContent = "Signing in...";

  const { data, error } = await supabaseDb.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    console.error(error);
    $("authMessage").textContent = error.message;
    return;
  }

  console.log("Signed in:", data.user);

  $("authMessage").textContent = "Signed in successfully!";
  showApp(data.user);
});