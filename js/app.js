/*
  Vocabulary trainer (French, Chinese): the controller.

  Modules:
    languages.js    the languages on offer and their word lists
    wordlist.js     loads the items to learn
    learner.js      what the user knows (level and memory)
    scheduler.js    which item comes next
    problems/       how an item is asked and graded (problem types)
    storage.js      progress in Supabase
    view.js         renders the UI state into the DOM

  The whole screen is described by one UI state, `ui`, changed only through
  setUi(). Its possible values:

    { screen: "language" }                  choosing the language to practise
    { screen: "login" }
    { screen: "loading", message }
    { screen: "error", message }            loading failed, reload needed
    { screen: "empty" }                     nothing left to practise
    { screen: "question", problem, hint }   waiting for an answer
    { screen: "feedback", problem, grade }  answer graded, waiting for "Next"

  Transitions:
    language --chosen, signed in--> loading
    language --chosen-->            login
    login    --change language-->   language
    login    --sign in-->           loading --loaded--> question | empty
    loading  --failed-->            error
    question --answer / give up-->  feedback
    question --retry needed-->      question (with hint)
    question --skip / new word-->   question | empty
    feedback --next / new word-->   question | empty
    any      --sign out-->          login
    any      --switch language-->   language
*/

import { LANGUAGES, languageById } from "./languages.js";
import { loadWordlist } from "./wordlist.js";
import { Learner } from "./learner.js";
import { chooseNextItem } from "./scheduler.js";
import { createProblem } from "./problems/index.js";
import {
  db, loadProgress, progressSnapshot, deleteProgress, createSaveQueue
} from "./storage.js";
import {
  $, render, renderLanguageChoices, setTitle,
  answerInput, selectAnswer, setStatus, setAuthMessage, setBusy, speak
} from "./view.js";

const LAST_LANGUAGE_KEY = "vocabTrainer.language";

let language = null;        // one of LANGUAGES, chosen on the language screen
const wordlists = new Map(); // language id -> items, loaded once
let items = [];             // of the current language, sorted by pos
let user = null;
let learner = null;         // null until the user's progress is loaded
let skipped = new Set();    // ids skipped since the last answer
let ui = { screen: "loading", message: "Loading…" };

const saves = createSaveQueue(error => {
  console.error("Could not save progress:", error);
  // Show Supabase's reason too: a rejected save is not always a connection problem.
  const reason = error?.message ? ` (${error.message})` : "";
  setStatus(`Could not save your progress${reason}. Check your connection and reload.`, true);
});

// ---------- UI state ----------

function setUi(next) {
  ui = next;
  render(ui, {
    stats: statsText(),
    canAddNewItem: Boolean(learner)
  });
}

function statsText() {
  if (!learner) return "";
  const level = Math.max(0, Math.round(learner.level / 50) * 50);
  return `Level ≈ ${language.levelText(level, items)} · ${learner.cards.size} words practised`;
}

// ---------- Training flow ----------

function askNext({ newItem = false } = {}) {
  const item = chooseNextItem(learner, items, { skipped, newItem });
  if (!item) {
    setUi({ screen: "empty" });
    return;
  }

  const isNew = !learner.isAnswered(item);
  setUi({ screen: "question", problem: createProblem(item, { isNew }), hint: "" });
}

function submitAnswer(input) {
  if (ui.screen !== "question") return;

  if (!input.trim()) {
    setUi({ ...ui, hint: "Type your answer, or choose “I don't know”." });
    return;
  }

  const { item, type } = ui.problem;
  const grade = type.grade(item, input);

  if (grade.kind === "retry") {
    setUi({ ...ui, hint: grade.message });
    selectAnswer();
    return;
  }
  completeQuestion(grade);
}

function giveUp() {
  if (ui.screen !== "question") return;
  const { item, type } = ui.problem;
  completeQuestion(type.reveal(item));
}

function completeQuestion(grade) {
  const { problem } = ui;
  learner.recordAnswer(problem.item, grade.correct);

  skipped.clear();
  saveChanges();

  setUi({ screen: "feedback", problem, grade });
}

// Saves the cards changed since the last save: normally just the item that
// was answered, together with the answer counter and level.
function saveChanges() {
  const ids = learner.takeUnsaved();
  if (ids.length) saves.add(progressSnapshot(user.id, language.id, learner, ids));
}

function skip() {
  if (ui.screen !== "question") return;
  skipped.add(ui.problem.item.id);
  askNext();
}

function addNewItem() {
  if (ui.screen === "question") skipped.add(ui.problem.item.id);
  askNext({ newItem: true });
}

// ---------- Language ----------

function chooseLanguage(id) {
  language = languageById(id);
  localStorage.setItem(LAST_LANGUAGE_KEY, language.id);
  setTitle(language.title);
  if (user) startSession(user);
  else setUi({ screen: "login" });
}

async function switchLanguage() {
  setBusy($("languageBtn"), true);
  await saves.settled();  // progress is saved per language
  setBusy($("languageBtn"), false);
  learner = null;
  setStatus("");
  setUi({ screen: "language" });
}

// ---------- Session ----------

async function startSession(signedInUser) {
  const sessionLanguage = language;
  user = signedInUser;
  learner = null;
  skipped = new Set();

  $("userEmail").textContent = user.email || "";
  $("password").value = "";
  setStatus("");
  setAuthMessage("");
  setUi({ screen: "loading", message: "Loading your words…" });

  try {
    if (!wordlists.has(language.id)) {
      wordlists.set(language.id, await loadWordlist(language.wordlist, language.problem));
    }
    items = wordlists.get(language.id);
  } catch (error) {
    console.error(error);
    setUi({
      screen: "error",
      message: `Could not load the word list (${language.wordlist}). Please reload the page.`
    });
    return;
  }

  let saved;
  try {
    saved = await loadProgress(user.id, language.id, new Set(items.map(item => item.id)));
  } catch (error) {
    console.error(error);
    setUi({
      screen: "error",
      message: "Could not load your progress. Check your connection and reload the page."
    });
    return;
  }

  // The user may have signed out or switched language while progress was loading.
  if (user !== signedInUser || language !== sessionLanguage) return;

  learner = new Learner(items.length, saved);
  saveChanges();  // progress converted from the previous model
  askNext();
}

function endSession() {
  if (!user) return;
  user = null;
  learner = null;
  $("password").value = "";
  setUi({ screen: "login" });
}

// ---------- Account ----------

function readCredentials() {
  const email = $("email").value.trim();
  const password = $("password").value;

  if (!email || !password) {
    setAuthMessage("Enter an email and password first.", true);
    return null;
  }
  return { email, password };
}

async function signIn(event) {
  event.preventDefault();
  const credentials = readCredentials();
  if (!credentials) return;

  setBusy($("signinBtn"), true);
  setAuthMessage("Signing in…");

  try {
    const { data, error } = await db.auth.signInWithPassword(credentials);
    if (error) throw error;
    await startSession(data.user);
  } catch (error) {
    console.error(error);
    setAuthMessage(error.message, true);
  } finally {
    setBusy($("signinBtn"), false);
  }
}

async function signUp() {
  const credentials = readCredentials();
  if (!credentials) return;

  if (credentials.password.length < 6) {
    setAuthMessage("Password must be at least 6 characters.", true);
    return;
  }

  setBusy($("signupBtn"), true);
  setAuthMessage("Creating account…");

  try {
    const { data, error } = await db.auth.signUp(credentials);
    if (error) throw error;

    if (data.session) {
      await startSession(data.user);
    } else {
      // Email confirmation is enabled in Supabase.
      setAuthMessage("Account created! Check your email to confirm it, then log in.");
    }
  } catch (error) {
    console.error(error);
    setAuthMessage(error.message, true);
  } finally {
    setBusy($("signupBtn"), false);
  }
}

async function logOut() {
  setBusy($("logoutBtn"), true);
  await saves.settled();

  const { error } = await db.auth.signOut();
  setBusy($("logoutBtn"), false);

  if (error) {
    console.error(error);
    setStatus("Could not log out. Please try again.", true);
    return;
  }

  endSession();
  setAuthMessage("You have been logged out.");
}

async function resetProgress() {
  if (!learner) return;
  if (!confirm(`Reset all your ${language.english} progress? This cannot be undone.`)) return;

  setBusy($("resetBtn"), true);

  try {
    // Let pending saves finish so they cannot recreate deleted rows.
    await saves.settled();
    await deleteProgress(user.id, language.id);

    learner = new Learner(items.length);
    skipped = new Set();
    setStatus("Progress reset.");
    askNext();
  } catch (error) {
    console.error(error);
    setStatus("Could not reset your progress. Please try again.", true);
  } finally {
    setBusy($("resetBtn"), false);
  }
}

// ---------- Event wiring ----------

$("loginForm").addEventListener("submit", signIn);
$("signupBtn").addEventListener("click", signUp);
$("logoutBtn").addEventListener("click", logOut);
$("resetBtn").addEventListener("click", resetProgress);
$("languageBtn").addEventListener("click", switchLanguage);
$("authLanguageBtn").addEventListener("click", () => setUi({ screen: "language" }));
renderLanguageChoices(LANGUAGES, localStorage.getItem(LAST_LANGUAGE_KEY), chooseLanguage);

$("answerForm").addEventListener("submit", event => {
  event.preventDefault();
  submitAnswer(answerInput());
});
$("answer").addEventListener("input", () => {
  if (ui.screen === "question" && ui.hint) setUi({ ...ui, hint: "" });
});
$("dontKnowBtn").addEventListener("click", giveUp);
$("speakBtn").addEventListener("click", () => {
  if (ui.screen === "feedback") speak(ui.grade.answer, ui.problem.type.answerLang);
});
$("nextBtn").addEventListener("click", () => askNext());
$("skipBtn").addEventListener("click", skip);
$("introduceBtn").addEventListener("click", addNewItem);

// Starts on the language screen; a user who is still signed in goes straight
// to the words once a language is chosen.
async function init() {
  if (!db) {
    setUi({ screen: "language" });
    setAuthMessage(
      "Could not load the login service. Check your connection and reload the page.",
      true
    );
    $("signinBtn").disabled = true;
    $("signupBtn").disabled = true;
    return;
  }

  db.auth.onAuthStateChange(event => {
    if (event === "SIGNED_OUT") endSession();
  });

  const { data: { session } } = await db.auth.getSession();
  user = session?.user ?? null;
  setUi({ screen: "language" });
}

init();
