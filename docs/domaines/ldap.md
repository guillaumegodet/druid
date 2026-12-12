---
title: LDAP
description: La synchronisation avec l'annuaire LDAP de l'établissement — ce qu'elle lit, ce qu'elle propose, ce qu'elle écrit seule, et les arrivées et départs.
---

Sur une instance reliée à l'annuaire LDAP de son établissement, Druid y lit le personnel et ses structures pour
compléter les fiches, rattacher les fiches sans compte et repérer les départs. Le LDAP n'écrit jamais seul dans
l'annuaire, sauf les champs fusionnés par source, où il n'est qu'une source parmi d'autres. Tout le reste est proposé à
la revue d'un administrateur de l'établissement.

La fonction n'existe que sur une instance qui a la capacité `HAS_LDAP` et les variables `LDAP_URL`, `LDAP_BIND_DN`,
`LDAP_BIND_PASSWORD` ; ailleurs, les écrans et les routes LDAP sont absents (voir
[Configuration](../exploitation/configuration.md)).

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `scripts/sync_ldap.cjs` | lit tout le personnel dans `ldap_status_cache.json` |
| `scripts/sync_ldap_candidates.cjs` | cherche un compte pour chaque fiche sans uid, par e-mail → `ldap_candidates_cache.json` |
| `scripts/sync_structures_ldap.cjs` | lit les structures (`supannEntite`) → `structures_ldap_cache.json` |
| `scripts/lib/ldap_common.cjs` | connexion commune (URL, compte de service, TLS) |
| `scripts/lib/ldap_person.cjs` | recherche directe d'un uid (« Remplir depuis le LDAP ») |
| `scripts/lib/ldap_moves.cjs` | arrivées et départs depuis une date |
| `lib/directory/ldap.ts` | calculs purs : écarts, candidats, structures, « Marquer parti » |
| `lib/directory/pg/ldapCommands.ts` | écriture des revues, en une transaction |
| `lib/directory/pg/ldapObserve.ts` | dépôt des valeurs LDAP dans les champs fusionnés par source |
| `lib/hrId.ts` | n° agent (`supannEmpId`) |
| `server.cjs` | lancement des scripts (`/api/sync-ldap-trigger`…), recherches directes (`/api/ldap/…`) |

À l'écran : **Outils d'alignement › Alignement LDAP**, avec trois onglets — **Rechercher manquants**, **Vérifier les existants**,
**Arrivées et départs** — et la revue des structures depuis **Structures**. Toutes ces actions demandent le droit
établissement.

## Données lues et écrites

- **Lu** dans le LDAP : comptes du personnel (`supannPerson`, population `PERSONNEL`) — état du compte (`dynaEtat`),
  catégorie, corps, civilité, date de naissance, eppn, fin d'emploi (`supannEmpProfil`), n° agent ; structures
  (`supannEntite`, recherche et composantes).
- **Écrit sans revue** : `person_field_value` (source `ldap`) et la projection des colonnes de `person`.
- **Écrit après revue** : `person` (uid, état du compte, n° agent, dates de fin, notes), `membership` (fin
  d'appartenance), `structure`.
- Les trois caches JSON sont à la racine de l'application ; ils doivent survivre à un redéploiement (voir
  [Déploiement](../exploitation/deploiement.md)).

## Règles

### Synchronisation

1. `sync_ldap.cjs` ne fait que lire : il remplace le cache et ne touche pas la base. Il se lance depuis l'interface ;
   une deuxième demande pendant qu'il tourne reçoit 409.
2. À la fin d'un passage réussi, le serveur dépose les valeurs LDAP des **champs fusionnés par source** (`ldapObserve.ts`) :
   date de naissance, grade, civilité, type d'emploi et fin d'emploi de chaque fiche dont l'uid est dans le cache,
   enregistrés comme source `ldap`, puis les colonnes de `person` recalculées. Une correction manuelle l'emporte ; une
   valeur LDAP qui la contredit ensuite ouvre un conflit (À traiter › Conflits de sources).
3. Une fiche dont l'uid **manque** du cache n'est pas touchée : un compte absent n'est pas un compte sans valeur. De
   même, une fin d'emploi absente du LDAP n'efface pas celle qui est enregistrée.
4. Un **compte hébergé** (personne employée par un autre établissement : CNRS, Inserm…) décrit le compte, pas l'emploi :
   son corps et sa catégorie ne sont pas retenus comme grade, et un ancien grade LDAP est retiré. Son état ne dit rien
   de la présence.
5. Tant que le dépôt des valeurs tourne (une quarantaine de secondes), la synchronisation compte comme en cours :
   l'écran attend la fin, et une nouvelle demande reçoit 409. Une revue appliquée pendant ce dépôt verrouillait les
   mêmes personnes dans l'autre ordre ; une commande interbloquée est désormais rejouée.

### Vérifier les existants

6. L'écart se calcule sur **toutes** les lignes qui portent l'uid (une personne à plusieurs appartenances a plusieurs
   lignes). Une valeur vide dans le LDAP n'est jamais proposée : la revue ne vide pas un champ.
7. Les champs fusionnés par source ne sont pas proposés (ils passent par la règle 2). Restent l'**état du compte**,
   pour un employé de l'établissement seulement, et le **n° agent** : proposé coché s'il manque, décoché s'il diffère
   (deux personnes mêlées sur une fiche, ou un mauvais uid).
8. Appliquer écrit les valeurs cochées, ajoute `LDAP` aux sources de la fiche et une ligne datée dans ses commentaires.
9. La revue liste aussi les fiches dont l'uid n'existe plus dans le LDAP, et les comptes LDAP sans fiche.

### Rechercher manquants

10. `sync_ldap_candidates.cjs` cherche, pour chaque fiche sans uid qui a un e-mail, le compte de même `mail`. Un seul
    compte donne une proposition ; plusieurs homonymes demandent un choix.
11. Rattacher écrit l'uid, et la civilité, le grade et la date de naissance du compte quand la fiche n'en a pas,
    comme valeurs de source `ldap`.
    L'identité LDAP est reprise du cache, jamais de la requête. Un uid déjà porté par une autre personne n'est pas
    écrit : c'est une fusion à faire (voir [Tâches et doublons](taches-doublons.md#fusion)).

### Arrivées, départs, structures

12. **Arrivées et départs** interroge le LDAP en direct depuis une date. Une arrivée est un compte créé depuis
    (`createTimestamp`) ou pré-créé (`dynaEtat` A). Un départ est un compte dont l'état (`supannRessourceEtatDate`) est
    passé depuis en sursis, verrouillé ou inactif. Une personne revenue avec son ancien compte n'apparaît pas.
    Un correspondant de « Mon suivi » au rôle gestion lit aussi cette liste, réduite aux comptes affectés (affectation
    principale ou autre) aux labos de son portefeuille ; marquer parti reste une écriture de fiche, soumise au droit
    sur la fiche. **Rattacher** crée la fiche d'une arrivée dans un de ces labos, avec sa date d'arrivée, son type et
    son équipe, et confirme l'appartenance du même geste (voir
    [Tâches et doublons](taches-doublons.md#rattacher-une-arrivée-ldap)) ; « Créer » ouvre le formulaire complet.
13. **Marquer parti** passe l'état du compte à départ et pose la date comme fin d'emploi et fin d'appartenance, sauf
    si une fin antérieure est déjà connue, avec une note datée. C'est la décision de la personne qui clique : la fin
    d'emploi est enregistrée comme une correction manuelle.
14. **Structures** : la revue propose les mises à jour et les créations ; la clé de rapprochement est le code
    d'entité (`supannCodeEntite`), qui est le `local_id` de la structure. Les entités purement administratives sont
    exclues.
15. **Remplir depuis le LDAP** (création d'une fiche) cherche un uid en direct, pour une personne trop récente pour le
    cache (`/api/ldap/person/:uid`). Le droit établissement lit tout compte ; un correspondant au rôle gestion, les
    seuls comptes affectés aux labos de son portefeuille (« introuvable » sinon), pour « Rattacher ».

### Effet sur le statut

16. L'état du compte est l'un des trois axes du statut : un compte disparu ou en fermeture signale un départ, qu'aucun
    statut saisi ne contredit. Voir
    [le statut en trois axes](../modele-donnees.md#le-statut-en-trois-axes).

## Tâches planifiées liées

Les trois scripts se lancent depuis l'interface, pas depuis l'ordonnanceur. Trois règles de `sync_tasks.cjs` lisent le
cache LDAP (voir [Tâches et doublons](taches-doublons.md#les-règles-de-détection)) :

- `rh_depart` : emploi terminé dans le LDAP alors que la notice IdRef cite encore l'établissement ;
- `uid_ldap_disponible` : fiche sans compte dont le n° agent est celui d'un compte qu'aucune fiche ne porte ;
- `hebergement_fin` : compte hébergé en fermeture.

## Tests

`ldapEmployer.test.ts`, `ldapMoves.test.ts`, `ldapPerson.test.ts`, `hrId.test.ts`, et
`pgLdapAlign.integration.test.ts` (revues sur PostgreSQL).

## Pièges connus

- **La base de recherche des personnes est écrite en dur** dans `sync_ldap.cjs` : c'est celle de l'instance d'origine.
  Une autre instance doit l'adapter.
- `ldap_common.cjs` arrête le processus si les variables `LDAP_*` manquent : le serveur ne charge les modules LDAP qu'à
  la demande, pour démarrer sans elles.
- Un cache manquant après un redéploiement vide les revues sans erreur (voir
  [Incidents](../exploitation/incidents.md#une-page-dalignement-ou-de-synchronisation-na-plus-rien-à-proposer-après-un-déploiement)).
- Les arrivées et départs lisent l'état daté du compte, pas sa création : un compte actif ne date pas une arrivée.

## Décisions

- Le LDAP est une source des champs fusionnés, pas une autorité : une correction manuelle l'emporte ([0010](../decisions/0010-provenance-par-champ.md)).
- Un compte hébergé ne dit rien de l'emploi ni de la présence ([0008](../decisions/0008-statut-en-trois-axes.md)).
- La présence se déduit des sources seules ([0017](../decisions/0017-presence-deduite-des-sources.md)).
