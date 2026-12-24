// Fake parts of the dashboard where the assistant writes (dashboardWriteSections.ts), shared by the unit tests and the
// model bench: the writes are recorded and take effect at once.
import { vi } from 'vitest';
import type {
  AxisReviewSectionDeps, CallOpinionsDeps, MentionReviewDeps, NewsletterSectionDeps, PairOpinionsDeps, PeerUniversitiesDeps,
} from '../../../components/dashboard/dashboardWriteSections';
import type { PairSuggestion } from '../../../components/dashboard/pairsApi';
import type { DashboardPublication } from '../../../components/dashboard/types';
import type { CallMatch, CallWithMatches } from '../../calls/aggregate';
import type { AxisReview } from '../../publications/axisReviews';
import type { NewsletterItem } from '../../publications/newsletter';

const match = (callId: string, uid: string, personName: string, mine: CallMatch['mine'] = null): CallMatch => ({
  pairId: `${callId}|${uid}`, callId, uid, personName, units: ['LS2N'], score: 0.8, overall: 'strong', justification: 'Works on trustworthy AI.',
  publications: [], eligible: null, feedback: {}, mine,
});
const fundingCall = (callId: string, title: string, matches: CallMatch[]): CallWithMatches => ({
  callId, programmeId: 'horizon-europe', subset: 'CL4', scheme: '', title, summary: '', taxonomy: {}, openingDate: null,
  deadlines: ['2027-03-10'], url: '', status: 'open', matches, nextDeadline: '2027-03-10',
});

export const callOpinionsDeps = (patch: Partial<CallOpinionsDeps> = {}) => ({
  calls: [
    fundingCall('HORIZON-CL4-2027-01', 'Trustworthy artificial intelligence', [match('HORIZON-CL4-2027-01', 'martin-j', 'Jeanne Martin'), match('HORIZON-CL4-2027-01', 'dupont-p', 'Paul Dupont', 'relevant')]),
    fundingCall('HORIZON-CL5-2027-04', 'Sustainable batteries', [match('HORIZON-CL5-2027-04', 'leroy-l', 'Luc Leroy')]),
  ],
  busy: false,
  save: vi.fn(async () => {}),
  ...patch,
});

const pair = (a: string, b: string, mine: 'relevant' | null = null) => ({
  a: { id: a.length, label: a, labs: ['LS2N'], poles: [] }, b: { id: 100 + b.length, label: b, labs: ['IMN'], poles: [] },
  score: 0.7, common: 2, via: [], similarity: 0.5, themes: ['Machine Learning'], crossPole: false, key: `${a}|${b}`, feedback: { counts: {}, mine },
}) as unknown as PairSuggestion;

export const pairOpinionsDeps = (patch: Partial<PairOpinionsDeps> = {}) => ({
  suggestions: [pair('Jeanne Martin', 'Luc Leroy'), pair('Jeanne Martin', 'Marie Dupont', 'relevant'), pair('Emma Fabre', 'Paul Garcia')],
  busy: false,
  save: vi.fn(async () => {}),
  ...patch,
});

const mention = (id: string, title: string, media_name: string) => ({
  id, title, media_name, published_at: '2026-12-20T08:00:00Z', excerpt: 'Une équipe nantaise…', structures: [{ acro: 'LS2N' }],
});

export const mentionReviewDeps = (patch: Partial<MentionReviewDeps> = {}) => ({
  mentions: [mention('m1', 'Un robot nantais pour les vignes', 'Ouest-France'), mention('m2', 'Résultats du Loto', 'Presse Océan'), mention('m3', 'Les batteries de demain', 'Le Monde')],
  decided: {} as Record<string, string>,
  types: [{ key: 'interview', label: 'Interview' }, { key: 'tribune', label: 'Tribune' }],
  save: vi.fn(async () => {}),
  ...patch,
});

const publication = (doi: string, title: string, chosenAxe: string, axeConfidence: number) =>
  ({ doi, title, chosenAxe, axeConfidence, year: 2025 }) as unknown as DashboardPublication;

export function axisReviewDeps(patch: Partial<AxisReviewSectionDeps> = {}) {
  const reviewed = new Map<string, AxisReview>([['10.1/c', { decision: 'confirmed', axes: [] } as unknown as AxisReview]]);
  return {
    publications: [
      publication('10.1/a', 'Neural networks for the industry', 'Numérique', 0.35), publication('10.1/b', 'Solid batteries', 'Autre', 0.6),
      publication('10.1/c', 'Wind turbines at sea', 'Énergie', 0.9),
    ],
    axes: ['Numérique', 'Énergie', 'Santé'],
    unclassified: 'Autre',
    busy: false,
    reviewOf: (p: DashboardPublication) => reviewed.get(p.doi ?? ''),
    save: vi.fn<AxisReviewSectionDeps['save']>(async () => {}),
    ...patch,
  };
}

export const peerUniversitiesDeps = (patch: Partial<PeerUniversitiesDeps> = {}) => ({
  peers: [{ ror: 'r1', name: 'Université de Bordeaux' }, { ror: 'r2', name: 'Université de Lille' }, { ror: 'r3', name: 'Universität Bremen' }],
  selected: ['r1'],
  setSelected: vi.fn(),
  groups: [{ name: 'EUniWell', rors: ['r2', 'r3'] }, { name: 'Mes pairs', rors: ['r1'] }],
  saved: [{ name: 'Mes pairs' }],
  save: vi.fn(async () => {}),
  ...patch,
});

const brief = (id: number, titre: string, statut: NewsletterItem['statut']) => ({
  id, titre, statut, accroche: `Accroche ${id}`, resume: `Résumé de la brève ${id}`, chercheur_email: 'jeanne.martin@example.org', numero: '2026-12',
}) as unknown as NewsletterItem;

export const newsletterDeps = (patch: Partial<NewsletterSectionDeps> = {}) => ({
  briefs: [brief(1, 'A robot for the vineyards', 'genere'), brief(2, 'Solid batteries', 'valide'), brief(3, 'Wind turbines at sea', 'rejete')],
  issue: '2026-12',
  generating: false,
  generate: vi.fn(async () => 4),
  setStatus: vi.fn(async () => {}),
  setText: vi.fn(async () => {}),
  live: () => ({ loading: false }),
  ...patch,
});
