-- migrate:up
-- Archive of the former presence validation (decision 0017, lot 7 of the plan for retiring the validation): the
-- presence is deduced from the sources and a reliable list confirms memberships (membership.confirmed_*). Nothing reads
-- the person.presence_* columns any more; they are copied here before they are dropped in the next release, so that
-- the history of the validations (who validated what, when, from which list) stays readable.
CREATE TABLE person_presence_validation_2026 (
  person_id          uuid PRIMARY KEY REFERENCES person (id) ON DELETE CASCADE,
  validated          boolean NOT NULL,
  status             text,
  validated_on       date,
  validation_source  text,
  validation_scope   text[] NOT NULL,
  validated_by       text,
  archived_at        timestamptz NOT NULL DEFAULT now()
);

INSERT INTO person_presence_validation_2026 (person_id, validated, status, validated_on, validation_source, validation_scope, validated_by)
SELECT id, presence_validated, presence_status, presence_validated_on, presence_validation_source, presence_validation_scope,
       presence_validated_by
FROM person
WHERE presence_validated
   OR presence_status IS NOT NULL
   OR presence_validated_on IS NOT NULL
   OR presence_validation_source IS NOT NULL
   OR presence_validated_by IS NOT NULL
   OR cardinality(presence_validation_scope) > 0;

COMMENT ON TABLE person_presence_validation_2026 IS 'Archive of the former presence validation (person.presence_*), copied when it was retired in December 2026 (decision 0017). Read only.';
COMMENT ON COLUMN person_presence_validation_2026.validated IS 'Former person.presence_validated.';
COMMENT ON COLUMN person_presence_validation_2026.status IS 'Former person.presence_status: validated presence (PRESENT, DEPART, PARTI).';
COMMENT ON COLUMN person_presence_validation_2026.validated_on IS 'Former person.presence_validated_on.';
COMMENT ON COLUMN person_presence_validation_2026.validation_source IS 'Former person.presence_validation_source: the reliable list.';
COMMENT ON COLUMN person_presence_validation_2026.validation_scope IS 'Former person.presence_validation_scope (statut, rattachement).';
COMMENT ON COLUMN person_presence_validation_2026.validated_by IS 'Former person.presence_validated_by.';
COMMENT ON COLUMN person_presence_validation_2026.archived_at IS 'When the row was copied.';

-- migrate:down
DROP TABLE person_presence_validation_2026;
