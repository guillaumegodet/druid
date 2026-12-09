// The pages are the Markdown files of docs/ at the root of the repository, read where they are (no copy): what is
// reviewed and read on GitHub is what the site publishes. README.md is the home page (slug `index`).
// Each page gets the date of its last commit as `lastUpdated` (unless its front matter sets one): Starlight only dates
// the pages of its own src/content/docs.
import path from 'node:path';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import type { Loader } from 'astro/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { z } from 'astro/zod';
import { DOCS_DIR, REPO_ROOT, lastCommitDate, slugOf } from './lib/repo.mjs';

const pages = glob({ base: DOCS_DIR, pattern: '**/*.md', generateId: ({ entry }) => slugOf(entry) });

const datedPages: Loader = {
	name: 'druid-docs',
	load: (context) =>
		pages.load({
			...context,
			parseData: (props) => {
				const date = props.filePath ? lastCommitDate(path.relative(REPO_ROOT, path.resolve(props.filePath))) : undefined;
				return context.parseData({ ...props, data: date ? { lastUpdated: date, ...props.data } : props.data });
			},
		}),
};

export const collections = {
	// Decision records (docs/decisions/) carry their date and status; scripts/docs/reference.ts checks them and builds
	// the index from them.
	docs: defineCollection({
		loader: datedPages,
		schema: docsSchema({
			extend: z.object({
				date: z.coerce.date().optional(),
				status: z.enum(['accepted', 'superseded']).optional(),
				supersededBy: z.union([z.string(), z.number()]).optional(),
			}),
		}),
	}),
};
