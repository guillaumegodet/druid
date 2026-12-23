import { describe, expect, it } from 'vitest';
import { buildResearcherDetailAgent } from '../../components/researchers/researcherDetailAgent';
import { dismissChange, undoChange } from '../pageAgent';
import { researcherForm as form } from './fixtures/pageAgents';

describe('researcher record agent', () => {
  it('prefills identifiers read from ids or URLs, says what it replaced, and undoes it', async () => {
    const f = form();
    const record = await f.run('fill_identifiers', { orcid: 'https://orcid.org/0000-0002-1825-0097', idref: '87654321X' });
    expect(record.status).toBe('done');
    expect(record.kind).toBe('prefill');
    expect(f.state.researcher.identifiers).toEqual({ orcid: '0000-0002-1825-0097', idref: '87654321X' });
    expect(record.output).toEqual({ prefilled: { orcid: '0000-0002-1825-0097', idref: '87654321X' }, replaced: { idref: '12345678X' }, saved: false });
    undoChange();
    expect(f.state.researcher.identifiers).toEqual({ idref: '12345678X' });
  });

  it('fills nothing when one identifier is invalid (ORCID check digit)', async () => {
    const f = form();
    const record = await f.run('fill_identifiers', { orcid: '0000-0002-1825-0098', scopus: '57193456789' });
    expect(record.status).toBe('error');
    expect(record.error).toMatch(/ORCID « 0000-0002-1825-0098 »/);
    expect(f.state.researcher.identifiers).toEqual({ idref: '12345678X' });
  });

  it('prefills the employment with an imprecise date, never a field from LDAP', async () => {
    const f = form();
    expect((await f.run('set_employment', { employer: 'cnrs', end: '2025-08' })).status).toBe('done');
    expect(f.state.researcher.employment).toMatchObject({ employer: 'CNRS', endDate: '2025-08', grade: 'MCF' });
    expect((await f.run('set_employment', { end: '2014' })).error).toMatch(/before the start/);
    expect((await f.run('set_employment', { employer: 'Inria' })).error).toMatch(/no employer matches « Inria »/);
    expect((await f.run('set_employment', { grade: 'PR' })).error).toMatch(/grade: comes from LDAP/);
    dismissChange();
  });

  it('prefills the primary membership or the one of a lab, with the teams of that lab', async () => {
    const f = form();
    expect((await f.run('set_membership', { end: '2025-08-31', teams: ['tasc', 'duke'] })).status).toBe('done');
    expect(f.state.affiliations[0]).toMatchObject({ structureName: 'LS2N', team: 'TASC|DUKe', endDate: '2025-08-31' });
    expect((await f.run('set_membership', { lab: 'imn', type: 'associate' })).status).toBe('done');
    expect(f.state.affiliations[1]).toMatchObject({ structureName: 'IMN', membershipType: 'assoc_mmb' });
    undoChange();
    expect(f.state.affiliations[1].membershipType).toBeUndefined();
    expect((await f.run('set_membership', { teams: ['PMN'] })).error).toMatch(/no team of LS2N matches « PMN »/);
    expect((await f.run('set_membership', { lab: 'LMJL', end: '2025' })).error).toMatch(/no membership lab matches/);
    dismissChange();
  });

  it('summarises the record without contact details, date of birth or FTE', () => {
    const context = buildResearcherDetailAgent(form().deps()).getContext();
    const text = JSON.stringify(context);
    expect(text).not.toMatch(/example\.org|1980-01-02|0\.8/);
    expect(context).toMatchObject({
      name: 'MARTIN Jeanne',
      memberships: [{ lab: 'LS2N', teams: ['DUKe'], type: 'statutory', start: '2015', end: null, primary: true }, { lab: 'IMN' }],
      employment: { employer: 'Nantes Université', grade: 'MCF', start: '2015-09', end: null, from_ldap: ['grade'] },
      identifiers: { idref: '12345678X', orcid: null },
    });
  });

  it('prefills the civil status, never sending a personal value back, and keeps a date of birth from LDAP', async () => {
    const f = form();
    const record = await f.run('fill_civil_status', { title: 'Mme', first_name: 'Jeanne-Marie', birth_date: '1981-03', nationality: 'française' });
    expect(record.status).toBe('done');
    expect(f.state.researcher).toMatchObject({ civility: 'F', firstName: 'Jeanne-Marie', birthDate: '1981-03', nationality: 'française' });
    const sent = JSON.stringify(record.output);
    expect(sent).not.toMatch(/1981|1980|française/);
    expect(record.output).toMatchObject({ prefilled: { birthDate: '(filled, value not shown)' }, replaced: { birthDate: '(filled, value not shown)' } });
    dismissChange();
    const ldap = form({ ldapFields: ['birthDate'] });
    expect((await ldap.run('fill_civil_status', { birth_date: '1981' })).error).toMatch(/birth_date: comes from LDAP/);
    expect((await ldap.run('fill_civil_status', { title: 'Dr' })).error).toMatch(/not F or M/);
  });

  it('reads a grade from its label and an FTE from a percentage, hidden from the model', async () => {
    const f = form({ employment: { employer: 'CNRS', startDate: '2015' } as never });
    const record = await f.run('set_employment', { grade: 'Maître de conférences', fte: 80, contract_type: 'TITULAIRE' });
    expect(record.status).toBe('done');
    expect(f.state.researcher.employment).toMatchObject({ grade: 'MCF', fte: 0.8, contractType: 'TITULAIRE' });
    expect(JSON.stringify(record.output)).not.toMatch(/0\.8/);
    expect((await f.run('set_employment', { fte: 1.5 })).error).toMatch(/« 1.5 » is not between 0 and 1/);
    dismissChange();
  });

  it('prefills the HDR, adds, removes and promotes memberships', async () => {
    const f = form();
    expect((await f.run('set_employment', { hdr: true, hdr_year: '2019', no_research_duty: true })).status).toBe('done');
    expect(f.state.researcher.employment.noResearchDuty).toBe(true);
    expect(f.state.researcher.nuFields).toMatchObject({ hdr: true, hdrYear: '2019' });
    expect((await f.run('add_membership', { lab: 'ls2n' })).error).toMatch(/already has a current membership in LS2N/);
    expect((await f.run('add_membership', { lab: 'lmjl', type: 'associate', start: '2024', primary: true })).status).toBe('done');
    expect(f.state.affiliations).toHaveLength(3);
    expect(f.state.affiliations[2]).toMatchObject({ structureName: 'LMJL', membershipType: 'assoc_mmb', startDate: '2024', isPrimary: true });
    expect(f.state.affiliations.filter((a) => a.isPrimary)).toHaveLength(1);
    undoChange();
    expect(f.state.affiliations).toHaveLength(2);
    expect((await f.run('set_membership', { lab: 'IMN', primary: true })).status).toBe('done');
    expect(f.state.affiliations.map((a) => a.isPrimary)).toEqual([false, true]);
    expect((await f.run('remove_membership', { lab: 'IMN' })).status).toBe('done');
    expect(f.state.affiliations.map((a) => a.structureName)).toEqual(['LS2N']);
    dismissChange();
  });

  it('asks which membership when a lab has several', async () => {
    const f = form();
    f.state.affiliations = [...f.state.affiliations, { structureName: 'LS2N', team: '', startDate: '2008', endDate: '2012', isPrimary: false }];
    expect((await f.run('remove_membership', { lab: 'LS2N' })).error).toMatch(/several memberships in LS2N: give `start` \(2015, 2008\)/);
    expect((await f.run('set_membership', { lab: 'LS2N', end: '2013' })).error).toMatch(/give `membership_start`/);
    expect((await f.run('set_membership', { lab: 'LS2N', membership_start: '2008', end: '2013' })).status).toBe('done');
    expect(f.state.affiliations[2].endDate).toBe('2013');
    dismissChange();
  });

  it('prefills the photo and the links, http(s) only', async () => {
    const f = form();
    expect((await f.run('set_photo', { url: 'https://example.org/jm.jpg' })).status).toBe('done');
    expect(f.state.researcher.photoUrl).toBe('https://example.org/jm.jpg');
    expect((await f.run('set_photo', { url: 'jm.jpg' })).error).toMatch(/not an http\(s\) address/);
    expect((await f.run('fill_links', { mastodon: 'https://mastodon.social/@jm', google_scholar: 'https://scholar.google.com/citations?user=x' })).status).toBe('done');
    expect(f.state.researcher.socials).toEqual({ mastodon: 'https://mastodon.social/@jm' });
    expect(f.state.researcher.profiles).toEqual({ googleScholar: 'https://scholar.google.com/citations?user=x' });
    dismissChange();
  });

  it('saves after approval, showing each changed field before and after on the card only', async () => {
    const f = form();
    expect((await f.run('save_record', {}, true)).error).toMatch(/nothing to save/);
    await f.run('fill_identifiers', { orcid: '0000-0002-1825-0097' });
    await f.run('fill_civil_status', { birth_date: '1981' });
    dismissChange();
    const denied = await f.run('save_record', {});
    expect(denied.status).toBe('denied');
    expect(denied.preview?.changes).toEqual(expect.arrayContaining([
      { field: 'ORCID', before: '—', after: '0000-0002-1825-0097' },
      { field: 'Date of birth', before: '1980-01-02', after: '1981' },
    ]));
    expect(f.state.saved).toBe(0);
    const saved = await f.run('save_record', {}, true);
    expect(saved.status).toBe('done');
    expect(saved.output).toEqual({ saved: true, fields: ['Date of birth', 'ORCID'] });
    expect(f.state.saved).toBe(1);
    const failing = form({}, { saves: false });
    await failing.run('set_photo', { url: 'https://example.org/x.jpg' });
    dismissChange();
    expect((await failing.run('save_record', {}, true)).error).toMatch(/the save failed/);
  });

  it('exports the PDF and only prepares the deletion', async () => {
    const f = form();
    expect((await f.run('export_record_pdf', {})).status).toBe('done');
    expect(f.state.exported).toBe(1);
    const prepared = await f.run('prepare_delete_record', { note: 'duplicate of martin-j2' });
    expect(prepared.kind).toBe('prepare');
    expect(f.state.deleteNote).toBe('duplicate of martin-j2');
    const names = buildResearcherDetailAgent(form({}, { canDelete: false }).deps()).actions.map((a) => a.name);
    expect(names).not.toContain('prepare_delete_record');
  });

  it('lists the unsaved fields by name, never their personal values', async () => {
    const f = form();
    await f.run('fill_civil_status', { nationality: 'française' });
    dismissChange();
    const context = buildResearcherDetailAgent(f.deps()).getContext();
    expect(context.unsaved_fields).toEqual(['Nationality']);
    expect(JSON.stringify(context)).not.toMatch(/française/);
  });

  it('confirms a saved membership or declares a departure, written at once after approval', async () => {
    const f = form();
    expect((await f.run('confirm_membership', {}, true)).error).toMatch(/several current memberships \(LS2N, IMN\): name the lab/);
    const denied = await f.run('confirm_membership', { lab: 'imn', source: 'enquête 2026' });
    expect(denied.status).toBe('denied');
    expect(denied.preview?.changes?.[0]).toMatchObject({ field: 'IMN: confirmation', before: '—' });
    const confirmed = await f.run('confirm_membership', { lab: 'imn', source: 'enquête 2026' }, true);
    expect(confirmed.output).toMatchObject({ lab: 'IMN' });
    expect(f.state.written[0]).toMatchObject({ recordId: 42, confirmation: { source: 'enquête 2026', by: 'gestionnaire' } });
    expect((await f.run('confirm_membership', { lab: 'LS2N', departure_date: '2014' }, true)).error).toMatch(/before the start/);
    expect((await f.run('confirm_membership', { lab: 'LS2N', departure_date: '2025-08' }, true)).output).toEqual({ lab: 'LS2N', end_date: '2025-08' });
    expect(f.state.written[1]).toEqual({ recordId: 41, endDate: '2025-08' });
  });

  it('goes back to the sources of a field corrected by hand only, without sending a personal value', async () => {
    const manual = { source: 'manual', refinedBy: null, conflicts: 0 };
    const none = buildResearcherDetailAgent(form().deps()).actions.map((a) => a.name);
    expect(none).not.toContain('back_to_sources');
    const f = form({ fieldProvenance: { grade: manual, birthDate: manual } });
    const action = buildResearcherDetailAgent(f.deps()).actions.find((a) => a.name === 'back_to_sources')!;
    expect(action.params.safeParse({ field: 'employer' }).success).toBe(false);
    expect((await f.run('back_to_sources', { field: 'grade' }, true)).output).toEqual({ field: 'grade', back_to_sources: true, value: 'PR' });
    expect(f.state.researcher.employment.grade).toBe('PR');
    expect(f.state.researcher.fieldProvenance?.grade?.source).toBe('ldap');
    const birth = await f.run('back_to_sources', { field: 'birth_date' }, true);
    expect(JSON.stringify(birth.output)).not.toMatch(/1979/);
    expect(f.state.dropped).toEqual(['corps_grade', 'birth_date']);
  });

  it('confirms a research duty to verify, and opens the task form', async () => {
    expect(buildResearcherDetailAgent(form().deps()).actions.map((a) => a.name)).not.toContain('confirm_research_duty');
    const f = form({}, { dutyToVerify: true });
    expect((await f.run('confirm_research_duty', {}, true)).status).toBe('done');
    expect(f.state.dutyConfirmed).toBe(1);
    const report = await f.run('report_correction', {});
    expect(report.status).toBe('done');
    expect(f.state.reported).toBe(1);
  });
});
