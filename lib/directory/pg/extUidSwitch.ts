// Switch of the `ext_` uids (docs/domaines/graphe-crisalid.md, rule 12): a record without an LDAP account is named by
// the UUID of its person everywhere, the `ext_…` uids computed by the former directory are withdrawn. For each person
// that still carries one: `person.uid` ← NULL and `extra.former_uid` ← the uid (URL, favourites, actions of SoVisu+
// addressed to the former key: lib/directory/pg/personKey.ts), then every table that names the person by its key
// follows: known graph state and graph actions, eligibility and matches of the calls (with the opinions given on them),
// opinions on the suggested connections, task keys, links and uid.
// CRISalid is renamed BEFORE (scripts/switch_ext_uids.ts writes the pairs for the renaming tool): otherwise the next
// people.csv sends the person under its UUID with the identifiers of `local-ext_…` and the IKG refuses it.
// Free text (task descriptions and events, notes, merge log, audit log, import rows) keeps the former uid.
import { sql, type Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { crisalidPersonUid, personKeyOfCrisalidUid } from '../../../scripts/lib/crisalid_key.mjs';

/** A person to switch: its `ext_` uid and its UUID (its key from now on). */
export interface ExtUidPair { uid: string; personId: string }

/** Task type whose key is an instruction for the renaming tool (lib/directory/pg/crisalidRename.ts): never rewritten. */
const RENAME_TASK = 'crisalid_renommer';
const OPEN_TASK = new Set(['a_faire', 'en_cours']);

// ── Pure rewriting of the keys ───────────────────────────────────────────────

/**
 * Task key with the person keys of the switched persons replaced: `<type>:<key>`, `<type>:<key>><target>`, or a group
 * `<type>:<key>+<key>…`, whose members are sorted again (scripts/sync_tasks.cjs builds it from the sorted keys).
 * Unchanged when no key of the map appears.
 */
export const rekeyTaskKey = (key: string, map: ReadonlyMap<string, string>): string => {
  const parts = key.split(/([:+>])/);
  let changed = false;
  // parts = [type, sep, token, sep, token…]: the type (index 0) is never a person key.
  const out = parts.map((p, i) => {
    if (i === 0 || i % 2 === 1 || !map.has(p)) return p;
    changed = true;
    return map.get(p) as string;
  });
  if (!changed) return key;
  const seps = out.filter((_, i) => i % 2 === 1);
  if (seps[0] === ':' && seps.length > 1 && seps.slice(1).every((s) => s === '+')) {
    return `${out[0]}:${out.filter((_, i) => i >= 2 && i % 2 === 0).sort().join('+')}`;
  }
  return out.join('');
};

/** Record link with its `id=<ext_…>` replaced by the UUID of the person. */
export const rekeyLink = (link: string, map: ReadonlyMap<string, string>): string =>
  link.replace(/([?&]id=)([^&#]+)/g, (whole, head: string, id: string) => {
    let decoded = id;
    try { decoded = decodeURIComponent(id); } catch { /* kept as is */ }
    return map.has(decoded) ? `${head}${encodeURIComponent(map.get(decoded) as string)}` : whole;
  });

/** Key of a suggested connection (lib/pairs/feedback.ts pairKeyOf): `u:<key>|u:<key>`, sorted again. */
export const rekeyPairKey = (pairKey: string, map: ReadonlyMap<string, string>): string => {
  const parts = pairKey.split('|');
  if (!parts.some((p) => p.startsWith('u:') && map.has(p.slice(2)))) return pairKey;
  return parts.map((p) => (p.startsWith('u:') && map.has(p.slice(2)) ? `u:${map.get(p.slice(2))}` : p)).sort().join('|');
};

/** Id of a call match (lib/calls/trm.ts): `<topic>|<CRISalid key>`. */
export const rekeyCallPairId = (pairId: string, map: ReadonlyMap<string, string>): string => {
  const i = pairId.lastIndexOf('|');
  const key = personKeyOfCrisalidUid(pairId.slice(i + 1));
  return i >= 0 && map.has(key) ? `${pairId.slice(0, i)}|${crisalidPersonUid(map.get(key) as string)}` : pairId;
};

export interface TaskRow {
  id: string; type: string; key: string | null; link: string | null; uid: string | null;
  person_id: string | null; status: string;
}
export interface TaskRewrite {
  id: string; key?: string; link?: string; uid?: null; person_id?: string;
  /** Former values, kept in `extra.ext_switch`. */
  former: { key?: string | null; link?: string | null; uid?: string | null };
}

/**
 * Rewrites of the tasks naming a switched person. A task whose new key is taken (by a task outside the switch, or by
 * another task of the switch: the open one wins, then the most recent) keeps its key; its link and uid follow anyway.
 * The rename tasks are left as they are (`skippedRename`).
 */
export const planTaskRewrites = (tasks: TaskRow[], map: ReadonlyMap<string, string>, takenKeys: ReadonlySet<string>) => {
  const rewrites: TaskRewrite[] = [];
  const collisions: { id: string; key: string; newKey: string }[] = [];
  let skippedRename = 0;
  const candidates = tasks.flatMap((t) => {
    if (t.type === RENAME_TASK) { skippedRename++; return []; }
    const newKey = t.key ? rekeyTaskKey(t.key, map) : t.key;
    return [{ t, newKey }];
  });
  const byNewKey = new Map<string, typeof candidates>();
  for (const c of candidates) {
    if (!c.newKey || c.newKey === c.t.key) continue;
    byNewKey.set(c.newKey, [...(byNewKey.get(c.newKey) ?? []), c]);
  }
  const winners = new Set<string>();
  for (const [newKey, group] of byNewKey) {
    const ranked = [...group].sort((a, b) => (Number(OPEN_TASK.has(b.t.status)) - Number(OPEN_TASK.has(a.t.status)))
      || (BigInt(b.t.id) > BigInt(a.t.id) ? 1 : -1));
    ranked.forEach((c, i) => {
      if (i === 0 && !takenKeys.has(newKey)) winners.add(c.t.id);
      else collisions.push({ id: c.t.id, key: String(c.t.key), newKey });
    });
  }
  for (const { t, newKey } of candidates) {
    const r: TaskRewrite = { id: t.id, former: {} };
    if (winners.has(t.id) && newKey) { r.key = newKey; r.former.key = t.key; }
    const link = t.link ? rekeyLink(t.link, map) : t.link;
    if (link && link !== t.link) { r.link = link; r.former.link = t.link; }
    if (t.uid && map.has(t.uid)) {
      r.uid = null; r.former.uid = t.uid;
      if (!t.person_id) r.person_id = map.get(t.uid);
    }
    if (Object.keys(r.former).length) rewrites.push(r);
  }
  return { rewrites, collisions, skippedRename };
};

// ── Application ──────────────────────────────────────────────────────────────

/** Persons that still carry an `ext_` uid (`only`: these uids only, for the trial on one person). */
export const extUidPairs = async (trx: Transaction<DB>, only: string[] = []): Promise<ExtUidPair[]> => {
  let q = trx.selectFrom('person').select(['uid', 'id']).where('uid', 'like', 'ext\\_%');
  if (only.length) q = q.where('uid', 'in', only);
  return (await q.orderBy('uid').execute()).map((p) => ({ uid: String(p.uid), personId: String(p.id) }));
};

export interface ExtUidSwitchReport {
  persons: number;
  graphState: number;
  /** Known graph state already filed under the UUID, replaced by the state of the `ext_` key. */
  graphStateReplaced: number;
  graphActions: number;
  inboundActions: number;
  eligibility: number;
  callMatches: number;
  callFeedback: number;
  pairFeedback: number;
  /** Opinions on a connection left under the `ext_` key: the same author already gave one under the new key. */
  pairFeedbackCollisions: number;
  tasks: { rewritten: number; keys: number; links: number; uids: number; collisions: { id: string; key: string; newKey: string }[]; skippedRename: number };
}

const chunks = <T>(list: T[], size = 500): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** jsonb literal of the map, for a set expression that reads the new key of each row. */
const mapJson = (map: ReadonlyMap<string, string>) => JSON.stringify(Object.fromEntries(map));

/**
 * Switches the given persons in one transaction (the caller's). Replayable: a person switched already no longer
 * carries an `ext_` uid, so `extUidPairs` leaves it out.
 */
export const switchExtUids = async (trx: Transaction<DB>, pairs: ExtUidPair[]): Promise<ExtUidSwitchReport> => {
  const map = new Map(pairs.map((p) => [p.uid, p.personId]));
  const uids = [...map.keys()];
  const report: ExtUidSwitchReport = {
    persons: 0, graphState: 0, graphStateReplaced: 0, graphActions: 0, inboundActions: 0, eligibility: 0, callMatches: 0,
    callFeedback: 0, pairFeedback: 0, pairFeedbackCollisions: 0,
    tasks: { rewritten: 0, keys: 0, links: 0, uids: 0, collisions: [], skippedRename: 0 },
  };
  if (!uids.length) return report;
  const n = (r: { numUpdatedRows?: bigint; numDeletedRows?: bigint }) => Number(r.numUpdatedRows ?? r.numDeletedRows ?? 0n);

  for (const part of chunks(uids)) {
    const partMap = mapJson(new Map(part.map((u) => [u, map.get(u) as string])));
    const reverse = mapJson(new Map(part.map((u) => [map.get(u) as string, u])));
    const newKey = sql<string>`${partMap}::jsonb ->> uid`;

    // The person: no uid any more, the former one kept.
    report.persons += n(await trx.updateTable('person')
      .set({ uid: null, extra: sql`coalesce(extra, '{}'::jsonb) || jsonb_build_object('former_uid', uid)` })
      .where('uid', 'in', part).executeTakeFirst());

    // Known state of the graph: the state of the ext_ key is what CRISalid knows (renamed before), it wins.
    report.graphStateReplaced += n(await trx.deleteFrom('graph_identifier_state')
      .where('uid', 'in', part.map((u) => map.get(u) as string))
      .where(({ exists, selectFrom }) => exists(selectFrom('graph_identifier_state as x').select('x.uid')
        .where('x.uid', '=', sql<string>`${reverse}::jsonb ->> graph_identifier_state.uid`)
        .whereRef('x.type', '=', 'graph_identifier_state.type')))
      .executeTakeFirst());
    report.graphState += n(await trx.updateTable('graph_identifier_state').set({ uid: newKey }).where('uid', 'in', part).executeTakeFirst());
    report.graphActions += n(await trx.updateTable('graph_action').set({ uid: newKey }).where('uid', 'in', part).executeTakeFirst());
    report.inboundActions += n(await trx.updateTable('inbound_graph_action').set({ uid: newKey }).where('uid', 'in', part).executeTakeFirst());
    // Eligibility to the calls: a record without uid is written with an empty uid (scripts/compute_eligibility).
    report.eligibility += n(await trx.updateTable('call_eligibility').set({ uid: '' }).where('uid', 'in', part).executeTakeFirst());
  }

  // Matches of the calls (key `<topic>|local-<key>`) and the opinions given on them.
  const matches = await trx.selectFrom('call_match').select(['pair_id', 'uid']).where('uid', 'in', uids).execute();
  const matchIds = new Map(matches.map((m) => [m.pair_id, rekeyCallPairId(m.pair_id, map)]));
  const takenMatchIds = new Set((await trx.selectFrom('call_match').select('pair_id')
    .where('pair_id', 'in', [...matchIds.values(), '']).execute()).map((m) => m.pair_id));
  for (const m of matches) {
    const pairId = matchIds.get(m.pair_id) as string;
    const key = map.get(String(m.uid)) as string;
    if (pairId === m.pair_id || takenMatchIds.has(pairId)) {
      report.callMatches += n(await trx.updateTable('call_match').set({ uid: key }).where('pair_id', '=', m.pair_id).executeTakeFirst());
      continue;
    }
    report.callMatches += n(await trx.updateTable('call_match')
      .set({ pair_id: pairId, uid: key, person_uid: crisalidPersonUid(key) }).where('pair_id', '=', m.pair_id).executeTakeFirst());
    report.callFeedback += n(await trx.updateTable('call_feedback').set({ pair_id: pairId }).where('pair_id', '=', m.pair_id)
      .where(({ not, exists, selectFrom }) => not(exists(selectFrom('call_feedback as f').select('f.id')
        .where('f.pair_id', '=', pairId).whereRef('f.author', '=', 'call_feedback.author'))))
      .executeTakeFirst());
  }

  // Opinions on the suggested connections (`u:<key>|u:<key>`, sorted).
  const pairRows = await trx.selectFrom('collab_pair_feedback').select(['id', 'pair_key', 'author'])
    .where('pair_key', 'like', '%u:ext\\_%').execute();
  const takenPairs = new Set((await trx.selectFrom('collab_pair_feedback').select(['pair_key', 'author']).execute())
    .map((r) => `${r.author}\u0000${r.pair_key}`));
  for (const r of pairRows) {
    const pairKey = rekeyPairKey(r.pair_key, map);
    if (pairKey === r.pair_key) continue;
    if (takenPairs.has(`${r.author}\u0000${pairKey}`)) { report.pairFeedbackCollisions++; continue; }
    takenPairs.add(`${r.author}\u0000${pairKey}`);
    report.pairFeedback += n(await trx.updateTable('collab_pair_feedback').set({ pair_key: pairKey }).where('id', '=', r.id).executeTakeFirst());
  }

  // Tasks: key, link and uid of the record.
  const tasks = (await trx.selectFrom('task').select(['id', 'type', 'key', 'link', 'uid', 'person_id', 'status'])
    .where((eb) => eb.or([eb('key', 'like', '%ext\\_%'), eb('link', 'like', '%ext\\_%'), eb('uid', 'in', uids)])).execute())
    .map((t) => ({ ...t, id: String(t.id) })) as TaskRow[];
  const taken = new Set((await trx.selectFrom('task').select('key').where('key', 'is not', null).execute()).map((t) => String(t.key)));
  const plan = planTaskRewrites(tasks, map, taken);
  report.tasks.collisions = plan.collisions;
  report.tasks.skippedRename = plan.skippedRename;
  for (const r of plan.rewrites) {
    const { id, former, ...set } = r;
    await trx.updateTable('task').set({
      ...set,
      extra: sql`coalesce(extra, '{}'::jsonb) || jsonb_build_object('ext_switch', ${JSON.stringify(former)}::jsonb)`,
    }).where('id', '=', id as never).execute();
    report.tasks.rewritten++;
    if (set.key !== undefined) report.tasks.keys++;
    if (set.link !== undefined) report.tasks.links++;
    if ('uid' in set) report.tasks.uids++;
  }
  return report;
};
