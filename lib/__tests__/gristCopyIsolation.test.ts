// The nightly copy to Grist is the last use of Grist and must stay removable in one go (druid-internal
// docs/plan-retrait-grist.md, lot 6): nothing but its script (and its tests) imports lib/gristCopy/.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const SCANNED = ['lib', 'scripts', 'components', 'functions', 'hooks', 'server.cjs', 'App.tsx', 'index.tsx'];
const SKIPPED_DIRS = new Set(['node_modules', '.build', '_generated', 'dist']);
const ALLOWED = new Set(['scripts/copy_pg_to_grist.ts', 'lib/__tests__/gristCopy.test.ts', 'lib/__tests__/gristCopyIsolation.test.ts']);
const SOURCE = /\.(c|m)?(j|t)sx?$/;
const IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"][^'"]*gristCopy(?:\/[^'"]*)?['"]/;

function* files(path: string): Generator<string> {
  let st;
  try { st = statSync(path); } catch { return; }
  if (st.isFile()) { if (SOURCE.test(path)) yield path; return; }
  for (const name of readdirSync(path)) if (!SKIPPED_DIRS.has(name)) yield* files(join(path, name));
}

describe('lib/gristCopy/ isolation', () => {
  it('is imported by the copy script only', () => {
    const importers = SCANNED.flatMap((p) => [...files(join(ROOT, p))])
      .map((f) => relative(ROOT, f).split('\\').join('/'))
      .filter((f) => !f.startsWith('lib/gristCopy/') && !ALLOWED.has(f))
      .filter((f) => IMPORT.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(importers).toEqual([]);
  });

  it('detects an import (the rule is not empty)', () => {
    expect(IMPORT.test("import { x } from '../gristCopy/plan';")).toBe(true);
    expect(IMPORT.test("const c = await import('../../lib/gristCopy/client');")).toBe(true);
    expect(IMPORT.test("// see lib/gristCopy/plan.ts")).toBe(false);
  });
});
