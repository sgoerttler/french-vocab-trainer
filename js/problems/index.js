/*
  Problem types: how an item is asked and graded. The learner model and the
  scheduler only see items and right/wrong, so a new kind of question needs
  a problem type here and items whose `type` names it.

  A problem type is an object with:

    id          matches item.type
    answerLang  language of the typed answer (for the input's lang attribute)

    present(item, { isNew }) -> {
      label,    small line above the prompt, e.g. "Translate into French"
      prompt,   the question itself
      context,  optional line below the prompt, e.g. an example sentence
      hint,     optional hint shown with the question
      tags      optional [{ label, color }]
    }

    grade(item, input) -> one of
      { kind: "retry", message }    not graded, the user should try again
      { kind: "answered", correct, title, answer, reading, yourAnswer, detail }
      title is one line. answer is shown large and read out in answerLang;
      reading (optional, short, e.g. pinyin) next to it, in the same line;
      detail (optional, any length) below the "Next card" button.

    reveal(item) -> { kind: "answered", correct: false, ... }   when the answer is left empty
*/

import { translation } from "./translation.js";
import { chinese } from "./chinese.js";

const PROBLEM_TYPES = new Map([translation, chinese].map(type => [type.id, type]));

// A problem is one item, asked once, with the problem type that asks it.
export function createProblem(item, { isNew }) {
  const type = PROBLEM_TYPES.get(item.type);
  if (!type) throw new Error(`Unknown problem type: ${item.type}`);
  return { item, type, view: type.present(item, { isNew }) };
}
