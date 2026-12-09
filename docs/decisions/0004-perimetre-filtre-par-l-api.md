---
title: 0004. Le périmètre d'un utilisateur est appliqué par l'API
description: Le droit labo filtre les lectures et refuse les écritures dans le code de l'API, pas par la sécurité au niveau des lignes de PostgreSQL.
date: 2026-10-07
status: accepted
---

## Contexte

Un droit labo ne doit lire et écrire que ce qui concerne ses labos. PostgreSQL sait filtrer les lignes lui-même
(*row-level security*), mais la règle devient alors invisible dans le code de l'application et plus difficile à relire
et à tester.

## Décision

Le périmètre est appliqué par l'API : chaque route reçoit le périmètre de l'utilisateur (`scope` : tout, ou une liste
de labos comparés sur le sigle normalisé), filtre ses lectures et vérifie toute écriture **avant** la première écriture.
Pas de sécurité au niveau des lignes dans la base.

## Conséquences

- Les règles de droits se lisent et se testent dans le code (voir [Authentification et droits](../domaines/auth-droits.md)).
- Tout accès direct à la base (scripts, copie nocturne) voit toutes les lignes : les scripts tournent avec le rôle
  applicatif et ne sont lancés que par l'exploitant ou par le serveur.
- Le déploiement partagé isole les établissements par schéma ([0016](0016-un-schema-par-etablissement.md)), pas par
  lignes.

## Origine

Plan de migration vers PostgreSQL, décision D9 du 2026-10-07 (à réévaluer pour un déploiement multi-clients, ce que
0016 a fait par les schémas).
