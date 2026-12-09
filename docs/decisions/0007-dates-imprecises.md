---
title: 0007. Dates d'emploi et d'appartenance imprécises
description: Les quatre dates d'emploi et d'appartenance acceptent l'année seule, l'année et le mois, ou la date complète, au format ISO 8601 tronqué.
date: 2026-09-22
status: accepted
---

## Contexte

Les listes des labos et des ressources humaines donnent souvent une année d'arrivée (« depuis 2019 ») ou un mois, pas
un jour. Inventer le 1er janvier faisait passer une estimation pour un fait, et empêchait de distinguer une date connue
d'une date reconstituée.

## Décision

Les dates de début et de fin d'emploi et d'appartenance se stockent au format ISO 8601 tronqué : `AAAA`, `AAAA-MM` ou
`AAAA-MM-JJ`, chaîne vide si inconnue (`lib/dates.ts`). Un traitement qui a besoin d'une date complète étend la valeur à
une borne : le premier jour de la période pour un début, le dernier pour une fin.

## Conséquences

- La précision saisie se conserve jusqu'aux exports (`people.csv`, export ABES).
- Une date imprécise reste comparable : la fusion par source garde la valeur compatible la plus précise
  ([0010](0010-provenance-par-champ.md)).
- Tout code qui compare des dates d'emploi passe par les fonctions de `lib/dates.ts`, pas par `new Date()`.

## Origine

Décision du 2026-09-22, notée dans la documentation interne des dates imprécises.
