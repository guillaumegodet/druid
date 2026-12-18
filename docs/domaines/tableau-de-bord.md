---
title: Tableau de bord
description: D'où viennent les données du tableau de bord (exports de druid-biblio), comment les sept familles d'onglets se composent, et comment un graphique se partage ou s'exporte.
---

Le **Tableau de bord** montre la production scientifique d'une structure : volumes, revues, impact, collaborations,
effectifs, pilotage, veille. Druid ne calcule pas le corpus : il lit un export JSON préparé par **druid-biblio**,
le back-end bibliométrique séparé, et fait toutes les agrégations dans le navigateur. Le serveur de Druid ne fait que
servir le fichier, avec les droits de l'utilisateur.

Trois usages en dérivent :

- la page elle-même, en deux niveaux (famille, puis vue) ;
- le **partage** d'un graphique, page publique `/embed` à intégrer dans un site ;
- l'**export** d'un graphique (PNG, SVG, PDF, CSV) et son ajout à un rapport (voir [Mes rapports](rapports.md)).

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `components/DashboardPage.tsx` | la page : choix de la structure, période, périmètre, familles, onglets |
| `components/dashboard/dashboardNav.ts` | les sept familles et leurs vues |
| `lib/navTabs.ts` | les clés des vues (URL `?tab=`, liens d'aide, catalogue des rapports) |
| `components/dashboard/tabAvailability.ts` | règle unique de visibilité d'un onglet (page et catalogue des rapports) |
| `components/dashboard/*Tab.tsx`, `*Aggregates.ts` | un onglet et ses agrégations |
| `components/dashboard/types.ts` | forme de l'export (`DashboardDataset`, `DashboardPublication`) |
| `lib/dashboardSource.ts`, `components/dashboard/useDashboardData.ts` | lecture de l'export : API d'abord, fichiers statiques ensuite, cache en mémoire |
| `server.cjs` (`/api/dashboard-structures`, `/api/dashboard/:slug/publications`, `/api/public/dashboard/:slug/publications`) | liste des structures, envoi de l'export |
| `components/dashboard/EChartCard.tsx` | carte commune à tous les graphiques : exports, plein écran, partage, ajout au rapport |
| `lib/chartExport.ts`, `components/dashboard/chartFileExport.ts` | CSV lu dans l'option ECharts ; SVG et PDF vectoriels |
| `components/dashboard/EmbedPage.tsx`, `embedRegistry.tsx`, `embedIds.ts`, `embedState.ts` | page publique `/embed` et registre des graphiques partageables |
| `components/dashboard/publicationFilters.ts`, `PublicationsListModal.tsx` | filtres de la liste des publications, ouverte depuis n'importe quel onglet |
| `scripts/prepare-cloudflare-assets.cjs` | copie des exports statiques d'une instance Cloudflare |

À l'écran : rubrique **Tableau de bord** ; les administrateurs ont un bouton **Configurer** qui ouvre la **Console
ETL** de l'Administration sur la structure affichée.

## Données lues et écrites

- **Lu** : `<BIBLIO_DATA_PATH>/<slug>/` (volume de druid-biblio monté en lecture seule) :
  - `config.yaml` : sa présence fait d'un dossier une structure ; `kind: group` en fait un groupe ;
    `druid_tabs_hidden` liste les onglets masqués ;
  - `dashboard.json` (et son jumeau compressé `dashboard.json.gz`) : le corpus complet ;
  - `dashboard.public.json` : la variante publique, **sans la liste des membres** ;
  - `network.json` : réseau de cosignatures (voir [Binômes et réseau](binomes-reseau.md)).
- **Lu** : l'annuaire de Druid, pour la vue **Effectifs › Annuaire** (fiches rattachées à la structure).
- **Écrit** : rien dans les fichiers de druid-biblio. Deux onglets écrivent dans la base : les décisions sur les
  axes stratégiques (`axis_review`) et les brèves de la lettre d'information (`newsletter_item`). Les mentions dans
  les médias sont lues et validées chez druid-biblio, par l'intermédiaire du serveur (`/api/mentions`).
- Sur une instance Cloudflare (sans druid-biblio), les mêmes fichiers sont servis en statique sous
  `dashboard-data/`, copiés depuis `instances/<slug>/dashboard-data/` au build.

L'export contient, par structure : les publications (avec identifiants d'auteurs, pays, revues, citations, ODD…), les
auteurs, les membres et anciens membres, les auteurs rapprochés des effectifs (`effectifsAuthorIds`), les axes
stratégiques, l'ETP recherche saisi, le modèle de la charte de signature, et selon les cas le benchmark et les APC.

## Règles

### Quelles structures

1. Une structure a un tableau de bord quand son dossier existe sous `BIBLIO_DATA_PATH` avec un `config.yaml` ; un
   dossier dont le nom commence par `_` est ignoré.
2. La liste est mise en cache 5 minutes par le serveur ; la création ou la suppression d'un groupe vide le cache.
3. `/api/dashboard-structures` ne renvoie que les structures permises : toutes avec un droit établissement, sinon
   celles dont l'acronyme correspond aux labos des droits de l'utilisateur (voir [Authentification et droits](auth-droits.md)).
4. L'export privé vérifie à nouveau le droit (`canAccessSlug`) : deviner le nom d'une structure non listée donne 403.
5. Le slug n'accepte que `[a-z0-9_-]` ; sinon 400.

### Lecture de l'export

6. Le serveur envoie `dashboard.json.gz` tel quel (en-tête `Content-Encoding: gzip`) quand le navigateur accepte gzip
   et que le fichier existe ; sinon le JSON non compressé.
7. Cache HTTP : 5 minutes privé pour l'export privé, 1 heure public pour la variante publique.
8. Le client essaie l'API ; si elle ne répond pas un JSON (instance statique : la route renvoie la page de
   l'application), il lit les fichiers statiques, `.json.gz` d'abord puis `.json`. La même construction sert les deux
   cibles.
9. Une donnée venue des fichiers statiques masque les fonctions d'écriture (files de validation…).

### Périmètre et période

10. Deux périmètres : **Affiliation** (tout le corpus moissonné pour la structure) et **Effectifs** (publications dont
    au moins un auteur est rapproché d'un membre). En **Effectifs**, seuls les membres et anciens membres restent
    auteurs internes de ces publications : le corpus rattache à la structure tous les membres de ses laboratoires
    (périmètre composite d'une école), qui ne sont pas tous de l'établissement. Le périmètre par défaut vient de
    `filter_to_effectifs` de la structure.
11. Sans aucun membre rapproché, le périmètre **Effectifs** n'est pas proposé : tout reste en **Affiliation**.
12. Le périmètre, la période et l'onglet vont dans l'URL (`?struct=&tab=&from=&to=&perimetre=effectifs`) : un lien
    rouvre la même vue.

### Familles et onglets

13. Sept familles : **Vue d'ensemble**, **Publications**, **Impact**, **Collaborations**, **Effectifs**, **Pilotage**,
    **Veille**. Chaque famille regroupe des vues ; l'URL garde la clé de la vue (`?tab=journals`), si bien que les
    liens antérieurs aux familles marchent encore.
14. La **Vue d'ensemble** est toujours visible. Un autre onglet est masqué :
    - s'il figure dans `druid_tabs_hidden` de la structure (lu à chaque rafraîchissement du cache, sans régénérer
      les données) ;
    - **Axes stratégiques** : sans axe configuré ;
    - **Benchmark** : sans données de benchmark dans l'export ;
    - **Annuaire** : sans fiche de l'annuaire rattachée à la structure ;
    - **Appels à projets** : sans appels importés ;
    - **Objectifs de développement durable** : sans publication étiquetée par OpenAlex.
15. Sur une instance hébergée, un onglet que l'offre ne comprend pas reste affiché, avec un cadenas et la mention de
    l'offre qui l'ouvre, quelles que soient les données ; masqué par l'administrateur, il reste masqué.
16. Une famille sans vue visible disparaît.
17. La même règle (`visibleTabKeys`) décide des graphiques proposés dans l'éditeur de rapports.

### Liste des publications

18. Tout onglet peut ouvrir la liste des publications filtrée (pays, équipe, revue…) dans une fenêtre au-dessus de
    l'onglet ; les filtres se combinent en ET, et la fenêtre peut les passer à l'onglet **Liste des publications**.

### Exports

19. PNG : image de la carte en double résolution. SVG et PDF : l'option du graphique est rejouée dans une instance
    ECharts hors écran en mode SVG, puis le SVG devient un PDF vectoriel (texte réel).
20. CSV : ce que le graphique dessine (même top N, même « Autres »), lu dans son option, pas le corpus brut ;
    séparateur `;` et BOM UTF-8 pour Excel. Un graphique peut produire plusieurs tables (un réseau : nœuds et liens).
21. Chaque export CSV est signalé au journal d'audit du serveur (`/api/audit/export`) ; un échec de ce signalement ne
    bloque jamais le téléchargement.

### Partage public (`/embed`)

22. Le bouton **Partager** n'apparaît que sur un graphique dont l'identifiant (`exportName`) est dans le registre des
    graphiques partageables (`embedIds.ts`, en miroir des clés de `embedRegistry.tsx`).
23. `/embed` et `/api/public/*` échappent à la connexion ; ils lisent la variante publique de l'export (sans membres).
    Sur une instance réservée aux administrateurs (instance de test), ils exigent une connexion comme le reste.
24. `/embed` est la seule page qu'un autre site peut intégrer dans une iframe : les autres pages envoient
    `X-Frame-Options: SAMEORIGIN`.
25. Les filtres et paramètres d'un lien (`f`, `p`) sont du JSON en base64url, plafonné à 4 000 caractères et validé.
    La page publique refuse les filtres qui désignent une personne (`authorId`) ou qui demandent le corpus privé
    (`memberType`).
26. Un graphique filtré affiche ses filtres sous le titre : il ne doit pas passer pour le corpus entier.

## Tâches planifiées liées

Aucune dans Druid. Les exports sont produits par druid-biblio, selon son propre calendrier ; la **Console ETL** de
l'Administration suit et relance ses traitements. L'onglet **Veille** interroge OpenAlex en direct (`/api/news/:slug`).

## Tests

- `lib/__tests__/dashboardNav.test.ts` : familles, clés uniques, visibilité des onglets.
- `lib/__tests__/chartExport.test.ts` : lecture des tables CSV dans chaque type de graphique.
- `lib/__tests__/reportScope.test.ts` : registre des graphiques partageables, paramètres et filtres de `/embed`
  (dont le refus des filtres par personne sur la page publique).
- `scripts/tests/server-guards.cjs` : `/embed` intégrable, autres pages non.

## Pièges connus

- **Renommer un `exportName` casse les liens partagés** : il sert d'identifiant public dans les URL `/embed` et dans
  les rapports enregistrés. Un nouveau graphique partageable s'ajoute aux deux fichiers `embedIds.ts` et
  `embedRegistry.tsx`.
- **Le jumeau `.gz` est servi sans comparer les dates** : un `dashboard.json` régénéré sans son `.gz` reste invisible
  pour les navigateurs. druid-biblio écrit toujours les deux.
- **Masquer un onglet prend jusqu'à 5 minutes** (cache de la liste des structures).
- **La vue Annuaire rapproche par acronyme** : une structure dont l'acronyme dans l'annuaire diffère du slug de
  druid-biblio n'a pas de vue Annuaire.
- **L'export peut peser des dizaines de Mo** pour un établissement entier : le cache du navigateur garde un nombre
  borné de structures, et une instance Cloudflare doit servir le `.json.gz` (limite de taille par fichier).

## Décisions

- Les agrégations se font dans le navigateur, à partir d'un export figé : pas de base bibliométrique dans Druid
  ([0014](../decisions/0014-tableau-de-bord-sur-exports.md)).
- Navigation en deux niveaux depuis le 13 octobre 2026, en gardant les clés d'onglet existantes.
- La variante publique ne contient pas la liste des membres : les graphiques partagés ne nomment pas le personnel.
- Les exports SVG et PDF sont vectoriels pour être acceptés par les revues et LaTeX ; le PNG reste le format de repli.
