-- migrate:up
-- « Unknown » answers of the « Mon suivi » quality indicators (docs/domaines/taches-doublons.md): the lab does not know
-- this value of a membership (type, arrival date, team), and says so once, so that the indicator stops asking for it.
-- The value itself stays empty. Written by the lab's correspondents or the central team; removed with the membership.
CREATE TABLE membership_unknown (
  membership_id bigint NOT NULL REFERENCES membership (id) ON DELETE CASCADE,
  field         text NOT NULL CHECK (field IN ('membership_type', 'arrival_date', 'team')),
  set_by        text NOT NULL,
  set_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, field)
);
-- Audited like the membership it qualifies (the answer is a manual correction of its author).
CREATE TRIGGER membership_unknown_audit AFTER INSERT OR UPDATE OR DELETE ON membership_unknown FOR EACH ROW EXECUTE FUNCTION audit_row();

COMMENT ON TABLE membership_unknown IS 'Membership values the lab says it does not know (« Mon suivi » quality indicators): not asked again.';
COMMENT ON COLUMN membership_unknown.field IS 'membership_type, arrival_date or team.';
COMMENT ON COLUMN membership_unknown.set_by IS 'Account that answered « unknown ».';

-- migrate:down
DROP TABLE membership_unknown;
