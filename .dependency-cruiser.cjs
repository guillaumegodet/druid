// Architecture rules checked by `npm run lint:health` (CONTRIBUTING.md, « Santé du code »).
// Known cycles are listed in .dependency-cruiser-known-violations.json: they are tolerated until they are broken,
// a new one fails the CI. Regenerate that file only to shrink it (npm run lint:deps:baseline).
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Import cycle, type-only imports included: move the shared types to a module both sides import.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'ui-not-server',
      severity: 'error',
      comment: 'The front end talks to the server over HTTP only: no import of server/, functions/ or scripts/.',
      from: { path: '^(components|hooks)/|^(App|index)\\.tsx$' },
      to: { path: '^(server|functions|scripts)/|^server\\.cjs$' },
    },
    {
      name: 'lib-not-ui',
      severity: 'error',
      comment:
        'lib/ is shared by the front end, the server and the scripts: it must not import React components or hooks ' +
        '(its tests may, they test the components too).',
      from: { path: '^lib/', pathNot: '^lib/__tests__/' },
      to: { path: '^(components|hooks)/|^App\\.tsx$' },
    },
    {
      name: 'server-not-ui',
      severity: 'error',
      comment: 'The server, the Pages Functions and the scripts must not import React components or hooks.',
      from: { path: '^(server|functions|scripts)/|^server\\.cjs$' },
      to: { path: '^(components|hooks)/|^App\\.tsx$' },
    },
    {
      name: 'ui-kit-generic',
      severity: 'error',
      comment:
        'components/ui/ holds the generic components of the design system (CONTRIBUTING.md, « Couleurs et composants »): ' +
        'no business module, only lib/utils.ts and its own files.',
      from: { path: '^components/ui/' },
      to: { path: '^(components|hooks|lib)/|^App\\.tsx$', pathNot: '^components/ui/|^lib/utils\\.ts$' },
    },
    {
      name: 'grist-copy-isolated',
      severity: 'error',
      comment:
        'The nightly copy to Grist must stay removable in one go (docs/decisions/0001-postgresql-seul-stockage.md): ' +
        'only its script and its tests import lib/gristCopy/.',
      from: { pathNot: '^lib/gristCopy/|^scripts/copy_pg_to_grist\\.ts$|^lib/__tests__/gristCopy\\.test\\.ts$' },
      to: { path: '^lib/gristCopy/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|help|docs-site|dist|public|locales|instances)/|^scripts/\\.build/' },
    tsConfig: { fileName: 'tsconfig.json' },
    // Without it, `import type` edges are dropped and most cycles go unseen.
    tsPreCompilationDeps: true,
    reporterOptions: { text: { highlightFocused: true } },
  },
};
