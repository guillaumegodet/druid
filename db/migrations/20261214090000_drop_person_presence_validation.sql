-- migrate:up
-- Lot 7 b of druid-internal `docs/plan-retrait-validation.md` (decision D10): the columns of the former presence
-- validation are dropped. Presence is deduced from the sources (decision 0017) and a reliable list confirms memberships
-- (membership.confirmed_*); no code reads or writes these columns since v3.8.0 (add before removing: the version before
-- this one runs on the migrated schema). Their content was copied to person_presence_validation_2026 by
-- 20261212110000_person_presence_validation_archive.sql, which stays. A row validated after that copy (a 3.7.0 still
-- running) is copied again here, so nothing is lost.
INSERT INTO person_presence_validation_2026 (person_id, validated, status, validated_on, validation_source, validation_scope, validated_by)
SELECT id, presence_validated, presence_status, presence_validated_on, presence_validation_source, presence_validation_scope,
       presence_validated_by
FROM person
WHERE presence_validated
   OR presence_status IS NOT NULL
   OR presence_validated_on IS NOT NULL
   OR presence_validation_source IS NOT NULL
   OR presence_validated_by IS NOT NULL
   OR cardinality(presence_validation_scope) > 0
ON CONFLICT (person_id) DO UPDATE SET
  validated = EXCLUDED.validated, status = EXCLUDED.status, validated_on = EXCLUDED.validated_on,
  validation_source = EXCLUDED.validation_source, validation_scope = EXCLUDED.validation_scope,
  validated_by = EXCLUDED.validated_by, archived_at = now();

ALTER TABLE person
  DROP COLUMN presence_validated,
  DROP COLUMN presence_status,
  DROP COLUMN presence_validated_on,
  DROP COLUMN presence_validation_source,
  DROP COLUMN presence_validation_scope,
  DROP COLUMN presence_validated_by;

-- migrate:down
-- The columns come back filled from the archive.
ALTER TABLE person
  ADD COLUMN presence_validated boolean NOT NULL DEFAULT false,
  ADD COLUMN presence_status text CHECK (presence_status IN ('PRESENT', 'DEPART', 'PARTI')),
  ADD COLUMN presence_validated_on date,
  ADD COLUMN presence_validation_source text,
  ADD COLUMN presence_validation_scope text[] NOT NULL DEFAULT '{}',
  ADD COLUMN presence_validated_by text;
UPDATE person p
SET presence_validated = a.validated, presence_status = a.status, presence_validated_on = a.validated_on,
    presence_validation_source = a.validation_source, presence_validation_scope = a.validation_scope,
    presence_validated_by = a.validated_by
FROM person_presence_validation_2026 a
WHERE a.person_id = p.id;
COMMENT ON COLUMN person.presence_validated IS 'A manager validated this record from a reliable list: the validation overrides the LDAP and the dates for what presence_validation_scope covers.';
COMMENT ON COLUMN person.presence_status IS 'Presence stated by the validation: PRESENT, DEPART (end announced) or PARTI (left).';
COMMENT ON COLUMN person.presence_validated_on IS 'Date of the validation; an old validation is shown as to review.';
COMMENT ON COLUMN person.presence_validation_source IS 'Where the validation comes from (name and date of the list or survey).';
COMMENT ON COLUMN person.presence_validation_scope IS 'What the validation covers: statut (presence), rattachement (memberships). Empty on a validated record = both.';
COMMENT ON COLUMN person.presence_validated_by IS 'Account that validated the record.';
