/**
 * @file callForm.ts
 * @description The form of a call for proposals added by hand (Administration): its state, read from the fields the
 * language model proposed or from a saved call, and sent back to the server.
 */
import type { FunderCategory } from '../../lib/calls/programmes';
import { categoryOf, slugOf, type ExtractedCall, type FunderView, type ManualCallInput, type ManualCallView, type ManualProgrammeView } from '../../lib/calls/manual';

const sameName = (a: string, b: string) => slugOf(a, 200) === slugOf(b, 200);

/** The form of a call: a programme of a funder, each existing or new. */
export interface CallForm {
  callId?: string;
  funderId: string; // '' = new funder
  funderName: string;
  funderCategory: FunderCategory;
  programmeId: string; // '' = new programme
  programmeName: string;
  title: string;
  url: string;
  lang: 'fr' | 'en';
  openingDate: string;
  deadlines: string[];
  budget: string;
  summary: string;
  objectives: string;
  scope: string;
  eligibility: string;
  /** Classification kept as it is when the call is edited (source of a catalogue). */
  taxonomy: Record<string, string>;
}

export const emptyCallForm = (): CallForm => ({
  funderId: '', funderName: '', funderCategory: 'Autre', programmeId: '', programmeName: '', title: '', url: '', lang: 'fr',
  openingDate: '', deadlines: [''], budget: '', summary: '', objectives: '', scope: '', eligibility: '', taxonomy: {},
});

/** Form prefilled from the fields the model proposed: funder and programme matched by name to the known ones. */
export const formOfExtraction = (x: Partial<ExtractedCall>, url: string, funders: FunderView[], programmes: ManualProgrammeView[]): CallForm => {
  const funder = x.funder ? funders.find((f) => sameName(f.name, x.funder!)) : undefined;
  const programmeName = x.programme || x.funder || '';
  const programme = funder ? programmes.find((p) => p.funderId === funder.funderId && sameName(p.name, programmeName)) : undefined;
  return {
    ...emptyCallForm(),
    funderId: funder?.funderId ?? '', funderName: funder ? '' : x.funder ?? '', funderCategory: categoryOf(x.funder ?? ''),
    programmeId: programme?.programmeId ?? '', programmeName: programme ? '' : programmeName,
    title: x.title ?? '', url, lang: x.lang === 'en' ? 'en' : 'fr', openingDate: x.openingDate ?? '',
    deadlines: x.deadlines?.length ? [...x.deadlines] : [''], budget: x.budget ?? '', summary: x.summary ?? '',
    objectives: x.objectives ?? '', scope: x.scope ?? '', eligibility: x.eligibility ?? '',
  };
};

export const formOfCall = (c: ManualCallView): CallForm => ({
  callId: c.callId, funderId: c.funderId, funderName: '', funderCategory: 'Autre', programmeId: c.programmeId, programmeName: '',
  title: c.title, url: c.url, lang: c.lang, openingDate: c.openingDate ?? '', deadlines: c.deadlines.length ? [...c.deadlines] : [''],
  budget: c.budget, summary: c.summary, objectives: c.objectives, scope: c.scope, eligibility: c.eligibility, taxonomy: c.taxonomy,
});

export const inputOfForm = (f: CallForm): ManualCallInput => ({
  title: f.title,
  programme: f.programmeId
    ? { programmeId: f.programmeId }
    : { name: f.programmeName, funder: f.funderId ? { funderId: f.funderId } : { name: f.funderName, category: f.funderCategory } },
  url: f.url, lang: f.lang, openingDate: f.openingDate || null, deadlines: f.deadlines.filter(Boolean),
  budget: f.budget, summary: f.summary, objectives: f.objectives, scope: f.scope, eligibility: f.eligibility, taxonomy: f.taxonomy,
});
