#!/usr/bin/env node
// Checks the pages of ../docs before the build (plan-documentation-technique, § 2 bis):
// - every page has a front matter with a `title` (Starlight needs it; GitHub shows it as a small table);
// - the body does not start with a `#` title: Starlight writes the title itself, it would appear twice;
// - a published page (not `draft: true`) holds no placeholder: no page announces content it does not have.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DOCS = new URL('../../docs/', import.meta.url).pathname;
const PLACEHOLDER = /\b(TODO|TBD|WIP|FIXME)\b|coming soon|work in progress|page à venir|à compléter|à rédiger/i;

const pages = (dir) =>
	readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? pages(p) : name.endsWith('.md') ? [p] : [];
	});

const errors = [];
const files = pages(DOCS);
for (const file of files) {
	const rel = relative(DOCS, file);
	const text = readFileSync(file, 'utf8');
	const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
	if (!fm) {
		errors.push(`${rel}: no front matter (--- title: … ---)`);
		continue;
	}
	if (!/^title:\s*\S/m.test(fm[1])) errors.push(`${rel}: front matter without a title`);
	const body = text.slice(fm[0].length);
	if (/^\s*#\s/.test(body)) errors.push(`${rel}: starts with a # title (the site writes the title from the front matter)`);
	if (/^draft:\s*true\s*$/m.test(fm[1])) continue;
	body.split('\n').forEach((line, i) => {
		// Code blocks and inline code may quote such words (a grep, a commit type): only prose is checked.
		const prose = line.replace(/`[^`]*`/g, '');
		if (PLACEHOLDER.test(prose)) errors.push(`${rel}:${i + 1 + fm[0].split('\n').length - 1}: placeholder in a published page: ${line.trim()}`);
	});
}

if (errors.length) {
	console.error(`check-pages: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
	process.exit(1);
}
console.log(`check-pages: ${files.length} pages, front matter and content OK`);
