/**
 * @file mediaSourcesAgent.ts
 * @description The media sources (Administration) as seen by the assistant (lib/pageAgent.ts): list them with their
 * state, fill in a feed or a mention, add or publish it after approval. The deletion of a feed is only prepared.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { normalizeName } from '../../lib/globalPageActions';
import { flashHighlight, pageAction, type PageSection } from '../../lib/pageAgent';
import { fillFormAction, type FormField } from '../../lib/pageKits/formActions';
import { resolveOne } from '../../lib/pageKits/values';
import { isoDay } from '../../lib/calls/manual';

export interface MediaSourceRow {
  id: string;
  name: string;
  type: string;
  scope: string;
  /** Delivered with Druid: cannot be deleted. */
  builtIn: boolean;
  health: 'ok' | 'watch' | 'down' | 'never_collected';
}
interface FeedForm { name: string; url: string; media_type: string; structure: string; institution: boolean; require_match: boolean }
interface MentionForm {
  url: string; title: string; media_name: string; media_type: string; published_at: string; excerpt: string; structures: string; institution: boolean;
}

export interface MediaSourcesSectionDeps {
  sources: MediaSourceRow[];
  /** Codes of the media types. */
  types: string[];
  feed: FeedForm;
  setFeed: (form: FeedForm) => void;
  /** Throw on failure. */
  addFeed: () => Promise<void>;
  mention: MentionForm;
  setMention: (form: MentionForm) => void;
  publishMention: () => Promise<void>;
  /** Shows the confirmation of the deletion on the row (null: hides it). */
  confirmDelete: (id: string | null) => void;
}

const MAX_ROWS = 30;
const text = (max: number) => z.string().max(max);
const trimmed = (raw: string) => raw.trim();
const labs = (raw: string[]) => raw.map((x) => x.trim().toUpperCase()).filter(Boolean).join(', ');
const address = (raw: string) => {
  const value = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(value)) throw new Error(`url: « ${raw} » is not an address (https://…)`);
  return value;
};
const day = (raw: string) => {
  const value = isoDay(raw);
  if (!value) throw new Error(`published_on: « ${raw} » is not a day — write YYYY-MM-DD`);
  return value;
};
const yes = (raw: boolean) => raw;

export function buildMediaSourcesSection(deps: MediaSourcesSectionDeps): PageSection {
  const type: FormField = { arg: 'media_type', key: 'media_type', schema: z.enum(deps.types as [string, ...string[]]), read: trimmed };
  const filled = (pairs: [string, string][]) => pairs.filter(([, v]) => v).map(([field, after]) => ({ field, before: '—', after: after.slice(0, 300) }));
  const { feed, mention } = deps;
  return {
    id: 'media_sources',
    getContext: () => ({
      sources: deps.sources.length,
      down: deps.sources.filter((s) => s.health === 'down').map((s) => s.name).slice(0, MAX_ROWS),
      feed_form: feed,
      mention_form: { ...mention, excerpt: mention.excerpt.slice(0, 200) },
    }),
    actions: [
      pageAction({
        name: 'list_media_sources',
        label: t`List the media sources`,
        description: `Returns the harvested sources with their type, scope and state (${MAX_ROWS} at most), by name or by state.`,
        kind: 'read',
        params: z.object({ text: text(100).optional(), state: z.enum(['ok', 'watch', 'down', 'never_collected']).optional() }),
        run: ({ text: wanted, state }) => {
          const q = normalizeName(wanted ?? '');
          const found = deps.sources.filter((s) => (!state || s.health === state) && normalizeName(`${s.name} ${s.scope}`).includes(q));
          return { output: { total: found.length, sources: found.slice(0, MAX_ROWS).map(({ id: _id, ...s }) => s) } };
        },
      }),
      fillFormAction({
        name: 'fill_media_feed',
        label: t`Fill in an RSS feed`,
        description: 'Fills in the form that adds an RSS feed to the harvested sources. Never invent the address. Then add_media_feed adds it.',
        fields: [
          { arg: 'name', key: 'name', schema: text(200), read: trimmed },
          { arg: 'url', key: 'url', schema: text(1000).describe('Address of the RSS or Atom feed'), read: address },
          type,
          { arg: 'lab', key: 'structure', schema: text(60).describe('Acronym, when the feed is the one of a lab'), read: (raw: string) => labs([raw]) },
          { arg: 'institution', key: 'institution', schema: z.boolean().describe('Feed of the institution itself'), read: yes },
          { arg: 'keyword_filter', key: 'require_match', schema: z.boolean().describe('Keep only the articles that name a lab'), read: yes },
        ],
        current: () => ({ ...feed }),
        apply: (patch) => deps.setFeed({ ...feed, ...patch }),
        changed: t`RSS feed filled in — not added`,
      }),
      pageAction({
        name: 'add_media_feed',
        label: t`Add an RSS feed`,
        description: 'Adds the RSS feed of the form to the harvested sources, after the server has checked that it answers.',
        kind: 'write',
        params: z.object({}),
        check: () => { if (!feed.name.trim() || !feed.url.trim()) throw new Error('the name and the address of the feed are required: fill them first'); },
        preview: () => ({ changes: filled([[t`Name`, feed.name], [t`Feed URL (RSS/Atom)`, feed.url], [t`Media type`, feed.media_type], [t`Lab`, feed.structure]]) }),
        run: async () => { const { name } = feed; await deps.addFeed(); return { output: { added: name } }; },
      }),
      fillFormAction({
        name: 'fill_media_mention',
        label: t`Fill in a mention`,
        description: 'Fills in the form that publishes a mention found by hand (article, broadcast). Then publish_media_mention publishes it.',
        fields: [
          { arg: 'url', key: 'url', schema: text(1000), read: address },
          { arg: 'title', key: 'title', schema: text(400), read: trimmed },
          { arg: 'media', key: 'media_name', schema: text(200).describe('Name of the media'), read: trimmed },
          type,
          { arg: 'published_on', key: 'published_at', schema: text(10).describe('YYYY-MM-DD'), read: day },
          { arg: 'excerpt', key: 'excerpt', schema: text(1500), read: trimmed },
          { arg: 'labs', key: 'structures', schema: z.array(text(60)).max(20).describe('Acronyms of the labs concerned'), read: labs },
          { arg: 'institution', key: 'institution', schema: z.boolean().describe('Mention of the institution itself'), read: yes },
        ],
        current: () => ({ ...mention }),
        apply: (patch) => deps.setMention({ ...mention, ...patch }),
        changed: t`mention filled in — not published`,
      }),
      pageAction({
        name: 'publish_media_mention',
        label: t`Publish the mention`,
        description: 'Publishes the mention of the form, visible at once in the « Mentions » tab.',
        kind: 'write',
        params: z.object({}),
        check: () => {
          if (!mention.url || !mention.title.trim()) throw new Error('the address and the title are required: fill them first');
          if (!mention.structures.trim() && !mention.institution) throw new Error('give at least one lab, or the institution');
        },
        preview: () => ({
          changes: filled([
            [t`Title`, mention.title], ['URL', mention.url], [t`Media`, mention.media_name], [t`Date`, mention.published_at],
            [t`Labs`, mention.institution ? [t`Institution`, mention.structures].filter(Boolean).join(', ') : mention.structures], [t`Excerpt`, mention.excerpt],
          ]),
        }),
        run: async () => { const { title } = mention; await deps.publishMention(); return { output: { published: title } }; },
      }),
      pageAction({
        name: 'prepare_delete_media_source',
        label: t`Prepare the deletion of a feed`,
        description: 'Shows « Confirm » on the row of a feed; the user clicks it to delete the feed. A built-in source cannot be deleted.',
        kind: 'prepare',
        params: z.object({ source: z.string().min(2).max(200) }),
        run: ({ source }) => {
          const name = resolveOne(deps.sources.map((s) => s.name), source, 'source');
          const row = deps.sources.find((s) => s.name === name)!;
          if (row.builtIn) throw new Error(`« ${name} » is built in: it cannot be deleted`);
          deps.confirmDelete(row.id);
          flashHighlight(`[data-agent-target="media-source-${row.id}"]`);
          return { output: { confirming: name }, undo: () => deps.confirmDelete(null) };
        },
      }),
    ],
  };
}
