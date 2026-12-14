---
title: Graphe CRISalid
description: Ce que Druid envoie à CRISalid (people.csv, structures.csv, retraits d'identifiants sur le bus) et ce qu'il en reçoit (identifiants modifiés dans SoVisu+).
---

Druid est l'**annuaire** d'une installation CRISalid. Le graphe de connaissances de CRISalid (IKG) moissonne les
publications de chaque personne à partir de ses identifiants, et SoVisu+ les montre aux chercheurs. Entre les deux,
quatre flux :

```mermaid
flowchart LR
  D[(Druid)] -- "people.csv, structures.csv" --> B[directory bridge]
  B --> G[(IKG)]
  D -- "retraits d'identifiants (bus)" --> G
  S[SoVisu+] -- "identifiants ajoutés ou retirés (bus)" --> D
  S -. "table Action (rapprochement nocturne)" .-> D
  G --> S
```

1. **Annuaire sortant** : `people.csv` et `structures.csv`, lus par le *directory bridge* (cdb) de CRISalid ;
2. **retraits** : un identifiant retiré d'une fiche est publié sur le bus pour que l'IKG nettoie les publications
   moissonnées avec lui ;
3. **retour de SoVisu+** : un identifiant qu'un chercheur ou une bibliothécaire ajoute ou retire dans SoVisu+ arrive
   par le bus et est repris dans la fiche ;
4. **rapprochement** : chaque nuit, les actions de SoVisu+ que le bus n'a pas livrées sont rejouées.

Les tables sont décrites dans le [modèle de données](../modele-donnees.md#les-échanges-avec-crisalid).

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `server.cjs` (`/api/sync-sovisuplus`, `/api/sync-structures-csv`) | écriture de `people.csv` et `structures.csv` |
| `lib/graph/identifierActions.ts`, `lib/graph/pg.ts`, `lib/graph/publisher.ts`, `lib/graph/bus.ts` | retraits : plan, file d'envoi, publication |
| `scripts/graph_publish.ts` | un passage du publieur (chaque nuit) |
| `lib/graph/inboundActions.ts`, `lib/graph/inboundPg.ts` | actions reçues de SoVisu+ : lecture, effets, écriture |
| `scripts/graph_consume.ts` | consommateur permanent de la file `druid-person-actions` |
| `lib/graph/inboundReconcile.ts`, `scripts/graph_reconcile_sovisuplus.ts` | rapprochement nocturne avec la table `Action` de SoVisu+ |
| `lib/graph/snapshot.ts`, `scripts/import_graph_snapshot.ts`, `scripts/graph/export_graph_identifiers.sh` | instantané de ce que l'IKG contient |
| `scripts/lib/crisalid_key.mjs`, `lib/directory/pg/personKey.ts` | clé d'une personne dans CRISalid, règle d'entrée dans `people.csv`, fiche retrouvée par sa clé ou son ancien uid |
| `lib/directory/pg/crisalidRename.ts` | tâche « Renommer dans CRISalid » quand un changement d'uid ou une fusion change la clé d'une personne |
| `lib/directory/pg/extUidSwitch.ts`, `scripts/switch_ext_uids.ts` | bascule des uid `ext_…` vers l'UUID de la personne (opération unique, voir « Pièges connus ») |

À l'écran : le bouton **Synchroniser avec SoVisu+** de l'Administration écrit les deux fichiers et affiche leur
date.

## Données lues et écrites

- **Écrit hors de la base** : `people.csv` et `structures.csv`, dans le dossier partagé avec cdb (`CDB_DATA_PATH`,
  `CDB_STRUCT_PATH`).
- **Écrit** : `graph_identifier_state` (ce que Druid croit que l'IKG contient), `graph_action` (file d'envoi des
  retraits, une ligne par message), `inbound_graph_action` (journal des actions reçues, clé d'idempotence), et les
  identifiants des fiches (`person_identifier`, `person_identifier_source`, rejets dans `alignment_candidate`).
- **Lu** : la table `Action` de SoVisu+, en lecture seule (`SOVISUPLUS_DATABASE_URL`).
- Le liant est la **clé de la personne** : son uid, sinon l'UUID de la personne (`person.id`). La personne
  `local-<clé>` du graphe est la fiche de même clé ; une structure est `local-<local_id>`. Seul
  `scripts/lib/crisalid_key.mjs` écrit ou lit ce préfixe pour une personne (un test l'impose).

## Règles

### people.csv et structures.csv

1. `structures.csv` s'écrit d'abord, puis `people.csv`, dont la structure principale pointe vers le `local_id` d'une
   structure : un échec de la première étape arrête la seconde.
2. `people.csv` a une ligne par personne, sous sa clé (`tracking_id` et `local`). Une fiche avec un uid sort toujours.
   Une fiche sans uid sort sous l'UUID de sa personne si elle a un identifiant que l'IKG sait moissonner (ORCID,
   IdRef, IdHAL, IdHAL_i ou Scopus ; OpenAlex ne compte pas), selon l'option d'instance `CRISALID_EXPORT_NO_UID` :
   `former` (par défaut), seulement si elle a perdu un uid (`person.extra.former_uid` : les anciens `ext_…`, que
   CRISalid connaît déjà) ; `on`, toutes ; `off`, aucune. Les fiches non exportées sont comptées ; une clé en
   double ne sort qu'une fois. Les appartenances qualifiées arrivent déjà regroupées sur la ligne `PRINCIPAL`.
   La règle est évaluée à chaque export et doit changer rarement : une personne qui sort de `people.csv` reste figée
   dans le graphe, l'IKG ignorant les suppressions. La détection des identifiants partagés (`sync_tasks.cjs`) suit
   la règle avec l'option à `on`, pour que les doublons d'une fiche sans uid soient réglés avant son entrée : l'IKG
   refuse une personne qui arrive avec l'identifiant d'une autre.
3. Les dates imprécises sont étendues pour cdb : un début au premier jour de sa période, une fin au dernier.
4. Quand le publieur est actif, l'export lance d'abord un passage du publieur : `people.csv` retire l'identifiant de
   la personne, mais seul un retrait publié fait nettoyer ses publications. L'export est refusé s'il reste des
   retraits à envoyer. Un retrait que l'IKG refuse encore pour ce type d'identifiant est bloqué : `people.csv` garde
   alors l'ancienne valeur, pour que le retrait puisse partir plus tard.

### Retraits vers le graphe

5. Le publieur compare les identifiants principaux de l'annuaire avec `graph_identifier_state` et en déduit les
   **retraits** à envoyer, au format des actions de SoVisu+. Les ajouts passent par `people.csv`.
6. Un message ne compte comme envoyé que si le bus l'a confirmé **et** routé vers une file (`mandatory`) : un message
   sans destinataire revient en échec au lieu de disparaître.
7. Un passage de plus de 25 retraits est refusé (code 2) sans `--force` : c'est le signe d'une erreur de masse plutôt
   que de corrections.
8. L'IKG n'accuse pas réception : seul l'instantané suivant (`import_graph_snapshot`) dit si un retrait a été
   appliqué.
9. `DRUID_GRAPH_ACTIONS` règle le publieur : `off` (par défaut), `dry-run` (plan calculé, rien d'enregistré ni
   d'envoyé), `on`.

### Retour de SoVisu+

10. Depuis CRISalid 1.7, SoVisu+ publie chaque ajout ou retrait d'identifiant. Druid doit le reprendre : sinon son
    prochain `people.csv` annulerait le choix du chercheur.
11. Effets d'une action :
    - un **retrait** par le chercheur est appliqué et noté « Rejeté », pour qu'aucun alignement ne ramène la valeur ;
    - un **ajout authentifié** par le chercheur devient l'identifiant principal, même sur un rejet antérieur ;
    - un **ajout non authentifié** (bibliothécaire) ne remplit qu'un type d'identifiant vide ;
    - une valeur portée par une autre fiche n'est **jamais** écrite ;
    - dans tous les cas la source est enregistrée (`sovisuplus`, ou `sovisuplus:auth` pour un ajout authentifié),
      visible dans le panneau des sources de la fiche.
12. Un message nomme la personne par sa clé dans le graphe. Druid retrouve la fiche par son uid, par l'UUID de sa
    personne, puis par un uid qu'elle a perdu (`person.extra.former_uid`) : un message parti avant un renommage
    atteint encore la fiche, et l'état connu du graphe suit sa clé actuelle.
13. Chaque message s'applique en une transaction, journalisée sous l'auteur `sovisuplus:<personne>`, avec sa ligne dans
    `inbound_graph_action` : un message déjà vu n'a pas d'effet. Un message qui échoue trois fois part dans la file
    des lettres mortes.
14. `DRUID_GRAPH_INBOUND` règle le consommateur et le rapprochement : `off` (par défaut), `dry-run` (le message est
    journalisé avec ses effets prévus, rien d'autre ; il est rejoué au passage à `on`), `on`.
15. Le rapprochement nocturne relit la table `Action` de SoVisu+ sur 30 jours et rejoue, avec le code du
    consommateur, les actions jamais reçues. Il vérifie d'abord la forme de la table et s'arrête en erreur si elle a
    changé, plutôt que de la lire de travers.

### Discrétion

16. Les journaux du publieur, du consommateur et du rapprochement nomment des personnes et des types d'identifiant,
    jamais une valeur.

## Tâches planifiées liées

Chaque nuit : sauvegarde, `graph_reconcile_sovisuplus` (dans le conteneur du consommateur, seul relié à la base de
SoVisu+), `graph_publish`. Le consommateur `graph_consume` est un service permanent. Voir
[Tâches planifiées](../exploitation/taches-planifiees.md#le-service-permanent).

## Tests

`scripts/tests/cdb-export.cjs` (les deux fichiers), `graphIdentifierActions.test.ts`, `graphInboundActions.test.ts`,
`graphInboundReconcile.test.ts`, `graphSnapshot.test.ts`, `extUidSwitch.test.ts`, et sur PostgreSQL
`graphActions.integration.test.ts`, `graphInbound.integration.test.ts`, `graphInboundReconcile.integration.test.ts`,
`extUidSwitch.integration.test.ts`.

## Pièges connus

- Les **clés** sont la clé de la personne (uid, sinon UUID) et le `local_id` : changer l'uid d'une fiche (compte LDAP
  obtenu plus tard, fusion) ou le `local_id` d'une structure crée une autre personne ou une autre structure dans le
  graphe, que l'IKG refuse si elle arrive avec les identifiants de l'ancienne. La personne doit d'abord être renommée
  dans CRISalid : le changement d'uid et la fusion ouvrent pour cela une tâche « Renommer dans CRISalid »
  ([Tâches et doublons](taches-doublons.md#fusion)).
- La **bascule des uid `ext_…`** (`scripts/switch_ext_uids.ts`) change la clé de toutes ces personnes d'un coup. Ordre
  imposé : geler l'export de `people.csv`, le DAG cdb, les passages du graphe et le consommateur ; écrire les paires
  (`--pairs-out`, à blanc) ; renommer les personnes dans CRISalid (Neo4j et SoVisu+) ; appliquer (`--apply`) ;
  exporter, puis tout reprendre. Un export entre l'application et le renommage enverrait les personnes sous leur UUID
  avec les identifiants des anciennes, que l'IKG refuserait. Les caches (alignements, parcours) retrouvent leurs
  entrées sous l'ancien uid à la lecture et les reclassent à leur passage suivant.
- La table `Action` est interne à SoVisu+ : une montée de version peut la changer, d'où la vérification de forme.
- SoVisu+ garde en mémoire les messages qu'il n'a pas pu publier et les perd au-delà de 100 : c'est la raison du
  rapprochement nocturne.
- `graph_publish` qui sort en code 2 n'est pas une panne : voir
  [Incidents](../exploitation/incidents.md#graph_publish-sarrête-en-code-2).

## Décisions

- Druid ne pousse vers le graphe que des **retraits** d'identifiants ; les ajouts passent par `people.csv` ([0012](../decisions/0012-graphe-retraits-seulement.md)).
- Un choix fait dans SoVisu+ par le chercheur l'emporte, et Druid le garde.
