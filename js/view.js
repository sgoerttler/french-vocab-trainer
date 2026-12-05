/*
  All DOM output. render(ui) draws the whole screen from the UI state, so
  what is visible always follows from that one object (see app.js for the
  states). The only DOM state kept here is what the user is typing.
*/

export const $ = (id) => document.getElementById(id);

const show = (id, visible) => $(id).classList.toggle("hidden", !visible);

let previous = { screen: null, problem: null };

export function render(ui, { stats = "", canAddNewItem = false } = {}) {
  const entered = ui.screen !== previous.screen || ui.problem !== previous.problem;
  const newProblem = ui.problem && ui.problem !== previous.problem;
  previous = { screen: ui.screen, problem: ui.problem };

  show("languageScreen", ui.screen === "language");
  show("authScreen", ui.screen === "login");
  show("app", ui.screen !== "login" && ui.screen !== "language");
  if (ui.screen === "language") {
    if (entered) ($("languageChoices").querySelector(".last") ?? $("languageChoices").firstElementChild)?.focus();
    return;
  }
  if (ui.screen === "login") {
    if (entered) $("email").focus();
    return;
  }

  const hasProblem = ui.screen === "question" || ui.screen === "feedback";

  $("stats").textContent = stats;
  show("loadingState", ui.screen === "loading" || ui.screen === "error");
  $("loadingText").textContent = ui.message ?? "";
  show("emptyState", ui.screen === "empty");
  show("questionArea", hasProblem);

  $("skipBtn").disabled = ui.screen !== "question";
  show("introduceBtn", canAddNewItem);
  $("introduceBtn").disabled = !hasProblem;

  if (!hasProblem) return;

  if (newProblem) renderPrompt(ui.problem);

  show("answerForm", ui.screen === "question");
  show("speakBtn", "speechSynthesis" in window);
  show("result", ui.screen === "feedback");

  if (ui.screen === "question") {
    $("answerHint").textContent = ui.hint;
    show("answerHint", Boolean(ui.hint));
    if (entered) focusWithoutJump($("answer"));
  } else {
    renderResult(ui.problem, ui.grade);
    if (entered) {
      // Scroll only as far as the answer, not down to the button: the top of
      // the card stays in view, and Enter still works since the button has focus.
      focusWithoutJump($("nextBtn"), $("correctAnswer"));
      speak(ui.grade.answer, ui.problem.type.answerLang);
    }
  }
}

// Plain focus() centres the element in the window when it is not fully
// visible, so the page jumped on every question and answer. This scrolls
// only as far as needed to show it, and not at all if it is visible.
function focusWithoutJump(element, showElement = element) {
  element.focus({ preventScroll: true });
  showElement.scrollIntoView({ block: "nearest" });
}

// One button per language; the one used last is marked, and focused.
export function renderLanguageChoices(languages, lastId, onChoose) {
  $("languageChoices").replaceChildren(...languages.map(language => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "language-choice" + (language.id === lastId ? " last" : "");
    button.lang = language.id;
    button.innerHTML = `<span class="language-name"></span><span class="language-english"></span>`;
    button.querySelector(".language-name").textContent = language.name;
    button.querySelector(".language-english").textContent = language.english;
    button.addEventListener("click", () => {
      for (const other of $("languageChoices").children) other.classList.toggle("last", other === button);
      onChoose(language.id);
    });
    return button;
  }));
}

export function setTitle(title) {
  document.title = `${title} Flashcard Box`;
  for (const id of ["authTitle", "appTitle"]) {
    $(id).replaceChildren(title, document.createElement("br"), "Flashcard Box");
  }
}

function renderPrompt({ type, view }) {
  $("tag").replaceChildren(...(view.tags ?? []).map(({ label, color }) => {
    const pill = document.createElement("span");
    pill.className = "tag-pill";
    pill.textContent = label;
    pill.style.backgroundColor = color;
    return pill;
  }));

  $("promptLabel").textContent = view.label;
  $("promptText").textContent = view.prompt;
  fitPrompt();
  $("promptContext").textContent = view.context ?? "";
  $("promptHint").textContent = view.hint ?? "";
  show("promptHint", Boolean(view.hint));

  $("answer").value = "";
  $("answer").lang = type.answerLang ?? "";
  $("correctAnswer").lang = type.answerLang ?? "";
  $("resultDetail").lang = type.answerLang ?? "";
}

// Shrinks the prompt until it fits in three lines, so on a phone the whole
// word stays visible above the on-screen keyboard.
const PROMPT_MAX_LINES = 3;
const PROMPT_MIN_PX = 18;
const PROMPT_LINE_HEIGHT = 1.15; // matches #promptText in style.css

function fitPrompt() {
  const el = $("promptText");
  el.style.fontSize = "";
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (size > PROMPT_MIN_PX &&
         el.offsetHeight > PROMPT_MAX_LINES * size * PROMPT_LINE_HEIGHT + 1) {
    size -= 1;
    el.style.fontSize = `${size}px`;
  }
}

// Refit on rotation, but not when only the height changes (keyboard opening).
let lastWidth = window.innerWidth;
window.addEventListener("resize", () => {
  if (window.innerWidth === lastWidth) return;
  lastWidth = window.innerWidth;
  if ($("promptText").textContent) fitPrompt();
});

// Reads text aloud with the browser's speech synthesis (no API key needed).
// Prefers a voice for the exact locale (Mandarin from mainland China, not
// Cantonese from Hong Kong), and a Google one among them (Chrome has
// "Google français" and "Google 普通话（中国大陆）").
const SPEECH_LOCALES = { fr: "fr-FR", zh: "zh-CN" };

export function speak(text, lang) {
  if (!text || !lang || !("speechSynthesis" in window)) return;
  const locale = SPEECH_LOCALES[lang] ?? lang;
  const voiceLang = (voice) => voice.lang.replace("_", "-");
  const all = speechSynthesis.getVoices();
  const exact = all.filter(voice => voiceLang(voice) === locale);
  const voices = exact.length ? exact : all.filter(voice => voiceLang(voice).startsWith(lang));
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = locale;
  utterance.voice = voices.find(voice => voice.name.includes("Google")) ?? voices[0] ?? null;
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
}

function renderResult(problem, grade) {
  $("result").classList.toggle("correct", grade.correct);
  $("result").classList.toggle("wrong", !grade.correct);
  $("resultTitle").textContent = grade.title;
  $("correctAnswer").textContent = grade.answer;
  $("yourAnswer").textContent = grade.yourAnswer ? `You wrote: ${grade.yourAnswer}` : "";
  show("yourAnswer", Boolean(grade.yourAnswer));
  $("resultDetail").textContent = grade.detail ?? "";
}

export function answerInput() {
  return $("answer").value;
}

export function selectAnswer() {
  $("answer").select();
}

export function setStatus(message, isError = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", isError);
}

export function setAuthMessage(message, isError = false) {
  $("authMessage").textContent = message;
  $("authMessage").classList.toggle("error", isError);
}

export function setBusy(button, busy) {
  button.disabled = busy;
  button.classList.toggle("loading", busy);
}
