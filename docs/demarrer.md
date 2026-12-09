---
title: Démarrer en local
description: Lancer Druid sur son poste avec PostgreSQL et les données fictives de la démo, sans Keycloak ni compte Cloudflare.
---

Cette page installe Druid sur un poste de développement, avec une base PostgreSQL locale et les données fictives de
l'instance de démonstration (54 personnes, 13 structures, appels à projets, thèses, réseau de cosignatures). Elle
n'a besoin ni de Keycloak, ni de LDAP, ni d'un compte Cloudflare.

La procédure a été rejouée de bout en bout le 2026-12-09, dans des conteneurs vierges (`node:24-slim` et
`postgres:17`), sur la version 2.27.0. Durées mesurées, téléchargements compris :

| Étape | Durée |
|---|---|
| `npm ci` | 35 s |
| rôles, migrations et données de démo | 11 s |
| `npm run build` | 1 min 25 s |
| premier lancement de `wrangler pages dev` (téléchargement compris) | 40 s |
| `npm test` (1 126 tests) | 1 min 30 s |
| `npm run test:db` (136 tests) | 1 min 40 s |

## Ce qu'il faut sur le poste

- **Node.js 24** et npm.
- **Docker**, pour PostgreSQL. Un PostgreSQL 17 déjà installé convient aussi.
- **Git**.
- Les **certificats racine** du système. Ils sont présents sur un poste ordinaire ; dans une image Debian minimale
  (`node:24-slim`), installer `ca-certificates`, sans quoi le moteur local de Cloudflare (`workerd`) refuse de
  démarrer (« No CA certificates were loaded from the system »).

## 1. Récupérer le code et ses dépendances

```sh
git clone https://github.com/guillaumegodet/druid.git
cd druid
npm ci
```

## 2. Lancer PostgreSQL et créer les rôles

Druid utilise deux rôles : `druid_owner`, propriétaire de la base, seul à pouvoir changer le schéma (migrations), et
`druid_app`, avec lequel l'application lit et écrit les lignes. `db/roles.sql` les crée ; les mots de passe sont
posés à part.

```sh
docker run -d --name druid-pg -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=druid postgres:17

# attendre que la base réponde, puis :
docker exec -i druid-pg psql -U postgres -d druid -v ON_ERROR_STOP=1 -q < db/roles.sql
docker exec druid-pg psql -U postgres -d druid -v ON_ERROR_STOP=1 -qc \
  "ALTER ROLE druid_owner PASSWORD 'owner'; ALTER ROLE druid_app PASSWORD 'app'"
```

Ce sont les mots de passe du job `database` de la CI : ils ne servent qu'en local.

## 3. Créer le schéma et charger les données de démo

```sh
export DATABASE_URL='postgres://druid_owner:owner@localhost:5432/druid?sslmode=disable'
npm run db:migrate              # migrations dbmate de db/migrations
npm run seed:demo -- --apply    # données fictives de instances/demo
```

Sans `--apply`, `seed:demo` charge tout dans une transaction puis l'annule : c'est un essai à blanc. Le seed vide
d'abord les tables de l'annuaire, on peut donc le relancer pour revenir à l'état initial.

## 4. Construire et lancer l'application

En local, Druid tourne comme sur Cloudflare Pages : le front construit dans `dist/` et l'API servie par les
Functions de `functions/`, exécutées par `wrangler pages dev`. C'est le chemin le plus court, car il ne demande pas
de Keycloak (voir [Architecture](architecture.md) pour les deux façons de faire tourner Druid).

```sh
CF_PAGES=1 DRUID_INSTANCE=demo npm run build

npx wrangler@4 pages dev dist \
  --compatibility-date=2026-09-01 --compatibility-flags=nodejs_compat \
  --binding HYPERDRIVE='postgres://druid_app:app@localhost:5432/druid' \
  --binding DRUID_INSTANCE=demo \
  --binding READ_ONLY=false \
  --binding ALLOW_ANONYMOUS_WRITES=true
```

Druid répond sur <http://localhost:8788>.

Ce que fait chaque réglage :

| Réglage | Rôle |
|---|---|
| `CF_PAGES=1` | le build copie dans `public/` les fichiers de l'instance (`instances/demo/` : exports du tableau de bord, caches d'alignement) et valide son `instance.json` |
| `DRUID_INSTANCE=demo` | l'instance servie ; sans lui, le build cherche l'instance `centrale`, qui n'est pas dans ce dépôt, et échoue |
| `HYPERDRIVE` | en production, une liaison Hyperdrive vers PostgreSQL ; en local, la chaîne de connexion du rôle `druid_app` suffit |
| `READ_ONLY=false` | la démo publique est en lecture seule (`instance.json`) ; ce réglage l'ouvre en écriture, en local seulement |
| `ALLOW_ANONYMOUS_WRITES=true` | sans Cloudflare Access, il n'y a pas d'identité : les écritures sont acceptées quand même. Jamais en production |

Le message `Unable to fetch the Request.cf object` au démarrage est sans conséquence : il apparaît quand le poste
ne joint pas Cloudflare.

## 5. Vérifier

```sh
curl -s localhost:8788/api/me | head -c 300                # instance « Université de Démonstration »
curl -s localhost:8788/api/v1/people | head -c 300         # les 54 fiches de la démo
```

Ouvrir ensuite <http://localhost:8788> dans le navigateur. Une modification d'une fiche (`PUT /api/v1/people/<id>`)
est enregistrée en base et tracée dans la table `audit_log`, comme en production.

## 6. Les tests

```sh
npm test                 # tests unitaires (Vitest), sans base
npm run lint:comments    # langue des commentaires (anglais)
npx tsc --noEmit         # types

# tests d'intégration, sur la base locale (ils écrivent dedans : relancer seed:demo ensuite)
DATABASE_URL='postgres://druid_owner:owner@localhost:5432/druid?sslmode=disable' \
DATABASE_URL_APP='postgres://druid_app:app@localhost:5432/druid?sslmode=disable' \
npm run test:db
```

La CI (`.github/workflows/ci.yml`) lance les mêmes commandes, plus les gardes (instance, publication), les deux
builds Cloudflare et la vérification des types Kysely.

## Après une modification

- **Front ou Functions** : relancer `npm run build`, puis `wrangler pages dev`.
- **Nouvelle chaîne de l'interface** : `npm run i18n:extract`, puis traduire dans `locales/fr/messages.po`.
- **Nouvelle migration** : `npm run db:migrate`, puis `npm run db:types` pour régénérer `lib/db/schema.gen.ts` (la
  CI refuse des types qui ne correspondent pas au schéma).

## Et le serveur Docker ?

L'autre façon de faire tourner Druid, celle d'une instance d'établissement, est le serveur Node `server.cjs`
(`npm run build`, puis `node server.cjs`). Il exige un Keycloak pour l'authentification et sert les fonctions
propres à cette cible : synchronisation LDAP, tâches planifiées, tableau de bord alimenté par druid-biblio. Sa
configuration sera décrite dans la partie exploitation de cette documentation.
