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

  show("authScreen", ui.screen === "login");
  show("app", ui.screen !== "login");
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
    if (entered) $("answer").focus();
  } else {
    renderResult(ui.problem, ui.grade);
    if (entered) {
      $("nextBtn").focus();
      speak(ui.grade.answer, ui.problem.type.answerLang);
    }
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
  $("promptContext").textContent = view.context ?? "";
  $("promptHint").textContent = view.hint ?? "";
  show("promptHint", Boolean(view.hint));

  $("answer").value = "";
  $("answer").lang = type.answerLang ?? "";
  $("correctAnswer").lang = type.answerLang ?? "";
  $("resultDetail").lang = type.answerLang ?? "";
}

// Reads text aloud with the browser's speech synthesis (no API key needed).
// Prefers a Google voice for the language (Chrome has "Google français").
const SPEECH_LOCALES = { fr: "fr-FR" };

export function speak(text, lang) {
  if (!text || !lang || !("speechSynthesis" in window)) return;
  const locale = SPEECH_LOCALES[lang] ?? lang;
  const voices = speechSynthesis.getVoices().filter(voice => voice.lang.startsWith(lang));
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
