---
title: Conventions de code
description: Langue des commentaires, des messages et des textes de l'interface, vérificateur, glossaire français-anglais et règles du centre d'aide.
---

Ces règles valent pour toute modification du dépôt. La façon de livrer (branches, commits, versions, release) est
décrite dans [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Langue

- **Les commentaires, les en-têtes JSDoc, les messages console et journaux, la sortie des scripts et les noms de tests
  sont en anglais**, orthographe américaine (`color`, `normalize`, `behavior`), comme dans SoVisu+. C'est la convention
  de l'ensemble CRISalid ([décision 0006](../decisions/0006-langue-source-anglaise.md)).
- **Les messages d'erreur sont en anglais dans le code et traduits par Lingui.**
  - Côté client (`lib/`, `components/`, `App.tsx`, hooks), ce sont des textes de l'interface comme les autres :
    `` throw new Error(t`…`) ``, avec `t` importé de `@lingui/core/macro` hors de React.
  - Côté serveur (`server.cjs`, `functions/`), le champ `error` des réponses JSON est en anglais et chaque texte est
    déclaré dans `lib/apiErrors.ts`. Le client affiche toujours une erreur par `apiErrorText(err)` ou
    `translateApiError(text)`, qui traduisent les messages connus à l'affichage.
  - Un message à partie variable prend la forme `Fixed head: detail` ; seule la tête est traduite.
    `lib/__tests__/apiErrors.test.ts` échoue quand un texte du serveur n'est pas déclaré.
- **Les textes de l'interface sont écrits en anglais** dans le code : Lingui a `sourceLocale: 'en'` et le texte anglais
  sert d'identifiant. Le français vit dans `locales/fr/messages.po` ; voir [Internationalisation](../domaines/i18n.md).
  Un `context` distingue deux traductions d'un même texte anglais (`Closed` → « Fermé » / « Fermée »).
  `lib/__tests__/i18nSourceLang.test.ts` refuse un identifiant en français.
- **Une valeur de donnée citée dans un commentaire reste telle quelle**, en français si la donnée l'est : statuts
  (« Parti », « Départ »), noms de colonnes (`Corps_grade`, `LIB_TYPE_EMPLOI`), libellés d'onglets
  (« Sans obligation de recherche »). Les mettre entre « » ou entre accents graves : le vérificateur les ignore.
- Les identifiants déjà en français (`labo`, `doublons`, `annuaire`…) ne sont pas renommés ; les nouveaux identifiants
  sont en anglais.
- La documentation de `docs/`, le `README.md` et le centre d'aide sont en français.

## Vérificateur

```sh
node scripts/tests/check_comments_lang.cjs [--list] [--strict] [chemins...]
```

`npm run lint:comments` le lance en mode strict, et `lib/__tests__/commentsLang.test.ts` fait la même analyse sous
`npm test` : **un commentaire en français fait échouer les tests** (`COMMENTS_LANG_STRICT=0` le ramène à un simple
rapport). L'heuristique laisse passer les lignes françaises sans accent : relire les commentaires pendant la revue.
Il ne lit que les fichiers suivis par git (`git ls-files`) : un fichier nouveau n'est vérifié qu'après `git add`.

## Glossaire français-anglais

Les mêmes équivalents partout, dans les commentaires, les journaux et les textes anglais. Le [glossaire](../glossaire.md)
de la documentation relie de son côté les termes de l'interface aux noms du code.

| Français | Anglais | Remarque |
|---|---|---|
| fiche (annuaire) | record | une ligne de l'annuaire |
| chercheur, chercheuse | researcher | |
| labo, laboratoire, unité | lab, research unit | les identifiants `labo` gardent leur nom |
| équipe | team | |
| structure | structure | |
| établissement | institution | |
| rattachement, affiliation | affiliation | |
| rattachement principal | primary affiliation | |
| doublon | duplicate | |
| fusion (de doublons) | merge | |
| alignement | alignment | IdRef, ORCID, HAL, OpenAlex, Scopus |
| candidat (d'alignement) | candidate | |
| arbitrage | arbitration | décision manuelle sur des candidats ambigus |
| revue (page de) | review (page) | |
| recette | acceptance testing | |
| publi, publication | publication | |
| revue (scientifique) | journal | pas « review » |
| ouvrage | book | |
| tutelle | supervising institution | |
| emploi, fin d'emploi | employment, employment end | |
| éméritat, émérite | emeritus status, emeritus | |
| doctorant·e | PhD student | |
| statut | status | |
| validé (statut) | validated | |
| en conflit | conflicting | |
| Parti (statut) | « Parti » | valeur de donnée, citée telle quelle |
| Externe / Interne | external / internal | `Externe` / `Interne` quand la valeur est citée |
| annuaire | directory | |
| référentiel | authority file, reference dataset | IdRef, HAL, ORCID… |
| notice (IdRef) | authority record | |
| lot (de travail) | work package, batch | « lot 3 » reste « lot 3 » quand il renvoie à un plan |
| lot (de traitement) | batch | par exemple des lots de 50 ORCID |
| pièce jointe, justificatif | attachment, supporting document | |
| garde (authentification) | guard | |
| repli | fallback | |
| relance | retry | |
| à traiter | pending | |
| à renseigner | to fill in | |
| suivi | tracking | |
| veille | monitoring | veille média |
| onglet | tab | |
| volet | pane | |
| puce (filtre) | chip | |
| pastille | badge | |
| infobulle | tooltip | |

## Code partagé entre `lib/` et les scripts

Le code de l'application est en TypeScript (`lib/`, `server/`, `components/`) ; les scripts planifiés de `scripts/`
sont en grande partie en CommonJS (`.cjs`) et tournent avec `node`, sans compilation. L'image Docker n'embarque pas
`lib/` : seulement `scripts/`, `server.cjs`, le bundle `server-api.cjs` et le front construit (`Dockerfile`). Un script
ne peut donc pas importer `lib/` directement. Trois pratiques, par ordre de préférence :

- **un module ES dans `scripts/lib/`** (`.mjs`, sans dépendance), que le TypeScript importe ou réexporte et qu'un
  script CommonJS charge par `require()` (Node 24) : une seule source, sans build. C'est le cas de l'établissement
  « maison », `scripts/lib/home_employer.mjs`, réexporté par `lib/validation.ts` ;
- **passer par le bundle** `server-api.cjs` (construit par `npm run build:server` depuis `server/apiV1.ts`), comme
  `scripts/lib/storage.cjs` pour l'accès à l'annuaire : une seule source, mais le script exige un build ;
- **à défaut, une copie**, signalée par un commentaire qui nomme l'original (« ported from
  lib/presence.ts ») **et** protégée par un test de parité dans `lib/__tests__/`, comme `tasks.test.ts` pour
  `lib/tasks.ts` et `scripts/lib/tasks_schema.cjs`. Une copie sans test dérive : c'est arrivé à la règle de présence
  (voir les pièges de la fiche [Annuaire](../domaines/annuaire.md#pièges-connus)).

## Renvois vers la documentation

Un commentaire qui justifie un choix renvoie à une [décision](../decisions/README.md) ou à une fiche de domaine
(`docs/domaines/…`), jamais à un document qui n'est pas dans le dépôt. `npm run docs:refs`, lancé par la CI, échoue
sur un chemin `docs/….md` absent du dépôt, sur un plan de travail cité par son nom ou sur le nom du dépôt de
documentation privé.

## Centre d'aide utilisateur

Le centre d'aide (`help/`, voir [help/README.md](../../help/README.md)) évolue avec le code :

- **Fin d'un lot** : toute modification visible des utilisateurs (écran, bouton, entrée de menu, règle de statut,
  indicateur nouveau ou renommé) met à jour le guide ou la page de référence concernés dans la même série de commits.
  Les libellés de boutons cités dans l'aide viennent de `locales/fr/messages.po`.
- **Nouvelle vue ou nouvel onglet** : ajouter sa page d'aide dans `lib/helpLinks.ts` (les types `Record` font échouer
  `tsc` sinon). Déplacer ou renommer une page d'aide oblige à mettre à jour `lib/helpLinks.ts` :
  `lib/__tests__/helpLinks.test.ts` échoue quand une page ou une ancre cible disparaît.
- **Liens cassés** : `npm run build` dans `help/` lance `help/scripts/check-links.mjs` après `astro build` ; un lien interne
  ou une ancre cassés font échouer le build et donc le déploiement.
- **« Nouveautés »** : au début de chaque mois, `node help/scripts/nouveautes-draft.mjs` (mois précédent par défaut, ou
  `AAAA-MM`) prépare la liste des commits `feat` et `fix` visibles des utilisateurs. La réécrire en français simple, du
  point de vue de l'utilisateur, avec un lien vers le guide concerné, en tête de `help/src/content/docs/nouveautes.md`.
- **Relecture annuelle** : chaque septembre, relire les pages « Comprendre les données » et les tutoriels au regard des
  règles en vigueur (statuts, indicateurs, capacités), avec un lecteur non développeur.
- L'aide est **publique** : aucune donnée personnelle réelle dans les pages ni les captures (instance de démonstration
  seulement), et une formulation générique (« votre établissement ») hors des notes propres à une instance.
