---
title: 0009. Un départ constaté l'emporte sur une validation
description: Une présence validée par une liste cède devant un départ que les sources constatent (compte LDAP fermé ou en fermeture, fin d'emploi postérieure à la validation) ; la fiche l'affiche d'elle-même.
date: 2026-12-08
status: superseded
supersededBy: '0017'
---

## Contexte

Une liste fiable (liste RH, liste du labo) peut valider la présence d'une personne. Quand la personne partait ensuite
(compte LDAP fermé, fin d'emploi passée), la fiche gardait « présent » et affichait un conflit à revalider : des
centaines de fiches attendaient un geste humain pour constater un fait que les sources donnaient déjà.

## Décision

Dans le calcul de la présence ([0008](0008-statut-en-trois-axes.md)) :

- une validation « présent » cède devant un départ constaté par les sources :
  - un compte LDAP en fermeture ou disparu, pour l'employeur de l'instance ou un employeur inconnu. L'état du compte
    n'est pas daté : il l'emporte quelle que soit la date de validation ;
  - une fin d'emploi passée ou dans les trois mois, si elle n'est pas antérieure à la date de validation. Une fin
    antérieure est ignorée : la liste a vu la personne encore là (contrat prolongé) ;
- une validation « départ » cède devant « parti » ;
- une validation « parti » ne cède jamais.

La fiche affiche « Validation dépassée » au lieu d'un conflit.

## Conséquences

- Les personnes en départ annoncé restent comptées dans le personnel interne présent.
- La revue LDAP ne propose plus de revalider le statut.
- Une validation « départ » tient tant qu'on ne la change pas : un compte LDAP redevenu actif ne fait pas revenir la
  fiche en « présent ».
- Voir [LDAP](../domaines/ldap.md) et [Annuaire](../domaines/annuaire.md).

## Remplacée

Le 2026-12-11 par [0017](0017-presence-deduite-des-sources.md) : la validation n'impose plus de statut, la
présence se déduit des sources seules.

## Origine

Demande et décision du 2026-12-08, en production le même jour.
