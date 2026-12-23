/**
 * @file reliableListAgent.ts
 * @description The « Import a reliable list » window as seen by the assistant (lib/pageAgent.ts, usePageSection,
 * `dialog` layer): the assistant pastes the list the user gave in the chat, with its source, date and lab, and runs the
 * matching. It writes nothing: the user reviews and applies in the window. ReliableListReview connects it.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageSection } from '../../lib/pageAgent';
import { fuzzyDate, keyOfValue, resolveOne } from '../../lib/pageKits/values';
import type { ReliableListDiff } from '../../lib/reliableList';
import { Presence } from '../../types';

/** What the window holds, as the model fills it in. */
export interface ReliableListInput {
  raw: string;
  source: string;
  date: string;
  lab: string;
  defaultPresence: Presence;
}

export interface ReliableListSectionDeps {
  input: ReliableListInput;
  /** Labs of the memberships, the values of « Lab of the list ». */
  labs: string[];
  /** Number of lines read in the list. */
  lines: number;
  diff: ReliableListDiff | null;
  /** Puts these values in the window and runs the matching when `analyse`; returns the matching. */
  fill: (input: ReliableListInput, analyse: boolean) => ReliableListDiff | null;
}

const WINDOW = '[data-agent-target="reliable-list"]';
const PRESENCE = { present: Presence.PRESENT, leaving: Presence.DEPART, left: Presence.PARTI } as const;
/** Most names of each kind given back to the model. */
const MAX_NAMES = 15;

/** The matching in a few figures, with the names of the lines to look at (never their emails or uids). */
function describeMatching(diff: ReliableListDiff) {
  const facts = diff.facts;
  return {
    to_confirm: facts.filter((f) => f.action === 'confirm').length,
    membership_ends: facts.filter((f) => f.action === 'end').length,
    already_ended: facts.filter((f) => f.alreadyEnded).length,
    to_look_at: [
      ...facts.filter((f) => f.issue).map((f) => ({ name: f.displayName, issue: f.issue })),
      ...diff.ambiguous.map((a) => ({ name: a.row.name ?? '', issue: 'several_records_match' })),
    ].slice(0, MAX_NAMES),
    not_found: diff.unmatched.length,
    not_found_names: diff.unmatched.map((r) => r.name).filter(Boolean).slice(0, MAX_NAMES),
  };
}

export function buildReliableListSection(deps: ReliableListSectionDeps): PageSection {
  const params = z.object({
    list: z.string().max(20000).optional()
      .describe('The list as the user gave it, one person per line: name, email, uid, status, end date (CSV or tabs)'),
    source: z.string().max(200).optional().describe('Where the list comes from (traceability), e.g. « LS2N list 2026-12 »'),
    date: z.string().max(10).optional().describe('Date of the list, YYYY-MM-DD'),
    lab: z.string().max(100).optional().describe('Lab the list is about'),
    default_presence: z.enum(['present', 'leaving', 'left']).optional().describe('Presence of the lines that give none'),
    analyse: z.boolean().optional().describe('Runs the matching (default true)'),
  });
  return {
    id: 'reliable_list',
    layer: 'dialog',
    getContext: () => ({
      lines: deps.lines,
      source: deps.input.source || null,
      date: deps.input.date,
      lab: deps.input.lab || null,
      default_presence: keyOfValue(PRESENCE, deps.input.defaultPresence),
      ...(deps.diff ? { matching: describeMatching(deps.diff) } : {}),
    }),
    actions: [pageAction({
      name: 'fill_reliable_list',
      label: t`Fill in the reliable list`,
      description: 'Fills in the « Import a reliable list » window: the list pasted from the chat, its source, date, ' +
        'lab and default presence (only the values given change), then runs the matching and returns what would be ' +
        'written. Nothing is written: the user reviews and applies in the window.',
      kind: 'prefill',
      params,
      run: (args) => {
        const before = deps.input;
        const next: ReliableListInput = {
          raw: args.list ?? before.raw,
          source: args.source?.trim() ?? before.source,
          date: args.date ? fuzzyDate(args.date, 'date') : before.date,
          lab: args.lab ? resolveOne(deps.labs, args.lab, 'lab') : before.lab,
          defaultPresence: args.default_presence ? PRESENCE[args.default_presence] : before.defaultPresence,
        };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(next.date)) throw new Error('date: give the full date of the list, YYYY-MM-DD');
        const diff = deps.fill(next, args.analyse !== false);
        flashHighlight(WINDOW);
        return {
          output: diff ? { matching: describeMatching(diff) } : { filled: true },
          change: t`reliable list filled in`,
          undo: () => { deps.fill(before, false); },
        };
      },
    })],
  };
}
