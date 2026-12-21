// @ts-check
// Technical documentation site of Druid (plan-documentation-technique, § 2 bis and lot 1 b): Starlight publishing the
// pages of ../docs on GitHub Pages (.github/workflows/docs-site.yml). Same tool and look as the user help centre
// (../help), which it links to.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, passthroughImageService } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightOpenAPI, { createOpenAPISidebarGroup } from 'starlight-openapi';
import { remarkMermaid } from './src/plugins/remarkMermaid.mjs';
import { remarkRepoLinks } from './src/plugins/remarkRepoLinks.mjs';
import { BASE, DOCS_DIR, HELP_URL, REPO_URL, SITE } from './src/lib/repo.mjs';

// Pages of the /api/v1 reference, generated from docs/reference/openapi.json (npm run docs:reference at the root).
const apiGroup = createOpenAPISidebarGroup();
// Decision records, in number order, read from docs/decisions/ (Starlight's `autogenerate` only sees its own
// src/content/docs): a new record shows up without touching this file.
const decisionPages = readdirSync(path.join(DOCS_DIR, 'decisions'))
	.filter((f) => /^\d{4}-.+\.md$/.test(f))
	.sort()
	.map((f) => `decisions/${f.replace(/\.md$/, '')}`);

export default defineConfig({
	site: SITE,
	base: BASE || '/',
	trailingSlash: 'always',
	// The logo is the only image: no need for sharp.
	image: { service: passthroughImageService() },
	markdown: { remarkPlugins: [remarkMermaid, remarkRepoLinks] },
	integrations: [
		starlight({
			title: 'Druid — documentation technique',
			description:
				'Installer, comprendre, faire évoluer et exploiter Druid, annuaire de la recherche et outil de pilotage.',
			logo: { src: '../help/src/assets/druid-logo.png', alt: 'Druid' },
			favicon: '/favicon.png',
			plugins: [
				starlightOpenAPI([
					{ base: 'reference/api', schema: '../docs/reference/openapi.json', sidebar: { label: 'API /api/v1', group: apiGroup } },
				]),
			],
			defaultLocale: 'root',
			locales: { root: { label: 'Français', lang: 'fr' } },
			lastUpdated: true,
			// Entry files are ../docs/<page>.md relative to this folder: resolved against this URL, they land on
			// /edit/main/docs/<page>.md.
			editLink: { baseUrl: `${REPO_URL}/edit/main/docs-site/` },
			social: [{ icon: 'github', label: 'GitHub', href: REPO_URL }],
			customCss: ['./src/styles/druid.css'],
			components: {
				PageTitle: './src/components/PageTitle.astro',
				Footer: './src/components/Footer.astro',
			},
			sidebar: [
				{ label: 'Démarrer', items: ['demarrer'] },
				{ label: 'Comprendre', items: ['architecture', 'modele-donnees', 'glossaire'] },
				{
					label: 'Domaines',
					items: [
						'domaines/annuaire',
						'domaines/ldap',
						'domaines/taches-doublons',
						'domaines/alignements',
						'domaines/graphe-crisalid',
						'domaines/auth-droits',
						'domaines/tableau-de-bord',
						'domaines/rapports',
						'domaines/appels-financement',
						'domaines/binomes-reseau',
						'domaines/assistant',
						'domaines/saas',
						'domaines/i18n',
					],
				},
				{ label: 'Contribuer', items: ['contribuer/conventions', 'contribuer/interface'] },
				{
					label: 'Exploiter',
					items: [
						'exploitation/configuration',
						'exploitation/deploiement',
						'exploitation/taches-planifiees',
						'exploitation/base-de-donnees',
						'exploitation/incidents',
					],
				},
				{ label: 'Décisions', items: ['decisions', ...decisionPages] },
				{
					label: 'Référence',
					items: ['reference/schema', 'reference/variables', 'reference/routes', 'reference/scripts', apiGroup],
				},
				{
					label: 'Ailleurs',
					items: [
						{ label: "Centre d'aide utilisateur", link: HELP_URL, attrs: { target: '_blank' } },
						{ label: 'Code source', link: REPO_URL, attrs: { target: '_blank' } },
					],
				},
			],
		}),
	],
});
