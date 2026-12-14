import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

// The rules live in the CommonJS script (run by the server and by ofelia); requiring it only
// defines them (main() runs under require.main === module).
const { RULES, DEFAULT_RULES, followUpContext, presenceOf, thesesByRow, openNantesAffiliations, nameMatch, sharedIdentifierGroups, endsByKey } = createRequire(import.meta.url)('../../scripts/sync_tasks.cjs');

// key: uid, else UUID of the person, else the former g<row> (scripts/lib/person_key.mjs, recordKeyOf).
const rec = (id: number, fields: Record<string, unknown>) => ({ id, key: (fields.uid_dyna as string) || (fields.person_key as string) || `g${id}`, fields });
const cand = (extra: Record<string, unknown>) => ({ nameMatch: 'exact', score: 'moyen', evidence: ['site (Nantes Université)'], ...extra });
const ctx = (over: Partial<Record<'annuaire' | 'orcid' | 'hal' | 'scopus' | 'idref' | 'ldap' | 'parcours' | 'etablissements' | 'theses' | 'tasks' | 'appartenances', unknown>>) =>
  ({ annuaire: [], orcid: {}, hal: {}, scopus: {}, idref: {}, ldap: {}, parcours: {}, etablissements: {}, theses: {}, appartenances: {}, ...over });

describe('scripts/sync_tasks.cjs rules', () => {
  it('default rules exclude the ABES ones (handled by the batch export)', () => {
    expect(DEFAULT_RULES).toEqual(['orcid_deux_ids', 'hal_deux_idhal', 'scopus_deux_ids', 'rh_depart', 'annuaire_ids_partages', 'uid_ldap_disponible', 'hebergement_fin', 'parcours_depart', 'parcours_statut_incoherent', 'parcours_identifiant_suspect', 'doctorant_these', 'employeur_a_renseigner', 'appartenance_a_qualifier', 'arrivee_a_completer', 'depart_a_dater']);
    expect(Object.keys(RULES)).toContain('abes_orcid');
  });

  it('doctorant_these: PhD student with a recent defended thesis ⇒ status to update; an old one ⇒ IdRef to check', () => {
    const year = Number(new Date().toISOString().slice(0, 4));
    const theses = thesesByRow([
      { id: 1, fields: { annuaire_rows: [10, 11], nnt: `${year - 1}NANT1001`, defended_on: `${year - 1}-06-30`, institution: 'Nantes' } },
      { id: 2, fields: { annuaire_rows: [20], nnt: '2004LYO10001', defended_on: '2004', institution: 'Lyon 1' } },
      { id: 3, fields: { annuaire_rows: [30], nnt: `${year - 2}REN10001`, defended_on: `${year - 2}`, institution: 'Rennes 1' } },
      { id: 4, fields: { annuaire_rows: [40], nnt: `${year - 2}BRES0001`, defended_on: `${year - 2}`, institution: 'Brest' } },
    ]);
    const out = RULES.doctorant_these.detect(ctx({
      annuaire: [
        rec(10, { uid_dyna: 'durand-l', TYPE_EMPLOI: 'DOCTORANT', Corps_grade: 'DOCTORANT', LABO: 'LS2N' }),
        rec(11, { uid_dyna: 'durand-l', TYPE_EMPLOI: 'DOCTORANT', LABO: 'IETR' }),   // second row of the same person
        rec(20, { uid_dyna: 'petit-m', TYPE_EMPLOI: 'CDD UNIVERSITE', Corps_grade: 'Doctorant' }),
        rec(30, { uid_dyna: 'roux-a', TYPE_EMPLOI: 'CDD UNIVERSITE', Corps_grade: 'POST-DOC' }),   // no longer a PhD student
        rec(40, { uid_dyna: 'blanc-c', TYPE_EMPLOI: 'DOCTORANT', affiliation_end_date: '2020' }),   // gone
        rec(50, { uid_dyna: 'noir-e', TYPE_EMPLOI: 'DOCTORANT' }),   // no thesis known
      ],
      ldap: { 'durand-l': { etat: 'N' }, 'petit-m': { etat: 'N' }, 'roux-a': { etat: 'N' }, 'blanc-c': { etat: 'N' }, 'noir-e': { etat: 'N' } },
      etablissements: { 1: { Employeur: 'NANTES UNIVERSITE', UAI: '0442953W' } },
      theses,
    }));
    expect(out.map((x: { key: string; type: string }) => `${x.key}:${x.type}`)).toEqual([
      'durand-l:annuaire_doctorant_docteur', 'durand-l:annuaire_doctorant_docteur', 'petit-m:annuaire_doctorant_these_ancienne',
    ]);
    expect(out[0].description).toContain(`NNT ${year - 1}NANT1001`);
    expect(out[0].lien).toBe('/?page=RESEARCHER_DETAIL&id=durand-l');
    expect(out[2].description).toContain('homonyme');
    expect(out[2].lien).toBe('https://theses.fr/2004LYO10001');
  });

  it('doctorant_these: nothing to update once Druid counts the person gone, or leaving for a recent thesis', () => {
    const year = Number(new Date().toISOString().slice(0, 4));
    const theses = thesesByRow([
      { id: 1, fields: { annuaire_rows: [1], nnt: `${year - 1}NANT1001`, defended_on: `${year - 1}` } },
      { id: 2, fields: { annuaire_rows: [2], nnt: `${year - 1}NANT1002`, defended_on: `${year - 1}` } },
      { id: 3, fields: { annuaire_rows: [3], nnt: '2004LYO10001', defended_on: '2004' } },
      { id: 4, fields: { annuaire_rows: [4], nnt: `${year - 1}NANT1004`, defended_on: `${year - 1}` } },
    ]);
    const c = ctx({ theses, ldap: { 'b-b': { etat: 'D' }, 'c-c': { etat: 'D' } }, etablissements: {}, annuaire: [
      rec(1, { uid_dyna: 'a-a', TYPE_EMPLOI: 'DOCTORANT' }),                       // LDAP account gone
      rec(2, { uid_dyna: 'b-b', TYPE_EMPLOI: 'DOCTORANT' }),                       // closing, recent thesis
      rec(3, { uid_dyna: 'c-c', TYPE_EMPLOI: 'DOCTORANT' }),                       // closing, old thesis: IdRef still to check
      rec(4, { uid_dyna: 'ext_d-d', TYPE_EMPLOI: 'DOCTORANT' }),                   // no LDAP account, no end: kept
    ] });
    expect(RULES.doctorant_these.detect(c).map((x: { key: string; type: string }) => `${x.key}:${x.type}`))
      .toEqual(['c-c:annuaire_doctorant_these_ancienne', 'ext_d-d:annuaire_doctorant_docteur']);
    expect(RULES.doctorant_these.settled((c.annuaire as unknown[])[0], c, 'annuaire_doctorant_docteur')).toContain('partie (compte LDAP a-a disparu)');
    expect(RULES.doctorant_these.settled((c.annuaire as unknown[])[1], c, 'annuaire_doctorant_docteur')).toContain('sur le départ');
  });

  it('orcid_deux_ids: two Nantes-affiliated exact-name profiles, or Annuaire ≠ IdRef record', () => {
    const a = rec(1, { uid_dyna: 'martin-p', Nom: 'Martin', Prenom: 'Pierre', LABO: 'LPPL', ORCID: '0000-0001-0000-0001', IdRef: '123' });
    const b = rec(2, { uid_dyna: 'leroy-a', Nom: 'Leroy', Prenom: 'Anne', ORCID: '0000-0001-9900-9003', IdRef: '456' });
    const c = rec(3, { uid_dyna: 'ok-x', Nom: 'Ok', Prenom: 'X', ORCID: '0000-0001-9900-9070', IdRef: '789' });
    const out = RULES.orcid_deux_ids.detect(ctx({
      annuaire: [a, b, c],
      orcid: {
        'martin-p': { mode: 'search', candidates: [cand({ orcid: '0000-0001-9900-9011' }), cand({ orcid: '0000-0001-9900-9020' }), cand({ orcid: '0000-0000-0000-0009', score: 'faible' })] },
        'ok-x': { mode: 'search', candidates: [cand({ orcid: '0000-0001-9900-9070' }), cand({ orcid: '0000-0003-0000-0004', evidence: ['site (Université de Rennes)'] })] },
      },
      idref: {
        'leroy-a': { mode: 'verify', candidates: [{ ppn: '456', orcid: 'https://orcid.org/0000-0001-9900-9038' }] },
        'ok-x': { mode: 'verify', candidates: [{ ppn: '789', orcid: '0000-0001-9900-9070' }] },
      },
    }));
    expect(out.map((x: { key: string }) => x.key)).toEqual(['martin-p', 'leroy-a']);
    expect(out[0].description).toContain('Deux profils ORCID');
    expect(out[0].lien).toBe('https://orcid.org/0000-0001-9900-9011');
    expect(out[1].description).toContain('0000-0001-9900-9003 ≠ ORCID de la notice IdRef 0000-0001-9900-9038');
  });

  it('rh_depart: LDAP departure + open Nantes 510 in the IdRef record; PhD students and closed ranges ignored', () => {
    const gone = rec(1, { uid_dyna: 'a', Nom: 'A', Prenom: 'A', IdRef: '1', TYPE_EMPLOI: 'PR' });
    const phd = rec(2, { uid_dyna: 'b', Nom: 'B', Prenom: 'B', IdRef: '2', TYPE_EMPLOI: 'DOCTORANT' });
    const closed = rec(3, { uid_dyna: 'c', Nom: 'C', Prenom: 'C', IdRef: '3' });
    const notice = (ppn: string, dates: string) => ({ mode: 'verify', candidates: [{ ppn, affiliations: [{ ppn: 'x', label: 'Nantes Université', qualifier: '2022-....', dates }] }] });
    const out = RULES.rh_depart.detect(ctx({
      annuaire: [gone, phd, closed],
      ldap: { a: { etat: 'D', dateFin: '2030-08-31' }, b: { etat: 'D', dateFin: '2030-08-31' }, c: { etat: 'D', dateFin: '2026-06-30' } },
      idref: { a: notice('1', '2022-....'), b: notice('2', '2022-....'), c: { mode: 'verify', candidates: [{ ppn: '3', affiliations: [{ label: 'Nantes Université', qualifier: '2019-2024', dates: '2019-2024' }] }] } },
    }));
    expect(out.map((x: { key: string }) => x.key)).toEqual(['a']);
    expect(out[0].description).toContain('2030-08-31');
    expect(out[0].lien).toBe('https://www.idref.fr/1');
  });

  it('openNantesAffiliations: open range or no year, Nantes in label or qualifier', () => {
    const aff = openNantesAffiliations({ affiliations: [
      { label: 'Nantes Université', qualifier: '2022-....', dates: '2024-....' },
      { label: 'Centre Hospitalier Universitaire', qualifier: 'Nantes', dates: '2026' },
      { label: 'Université de Nantes', qualifier: '1996-2021', dates: '1996-2021' },
      { label: 'Université de Rennes', qualifier: '2020-....', dates: '' },
    ] });
    expect(aff.map((a: { label: string }) => a.label)).toEqual(['Nantes Université']);
  });
});

describe('rule sources', () => {
  it('every rule declares the caches it reads (empty cache ⇒ rule skipped, no false auto-resolution)', () => {
    for (const [name, rule] of Object.entries(RULES) as [string, { sources: string[] }][]) {
      expect(rule.sources.length, name).toBeGreaterThan(0);
      for (const s of rule.sources) expect(['orcid', 'hal', 'scopus', 'idref', 'ldap', 'annuaire', 'parcours', 'etablissements', 'theses', 'appartenances']).toContain(s);
    }
  });
});

describe('annuaire_ids_partages — records with different uid sharing an exported identifier', () => {
  const UUID_NO_UID = 'a1b2c3d4-0000-4000-8000-000000000007';
  const UUID_NO_IDS = 'a1b2c3d4-0000-4000-8000-000000000010';
  const p = (id: number, uid: string, Nom: string, Prenom: string, extra: Record<string, unknown> = {}) => rec(id, { uid_dyna: uid, Nom, Prenom, LABO: 'LS2N', ...extra });
  const detect = (annuaire: unknown[]) => RULES.annuaire_ids_partages.detect(ctx({ annuaire }));

  it('nameMatch: same person, swapped names, usage name / relatives, two people', () => {
    expect(nameMatch({ Nom: 'MARTIN', Prenom: 'Pierre' }, { Nom: 'Martin', Prenom: 'Pierre' })).toBe('same');
    expect(nameMatch({ Nom: 'Leroy', Prenom: 'Anaïs' }, { Nom: 'Anais', Prenom: 'Leroy' })).toBe('same');
    expect(nameMatch({ Nom: 'DUPONT', Prenom: 'Claire' }, { Nom: 'Durand', Prenom: 'Claire' })).toBe('partial');
    expect(nameMatch({ Nom: 'BERNARD', Prenom: 'Luc' }, { Nom: 'BERNARD', Prenom: 'Louis' })).toBe('partial');
    expect(nameMatch({ Nom: 'PETIT', Prenom: 'Jean' }, { Nom: 'Moreau', Prenom: 'Paul' })).toBe('distinct');
  });

  it('one task per group, typed by the names; same-uid rows, records CRISalid would not get and invalid values ignored', () => {
    const out = detect([
      p(1, 'martin-p-1', 'MARTIN', 'Pierre', { ORCID: 'https://orcid.org/0000-0001-0000-0001', IdRef: '123456789' }),
      p(2, 'E000001A', 'Martin', 'Pierre', { ORCID: '0000-0001-0000-0001', LABO: 'zzz' }),
      p(3, 'petit-j', 'PETIT', 'Jean', { IdHAL: 'jean-petit', IdHAL_i: 100001 }),
      p(4, 'ext_moreau-p', 'Moreau', 'Paul', { IdHAL: 'Jean-Petit ' }),
      p(5, 'dup-a', 'Dup', 'Anne', { ORCID: '0000-0001-1111-1111' }),
      p(6, 'dup-a', 'Dup', 'Anne', { ORCID: '0000-0001-1111-1111', LABO: 'CEISAM' }),   // same uid: one person
      // Without uid but with a harvestable identifier: exported under its UUID once CRISALID_EXPORT_NO_UID is on,
      // so its duplicate is reported before.
      p(7, '', 'Dup', 'Anne', { person_key: UUID_NO_UID, ORCID: '0000-0001-1111-1111' }),
      p(8, 'x-1', 'X', 'Un', { ID_SCOPUS: 0, IdRef: 'n/a' }),
      p(9, 'x-2', 'X', 'Deux', { ID_SCOPUS: 0, IdRef: 'n/a' }),
      // Without uid nor harvestable identifier: never exported, its HR number shared with x-1 is not reported.
      p(10, '', 'X', 'Un', { person_key: UUID_NO_IDS, N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: '12345', OpenAlex_ids: 'A5023888391' }),
      p(11, 'x-3', 'X', 'Un', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: '12345' }),
    ]);
    expect(out.map((d: { type: string; key: string }) => `${d.type}:${d.key}`)).toEqual([
      'annuaire_doublon:E000001A+martin-p-1',
      'annuaire_identifiant_partage:ext_moreau-p+petit-j',
      `annuaire_doublon:${UUID_NO_UID}+dup-a`,
    ]);
    expect(out[0].rec.key).toBe('martin-p-1');   // lab before the parking lab
    expect(out[0].description).toContain('ORCID 0000-0001-0000-0001');
    expect(out[0].description).toContain('fusionner');
    expect(out[0].lien).toBe('https://orcid.org/0000-0001-0000-0001');
    // The IdHAL names the petit-j record: the task goes to the other record, the one to correct.
    expect(out[1].rec.key).toBe('ext_moreau-p');
    expect(out[1].description).toContain('Indice : l’IdHAL jean-petit correspond au nom de PETIT Jean (petit-j)');
  });

  it('a secondary IdHAL_i shared with another record is one researcher on two records', () => {
    const out = detect([
      p(1, 'roux-e', 'ROUX', 'Emma', { IdHAL_i: 100001, IdHAL_i_secondaires: '200003|300002' }),
      p(2, 'ext_roux-e', 'Roux', 'Emma', { IdHAL_i: '300002' }),
      p(3, 'faure-l', 'FAURE', 'Leo', { IdHAL_i_secondaires: '400004' }),
    ]);
    expect(out.map((d: { type: string; key: string }) => `${d.type}:${d.key}`)).toEqual(['annuaire_doublon:ext_roux-e+roux-e']);
    expect(out[0].description).toContain('300002');
    expect(out[0].description).not.toContain('Attention');   // a value in common: no contradiction
  });

  it('same names but two different IdRef: namesakes as often as duplicates ⇒ to check, with a warning', () => {
    const out = detect([
      p(1, 'bernard-l', 'BERNARD', 'Lucie', { IdRef: '111111111', ORCID: '0000-0001-0000-0003' }),
      p(2, 'ext_bernard-l', 'Bernard', 'Lucie', { IdRef: '222222222', ORCID: '0000-0001-0000-0003' }),
      p(3, 'blanc-a', 'BLANC', 'Alice', { ORCID: '0000-0001-0000-0004' }),
      p(4, 'ext_blanc-a', 'Blanc', 'Alice', { ORCID: '0000-0001-0000-0004' }),   // no IdRef on one side: no contradiction
    ]);
    expect(out.map((d: { type: string; key: string }) => `${d.type}:${d.key}`)).toEqual([
      'annuaire_doublon_a_verifier:bernard-l+ext_bernard-l',
      'annuaire_doublon:blanc-a+ext_blanc-a',
    ]);
    expect(out[0].description).toContain('Attention : bernard-l et ext_bernard-l ont des IdRef différents');
    expect(out[1].description).not.toContain('Attention');
  });

  it('the HR staff number links an ext_ record to the LDAP uid record; two numbers on namesakes are a warning', () => {
    const out = detect([
      p(1, 'leroux-c', 'LEROUX', 'Camille', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: 12345 }),
      p(2, 'ext_leroux-c', 'Leroux', 'Camille', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: '012345.0' }),
      p(3, 'noel-b', 'NOEL', 'Bruno', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: 222, ORCID: '0000-0001-0000-0005' }),
      p(4, 'ext_noel-b', 'Noel', 'Bruno', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: 333, ORCID: '0000-0001-0000-0005' }),
      p(5, 'vide-a', 'VIDE', 'Anne', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: 0 }),
      p(6, 'vide-b', 'VIDE', 'Anne', { N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_: 0 }),   // empty Numeric cells: no link
    ]);
    expect(out.map((d: { type: string; key: string }) => `${d.type}:${d.key}`)).toEqual([
      'annuaire_doublon:ext_leroux-c+leroux-c',
      'annuaire_doublon_a_verifier:ext_noel-b+noel-b',
    ]);
    expect(out[0].description).toContain('N° agent 12345');
    expect(out[1].description).toContain('ont des N° agent différents');
  });

  it('connected groups: A–B by ORCID and B–C by IdRef make one group, typed by its least similar pair', () => {
    const groups = sharedIdentifierGroups([
      p(1, 'roux-m', 'ROUX', 'Marc', { ORCID: '0000-0001-0000-0002', IdRef: '987654321' }),
      p(2, 'roux-m-2', 'Roux', 'Marc', { IdRef: '987654321' }),
      p(3, 'faure-a', 'FAURE', 'Alain', { ORCID: '0000-0001-0000-0002' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].uids).toEqual(['faure-a', 'roux-m', 'roux-m-2']);
    expect(groups[0].match).toBe('distinct');
    const out = detect([
      p(1, 'roux-m', 'ROUX', 'Marc', { ORCID: '0000-0001-0000-0002', IdRef: '987654321' }),
      p(2, 'roux-m-2', 'Roux', 'Marc', { IdRef: '987654321' }),
      p(3, 'faure-a', 'FAURE', 'Alain', { ORCID: '0000-0001-0000-0002' }),
    ]);
    expect(out[0].description).toContain('ORCID 0000-0001-0000-0002 (faure-a, roux-m)');
  });

  describe('uid_ldap_disponible — ext_ record whose staff number is an LDAP account', () => {
    const HR = 'N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_';
    const ldap = {
      'leroux-c': { etat: 'N', categorie: 'CNRS-INSERM', empId: '12345', birthDate: '1980-01-15' },
      'noel-b': { etat: 'N', categorie: 'TITULAIRE', empId: '222' },
      'blanc-a': { etat: 'D', categorie: 'CDD UNIVERSITE', empId: '333', birthDate: '1990-05-01' },
      'vidal-p': { etat: 'N', categorie: 'TITULAIRE', empId: '444' },
    };
    const detect = (annuaire: unknown[]) => RULES.uid_ldap_disponible.detect(ctx({ annuaire, ldap }));

    it('proposes the LDAP uid for an ext_ record or a record without uid, once per person', () => {
      const out = detect([
        rec(1, { uid_dyna: 'ext_leroux-c', Nom: 'Leroux', Prenom: 'Camille', [HR]: '012345.0', DATE_DE_NAISSANCE_JJ_MM_AAAA: 316742400 }),
        rec(2, { uid_dyna: 'ext_leroux-c', Nom: 'Leroux', Prenom: 'Camille', [HR]: 12345, LABO: 'CEISAM' }),
        rec(3, { uid_dyna: '', Nom: 'Noel', Prenom: 'Bruno', [HR]: 222 }),
        rec(4, { uid_dyna: 'ext_vidal-p', Nom: 'Vidal', Prenom: 'Paul', [HR]: 444 }),
        rec(5, { uid_dyna: 'vidal-p', Nom: 'Vidal', Prenom: 'Paul' }),   // uid already carried: merge rule instead
        rec(6, { uid_dyna: 'ext_x', Nom: 'X', Prenom: 'Y', [HR]: 999 }),   // no LDAP account
        rec(7, { uid_dyna: 'ext_z', Nom: 'Z', Prenom: 'Y', [HR]: 0 }),
      ]);
      expect(out.map((d: { key: string }) => d.key)).toEqual(['ext_leroux-c>leroux-c', 'g3>noel-b']);
      expect(out[0].description).toContain('Le n° agent 12345 de cette fiche (ext_leroux-c) est celui du compte LDAP leroux-c (état N, CNRS-INSERM)');
      expect(out[0].description).toContain('SoVisu+ connaît cette personne sous ext_leroux-c');
      expect(out[0].description).not.toContain('Attention');
      expect(out[1].description).not.toContain('SoVisu+');
    });

    it('proposes the staff uid for a record left on a student account (E…U)', () => {
      const ldap3 = {
        E900001U: { etat: 'D', categorie: 'DOCTORANT', empId: '', dateFin: '2030-08-31' },
        'durand-p-2': { etat: 'N', categorie: 'CDD UNIVERSITE', empId: '777001' },
        'roy-l': { etat: 'N', categorie: 'TITULAIRE', empId: '555' },
      };
      const out = RULES.uid_ldap_disponible.detect(ctx({ ldap: ldap3, annuaire: [
        rec(1, { uid_dyna: 'E900001U', Nom: 'Durand', Prenom: 'Pierre', [HR]: 777001 }),
        rec(2, { uid_dyna: 'E200001U', Nom: 'Martin', Prenom: 'Lou' }),          // no staff number: still a student
        rec(3, { uid_dyna: 'leroy-l', Nom: 'Leroy', Prenom: 'Lucie', [HR]: 555 }),   // staff uid: out of scope
      ] }));
      expect(out.map((d: { key: string }) => d.key)).toEqual(['E900001U>durand-p-2']);
      expect(out[0].description).toContain('Le n° agent 777001 de cette fiche (E900001U) est celui du compte LDAP durand-p-2 (état N, CDD UNIVERSITE)');
      expect(out[0].description).toContain('E900001U est un compte étudiant (état D, fin 2030-08-31)');
      expect(out[0].description).toContain('SoVisu+ connaît cette personne sous E900001U');
      expect(out[0].description).not.toContain('Attention');
    });

    it('accepts compound and usage-prefixed names', () => {
      const ldap2 = { 'gaugler-mh': { etat: 'N', empId: '1' }, 'bruneau-patitucci-m': { etat: 'N', empId: '2' }, 'elmahjoub-s-1': { etat: 'N', empId: '3' }, 'Perrigaud-k': { etat: 'N', empId: '4' } };
      const out = RULES.uid_ldap_disponible.detect(ctx({ ldap: ldap2, annuaire: [
        rec(1, { uid_dyna: 'ext_a', Nom: 'Vuillet-Gaugler', Prenom: 'M', [HR]: 1 }),
        rec(2, { uid_dyna: 'ext_b', Nom: 'Patitucci', Prenom: 'M', [HR]: 2 }),
        rec(3, { uid_dyna: 'ext_c', Nom: 'Mahjoub', Prenom: 'S', [HR]: 3 }),
        rec(4, { uid_dyna: 'ext_d', Nom: 'Perrigaud', Prenom: 'K', [HR]: 4 }),
      ] }));
      expect(out).toHaveLength(4);
      expect(out.filter((d: { description: string }) => d.description.includes('Attention'))).toEqual([]);
    });

    it('warns when the uid does not look like the name, with the birth dates as a hint', () => {
      const out = detect([rec(1, { uid_dyna: 'ext_martin-a', Nom: 'Martin', Prenom: 'Alice', [HR]: 333, DATE_DE_NAISSANCE_JJ_MM_AAAA: '1991-05-01' })]);
      expect(out[0].description).toContain('Attention : l’uid blanc-a ne ressemble pas au nom MARTIN Alice');
      expect(out[0].description).toContain('dates de naissance différentes (fiche 1991-05-01, LDAP 1990-05-01)');
    });

    it('compares a birth date known to the year or the month only with the LDAP date', () => {
      const birth = (v: string) => detect([rec(1, { uid_dyna: 'ext_martin-a', Nom: 'Martin', Prenom: 'Alice', [HR]: 333, DATE_DE_NAISSANCE_JJ_MM_AAAA: v })])[0].description;
      expect(birth('1990')).not.toContain('dates de naissance');
      expect(birth('1990-05')).not.toContain('dates de naissance');
      expect(birth('1991')).toContain('dates de naissance différentes (fiche 1991, LDAP 1990-05-01)');
      expect(birth('1990-06')).toContain('dates de naissance différentes (fiche 1990-06, LDAP 1990-05-01)');
    });
  });

  describe('hebergement_fin — hosted LDAP account of another employer closing (D3)', () => {
    const etablissements = { 1: { Employeur: 'NANTES UNIVERSITE', UAI: '0442953W' }, 2: { Employeur: 'CNRS', UAI: '0753639Y' }, 3: { Employeur: 'non renseigné' } };
    const ldap = { 'a-x': { etat: 'D', dateFin: '2026-12-31' }, 'b-x': { etat: 'D' }, 'c-x': { etat: 'N' }, 'd-x': { etat: 'D' }, 'e-x': { etat: 'D' }, 'f-x': { etat: 'D' } };
    it('flags the closing hosted accounts of another employer only', () => {
      const out = RULES.hebergement_fin.detect(ctx({ ldap, etablissements, annuaire: [
        rec(1, { uid_dyna: 'a-x', Nom: 'A', Employeur: 2 }),
        rec(2, { uid_dyna: 'b-x', Nom: 'B', Employeur: 1 }),                                 // home employer: LDAP decides
        rec(3, { uid_dyna: 'c-x', Nom: 'C', Employeur: 2 }),                                 // account active
        rec(4, { uid_dyna: 'd-x', Nom: 'D', Employeur: 2, employment_end_date: '2026-12' }), // end entered
        rec(5, { uid_dyna: 'e-x', Nom: 'E', Employeur: 3 }),                                 // employer not specified
        rec(6, { uid_dyna: 'f-x', Nom: 'F', Employeur: 2, validated_status: 'PARTI' }),      // a former validation settles nothing
      ] }));
      expect(out.map((d: { key: string }) => d.key)).toEqual(['a-x', 'f-x']);
      expect(out[0].description).toContain('Employeur CNRS ; le compte LDAP hébergé a-x est en fermeture (état D, fin 2026-12-31)');
    });
  });

  describe('appartenance_a_qualifier — several directory rows of one uid not qualified', () => {
    it('one task per unqualified uid group; qualified or « à revoir » groups and single rows left out', () => {
      const out = RULES.appartenance_a_qualifier.detect(ctx({ annuaire: [
        rec(1, { uid_dyna: 'a-a', Nom: 'Alpha', Prenom: 'Ann', LABO: 'LS2N' }), rec(2, { uid_dyna: 'a-a', LABO: 'IETR' }),          // to qualify
        rec(3, { uid_dyna: 'b-b', LABO: 'LS2N', rattachement: 'PRINCIPAL' }), rec(4, { uid_dyna: 'b-b', LABO: 'IETR', rattachement: 'SECONDAIRE' }),
        rec(5, { uid_dyna: 'c-c', LABO: 'LS2N', doublon_decision: 'A_REVOIR 2026-01-01 x' }), rec(6, { uid_dyna: 'c-c', LABO: 'LS2N' }),
        rec(7, { uid_dyna: 'd-d', LABO: 'LS2N', rattachement: 'PRINCIPAL' }), rec(8, { uid_dyna: 'd-d', LABO: 'LS2N' }),             // one row without role
        rec(9, { uid_dyna: 'e-e', LABO: 'LS2N' }), rec(10, { LABO: 'LS2N' }), rec(11, { LABO: 'LS2N' }),                              // single / no uid
      ] }));
      expect(out.map((x: { key: string }) => x.key)).toEqual(['a-a', 'd-d']);
      expect(out[0].description).toContain('2 lignes de l’Annuaire pour ALPHA Ann (a-a), non qualifiées : LS2N, IETR.');
      expect(out[0].description).toContain('choisir la ligne principale');
      expect(out[1].description).toContain('doublon probable');
      expect(out[0].lien).toBe('/?page=RESEARCHER_DETAIL&id=a-a');
    });
  });

  describe('employeur_a_renseigner — closing-only rule over the tasks of migration 002', () => {
    const etablissements = { 1: { Employeur: 'NANTES UNIVERSITE', UAI: '0442953W' }, 2: { Employeur: 'CNRS', UAI: '0753639Y' }, 3: { Employeur: 'non renseigné' } };
    const task = (id: number, chercheur: number, over: Record<string, unknown> = {}) =>
      ({ id, fields: { type: 'annuaire_employeur_a_renseigner', origine: 'migration:002-validated-presence', statut: 'a_faire', chercheur, ...over } });
    it('keeps the tasks of records carrying an LDAP uid without employer, closes the others with a reason', () => {
      const out = RULES.employeur_a_renseigner.review(ctx({ etablissements, annuaire: [
        rec(1, { uid_dyna: 'a-x' }),                                // LDAP uid, no employer: kept
        rec(2, { uid_dyna: 'b-x', Employeur: 3 }),                  // LDAP uid, « non renseigné »: kept
        rec(3, { uid_dyna: 'ext_c-x' }),                            // no LDAP uid: already external
        rec(4, { Nom: 'D' }),                                       // no uid at all
        rec(5, { uid_dyna: 'e-x', Employeur: 2 }),                  // employer entered
        rec(6, { uid_dyna: 'e-x', affiliation_end_date: '2020' }),  // gone
      ], tasks: [
        task(101, 1), task(102, 2), task(103, 3), task(104, 4), task(105, 5), task(106, 6),
        task(107, 99),                                              // record deleted
        task(108, 3, { statut: 'fait' }),                           // already closed: untouched
        task(109, 3, { origine: 'manuel' }),                        // typed by hand: untouched
      ] }));
      expect(out.map((x: { task: { id: number }; reason: string }) => [x.task.id, x.reason.split(' ')[0]])).toEqual([
        [103, 'Fiche'], [104, 'Fiche'], [105, 'Employeur'], [106, 'Druid'], [107, 'Fiche'],
      ]);
      expect(out[2].reason).toBe('Employeur renseigné (CNRS).');
      expect(out[0].reason).toContain('sans uid LDAP');
      expect(out[4].reason).toContain('supprimée');
    });
  });

  describe('career path rules', () => {
    const line = (signals: unknown[]) => ({ computedAt: '2026-09-30', signals });
    const confirmed = { type: 'depart_confirme', date: '2021-08', sources: ['orcid', 'publications'], destination: 'Université Beta' };
    const observed = { type: 'depart_observe', date: '2020', count: 4, destination: 'Université Beta' };
    it('parcours_depart: one task per record, typed by the strongest signal; ended records skipped', () => {
      const out = RULES.parcours_depart.detect(ctx({
        annuaire: [rec(1, { uid_dyna: 'martin-p' }), rec(2, { uid_dyna: 'martin-p' }), rec(3, { uid_dyna: 'leroy-a', Employeur: 2 }), rec(4, { uid_dyna: 'petit-j', employment_end_date: '2021' })],
        parcours: { 'martin-p': line([observed, confirmed]), 'leroy-a': line([observed]), 'petit-j': line([confirmed]) },
        ldap: { 'martin-p': { etat: 'N' }, 'petit-j': { etat: 'N' } },
        etablissements: { 2: { Employeur: 'CNRS', UAI: '0753639Y' } },
      }));
      expect(out.map((x: { key: string; type: string }) => [x.key, x.type])).toEqual([['martin-p', 'parcours_depart_confirme'], ['leroy-a', 'parcours_depart_observe']]);
      expect(out[0].description).toContain('Départ confirmé par ORCID + les publications : parti vers 2021-08, pour Université Beta');
      expect(out[0].description).toContain('aucune affiliée à l’établissement après 2020');
      expect(out[0].lien).toBe('/?page=RESEARCHER_DETAIL&id=martin-p');
    });
    it('parcours_depart: skipped when Druid already counts the person gone / leaving, or a publications-only signal meets an active home LDAP account', () => {
      const etablissements = { 1: { Employeur: 'NANTES UNIVERSITE', UAI: '0442953W' }, 2: { Employeur: 'CNRS', UAI: '0753639Y' } };
      const ldap = { 'a-a': { etat: 'N' }, 'b-b': { etat: 'D' }, 'd-d': { etat: 'N' }, 'e-e': { etat: 'N' }, 'f-f': { etat: 'N' } };
      const parcours = Object.fromEntries(['a-a', 'b-b', 'c-c', 'e-e', 'f-f', 'ext_g-g'].map((k) => [k, line([observed])]));
      parcours['d-d'] = line([confirmed]);
      const c = ctx({ ldap, etablissements, parcours, annuaire: [
        rec(1, { uid_dyna: 'a-a', Employeur: 1 }),                    // home, LDAP active, publications only
        rec(2, { uid_dyna: 'b-b' }),                                  // LDAP closing ⇒ leaving
        rec(3, { uid_dyna: 'c-c' }),                                  // LDAP account gone ⇒ gone
        rec(4, { uid_dyna: 'd-d', Employeur: 1 }),                    // LDAP active but confirmed departure: kept
        rec(5, { uid_dyna: 'e-e', Employeur: 2 }),                    // hosted account of another employer: kept
        rec(6, { uid_dyna: 'f-f', TYPE_EMPLOI: 'RETRAITE' }),         // retired without emeritus ⇒ gone
        rec(7, { uid_dyna: 'ext_g-g' }),                              // no LDAP account: kept
      ] });
      expect(RULES.parcours_depart.detect(c).map((x: { key: string }) => x.key)).toEqual(['d-d', 'e-e', 'ext_g-g']);
      const why = (id: number) => RULES.parcours_depart.settled((c.annuaire as { id: number }[]).find((r) => r.id === id), c);
      expect(why(1)).toContain('Compte LDAP a-a actif');
      expect(why(2)).toBe('Druid compte déjà la personne sur le départ (compte LDAP b-b en fermeture).');
      expect(why(3)).toBe('Druid compte déjà la personne partie (compte LDAP c-c disparu).');
      expect(why(6)).toBe('Druid compte déjà la personne partie (retraité sans éméritat).');
      expect(why(99)).toBe('');
    });
    it('presenceOf follows lib/presence.ts derivePresence (sources only, same module)', () => {
      const c = ctx({ ldap: { 'a-a': { etat: 'N' }, 'r-r': { etat: 'N', categorie: 'RETRAITE' }, 'm-m': { etat: 'N', categorie: 'PROFESSEUR EMERITE' } },
        etablissements: { 2: { Employeur: 'CNRS', UAI: '0753639Y' } } });
      const p = (f: Record<string, unknown>) => presenceOf(f, c).presence;
      const soon = new Date(Date.now() + 30 * 86400e3).toISOString().slice(0, 10);
      expect(p({ uid_dyna: 'a-a' })).toBe('PRESENT');
      expect(p({ uid_dyna: 'z-z' })).toBe('PARTI');                                  // uid gone from LDAP
      expect(p({ uid_dyna: 'z-z', Employeur: 2 })).toBe('PRESENT');                  // hosted account says nothing
      expect(p({ uid_dyna: 'a-a', validated: true, validation_scope: 'statut', validated_status: 'PARTI' })).toBe('PRESENT');   // a validation sets nothing
      expect(p({ uid_dyna: 'a-a', affiliation_end_date: '2020-06', employment_end_date: '2031' })).toBe('PARTI');   // membership end past (D1)
      expect(p({ uid_dyna: 'a-a', affiliation_end_date: soon })).toBe('DEPART');     // membership end announced (D13)
      expect(p({ uid_dyna: 'r-r' })).toBe('PARTI');                                  // retired without emeritus
      expect(p({ uid_dyna: 'm-m', Corps_grade: 'PREM' })).toBe('PRESENT');           // emeritus
      expect(p({ uid_dyna: 'ext_x', employment_end_date: '2020' })).toBe('PARTI');
      expect(p({ uid_dyna: 'ext_x', employment_end_date: soon })).toBe('DEPART');
      expect(presenceOf({ uid_dyna: 'z-z' }, ctx({ ldap: {} })).presence).toBe('PRESENT');   // no LDAP cache: says nothing
    });
    it('parcours_statut_incoherent: an ORCID-only signal yields to a departure another source reports', () => {
      const etablissements = { 1: { Employeur: 'NANTES UNIVERSITE', UAI: '0442953W' }, 2: { Employeur: 'CNRS', UAI: '0753639Y' } };
      const ldap = { 'a-a': { etat: 'D' }, 'b-b': { etat: 'N' }, 'e-e': { etat: 'N' }, 'f-f': { etat: 'N' } };
      const orcid = line([{ type: 'statut_incoherent', endYear: 2020, orcidOpenLocal: true }]);
      const pubs = line([{ type: 'statut_incoherent', endYear: 2020, lastLocal: 2024 }]);
      const end = { employment_end_date: '2020-12-31' };
      const c = ctx({ ldap, etablissements,
        parcours: { 'a-a': orcid, 'b-b': orcid, 'c-c': orcid, 'd-d': pubs, 'e-e': orcid, 'f-f': orcid, 'ext_g': orcid, 'h-h': orcid },
        annuaire: [
          rec(1, { uid_dyna: 'a-a', ...end }),                                                                     // LDAP closing ⇒ ORCID out of date
          rec(2, { uid_dyna: 'b-b', ...end }),                                                                     // LDAP active: kept
          rec(3, { uid_dyna: 'c-c', ...end }),                                                                     // LDAP account gone ⇒ ORCID out of date
          rec(4, { uid_dyna: 'd-d', ...end }),                                                                     // local publications: kept (account gone)
          rec(5, { uid_dyna: 'e-e', ...end, TYPE_EMPLOI: 'RETRAITE' }),                                            // retired ⇒ ORCID out of date
          rec(6, { uid_dyna: 'f-f', ...end, validated: true, validation_scope: 'statut', validated_status: 'DEPART' }),   // a validation settles nothing: kept
          rec(7, { uid_dyna: 'ext_g', ...end }),                                                                   // end dates only: kept
          rec(8, { uid_dyna: 'h-h', ...end, Employeur: 2 }),                                                       // hosted account says nothing: kept
        ] });
      expect(RULES.parcours_statut_incoherent.detect(c).map((x: { key: string }) => x.key)).toEqual(['b-b', 'd-d', 'f-f', 'ext_g', 'h-h']);
      const why = (id: number) => RULES.parcours_statut_incoherent.settled((c.annuaire as { id: number }[]).find((r) => r.id === id), c);
      expect(why(1)).toBe('Profil ORCID pas à jour : le compte LDAP a-a est en fermeture ; rien à corriger dans Druid.');
      expect(why(3)).toContain('le compte LDAP c-c est fermé');
      expect(why(5)).toBe('Profil ORCID pas à jour : la personne est retraitée sans éméritat ; rien à corriger dans Druid.');
    });
    it('parcours_identifiant_suspect: not for a person employed by another institution', () => {
      const etablissements = { 1: { Employeur: 'NANTES UNIVERSITE', UAI: '0442953W' }, 2: { Employeur: 'U RENNES 2', UAI: '0350937D' }, 3: { Employeur: 'non renseigné' } };
      const sus = line([{ type: 'identifiant_suspect', sources: ['scopus'] }]);
      const c = ctx({ etablissements, parcours: { 'a-a': sus, 'ext_b': sus, 'c-c': sus, 'd-d': sus }, annuaire: [
        rec(1, { uid_dyna: 'a-a', Employeur: 1 }), rec(2, { uid_dyna: 'ext_b', Employeur: 2 }), rec(3, { uid_dyna: 'c-c', Employeur: 3 }), rec(4, { uid_dyna: 'd-d' }),
      ] });
      expect(RULES.parcours_identifiant_suspect.detect(c).map((x: { key: string }) => x.key)).toEqual(['a-a', 'c-c', 'd-d']);
      expect(RULES.parcours_identifiant_suspect.settled((c.annuaire as unknown[])[1], c)).toContain('Employeur U RENNES 2 : ses publications et son profil Scopus citent son propre établissement');
    });
    it('a membership ends the record only when every row is ended', () => {
      const ends = endsByKey([rec(1, { uid_dyna: 'a', affiliation_end_date: '2020' }), rec(2, { uid_dyna: 'a' }), rec(3, { uid_dyna: 'b', affiliation_end_date: '2020' })]);
      expect([ends.get('a').ended, ends.get('b').ended]).toEqual([false, true]);
    });
    it('parcours_statut_incoherent only on records still ended; parcours_identifiant_suspect only on open ones', () => {
      const parcours = {
        'a-a': line([{ type: 'statut_incoherent', endYear: 2020, lastLocal: 2024 }]),
        'b-b': line([{ type: 'statut_incoherent', endYear: 2020, orcidOpenLocal: true }]),
        'c-c': line([{ type: 'identifiant_suspect', sources: ['publications', 'scopus'] }]),
      };
      const annuaire = [rec(1, { uid_dyna: 'a-a', employment_end_date: '2020-12-31' }), rec(2, { uid_dyna: 'b-b' }), rec(3, { uid_dyna: 'c-c' })];
      const inc = RULES.parcours_statut_incoherent.detect(ctx({ annuaire, parcours }));
      expect(inc.map((x: { key: string }) => x.key)).toEqual(['a-a']);
      expect(inc[0].description).toContain('encore affiliées à l’établissement en 2024');
      const sus = RULES.parcours_identifiant_suspect.detect(ctx({ annuaire, parcours }));
      expect(sus.map((x: { key: string }) => x.key)).toEqual(['c-c']);
      expect(sus[0].description).toContain('les publications et le profil Scopus');
    });
  });
});

describe('« Mon suivi » rules', () => {
  const day = (monthsAgo: number) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - monthsAgo); return d.toISOString().slice(0, 10); };
  const withFollowUp = (c: ReturnType<typeof ctx>) => ({ ...c, ...followUpContext(c) });

  it('arrivee_a_completer: recent membership missing its type, arrival month or team, unless answered « unknown »', () => {
    const recent = day(3);
    const load = day(11);   // first load of the directory: dates no arrival
    const c = withFollowUp(ctx({
      ldap: { 'a-a': { etat: 'N' }, 'b-b': { etat: 'N' }, 'c-c': { etat: 'N' }, 'd-d': { etat: 'N' }, 'e-e': { etat: 'N' }, 'f-f': { etat: 'N' } },
      annuaire: [
        rec(1, { uid_dyna: 'a-a', LABO: 'LS2N', team: '', affiliation_start_date: recent.slice(0, 4) }),   // year only, no type, no team
        rec(2, { uid_dyna: 'b-b', LABO: 'LS2N', team: 'T1', membership_type: 'stat_mmb', affiliation_start_date: recent }),   // complete
        rec(3, { uid_dyna: 'c-c', LABO: 'LS2N', team: '', affiliation_start_date: '' }),   // row created recently, no start
        rec(4, { uid_dyna: 'd-d', LABO: 'LS2N', team: '', affiliation_start_date: '2015' }),   // old arrival
        rec(5, { uid_dyna: 'e-e', LABO: 'IETR', team: '', affiliation_start_date: recent }),   // no team needed in IETR
        rec(6, { uid_dyna: 'f-f', LABO: 'LS2N', team: '', affiliation_start_date: '' }),   // row of the first load
      ],
      appartenances: {
        1: { created_on: load, unknown: '' }, 2: { created_on: recent, unknown: '' }, 3: { created_on: recent, unknown: 'membership_type|team' },
        4: { created_on: load, unknown: '' }, 5: { created_on: recent, unknown: '' }, 6: { created_on: load, unknown: '' },
      },
    }));
    const out = RULES.arrivee_a_completer.detect(c);
    expect(out.map((x: { key: string }) => x.key)).toEqual(['m1', 'm3', 'm5']);
    expect(out[0].description).toContain('à compléter : type d’appartenance, date d’arrivée (au mois près), équipe.');
    expect(out[1].description).toContain('à compléter : date d’arrivée (au mois près).');
    expect(out[1].description).toContain('fiche créée le');
    expect(out[2].description).toContain('à compléter : type d’appartenance.');
    expect(RULES.arrivee_a_completer.settled(c.annuaire[1], c)).toContain('complétée');
    expect(RULES.arrivee_a_completer.settled(c.annuaire[3], c)).toContain('plus d’un an');
  });

  it('depart_a_dater: counted gone or leaving from a source without a date, and no end at all', () => {
    const present = rec(3, { uid_dyna: 'c-c', LABO: 'LS2N' });
    // Retirement still to come, dated by the end of the LDAP account only: soon (a task), or far off (present).
    const inMonths = (n: number) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
    const soon = inMonths(1);
    const c = ctx({
      ldap: { 'b-b': { etat: 'D', dateFin: '2027-01-31' }, 'c-c': { etat: 'N' }, 'e-e': { etat: 'N' },
        'g-g': { etat: 'N', categorie: 'RETRAITE', accountEnd: soon }, 'h-h': { etat: 'N', categorie: 'RETRAITE', accountEnd: inMonths(9) } },
      annuaire: [
        rec(1, { uid_dyna: 'a-a', LABO: 'LS2N' }),   // account gone
        rec(2, { uid_dyna: 'b-b', LABO: 'LS2N' }),   // closing
        present,
        rec(4, { uid_dyna: 'd-d', LABO: 'LS2N', affiliation_end_date: '2024-06' }),   // gone with a date
        rec(5, { uid_dyna: 'e-e', LABO: 'LS2N', TYPE_EMPLOI: 'RETRAITE' }),   // retired
        rec(6, { uid_dyna: 'f-f', LABO: 'zzz' }),   // parked
        rec(7, { uid_dyna: 'g-g', LABO: 'LS2N' }),   // retiring within three months
        rec(8, { uid_dyna: 'h-h', LABO: 'LS2N' }),   // retiring in nine months: present
      ],
    });
    const out = RULES.depart_a_dater.detect(c);
    expect(out.map((x: { key: string }) => x.key)).toEqual(['a-a', 'b-b', 'e-e', 'g-g']);
    expect(out[3].description).toContain(`sur le départ (départ en retraite dans moins de 3 mois (fin du compte LDAP : ${soon}))`);
    expect(out[0].description).toContain('partie (compte LDAP a-a disparu)');
    expect(out[1].description).toContain('sur le départ (compte LDAP b-b en fermeture (fin annoncée par le LDAP : 2027-01-31))');
    expect(out[2].description).toContain('retraité sans éméritat');
    expect(RULES.depart_a_dater.settled(rec(1, { uid_dyna: 'a-a', LABO: 'LS2N', affiliation_end_date: '2025' }), c)).toBe('Date de fin saisie.');
    expect(RULES.depart_a_dater.settled(present, c)).toContain('présente');
  });
});
