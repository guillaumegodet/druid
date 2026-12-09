---
title: 0005. Un dépôt public, gardé contre les données personnelles
description: Le code de Druid est publié sous licence CeCILL ; les données des instances restent dans des dépôts privés, et une garde refuse ce qui ne doit pas être publié.
date: 2026-09-24
status: accepted
---

## Contexte

Druid est né dans le dépôt privé d'un établissement, avec ses données (annuaire, caches d'alignement, configuration
des instances) à côté du code. Publier le logiciel pour d'autres établissements et pour le consortium CRISalid
demandait de séparer le code de ces données, et d'empêcher qu'elles reviennent par erreur.

## Décision

- Le code est publié dans un dépôt public, avec un historique neuf, sous licence **CeCILL v2.1** comme les autres
  briques de CRISalid.
- Les données et la configuration des instances réelles vivent dans un dépôt privé ; le dépôt public ne contient que
  des données fictives (instance de démonstration).
- Une **garde de publication** (`scripts/publication/check_public_tree.mjs`) parcourt les fichiers que git suit et
  refuse : adresses électroniques réelles, ORCID valides, hôtes et adresses internes, chaînes qui ressemblent à des
  secrets, noms d'une liste tenue dans le dépôt privé, `instance.json` qui ne respectent pas les règles publiques.

## Conséquences

- La garde tourne en CI (sans la liste de noms, privée) et dans un crochet local avant chaque envoi (avec la liste).
- Les données de test sont fictives : un ORCID de test a une clé de contrôle fausse, une adresse est en `example.*`.
- La documentation technique (`docs/`) est publique depuis décembre 2026 et contrôlée par la garde comme le code ;
  la documentation propre à un établissement reste privée.

## Origine

Plan de l'instance de démonstration sur Cloudflare, partie B, décisions du 2026-09-24.
