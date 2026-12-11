-- migrate:up
-- An associate or a visitor is a membership type (assoc_mmb, visit_mmb), as in the CRISalid model, not a grade: the
-- grades Chercheur_Asso and Chercheur_inv leave the reference list, with Benevole and CREM (unused) and ChC (now read
-- as Ch_CDD). lib/gradeTypology.ts holds the same list (test gradeTypology.test.ts).
SET LOCAL druid.actor = 'job:grade_reference';
DELETE FROM ref_corps_grade WHERE code IN ('Chercheur_Asso', 'Chercheur_inv', 'Benevole', 'CREM', 'ChC');

-- PhD students: the grade Doctorant and the employment type DOCTORANT follow each other (lib/phdStudent.ts), written
-- as the source grade_rule of both fields. It ranks first: the rule already weighs the sources of both fields, and
-- only a correction typed in the record beats it.
INSERT INTO field_source_priority (field, source, rank) VALUES
  ('corps_grade', 'grade_rule', 5),
  ('employment_type', 'grade_rule', 5)
ON CONFLICT DO NOTHING;

-- migrate:down
SET LOCAL druid.actor = 'job:grade_reference';
DELETE FROM field_source_priority WHERE source = 'grade_rule' AND field IN ('corps_grade', 'employment_type');
DELETE FROM person_field_value WHERE source = 'grade_rule' AND field IN ('corps_grade', 'employment_type');
INSERT INTO ref_corps_grade (code, label, category, extra) VALUES
  ('CREM', 'Chargé de recherche émérite', 'Chercheurs et assimilés › Chercheurs non titulaires, émérites et autres', '{"hceres": false}'),
  ('Chercheur_inv', 'Chercheur invité', 'Chercheurs et assimilés › Chercheurs non titulaires, émérites et autres', '{"hceres": false}'),
  ('ChC', 'Chercheur contractuel', 'Chercheurs et assimilés › Chercheurs non titulaires, émérites et autres', '{"hceres": false}'),
  ('Chercheur_Asso', 'Chercheur associé', 'Chercheurs et assimilés › Chercheurs non titulaires, émérites et autres', '{"hceres": false}'),
  ('Benevole', 'Chercheur bénévole', 'Chercheurs et assimilés › Chercheurs non titulaires, émérites et autres', '{"hceres": false}')
ON CONFLICT DO NOTHING;
