# Contribuer à Druid — branches, commits, versions

Ce document décrit comment le code de Druid évolue, de la modification à la mise en production. Il sert
aussi de référence pour la sécurité des systèmes d'information : aucune modification n'atteint la
production sans être passée par une branche, une revue automatique (CI) et une version numérotée.

## Environnements

| Environnement | Ce qui y est déployé | Quand |
|---|---|---|
| **Test** | la branche `main`, ou une branche en cours | en continu |
| **Production** | uniquement une version numérotée (tag `vX.Y.Z`) | à chaque release |

L'instance de test a ses propres comptes de service, ses propres secrets et ses propres données ; elle
n'écrit dans aucun système de production. Elle affiche un bandeau (`DRUID_ENV=test`). La même image
Docker sert les deux environnements : aucun réglage d'instance n'est compilé dans le code (voir
`README.md`, « Version et santé »).

## Branches

| Branche | Rôle |
|---|---|
| `main` | intégration : toujours construisible, déployée sur le test |
| `<type>/<sujet>` | une évolution ou un correctif, courte durée de vie, fusionnée dans `main` par PR ; le préfixe reprend le type du commit principal (`feature/`, `fix/`, `refactor/`, `docs/`, `chore/`…) |
| `release` | pointe sur la dernière version en production (avancée par la procédure de release) |
| `hotfix/<X.Y>` | correctif urgent créé depuis le tag en production, puis reporté dans `main` |

Règles :

- tout passe par une **pull request** vers `main`, fusionnée seulement quand la **CI est verte** ;
- pas de réécriture d'historique (`push --force`) sur `main` ni `release` ;
- les tags `v*` ne sont jamais déplacés ni supprimés.

## Messages de commit

Format [Conventional Commits](https://www.conventionalcommits.org/fr/), vérifié par la CI sur chaque PR
(`scripts/release/check-commit-messages.cjs`) :

```
<type>(<portée>): <résumé>
```

| Type | Usage | Effet sur la version |
|---|---|---|
| `feat` | nouvelle fonctionnalité | mineure |
| `fix` | correction de bug | correctif |
| `security` | correction de sécurité | correctif (release hors cycle si nécessaire) |
| `perf`, `refactor`, `style` | sans changement fonctionnel | — |
| `docs`, `test`, `build`, `ci`, `chore` | documentation, tests, outillage | — |
| `revert` | annulation d'un commit | selon le commit annulé |

Un `!` après le type (`feat(api)!: …`) signale une **rupture** (version majeure) : migration qui empêche
la version précédente de tourner, suppression d'une fonction, changement de configuration obligatoire.

Le code, les commentaires et les messages de commit sont en anglais ; l'interface est traduite en français
(`npm run i18n:extract`, voir `README.md`).

## Versions

Numérotation [SemVer](https://semver.org/lang/fr/) `MAJEUR.MINEUR.CORRECTIF`, portée par `package.json`
et affichée dans l'application (sous le logo).

- **Rythme** : une release toutes les deux semaines ; la veille, seuls les correctifs entrent dans `main`.
- **Correctif de sécurité** : release `X.Y.(Z+1)` sans attendre, depuis une branche `hotfix/<X.Y>` si
  `main` contient déjà des évolutions non recettées.
- **Contenu** : chaque PR qui change le comportement ajoute une ligne à la section « Non publié » de
  [`CHANGELOG.md`](CHANGELOG.md), qui devient la note de version. Une PR sans effet visible (refactorisation,
  tests, CI, documentation) n'en ajoute pas, sauf si elle intéresse l'exploitant (rubrique « Modifié »).
- **Tag** : annoté et signé (`git tag -s vX.Y.Z`), créé par la procédure de release après recette de
  l'image sur l'environnement de test.

## Releases

Trois commandes, chacune à sa place :

| Étape | Où | Commande | Ce qu'elle fait |
|---|---|---|---|
| 1. Préparer | dépôt à jour sur `main` | `scripts/release/prepare.sh X.Y.Z` | version de `package.json`, section `[X.Y.Z]` du CHANGELOG, PR `chore(release)` |
| 2. Signer | **poste qui détient la clé de signature** | `scripts/release/tag.sh X.Y.Z` | après fusion de la PR : tag annoté **signé** `vX.Y.Z`, poussé |
| 3. Déployer | serveur | `deploy.sh test X.Y.Z`, recette, puis `deploy.sh prod X.Y.Z` | voir ci-dessous |

`scripts/release/deploy.sh` refuse un tag non annoté, non signé par une clé autorisée, dont `package.json` ne
porte pas la version ou dont la CI n'est pas verte. Il construit l'image **une fois par version**, depuis une
extraction propre du tag (jamais depuis une copie de travail), la déploie sur le test puis, après recette, la
**même image** en production. Avant la production : dump de la base PostgreSQL (`DB_CONTAINER`, vérifié par
`pg_restore -l`), sauvegarde du document de la copie Grist s'il y en a une, et des fichiers d'exécution ; après : contrôle de santé, et retour
automatique à l'image précédente en cas d'échec. Chaque déploiement est consigné (date, opérateur, cible,
version, commit, image, résultat). Revenir à une version antérieure :
`deploy.sh prod <version> --skip-test-check`.

Les réglages propres à une instance (chemins, fichiers compose, noms d'images) sont lus dans un fichier de
configuration privé (`DRUID_DEPLOY_CONFIG`).

## Données

Une évolution qui modifie la structure de la base PostgreSQL ajoute une migration à `db/migrations/` (montée et
descente, jamais de retouche d'une migration déjà appliquée ; règles dans
[Base de données](docs/exploitation/base-de-donnees.md#les-migrations)). Une évolution qui doit corriger des données
existantes fournit un script idempotent, cité dans la rubrique **Migration** du CHANGELOG. Toutes deux ajoutent avant
de retirer : la colonne remplacée reste en place pendant une version, pour qu'un retour à la version précédente reste
possible.

## Documentation

La documentation technique (`docs/`, en ligne sur <https://guillaumegodet.github.io/druid/>) décrit le code de
`main` : une PR qui change un comportement décrit met la page à jour dans la même PR.

| Ce qui change | Où l'écrire |
|---|---|
| variable d'environnement, route (`/api/v1`, serveur, Functions), script | dans le code : commentaire au-dessus de la route, en-tête du script ; `npm run docs:reference` régénère la [référence](docs/reference/), la CI échoue si elle n'est pas à jour. Une variable de réglage d'instance prend aussi sa place dans [Configuration](docs/exploitation/configuration.md) |
| table ou colonne | `COMMENT ON` dans la migration ; `npm run docs:schema` régénère le [schéma](docs/reference/schema.md) |
| tâche planifiée | [Tâches planifiées](docs/exploitation/taches-planifiees.md) et la rubrique « Tâches planifiées liées » de la fiche du domaine |
| règle métier | la fiche du domaine, dans [`docs/domaines/`](docs/domaines/) |
| choix d'architecture, option écartée | une nouvelle [décision](docs/decisions/README.md) ; celle qu'elle remplace passe en `status: superseded` |
| panne rencontrée et sa réparation | [Incidents](docs/exploitation/incidents.md) |
| écran, bouton, libellé visible | le centre d'aide (`help/`), voir les [conventions](docs/contribuer/conventions.md#centre-daide-utilisateur) |

Un commentaire qui renvoie à un document cite une décision ou une fiche du dépôt, jamais un plan de travail privé :
`npm run docs:refs`, lancé par la CI, échoue sur un chemin `docs/….md` absent du dépôt ou sur un plan cité par son
nom. Le build du site (job `docs-site`) vérifie les liens entre pages et leurs ancres. Langue des commentaires et
glossaire : [conventions de code](docs/contribuer/conventions.md).

## Santé du code

`npm run lint:health`, lancé par la CI, enchaîne quatre contrôles :

| Contrôle | Outil | Échoue sur |
|---|---|---|
| `lint:dead` | knip (`knip.json`) | un fichier que rien n'importe, un export ou un type exporté que personne n'utilise, une dépendance inutile ou absente de `package.json` |
| `lint:deps` | dependency-cruiser (`.dependency-cruiser.cjs`) | un nouveau cycle d'imports (y compris `import type`), un composant qui importe le serveur, `lib/` ou le serveur qui importe un composant, un import de `lib/gristCopy/` hors de son script |
| `lint:dup` | jscpd (`.jscpd.json`) | une duplication (8 lignes et 70 jetons au moins, tests exclus) qui dépasse le seuil du fichier |
| `lint:tokens` | `scripts/tests/check_design_tokens.cjs` | plus de couleurs en dur (`text-[#…]`, `bg-[rgba(…)]`), de tailles `text-[Npx]`, de `fixed inset-0`, de `confirm()` / `alert()` que le relevé `design-tokens-baseline.json`, ou une classe collée à une interpolation (`pr-8${x}`, invisible pour Tailwind) |

Un export qui ne sert qu'à son propre fichier perd son `export`. Les cycles déjà présents sont listés dans
`.dependency-cruiser-known-violations.json` : on ne régénère ce fichier (`npm run lint:deps:baseline`) que pour le
raccourcir, après avoir cassé un cycle. Le seuil de duplication ne fait que baisser : une PR qui factorise des clones
l'abaisse à la nouvelle mesure.

### Couleurs et composants

La palette brute est écrite une seule fois, dans `styles/tokens.css`, que reprennent l'application, le centre d'aide et
le site de la documentation. Les couleurs de l'interface sont des variables d'`index.css`, claires et sombres : `text-foreground`,
`text-foreground-secondary`, `text-muted-foreground`, `text-destructive`, `text-success`, `text-warning`,
`border-border`, et les rôles shadcn/ui (`primary`, `secondary`, `accent`, `muted`, `card`, `popover`, `ring`). Une
telle classe suit le mode toute seule : pas de jumelle `dark:` à écrire. `muted-faint` ne sert qu'aux marques non
textuelles (pastilles, séparateurs) : son contraste est trop faible pour du texte. Le relevé de `lint:tokens` ne fait que
baisser : une PR qui remplace des couleurs en dur le régénère (`node scripts/tests/check_design_tokens.cjs --update`).

Les composants génériques sont dans `components/ui/` : `Button`, `Badge`, `Card`, `Input`, `Textarea`,
`NativeSelect`, `Checkbox`, `Separator`, `Spinner`, `SectionLabel`, `Dialog` (fenêtre modale), `AlertDialog`
(confirmation), `DropdownMenu` (menu ouvert par un bouton), `Popover` (panneau de champs ou d'interrupteurs), `Combobox` (choix
dans une longue liste, avec recherche), `Tabs` (onglets, navigation aux flèches) et `Tooltip`. Ils sont adaptés à la main des sources de
[shadcn/ui](https://ui.shadcn.com) (style `base-vega`, sur [Base UI](https://base-ui.com), jamais Radix) puis remis au
style de Druid ; le CLI `shadcn` n'est pas utilisé, il réécrirait `index.css`. Un className passé à un composant
affine le sien (`cn()` de `lib/utils.ts`, le dernier l'emporte). `components/ui/` n'importe aucun module métier (règle
`ui-kit-generic` de dependency-cruiser) et on n'y ajoute un composant que lorsqu'un écran s'en sert. La page `/design`
de l'application les montre tous, en clair et en sombre ; quand utiliser lequel :
[Interface](docs/contribuer/interface.md).

Pour poser une question ou afficher un message depuis un gestionnaire d'évènement, pas de `confirm()` ni d'`alert()` :
`await askConfirm({ title, confirmLabel, destructive })` (vrai si l'utilisateur confirme) et `showNotice({ title,
description })`, de `lib/confirm.ts`. La fenêtre est dessinée par `ConfirmHost`, monté une fois à côté de `<App/>`.
`destructive: true` (suppression, fusion, perte d'une saisie) rend le bouton d'action rouge.

Un bouton qui ne montre qu'une icône porte un `aria-label` et une infobulle `<Tooltip label={…}>` du même texte
(`title` ne s'affiche jamais au clavier). Les `title` restants (textes, pastilles) sont acceptés.

## Dépendances

Dependabot ouvre une PR à chaque alerte de sécurité, et des PR mensuelles groupées pour les mises à jour
(npm, centre d'aide, GitHub Actions, image de base Docker). Elles suivent le même chemin que toute
évolution : CI, test, release. L'audit des dépendances de production (`npm audit`) est affiché par la CI.
L'image de base `node:24-slim` n'est pas épinglée au correctif près : `deploy.sh` construit chaque release avec
`docker build --pull`, donc une release embarque la dernière version de Node.js 24 publiée par Docker Hub, et une
release (même de version inchangée, voir `--skip-test-check`) suffit à appliquer un correctif de sécurité Node.js.

## Données personnelles et publication

Le dépôt ne contient aucune donnée réelle (noms, identifiants de personnes, adresses internes, clés) :
jeux de test fictifs, identifiants inventés, adresses `example.org`. Les données et réglages propres à
chaque établissement vivent dans des dépôts privés.

La garde de publication (`node scripts/publication/check_public_tree.mjs`, lancée par la CI) cherche les hôtes et
adresses internes, les chaînes qui ressemblent à des secrets et les `instance.json` qui ne respectent pas les règles
publiques. Les **noms** à refuser forment une liste privée (`PUBLIC_DENYLIST`) : sans elle, la garde l'annonce
(« no PUBLIC_DENYLIST — names are not checked ») et ne vérifie pas les noms. C'est le cas de la CI et d'un
contributeur extérieur ; le mainteneur la passe avec la liste avant de pousser.
