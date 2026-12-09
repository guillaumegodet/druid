---
title: 0002. Kysely et migrations SQL écrites à la main
description: Les requêtes passent par Kysely, typé sur le schéma généré ; les migrations sont des fichiers SQL bruts appliqués par dbmate.
date: 2026-10-07
status: accepted
---

## Contexte

Le passage à PostgreSQL ([0001](0001-postgresql-seul-stockage.md)) obligeait à choisir un outil de requêtes et un
outil de migrations. Un ORM complet cache le SQL derrière des conventions ; un relecteur du consortium doit pouvoir lire
ce qui est réellement exécuté.

## Décision

- Requêtes : **Kysely**, constructeur de requêtes typé, sans modèle d'objets.
- Migrations : **fichiers SQL bruts** dans `db/migrations/`, appliqués par **dbmate**, chacun avec sa partie `up` et
  sa partie `down`.
- Types : générés depuis la base (`npm run db:types`, `lib/db/schema.gen.ts`), vérifiés en CI.

## Conséquences

- Le schéma se lit dans les migrations, et chaque table porte un commentaire SQL d'où est généré le
  [dictionnaire des tables](../reference/schema.md).
- Une migration oubliée dans les types fait échouer la CI (« Kysely types up to date »).
- Pas de génération automatique de migrations : chaque changement de schéma s'écrit et se relit en SQL.

## Origine

Plan de migration vers PostgreSQL, décision D5 du 2026-10-07.
