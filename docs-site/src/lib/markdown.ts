// Markdown twin of each page (« Voir en Markdown », /llms.txt): the page as an AI assistant or a script reads it best.
import type { CollectionEntry } from 'astro:content';
import { BASE } from './repo.mjs';

/** Site path of the Markdown twin of a page: /druid/architecture.md, home page → /druid/index.md. */
export const markdownHref = (id: string): string => `${BASE}/${id || 'index'}.md`;

/** Raw Markdown of a page: title, summary and body as written in docs/. */
export const toMarkdown = (entry: CollectionEntry<'docs'>): string => {
	const summary = entry.data.description ? `\n\n> ${entry.data.description}` : '';
	return `# ${entry.data.title}${summary}\n\n${(entry.body ?? '').trim()}\n`;
};

/** Pages in reading order: home page first, then the order of the sidebar (astro.config.mjs), then the others. */
const ORDER = [
	'index',
	'demarrer',
	'architecture',
	'modele-donnees',
	'glossaire',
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
	'domaines/saas',
	'domaines/i18n',
	'contribuer/conventions',
	'contribuer/interface',
	'exploitation/configuration',
	'exploitation/deploiement',
	'exploitation/taches-planifiees',
	'exploitation/base-de-donnees',
	'exploitation/incidents',
	'reference/schema',
	'reference/variables',
	'reference/routes',
	'reference/scripts',
	'decisions',
];
export const inReadingOrder = (entries: CollectionEntry<'docs'>[]) =>
	[...entries].sort((a, b) => {
		const ra = ORDER.indexOf(a.id) === -1 ? ORDER.length : ORDER.indexOf(a.id);
		const rb = ORDER.indexOf(b.id) === -1 ? ORDER.length : ORDER.indexOf(b.id);
		return ra - rb || a.id.localeCompare(b.id);
	});
