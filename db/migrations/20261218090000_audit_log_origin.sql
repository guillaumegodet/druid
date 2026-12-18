-- migrate:up
-- Origin of a change: `assistant` when the page assistant (lib/pageAgent.ts) made it after the person's
-- approval, NULL otherwise (forms, jobs, imports). The application sets `druid.origin` beside `druid.actor` for the
-- transaction, from the request header X-Druid-Origin; the trigger copies it.
ALTER TABLE audit_log ADD COLUMN origin text CHECK (origin IN ('assistant'));
COMMENT ON COLUMN audit_log.origin IS 'Origin of the change: assistant (page assistant, after approval); NULL otherwise. Copied from the setting druid.origin of the transaction.';

-- History of a record (GET /api/v1/people/:recordId/history): the rows of a person in the tables that carry person_id,
-- and the teams of its memberships.
CREATE INDEX audit_log_person ON audit_log ((COALESCE(after ->> 'person_id', before ->> 'person_id')))
  WHERE COALESCE(after ->> 'person_id', before ->> 'person_id') IS NOT NULL;
CREATE INDEX audit_log_membership_team ON audit_log ((COALESCE(after ->> 'membership_id', before ->> 'membership_id')))
  WHERE table_name = 'membership_team';

CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  bookkeeping constant text[] := ARRAY['updated_at', 'verified_at', 'checked_at', 'observed_at'];
BEGIN
  IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) - bookkeeping) = (to_jsonb(NEW) - bookkeeping) THEN
    RETURN NULL;
  END IF;
  INSERT INTO audit_log (table_name, row_id, action, actor, origin, before, after)
  VALUES (
    TG_TABLE_NAME,
    COALESCE(to_jsonb(NEW) ->> 'id', to_jsonb(OLD) ->> 'id'),
    lower(TG_OP),
    NULLIF(current_setting('druid.actor', true), ''),
    NULLIF(current_setting('druid.origin', true), ''),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
  );
  RETURN NULL;
END $$;

-- migrate:down
CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
  bookkeeping constant text[] := ARRAY['updated_at', 'verified_at', 'checked_at', 'observed_at'];
BEGIN
  IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) - bookkeeping) = (to_jsonb(NEW) - bookkeeping) THEN
    RETURN NULL;
  END IF;
  INSERT INTO audit_log (table_name, row_id, action, actor, before, after)
  VALUES (
    TG_TABLE_NAME,
    COALESCE(to_jsonb(NEW) ->> 'id', to_jsonb(OLD) ->> 'id'),
    lower(TG_OP),
    NULLIF(current_setting('druid.actor', true), ''),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
  );
  RETURN NULL;
END $$;
DROP INDEX audit_log_membership_team;
DROP INDEX audit_log_person;
ALTER TABLE audit_log DROP COLUMN origin;
