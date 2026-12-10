---
title: "Obligation de recherche"
description: "La case « Sans obligation de recherche » : ce qu'elle veut dire, d'où vient sa valeur, comment la vérifier et ce qu'elle change dans les alignements, les exports et le tableau de bord."
sidebar:
  order: 2.5
---

## Ce que c'est

La case **Sans obligation de recherche** distingue, dans un laboratoire, le **personnel d'appui**
(montage de projets, administration, gestion, soutien technique sans participation aux travaux de
recherche) du **personnel de recherche**. Elle se trouve sur la fiche, dans la carte
**Emploi & contrat**.

- **Cochée** : la personne n'a pas d'obligation de recherche.
- **Décochée** : la personne fait partie du personnel de recherche.

Le grade ne suffit pas toujours à le dire : un ingénieur de recherche peut faire de la recherche
dans un laboratoire et monter des projets dans un autre. C'est donc le laboratoire qui tranche
pour les corps ambigus.

La case ne change ni la présence, ni l'employeur, ni le rattachement de la personne : elle reste
dans l'annuaire et dans la liste.

## D'où vient sa valeur

Comme le grade ou l'employeur, la case garde la valeur de **chaque source** et affiche celle de la
plus fiable. L'étiquette à côté de la case indique laquelle ; cliquez dessus pour voir ce que dit
chaque source. Ordre par défaut :

| Rang | Source | Ce qu'elle dit |
|---|---|---|
| 1 | **Corrigée** (fiche, action groupée, bouton **Confirmer**) | La valeur saisie dans Druid l'emporte toujours. |
| 2 | **Fichier labo** | Colonne « Sans obligation de recherche » d'un [fichier de personnes](#la-renseigner-en-masse). |
| 3 | **Site du labo** | L'import d'un annuaire de site, seulement quand le site le dit. |
| 4 | **Fichier RH** | La liste RH dit seulement qui fait de la recherche (enseignants-chercheurs, chercheurs, doctorants). |
| 5 | **D'après le corps** | Valeur par défaut tirée du grade (voir ci-dessous). |
| 6 | **Avant suivi** | L'ancien libellé RH, repris une fois en décembre 2026 sur les instances qui en avaient un. |

Le laboratoire passe avant le fichier RH, à l'inverse des autres champs : c'est lui qui sait
lesquels de ses ingénieurs font de la recherche. Un administrateur peut changer cet ordre dans
[Administration › Sources des fiches](/guides/administration/sources-des-fiches/).

### La valeur d'après le corps

| Grade | Case |
|---|---|
| Enseignants-chercheurs, chercheurs, post-doctorants, chercheurs associés ou invités, doctorants, émérites | Décochée |
| Personnels administratifs et des bibliothèques (ADJAENES, SAENES, AAE, ATRF, corps des bibliothèques…) | Cochée |
| Ingénieurs, techniciens, praticiens hospitaliers, enseignants du second degré, contractuels sans corps | **Aucune valeur** : le laboratoire décide |

La valeur suit chaque changement du grade. Une correction saisie dans la fiche reste.

## À vérifier

Une case décochée ne dit pas si quelqu'un a regardé. La fiche affiche donc **À vérifier** quand
**aucune source** n'a donné de valeur, ou seulement l'ancien libellé RH (**Avant suivi**) :

- cochez ou décochez la case, puis enregistrez la fiche ;
- ou cliquez sur **Confirmer** : la valeur affichée est enregistrée telle quelle, comme vérifiée par
  vous.

Dans la liste, **Plus de filtres › Obligation de recherche** retient les fiches **Sans obligation de
recherche**, **Personnel de recherche** ou **À vérifier**. Combiné au filtre Labo et au grade
(ingénieurs, techniciens), le filtre **À vérifier** donne la liste de travail d'un laboratoire.

## La renseigner en masse

- **Action groupée** : cochez des fiches dans la liste, puis **Sans obligation de recherche ›
  Cocher pour les N fiches sélectionnées** ou **Décocher…**. La valeur est enregistrée comme une
  correction : les imports ne la modifient plus. Un correspondant de laboratoire ne peut l'appliquer
  qu'aux fiches de son laboratoire.
- **Fichier de personnes** (**Synchroniser › Importer des chercheurs depuis un fichier**) : colonne
  optionnelle **Sans obligation de recherche** (ou **Personnel d'appui**), avec oui / non, x, 1 / 0.
  Elle figure dans le modèle à télécharger. Une case que personne n'a vérifiée est complétée ; une
  valeur différente apparaît dans **Différences**, à cocher si le fichier a raison.
- **Annuaire de site** (**Synchroniser › Importer un annuaire de site**) : la case n'est lue que si
  le site le dit explicitement ; elle n'est jamais déduite de la catégorie de personnel affichée par le site.

Une case corrigée dans Druid n'est jamais écrasée par un import : si le fichier dit le contraire, la
fiche passe dans [À traiter › Conflits de sources](/guides/personnes/taches-a-traiter/#les-conflits-de-sources).

## Ce qu'elle change

| Où | Effet |
|---|---|
| **Pages d'alignement** | Les fiches cochées passent dans l'onglet **Sans obligation de recherche**, à part du personnel de recherche (voir [Identifiants chercheurs](/donnees/identifiants-chercheurs/#les-trois-groupes-de-la-page)). |
| **Export ABES** | L'option **Exclure les personnels sans obligation de recherche** est cochée par défaut (voir [Exporter un fichier pour l'ABES](/guides/identifiants/export-abes/)). |
| **Exports de la liste** (CSV, XLSX) | Colonne **Sans obligation de recherche** (oui / non). Pour exclure ces fiches, filtrez la liste avant d'exporter. |
| **Fiche PDF** | La ligne **Sans obligation de recherche** remplace l'ancienne typologie. |
| **Tableau de bord, ETP recherche** | Une fiche cochée compte pour un ETP recherche de 0, quel que soit l'ETP saisi : elle est hors du taux de publication. Voir [Lire les effectifs](/guides/tableau-de-bord/chercheurs-effectifs/#méthode). |
| **Console ETL** | Option **Exclure des effectifs les personnels sans obligation de recherche**, décochée par défaut (voir [Piloter la console ETL](/guides/administration/console-etl/#configurer)). |

## Exemple

Un laboratoire compte six ingénieurs de recherche. Quatre participent aux travaux de recherche, deux
montent les projets européens. Le grade ne dit rien : leurs fiches sont **À vérifier**. Le
correspondant filtre la liste sur son laboratoire et **À vérifier**, sélectionne les deux ingénieurs
de projet et choisit **Cocher pour les 2 fiches sélectionnées**, puis sélectionne les quatre autres
et choisit **Décocher…**. Les deux premiers passent dans l'onglet **Sans obligation de recherche**
des pages d'alignement ; les quatre autres restent dans le personnel de recherche, et leur ETP
recherche compte dans le taux du tableau de bord.

## Limites connues

- **L'ancien libellé RH cochait des personnes qui font de la recherche** : la plupart des ingénieurs
  et techniciens étaient dits « sans obligation statutaire de recherche ». Ces valeurs restent **À
  vérifier** tant que le laboratoire ne les a pas confirmées.
- **Le fichier RH ne sait pas** lesquels des ingénieurs et techniciens font de la recherche : il ne
  décoche que les enseignants-chercheurs, les chercheurs et les doctorants.
- **Sans source, la case est lue décochée** : une fiche jamais vérifiée compte dans le personnel de
  recherche, d'où le filtre **À vérifier**.
- **Les tableaux de bord suivent à la génération suivante** : une case changée dans la fiche n'apparaît
  dans les effectifs qu'après la prochaine génération de la structure.

## Comment signaler une erreur

Une case vous semble fausse ? Corrigez-la dans la fiche si vous en avez le droit, sinon signalez-la au
correspondant du laboratoire. Voir [Où corriger quoi](/guides/corriger/ou-corriger-quoi/).
