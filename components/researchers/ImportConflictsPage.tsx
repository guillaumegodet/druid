import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, Check, Undo2, PenLine, User, AlertTriangle, ExternalLink } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  ImportConflictsApi, FIELD_LABELS, FAMILY_LABELS, RESOLVE_BATCH, isDateField,
  type ConflictTable, type ConflictDecision, type ImportConflict,
} from '../../lib/importConflicts';
import { apiErrorText } from '../../lib/apiErrors';
import type { AuditOrigin } from '../../lib/auditOrigin';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildImportConflictsSection, type ImportConflictFilters, type ImportConflictsLive } from './conflictsAgent';
import { StatCard } from './alignAtoms';
import { Button } from '../ui/button';
import { Spinner } from '../ui/spinner';
import { Tooltip } from '../ui/tooltip';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';

interface Props {
  tables: ConflictTable[];
  /** Called after each resolution (refreshes the tab counter and the researchers). */
  onResolved: () => void;
}

const MAX_PEOPLE = 80;

/**
 * « À traiter › Conflits annuaire <source> »: one card per person, one line per Annuaire cell
 * where the imported directory and Druid disagree. Each line is settled by keeping the current
 * value, taking the imported one, or typing another; the bulk bar applies one choice to every
 * displayed line (after an inline confirmation). Only open, still diverging lines are listed.
 */
export const ImportConflictsPage: React.FC<Props> = ({ tables, onResolved }) => {
  const { t, i18n } = useLingui();
  const [table, setTable] = useState(() => (tables.find((x) => x.open > 0) ?? tables[0])?.id ?? '');
  const [items, setItems] = useState<ImportConflict[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [family, setFamily] = useState('');
  const [field, setField] = useState('');
  const [query, setQuery] = useState('');
  const [other, setOther] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [pendingBulk, setPendingBulk] = useState<'import' | 'current' | null>(null);
  const source = tables.find((x) => x.id === table)?.source ?? '';

  const load = async () => {
    if (!table) return;
    setLoading(true);
    setError('');
    try { setItems((await ImportConflictsApi.list(table)).conflicts); }
    catch (e) { setError(apiErrorText(e)); setItems((prev) => prev ?? []); }
    finally { setLoading(false); }
  };
  useEffect(() => { setItems(null); load(); }, [table]);

  const fieldLabel = (f: string) => (FIELD_LABELS[f] ? i18n._(FIELD_LABELS[f]) : f);

  const fieldCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of items ?? []) if (!family || c.family === family) m.set(c.field, (m.get(c.field) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [items, family]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? [])
      .filter((c) => !family || c.family === family)
      .filter((c) => !field || c.field === field)
      .filter((c) => !q || `${c.person} ${c.lab} ${c.current} ${c.imported}`.toLowerCase().includes(q));
  }, [items, family, field, query]);

  const people = useMemo(() => {
    const m = new Map<number, ImportConflict[]>();
    for (const c of rows) m.set(c.record, [...(m.get(c.record) || []), c]);
    return [...m.values()].sort((a, b) => a[0].person.localeCompare(b[0].person, 'fr'));
  }, [rows]);

  // Writes the decisions by batches; throws after reloading the list (the assistant reports the error, the buttons show it).
  const write = async (decisions: ConflictDecision[], origin?: AuditOrigin) => {
    if (decisions.length === 0) return;
    setBusy(true);
    setError('');
    try {
      for (let i = 0; i < decisions.length; i += RESOLVE_BATCH) {
        await ImportConflictsApi.resolve(table, decisions.slice(i, i + RESOLVE_BATCH), origin);
      }
      const done = new Set(decisions.map((d) => d.id));
      setItems((prev) => (prev ?? []).filter((c) => !done.has(c.id)));
      setEditing(null);
      onResolved();
    } catch (e) {
      await load();
      throw e;
    } finally {
      setBusy(false);
      setPendingBulk(null);
    }
  };
  const resolve = (decisions: ConflictDecision[]) => write(decisions).catch((e) => setError(apiErrorText(e)));

  const live = useRef<ImportConflictsLive>({ filters: { family: '', field: '', query: '' }, items: null, rows: [] });
  live.current = { filters: { family: family as ImportConflictFilters['family'], field, query }, items, rows };
  usePageSection(table ? buildImportConflictsSection({
    tables, table, setTable,
    setFilters: (f) => { setFamily(f.family); setField(f.field); setQuery(f.query); },
    live: () => live.current,
    resolve: (decisions) => write(decisions, 'assistant'),
  }) : null);

  const recordsCount = new Set((items ?? []).map((c) => c.record)).size;
  const changedCount = (items ?? []).filter((c) => c.changedSinceImport).length;
  const cell = 'px-3 py-2 align-top';
  return (
    <div data-agent-target="import-conflicts">
      <div className="px-4 md:px-7 pt-2 pb-3 flex flex-wrap items-center gap-2">
        {tables.length > 1 && (
          <NativeSelect value={table} onChange={(e) => setTable(e.target.value)} className="h-9 py-1 text-[13px] w-auto">
            {tables.map((x) => <option key={x.id} value={x.id}>{x.source} ({x.open})</option>)}
          </NativeSelect>
        )}
        <NativeSelect value={family} onChange={(e) => { setFamily(e.target.value); setField(''); }} className="h-9 py-1 text-[13px] w-auto">
          <option value="">{t`All kinds`}</option>
          {Object.entries(FAMILY_LABELS).map(([k, label]) => <option key={k} value={k}>{i18n._(label)}</option>)}
        </NativeSelect>
        <NativeSelect value={field} onChange={(e) => setField(e.target.value)} className="h-9 py-1 text-[13px] w-auto">
          <option value="">{t`All fields`}</option>
          {fieldCounts.map(([f, n]) => <option key={f} value={f}>{fieldLabel(f)} ({n})</option>)}
        </NativeSelect>
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t`Search (name, lab, value…)`} className="h-9 py-1 text-[13px] w-56" />
        <div className="flex-1" />
        <Button onClick={load} disabled={loading || busy} title={t`Re-reads the arbitration table and the directory`}>
          {loading ? <Spinner /> : <RotateCw className="w-4 h-4" />} <Trans>Refresh</Trans>
        </Button>
      </div>

      <div className="px-4 md:px-7 space-y-4">
        {error && <p className="text-[13px] font-semibold text-destructive">{error}</p>}
        {!items ? (
          <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-3">
            <Spinner className="size-8" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatCard label={t`Conflicts to settle`} value={items.length} tone="bg-destructive/10" />
              <StatCard label={t`Records concerned`} value={recordsCount} />
              <StatCard label={t`Edited since the import`} value={changedCount} />
            </div>
            <p className="text-[12px] text-muted-foreground">
              <Trans>Values of the {source} directory that differ from Druid. The empty cells have already been filled by the import; here, choose for each line which value to keep. The choice is written to the record at once, with a line in its comments.</Trans>
            </p>

            {rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-white/40 dark:bg-white/[.04] px-3 py-2 text-[13px]">
                {pendingBulk ? (
                  <>
                    <AlertTriangle className="w-4 h-4 text-destructive" />
                    <span className="font-semibold text-foreground">
                      {pendingBulk === 'import'
                        ? t`Take the ${source} value for the ${rows.length} displayed conflicts?`
                        : t`Keep the current value for the ${rows.length} displayed conflicts?`}
                    </span>
                    <Button size="sm" disabled={busy} onClick={() => resolve(rows.map((c) => ({ id: c.id, choice: pendingBulk })))}>
                      {busy ? <Spinner className="size-3.5" /> : <Check className="w-3.5 h-3.5" />} <Trans>Confirm</Trans>
                    </Button>
                    <Button size="sm" disabled={busy} onClick={() => setPendingBulk(null)}><Trans>Cancel</Trans></Button>
                  </>
                ) : (
                  <>
                    <span className="text-muted-foreground"><Trans>For the {rows.length} displayed conflicts:</Trans></span>
                    <Button size="sm" disabled={busy} onClick={() => setPendingBulk('import')}><Check className="w-3.5 h-3.5" /> <Trans>Take {source}</Trans></Button>
                    <Button size="sm" disabled={busy} onClick={() => setPendingBulk('current')}><Undo2 className="w-3.5 h-3.5" /> <Trans>Keep current</Trans></Button>
                  </>
                )}
              </div>
            )}

            {rows.length === 0 ? (
              <p className="text-[13px] text-muted-foreground py-8 text-center">
                {items.length === 0 ? <Trans>No conflict left to settle.</Trans> : <Trans>Nothing to show with these filters.</Trans>}
              </p>
            ) : (
              people.slice(0, MAX_PEOPLE).map((group) => {
                const head = group[0];
                return (
                  <div key={head.record} className="rounded-2xl border border-border overflow-hidden bg-white/40 dark:bg-white/[.04]">
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-white/60 dark:bg-white/5">
                      {/* Opens the record in a new tab, the conflicts staying on screen. Same lookup as
                          App.openConflictRecord: the record row first (?id=G-<row>, resolved by App.tsx), then the uid. */}
                      <a href={`${window.location.pathname}?page=RESEARCHER_DETAIL&id=${encodeURIComponent(head.record ? `G-${head.record}` : head.uid)}`}
                        target="_blank" rel="noreferrer" title={t`Open the researcher record in a new tab`}
                        className="group/name inline-flex items-center gap-1.5 font-semibold text-foreground hover:underline">
                        <User className="w-3.5 h-3.5" /> {head.person}
                        <ExternalLink className="w-3.5 h-3.5 text-muted-faint opacity-60 group-hover/name:opacity-100 transition-opacity" />
                      </a>
                      {head.lab && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-ink/5 dark:bg-white/10 text-muted-foreground">{head.lab}</span>}
                      <div className="flex-1" />
                      {group.length > 1 && (
                        <button type="button" disabled={busy} onClick={() => resolve(group.map((c) => ({ id: c.id, choice: 'import' })))} className="text-[12px] font-semibold text-muted-foreground hover:text-foreground hover:underline">
                          <Trans>Take {source} for this record</Trans>
                        </button>
                      )}
                    </div>
                    <table className="w-full text-[13px]">
                      <thead className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="text-left px-3 py-1.5 w-44"><Trans>Field</Trans></th>
                          <th className="text-left px-3 py-1.5"><Trans>Current value</Trans></th>
                          <th className="text-left px-3 py-1.5"><Trans>{source} value</Trans></th>
                          <th className="text-right px-3 py-1.5 w-[330px]"><Trans>Decision</Trans></th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.map((c) => (
                          <tr key={c.id} className="border-t border-ink/5 dark:border-white/5">
                            <td className={`${cell} font-semibold text-foreground`}>{fieldLabel(c.field)}</td>
                            <td className={`${cell} break-all`}>
                              {c.current || <span className="text-muted-foreground">—</span>}
                              {c.changedSinceImport && <div className="text-[11px] text-warning"><Trans>edited since the import</Trans></div>}
                            </td>
                            <td className={`${cell} break-all`}>
                              {c.imported}
                              {c.remark && <div className="text-[11px] text-muted-foreground">{c.remark}</div>}
                            </td>
                            <td className={`${cell} text-right`}>
                              {editing === c.id ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <Input
                                    autoFocus
                                    value={other[c.id] ?? c.imported}
                                    onChange={(e) => setOther((o) => ({ ...o, [c.id]: e.target.value }))}
                                    onKeyDown={(e) => { if (e.key === 'Enter') resolve([{ id: c.id, choice: 'other', value: other[c.id] ?? c.imported }]); if (e.key === 'Escape') setEditing(null); }}
                                    placeholder={isDateField(c.field) ? t`dd/mm/yyyy, mm/yyyy or yyyy` : ''}
                                    className="h-8 py-1 text-[12px] w-44" />
                                  <Tooltip label={t`Apply`}><Button size="icon-sm" disabled={busy} onClick={() => resolve([{ id: c.id, choice: 'other', value: other[c.id] ?? c.imported }])} aria-label={t`Apply`}><Check className="w-3.5 h-3.5" /></Button></Tooltip>
                                  <Button size="sm" onClick={() => setEditing(null)} title={t`Cancel`}>×</Button>
                                </span>
                              ) : (
                                <span className="inline-flex flex-wrap justify-end gap-1.5">
                                  <Button size="sm" disabled={busy} onClick={() => resolve([{ id: c.id, choice: 'current' }])} title={t`Keep the current value`}><Undo2 className="w-3.5 h-3.5" /> <Trans>Keep</Trans></Button>
                                  <Button size="sm" disabled={busy} onClick={() => resolve([{ id: c.id, choice: 'import' }])} title={t`Write the ${source} value in the record`}><Check className="w-3.5 h-3.5" /> <Trans>Take {source}</Trans></Button>
                                  <Tooltip label={t`Type another value`}><Button size="icon-sm" disabled={busy} onClick={() => setEditing(c.id)} aria-label={t`Type another value`}><PenLine className="w-3.5 h-3.5" /></Button></Tooltip>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })
            )}
            {people.length > MAX_PEOPLE && (
              <p className="text-[11px] text-muted-foreground"><Trans>First {MAX_PEOPLE} records out of {people.length} — narrow with the filters.</Trans></p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
