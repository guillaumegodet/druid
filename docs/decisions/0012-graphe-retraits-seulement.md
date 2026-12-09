---
title: 0012. Vers le graphe CRISalid, des retraits seulement
description: Druid publie sur le bus CRISalid les seuls retraits d'identifiants, calculés par réconciliation d'état ; les ajouts passent par l'export people.csv.
date: 2026-10-12
status: accepted
---

## Contexte

Le graphe de CRISalid moissonne les publications d'une personne à partir de ses identifiants, lus dans `people.csv`.
Quand un identifiant est retiré d'une fiche (mauvais IdRef, profil OpenAlex mêlé), `people.csv` ne le porte plus, mais
les publications moissonnées avec lui restent attachées à la personne. Il fallait un signal explicite. Deux façons de
l'émettre : un événement par commande (outbox), ou la comparaison de ce que Druid croit que le graphe contient avec ce
que dit l'annuaire.

## Décision

- **Réconciliation d'état** : `graph_identifier_state` garde ce que Druid croit que le graphe contient ; un publieur
  (`scripts/graph_publish.ts`) compare avec l'annuaire et met en file les écarts.
- **Retraits seulement** : seuls les retraits partent sur le bus, au format des actions de SoVisu+ ; les ajouts passent
  par `people.csv`.
- Garde-fou : plus de 25 retraits d'un coup sont refusés sans confirmation explicite.

## Conséquences

- Une erreur de masse dans l'annuaire ne vide pas le graphe : elle bloque le publieur.
- L'export `people.csv` attend que les retraits en attente soient partis.
- Le graphe n'accuse pas réception : seul l'instantané suivant confirme un retrait.
- Voir [Graphe CRISalid](../domaines/graphe-crisalid.md).

## Origine

Plan de migration vers PostgreSQL, décision D12, conception et validation du 2026-10-12.
