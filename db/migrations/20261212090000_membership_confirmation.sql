-- migrate:up
-- Lot 1 of druid-internal `docs/plan-retrait-validation.md` (decisions D2, D3): a reliable list confirms the
-- MEMBERSHIPS it names (« member of this lab according to this list, on this day »). The confirmation bounds the staff
-- counted by the bibliometrics (druid-biblio) and the ABES export; it never sets the presence, which the sources give.
-- It replaces the second meaning of person.presence_validated (« the person appears in a reliable list »).
ALTER TABLE membership
  ADD COLUMN confirmed_on date,
  ADD COLUMN confirmed_source text,
  ADD COLUMN confirmed_by text;

COMMENT ON COLUMN membership.confirmed_on IS 'Day a reliable list (lab list, HR list, lab website) confirmed this membership; NULL = not confirmed. Bounds the staff of the bibliometrics, never the presence.';
COMMENT ON COLUMN membership.confirmed_source IS 'Where the confirmation comes from (name and date of the list).';
COMMENT ON COLUMN membership.confirmed_by IS 'Account that confirmed the membership.';

-- Takeover: a validated person's validation is copied onto its memberships that have not ended (end date empty or not
-- past). 18 validations of the Grist era have no date: they get 2026-06-18, the day the validation layer was created
-- (the oldest date possible, so that they are the first to come up « to confirm again »).
SET LOCAL druid.actor = 'job:membership_confirmation';
UPDATE membership m
SET confirmed_on = COALESCE(p.presence_validated_on, DATE '2026-06-18'),
    confirmed_source = p.presence_validation_source,
    confirmed_by = p.presence_validated_by
FROM person p
WHERE p.id = m.person_id
  AND p.presence_validated
  AND (m.end_upper IS NULL OR m.end_upper >= CURRENT_DATE);

-- migrate:down
ALTER TABLE membership
  DROP COLUMN confirmed_on,
  DROP COLUMN confirmed_source,
  DROP COLUMN confirmed_by;
