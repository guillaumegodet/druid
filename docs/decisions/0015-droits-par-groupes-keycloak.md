---
title: 0015. Les droits viennent des groupes Keycloak de CRISalid
description: Druid ne gère pas de droits à lui ; il lit les groupes Keycloak de l'installation CRISalid, distingue droit établissement et droit labo, et donne à tout compte un droit labo implicite sur ses propres labos.
date: 2026-09-16
status: accepted
---

## Contexte

Druid s'installe à côté de CRISalid, qui gère déjà ses utilisateurs dans Keycloak avec une arborescence de groupes
(établissement, labo, rôle). Tenir une seconde liste de droits dans Druid aurait doublé le travail des administrateurs et
laissé les deux listes diverger.

## Décision

- Druid lit le chemin des groupes Keycloak de l'utilisateur à la connexion : seule la feuille compte, et son parent.
  Sous l'établissement, un rôle donne le **droit établissement** (tout l'annuaire, les outils de synchronisation et
  d'alignement) ; sous un labo, il donne le **droit labo** (ce labo seulement).
- Les labos se comparent sur le sigle normalisé : le nom du groupe d'un labo est son sigle dans l'annuaire.
- Un compte sans groupe Druid reçoit un **droit labo implicite** sur les labos de sa propre fiche.
- Les outils de l'établissement sont gardés côté serveur, pas seulement masqués dans l'interface.

## Conséquences

- Les droits s'attribuent dans la console Keycloak ; Druid les montre en lecture (**Administration › Gestion des
  droits**).
- Un groupe ajouté ne vaut qu'après une nouvelle connexion.
- Sur Cloudflare (Access) et sur le déploiement partagé (rôles des membres), d'autres sources donnent les mêmes droits.
- Voir [Authentification et droits](../domaines/auth-droits.md).

## Origine

Chantier des droits du 2026-09-16 : droit labo limité aux fiches et au tableau de bord de ses labos, outils réservés au
droit établissement, droit labo déduit de la fiche.
