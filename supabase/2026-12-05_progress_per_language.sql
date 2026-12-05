-- Keeps progress per language: adds a lang column to both progress tables and
-- makes it part of their unique keys. Existing rows are French progress and
-- get lang = 'fr'. Run once in the Supabase SQL editor, at the same time as
-- deploying the app version that sends lang (older versions upsert on the
-- old keys, which this removes).

begin;

alter table public.word_progress       add column if not exists lang text not null default 'fr';
alter table public.user_training_state add column if not exists lang text not null default 'fr';

-- Drop the old unique keys, (user_id, word_id) and (user_id), whatever they
-- are called and whether they are constraints or bare unique indexes.
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
    from pg_constraint c
    where c.contype in ('u', 'p')
      and (
        (c.conrelid = 'public.word_progress'::regclass and
         (select array_agg(a.attname::text order by a.attname)
            from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey))
           = array['user_id', 'word_id'])
        or
        (c.conrelid = 'public.user_training_state'::regclass and
         (select array_agg(a.attname::text)
            from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey))
           = array['user_id'])
      )
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;

  for r in
    select i.indexrelid::regclass as idx
    from pg_index i
    where i.indisunique
      and not exists (select 1 from pg_constraint c where c.conindid = i.indexrelid)
      and (
        (i.indrelid = 'public.word_progress'::regclass and
         (select array_agg(a.attname::text order by a.attname)
            from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any (i.indkey))
           = array['user_id', 'word_id'])
        or
        (i.indrelid = 'public.user_training_state'::regclass and
         (select array_agg(a.attname::text)
            from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any (i.indkey))
           = array['user_id'])
      )
  loop
    execute format('drop index %s', r.idx);
  end loop;
end $$;

alter table public.word_progress
  add constraint word_progress_user_lang_word_key unique (user_id, lang, word_id);
alter table public.user_training_state
  add constraint user_training_state_user_lang_key unique (user_id, lang);

commit;
