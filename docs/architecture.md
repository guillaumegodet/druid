---
title: Architecture
description: Les composants de Druid, ses deux cibles (serveur Docker et Cloudflare Pages), le parcours d'une lecture et d'une écriture, et la carte des dossiers.
---

Druid est une application web en TypeScript : un front React et une API servie, selon l'instance, par un serveur
Node (cible **Docker**) ou par des Cloudflare Pages Functions (cible **Cloudflare**). Les deux cibles partagent le
même code métier et la même base PostgreSQL. Autour, des scripts en ligne de commande synchronisent l'annuaire
avec le LDAP et les référentiels d'identifiants, et un back-end séparé, druid-biblio, produit les données du tableau
de bord.

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph nav[Navigateur]
    front[Front React<br/>App.tsx, components/]
  end

  subgraph docker[Cible Docker]
    server[server.cjs<br/>Express]
    api1[server-api.cjs<br/>bundle de server/apiV1.ts]
    jobs[scripts/<br/>synchronisations, collectes]
  end

  subgraph cf[Cible Cloudflare]
    fn[functions/<br/>Pages Functions]
  end

  domain[[lib/<br/>code métier partagé<br/>API /api/v1 en Hono]]
  pg[(PostgreSQL<br/>db/migrations)]

  front -- "/api/*" --> server
  front -- "/api/*" --> fn
  server --> api1 --> domain
  fn --> domain
  jobs --> api1
  domain --> pg

  kc[Keycloak] -.-> server
  ldap[LDAP] -.-> jobs
  refs[IdRef, ORCID, HAL,<br/>OpenAlex, Scopus, theses.fr] -.-> jobs
  biblio[druid-biblio<br/>exports et API ETL] -.-> server
  crisalid[CRISalid<br/>bridge, bus AMQP] <-.-> jobs
  access[Cloudflare Access<br/>ou lien magique] -.-> fn
```

## Les composants

| Composant | Où | Rôle |
|---|---|---|
| Front | `App.tsx`, `index.tsx`, `components/`, `hooks/`, partie client de `lib/` | React 19, Vite, Tailwind, ECharts. Routeur maison (`pushState`) dans `App.tsx`. Ne lit jamais la base : tout passe par l'API (`lib/directoryApi.ts` pour l'annuaire). Reçoit la configuration de l'instance par `GET /api/me` |
| API de l'annuaire | `lib/directory/api.ts` | application **Hono** montée sous `/api/v1` : personnes, structures, établissements, alignements, imports, tâches. La même application sert les deux cibles |
| Code métier | `lib/directory/`, `lib/directory/pg/`, `lib/work/`, `lib/calls/`, `lib/graph/`, `lib/pairs/`, `lib/saas/`… | règles de l'annuaire (statuts, dates imprécises, provenance par champ, fusions), stockage PostgreSQL, appels à projets, graphe CRISalid, binômes, multi-établissements. Modules purs testés par Vitest (`lib/__tests__/`) |
| Accès aux données | `lib/db/` | Kysely sur `pg` ; types générés depuis le schéma (`lib/db/schema.gen.ts`, `npm run db:types`) ; `withActor()` ouvre une transaction dont les écritures sont attribuées à un utilisateur dans le journal d'audit |
| Base | `db/migrations/`, `db/roles.sql`, `db/saas/` | PostgreSQL 17, migrations dbmate, rôles `druid_owner` (schéma) et `druid_app` (lignes), déclencheur d'audit sur les tables de l'annuaire |
| Serveur Docker | `server.cjs`, `server/apiV1.ts` | Express 5 : session Keycloak, jetons de service, protection anti-CSRF, routes propres à cette cible (LDAP, tableau de bord, chats, lancement des scripts), fichiers statiques de `dist/`. `server/apiV1.ts`, compilé par esbuild en `server-api.cjs`, adapte Express à l'application Hono |
| Functions Cloudflare | `functions/` | une Function par route (`functions/api/v1/[[path]].js` pour l'annuaire) ; `functions/_lib/` : instance, identité, stockage, multi-établissements |
| Scripts | `scripts/` | synchronisations (`sync_ldap.cjs`, `sync_idref.cjs`, `sync_orcid.cjs`, `sync_hal.cjs`, `sync_openalex.cjs`, `sync_scopus.cjs`), tâches (`sync_tasks.cjs`), graphe (`graph_publish.ts`, `graph_consume.ts`), appels à projets, thèses, export ABES, seed des démos, outillage de release et de publication. Ils accèdent à l'annuaire par `scripts/lib/storage.cjs`, qui charge le même `server-api.cjs` que le serveur |
| Instances Cloudflare | `instances/` | une instance = un dossier avec son `instance.json` (nom, accès, lecture seule, stockage, capacités) et ses fichiers statiques. Seules les démos, aux données fictives, sont dans ce dépôt |
| Centre d'aide | `help/` | site Starlight destiné aux utilisateurs, publié à part. Hors du périmètre de cette documentation |

## Deux cibles, un même code

| | Docker (`server.cjs`) | Cloudflare (Pages + Functions) |
|---|---|---|
| Usage | instance d'un établissement qui a Keycloak et un LDAP | instance sans serveur, démos, déploiement multi-établissements |
| Configuration | variables d'environnement | `instances/<slug>/instance.json`, validé au build, plus les secrets du projet Pages |
| Identité | session Keycloak (OIDC) ; jetons de service pour les clients machine | Cloudflare Access, ou session par lien magique pour un établissement du déploiement partagé |
| Droits | périmètre labo ou établissement, tiré des groupes Keycloak | toute personne admise lit tout l'annuaire ; les rôles d'un membre (`owner`, `admin`, `viewer`, `lab`) sur le déploiement partagé |
| PostgreSQL | `DRUID_DATABASE_URL`, pool de connexions | liaison Hyperdrive, un client par requête ; un schéma par établissement sur le déploiement partagé |
| LDAP, tâches planifiées, chats | oui | non (un *runner* Node séparé exécute les tâches du déploiement partagé) |
| Tableau de bord | exports et API de druid-biblio (`BIBLIO_DATA_PATH`, `ETL_API_URL`) | exports statiques copiés depuis `instances/<slug>/dashboard-data/` |

Le front ne sait pas sur quelle cible il tourne : `GET /api/me` lui renvoie l'utilisateur, ses droits et les
**capacités** de l'instance (`HAS_LDAP`, `HAS_SERVER_JOBS`, `HAS_CALLS`, `READ_ONLY`…), et il masque ce que
l'instance n'offre pas.

## Parcours d'une requête

### Une lecture : la liste des personnes

```mermaid
sequenceDiagram
  participant F as Front (lib/directoryApi.ts)
  participant H as Hôte (server.cjs ou functions/api/v1)
  participant A as API Hono (lib/directory/api.ts)
  participant R as Dépôt PostgreSQL (lib/directory/pg/)
  participant P as PostgreSQL
  F->>H: GET /api/v1/people
  H->>H: identité (session Keycloak, Access…) et périmètre (labos visibles)
  H->>A: requête + stockage de l'instance + périmètre
  A->>R: liste des personnes
  R->>P: SELECT (Kysely)
  P-->>R: lignes
  R-->>A: personnes au format Druid
  A-->>F: JSON filtré selon le périmètre
```

Le serveur ne renvoie au navigateur que ce que les droits de l'utilisateur permettent : le navigateur ne lit jamais
les lignes brutes.

### Une écriture : la modification d'une fiche

1. Le front envoie `PUT /api/v1/people/<id>` avec la fiche modifiée.
2. L'hôte établit l'identité. Sur Cloudflare, une écriture est refusée sur une instance en lecture seule, ou sans
   identité (sauf `ALLOW_ANONYMOUS_WRITES=true`, en local). Sur Docker, une protection anti-CSRF s'ajoute.
3. Le sous-routeur `writes` de `lib/directory/api.ts` valide le corps avec Zod et appelle la commande métier
   (`updatePerson`).
4. La commande (`lib/directory/pg/commands.ts`) écrit dans une transaction qui pose d'abord
   `druid.actor` = l'utilisateur (fonction `writing`, l'équivalent de `withActor()` de `lib/db/core.ts`).
5. Le déclencheur `audit_row` copie chaque ligne modifiée, avant et après, dans `audit_log`, avec son auteur. Le
   rôle `druid_app` ne peut ni écrire dans ce journal ni désactiver le déclencheur.

## Les échanges avec l'extérieur

| Système | Sens | Par quoi |
|---|---|---|
| LDAP de l'établissement | lecture | `scripts/sync_ldap.cjs` et apparentés : une revue des écarts avant toute mise à jour, par lots |
| Référentiels (IdRef, ORCID, HAL, OpenAlex, Scopus) | lecture | scripts `sync_*` : candidats d'alignement à confirmer dans la page d'alignement |
| theses.fr, portail Funding & Tenders, ANR | lecture | `sync_theses.ts`, `collect_calls.ts`, `import_calls.ts` |
| CRISalid | écriture et lecture | `people.csv` et `structures.csv` pour le *directory bridge* ; retraits d'identifiants publiés sur le bus AMQP (`graph_publish.ts`) ; modifications faites dans SoVisu+ reçues par `graph_consume.ts` |
| druid-biblio | lecture | exports du tableau de bord et API de la console ETL ; druid-biblio lit l'annuaire par `/api/v1` avec un jeton de service |
| Modèles de langue | appel | commentaires des rapports, assistant « Mon projet », traduction et plongements des appels (`ILAAS_*`, `EMBEDDING_*`) |

## Carte des dossiers

| Dossier ou fichier | Contenu |
|---|---|
| `App.tsx`, `index.tsx`, `types.ts` | point d'entrée du front, routeur, types partagés |
| `components/` | écrans : `researchers/`, `structures/`, `groups/`, `dashboard/`, `reports/`, `admin/`, `rights/`, `saas/`, `etl/`, `layout/` |
| `lib/` | code métier et clients d'API ; `lib/__tests__/` pour les tests |
| `lib/directory/` | API `/api/v1` et règles de l'annuaire ; `lib/directory/pg/` : stockage PostgreSQL |
| `lib/db/` | client Kysely, types générés, `withActor()` |
| `server.cjs`, `server/` | serveur de la cible Docker |
| `functions/` | Functions de la cible Cloudflare |
| `db/` | migrations, rôles, schéma du plan de contrôle multi-établissements (`db/saas/`) |
| `scripts/` | tâches en ligne de commande ; `scripts/lib/` : modules communs ; `scripts/tests/` : gardes lancées par la CI ; `scripts/release/` : préparation, signature et déploiement d'une version ; `scripts/publication/` : garde du dépôt public |
| `instances/` | instances Cloudflare sans donnée personnelle (démos) |
| `locales/` | catalogues de traduction Lingui (`en` source, `fr`) |
| `help/` | centre d'aide utilisateur |
| `docs/` | cette documentation |

## Ce qui reste de Grist

Druid stockait à l'origine son annuaire dans un document Grist. Toutes les instances sont aujourd'hui sur
PostgreSQL, et le stockage Grist a été retiré du code. En restent :

- la **forme** des données : l'API, le journal des fusions et les modules partagés parlent encore en champs nommés
  comme les anciennes colonnes (`Nom`, `LABO`, `uid_dyna`…) et en tables comme l'ancien document (`Annuaire`,
  `Taches`…), que `lib/directory/pg/recordFields.ts` et `lib/directory/pg/tableClient.ts` traduisent ; des noms comme
  `gristRowId`, l'identifiant numérique d'une fiche ;
- une **copie nocturne** de la base vers le document Grist, en lecture, pour les gestionnaires qui s'en servent
  encore (`scripts/copy_pg_to_grist.ts` et `lib/gristCopy/`, que rien d'autre n'importe) ;
- `lib/gristService.ts`, qui est le client de l'API de l'annuaire côté navigateur, sous son ancien nom.
