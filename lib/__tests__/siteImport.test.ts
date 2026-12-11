// Import of a lab website directory (docs/decisions/0001-postgresql-seul-stockage.md d2): matching, creations,
// complements, differences, presence. Rules ported from druid-biblio's sync_annuaire.py. Fictitious data only.
import { describe, it, expect } from 'vitest';
import {
  planSiteImport, SiteImportDocumentSchema, typingOf, employerResolver, normName, applySiteImport, SiteImportSelectionSchema,
} from '../directory/siteImport';
import { StructureLevel, type Researcher, type Structure } from '../../types';
import type { Institution } from '../directory/gristMapping';

const researcher = (id: string, last: string, first: string, opts: Partial<{
  uid: string; email: string; lab: string; team: string; role: string; confirmed: boolean; grade: string; membershipType: string;
  employer: string; photoUrl: string; cv: string; rowId: number; extra: { structureName: string; team: string; role?: string; gristRowId?: number }[];
}> = {}): Researcher => ({
  id, uid: opts.uid ?? id, lastName: last, firstName: first, displayName: `${last.toUpperCase()} ${first}`,
  civility: '', email: opts.email ?? '', status: 'Actif' as any, gristRowId: opts.rowId,
  photoUrl: opts.photoUrl ?? '', profiles: { cvSiteLabo: opts.cv ?? '' },
  employment: { employer: opts.employer ?? '', grade: opts.grade ?? '' },
  affiliations: [
    { structureName: opts.lab ?? 'LAB-A', team: opts.team ?? '', startDate: '', isPrimary: true, role: opts.role as any, membershipType: opts.membershipType as any,
      ...(opts.confirmed ? { confirmation: { date: RECENT, source: 'Liste' } } : {}) },
    ...(opts.extra ?? []).map((e) => ({ ...e, startDate: '', isPrimary: false, role: e.role as any })),
  ],
  groups: [], identifiers: {},
} as Researcher);

/** A confirmation of the last days: never older than 18 months, whatever the day the tests run. */
const RECENT = new Date().toISOString().slice(0, 10);

const INSTITUTIONS: Institution[] = [
  { id: 1, name: 'UNIVERSITE EXEMPLE', label: 'Université Exemple', uai: '', ror: '', idref: '' },
  { id: 2, name: 'Université Exemple', label: '', uai: '', ror: '', idref: '' },
  { id: 3, name: 'ORGANISME', label: 'Organisme national', uai: '', ror: '', idref: '' },
];

const doc = (people: Record<string, string>[], teams?: Record<string, string>[]) => SiteImportDocumentSchema.parse({
  format: 'druid-site-import', version: 1, lab: 'LAB-A', source: 'Site LAB-A', people, ...(teams ? { teams } : {}),
});

const structure = (acronym: string, level: StructureLevel, parent = ''): Structure =>
  ({ id: `S-${acronym}-${parent}`, acronym, level, parentStructure: parent } as unknown as Structure);
const STRUCTURES = [
  structure('LAB-A', StructureLevel.ENTITE), structure('LAB-B', StructureLevel.ENTITE),
  structure('TH1', StructureLevel.EQUIPE, 'LAB-A'), structure('TH2', StructureLevel.EQUIPE, 'LAB-B'),
];

describe('site import — teams and membership type (plan-binomes-chercheurs D11)', () => {
  const PEOPLE = [
    researcher('durand-a', 'Durand', 'Alice', { rowId: 11, team: 'TH1' }),
    researcher('martin-b', 'Martin', 'Bruno', { rowId: 12, membershipType: 'stat_mmb' }),
  ];

  it('proposes the teams of the file missing under the lab, and lists the labels matching no team', () => {
    const plan = planSiteImport(doc([
      { lastName: 'Durand', firstName: 'Alice', team: 'TH1|TH2' },
      { lastName: 'Martin', firstName: 'Bruno', team: 'TH9' },
    ], [{ acronym: 'TH1', name: 'Thème 1' }, { acronym: 'th2', name: 'Thème 2', url: 'https://lab/th2' }, { acronym: 'TH2', name: 'Doublon' }]),
    PEOPLE, INSTITUTIONS, STRUCTURES);
    // TH1 exists under LAB-A; TH2 exists only under LAB-B, so it is created under LAB-A (first spelling kept).
    expect(plan.teams.toCreate).toEqual([{ acronym: 'th2', name: 'Thème 2', description: '', url: 'https://lab/th2' }]);
    expect(plan.teams.unknownLabels).toEqual(['TH9']);
  });

  it('a file without teams plans none', () => {
    const plan = planSiteImport(doc([{ lastName: 'Durand', firstName: 'Alice' }]), PEOPLE, INSTITUTIONS);
    expect(plan.teams).toEqual({ toCreate: [], unknownLabels: [] });
  });

  it('offers the membership type as a complement or a difference, and ignores an unknown value', () => {
    const plan = planSiteImport(doc([
      { lastName: 'Durand', firstName: 'Alice', membershipType: 'assoc_mmb' },
      { lastName: 'Martin', firstName: 'Bruno', membershipType: 'assoc_mmb' },
      { lastName: 'Nouveau', firstName: 'Noé', membershipType: 'chercheur associé' },
    ]), PEOPLE, INSTITUTIONS, STRUCTURES);
    expect(plan.matches[0].complements).toEqual([{ field: 'membershipType', value: 'assoc_mmb' }]);
    expect(plan.matches[1].differences).toEqual([{ field: 'membershipType', current: 'stat_mmb', site: 'assoc_mmb' }]);
    expect(plan.creations[0].person.membershipType).toBe('');
  });

  it('reads « Chercheur associé » given as a grade as the membership type, and no grade', () => {
    const plan = planSiteImport(doc([
      { lastName: 'Nouveau', firstName: 'Noé', grade: 'Chercheur associé' },
      { lastName: 'Autre', firstName: 'Eve', grade: 'CH_INVITÉ', membershipType: 'stat_mmb' },
    ]), PEOPLE, INSTITUTIONS, STRUCTURES);
    expect(plan.creations[0].person).toMatchObject({ grade: '', membershipType: 'assoc_mmb' });
    expect(plan.creations[0].grade).toBe('');
    // A type the site gives is kept.
    expect(plan.creations[1].person).toMatchObject({ grade: '', membershipType: 'stat_mmb' });
  });

  it('creates the ticked teams first, under the lab, then writes the membership type', async () => {
    const calls: { op: string; arg: any }[] = [];
    const commands = {
      createStructure: async (st: Structure) => { calls.push({ op: 'team', arg: st }); return { id: 'S-900' }; },
      createPerson: async (r: Researcher) => { calls.push({ op: 'create', arg: r }); return { recordId: 501 }; },
      updatePerson: async (_id: number, r: Researcher) => { calls.push({ op: 'update', arg: r }); },
      confirmMemberships: async (entries: any[]) => entries.length,
    };
    const file = doc([
      { lastName: 'Durand', firstName: 'Alice', membershipType: 'assoc_mmb' },
      { lastName: 'Nouveau', firstName: 'Noé', team: 'TH3', membershipType: 'assoc_mmb' },
    ], [{ acronym: 'TH3', name: 'Thème 3', description: 'Politiques éducatives', url: 'https://lab/th3' }, { acronym: 'TH4' }]);
    const { teamsCreated, created, updated, stale } = await applySiteImport({
      doc: file, selection: SiteImportSelectionSchema.parse({ teams: ['TH3', 'TH1'], creations: [1], fields: [{ index: 0, field: 'membershipType' }] }),
      people: PEOPLE, institutions: INSTITUTIONS, structures: STRUCTURES, commands, ctx: {}, today: '2026-10-19', actor: 'admin-x',
    });
    expect({ teamsCreated, created, updated, stale }).toEqual({ teamsCreated: 1, created: 1, updated: 1, stale: 1 });
    expect(calls.map((c) => c.op)).toEqual(['team', 'create', 'update']);
    expect(calls[0].arg).toMatchObject({ acronym: 'TH3', officialName: 'Thème 3', level: StructureLevel.EQUIPE, parentStructure: 'LAB-A',
      description: 'Politiques éducatives', website: 'https://lab/th3' });
    expect(calls[1].arg.affiliations[0]).toMatchObject({ structureName: 'LAB-A', team: 'TH3', membershipType: 'assoc_mmb' });
    expect(calls[2].arg.affiliations[0].membershipType).toBe('assoc_mmb');
  });

  it('creates no team when the lab has no structure', async () => {
    const commands = { createStructure: async () => ({ id: 'S-1' }), createPerson: async () => ({ recordId: 1 }), updatePerson: async () => {}, confirmMemberships: async () => 0 };
    const result = await applySiteImport({
      doc: doc([], [{ acronym: 'TH3' }]), selection: SiteImportSelectionSchema.parse({ teams: ['TH3'] }),
      people: PEOPLE, institutions: INSTITUTIONS, structures: [], commands, ctx: {}, today: '2026-10-19', actor: 'x',
    });
    expect(result).toMatchObject({ teamsCreated: 0, stale: 1 });
  });
});

describe('site import — matching', () => {
  const PEOPLE = [
    researcher('durand-a', 'Durand', 'Alice', { email: 'alice@example.org', rowId: 11 }),
    researcher('martin-b', 'Martin-Leroy', 'Bruno', { rowId: 12, uid: 'mart-b' }),
    researcher('petit-c', 'Petit', 'Chloé', { rowId: 13 }),
    researcher('petit-d', 'Petit', 'Denis', { rowId: 14 }),
    researcher('roux-e', 'Roux', 'Anna-Maria', { rowId: 15 }),
    researcher('autre-f', 'Autre', 'Fanny', { lab: 'LAB-B', email: 'fanny@example.org', rowId: 16 }),
  ];

  it('matches on uid, email, name, compatible first name or the only member with that last name', () => {
    const plan = planSiteImport(doc([
      { lastName: 'Inconnu', firstName: 'X', uid: 'mart-b' },
      { lastName: 'DURAND-SMITH', firstName: 'Alice', email: 'ALICE@example.org' },
      { lastName: 'Petit', firstName: 'Chloe' },
      { lastName: 'PETIT', firstName: 'Denis Marc' },
      { lastName: 'Roux', firstName: 'Ana' },
    ]), PEOPLE, INSTITUTIONS);
    expect(plan.matches.map((m) => [m.researcherId, m.matchedBy])).toEqual([
      ['martin-b', 'uid'], ['durand-a', 'email'], ['petit-c', 'name'], ['petit-d', 'firstName'], ['roux-e', 'lastName'],
    ]);
    expect(plan.matches[0].recordId).toBe(12);
    expect(plan.creations).toEqual([]);
    expect(plan.labCount).toBe(5);
  });

  it('leaves a homonym without compatible first name out, and creates the unknown people', () => {
    const plan = planSiteImport(doc([
      { lastName: 'Petit', firstName: 'Zoé' },
      { lastName: 'Nouveau', firstName: 'Noé', email: 'fanny@example.org', employer: 'Université Exemple', position: 'Doctorant' },
    ]), PEOPLE, INSTITUTIONS);
    expect(plan.ambiguous.map((a) => [a.person.firstName, a.candidates.map((c) => c.researcherId)])).toEqual([['Zoé', ['petit-c', 'petit-d']]]);
    expect(plan.creations).toHaveLength(1);
    expect(plan.creations[0]).toMatchObject({ index: 1, employmentType: 'DOCTORANT', grade: '', sameEmailLabs: ['LAB-B'] });
  });
});

describe('site import — complements, differences, presence', () => {
  it('fills the empty fields, lists the other values as differences, never overwrites a photo', () => {
    const people = [researcher('durand-a', 'Durand', 'Alice', {
      email: 'Alice@Example.org', team: 'EQ1', grade: 'MCF', photoUrl: 'https://old/photo.jpg', rowId: 11,
    })];
    // The same email in another case is not a difference.
    const plan = planSiteImport(doc([{
      lastName: 'Durand', firstName: 'Alice', email: 'alice@example.org', team: 'EQ1|EQ2', grade: 'PR',
      profileUrl: 'https://lab/durand', directoryUrl: 'https://lab/annuaire/durand', photoUrl: 'https://new/photo.jpg',
    }]), people, INSTITUTIONS);
    const [m] = plan.matches;
    expect(m.complements).toEqual([
      { field: 'profileUrl', value: 'https://lab/durand' }, { field: 'directoryUrl', value: 'https://lab/annuaire/durand' },
    ]);
    expect(m.differences).toEqual([
      { field: 'team', current: 'EQ1', site: 'EQ1|EQ2' }, { field: 'grade', current: 'MCF', site: 'PR' },
    ]);
  });

  it('does not report another spelling of a grade or a team as a difference', () => {
    const people = [researcher('durand-a', 'Durand', 'Alice', { team: 'EQ1|EQ2', grade: 'Post-doc', rowId: 11 })];
    const plan = planSiteImport(doc([{ lastName: 'Durand', firstName: 'Alice', team: 'eq2 | Eq1', grade: 'POST-DOC' }]), people, INSTITUTIONS);
    expect(plan.matches[0].differences).toEqual([]);
  });

  it('proposes the members present on the site whose membership is not confirmed, lists the absent ones (qualified secondary ones excepted)', () => {
    const people = [
      researcher('durand-a', 'Durand', 'Alice', { confirmed: false }),
      researcher('martin-b', 'Martin', 'Bruno', { confirmed: true }),
      researcher('petit-c', 'Petit', 'Chloé', { confirmed: true }),
      researcher('vieux-g', 'Vieux', 'Gaston'),
      researcher('parti-h', 'Parti', 'Hugo'),
      researcher('roux-e', 'Roux', 'Emma', { lab: 'LAB-B', extra: [{ structureName: 'LAB-A', team: '', role: 'SECONDAIRE', gristRowId: 99 }] }),
      researcher('leroy-f', 'Leroy', 'Félix', { role: 'HISTORIQUE' }),
    ];
    const plan = planSiteImport(doc([
      { lastName: 'Durand', firstName: 'Alice' }, { lastName: 'Martin', firstName: 'Bruno' }, { lastName: 'Roux', firstName: 'Emma' },
      { lastName: 'Vieux', firstName: 'Gaston' }, { lastName: 'Parti', firstName: 'Hugo', status: 'PARTI' },
    ]), people.map((r) => (r.id === 'vieux-g' ? { ...r, affiliations: [{ ...r.affiliations[0], confirmation: { date: '2020-01-15' } }] } : r)), INSTITUTIONS);
    // A confirmation older than 18 months is proposed again; a person the site gives as left is not confirmed.
    expect(plan.matches.map((m) => [m.researcherId, m.toConfirm])).toEqual([
      ['durand-a', true], ['martin-b', false], ['roux-e', false], ['vieux-g', true], ['parti-h', false],
    ]);
    expect(plan.matches[2].recordId).toBe(99);
    expect(plan.absent.map((a) => [a.researcherId, a.confirmed])).toEqual([['petit-c', true]]);
  });
});

describe('site import — typing and employer', () => {
  it('types the new records like sync_annuaire', () => {
    const p = (position: string, role = '', grade = '') => typingOf({ position, role, grade } as any);
    expect(p('Post-doctorant')).toEqual({ grade: 'Post-doc', employmentType: 'Ch_aut' });
    expect(p('Chercheur', 'Chercheur', 'pr1')).toEqual({ grade: 'PR', employmentType: '' });
    expect(p('Doctorante')).toEqual({ grade: '', employmentType: 'DOCTORANT' });
    expect(p('', 'Doctorant/Post-doc')).toEqual({ grade: '', employmentType: 'DOCTORANT' });
    expect(p('Maître de conférences', 'Chercheur', 'MCF')).toEqual({ grade: 'MCF', employmentType: '' });
  });

  it('resolves the employer label to the institution the lab already uses, then any matching one', () => {
    const members = [researcher('a', 'A', 'A', { employer: 'Université Exemple' }), researcher('b', 'B', 'B', { employer: 'Université Exemple' }),
      researcher('c', 'C', 'C', { employer: 'UNIVERSITE EXEMPLE' })];
    const resolve = employerResolver(INSTITUTIONS, members);
    expect(resolve('université exemple')).toBe('Université Exemple');
    expect(resolve('Organisme national')).toBe('ORGANISME');
    expect(resolve('Inconnu')).toBe('');
    expect(resolve('')).toBe('');
  });

  it('normalizes names like sync_annuaire and rejects an unknown file', () => {
    expect(normName("  Le Brun-D’Arc  ")).toBe('le brun d arc');
    expect(() => SiteImportDocumentSchema.parse({ format: 'other', version: 1, lab: 'X', people: [] })).toThrow();
    expect(() => SiteImportDocumentSchema.parse({ format: 'druid-site-import', version: 1, lab: 'X', people: [{ firstName: 'x' }] })).toThrow();
  });
});

describe('site import — application (lot 8 d3)', () => {
  const fakeCommands = () => {
    const calls: { op: string; recordId?: number; researcher?: Researcher; entries?: any[] }[] = [];
    let next = 500;
    return {
      calls,
      createStructure: async () => ({ id: 'S-1' }),
      createPerson: async (researcher: Researcher) => { calls.push({ op: 'create', researcher }); return { recordId: next++ }; },
      updatePerson: async (recordId: number, researcher: Researcher) => {
        if (researcher.lastName === 'Casse') throw new Error('Grist HTTP 500');
        calls.push({ op: 'update', recordId, researcher });
      },
      confirmMemberships: async (entries: any[]) => { calls.push({ op: 'confirm', entries }); return entries.length; },
    };
  };
  const PEOPLE = [
    researcher('durand-a', 'Durand', 'Alice', { rowId: 11, team: 'EQ1', lab: 'Lab-A' }),
    researcher('martin-b', 'Martin', 'Bruno', { rowId: 12, confirmed: true, grade: 'MCF' }),
    researcher('casse-c', 'Casse', 'Carl', { rowId: 13 }),
  ];
  const DOC = doc([
    { lastName: 'Durand', firstName: 'Alice', team: 'EQ1|EQ2', profileUrl: 'https://lab/durand', status: 'EXTERNE' },
    { lastName: 'Martin', firstName: 'Bruno', grade: 'PR' },
    { lastName: 'Nouveau', firstName: 'Noé', employer: 'Organisme national', position: 'Post-doctorant', directoryUrl: 'https://lab/annuaire/noe' },
    { lastName: 'Casse', firstName: 'Carl', email: 'carl@example.org' },
  ]);
  const run = (selection: any, commands = fakeCommands()) => applySiteImport({
    doc: DOC, selection: SiteImportSelectionSchema.parse(selection), people: PEOPLE, institutions: INSTITUTIONS,
    commands, ctx: {}, today: '2026-10-09', actor: 'admin-x',
  }).then((result) => ({ result, calls: commands.calls }));

  it('applies only what was ticked, in order: creations, field updates, then confirmations', async () => {
    const { result, calls } = await run({
      creations: [2], confirmNew: true,
      fields: [{ index: 0, field: 'profileUrl' }, { index: 0, field: 'team' }, { index: 1, field: 'grade' }],
      confirm: [0],
    });
    expect(result).toEqual({ teamsCreated: 0, created: 1, updated: 2, confirmed: 2, stale: 0, errors: [] });
    expect(calls.map((c) => c.op)).toEqual(['create', 'update', 'update', 'confirm']);
    const created = calls[0].researcher!;
    expect(created).toMatchObject({
      lastName: 'Nouveau', annuaireUrl: 'https://lab/annuaire/noe', importSource: 'Site LAB-A',
      employment: { employer: 'ORGANISME', grade: 'Post-doc', contractType: 'Ch_aut' },
      affiliations: [{ structureName: 'Lab-A', isPrimary: true }],
    });
    expect(created.validation).toBeUndefined();
    // The lab's membership gets the site's teams; the rest of the record is untouched.
    expect(calls[1]).toMatchObject({ recordId: 11, researcher: { profiles: { cvSiteLabo: 'https://lab/durand' } } });
    expect(calls[1].researcher!.affiliations[0].team).toBe('EQ1|EQ2');
    expect(calls[2].researcher!.employment.grade).toBe('PR');
    const confirmation = { date: '2026-10-09', source: 'Site LAB-A', by: 'admin-x' };
    expect(calls[3].entries).toEqual([{ recordId: 500, confirmation }, { recordId: 11, confirmation }]);
    expect(PEOPLE[0].affiliations[0].team).toBe('EQ1');
  });

  it('skips what the plan no longer offers and reports the failures without stopping', async () => {
    const { result, calls } = await run({
      creations: [0], fields: [{ index: 1, field: 'email' }, { index: 3, field: 'email' }], confirm: [1, 9],
    });
    expect(result.stale).toBe(4);
    expect(result.errors).toEqual([{ index: 3, name: 'CASSE Carl', error: 'Grist HTTP 500' }]);
    expect(calls).toEqual([]);
  });
});

describe('site import — « Sans obligation de recherche »', () => {
  const unverified = { ...researcher('durand-a', 'Durand', 'Alice', { rowId: 11 }), fieldProvenance: {} } as Researcher;
  const checked = {
    ...researcher('martin-b', 'Martin', 'Bruno', { rowId: 12 }),
    fieldProvenance: { noResearchDuty: { source: 'manual', refinedBy: null, conflicts: 0, value: 'true' } },
  } as unknown as Researcher;
  it('reads only an explicit value of the file, never the parser\'s role', () => {
    const d = doc([
      { lastName: 'Durand', firstName: 'Alice', noResearchDuty: 'oui' },
      { lastName: 'Martin', firstName: 'Bruno', noResearchDuty: 'non', role: 'Support' },
      { lastName: 'Neuf', firstName: 'Nina', role: 'Support' },
    ]);
    expect(d.people.map((p) => p.noResearchDuty)).toEqual(['true', 'false', '']);
    const plan = planSiteImport(d, [unverified, checked], INSTITUTIONS, STRUCTURES);
    expect(plan.matches[0].complements).toContainEqual({ field: 'noResearchDuty', value: 'true' });
    expect(plan.matches[1].differences).toContainEqual({ field: 'noResearchDuty', current: 'true', site: 'false' });
    expect(plan.creations[0].person.noResearchDuty).toBe('');
  });
});
