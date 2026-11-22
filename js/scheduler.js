/*
  Which item comes next: the one with the highest

      usefulness(pos) × P(not known now)

  among items that are not resting (4–10 answers, drawn at random, after
  each answer; see learner.js). For answered items
  P(not known) comes from memory; for the others from a level drawn from the
  level belief (Thompson sampling). While the level is uncertain the drawn
  level varies from turn to turn, so items across the plausible range are
  tried and the belief sharpens quickly; once it is certain, every draw
  agrees and the choice is driven by usefulness and memory alone.

  Usefulness falls with frequency rank: (pos + 1)^−usefulnessExponent.
  It must not fall too steeply: with 1/rank (Zipf), the most frequent word is
  2000× as useful as one at rank 2000, so its tiny chance of being forgotten
  outweighs everything and the first few words are asked over and over.
  1/√rank (45× at rank 2000) leaves room for the user's level to matter.
*/

const DEFAULTS = {
  usefulnessExponent: 0.5
};

export function chooseNextItem(learner, items, { skipped = new Set(), newItem = false, random = Math.random, options = {} } = {}) {
  const { usefulnessExponent } = { ...DEFAULTS, ...options };
  const level = learner.sampleLevel(random);

  let best = null;
  for (const item of items) {
    if (skipped.has(item.id) || !learner.isRested(item)) continue;
    if (newItem && learner.isAnswered(item)) continue;

    const score = (item.pos + 1) ** -usefulnessExponent * learner.notKnown(item, level);
    if (!best || score > best.score) best = { item, score };
  }
  return best?.item ?? null;
}
