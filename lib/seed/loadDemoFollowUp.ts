// Database part of the fictitious « Mon suivi » of the public demo (lib/seed/demoFollowUp.ts): the portfolio of the
// visitor, the tasks and their events, the gaps of the directory, the « unknown » answers, the confirmations, the
// alignment candidates decided and the thesis defended — written in the transaction of the seed (scripts/seed_demo_pg.ts),
// after the directory, the work tables and the extras (the theses), as the database owner. The directory and work loads
// empty every table touched here (the portfolio and the « unknown » answers follow their structures and memberships):
// the seed replays at each deployment.
import { sql, type Transaction } from 'kysely';
import type { DB } from '../db/schema.gen';
import type { DemoFollowUp } from './demoFollowUp';

export const loadDemoFollowUp = async (trx: Transaction<DB>, data: DemoFollowUp): Promise<Record<string, number>> => {
  await sql`TRUNCATE lab_follower, membership_unknown`.execute(trx);

  const people = new Map((await trx.selectFrom('person').select(['id', 'uid']).where('uid', 'is not', null).execute())
    .map((p) => [String(p.uid), p.id]));
  const personOf = (uid: string): string => {
    const id = people.get(uid);
    if (!id) throw new Error(`demo follow-up: ${uid} is not in the directory`);
    return id;
  };
  const labs = new Map((await trx.selectFrom('structure').select(['id', 'acronym']).where('level', '=', '2').execute())
    .map((s) => [String(s.acronym), s.id]));
  const labOf = (lab: string): string => {
    const id = labs.get(lab);
    if (!id) throw new Error(`demo follow-up: lab ${lab} is not in the directory`);
    return id;
  };
  const memberships = await trx.selectFrom('membership').select(['id', 'person_id', 'structure_id']).execute();
  const membershipOf = (uid: string, lab: string): string => {
    const person = personOf(uid);
    const m = memberships.find((x) => x.person_id === person && x.structure_id === labOf(lab));
    if (!m) throw new Error(`demo follow-up: ${uid} has no membership in ${lab}`);
    return m.id;
  };

  for (const f of data.followers) {
    await trx.insertInto('lab_follower').values({ username: data.visitor, structure_id: labOf(f.lab), role: f.role, added_by: 'equipe-druid' }).execute();
  }

  for (const m of data.memberships) {
    const id = membershipOf(m.uid, m.lab);
    const set: Record<string, unknown> = {};
    if (m.type === null) set.type = null;
    if (m.startDate !== undefined) set.start_date = m.startDate;
    if (m.noTeam) set.team_labels = sql`'{}'::text[]`;
    if (m.confirmation) Object.assign(set, { confirmed_on: m.confirmation.on, confirmed_source: m.confirmation.source, confirmed_by: m.confirmation.by });
    if (Object.keys(set).length) await trx.updateTable('membership').set(set as any).where('id', '=', id).execute();
    if (m.noTeam) await trx.deleteFrom('membership_team').where('membership_id', '=', id).execute();
  }
  for (const p of data.persons) {
    const set: Record<string, unknown> = {};
    if (p.employmentStart) set.employment_start = p.employmentStart;
    if (p.noEmployer) set.employer_id = null;
    await trx.updateTable('person').set(set as any).where('id', '=', personOf(p.uid)).execute();
  }
  for (const u of data.unknown) {
    await trx.insertInto('membership_unknown').values({ membership_id: membershipOf(u.uid, u.lab), field: u.field, set_by: data.visitor, set_at: new Date(u.at) }).execute();
  }

  for (const t of data.tasks) {
    const person = personOf(t.uid);
    const membership = memberships.find((x) => x.person_id === person && x.structure_id === labOf(t.lab));
    const { id } = await trx.insertInto('task').values({
      type: t.type, base: t.base, channel: t.channel, title: t.title, description: t.description, status: t.status, origin: t.origin, key: t.key,
      lab: t.lab, uid: t.uid, person_name: t.personName, person_id: person, membership_id: membership?.id ?? null,
      created_at: new Date(t.createdAt), created_by: t.createdBy, taken_by: t.takenBy, taken_at: t.takenAt ? new Date(t.takenAt) : null,
      waiting_reason: t.waitingReason, done_by: t.doneBy, done_at: t.doneAt ? new Date(t.doneAt) : null, resolution: t.resolution,
      verified_at: t.verifiedAt ? new Date(t.verifiedAt) : null, updated_at: new Date(t.events[t.events.length - 1].at),
    }).returning('id').executeTakeFirstOrThrow();
    for (const e of t.events) {
      await trx.insertInto('task_event').values({ task_id: id, at: new Date(e.at), author: e.author, action: e.action, detail: e.detail }).execute();
    }
  }

  // Identifiers of the records, for the candidates accepted (the value the record carries since).
  const identifiers = await trx.selectFrom('person_identifier').select(['person_id', 'scheme', 'value']).where('is_primary', '=', true).execute();
  const SCHEME = { orcid: 'orcid', hal: 'idhal', openalex: 'openalex' } as const;
  for (const d of data.decisions) {
    const person = personOf(d.uid);
    const value = d.candidate === 'record'
      ? identifiers.find((i) => i.person_id === person && i.scheme === SCHEME[d.source])?.value
      : d.candidate;
    if (!value) throw new Error(`demo follow-up: ${d.uid} has no ${d.source} identifier to accept`);
    const decidedAt = new Date(d.decidedAt);
    await trx.insertInto('alignment_candidate').values({
      person_id: person, source: d.source, candidate_id: value, decision: d.decision, decided_at: decidedAt, decided_by: data.visitor,
      applied: d.decision === 'Validé', applied_on: d.decision === 'Validé' ? d.decidedAt.slice(0, 10) : null,
      pushed_on: d.decidedAt.slice(0, 10), created_at: decidedAt,
    }).execute();
  }

  for (const t of data.defences) {
    await trx.updateTable('person_thesis').set({ status: 'defended', defended_on: t.defendedOn }).where('person_id', '=', personOf(t.uid)).execute();
  }

  return {
    lab_follower: data.followers.length, follow_up_task: data.tasks.length,
    follow_up_task_event: data.tasks.reduce((n, t) => n + t.events.length, 0), membership_edited: data.memberships.length,
    membership_unknown: data.unknown.length, alignment_decided: data.decisions.length,
  };
};
