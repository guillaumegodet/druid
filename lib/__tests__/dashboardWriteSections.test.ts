import { describe, expect, it, vi } from 'vitest';
import {
  buildAxisReviewSection, buildCallOpinionsSection, buildMentionReviewSection, buildNewsletterSection, buildPairOpinionsSection,
  buildPeerUniversitiesSection,
} from '../../components/dashboard/dashboardWriteSections';
import { dismissChange, runToolCall, undoChange, type PageSection } from '../pageAgent';
import {
  axisReviewDeps, callOpinionsDeps, mentionReviewDeps, newsletterDeps, pairOpinionsDeps, peerUniversitiesDeps,
} from './fixtures/dashboardWrites';

const call = (section: PageSection, name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: section.actions, approve: async () => approve });

describe('opinions on the calls', () => {
  it('records the opinion after approval only, on the match named', async () => {
    const d = callOpinionsDeps();
    const section = buildCallOpinionsSection(d);
    await call(section, 'give_call_opinion', { call: 'batteries', opinion: 'not_relevant' }, false);
    expect(d.save).not.toHaveBeenCalled();
    expect((await call(section, 'give_call_opinion', { call: 'batteries', opinion: 'not_relevant' })).status).toBe('done');
    expect(d.save).toHaveBeenLastCalledWith('HORIZON-CL5-2027-04|leroy-l', 'not_relevant');
    expect((await call(section, 'give_call_opinion', { call: 'trustworthy', opinion: 'relevant' })).error).toMatch(/2 researchers are matched/);
    await call(section, 'give_call_opinion', { call: 'HORIZON-CL4-2027-01', researcher: 'jeanne martin', opinion: 'already_applying' });
    expect(d.save).toHaveBeenLastCalledWith('HORIZON-CL4-2027-01|martin-j', 'already_applying');
  });

  it('shows the opinion before and after', async () => {
    const action = buildCallOpinionsSection(callOpinionsDeps()).actions.find((a) => a.name === 'give_call_opinion')!;
    expect(await action.preview!({ call: 'trustworthy', researcher: 'Dupont', opinion: 'not_relevant' })).toEqual({
      changes: [{ field: 'Paul Dupont — Trustworthy artificial intelligence', before: 'Relevant', after: 'Not relevant' }],
    });
  });
});

describe('opinions on the suggested pairs', () => {
  it('needs the second name when several pairs match, and withdraws an opinion', async () => {
    const d = pairOpinionsDeps();
    const section = buildPairOpinionsSection(d);
    expect((await call(section, 'give_pair_opinion', { researcher: 'Martin', opinion: 'relevant' })).error).toMatch(/several suggested pairs/);
    await call(section, 'give_pair_opinion', { researcher: 'Martin', other: 'Leroy', opinion: 'already_in_contact' });
    expect(d.save).toHaveBeenLastCalledWith(d.suggestions[0], 'already_in_contact');
    await call(section, 'give_pair_opinion', { researcher: 'Marie Dupont', opinion: 'withdraw' });
    expect(d.save).toHaveBeenLastCalledWith(d.suggestions[1], null);
    expect((await call(section, 'list_suggested_pairs', { without_opinion: true })).output).toMatchObject({ total: 2 });
  });
});

describe('review of the mentions', () => {
  it('approves the mentions named, with a type, and not one already decided', async () => {
    const d = mentionReviewDeps({ decided: { m2: 'rejetee' } });
    const section = buildMentionReviewSection(d);
    expect((await call(section, 'list_mentions_to_review', {})).output).toMatchObject({ total: 2 });
    expect((await call(section, 'review_mentions', { mentions: ['robot nantais', 'm3'], decision: 'approve', type: 'interview' })).output).toEqual({ reviewed: 2, decision: 'approve' });
    expect(d.save).toHaveBeenCalledWith('m1', 'validee', 'interview');
    expect((await call(section, 'review_mentions', { mentions: ['m2'], decision: 'reject' })).status).toBe('error');
    await call(section, 'review_mentions', { mentions: ['m2'], decision: 'undo' });
    expect(d.save).toHaveBeenLastCalledWith('m2', 'en_attente', undefined);
  });

  it('reports what failed, and fails when nothing was saved', async () => {
    const save = vi.fn(async (id: string) => { if (id === 'm1') throw new Error('HTTP 500'); });
    const section = buildMentionReviewSection(mentionReviewDeps({ save }));
    expect((await call(section, 'review_mentions', { mentions: ['m1', 'm2'], decision: 'reject' })).output).toMatchObject({ reviewed: 1, failed: ['Un robot nantais pour les vignes'] });
    expect((await call(section, 'review_mentions', { mentions: ['m1'], decision: 'reject' })).error).toMatch(/HTTP 500/);
  });
});

describe('curation of the axes', () => {
  it('lists the most doubtful first', async () => {
    const { output } = await call(buildAxisReviewSection(axisReviewDeps()), 'list_axis_classification', {});
    expect(output).toMatchObject({ total: 2, publications: [{ doi: '10.1/a', automatic_axis: 'Numérique' }, { doi: '10.1/b' }] });
  });

  it('confirms, corrects with known axes and withdraws', async () => {
    const d = axisReviewDeps();
    const section = buildAxisReviewSection(d);
    await call(section, 'review_axes', { entries: [{ publication: '10.1/a', decision: 'confirm' }, { publication: 'solid batteries', decision: 'correct', axes: ['energie'] }] });
    expect(vi.mocked(d.save).mock.calls.map(([p, review]) => [p.doi, review])).toEqual([
      ['10.1/a', { decision: 'confirmed', axes: [], note: '' }], ['10.1/b', { decision: 'corrected', axes: ['Énergie'], note: '' }],
    ]);
    expect((await call(section, 'review_axes', { entries: [{ publication: '10.1/b', decision: 'correct' }] })).error).toMatch(/which axes/);
    expect((await call(section, 'review_axes', { entries: [{ publication: '10.1/a', decision: 'withdraw' }] })).error).toMatch(/no decision to withdraw/);
    await call(section, 'review_axes', { entries: [{ publication: '10.1/c', decision: 'withdraw' }] });
    expect(d.save).toHaveBeenLastCalledWith(d.publications[2], null);
  });
});

describe('peer universities', () => {
  it('loads a group, adds one, undoes it', async () => {
    const d = peerUniversitiesDeps();
    const section = buildPeerUniversitiesSection(d);
    await call(section, 'select_peer_universities', { group: 'euniwell' });
    expect(d.setSelected).toHaveBeenLastCalledWith(['r2', 'r3']);
    await call(section, 'select_peer_universities', { universities: ['lille'], mode: 'add' });
    expect(d.setSelected).toHaveBeenLastCalledWith(['r1', 'r2']);
    undoChange();
    expect(d.setSelected).toHaveBeenLastCalledWith(['r1']);
    dismissChange();
  });

  it('saves the selection under a new name only', async () => {
    const d = peerUniversitiesDeps();
    expect((await call(buildPeerUniversitiesSection(d), 'save_peer_group', { name: 'mes pairs' })).error).toMatch(/exists already/);
    expect((await call(buildPeerUniversitiesSection(peerUniversitiesDeps({ selected: [] })), 'save_peer_group', { name: 'Vide' })).error).toMatch(/no university selected/);
    await call(buildPeerUniversitiesSection(d), 'save_peer_group', { name: 'Atlantique' });
    expect(d.save).toHaveBeenCalledWith('Atlantique');
  });
});

describe('newsletter', () => {
  it('lists the briefs without any email address', async () => {
    const { output } = await call(buildNewsletterSection(newsletterDeps()), 'list_newsletter_briefs', {});
    expect(output).toMatchObject({ issue: '2026-12', total: 3 });
    expect(JSON.stringify(output)).not.toContain('@');
  });

  it('generates after approval with its cost shown, not twice at once', async () => {
    const d = newsletterDeps();
    const section = buildNewsletterSection(d);
    const job = section.actions.find((a) => a.name === 'generate_newsletter_briefs')!;
    expect(job.kind).toBe('job');
    expect(await job.preview!({})).toHaveProperty('cost');
    expect((await call(section, 'generate_newsletter_briefs', {})).output).toEqual({ created: 4 });
    expect((await call(buildNewsletterSection(newsletterDeps({ generating: true })), 'generate_newsletter_briefs', {})).error).toMatch(/running/);
  });

  it('edits one field and keeps the other, and validates only what is not', async () => {
    const d = newsletterDeps();
    const section = buildNewsletterSection(d);
    await call(section, 'edit_newsletter_brief', { brief: 'vineyards', headline: 'Un robot dans les vignes' });
    expect(d.setText).toHaveBeenCalledWith(d.briefs[0], { accroche: 'Un robot dans les vignes', resume: 'Résumé de la brève 1' });
    await call(section, 'review_newsletter_briefs', { briefs: ['1'], decision: 'validate' });
    expect(d.setStatus).toHaveBeenLastCalledWith(d.briefs[0], 'valide');
    expect((await call(section, 'review_newsletter_briefs', { briefs: ['2'], decision: 'validate' })).error).toMatch(/already validated/);
    expect((await call(section, 'review_newsletter_briefs', { briefs: ['1'], decision: 'restore' })).error).toMatch(/not discarded/);
  });
});
