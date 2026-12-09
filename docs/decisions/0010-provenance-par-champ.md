---
title: 0010. La provenance par champ
description: Chaque source garde sa propre valeur des champs d'une personne ; la fiche en est une projection où une correction manuelle l'emporte et où une source qui la contredit ouvre un conflit.
date: 2026-11-24
status: accepted
---

## Contexte

Plusieurs sources donnent les mêmes champs d'une personne : LDAP, liste RH, annuaire d'un partenaire, liste d'un labo,
saisie dans la fiche. Chaque import écrivait directement dans la fiche : une correction faite à la main pouvait
disparaître au réimport suivant, sans que personne ne sache qu'elle avait existé.

## Décision

Pour les champs **fusionnés par source** (naissance, civilité, grade, type d'emploi, employeur, dates d'emploi) :

- chaque source garde sa dernière valeur (`person_field_value`) ; la colonne de la fiche n'est qu'une projection,
  recalculée après chaque écriture (`lib/directory/fieldMerge.ts`) ;
- une valeur saisie à la main l'emporte toujours ; sinon la source la mieux classée pour ce champ
  (`field_source_priority`, réglable par instance), puis la plus récente ; une valeur compatible et plus précise
  affine le résultat ;
- une source qui contredit une correction manuelle **après** elle ouvre un conflit à revoir, au lieu d'écraser ;
- modifications simultanées : un champ retapé alors qu'il a changé depuis la lecture de la fiche est refusé ; un champ
  laissé tel quel garde la nouvelle valeur.

Les identifiants suivent le même principe : chaque source qui a apporté une valeur est gardée, et un retrait à la main
est un rejet que les scripts respectent.

## Conséquences

- Un import ne fait jamais disparaître une correction ; il s'annule en bloc.
- Les conflits se traitent dans **À traiter › Conflits de sources**, calculés à la volée.
- Voir [la provenance par champ](../modele-donnees.md#la-provenance-par-champ) et [Annuaire](../domaines/annuaire.md).

## Origine

Cadrage « fusion des métadonnées par source » du 2026-11-21, harmonisé avec le code le 2026-11-24 ; lots 1 à 4 en
production en novembre et décembre 2026.
