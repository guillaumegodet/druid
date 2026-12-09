#!/usr/bin/env node
// Broken-link check of the built site, after `astro build` (same check as ../help/scripts/check-links.mjs, with the
// base path of GitHub Pages): every internal link of every page of dist/ must point to an existing page and, when it
// has one, to an existing anchor. A broken link fails the build, hence the CI. Links to GitHub are made only to files
// git tracks (plugins/remarkRepoLinks.mjs); other external links are not checked.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname;
const BASE = (process.env.DOCS_SITE_BASE ?? '/druid').replace(/\/$/, '');

const htmlFiles = (dir) =>
	readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return name === '_astro' || name === 'pagefind' ? [] : htmlFiles(path);
		return name.endsWith('.html') ? [path] : [];
	});

const idCache = new Map();
const idsOf = (file) => {
	if (!idCache.has(file)) {
		idCache.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
	}
	return idCache.get(file);
};

/** dist file served for a site path, or null. */
const targetFile = (sitePath) => {
	let clean = decodeURIComponent(sitePath.split('?')[0]);
	if (BASE) {
		if (clean !== BASE && !clean.startsWith(`${BASE}/`)) return null;
		clean = clean.slice(BASE.length) || '/';
	}
	const candidates = clean.endsWith('/') ? [join(DIST, clean, 'index.html')] : [join(DIST, clean), join(DIST, clean, 'index.html')];
	return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
};

const errors = [];
const pages = htmlFiles(DIST);
for (const page of pages) {
	const html = readFileSync(page, 'utf8');
	for (const [, href] of html.matchAll(/<a\s[^>]*?href="([^"]*)"/g)) {
		if (!href.startsWith('/') && !href.startsWith('#')) continue;
		if (href.startsWith('//') || href === '#' || href === '#_top') continue;
		const [path, anchor] = href.split('#');
		const file = path ? targetFile(path) : page;
		if (!file) {
			errors.push(`${relative(DIST, page)} → ${href} : page not found`);
			continue;
		}
		if (anchor && file.endsWith('.html') && !idsOf(file).has(decodeURIComponent(anchor))) {
			errors.push(`${relative(DIST, page)} → ${href} : anchor not found`);
		}
	}
}

if (errors.length) {
	console.error(`check-links: ${errors.length} broken internal link(s)\n  ${[...new Set(errors)].join('\n  ')}`);
	process.exit(1);
}
console.log(`check-links: ${pages.length} pages, no broken internal link`);
