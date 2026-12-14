---
title: Annuaire
description: Personnes, appartenances, structures et établissements — comment Druid les lit et les écrit, et les règles que chaque écriture respecte.
---

L'annuaire est le cœur de Druid : les **personnes**, leurs **appartenances** aux labos et aux équipes, les
**structures** et les **établissements** employeurs. Toutes les autres fonctions le lisent ; seules les commandes
décrites ici l'écrivent, qu'elles soient appelées par le formulaire d'une fiche, un import, la revue LDAP ou un
script. Les tables et leurs liens sont décrits dans le [modèle de données](../modele-donnees.md#lannuaire).

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `lib/directory/api.ts` | routes de l'API `/api/v1` (voir la [référence des routes](../reference/routes.md#api-apiv1)) |
| `lib/directory/ports.ts` | interfaces du domaine : dépôt, commandes, revue LDAP, alignements |
| `lib/directory/pg/repository.ts` | lectures : personnes, structures, établissements, avec leur cache |
| `lib/directory/pg/commands.ts` | écritures : fiche, appartenances, structures, établissements, fusions, suppression |
| `lib/directory/pg/directoryRows.ts`, `lib/directory/people.ts` | lignes de la base → fiches affichées (statut, regroupement, identifiant public) |
| `lib/directory/annuaireWrite.ts` | répartition des appartenances d'une fiche sur ses lignes |
| `lib/directory/pg/fieldValues.ts`, `lib/directory/fieldMerge.ts` | champs fusionnés par source |
| `lib/directory/structureWrite.ts`, `lib/directory/pg/structures.ts` | contrôles et écriture des structures |
| `lib/directory/institutionWrite.ts` | contrôles des établissements |
| `lib/directory/siteImport.ts`, `lib/directory/peopleImport.ts` | import du site d'un labo, import d'un tableur |
| `lib/presence.ts`, `lib/confirmation.ts`, `lib/emeritus.ts` | statut en trois axes, confirmation des appartenances, éméritat |
| `lib/reliableList.ts` | ce qu'écrit une liste fiable : confirmations, fins d'appartenance |
| `lib/researchDuty.ts`, `lib/researchDutyFilter.ts`, `lib/directory/pg/researchDutyBackfill.ts` | case « Sans obligation de recherche » : valeurs des sources, « à vérifier », reprise |
| `lib/directory/pg/storage.ts` | assemblage, commun au serveur Node et aux Pages Functions |

À l'écran : l'onglet **Chercheurs** (liste et fiche), **Structures**, **Administration › Établissements** et
**Administration › Sources des fiches**.

## Données lues et écrites

- **Écrit** : `person`, `membership`, `membership_team`, `person_identifier`, `person_identifier_source`,
  `person_link`, `person_field_value`, `structure`, `structure_identifier`, `establishment`, `import_batch`, et
  `merge_log` quand une appartenance est retirée.
- **Lu en plus** : le cache de la synchronisation LDAP (`ldap_status_cache.json`) pour l'axe « compte LDAP » du statut,
  `field_source_priority` pour l'ordre des sources.
- Chaque écriture passe par le journal d'audit (`audit_log`) avec son auteur, voir
  [Base de données](../exploitation/base-de-donnees.md#le-journal-daudit).

## Règles

### Lecture

1. La base est lue **une ligne par appartenance**, les champs de la personne répétés sur chacune
   (`directoryRows.ts`). Les lignes d'une même personne ne forment **une seule fiche** que si elles sont
   **qualifiées** : exactement une ligne `PRINCIPAL`, un rôle sur chacune des autres (`SECONDAIRE` pour une
   appartenance en cours, `HISTORIQUE` pour une appartenance terminée). Sinon la personne apparaît comme plusieurs
   fiches, à qualifier (voir [Tâches et doublons](taches-doublons.md#doublons-et-qualification)).
2. L'**identifiant public** d'une fiche, celui de son adresse, est son uid. Pour un uid porté par plusieurs fiches, la
   première garde l'uid nu et les suivantes prennent `uid-<n° de ligne>`. Une fiche sans uid est désignée par l'UUID
   de la personne (`personId`) ; si les lignes de la personne ne sont pas regroupées, les suivantes prennent
   `g<n° de ligne>`. L'adresse ouvre aussi une fiche par l'UUID de sa personne, par son ancien uid
   (`person.extra.former_uid`) et par `g<n° de ligne>` / `G-<n° de ligne>` (`lib/researcherUrlId.ts`). Le numéro de
   ligne (`gristRowId`) reste la clé technique des écritures. Les scripts, les tâches et les caches d'alignement et
   de parcours rangent une personne sous la même clé : son uid, sinon son UUID (`scripts/lib/person_key.mjs`,
   champ `person_key` de la table virtuelle « Annuaire »). Une entrée de cache encore rangée sous `g<n° de ligne>`
   est reprise sous l'UUID à la lecture.
3. Le **statut** se calcule à la lecture sur trois axes (employeur, présence, compte LDAP) ; voir
   [le statut en trois axes](../modele-donnees.md#le-statut-en-trois-axes). Un grade d'émérite (`PREM`, `MCFEM`,
   `DREM`, `CREM`) se déduit des traces d'éméritat même quand le grade stocké ne l'est pas encore (`lib/emeritus.ts`) ;
   un retraité sans éméritat est `PARTI`.
4. Sans cache LDAP (instance sans LDAP, synchronisation jamais lancée), l'absence d'un uid dans le cache ne prouve
   rien : la présence ne vient alors que des dates.

   Rien n'est stocké : une fiche sort de « Départ » ou de « Parti » dès que les données lues changent. Le compte LDAP
   redevient actif ; l'employeur devient un autre établissement, ce qui fait du compte un compte d'hébergement ; la
   fin d'emploi ou d'appartenance est repoussée au-delà de trois mois ou effacée. Aucun statut saisi ne l'emporte sur
   les sources ; une liste fiable confirme les appartenances qu'elle cite, sans effet sur la présence
   ([décision 0017](../decisions/0017-presence-deduite-des-sources.md)).

   Ce qu'écrit une liste fiable (atelier **Importer une liste fiable**, `lib/reliableList.ts`), sur l'appartenance du
   labo choisi (sans labo : la seule appartenance en cours, sinon la ligne est écartée) : présent ⇒ confirmation ;
   parti ⇒ fin d'appartenance, à la date de la ligne ou à défaut à celle de la liste ; départ ⇒ fin d'appartenance à
   la date de la ligne, obligatoire. Un présent dont la fin d'emploi est passée est signalé, avec une case décochée
   pour effacer cette fin. Depuis la fiche, **Confirmer l'appartenance** et **Déclarer un départ** (date exigée)
   écrivent la même chose (`MembershipConfirmPanel`), et les **départs en lot** des tâches de parcours écrivent une fin
   d'appartenance : la fin d'emploi reste réservée au départ de l'établissement.

### Écriture d'une fiche

5. **Périmètre.** Le droit établissement écrit partout. Un droit labo n'écrit que les appartenances de ses labos, comparés
   sur le sigle normalisé (`lab_label`) ; un compte sans labo reçoit 403. Toutes les vérifications sont faites avant
   la première écriture : une commande hors périmètre n'écrit rien.
6. **Une commande, une transaction**, signée par son auteur (`druid.actor`) et rejouée en cas d'interblocage
   (`lib/directory/pg/transaction.ts`). Le cache des lectures est vidé après chaque commande.
7. **Créer une fiche avec un uid déjà présent** (comparé sans la casse) ajoute une appartenance à la personne existante
   au lieu de créer une deuxième personne. Elle est qualifiée d'office quand c'est sans ambiguïté
   (`qualifyAddedMembership`) :
   - si les appartenances existantes sont déjà qualifiées, la nouvelle devient `SECONDAIRE`, ou `HISTORIQUE` si sa fin
     est passée ;
   - si la personne n'a qu'une appartenance sans rôle, dans le périmètre de l'auteur, celle-ci devient `PRINCIPAL` ;
   - dans les autres cas rien n'est décidé, et la règle de détection `appartenance_a_qualifier` en fait une tâche.
8. **Appartenances d'une fiche** (`planAffiliationRows`). L'appartenance principale s'écrit sur la ligne de la fiche ;
   les autres réutilisent les lignes existantes avant d'en créer. Une appartenance retirée de la fiche est supprimée
   après un instantané dans `merge_log`, donc restaurable comme une fusion. Ajouter ou retirer une appartenance est
   refusé (409) tant que d'autres lignes de la personne ne sont pas qualifiées.
9. **Équipes.** Le nom d'équipe saisi se lie à une équipe fille du labo de l'appartenance ; un nom sans équipe
   correspondante reste un libellé (`team_labels`). Créer l'équipe plus tard rattache les membres déjà étiquetés.
10. **Champs fusionnés par source** (naissance, civilité, grade, type d'emploi, employeur, dates d'emploi). Le
    formulaire n'écrit jamais la colonne de `person` : il enregistre une valeur `manual`, et la colonne est recalculée
    selon [les règles de provenance](../modele-donnees.md#la-provenance-par-champ). Le formulaire renvoie la valeur
    qu'il a lue : si elle a changé entre-temps (autre utilisateur, synchronisation LDAP), un champ laissé tel quel garde
    la nouvelle valeur, un champ retapé est refusé (409, « recharger la fiche »).
11. **Employeur** : résolu par son libellé exact dans `establishment`. Un libellé vide retire l'employeur ; un libellé
    inconnu le laisse tel quel. Une date illisible est refusée (400), elle n'efface pas le champ.
12. **Identifiants** (`writeIdentifiers`) :
    - chaque valeur est enregistrée avec sa source (`manual`, `job`, ou celle de l'import) ;
    - retirer une valeur dans la fiche enregistre une décision « Rejeté » pour l'alignement de sa source, que les
      scripts d'alignement respectent ensuite ;
    - une valeur rejetée qu'un import ou un script ramène n'est pas écrite : elle devient un conflit à revoir
      (À traiter › Conflits de sources) ;
    - un import complète, il ne retire jamais ;
    - un identifiant que la personne n'a pas touché, mais dont la valeur principale a changé pendant qu'elle éditait
      (SoVisu+, un script, un autre gestionnaire), garde la nouvelle valeur ;
    - `absent` dans le champ Scopus enregistre une vérification sans résultat, pas un identifiant.
13. Le **n° agent** (`hr_id`) ne se saisit pas : il vient du LDAP ou des listes RH (`lib/hrId.ts`).

### Structures et établissements

14. **Créer une structure** (`structureCreateFields`) :
    - le sigle est obligatoire, et une équipe doit être incluse dans un labo ;
    - le sigle est unique à son niveau (dans son labo pour une équipe), le `local_id` unique partout ;
    - le `local_id` est le code d'entité saisi, ou à défaut `T-<LABO>-<SIGLE>` pour une équipe et `D-<SIGLE>` sinon ;
      il devient l'uid `local-<local_id>` dans le graphe CRISalid, d'où les caractères limités aux lettres, chiffres,
      `-`, `_` et `.`.
15. **Modifier une structure** n'écrit que les champs du format V2 de CRISalid (sigles, libellés, inclusions,
    identifiants…), gardés dans `extra` ; les colonnes normalisées en sont recalculées. Les identifiants qu'elle porte
    sont confirmés dans `structure_identifier`. Un droit labo ne modifie que ses structures.
16. **Établissements** : droit établissement seulement. Nom obligatoire (200 caractères au plus), UAI de 7 chiffres et
    une lettre, ROR, PPN IdRef ; nom (sans casse, accents ni ponctuation) et UAI uniques. Un établissement n'est jamais
    supprimé depuis Druid : des personnes le référencent.

### Imports

17. **Import du site d'un labo** (`siteImport.ts`) et **import d'un tableur** (`peopleImport.ts`) suivent les mêmes
    règles :
    - rapprochement par uid puis e-mail (et, pour un tableur, ORCID, IdRef ou IdHAL), puis par nom et prénom, puis par
      même nom avec un prénom compatible ; un nom porté par plusieurs membres sans prénom compatible est ambigu, laissé
      de côté et listé ;
    - dans un tableur, une personne listée dans deux labos donne **une** fiche avec deux appartenances ;
    - une valeur que Druid n'a pas est un **complément** ; une valeur différente est un **écart**, jamais appliqué sans
      être coché ; la photo n'est jamais remplacée ;
    - un membre présent sur le site dont l'appartenance au labo n'est pas confirmée (ou l'a été il y a plus de 18 mois)
      est proposé à la confirmation, sauf si le site le donne parti ; une personne créée n'est confirmée que si l'option
      est cochée (site du labo : son appartenance au labo ; tableur : son appartenance principale) ;
    - les équipes inconnues du labo sont proposées à la création avant l'écriture des fiches.
18. Chaque import appliqué ouvre un lot (`import_batch`). Les valeurs qu'il a apportées aux champs fusionnés en portent
    le numéro, et **Annuler l'import** les retire puis recalcule les fiches ; les fiches, appartenances et identifiants
    créés restent.

### Sans obligation de recherche

19. **La case** (`person.no_research_duty`, nullable) est un champ fusionné par source. NULL = aucune source, lu comme
    décoché par l'API (`employment.noResearchDuty`). Ordre par défaut (migration `20261210150000`) : `lab_file` 40,
    `site` 50, `hr_file` 60, `grade_rule` 80, `legacy` 90 ; le labo passe avant la liste RH, à l'inverse des autres
    champs, parce que lui seul sait lesquels de ses ingénieurs font de la recherche.
20. **`grade_rule`** (`noResearchDutyFromGrade`) : décoché pour les enseignants-chercheurs, chercheurs, post-doctorants,
    doctorants et émérites, coché pour les administratifs et les bibliothèques, rien pour les autres corps (ingénieurs,
    techniciens, PH, PRAG, contractuels). Recalculé à chaque changement du grade ou du type d'emploi
    (`reprojectField`). **`hr_file`** (`noResearchDutyFromPopulationType`) ne fait que décocher. **`legacy`** = l'ancien
    libellé `LIB_TYPE_EMPLOI`, repris une fois le 2026-12-10, plus lu ni écrit depuis v3.3.0 ; la colonne `employment_type_label` est supprimée
    par la migration `20261211170000` (une version plus tard, règle « ajouter avant de retirer »).
21. **« À vérifier »** (`isResearchDutyUnverified`) : aucune source, ou seulement `legacy`. Le bouton « Confirmer » de la
    fiche et l'action groupée (`PATCH /api/v1/people/no-research-duty`, limitée au labo pour un droit labo) écrivent
    toujours une valeur `manual` ; une fiche réenregistrée sans toucher la case n'écrit rien.
22. **Imports** : colonne optionnelle d'un tableur (`noResearchDuty`, alias « Sans obligation de recherche »,
    « Personnel d'appui »), champ optionnel du document d'import de site, jamais déduit de la catégorie du parseur. Une
    case « à vérifier » compte comme vide : la valeur importée est un complément.
23. **Usages** : groupe `hors_recherche` des pages d'alignement (`alignGroupOf`, aussi `scripts/lib/align_common.cjs`) ;
    colonne des exports de la liste et ligne de la fiche PDF ; option `excludeNoResearchDuty` de l'export ABES (cochée
    par défaut) ; option `exclude_no_research_duty` de la console ETL (druid-biblio écarte alors ces fiches des
    effectifs) ; ETP recherche à 0 dans druid-biblio et hors du compte « sans ETP » du tableau de bord.

## Tâches planifiées liées

Aucune n'écrit l'annuaire directement. La synchronisation LDAP y dépose ses valeurs (voir [LDAP](ldap.md)) ;
`sync_tasks.cjs` le lit pour ouvrir les tâches (voir [Tâches et doublons](taches-doublons.md)) ; les exports vers
CRISalid le lisent chaque nuit (voir [Tâches planifiées](../exploitation/taches-planifiees.md)).

## Tests

- `lib/__tests__/pgCommands.integration.test.ts` : commandes de la fiche, des structures, des établissements ;
- `pgRepository.integration.test.ts`, `pgFieldSources.integration.test.ts`, `pgIdentifierProvenance.integration.test.ts`,
  `pgSourcePriorities.integration.test.ts`, `pgImportUndo.integration.test.ts` (base PostgreSQL, `npm run test:db`) ;
- `fieldMerge.test.ts`, `presence.test.ts`, `homeEmployer.test.ts`, `dates.test.ts`, `institutionWrite.test.ts`,
  `siteImport.test.ts`, `peopleImport.test.ts`, `resolveStructures.test.ts`, `structureHierarchy.test.ts`.

## Pièges connus

- **La règle de présence est un module ES** : `scripts/lib/presence.mjs`, importé par `lib/presence.ts` et chargé par
  `scripts/sync_tasks.cjs` par `require()` (Node 24), pour la même raison que `home_employer.mjs` ci-dessous. Chaque
  appelant lit ses propres cellules et lui passe des dates déjà ramenées à leur dernier jour possible.
- **L'établissement « maison » est écrit en dur** : `HOME_EMPLOYER` dans `scripts/lib/home_employer.mjs` désigne
  Nantes Université. L'axe employeur (`home` / `external`) et la lecture des comptes LDAP hébergés en dépendent ; une
  autre instance doit le savoir. Ce module ES est la seule définition : `lib/homeEmployer.ts` le réexporte et
  `scripts/sync_tasks.cjs` le charge par `require()` (Node 24). Il est rangé sous `scripts/lib/` parce que l'image
  Docker embarque `scripts/` mais pas `lib/`.
- Les noms des champs de la fiche (`Nom`, `LABO`, `uid_dyna`, `Corps_grade`…) sont ceux des anciennes colonnes Grist :
  l'API, le journal des fusions et l'assistant de fusion parlent encore ce format (`lib/directory/pg/recordFields.ts`).
- Une valeur que la migration depuis Grist n'a pas pu lire est restée dans `extra` sous son nom de colonne Grist ; elle
  est relue telle quelle et disparaît dès que le champ est réécrit.
- Les listes lues sont mises en cache sur le dernier numéro de `audit_log` et la version du cache LDAP. Toute écriture
  dans une table journalisée les rafraîchit, même faite en SQL ; une écriture qui n'entre pas au journal ne les
  rafraîchit pas.

## Décisions

- PostgreSQL est le seul stockage ; Grist ne reçoit plus qu'une copie nocturne en lecture ([0001](../decisions/0001-postgresql-seul-stockage.md)).
- Statut en trois axes ; présence déduite des sources seules, appartenances confirmées par les listes fiables ([0008](../decisions/0008-statut-en-trois-axes.md), [0017](../decisions/0017-presence-deduite-des-sources.md)).
- Provenance par champ : une correction manuelle l'emporte, une source qui la contredit ensuite ouvre un conflit au lieu
  de l'écraser ([0010](../decisions/0010-provenance-par-champ.md)).
- Dates imprécises : `AAAA`, `AAAA-MM` ou `AAAA-MM-JJ` ([0007](../decisions/0007-dates-imprecises.md)).
