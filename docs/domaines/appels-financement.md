---
title: Appels à projets
description: Collecte des appels (portail européen, ANR, saisie à la main), rapprochement avec les chercheurs, éligibilité par étape de carrière à partir des thèses, assistant « Mon projet ».
---

L'onglet **Appels à projets** du tableau de bord (famille **Pilotage**) répond à deux questions : quels appels
ouverts ou annoncés concernent les chercheurs d'une structure, et qui peut candidater à un appel réservé par étape de
carrière. Quatre briques :

1. **la collecte** des appels : portail Funding & Tenders de la Commission européenne, site de l'ANR, appels ajoutés
   à la main par la direction de la recherche ;
2. **le rapprochement thématique** appel ↔ chercheur, calculé hors de Druid par le traitement *Topic-to-Researcher
   Match* de crisalid-agents, puis importé ;
3. **l'éligibilité** par étape de carrière, calculée par Druid à partir de la date de thèse lue sur theses.fr ;
4. **l'assistant « Mon projet »** : un projet décrit en quelques lignes est comparé aux passages des appels ouverts.

Tout ce domaine exige le stockage PostgreSQL : sans lui, les routes répondent 501 et les scripts refusent de tourner.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `components/dashboard/CallsTab.tsx`, `CallMatchCard.tsx`, `CallCandidates.tsx` | l'onglet : vues **Appels**, **Chercheurs**, **Candidats**, **Mon projet** |
| `components/admin/CallsProgrammesAdmin.tsx`, `ManualCallsAdmin.tsx` | **Administration › Appels à projets** : programmes collectés, appels saisis à la main |
| `lib/calls/programmes.ts` | vocabulaire : financeurs, programmes, statut d'un appel |
| `lib/calls/collect.ts`, `ftPortal.ts`, `portal.ts` | collecte du portail Funding & Tenders |
| `lib/calls/collectAnr.ts`, `anr.ts`, `pdfText.ts` | collecte du site de l'ANR (appels spécifiques, France 2030, axes de l'AAPG) |
| `lib/calls/manual.ts`, `manualStore.ts`, `callDocument.ts`, `researchConnect.ts` | appels ajoutés à la main (URL, PDF, catalogue) |
| `lib/calls/trm.ts`, `trmExport.ts`, `translate.ts`, `pg.ts` | import et export du rapprochement, traduction, stockage |
| `lib/calls/eligibility.ts`, `eligibilityStore.ts` | règles d'éligibilité et candidats |
| `lib/thesis.ts`, `lib/thesisStore.ts` | thèses des chercheurs (theses.fr) |
| `lib/calls/embeddings.ts`, `passageStore.ts`, `projectSearch.ts`, `projectChat.ts` | assistant « Mon projet » |
| `scripts/collect_calls.ts`, `import_calls.ts`, `export_calls.ts`, `sync_theses.ts`, `compute_eligibility.ts`, `embed_calls.ts` | traitements |
| `server.cjs` (`/api/calls/*`), `functions/api/calls/[[path]].js` | routes ; Cloudflare ne sert que les lectures |

## Données lues et écrites

- **Écrit** : `funder`, `funding_programme`, `funding_call` (les appels, avec leur texte : objectifs, périmètre,
  dates), `call_collection` (journal des collectes), `call_match_run` et `call_match` (rapprochements importés),
  `call_feedback` (avis des utilisateurs sur un couple appel-chercheur), `call_eligibility_rule` et
  `call_eligibility` (règles lues et candidats), `person_thesis` et `person_thesis_check` (thèses et date de la
  dernière vérification), `call_passage` (passages des appels et leurs vecteurs).
- **Lu** : l'annuaire (présence, appartenances en cours, grade, IdRef principal).
- **Lu hors de Druid** : le fichier de référence du portail européen (environ 130 Mo, lu en flux) et le JSON public de
  chaque sujet ; les pages et PDF de l'ANR ; l'API de theses.fr ; les rapports JSON de crisalid-agents.
- **Services** : le modèle de langue de l'instance (ILAAS) pour la traduction, la lecture des appels saisis à la main
  et l'assistant ; le service de plongements (`EMBEDDING_API_*`, bge-m3).

## Règles

### Collecte

1. Le portail européen ne donne que les programmes **actifs** (Administration › Appels à projets) ; `--programme`
   force un programme inactif. Un sujet fermé inconnu de la base n'est pas importé.
2. Le texte d'un sujet n'est relu que s'il est nouveau ou si ses champs de liste ont changé, et au plus 400 par passage
   (`--details-limit`) : au-delà, un sujet modifié reçoit ses dates et son statut, un nouveau attend le passage suivant.
3. ANR : un appel stocké qui n'est plus listé sur le site est fermé. Chaque axe de l'appel générique (AAPG) devient un
   appel, gardé même une fois l'appel clos, jusqu'à l'édition suivante.
4. Les programmes déclarés dans le code sont réalignés sur la table à chaque lecture de l'administration : une
   nouvelle version montre ses nouveaux programmes.
5. Chaque passage d'une collecte est journalisé et visible dans l'administration.

### Appels saisis à la main

6. Les appels qu'aucune collecte ne lit (Région, fondations, autres opérateurs France 2030, appels internes…) vivent
   dans des programmes de la source `manual`, qu'aucun collecteur ne touche.
7. On donne une URL, un PDF ou un texte collé ; le serveur lit le texte, le modèle propose les champs, une personne
   relit et enregistre. Seuls les appels **validés** arrivent dans l'onglet.
8. Une URL fournie par un utilisateur n'est suivie que vers des hôtes dont toutes les adresses sont publiques, à
   chaque redirection : la route ne peut pas atteindre les services internes.
9. Un nouvel appel dont l'URL est déjà connue est refusé (409, avec les doublons) sauf confirmation.
10. Un catalogue (CSV, tableur, export RTF de ResearchConnect lu dans le navigateur) passe par un aperçu avant
    l'import.

### Rapprochement thématique

11. Druid ne calcule pas le rapprochement : `export_calls.cjs` écrit les appels au format attendu par crisalid-agents,
    `import_calls.cjs` relit les rapports. Un import d'un sous-ensemble (cluster, axe…) remplace le passage précédent
    de ce sous-ensemble ; les avis déjà donnés sont gardés (clé : identifiant du couple).
12. Les textes anglais (résumés, justifications) sont traduits en français à l'import.
13. Un utilisateur ne voit que les couples dont le chercheur appartient à ses labos ; un droit établissement voit tout.
    La structure affichée réduit encore aux fiches qui lui sont rattachées.
14. Avis possibles sur un couple : **Pertinent**, **Non pertinent**, **Déjà en montage**, avec un commentaire (2 000
    caractères au plus). Un avis sur un couple hors du périmètre de l'utilisateur est refusé (403). L'export CSV des
    avis demande un droit établissement.
15. Quand la structure affichée est hors du périmètre sur lequel le rapprochement a été calculé, l'onglet le dit :
    seuls ses chercheurs qui ont cosigné avec ce périmètre peuvent apparaître.

### Éligibilité par étape de carrière

16. Les règles ne sont jamais écrites dans le code : chaque édition d'un appel (ERC Starting, Consolidator…) donne
    sa fenêtre de date de thèse dans son texte, lue à chaque calcul. Un appel fermé, ou dont le texte ne donne plus de
    règle, perd ses candidats.
17. Sont évalués les chercheurs présents (pas « parti »), avec une appartenance en cours et une thèse soutenue. Sans
    date de thèse connue, une personne n'est pas évaluée.
18. Verdicts : **Éligible** (thèse dans la fenêtre), **À vérifier** (date connue à l'année seulement et à une borne,
    ou thèse juste avant la fenêtre, éligible seulement avec une prolongation justifiée : maternité, congé parental,
    maladie, service national, internat), sinon non éligible. Seuls les deux premiers sont gardés.
19. Seule la date de thèse est vérifiée : les autres conditions de l'appel (financements antérieurs, établissement
    d'accueil…) ne le sont pas, et l'onglet le dit.
20. La vue **Candidats** et ses routes demandent un droit établissement : une liste fondée sur la carrière n'est pas
    montrée aux droits de labo.

### Thèses

21. `sync_theses` interroge theses.fr par l'IdRef principal de la fiche. Une fiche est vérifiée une fois, puis à
    nouveau après `--max-age-days` (180 jours par défaut) ou quand son IdRef change.
22. Les thèses dont la personne est l'auteur remplacent celles de la vérification précédente ; une thèse saisie à la
    main reste. Les thèses suivent l'IdRef avec lequel elles ont été lues : quand la fiche, un alignement ou SoVisu+
    retire ou remplace cet IdRef, elles sont effacées avec la vérification (`dropThesesOfFormerIdref`, souvent la
    thèse d'un homonyme trouvée avec un IdRef faux) ; `sync_theses` efface aussi, au début de chaque passage, celles
    qu'un autre chemin (fusion, SQL) aurait laissées.
23. Une thèse soutenue sur une fiche qui indique encore « doctorant » ouvre une tâche (voir
    [Tâches et doublons](taches-doublons.md)).

### Assistant « Mon projet »

24. Chaque appel ouvert ou annoncé est découpé en passages (résumé, objectifs, périmètre) ; un passage n'est envoyé au
    service de plongements que si son texte ou le modèle a changé, et les passages des appels qui ne sont plus ouverts
    sont supprimés.
25. Le modèle écrit quelques requêtes à partir du projet ; requêtes et projet sont comparés aux passages, les
    classements fusionnés ; le modèle présente ensuite **uniquement** les appels trouvés, et la liste des appels
    examinés suit la réponse, avec un lien vers chacun.

## Tâches planifiées liées

Voir [Tâches planifiées](../exploitation/taches-planifiees.md) : collecte du portail européen chaque nuit, de l'ANR
chaque lundi, thèses chaque dimanche, puis chaque nuit les plongements et l'éligibilité, après les collectes. Les
collectes et les thèses sortent sur Internet : `NODE_USE_ENV_PROXY=1` derrière un proxy. L'import des rapprochements
se lance à la main après chaque traitement de crisalid-agents.

## Tests

- `lib/__tests__/callsCollect.test.ts`, `callsFtPortal.test.ts`, `callsPortal.test.ts`, `callsAnr.test.ts`,
  `callsProgrammes.test.ts` : collectes et vocabulaire.
- `lib/__tests__/callsManual.test.ts`, `callsManual.integration.test.ts` : appels saisis à la main.
- `lib/__tests__/callsTrm.test.ts`, `callsTrmExport.test.ts`, `callsTranslate.test.ts`, `callsAggregate.test.ts` :
  rapprochement, traduction, regroupements de l'onglet.
- `lib/__tests__/callsEligibility.test.ts`, `callsEligibility.integration.test.ts`, `thesis.test.ts` : règles,
  candidats, thèses.
- `lib/__tests__/callsProjectSearch.test.ts`, `callsPassages.integration.test.ts` : assistant et passages.

## Pièges connus

- **Le texte d'un appel change de forme d'une édition à l'autre** : si la phrase qui donne la fenêtre de thèse n'est
  plus reconnue, l'appel n'a plus de règle et ses candidats disparaissent. Regarder la règle lue
  (`/api/calls/eligibility`) avant de chercher ailleurs.
- **Sans proxy, les collectes échouent en silence réseau** : `fetch` ignore `HTTPS_PROXY` sans `NODE_USE_ENV_PROXY=1`.
- **Un IdRef absent ou faux prive la personne d'éligibilité** : la date de thèse ne vient que de theses.fr par l'IdRef
  principal (ou d'une saisie à la main). Un IdRef faux donne la thèse d'un homonyme : la corriger, c'est corriger
  l'IdRef (la thèse part avec lui).
- **Le rapprochement suit les identifiants du graphe** : les noms d'un rapport de crisalid-agents sont ceux du graphe
  CRISalid, et l'onglet relie les couples aux fiches par l'uid.

## Décisions

- Le rapprochement thématique reste dans crisalid-agents ; Druid importe, affiche et recueille les avis.
- Les règles d'éligibilité sont lues dans le texte de chaque appel, jamais codées en dur.
- La liste des candidats par étape de carrière est réservée aux droits établissement.
- Les appels saisis à la main passent par une validation humaine avant d'être montrés.
- Les appels tirés d'un abonnement payant (ResearchConnect) restent dans l'instance qui détient l'abonnement.
