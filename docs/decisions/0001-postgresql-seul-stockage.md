---
title: 0001. PostgreSQL, seul stockage de l'annuaire
description: L'annuaire et les tables de travail vivent dans PostgreSQL, sur toutes les cibles ; Grist ne reçoit plus qu'une copie nocturne en lecture.
date: 2026-10-09
status: accepted
---

## Contexte

Jusqu'en octobre 2026, l'annuaire vivait dans un document Grist : un tableur en ligne, pratique pour les
gestionnaires, mais sans contraintes, sans transactions ni migrations relisibles. Une reprise par le consortium
CRISalid demandait une pile plus classique, que d'autres développeurs puissent relire. Les instances Cloudflare
gardaient la possibilité de rester sur Grist.

## Décision

PostgreSQL est le seul stockage de l'annuaire et des tables de travail (tâches, rapports, alignements, appels…), pour
l'instance Docker comme pour les instances Cloudflare (par Hyperdrive). Le code de lecture et d'écriture Grist a été
retiré.

## Conséquences

- Une seule implémentation des règles de l'annuaire, testée sur une vraie base en CI.
- Les noms de champs et de tables hérités de Grist restent dans certains modules (`Annuaire`, `Rapports`, colonnes
  `legacy_grist_id`) ; un client de tables les traduit vers le schéma PostgreSQL.
- Une copie nocturne vers Grist reste promise aux gestionnaires, au moins jusqu'en octobre 2027, en lecture seule ;
  elle n'est lue par aucune partie de Druid.
- Voir [Modèle de données](../modele-donnees.md) et [Base de données](../exploitation/base-de-donnees.md).

## Origine

Plan de migration vers PostgreSQL (décisions D1-D10 du 2026-10-07, D2 tranchée le 2026-10-09 : tout PostgreSQL) ;
production de l'établissement d'origine sur PostgreSQL depuis le 2026-10-09 ; retrait du code Grist décidé le
2026-12-09.
