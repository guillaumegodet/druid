#!/usr/bin/env node
// Documentation references of the repository (docs/decisions/0005-depot-public-et-garde.md): a comment, a message or a page
// that cites a document must cite one the repository holds, so that a reader without access to private plans can
// follow it. Fails on:
//   - a path `docs/….md` or `help/….md(x)` (root-relative, or `../`-relative to the citing file) that no tracked file
//     matches — a private plan, or a page renamed or removed since;
//   - a working plan cited by its file name (`plan-….md`): plans are not published;
//   - the name of the private documentation repository.
// Left out: CHANGELOG.md and the applied migrations, which record history and are never rewritten.
//
// Usage: node scripts/docs/check_doc_refs.mjs   (exit code 1 when a reference is broken)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const SKIPPED = [/^CHANGELOG\.md$/, /^db\/migrations\//, /^db\/saas\/migrations\//];
// Files that name the patterns themselves.
const SELF = new Set(['scripts/docs/check_doc_refs.mjs', 'scripts/docs/reference.ts']);
const TEXT = /\.(md|mdx|tsx?|[cm]?js|json|ya?ml|sql|sh|py|po|astro|css|html|ini|toml)$|(^|\/)(Dockerfile|\.gitignore|\.dockerignore)$/;

// A repository path to a page: not preceded by another path segment (src/content/docs/… is a help page path).
const DOC_PATH = /(?<![\w.\/-])((?:\.\.\/)*)((?:docs|help)\/[\w./-]*?\.mdx?)(?![\w-])/g;
const PLAN_FILE = /(?<![\w-])plan-[\w-]+\.md\b/g;
const PRIVATE_REPO = /druid-internal/g;

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const exists = new Set(tracked);

const problems = [];
for (const file of tracked) {
  if (SELF.has(file) || SKIPPED.some((re) => re.test(file)) || !TEXT.test(file)) continue;
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // listed by git but absent from the working tree
  }
  text.split('\n').forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    for (const m of line.matchAll(DOC_PATH)) {
      const target = m[1] ? posix.normalize(posix.join(posix.dirname(file), m[1] + m[2])) : m[2];
      if (!exists.has(target)) problems.push(`${at}: ${m[1]}${m[2]} is not in the repository`);
    }
    for (const m of line.matchAll(PLAN_FILE)) problems.push(`${at}: ${m[0]} is a private working plan`);
    for (const m of line.matchAll(PRIVATE_REPO)) problems.push(`${at}: ${m[0]} is a private repository`);
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(
    `\n${problems.length} broken documentation reference(s). Cite a decision (docs/decisions/) or a domain page` +
      ' (docs/domaines/) instead, or say what the reader needs in the comment itself.',
  );
  process.exit(1);
}
console.log(`check_doc_refs: ${tracked.length} files, every documentation reference resolves`);
