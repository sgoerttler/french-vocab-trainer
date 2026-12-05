/*
  Progress is stored per user and language (lang, see languages.js) in Supabase:
  - word_progress: one row per answered item; score holds the strength x,
    application_time the answer count t of the last answer and memory_age
    the age a of the memory (see learner.js). Rows without memory_age come
    from the previous model, whose score was a stability S; the Learner
    converts them and the converted rows are saved again.
  - user_training_state: the answer counter, and the estimated level
    (rounded) in level_low. Without it, the level belief starts flat.
*/

const PAGE_SIZE = 1000;

export const db = window.supabase
  ? window.supabase.createClient(
    "https://yoavlfdxqsngsgzuhxzy.supabase.co",
    "sb_publishable_zhLpe6jD4nIpJF0zJMXUjw_NmryPc2P"
  )
  : null;

// Returns the saved progress in the form the Learner constructor takes.
// Rows for unknown ids are dropped.
export async function loadProgress(userId, lang, knownIds) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db
      .from("word_progress")
      .select("word_id, application_time, score, memory_age")
      .eq("user_id", userId)
      .eq("lang", lang)
      .gte("application_time", 0)
      .order("word_id")
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  const { data: saved, error } = await db
    .from("user_training_state")
    .select("level_low, application_time")
    .eq("user_id", userId)
    .eq("lang", lang)
    .maybeSingle();

  if (error) throw error;

  const byId = new Map();
  let lastAnswered = -1;

  for (const row of rows) {
    const id = String(row.word_id);
    lastAnswered = Math.max(lastAnswered, row.application_time);
    if (knownIds.has(id) && Number.isFinite(row.score)) {
      byId.set(id, { applicationTime: row.application_time, score: row.score, age: row.memory_age ?? null });
    }
  }

  return {
    rows: byId,
    applicationTime: Math.max(saved?.application_time ?? 0, lastAnswered + 1),
    level: saved?.level_low ?? null
  };
}

// Takes a snapshot of the learner now, and returns a function that uploads it.
// Snapshotting first means a later answer or a reset cannot change what an
// already queued save writes.
export function progressSnapshot(userId, lang, learner, changedIds) {
  const updatedAt = new Date().toISOString();
  const progressRows = changedIds.map(id => ({
    user_id: userId,
    lang,
    word_id: id,
    score: learner.cards.get(id).strength,
    application_time: learner.cards.get(id).applicationTime,
    memory_age: learner.cards.get(id).age,
    updated_at: updatedAt
  }));
  const stateRow = {
    user_id: userId,
    lang,
    level_low: Math.round(learner.level),
    level_high: learner.itemCount - 1,
    application_time: learner.applicationTime
  };

  return async () => {
    for (let i = 0; i < progressRows.length; i += PAGE_SIZE) {
      const { error } = await db
        .from("word_progress")
        .upsert(progressRows.slice(i, i + PAGE_SIZE), { onConflict: "user_id,lang,word_id" });
      if (error) throw error;
    }

    const { error } = await db
      .from("user_training_state")
      .upsert(stateRow, { onConflict: "user_id,lang" });
    if (error) throw error;
  };
}

export async function deleteProgress(userId, lang) {
  for (const table of ["word_progress", "user_training_state"]) {
    const { error } = await db.from(table).delete().eq("user_id", userId).eq("lang", lang);
    if (error) throw error;
  }
}

// Saves run one after another, so they reach the database in answer order.
export function createSaveQueue(onError) {
  let tail = Promise.resolve();
  return {
    add(task) {
      tail = tail.then(task).catch(onError);
      return tail;
    },
    // Resolves once every queued save has finished.
    settled() {
      return tail;
    }
  };
}
