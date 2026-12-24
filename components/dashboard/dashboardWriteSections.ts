/**
 * @file dashboardWriteSections.ts
 * @description Parts of the dashboard tabs where the assistant (lib/pageAgent.ts) writes, each connected with
 * usePageSection() while it is shown: opinions on the calls and on the suggested pairs (also on the record of a
 * researcher), review of the media mentions, curation of the strategic axes, peer universities of the benchmark, briefs
 * of the newsletter. Every write waits for the approval of the user. Email addresses never reach the model.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { pageAction, type PageAction, type PageSection } from '../../lib/pageAgent';
import { findByName, normalizeName, resolveNames } from '../../lib/globalPageActions';
import { waitUntil } from '../../lib/pageKits/wait';
import type { CallWithMatches, FeedbackVerdict } from '../../lib/calls/aggregate';
import { autoAxisOf } from '../../lib/publications/axisReviewStats';
import type { AxisReview, AxisReviewDecision } from '../../lib/publications/axisReviews';
import type { NewsletterItem, NewsletterStatus } from '../../lib/publications/newsletter';
import type { PairSuggestion, PairVerdict } from './pairsApi';
import type { DashboardPublication } from './types';

/** Items returned to the model by a list, and most items of a write (one approval). */
const MAX_LISTED = 20;
const MAX_ITEMS = 50;

const clip = (text: string | null | undefined, max = 160) => {
  const s = (text ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** The one item named by the model, by id or by name; an error lists the matches. */
function pickOne<T>(items: T[], wanted: string, what: string, idOf: (item: T) => string, namesOf: (item: T) => string[]): T {
  const byId = items.find((x) => idOf(x) === wanted.trim());
  if (byId) return byId;
  const found = findByName(items, wanted, namesOf);
  if (found.length === 1) return found[0];
  const sample = (found.length ? found : items).slice(0, 8).map((x) => `${idOf(x)} (${clip(namesOf(x)[0], 80)})`).join('; ') || '—';
  throw new Error(found.length ? `several ${what}s match « ${wanted} »: ${sample} — ask which one` : `no ${what} « ${wanted} » in what is shown: ${sample}`);
}

// ── Opinions on the calls ────────────────────────────────────────────────────

const CALL_OPINIONS = ['relevant', 'not_relevant', 'already_applying'] as const satisfies readonly FeedbackVerdict[];
const callOpinionLabel = (v: FeedbackVerdict): string =>
  ({ relevant: t`Relevant`, not_relevant: t`Not relevant`, already_applying: t`Already applying` })[v];

export interface CallOpinionsDeps {
  /** Calls shown, with the researchers matched. */
  calls: CallWithMatches[];
  busy: boolean;
  /** Records the opinion of the user, audited as the assistant's; throws on failure. */
  save: (pairId: string, verdict: FeedbackVerdict) => Promise<void>;
}

/** Calls matched to researchers (Calls tab, section of a record): opinion on a match. */
export function buildCallOpinionsSection(deps: CallOpinionsDeps): PageSection {
  const pick = (call: string, researcher?: string) => {
    const c = pickOne(deps.calls, call, 'call', (x) => x.callId, (x) => [x.title, x.titleFr ?? ''].filter(Boolean));
    if (!researcher) {
      if (c.matches.length === 1) return { call: c, match: c.matches[0] };
      throw new Error(`${c.matches.length} researchers are matched to ${c.callId}: name one (${c.matches.slice(0, 10).map((m) => m.personName).join(', ')})`);
    }
    return { call: c, match: pickOne(c.matches, researcher, 'researcher', (m) => m.uid, (m) => [m.personName]) };
  };
  return {
    id: 'call_matches',
    getContext: () => ({ calls_shown: deps.calls.length, matches: deps.calls.reduce((n, c) => n + c.matches.length, 0) }),
    actions: [
      pageAction({
        name: 'list_call_matches',
        label: t`List the matched calls`,
        description: `Calls shown and the researchers matched to each, with the opinion already given by the user (at most ${MAX_LISTED}). ` +
          'Narrow with the title of a call or the name of a researcher.',
        kind: 'read',
        params: z.object({ call: z.string().max(200).optional(), researcher: z.string().max(120).optional() }),
        run: ({ call, researcher }) => {
          const calls = call ? findByName(deps.calls, call, (c) => [c.callId, c.title, c.titleFr ?? '']) : deps.calls;
          const rows = calls.flatMap((c) => (researcher ? findByName(c.matches, researcher, (m) => [m.personName]) : c.matches).map((m) => ({
            call: c.callId, title: clip(c.title, 100), deadline: c.nextDeadline, researcher: m.personName, match: m.overall,
            why: clip(m.justification), ...(m.mine ? { my_opinion: m.mine } : {}),
          })));
          return { output: { total: rows.length, matches: rows.slice(0, MAX_LISTED) } };
        },
      }),
      pageAction({
        name: 'give_call_opinion',
        label: t`Give an opinion on a call`,
        description: 'Records the opinion of the user on the match of a researcher with a call; it replaces the previous one. ' +
          'Only the opinion stated in the message: never judge for the user.',
        kind: 'write',
        params: z.object({
          call: z.string().min(2).max(200).describe('Call id or title'),
          researcher: z.string().max(120).optional().describe('Needed when several are matched'),
          opinion: z.enum(CALL_OPINIONS),
        }),
        check: ({ call, researcher }) => {
          if (deps.busy) throw new Error('an opinion is being saved');
          pick(call, researcher);
        },
        preview: ({ call, researcher, opinion }) => {
          const { call: c, match } = pick(call, researcher);
          return { changes: [{ field: `${match.personName} — ${clip(c.title, 100)}`, before: match.mine ? callOpinionLabel(match.mine) : '', after: callOpinionLabel(opinion) }] };
        },
        run: async ({ call, researcher, opinion }) => {
          const { call: c, match } = pick(call, researcher);
          await deps.save(match.pairId, opinion);
          return { output: { call: c.callId, researcher: match.personName, opinion }, change: t`Opinion recorded: ${callOpinionLabel(opinion)}` };
        },
      }),
    ],
  };
}

// ── Opinions on the suggested pairs ──────────────────────────────────────────

const PAIR_OPINIONS = ['relevant', 'already_in_contact', 'not_relevant'] as const satisfies readonly PairVerdict[];
const pairOpinionLabel = (v: PairVerdict): string =>
  ({ relevant: t`Relevant`, already_in_contact: t`Already in contact`, not_relevant: t`Not relevant` })[v];

export interface PairOpinionsDeps {
  suggestions: PairSuggestion[];
  busy: boolean;
  /** Records or withdraws (null) the opinion of the user; throws on failure. */
  save: (suggestion: PairSuggestion, verdict: PairVerdict | null) => Promise<void>;
}

/** Suggested connections (Researcher pairs, section of a record): opinion on a pair. */
export function buildPairOpinionsSection(deps: PairOpinionsDeps): PageSection {
  const has = (s: PairSuggestion, name: string) => findByName([s.a, s.b], name, (a) => [a.label]).length > 0;
  const pick = (researcher: string, other?: string) => {
    const found = deps.suggestions.filter((s) => has(s, researcher) && (!other || has(s, other)));
    if (found.length === 1) return found[0];
    const sample = (found.length ? found : deps.suggestions).slice(0, 8).map((s) => `${s.a.label} / ${s.b.label}`).join('; ') || '—';
    throw new Error(found.length ? `several suggested pairs match: ${sample} — ask which one` : `no such suggested pair; shown: ${sample}`);
  };
  return {
    id: 'suggested_pairs',
    getContext: () => ({ suggested_pairs: deps.suggestions.length, without_my_opinion: deps.suggestions.filter((s) => !s.feedback?.mine).length }),
    actions: [
      pageAction({
        name: 'list_suggested_pairs',
        label: t`List the suggested pairs`,
        description: `Suggested connections between researchers, best first (at most ${MAX_LISTED}), with why and the opinion already given.`,
        kind: 'read',
        params: z.object({ researcher: z.string().max(120).optional(), without_opinion: z.boolean().optional() }),
        run: ({ researcher, without_opinion }) => {
          const rows = deps.suggestions.filter((s) => (!researcher || has(s, researcher)) && (!without_opinion || !s.feedback?.mine));
          return {
            output: {
              total: rows.length,
              pairs: rows.slice(0, MAX_LISTED).map((s) => ({
                researchers: [s.a.label, s.b.label], labs: [s.a.labs.join(', '), s.b.labs.join(', ')], common_coauthors: s.common,
                shared_themes: s.themes.slice(0, 4), ...(s.feedback?.mine ? { my_opinion: s.feedback.mine } : {}),
              })),
            },
          };
        },
      }),
      pageAction({
        name: 'give_pair_opinion',
        label: t`Give an opinion on a pair`,
        description: 'Records the opinion of the user on a suggested pair, or withdraws it ("withdraw"). Only the opinion stated in ' +
          'the message: never judge for the user.',
        kind: 'write',
        params: z.object({
          researcher: z.string().min(2).max(120), other: z.string().max(120).optional().describe('The other researcher of the pair'),
          opinion: z.enum([...PAIR_OPINIONS, 'withdraw']),
        }),
        check: ({ researcher, other }) => {
          if (deps.busy) throw new Error('an opinion is being saved');
          pick(researcher, other);
        },
        preview: ({ researcher, other, opinion }) => {
          const s = pick(researcher, other);
          const mine = s.feedback?.mine;
          return { changes: [{ field: `${s.a.label} / ${s.b.label}`, before: mine ? pairOpinionLabel(mine) : '', after: opinion === 'withdraw' ? '' : pairOpinionLabel(opinion) }] };
        },
        run: async ({ researcher, other, opinion }) => {
          const s = pick(researcher, other);
          await deps.save(s, opinion === 'withdraw' ? null : opinion);
          return {
            output: { pair: [s.a.label, s.b.label], opinion },
            change: opinion === 'withdraw' ? t`Opinion withdrawn` : t`Opinion recorded: ${pairOpinionLabel(opinion)}`,
          };
        },
      }),
    ],
  };
}

// ── Review of the media mentions ─────────────────────────────────────────────

export interface ReviewableMention {
  id: string;
  title: string;
  media_name: string;
  published_at: string;
  excerpt: string;
  structures: { acro: string }[];
}

export type MentionDecision = 'validee' | 'rejetee' | 'en_attente';
const MENTION_DECISIONS: Record<'approve' | 'reject' | 'undo', MentionDecision> = { approve: 'validee', reject: 'rejetee', undo: 'en_attente' };

export interface MentionReviewDeps {
  mentions: ReviewableMention[];
  /** Decisions taken since the queue was loaded, by id. */
  decided: Record<string, string>;
  /** Types of intervention: key and label. */
  types: { key: string; label: string }[];
  /** Records a decision; throws on failure. */
  save: (id: string, decision: MentionDecision, type?: string) => Promise<void>;
}

/** Queue « To review » of the media mentions. */
export function buildMentionReviewSection(deps: MentionReviewDeps): PageSection {
  const waiting = () => deps.mentions.filter((m) => !deps.decided[m.id] || deps.decided[m.id] === 'en_attente');
  const pick = (mentions: string[], decision: keyof typeof MENTION_DECISIONS) => {
    const from = decision === 'undo' ? deps.mentions.filter((m) => deps.decided[m.id] && deps.decided[m.id] !== 'en_attente') : waiting();
    return [...new Set(mentions.map((w) => pickOne(from, w, 'mention', (m) => m.id, (m) => [m.title])))];
  };
  const typeKey = (type: string | undefined) => {
    if (!type) return undefined;
    const [label] = resolveNames(deps.types.map((x) => x.label), [deps.types.find((x) => x.key === type)?.label ?? type], 'types');
    return deps.types.find((x) => x.label === label)!.key;
  };
  const decisionLabel = (d: keyof typeof MENTION_DECISIONS) => ({ approve: t`Approve`, reject: t`Reject`, undo: t`Back to the queue` })[d];
  return {
    id: 'mentions_to_review',
    getContext: () => ({ mentions_to_review: waiting().length }),
    actions: [
      pageAction({
        name: 'list_mentions_to_review',
        label: t`List the mentions to review`,
        description: `Media mentions waiting for a decision (at most ${MAX_LISTED}): id, title, media, date, labs, excerpt.`,
        kind: 'read',
        params: z.object({}),
        run: () => ({
          output: {
            total: waiting().length,
            mentions: waiting().slice(0, MAX_LISTED).map((m) => ({
              id: m.id, title: clip(m.title), media: m.media_name, date: m.published_at?.slice(0, 10), labs: m.structures.map((s) => s.acro), excerpt: clip(m.excerpt),
            })),
          },
        }),
      }),
      pageAction({
        name: 'review_mentions',
        label: t`Review mentions`,
        description: `Approves or rejects mentions of the queue named by the user (id or title, at most ${MAX_ITEMS}), or puts a ` +
          `decided one back (undo). type: kind of intervention when the user gives it (${deps.types.map((x) => x.key).join(', ')}).`,
        kind: 'write',
        params: z.object({
          mentions: z.array(z.string().min(1).max(300)).min(1).max(MAX_ITEMS),
          decision: z.enum(['approve', 'reject', 'undo']),
          type: z.string().max(60).optional(),
        }),
        check: ({ mentions, decision, type }) => { pick(mentions, decision); typeKey(type); },
        preview: ({ mentions, decision, type }) => {
          const key = typeKey(type);
          const kind = key ? ` · ${deps.types.find((x) => x.key === key)!.label}` : '';
          return { items: pick(mentions, decision).map((m) => `${clip(m.title, 120)} (${m.media_name})`), note: `${decisionLabel(decision)}${kind}` };
        },
        run: async ({ mentions, decision, type }) => {
          const rows = pick(mentions, decision);
          const key = typeKey(type);
          const { saved, failed } = await saveAll(rows, (m) => deps.save(m.id, MENTION_DECISIONS[decision], key), (m) => clip(m.title, 80));
          return { output: { reviewed: saved, decision, ...(failed.length ? { failed } : {}) }, change: t`${saved} mention(s) reviewed` };
        },
      }),
    ],
  };
}

/** Saves items one after the other: a failure does not stop the others; throws when nothing was saved. */
async function saveAll<T>(items: T[], save: (item: T) => Promise<void>, nameOf: (item: T) => string): Promise<{ saved: number; failed: string[] }> {
  const failed: string[] = [];
  let reason = '';
  for (const item of items) {
    try { await save(item); } catch (e) { failed.push(nameOf(item)); reason = e instanceof Error ? e.message : String(e); }
  }
  if (failed.length === items.length) throw new Error(reason || 'nothing was saved');
  return { saved: items.length - failed.length, failed };
}

// ── Curation of the strategic axes ───────────────────────────────────────────

const AXIS_DECISIONS = {
  confirm: 'confirmed', correct: 'corrected', outside_axes: 'rejected', unsure: 'unsure',
} as const satisfies Record<string, AxisReviewDecision>;
type AxisDecision = keyof typeof AXIS_DECISIONS;

export interface AxisReviewSectionDeps {
  publications: DashboardPublication[];
  axes: string[];
  /** Name of « no axis » in the data. */
  unclassified: string;
  busy: boolean;
  reviewOf: (p: DashboardPublication) => AxisReview | undefined;
  /** Records a decision, or withdraws it (null); throws on failure. */
  save: (p: DashboardPublication, review: { decision: AxisReviewDecision; axes: string[]; note: string } | null) => Promise<void>;
}

/** Table « Classification curation » of the Axes tab, for the people who may write. */
export function buildAxisReviewSection(deps: AxisReviewSectionDeps): PageSection {
  const idOf = (p: DashboardPublication) => p.doi ?? '';
  const pick = (wanted: string) => pickOne(deps.publications, wanted, 'publication', idOf, (p) => [p.title ?? '']);
  const entry = z.object({
    publication: z.string().min(3).max(400).describe('DOI or title'),
    decision: z.enum(['confirm', 'correct', 'outside_axes', 'unsure', 'withdraw']),
    axes: z.array(z.string().max(200)).max(6).optional().describe('Retained axes, main one first: needed for correct'),
    note: z.string().max(500).optional(),
  });
  type Entry = z.infer<typeof entry>;
  const decisionLabel = (d: AxisReviewDecision): string =>
    ({ confirmed: t`Confirmed`, corrected: t`Corrected`, rejected: t`Outside the axes`, unsure: t`Unsure` })[d];
  const reviewsOf = (entries: Entry[]) => entries.map((e) => {
    const p = pick(e.publication);
    const auto = autoAxisOf(p, deps.unclassified);
    if (e.decision === 'withdraw') {
      if (!deps.reviewOf(p)) throw new Error(`no decision to withdraw on « ${clip(p.title, 80)} »`);
      return { p, auto, review: null };
    }
    const axes = e.decision === 'correct' ? resolveNames(deps.axes, e.axes ?? [], 'axes') : [];
    if (e.decision === 'correct' && !axes.length) throw new Error(`which axes for « ${clip(p.title, 80)} »? known: ${deps.axes.join(', ')}`);
    return { p, auto, review: { decision: AXIS_DECISIONS[e.decision as AxisDecision], axes, note: e.note ?? '' } };
  });
  return {
    id: 'axis_curation',
    getContext: () => ({ strategic_axes: deps.axes, publications: deps.publications.length, to_review: deps.publications.filter((p) => !deps.reviewOf(p)).length }),
    actions: [
      pageAction({
        name: 'list_axis_classification',
        label: t`List the classified publications`,
        description: `Publications of the period with their automatic axis, confidence and decision, the most doubtful first (at most ${MAX_LISTED}).`,
        kind: 'read',
        params: z.object({
          status: z.enum(['to_review', 'reviewed', 'all']).optional(), axis: z.string().max(200).optional().describe('Automatic axis'),
          search: z.string().max(200).optional(),
        }),
        run: ({ status = 'to_review', axis, search }) => {
          const wantedAxis = axis ? resolveNames([...deps.axes, deps.unclassified], [axis], 'axes')[0] : null;
          const q = search ? normalizeName(search) : '';
          const rows = deps.publications
            .filter((p) => status === 'all' || !!deps.reviewOf(p) === (status === 'reviewed'))
            .filter((p) => !wantedAxis || autoAxisOf(p, deps.unclassified) === wantedAxis)
            .filter((p) => !q || normalizeName(p.title ?? '').includes(q))
            .sort((a, b) => (a.axeConfidence ?? 1) - (b.axeConfidence ?? 1));
          return {
            output: {
              total: rows.length,
              publications: rows.slice(0, MAX_LISTED).map((p) => {
                const review = deps.reviewOf(p);
                return {
                  doi: p.doi, title: clip(p.title), automatic_axis: autoAxisOf(p, deps.unclassified), confidence: p.axeConfidence ?? null,
                  ...(review ? { decision: review.decision, axes: review.axes } : {}),
                };
              }),
            },
          };
        },
      }),
      pageAction({
        name: 'review_axes',
        label: t`Review the axis of publications`,
        description: `Records the decision of the user on publications (at most ${MAX_ITEMS}): confirm the automatic axis, correct it ` +
          '(with the axes), outside_axes, unsure, or withdraw a decision. Never decide for the user: say what you would propose and ask.',
        kind: 'write',
        params: z.object({ entries: z.array(entry).min(1).max(MAX_ITEMS) }),
        check: ({ entries }) => {
          if (deps.busy) throw new Error('a decision is being saved');
          reviewsOf(entries);
        },
        preview: ({ entries }) => ({
          items: reviewsOf(entries).map(({ p, auto, review }) => {
            const after = !review ? t`decision withdrawn` : [decisionLabel(review.decision), review.axes.join(', ')].filter(Boolean).join(' : ');
            return `${clip(p.title, 100)} — ${auto} → ${after}`;
          }),
        }),
        run: async ({ entries }) => {
          const { saved, failed } = await saveAll(reviewsOf(entries), ({ p, review }) => deps.save(p, review), ({ p }) => clip(p.title, 80));
          return { output: { reviewed: saved, ...(failed.length ? { failed } : {}) }, change: t`${saved} classification(s) reviewed` };
        },
      }),
    ],
  };
}

// ── Peer universities of the benchmark ───────────────────────────────────────

export interface PeerUniversitiesDeps {
  peers: { ror: string; name: string }[];
  selected: string[];
  setSelected: (rors: string[]) => void;
  /** Ready-made groups and lists saved by the user. */
  groups: { name: string; rors: string[] }[];
  saved: { name: string }[];
  /** Saves the selection under a name; throws on failure. */
  save: (name: string) => Promise<void>;
}

/** Custom peer group of the Benchmark tab. */
export function buildPeerUniversitiesSection(deps: PeerUniversitiesDeps): PageSection {
  const namesOf = (rors: string[]) => rors.map((r) => deps.peers.find((p) => p.ror === r)?.name ?? r);
  return {
    id: 'peer_universities',
    getContext: () => ({ peers_selected: namesOf(deps.selected).slice(0, 30), peer_groups: deps.groups.map((g) => g.name), universities_available: deps.peers.length }),
    actions: [
      pageAction({
        name: 'select_peer_universities',
        label: t`Choose the peer universities`,
        description: 'Changes the universities compared in the benchmark: group (one of "peer_groups", replaces the selection), or ' +
          'universities by name with mode add, remove or replace (default). An empty list with replace clears the selection.',
        kind: 'read',
        params: z.object({
          group: z.string().max(200).optional(),
          universities: z.array(z.string().min(2).max(200)).max(30).optional(),
          mode: z.enum(['add', 'remove', 'replace']).optional(),
        }),
        run: ({ group, universities, mode = 'replace' }) => {
          if (!group && !universities) throw new Error('give a group or universities');
          const before = deps.selected;
          const rors = group
            ? deps.groups.find((g) => g.name === resolveNames(deps.groups.map((x) => x.name), [group], 'peer groups')[0])!.rors
            : universities!.map((u) => pickOne(deps.peers, u, 'university', (p) => p.ror, (p) => [p.name]).ror);
          const next = group || mode === 'replace' ? rors : mode === 'add' ? [...before, ...rors] : before.filter((r) => !rors.includes(r));
          const unique = [...new Set(next)];
          deps.setSelected(unique);
          return { output: { selected: namesOf(unique) }, change: t`peer universities: ${unique.length}`, undo: () => deps.setSelected(before) };
        },
      }),
      pageAction({
        name: 'save_peer_group',
        label: t`Save the peer group`,
        description: 'Saves the universities selected as a list of the user, under the name given.',
        kind: 'write',
        params: z.object({ name: z.string().trim().min(1).max(120) }),
        check: ({ name }) => {
          if (!deps.selected.length) throw new Error('no university selected: choose them first (select_peer_universities)');
          if (deps.saved.some((g) => normalizeName(g.name) === normalizeName(name))) throw new Error(`a list named « ${name} » exists already: ask for another name`);
        },
        preview: ({ name }) => ({ note: name, items: namesOf(deps.selected).slice(0, MAX_ITEMS) }),
        run: async ({ name }) => {
          await deps.save(name);
          return { output: { saved: name, universities: deps.selected.length }, change: t`Peer group « ${name} » saved` };
        },
      }),
    ],
  };
}

// ── Newsletter ───────────────────────────────────────────────────────────────

const BRIEF_STATUSES = { validate: 'valide', discard: 'rejete', restore: 'genere' } as const satisfies Record<string, NewsletterStatus>;
type BriefDecision = keyof typeof BRIEF_STATUSES;

export interface NewsletterSectionDeps {
  /** Briefs of the issue shown. */
  briefs: NewsletterItem[];
  issue: string;
  generating: boolean;
  /** Generates the missing briefs of the last 30 days; number created. Throws on failure. */
  generate: () => Promise<number>;
  setStatus: (item: NewsletterItem, status: NewsletterStatus) => Promise<void>;
  setText: (item: NewsletterItem, text: { accroche: string; resume: string }) => Promise<void>;
  live: () => { loading: boolean };
}

/** Watch tab, newsletter closed. */
export const buildNewsletterEntrySection = (open: () => void): PageSection => ({
  id: 'news_watch',
  actions: [pageAction({
    name: 'open_newsletter',
    label: t`Open the newsletter`,
    description: 'Opens the newsletter of the structure: its briefs can then be listed, generated, edited and validated.',
    kind: 'read',
    params: z.object({}),
    run: async () => {
      open();
      return { output: { opened: 'newsletter' }, change: t`Newsletter opened` };
    },
  })],
});

/** Newsletter panel of the Watch tab. */
export function buildNewsletterSection(deps: NewsletterSectionDeps): PageSection {
  const idle = () => {
    if (deps.live().loading) throw new Error('the briefs are still loading');
    if (deps.generating) throw new Error('the generation is running');
  };
  const pick = (wanted: string) => pickOne(deps.briefs, wanted, 'brief', (b) => String(b.id), (b) => [b.titre, b.accroche]);
  const actions: PageAction[] = [
    pageAction({
      name: 'list_newsletter_briefs',
      label: t`List the briefs`,
      description: `Briefs of the issue shown (at most ${MAX_LISTED}): id, title of the publication, headline, status, text.`,
      kind: 'read',
      params: z.object({}),
      run: async () => {
        await waitUntil(() => !deps.live().loading, 10000);
        return {
          output: {
            issue: deps.issue, total: deps.briefs.length,
            briefs: deps.briefs.slice(0, MAX_LISTED).map((b) => ({ id: String(b.id), title: clip(b.titre), headline: b.accroche, text: clip(b.resume, 500), status: b.statut })),
          },
        };
      },
    }),
    pageAction({
      name: 'generate_newsletter_briefs',
      label: t`Generate the briefs`,
      description: 'Starts the generation of the missing briefs, from the publications of the last 30 days, as the « Generate » button.',
      kind: 'job',
      params: z.object({}),
      check: idle,
      preview: () => ({
        cost: t`One call to the language model per publication without a brief; a few seconds each.`,
        note: t`The briefs already there are kept.`,
      }),
      run: async () => {
        const created = await deps.generate();
        return { output: { created }, change: t`${created} brief(s) generated` };
      },
    }),
    pageAction({
      name: 'edit_newsletter_brief',
      label: t`Edit a brief`,
      description: 'Saves another headline or text of a brief, as asked by the user. Keep to the facts of the publication.',
      kind: 'write',
      params: z.object({ brief: z.string().min(1).max(300).describe('Id or title'), headline: z.string().min(3).max(300).optional(), text: z.string().min(10).max(3000).optional() }),
      check: ({ brief, headline, text }) => {
        idle();
        if (!headline && !text) throw new Error('give the new headline or text');
        pick(brief);
      },
      preview: ({ brief, headline, text }) => {
        const b = pick(brief);
        return { changes: [
          ...(headline ? [{ field: t`Headline`, before: b.accroche, after: headline }] : []),
          ...(text ? [{ field: t`Text`, before: b.resume, after: text }] : []),
        ] };
      },
      run: async ({ brief, headline, text }) => {
        const b = pick(brief);
        await deps.setText(b, { accroche: headline ?? b.accroche, resume: text ?? b.resume });
        return { output: { edited: String(b.id) }, change: t`Brief edited` };
      },
    }),
    pageAction({
      name: 'review_newsletter_briefs',
      label: t`Review briefs`,
      description: `Validates, discards or restores briefs named by the user (at most ${MAX_ITEMS}). The request sent by email to the ` +
        'researcher stays a button of the screen.',
      kind: 'write',
      params: z.object({ briefs: z.array(z.string().min(1).max(300)).min(1).max(MAX_ITEMS), decision: z.enum(['validate', 'discard', 'restore']) }),
      check: ({ briefs, decision }) => {
        idle();
        for (const b of briefs.map(pick)) {
          if (decision === 'validate' && (b.statut === 'valide' || b.statut === 'publie')) throw new Error(`« ${clip(b.titre, 80)} » is already validated`);
          if (decision === 'restore' && b.statut !== 'rejete') throw new Error(`« ${clip(b.titre, 80)} » is not discarded`);
        }
      },
      preview: ({ briefs, decision }) => ({
        items: briefs.map(pick).map((b) => clip(b.accroche || b.titre, 120)),
        note: ({ validate: t`Validate`, discard: t`Discard`, restore: t`Restore` } satisfies Record<BriefDecision, string>)[decision],
      }),
      run: async ({ briefs, decision }) => {
        const { saved, failed } = await saveAll(briefs.map(pick), (b) => deps.setStatus(b, BRIEF_STATUSES[decision]), (b) => clip(b.titre, 80));
        return { output: { reviewed: saved, decision, ...(failed.length ? { failed } : {}) }, change: t`${saved} brief(s) reviewed` };
      },
    }),
  ];
  return {
    id: 'newsletter',
    getContext: () => ({ issue: deps.issue, briefs: deps.briefs.length, validated: deps.briefs.filter((b) => b.statut === 'valide').length, generating: deps.generating }),
    actions,
  };
}
