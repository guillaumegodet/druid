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
    const ldap = buildResearcherDetailAgent(f.deps()).actions.find((a) => a.name === 'set_employment')!;
    expect(ldap.params.safeParse({ grade: 'PR' }).data).toEqual({});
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
});
