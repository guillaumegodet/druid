---
title: 0017. Présence déduite des sources, appartenances confirmées
description: La présence d'une personne ne se déduit plus que des sources (dates de fin, compte LDAP, retraite) ; une liste fiable écrit des dates et confirme les appartenances qu'elle cite, sans imposer de statut.
date: 2026-12-11
status: accepted
---

## Contexte

La validation de présence a servi à monter l'annuaire à partir de sources hétérogènes : une liste fiable (liste RH,
liste ou site du labo) imposait un statut, présent, départ ou parti. Ce statut l'emportait sur les sources, puis
cédait devant un départ constaté depuis ([0009](0009-depart-constate-prioritaire.md)). En décembre 2026, 85 % des
validations disaient la même chose que les sources et 11 % étaient déjà dépassées. Le reste masquait surtout des
fins de contrat ou d'appartenance passées.

Le mot « validé » portait aussi un second sens : « la personne figure dans une liste fiable ». Ce sens délimite les
effectifs des bilans bibliométriques et de l'export ABES. C'est le seul qui porte encore une information.

## Décision

- **La présence se déduit des sources seules** (`scripts/lib/presence.mjs`, partagé par `lib/presence.ts` et les
  tâches) :
  1. une fin d'appartenance passée donne « parti » (de cette unité, même si l'emploi continue) ;
  2. un retraité sans éméritat est « parti », sauf si son départ en retraite est encore à venir : les RH classent la
     personne « RETRAITE » avant le jour, et la fin d'emploi ou, à défaut, la fin du compte LDAP
     (`{COMPTE}A:SupannActif::<fin>`) donne la date ; dans les trois mois « départ », au-delà les règles suivantes
     (précision du 2026-12-12, cas d'une MCF classée retraitée trois mois avant son départ) ;
  3. pour l'employeur de l'instance ou un employeur inconnu, un compte LDAP disparu donne « parti », en fermeture
     « départ » ;
  4. une fin d'emploi passée donne « parti », une fin d'emploi dans les trois mois « départ » ;
  5. une fin d'appartenance dans les trois mois donne « départ » ;
  6. sinon, la personne est présente.
- **Aucun statut saisi ne l'emporte.** Une liste fiable écrit des faits datés : une fin d'appartenance pour un départ
  du labo, une fin d'emploi pour un départ de l'établissement.
- **Une liste fiable confirme les appartenances qu'elle cite** (`membership.confirmed_on`, `confirmed_source`,
  `confirmed_by`) : « membre de ce labo d'après telle liste, tel jour ». La liste d'un labo ne confirme pas
  l'appartenance à un autre. La confirmation délimite les effectifs ; elle ne change jamais la présence. Au-delà de
  18 mois, la fiche est « à reconfirmer », sans autre effet.

## Conséquences

- La fiche n'affiche plus « Validé », « Périmé » ni « Validation dépassée » ; elle affiche « Confirmée » ou « À
  reconfirmer », avec la date et la liste.
- À la reprise, la validation d'une personne a été recopiée sur ses appartenances non terminées.
- Une fin de contrat périmée fait passer la personne « partie » : on la corrige en saisissant la nouvelle fin.
- Un départ annoncé sans date n'est plus affiché : il faut une fin d'appartenance future.
- Cette décision remplace [0009](0009-depart-constate-prioritaire.md) et amende
  [0008](0008-statut-en-trois-axes.md) sur la validation.
- Voir [Annuaire](../domaines/annuaire.md) et [LDAP](../domaines/ldap.md).

## Origine

Demande du 2026-12-10 : « soit un chercheur est présent, soit il est parti ». Décisions du 2026-12-11.
