---
title: Déploiement partagé
description: Plusieurs établissements servis par un même déploiement Cloudflare et une même base ; plan de contrôle, création d'un établissement, comptes, offres, runner des traitements.
---

Le **déploiement partagé** sert plusieurs établissements (*tenants*) avec une seule construction de Druid sur
Cloudflare Pages et une seule base PostgreSQL. Chaque établissement a :

- son **hôte** (`<slug>.<domaine de base>`) ;
- son **schéma PostgreSQL** (`t_<slug>`), migré avec les mêmes migrations que n'importe quelle instance ;
- ses **membres**, qui se connectent par lien magique envoyé par courriel (ni Keycloak ni Cloudflare Access) ;
- son **offre**, qui décide des capacités ouvertes et de la fréquence des rafraîchissements.

Le **plan de contrôle** (schéma `saas`) décrit tout cela. Les Functions de Cloudflare répondent aux requêtes ; un
**runner**, processus Node installé à côté de la base, exécute les traitements longs (création, alignements, ETL,
export, suppression). Les instances décrites par un `instance.json` (démo, établissements isolés) continuent de
fonctionner à côté, sans plan de contrôle.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `db/saas/migrations/` | schéma `saas` : `plan`, `tenant`, `tenant_host`, `member`, `magic_link`, `session`, `job`, `tenant_secret`, `access_request`, `console_event`, `tenant_key_check`, `quote_request` |
| `lib/saas/controlPlane.ts` | règles pures (hôte → schéma, membre → droits, offre → capacités) et requêtes du plan de contrôle |
| `functions/api/_middleware.js`, `functions/_lib/saas.js`, `functions/_lib/identity.js` | résolution de l'établissement par l'hôte, session, offre |
| `functions/api/auth/` | demande et vérification d'un lien magique |
| `functions/start/[[path]].js`, `lib/saas/onboarding.ts` | portail « créer mon Druid » |
| `functions/api/tenant/[[path]].js`, `lib/saas/members.ts`, `clientKeys.ts`, `secrets.ts`, `lifecycle.ts` | **Administration › Mon établissement** : membres, invitations, clés d'API, export, suppression |
| `functions/api/jobs/[[path]].js`, `lib/saas/jobs.ts` | demande, suivi et arrêt d'un traitement |
| `lib/saas/runner.ts`, `scripts/saas/runner.ts` | le runner et son point d'entrée |
| `lib/saas/tenantDb.ts`, `scripts/saas/tenant_db.ts`, `scripts/saas/control_plane_migrate.cjs` | schéma d'un établissement, migrations du plan de contrôle |
| `lib/saas/etlConfig.ts`, `r2.ts`, `alignCache.ts`, `alignEstimate.ts` | ETL de druid-biblio par labo, fichiers privés (R2), caches d'alignement |
| `lib/saas/planFeatures.ts`, `components/saas/PlanOffer.tsx` | fonctions qu'une offre verrouille |
| `lib/saas/notices.ts`, `email.ts` | courriels du cycle de vie |
| `functions/console/[[path]].js`, `lib/saas/console.ts` | console de l'hébergeur (établissements, offres, relances) |

## Données lues et écrites

- **Plan de contrôle** (`saas`) : établissements et leurs hôtes, offres, membres et rôles, liens magiques et
  sessions, file des traitements (`job`), clés d'API chiffrées, demandes d'accès, journal de la console.
- **Schéma d'un établissement** (`t_<slug>`) : les tables ordinaires de Druid, plus `align_cache` (les caches
  d'alignement qu'une instance Docker garde en fichiers).
- **Stockage d'objets** (R2) : sous `<slug>/` seulement, les exports du tableau de bord
  (`<slug>/dashboard-data/…`) et les archives d'export (`<slug>/exports/…`).
- **Fichiers du runner** : un dossier de travail par établissement pour les scripts d'alignement et l'ETL.

## Règles

### Résolution de l'établissement

1. Pour chaque requête `/api`, le middleware cherche l'hôte d'abord dans le registre construit au build
   (`instance.json`), puis dans `tenant_host`. Un hôte inconnu reçoit 404 : jamais les données d'une autre instance.
2. Le schéma se déduit du slug (`t_` + slug, `-` → `_`). Un slug valide fait 1 à 63 caractères `[a-z0-9-]` et n'est
   pas réservé (`www`, `app`, `api`, `demo`, `admin`…).
3. La session (`druid_session`) est liée à **un** établissement : le cookie d'un autre hôte n'ouvre jamais celui-ci.

### Comptes et droits

4. Un lien magique est envoyé à un membre, ou à une adresse d'un des domaines de messagerie déclarés par
   l'établissement. Il expire au bout de 15 minutes et ne sert qu'une fois.
5. Rôles : `owner` (propriétaire, seul super administrateur), `admin`, `viewer` (lecture sur tout l'établissement),
   `lab` (lecture limitée à ses labos, `lab_scope`). Ces rôles se traduisent dans les droits ordinaires de Druid (voir
   [Authentification et droits](auth-droits.md)).
6. Une invitation est une ligne de membre sans connexion, plus un courriel vers la page de connexion : aucun jeton
   durable ne dort dans une boîte aux lettres. Les invitations respectent le nombre de places de l'offre.

### Offres et capacités

7. Les capacités d'un établissement = celles du déploiement, puis celles de l'offre, puis les réglages propres à
   l'établissement. Un établissement qui n'est pas actif passe en lecture seule.
8. Une offre peut verrouiller des fonctions (`benchmark`, `reports`, `media`, `calls`, `ai`) : le middleware refuse
   leurs routes, l'interface garde l'entrée visible avec un cadenas et l'offre qui l'ouvre.
9. Un établissement en lecture seule (suspendu) : personne n'administre, chacun garde la lecture que son rôle permet.

### Création d'un établissement

10. Le portail cherche l'établissement dans ROR, lit ses structures dans le référentiel national (RNSR) et ses
    identifiants OpenAlex, puis propose un annuaire initial que le créateur confirme.
11. La création écrit l'établissement (`provisioning`) et met en file `tenant.provision` ; le runner migre le schéma,
    remplit l'annuaire, déclare la route de l'hôte, passe l'établissement à `active` et envoie le courriel « votre
    Druid est prêt ».
12. Le schéma est créé par le rôle propriétaire ; le rôle applicatif ne reçoit que des droits sur les lignes, posés
    **avant** les migrations.

### Traitements (runner)

13. Les Functions mettent des lignes dans `saas.job` ; le runner les prend (`FOR UPDATE SKIP LOCKED`) avec **un
    traitement à la fois par établissement**, et une clé qui exclut un doublon vivant (un alignement par source, un
    ETL à la fois).
14. Types : `tenant.provision`, `structures.align`, `people.align` (un script `sync_*.cjs` sur le schéma de
    l'établissement, son cache rangé dans `align_cache` à la fin), `etl.build` (configuration de druid-biblio par labo
    à partir des identifiants de structures confirmés, ETL labo par labo, exports envoyés sur R2), `tenant.export`,
    `tenant.delete`.
15. **Arrêter** dans l'interface termine le processus enfant (les scripts d'alignement enregistrent ce qu'ils ont) ;
    le traitement finit `cancelled`.
16. Le runner ne prend aucun traitement quand la mémoire disponible de l'hôte est sous `SAAS_MEMORY_FLOOR_MB`
    (1 200 Mo par défaut).
17. Les clés d'API d'un établissement (modèle de langue, Elsevier) sont saisies dans **Mon établissement**, testées,
    chiffrées (AES-256-GCM, clé tenue par le runtime, jamais en base) et passées aux scripts en variables
    d'environnement. L'hébergeur ne prête jamais les siennes.
18. Les messages d'erreur des traitements sont expurgés des paramètres secrets (`api_key=***`) avant d'être journalisés
    ou affichés.

### Planification et cycle de vie

19. Toutes les 15 minutes, le runner met en file un `etl.build` pour les établissements actifs dont le dernier ETL est
    plus vieux que la fréquence de leur offre (mensuelle, hebdomadaire, quotidienne), dans une fenêtre de nuit ; un ETL
    en échec est retenté le lendemain. Un établissement qui n'a jamais réussi son premier ETL est laissé à son initiative.
20. Un traitement en échec est signalé au membre qui l'a lancé (aux propriétaires pour un traitement planifié), une
    fois par série ; l'adresse d'exploitation est prévenue après deux échecs de suite.
21. Export : une archive (`pg_dump` du schéma, exports du tableau de bord, comptes) disponible 7 jours, puis effacée.
22. Suppression : le propriétaire confirme avec le slug ; l'établissement passe en lecture seule pendant 30 jours,
    pendant lesquels le propriétaire ou la console peut annuler ; ensuite `tenant.delete` retire la route, les objets
    R2 du préfixe, les fichiers, le schéma et les lignes du plan de contrôle.
23. Un établissement où personne ne s'est connecté depuis longtemps reçoit un courriel à ses propriétaires, une fois
    par période d'inactivité.

## Tâches planifiées liées

Le runner tourne en permanence (service systemd à côté de la base) : il interroge la file toutes les 10 secondes et
planifie rafraîchissements et cycle de vie toutes les 15 minutes. Il n'y a pas d'ordonnanceur séparé.

## Tests

- `lib/__tests__/saasPlans.test.ts`, `saasOnboarding.test.ts`, `saasJobs.test.ts`, `saasLifecycle.test.ts`,
  `saasNotices.test.ts`, `saasClientKeys.test.ts`, `saasPortalPages.test.ts` : règles pures.
- `lib/__tests__/saasTenants.integration.test.ts`, `saasJobs.integration.test.ts`, `saasLifecycle.integration.test.ts`,
  `saasMembers.integration.test.ts`, `saasFunctions.integration.test.ts`, `saasPortal.integration.test.ts`,
  `saasConsole.integration.test.ts`, `saasNotices.integration.test.ts`, `saasClientKeys.integration.test.ts`,
  `saasQuote.integration.test.ts` : sur une base PostgreSQL, en CI.

## Pièges connus

- **Le runner a besoin d'un checkout de Druid construit** (`npm run build:server`, puis `npm run build:saas`) : les
  scripts d'alignement qu'il lance lisent `server-api.cjs`.
- **Les Functions ne peuvent pas réveiller le runner** : un traitement demandé attend le prochain passage (10 s).
- **Les noms des clés d'API forment une liste fermée** : une nouvelle variable lue par un script doit y être ajoutée
  (`lib/saas/secrets.ts`), sinon le runner ne la transmet pas.
- **`pg_dump` du runner doit être de la même version majeure que le serveur, ou plus récente**, sinon l'export échoue.
- **Tout objet R2 d'un établissement doit commencer par son slug** : c'est ce préfixe que la suppression efface.

## Décisions

- Un établissement = un schéma PostgreSQL dans une base partagée, migré comme n'importe quelle instance
  ([0016](../decisions/0016-un-schema-par-etablissement.md)).
- Connexion par lien magique, liée à l'hôte de l'établissement ; pas de mot de passe stocké.
- Les clés d'API sont celles de l'établissement, chiffrées ; l'hébergeur ne prête pas les siennes.
- Une fonction verrouillée par l'offre reste visible avec son cadenas, plutôt que de disparaître.
- Une suppression laisse 30 jours de lecture seule avant d'être définitive.
