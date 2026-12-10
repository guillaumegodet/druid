-- migrate:up
-- Lot 1 of druid-internal `docs/plan-sans-obligation-recherche.md`: the « Sans obligation de recherche » box of the
-- record, which replaces the HR label employment_type_label (a Grist leftover that no source feeds any more). It sets
-- staff with no research duty apart in the alignment pages and lets the exports leave them out.
--
-- Nullable on purpose (refinement of D1): NULL = no source has said anything, false = a source or a user said the
-- person does research, true = no research duty. The API reads NULL as unchecked. A NOT NULL DEFAULT false column
-- would make seed_person_field_value (which seeds every field of field_source_priority from the person column)
-- record « false » for every person, and the records nobody has checked could no longer be told apart.
ALTER TABLE person ADD COLUMN no_research_duty boolean;
COMMENT ON COLUMN person.no_research_duty IS
  'No statutory research duty (« Sans obligation de recherche »): support staff left out of the research staff. NULL = no source has said; read as false. Merged by source.';

-- Order of the sources (D5): the lab knows who does research among its engineers, the HR list does not, so the lab
-- file and the lab website come before the HR file, unlike the other fields. grade_rule = default from the grade
-- (lot 2), legacy = the former HR label. No LDAP source: dynaCategorie does not say it.
-- Defaults of a new field: ON CONFLICT DO NOTHING (an instance's settings win). They are not a change of the
-- instance's settings: the audit trigger (Administration › Record sources) is off while they are written, so that a
-- new tenant's audit log starts empty.
ALTER TABLE field_source_priority DISABLE TRIGGER field_source_priority_audit;
INSERT INTO field_source_priority (field, source, rank) VALUES
  ('no_research_duty', 'lab_file', 40),
  ('no_research_duty', 'site', 50),
  ('no_research_duty', 'hr_file', 60),
  ('no_research_duty', 'grade_rule', 80),
  ('no_research_duty', 'legacy', 90)
ON CONFLICT DO NOTHING;
ALTER TABLE field_source_priority ENABLE TRIGGER field_source_priority_audit;

-- No seed here: the column is empty everywhere. The values come in lot 2 (default from the grade, former HR label).

-- migrate:down
DELETE FROM person_field_value WHERE field = 'no_research_duty';
ALTER TABLE field_source_priority DISABLE TRIGGER field_source_priority_audit;
DELETE FROM field_source_priority WHERE field = 'no_research_duty';
ALTER TABLE field_source_priority ENABLE TRIGGER field_source_priority_audit;
ALTER TABLE person DROP COLUMN no_research_duty;
