-- migrate:up
-- Lot 6 b of druid-internal `docs/plan-sans-obligation-recherche.md` (decision D11): the former HR label
-- employment_type_label (`LIB_TYPE_EMPLOI` of the Grist Annuaire) is dropped. No source has fed it since the move to
-- PostgreSQL; the « Sans obligation de recherche » box (person.no_research_duty) replaces it, and no code reads it
-- since v3.3.0 (add before removing: the version before this one runs on the migrated schema). Its two uses are gone:
-- - the box took it over once, on 2026-12-10 (source `legacy` of person_field_value, which stays);
-- - its « EMERITE » was an emeritus trace: every record it marked carries an emeritus corps (PREM, DREM, MCFEM).
-- IF EXISTS: the demo databases already lost the column (a first version of this migration, withdrawn before any
-- release). Take a dump before: the labels are not kept anywhere else.
ALTER TABLE person DROP COLUMN IF EXISTS employment_type_label;

-- migrate:down
-- The column comes back empty: the labels are only in the dumps taken before.
ALTER TABLE person ADD COLUMN IF NOT EXISTS employment_type_label text;
COMMENT ON COLUMN person.employment_type_label IS 'Label of employment_type as the HR system gives it.';
