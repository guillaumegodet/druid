---
title: Authentification et droits
description: Qui peut se connecter et faire quoi — Keycloak et ses groupes, droit établissement, droit labo, administrateurs, jetons de service, Cloudflare Access.
---

Druid n'attribue aucun droit lui-même : il **lit** ceux que lui donne le fournisseur d'identité. Sur la cible Docker,
c'est Keycloak (le même que CRISalid), et les droits sont des **groupes**. Sur la cible Cloudflare, c'est Cloudflare
Access, et les administrateurs sont listés dans `instance.json`. Les deux aboutissent au même objet : un **accès** pour
l'interface (`/api/me`) et un **périmètre** pour l'API de l'annuaire.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `server.cjs` (`/auth/login`, `/auth/callback`, `/auth/logout`, `parseDruidAccess`) | connexion OpenID Connect, lecture des groupes |
| `server.cjs` (`requireSuperAdmin`, `requireEstablishmentScope`, garde `/api`, anti-CSRF) | gardes des routes |
| `server/apiV1.ts` (`scopeOfSession`) | session → périmètre de l'API `/api/v1` |
| `scripts/lib/service_tokens.cjs` | jetons de service des clients machines |
| `lib/auth.ts` | côté navigateur : accès, capacités, ce que l'interface montre |
| `functions/api/me.js`, `functions/_lib/identity.js`, `functions/api/v1/[[path]].js` | cible Cloudflare |
| `lib/saas/controlPlane.ts` (`accessForMember`) | droits d'un membre d'une instance hébergée |

À l'écran : **Administration › Gestion des droits** liste les groupes et leurs membres, en lecture, quand le serveur a un compte
d'administration Keycloak (capacité `HAS_KEYCLOAK_ADMIN`). Les droits se donnent dans Keycloak.

## Les droits

| Droit | Groupe Keycloak | Effet |
|---|---|---|
| administrateur | `/<Établissement>/admin` | tout, plus l'Administration, la rubrique « À traiter » et les outils réservés |
| établissement | `/<Établissement>/dashboard_viewer` | lit et écrit tout l'annuaire, lance les synchronisations et les alignements |
| labo | `/<Établissement>/<LABO>/admin` ou `…/dashboard_viewer` | lit l'annuaire, n'écrit que les fiches et structures de son labo, voit le tableau de bord de son labo |
| labo implicite | aucun groupe | comme un droit labo, sur les labos de sa propre fiche |
| veille médias | `/<Établissement>/media_admin` | administre les sources de la veille médias |

`<Établissement>` est `KEYCLOAK_ESTABLISHMENT_GROUP`.

## Règles

### Connexion

1. La connexion suit OpenID Connect avec Keycloak. Le retour vérifie que l'état reçu est celui que la session a émis,
   puis crée une **nouvelle** session (un identifiant de session imposé avant la connexion n'est jamais repris).
2. La page demandée avant la connexion est rendue après (`?next=`), si c'est une adresse de l'application.
3. La session dure 8 heures, dans la mémoire du serveur : un redémarrage déconnecte tout le monde (voir
   [Incidents](../exploitation/incidents.md#tout-le-monde-est-déconnecté-après-un-redémarrage)). `SESSION_SECRET`
   doit être fixé.

### Lecture des groupes

4. Seule la **feuille** du chemin compte, et son parent. Sous l'établissement, `admin` donne l'administrateur et tous
   les labos, `dashboard_viewer` tous les labos. Sous un labo, l'un ou l'autre donne ce labo seulement. Les niveaux
   intermédiaires (composante, département) ne sont pas lus.
5. Les labos se comparent sur le **sigle normalisé** (sans casse, accents ni ponctuation) : le nom du groupe doit être
   le sigle du labo dans l'annuaire.
6. Un compte sans aucun groupe Druid reçoit un **droit labo implicite** : ses labos sont ceux de sa propre fiche (même
   uid que l'identifiant Keycloak), hors labos « parking », appartenances historiques et terminées. Un échec de cette
   lecture ne bloque pas la connexion : le périmètre reste vide.

### Gardes

7. Toute la cible Docker est derrière la connexion, sauf `/auth/*`, les fichiers statiques et, sur une instance de
   production, la diffusion publique du tableau de bord (`/embed`, `/api/public/`). Une API sans session répond 401,
   une page redirige vers la connexion.
8. Une requête vers `/api/` doit venir de l'application elle-même (`Sec-Fetch-Site`, sinon `Origin`) : un lien piégé
   sur un autre site ne déclenche rien.
9. Les outils de l'établissement (synchronisations, alignements, LDAP) exigent le droit établissement ; l'Administration
   et la rubrique « À traiter », l'administrateur. L'API `/api/v1` applique en plus le périmètre de chaque commande
   (voir [Annuaire](annuaire.md#écriture-dune-fiche)).
10. Sur une instance **hors production** (`DRUID_ENV` autre que `production`, par exemple l'instance de test qui peut
    tenir une copie des données réelles), seuls les administrateurs entrent, et rien n'est diffusé publiquement.

### Jetons de service

11. Un client machine (ETL de druid-biblio…) s'authentifie par `Authorization: Bearer <jeton>`. Le serveur ne garde que
    l'empreinte SHA-256 du jeton (`DRUID_SERVICE_TOKENS`, entrées `<nom>:<empreinte>`) ; un nouveau jeton se crée avec
    `node scripts/lib/service_tokens.cjs new <nom>`, une révocation retire l'entrée et redémarre le serveur.
12. Un jeton lit tout l'annuaire, sur quatre routes en `GET` seulement (`/api/v1/people`, `/api/v1/structures`,
    `/api/v1/structures/identifiers`, `/api/v1/institutions`). Une requête avec un jeton invalide reçoit 401, sans
    repli sur la session.

### Cible Cloudflare

13. Cloudflare Access protège le site en amont ; l'identité est son en-tête d'e-mail. Il n'y a pas de droit labo :
    tout compte admis lit tout. Les administrateurs sont les `admins` de `instance.json` (ou `ADMIN_EMAILS`).
14. L'API refuse les écritures sur une instance en lecture seule, et sans identité Access (sauf
    `ALLOW_ANONYMOUS_WRITES=true`, en développement local).
15. Sur une instance hébergée par le plan de contrôle, l'en-tête Access n'est pas cru : il faut une session de membre,
    et le rôle du membre donne les droits — `owner` (administrateur), `admin` et `viewer` (établissement, `viewer` en
    lecture seule), `lab` (ses labos).

## Tâches planifiées liées

Aucune. Les scripts n'ont pas de session : ils écrivent sous un auteur `job:<nom>` ou `import:<nom>` (voir
[Base de données](../exploitation/base-de-donnees.md#le-journal-daudit)).

## Tests

`scripts/tests/server-guards.cjs` (gardes des routes de `server.cjs`), `scripts/tests/functions-guards.mjs` (gardes des
Functions), `scripts/tests/service-tokens.cjs`, `scripts/tests/test-instance-guard.cjs` (instance hors production).

## Pièges connus

- Le **nom du groupe d'un labo** doit être son sigle dans l'annuaire, à la normalisation près : un groupe mal nommé
  donne un périmètre qui ne correspond à aucun labo, sans erreur.
- Les droits sont lus **à la connexion** : un groupe ajouté dans Keycloak ne vaut qu'après une nouvelle connexion.
- Le droit labo implicite dépend de l'uid de la fiche : une personne dont la fiche n'a pas son identifiant Keycloak
  comme uid n'a aucun labo.
- `/api/me` renvoie les labos du jeton tels quels (`allowedSlugs`) ; le filtre des tableaux de bord les croise ensuite
  avec les structures qui en ont un.

## Décisions

- Druid interprète les groupes Keycloak de CRISalid, il ne gère pas de droits à part ([0015](../decisions/0015-droits-par-groupes-keycloak.md)).
- Tout compte de l'établissement a au moins un droit labo sur ses propres labos ([0015](../decisions/0015-droits-par-groupes-keycloak.md)).
- Les jetons de service ne lisent que l'annuaire.
