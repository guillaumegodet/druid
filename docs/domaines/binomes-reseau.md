---
title: Binômes, réseau et parcours
description: Réseau de cosignatures entre labos, binômes de chercheurs observés et suggérés, parcours d'affiliations d'une personne et ses signaux de départ.
---

Trois analyses partagent la même idée : regarder qui publie avec qui, et où, pour éclairer l'annuaire.

- **Le réseau inter-labos** (onglet **Réseau** du tableau de bord) : les cosignatures entre les chercheurs d'un labo
  et ceux d'autres labos de l'université.
- **Les binômes** (onglet **Collaborations**, vue **Binômes** ; fiche d'un chercheur) : les paires de chercheurs de
  labos différents qui publient ensemble (**Binômes observés**), et celles qui ne l'ont jamais fait mais devraient se
  rencontrer (**Rapprochements suggérés**).
- **Le parcours** (fiche d'un chercheur, bloc **Parcours**) : les établissements où une personne a signé, année par
  année, et les signaux qui en découlent (départ probable, statut incohérent).

Le réseau et les binômes sont calculés par le serveur à partir d'un fichier de druid-biblio ; le parcours, par un
script qui interroge le graphe CRISalid, OpenAlex, Scopus et ORCID.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `scripts/lib/co_network.cjs` | calcul pur : graphe inter-labos, publications communes, binômes (`rankPairs`), suggestions (`suggestPairs`) |
| `server.cjs` (`/api/network/:slug`, `/publications`, `/pairs`, `/suggestions`, `/suggestions/feedback`) | lecture de `network.json`, droits, caches |
| `functions/api/network/[[path]].js` | les mêmes routes sur Cloudflare |
| `components/dashboard/NetworkTab.tsx`, `interLabNetwork.ts` | onglet **Réseau** et son mode inter-labos |
| `components/dashboard/PairsSection.tsx`, `PairSuggestionsSection.tsx`, `pairsApi.ts`, `pairsKpis.ts` | vue **Binômes** des collaborations |
| `components/researchers/ResearcherPairsSection.tsx` | binômes sur la fiche d'un chercheur |
| `lib/pairs/feedback.ts` | avis des utilisateurs sur les suggestions |
| `scripts/sync_affiliation_history.cjs` | calcul des parcours (toutes les fiches ou une seule) |
| `scripts/lib/affiliation_history.cjs`, `affiliation_sources.cjs`, `affiliation_history_store.cjs` | classement des organisations, signaux, lecture des sources, fichiers |
| `components/researchers/AffiliationHistorySection.tsx` | bloc **Parcours** de la fiche |

## Données lues et écrites

- **Lu** : `<BIBLIO_DATA_PATH>/<slug>/network.json`, produit par druid-biblio pour une structure composite (université,
  pôle) : auteurs rattachés à leurs labos avec leurs publications par année, publications datées signées par au moins
  deux d'entre eux, thèmes OpenAlex, et selon la version les travaux cités.
- **Écrit** : `collab_pair_feedback` (avis sur une suggestion, un par couple et par utilisateur).
- **Écrit hors de la base** : le dossier des parcours (`AFFILIATION_HISTORY_DIR`) :
  - `p-<clé>.json` : l'entrée complète d'une personne (établissements, périodes ORCID, profil Scopus, signaux,
    publications) ;
  - `_index.json` : signaux, dates et totaux de toutes les personnes ;
  - `_hierarchy.json` : noms et parents des organisations ;
  - `_progress.json` : état du passage en cours ou du dernier.
- **Lu pour le parcours** : l'annuaire (identifiants, dates d'emploi, structures de l'instance), le graphe CRISalid,
  OpenAlex, Scopus (recherche et profil d'auteur) et ORCID.

## Règles

### Réseau inter-labos

1. Le serveur lit le `network.json` de la structure si elle en a un (structure composite), sinon celui de
   l'université (`NETWORK_SOURCE_SLUG`) ; une structure absente de ce réseau donne 404.
2. Les liens sont recalculés à chaque requête pour les labos, la période et les filtres demandés : nombre minimal de
   publications d'un auteur, plafond d'auteurs par publication (grandes collaborations), liens entre labos
   seulement, au plus 1 000 nœuds.
3. Droits : un droit établissement voit tout ; un droit de labo voit les auteurs de ses labos, et ceux des autres labos
   **seulement** quand ils ont cosigné avec eux. La liste des publications communes à deux nœuds obéit à la même règle.
4. Le fichier est relu quand sa date change ; la réponse est mise en cache 5 minutes par le navigateur.

### Binômes observés

5. Les binômes viennent toujours du réseau de l'université : un pôle voit ses binômes avec tous les labos ; les labos
   de la structure ne servent qu'à les filtrer (au moins un, ou les deux chercheurs dans la structure).
6. Par défaut : au moins 2 publications communes sur la période, pas de labo commun, doctorants compris. Filtres
   possibles : pôles différents, un pôle contre un autre, une case de la matrice des labos, distance disciplinaire
   minimale, type d'appartenance (membre, associé).
7. Les compteurs et matrices couvrent tous les binômes retenus, pas seulement ceux affichés ; une case de matrice
   compte des binômes, pas des publications, pour qu'un binôme très productif ne cache pas dix binômes naissants.

### Rapprochements suggérés

8. Une suggestion réunit deux chercheurs de labos différents qui n'ont **jamais** cosigné. Le score combine :
   - les **coauteurs communs** (fermeture triadique, poids 2) ;
   - la **proximité thématique** des profils OpenAlex (poids 1) ;
   - les **références partagées** (couplage bibliographique, poids 0,5) ;
   - les **citations directes** de l'un par l'autre (poids 1).
9. Les poids viennent de tests rétrospectifs : les références partagées prédisent mal les cosignatures futures et
   servent surtout à départager et à expliquer.
10. Au plus 5 suggestions par chercheur par défaut ; chaque suggestion nomme les coauteurs communs, les thèmes
    partagés et, s'il y en a, les références les plus rares.
11. Avis possibles : pertinent, déjà en contact, non pertinent, avec un commentaire. Un avis n'est accepté que si l'un
    des deux chercheurs est dans le périmètre de l'utilisateur ; l'export CSV des avis demande un droit établissement.
    Sans stockage PostgreSQL, pas d'avis (501).

### Parcours d'affiliations

12. Chaque organisation est classée **locale** (l'établissement, ses anciens noms, les établissements du site et
    toutes les structures de l'instance), **neutre** (organismes nationaux présents sur toutes les publications
    d'une UMR) ou **autre**. La liste vient de la configuration de l'instance (`affiliationHistory`).
13. Une publication signée à la fois localement et ailleurs compte pour les deux établissements, mais sa classe est
    « locale » : un poste conjoint n'est pas un départ.
14. Signaux :
    - **départ déclaré** : fin d'un poste local dans ORCID ; **nouveau poste déclaré** : un poste ailleurs dans ORCID ;
    - **départ observé** : les publications passent durablement ailleurs ;
    - **affiliation Scopus courante non locale** ;
    - **départ confirmé** : au moins deux sources indépendantes concordent à un an près ; la date d'ORCID l'emporte ;
    - **arrivée** : suggestion de date d'arrivée quand la fiche n'en a pas ;
    - **identifiant suspect** : des publications avec affiliations, jamais locales ;
    - **statut incohérent** : fiche close alors que la personne publie encore localement ou a un poste local ouvert.
15. Une entrée n'est réécrite que depuis une collecte complète : une source en échec laisse l'entrée précédente
    intacte ; une entrée incomplète ne remplace jamais une complète. Écritures atomiques.
16. Le passage est incrémental (fiches calculées depuis plus de 6 jours ou dont les identifiants ont changé) et
    s'arrête de lui-même quand la mémoire libre de l'hôte descend sous 2,5 Go.
17. Le bouton de rafraîchissement d'une fiche relance le calcul pour cette seule personne, si elle est dans le
    périmètre de l'utilisateur ; deux calculs à la fois au plus (429 au-delà).
18. Un départ probable sur une fiche sans date de fin ouvre une tâche, typée par le signal le plus fort (voir
    [Tâches et doublons](taches-doublons.md)).

## Tâches planifiées liées

`sync_affiliation_history.cjs` chaque mardi, après la remise à zéro hebdomadaire des quotas Elsevier ; il garde une
part du quota Scopus en réserve (`--scopus-reserve`). Les tâches « À traiter » qui en découlent sont créées par
`sync_tasks.cjs` la nuit suivante. Voir [Tâches planifiées](../exploitation/taches-planifiees.md).

## Tests

- `lib/__tests__/coNetwork.test.ts` : graphe, binômes, suggestions.
- `lib/__tests__/functionsNetwork.test.ts` : routes Cloudflare du réseau.
- `lib/__tests__/pairFeedback.test.ts`, `pairFeedback.integration.test.ts` : avis sur les suggestions.
- `lib/__tests__/affiliationHistory.test.ts`, `affiliationHistoryStore.test.ts`, `affiliationHistoryFront.test.ts` :
  classement, signaux, fichiers, affichage.
- `lib/__tests__/reportRemote.test.ts` : chiffres clés et tableau des binômes dans les rapports.

## Pièges connus

- **Le réseau a l'âge de son fichier** : il ne bouge qu'avec un nouvel export de druid-biblio. `generatedAt` est
  renvoyé avec chaque réponse.
- **Les identifiants d'auteurs du réseau sont ceux de druid-biblio**, pas des uid : un avis sur une suggestion est
  rangé sous une clé stable lue dans le réseau, et les noms et labos sont recopiés au moment de l'avis.
- **Le parcours pèse sur la mémoire** : une extraction du graphe a déjà saturé la mémoire du serveur ; ne pas baisser
  `--min-mem-mb` ni augmenter `--concurrency` sans surveiller l'hôte.
- **Changer une règle de signal** ne demande pas de tout recollecter : `--resignal` recalcule les signaux des entrées
  stockées, sans appel réseau.
- **Les organisations locales dépendent de la configuration de l'instance** : une instance mal configurée voit des
  départs partout ou nulle part.

## Décisions

- Les binômes se calculent sur le réseau de l'université entière, la structure affichée ne fait que filtrer.
- Un utilisateur limité à des labos voit les chercheurs extérieurs seulement à travers leurs cosignatures avec ses labos.
- Le score des suggestions privilégie les coauteurs communs ; les références partagées restent un signal faible.
- Le parcours ne réécrit jamais une entrée complète avec une collecte partielle.
- Un départ n'est jamais appliqué à la fiche automatiquement : il ouvre une tâche qu'une personne traite.
