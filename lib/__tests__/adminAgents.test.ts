import { describe, expect, it } from 'vitest';
import { buildAdminAgent, buildInstitutionsSection, buildSourceOrderSection } from '../../components/admin/adminAgent';
import { buildCallEditorSection, buildManualCallsSection, buildProgrammesSection } from '../../components/admin/callsAdminAgent';
import { buildApiKeysSection, buildDataLifecycleSection, buildEstablishmentSection } from '../../components/admin/establishmentAgent';
import { buildMediaSourcesSection } from '../../components/dashboard/mediaSourcesAgent';
import { buildEtlConsoleSection, buildStaffSection } from '../../components/etl/etlConsoleAgent';
import { buildLabFollowersSection, buildRightsSection } from '../../components/rights/rightsAgent';
import { runToolCall, type PageAction, type PageSection } from '../pageAgent';
import {
  adminDeps, apiKeysDeps, callEditorDeps, dataLifecycleDeps, establishmentDeps, etlDeps, institutionsDeps, labFollowersDeps, manualCallsDeps, mediaDeps,
  programmesDeps, rightsDeps, sourceOrderDeps, staffDeps,
} from './fixtures/adminScreens';

const call = (actions: PageAction[], name: string, args: unknown = {}, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => approve });
const kindsOf = (sections: { actions: PageAction[] }[]) => Object.fromEntries(sections.flatMap((s) => s.actions).map((a) => [a.name, a.kind]));
const previewOf = (actions: PageAction[], name: string, args: unknown = {}) => actions.find((a) => a.name === name)!.preview!(args as never);

const everySection = (): PageSection[] => [
  buildInstitutionsSection(institutionsDeps().deps()), buildSourceOrderSection(sourceOrderDeps().deps()), buildEtlConsoleSection(etlDeps().deps()),
  buildStaffSection(staffDeps()), buildRightsSection(rightsDeps()), buildLabFollowersSection(labFollowersDeps().deps()),
  buildMediaSourcesSection(mediaDeps().deps()), buildProgrammesSection(programmesDeps().deps), buildManualCallsSection(manualCallsDeps().deps()),
  buildCallEditorSection(callEditorDeps().deps()), buildEstablishmentSection(establishmentDeps().deps), buildApiKeysSection(apiKeysDeps().deps),
  buildDataLifecycleSection(dataLifecycleDeps().deps),
];

describe('administration, all tabs', () => {
  it('only prepares what removes something or orders the sources', () => {
    const kinds = kindsOf(everySection());
    for (const [name, kind] of Object.entries(kinds)) {
      if (/delete|remove|deletion/.test(name)) expect(kind, name).toBe('prepare');
    }
    expect(kinds.prepare_source_order).toBe('prefill');
    expect(kinds.prepare_source_profile).toBe('prefill');
  });

  it('gives the model no login, e-mail, FTE nor contact', () => {
    const contexts = JSON.stringify(everySection().map((s) => s.getContext?.()));
    for (const secret of ['example.org"', 'martin-j', 'ext-42', 'admin-x', '180.5', 'contact@']) expect(contexts).not.toContain(secret);
  });
});

describe('administration screen', () => {
  it('waits for the tab, and asks before the export to SoVisu+', async () => {
    const admin = adminDeps();
    const { actions } = buildAdminAgent(admin.deps());
    expect((await call(actions, 'set_admin_tab', { tab: 'media' })).output).toEqual({ tab: 'media' });
    expect(admin.state.tab).toBe('media');
    expect((await call(actions, 'sync_sovisu', {}, false)).status).toBe('denied');
    expect((await call(actions, 'sync_sovisu')).output).toEqual({ structures: 210, people: 4100, skipped: 1700 });
    expect(admin.calls).toEqual([['ready', 'media'], ['sovisu']]);
    expect(buildAdminAgent(adminDeps('media', { sovisu: undefined }).deps()).actions.map((a) => a.name)).toEqual(['set_admin_tab']);
  });
});

describe('institutions', () => {
  it('fills a new one through the checks of the form, then saves it', async () => {
    const page = institutionsDeps();
    const actions = () => buildInstitutionsSection(page.deps()).actions;
    expect((await call(actions(), 'save_institution')).error).toMatch(/required/);
    expect((await call(actions(), 'fill_institution', { name: 'U ANGERS', uai: '12' })).error).toMatch(/UAI/);
    expect(page.state.draft.name).toBe('');
    await call(actions(), 'fill_institution', { name: 'U ANGERS', ror: 'https://ror.org/04yrqp957' });
    expect(previewOf(actions(), 'save_institution')).toMatchObject({ changes: [{ before: '—', after: 'U ANGERS' }, { after: '04yrqp957' }] });
    await call(actions(), 'save_institution');
    expect(page.calls).toEqual([['save', null, { name: 'U ANGERS', label: '', uai: '', ror: '04yrqp957', idref: '' }]]);
  });

  it('edits an existing one, keeping its other values, and refuses a duplicate name', async () => {
    const page = institutionsDeps();
    const actions = () => buildInstitutionsSection(page.deps()).actions;
    await call(actions(), 'fill_institution', { edit: 'nantes u', idref: '026403587' });
    expect(page.state).toMatchObject({ editing: 1, draft: { name: 'NANTES U', uai: '0442953W', idref: '026403587' } });
    expect((await previewOf(actions(), 'save_institution')).changes).toHaveLength(1);
    await call(actions(), 'fill_institution', { name: 'C.N.R.S' });
    page.state.draft.name = 'cnrs';
    expect((await call(actions(), 'save_institution')).error).toMatch(/already exists/);
  });
});

describe('institution named without `edit`', () => {
  it('edits the existing one instead of starting a duplicate', async () => {
    const page = institutionsDeps();
    const actions = () => buildInstitutionsSection(page.deps()).actions;
    expect((await call(actions(), 'fill_institution', { name: 'cnrs', uai: '0753639Y' })).output).toMatchObject({ form: 'editing CNRS' });
    expect(page.state).toMatchObject({ editing: 2, draft: { name: 'CNRS', uai: '0753639Y', ror: '02feahw73' } });
    await call(actions(), 'fill_institution', { name: 'NANTES U', uai: '0442953W' });
    expect(page.state).toMatchObject({ editing: 1, draft: { name: 'NANTES U' } });
  });
});

describe('order of the sources', () => {
  it('shows the order and its effect without the examples, and keeps the sources left out', async () => {
    const page = sourceOrderDeps();
    const { actions } = buildSourceOrderSection(page.deps());
    const record = await call(actions, 'prepare_source_order', { field: 'grade', order: ['Export RH'] });
    expect(record.output).toEqual({ field: 'Grade', order: ['Export RH', 'LDAP'], records: 3000, would_change: 12, saved: false });
    expect(page.calls).toEqual([['prepare', 'grade', ['hr', 'ldap']]]);
    expect((await call(actions, 'prepare_source_order', { field: 'date de naissance', order: ['Export RH', 'LDAP'] })).error).toMatch(/already the saved order/);
    expect((await call(actions, 'prepare_source_order', { field: 'grade', order: ['Scopus'] })).error).toMatch(/source/);
  });
});

describe('ETL console', () => {
  it('chooses a structure unless changes would be lost', async () => {
    const page = etlDeps();
    const actions = () => buildEtlConsoleSection(page.deps()).actions;
    await call(actions(), 'select_etl_structure', { structure: 'imn' });
    expect(page.calls).toEqual([['select', 'imn']]);
    page.state.dirty = true;
    expect((await call(actions(), 'select_etl_structure', { structure: 'LEMNA' })).error).toMatch(/unsaved changes/);
  });

  it('fills the configuration all or nothing, then saves the changed fields', async () => {
    const page = etlDeps();
    const actions = () => buildEtlConsoleSection(page.deps()).actions;
    expect((await call(actions(), 'save_etl_config')).error).toMatch(/nothing to save/);
    expect((await call(actions(), 'fill_etl_config', { year_from: 2018, openalex_ids: ['LS2N'] })).error).toMatch(/openalex_ids/);
    expect(page.state.form.year_from).toBe(2020);
    const record = await call(actions(), 'fill_etl_config', { year_from: 2018, openalex_ids: ['https://openalex.org/i1', 'I2'], hidden_tabs: ['brevets'], research_fte: 175 });
    expect(JSON.stringify(record.output)).not.toContain('175');
    expect(page.state.form).toMatchObject({ year_from: 2018, openalex_id: 'I1|I2', druid_tabs_hidden: ['patents'], etpr: 175 });
    expect((await previewOf(actions(), 'save_etl_config')).changes).toHaveLength(4);
    await call(actions(), 'save_etl_config');
    expect(page.calls).toEqual([['save', 'LS2N']]);
  });

  it('starts one generation at a time, after approval', async () => {
    const busy = buildEtlConsoleSection(etlDeps({ otherJob: 'imn' }).deps());
    expect((await call(busy.actions, 'generate_structure')).error).toMatch(/one at a time/);
    const page = etlDeps();
    const { actions } = buildEtlConsoleSection(page.deps());
    expect((await call(actions, 'generate_structure', { redownload_bso: true })).error).toMatch(/BSO/);
    expect((await call(actions, 'generate_structure', {}, false)).status).toBe('denied');
    await call(actions, 'generate_structure');
    expect(page.calls).toEqual([['generate', 'LS2N', false]]);
  });

  it('synchronises the staff list, returning only counts', async () => {
    expect((await call(buildStaffSection(staffDeps()).actions, 'sync_etl_staff')).output).toEqual({ members: 315, rows_read: 340 });
    expect((await call(buildStaffSection(staffDeps({ lab: '' })).actions, 'sync_etl_staff')).error).toMatch(/acronym/);
  });
});

describe('correspondents of the labs', () => {
  it('names a person found in the directory, the login shown on the card only', async () => {
    const page = labFollowersDeps();
    const { actions } = buildLabFollowersSection(page.deps());
    const args = { person: 'Ana Durand', lab: 'cren', role: 'management' };
    expect((await previewOf(actions, 'add_lab_follower', args)).items).toEqual(['Ana Durand (CREN) — durand-a']);
    expect(JSON.stringify((await call(actions, 'add_lab_follower', args)).output)).not.toContain('durand-a');
    expect(page.calls).toEqual([['add', { username: 'durand-a', structureId: 3, role: 'management' }]]);
    expect((await call(actions, 'add_lab_follower', { ...args, person: 'Bernard' })).error).toMatch(/several people/);
    expect((await call(actions, 'add_lab_follower', { ...args, person: 'Paul Dupont' })).error).toMatch(/no directory login/);
    expect((await call(actions, 'add_lab_follower', { person: 'leroy-l', lab: 'IMN', role: 'management' })).error).toMatch(/already/);
  });

  it('lists without logins and opens the confirmation of a withdrawal', async () => {
    const page = labFollowersDeps();
    const { actions } = buildLabFollowersSection(page.deps());
    const listed = await call(actions, 'list_lab_followers', { lab: 'IMN' });
    expect(listed.output).toMatchObject({ total: 2 });
    expect(JSON.stringify(listed.output)).not.toMatch(/leroy-l|ext-42/);
    expect((await call(actions, 'prepare_remove_lab_follower', { person: 'Jeanne Martin', lab: 'LS2N' })).error).toMatch(/with the role/);
    await call(actions, 'prepare_remove_lab_follower', { person: 'Jeanne Martin', lab: 'LS2N', role: 'identifiers' });
    expect(page.calls).toEqual([['confirmRemove', 'martin-j', 'LS2N', 'identifiers']]);
  });
});

describe('media sources', () => {
  it('fills then adds a feed; a built-in source cannot be deleted', async () => {
    const page = mediaDeps();
    const actions = () => buildMediaSourcesSection(page.deps()).actions;
    expect((await call(actions(), 'add_media_feed')).error).toMatch(/required/);
    expect((await call(actions(), 'fill_media_feed', { name: 'Blog', url: 'blog.fr' })).error).toMatch(/url/);
    await call(actions(), 'fill_media_feed', { name: 'Blog de l\'IMN', url: 'https://blog.example/feed', media_type: 'blog', lab: 'imn' });
    await call(actions(), 'add_media_feed');
    expect(page.calls).toEqual([['addFeed', expect.objectContaining({ structure: 'IMN', media_type: 'blog' })]]);
    expect((await call(actions(), 'prepare_delete_media_source', { source: 'Ouest-France' })).error).toMatch(/built in/);
    await call(actions(), 'prepare_delete_media_source', { source: 'caphi' });
    expect(page.calls.at(-1)).toEqual(['confirmDelete', 's2']);
  });

  it('publishes a mention once it names a lab or the institution', async () => {
    const page = mediaDeps();
    const actions = () => buildMediaSourcesSection(page.deps()).actions;
    await call(actions(), 'fill_media_mention', { url: 'https://journal.example/a', title: 'Un article', published_on: '2026-12-01' });
    expect((await call(actions(), 'publish_media_mention')).error).toMatch(/lab/);
    await call(actions(), 'fill_media_mention', { labs: ['ls2n', 'IMN'] });
    await call(actions(), 'publish_media_mention');
    expect(page.calls).toEqual([['publish', expect.objectContaining({ title: 'Un article', structures: 'LS2N, IMN' })]]);
  });
});

describe('calls for proposals', () => {
  it('activates a programme found by name', async () => {
    const page = programmesDeps();
    const { actions } = buildProgrammesSection(page.deps);
    expect((await call(actions, 'set_programme_active', { programme: 'Starting Grants', active: true })).error).toMatch(/already active/);
    await call(actions, 'set_programme_active', { programme: 'jcjc', active: true });
    expect(page.calls).toEqual([['active', 'anr-jcjc', true]]);
  });

  it('reviews a call; a matched call is not deleted', async () => {
    const page = manualCallsDeps();
    const { actions, getContext } = buildManualCallsSection(page.deps());
    expect(getContext!()).toMatchObject({ other_calls: [{ title: 'Trajectoire nationale 2027' }, { title: 'Bourses de mobilité', status: 'rejected' }] });
    await call(actions, 'review_manual_call', { call: 'étoiles montantes', decision: 'validated' });
    expect((await call(actions, 'prepare_delete_manual_call', { call: 'm-2' })).error).toMatch(/only rejected/);
    await call(actions, 'prepare_delete_manual_call', { call: 'Bourses de mobilité' });
    expect(page.calls).toEqual([['review', 'm-1', 'validated'], ['confirmDelete', 'm-3']]);
    expect(page.state.filter).toBe('rejected');
  });

  it('links a known funder and programme, creates the others', async () => {
    const page = callEditorDeps();
    const actions = () => buildCallEditorSection(page.deps()).actions;
    await call(actions(), 'fill_call', { funder: 'region pays de la loire', programme: 'etoiles montantes', title: 'Appel 2027', deadlines: ['2027-03-15'] });
    expect(page.state.form).toMatchObject({ funderId: 'region-pdl', programmeId: 'etoiles', title: 'Appel 2027', deadlines: ['2027-03-15'] });
    await call(actions(), 'fill_call', { funder: 'Fondation Y' });
    expect(page.state.form).toMatchObject({ funderId: '', funderName: 'Fondation Y', programmeId: '' });
    expect((await call(actions(), 'save_call')).error).toMatch(/programme/);
    expect((await call(actions(), 'fill_call', { opening: '15 mars' })).error).toMatch(/opening/);
    await call(actions(), 'fill_call', { programme: 'Jeunes équipes' });
    await call(actions(), 'save_call');
    expect(page.calls).toEqual([['save', expect.objectContaining({ programmeName: 'Jeunes équipes' }), false]]);
  });

  it('reads a page only after approval', async () => {
    const page = callEditorDeps();
    const { actions } = buildCallEditorSection(page.deps());
    expect((await call(actions, 'read_call_page', { url: 'https://region.example/appel' }, false)).status).toBe('denied');
    expect(page.calls).toEqual([]);
    expect((await call(actions, 'read_call_page', { url: 'https://region.example/appel' })).output).toMatchObject({ filled: { title: 'Appel lu' }, saved: false });
    expect(buildCallEditorSection(callEditorDeps({ callId: 'm-1' }).deps()).actions.map((a) => a.name)).not.toContain('read_call_page');
  });
});

describe('my institution', () => {
  it('invites, and never gives an e-mail back', async () => {
    const page = establishmentDeps();
    const { actions } = buildEstablishmentSection(page.deps);
    const record = await call(actions, 'invite_member', { email: 'zoe@example.org', role: 'lab', labs: ['IMN'] });
    expect(record.output).toMatchObject({ invited: true, email_sent: false });
    expect(page.calls).toEqual([['invite', 'zoe@example.org', 'lab', ['IMN']]]);
    expect((await call(actions, 'invite_member', { email: 'zoe@example.org', role: 'lab' })).error).toMatch(/at least one lab/);
    expect((await call(actions, 'set_member_role', { email: 'nobody@example.org', role: 'admin' })).error).not.toMatch(/@example/);
  });

  it('keeps the last owner, and a reader has no action', async () => {
    const page = establishmentDeps();
    const { actions } = buildEstablishmentSection(page.deps);
    expect((await call(actions, 'set_member_role', { email: 'claire.owner@example.org', role: 'viewer' })).error).toMatch(/last owner/);
    expect((await call(actions, 'prepare_remove_member', { email: 'claire.owner@example.org' })).error).toMatch(/own account/);
    await call(actions, 'prepare_remove_member', { email: 'Lea.Lab@example.org' });
    await call(actions, 'answer_access_request', { email: 'marie.new@example.org', answer: 'dismiss' });
    expect(page.calls).toEqual([['confirmRemove', 'u3'], ['dismiss', 'r1']]);
    expect(buildEstablishmentSection(establishmentDeps({ owner: false }).deps).actions).toEqual([]);
  });

  it('leaves the keys and the deletion of the instance to the user', async () => {
    const keys = apiKeysDeps();
    const { actions } = buildApiKeysSection(keys.deps);
    // A key given by the model is dropped: only the address and the model are filled.
    await call(actions, 'fill_language_model', { model: 'large', api_key: 'x' });
    expect(keys.calls).toEqual([['model', { apiBase: 'https://llm.example.org/v1', model: 'large' }]]);
    expect((await call(actions, 'test_api_keys', { service: 'elsevier' })).error).toMatch(/no key/);
    await call(actions, 'prepare_remove_api_keys', { service: 'language_model' });
    expect(keys.calls.at(-1)).toEqual(['confirmRemove', 'llm']);
    const data = dataLifecycleDeps();
    await call(buildDataLifecycleSection(data.deps).actions, 'prepare_instance_deletion');
    expect(data.calls).toEqual([['openDeletion']]);
    expect(buildDataLifecycleSection(dataLifecycleDeps({ deletionOn: '20 janvier 2027' }).deps).actions.map((a) => a.name))
      .toEqual(['start_data_export', 'prepare_cancel_deletion']);
  });
});
