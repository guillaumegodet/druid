---
title: Documentation technique de Druid
description: Par où commencer pour installer, comprendre, faire évoluer et exploiter Druid.
---

Cette documentation s'adresse à la personne qui développe ou exploite Druid. Elle suppose de connaître TypeScript et
PostgreSQL, pas Druid. Pour l'usage de l'application, voir le [centre d'aide](https://druid-aide.guillaumegodet.workers.dev).

## Par où commencer

| Je veux… | Lire |
|---|---|
| **installer Druid sur mon poste** et le voir tourner | [Démarrer en local](demarrer.md) |
| **comprendre comment Druid est construit** : composants, cibles, parcours d'une requête, dossiers | [Architecture](architecture.md) |
| **retrouver dans le code un terme de l'interface** (fiche, appartenance, alignement…) | [Glossaire](glossaire.md) |
| **livrer une modification** : branches, commits, versions, release | [CONTRIBUTING.md](../CONTRIBUTING.md) |
| **configurer une instance Cloudflare** | [instances/README.md](../instances/README.md) |

## Ailleurs dans le dépôt

- [README.md](../README.md) : présentation des fonctionnalités et principales variables d'environnement.
- [CHANGELOG.md](../CHANGELOG.md) : changements de chaque version, avec les opérations de données à faire.
- [help/README.md](../help/README.md) : le centre d'aide utilisateur (site Starlight), sa structure et sa publication.

## Règles de cette documentation

- Elle décrit le code de la branche `main`. Une PR qui change un comportement décrit ici met la page à jour.
- Elle ne contient aucune donnée réelle : les exemples viennent de l'instance de démonstration.
- Une page n'est publiée qu'une fois écrite : pas de page vide en attente.
