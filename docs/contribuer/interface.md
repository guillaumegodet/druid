---
title: Interface
description: Design system de Druid — couleurs, composants de components/ui/, quand utiliser lequel, page /design et garde-fou des jetons.
---

L'interface repose sur un petit design system tiré du code : des couleurs sémantiques claires et sombres, une
palette brute partagée, et les composants de `components/ui/`. La page **`/design`** de l'application les montre
tous, dans leurs variantes et dans les deux modes (sur une instance Node, elle demande une session comme le reste de
l'application). La façon de livrer et les contrôles de la CI sont décrits dans
[CONTRIBUTING.md](../../CONTRIBUTING.md).

## Où sont les couleurs

| Fichier | Contenu | Qui le lit |
|---|---|---|
| `styles/tokens.css` | la palette brute, en variables `--druid-*` sous `:root`, sans mode : encres, crèmes, nuit, jaune, violet, statuts, habillage des graphiques | l'application, le centre d'aide, ce site |
| `index.css` | les couleurs sémantiques (`--foreground`, `--card`…) en clair (`:root`) et en sombre (`.dark`), qui pointent vers la palette, et leur traduction en classes Tailwind (`@theme inline`) | l'application |
| `help/src/styles/druid.css`, `docs-site/src/styles/druid.css` | la palette associée aux variables de Starlight | le centre d'aide, ce site |
| `components/dashboard/palette.ts` | les séries des graphiques (8 couleurs dans un ordre vérifié pour le daltonisme), la rampe séquentielle, les cartes ; textes, axes et grille lus dans `--druid-chart-*` | les graphiques ECharts |

Une couleur nouvelle s'ajoute dans `styles/tokens.css`, puis prend un rôle dans `index.css` si l'interface s'en sert.
`lib/__tests__/vizPalette.test.ts` vérifie que les valeurs de repli de `palette.ts` restent égales aux jetons.

## Couleurs à employer

Une classe sémantique suit le mode toute seule : **pas de jumelle `dark:` à écrire**.

| Usage | Classe |
|---|---|
| texte courant, titres | `text-foreground` |
| texte secondaire | `text-foreground-secondary`, `text-muted-foreground` (tous deux à 4,5:1) |
| lien | `text-link` (violet en clair, jaune en sombre) |
| erreur, alerte, succès | `text-destructive`, `text-warning`, `text-success` ; fond teinté : `bg-destructive/10`… |
| surface de bloc | le composant `Card` (`bg-card`) ; menus et fenêtres : `bg-popover` |
| bordure, champ | `border-border`, `border-input` |
| action principale | `bg-primary text-primary-foreground` (encre en clair, jaune en sombre) |
| marque non textuelle | `muted-faint` (pastilles, séparateurs) : trop pâle pour du texte |

Les teintes catégorielles (niveaux de structure, séries, icônes de rubrique) gardent leurs couleurs propres.

## Quel composant

| Besoin | Composant | À savoir |
|---|---|---|
| bouton | `Button` | une seule action `primary` par écran ; `success` pour une validation qui écrit, `destructive` / `destructive-solid` pour supprimer ; `size="lg"` dans les bandeaux, `sm` / `xs` dans les listes |
| lien qui a l'air d'un bouton | `buttonVariants()` sur un `<a>` | |
| bouton d'icône seule | `Button size="icon"` ou `"icon-sm"` dans un `Tooltip` | `aria-label` et `label` du même texte : `title` ne s'affiche jamais au clavier |
| statut, identifiant | `Badge` | variantes `success`, `warning`, `destructive`, `info`, `neutral`, `empty`, `orcid`, `hal`, `idref`, `scopus` |
| bloc | `Card`, `variant="strong"` pour la navigation et les chiffres clés | `cardVariants()` pour un autre élément que `<div>` |
| titre de bloc | `SectionLabel` | `as="h2"`… quand il doit figurer dans le plan de la page |
| champ | `Input`, `Textarea`, `NativeSelect`, `Checkbox` | un libellé visible ou un `aria-label` ; `aria-invalid` sur un champ en erreur |
| choix dans une longue liste | `Combobox` | ancrer le panneau au bouton (`anchor`) ; une liste courte reste un `NativeSelect` |
| fenêtre de saisie ou de détail | `Dialog` + `DialogContent` | `dismissible={false}` pour un formulaire qu'un clic à côté ne doit pas perdre |
| confirmation | `askConfirm()` de `lib/confirm.ts` ; `AlertDialog` si la fenêtre porte plus qu'une question | jamais `confirm()` ni `alert()` ; bouton d'annulation en premier |
| message | `showNotice()` de `lib/confirm.ts` | |
| liste d'actions | `DropdownMenu` | |
| panneau de champs ou d'interrupteurs | `Popover` | |
| onglets | `Tabs` | chaque écran garde son style ; l'onglet actif porte `data-active` |
| attente | `Spinner` | `label` quand rien d'autre ne dit ce qui charge |

Les fenêtres, menus, panneaux et infobulles sont dessinés par [Base UI](https://base-ui.com) : rendus dans un portail,
focus gardé à l'intérieur puis rendu au bouton, Échap pour fermer. Restent dans `index.css` deux classes hors
composants : `.pill` (forme en pilule) et `.count-badge` (compteur des bandeaux).

## Ajouter ou modifier un composant

- Les composants sont adaptés à la main des sources de [shadcn/ui](https://ui.shadcn.com) (style `base-vega`, sur
  Base UI, jamais Radix), puis remis au style de Druid. Le CLI `shadcn` n'est pas utilisé : il réécrirait `index.css`.
- On n'ajoute un composant que lorsqu'un écran s'en sert (knip signale un export inutilisé).
- `components/ui/` n'importe aucun module métier (règle `ui-kit-generic` de dependency-cruiser).
- Un `className` passé à un composant affine le sien : `cn()` de `lib/utils.ts`, le dernier l'emporte.
- Un composant nouveau ou une variante nouvelle prend place sur la page `/design`
  (`components/design/DesignPage.tsx`).

## Garde-fou des jetons

`npm run lint:tokens` (lancé par `lint:health` et la CI) compte, dans le code de l'interface hors `components/ui/`
et hors tests, les motifs que le design system remplace, et échoue quand un compte dépasse le relevé
`scripts/tests/design-tokens-baseline.json` :

| Compteur | Motif | À la place |
|---|---|---|
| `hexColor` | `text-[#b23b3b]` | une couleur sémantique (`text-destructive`) |
| `rgbaColor` | `bg-[rgba(46,160,102,.16)]` | `bg-success/15` |
| `pixelFontSize` | `text-[13px]` | `text-xs`, `text-sm`, ou la taille d'un composant |
| `hardcodedOverlay` | `fixed inset-0` | `Dialog` |
| `nativeDialog` | `confirm()`, `alert()` | `askConfirm()`, `showNotice()` |
| `gluedInterpolation` | `` `pr-8${x}` ``, `` `bg-${color}` `` | des classes complètes : Tailwind ne voit pas une classe collée à une interpolation |

Le relevé ne fait que baisser : une PR qui retire des occurrences le régénère avec
`node scripts/tests/check_design_tokens.cjs --update`. `--list <compteur>` affiche chaque occurrence.
