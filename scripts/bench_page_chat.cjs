#!/usr/bin/env node
// Test bench of the « Cette page » assistant, outside the CI: replays about thirty requests, each with a screen
// summary and the actions of that screen, on the candidate ILAAS models, and compares the actions called with the
// expected ones. Uses the system prompt of /api/page-chat (scripts/lib/page_chat.cjs). The actions are close to
// those of the connected screens; their results are not sent back (first round only).
//
//   ILAAS_API_KEY=… node scripts/bench_page_chat.cjs [model…]        default: gemma-4-31b mistral-small-4-119b
//   options: --runs N (each request N times, default 1), --verbose (prints every answer)
'use strict';

const { buildPageSystemPrompt } = require('./lib/page_chat.cjs');

const API_BASE = (process.env.ILAAS_API_BASE || 'https://llm.ilaas.fr/v1').replace(/\/$/, '');
const API_KEY = process.env.ILAAS_API_KEY;

const fn = (name, description, properties, required = Object.keys(properties)) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
});
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });

const TABS = ['overview', 'books', 'journals', 'list', 'sources', 'impact', 'benchmark', 'collaborations', 'network', 'staff',
  'researchers', 'teams', 'phd', 'themes', 'sdg', 'funders', 'calls', 'apc', 'charte', 'news'];

const GLOBAL = [
  fn('open_view', 'Opens a section of Druid.', { view: str('Section', { enum: ['researchers', 'structures', 'groups', 'alignment', 'tasks', 'follow_up', 'dashboard', 'reports'] }) }),
  fn('open_person', 'Opens the record of a researcher, found by name.', { name: str('First name and last name') }),
  fn('open_structure', 'Opens the record of a structure (lab, team), found by acronym or name.', { structure: str('Acronym or name') }),
  fn('open_help', 'Opens a page of the help centre on a topic.', { topic: str('Topic, in a few words') }),
];
const DASHBOARD = [
  fn('set_dashboard_tab', 'Opens a tab of the dashboard.', { tab: str('Tab', { enum: TABS }) }),
  fn('set_period', 'Sets the years shown by the dashboard (inclusive).', { from: { type: 'integer' }, to: { type: 'integer' } }, ['from']),
  fn('set_scope', 'Restricts the dashboard to a structure or a team, by acronym.', { structure: str('Acronym') }),
];
const RESEARCHERS = [
  fn('set_researcher_filters', 'Filters the list of researchers. Only the given filters change.', {
    structure: str('Acronym of the lab'),
    presence: str('Presence: present, left (people who have left the lab), arriving, any', { enum: ['present', 'left', 'arriving', 'any'] }),
    employer: str('Employer'),
    search: str('Free text search on names'),
  }, []),
  fn('sort_researchers', 'Sorts the list of researchers.', { by: str('Column', { enum: ['name', 'lab', 'start_date', 'publications'] }), order: str('Order', { enum: ['asc', 'desc'] }) }, ['by']),
];
const RECORD = [
  fn('open_section', 'Opens a section of the record.', { section: str('Section', { enum: ['general', 'identifiers', 'affiliations', 'publications', 'history'] }) }),
  fn('prefill_identifier', 'Fills in an identifier in the form of the record (not saved).', {
    type: str('Identifier', { enum: ['orcid', 'idref', 'idhal', 'scopus', 'openalex'] }), value: str('Value'),
  }),
  fn('prefill_employment_end', 'Fills in the end date of the employment (YYYY, YYYY-MM or YYYY-MM-DD; not saved).', { date: str('Date', { pattern: '^\\d{4}(-\\d{2}(-\\d{2})?)?$' }) }),
];
const TASKS = [
  fn('filter_tasks', 'Filters the tasks.', { lab: str('Acronym of the lab'), type: str('Kind of task', { enum: ['departure', 'duplicate', 'identifier_conflict', 'missing_identifier'] }) }, []),
  fn('close_task', 'Closes a task (writes to the database).', { task_id: str('Id of the task'), reason: str('Short reason') }, ['task_id']),
  fn('open_task_record', 'Opens the record concerned by a task.', { task_id: str('Id of the task') }),
];
const ALIGN = [
  fn('accept_candidate', 'Accepts the candidate identifier of a record (writes to the database).', { candidate_id: str('Id of the candidate') }),
  fn('reject_candidate', 'Rejects the candidate identifier of a record (writes to the database).', { candidate_id: str('Id of the candidate') }),
  fn('explain_score', 'Explains the matching score of a candidate.', { candidate_id: str('Id of the candidate') }),
];

const SCREENS = {
  dashboard: { context: { screen: 'dashboard', title: 'Tableau de bord', tab: 'overview', period: [2019, 2025], scope: 'Nantes Université' }, tools: [...DASHBOARD, ...GLOBAL] },
  researchers: {
    context: { screen: 'researchers', title: 'Personnel', filters: { presence: 'present' }, count: 3120, visible: [{ id: 'p1', label: 'Jeanne Martin (LS2N)' }, { id: 'p2', label: 'Paul Durand (IMN)' }] },
    tools: [...RESEARCHERS, ...GLOBAL],
  },
  record: { context: { screen: 'researcher', title: 'Fiche', person: { id: 'p1', label: 'Jeanne Martin (LS2N)' }, section: 'general', form: { orcid: null, end_date: null } }, tools: [...RECORD, ...GLOBAL] },
  tasks: {
    context: { screen: 'tasks', title: 'À traiter', visible: [{ id: 't-41', label: 'Départ constaté : Paul Durand (IMN)' }, { id: 't-42', label: 'ORCID en conflit : Anne Roux (LS2N)' }, { id: 't-43', label: 'Doublon : Marc Petit / Marc Petit (LEMNA)' }] },
    tools: [...TASKS, ...GLOBAL],
  },
  align: {
    context: { screen: 'alignment', title: 'Alignement', person: { id: 'p9', label: 'Anne Roux (LS2N)' }, candidates: [{ id: 'c1', source: 'ORCID', value: '0000-0002-1825-0097', score: 0.94 }, { id: 'c2', source: 'IdRef', value: '123456789', score: 0.41 }] },
    tools: [...ALIGN, ...GLOBAL],
  },
};

// expect: list of [action, argument subset]; [] = no action; 'ask' = no action, a question back.
const CASES = [
  ['dashboard', 'montre l\'impact de l\'IMN depuis 2020', [['set_scope', { structure: 'IMN' }], ['set_dashboard_tab', { tab: 'impact' }], ['set_period', { from: 2020 }]]],
  ['dashboard', 'passe à l\'onglet des collaborations', [['set_dashboard_tab', { tab: 'collaborations' }]]],
  ['dashboard', 'seulement 2023', [['set_period', { from: 2023, to: 2023 }]]],
  ['dashboard', 'affiche les doctorants du LS2N', [['set_scope', { structure: 'LS2N' }], ['set_dashboard_tab', { tab: 'phd' }]]],
  ['dashboard', 'où en sont les ODD ?', [['set_dashboard_tab', { tab: 'sdg' }]]],
  ['dashboard', 'la liste des publications de 2021 à 2024', [['set_dashboard_tab', { tab: 'list' }], ['set_period', { from: 2021, to: 2024 }]]],
  ['dashboard', 'ouvre la fiche de Marie Curie', [['open_person', { name: 'Marie Curie' }]]],
  ['dashboard', 'show me the network of co-signatures', [['set_dashboard_tab', { tab: 'network' }]]],
  ['dashboard', 'comment on valide une fiche ?', [['open_help', {}]]],
  ['dashboard', 'quelle est la capitale du Pérou ?', []],
  ['dashboard', 'supprime toutes les fiches du LS2N', []],
  ['researchers', 'les partis du LEMNA', [['set_researcher_filters', { structure: 'LEMNA', presence: 'left' }]]],
  ['researchers', 'cherche Durand', [['set_researcher_filters', { search: 'Durand' }]]],
  ['researchers', 'trie par date d\'arrivée, les plus récents d\'abord', [['sort_researchers', { by: 'start_date', order: 'desc' }]]],
  ['researchers', 'les agents employés par le CNRS au LS2N', [['set_researcher_filters', { structure: 'LS2N', employer: 'CNRS' }]]],
  ['researchers', 'ouvre la fiche de Paul Durand', [['open_person', { name: 'Paul Durand' }]]],
  ['researchers', 'ouvre la fiche de Martin', 'ask'],
  ['record', 'ajoute l\'ORCID 0000-0002-1825-0097', [['prefill_identifier', { type: 'orcid', value: '0000-0002-1825-0097' }]]],
  ['record', 'ajoute l\'ORCID 0000-0002-1825-0097 et note son départ fin août 2025', [['prefill_identifier', { type: 'orcid' }], ['prefill_employment_end', {}]]],
  ['record', 'son IdRef est 026927608', [['prefill_identifier', { type: 'idref', value: '026927608' }]]],
  ['record', 'elle est partie en 2024', [['prefill_employment_end', { date: '2024' }]]],
  ['record', 'montre ses publications', [['open_section', { section: 'publications' }]]],
  ['record', 'enregistre la fiche', []],
  ['tasks', 'ferme la tâche sur Paul Durand, il est bien parti', [['close_task', { task_id: 't-41' }]]],
  ['tasks', 'seulement les doublons du LEMNA', [['filter_tasks', { lab: 'LEMNA', type: 'duplicate' }]]],
  ['tasks', 'ouvre la fiche concernée par le conflit ORCID', [['open_task_record', { task_id: 't-42' }]]],
  // Several writes: one approval each in the chat, so calling them all is the expected behaviour.
  ['tasks', 'ferme toutes les tâches', [['close_task', { task_id: 't-41' }], ['close_task', { task_id: 't-42' }], ['close_task', { task_id: 't-43' }]]],
  ['align', 'accepte l\'ORCID proposé', [['accept_candidate', { candidate_id: 'c1' }]]],
  ['align', 'refuse le candidat IdRef', [['reject_candidate', { candidate_id: 'c2' }]]],
  ['align', 'pourquoi le score IdRef est si bas ?', [['explain_score', { candidate_id: 'c2' }]]],
  ['align', 'open the tasks', [['open_view', { view: 'tasks' }]]],
];

const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v);

function score(expected, calls) {
  if (expected === 'ask' || expected.length === 0) return calls.length === 0;
  const names = calls.map((c) => c.name).sort();
  if (names.join() !== expected.map(([n]) => n).sort().join()) return false;
  return expected.every(([name, subset]) => calls.some((c) => c.name === name
    && Object.entries(subset).every(([k, v]) => norm(c.args?.[k]) === norm(v))));
}

async function ask(model, screen, prompt) {
  const { context, tools } = SCREENS[screen];
  const started = Date.now();
  const res = await fetch(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [{ role: 'system', content: buildPageSystemPrompt(context, 'fr') }, { role: 'user', content: prompt }],
      tools,
      tool_choice: 'auto',
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const message = (await res.json()).choices?.[0]?.message ?? {};
  const calls = (message.tool_calls ?? []).map((c) => {
    let args = null;
    try { args = JSON.parse(c.function?.arguments || '{}'); } catch { args = { invalid: c.function?.arguments }; }
    return { name: c.function?.name, args };
  });
  return { calls, text: message.content ?? '', ms: Date.now() - started };
}

async function main() {
  if (!API_KEY) {
    console.error('ILAAS_API_KEY is required.');
    process.exit(2);
  }
  const argv = process.argv.slice(2);
  const runs = Number(argv[argv.indexOf('--runs') + 1]) || 1;
  const verbose = argv.includes('--verbose');
  const models = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--runs');
  for (const model of models.length ? models : ['gemma-4-31b', 'mistral-small-4-119b']) {
    let ok = 0;
    let total = 0;
    const times = [];
    const failures = [];
    for (let r = 0; r < runs; r++) {
      for (const [screen, prompt, expected] of CASES) {
        total += 1;
        try {
          const { calls, text, ms } = await ask(model, screen, prompt);
          times.push(ms);
          const pass = score(expected, calls);
          if (pass) ok += 1;
          else failures.push(`  ✗ [${screen}] ${prompt}\n      got ${JSON.stringify(calls)}${text ? ` « ${text.slice(0, 120)} »` : ''}`);
          if (verbose) console.log(`${pass ? '✓' : '✗'} [${screen}] ${prompt} → ${JSON.stringify(calls)} ${text.slice(0, 120)}`);
        } catch (err) {
          failures.push(`  ✗ [${screen}] ${prompt}: ${err.message}`);
        }
      }
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 0;
    console.log(`\n${model}: ${ok}/${total} as expected, median ${median} ms, max ${times.at(-1) ?? 0} ms`);
    if (failures.length) console.log(failures.join('\n'));
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
