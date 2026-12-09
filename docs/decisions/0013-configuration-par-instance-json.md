---
title: 0013. Une instance se décrit par son instance.json
description: Chaque instance Cloudflare est un dossier instances/<slug>/ avec un instance.json validé au build ; plus de fork par établissement.
date: 2026-09-25
status: accepted
---

## Contexte

Chaque établissement servi par Druid avait son fork du code, avec ses variables et ses fichiers. Les forks prenaient du
retard les uns sur les autres, et une correction devait être reportée à la main dans chacun.

## Décision

- Un seul code ; une instance est de la **configuration** : un dossier `instances/<slug>/` avec un `instance.json`
  (nom, accès, lecture seule, stockage, capacités, noms des secrets attendus — jamais leurs valeurs) et ses fichiers
  statiques.
- Format **JSON**, validé par zod au build (`scripts/instances/instanceConfig.cjs`) : un fichier invalide fait
  échouer la construction.
- Registre en **fichiers**, relus en PR et disponibles au build sans appel réseau, embarqués dans les Functions
  (`functions/_generated/registry.js`).
- Les instances qui contiennent des données personnelles ou des comptes vivent dans le dépôt privé
  ([0005](0005-depot-public-et-garde.md)) ; le dépôt public ne garde que la démonstration.

## Conséquences

- Ajouter une instance dédiée demande un dossier et un build, pas un fork.
- L'instance Docker n'est décrite dans le registre qu'à titre d'inventaire : son serveur lit ses variables
  d'environnement.
- Le déploiement partagé ajoute un registre lu à l'exécution, dans la base, à côté de celui-ci
  ([0016](0016-un-schema-par-etablissement.md)).
- Voir [Configuration](../exploitation/configuration.md).

## Origine

Plan « architecture multi-instances », lot 5, décisions D1-D4 du 2026-09-25.
