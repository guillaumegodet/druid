import React from 'react';
import { Lock, ExternalLink, AlertTriangle, Undo2, X, Check } from 'lucide-react';
import { Researcher, Affiliation, type FieldProvenance, type FieldSourceDetail } from '../../types';
import { DirectoryApi } from '../../lib/directoryApi';
import { sourceName } from '../../lib/fieldConflicts';
import { IdentifierSourcesButton, SovisuplusPill, useSovisuplusMarks } from './IdentifierSourcesPanel';
import { AffiliationsTable, TeamOption } from './AffiliationsTable';
import { GradeSelect } from './GradeSelect';
import { FuzzyDateInput } from './FuzzyDateInput';
import { FteInput } from './FteInput';
import { useFteColumns } from '../../hooks/useFteColumns';
import { LdapUidLookup, LdapLookupOutcome } from './LdapUidLookup';
import { ThesisInfo } from './ThesisInfo';
import { halIdNumSearchUrl, promoteHalIdNum, secondaryHalIdNums } from '../../lib/halIds';
import { isResearchDutyUnverified, manualResearchDutyProvenance } from '../../lib/researchDutyFilter';
import { getUserInfo } from '../../lib/auth';
import { Trans, useLingui } from '@lingui/react/macro';

/**
 * Source of a field merged by source (docs/decisions/0010-provenance-par-champ.md): where the shown value comes from,
 * and the sources that changed since a manual correction (« Source conflicts » in « To do »). No lock: typing a value
 * makes it a manual correction that wins over the sources. A click opens the sources of the field (read on demand)
 * and, for a correction on a writable record, « Back to the sources ».
 */
/** Fields merged by source (lib/directory/pg/fieldValues.ts MergedField). */
type MergedFieldCode = 'birth_date' | 'corps_grade' | 'civility' | 'employment_type' | 'employer_id' | 'employment_start' | 'employment_end'
  | 'no_research_duty';

const ProvenanceBadge: React.FC<{
  provenance: FieldProvenance; field: MergedFieldCode; recordId?: number; canCorrect?: boolean;
  onDropped?: (value: string | null, provenance: FieldProvenance) => void;
  /** Readable form of a stored value in the sources panel (e.g. yes / no for a box). */
  formatValue?: (value: string) => string;
}> = ({ provenance, field, recordId, canCorrect, onDropped, formatValue }) => {
  const { t, i18n } = useLingui();
  const [open, setOpen] = React.useState(false);
  const [sources, setSources] = React.useState<FieldSourceDetail[] | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (!provenance.source) return null;
  const nameOf = (code: string) => sourceName(i18n, code);
  const label = nameOf(provenance.source);
  const by = provenance.correctedBy ?? '';
  const on = provenance.correctedAt ? provenance.correctedAt.slice(0, 10) : '';
  const title = provenance.source === 'manual'
    ? t`Manual correction by ${by} on ${on}: it wins over the imports and the LDAP.`
    : t`Value given by this source. Typing another value makes it a manual correction.`;
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || !recordId) return;
    setError('');
    try {
      setSources((await DirectoryApi.fieldSources(recordId)).fields[field]?.sources ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const drop = async () => {
    if (!recordId) return;
    setBusy(true);
    setError('');
    try {
      const r = await DirectoryApi.dropFieldCorrection(recordId, field);
      onDropped?.(r.value, r.provenance);
      setOpen(false);
      setSources(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const kindText = (k: FieldSourceDetail['kind']) => (k === 'changed_since_manual' ? t`changed since the correction`
    : k === 'new_since_manual' ? t`new since the correction` : k === 'acknowledged' ? t`seen when correcting`
      : k === 'overridden' ? t`less trusted` : '');
  return (
    <span className="relative inline-flex items-center gap-1">
      <button type="button" onClick={toggle} title={title} aria-expanded={open}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-primary/10 text-primary dark:bg-primary-light/15 dark:text-primary-light hover:bg-primary/20">
        {label}
      </button>
      {provenance.conflicts > 0 && (
        <span title={t`A source changed its value since the correction: to review in To do › Source conflicts.`}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
          <AlertTriangle className="w-2.5 h-2.5" />{t({ message: 'To review', context: 'needs rework' })}
        </span>
      )}
      {open && (
        <div role="dialog" aria-label={t`Sources of the value`}
          className="absolute left-0 top-full mt-1 z-20 w-72 rounded-xl border border-ink/10 dark:border-white/15 bg-white dark:bg-[#24221f] shadow-lg p-3 text-[12px] normal-case font-normal">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-ink dark:text-[#f5f2ea]"><Trans>Sources of the value</Trans></span>
            <button type="button" onClick={() => setOpen(false)} aria-label={t`Close`} className="text-muted hover:text-ink"><X className="w-3.5 h-3.5" /></button>
          </div>
          {error && <p className="text-[#b23b3b] dark:text-[#f08c8c] mb-2">{error}</p>}
          {!sources && !error && <p className="text-muted"><Trans>Loading…</Trans></p>}
          {sources && sources.length === 0 && <p className="text-muted"><Trans>No source recorded yet.</Trans></p>}
          {sources && sources.length > 0 && (
            <ul className="space-y-1">
              {sources.map((s) => (
                <li key={s.source} className="flex flex-wrap items-baseline gap-x-2">
                  <span className={`font-semibold ${s.source === provenance.source ? 'text-primary dark:text-primary-light' : 'text-ink dark:text-[#f5f2ea]'}`}>{nameOf(s.source)}</span>
                  <span className="text-ink dark:text-[#f5f2ea]">{s.value === null ? '∅' : formatValue ? formatValue(s.value) : s.value}</span>
                  <span className="text-muted">{s.observedAt.slice(0, 10)}{s.source === 'manual' && s.assertedBy ? ` · ${s.assertedBy}` : ''}</span>
                  {kindText(s.kind) && <span className="text-muted italic">{kindText(s.kind)}</span>}
                </li>
              ))}
            </ul>
          )}
          {provenance.source === 'manual' && canCorrect && recordId && (
            <button type="button" disabled={busy} onClick={drop} className="btn-pill h-7 text-[11px] mt-3"
              title={t`The correction is removed: the most trusted source gives the value.`}>
              <Undo2 className="w-3 h-3" /> <Trans>Back to the sources</Trans>
            </button>
          )}
        </div>
      )}
    </span>
  );
};

/**
 * « Sans obligation de recherche » (person.no_research_duty, lib/researchDuty.ts): a box in the Employment card. Ticking
 * or unticking it is a manual correction saved with the record. A value nobody checked (no source, or the former HR
 * label) is flagged « To verify », with « Confirm » to record the box as it is without saving the whole record.
 */
const NoResearchDutyField: React.FC<{
  researcher: Researcher; canCorrect: boolean;
  onUpdateField: (field: string, value: any, subObject?: string) => void;
}> = ({ researcher, canCorrect, onUpdateField }) => {
  const { t } = useLingui();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const provenance = researcher.fieldProvenance?.noResearchDuty;
  const checked = researcher.employment.noResearchDuty === true;
  // Box changed since the record was read: saving the record records it, nothing to confirm.
  const edited = !!researcher.fieldProvenance && checked !== (provenance?.value === 'true');
  const unverified = !!researcher.fieldProvenance && !edited && isResearchDutyUnverified(researcher);
  const recordId = researcher.gristRowId;
  const setProvenance = (next: FieldProvenance) => onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, noResearchDuty: next });
  const confirm = async () => {
    if (!recordId) return;
    setBusy(true);
    setError('');
    try {
      await DirectoryApi.setNoResearchDuty([recordId], checked);
      const user = getUserInfo();
      setProvenance(manualResearchDutyProvenance(checked, user.email || user.name || null));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="md:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-3 cursor-pointer"
          title={t`Support staff who take no part in research (project setup, administration…). Ticked: set apart from the research staff in the alignment pages and, on request, in the exports.`}>
          <input type="checkbox" checked={checked} onChange={(e) => onUpdateField('noResearchDuty', e.target.checked, 'employment')}
            className="w-4 h-4 rounded accent-ink dark:accent-accent" />
          <span className="text-[13px] font-semibold text-[#4b473e] dark:text-[#e7e2d6]"><Trans>No research duty</Trans></span>
        </label>
        {provenance && !edited && (
          <ProvenanceBadge provenance={provenance} field="no_research_duty" recordId={recordId} canCorrect={canCorrect}
            formatValue={(v) => (v === 'true' ? t`ticked` : v === 'false' ? t`unticked` : v)}
            onDropped={(value, next) => {
              onUpdateField('noResearchDuty', value === 'true', 'employment');
              setProvenance(next);
            }} />
        )}
        {unverified && (
          <span title={t`Nobody checked this box yet (no source, or only the former HR label). Tick it or confirm it as it is.`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
            <AlertTriangle className="w-2.5 h-2.5" />{t({ message: 'To verify', context: 'research duty' })}
          </span>
        )}
        {unverified && canCorrect && recordId && (
          <button type="button" disabled={busy} onClick={confirm} className="btn-pill h-7 text-[11px]"
            title={checked ? t`Record that this person has no research duty` : t`Record that this person is research staff`}>
            <Check className="w-3 h-3" /> <Trans context="research duty">Confirm</Trans>
          </button>
        )}
      </div>
      {error && <p className="text-[12px] text-[#b23b3b] dark:text-[#f08c8c] mt-1">{error}</p>}
    </div>
  );
};

const LdapFieldLabel: React.FC<{
  label: string; fromLdap?: boolean; provenance?: FieldProvenance; field?: MergedFieldCode; recordId?: number;
  canCorrect?: boolean; onDropped?: (value: string | null, provenance: FieldProvenance) => void;
}> = ({ label, fromLdap, provenance, field, recordId, canCorrect, onDropped }) => (
  <div className="flex items-center gap-2 mb-1">
    <label className="block text-xs text-muted-lighter dark:text-[#8f897c]">{label}</label>
    {fromLdap && (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-primary/10 text-primary dark:bg-primary-light/15 dark:text-primary-light">
        <Lock className="w-2.5 h-2.5" />LDAP
      </span>
    )}
    {!fromLdap && provenance && field && (
      <ProvenanceBadge provenance={provenance} field={field} recordId={recordId} canCorrect={canCorrect} onDropped={onDropped} />
    )}
  </div>
);

/** OpenAlex A-ids of the record: the reviewed list (`OpenAlex_ids`, order kept: the first one is the primary in
 * PostgreSQL), then the author id confirmed by hand (`openalex_author_id`) when it is not in the list. URLs and
 * separators tolerated, deduplicated. */
const openalexIdsOf = (list?: string | null, authorId?: string | null): { id: string; confirmed: boolean }[] => {
  const parse = (v?: string | null) => (String(v || '').match(/A\d{4,}/gi) || []).map((x) => x.toUpperCase());
  const confirmed = parse(authorId)[0];
  const ids = [...new Set([...parse(list), ...(confirmed ? [confirmed] : [])])];
  return ids.map((id) => ({ id, confirmed: id === confirmed }));
};

/** « Nantes Université » block (`Pôle`/`Composante`/`ED`/`Localisation`) hidden for now. */
const SHOW_NU_BLOCK = false;

/** Standard field label (light cards). */
const fieldLabel = 'block text-xs text-muted-lighter dark:text-[#8f897c] mb-1';
/** Field of the secondary sections « Emploi & contrat » / « Nantes Université » (muted tints). */
const secInput =
  'w-full box-border h-9 px-3 rounded-xl bg-white/65 dark:bg-white/5 border border-ink/10 dark:border-white/10 text-sm font-medium text-[#4b473e] dark:text-[#e7e2d6] outline-none focus:border-accent-strong focus:ring-2 focus:ring-accent/30 transition-colors';
/** Label of the secondary sections. */
const secLabel = 'block text-xs text-muted-faint dark:text-[#8f897c] mb-1';
/** Researcher identifier field. */
const idInput =
  'w-full box-border rounded-lg bg-cream-50/80 dark:bg-white/10 border border-ink/10 dark:border-white/15 px-2 py-1 text-[13px] font-semibold text-ink dark:text-[#f5f2ea] outline-none focus:border-accent-strong transition-colors';

interface GeneralTabProps {
  researcher: Researcher;
  affiliations: Affiliation[];
  onUpdateField: (field: string, value: any, subObject?: string) => void;
  onAddAffiliation: () => void;
  onRemoveAffiliation: (index: number) => void;
  onAffiliationChange: (index: number, field: keyof Affiliation, value: any) => void;
  onNavigateToStructure?: (structureId: string) => void;
  /** Research structures existing in Grist (acronyms) — Structure menu of the memberships. */
  labOptions?: string[];
  /** Teams existing in Grist — Team menu of the memberships. */
  teamOptions?: TeamOption[];
  /** Employing institutions existing in Grist (Etablissements table) — Employer menu. */
  employerOptions?: string[];
  /** « Ajouter une équipe… » (Team menu) → creation page of a team of the lab. */
  onCreateTeam?: (structureName: string) => void;
  /** « Fill from LDAP » on a record being created (LDAP instances only) — undefined hides it. */
  onLdapLookup?: (uid: string) => Promise<LdapLookupOutcome>;
  /** Runs « Fill from LDAP » on mount (record opened from the LDAP arrivals). */
  ldapAutoRun?: boolean;
  /** The record can be edited: offers « Back to the sources » on a corrected field (fields merged by source). */
  canCorrect?: boolean;
}

export const GeneralTab: React.FC<GeneralTabProps> = ({
  researcher,
  affiliations,
  onUpdateField,
  onAddAffiliation,
  onRemoveAffiliation,
  onAffiliationChange,
  onNavigateToStructure,
  labOptions = [],
  teamOptions = [],
  employerOptions = [],
  onCreateTeam,
  onLdapLookup,
  ldapAutoRun = false,
  canCorrect = false,
}) => {
  const { t } = useLingui();
  const showFte = useFteColumns();
  const openalexIds = openalexIdsOf(researcher.identifiers.openalexIds, researcher.identifiers.openalexId);
  const secondaryHalIds = secondaryHalIdNums(researcher.identifiers.halIdNum, researcher.identifiers.halIdNumSecondary);
  /** Swaps a secondary HAL identifier with the primary one (decision D1: the person may change it by hand). */
  const promoteSecondaryHalId = (id: string) => {
    const next = promoteHalIdNum(researcher.identifiers.halIdNum, researcher.identifiers.halIdNumSecondary, id);
    onUpdateField('halIdNum', next.primary, 'identifiers');
    onUpdateField('halIdNumSecondary', next.secondaries, 'identifiers');
  };
  // Identifiers chosen in SoVisu+ (docs/domaines/graphe-crisalid.md), PostgreSQL only.
  const svpMarks = useSovisuplusMarks(researcher.fieldProvenance ? researcher.gristRowId : undefined);
  return (
    // `contents`: the cards become items of the 2-column grid defined
    // in ResearcherDetail (left col. 300px: photo + identifiers; right col.:
    // memberships, then civil status + employment stacked; other sections full width below).
    <div className="contents">
       {/* Researcher identifiers — left column, stretches under the photo */}
       <div className="glass-card p-5 flex flex-col lg:col-start-1 lg:row-start-2">
          <div className="section-label mb-4 flex items-center justify-between gap-2">
            <span><Trans>Researcher identifiers</Trans></span>
            <IdentifierSourcesButton recordId={researcher.fieldProvenance ? researcher.gristRowId : undefined} />
          </div>
          <div className="flex-1 flex flex-col gap-2.5">
             {/* ORCID */}
             <div className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-white/5 border border-ink/5 dark:border-white/10">
                <span className="w-9 h-9 rounded-xl bg-orcid text-ink flex items-center justify-center text-[12px] font-extrabold flex-shrink-0">iD</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]">ORCID<SovisuplusPill mark={svpMarks.orcid} /></span>
                    {researcher.identifiers.orcid && (
                      <a href={`https://orcid.org/${researcher.identifiers.orcid}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-[#7a9a24] dark:text-orcid hover:underline">
                        <ExternalLink className="w-3 h-3" /> orcid.org
                      </a>
                    )}
                  </div>
                  <input type="text" value={researcher.identifiers.orcid || ''} onChange={(e) => onUpdateField('orcid', e.target.value, 'identifiers')} className={idInput} />
                </div>
             </div>
             {/* IdRef */}
             <div className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-white/5 border border-ink/5 dark:border-white/10">
                <span className="w-9 h-9 rounded-xl bg-cream-300 text-ink dark:bg-white/10 dark:text-[#e7e2d6] flex items-center justify-center text-[11px] font-extrabold flex-shrink-0">IdR</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]">IdRef<SovisuplusPill mark={svpMarks.idref} /></span>
                    {researcher.identifiers.idref && (
                      <a href={`https://www.idref.fr/${researcher.identifiers.idref}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-primary dark:text-primary-light hover:underline">
                        <ExternalLink className="w-3 h-3" /> idref.fr
                      </a>
                    )}
                  </div>
                  <input type="text" value={researcher.identifiers.idref || ''} onChange={(e) => onUpdateField('idref', e.target.value, 'identifiers')} className={idInput} />
                </div>
             </div>
             {/* IdHAL */}
             <div className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-white/5 border border-ink/5 dark:border-white/10">
                <span className="w-9 h-9 rounded-xl bg-ink text-white dark:bg-[#f5f2ea] dark:text-ink flex items-center justify-center text-[10px] font-extrabold flex-shrink-0">HAL</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]">IdHAL<SovisuplusPill mark={svpMarks.idhal} /></span>
                    {researcher.identifiers.halId && (
                      <a href={`https://hal.science/search/index/q/*/authIdHal_s/${researcher.identifiers.halId}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-muted dark:text-[#8f897c] hover:underline">
                        <ExternalLink className="w-3 h-3" /> hal.science
                      </a>
                    )}
                  </div>
                  <input type="text" value={researcher.identifiers.halId || ''} onChange={(e) => onUpdateField('halId', e.target.value, 'identifiers')} className={idInput} />
                </div>
             </div>
             {/* IdHAL_i (numeric HAL identifier → `idhali` of people.csv for CRISalid) */}
             <div className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-white/5 border border-ink/5 dark:border-white/10">
                <span className="w-9 h-9 rounded-xl bg-ink/80 text-white dark:bg-[#f5f2ea]/80 dark:text-ink flex items-center justify-center text-[9px] font-extrabold flex-shrink-0">HAL<sub className="text-[8px]">i</sub></span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]" title={t`HAL numeric identifier (idHal_i)`}>IdHAL_i<SovisuplusPill mark={svpMarks.idhal_i} /></span>
                    {researcher.identifiers.halIdNum && (
                      <a href={halIdNumSearchUrl(researcher.identifiers.halIdNum)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-muted dark:text-[#8f897c] hover:underline">
                        <ExternalLink className="w-3 h-3" /> hal.science
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder={t`Digits only, e.g. 123456`}
                    value={researcher.identifiers.halIdNum || ''}
                    onChange={(e) => onUpdateField('halIdNum', e.target.value.replace(/\D/g, ''), 'identifiers')}
                    className={idInput}
                  />
                  {/* Other HAL persons of the researcher: kept, never exported (only the primary one is harvested) — lib/halIds.ts */}
                  <div className="mt-2">
                    <span className="block text-[11px] text-muted-lighter dark:text-[#8f897c] mb-0.5" title={t`Only the primary IdHAL_i is sent to CRISalid and harvested`}>
                      <Trans>Other IdHAL_i (not harvested)</Trans>
                    </span>
                    <input
                      type="text"
                      placeholder={t`e.g. 123456|654321`}
                      value={researcher.identifiers.halIdNumSecondary || ''}
                      onChange={(e) => onUpdateField('halIdNumSecondary', e.target.value.replace(/[^\d|,; ]/g, ''), 'identifiers')}
                      className={idInput}
                    />
                    {secondaryHalIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {secondaryHalIds.map((id) => (
                          <span key={id} className="inline-flex items-center gap-1 rounded-lg bg-cream-100 dark:bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-ink dark:text-[#e7e2d6]">
                            <a href={halIdNumSearchUrl(id)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-0.5 hover:underline">
                              <ExternalLink className="w-3 h-3" /> {id}
                            </a>
                            <button
                              type="button"
                              onClick={() => promoteSecondaryHalId(id)}
                              className="ml-0.5 text-primary dark:text-primary-light hover:underline"
                              title={t`Make it the primary IdHAL_i (the one harvested by CRISalid)`}
                            >
                              <Trans>make primary</Trans>
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
             </div>
             {/* Scopus */}
             <div className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-white/5 border border-ink/5 dark:border-white/10">
                <span className="w-9 h-9 rounded-xl bg-scopus text-white flex items-center justify-center text-[12px] font-extrabold flex-shrink-0">Sc</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]">Scopus ID</span>
                    {researcher.identifiers.scopusId && (
                      <a href={`https://www.scopus.com/authid/detail.uri?authorId=${researcher.identifiers.scopusId}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-scopus hover:underline">
                        <ExternalLink className="w-3 h-3" /> scopus.com
                      </a>
                    )}
                  </div>
                  <input type="text" value={researcher.identifiers.scopusId || ''} onChange={(e) => onUpdateField('scopusId', e.target.value, 'identifiers')} className={idInput} />
                </div>
             </div>
             {/* OpenAlex — read-only: the A-id list (OpenAlex_ids) is written by the OpenAlex alignment, the author id
                 (openalex_author_id) by the group dashboards; the record form does not save them. */}
             <div className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-white/5 border border-ink/5 dark:border-white/10">
                <span className="w-9 h-9 rounded-xl bg-primary/15 text-primary dark:bg-primary-light/15 dark:text-primary-light flex items-center justify-center text-[11px] font-extrabold flex-shrink-0">OA</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] text-muted-lighter dark:text-[#8f897c]" title={t`Read-only: maintained by the OpenAlex alignment`}>OpenAlex</span>
                    {openalexIds.length > 0 && (
                      <a href={`https://openalex.org/authors/${openalexIds[0].id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-semibold text-primary dark:text-primary-light hover:underline">
                        <ExternalLink className="w-3 h-3" /> openalex.org
                      </a>
                    )}
                  </div>
                  {openalexIds.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {openalexIds.map(({ id, confirmed }) => (
                        <a
                          key={id}
                          href={`https://openalex.org/authors/${id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={confirmed ? t`Author ID confirmed by hand (group dashboards)` : undefined}
                          className="inline-flex items-center gap-0.5 rounded-lg bg-cream-100 dark:bg-white/10 px-1.5 py-0.5 text-[12px] font-semibold text-ink dark:text-[#e7e2d6] hover:underline"
                        >
                          {id}{confirmed && <span aria-hidden="true">&nbsp;✓</span>}
                        </a>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[12px] text-muted-faint dark:text-[#8f897c]"><Trans>No OpenAlex author ID</Trans></span>
                  )}
                </div>
             </div>
          </div>
       </div>

       {/* Memberships & history — dark card, right column (top) */}
       <div className="lg:col-start-2 lg:row-start-1 min-w-0">
         <AffiliationsTable
            affiliations={affiliations}
            onAdd={onAddAffiliation}
            onRemove={onRemoveAffiliation}
            onChange={onAffiliationChange}
            onNavigateToStructure={onNavigateToStructure}
            labOptions={labOptions}
            teamOptions={teamOptions}
            onCreateTeam={onCreateTeam}
            employmentEndDate={researcher.employment.endDate || ''}
            onCopyEndDateToEmployment={(d) => onUpdateField('endDate', d, 'employment')}
         />
       </div>

       {/* Right column (bottom): civil status then employment, stacked so that together they balance the
           identifiers card (the identifiers alone are taller than the civil status). */}
       <div className="flex flex-col gap-5 lg:col-start-2 lg:row-start-2 min-w-0">
       {/* Civil status */}
       <div className="glass-card p-5 md:p-6 min-w-0">
         <div className="section-label mb-4"><Trans>Personal details</Trans></div>
         <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {onLdapLookup && (
              <LdapUidLookup uid={researcher.uid || ''} onUidChange={(v) => onUpdateField('uid', v)} onLookup={onLdapLookup} autoRun={ldapAutoRun} />
            )}
            <div>
              <LdapFieldLabel label={t({ message: 'Title', context: 'honorific' })} provenance={researcher.fieldProvenance?.civility}
                field="civility" recordId={researcher.gristRowId} canCorrect={canCorrect}
                onDropped={(value, provenance) => {
                  onUpdateField('civility', value ?? '');
                  onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, civility: provenance });
                }} />
              <select value={researcher.civility} onChange={(e) => onUpdateField('civility', e.target.value)} className="input-soft">
                <option value="">-</option>
                <option value="F">F</option>
                <option value="M">M</option>
              </select>
            </div>
            <div>
              <label className={fieldLabel}><Trans>Last name</Trans></label>
              <input type="text" value={researcher.lastName} onChange={(e) => onUpdateField('lastName', e.target.value)} className="input-soft" />
            </div>
            <div>
              <label className={fieldLabel}><Trans>First name</Trans></label>
              <input type="text" value={researcher.firstName} onChange={(e) => onUpdateField('firstName', e.target.value)} className="input-soft" />
            </div>
            <div>
              <label className={fieldLabel}><Trans>Nationality</Trans></label>
              <input type="text" value={researcher.nationality || ''} onChange={(e) => onUpdateField('nationality', e.target.value)} className="input-soft" />
            </div>
            <div>
              <LdapFieldLabel label={t`Date of birth`} fromLdap={researcher.ldapFields?.includes('birthDate')} provenance={researcher.fieldProvenance?.birthDate}
                field="birth_date" recordId={researcher.gristRowId} canCorrect={canCorrect}
                onDropped={(value, provenance) => {
                  onUpdateField('birthDate', value ?? '');
                  onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, birthDate: provenance });
                }} />
              {/* Reduced-precision date (lib/dates.ts): the year or the month alone when the day is not known. */}
              <FuzzyDateInput
                value={researcher.birthDate || ''}
                onChange={(d) => onUpdateField('birthDate', d)}
                disabled={researcher.ldapFields?.includes('birthDate')}
                title={t`Date of birth: YYYY-MM-DD, or YYYY-MM / YYYY when only the month or the year is known.`}
                className={`input-soft${researcher.ldapFields?.includes('birthDate') ? ' opacity-60 cursor-not-allowed' : ''}`}
                wrapperClassName="w-full"
              />
            </div>
            {!onLdapLookup && (
            <div>
              <label className={fieldLabel}><Trans>UID (Dyna)</Trans></label>
              <input
                type="text"
                value={researcher.uid || ''}
                onChange={(e) => onUpdateField('uid', e.target.value)}
                className={`input-soft font-mono ${researcher.id.startsWith('NEW-') ? '' : 'opacity-60'}`}
                readOnly={!researcher.id.startsWith('NEW-')}
              />
            </div>
            )}
            {/* HR staff number (lib/hrId.ts): filled by the LDAP sync or the HR list imports, never typed. */}
            {researcher.hrId && (
            <div>
              <label className={fieldLabel} title={t`HR staff number (Mangue), from LDAP or the HR lists — read-only`}><Trans>Staff number</Trans></label>
              <input type="text" value={researcher.hrId} readOnly className="input-soft font-mono opacity-60" />
            </div>
            )}
         </div>
       </div>

       {/* Employment & contract — under the civil status, secondary style; stretches when the identifiers are taller */}
       <div className="flex-1 rounded-panel bg-white/40 dark:bg-white/[.03] border border-dashed border-ink/15 dark:border-white/15 p-5 md:p-6 min-w-0">
          <div className="text-xs font-bold uppercase tracking-[.09em] text-muted-faint dark:text-[#8f897c] mb-4"><Trans>Employment & contract</Trans></div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
             <div>
               <div className="flex items-center gap-2">
                 <label className={secLabel}><Trans>Employing institution</Trans></label>
                 {researcher.fieldProvenance?.employer && (
                   <ProvenanceBadge provenance={researcher.fieldProvenance.employer} field="employer_id" recordId={researcher.gristRowId} canCorrect={canCorrect}
                     onDropped={(value, provenance) => {
                       onUpdateField('employer', value ?? '', 'employment');
                       onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, employer: provenance });
                     }} />
                 )}
               </div>
               <select
                 value={researcher.employment.employer}
                 onChange={(e) => onUpdateField('employer', e.target.value, 'employment')}
                 className={secInput}
               >
                 <option value="">{t`— None —`}</option>
                 {researcher.employment.employer && !employerOptions.includes(researcher.employment.employer) && (
                   <option value={researcher.employment.employer}>{t`${researcher.employment.employer} (not in list)`}</option>
                 )}
                 {employerOptions.map((e) => (
                   <option key={e} value={e}>{e}</option>
                 ))}
               </select>
             </div>
             <div>
               <LdapFieldLabel label={t`Grade / Rank`} fromLdap={researcher.employment.ldapFields?.includes('grade')} provenance={researcher.fieldProvenance?.grade}
                 field="corps_grade" recordId={researcher.gristRowId} canCorrect={canCorrect}
                 onDropped={(value, provenance) => {
                   onUpdateField('grade', value ?? '', 'employment');
                   onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, grade: provenance });
                 }} />
               <GradeSelect
                 value={researcher.employment.grade || ''}
                 onChange={(code) => onUpdateField('grade', code, 'employment')}
                 disabled={researcher.employment.ldapFields?.includes('grade')}
                 className={`${secInput}${researcher.employment.ldapFields?.includes('grade') ? ' opacity-60 cursor-not-allowed' : ''}`}
               />
             </div>
             <div>
               <LdapFieldLabel label={t`Employment type`} fromLdap={researcher.employment.ldapFields?.includes('contractType')}
                 provenance={researcher.fieldProvenance?.contractType} field="employment_type" recordId={researcher.gristRowId} canCorrect={canCorrect}
                 onDropped={(value, provenance) => {
                   onUpdateField('contractType', value ?? '', 'employment');
                   onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, contractType: provenance });
                 }} />
               <select
                 value={researcher.employment.contractType || ''}
                 onChange={(e) => onUpdateField('contractType', e.target.value, 'employment')}
                 disabled={researcher.employment.ldapFields?.includes('contractType')}
                 className={`${secInput}${researcher.employment.ldapFields?.includes('contractType') ? ' opacity-60 cursor-not-allowed' : ''}`}
               >
                 <option value="">{t`— Undefined —`}</option>
                 <option value="TITULAIRE">TITULAIRE</option>
                 <option value="CDI UNIVERSITE">CDI UNIVERSITE</option>
                 <option value="CDD UNIVERSITE">CDD UNIVERSITE</option>
                 <option value="APPRENTI">APPRENTI</option>
                 <option value="CHERCHEUR INVITE">CHERCHEUR INVITE</option>
                 <option value="CNRS-INSERM">CNRS-INSERM</option>
                 <option value="DECEDE">DECEDE</option>
                 <option value="DOCTORANT">DOCTORANT</option>
                 <option value="ELU.E ETUDIANT.E">ELU.E ETUDIANT.E</option>
                 <option value="ENSEIGNANT HEBERGE">ENSEIGNANT HEBERGE</option>
                 <option value="MAITRE DE CONFERENCES HONORAIRE">MAITRE DE CONFERENCES HONORAIRE</option>
                 <option value="MEMBRE ASSOCIATION">MEMBRE ASSOCIATION</option>
                 <option value="PERSONNALITE EXTERIEURE">PERSONNALITE EXTERIEURE</option>
                 <option value="PERSONNEL STRUCTURE PARTENAIRE">PERSONNEL STRUCTURE PARTENAIRE</option>
                 <option value="PRESTATAIRE">PRESTATAIRE</option>
                 <option value="PRESTATAIRE INTEGRE">PRESTATAIRE INTEGRE</option>
                 <option value="PROFESSEUR EMERITE">PROFESSEUR EMERITE</option>
                 <option value="RETRAITE">RETRAITE</option>
                 <option value="STAGIAIRE">STAGIAIRE</option>
                 <option value="VACATAIRE">VACATAIRE</option>
               </select>
             </div>
             <div className="grid grid-cols-2 gap-4">
               <div>
                 <div className="flex items-center gap-2">
                 <label className={secLabel} title={t`Contract / employment dates (employment_* fields), distinct from the lab membership dates entered in the Memberships card. Imprecise dates accepted: YYYY or YYYY-MM.`}><Trans>Employment start</Trans></label>
                 {researcher.fieldProvenance?.employmentStart && (
                   <ProvenanceBadge provenance={researcher.fieldProvenance.employmentStart} field="employment_start" recordId={researcher.gristRowId} canCorrect={canCorrect}
                     onDropped={(value, provenance) => {
                       onUpdateField('startDate', value ?? '', 'employment');
                       onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, employmentStart: provenance });
                     }} />
                 )}
                 </div>
                 <FuzzyDateInput value={researcher.employment.startDate || ''} onChange={(d) => onUpdateField('startDate', d, 'employment')} className={secInput} wrapperClassName="w-full" />
               </div>
               <div>
                 <div className="flex items-center gap-2">
                 <label className={secLabel} title={t`Contract / employment end (YYYY, YYYY-MM or YYYY-MM-DD). For an external record (no LDAP state), a past date switches the status to « Left »; with a past membership end as well, « Left » applies even to a validated record.`}><Trans>Employment end</Trans></label>
                 {researcher.fieldProvenance?.employmentEnd && (
                   <ProvenanceBadge provenance={researcher.fieldProvenance.employmentEnd} field="employment_end" recordId={researcher.gristRowId} canCorrect={canCorrect}
                     onDropped={(value, provenance) => {
                       onUpdateField('endDate', value ?? '', 'employment');
                       onUpdateField('fieldProvenance', { ...researcher.fieldProvenance, employmentEnd: provenance });
                     }} />
                 )}
                 </div>
                 <FuzzyDateInput value={researcher.employment.endDate || ''} onChange={(d) => onUpdateField('endDate', d, 'employment')} className={secInput} wrapperClassName="w-full" />
               </div>
             </div>
             <NoResearchDutyField researcher={researcher} canCorrect={canCorrect} onUpdateField={onUpdateField} />
             {showFte && (
               <div className="grid grid-cols-2 gap-4">
                 <div>
                   <label className={secLabel} title={t`Share of a full-time position (0 to 1, e.g. 0.5). Empty = not provided.`}><Trans>FTE (working time)</Trans></label>
                   <FteInput value={researcher.employment.fte} onChange={(v) => onUpdateField('fte', v, 'employment')} className={secInput} />
                 </div>
                 <div>
                   <label className={secLabel} title={t`Research full-time equivalent (0 to 1): usually 0.5 for a teacher-researcher, 1 for a full-time researcher. Empty = not provided (a default from the grade will be used in the dashboard); 0 = no research time.`}><Trans>Research FTE</Trans></label>
                   <FteInput value={researcher.employment.researchFte} onChange={(v) => onUpdateField('researchFte', v, 'employment')} className={secInput} />
                 </div>
               </div>
             )}
             <div className="flex gap-6 items-end md:col-span-2">
               <div className="flex-1">
                  <label className="flex items-center gap-3 cursor-pointer">
                     <input
                       type="checkbox"
                       checked={!!researcher.nuFields?.hdr}
                       onChange={(e) => onUpdateField('hdr', e.target.checked, 'nuFields')}
                       className="w-4 h-4 rounded accent-ink dark:accent-accent"
                     />
                     <span className="text-[13px] font-semibold text-[#4b473e] dark:text-[#e7e2d6]"><Trans>Accredited to supervise research (HDR)</Trans></span>
                  </label>
               </div>
               {researcher.nuFields?.hdr && (
                 <div className="w-1/3">
                    <label className={secLabel}><Trans>HDR year</Trans></label>
                    <input type="text" value={researcher.nuFields?.hdrYear || ''} onChange={(e) => onUpdateField('hdrYear', e.target.value, 'nuFields')} className={secInput} />
                 </div>
               )}
             </div>
             <ThesisInfo uid={researcher.uid || ''} rowId={researcher.gristRowId} labelClassName={secLabel} />
          </div>
       </div>
       </div>

       {/* Nantes Université (`Pôle` / `Composante` / `ED` / `Localisation`) — hidden for
           now (little use). Set SHOW_NU_BLOCK to true to show it again;
           the nuFields data stays loaded and saved. */}
       {SHOW_NU_BLOCK && (
       <div className="rounded-panel bg-white/40 dark:bg-white/[.03] border border-dashed border-ink/15 dark:border-white/15 p-5 md:p-6 lg:col-span-2 lg:col-start-1 lg:row-start-3">
          <div className="text-xs font-bold uppercase tracking-[.09em] text-muted-faint dark:text-[#8f897c] mb-4">Nantes Université</div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
             <div>
                <label className={secLabel}><Trans>Cluster</Trans></label>
                <input type="text" value={researcher.nuFields?.pole || ''} onChange={(e) => onUpdateField('pole', e.target.value, 'nuFields')} className={secInput} />
             </div>
             <div>
                <label className={secLabel}><Trans>Faculty</Trans></label>
                <input type="text" value={researcher.nuFields?.composante || ''} onChange={(e) => onUpdateField('composante', e.target.value, 'nuFields')} className={secInput} />
             </div>
             <div>
                <label className={secLabel}><Trans>Doctoral school</Trans></label>
                <input type="text" value={researcher.nuFields?.doctoralSchool || ''} onChange={(e) => onUpdateField('doctoralSchool', e.target.value, 'nuFields')} className={secInput} />
             </div>
             <div>
                <label className={secLabel}><Trans>Location (site)</Trans></label>
                <input type="text" value={researcher.nuFields?.location || ''} onChange={(e) => onUpdateField('location', e.target.value, 'nuFields')} className={secInput} />
             </div>
          </div>
       </div>
       )}
    </div>
  );
};
