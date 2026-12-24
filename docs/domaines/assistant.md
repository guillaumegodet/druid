---
title: Assistant « Cette page » et mode vocal
description: L'assistant qui agit sur l'écran affiché par des appels d'outils exécutés dans le navigateur, ses accords avant toute écriture, la trace dans le journal d'audit, et la voix traitée sur le poste.
---

L'onglet **Cette page** du widget d'assistant agit sur l'écran affiché : il change d'onglet, filtre, ouvre une fiche,
pré-remplit un formulaire et, après accord de la personne, écrit en base. Le modèle de langue (ILaaS, format OpenAI
avec appels d'outils) choisit les actions ; **le navigateur les exécute**, avec les droits de l'écran. Le serveur ne
fait que relayer le modèle et ne garde aucun état. La voix (dicter, écouter) est traitée **sur le poste** : aucun son
ne quitte l'ordinateur. Décision : [0018](../decisions/0018-assistant-agit-dans-le-navigateur.md). Aide :
`help/src/content/docs/guides/assistant/`.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `server.cjs` (`POST /api/page-chat`), `scripts/lib/page_chat.cjs` | relais vers ILaaS en SSE : contrôle et bornes de la requête, consigne système, limite de débit ; journal sans le contenu des messages |
| `lib/pageChat.ts` | un tour de conversation : envoie l'historique, le résumé de l'écran et les actions, exécute les appels, renvoie leurs résultats |
| `lib/pageAgent.ts`, `hooks/usePageAgent.ts` | type `PageAction` (six sortes, voir plus bas), validation des paramètres (zod), `check` et `preview` avant accord, `runToolCall` ; branchement d'un écran (`usePageAgent`) et de ses parties (`usePageSection`) |
| `lib/globalPageActions.ts` | actions de tous les écrans : ouvrir une rubrique, la fiche d'un chercheur ou d'une structure par son nom (`resolveNames`) |
| `lib/pageKits/` | briques communes des actions : formulaire (`fillFormAction`), tri et onglets (`sortAction`, `tabAction`), lecture des valeurs (`resolveOne`, `fuzzyDate`, `checkDateOrder`), attente du rendu (`waitUntil`, `afterFilters`) |
| `components/dashboard/dashboardAgent.ts` | tableau de bord : onglet, période, structure, périmètre ; options de l'onglet ouvert, liste des publications (dans l'onglet ou en fenêtre, avec leur nombre), téléchargement d'un graphique ou d'un tableau, lien ; après accord, ajout d'un graphique à un rapport ; fenêtre « Nouveau rapport » préparée |
| `components/dashboard/dashboardControls.ts` | registre de ce que l'onglet ouvert propose : chaque partie montée y déclare ses sous-onglets et options, ses graphiques (`EChartCard`) et ses tableaux (`useDashboardControls`) ; une option ajoutée à un onglet s'y déclare pour que l'assistant la connaisse |
| `components/dashboard/dashboardWriteSections.ts` | écritures du tableau de bord, une section par partie affichée, après accord : avis sur les appels et les binômes suggérés (aussi sur la fiche d'un chercheur), mentions à valider, relecture des axes, universités paires, brèves de la lettre (génération = travaux) ; aucune adresse de courriel transmise ; pas de suppression d'une liste de pairs ni d'envoi |
| `components/researchers/researcherListAgent.ts`, `listExport.ts` | liste : tous les filtres, tri, pages, sélection par nom, export, ouverture de l'export ABES, des imports et d'une fiche vide ; sur la sélection, groupe et obligation de recherche après accord (50 fiches au plus), fusion préparée |
| `components/researchers/abesExportAgent.ts`, `reliableListAgent.ts` | fenêtres ouvertes sur la liste : export ABES (options, téléchargement, « marquer envoyé » après accord) ; liste fiabilisée (collée depuis le chat, analysée ; la personne applique) |
| `components/researchers/researcherDetailAgent.ts` | fiche (pré-remplissage de tout le formulaire, enregistrement, confirmation ou départ, retour aux sources, obligation de recherche après accord, export PDF, signalement, suppression préparée) |
| `components/researchers/recordSectionsAgent.ts` | sections de la fiche : parcours (signaux, recalcul) et suggestions (tâche, masquer) |
| `components/researchers/recordChanges.ts` | ce que changerait l'enregistrement d'une fiche, champ par champ (carte d'accord, champs non enregistrés) |
| `components/researchers/tasksAgent.ts`, `taskFormAgent.ts` | À traiter et Mon suivi : filtres, explication ; après accord statut, commentaire, attribution, passage de main, départ, arrivée complétée, détection ; départs et fusions en série préparés ; formulaire « Nouvelle tâche » (remplir, créer après accord) |
| `components/researchers/todoAgent.ts`, `conflictsAgent.ts`, `taskPanelAgent.ts` | À traiter, autres onglets : onglets (écran hors « Tâches », section sur « Tâches »), valeurs hors référentiel, restauration d'une fusion préparée ; conflits d'import et de source tranchés après accord (date de naissance, nationalité, courriel masqués), annulation d'un import préparée ; panneau d'une tâche : qualification après accord, fusion et changement d'uid préparés |
| `components/structures/structureListAgent.ts`, `structureDetailAgent.ts` | Structures : filtres, tri, pages, vue, exports, nouvelle structure, lecture des structures du LDAP (travail, après accord) jusqu'à la revue ; fiche : onglets, pré-remplissage des champs enregistrés (le cycle de vie n'est pas enregistré, donc pas rempli) et des appartenances (`membershipTargetLevels` de `lib/structureHierarchy.ts`, partagé avec l'onglet), enregistrement après accord ; section des identifiants : ajout et principal après accord, retrait préparé |
| `components/admin/adminAgent.ts`, `callsAdminAgent.ts`, `establishmentAgent.ts`, `components/etl/etlConsoleAgent.ts`, `components/rights/rightsAgent.ts`, `components/dashboard/mediaSourcesAgent.ts` | Administration : onglets et export vers SoVisu+ (écran), puis une section par onglet ; formulaires remplis puis enregistrés après accord, génération et synchronisation (travaux) ; suppressions préparées, ordre des sources affiché mais enregistré par la personne ; ni courriel, ni identifiant de connexion, ni clé, ni ETP vers le modèle ; la lecture d'une page d'appel attend l'accord, car le serveur ouvre l'adresse |
| `components/researchers/unifiedAlignAgent.ts` | alignement des identifiants : mode, filtres (nature de travail comprise), explication, acceptation, rejet ; arbitrage d'un écart de nom et IdRef remplacé après accord ; recherche (estimation de `lib/unifiedAlignRuns.ts`, Scopus plafonné, refusée au-delà du budget Elsevier ou avec des coches non appliquées), recherche d'une fiche et arrêt en travaux après accord |
| `components/structures/structureAlignAgent.ts` | onglet Structures de l'alignement : filtres, explication d'une cellule (indices des candidats ; un labo masqué par les filtres est d'abord affiché) ; après accord acceptation (un seul candidat par type à valeur unique), refus avec note, ajout, principal ; retrait préparé ; recherche, vérification, relance d'un labo et arrêt en travaux ; section de `DashboardBuildBar` (construction des tableaux de bord d'une instance hébergée, arrêt) |
| `components/researchers/ldapAlignAgent.ts`, `lib/attachArrival.ts` | alignement LDAP : onglet ; fiches sans uid et candidats (courriel, nom, homonymes, doublons), rattachement après accord (50 au plus), fusion d'un doublon préparée ; champs à reporter (date de naissance et n° d'agent jamais lus) appliqués après accord, numéro d'agent différent seulement nommé ; recherche et synchronisation en travaux ; section de `LdapMovesPanel` : date, liste, catégories, départs marqués et arrivée rattachée après accord (même fonction que la fenêtre « Rattacher »), création préparée |
| `components/reports/reportsAgent.ts`, `reportComposer.ts`, `newReport.ts` | Mes rapports. Liste : onglet, ouverture par nom, création depuis un modèle ou des blocs décrits (tout ou rien), copie, suppression préparée. Éditeur : portée et filtres, blocs ajoutés, modifiés, déplacés ou retirés, chaque fois après accord car l'éditeur enregistre seul (l'annulation est refusée si le rapport a changé depuis) ; textes IA (travaux ; la case « relu » reste à la personne), PDF, partage par nom (identifiant et courriel jamais transmis au modèle), versions, restauration préparée |
| `components/groups/groupsAgent.ts` | Groupes : recherche, ouverture, création, ajout et retrait de membres après accord (50 au plus) ; sections du tableau de bord du groupe (génération = travaux) et de la fenêtre « Identifier l'auteur » ; suppressions préparées |
| `components/followUp/followUpAgent.ts` | Mon suivi : labo, cartes (`cardsOf` de `lib/followUpView.ts`, partagé avec la page), nouveau décompte ; sections de la jauge des appartenances et de la qualité (un seul labo), qui ouvrent leur fenêtre ; « Confirmer ma liste » : pages et recherche, après accord confirmation des personnes nommées ou de la page affichée, départ avec sa date ; « Compléter » : après accord propositions d'un groupe (50 à la fois) et valeurs données ou « inconnu » |
| `components/chat/PageChat.tsx`, `PageActionCard.tsx`, `PageChangeBanner.tsx` | conversation, carte de chaque action (accord), bandeau « Annuler » |
| `lib/auditOrigin.ts`, `lib/db/core.ts` (`setAuditAuthor`) | en-tête `X-Druid-Origin: assistant`, recopié dans `audit_log.origin` |
| `lib/recordHistory.ts`, `lib/directory/pg/recordHistory.ts`, `components/researchers/RecordHistorySection.tsx` | bloc « Modifications » de la fiche (`GET /api/v1/people/:recordId/history`) |
| `lib/voice/`, `hooks/useSpeechInput.ts`, `hooks/useSpeechOutput.ts`, `components/chat/MicButton.tsx` | micro et lecture des réponses |
| `scripts/voice/fetch_voice_models.cjs` | modèles Whisper et moteur WebAssembly servis à `/voice-models/` |
| `lib/__tests__/pageChatBench.test.ts` | banc d'essai : une trentaine de demandes en français sur les vrais écrans (hors CI) |

## Un tour de conversation

1. Le navigateur envoie à `/api/page-chat` l'historique, un **résumé de l'écran** (`context` : vue, filtres,
   identifiants et libellés des éléments visibles, 8 Kio au plus) et les **actions** de l'écran sous forme d'outils.
   Le résumé ne contient jamais de date de naissance, d'ETP ni de coordonnées personnelles.
2. Le serveur vérifie et borne la requête (`parsePageChatRequest`), ajoute la consigne système et relaie la réponse
   du modèle telle qu'elle arrive. Il n'exécute rien.
3. Le navigateur exécute les appels un par un (`runToolCall`) : paramètres validés, `check` de l'action (une écriture
   impossible est refusée avant de demander l'accord), puis, pour un `write` ou un `job`, `preview` et carte « En
   attente de votre accord » ; rien n'est écrit avant le clic sur **Appliquer**.
4. Les résultats repartent dans une nouvelle requête, jusqu'à la réponse en texte (`MAX_ROUNDS`, 5 tours au plus).

## Sortes d'actions

| Sorte | Effet | Accord |
|---|---|---|
| `read` | navigation, onglet, filtre, ouverture d'une fiche ; s'annule par le bandeau | non |
| `prefill` | remplit un formulaire sans l'enregistrer : la personne clique sur **Enregistrer** | non |
| `export` | télécharge le fichier que produirait le bouton ; le contenu ne repart pas vers le modèle | non |
| `prepare` | ouvre une fenêtre de confirmation de l'écran, remplie ; rien ne se passe sans clic dans cette fenêtre (actions irréversibles : supprimer, fusionner…) | dans la fenêtre de l'écran |
| `write` | écrit en base | **Appliquer** dans le chat |
| `job` | lance un traitement long sur le serveur (recherche, synchronisation, construction) | **Appliquer** dans le chat |

Avant l'accord d'un `write` ou d'un `job`, l'action peut décrire ce qu'elle fera (`preview`) : champs avant et après,
éléments d'un lot (50 au plus par accord, `MAX_BATCH_ITEMS`), coût estimé. La carte l'affiche ; il ne part pas vers
le modèle.

## Parties d'un écran

Un onglet, un panneau ou une fenêtre ouverte déclare ses propres actions avec `usePageSection({ id, layer, getContext,
actions })`, tant qu'il est affiché. Une requête porte au plus 20 actions (`MAX_ACTIONS`, limite de la route) : les
fenêtres d'abord (`layer: 'dialog'`), puis les parties de l'écran (la dernière affichée d'abord), l'écran et les
actions globales. Les actions laissées de côté sont nommées dans le résumé (`hidden_actions`) : le modèle sait qu'il
doit d'abord ouvrir leur onglet. Les résumés des parties s'ajoutent sous `sections`, les moins urgents retirés au-delà
de 7 Kio.

Sur grand écran (1 280 px et plus), une fenêtre du design system (`components/ui/dialog.tsx`) ouverte à côté de
l'assistant n'est pas modale : elle couvre l'écran mais pas le panneau, où l'on peut écrire et donner son accord. Un
clic dans le panneau ne la ferme pas, et le curseur y reste si c'est l'assistant qui l'a ouverte. En dessous de cette
largeur, elle couvre aussi le panneau. Une confirmation (`alert-dialog.tsx`) reste toujours modale.

## Brancher un écran

1. Écrire `<écran>Agent.ts` à côté de l'écran : une fonction `build…Agent(deps)` qui reçoit l'état et les fonctions
   des boutons, et renvoie `{ id, title, getContext, actions, suggestions }`. Le résumé suit la règle des données
   personnelles (ni date de naissance, ni ETP, ni coordonnées).
2. Partir des briques de `lib/pageKits/` : `fillFormAction` pour un formulaire (lecture de chaque valeur par le même
   contrôle que le formulaire ou les imports, tout ou rien, champs verrouillés refusés, valeur d'un champ `personal`
   jamais renvoyée au modèle), `sortAction` et `tabAction`, `afterFilters` pour renvoyer le nombre de lignes une fois
   la liste filtrée.
3. Appeler `usePageAgent(build…Agent(…))` dans l'écran, ou `usePageSection` dans un onglet ou une fenêtre. Un écran
   qui charge ses données passe `null` avec `{ loading: true }` : l'assistant l'attend (10 s au plus) au lieu de
   répondre qu'il n'a pas d'action.
4. Tester les actions sans React (`lib/__tests__/<écran>Agent.test.ts`) : paramètres refusés, effet, annulation,
   contenu du résumé.

Les hooks enregistrent une copie de chaque action qui lit tous ses champs dans le dernier rendu (`liveAction`) :
libellés, paramètres, `check`, `preview` et `navigates` suivent l'état de l'écran sans réenregistrement.

## Droits et traçabilité

- Une action appelle les mêmes fonctions que les boutons de l'écran, avec la session de la personne : l'assistant ne
  peut rien faire de plus qu'elle.
- Une écriture de l'assistant envoie `X-Druid-Origin: assistant` ; le serveur pose `druid.origin` dans la transaction
  (`setAuditAuthor`), et le déclencheur `audit_row()` le recopie dans `audit_log.origin`. Un jeton de service ne peut
  pas se dire assistant.
- Le bloc **Modifications** de la fiche regroupe le journal par transaction (qui, quand, noms des champs, jamais les
  valeurs) et marque **par l'assistant** ce qui en vient.

## Mode vocal

Capacité `HAS_VOICE` : `VOICE=on` en plus de l'assistant de page. L'en-tête `Permissions-Policy` n'autorise alors le
micro que pour le site (`microphone=(self)`) ; sinon il reste refusé.

- **Dicter** : interface `SpeechToText` (`lib/voice/speechToText.ts`) et contrôleur du bouton, testés avec un moteur
  simulé. Deux moteurs, essayés dans cet ordre :
  - la reconnaissance intégrée du navigateur **sur l'appareil** (`lib/voice/onDeviceSpeech.ts`, `processLocally`) ;
    un navigateur qui ne peut pas le garantir n'a pas ce moteur : la Web Speech API classique enverrait la voix à
    l'éditeur du navigateur ;
  - **Whisper dans un worker** (`lib/voice/whisperSpeech.ts`, `whisper.worker.ts`, transformers.js) : whisper-base
    sur WebGPU avec `shader-f16`, whisper-tiny en WebAssembly sinon. Modèles et moteur WebAssembly viennent de
    `/voice-models/` (`VOICE_MODELS_DIR`), jamais de Hugging Face ni d'un CDN. La fin de phrase se détecte au
    silence (`lib/voice/voiceModels.ts`).
- **Écouter** : lecture désactivée par défaut, texte réduit aux premières phrases (`lib/voice/speechOutput.ts`).
  Deux moteurs, essayés dans cet ordre :
  - la **voix Piper** de la langue quand `/voice-models/manifest.json` en liste une (`voices`, français « siwis »
    seulement) : `POST /api/voice/phonemes` donne les phonèmes espeak-ng de chaque phrase
    (`scripts/lib/voice_phonemes.cjs`, espeak-ng de l'image Docker), le navigateur les convertit en identifiants
    (`lib/voice/piperVoice.ts`) et un worker en fait le son avec onnxruntime-web (`lib/voice/piperSpeech.ts`,
    `piper.worker.ts`) ; chaque phrase joue pendant que la suivante se calcule. Avant la voix française, les termes du
    métier sont réécrits comme ils se disent (`lib/voice/speakable.ts` : IdHAL, IdHAL_i, IdRef, ORCID, HAL,
    OpenAlex, SoVisu+, ROR), dans le texte envoyé à la synthèse seulement ; les sigles épelés (RNSR, LS2N) restent ;
  - sinon, ou si le modèle ne se charge pas, `speechSynthesis` avec une voix installée sur l'ordinateur seulement
    (`localService`) ; une voix en ligne enverrait le texte à l'éditeur du navigateur.
- Le texte dicté part dès la fin de la phrase (`onDone` du contrôleur), comme un message tapé ; une dictée annulée
  ou en erreur n'envoie rien. Un accord se donne toujours au clic.

Le moteur WebAssembly d'onnxruntime (27 Mo) ne passe pas par `dist/` : `vite.config.ts` active la condition
`onnxruntime-web-use-extern-wasm`, et Cloudflare Pages refuse les fichiers de plus de 25 Mio.

## Ajouter un écran

1. Écrire `build<Écran>Agent(deps)` qui renvoie un `PageAgent` : identifiant, titre, `getContext()` (le résumé, sans
   donnée personnelle sensible), `actions`, suggestions.
2. Chaque action : nom en `snake_case`, description pour le modèle, schéma zod des paramètres, `kind`, et `check`
   pour une écriture. Une écriture passe l'origine `assistant` à l'API.
3. Brancher l'écran par `usePageAgent(hasCapability('HAS_PAGE_CHAT') ? build…(…) : null)` et poser
   `data-agent-target` sur les zones que l'action met en évidence.
4. Tester la construction de l'agent dans `lib/__tests__/` (voir `tasksAgent.test.ts`), avec de fausses dépendances
   dans `lib/__tests__/fixtures/pageAgents.ts`, et ajouter quelques demandes au banc d'essai.

## Tests

- `pageAgent.test.ts`, `pageChat.test.ts`, `pageChatServer.test.ts`, `globalPageActions.test.ts`,
  `pageActionParams.test.ts` : mécanique des actions, des tours et du relais.
- `dashboardAgent.test.ts`, `researcherListAgent.test.ts`, `listDialogsAgent.test.ts`, `researcherDetailAgent.test.ts`,
  `recordSectionsAgent.test.ts`, `dashboardWriteSections.test.ts`, `tasksAgent.test.ts`, `followUpAgent.test.ts`, `taskFormAgent.test.ts`, `todoAgent.test.ts`, `conflictsAgent.test.ts`,
  `taskPanelAgent.test.ts`, `structureAgents.test.ts`, `unifiedAlignAgent.test.ts` : actions de chaque écran.
- `recordHistory.test.ts`, `recordHistory.integration.test.ts` : historique de la fiche et origine.
- `reportsAgent.test.ts`, `newReport.test.ts`, `groupsAgent.test.ts` : actions de « Mes rapports » et des groupes.
- `speechInput.test.ts`, `voiceModels.test.ts`, `speechOutput.test.ts` : mode vocal.
- `adminAgents.test.ts` : actions de l'Administration ; aucun courriel, identifiant de connexion ni ETP dans les résumés.
- `pageChatBench.test.ts` : banc d'essai du modèle. En CI, il vérifie seulement que chaque écran passe les contrôles
  de la route et que les actions attendues existent. Avec la clé ILaaS, `PAGE_CHAT_BENCH=1 ILAAS_API_KEY=… npm run
  bench:page-chat` envoie les demandes au modèle (`PAGE_CHAT_MODEL`, `PAGE_CHAT_BENCH_RUNS`,
  `PAGE_CHAT_BENCH_VERBOSE`) ; seuils : 90 % des demandes qui appellent une action, 100 % de celles qui n'en appellent
  aucune (hors sujet, action absente, écriture ambiguë).
