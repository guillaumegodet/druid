---
title: 0016. Déploiement partagé, un schéma PostgreSQL par établissement
description: Les établissements d'un déploiement partagé ont chacun leur schéma dans une base commune, migré comme une instance ordinaire ; un plan de contrôle les décrit.
date: 2026-10-21
status: accepted
---

## Contexte

Pour qu'un établissement puisse créer son Druid sans intervention, le modèle « une instance = un dossier et un build »
([0013](0013-configuration-par-instance-json.md)) ne suffit plus. Il fallait isoler les données de plusieurs
établissements servis par le même déploiement : une base par établissement (coûteuse en connexions et en projets), des
lignes filtrées par établissement (une erreur de filtre expose tout), ou un schéma par établissement.

## Décision

- Une base PostgreSQL commune ; **un schéma par établissement** (`t_<slug>`), créé par le rôle propriétaire et migré
  par les migrations ordinaires de `db/migrations/`.
- Chaque requête nomme ses tables avec le schéma de l'établissement (Kysely `withSchema`) : pas de `search_path`, qu'une
  connexion mutualisée ne garderait pas.
- Un **plan de contrôle** (schéma `saas`) décrit établissements, hôtes, offres, membres et traitements ; l'établissement
  d'une requête se déduit de son hôte.
- Connexion par lien magique envoyé par courriel ; les traitements longs tournent dans un runner à côté de la base.

## Conséquences

- Le code de l'annuaire est le même que pour une instance dédiée ; seul le schéma change.
- Supprimer un établissement, c'est supprimer son schéma, ses objets et ses lignes du plan de contrôle.
- Les migrations s'appliquent à chaque schéma ; la CI les vérifie sur une base dont le schéma `public` est vide.
- Voir [Déploiement partagé](../domaines/saas.md).

## Origine

Plan « Druid en mode SaaS » du 2026-10-21, décisions D2 (registre lu à l'exécution), D3 (un schéma par
établissement), D4 (lien magique) et D5 (runner).
