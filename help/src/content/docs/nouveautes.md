---
title: "Nouveautés"
description: "Les évolutions visibles de Druid, mois par mois."
sidebar:
  order: 1
---

Les évolutions de Druid que vous pouvez remarquer, mois par mois. Certaines fonctions
n'existent que sur les instances qui en disposent (voir
[Instances et fonctionnalités](/donnees/instances-fonctionnalites/)).

## Décembre 2026

### Personnes

- **Écran des tâches allégé** (**À traiter › Tâches** et **Tâches de mes laboratoires**) : une bascule
  **À faire / En attente / Closes**, les familles en pastilles et les autres filtres dans **Plus de filtres** ; une
  liste à trois colonnes (tâche, personne, ancienneté), les plus anciennes d'abord. Une tâche s'ouvre dans un
  panneau à côté de la liste, avec une seule action principale selon son type ; une fois la tâche close, la suivante
  s'ouvre. Raccourcis **J** / **K** et **Entrée**. **Prendre en charge** disparaît. Les conflits d'annuaire et de
  sources sont réunis dans un onglet **Conflits** ; le journal des fusions s'ouvre par un lien. Voir
  [Suivre les tâches « À traiter »](/guides/personnes/taches-a-traiter/#traiter-une-tâche).
- **Mon suivi**, en tête de la barre de navigation : les correspondants d'un laboratoire (gestion, identifiants)
  y trouvent ce qui attend leurs laboratoires, une carte par action (arrivées à rattacher, départs à confirmer,
  doctorants devenus docteurs, identifiants proposés…). Chaque carte ouvre l'écran filtré sur le labo. Druid
  propose la réponse quand il le peut (date de départ, type d'appartenance), et **Je ne sais pas** renvoie un cas
  à l'équipe centrale. Le bloc **Qualité de l'annuaire** se complète par groupe, puis en tableau. Les
  correspondants se désignent dans **Administration › Gestion des droits › Suivi des laboratoires**. Voir
  [Mon suivi](/guides/personnes/mon-suivi/).
- **Présence déduite des dates et de l'annuaire, appartenances confirmées** : la validation de fiche
  disparaît. La présence (Présent, Départ, Parti) se calcule à partir des fins d'appartenance et d'emploi et du
  compte LDAP, sans statut saisi qui l'emporte. Sur la fiche, **Confirmer l'appartenance** dit qu'une source sûre
  a vu la personne dans le labo (pastilles **Confirmée** et **À reconfirmer**) ; **Déclarer un départ** écrit la
  fin d'appartenance. **Importer une liste fiable** confirme en une fois les appartenances d'un labo et écrit les
  départs qu'elle annonce. Le filtre **Validation** devient **Confirmation**. Les départs validés sans aucune date
  ont donné une tâche **Départ annoncé sans date**. Voir [Statuts des personnes](/donnees/statuts-des-personnes/)
  et [Confirmer une appartenance ou déclarer un départ](/guides/personnes/fiabiliser-statut-rattachement/).
- **Case « Sans obligation de recherche »** dans la carte Emploi & contrat de la fiche : elle distingue le
  personnel d'appui du personnel de recherche et remplace l'ancien libellé RH. Une case que personne n'a vérifiée
  porte la mention **À vérifier**, avec un bouton **Confirmer**. Dans la liste : filtre **Obligation de
  recherche** (Plus de filtres) et action groupée pour cocher ou décocher les fiches sélectionnées. Les fichiers de
  personnes acceptent une colonne « Sans obligation de recherche ». Voir [Obligation de recherche](/donnees/obligation-de-recherche/).
- La case range les fiches dans l'onglet **Sans obligation de recherche** des pages d'alignement, s'ajoute aux
  exports de la liste, et l'export ABES écarte par défaut les fiches cochées.
- **Valeurs hors référentiel** : un onglet de **À traiter** recense les grades hors typologie et les libellés d'équipe
  qui ne nomment aucune équipe déclarée, avec un lien vers la liste filtrée ; dans les filtres Grade et Équipe, ces
  valeurs sont en italique. Voir [Les valeurs hors référentiel](/guides/personnes/taches-a-traiter/#les-valeurs-hors-référentiel).

### Tableau de bord

- **ETP recherche** : une fiche cochée « Sans obligation de recherche » compte pour 0 ; les ingénieurs et
  techniciens non cochés n'ont plus d'ETP estimé à 0, et la carte indique combien de personnels de recherche n'ont
  pas d'ETP recherche. Voir [Lire les effectifs](/guides/tableau-de-bord/chercheurs-effectifs/#méthode).

## Octobre 2026

### Tableau de bord

- **Vue Pilotage › Objectifs de développement durable** : les 17 ODD de l'ONU qu'OpenAlex
  attribue aux publications — chiffres clés, répartition par objectif aux couleurs officielles,
  évolution annuelle, ODD par labo ou équipe, accès ouvert et impact par objectif, case « hors
  ODD 3 ». Nouveau filtre ODD dans la liste des publications ; graphiques disponibles dans Mes
  rapports et en intégration. Voir
  [Lire les objectifs de développement durable](/guides/tableau-de-bord/odd/).
- **Sept familles d'analyses** au lieu d'une rangée de dix-sept onglets : **Vue d'ensemble**,
  **Publications**, **Impact**, **Collaborations**, **Effectifs**, **Pilotage** et **Veille**.
  Cliquez une famille, puis l'une de ses vues sur la seconde rangée. La Vue d'ensemble se
  termine par une grille **Explorer les analyses** qui présente chaque famille. Les liens
  partagés et les rapports existants continuent de fonctionner. Voir
  [Choisir une structure, une période, un périmètre](/guides/tableau-de-bord/structure-periode-perimetre/#4-parcourir-les-familles-danalyses).
- **Vue Effectifs › Annuaire** : les statistiques d'annuaire autrefois dans la vue « Graphiques »
  de Personnel (présence et employeur, parité, couverture des identifiants, employeurs,
  grades, types d'emploi), calculées à ce jour sur les fiches de la structure. Voir
  [Lire les effectifs](/guides/tableau-de-bord/chercheurs-effectifs/#effectifs-de-lannuaire).
- **Collaborations › Par pays** : le bilan des collaborations avec un pays partenaire —
  chiffres clés et rang, évolution, établissements du pays sur une carte et par province ou
  région, labos et chercheurs impliqués, « qui travaille avec qui », thématiques et
  spécialisation, impact, financeurs. Voir
  [Analyser les collaborations](/guides/tableau-de-bord/collaborations/#faire-le-bilan-avec-un-pays).
- **Pays des publications complétés** : les pays des institutions cosignataires sont désormais
  pris en compte ; les chiffres internationaux augmentent.
- **Vue Chercheurs enrichie** : filtre de la population (appartenance, catégorie,
  présence), effectif, ETP recherche, **taux de publication par ETP recherche et par tranche
  d'âge**, pyramide des âges, publications par membre, tableau exportable en CSV. Voir
  [Lire les effectifs et le taux de publication par ETP](/guides/tableau-de-bord/chercheurs-effectifs/).
- **Exporter un graphique en SVG, en PDF vectoriel ou ses données en CSV** : le bouton
  **Télécharger** de chaque graphique ouvre un menu (PNG, SVG, PDF, CSV), pour un article, une
  affiche ou un tableur. Voir [Exporter un graphique](/guides/tableau-de-bord/exporter/#exporter-un-graphique).

### Appels à projets

- **Mon projet** : décrivez un projet, l'assistant cherche les appels ouverts de tous les
  financeurs suivis qui lui correspondent et dit pourquoi, avec un lien vers chaque appel. Vue
  « Mon projet » de l'onglet et onglet du même nom dans l'assistant. Voir
  [Trouver des appels pour un projet](/guides/tableau-de-bord/appels-a-projets/#trouver-des-appels-pour-un-projet).
- **La vue « Appels européens » devient « Appels à projets »** (Pilotage) et couvre tous les
  financeurs : portail européen Funding & Tenders (Horizon Europe, ERC, MSCA, EIC, Missions…)
  relu chaque nuit, site de l'ANR (appel générique axe par axe, appels spécifiques, France 2030)
  chaque semaine. Filtres **financeur**, **programme** et sous-ensemble (cluster, mission,
  domaine…). Voir [Repérer les appels à projets](/guides/tableau-de-bord/appels-a-projets/).
- **Vue Candidats** (droit établissement) : pour les bourses ERC *Starting* et *Consolidator*, les
  chercheurs éligibles ou à vérifier d'après leur date de thèse, lue sur theses.fr ; export CSV.
  Voir [Repérer les candidats éligibles](/guides/tableau-de-bord/appels-a-projets/#repérer-les-candidats-éligibles).
- **Carte « Appels à projets » sur la fiche** : les appels où le chercheur ressort, avec les
  boutons d'avis, et (droit établissement) ceux auxquels sa date de thèse le rend éligible. Voir
  [Sur la fiche d'un chercheur](/guides/tableau-de-bord/appels-a-projets/#sur-la-fiche-dun-chercheur).
- **Appels saisis à la main** : Administration › Appels à projets accueille les appels qu'aucun
  collecteur ne lit (Région, fondations, labex, appels internes…), ajoutés depuis leur adresse,
  leur PDF, une page de l'intranet enregistrée ou leur texte collé ; le modèle de langue propose
  les champs, vous relisez et validez. Import d'un catalogue CSV ou Excel et de l'export RTF
  d'une recherche ResearchConnect. Voir
  [Gérer les appels à projets](/guides/administration/appels-a-projets/).

### Rapports

- **Nouveau modèle « Collaboration avec un pays »** : le bilan complet d'une collaboration avec un
  pays, sans chiffre écrit en dur dans les textes. Le modèle **Collaborations internationales**
  porte désormais sur tous les pays. Voir
  [Modèles de rapport](/guides/rapports/modeles/#collaboration-avec-un-pays).

### Personnes

- **ETP (quotité) et ETP recherche** sur la fiche, carte « Emploi & contrat ».
- **Fin d'« Interne / Externe »** : chaque fiche affiche désormais sa **présence** (Présent,
  Départ, Parti), son **employeur** et son **compte LDAP**, trois informations indépendantes.
  Nouveaux filtres **Présence**, **Employeur** (établissement, autres, non renseigné) et
  **Compte LDAP**, raccourci **Personnels internes**. Les anciens liens filtrés sur un statut
  restent valables. Voir [Statuts des personnes](/donnees/statuts-des-personnes/).
- **N° agent** (identifiant RH) affiché sur la fiche, repris de l'annuaire LDAP.
- **Employeur déduit du LDAP** à la création d'une fiche (« Remplir depuis le LDAP ») quand
  c'est sûr : personnel de l'établissement, comptes CNRS.
- Nouvelles **tâches** : passer une fiche `ext_…` sur son uid LDAP (repérée par le n° agent),
  compte LDAP hébergé en fermeture, employeur à renseigner.
- **Thèse sur la fiche**, sous la ligne HDR : thèse soutenue lue sur theses.fr par l'IdRef (année,
  établissement, discipline).
- Nouvelles **tâches doctorants** : fiche encore « doctorant » dont l'IdRef porte une thèse
  soutenue (statut à mettre à jour), ou une thèse de plus de six ans (IdRef d'un homonyme ?).

## Septembre 2026

### Aide

- **Ce centre d'aide** est en ligne : démarrage, guides pratiques, tutoriels et pages
  expliquant les données.
- **Version anglaise du centre d'aide** : sélecteur de langue en haut de chaque page.
- **Un bouton « ? » sur chaque page de Druid** ouvre l'aide de la page (ou de l'onglet)
  affichée ; un lien vers le centre d'aide est dans la barre du haut.
- **Assistant « Aide Druid »** : dans l'assistant (bouton en bas à droite), un onglet répond
  aux questions « comment faire… » à partir de ce centre d'aide et cite les pages utilisées.

### Personnes

- **Rubrique « À traiter »** (administrateurs) : les doublons à fusionner et les **tâches**
  à faire hors de Druid (IdRef, ORCID, HAL, OpenAlex, RH), avec des e-mails prêts à envoyer
  aux chercheurs et des tâches créées automatiquement. Voir
  [Suivre les tâches](/guides/personnes/taches-a-traiter/).
- **Dates imprécises** : les dates d'emploi et d'appartenance se saisissent à l'année, au
  mois ou au jour ; bouton **→ fin d'emploi**. Une fin d'emploi et une fin d'appartenance
  passées font passer la personne en **Parti**. Voir
  [Saisir des dates imprécises](/guides/personnes/dates-imprecises/).
- **Dates et type d'appartenance** (membre statutaire, associé, secondaire, invité) sur la
  fiche, transmis à CRISalid.
- **Statuts plus justes** : une personne employée par un autre organisme est **Externe**
  même avec un compte de l'établissement ; les émérites ont un grade propre ; un retraité
  sans éméritat est **Parti**. Voir [Statuts des personnes](/donnees/statuts-des-personnes/).
- **Doublons** : assistant de fusion champ par champ, journal des fusions restaurable,
  qualification des personnes rattachées à plusieurs laboratoires.
- **Fiche chercheur** : photo et numéro IdHAL modifiables.

### Identifiants

- **Une seule page « Alignement des identifiants chercheurs »** pour IdRef, ORCID, HAL,
  OpenAlex et Scopus : une ligne par personne, une colonne par identifiant, seules les fiches
  qui demandent une action. Voir [Aligner les identifiants](/guides/identifiants/aligner-les-identifiants/).
- **Nouvelles sources** : ORCID, HAL, profils auteurs OpenAlex (plusieurs par personne) et
  Scopus Author ID.
- **Identité mêlée** : signaler un profil qui mélange plusieurs personnes, pour le faire
  corriger à la source ; Druid signale aussi les cas suspects.
- **Notices IdRef remplacées** par l'ABES : mise à jour du numéro en un clic.
- **Onglet « Sans obligation de recherche »** pour les personnels concernés.
- **Alignement LDAP** en deux onglets : rechercher les manquants, vérifier les existants.

### Structures

- Le **laboratoire de rattachement** d'une équipe se déduit de ses appartenances.
- Création de structures et onglet **Cycle de vie et filiation**.

### Tableau de bord

- **Collaborations avec une alliance d'universités** (EUniWell) : bilan par université,
  chercheurs impliqués, analyse thématique. Voir
  [Analyser les collaborations](/guides/tableau-de-bord/collaborations/).
- **Profil disciplinaire des équipes** par thématique, en carte de chaleur.
- **Collaborations avec les autres laboratoires de l'établissement** : elles tiennent compte
  des appartenances des co-auteurs dans le graphe CRISalid, en plus de leurs signatures. Voir
  [Publications et attribution](/donnees/publications-attribution/#collaborations).
- **Console ETL** intégrée à Druid (administrateurs techniques), avec le contrôle des
  affiliations OpenAlex.

### Rapports

- **Mes rapports** : des rapports bibliométriques enregistrés, modifiables et partageables,
  composés de graphiques, chiffres clés, textes et listes de publications, exportés en PDF.
  Voir [Créer un rapport](/guides/rapports/creer-un-rapport/).
- **Modèles en deux clics** : bilan de structure, collaborations internationales,
  collaboration avec une université ou un groupe, analyse des financements, revues et
  politique de publication. Voir [Modèles de rapport](/guides/rapports/modeles/).
- **Ajouter à un rapport** depuis la barre d'outils de chaque graphique du tableau de bord.
- **Partage** avec des collègues ou avec toute l'instance, historique et archivage des PDF.
  Voir [Partager un rapport](/guides/rapports/partager-un-rapport/).
- **Textes rédigés par IA**, relus avant impression : synthèse et analyse par grand thème.
  Voir [Rédiger les textes par IA](/guides/rapports/textes-ia/).

### Interface

- **Druid en anglais** : bascule FR / EN dans la barre du haut.
- **Rubrique Administration** : console ETL, gestion des droits, sources médias.
- **Droits** : un compte sans droit particulier voit automatiquement son propre laboratoire.
- **Nouveau logo** et en-tête de page qui se compacte au défilement.
