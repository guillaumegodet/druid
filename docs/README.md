---
title: Documentation technique de Druid
description: Par où commencer pour installer, comprendre, faire évoluer et exploiter Druid.
---

Cette documentation s'adresse à la personne qui développe ou exploite Druid. Elle suppose de connaître TypeScript et
PostgreSQL, pas Druid. Pour l'usage de l'application, voir le [centre d'aide](https://druid-aide.guillaumegodet.workers.dev).

Elle se lit sur GitHub, dans le dossier `docs/`, ou sur son site, <https://guillaumegodet.github.io/druid/>, qui
ajoute la recherche, les schémas, les liens vers le code et une version Markdown de chaque page
([`/llms.txt`](https://guillaumegodet.github.io/druid/llms.txt)).

## Par où commencer

| Je veux… | Lire |
|---|---|
| **installer Druid sur mon poste** et le voir tourner | [Démarrer en local](demarrer.md) |
| **comprendre comment Druid est construit** : composants, cibles, parcours d'une requête, dossiers | [Architecture](architecture.md) |
| **retrouver dans le code un terme de l'interface** (fiche, appartenance, alignement…) | [Glossaire](glossaire.md) |
| **comprendre les données** : entités, liens, statut, provenance, journaux | [Modèle de données](modele-donnees.md) |
| **comprendre les règles d'un domaine** : fichiers, données, règles, pièges | [Annuaire](domaines/annuaire.md), [LDAP](domaines/ldap.md), [Tâches et doublons](domaines/taches-doublons.md), [Alignements](domaines/alignements.md), [Graphe CRISalid](domaines/graphe-crisalid.md), [Authentification et droits](domaines/auth-droits.md), [Tableau de bord](domaines/tableau-de-bord.md), [Mes rapports](domaines/rapports.md), [Appels à projets](domaines/appels-financement.md), [Binômes, réseau et parcours](domaines/binomes-reseau.md), [Assistant « Cette page »](domaines/assistant.md), [Déploiement partagé](domaines/saas.md), [Internationalisation](domaines/i18n.md) |
| **savoir pourquoi le code est comme il est** : choix faits, options écartées, conséquences | [Décisions](decisions/README.md) |
| **trouver une table ou une colonne** | [Schéma de la base](reference/schema.md) (généré) |
| **trouver une variable d'environnement** : qui la lit, sa valeur par défaut | [Variables](reference/variables.md) (généré) |
| **trouver une route** : API `/api/v1`, serveur Express, Pages Functions | [Routes](reference/routes.md) (généré) ; schéma OpenAPI : [openapi.json](reference/openapi.json), rendu sur le site |
| **lancer un script** : options, effet, commande | [Scripts](reference/scripts.md) (généré) |
| **écrire du code dans les règles** : langue des commentaires et des messages, glossaire, centre d'aide | [Conventions de code](contribuer/conventions.md) |
| **construire un écran** : couleurs, composants de `components/ui/`, page `/design`, garde-fou des jetons | [Interface](contribuer/interface.md) |
| **livrer une modification** : branches, commits, versions, release | [CONTRIBUTING.md](../CONTRIBUTING.md) |
| **configurer une instance** : variables d'environnement, capacités | [Configuration](exploitation/configuration.md) |
| **déployer** : image, services, fichiers à monter, release du test à la production | [Déploiement](exploitation/deploiement.md) |
| **savoir ce qui tourne la nuit** et que faire quand un traitement échoue | [Tâches planifiées](exploitation/taches-planifiees.md) |
| **migrer, sauvegarder ou restaurer la base** | [Base de données](exploitation/base-de-donnees.md) |
| **réparer une panne déjà vue** | [Incidents](exploitation/incidents.md) |
| **configurer une instance Cloudflare** en détail | [instances/README.md](../instances/README.md) |

## Ailleurs dans le dépôt

- [README.md](../README.md) : présentation des fonctionnalités et principales variables d'environnement.
- [CHANGELOG.md](../CHANGELOG.md) : changements de chaque version, avec les opérations de données à faire.
- [help/README.md](../help/README.md) : le centre d'aide utilisateur (site Starlight), sa structure et sa publication.

## Règles de cette documentation

- Elle décrit le code de la branche `main`. Une PR qui change un comportement décrit ici met la page à jour ; où
  écrire quoi (référence générée, fiche de domaine, décision) : [CONTRIBUTING.md](../CONTRIBUTING.md#documentation).
- Elle ne contient aucune donnée réelle : les exemples viennent de l'instance de démonstration.
- Une décision d'architecture a sa fiche dans `decisions/` ; une fiche de domaine qui l'applique y renvoie.
- Une page n'est publiée qu'une fois écrite : pas de page vide en attente. Une page en cours d'écriture porte
  `draft: true` dans son en-tête ; le build du site refuse les mentions `TODO`, `WIP` ou `à compléter` dans une
  page publiée.
- Chaque page commence par un en-tête `title` et `description`, sans titre `#` : le site écrit le titre lui-même.
- Les liens entre pages sont des liens relatifs vers les fichiers `.md`, qui marchent sur GitHub comme sur le site. Un
  chemin du dépôt écrit en code (`lib/db/core.ts`) devient sur le site un lien vers le fichier, au commit publié.

## Le site

`docs-site/` construit le site avec Starlight, comme le centre d'aide. Il lit les pages de `docs/` là où elles sont.
La CI le construit à chaque PR (job `docs-site` : en-têtes, liens internes et ancres) ; le workflow
`.github/workflows/docs-site.yml` le publie sur GitHub Pages après chaque fusion qui touche `docs/` ou `docs-site/`.

Pour le voir en local :

```sh
cd docs-site
npm ci
npm run build       # vérifie les pages, construit dans dist/, vérifie les liens
npx astro preview   # http://localhost:4321/druid/
```
