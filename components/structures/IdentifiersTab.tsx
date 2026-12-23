import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Fingerprint, Link2, Plus, RefreshCw, X } from 'lucide-react';
import { Structure, StructureLevel } from '../../types';
import { Trans, useLingui } from '@lingui/react/macro';
import { DirectoryApi } from '../../lib/directoryApi';
import { apiErrorText } from '../../lib/apiErrors';
import { hasCapability, canWrite } from '../../lib/auth';
import { numberLocale } from '../../lib/i18n';
import { STRUCTURE_ID_META, type StructureIdType, type StructureIdentifier } from '../../lib/structures/identifiers';
import { askConfirm } from '../../lib/confirm';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { SectionLabel } from '../ui/section-label';
import { Button } from '../ui/button';
import { Tooltip } from '../ui/tooltip';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildStructureIdentifiersSection } from './structureDetailAgent';

interface IdentifiersTabProps {
  structure: Structure;
  onUpdateField: (field: keyof Structure, value: any) => void;
  /** « New structure » page: the identifiers are typed in the form (written with the record). */
  isNew?: boolean;
}

const labelClass = "block text-[11px] font-semibold text-muted-foreground mb-1";

/** Types shown on the record by level (decision of 2026-10-21): a lab carries the harvesting identifiers, an
 * institution or a grouping its legal and registry ones; a team carries none (the harvesting uses its lab's). */
const RECORD_TYPES: Record<string, StructureIdType[]> = {
  [StructureLevel.ENTITE]: ['rnsr', 'ror', 'hal_struct', 'hal_collection', 'openalex', 'idref', 'wikidata', 'scopus_affil'],
  [StructureLevel.ETABLISSEMENT]: ['uai', 'siret', 'ror', 'idref', 'wikidata', 'isni', 'grid', 'openalex', 'hal_struct', 'scopus_affil'],
  [StructureLevel.INTERMEDIAIRE]: ['uai', 'ror', 'idref', 'wikidata', 'isni', 'hal_struct', 'openalex'],
  [StructureLevel.EQUIPE]: [],
};

/**
 * Identifiers of an existing structure on PostgreSQL (docs/domaines/saas.md): the
 * multi-valued list of structure_identifier — primary, source, date of the last check, link to the record — with
 * « add », « remove », « make primary ». The decisions on the alignment candidates stay on the alignment page.
 */
const IdentifierList: React.FC<{ recordId: number; writable: boolean; types: StructureIdType[] }> = ({ recordId, writable, types }) => {
  const { t } = useLingui();
  const [items, setItems] = useState<StructureIdentifier[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<StructureIdType | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    let alive = true;
    DirectoryApi.structureIdentifiers(recordId).then((v) => { if (alive) setItems(v); }).catch((e) => { if (alive) setError(apiErrorText(e) || String(e)); });
    return () => { alive = false; };
  }, [recordId]);
  const act = async (fn: () => Promise<StructureIdentifier[]>) => {
    setBusy(true);
    try { setItems(await fn()); setError(null); } catch (e) { setError(apiErrorText(e) || String(e)); } finally { setBusy(false); }
  };
  /** Asks before removing, as the « remove » link: once removed, the alignment never suggests the value again. */
  const askRemove = async (type: StructureIdType, value: string) => {
    if (await askConfirm({ title: t`Remove ${value}? It will not be suggested again by the alignment.`, confirmLabel: t`Remove`, destructive: true })) {
      void act(() => DirectoryApi.removeStructureIdentifier(recordId, type, value));
    }
  };
  /** A write of the assistant: same route, origin « assistant », the error thrown back to it. */
  const write = async (fn: () => Promise<StructureIdentifier[]>) => {
    setBusy(true);
    try { setItems(await fn()); setError(null); } catch (e) { throw new Error(apiErrorText(e) || String(e)); } finally { setBusy(false); }
  };
  usePageSection(writable ? buildStructureIdentifiersSection({
    items,
    types,
    add: (type, value, primary) => write(() => DirectoryApi.addStructureIdentifier(recordId, type, value, primary || undefined, 'assistant')),
    setPrimary: (type, value) => write(() => DirectoryApi.setPrimaryStructureIdentifier(recordId, type, value, 'assistant')),
    prepareRemove: (type, value) => { void askRemove(type, value); },
  }) : null);
  if (error && !items) return <p className="text-[13px] font-semibold text-destructive">{error}</p>;
  if (!items) return <div className="flex items-center gap-2 text-muted-foreground text-[13px]"><RefreshCw className="w-4 h-4 animate-spin" /> {t`Loading…`}</div>;
  const confirmed = items.filter((i) => i.status === 'confirmed');
  return (
    <div className="space-y-3">
      {error && <p className="text-[12.5px] font-semibold text-destructive">{error}</p>}
      {types.map((type) => {
        const meta = STRUCTURE_ID_META[type];
        const values = confirmed.filter((i) => i.type === type);
        if (!values.length && !writable) return null;
        return (
          <div key={type} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-1.5 border-b border-ink/5 dark:border-white/5 last:border-b-0">
            <span className="w-36 shrink-0 text-[11px] font-bold uppercase tracking-[.06em] text-muted-foreground pt-1">{meta.label}</span>
            <div className="flex-1 min-w-0 space-y-1">
              {values.length === 0 && <span className="text-[12px] text-muted-foreground">—</span>}
              {values.map((i) => {
                const bad = i.checkResult && (i.checkResult as any).ok === false;
                return (
                  <div key={i.value} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                    <a href={i.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/70 dark:bg-white/10 border border-ink/10 dark:border-white/15 font-mono text-[11.5px] font-bold text-foreground hover:underline"><Link2 className="w-3 h-3" /> {i.value}</a>
                    {meta.multi && i.isPrimary && values.length > 1 && <span className="px-2 py-0.5 rounded-full bg-foreground text-background text-[10.5px] font-bold"><Trans>primary</Trans></span>}
                    <span className="text-muted-foreground text-[11.5px]" title={t`Source of the value`}>{i.source}{i.checkedAt ? ` · ${t`checked on`} ${new Date(i.checkedAt).toLocaleDateString(numberLocale())}` : ''}</span>
                    {bad && <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-warning"><AlertTriangle className="w-3 h-3" /> {(i.checkResult as any).exists === false ? t`record not found` : (i.checkResult as any).closed ? t`closed record` : t`record names something else`}</span>}
                    {writable && (
                      <span className="flex items-center gap-2">
                        {meta.multi && !i.isPrimary && <button type="button" disabled={busy} onClick={() => act(() => DirectoryApi.setPrimaryStructureIdentifier(recordId, type, i.value))} className="text-[11.5px] font-semibold underline text-muted-foreground hover:text-foreground disabled:opacity-50"><Trans>make primary</Trans></button>}
                        <button type="button" disabled={busy} onClick={() => askRemove(type, i.value)} className="text-[11.5px] font-semibold underline text-muted-foreground hover:text-destructive disabled:opacity-50"><Trans>remove</Trans></button>
                      </span>
                    )}
                  </div>
                );
              })}
              {writable && adding === type && (
                <form className="flex items-center gap-2 pt-1" onSubmit={(e) => { e.preventDefault(); if (!value.trim()) return; act(() => DirectoryApi.addStructureIdentifier(recordId, type, value.trim())).then(() => { setValue(''); setAdding(null); }); }}>
                  <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={t`Identifier or URL`} className="w-72 h-9 py-1 font-mono text-[12.5px]" />
                  <Button type="submit" variant="primary" size="sm" disabled={busy || !value.trim()} className="h-9 px-3"><Check /> <Trans>Add</Trans></Button>
                  <Tooltip label={t`Cancel`}><Button size="icon-sm" onClick={() => { setAdding(null); setValue(''); }} aria-label={t`Cancel`} className="size-9"><X /></Button></Tooltip>
                </form>
              )}
            </div>
            {writable && adding !== type && (values.length === 0 || meta.multi) && (
              <Button size="sm" disabled={busy} onClick={() => { setAdding(type); setValue(''); }} title={t`Add a ${meta.label} identifier`}
                className="gap-1 px-2.5 text-muted-foreground hover:text-foreground">
                <Plus /> <Trans>Add</Trans>
              </Button>
            )}
          </div>
        );
      })}
      <p className="text-[12px] text-muted-foreground pt-1"><Trans>Candidates found by the alignment are reviewed on the Alignment page, Structures tab.</Trans></p>
    </div>
  );
};

export const IdentifiersTab: React.FC<IdentifiersTabProps> = ({
  structure,
  onUpdateField,
  isNew = false,
}) => {
  const { t } = useLingui();
  const ids = structure.identifiers || {};
  const updateId = (key: string, value: string) =>
    onUpdateField('identifiers', { ...ids, [key]: value });
  const recordId = Number(String(structure.id || '').replace(/^S-/, '')) || 0;
  const useList = !isNew && recordId > 0 && hasCapability('HAS_STRUCTURE_IDS');

  return (
    <div className="space-y-10 animate-in fade-in duration-300">
       <div className={`grid grid-cols-1 ${useList ? 'lg:grid-cols-[3fr_2fr]' : 'md:grid-cols-2'} gap-10`}>
          <div className="space-y-6">
             <div className="flex items-center gap-3 pb-3 border-b border-border">
                <Fingerprint className="w-5 h-5 text-muted-foreground" />
                <SectionLabel as="h3"><Trans>Third-party identifiers</Trans></SectionLabel>
             </div>
             {useList && String(structure.level) === StructureLevel.EQUIPE ? (
               <p className="text-[13px] text-muted-foreground"><Trans>A team carries no identifier of its own: the publications are harvested through the identifiers of its lab.</Trans></p>
             ) : useList ? <IdentifierList recordId={recordId} writable={canWrite()} types={RECORD_TYPES[String(structure.level)] || RECORD_TYPES[StructureLevel.ENTITE]} /> : (
             <div className="space-y-4">
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                     <label className={labelClass}><Trans>ROR ID (global)</Trans></label>
                     <Input value={structure.rorId || ''} onChange={(e) => onUpdateField('rorId', e.target.value)} className="font-mono" placeholder={t`e.g. 04z8jg214`} />
                  </div>
                  <div>
                     <label className={labelClass}><Trans>Scopus ID</Trans></label>
                     <Input value={ids.scopusId || ''} onChange={(e) => updateId('scopusId', e.target.value)} className="font-mono" placeholder={t`e.g. 60028048`} />
                  </div>
               </div>
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                     <label className={labelClass}><Trans>UAI code</Trans></label>
                     <Input value={ids.uai || ''} onChange={(e) => updateId('uai', e.target.value)} className="font-mono" placeholder={t`e.g. 0442953W`} />
                  </div>
                  <div>
                     <label className={labelClass}>ISNI</label>
                     <Input value={ids.isni || ''} onChange={(e) => updateId('isni', e.target.value)} className="font-mono" placeholder={t`e.g. 0000 0001 …`} />
                  </div>
               </div>
               <div>
                  <label className={labelClass}>Wikidata</label>
                  <Input value={ids.wikidata || ''} onChange={(e) => updateId('wikidata', e.target.value)} className="font-mono" placeholder={t`e.g. Q123456`} />
               </div>
               {!useList && (
               <div>
                  <label className={labelClass}><Trans>HAL collection</Trans></label>
                  <Input value={structure.halCollectionUrl || ''} onChange={(e) => onUpdateField('halCollectionUrl', e.target.value)} className="font-mono" placeholder="https://hal.science/..." />
               </div>
               )}
             </div>
             )}
          </div>

          <div className="space-y-6">
             <div className="flex items-center gap-3 pb-3 border-b border-border">
                <Link2 className="w-5 h-5 text-muted-foreground" />
                <SectionLabel as="h3"><Trans>Links & signature</Trans></SectionLabel>
             </div>
             <div className="space-y-4">
               <div>
                  <label className={labelClass}><Trans>Website</Trans></label>
                  <Input value={structure.website || ''} onChange={(e) => onUpdateField('website', e.target.value)} className="font-mono" placeholder="https://..." />
               </div>
               <div>
                  <label className={labelClass}><Trans>Bibliographic signature</Trans></label>
                  <Textarea value={structure.signature || ''} onChange={(e) => onUpdateField('signature', e.target.value)} rows={3}  placeholder={t`Nantes Université, …`} />
               </div>
             </div>
          </div>
       </div>
    </div>
  );
};

