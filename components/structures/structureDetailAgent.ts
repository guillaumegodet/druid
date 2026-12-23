/**
 * @file structureDetailAgent.ts
 * @description The record of a structure as seen by the assistant (lib/pageAgent.ts, « This page » mode): its tabs,
 * the prefill of the saved fields and of the memberships (inclusions, participations), « Save » / « Create » after
 * approval with the changed fields before and after, and the dashboard. The identifier list of an existing record
 * (PostgreSQL) is a section of its own: add or make primary after approval, removal prepared only (the user confirms
 * in the dialog, the value is then never suggested again).
 */
import { z } from 'zod';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageAgent, type PageSection } from '../../lib/pageAgent';
import { fillFormAction, type FormField } from '../../lib/pageKits/formActions';
import { tabAction } from '../../lib/pageKits/listActions';
import { keyOfValue, resolveOne } from '../../lib/pageKits/values';
import { membershipKey, membershipTargetLevels, type MembershipKind } from '../../lib/structureHierarchy';
import { MISSION_LABELS, SUPERVISION_LABELS } from '../../lib/structureLabels';
import { normalizeStructureId, STRUCTURE_ID_META, type StructureIdType, type StructureIdentifier } from '../../lib/structures/identifiers';
import { getTutelleName } from '../../lib/uaiMapping';
import { StructureLevel, StructureMission, type Membership, type Structure, type SupervisionCode } from '../../types';
import { LEVELS, levelKeyOf } from './structureListAgent';

export type StructureTab = 'general' | 'identifiers' | 'classification' | 'governance' | 'lifecycle';

export interface StructureDetailAgentDeps {
  /** The record as the form edits it. */
  structure: Structure;
  /** The record as loaded (what « Save » compares with). */
  loaded: Structure;
  isNew: boolean;
  allStructures: Structure[];
  tab: StructureTab;
  tabs: { key: StructureTab; label: string }[];
  setTab: (tab: StructureTab) => void;
  /** Sets one field of the form, as the inputs do (the parent follows the inclusions). */
  update: (field: keyof Structure, value: unknown) => void;
  /** The third-party identifiers are typed in the form (new record, or no identifier list on this instance). */
  identifiersInForm: boolean;
  /** Saves (or creates) with the assistant as origin; false when it failed (the screen shows why). */
  save?: () => Promise<boolean>;
  openDashboard?: () => void;
}

const FORM = '[data-agent-target="structure-form"]';
const SAVE = '[data-agent-target="structure-save"]';

const MISSIONS: Record<string, StructureMission> = {
  research: StructureMission.RECHERCHE,
  scientific_services: StructureMission.SERVICES_SCIENTIFIQUES,
  administrative_services: StructureMission.SERVICES_ADMINISTRATIFS,
};
const SUPERVISIONS: Record<string, SupervisionCode> = {
  main: 'main_supervision',
  associated: 'associated_supervision',
  participating: 'participating_supervision',
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const text = (max: number) => (raw: string) => {
  const value = raw.trim();
  if (value.length > max) throw new Error(`at most ${max} characters`);
  return value;
};
/** Reader of a registry identifier: the same normalisation as the identifier list (an URL is accepted). */
const registry = (type: StructureIdType, arg: string) => (raw: string) => {
  const value = normalizeStructureId(type, raw);
  if (!value) throw new Error(`${arg}: « ${raw} » is not a valid ${STRUCTURE_ID_META[type].label}`);
  return value;
};
const url = (arg: string) => (raw: string) => {
  const value = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(value)) throw new Error(`${arg}: « ${raw} » is not an address (https://…)`);
  return value;
};

/** Readable label of a membership target: acronym of a structure of the database, institution of a UAI, ROR. */
function targetLabel(m: Membership, byLocalId: Map<string, Structure>): string {
  if (m.refType === 'uai') return `${getTutelleName(m.ref)} (UAI ${m.ref})`;
  if (m.refType === 'ror') return `ROR ${m.ref}`;
  const s = byLocalId.get(String(m.ref));
  return s ? s.acronym || s.officialName : `local-${m.ref}`;
}

const membershipText = (m: Membership, byLocalId: Map<string, Structure>) => {
  const dates = m.startDate || m.endDate ? ` ${m.startDate || '…'} → ${m.endDate || '…'}` : '';
  const supervision = m.supervision ? ` (${i18n._(SUPERVISION_LABELS[m.supervision])})` : '';
  return `${targetLabel(m, byLocalId)}${supervision}${dates}`;
};

/** What « Save » would change: each saved field that differs, before and after, in the interface language. */
export function structureChanges(loaded: Structure, current: Structure, allStructures: Structure[]) {
  const byLocalId = new Map(allStructures.filter((s) => s.localId).map((s) => [String(s.localId), s]));
  const list = (l: Membership[] | undefined) => (l ?? []).map((m) => membershipText(m, byLocalId)).join(' ; ');
  const mission = (m: StructureMission | undefined | null) => (m && MISSION_LABELS[m] ? i18n._(MISSION_LABELS[m]) : '');
  const fields: [string, (s: Structure) => unknown][] = [
    [t`Official name (full)`, (s) => s.officialName],
    [t`Short name / acronym`, (s) => s.acronym],
    [t`Description`, (s) => s.description],
    [t`Type`, (s) => s.type],
    [t`Level`, (s) => s.level],
    [t`Entity code (supannCodeEntite / local_id)`, (s) => s.localId],
    [t`RNSR / NNS ID (national)`, (s) => s.rnsrId],
    [t`ROR ID (global)`, (s) => s.rorId],
    [t`Scopus ID`, (s) => s.identifiers?.scopusId],
    [t`UAI code`, (s) => s.identifiers?.uai],
    ['ISNI', (s) => s.identifiers?.isni],
    ['Wikidata', (s) => s.identifiers?.wikidata],
    [t`HAL collection`, (s) => s.halCollectionUrl],
    [t`Website`, (s) => s.website],
    [t`Bibliographic signature`, (s) => s.signature],
    [t`Primary mission`, (s) => mission(s.primaryMission)],
    [t`Secondary mission`, (s) => mission(s.secondaryMission)],
    [t`Campus`, (s) => s.campus],
    [t`ERC panel`, (s) => s.ercField],
    [t`HCÉRES research areas`, (s) => s.hceresAreas],
    [t`Inclusions`, (s) => list(s.inclusions)],
    [t`Participations`, (s) => list(s.participations)],
  ];
  const shown = (v: unknown) => (v === undefined || v === null || v === '' ? '—' : String(v));
  return fields
    .map(([field, read]) => ({ field, before: shown(read(loaded)), after: shown(read(current)) }))
    .filter((c) => c.before !== c.after);
}

export function buildStructureDetailAgent(deps: StructureDetailAgentDeps): PageAgent {
  const s = deps.structure;
  const byLocalId = new Map(deps.allStructures.filter((x) => x.localId).map((x) => [String(x.localId), x]));
  const changes = () => structureChanges(deps.loaded, deps.structure, deps.allStructures);

  // Saved fields of the form (the lifecycle tab is not saved: no action fills it).
  const fields: FormField[] = [
    { arg: 'official_name', key: 'officialName', schema: z.string(), read: text(250) },
    { arg: 'acronym', key: 'acronym', schema: z.string(), read: text(40) },
    { arg: 'description', key: 'description', schema: z.string(), read: text(2000) },
    { arg: 'type', key: 'type', schema: z.string().describe('UMR, UR, EPE, team…'), read: text(40) },
    { arg: 'rnsr', key: 'rnsrId', schema: z.string(), read: registry('rnsr', 'rnsr') },
    { arg: 'website', key: 'website', schema: z.string(), read: url('website') },
    { arg: 'signature', key: 'signature', schema: z.string().describe('Bibliographic signature'), read: text(500) },
    {
      arg: 'primary_mission', key: 'primaryMission', schema: z.enum(Object.keys(MISSIONS) as [string, ...string[]]),
      read: (raw: string) => MISSIONS[raw],
    },
    {
      arg: 'secondary_mission', key: 'secondaryMission', schema: z.enum(['none', ...Object.keys(MISSIONS)] as [string, ...string[]]),
      read: (raw: string) => (raw === 'none' ? null : MISSIONS[raw]),
    },
    { arg: 'campus', key: 'campus', schema: z.string(), read: text(120) },
    { arg: 'erc_panel', key: 'ercField', schema: z.string().describe('ERC panel, e.g. PE6'), read: text(120) },
    { arg: 'hceres_areas', key: 'hceresAreas', schema: z.string(), read: text(250) },
  ];
  if (deps.isNew) {
    fields.push(
      {
        arg: 'level', key: 'level', schema: z.enum(Object.keys(LEVELS) as [string, ...string[]]).describe('institution, grouping, lab or team'),
        read: (raw: string) => LEVELS[raw],
      },
      {
        arg: 'local_id', key: 'localId', schema: z.string().describe('Entity code of the institution (LDAP supannCodeEntite); cannot be changed afterwards'),
        read: (raw: string) => {
          const value = raw.trim();
          if (!/^[\w-]{1,30}$/.test(value)) throw new Error(`local_id: « ${raw} » is not an entity code`);
          return value;
        },
      },
    );
  }
  if (deps.identifiersInForm) {
    fields.push(
      { arg: 'ror', key: 'rorId', schema: z.string(), read: registry('ror', 'ror') },
      { arg: 'scopus', key: 'identifiers.scopusId', schema: z.string().describe('Scopus affiliation id'), read: registry('scopus_affil', 'scopus') },
      { arg: 'uai', key: 'identifiers.uai', schema: z.string(), read: registry('uai', 'uai') },
      { arg: 'isni', key: 'identifiers.isni', schema: z.string(), read: registry('isni', 'isni') },
      { arg: 'wikidata', key: 'identifiers.wikidata', schema: z.string(), read: registry('wikidata', 'wikidata') },
      { arg: 'hal_collection', key: 'halCollectionUrl', schema: z.string().describe('Address of the HAL collection'), read: url('hal_collection') },
    );
  }
  const valueOf = (key: string): unknown => {
    const [head, sub] = key.split('.');
    return sub ? (deps.structure.identifiers as Record<string, unknown> | undefined)?.[sub] : (deps.structure as unknown as Record<string, unknown>)[head];
  };

  const kinds = (['inclusion', 'participation'] as MembershipKind[]).filter((k) => membershipTargetLevels(s.level, k).length);
  const listOf = (kind: MembershipKind) => (kind === 'inclusion' ? s.inclusions : s.participations) ?? [];
  const fieldOf = (kind: MembershipKind): keyof Structure => (kind === 'inclusion' ? 'inclusions' : 'participations');
  /** Target of a membership from the model's text: `uai:…`, `ror:…`, or a structure of the database by acronym or name. */
  const targetOf = (kind: MembershipKind, raw: string): Pick<Membership, 'refType' | 'ref'> => {
    const levels = membershipTargetLevels(s.level, kind);
    const external = /^(uai|ror)\s*:\s*(\S+)$/i.exec(raw.trim());
    if (external) {
      if (!levels.includes(StructureLevel.ETABLISSEMENT)) throw new Error(`a ${levelKeyOf(s.level)} cannot have an external institution as ${kind}`);
      const type = external[1].toLowerCase() as 'uai' | 'ror';
      const ref = normalizeStructureId(type, external[2]);
      if (!ref) throw new Error(`« ${external[2]} » is not a valid ${type.toUpperCase()}`);
      return { refType: type, ref };
    }
    const candidates = deps.allStructures.filter((x) => x.localId && String(x.localId) !== String(s.localId) && levels.includes(String(x.level)));
    const names = candidates.map((x) => x.acronym || x.officialName);
    const name = resolveOne(names, raw, 'structure');
    return { refType: 'local', ref: String(candidates[names.indexOf(name)].localId) };
  };

  const actions: (PageAction | null)[] = [
    tabAction<StructureTab>({
      name: 'set_structure_tab',
      label: t`Open a tab of the record`,
      what: 'the record of the structure',
      tabs: deps.tabs,
      current: () => deps.tab,
      open: deps.setTab,
    }),
    fillFormAction({
      name: 'fill_structure',
      label: t`Fill in the record`,
      description: 'Fills fields of the record of the structure: names, description, type, RNSR, website, signature, ' +
        `missions, campus, ERC panel, HCÉRES areas${deps.isNew ? ', level and entity code' : ''}` +
        `${deps.identifiersInForm ? ', ROR, Scopus, UAI, ISNI, Wikidata, HAL collection' : ' (the other identifiers are managed in the « Identifiers » tab)'}.`,
      fields,
      current: () => Object.fromEntries(fields.map((f) => [f.key, valueOf(f.key)])),
      apply: (patch) => {
        const ids: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
          if (key.startsWith('identifiers.')) ids[key.slice('identifiers.'.length)] = value;
          else deps.update(key as keyof Structure, value);
        }
        if (Object.keys(ids).length) deps.update('identifiers', { ...deps.structure.identifiers, ...ids });
      },
      changed: t`record prefilled — not saved`,
      highlight: [FORM, SAVE],
    }),
    kinds.length ? pageAction({
      name: 'set_structure_membership',
      label: t`Add or change a membership`,
      description: 'Adds a membership of the structure, or changes the one it already has with that target: inclusion ' +
        '(strong: team → lab, lab → faculty) or participation (supervising bodies, broader memberships). The target is ' +
        'a structure of the database (acronym or name) or an external institution written uai:<code> or ror:<id>. ' +
        `Allowed: ${kinds.map((k) => `${k} in ${membershipTargetLevels(s.level, k).map(levelKeyOf).join('/')}`).join('; ')}. ` +
        'Prefilled in the form, NOT saved.',
      kind: 'prefill',
      params: z.object({
        kind: z.enum(kinds as [MembershipKind, ...MembershipKind[]]),
        structure: z.string().min(2).max(80),
        supervision: z.enum(Object.keys(SUPERVISIONS) as [string, ...string[]]).optional().describe('participation only: main, associated or participating'),
        start: z.string().optional().describe('YYYY-MM-DD'),
        end: z.string().optional().describe('YYYY-MM-DD'),
      }),
      run: ({ kind, structure, supervision, start, end }) => {
        if (supervision && kind !== 'participation') throw new Error('supervision goes with a participation only');
        for (const d of [start, end]) if (d && !DAY.test(d)) throw new Error(`« ${d} » is not a date: write YYYY-MM-DD`);
        if (start && end && end < start) throw new Error('the end is before the start');
        const target = targetOf(kind, structure);
        const list = listOf(kind);
        const index = list.findIndex((m) => membershipKey(m) === membershipKey(target));
        const before = list[index];
        const entry: Membership = {
          ...(before ?? { supervision: '', startDate: '', endDate: '' }),
          ...target,
          ...(supervision ? { supervision: SUPERVISIONS[supervision] } : {}),
          ...(start ? { startDate: start } : {}),
          ...(end ? { endDate: end } : {}),
        };
        const next = index < 0 ? [...list, entry] : list.map((m, i) => (i === index ? entry : m));
        deps.update(fieldOf(kind), next);
        flashHighlight(SAVE);
        const label = targetLabel(entry, byLocalId);
        return {
          output: { [index < 0 ? 'added' : 'changed']: kind, target: label, saved: false },
          change: index < 0 ? t`membership ${label} added — not saved` : t`membership ${label} changed — not saved`,
          undo: () => deps.update(fieldOf(kind), list),
        };
      },
    }) : null,
    kinds.length ? pageAction({
      name: 'remove_structure_membership',
      label: t`Remove a membership`,
      description: 'Removes a membership of the structure (inclusion or participation) from the form, as its ✕ button. ' +
        'Prefilled in the form, NOT saved.',
      kind: 'prefill',
      params: z.object({ kind: z.enum(kinds as [MembershipKind, ...MembershipKind[]]), structure: z.string().min(2).max(80) }),
      run: ({ kind, structure }) => {
        const list = listOf(kind);
        const labels = list.map((m) => targetLabel(m, byLocalId));
        const label = resolveOne(labels, structure, kind);
        deps.update(fieldOf(kind), list.filter((_, i) => i !== labels.indexOf(label)));
        flashHighlight(SAVE);
        return { output: { removed: kind, target: label, saved: false }, change: t`membership ${label} removed — not saved`, undo: () => deps.update(fieldOf(kind), list) };
      },
    }) : null,
    deps.save ? pageAction({
      name: 'save_structure',
      label: deps.isNew ? t`Create the structure` : t`Save the structure`,
      description: `${deps.isNew ? 'Creates the structure, as « Create »' : 'Saves the record, as « Save »'}: the user approves ` +
        'the list of the changed fields. Then the screen goes back to the list.',
      kind: 'write',
      navigates: true,
      params: z.object({}),
      check: () => {
        if (deps.isNew && (!s.acronym?.trim() || !s.officialName?.trim())) throw new Error('give at least the acronym and the official name');
        if (!deps.isNew && !changes().length) throw new Error('nothing to save: the form has no change');
      },
      preview: () => ({ changes: changes() }),
      run: async () => {
        const fieldsChanged = changes().map((c) => c.field);
        if (!(await deps.save!())) throw new Error('the save failed: the screen shows the error');
        return { output: { saved: true, fields: fieldsChanged } };
      },
    }) : null,
    deps.openDashboard ? pageAction({
      name: 'open_structure_dashboard',
      label: t`Open the dashboard of the structure`,
      description: 'Opens the bibliometric dashboard of this structure (another screen).',
      kind: 'read',
      navigates: true,
      params: z.object({}),
      run: () => { deps.openDashboard!(); return { output: { opened: 'dashboard' } }; },
    }) : null,
  ];

  return {
    id: deps.isNew ? 'new_structure' : 'structure',
    title: deps.isNew ? t`New structure` : s.acronym || t`Structure`,
    getContext: () => {
      const current = deps.structure;
      const unsaved = changes().map((c) => c.field);
      return {
        tab: deps.tab,
        structure: {
          acronym: current.acronym, name: current.officialName, level: levelKeyOf(current.level), type: current.type || null,
          ...(current.localId ? { local_id: current.localId } : {}),
          ...(current.parentStructure ? { parent: current.parentStructure } : {}),
          ...(current.rnsrId ? { rnsr: current.rnsrId } : {}),
          mission: keyOfValue(MISSIONS, current.primaryMission) ?? null,
          inclusions: (current.inclusions ?? []).map((m) => membershipText(m, byLocalId)),
          participations: (current.participations ?? []).map((m) => membershipText(m, byLocalId)),
        },
        ...(unsaved.length ? { unsaved } : {}),
        ...(deps.tab === 'lifecycle' ? { lifecycle: 'not saved by Druid yet: the assistant does not fill it' } : {}),
      };
    },
    actions: actions.filter((a): a is PageAction => !!a),
    suggestions: deps.isNew ? [t`Which fields must I fill in?`] : [t`What is missing on this record?`],
  };
}

export interface StructureIdentifiersSectionDeps {
  /** Identifiers of the record (null while loading). */
  items: StructureIdentifier[] | null;
  /** Types shown for the level of the structure. */
  types: StructureIdType[];
  /** Adds an identifier with the assistant as origin; throws on refusal. */
  add: (type: StructureIdType, value: string, primary: boolean) => Promise<void>;
  setPrimary: (type: StructureIdType, value: string) => Promise<void>;
  /** Opens the confirmation of « remove », as its link does. */
  prepareRemove: (type: StructureIdType, value: string) => void;
}

/** The identifier list of an existing structure; null when nothing can be written on it. */
export function buildStructureIdentifiersSection(deps: StructureIdentifiersSectionDeps): PageSection | null {
  if (!deps.types.length) return null;
  const confirmed = (deps.items ?? []).filter((i) => i.status === 'confirmed');
  const typeParam = z.enum(deps.types as [StructureIdType, ...StructureIdType[]]);
  const valuesOf = (type: StructureIdType) => confirmed.filter((i) => i.type === type);
  const existing = (type: StructureIdType, raw: string) => {
    const value = normalizeStructureId(type, raw) ?? raw.trim();
    const found = valuesOf(type).find((i) => i.value.toLowerCase() === value.toLowerCase());
    if (!found) throw new Error(`no ${type} « ${raw} » on this record; it has: ${valuesOf(type).map((i) => i.value).join(', ') || 'none'}`);
    return found;
  };
  const multiTypes = deps.types.filter((type) => STRUCTURE_ID_META[type].multi);

  const actions: PageAction[] = [
    pageAction({
      name: 'add_structure_identifier',
      label: t`Add an identifier`,
      description: 'Adds an identifier to the structure, as « Add » in the « Identifiers » tab (written at once, ' +
        'with its check). A type that holds one value only refuses a second one. Types: ' +
        `${deps.types.map((type) => `${type} (${STRUCTURE_ID_META[type].label}${STRUCTURE_ID_META[type].multi ? ', several' : ''})`).join(', ')}.`,
      kind: 'write',
      params: z.object({ type: typeParam, value: z.string().min(1).max(200).describe('Identifier or URL'), primary: z.boolean().optional() }),
      check: ({ type, value }) => {
        const normal = normalizeStructureId(type, value);
        if (!normal) throw new Error(`« ${value} » is not a valid ${STRUCTURE_ID_META[type].label}`);
        const values = valuesOf(type);
        if (values.some((i) => i.value.toLowerCase() === normal.toLowerCase())) throw new Error(`${normal} is already on the record`);
        if (values.length && !STRUCTURE_ID_META[type].multi) throw new Error(`${STRUCTURE_ID_META[type].label} holds one value: remove ${values[0].value} first`);
      },
      preview: ({ type, value }) => ({
        changes: [{
          field: STRUCTURE_ID_META[type].label,
          before: valuesOf(type).map((i) => i.value).join(', ') || '—',
          after: [...valuesOf(type).map((i) => i.value), normalizeStructureId(type, value) ?? value].join(', '),
        }],
      }),
      run: async ({ type, value, primary }) => {
        const normal = normalizeStructureId(type, value) ?? value;
        await deps.add(type, normal, !!primary);
        return { output: { added: { type, value: normal } }, change: t`${STRUCTURE_ID_META[type].label} ${normal} added` };
      },
    }),
    pageAction({
      name: 'prepare_remove_structure_identifier',
      label: t`Remove an identifier`,
      description: 'Opens the confirmation of « remove » for an identifier of the structure; once removed, the alignment ' +
        'never suggests it again. The user confirms in the dialog.',
      kind: 'prepare',
      params: z.object({ type: typeParam, value: z.string().min(1).max(200) }),
      run: ({ type, value }) => {
        const found = existing(type, value);
        deps.prepareRemove(type, found.value);
        return { output: { confirming: { type, value: found.value } } };
      },
    }),
  ];
  if (multiTypes.length) {
    actions.push(pageAction({
      name: 'make_identifier_primary',
      label: t`Make an identifier primary`,
      description: `Makes an identifier the primary one of its type (types with several values: ${multiTypes.join(', ')}).`,
      kind: 'write',
      params: z.object({ type: z.enum(multiTypes as [StructureIdType, ...StructureIdType[]]), value: z.string().min(1).max(200) }),
      check: ({ type, value }) => { if (existing(type, value).isPrimary) throw new Error('it is already the primary one'); },
      preview: ({ type, value }) => ({
        changes: [{
          field: t`Primary ${STRUCTURE_ID_META[type].label}`,
          before: valuesOf(type).find((i) => i.isPrimary)?.value ?? '—',
          after: existing(type, value).value,
        }],
      }),
      run: async ({ type, value }) => {
        const found = existing(type, value);
        await deps.setPrimary(type, found.value);
        return { output: { primary: { type, value: found.value } }, change: t`${found.value} made primary` };
      },
    }));
  }
  return {
    id: 'structure_identifiers',
    getContext: () => (deps.items === null ? { loading: true } : {
      identifiers: confirmed.map((i) => ({
        type: i.type, value: i.value,
        ...(STRUCTURE_ID_META[i.type].multi && i.isPrimary ? { primary: true } : {}),
        source: i.source,
        ...(i.checkResult && (i.checkResult as { ok?: boolean }).ok === false ? { check: 'problem' } : {}),
      })),
      missing: deps.types.filter((type) => !valuesOf(type).length),
    }),
    actions,
  };
}
