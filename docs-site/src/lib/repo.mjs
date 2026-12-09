// Facts about the repository the site is built from, shared by astro.config.mjs, the remark plugins, the content
// config and the components: where the pages live, how a page file maps to its slug, which files git tracks (only
// those get a GitHub link), and the version and commit shown in the footer.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Root of the Druid repository: the parent of docs-site/, where npm runs the build. Not derived from import.meta.url,
 * which points into dist/ once a component importing this module is bundled.
 */
export const REPO_ROOT = path.resolve(process.env.DOCS_REPO_ROOT || path.join(process.cwd(), '..'));
/** The pages of the site: Markdown files of docs/, readable on GitHub as they are. */
export const DOCS_DIR = path.join(REPO_ROOT, 'docs');

export const REPO_URL = 'https://github.com/guillaumegodet/druid';
/** Public address of the site and its base path (GitHub Pages of the repository). */
export const SITE = process.env.DOCS_SITE_URL || 'https://guillaumegodet.github.io';
export const BASE = (process.env.DOCS_SITE_BASE ?? '/druid').replace(/\/$/, '');
export const HELP_URL = 'https://druid-aide.guillaumegodet.workers.dev';

const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

/** Commit the site is built from: links to the code point at it, so they do not drift when the code changes. */
export const COMMIT = process.env.GITHUB_SHA || git('rev-parse', 'HEAD') || 'main';
export const VERSION = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;
export const BUILT_AT = new Date().toISOString().slice(0, 10);

/**
 * Slug of a page from its path under docs/: `README.md` is the index of its folder, the rest loses `.md`.
 * Used as the entry id (content.config.ts), hence as the URL, and by the link rewriting.
 */
export const slugOf = (relPath) => {
  const p = relPath.split(path.sep).join('/').replace(/\.md$/i, '');
  if (p === 'README') return 'index';
  return p.replace(/\/README$/, '').toLowerCase();
};

/** URL of a page of the site from its slug (with the base path). */
export const pageUrl = (slug, hash = '') => `${BASE}/${slug === 'index' ? '' : `${slug}/`}${hash ? `#${hash}` : ''}`;

let tracked = null;
/** Files and folders git tracks, relative to the repository root ('/'-separated); empty without git. */
export const trackedPaths = () => {
  if (tracked) return tracked;
  const files = git('ls-files').split('\n').filter(Boolean);
  const dirs = new Set();
  for (const f of files) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
  }
  tracked = { files: new Set(files), dirs };
  return tracked;
};

/** GitHub URL of a tracked file or folder at the commit of the build, or null when git does not track it. */
export const githubUrl = (repoPath, line) => {
  const clean = repoPath.replace(/\/$/, '');
  const { files, dirs } = trackedPaths();
  const kind = files.has(clean) ? 'blob' : dirs.has(clean) ? 'tree' : null;
  if (!kind) return null;
  return `${REPO_URL}/${kind}/${COMMIT}/${clean}${line && kind === 'blob' ? `#L${line}` : ''}`;
};

let commitDates = null;
/**
 * Date of the last commit that changed a page of docs/ (path relative to the repository root), or undefined.
 * Starlight only dates the pages of its own src/content/docs: the pages read from ../docs get their date here.
 */
export const lastCommitDate = (repoPath) => {
  if (!commitDates) {
    commitDates = new Map();
    let date = null;
    for (const line of git('log', '--format=t:%ct', '--name-only', '--', 'docs').split('\n')) {
      if (line.startsWith('t:')) date = new Date(Number(line.slice(2)) * 1000);
      else if (line && date && !commitDates.has(line)) commitDates.set(line, date);
    }
  }
  return commitDates.get(repoPath.split(path.sep).join('/'));
};
