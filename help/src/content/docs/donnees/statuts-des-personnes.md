---
title: "Statuts des personnes"
description: "Les trois informations qui remplacent Interne / Externe : présence dans l'unité, employeur et compte LDAP — comment Druid les calcule, et ce que dit la confirmation d'une appartenance."
sidebar:
  order: 2
---

## Ce que c'est

Depuis octobre 2026, Druid ne range plus les personnes en « Interne / Externe ». Ce statut
mélangeait trois questions différentes. Chaque fiche porte désormais **trois informations
indépendantes** :

| Information | Valeurs | Ce qui fait foi |
|---|---|---|
| **Présence** dans l'unité | **Présent**, **Départ** (fin annoncée), **Parti** | Les dates de fin et, pour le personnel de l'établissement, l'annuaire LDAP |
| **Employeur** | L'établissement, un autre organisme (CNRS, Inserm, CHU, autre école…) ou non renseigné | Le champ **Employeur** de la fiche |
| **Compte LDAP** de l'établissement | Actif, en fermeture, aucun | L'annuaire LDAP, tel quel |

Exemple : une chercheuse CNRS hébergée dans un laboratoire de l'université est **Présente**,
son employeur est le **CNRS**, et elle a un **compte LDAP actif**. Ces trois informations ne
se contredisent plus.

Le raccourci **Personnels internes** de la liste combine deux de ces informations :
**encore dans l'unité** (Présent ou Départ) et **employés par l'établissement**. Une personne
sur le départ est encore là : elle compte parmi les personnels internes jusqu'à ce qu'elle
soit Partie.

:::note[Selon votre instance]
La présence et la confirmation des appartenances dépendent de la fonction « Présence ».
Sur une instance où elle est désactivée, elles n'apparaissent pas. Le compte LDAP n'apparaît
que sur une instance reliée à un annuaire LDAP. Voir
[Instances et fonctionnalités](/donnees/instances-fonctionnalites/).
:::

## Présent, Départ, Parti : ce que veut dire chaque statut

La **présence**, qui tient lieu de l'ancien statut, prend trois valeurs :

| Présence | Signification |
|---|---|
| **Présent** | Membre de l'unité. |
| **Départ** | Encore là, mais son départ est annoncé. |
| **Parti** | N'est plus là : fin de contrat passée, compte supprimé, retraite… |

## L'employeur

L'employeur vient du champ **Employeur** de la fiche, saisi dans Druid ou repris d'une liste
(laboratoire, ressources humaines). L'annuaire LDAP ne le donne pas directement : il indique
l'établissement pour tous les comptes, y compris ceux des chercheurs d'organismes hébergés.
Druid en déduit toutefois l'employeur dans les cas sûrs, par exemple à la création d'une fiche
avec **Remplir depuis le LDAP** :

- personnel titulaire ou contractuel de l'établissement avec un corps connu : **l'établissement** ;
- compte ouvert par l'outil d'hébergement du CNRS : **CNRS** ;
- comptes hébergés pour un autre organisme, PU-PH, vacataires : **non déduit**, à saisir.

## Le compte LDAP

Une fiche a un compte LDAP quand son **uid** est un vrai identifiant de l'annuaire (pas un uid
fictif `ext_…`) et que l'annuaire le connaît :

| Compte | Signification |
|---|---|
| **Actif** | Le compte existe et fonctionne. |
| **En fermeture** | L'annuaire annonce sa fermeture (départ programmé, fin d'hébergement). |
| **Aucun** | Pas d'uid, uid fictif `ext_…`, ou compte inconnu de l'annuaire. |

Une fiche `ext_…` dont la personne a en fait un compte (repérée par son n° agent) reçoit une
tâche **Passer à l'uid LDAP**. De même pour une fiche restée sur un compte étudiant `E…U` alors
que la personne a depuis un compte personnel : sans bascule, la fiche passe « parti » à la
fermeture du compte étudiant. Voir
[Les tâches à traiter](/guides/personnes/taches-a-traiter/).

## Comment la présence est calculée

Depuis décembre 2026, la présence se **déduit des sources seules** : aucun statut saisi à la
main ne l'emporte. Druid applique les règles suivantes, dans cet ordre.

### 1. La fin d'appartenance passée

Si la **fin d'appartenance** au laboratoire est **passée**, la personne est **Partie** de ce
laboratoire, même si son emploi continue (changement d'unité, par exemple). Une date saisie à
l'année seule (`2026`) n'est « passée » qu'une fois l'année entière écoulée, soit à partir du
1er janvier 2027.

### 2. La retraite

Une personne classée **retraitée** par les ressources humaines, **sans trace d'éméritat**, est
**Partie**. Voir [Émérites et retraités](#émérites-et-retraités).

Les ressources humaines classent souvent la personne « retraitée » quelques mois **avant** son
départ. Tant que la date du départ est à venir, la règle ne s'applique pas : cette date est la
**fin d'emploi** de la fiche ou, à défaut, la date de fin du compte dans l'annuaire LDAP. À moins de
trois mois, la personne est en **Départ** ; avant, elle reste **Présente**.

### 3. L'annuaire LDAP, pour le personnel de l'établissement

Quand l'employeur est l'établissement ou n'est pas renseigné, et que la fiche a un vrai uid :

| Ce que dit l'annuaire LDAP | Présence |
|---|---|
| Compte actif | **Présent** (sauf règles 4 et 5) |
| Départ programmé (compte en fermeture) | **Départ** |
| Le compte n'existe plus | **Parti** |

Pour **un autre employeur**, l'annuaire LDAP ne compte pas : un compte hébergé qui ferme
signale souvent la fin d'une convention d'hébergement, pas un départ du laboratoire. Druid
crée alors une tâche **Compte LDAP hébergé en fermeture : départ probable ?** pour qu'une
personne vérifie.

### 4. La fin d'emploi

- Fin d'emploi **passée** : **Parti**.
- Fin d'emploi dans les **3 prochains mois** : **Départ** (fin annoncée). Pour une date
  imprécise, c'est la fin de la période qui compte : `2027` n'est une fin annoncée qu'à partir
  d'octobre 2027.

### 5. La fin d'appartenance prochaine

Une fin d'appartenance dans les **3 prochains mois** donne **Départ**.

### 6. Sinon

La personne est **Présente**.

Pour annoncer un départ, on saisit donc une **date** : la fin d'appartenance pour un départ du
laboratoire, la fin d'emploi pour un départ de l'établissement (fin de contrat, retraite). Une
fin de contrat périmée fait passer la personne en **Partie** : si elle est toujours là, on
saisit sa nouvelle fin d'emploi (ou on l'efface).

:::note[Pour aller plus loin]
Règles implémentées dans `scripts/lib/presence.mjs` (présence, partagée avec les tâches),
`lib/presence.ts` (compte LDAP, employeur), `lib/emeritus.ts` (éméritat), `lib/dates.ts`
(dates) et `lib/ldapEmployer.ts` (employeur déduit du LDAP) du dépôt Druid. Décision 0017 de
la documentation technique.
:::

## Émérites et retraités

L'éméritat peut apparaître à plusieurs endroits : le grade, le type d'emploi, la catégorie de
l'annuaire LDAP. Dès qu'une de ces sources indique un éméritat, Druid attribue un **grade
d'émérite** d'après le corps d'origine :

| Corps d'origine | Grade d'émérite |
|---|---|
| Maître de conférences (MCF, MCF hors classe, MCU-PH) | **MCFEM** |
| Directeur de recherche (DR, DR1, DR2, DRCE) | **DREM** |
| Tous les autres (professeurs, PU-PH, chargés de recherche, corps inconnu) | **PREM** |

Un émérite garde la présence que lui donne l'annuaire LDAP (le plus souvent **Présent**). À
l'inverse, un **retraité sans éméritat** passe en **Parti**, une fois la date de son départ passée.

## Confirmation des appartenances

Les sources automatiques sont imparfaites : l'annuaire LDAP compte des comptes hébergés, des
personnes d'appui, des comptes restés ouverts. Quand une source sûre (une liste envoyée par un
laboratoire, une vérification directe) cite une personne, on **confirme son appartenance** au
laboratoire.

Une confirmation porte sur **une appartenance** (une personne dans un laboratoire), pas sur la
fiche entière. Elle enregistre :

- la **date** de la confirmation ;
- la **source** (par exemple « Liste du labo, juin 2026 ») ;
- son auteur.

La confirmation **ne change jamais la présence** : elle dit seulement qu'une source fiable a
vu la personne dans le laboratoire, ce jour-là. La liste d'un laboratoire ne confirme pas
l'appartenance à un autre.

Elle se fait sur la fiche (**Confirmer l'appartenance**) ou en masse (**Importer une liste
fiable**, menu **Synchroniser** de Personnel). Une liste fiable écrit aussi les départs qu'elle
annonce, sous forme de fins d'appartenance. Voir
[Confirmer une appartenance ou déclarer un départ](/guides/personnes/fiabiliser-statut-rattachement/).

### Les pastilles de confirmation

| Pastille | Signification |
|---|---|
| **Confirmée** | L'appartenance est confirmée ; la source et la date s'affichent au survol. |
| **À reconfirmer** | La confirmation a plus de **18 mois** : elle compte toujours, mais il faut la revoir. |

### Pourquoi c'est important

Les appartenances confirmées délimitent les **membres** d'un laboratoire dans le tableau de bord
(périmètre *Effectifs*, voir
[Publications et attribution](/donnees/publications-attribution/#les-deux-périmètres-du-tableau-de-bord))
et l'export ABES. Une personne présente dont l'appartenance n'est pas confirmée n'est pas prise
en compte dans ce périmètre.

:::note[Avant décembre 2026]
Une **validation** de la fiche imposait un statut (Présent, Départ, Parti) qui l'emportait sur
les sources. Elle a été retirée : à la bascule, chaque validation a été recopiée en confirmation
sur les appartenances en cours de la personne, et les départs validés sans aucune date ont donné
une tâche **Annuaire — départ annoncé sans date**.
:::

## Exemple

Une chercheuse CNRS travaille dans un laboratoire de l'université et y a un compte actif. Sa
fiche indique l'employeur « CNRS » : elle est **Présente**, employeur **CNRS**, compte LDAP
**actif**. Son compte hébergé passe ensuite en fermeture : sa présence ne change pas, mais une
tâche demande de vérifier auprès du laboratoire. Le laboratoire confirme son départ : on
renseigne sa fin d'appartenance, et elle passe en **Partie** (règle 1).

## Limites connues

- **L'employeur doit être renseigné** : une fiche sans employeur suit l'annuaire LDAP comme le
  personnel de l'établissement, et n'entre pas dans le raccourci **Personnels internes**.
- **Le retard de l'annuaire LDAP** : un départ n'y apparaît parfois qu'après plusieurs mois.
  Pendant ce temps, la personne reste Présente, sauf dates de fin renseignées.
- **Les personnes extérieures sans date de fin** restent Présentes indéfiniment : seule une
  date de fin (d'emploi ou d'appartenance) les fait passer en Parti.
- **Un compte LDAP fermé par erreur fait partir la personne** (uid erroné, compte fermé trop
  tôt) : corrigez l'uid ou signalez l'erreur aux ressources humaines ; une confirmation n'y
  change rien.
- **Les dates de fin passées l'emportent sur tout** : une fin d'appartenance saisie par erreur
  dans le passé fait passer la fiche en Parti de ce laboratoire. Corrigez la date.

## Comment signaler une erreur

Une présence ou un employeur vous semble faux ? Vérifiez d'abord l'employeur et les dates de la
fiche, puis voir [Où corriger quoi](/guides/corriger/ou-corriger-quoi/). Pour une erreur de
l'annuaire LDAP, c'est le service des ressources humaines qui corrige.
