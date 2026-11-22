/*
  What the trainer believes the user knows. Independent of how items are asked.
  One system, no phases: every answer updates the same two estimates.

  Time is measured in answers: applicationTime is the user's answer counter,
  so items only fade while the user practises.

  1. Level: a belief over L, the position up to which the user knew items
     before training. Knowledge fades around L like an inverse sigmoid:

         P(item at pos was known | L) = sigmoid((L − pos) / LEVEL_STEEPNESS)

     The belief is a probability for each L on a grid, updated by Bayes with
     every first answer to an item (later answers are about memory, not
     prior knowledge). Answers allow for slips and lucky guesses:
     P(correct | known) = 1 − SLIP, P(correct | not known) = SLIP.

  2. Memory: each answered item has a strength x, the time t of its last
     answer, and the age a of the memory at that time. The probability of a
     correct answer is

         p = sigmoid(x − FORGETTING · ln(1 + Δ / a)),   Δ = answers since t

     Power-law forgetting measured from when the memory was formed, so of
     two memories equally strong now, the older one fades more slowly
     (Jost's law). Memories formed in the app count as new (a = 1); only
     items the user already knew before training are old.

     Updates:
     - Wrong answer (first or later): the item was not known; the answer
       shown afterwards forms a new memory, the same whatever came before:
       x = newMemoryStrength, a = 1.
     - Correct later answer: x ← x + LEARNING_RATE · (1 − p) (the Elo
       update): the more surprising the success, the more x grows.
     - Correct first answer: links memory to the level. x is the log-odds q
       that the user knew the item, given the level and that answer, and
       the memory is that old with probability q:
       a = 1 + q · (KNOWN_MEMORY_AGE − 1). A word that was very likely known
       therefore starts strong and barely fades.

  P(not known) (see notKnown) is what the scheduler uses: from memory for
  answered items, from a level L for the others.
*/

// After an answer, the item rests for a random number of answers in this
// range before it may come back, so items answered wrongly together don't
// keep coming back in the same order.
const MIN_GAP = 4;
const MAX_GAP = 10;

const DEFAULTS = {
  learningRate: 2,   // K: how far an answer moves the strength, scaled by its surprise
  forgetting: 0.5,   // β: power-law forgetting exponent; memory studies find ≈0.3–0.5
  // x of a memory just formed by seeing the answer. A word just failed is
  // likely failed again soon (p ≈ 0.05 after the average 7-answer rest), so
  // it comes back quickly; one correct answer then lifts it to p ≈ 0.6 and
  // pushes it back by ≈ 40 answers. Higher values space failed words out
  // more but, in simulation, learn fewer words (see README).
  newMemoryStrength: -2,
  random: Math.random
};

const LEVEL_STEEPNESS = 300;     // positions over which knowledge fades from likely to unlikely
const SLIP = 0.05;               // chance of missing a known item, or guessing an unknown one
const LEVEL_STEP = 10;           // resolution of the level belief, in positions
const LEVEL_SD_ON_LOAD = 400;    // uncertainty of a stored level when progress is loaded
const LEVEL_MEMORY = 0.98;       // older evidence about the level fades, so it can move
const MAX_STRENGTH = 10;         // P(known) = 0.99995; keeps logit finite
const KNOWN_MEMORY_AGE = 10000;  // age, in answers, of a memory from before training (≈100 days
                                 // of practice); forgetting over the next Δ answers is
                                 // FORGETTING · ln(1 + Δ/10000): 0.35 log-odds after 10000

// Earlier versions stored a stability S (answers until recall drops to 0.9)
// instead of the strength. Scores below this come from an even older model.
const OLD_MIN_STABILITY = 5;
const OLD_TARGET_RECALL = 0.9;

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const logit = (p) => Math.log(p / (1 - p));

function knownGivenLevel(level, pos) {
  return sigmoid((level - pos) / LEVEL_STEEPNESS);
}

function correctGivenLevel(level, pos) {
  return SLIP + (1 - 2 * SLIP) * knownGivenLevel(level, pos);
}

// The level may lie outside the list: below 0 for a complete beginner and
// beyond the end for someone who knows every item.
function levelAt(i) {
  return -2 * LEVEL_STEEPNESS + i * LEVEL_STEP;
}

export class Learner {
  /*
    itemCount: number of items, for the range of the level belief.
    saved: progress from storage, or null for a new user:
      { rows: Map(id -> { applicationTime, score, age }), applicationTime, level }
      A row with an age holds a strength; a row without one comes from the
      previous model and holds a stability S, which is converted. level is
      null for a user without a stored level: the belief then starts flat.
    options: overrides for DEFAULTS, e.g. for simulations.
  */
  constructor(itemCount, saved = null, options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.itemCount = itemCount;
    this.cards = new Map();          // id -> { applicationTime, strength, age, restUntil }
    this.unsaved = new Set();        // ids of cards changed since takeUnsaved()
    this.applicationTime = saved?.applicationTime ?? 0;
    this.#resetLevelBelief(saved?.level ?? null);

    for (const [id, row] of saved?.rows ?? []) {
      if (row.age != null) {
        this.cards.set(id, { applicationTime: row.applicationTime, strength: row.score, age: row.age });
      } else if (row.score >= OLD_MIN_STABILITY) {
        // S was the gap at which recall was 0.9: choose x so that p is 0.9 there too.
        const strength = logit(OLD_TARGET_RECALL) + this.options.forgetting * Math.log(1 + row.score);
        this.cards.set(id, { applicationTime: row.applicationTime, strength, age: 1 });
        this.unsaved.add(id);
      }
    }
  }

  isAnswered(item) {
    return this.cards.has(item.id);
  }

  isRested(item, now = this.applicationTime) {
    const card = this.cards.get(item.id);
    return !card || now >= (card.restUntil ?? card.applicationTime + MIN_GAP);
  }

  // Median of the level belief: the best single guess, for display and storage.
  get level() {
    let cumulative = 0;
    for (let i = 0; i < this.levelWeights.length; i++) {
      cumulative += this.levelWeights[i];
      if (cumulative >= 0.5) return levelAt(i);
    }
    return levelAt(this.levelWeights.length - 1);
  }

  // A level drawn from the belief (Thompson sampling). random: () => [0, 1).
  sampleLevel(random = Math.random) {
    let u = random();
    for (let i = 0; i < this.levelWeights.length; i++) {
      u -= this.levelWeights[i];
      if (u <= 0) return levelAt(i);
    }
    return levelAt(this.levelWeights.length - 1);
  }

  // Probability that the user does not know the item now: from memory if it
  // has been answered, otherwise from the given level.
  notKnown(item, level, now = this.applicationTime) {
    const card = this.cards.get(item.id);
    return card ? 1 - this.#recall(card, now) : 1 - knownGivenLevel(level, item.pos);
  }

  // Probability that the user answers correctly now, averaged over the level
  // belief for items not answered yet.
  knowledge(item, now = this.applicationTime) {
    const card = this.cards.get(item.id);
    if (card) return this.#recall(card, now);
    return this.levelWeights.reduce((sum, w, i) => sum + w * correctGivenLevel(levelAt(i), item.pos), 0);
  }

  recordAnswer(item, correct) {
    const now = this.applicationTime;
    this.applicationTime += 1;

    const card = this.cards.get(item.id);
    let strength, age;
    if (!correct) {
      strength = this.options.newMemoryStrength;
      age = 1;
    } else if (card) {
      strength = card.strength + this.options.learningRate * (1 - this.#recall(card, now));
      age = card.age;
    } else {
      const knewIt = this.#knownAfterFirstAnswer(item.pos);
      strength = logit(knewIt);
      age = 1 + knewIt * (KNOWN_MEMORY_AGE - 1);
    }
    // After the posterior above, which must use the level belief before this answer.
    if (!card) this.#observeLevel(item.pos, correct);

    strength = Math.min(Math.max(strength, -MAX_STRENGTH), MAX_STRENGTH);
    // restUntil is not stored: after a reload, items rest the minimum gap.
    const gap = MIN_GAP + Math.floor(this.options.random() * (MAX_GAP - MIN_GAP + 1));
    this.cards.set(item.id, { applicationTime: now, strength, age, restUntil: now + gap });
    this.unsaved.add(item.id);
  }

  // Ids of the cards changed since the last call; the caller saves them.
  takeUnsaved() {
    const ids = [...this.unsaved];
    this.unsaved.clear();
    return ids;
  }

  #recall(card, now) {
    const elapsed = now - card.applicationTime;
    return sigmoid(card.strength - this.options.forgetting * Math.log(1 + elapsed / card.age));
  }

  // P(the user knew the item | correct first answer), by Bayes over the level belief.
  #knownAfterFirstAnswer(pos) {
    let known = 0, total = 0;
    this.levelWeights.forEach((w, i) => {
      const k = knownGivenLevel(levelAt(i), pos);
      known += w * k * (1 - SLIP);
      total += w * (k * (1 - SLIP) + (1 - k) * SLIP);
    });
    return known / total;
  }

  // Flat when nothing is known yet, otherwise centred on a stored level.
  #resetLevelBelief(center) {
    this.levelLogBelief = [];
    for (let i = 0; levelAt(i) <= this.itemCount + 2 * LEVEL_STEEPNESS; i++) {
      this.levelLogBelief.push(
        center === null ? 0 : -((levelAt(i) - center) ** 2) / (2 * LEVEL_SD_ON_LOAD ** 2)
      );
    }
    this.#normalizeLevelBelief();
  }

  // Bayesian update of the level belief with one first answer.
  #observeLevel(pos, correct) {
    this.levelLogBelief = this.levelLogBelief.map((logP, i) => {
      const p = correctGivenLevel(levelAt(i), pos);
      return LEVEL_MEMORY * logP + Math.log(correct ? p : 1 - p);
    });
    this.#normalizeLevelBelief();
  }

  #normalizeLevelBelief() {
    const max = Math.max(...this.levelLogBelief);
    const weights = this.levelLogBelief.map(logP => Math.exp(logP - max));
    const total = weights.reduce((a, b) => a + b, 0);
    this.levelWeights = weights.map(w => w / total);
  }
}
