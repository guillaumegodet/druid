-- migrate:up
-- Task keys and links of the records without uid (docs/domaines/taches-doublons.md): such a record
-- was named `g<row id>` (its Annuaire row, i.e. a membership); it is now named by the key of its person
-- (scripts/lib/person_key.mjs): its uid when it got one since, else the UUID of the person. The detection job
-- (scripts/sync_tasks.cjs) computes the same keys from this release on: without this rename it would close every
-- open task of these records and open it again under the new key, losing its history.
-- The former key and link are kept in `extra` (former_key, former_link) for the way down. A task whose new key is
-- already taken (by another task, or by a twin of the same person) keeps its key: the most recent open one wins.
CREATE FUNCTION pg_temp.person_key_of_row(row_id text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(p.uid, p.id::text) FROM membership m JOIN person p ON p.id = m.person_id WHERE m.id::text = row_id
$$;

-- Every g<row id> token of a text, between the separators of a task key (: + >) or as the id of a record URL.
CREATE FUNCTION pg_temp.rekey(t text, token_re text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  m text[];
  out text := t;
  nk text;
BEGIN
  IF t IS NULL THEN RETURN NULL; END IF;
  FOR m IN SELECT regexp_matches(t, token_re, 'g') LOOP
    nk := pg_temp.person_key_of_row(m[2]);
    IF nk IS NOT NULL THEN
      out := regexp_replace(out, '(^|[:+>]|[?&]id=)g' || m[2] || '(?=$|[:+>&])', '\1' || nk);
    END IF;
  END LOOP;
  RETURN out;
END $$;

WITH candidate AS (
  SELECT t.id, t.key, t.link, t.status,
         pg_temp.rekey(t.key, '(^|[:+>])g([0-9]+)(?=$|[:+>])') AS new_key,
         pg_temp.rekey(t.link, '([?&]id=)g([0-9]+)(?=$|&)') AS new_link
  FROM task t
  WHERE t.key ~ '(^|[:+>])g[0-9]+($|[:+>])'
), ranked AS (
  SELECT c.*, row_number() OVER (PARTITION BY c.new_key ORDER BY (c.status IN ('a_faire', 'en_cours')) DESC, c.id DESC) AS rn
  FROM candidate c
  WHERE c.new_key IS DISTINCT FROM c.key
    AND NOT EXISTS (SELECT 1 FROM task x WHERE x.key = c.new_key)
)
UPDATE task t
SET key = r.new_key,
    link = r.new_link,
    extra = t.extra || jsonb_build_object('former_key', r.key) || CASE WHEN r.link IS DISTINCT FROM r.new_link
      THEN jsonb_build_object('former_link', r.link) ELSE '{}'::jsonb END
FROM ranked r
WHERE t.id = r.id AND r.rn = 1;

-- Links of the tasks keyed by membership (annuaire_arrivee_a_completer: `m<row id>`, unchanged) that open the record
-- by its row.
UPDATE task t
SET link = pg_temp.rekey(t.link, '([?&]id=)g([0-9]+)(?=$|&)'),
    extra = t.extra || jsonb_build_object('former_link', t.link)
WHERE t.link ~ '[?&]id=g[0-9]+($|&)'
  AND NOT t.extra ? 'former_link'
  AND pg_temp.rekey(t.link, '([?&]id=)g([0-9]+)(?=$|&)') IS DISTINCT FROM t.link;

-- migrate:down
UPDATE task
SET key = extra ->> 'former_key',
    link = CASE WHEN extra ? 'former_link' THEN extra ->> 'former_link' ELSE link END,
    extra = extra - 'former_key' - 'former_link'
WHERE extra ? 'former_key'
  AND NOT EXISTS (SELECT 1 FROM task x WHERE x.key = task.extra ->> 'former_key' AND x.id <> task.id);
UPDATE task
SET link = extra ->> 'former_link',
    extra = extra - 'former_link'
WHERE extra ? 'former_link' AND NOT extra ? 'former_key';
