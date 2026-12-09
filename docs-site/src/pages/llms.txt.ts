// /llms.txt (https://llmstxt.org): index of the technical documentation for AI assistants, with the address of the
// Markdown twin of each page. /llms-full.txt holds every page in one file.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { inReadingOrder, markdownHref } from '../lib/markdown';

export const GET: APIRoute = async ({ site }) => {
	const origin = site ? site.origin : '';
	const lines = [
		'# Druid — documentation technique',
		'',
		"> Installer, comprendre, faire évoluer et exploiter Druid, annuaire de la recherche d'un établissement. Code : https://github.com/guillaumegodet/druid",
		'',
	];
	for (const e of inReadingOrder(await getCollection('docs'))) {
		lines.push(`- [${e.data.title}](${origin}${markdownHref(e.id)})${e.data.description ? `: ${e.data.description}` : ''}`);
	}
	return new Response(`${lines.join('\n')}\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
