---
title: "Fiabiliser l'annuaire d'un laboratoire avant l'envoi à CRISalid"
description: "Parcours complet : appartenances confirmées, départs, doublons, identifiants, puis export vers SoVisu+."
sidebar:
  order: 1
---

:::note[En bref]
- **Objectif :** que la liste des membres d'un laboratoire soit juste (qui est là, dans
  quelle équipe, avec quels identifiants) avant de l'envoyer à CRISalid, qui moissonnera
  leurs publications.
- **Pour qui :** services centraux, avec un administrateur Druid pour les doublons.
- **Durée :** une demi-journée pour un laboratoire de 100 personnes, plus le temps de
  réponse du laboratoire.
- **Il vous faut :** une liste des membres à jour, fournie par le laboratoire (direction ou
  gestion), idéalement avec e-mail ou identifiant de compte.
:::

CRISalid moissonne les publications **des personnes que Druid lui transmet**, avec **leurs
identifiants**. Une personne partie restée « Présente », une personne présente absente de
l'annuaire, un ORCID manquant : autant de publications perdues ou mal attribuées. Ce parcours
enchaîne les guides dans le bon ordre.

## Étape 1 — Faire l'état des lieux

1. Dans **Personnel**, filtrez sur le laboratoire (**Labo (affil. principale)**).
2. Notez le nombre de fiches, puis ouvrez **Toutes les analyses d'effectifs** (tableau de bord) : répartition par présence et employeur,
   couverture des identifiants. Gardez ces chiffres : ils serviront à mesurer le progrès.
3. Filtrez **Confirmation › Non confirmée** (et **À reconfirmer**) : ce sont les fiches à traiter en priorité.

Voir [Rechercher et filtrer les personnels](/guides/personnes/rechercher-filtrer/).

## Étape 2 — Régler les doublons

Une personne présente deux fois fausse tous les comptes. Dans **Personnel › À traiter ›
Tâches**, choisissez le laboratoire et la famille de tâches, puis traitez-les une à une dans le panneau qui
s'ouvre (la suivante s'ouvre après chaque clôture) :

- **Annuaire — deux fiches pour la même personne** : fusionnez (**Fusionner en série** pour
  les enchaîner) ;
- **Annuaire — appartenances à qualifier** : choisissez la ligne principale (concomitant ou
  successif).

Voir [Traiter un doublon](/guides/personnes/traiter-un-doublon/). Réservé aux administrateurs
Druid : sinon, transmettez la liste au [support](/guides/support/).

## Étape 3 — Relier les fiches à l'annuaire de l'établissement

*Si votre instance est reliée à un annuaire LDAP.*

1. **Outils d'alignement › Alignement LDAP › Rechercher manquants** : rattachez les fiches
   sans uid à leur compte.
2. **Vérifier les existants** : reportez les changements de l'annuaire (grades, dates) et
   regardez les **Orphelins** du laboratoire : ce sont souvent des départs.

Voir [Aligner avec l'annuaire LDAP](/guides/identifiants/aligner-ldap/).

## Étape 4 — Confronter à la liste du laboratoire

Comparez la liste du laboratoire à celle de Druid, personne par personne :

| Situation | Que faire |
|---|---|
| Présente dans les deux, fiche correcte | Rien : son appartenance sera confirmée à l'étape 5. |
| Présente dans Druid, **partie** d'après le labo | Gardez-la dans la liste avec le statut « parti » et sa date : l'import de l'étape 5 écrira sa fin d'appartenance. Pour un départ de l'établissement, renseignez aussi la **fin d'emploi**. |
| Présente dans Druid, **employée par un organisme** (CNRS, Inserm…) | Renseignez l'**Établissement employeur** : elle quitte les **Personnels internes** et son compte LDAP hébergé ne décide plus de sa présence. |
| Mauvaise **équipe** ou mauvais **rattachement principal** | Corrigez la carte **Appartenances & historique**. |
| Absente de Druid | Demandez la création de sa fiche (bouton **Nouveau**, administrateurs techniques). |

Une date approximative suffit : `2025` ou `2025-09` (voir
[Saisir des dates imprécises](/guides/personnes/dates-imprecises/)).

## Étape 5 — Importer la liste du laboratoire

Une fois les fiches corrigées, importez la liste **avec le laboratoire comme source** :
**Personnel › Synchroniser › Importer une liste fiable** (labo de la liste, source « Liste du
labo, septembre 2026 », date de la liste). L'import :

- **confirme** l'appartenance au laboratoire des personnes présentes ;
- **termine** l'appartenance des personnes que la liste dit parties (à leur date, sinon à la
  date de la liste) ;
- écarte, pour examen à la main, les départs sans date, les homonymes et les non-trouvés.

Sans droit d'import, confirmez fiche par fiche avec **Confirmer l'appartenance**. Voir
[Confirmer une appartenance ou déclarer un départ](/guides/personnes/fiabiliser-statut-rattachement/).

:::tip[Point de contrôle]
Filtrez de nouveau le laboratoire avec **Confirmation › Non confirmée** : il ne doit rester que
des fiches volontairement écartées (personnes d'appui, par exemple).
:::

## Étape 6 — Compléter les identifiants

Suivez le tutoriel [Compléter les identifiants d'un laboratoire de A à Z](/tutoriels/identifiants-labo-a-z/).
C'est l'étape la plus longue, mais la plus utile pour CRISalid : sans identifiant, une
personne n'est retrouvée que par son nom.

## Étape 7 — Envoyer à CRISalid

*Si votre instance permet l'export vers CRISalid.*

1. Ouvrez **Administration** et cliquez sur **Synchroniser avec SoVisu+** : Druid régénère
   la liste des structures, puis celle des chercheurs (identifiants, structure principale,
   dates), envoyées à CRISalid.
2. Vérifiez la date du dernier export affichée sous le bouton.

CRISalid prend en compte la nouvelle liste à son prochain passage (en général le lendemain),
puis moissonne les publications au fil des jours.

## Étape 8 — Vérifier le résultat

Quelques jours plus tard :

- dans SoVisu+, les membres du laboratoire apparaissent avec leurs publications ;
- dans le tableau de bord du laboratoire, la vue **Publications › Sources** montre la part des
  publications trouvées par CRISalid ;
- le périmètre **Effectifs** reconnaît désormais les membres confirmés (après régénération du
  tableau de bord).

## Récapitulatif

- [ ] Doublons du laboratoire traités
- [ ] Fiches reliées à l'annuaire LDAP (si disponible)
- [ ] Départs, employeurs, équipes et rattachements corrigés
- [ ] Liste du laboratoire importée : appartenances confirmées, départs écrits
- [ ] Identifiants complétés
- [ ] Liste envoyée à CRISalid
- [ ] Résultat vérifié dans SoVisu+ et dans la vue Sources

## Et ensuite

Une confirmation vaut **18 mois** : planifiez la même revue chaque année, par exemple à la
rentrée. Les appartenances **À reconfirmer** ressortent avec le filtre **Confirmation**.

## Voir aussi

- [Statuts des personnes](/donnees/statuts-des-personnes/)
- [Appartenances et rattachement](/donnees/appartenances-rattachement/)
