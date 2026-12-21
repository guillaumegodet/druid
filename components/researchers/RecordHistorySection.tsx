import React, { useState } from 'react';
import { Bot, ChevronDown, ChevronRight, History } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { I18n, MessageDescriptor } from '@lingui/core';
import { DirectoryApi } from '../../lib/directoryApi';
import { apiErrorText } from '../../lib/apiErrors';
import { SHORT_DATE_TIME, fmtDateTime } from '../../lib/format';
import { STATUS_LABELS, taskTypeLabel, type TaskStatus } from '../../lib/tasks';
import type { HistoryChange, HistoryEntry } from '../../lib/recordHistory';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

// « Changes » block of the researcher record: who changed the record, when, and what (field names, never their values),
// read from the PostgreSQL audit log on demand. The changes the page assistant made after approval are marked.

/** Readable names of the columns of the person, its memberships, identifiers and links; unknown ones stay as they are. */
const FIELD_LABELS: Record<string, MessageDescriptor> = {
  uid: msg`uid`, last_name: msg`last name`, first_name: msg`first name`, civility: msg`civility`, email: msg`e-mail`,
  nationality: msg`nationality`, birth_date: msg`birth date`, corps_grade: msg`grade`, employment_type: msg`employment type`,
  hdr: msg`HDR`, hdr_year: msg`HDR year`, doctoral_school: msg`doctoral school`, employer_id: msg`employer`,
  employment_start: msg`employment start`, employment_end: msg`employment end`, ldap_state: msg`LDAP account`,
  hr_id: msg`agent number`, fte_ratio: msg`FTE`, fte_research: msg`research FTE`, photo_url: msg`photo`,
  directory_url: msg`directory page`, note: msg`note`, no_research_duty: msg`without research duty`,
  structure_id: msg`lab`, lab_label: msg`lab`, type: msg`membership type`, role: msg`role`, start_date: msg`start date`,
  end_date: msg`end date`, team_labels: msg`teams`, confirmed_on: msg`confirmation`, confirmed_source: msg`confirmation`,
  confirmed_by: msg`confirmation`, duplicate_decision: msg`duplicate decision`, source: msg`source`, value: msg`value`,
  is_primary: msg`primary value`, url: msg`address`, kind: msg`kind`,
};

const fieldsText = (i18n: I18n, fields: string[]) =>
  [...new Set(fields.map((f) => (FIELD_LABELS[f] ? i18n._(FIELD_LABELS[f]) : f)))].join(', ');

/** One change as a sentence. */
const changeText = (i18n: I18n, c: HistoryChange): string => {
  const subject = c.subject ?? '';
  const fields = fieldsText(i18n, c.fields);
  switch (c.table) {
    case 'person':
      if (c.action === 'insert') return i18n._(msg`Record created`);
      if (c.action === 'delete') return i18n._(msg`Record deleted`);
      return i18n._(msg`Record: ${fields}`);
    case 'person_identifier':
      if (c.action === 'insert') return i18n._(msg`Identifier ${subject} added`);
      if (c.action === 'delete') return i18n._(msg`Identifier ${subject} removed`);
      return i18n._(msg`Identifier ${subject}: ${fields}`);
    case 'membership':
      if (c.action === 'insert') return i18n._(msg`Membership ${subject} added`);
      if (c.action === 'delete') return i18n._(msg`Membership ${subject} removed`);
      return i18n._(msg`Membership ${subject}: ${fields}`);
    case 'membership_team':
      if (c.action === 'insert') return i18n._(msg`Team ${subject} added`);
      if (c.action === 'delete') return i18n._(msg`Team ${subject} removed`);
      return i18n._(msg`Team ${subject} changed`);
    case 'person_link':
      if (c.action === 'insert') return i18n._(msg`Link ${subject} added`);
      if (c.action === 'delete') return i18n._(msg`Link ${subject} removed`);
      return i18n._(msg`Link ${subject}: ${fields}`);
    case 'task': {
      const status = c.status && c.status in STATUS_LABELS ? i18n._(STATUS_LABELS[c.status as TaskStatus]) : (c.status ?? '');
      const type = taskTypeLabel(i18n, subject);
      if (c.action === 'insert') return i18n._(msg`Task “${type}” opened`);
      if (c.action === 'delete') return i18n._(msg`Task “${type}” removed`);
      return i18n._(msg`Task “${type}”: ${status}`);
    }
    default:
      return '';
  }
};

export const RecordHistorySection: React.FC<{ recordId: number }> = ({ recordId }) => {
  const { t, i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try { setEntries(await DirectoryApi.history(recordId)); } catch (e) { setError(apiErrorText(e)); } finally { setLoading(false); }
  };
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !entries && !loading) void load();
  };

  return (
    <Card className="p-5 flex flex-col gap-3" data-agent-target="researcher-history">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="flex items-center gap-2 text-left font-disp font-semibold text-sm text-foreground">
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        <History className="w-4 h-4" /> <Trans>Changes</Trans>
      </button>
      {open && (
        <>
          <p className="text-xs text-muted-foreground">
            <Trans>The latest changes of the record, its identifiers, memberships and tasks: who made them and when. The values themselves are not shown.</Trans>
          </p>
          {error && (
            <p className="text-xs text-destructive">
              {error} <Button variant="link" size="sm" onClick={() => void load()}><Trans>Try again</Trans></Button>
            </p>
          )}
          {loading && <p className="text-xs text-muted-foreground"><Trans>Loading…</Trans></p>}
          {entries && entries.length === 0 && <p className="text-xs text-muted-foreground"><Trans>No change recorded.</Trans></p>}
          {entries && entries.length > 0 && (
            <ul className="flex flex-col divide-y divide-ink/5 dark:divide-white/10">
              {entries.map((e, i) => (
                <li key={`${e.at}-${i}`} className="py-2 flex flex-col gap-0.5 text-xs">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-muted-foreground tabular-nums">{fmtDateTime(e.at, SHORT_DATE_TIME)}</span>
                    <b className="text-foreground">{e.actor || t`unnamed author`}</b>
                    {e.origin === 'assistant' && (
                      <Badge variant="info" size="sm"><Bot /> <Trans>by the assistant</Trans></Badge>
                    )}
                  </span>
                  <span className="text-foreground-secondary">{e.changes.map((c) => changeText(i18n, c)).filter(Boolean).join(' · ')}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
};
