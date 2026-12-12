---
title: Alignements
description: Les identifiants des personnes (IdRef, ORCID, HAL, OpenAlex, Scopus) et des structures — scripts, page unifiée, écriture directe ou revue, rejets.
---

Aligner, c'est trouver l'identifiant d'une personne ou d'une structure dans un référentiel extérieur. Côté personnes :
IdRef, ORCID, HAL (IdHAL et IdHAL_i), OpenAlex et Scopus. Côté structures : RNSR, ROR, AureHAL, OpenAlex, IdRef et
Wikidata. Un **script** interroge le référentiel et range ses propositions dans un cache. La **page d'alignement**
montre les fiches qui ont quelque chose à décider, et une personne valide ou rejette. Seuls quelques cas sûrs
s'écrivent sans revue.

Les identifiants alignés partent ensuite vers CRISalid, qui s'en sert pour moissonner les publications (voir
[Graphe CRISalid](graphe-crisalid.md)). Un mauvais identifiant y attire les publications d'un homonyme : c'est pourquoi
la revue est la règle.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `scripts/sync_orcid.cjs`, `sync_hal.cjs`, `sync_openalex.cjs`, `sync_scopus.cjs` | un script par référentiel, modes `search` et `verify` |
| `scripts/sync_idref_qualinka.cjs`, `scripts/sync_idref.cjs` | IdRef : moteur Qualinka (recherche), Solr (vérification, ou recherche sans Qualinka) |
| `scripts/lib/align_common.cjs` | socle commun : options, normalisation, HTTP, caches, tables de revue |
| `scripts/lib/align_targets.cjs` | quelles fiches un passage traite, pour chaque source |
| `lib/directory/alignments.ts` | calculs purs : écarts par source, vue unifiée, écritures groupées, rejets |
| `lib/directory/pg/alignCommands.ts`, `lib/directory/pg/review.ts` | lecture et écriture sur PostgreSQL |
| `components/researchers/UnifiedAlignPage.tsx`, `AlignLaunchModal.tsx` | la page et la fenêtre de lancement |
| `scripts/align_structures.ts`, `lib/structures/` | alignement des structures |

À l'écran : **Outils d'alignement › Alignement des identifiants**, avec les onglets des personnes (Personnel, Doctorants, Sans obligation de
recherche) et l'onglet **Structures**. L'alignement demande le droit établissement, sauf pour un correspondant de
« Mon suivi » au rôle identifiants, limité aux fiches des labos qu'il suit (voir la règle 3).

## Données lues et écrites

- **Lu** : l'annuaire, les caches `<source>_align_cache.json` (à la racine de l'application), les décisions passées.
- **Écrit** : `alignment_candidate` (une ligne par fiche et candidat : « À traiter », « Validé », « Rejeté »,
  « Identité mêlée »), les identifiants de la fiche (`person_identifier`, avec leur source dans
  `person_identifier_source`) ; pour les structures, `structure_alignment_candidate`, `structure_alignment_search` et
  `structure_identifier`.

## Règles

### Les passages

1. Chaque script a deux modes. **`search`** cherche pour les fiches qui n'ont pas l'identifiant : d'abord par les
   identifiants croisés qu'elles ont déjà (passe 0 : un IdHAL qui porte un ORCID, un ORCID connu d'OpenAlex…), puis
   par le nom, avec un score `fort`, `moyen` ou `faible`. **`verify`** relit les fiches qui l'ont : existence,
   nom, affiliation, et propose les identifiants qui manquent à la fiche.
2. Un passage est **incrémental** : une fiche déjà traitée dans ce mode est sautée, sauf `--force` ou relance depuis
   le tiroir de la fiche. La fenêtre de lancement compte exactement ce que le passage fera (`align_targets.cjs`,
   route `/api/align/estimate`) ; pour Scopus, elle montre aussi le quota hebdomadaire restant.
3. Un seul passage par source à la fois (409 sinon) ; **Arrêter** interrompt le script, les fiches non traitées
   restent à faire.
   Un **correspondant** de « Mon suivi » au rôle identifiants (voir
   [Authentification et droits](auth-droits.md#portefeuille-de-suivi)) lance une recherche ou une vérification
   IdRef, ORCID, HAL, OpenAlex ou Scopus sur **un** laboratoire qu'il suit, incrémentale seulement : ni `--force`,
   ni limite, ni relance d'une fiche, ni renvoi en revue. Il suit et arrête les passages de ses laboratoires. Sur la
   page, il ne voit, n'applique et ne rejette que les fiches de ses laboratoires : le serveur coupe le diff avant
   toute écriture et relit le laboratoire et l'uid d'une fiche rejetée. Il met aussi à jour, dans Druid, le PPN
   d'une notice IdRef remplacée d'une fiche de ses laboratoires. Ce qui se fait dans IdRef même (créer une notice,
   y ajouter un ORCID ou un IdHAL, corriger ses dates…) reste à l'équipe centrale : ce sont les tâches `idref_*`.
   À l'écran, la page lui retire ce que le serveur refuserait : la fenêtre de lancement ne propose ni « tout
   retraiter », ni plafond, et le bouton attend qu'un laboratoire soit choisi (choisi d'office s'il n'en suit
   qu'un) ; ni l'onglet **Structures**, ni « Chercher cette fiche ».
4. Les fiches se rangent en trois groupes, qui sont les onglets de la page : **Doctorants** (`TYPE_EMPLOI`
   doctorant), **Sans obligation de recherche** (case `no_research_duty` cochée, voir [l'annuaire](annuaire.md#sans-obligation-de-recherche)), **Personnel de recherche** pour les autres. Les deux
   premiers sont moins prioritaires et ne noient pas le personnel de recherche.

### La page

5. La page ne montre que les fiches qui ont **quelque chose à décider** sur une source : candidat fort, cas ambigu,
   écart à arbitrer, notice remplacée, conflit. Une fiche déjà alignée sans rien de neuf n'y figure pas.
6. Plusieurs sources peuvent être cochées pour une même fiche : elles s'écrivent en **une seule** écriture, tracée
   source par source (sources de la fiche, date et champs modifiés par source, ligne dans les commentaires).
7. Arbitrer un cas ambigu n'écrit que la colonne cible de la source, pas les champs secondaires, sauf pour HAL.
8. OpenAlex est **multivalué** (profil principal et fragments) : valider **ajoute** à la liste, sans jamais la
   remplacer.
9. HAL : la première personne HAL cochée donne l'IdHAL_i principal, son IdHAL, son ORCID et son IdRef ; les suivantes
   deviennent des IdHAL_i secondaires. Une valeur déjà présente garde sa place : l'écriture n'écrase jamais.
10. IdRef, en vérification : un écart de nom se **confirme** (même personne) ou se **détache** (mauvais IdRef, la
    colonne est vidée) ; une notice remplacée se suit vers son nouveau PPN.

### Rejets et décisions

11. **Rejeter** un candidat l'inscrit « Rejeté » pour cette fiche : il n'est plus jamais proposé. **Identité mêlée**
    marque un profil distant qui mélange plusieurs personnes : ni écrit, ni rejeté définitivement, à démêler à la
    source.
12. Retirer un identifiant dans la fiche vaut rejet pour l'alignement de sa source (voir
    [Annuaire](annuaire.md#écriture-dune-fiche)).

### Écritures sans revue

13. Quelques cas sûrs s'écrivent directement, avec leur trace :
    - **HAL** : la personne HAL qui porte l'ORCID ou l'IdRef de la fiche, sous le bon nom, sans signal suspect ;
      l'IdHAL_i d'un IdHAL déjà validé ;
    - **OpenAlex** : le profil qui porte l'ORCID de la fiche sous le bon nom ; en vérification, un profil fusionné est
      remplacé par son successeur, un profil disparu (confirmé par une deuxième requête) est retiré ;
    - **Scopus** n'est rempli que si la case est vide ; « absent » vaut case remplie.

    Tout le reste passe par la page.

### Structures

14. `align_structures.ts` part des identifiants confirmés d'une structure et suit les liens que les registres
    portent entre eux : une valeur atteinte par deux chemins indépendants est forte. Pour les types encore vides, il
    cherche par nom, sigle, libellé d'unité, ville et tutelles. En vérification, il signale les notices disparues,
    fermées ou contradictoires.
15. Les candidats refusés ne sont jamais reproposés. Accepter confirme la valeur dans `structure_identifier` ; les
    colonnes `ror`, `rnsr`, `idref` de la structure reflètent les valeurs principales confirmées.

## Tâches planifiées liées

- OpenAlex : recherche mensuelle, vérification trimestrielle (les profils fusionnent et se scindent) ;
- les autres sources se lancent depuis la page ;
- `sync_tasks.cjs` lit les caches pour ouvrir les tâches d'identifiants en double et de parcours (voir
  [Tâches et doublons](taches-doublons.md#les-règles-de-détection)).

Voir le [calendrier](../exploitation/taches-planifiees.md#le-calendrier).

## Tests

`structureAlign.test.ts`, `structureAlign.integration.test.ts`, `pgLdapAlign.integration.test.ts` (revues sur
PostgreSQL), `pgIdentifierProvenance.integration.test.ts` (rejets et sources des identifiants).

## Pièges connus

- Les caches sont à la racine de l'application et doivent être montés : sans eux, la page n'a plus rien à proposer
  (voir [Incidents](../exploitation/incidents.md#une-page-dalignement-ou-de-synchronisation-na-plus-rien-à-proposer-après-un-déploiement)).
- Scopus a un quota de 5 000 requêtes par semaine et par service ; le passage s'arrête quand il est épuisé, et la
  clé principale garde sa part pour le moissonneur de CRISalid.
- L'API ORCID ne compare pas sans accents : le script interroge la forme d'origine et la forme sans accents.
- Les indices d'affiliation sont ceux du site de l'instance d'origine, écrits dans les scripts : lignée OpenAlex
  (`SITE_LINEAGE`), domaines de courriel et structures HAL du site (`SITE_DOMAINS`, `SITE_STRUCT_PATTERNS`),
  `AFFIL(nantes)` de Scopus. Une autre instance doit les adapter.
- Les décisions sont gardées dans `alignment_candidate`, qui reprend la forme des anciennes tables de revue
  `Alignement_<source>` (colonnes propres à chaque source dans `payload`).

## Décisions

- Les pages d'alignement ne montrent que les fiches à traiter ([0011](../decisions/0011-alignements-fiches-a-traiter.md)).
- Un identifiant retiré à la main est un rejet que les alignements respectent.
- OpenAlex est un identifiant de moisson, pas une autorité : jamais pivot, jamais saisi à la main.
