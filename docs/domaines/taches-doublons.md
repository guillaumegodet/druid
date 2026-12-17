---
title: Tâches et doublons
description: La rubrique « À traiter » — tâches et règles de détection, doublons et qualification, fusion, suppression et restauration d'une fiche, conflits de sources et d'imports.
---

La rubrique **À traiter** rassemble ce qu'une personne doit décider ou faire, que Druid ne peut pas trancher seul. Elle
a trois onglets et un lien :

- **Tâches** : ce qui se règle hors de Druid (corriger IdRef, écrire à un chercheur, vérifier un départ…), ouvertes à la
  main ou par les règles de détection ;
- **Conflits** : à la suite, les écarts qu'un import de liste a laissés à arbitrer (**Conflits annuaire**), puis les
  corrections manuelles qu'une source contredit depuis (**Conflits de sources**) ;
- **Valeurs hors référentiel** : les grades et les libellés d'équipe hors des référentiels ;
- le lien **Journal des fusions** : les fusions et les suppressions, d'où l'on restaure.

Les anciennes adresses `?tab=sources` et `?tab=doublons` ouvrent les conflits et les tâches (`todoTabOf`,
`lib/navTabs.ts`).

Les doublons n'ont plus d'onglet : un groupe à qualifier ou deux fiches à fusionner deviennent des tâches. Toute la
rubrique est réservée aux administrateurs.

## Fichiers et points d'entrée

| Fichier | Rôle |
|---|---|
| `scripts/sync_tasks.cjs` | règles de détection : crée, vérifie, ferme les tâches |
| `scripts/lib/tasks_schema.cjs`, `lib/tasks.ts` | types de tâche, statuts, transitions (les deux fichiers portent les mêmes identifiants) |
| `scripts/lib/follow_up.mjs`, `lib/followUpFamilies.ts`, `lib/followUp.ts` | « Mon suivi » : famille et public de chaque type de tâche (gestion du laboratoire, identifiants, équipe centrale), familles d'alignement, cartes, textes « pourquoi » et « que faire » (seul `followUp.ts` porte des textes Lingui : le serveur lit les deux autres) |
| `lib/followUpSummary.ts`, `server.cjs` (`/api/follow-up/summary`) | synthèse de « Mon suivi » : actions par laboratoire et par famille, confirmation des appartenances, cas réglés sur 30 jours |
| `lib/followUpQuality.ts`, `lib/directory/pg/followUpQuality.ts` (`/api/v1/follow-up/*`) | indicateurs de qualité de « Mon suivi » : valeurs renseignées par laboratoire et seuils, propositions par groupe, confirmation en lot, réponses « inconnu » |
| `components/followUp/FollowUpPage.tsx`, `lib/followUpView.ts`, `hooks/useFollowUp.ts` | page « Mon suivi » : cartes, puces de laboratoire, jauges, tableau par laboratoire, pastille de la barre de navigation |
| `functions/_lib/followUp.js`, `functions/api/follow-up/summary.js`, `functions/api/tasks/[[path]].js` | « Mon suivi » sur la démo publique (Cloudflare) : le portefeuille du visiteur anonyme, sa synthèse et les tâches de ses laboratoires, en lecture seule |
| `lib/seed/demoFollowUp.ts`, `lib/seed/loadDemoFollowUp.ts` | données fictives de « Mon suivi » de la démo : portefeuille, tâches, lacunes de l'annuaire, confirmations |
| `components/researchers/TaskFollowUpActions.tsx`, `components/followUp/ArrivalFields.tsx`, `components/followUp/ArrivalAttachModal.tsx`, `components/followUp/QualityCampaign.tsx`, `lib/followUpActions.ts` | « Mon suivi » : la valeur qui conclut chaque tâche, formulaire d'arrivée, « Rattacher » une arrivée LDAP, « Compléter » un indicateur |
| `scripts/lib/work_services.cjs` | ce que font les routes « À traiter » de `server.cjs` |
| `lib/work/pg/workPorts.ts` | tâches, arbitrages et journaux sur PostgreSQL |
| `lib/directory/duplicates.ts` | groupes de lignes qui partagent un uid |
| `lib/mergeProposal.ts`, `lib/mergeLog.ts` | proposition de fusion, ligne du journal |
| `lib/directory/pg/commands.ts` | qualification, changement d'uid, fusion, restauration, suppression |
| `lib/directory/pg/fieldConflicts.ts` | conflits de sources, annulation d'un import |
| `scripts/lib/import_conflicts.cjs` | arbitrage des conflits d'un import |
| `components/researchers/TodoPage.tsx`, `lib/navTabs.ts` | la rubrique, ses onglets et leurs adresses |
| `components/researchers/TasksPage.tsx`, `lib/taskFilters.ts` | l'écran des tâches (vue centrale et vue légère des correspondants) : filtres, liste, panneau |
| `components/researchers/TaskPanel.tsx`, `components/researchers/TaskEmailPanel.tsx`, `lib/taskPanel.ts`, `hooks/useTaskShortcuts.ts` | le panneau de la tâche ouverte : action principale par type, liens de statut, passage à la suivante, raccourcis |

## Données lues et écrites

`task`, `task_event` (fil de chaque tâche, en ajout seul), `merge_log`, `import_batch`, `import_row`,
`person_field_value`, `membership_unknown` (réponses « inconnu » de « Mon suivi ») et, pour les décisions, `person`,
`membership`, `person_identifier`, `alignment_candidate`.
Les règles de détection lisent aussi les caches des alignements, le cache LDAP et, pour « Mon suivi », la date de
création et les réponses « inconnu » de chaque appartenance (table `Appartenances_suivi` de la vue des jobs, en lecture
seule).

## Règles

### Les tâches

1. Une tâche a un **statut** parmi `a_faire`, `en_cours`, `en_attente`, `fait`, `abandonnee`, `resolue_auto`. Les
   transitions sont vérifiées par le serveur ; une tâche fermée peut toujours être rouverte. `resolue_auto` est réservé
   aux règles de détection.
2. L'**auteur** d'une création, d'un changement ou d'un commentaire est l'utilisateur de la session, jamais une valeur
   de la requête. Chaque changement laisse une ligne dans le fil (`task_event`).
3. Une tâche nomme sa fiche par son appartenance ; si l'appartenance disparaît (fusion), elle la retrouve par la
   personne. Une fiche supprimée laisse ses tâches sans personne.
4. Marquer un export ABES comme envoyé ferme les tâches `lot_abes` des fiches exportées.
   Un **correspondant** de « Mon suivi » voit, commente et fait avancer les tâches des familles de ses rôles, dans les
   laboratoires de son portefeuille ; un droit établissement, celles de tous les laboratoires ; les familles de
   l'équipe centrale restent aux super admins, qui seuls créent, modifient, assignent et lancent la détection. Une
   tâche hors de ce périmètre répond « introuvable » (`taskAccessOf`, `scripts/lib/follow_up.mjs`).
   Une tâche de « Mon suivi » se ferme par la **valeur qui la conclut** (`components/researchers/TaskFollowUpActions.tsx`,
   `lib/followUpActions.ts`) :
   - un départ (départs à confirmer, départs sans date) demande sa **date** (AAAA, AAAA-MM ou AAAA-MM-JJ), proposée
     par le parcours comme dans « Reporter les départs en lot ». Elle s'écrit en fin des appartenances ouvertes du
     laboratoire de la tâche (`POST /api/v1/people/confirmations`), puis la tâche passe à « fait ». « Toujours dans
     le labo » l'abandonne avec ce motif, et la détection ne la recrée pas ;
   - un doctorant devenu docteur quitte le laboratoire (date proposée : la soutenance, lue dans la description de la
     tâche) ou y reste : son statut se change alors sur la fiche, et la tâche se ferme seule à la détection suivante ;
   - une fiche close encore active (« Toujours dans le laboratoire ? ») est confirmée partie, ou se corrige sur la
     fiche ;
   - un nouvel arrivant incomplet demande les valeurs qui manquent à son appartenance : type, date d'arrivée (le
     mois depuis 2020), équipe si le laboratoire en a (`components/followUp/ArrivalFields.tsx`). Chacune se remplit
     d'après la fiche ou la proposition de Druid, ou se répond « Inconnu ». L'enregistrement
     (`POST /api/v1/follow-up/membership`) écrit les valeurs et les réponses « inconnu », puis la tâche passe à
     « fait ».

   Un correspondant n'a pas, sur ces tâches, les boutons « Marquer comme fait » et « Abandonner ». Sur toutes ses
   tâches, **« Je ne sais pas »** les renvoie à l'équipe centrale, avec une note
   facultative (`POST /api/tasks/:id/handover`). La tâche garde son statut ; `renvoye_le` et `renvoye_par` (colonne
   `extra`) la retirent de la liste et des compteurs des correspondants et d'un droit établissement. Les super admins
   la voient marquée « renvoyée par le labo » et peuvent la **rendre au labo** (`{ back: true }`).

### L'écran des tâches

Le même écran sert l'équipe centrale et, allégé, les correspondants (« Tâches de mes laboratoires » : ni menu
« Outils », ni « Nouvelle tâche », ni « Plus de filtres »).

- **Filtres** (`lib/taskFilters.ts`) : bascule « À faire / En attente / Closes » (la vue « à faire » compte aussi les
  tâches `en_cours`), labo et famille (gardés dans l'adresse : `taskLab`, `taskFamily`), recherche ; base, canal,
  type, « Les miennes » et les vues « Ouvertes » / « Tous statuts » sous « Plus de filtres ». Les tâches ouvertes se
  classent de la plus ancienne à la plus récente.
- **Panneau** (`TaskPanel.tsx`) : la tâche ouverte, désignée dans l'adresse (`task=<id>`). Une seule **action
  principale** selon le type (`primaryActionOf`, `lib/taskPanel.ts`) : la valeur qui conclut la tâche
  (`TaskFollowUpActions`), la qualification, l'assistant de fusion, le passage à l'uid LDAP, l'e-mail au chercheur, ou
  « Marquer fait ». Les autres transitions sont des liens (`secondaryStatusesOf`) : `en_cours` n'est jamais proposé,
  le serveur l'accepte toujours. Quand l'action fait sortir la tâche de la liste, la suivante s'ouvre
  (`taskAfterClose`). Une action qui écrit la fiche (départ, nouveau docteur, arrivée, départs en série) relit aussi
  la liste : une tâche fermée ou résolue par le serveur au passage en sort aussitôt.
- **Raccourcis** (`hooks/useTaskShortcuts.ts`) : J / K, tâche suivante / précédente ; Entrée presse l'élément marqué
  `data-task-primary` (`PRIMARY_ACTION`). Sans effet dans un champ ou sous une fenêtre modale.

### Les règles de détection

5. `sync_tasks.cjs` tourne chaque nuit et à la demande. Il ne fait aucun appel extérieur : il lit l'annuaire et les
   caches déjà produits par les alignements et le LDAP. Chaque situation a une **clé** (`<type>:<clé de la
   personne>`, ou les clés d'un groupe). La clé d'une personne est son uid, sinon l'UUID de la personne
   (`scripts/lib/person_key.mjs`) ; elle ne dépend pas du numéro de ligne :
   - une situation nouvelle crée une tâche, jamais deux pour la même clé ;
   - une situation toujours présente met à jour la date de vérification et la description ;
   - une situation disparue ferme la tâche en `resolue_auto`, sans intervention ;
   - une situation revenue après une fermeture automatique rouvre la tâche ;
   - une tâche fermée à la main (`fait`, `abandonnee`) n'est **jamais recréée**.
6. Les règles, par famille :
   - **identifiants en double** : deux profils ORCID, IdHAL ou Scopus pour un même nom, ou un identifiant de la fiche
     différent de celui de la notice IdRef (`orcid_deux_ids`, `hal_deux_idhal`, `scopus_deux_ids`) ;
   - **identifiants partagés** entre fiches d'uid différents (`annuaire_ids_partages`), typés par les noms : même
     personne à fusionner, cas à vérifier (nom d'usage, homonymes), ou deux personnes dont l'une porte un identifiant
     erroné. SoVisu+ refuse le second porteur d'un identifiant ;
   - **compte LDAP** : `rh_depart`, `uid_ldap_disponible`, `hebergement_fin` (voir [LDAP](ldap.md#tâches-planifiées-liées)) ;
   - **parcours** : départ probable d'une fiche sans date de fin, statut incohérent avec les publications, identifiant
     dont les publications ne citent jamais l'établissement (`parcours_*`, d'après le job du parcours des chercheurs) ;
   - **thèse** : doctorant dont la thèse est soutenue (`doctorant_these`) ;
   - **qualification** : personne à plusieurs lignes non qualifiées (`appartenance_a_qualifier`) ;
   - **« Mon suivi »** : nouvel arrivant dont l'appartenance est incomplète (`arrivee_a_completer`, une tâche par appartenance commencée
     depuis moins d'un an, ou créée depuis moins d'un an hors chargement initial de l'annuaire, à laquelle il manque
     le type, la date d'arrivée au mois près ou l'équipe, hors réponses « inconnu ») ; départ sans date
     (`depart_a_dater`, personne comptée partie ou sur le départ par le compte LDAP ou la retraite, sans aucune date
     de fin d'emploi ni d'appartenance). La première se ferme une fois l'appartenance complétée ou un an après
     l'arrivée (les indicateurs de qualité prennent le relais), la seconde une fois une date saisie ;
   - **ABES** : ORCID ou IdHAL de la fiche absent de la notice IdRef (`abes_orcid`, `abes_idhal`), hors du passage
     par défaut, l'export ABES les traitant par lot.

   La liste à jour, avec le détail de chaque règle, est l'en-tête de `scripts/sync_tasks.cjs`.

### Doublons et qualification

7. Un **groupe** est un ensemble de lignes de l'annuaire qui partagent un uid. Il est classé : même labo (doublon
   probable, à fusionner), labo « parking » (à absorber dans la ligne du labo), labos différents (multi-appartenance
   à qualifier).
8. Un groupe est **qualifié** quand il a exactement une ligne `PRINCIPAL` et un rôle `SECONDAIRE` ou `HISTORIQUE` sur
   chacune des autres, ou une décision « à revoir ». Seul un groupe qualifié devient une fiche unique
   (voir [Annuaire](annuaire.md#lecture)).
9. **Qualifier** se fait en trois modes, avec une trace `<MODE> <date> <auteur>` sur chaque ligne :
   - **concomitant** : la ligne choisie devient `PRINCIPAL`, les autres `SECONDAIRE` ;
   - **successif** : les autres deviennent `HISTORIQUE`, et reçoivent la date de fin donnée si aucune n'est connue ;
   - **à revoir** : aucun rôle, la décision seule.

   Retirer la qualification remet le groupe à traiter. Les lignes hors du périmètre de l'auteur sont laissées de côté.
10. **Changer l'uid** d'une fiche (tâche `uid_ldap_disponible`) refuse un uid `ext_` et un uid déjà porté par une
    autre personne : c'est alors une fusion. L'ancien uid est gardé dans une note datée de la fiche et dans
    `person.extra.former_uid`, qui ouvre encore la fiche (adresse, actions de SoVisu+). La clé de la personne change :
    si CRISalid connaît l'ancienne, une tâche « Renommer dans CRISalid » est ouverte (règle 12).

### Fusion

11. L'assistant de fusion **présélectionne** les valeurs (`lib/mergeProposal.ts`), dans cet ordre :
    1. une valeur remplie l'emporte sur une valeur vide ;
    2. les champs de trace (sources, commentaires, groupes) sont réunis ;
    3. le nom et le prénom sont ceux de la ligne LDAP (état civil), l'autre graphie va dans la note ;
    4. pour un autre conflit : la ligne dont l'appartenance est confirmée, puis celle dont le compte LDAP est actif quand
       l'autre ferme, puis la confirmation la plus récente, puis la mise à jour LDAP la plus récente, puis la ligne
       gardée. La ligne gardée par défaut est celle de la confirmation la plus récente, comme la ligne principale
       proposée à la qualification d'un doublon.
12. **Fusionner** (`mergeRows`) écrit d'abord le journal (`merge_log` : la ligne absorbée entière et l'état d'avant de
    la ligne gardée), puis supprime l'appartenance absorbée, et sa personne si elle n'a plus d'autre appartenance — ses
    valeurs par source, corrections comprises, passent alors à la personne gardée. Le correctif s'écrit en dernier :
    la ligne gardée prend souvent l'uid ou un identifiant de l'autre, que deux personnes ne peuvent pas porter à la fois.
    L'uid d'une personne absorbée va dans `person.extra.former_uid` de la personne gardée.

    **Renommer dans CRISalid** (`crisalid_renommer`, `lib/directory/pg/crisalidRename.ts`) : quand un changement d'uid
    ou une fusion change la clé d'une personne (uid, sinon UUID), ou fait disparaître la personne absorbée, CRISalid
    garde la personne de l'ancienne clé avec ses identifiants, et l'IKG refuse la nouvelle (« Conflicting
    identifiers »). Druid ouvre une tâche par paire (clé `crisalid_renommer:<ancienne>><nouvelle>`, paire dans
    `extra.crisalid_from` / `crisalid_to`) si CRISalid connaît l'ancienne clé : toujours pour un uid, pour un UUID
    seulement si l'état connu du graphe le nomme. Le renommage se fait dans CRISalid, avant l'export suivant.
13. **Restaurer** une fusion recrée l'appartenance absorbée (chez la personne de son uid si elle existe, sinon chez une
    nouvelle personne) et remet les valeurs d'avant sur la ligne gardée. Une personne existante garde ses propres
    champs ; une personne recréée reçoit la date de naissance et le grade de l'instantané comme valeurs `legacy`, pas
    comme corrections. Une fusion ne se restaure qu'une fois (409 ensuite).

### Suppression

14. **Supprimer une fiche** demande le droit établissement ; un droit labo retire seulement l'appartenance de son labo
    depuis la fiche. Chaque appartenance est d'abord inscrite au journal des fusions, sans ligne gardée, puis la
    personne est supprimée avec, en cascade, ses appartenances, identifiants, liens et valeurs par source.
15. **Restaurer** une suppression depuis le journal des fusions recrée la fiche depuis ses champs ; ses appartenances
    suivantes reviennent sur la même personne. Les valeurs par source, les candidats d'alignement et les tâches ne
    reviennent pas.

### Conflits

16. **Conflits de sources** : une correction manuelle d'un champ fusionné qu'une source contredit depuis. Trois
    issues : garder la correction (le désaccord est noté comme connu), revenir aux sources (la correction est retirée),
    ou saisir une autre valeur. Pour un identifiant écarté qu'une source ramène : garder le rejet ou accepter la valeur.
17. **Conflits annuaire** : un écart entre une liste importée et l'annuaire (`import_row`), arbitré ligne à ligne —
    valeur de l'import, valeur actuelle ou autre valeur, 500 décisions au plus par envoi. La fiche et la ligne
    d'arbitrage s'écrivent dans la même transaction.
18. **Annuler un import** retire les valeurs qu'il apporte encore aux champs fusionnés et recalcule les fiches ; un
    import ne s'annule qu'une fois.

### La synthèse de « Mon suivi »

19. La synthèse porte sur les laboratoires du **portefeuille** de la session, avec ses rôles
    (voir [Authentification et droits](auth-droits.md#portefeuille-de-suivi)) ; un droit établissement reçoit tous
    les laboratoires qui ont des effectifs, avec les deux rôles ; une session sans portefeuille, aucun. Seules les
    familles des rôles tenus sont comptées.
20. **Tâches** : ouvertes, par famille, selon le laboratoire de la tâche ; les familles de l'équipe centrale n'y
    figurent jamais. **Cas d'alignement** (`proposed`, `review`) : comptés en personnes, les deux modes réunis, sur
    les appartenances en cours ; les homonymes sans indice et les personnes sans obligation de recherche n'y entrent
    pas. **Arrivées** : comptes LDAP créés depuis douze mois, sans fiche, hors catégories non scientifiques
    (vacataires, stagiaires, prestataires, apprentis), dans chacun des laboratoires de leurs affectations.
21. **Appartenances** (rôle `management`) : en cours, non confirmées, à reconfirmer (plus de 18 mois) et, parmi les
    non confirmées, celles qui ont commencé depuis moins d'un an. C'est une jauge, pas une liste de tâches.
22. **Réglés sur 30 jours** : tâches faites à la main, tâches fermées par les règles, candidats d'alignement tranchés,
    appartenances confirmées.
23. Le décompte d'alignement (1,5 à 4 s) est gardé tant qu'aucun cache d'alignement ne change ; une écriture dans
    l'annuaire le fait recalculer, au plus une fois toutes les cinq minutes. Les arrivées LDAP sont gardées six
    heures. Un seul calcul tourne à la fois ; si l'alignement ou le LDAP échouent, la synthèse répond sans eux
    (`alignmentAt` ou `arrivalsAt` à `null`).

    **La page « Mon suivi »** (`components/followUp/FollowUpPage.tsx`, `lib/followUpView.ts`) est visible d'un
    correspondant et d'un droit établissement. Elle montre :
    - une carte par famille, regroupées en deux blocs (« Qui est dans le laboratoire », « Les identifiants des
      chercheurs ») selon les rôles tenus ;
    - des puces de laboratoire pour un correspondant, une liste pour un droit établissement ;
    - la jauge de confirmation des appartenances ;
    - pour un seul laboratoire, les indicateurs de qualité ;
    - un tableau par laboratoire dès qu'il y en a plusieurs.

    La **pastille** de la barre de navigation compte les actions des laboratoires d'un correspondant. Elle ne compte
    ni les jauges ni les indicateurs, et n'apparaît pas pour un droit établissement. Une carte à zéro affiche « Rien à
    faire ».

    Le bouton **« Commencer »** ouvre l'écran existant de la famille, déjà filtré sur le laboratoire choisi, sous un
    bandeau « ← Mon suivi · LABO · n restants » :
    - une famille de tâches ouvre la liste des tâches, filtrée par les clés d'URL `taskLab` et `taskFamily`. Un super
      admin la trouve dans « À traiter ». Un correspondant a une **liste allégée** : ni base, ni canal, ni
      assignation, ni détection, ni création ; chaque tâche dit « Pourquoi » et « Que faire » ;
    - « Arrivées à rattacher » ouvre l'onglet « Arrivées et départs » de l'alignement LDAP. Un correspondant de la
      gestion n'y voit que cet onglet, et seulement les comptes de ses laboratoires ;
    - « Identifiants proposés » et « Cas à examiner » ouvrent la page d'alignement des identifiants, filtrée par les
      clés d'URL `alignLab` et `alignKind` ; la page garde aussi son groupe et sa source dans `alignGroup` et
      `alignSource`. Un correspondant des identifiants n'y voit que les fiches de ses laboratoires, avec un lancement
      restreint (voir [Alignements](alignements.md), règle 3).

    Le bandeau disparaît dès qu'on passe par la barre de navigation, qui retire aussi ces clés d'URL (sauf `taskLab`,
    que la liste des tâches pose d'elle-même). Le laboratoire choisi sur « Mon suivi » est gardé dans la clé
    `followLab` : « ← Mon suivi » ramène la page filtrée sur le laboratoire de la carte.

    **Sur la démo publique** (instance en lecture seule, fonctionnalité `followUp` de son `instance.json`), le visiteur
    anonyme a le portefeuille du compte nommé comme l'instance (`demo`) : il lit tout l'annuaire, mais « Mon suivi » lui
    montre ses laboratoires comme à un correspondant (`access.followUpPortfolio`), avec la pastille, les puces et
    « Tâches de mes labos ». Les Functions servent la synthèse (sans LDAP, donc sans carte « Arrivées à rattacher »)
    et la lecture des tâches de ses laboratoires ; toute écriture est refusée, mais « Compléter » et « Confirmer ma
    liste » s'ouvrent pour être montrés. Les données sont fictives et rejouées à chaque déploiement
    (`lib/seed/demoFollowUp.ts`).

### Les indicateurs de qualité de « Mon suivi »

24. Sur les **appartenances en cours** d'un laboratoire (fiche non partie, ligne non historique, fin non passée) :
    type d'appartenance, date d'arrivée et équipe, comptés par appartenance ; employeur, compté par personne ; ORCID,
    IdHAL et IdRef, comptés parmi les personnes **avec obligation de recherche**. L'équipe n'est demandée que dans un
    laboratoire où au moins une appartenance en porte une.
25. **Seuils** (`QUALITY_THRESHOLDS`) : 95 % pour le type, la date d'arrivée, l'équipe et l'employeur ; les
    identifiants sont une couverture, sans seuil. La date d'arrivée doit porter au moins le mois depuis 2020 ; avant,
    l'année suffit.
26. **« Inconnu »** (`membership_unknown`) : le laboratoire dit qu'il ne connaît pas le type, la date d'arrivée ou
    l'équipe d'une appartenance. La valeur reste vide, l'indicateur ne la demande plus (le seuil se calcule sur les
    appartenances restantes) ; l'auteur et la date sont gardés, et la réponse passe au journal d'audit. Elle
    disparaît avec l'appartenance, quand la valeur est saisie ou quand une proposition est confirmée.
27. **Propositions par groupe** : le type d'appartenance d'après le type d'emploi (titulaire et CNRS-Inserm, puis
    doctorant : statutaire ; personnel d'une structure partenaire, vacataire, enseignant hébergé : associé ; jamais
    pour un émérite, ni pour les autres types d'emploi) ; la date d'arrivée d'après le début d'emploi, s'il est assez
    précis, passé, et de la même année que la date déjà connue. Aucune date n'est proposée d'après le compte LDAP :
    le cache LDAP ne garde pas sa date de création.
28. **Confirmation en lot** : le correspondant confirme un groupe sur les appartenances qu'il a choisies. Druid
    recalcule chaque proposition au moment d'écrire et saute celles qui ont changé (valeur écrite entre-temps, autre
    groupe) ; l'écriture est celle de l'utilisateur, au journal d'audit. Lecture et écriture demandent le droit du
    laboratoire (ou le droit établissement) : le portefeuille seul n'ouvre pas ces écritures.

### Rattacher une arrivée LDAP

29. Dans les arrivées LDAP d'un laboratoire, **« Rattacher »** (`components/followUp/ArrivalAttachModal.tsx`) crée la
    fiche d'un compte sans fiche, remplie depuis le LDAP comme « Créer ». Le correspondant choisit le laboratoire parmi
    ceux des affectations du compte dans son périmètre, et donne la date d'arrivée (proposée : la création du compte,
    sauf pour un compte pré-créé),
    le type d'appartenance (proposé d'après la catégorie LDAP, même règle que les propositions) et l'équipe, chacun
    pouvant être « Inconnu ». L'appartenance est **confirmée** du même geste (source « Arrivée rattachée par le
    labo »). Le droit établissement garde aussi « Créer », le formulaire complet.
30. **Compléter une appartenance** (`POST /api/v1/follow-up/membership`, `completeMembership`) : type, date d'arrivée
    et équipe donnés, et champs répondus « inconnu », sur une appartenance du périmètre (refus sinon). L'équipe doit
    être une équipe du laboratoire de l'appartenance ; un champ ne peut être à la fois donné et « inconnu ». Une
    valeur donnée efface la réponse « inconnu » de son champ. L'écriture passe au journal d'audit.

### Compléter un indicateur

31. Dans le bloc qualité d'un laboratoire, **« Compléter »** (gestion du laboratoire, instance en écriture) ouvre, pour
    le type d'appartenance, la date d'arrivée ou l'équipe (`components/followUp/QualityCampaign.tsx`) :
    - les **propositions de Druid par groupe** (règle 27), une ligne par groupe avec « Confirmer les N ». Ouvrir un
      groupe montre ses personnes, à décocher pour les exceptions ; la confirmation suit la règle 28 ;
    - la **saisie en tableau** de ce qui reste : les appartenances en cours sans la valeur ni réponse « inconnu »
      (`GET /api/v1/follow-up/missing?lab=&field=`, `missingMemberships`), les arrivées les plus récentes d'abord, une
      date inconnue en dernier. Chaque ligne montre ce qui est connu (type d'emploi, arrivée, équipe), la valeur
      proposée s'il y en a une (un clic la reprend), un champ et une case « Inconnu ».
32. La saisie s'enregistre **par page de 8** : une ligne laissée vide est ignorée, une valeur invalide (date trop vague
    pour une arrivée depuis 2020, équipe d'un autre laboratoire) bloque l'enregistrement de la page. Chaque ligne
    passe par `completeMembership` (règle 30). La liste et les jauges se rechargent après chaque écriture.

### Confirmer la liste du labo

33. Sous la jauge « Appartenances confirmées », **« Confirmer ma liste »** (gestion d'un seul laboratoire choisi,
    instance en écriture) ouvre `components/followUp/ConfirmListModal.tsx` : les appartenances en cours du labo jamais
    confirmées ou confirmées depuis plus de 18 mois, mêmes critères que la jauge (`GET /api/v1/follow-up/unconfirmed?lab=`,
    `unconfirmedMemberships`, 403 hors périmètre). Deux onglets, « Jamais confirmées » (arrivées les plus récentes
    d'abord) et « À reconfirmer » (date de la dernière confirmation affichée), 25 lignes par page.
34. Les lignes cochées se confirment en une écriture (`POST /api/v1/people/confirmations`, `confirmMemberships`) avec
    la date du jour et la source « Confirmée par le labo (Druid) » ; l'auteur est le compte connecté.
    « Déclarer un départ » écrit la fin d'appartenance (`endDate`, obligatoire, date imprécise admise) par le même
    port. La présence n'est jamais saisie : elle reste déduite des sources et des dates. Chaque écriture recompte
    la page.

## Tâches planifiées liées

`sync_tasks.cjs --apply` chaque nuit, après les alignements dont il lit les caches. Relancé, il ne crée aucun doublon
(voir [Tâches planifiées](../exploitation/taches-planifiees.md#le-calendrier)).

## Tests

`syncTasksRules.test.ts`, `tasks.test.ts`, `taskEmailTemplates.test.ts`, `mergeProposal.test.ts`,
`pgWork.integration.test.ts` (tâches et arbitrages sur PostgreSQL), `followUp.test.ts`, `followUpSummary.test.ts`,
`followUpSummary.integration.test.ts` (synthèse de « Mon suivi »), `followUpQuality.test.ts`,
`followUpQuality.integration.test.ts` (indicateurs, propositions, « inconnu », appartenance complétée),
`followUpActions.test.ts` (valeur de chaque tâche, formulaire d'arrivée, saisie en tableau), `taskFilters.test.ts`
(filtres et liste), `taskPanel.test.ts` (action principale, liens de statut, tâche suivante), `navTabs.test.ts`
(adresses des onglets), `demoFollowUp.test.ts`, `demoFollowUp.integration.test.ts`, `functionsFollowUp.test.ts`
(« Mon suivi » de la démo publique), `pgCommands.integration.test.ts` (qualification,
fusion, restauration, suppression), `pgImportUndo.integration.test.ts`.

## Pièges connus

- Les tâches et les arbitrages sont présentés aux modules partagés sous la forme des anciennes tables Grist
  (`Taches`, `Arbitrage_*`, colonnes françaises) : `workPorts.ts` fait la traduction.
- `sync_tasks.cjs` lit l'établissement « maison » dans `scripts/lib/home_employer.mjs`, comme `lib/homeEmployer.ts` :
  une seule définition pour les deux.
- Une ligne de groupe hors du périmètre de l'auteur est ignorée sans erreur : un droit labo peut qualifier un groupe
  sans voir toutes ses lignes.

## Décisions

- Une tâche fermée à la main n'est jamais recréée par une règle.
- Les doublons se traitent comme des tâches, plus dans un onglet à part.
- L'écran ne propose plus « Prendre en charge » : le statut `en_cours` reste valide côté serveur, mais il n'était
  presque jamais utilisé (1 tâche sur 1 354 ouvertes en décembre 2026). Une tâche, une action principale ; la suivante
  s'ouvre après la clôture.
- Le journal d'une fusion ou d'une suppression existe avant toute écriture destructive.
