---
title: Mes rapports
description: Rapports composés à partir des graphiques du tableau de bord, enregistrés, partagés et imprimés en PDF ; droits, historique des PDF et textes rédigés par l'IA.
---

**Mes rapports** assemble des graphiques du tableau de bord, des chiffres clés, des tableaux et du texte dans un
document qu'on enregistre, partage et imprime en PDF. Un rapport n'est **pas un instantané** : c'est une définition
(structure, période, périmètre, filtres, blocs) recalculée à chaque ouverture à partir des exports de druid-biblio.
Seul un PDF généré fige un état, et il peut être archivé.

Le stockage et les droits sont dans un module unique, `scripts/lib/reports_store.cjs`, utilisé par le serveur Docker
et par la fonction Cloudflare ; le rendu (aperçu et PDF) se fait entièrement dans le navigateur.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `components/reports/ReportsPage.tsx`, `ReportEditor.tsx`, `ReportPreview.tsx` | liste des rapports, éditeur, aperçu (`?page=REPORTS&id=<n>`) |
| `components/reports/useOutlineSync.ts` | défilement synchronisé de la liste des blocs et de l'aperçu |
| `components/reports/AddToReportDialog.tsx`, `components/dashboard/report/addToReport.ts` | **Ajouter à un rapport** depuis une carte du tableau de bord |
| `components/reports/NewReportDialog.tsx`, `newReport.ts`, `components/dashboard/report/templates.ts` | création, à vide ou depuis un modèle |
| `components/reports/reportsAgent.ts`, `reportComposer.ts`, `reportChoices.ts` | actions de l'assistant ([assistant](assistant.md)), rapport décrit en phrases, contenus possibles d'un bloc |
| `components/dashboard/report/definition.ts` | schéma zod d'une définition : seul point de validation |
| `components/dashboard/report/resolveReport.ts`, `restrictDataset.ts`, `useReportDatasets.ts` | résolution des blocs contre les jeux de données |
| `components/dashboard/report/reportCatalog.ts`, `chartDocs.ts` | graphiques proposés par onglet ; notice de lecture de chaque graphique |
| `components/dashboard/report/composeReportPdf.ts`, `pdfDoc.ts`, `fonts.ts` | composition du PDF (jsPDF) |
| `components/dashboard/report/reportsApi.ts` | client du stockage : API, ou `localStorage` sur une instance en lecture seule |
| `components/dashboard/report/reportAi.ts`, `scripts/lib/reports_ai.cjs` | blocs rédigés par l'IA (client et serveur) |
| `scripts/lib/reports_store.cjs`, `scripts/lib/reports_blobs_fs.cjs` | stockage, droits, archive des PDF |
| `server.cjs` (`/api/reports/*`, `/api/report-ai`), `functions/api/reports/[[path]].js`, `functions/api/report-ai.js` | routes, Docker et Cloudflare |

## Données lues et écrites

- **Écrit** : `report` (une ligne par rapport, la définition en JSON), `report_share` (un partage par rapport et
  bénéficiaire, rôle `viewer` ou `editor`), `report_generation` (une ligne par PDF généré : définition résolue,
  nombre de publications, date des données, textes IA, référence du PDF archivé).
- **Écrit hors de la base** : les PDF archivés, dans `REPORT_PDF_DIR` (un dossier du volume du conteneur) sur Docker,
  dans un bucket R2 sur Cloudflare. Sans archive configurée, l'historique garde les métadonnées seulement.
- **Lu** : les exports du tableau de bord de chaque structure citée par le rapport, avec les droits **du lecteur**
  (voir [Tableau de bord](tableau-de-bord.md)) ; pour certains blocs, une route authentifiée de l'instance (binômes
  de chercheurs).
- Le module de stockage parle aux tables sous leurs anciens noms (`Rapports`, `Rapports_partages`,
  `Rapports_generations`) ; le client de tables PostgreSQL (`lib/directory/pg/tableClient.ts`) les traduit.

## Règles

### Définition

1. Une définition contient un contexte global (structure, période fixe ou « N dernières années », périmètre,
   filtres) et des blocs ordonnés : `section`, `chart`, `kpis`, `table`, `text`, `ai`. Chaque bloc peut surcharger le
   contexte et être masqué du PDF.
2. Le schéma de `definition.ts` valide tout : l'enregistrement, le chargement, l'éditeur et le paramètre `f` des liens
   `/embed`. Une définition stockée qui ne passe plus le schéma revient avec `definition: null` et la raison ; elle
   n'est jamais rendue.
3. Bornes côté serveur : 200 000 octets par définition, 150 blocs, 200 caractères pour le nom, 2 000 pour la
   description, 100 partages.
4. Un modèle (**Bilan de structure**, **Collaborations internationales**, **Collaboration avec un pays**,
   **Collaboration avec une université ou un groupe**, **Analyse des financements**, **Revues et politique de
   publication**, ou **Rapport vide**) produit une définition ordinaire : tous ses blocs restent modifiables, l'identifiant du modèle n'est gardé qu'à
   titre d'information.
5. **Ajouter à un rapport** emporte le contexte de la carte : structure, années, périmètre, filtres et paramètres de
   l'onglet.

### Droits

6. Tout utilisateur connecté peut créer des rapports.
7. Le rôle d'un utilisateur sur un rapport est, dans l'ordre : propriétaire ; sinon celui de son partage (`viewer` ou
   `editor`) ; sinon lecteur si le rapport est **Visible par tous les utilisateurs de cette instance** ou publié comme
   modèle ; sinon `admin` s'il est super administrateur. Sans rôle, le rapport est introuvable (404).
8. Propriétaire et éditeur modifient le contenu. Propriétaire et super administrateur gèrent la visibilité, les
   partages et la suppression. Seul un super administrateur peut **Publier comme modèle de l'établissement**.
9. Une modification porte la date de mise à jour lue au chargement : si le rapport a changé depuis, la réponse est
   409 et rien n'est écrit.
10. La suppression est logique (`deleted_at`) : l'historique reste lisible en base.
11. Partager un rapport ne partage pas les données : chaque lecteur recalcule le rapport avec ses propres droits. Une
    structure qu'il ne peut pas lire donne des blocs vides qui le disent, sans faire échouer le reste.

### PDF et historique

12. Le PDF se compose dans le navigateur : couverture, note méthodologique, puis les blocs visibles dans l'ordre ;
    chaque graphique porte sa notice de lecture et son périmètre quand il diffère de celui du rapport.
13. Un graphique du PDF porte un lien vers sa version interactive (`/embed`) seulement s'il est partageable et que ses
    filtres sont acceptés par la page publique (pas de filtre par personne).
14. Chaque génération est enregistrée ; avec une archive, le PDF est envoyé au serveur (40 Mo au plus). On garde les
    20 derniers PDF d'un rapport, deux ans au plus.
15. Les éditeurs voient tout l'historique ; un simple lecteur ne voit que les PDF que le propriétaire a partagés comme
    PDF figés.

### Textes rédigés par l'IA

16. Le code calcule tous les chiffres et choisit les publications ; le modèle (ILAAS) regroupe des thèmes existants et
    rédige. Trois tâches : regroupement des thèmes OpenAlex en 3 à 7 grands thèmes, synthèse d'un thème, synthèse
    générale.
17. Tout libellé, nom ou titre renvoyé par le modèle est comparé à ce qui lui a été fourni ; le reste est écarté. Il lui
    est demandé de n'écrire aucun chiffre qu'on ne lui a pas donné.
18. Le texte est stocké dans le bloc, modifiable. Un texte nouvellement généré est « non relu » ; la case
    **J'ai relu ce texte** inscrit le relecteur et la date. Le PDF imprime le texte avec la mention « relu par … » ou
    « pas encore relu ».

### Instance en lecture seule

19. Sur une instance en lecture seule (démo publique), les rapports sont gardés dans le navigateur (`localStorage`) :
    pas de partage, pas d'historique côté serveur.

## Tâches planifiées liées

Aucune. Les rapports se recalculent à l'ouverture ; ils suivent donc les exports de druid-biblio sans traitement
propre.

## Tests

- `lib/__tests__/reportsStore.test.ts` : droits, évolution des tables, archive des PDF, client de tables.
- `lib/__tests__/reportScope.test.ts` : schéma des définitions, restriction des jeux de données, filtres `/embed`.
- `lib/__tests__/reportResolve.test.ts`, `reportTemplates.test.ts`, `addToReport.test.ts`, `reportRemote.test.ts`,
  `partnerReport.test.ts` : résolution, modèles, ajout depuis le tableau de bord, blocs à source distante.
- `lib/__tests__/reportOutline.test.ts` : bloc en cours de lecture dans l'aperçu.
- `lib/__tests__/reportAi.test.ts` : garde-fous du serveur et préparation côté client.

## Pièges connus

- **Le catalogue des rapports suit le registre des graphiques partageables** : un graphique ajouté au tableau de bord
  sans entrée dans `reportCatalog.ts`, `embedIds.ts` et `embedRegistry.tsx` n'est pas proposé dans les rapports.
- **Un onglet masqué pour une structure retire ses graphiques du catalogue** (même règle que le tableau de bord).
- **Le Benchmark n'est pas exportable en rapport** : ses graphiques dépendent d'un groupe de pairs choisi pendant la
  session, pas seulement des publications et de la période.
- **Les notices de `chartDocs.ts` décrivent le calcul des agrégations** : modifier un `*Aggregates.ts` sans mettre la
  notice à jour imprime une méthode fausse dans les PDF.
- **L'IA demande `ILAAS_API_KEY`** : sans elle, `/api/report-ai` répond 500 et les blocs IA restent vides ; le reste
  du rapport n'en dépend pas.

## Décisions

- Un rapport est une définition recalculée, pas une copie des données ; seul le PDF fige un état.
- Tout utilisateur connecté peut créer des rapports ; les droits sur les données restent ceux de chaque lecteur.
- Un lecteur ne voit que les PDF figés que le propriétaire lui a partagés.
- Les PDF archivés sont limités aux 20 derniers par rapport et à deux ans.
- L'IA rédige, le code compte ; tout texte d'IA porte sa mention de relecture dans le PDF.
- Sur la démo publique, pas de partage ni d'historique serveur : les rapports restent dans le navigateur.
