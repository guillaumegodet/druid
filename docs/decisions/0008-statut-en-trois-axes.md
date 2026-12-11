---
title: 0008. Le statut d'une personne en trois axes
description: Le statut n'est plus une valeur unique (interne, départ, parti, externe) mais trois axes indépendants — employeur, présence dans l'unité, compte LDAP — calculés à la lecture.
date: 2026-10-07
status: accepted
---

## Contexte

Le statut affiché répondait à trois questions à la fois : qui emploie la personne, est-elle encore dans l'unité, a-t-elle
un compte dans l'annuaire LDAP ? Un chercheur d'un organisme national présent dans un labo de l'université apparaissait
« externe », et une fin de compte LDAP passait pour un départ même quand la personne était hébergée.

## Décision

Le statut se calcule à la lecture sur trois axes indépendants (`lib/presence.ts`) :

- **employeur** : l'établissement de l'instance, un autre, ou inconnu ;
- **présence** dans l'unité : présent, départ annoncé, parti ;
- **compte LDAP** : actif, en fermeture, aucun.

Une fin annoncée, quelle qu'en soit la source, donne « départ » ; un compte en fermeture chez un autre employeur ouvre
une tâche au lieu de déclarer un départ. Le raccourci « personnel interne » reste un filtre composé, plus un statut.

## Conséquences

- ~~La validation par une liste fiable porte sur la présence (`PRESENT`, `DEPART`, `PARTI`).~~ Amendé le 2026-12-11
  par [0017](0017-presence-deduite-des-sources.md) : une liste fiable confirme des appartenances et écrit des dates,
  elle n'impose plus de présence.
- Un compte LDAP chez un autre employeur est un compte d'hébergement : il ne dit rien de la présence.
- Voir [le statut en trois axes](../modele-donnees.md#le-statut-en-trois-axes) et [LDAP](../domaines/ldap.md).

## Origine

Plan « statut, employeur et LDAP », décisions D1-D6 du 2026-10-07, en production le même jour.
