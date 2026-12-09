---
title: 0003. Une API /api/v1 en Hono, partagée par les deux cibles
description: Les règles de l'annuaire sont exposées par une seule application Hono, montée dans le serveur Express et dans une Function Cloudflare.
date: 2026-10-07
status: accepted
---

## Contexte

Druid tourne sur deux cibles : un serveur Express dans une image Docker, et Cloudflare Pages avec ses Functions. Avant
octobre 2026, chaque route de l'annuaire était écrite deux fois, une par cible, et les deux versions divergeaient.

## Décision

Le domaine de l'annuaire est une seule application **Hono** (`lib/directory/api.ts`), montée sous `/api/v1` par
`server.cjs` et par `functions/api/v1/[[path]].js`. Chaque cible lui passe, par requête, le stockage de son instance et
le périmètre de l'utilisateur.

## Conséquences

- Une règle de l'annuaire s'écrit et se teste une fois.
- Chaque route porte un commentaire juste au-dessus d'elle, d'où sont générés la [liste des routes](../reference/routes.md)
  et le document OpenAPI ; une route sans commentaire fait échouer la CI.
- Les routes plus anciennes de `server.cjs` (synchronisations, tableau de bord, rapports…) ne sont pas toutes passées
  par Hono : certaines ont encore leur équivalent dans `functions/`.

## Origine

Plan de migration vers PostgreSQL, décision D3 du 2026-10-07.
