import React, { useEffect, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { assigneeLabel, assigneeOptions, loadTaskAssignees, type TaskAssignee } from '../../lib/tasks';

interface Props {
  value: string;
  onChange: (username: string) => void;
  className?: string;
}

/** Assignee of a task, picked among the administrators (/api/tasks/assignees). Falls back to a free
 * username when the list is unavailable (no Keycloak admin account on the instance, Keycloak down). */
export const AssigneeSelect: React.FC<Props> = ({ value, onChange, className }) => {
  const { t } = useLingui();
  // undefined = loading, null = unavailable
  const [assignees, setAssignees] = useState<TaskAssignee[] | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    loadTaskAssignees().then((list) => { if (alive) setAssignees(list); });
    return () => { alive = false; };
  }, []);

  if (assignees === null) {
    return <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t`Username`} aria-label={t`Assigned to`} className={className} />;
  }
  const options = assignees === undefined
    ? (value ? [{ username: value, name: '' }] : [])
    : assigneeOptions(assignees, value);
  return (
    <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} disabled={assignees === undefined} aria-label={t`Assigned to`} className={className}>
      <option value="">{t`Unassigned`}</option>
      {options.map((o) => {
        const username = o.username;
        return (
          <option key={username} value={username}>
            {'stale' in o && o.stale ? t`${username} (not an administrator)` : assigneeLabel(o)}
          </option>
        );
      })}
    </NativeSelect>
  );
};
