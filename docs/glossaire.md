---
title: Glossaire
description: Les termes métier de Druid, en français comme dans l'interface, et leurs noms dans le code, qui est en anglais.
---

L'interface et la documentation parlent français ; le code, les commentaires et les messages d'erreur sont en
anglais. Ce tableau donne, pour chaque terme métier, le nom à chercher dans le code. Quelques identifiants anciens
sont restés en français (`labo`, `annuaire`, `doublons`) ; les nouveaux sont en anglais.

## L'annuaire

| Terme | Dans le code | Définition |
|---|---|---|
| annuaire | *directory* (`lib/directory/`) | l'ensemble des personnes, structures et établissements que gère Druid |
| fiche | *record* ; table `person`, type `Researcher` | une personne de l'annuaire. `gristRowId` est son identifiant numérique, un nom hérité de Grist |
| uid | `uid` | identifiant d'une personne, celui du LDAP quand elle a un compte ; un uid préfixé `ext_` signale une personne sans compte |
| n° agent | `hrId` | numéro de la personne dans le système de gestion RH |
| structure | *structure* ; table `structure` | pôle, laboratoire (« labo ») ou équipe, avec ses tutelles et ses identifiants (`structure_identifier`) |
| établissement | *institution* (API `/institutions`) ; table `establishment` | employeur ou tutelle : l'établissement de l'instance et les autres |
| appartenance | *membership* ; tables `membership`, `membership_team` | lien entre une personne et une structure, avec un type et des dates ; une appartenance à un labo peut porter des équipes |
| labo de rattachement | *primary affiliation* | se déduit des appartenances, il n'est pas saisi à part |
| emploi | *employment* | emploi de la personne : corps, grade, employeur, dates |
| dates imprécises | *fuzzy dates* (`lib/dates.ts`) | une date d'emploi ou d'appartenance peut être `AAAA`, `AAAA-MM` ou `AAAA-MM-JJ` |
| statut (trois axes) | `employerKind`, `presence`, `ldapAccount` (`lib/presence.ts`) | **employeur** (`home`, `external`, `unknown`), **présence** dans l'unité (`PRESENT`, `DEPART` = départ annoncé, `PARTI`), **compte LDAP** (`active`, `closing`, `none`) |
| ancien statut | `ResearcherStatus` (`INTERNE`, `EXTERNE`, `DEPART`, `PARTI`) | statut unique d'avant les trois axes, encore calculé pour quelques écrans |
| confirmation | `confirmation`, `membership.confirmed_on` | appartenance confirmée par une liste fiable (liste d'un labo, liste RH) : délimite les effectifs, jamais la présence ; « à reconfirmer » après 18 mois |
| validation (ancienne) | `validation`, `validated_status` | statut imposé par une liste fiable, remplacé par la confirmation des appartenances (décision 0017) |
| ETP recherche | *FTE* (`lib/fte.ts`) | part du temps consacrée à la recherche ; vide n'est pas zéro |
| éméritat | *emeritus status* (`lib/emeritus.ts`) | statut d'un enseignant-chercheur retraité qui reste dans l'unité |
| provenance par champ | *field provenance* ; tables `person_field_value`, `field_source_priority` | chaque source (LDAP, import, saisie…) garde sa valeur d'un champ ; la correction manuelle l'emporte ; les désaccords sont à revoir |
| groupe | *group* (`groups`) | liste de personnes faite à la demande, avec son propre tableau de bord |
| journal d'audit | table `audit_log` | chaque modification d'une table de l'annuaire, avant et après, avec son auteur |

## Identifiants et alignement

| Terme | Dans le code | Définition |
|---|---|---|
| identifiant | table `person_identifier` | ORCID, IdRef, IdHAL, OpenAlex, Scopus… d'une personne ; `person_identifier_check` garde le résultat des vérifications |
| référentiel | *authority file* | source d'identifiants : IdRef, ORCID, HAL, OpenAlex, Scopus |
| notice (IdRef) | *authority record* | |
| alignement | *alignment* (`lib/directory/alignments.ts`) | rapprochement d'une fiche avec son profil dans un référentiel |
| candidat | *candidate* ; table `alignment_candidate` | profil proposé par un script d'alignement, à confirmer ou à écarter |
| arbitrage | *arbitration* | décision humaine sur un candidat ambigu |
| doublon | *duplicate* (`lib/directory/duplicates.ts`) | deux fiches pour une même personne |
| fusion | *merge* ; table `merge_log` | réunion de deux fiches en une ; le journal des fusions permet de revenir en arrière |
| à traiter | *pending* ; tables `task`, `task_event` | rubrique des doublons et des tâches à mener hors de Druid |
| import d'une liste | *import* ; tables `import_batch`, `import_row` | liste d'un labo ou d'un service RH, revue avant d'être appliquée |
| export ABES | `lib/abesExport.ts`, `scripts/export_abes.ts` | classeur pour faire créer ou enrichir des notices IdRef |

## CRISalid

| Terme | Dans le code | Définition |
|---|---|---|
| CRISalid | | écosystème de logiciels libres de l'ESR pour la gestion de la recherche, dont SoVisu+ |
| graphe | *graph* (`lib/graph/`) | le graphe de connaissances de CRISalid, alimenté par l'annuaire de Druid |
| directory bridge | `people.csv`, `structures.csv` | fichiers par lesquels CRISalid lit l'annuaire |
| action vers le graphe | table `graph_action` | retrait ou correction d'un identifiant, publié sur le bus AMQP |
| action reçue | table `inbound_graph_action` | identifiant modifié dans SoVisu+, reçu du bus et rapproché de l'annuaire |

## Tableau de bord et analyses

| Terme | Dans le code | Définition |
|---|---|---|
| druid-biblio | `ETL_API_URL`, `BIBLIO_DATA_PATH` | back-end bibliométrique séparé : il agrège les publications et produit les exports du tableau de bord |
| console ETL | `components/etl/` | écran de suivi des traitements de druid-biblio |
| famille (d'analyses) | `components/dashboard/` | les sept rubriques du tableau de bord : vue d'ensemble, publications, impact, collaborations, effectifs, pilotage, veille |
| binôme | *pair* (`lib/pairs/`) ; table `collab_pair_feedback` | deux chercheurs qui publient ensemble, ou qui pourraient le faire (rapprochement suggéré) |
| axe stratégique | *axis* ; table `axis_review` | thème transversal de l'établissement, attribué aux publications puis relu |
| appel à projets | *funding call* (`lib/calls/`) ; tables `funding_call`, `call_match`, `call_eligibility` | appel d'un financeur, apparié aux chercheurs dont les travaux lui correspondent |
| thèse | *thesis* ; table `person_thesis` | thèse de doctorat d'une personne, lue sur theses.fr |
| rapport | *report* ; tables `report`, `report_share` | rapport personnalisable fait de graphiques, partageable et exportable en PDF |
| veille | *monitoring* | nouvelles publications, mentions dans les médias, lettre d'information |

## Instances et déploiement

| Terme | Dans le code | Définition |
|---|---|---|
| instance | `instances/<slug>/instance.json` | un Druid déployé pour un établissement, avec ses données et ses réglages |
| capacité | *capability* (`HAS_LDAP`, `HAS_CALLS`, `READ_ONLY`…) | fonction qu'une instance offre ou non, transmise au front par `GET /api/me` |
| déploiement partagé | `DRUID_DEPLOYMENT` | un projet Cloudflare Pages qui sert plusieurs instances, choisies d'après l'adresse demandée |
| plan de contrôle | *control plane* (`db/saas/`, `lib/saas/`) | base qui décrit les établissements d'un déploiement partagé, leurs membres et leurs offres |
| établissement du déploiement partagé | *tenant* | un établissement servi par le déploiement partagé, avec son propre schéma PostgreSQL (`t_<slug>`) |
| runner | `scripts/saas/runner.ts` | processus Node qui exécute les tâches des établissements du déploiement partagé |
| jeton de service | *service token* (`DRUID_SERVICE_TOKENS`) | accès d'un client machine (druid-biblio) à l'API, sans session |
| garde de publication | `scripts/publication/check_public_tree.mjs` | vérifie qu'aucune donnée réelle n'entre dans ce dépôt public |
