#!/usr/bin/env node
// Design-token guard: counts, in the interface code, the styling patterns that the semantic colors of
// index.css and the shared components replace, and fails when a count grows past its baseline.
//
// Usage:
//   node scripts/tests/check_design_tokens.cjs            compare with the baseline (exit 1 if a count grew)
//   node scripts/tests/check_design_tokens.cjs --list X   print every occurrence of counter X as `file:line`
//   node scripts/tests/check_design_tokens.cjs --update   rewrite the baseline with the current counts
//
// The baseline (scripts/tests/design-tokens-baseline.json) only goes down: a PR that removes occurrences
// lowers it with --update. A count of zero stays at zero.
//
// Counters:
//   hexColor            arbitrary color such as text-[#b23b3b]: use a semantic color (text-destructive…)
//   rgbaColor           arbitrary rgba() color such as bg-[rgba(46,160,102,.16)]
//   pixelFontSize       arbitrary size such as text-[13px]
//   hardcodedOverlay    `fixed inset-0`: a home-made modal or overlay, to replace by the shared Dialog
//   nativeDialog        confirm() / alert(): use askConfirm() / showNotice() (lib/confirm.ts) instead
//   gluedInterpolation  a class glued to a template interpolation, such as `pr-8${x}` or `bg-${color}`:
//                       Tailwind's scanner cannot see it, so the class is missing from the CSS
//
// Scanned: tracked .ts/.tsx files of the interface (root, components/, hooks/, lib/), tests excluded,
// and components/ui/ excluded (the shared components are where these patterns are allowed).

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const BASELINE = path.join(__dirname, 'design-tokens-baseline.json');

const COUNTERS = {
  hexColor: /-\[#[0-9a-fA-F]{3,8}\]/g,
  rgbaColor: /-\[rgba?\(/g,
  pixelFontSize: /\btext-\[\d+(?:\.\d+)?px\]/g,
  hardcodedOverlay: /\bfixed inset-0\b/g,
  nativeDialog: /(?<![\w$.])(?:window\.)?(?:confirm|alert)\s*\(/g,
};

function listFiles() {
  const out = execSync('git ls-files -z -- "*.ts" "*.tsx"', { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter((f) =>
    f &&
    (/^(components|hooks|lib)\//.test(f) || !f.includes('/')) &&
    !f.startsWith('components/ui/') &&
    !/(^|\/)__tests__\/|\.test\.tsx?$|\.d\.ts$/.test(f));
}

// Positions of classes glued to an interpolation inside className={`…`} templates: the character
// before `${`, at the template's own level, is part of a class name.
function gluedInterpolations(src) {
  const hits = [];
  const start = /className=\{`/g;
  let m;
  while ((m = start.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 0;
    for (; i < src.length; i++) {
      const c = src[i];
      if (depth === 0 && c === '`') break;
      if (c === '$' && src[i + 1] === '{') {
        if (depth === 0 && /[\w\]-]/.test(src[i - 1])) hits.push(i);
        depth++;
        i++;
      } else if (depth > 0 && c === '{') depth++;
      else if (depth > 0 && c === '}') depth--;
    }
    start.lastIndex = i + 1;
  }
  return hits;
}

// Same text with its comments blanked out (line breaks kept, so positions still give the right line):
// a comment saying "confirm (same person)" is not a call. Naive about strings, which is enough here.
const withoutComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\/|(?<![:'"`\\])\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' '));

// Counters about code, not prose: matched on the text without its comments
const CODE_ONLY = new Set(['nativeDialog']);

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

function scan() {
  const counts = Object.fromEntries([...Object.keys(COUNTERS), 'gluedInterpolation'].map((k) => [k, 0]));
  const where = Object.fromEntries(Object.keys(counts).map((k) => [k, []]));
  for (const file of listFiles()) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const code = withoutComments(src);
    for (const [name, re] of Object.entries(COUNTERS)) {
      for (const hit of (CODE_ONLY.has(name) ? code : src).matchAll(re)) {
        counts[name]++;
        where[name].push(`${file}:${lineOf(src, hit.index)}`);
      }
    }
    for (const index of gluedInterpolations(src)) {
      counts.gluedInterpolation++;
      where.gluedInterpolation.push(`${file}:${lineOf(src, index)}`);
    }
  }
  return { counts, where };
}

function main() {
  const args = process.argv.slice(2);
  const { counts, where } = scan();

  const listIndex = args.indexOf('--list');
  if (listIndex >= 0) {
    const name = args[listIndex + 1];
    if (!where[name]) {
      console.error(`Unknown counter "${name}". Counters: ${Object.keys(where).join(', ')}`);
      process.exit(2);
    }
    for (const line of where[name]) console.log(line);
    return;
  }

  if (args.includes('--update')) {
    fs.writeFileSync(BASELINE, JSON.stringify(counts, null, 2) + '\n');
    console.log(`check_design_tokens: baseline written (${BASELINE})`);
    return;
  }

  const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  const grown = [];
  const lowered = [];
  for (const [name, count] of Object.entries(counts)) {
    const max = baseline[name] ?? 0;
    if (count > max) grown.push(`${name}: ${count} (baseline ${max})`);
    else if (count < max) lowered.push(`${name}: ${count} (baseline ${max})`);
  }
  if (grown.length) {
    console.error('check_design_tokens: counts above the baseline');
    for (const line of grown) console.error(`  ${line}`);
    console.error('Use the semantic colors of index.css and the shared components instead;');
    console.error('`node scripts/tests/check_design_tokens.cjs --list <counter>` shows where they are.');
    process.exit(1);
  }
  if (lowered.length) {
    console.log('check_design_tokens: counts below the baseline, lower it with --update:');
    for (const line of lowered) console.log(`  ${line}`);
  }
}

main();
