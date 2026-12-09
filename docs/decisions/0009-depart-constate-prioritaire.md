---
title: 0009. Un départ constaté l'emporte sur une validation
description: Une présence validée par une liste cède devant un départ que les sources constatent après la date de validation ; la fiche l'affiche d'elle-même.
date: 2026-12-08
status: accepted
---

## Contexte

Une liste fiable (liste RH, liste du labo) peut valider la présence d'une personne. Quand la personne partait ensuite
(compte LDAP fermé, fin d'emploi passée), la fiche gardait « présent » et affichait un conflit à revalider : des
centaines de fiches attendaient un geste humain pour constater un fait que les sources donnaient déjà.

## Décision

Dans le calcul de la présence ([0008](0008-statut-en-trois-axes.md)) :

- une validation « présent » cède devant un départ constaté **après** la date de validation (compte LDAP en fermeture
  ou disparu pour l'employeur de l'instance ou un employeur inconnu, fin d'emploi passée ou dans les trois mois) ; une
  fin d'emploi antérieure à la validation est ignorée (contrat prolongé) ;
- une validation « départ » cède devant « parti » ;
- une validation « parti » ne cède jamais.

La fiche affiche « Validation dépassée » au lieu d'un conflit.

## Conséquences

- Les personnes en départ annoncé restent comptées dans le personnel interne présent.
- La revue LDAP ne propose plus de revalider le statut.
- Voir [LDAP](../domaines/ldap.md) et [Annuaire](../domaines/annuaire.md).

## Origine

Demande et décision du 2026-12-08, en production le même jour.
