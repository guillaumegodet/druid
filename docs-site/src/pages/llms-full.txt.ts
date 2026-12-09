// /llms-full.txt: the whole technical documentation in one Markdown file, in reading order.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { inReadingOrder, toMarkdown } from '../lib/markdown';

export const GET: APIRoute = async () =>
	new Response(inReadingOrder(await getCollection('docs')).map(toMarkdown).join('\n---\n\n'), {
		headers: { 'Content-Type': 'text/plain; charset=utf-8' },
	});
