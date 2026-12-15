// Fictitious « Mon suivi » of the public demo (lib/seed/demoFollowUp.ts): every card of both audiences has work in the
// labs the visitor follows, the tasks are valid, the dates stay relative to the day of the seed, and nothing names a
// researcher missing from demo-data.mjs.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { DEMO_VISITOR, demoFollowUp, type DemoFollowUpRow } from '../seed/demoFollowUp';
import { audienceOfTaskType, familyOfTaskType } from '../../scripts/lib/follow_up.mjs';
import { FAMILIES_BY_AUDIENCE } from '../followUpView';

const schema = createRequire(import.meta.url)('../../scripts/lib/tasks_schema.cjs');
const TODAY = '2026-12-15';
const rows = async () => ((await import('../../instances/demo/demo-data.mjs')).buildResearchers() as unknown as DemoFollowUpRow[]);
const daysAgo = (iso: string) => (Date.parse(`${TODAY}T23:59:59Z`) - Date.parse(iso)) / (24 * 3600 * 1000);
const OPEN = new Set(['a_faire', 'en_cours', 'en_attente']);

describe('demoFollowUp', () => {
  it('gives every card of the audiences the visitor holds work, in the labs it follows', async () => {
    const data = demoFollowUp(await rows(), TODAY);
    expect(data.visitor).toBe(DEMO_VISITOR);
    const rolesOf = (lab: string) => data.followers.filter((f) => f.lab === lab).map((f) => f.role);
    expect([rolesOf('LIRA'), rolesOf('BIOS'), rolesOf('LMD')]).toEqual([['management', 'identifiers'], ['management'], ['identifiers']]);

    const seen = (audience: 'management' | 'identifiers') => new Set(data.tasks
      .filter((t) => OPEN.has(t.status) && rolesOf(t.lab).includes(audience) && audienceOfTaskType(t.type) === audience)
      .map((t) => familyOfTaskType(t.type)));
    // Arrivals come from the LDAP and the alignment families from the caches: not tasks.
    const taskFamilies = (audience: 'management' | 'identifiers') => FAMILIES_BY_AUDIENCE[audience].filter((f) => !['arrivals', 'proposed', 'review'].includes(f));
    for (const audience of ['management', 'identifiers'] as const) {
      expect([...seen(audience)].sort()).toEqual([...taskFamilies(audience)].sort());
    }
    // Tasks the visitor does not see: another audience of a lab it follows, and the central team's.
    expect(data.tasks.some((t) => t.lab === 'BIOS' && familyOfTaskType(t.type) === 'contact')).toBe(true);
    expect(data.tasks.some((t) => familyOfTaskType(t.type) === 'central')).toBe(true);
  });

  it('writes valid tasks: known types, their base and channel, a thread that starts with the creation', async () => {
    const data = demoFollowUp(await rows(), TODAY);
    for (const t of data.tasks) {
      expect(schema.TASK_TYPES[t.type], t.type).toBeDefined();
      expect([t.base, t.channel]).toEqual([schema.TASK_TYPES[t.type].base, schema.TASK_TYPES[t.type].canal]);
      expect(schema.STATUSES).toContain(t.status);
      expect(t.title.startsWith(schema.TITLES_FR[t.type])).toBe(true);
      expect(t.events[0].action).toBe('creation');
      expect(t.events.map((e) => e.at)).toEqual([...t.events.map((e) => e.at)].sort());
      for (const e of t.events) expect(schema.EVENT_ACTIONS).toContain(e.action);
      expect(!!t.doneAt).toBe(!OPEN.has(t.status));
      if (t.status === 'en_attente') expect(t.waitingReason).toBeTruthy();
    }
    // The « new doctor » action reads the defence date in the description.
    const doctor = data.tasks.find((t) => t.type === 'annuaire_doctorant_docteur')!;
    expect(doctor.description).toMatch(/soutenue le \d{2}\/\d{2}\/\d{4}/);
    expect(data.defences).toEqual([{ uid: doctor.uid, defendedOn: '2026-11-20' }]);
  });

  it('keeps the dates relative to the day of the seed', async () => {
    const data = demoFollowUp(await rows(), TODAY);
    const settled = data.tasks.filter((t) => !OPEN.has(t.status));
    expect(settled.filter((t) => daysAgo(t.doneAt!) <= 30).length).toBeGreaterThanOrEqual(6);
    expect(settled.some((t) => daysAgo(t.doneAt!) > 30)).toBe(true);
    for (const d of data.decisions) expect(daysAgo(d.decidedAt)).toBeLessThanOrEqual(30);
    // Recent arrivals (less than a year): the person's employment starts the same day.
    const arrivals = data.persons.filter((p) => p.employmentStart);
    expect(arrivals).toHaveLength(3);
    for (const p of arrivals) expect(daysAgo(p.employmentStart!)).toBeLessThan(365);
    expect(data.memberships.find((m) => m.uid === 'pasquier-a')).toMatchObject({ startDate: arrivals[0].employmentStart, type: null, noTeam: true });
    // Confirmations: recent ones (the last 30 days), and some older than 18 months (to confirm again).
    const confirmed = data.memberships.filter((m) => m.confirmation).map((m) => daysAgo(m.confirmation!.on));
    expect(confirmed.some((d) => d <= 30)).toBe(true);
    expect(confirmed.some((d) => d > 18 * 31)).toBe(true);
    // Deterministic for a day.
    expect(demoFollowUp(await rows(), TODAY)).toEqual(data);
  });

  it('refuses a researcher missing from the data file', async () => {
    const all = await rows();
    expect(() => demoFollowUp(all.filter((r) => r.uid_dyna !== 'pasquier-a'), TODAY)).toThrow(/pasquier-a/);
  });
});
