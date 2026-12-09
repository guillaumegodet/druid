---
title: 0011. Les pages d'alignement ne montrent que les fiches à traiter
description: Une page d'alignement liste uniquement les fiches où une décision est à prendre ; les fiches complètes ou sans candidat n'y figurent pas, même derrière une option.
date: 2026-09-21
status: accepted
---

## Contexte

Les alignements (IdRef, ORCID, HAL, OpenAlex, Scopus) passent sur des milliers de fiches. Lors de la recette de la page
unifiée, les fiches déjà alignées et celles sans aucun candidat noyaient les quelques dizaines de décisions réelles,
même cachées derrière un interrupteur.

## Décision

Une page d'alignement ne liste que les fiches qui ont **quelque chose à décider** : candidat fort, cas ambigu, écart à
arbitrer, notice remplacée, conflit. Les compteurs des onglets suivent la même règle. Il n'y a pas d'option pour voir le
reste.

## Conséquences

- Une fiche déjà alignée sans rien de neuf, ou sans candidat trouvé, n'apparaît pas ; on la consulte depuis sa fiche.
- Un candidat rejeté ne revient jamais : le rejet est gardé par fiche et par source.
- Toute nouvelle vue de revue (doublons, conflits) suit le même principe.
- Voir [Alignements](../domaines/alignements.md).

## Origine

Recette de la page d'alignement unifiée, 2026-09-21.
