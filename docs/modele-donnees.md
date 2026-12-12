---
title: Modèle de données
description: Les entités de la base de Druid, leurs liens, et les règles qui les traversent (dates imprécises, statut en trois axes, provenance par champ, journaux).
---

La base PostgreSQL de Druid tient l'**annuaire** (personnes, appartenances, structures, établissements) et le
**travail** fait dessus (alignements, tâches, imports, fusions). S'y ajoutent les tables de quelques fonctions
(appels à projets, rapports, lettre d'information) et celles des échanges avec CRISalid. Les **publications** n'y sont
pas : le tableau de bord les lit dans les exports de druid-biblio.

Cette page explique les liens et les règles ; la liste complète des colonnes est dans le
[schéma de la base](reference/schema.md), généré depuis les commentaires des migrations.

## Les domaines

| Domaine | Tables |
|---|---|
| annuaire | `person`, `membership`, `membership_team`, `structure`, `establishment`, `ref_corps_grade`, `person_link` |
| identifiants | `person_identifier`, `person_identifier_source`, `person_identifier_check`, `structure_identifier` |
| provenance par champ | `person_field_value`, `field_source_priority` |
| travail sur l'annuaire | `alignment_candidate`, `structure_alignment_candidate`, `structure_alignment_search`, `task`, `task_event`, `import_batch`, `import_row`, `merge_log`, `sync_state`, `align_cache` |
| journal | `audit_log` |
| CRISalid | `graph_identifier_state`, `graph_action`, `inbound_graph_action` |
| appels à projets | `funder`, `funding_programme`, `funding_call`, `call_collection`, `call_match_run`, `call_match`, `call_feedback`, `call_eligibility_rule`, `call_eligibility`, `call_passage`, `person_thesis`, `person_thesis_check` |
| tableaux de bord | `report`, `report_share`, `report_generation`, `newsletter_item`, `axis_review`, `collab_pair_feedback`, `benchmark_peer_group` |

## L'annuaire

```mermaid
erDiagram
  person ||--o{ membership : "appartient"
  structure ||--o{ membership : "labo"
  membership ||--o{ membership_team : "équipes"
  structure ||--o{ membership_team : "équipe"
  structure |o--o{ structure : "parent"
  establishment |o--o{ structure : "établissement"
  establishment |o--o{ person : "employeur"
  person ||--o{ person_identifier : "identifiants"
  person ||--o{ person_link : "profils web"
  structure ||--o{ structure_identifier : "identifiants"
```

- Une **personne** (`person`) porte ce qui ne dépend pas du labo : nom, uid, emploi, identifiants. Son `uid` est
  celui du LDAP de l'établissement, ou `ext_<n>` pour une personne sans compte ; il est unique sans tenir compte de la
  casse.
- Une **appartenance** (`membership`) la relie à un labo, avec un type, un rôle (`PRINCIPAL`, `SECONDAIRE`,
  `HISTORIQUE`) et des dates. Une personne en a une ou plusieurs ; le labo de rattachement se déduit d'elles. Une
  appartenance sans labo connu garde son libellé dans `lab_label`.
- Les **équipes** d'une appartenance (`membership_team`) sont des structures de niveau 1 **filles de son labo** : un
  nom d'équipe saisi qui ne correspond à aucune équipe du labo reste dans `team_labels`, sans lien.
- Les **structures** forment un seul arbre (`parent_id`) : établissement (niveau 4), regroupement (3), labo (2),
  équipe (1).
- Un **établissement** (`establishment`) est un employeur ou une tutelle.

L'application lit l'annuaire **une ligne par appartenance**, les champs de la personne répétés sur chacune, puis
regroupe les lignes d'une même personne en une fiche (`lib/directory/pg/directoryRows.ts`, `lib/directory/people.ts`).
C'est l'héritage de Grist, où chaque ligne était une appartenance : l'identifiant numérique d'une fiche
(`gristRowId`) est l'`id` d'une de ses appartenances, et les tâches et les imports qui nomment une fiche gardent
cette appartenance (`membership_id`) en plus de la personne.

## Les dates imprécises

Une date d'emploi, d'appartenance, de naissance ou de thèse peut n'être connue qu'à l'année ou au mois : le domaine
`fuzzy_date` accepte `AAAA`, `AAAA-MM` et `AAAA-MM-JJ`, et refuse un jour qui n'existe pas. Pour trier et filtrer en
SQL, des colonnes générées donnent le premier jour de la période d'un début (`employment_start_lower`,
`start_lower`) et le dernier jour d'une fin (`employment_end_upper`, `end_upper`) : une fin « 2027 » se lit
2027-12-31. La même règle est écrite en TypeScript dans `lib/dates.ts`.

## Le statut en trois axes

Le statut d'une personne n'est pas une colonne : il se calcule sur trois axes indépendants (`lib/presence.ts`).

| Axe | Valeurs | D'où il vient |
|---|---|---|
| employeur | `home`, `external`, `unknown` | `employer_id` : l'établissement de l'instance, un autre, ou rien |
| présence dans l'unité | `PRESENT`, `DEPART` (départ annoncé), `PARTI` | calculée, voir ci-dessous |
| compte LDAP | `active`, `closing`, `none` | le cache de la synchronisation LDAP, pour un uid qui n'est pas `ext_` |

La **présence** se déduit des sources seules ([décision 0017](decisions/0017-presence-deduite-des-sources.md)),
dans cet ordre (`scripts/lib/presence.mjs`, partagé par `lib/presence.ts` et `scripts/sync_tasks.cjs`) :

1. fin d'appartenance passée : `PARTI` (de cette unité, même si l'emploi continue) ;
2. retraité sans éméritat : `PARTI`, sauf départ en retraite à venir (fin d'emploi, à défaut fin du compte LDAP
   `accountEnd` du cache) : `DEPART` dans les trois mois, sinon les règles suivantes ;
3. compte LDAP disparu (`PARTI`) ou en fermeture (`DEPART`), sauf pour une personne employée par un autre
   établissement, et seulement si le cache LDAP est chargé ;
4. fin d'emploi passée (`PARTI`) ou dans les trois mois (`DEPART`) ;
5. fin d'appartenance dans les trois mois (`DEPART`) ;
6. sinon `PRESENT`.

Aucun statut saisi ne l'emporte. Une liste fiable **confirme les appartenances** qu'elle cite
(`membership.confirmed_on`, `confirmed_source`, `confirmed_by`) : la confirmation délimite les effectifs des bilans
bibliométriques et de l'export ABES, jamais la présence. Elle s'écrit par `POST people/confirmations`
(`confirmMemberships`), qui porte aussi une fin d'appartenance et, sur demande, l'effacement d'une fin d'emploi
(correction manuelle). L'ancienne validation de présence (colonnes `person.presence_*`, supprimées en décembre 2026)
est archivée dans `person_presence_validation_2026` (qui a validé quoi, quand, d'après quelle liste). Le chargeur des jeux de données (`lib/seed/directory.ts`) traduit
une fiche validée en appartenances confirmées, comme la reprise de décembre 2026.

Un compte LDAP chez un autre employeur est un compte d'hébergement : il ne dit rien de la présence.

## La provenance par champ

Plusieurs sources donnent les mêmes champs d'une personne (LDAP, liste RH, annuaire d'un partenaire, liste d'un labo,
saisie dans la fiche). Pour les champs **fusionnés par source**, chacune garde sa dernière valeur dans
`person_field_value`, et la colonne de `person` n'est qu'une **projection** recalculée par l'application après chaque
écriture (`lib/directory/fieldMerge.ts`) :

1. une valeur saisie à la main (`manual`) l'emporte toujours, même vide ;
2. sinon la source la plus sûre l'emporte, selon `field_source_priority` (rang le plus bas ; une source non listée
   passe après les autres), puis la valeur la plus récemment observée ;
3. une valeur compatible et plus précise affine le résultat (naissance `1980` + `1980-05-12` → `1980-05-12`) ;
4. une source qui contredit une correction manuelle **après** elle ouvre un conflit à revoir ; un désaccord que
   l'auteur de la correction connaissait déjà (`acknowledged`) n'en ouvre pas.

Les champs fusionnés aujourd'hui : `birth_date`, `civility`, `corps_grade`, `employment_type`, `employer_id`,
`employment_start`, `employment_end`, `no_research_duty` (case « Sans obligation de recherche », voir
[l'annuaire](domaines/annuaire.md#sans-obligation-de-recherche)). L'ordre des sources se règle par instance (Administration › Sources des fiches) ;
une migration qui ajoute les valeurs par défaut d'un champ ne touche jamais un rang personnalisé (`customized`).

Les **identifiants** suivent le même principe sans projection : `person_identifier` est la liste qu'affiche la fiche,
`person_identifier_source` garde chaque source qui a apporté ou confirmé une valeur, même après son retrait. Retirer
un identifiant dans la fiche enregistre une décision « Rejeté » dans `alignment_candidate`, que les scripts
d'alignement respectent ensuite. Une même valeur portée par deux personnes apparaît dans la vue
`identifier_conflict` : un doublon à fusionner ou un identifiant à corriger.

Les identifiants des **structures** vont dans `structure_identifier`, plusieurs par type si besoin ; les colonnes
`ror`, `rnsr` et `idref` de `structure` sont la projection des valeurs principales confirmées.

## Le travail sur l'annuaire

```mermaid
erDiagram
  person ||--o{ alignment_candidate : "candidats"
  person |o--o{ task : "tâches"
  task ||--o{ task_event : "fil"
  import_batch ||--o{ import_row : "écarts"
  import_batch |o--o{ person_field_value : "valeurs importées"
  person |o--o{ merge_log : "fiche gardée"
```

- **Alignements** : un script propose des profils (`alignment_candidate`), une personne les valide ou les rejette ;
  la valeur validée est écrite dans la fiche (`applied`).
- **Tâches** (`task`, fil `task_event`) : ce qui se règle hors de Druid. Une règle de détection
  (`scripts/sync_tasks.cjs`) crée une tâche par situation (`key`), la ferme seule quand la situation disparaît
  (`resolue_auto`) et ne recrée jamais une tâche fermée à la main.
- **Imports** (`import_batch`) : une table d'arbitrage (`import_row`, une décision par écart entre la liste et
  l'annuaire), ou un import appliqué dont toutes les valeurs, marquées de son `import_batch_id`, peuvent être annulées
  ensemble.
- **Fusions et suppressions** (`merge_log`) : la fiche retirée est gardée entière (`dropped_snapshot`), avec l'état
  d'avant de la fiche gardée, pour pouvoir revenir en arrière.

## Les journaux

- `audit_log` garde chaque insertion, modification et suppression des tables de l'annuaire et des décisions, avec
  l'auteur (`druid.actor`) et les états avant et après. Une modification qui ne touche que des dates de contrôle
  (`updated_at`, `verified_at`, `checked_at`, `observed_at`) n'y entre pas. Voir
  [Base de données](exploitation/base-de-donnees.md#le-journal-daudit).
- `task_event`, `merge_log`, `report_generation` et `call_collection` sont eux-mêmes des journaux : ils ne passent pas
  par `audit_log`.

## Les échanges avec CRISalid

```mermaid
erDiagram
  graph_identifier_state ||--o{ graph_action : "retraits à envoyer"
  inbound_graph_action }o--|| person : "identifiant reçu"
```

Le liant est l'uid : une personne `local-<uid>` du graphe est la fiche de même uid. Druid garde ce qu'il croit que le
graphe contient (`graph_identifier_state`) ; la différence avec l'annuaire donne les retraits à publier
(`graph_action`, une ligne par message). Dans l'autre sens, chaque identifiant modifié dans SoVisu+ arrive par le bus
et laisse une ligne dans `inbound_graph_action`, qui sert aussi de clé d'idempotence. Ces tables sont reliées par
l'uid, pas par des clés étrangères.

## Les autres fonctions

- **Appels à projets** : `funder` → `funding_programme` → `funding_call` ; un moteur de rapprochement produit des
  `call_match` par passage (`call_match_run`) ; les avis des utilisateurs (`call_feedback`) sont rattachés à la paire,
  pas à la ligne, pour survivre à un nouvel import. L'éligibilité par étape de carrière (`call_eligibility_rule`,
  `call_eligibility`) s'appuie sur les thèses (`person_thesis`). `call_passage` garde les vecteurs des textes pour
  l'assistant « Mon projet ».
- **Rapports** (`report`, `report_share`, `report_generation`), **lettre d'information** (`newsletter_item`),
  **axes stratégiques** (`axis_review`), **avis sur les binômes** (`collab_pair_feedback`) et **listes de
  comparaison** (`benchmark_peer_group`) : une structure y est désignée par son `slug` de tableau de bord ou son ROR,
  pas par une clé étrangère.

Les colonnes `legacy_grist_id`, `legacy_table` et `extra` gardent ce qui venait de Grist : le numéro de ligne d'origine
(dont dépendent les identifiants des fiches, des structures `S-<id>` et des rapports déjà publiés) et les champs sans
colonne dédiée.
