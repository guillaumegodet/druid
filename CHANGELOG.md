# Journal des modifications

Toutes les évolutions notables de Druid sont consignées ici. Format inspiré de
[Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions numérotées selon
[SemVer](https://semver.org/lang/fr/) (règles dans [`CONTRIBUTING.md`](CONTRIBUTING.md)).

Chaque PR qui change le comportement de l'application ajoute une ligne dans « Non publié ». À la release,
cette section devient `[X.Y.Z] — AAAA-MM-JJ` et sert de note de version.

Rubriques : **Ajouté**, **Modifié**, **Corrigé**, **Sécurité**, **Retiré**, **Migration** (opération de
données à exécuter au déploiement).

## [Non publié]

### Ajouté
- **Le sommaire d'un rapport suit l'aperçu, et inversement.** Un clic sur un bloc de la colonne de gauche fait défiler
  l'aperçu jusqu'à lui ; quand on parcourt l'aperçu, le bloc en cours de lecture est repéré dans la colonne, qui défile
  avec lui.

## [3.14.1] — 2026-12-24

### Corrigé
- **L'assistant reste utilisable quand une fenêtre est ouverte.** Sur grand écran, une fenêtre (« Confirmer ma liste »,
  « Compléter », export ABES, « Nouvelle tâche »…) ne couvre plus le panneau de l'assistant : on peut lui écrire, et
  donner son accord, sans la fermer.
- **L'assistant tient compte d'une annulation.** Après **Annuler** sur le bandeau, l'action est marquée « Annulée » dans
  la conversation et l'assistant la refait si on la redemande.
- **L'assistant attend qu'un écran ait fini de charger** avant d'agir, au lieu de répondre que l'action n'est pas
  disponible.
- **« Montre les collaborations du LS2N » ouvre le tableau de bord** ; l'assistant ne cite plus l'onglet « Données
  CRISalid » sur une instance qui ne l'a pas.
- **Un rapport complet demandé depuis le tableau de bord** est composé dans « Mes rapports », au lieu d'ajouter les
  graphiques un par un.
- **Les cartes de l'assistant n'affichent plus de message technique en anglais** quand l'écran refuse une action.

## [3.14.0] — 2026-12-24

### Ajouté
- **L'assistant remplit toute la fiche d'un chercheur** : état civil, emploi (grade, type, ETP), HDR, appartenances
  (ajout, retrait, principale), photo et liens, en plus des identifiants. Il enregistre la fiche après accord, la carte
  listant chaque champ modifié avant et après ; il exporte le PDF et prépare la suppression, que la personne confirme
  dans la fenêtre habituelle. Une date de naissance, une nationalité ou un ETP donnés dans le message remplissent la
  fiche sans être renvoyés au modèle. Il confirme aussi une appartenance ou déclare un départ, revient aux sources d'un
  champ corrigé, confirme « Sans obligation de recherche », signale une correction, recalcule le parcours et agit sur
  les suggestions de l'établissement, chaque écriture après accord.
- **L'assistant agit sur toute la liste du personnel** : tous les filtres, les pages, la sélection de lignes par leur
  nom et les exports. Sur la sélection, il ajoute à un groupe ou coche « Sans obligation de recherche » après accord,
  la carte listant les personnes (50 au plus), et prépare la fusion de deux fiches. Il ouvre l'export ABES (options,
  téléchargement, « Marquer comme envoyé » après accord), les imports et une nouvelle fiche ; il colle une liste
  fiabilisée donnée dans le chat et lance l'analyse, que la personne applique.
- **L'assistant traite les tâches d'« À traiter » et de « Mon suivi »** : filtres de l'équipe centrale (base, canal,
  « les miennes ») ; après accord, commenter, attribuer, « Je ne sais pas » ou rendre au labo, confirmer le départ d'un
  nouveau docteur, compléter une arrivée, lancer la détection. Il ouvre les départs et les fusions en série, que la
  personne confirme, et remplit le formulaire « Nouvelle tâche » avant de créer la tâche après accord.
- **L'assistant agit sur les autres onglets d'« À traiter »** : il change d'onglet, résume les valeurs hors
  référentiel et ouvre la restauration d'une fusion, que la personne confirme. Dans les conflits, il filtre ceux d'un
  import d'annuaire et tranche ceux affichés ou désignés (garder, prendre l'import, autre valeur), garde une correction
  manuelle ou revient aux sources, accepte ou laisse écarté un identifiant, chaque fois après accord ; il ouvre
  l'annulation des valeurs d'un import. Dans le panneau d'une tâche, il qualifie les appartenances après accord et
  ouvre la fusion ou le changement d'uid. Dates de naissance, nationalités et courriels des conflits ne sont pas
  envoyés au modèle.
- **L'assistant va plus loin dans l'alignement des identifiants** : il passe en vérification des identifiants
  existants, filtre par nature de travail, tranche un écart de nom (même personne ou IdRef détaché) et met à jour un
  IdRef remplacé, chaque fois après accord avec la valeur avant et après. Il lance la recherche sur le labo et le
  groupe filtrés après accord, la carte donnant les fiches et les requêtes de chaque source (Scopus plafonné comme
  dans la fenêtre, refusé au-delà du budget Elsevier), recherche une seule fiche ou arrête une source. La mise à jour
  d'un IdRef remplacé porte désormais l'origine « assistant » dans le journal quand c'est lui qui l'écrit.
- **L'assistant agit sur « Mon suivi »** : il choisit un labo, dit ce qui attend et ouvre l'écran d'une carte. Pour un
  labo, il ouvre « Confirmer ma liste » et, après accord, confirme les personnes nommées ou la page affichée et déclare
  un départ avec sa date ; il ouvre « Compléter » et, après accord, confirme les propositions de Druid par groupe ou
  enregistre les valeurs données (type, date d'arrivée, équipe, « Inconnu »). La carte nomme les personnes, 50 au plus,
  et ces écritures portent l'origine « assistant » dans le journal.
- **L'assistant écrit depuis le tableau de bord**, chaque fois après accord : avis sur un appel à projets ou un binôme
  suggéré (aussi sur la fiche d'un chercheur), mentions dans les médias validées ou rejetées, axe stratégique de
  publications confirmé ou corrigé, groupe d'universités paires enregistré, brèves de la lettre d'information générées,
  modifiées et validées. Il ne donne pas d'avis à la place de la personne et n'envoie aucun courriel.
- **L'assistant règle tout le tableau de bord** : il ouvre les sous-onglets et change les options de l'onglet affiché
  (tri, cases à cocher, recherche, seuils, labos ajoutés au réseau). Il filtre la liste des publications par revue, pays,
  labo, équipe, domaine ou ODD, dans son onglet ou par-dessus un graphique, et donne leur nombre. Il télécharge un
  graphique (PNG, SVG, PDF, CSV) ou un tableau (CSV), dont le contenu ne lui est pas transmis, et copie le lien de la
  page ou le lien public d'un graphique. Après accord, il ajoute un graphique à un rapport, existant ou nouveau.
- **L'assistant agit sur l'alignement LDAP** : il change d'onglet, liste les fiches sans uid et leurs candidats et,
  après accord, rattache celles trouvées par courriel ou celles qu'on lui nomme avec leur compte (un doublon du même
  labo ouvre la fusion) ; il liste et applique les champs à reporter depuis le LDAP (un numéro d'agent différent n'est
  appliqué que nommé ; date de naissance et numéro d'agent ne lui sont pas transmis) et relance la recherche ou la
  synchronisation. Sur « Arrivées et départs », il change la date, la liste et les catégories, marque des départs,
  rattache une arrivée à un labo et ouvre la création d'une fiche depuis le LDAP. Ces écritures portent l'origine
  « assistant » dans le journal.
- **L'assistant aligne les identifiants des structures** : sur l'onglet Structures de l'alignement, il filtre les labos,
  explique les candidats d'un labo avec leurs indices (numéro d'unité, ville, tutelles, publications) et, après accord,
  accepte des candidats (la carte signale la valeur qu'un conflit remplace), en refuse un avec la raison donnée dans le
  message, ajoute un identifiant ou en rend un principal ; il prépare un retrait. Il lance la recherche ou la
  vérification des référentiels, relance un labo, arrête la recherche et, sur une instance hébergée, construit les
  tableaux de bord des labos prêts. Les acceptations et les refus portent l'origine « assistant » dans le journal.
- **L'assistant agit sur les structures** : dans la liste, il filtre (niveau, statut, tutelle, pôle), trie, change de
  page ou de vue, exporte en CSV ou XLSX, ouvre une nouvelle structure et, après accord, lit les structures du LDAP
  jusqu'à la revue, que la personne applique. Dans la fiche, il change d'onglet, remplit les champs enregistrés et les
  appartenances (inclusions, participations, tutelles) et enregistre après accord, la carte listant chaque champ
  modifié avant et après. Dans l'onglet Identifiants, il ajoute un identifiant ou en rend un principal après accord et
  ouvre le retrait, que la personne confirme. Ces écritures portent l'origine « assistant » dans le journal.
- **L'assistant agit dans l'Administration**, avec les droits de la personne : configuration d'une structure de la
  console ETL et génération de ses données, effectifs, export vers SoVisu+, établissements employeurs, correspondants
  des labos, flux et mentions des médias, programmes et appels à projets ajoutés à la main, ordre des sources. Il
  remplit les formulaires et n'enregistre ou ne lance qu'après accord. Une suppression se confirme à l'écran et
  l'ordre des sources s'enregistre à l'écran. Courriels, identifiants de connexion et clés ne vont pas au modèle.
- **Une voix plus naturelle pour lire les réponses de l'assistant** (instances avec `VOICE=on`) : en français, la
  voix Piper « siwis » remplace la voix du système. Le serveur donne les phonèmes du texte (espeak-ng, ajouté à
  l'image) ; le son est calculé dans le navigateur, avec le modèle servi par Druid (63 Mo, téléchargé une fois, avec
  sa progression). Sans ce modèle, ou s'il ne se charge pas, la lecture reprend la voix installée sur l'ordinateur.
- **L'assistant compose les rapports** : dans « Mes rapports », il crée un rapport à partir d'un modèle ou d'un contenu
  décrit en phrases, ouvre, duplique et partage. Dans un rapport ouvert, il change la période, la structure ou les
  filtres, ajoute, modifie, déplace ou retire des blocs, fait rédiger un texte IA et génère le PDF. Chaque changement
  attend l'accord et peut être annulé ; suppression et restauration d'une version se confirment à l'écran.
- **L'assistant gère les groupes** : création, ajout et retrait de membres nommés, profil OpenAlex d'un membre sans
  ORCID, génération du tableau de bord du groupe, chaque fois après accord.

### Modifié
- **La voix de l'assistant prononce les termes du métier** : ORCID (« orkide »), HAL, IdHAL, IdHAL_i, IdRef,
  OpenAlex, SoVisu+ et ROR ne sont plus lus à l'anglaise ni épelés au milieu d'une phrase. Le texte affiché dans le
  chat ne change pas.
- **Plus de fenêtre de saisie du navigateur.** Le refus d'un identifiant de structure, le marquage « Identité mêlée »
  et le choix des laboratoires d'un compte s'ouvrent dans une boîte de dialogue de Druid, avec un champ de note.
- **L'assistant peut ouvrir l'alignement LDAP et l'Administration**, seulement pour qui y a accès ; l'alignement lui
  est proposé selon les mêmes droits que le menu.
- **La demande dictée à l'assistant part toute seule** à la fin de la phrase, sans appuyer sur Entrée. Une
  écriture en base attend toujours le clic sur « Appliquer ».

### Migration
- **Voix Piper** : relancer `node scripts/voice/fetch_voice_models.cjs --dir <VOICE_MODELS_DIR>` pour ajouter la voix
  au dossier des modèles (63 Mo) et à son `manifest.json`.

### Corrigé
- **Journal des modifications** : l'enregistrement d'une fiche demandé à l'assistant est marqué « par l'assistant »,
  comme ses autres écritures.
- **Finitions de l'interface.** Les champs de date d'une appartenance sont assez larges pour leur indication
  (« AAAA-MM-JJ, AAAA-MM ou AAAA » était coupée). La liste des groupes fonctionnels dit qu'elle est vide, ou
  qu'aucun groupe ne correspond à la recherche, au lieu de n'afficher que l'en-tête du tableau. Dans les tuiles de
  chiffres clés, le chiffre d'une tuile sans sous-titre (« Publications ») est à la même hauteur que les autres.

## [3.13.0] — 2026-12-21

### Ajouté
- **Page `/design`** : couleurs, typographie et composants partagés de l'interface, dans leurs variantes, en clair
  et en sombre, pour vérifier le design system sur une instance ou la démo. Le site technique gagne une page
  « Interface » (section Contribuer) : quel composant pour quel besoin, couleurs à employer, garde-fou des jetons.
- **L'assistant agit sur l'écran** : onglet « Cette page » de l'assistant, quand le modèle de langue ILaaS est configuré.
  Sur le tableau de bord, il change d'onglet, de période, de structure ou de périmètre et filtre la liste des
  publications. Partout, il ouvre une rubrique, ou la fiche d'un chercheur ou d'une structure trouvée par son nom ; s'il
  y a plusieurs noms possibles, il demande lequel. Chaque action s'affiche dans la conversation, l'écran souligne ce qui
  a changé et un bandeau permet d'annuler. Le panneau se cale à droite sur grand écran. Aucune écriture en base à ce
  stade.
- **L'assistant sur la liste et la fiche des chercheurs.** Sur la liste, il filtre (labo, équipe, présence, employeur,
  type d'appartenance, grade, confirmation, identifiants présents, période) et trie. Sur la fiche, il pré-remplit les
  identifiants (ORCID, IdRef, IdHAL, IdHAL_i, Scopus, avec la clé de contrôle de l'ORCID), l'emploi (employeur, dates)
  et une appartenance (équipes, type, arrivée, départ ; dates imprécises acceptées). Rien n'est enregistré : la personne
  vérifie le formulaire et clique sur « Enregistrer », que l'assistant met en évidence. Les champs venus du LDAP restent
  intouchables.
- **Historique des modifications de la fiche.** Un bloc « Modifications », replié en bas de la fiche, liste les
  derniers changements de la fiche, de ses identifiants, appartenances, équipes, liens et tâches : date, auteur et
  champs touchés (jamais leurs valeurs). Les changements faits par l'assistant, après accord, portent la mention « par
  l'assistant ».
- **L'assistant sur les tâches (« À traiter » et « Mon suivi »).** Il filtre la liste (statut, labo, famille, type,
  recherche), ouvre une tâche et l'explique (pourquoi elle existe, quoi faire), ouvre la fiche concernée. Il peut aussi
  changer le statut d'une tâche (en cours, en attente avec son motif, faite, abandonnée) et confirmer un départ avec sa
  date (fin des appartenances ouvertes du labo, puis tâche close). Ces deux écritures passent par une carte
  « Appliquer / Ne pas appliquer » : rien n'est écrit sans le clic, et une demande impossible (statut interdit, fiche
  sans appartenance ouverte, date illisible) est refusée avant même de demander l'accord. Le journal d'audit et
  l'historique de la fiche les marquent « par l'assistant ».
- **L'assistant sur l'alignement des identifiants.** Il filtre les fiches à traiter (labo, groupe, source, famille) et
  explique ce qu'une source propose pour une fiche : valeurs déjà présentes, candidats avec leur score, identifiants
  partagés, indices et signaux d'identité mêlée. Après accord, il accepte des candidats (vingt au plus à la fois, la
  liste s'affiche sur la carte d'accord ; un seul par fiche pour une source à identifiant unique) ou en rejette un
  (« Mauvais candidat », ou « Identité mêlée » avec sa note). Ses acceptations partent seules : les cases cochées par
  la personne restent en l'état.
- **Parler à l'assistant « Cette page »** (instances avec `VOICE=on`) : bouton micro dans la zone de saisie, ou
  Alt+M. La parole est transcrite **sur l'ordinateur** par la reconnaissance intégrée du navigateur (Chrome récent ;
  pack de langue téléchargé une fois), jamais envoyée à un service ; le texte s'affiche dans le champ et se corrige
  avant l'envoi. Le bouton n'apparaît que si le navigateur sait transcrire sur le poste. L'en-tête
  `Permissions-Policy` autorise alors le micro pour le site (`microphone=(self)`) ; il reste refusé sinon.
- **Micro pour les autres navigateurs (Firefox, Edge, Chrome sans pack de langue)** : Whisper tourne dans le
  navigateur (transformers.js, WebGPU ou WebAssembly) sur les fichiers que sert Druid à `/voice-models/` ; rien n'est
  chargé depuis Hugging Face ni d'un CDN. L'écoute s'arrête d'elle-même après la phrase (ou au second clic), puis le
  texte est transcrit sur l'ordinateur. Le premier usage télécharge le modèle (whisper-base avec WebGPU, whisper-tiny
  sinon), avec sa progression.
- **Écouter les réponses de l'assistant « Cette page »** (instances avec `VOICE=on`) : bouton « Lire » sous chaque
  réponse et bascule « Lire les réponses » (désactivée par défaut, mémorisée sur l'ordinateur). Seules les voix
  installées sur l'ordinateur servent : une voix en ligne, qui enverrait le texte à son éditeur, n'est jamais prise.
  La lecture s'en tient aux premières phrases, sans mise en forme, puis renvoie à l'écran. Elle s'arrête à l'envoi
  d'un message ou à l'ouverture du micro.
- **Aide de l'assistant « Cette page » et du micro** : rubrique « Assistant » du centre d'aide (fr / en), avec ce
  que l'assistant fait sur chaque écran, les accords avant écriture, ce qui part vers le modèle de langue et ce qui
  reste sur l'ordinateur pour la voix. Côté technique : fiche de domaine « Assistant » et décision 0018.

### Modifié
- **Design system : les mêmes composants sur tous les écrans.** Boutons, champs, cartes, fenêtres, menus, onglets,
  infobulles et listes à recherche viennent d'une seule bibliothèque (`components/ui/`, sur Base UI), et les couleurs
  d'un seul fichier (`styles/tokens.css`), en clair comme en sombre. L'apparence reste celle de Druid ; le clavier, les
  lecteurs d'écran et les contrastes y gagnent. Le détail par écran suit ; la page `/design` montre l'ensemble.
- **Une seule source pour les couleurs de Druid.** La palette (encres, crèmes, nuit, jaune, violet, statuts) est
  écrite une fois, dans `styles/tokens.css`, et reprise par l'application, le centre d'aide et le site de la
  documentation technique, qui en tenaient chacun une copie. Les textes, axes et grilles des graphiques du tableau
  de bord lisent ces mêmes variables ; les couleurs des séries ne changent pas. Aucun changement visible.
- **Fin de la migration des écrans vers le design system.** Bouton d'aide, menu des écrans étroits, offre et
  demande de devis, médias, lettre d'information, chiffres clés et cartes de graphiques reprennent les composants
  partagés ; les anciennes classes de style (boutons « pill », champs, cartes vitrées, titres de bloc) sont retirées
  de la feuille de style.
- **Groupes : boutons, champs, cartes et couleurs du design system.** Liste des groupes, fenêtre de création,
  tableau de bord d'un groupe et rapprochement des auteurs reprennent les composants partagés ; les croix de
  fermeture qui n'avaient pas de nom en gagnent un, avec une infobulle.
- **Mes rapports : boutons, champs, cartes et fenêtres du design system.** Liste des rapports, éditeur, aperçu et
  fenêtres (nouveau rapport, ajout d'un graphique, choix d'un graphique, partage, historique des PDF) reprennent les
  composants partagés ; les fenêtres prennent le panneau commun et leur bouton de fermeture une infobulle. Les
  mentions « à relire » passent à la couleur d'alerte du thème.
- **Pages d'alignement : boutons, champs et couleurs du design system.** Alignement unifié des identifiants, fenêtre
  de lancement, sources des identifiants, rapprochement LDAP (candidats, arrivées et départs, vérification), import
  d'une liste fiable et import depuis le site d'un labo reprennent les composants partagés. Les pastilles de
  candidats, de conflits et d'écarts suivent les couleurs du thème ; les boutons de fermeture gagnent une infobulle.
- **Structures : boutons, champs, cartes et couleurs du design system.** Liste des structures, fiche (identification,
  gouvernance, classification, identifiants, cycle de vie, filiation), revue de l'import LDAP et onglet Structures de
  l'alignement reprennent les composants partagés. Les messages d'erreur, d'alerte et de succès suivent les couleurs
  du thème ; les boutons qui ne montraient qu'une icône (retirer une appartenance, fermer, annuler) gagnent un nom
  lisible par les lecteurs d'écran et une infobulle.
- **Administration : boutons, champs, cartes et couleurs du design system.** Établissements, institutions, appels
  manuels, priorités des sources, clés clientes, cycle de vie des données, actions du graphe, console ETL, droits et
  correspondants de « Mon suivi » reprennent les composants partagés. Les messages d'erreur, d'alerte et de succès
  suivent les couleurs du thème ; en mode sombre, les petits boutons principaux passent au jaune comme partout ailleurs.
- **Tableau de bord : boutons, champs, cartes et titres de bloc du design system.** Tous les onglets (vue d'ensemble,
  publications, revues, APC, binômes, collaborations, international, actualités, lettre d'information, axes, ODD,
  appels…) reprennent les composants partagés ; les fenêtres « Méthode », « Partager » et la liste des publications
  prennent le panneau commun, et les pastilles actives suivent les couleurs du thème. Les couleurs des graphiques ne
  changent pas.
- **« Mon suivi » : boutons, champs, cartes et couleurs du design system.** Cartes du tableau de bord du correspondant,
  confirmation de la liste, rattachement d'une arrivée et campagne qualité reprennent les composants partagés ; les
  messages d'erreur et les jauges complètes suivent les couleurs du thème.
- **« À traiter » : boutons, champs et couleurs du design system.** Tâches (fiche d'une tâche, suivi, courriel,
  réaffectation), doublons, journal des fusions, conflits d'import et de valeurs reprennent les composants partagés ;
  les pastilles de statut et les encadrés d'alerte suivent les couleurs du thème, et les textes secondaires gris clair
  passent au gris lisible (contraste AA).
- **Liste du personnel : boutons, cartes et couleurs du design system, et ouverture d'une fiche au clavier.** Le nom
  de chaque ligne est désormais un bouton (Tab puis Entrée ouvre la fiche), et les cases de sélection sont nommées
  pour les lecteurs d'écran. L'en-tête, les actions groupées, les chiffres clés, la création d'un groupe et l'export
  ABES reprennent les composants partagés ; libellés gris et pastilles suivent les couleurs du thème.
- **Fiche chercheur : boutons, champs et cartes du design system.** Les actions de l'en-tête, les champs de saisie et
  les blocs de la fiche (identifiants, appartenances, suggestions, binômes, appels, suppression) reprennent les
  composants partagés ; les rouges, verts et orangés suivent les couleurs sémantiques en clair comme en sombre, et les
  petits libellés gris gagnent en contraste.
- **Filtres de la liste du personnel et choix du pays : recherche dans la liste.** Les filtres à choix multiple
  (Labo, Équipe, Appartenance, Employeur, Corps-grade…) proposent un champ de recherche au-delà de huit valeurs
  (majuscules et accents ignorés), se parcourent aux flèches, cochent avec Entrée et se ferment avec Échap ; le
  choix du pays partenaire (Collaborations › Pays, nouveau rapport) suit le même modèle.
- **Infobulles sur les boutons-icônes**, visibles aussi au clavier (le libellé du navigateur ne l'était pas) :
  barre d'outils des graphiques, partage, binômes, assistant, alignements, appartenances… Six boutons n'avaient aucun
  nom pour les lecteurs d'écran (suppression d'un groupe, retrait d'un membre ou d'un lien, retour depuis une fiche
  structure, validation d'un conflit d'import) et deux cases de sélection n'étaient pas annoncées comme telles.
- **« Mon compte », « Plus de filtres » (À traiter) et le détail des sources d'une valeur** s'ouvrent dans un panneau
  qui se place seul, se ferme avec Échap ou un clic à côté et rend le focus au bouton.
- **Menus et onglets utilisables au clavier.** Les menus « Exporter » (personnel, structures), « Synchroniser »,
  « Outils d'alignement », « Outils » (À traiter), « Sans obligation de recherche » et le téléchargement des
  graphiques s'ouvrent avec Entrée, se parcourent aux flèches et se ferment avec Échap ou un clic à côté. Les menus
  « Exporter » ne s'ouvraient qu'au survol de la souris ; « Synchroniser » ne se fermait pas d'un clic à côté. Les
  onglets (fiche structure, tableau de bord, administration, droits, rapports, alignement, binômes, assistant) se
  parcourent aux flèches et sont annoncés comme onglets par les lecteurs d'écran.
- **Confirmations et messages dans une fenêtre de Druid** au lieu des boîtes du navigateur : suppression d'un groupe,
  d'un tableau de bord de groupe ou d'un identifiant de structure, retrait de clés ou d'un membre, restauration
  d'une fusion, relance d'un alignement avec des choix non appliqués, envoi d'une demande de validation (newsletter),
  annulation de la suppression d'un Druid, comptes rendus des écritures LDAP et de l'export SoVisu+, erreurs
  d'enregistrement. Le focus démarre sur « Annuler » ; le bouton d'une action destructive est rouge.
- **Fenêtres (modales) uniformes au clavier.** Les fenêtres de l'application (fusion, suppression, export
  ABES, import, rapports, tâches, « Mon suivi », liste des publications…) se ferment toutes avec Échap, gardent le
  focus en elles tant qu'elles sont ouvertes et le rendent à l'élément d'origine à la fermeture ; les lecteurs
  d'écran les annoncent par leur titre. Celles qui ne se fermaient pas d'un clic à côté ne le font toujours pas, et
  une fenêtre en cours d'enregistrement ignore Échap.
- **Premiers composants communs** (boutons, pastilles, cartes, champs, case à cocher) dans les pages d'alignement,
  « À traiter », le formulaire de tâche, les listes du personnel et des structures et le menu « Mon compte ».
  Apparence inchangée, à trois détails près : les boutons des pages d'alignement et des tâches perdent leur légère
  ombre, la case « Seulement les laboratoires sans correspondant » (Administration › Gestion des droits) est
  dessinée aux couleurs de Druid, et « Aucun statut » est plus lisible.
- **Interface construite avec Tailwind 4** (au lieu de Tailwind 3). Aucun changement visible attendu : la palette, les
  hauteurs de ligne, les bordures et le comportement du mode sombre de Tailwind 3 sont conservés. La configuration
  du thème est passée de `tailwind.config.js` à `index.css` ; `postcss`, `autoprefixer` et `postcss.config.js` sont
  retirés. Navigateurs requis : Safari 16.4, Chrome 111, Firefox 128 ou plus récents.
- **Textes secondaires plus lisibles** (contraste AA). En clair, les gris les plus pâles (libellés de section en
  capitales, légendes, compteurs) prennent le gris des sous-titres ; en sombre, le texte atténué est un peu plus
  clair. Les couleurs de l'interface passent par des variables claires et sombres (`index.css`) : une seule classe au
  lieu d'une couleur par mode.
- **Contour visible au clavier** : un lien ou un bouton atteint avec Tab est entouré (encre en clair, jaune en
  sombre). Le clic à la souris ne change pas.

### Corrigé
- **Case à cocher en mode sombre** : une case cochée restait grise au lieu de passer au jaune.
- **Assistant de page** : le bloc « Modifications » de la fiche donne le nom du type de tâche (« Deux ORCID : demander
  la fusion au chercheur ») au lieu de son code, et la carte d'accord présente une liste de candidats à accepter ligne par
  ligne au lieu de JSON.
- **« À traiter » : le compteur de l'onglet actif était illisible en mode sombre** (rose pâle sur jaune) ; les trois
  onglets annoncent aussi lequel est actif aux lecteurs d'écran.
- **Graphiques : la fiche « À propos » et la fenêtre de partage étaient enfermées dans leur carte**, coupées par ses
  bords au lieu de s'afficher par-dessus la page.
- **Liste du personnel : « Aucun identifiant » s'affichait en français dans l'interface anglaise.**
- **Mentions dans les médias : couleur ambre manquante.** Dans Tableau de bord › Veille, la mention sélectionnée
  n'était pas encadrée et le badge « en attente » n'avait pas de fond ; dans Administration › Sources médias, la
  pastille « à surveiller » était invisible. La couleur `pixel-amber`, utilisée mais jamais définie, est remplacée
  par la couleur d'avertissement.
- **Tableau de bord, périmètre « Effectifs » : seuls les membres comptent comme auteurs internes.** Les co-auteurs
  rattachés à la structure par le corpus sans figurer dans ses effectifs (membres d'un laboratoire partagé, pour une
  école dont le périmètre réunit plusieurs laboratoires) apparaissaient dans le réseau de co-signatures, les
  classements de chercheurs et la colonne « Auteurs » des tableaux, comme s'ils étaient de l'établissement. Ils n'y
  figurent plus en périmètre « Effectifs », y compris dans les graphiques partagés et les rapports. Le périmètre
  « Affiliation » est inchangé ; son infobulle précise ce qu'il compte.
- **« Mon suivi » : retour sur le laboratoire choisi.** « ← Mon suivi », en haut d'un écran ouvert par « Commencer »,
  ramenait la page sur tous les laboratoires : elle revient filtrée sur le laboratoire de la carte. Le laboratoire
  choisi est gardé dans l'adresse (`followLab`).
- **Liste des tâches à jour après une décision.** Une décision qui écrit la fiche (« Quitte le labo » d'un nouveau
  docteur, départ confirmé, arrivée complétée, départs en série) laissait parfois la tâche dans la liste « À faire »
  jusqu'au rechargement de la page : la liste se relit maintenant après l'écriture.

### Migration
- **Micro de l'assistant (`VOICE=on`)** : télécharger une fois les modèles avec `node scripts/voice/fetch_voice_models.cjs`
  (~230 Mo dans `VOICE_MODELS_DIR`, à monter dans le conteneur) ; à refaire après une mise à jour de
  `@huggingface/transformers`.
- **Origine des modifications dans le journal d'audit** (`20261218090000_audit_log_origin.sql`, appliquée par
  `dbmate up`) : colonne `audit_log.origin` (`assistant` ou vide), recopiée par le déclencheur depuis le réglage
  `druid.origin` de la transaction, que le serveur pose d'après l'en-tête `X-Druid-Origin`. Deux index sur les
  images du journal (`person_id`, `membership_id` des équipes) servent l'historique de la fiche ; leur création prend
  quelques secondes sur ~200 000 lignes.

## [3.12.0] — 2026-12-15

### Ajouté
- **Démo publique : « Mon suivi ».** Le visiteur de la démo suit trois laboratoires fictifs comme un correspondant
  (gestion et identifiants du LIRA, gestion de BIOS, identifiants du LMD) : cartes, pastille, tâches de ses
  laboratoires (ouvertes, en attente, réglées), jauge des appartenances confirmées, indicateurs de qualité.
  « Compléter » et « Confirmer ma liste » s'ouvrent pour être montrés ; toute écriture reste refusée. Données fictives
  rejouées à chaque déploiement, dates relatives au jour du déploiement.

### Corrigé
- **Écran des tâches : recette du panneau.** Le bas du panneau de la tâche sortait de l'écran sur une fenêtre peu haute :
  sa hauteur suit maintenant la zone de la liste. Entrée confirme aussi les tâches de suivi (départ, nouveau docteur,
  « parti : la date de fin est juste », arrivée), y compris depuis le champ de date. L'ancienneté écrit les mois et les
  années en toutes lettres (« 2 mois », « 3 ans ») : « 2 m. » se lisait comme des minutes. « Historique » retrouve son
  triangle de dépliage.
- **Identifiants écartés sans auteur ni date.** « À traiter › Conflits » et le panneau « Sources » des identifiants
  affichaient « écarté par le , mais… » pour les décisions reprises de l'ancien annuaire, qui n'ont ni auteur ni
  date. La phrase ne garde que ce qui est connu (« écarté par X », « écarté le … », « écarté »).

## [3.11.0] — 2026-12-15

### Ajouté
- **« Mon suivi » : « Confirmer ma liste ».** Sous la jauge « Appartenances confirmées », la gestion d'un laboratoire
  ouvre les appartenances en cours jamais confirmées ou à reconfirmer (plus de 18 mois), coche les personnes toujours
  membres et les confirme en une fois ; une personne partie se déclare avec sa date de fin d'appartenance. La
  présence n'est jamais saisie.

### Modifié
- **Écran des tâches allégé (filtres).** Dans « À traiter › Tâches » et « Tâches de mes labos », une bascule « À faire /
  En attente / Closes » remplace la liste des statuts et les quatre compteurs (« En cours » compte avec « À faire ») ;
  les familles s'affichent en pastilles avec leur nombre. Côté équipe centrale, base, canal, type (une fois une
  famille choisie) et « Les miennes » passent dans « Plus de filtres », affichés en pastilles qu'on retire d'un clic ;
  détection, départs en lot et fusion en série passent dans le menu « Outils », et le traitement en lot revient en
  bandeau dans la famille « Départs à confirmer » ou « Équipe centrale ». La liste s'ouvre sur « À faire »
  (auparavant : toutes les tâches ouvertes).
- **Écran des tâches allégé (liste).** La liste des tâches passe à trois colonnes : la tâche (intitulé sans le nom de
  la personne, puis un indice tiré de la première ligne de la description), la personne et l'ancienneté (« 3 j »,
  « 2 sem. », date complète au survol). Une ligne « + n autres tâches sur cette fiche » signale les autres tâches
  ouvertes de la même personne. Les tâches ouvertes se classent de la plus ancienne à la plus récente. Base, canal,
  statut, assignation et date de création quittent la liste (le statut reste affiché hors « À faire » et
  « En attente ») ; la pastille « auto » et la priorité haute passent dans le détail. L'onglet des tâches fermées
  s'intitule « Closes » (et non plus « Fermé »).
- **Écran des tâches allégé (panneau).** Une tâche s'ouvre dans un panneau à droite de la liste (au-dessus sur un écran
  étroit) au lieu de se déplier dans le tableau ; son adresse (`?task=<id>`) ouvre directement le panneau. Le panneau
  donne la famille et la place dans la file (« 3 / 264 », précédente / suivante), la personne avec « Ouvrir la fiche »,
  le pourquoi et le que faire, les indices, puis **une seule action principale** selon le type : la valeur qui conclut
  la tâche (départ, arrivée, nouveau docteur…), la qualification des appartenances, l'assistant de fusion, le passage à
  l'uid LDAP, l'e-mail au chercheur ou « Marquer fait ». « Mettre en attente », « Abandonner » et « Marquer fait »
  (quand ce n'est pas l'action principale) deviennent des liens ; l'historique et les détails (base, canal, origine,
  dates, priorité, assignation) sont repliés. Une fois la tâche close, mise en attente ou envoyée à l'équipe centrale,
  la suivante s'ouvre et un message rappelle ce qui vient d'être fait. Raccourcis : J / K pour la tâche suivante /
  précédente, Entrée pour l'action principale. « Prendre en charge » disparaît (le statut « En cours » reste accepté).
- **Écran des tâches allégé (onglets).** « À traiter » n'a plus que trois onglets : Tâches, Conflits, Valeurs hors
  référentiel. L'onglet « Conflits » réunit les conflits d'annuaire puis les conflits de sources, chacun sous son
  titre, avec un seul compteur. Le journal des fusions quitte les onglets : un lien « Journal des fusions » en haut à
  droite l'ouvre. Les anciennes adresses restent valides (`?tab=sources` ouvre « Conflits », `?tab=fusions` le
  journal).
- **Adresse d'une fiche sans uid : l'identifiant de la personne.** Une fiche sans compte LDAP (et sans uid `ext_…`
  enregistré) ne prend plus un identifiant tiré du nom (`ext_<nom>-<initiale>`), qui changeait avec le nom ou à
  l'arrivée d'un homonyme : son adresse porte l'identifiant (UUID) de la personne, stable. L'adresse ouvre aussi une
  fiche par cet identifiant quand elle a un uid, et par son ancien uid quand il lui a été retiré. Le réseau de
  cosignatures reprend la nouvelle clé à son prochain calcul : d'ici là, la section « Binômes » de ces fiches reste
  vide.
- **Clé d'une fiche sans uid dans les tâches et les caches : l'identifiant de la personne.** Les scripts
  (alignements, parcours, détection des tâches, export ABES) désignaient une fiche sans uid par son numéro de ligne
  (`g<n>`), qui change quand on qualifie ou réordonne ses appartenances. Ils la désignent désormais par l'UUID de la
  personne, comme son adresse. Les caches d'alignement et de parcours reprennent leurs entrées `g<n>` à la lecture ;
  les marques « déjà dans l'export ABES » d'une fiche sans uid, jusque-là jamais retrouvées, le sont désormais.
- **Fiches sans uid et CRISalid : une seule clé.** Dans le graphe et SoVisu+, une personne de l'annuaire est
  `local-<clé>`, la clé étant son uid, sinon l'UUID de sa personne. Nouvelle option d'instance
  `CRISALID_EXPORT_NO_UID` pour les fiches sans uid qui ont un identifiant moissonnable (ORCID, IdRef, IdHAL, IdHAL_i
  ou Scopus) : `former` (par défaut) exporte celles qui ont perdu un uid (les anciens `ext_…`, déjà connus de
  CRISalid), `on` toutes, `off` aucune. Le publieur, la réception des actions de SoVisu+,
  le parcours, les alignements OpenAlex et IdRef (Qualinka) et les appels à projets suivent cette clé. Une action de
  SoVisu+ adressée à un uid que la fiche a perdu (`former_uid`) atteint encore la fiche. La détection des
  identifiants partagés compte désormais les fiches sans uid qui ont un identifiant moissonnable : leurs doublons
  ouvrent une tâche avant leur entrée dans CRISalid.
- **Tâche « Renommer dans CRISalid ».** Quand « Passer à l'uid LDAP » ou une fusion change la clé d'une personne
  (uid, sinon UUID) que CRISalid connaît, Druid ouvre une tâche avec la paire ancienne → nouvelle clé : sans ce
  renommage, l'IKG refuse la nouvelle personne (« Conflicting identifiers »). Elle remplace la tâche « SoVisu+ :
  retirer les identifiants de l'ancienne personne », que l'écran des tâches créait après un changement d'uid. L'uid
  quitté (changement d'uid, personne absorbée par une fusion) est gardé dans `former_uid` : l'adresse et les actions
  de SoVisu+ retrouvent encore la fiche.

### Corrigé
- **« Ouvrir le lien » des tâches d'une fiche sans uid** : le lien (`?id=g<n>`) renvoyait à la liste des chercheurs
  au lieu d'ouvrir la fiche (arrivées à compléter, doctorants docteurs, signaux de parcours). Druid ouvre désormais
  la fiche, y compris par la ligne d'une appartenance secondaire.

### Migration
- **Bascule des uid `ext_…`** (`scripts/switch_ext_uids.ts`, à lancer une fois, coordonnée avec CRISalid) : les
  personnes qui portent encore un uid `ext_…` le perdent (gardé dans `former_uid`) et prennent l'UUID de leur
  personne comme clé, dans l'état connu du graphe, les actions du graphe et de SoVisu+, les appels à projets, les
  avis sur les binômes et les tâches (clé, lien, uid ; anciennes valeurs dans `extra.ext_switch`). À blanc par
  défaut, `--only=` pour un essai, `--apply` pour écrire. À faire dans l'ordre : gel de l'export et des passages du
  graphe, paires (`--pairs-out`), renommage dans CRISalid, `--apply`, export. Les caches d'alignement et de parcours
  retrouvent leurs entrées sous l'ancien uid à la lecture.
- **Clés et liens des tâches des fiches sans uid** (`20261215090000_task_keys_person_key.sql`, appliquée par
  `dbmate up`) : les tâches `…:g<n>` prennent la clé de la personne (son uid si elle en a reçu un depuis, sinon son
  UUID), et leurs liens `?id=g<n>` aussi ; l'ancienne clé et l'ancien lien sont gardés dans `extra` (`former_key`,
  `former_link`) pour le retour arrière. Sans elle, la détection de la nuit fermerait ces tâches et les rouvrirait
  sous la nouvelle clé, sans leur historique. Deux tâches d'une même personne qui prendraient la même clé : la plus
  récente ouverte la prend, l'autre garde la sienne.

## [3.10.0] — 2026-12-12

### Ajouté
- **Aide « Mon suivi »** (FR / EN) : une page par profil (gestion du labo, identifiants, droit établissement),
  ouverte par le bouton d'aide de la page. La désignation des correspondants est décrite dans « Donner des droits »,
  « Rattacher » dans « Aligner avec l'annuaire LDAP », la liste allégée dans « Suivre les tâches ».
- **« Mon suivi » : « Compléter » sur les indicateurs de qualité** (type d'appartenance, date d'arrivée, équipe). Le
  gestionnaire du labo confirme d'abord les propositions de Druid par groupe (« Confirmer les 312 »), en décochant les
  exceptions, puis remplit le reste en tableau : une colonne, les arrivées les plus récentes d'abord, « Inconnu » par
  ligne, enregistrement par page de 8. Le nombre de dates d'arrivée proposées s'affiche désormais sur l'indicateur.
- **« Mon suivi » : formulaire d'arrivée.** La tâche « Nouvel arrivant à compléter » demande le type d'appartenance,
  la date d'arrivée (le mois depuis 2020) et l'équipe qui manquent, préremplis d'après la fiche ou les propositions de
  Druid ; chaque valeur peut se répondre « Inconnu », et la tâche se ferme à l'enregistrement. Dans les arrivées LDAP,
  **« Rattacher »** crée la fiche depuis le LDAP dans le labo, avec sa date d'arrivée (proposée : la création du
  compte, sauf compte pré-créé), son type (d'après la catégorie) et son équipe, et confirme l'appartenance du même geste. Ouvert aux
  correspondants de la gestion du labo ; le droit établissement garde aussi « Créer ».
- **« Mon suivi » : les cartes « Identifiants proposés » et « Cas à examiner » ouvrent la page d'alignement** filtrée
  sur le laboratoire et la famille (clés d'URL `alignLab`, `alignKind`, avec `alignGroup` et `alignSource`), aussi pour
  un correspondant des identifiants : il n'y voit que ses labos, lance une recherche sur un labo à la fois, IdRef
  compris, sans « tout retraiter » ni plafond, et sans l'onglet Structures.
- **« Mon suivi » : chaque tâche demande la valeur qui la conclut.** Un départ se confirme avec sa date, proposée par
  le parcours et écrite en fin d'appartenance au labo ; « Toujours dans le labo » le ferme sans écriture. Un nouveau
  docteur quitte le labo (date proposée : la soutenance) ou y reste, avec son statut à changer sur la fiche. Une fiche
  close encore active est confirmée partie ou se corrige sur la fiche. **« Je ne sais pas »** renvoie une tâche à
  l'équipe centrale : elle quitte la liste et les compteurs du labo, et un super admin peut la rendre au labo.
- **« Mon suivi » : les cartes ouvrent leur écran, filtré** sur le laboratoire et la famille (clés d'URL `taskLab`,
  `taskFamily`), sous un bandeau « ← Mon suivi » qui rappelle ce qui reste. Un correspondant y retrouve les tâches de
  ses labos dans une liste allégée (pourquoi, que faire, sans les outils de l'équipe centrale), et le gestionnaire les
  arrivées et départs LDAP de ses labos. La liste des tâches de « À traiter » gagne un filtre par famille.
- **Page « Mon suivi »** (rubrique en tête de la barre, avec une pastille) : ce qui attend les laboratoires d'un
  correspondant, une carte par action (arrivées, départs, doctorants devenus docteurs, identifiants proposés, cas à
  examiner…), les cas réglés sur 30 jours, la confirmation des appartenances, la qualité de l'annuaire d'un
  laboratoire et un tableau par laboratoire. Un droit établissement y choisit un laboratoire dans une liste. La
  pastille compte les actions des laboratoires suivis, jamais les jauges.
- **Tâches et arrivées LDAP ouvertes aux correspondants de « Mon suivi »** : un correspondant voit, commente et fait
  avancer les tâches de ses familles (gestion du laboratoire, identifiants) dans les labos de son portefeuille ; un
  droit établissement, celles de tous les labos hors équipe centrale. Le rôle gestion lit les arrivées et départs LDAP
  des comptes affectés à ses labos. Création, modification, assignation et détection restent aux super admins.
- **Alignement ouvert aux correspondants « identifiants » de « Mon suivi »** : sur les fiches des labos qu'ils suivent,
  ils voient, appliquent et rejettent les candidats de la page d'alignement, et lancent une recherche ou une
  vérification IdRef, ORCID, HAL, OpenAlex ou Scopus limitée à un de ces labos (incrémentale, une à la fois par
  source), et mettent à jour le PPN d'une notice IdRef remplacée. Ce qui se fait dans IdRef même (créer une notice, y
  ajouter un ORCID…, tâches `idref_*`) reste à l'équipe centrale.

### Corrigé
- **Recette « Mon suivi »** : les fenêtres « Compléter » et « Rattacher » couvrent toute la page (elles restaient
  prises dans la carte qui les ouvre, coupées en haut et en bas) ; le tableau de saisie a des colonnes fixes et la case
  « Inconnu » alignée. Dans « À traiter », les filtres défilent avec la liste, qui n'est plus cantonnée à la moitié
  basse de l'écran ; la pastille de statut ne se coupe plus et le champ de date de départ affiche son format en entier.

## [3.9.0] — 2026-12-12

### Ajouté
- **Indicateurs de qualité de « Mon suivi »** (API `/api/v1/follow-up/quality`, `/proposals`, `/unknown`, pas encore
  d'écran) : par laboratoire, part des appartenances en cours dont le type, la date d'arrivée et l'équipe sont
  renseignés, part des personnes avec un employeur, couverture ORCID, IdHAL et IdRef des personnes avec obligation de
  recherche ; seuil de 95 % (date d'arrivée au mois depuis 2020). Druid propose le type d'appartenance d'après le type
  d'emploi et la date d'arrivée d'après le début d'emploi ; le correspondant confirme un groupe en une fois, ou répond
  « inconnu » pour que la valeur ne soit plus demandée.
- **Tâches « nouvel arrivant à compléter » et « départ sans date »** (règles `arrivee_a_completer` et `depart_a_dater`
  de la détection nocturne, carte « Mon suivi » de la gestion du laboratoire) : appartenance commencée depuis moins
  d'un an à laquelle il manque le type, la date d'arrivée ou l'équipe ; personne comptée partie ou sur le départ
  (compte LDAP, retraite) dont la fiche n'a aucune date de fin. Chaque tâche se ferme seule une fois la fiche complétée.

### Modifié
- **Retraite à venir** : une personne que les RH classent déjà « RETRAITE » n'est plus « Parti » tant que la date de
  son départ est à venir. Cette date est la fin d'emploi de la fiche ou, à défaut, la fin de son compte LDAP
  (`supannRessourceEtatDate`, désormais relevée par la synchronisation LDAP dans `accountEnd`) : à moins de trois mois
  « Départ », avant « Présent ». Sans date ou une fois la date passée, rien ne change : « Parti ».

### Migration
- Table `membership_unknown` (`20261212120000_membership_unknown.sql`, réponses « inconnu » des indicateurs de
  « Mon suivi »), auditée.
- Suppression des colonnes `person.presence_*` de l'ancienne validation de présence
  (`20261214090000_drop_person_presence_validation.sql`), que rien ne lit depuis la 3.8.0 : la version en prod doit
  être au moins la 3.8.0 avant de la passer. Les validations écrites depuis la copie de la 3.8.0 sont recopiées dans
  `person_presence_validation_2026` avant la suppression ; un retour arrière remet les colonnes depuis cette archive.
- Après le déploiement, relancer une fois la synchronisation LDAP (`scripts/sync_ldap.cjs`) : elle remplit
  `accountEnd` dans le cache, dont dépend la règle de la retraite à venir.

## [3.8.0] — 2026-12-11

### Ajouté
- **Synthèse de « Mon suivi »** (`GET /api/follow-up/summary`) : pour chaque laboratoire suivi, le nombre d'actions
  par famille (tâches, identifiants proposés et cas à examiner de l'alignement, arrivées LDAP sans fiche), la
  confirmation des appartenances et les cas réglés sur 30 jours, selon les rôles tenus. Le décompte d'alignement et
  les arrivées LDAP sont mis en cache. Rien ne change encore à l'écran.

### Retiré
- **Ancienne validation de présence** (décision 0017) : route `POST /api/v1/people/validations`, champ `validation`
  des fiches de l'API (dont `validation.validated`, remplacé depuis 3.6.0 par `affiliations[].confirmation`), bloc
  « validation » de l'assistant de fusion et badge « validée » des lignes comparées. L'éligibilité aux appels à projets
  écarte les personnes dont l'emploi est terminé, et non plus celles validées « Parti ». Les jeux de données (démo,
  tests) traduisent une fiche validée en appartenances confirmées.
- Script `scripts/migrations/017-departure-without-date.cjs`, passé en prod avec la 3.6.0.

### Migration
- Nouvelle table `person_presence_validation_2026` (`20261212110000_person_presence_validation_archive.sql`) :
  copie des colonnes `person.presence_*`, que plus rien ne lit. Ajout seul ; les colonnes seront supprimées une
  version plus tard.

## [3.7.0] — 2026-12-11

### Ajouté
- **Catalogue « Mon suivi »** (préparation de la rubrique des correspondants de laboratoire) : chaque type de tâche
  appartient à une famille et à un public (gestion du laboratoire, identifiants, équipe centrale), défini une fois dans
  `scripts/lib/follow_up.mjs` ; textes « pourquoi » et « que faire » pour les types confiés aux correspondants. Rien ne
  change encore à l'écran.
- Type de tâche **« Annuaire — deux laboratoires pour une personne »** (`annuaire_double_rattachement`) : appartenance
  principale à choisir quand une liste fiable place une personne dans deux laboratoires.
- **Portefeuille de suivi des laboratoires** (Administration › Gestion des droits › Suivi des laboratoires, super
  admins) : désigner qui suit quel laboratoire, au titre de la gestion (arrivées, départs, fiches) ou des identifiants
  (identifiants des chercheurs, alignement), par laboratoire et par personne, avec les laboratoires sans
  correspondant. À la connexion suivante, les laboratoires du portefeuille rejoignent le périmètre de la personne.
  Capacité `HAS_FOLLOW_UP` (fausse sur Cloudflare).

### Migration
- Nouvelle table `lab_follower` (`20261212100000_lab_follower.sql`), vide au départ : aucune reprise de données.

### Modifié
- **Capacité `HAS_PRESENCE`** (ex-`HAS_STATUS_VALIDATION`) : elle affiche la colonne Présence, ses filtres et la
  confirmation des appartenances, plus aucune validation. Variables renommées `HIDE_PRESENCE` (serveur) et
  `SHOW_PRESENCE` (Pages). Les anciens noms (clé de `instance.json`, variables, réglages d'un tenant) restent lus
  pendant une version ; un `instance.json` qui donne les deux noms avec des valeurs différentes est refusé.
- **Aide** : pages « Statuts des personnes », « Confirmer une appartenance ou déclarer un départ » (ex-« Corriger le
  statut ou le rattachement »), tutoriel « Fiabiliser l'annuaire d'un laboratoire » et une trentaine de mentions
  (fr et en) passées de la validation à la confirmation des appartenances ; nouveautés de décembre. La console ETL
  dit « confirmées retenues / non confirmées ignorées ».

## [3.6.0] — 2026-12-11

### Modifié
- **Présence déduite des sources seules** ([décision 0017](docs/decisions/0017-presence-deduite-des-sources.md), qui
  remplace la 0009) : plus aucun statut saisi ne l'emporte. Fin d'appartenance passée ⇒ Parti (de ce labo, même si
  l'emploi continue) ; retraité sans éméritat ⇒ Parti ; compte LDAP disparu ⇒ Parti, en fermeture ⇒ Départ ; fin
  d'emploi passée ⇒ Parti, dans les trois mois ⇒ Départ ; fin d'appartenance dans les trois mois ⇒ Départ. La règle est
  partagée par Druid et `sync_tasks.cjs` (`scripts/lib/presence.mjs`). Mesuré sur la prod : 217 appartenances sur 8 583
  changent de présence, les effectifs de la bibliométrie passent de 5 356 à 5 219.
- **Confirmation au lieu de validation** : « Confirmée » / « À reconfirmer » (au-delà de 18 mois), avec la liste, la
  date et l'auteur, remplace « Validé » et « Périmé » dans la liste, l'en-tête de fiche et chaque appartenance ; le filtre
  Validation devient Confirmation (les anciennes valeurs d'URL restent lues).
- **Importer une liste fiable** (remplace « Importer une liste validée ») : sur l'appartenance du labo choisi, présent ⇒
  confirmation ; parti ⇒ fin d'appartenance (date de la ligne, sinon de la liste) ; départ ⇒ fin d'appartenance à la
  date de la ligne, obligatoire. Un présent dont la fin d'emploi est passée est signalé, avec une case décochée pour
  l'effacer.
- **Fiche** : « Confirmer l'appartenance » et « Déclarer un départ » (date exigée) remplacent « Valider la fiche ».
- **Imports de site et de tableur** : ils confirment les appartenances au lieu de valider les fiches.
- **Départs en lot** (tâches de parcours) : ils écrivent la fin d'appartenance, plus la fin d'emploi.
- **Doublons et fusions** : la ligne principale proposée est l'appartenance confirmée la plus récente. **Export ABES** :
  « fiches dont l'appartenance est confirmée ». **Revue LDAP** : plus de marque « validé ».
- **API** : `validation.validated` de `GET /api/v1/people` est désormais calculé (au moins une appartenance non terminée
  confirmée) ; plus rien n'écrit les colonnes `person.presence_*`, retirées dans une version ultérieure.
  `POST /api/v1/people/confirmations` accepte aussi `endDate` et `clearEmploymentEnd`.

### Migration
- Après le déploiement : `node scripts/migrations/017-departure-without-date.cjs` (depuis le répertoire des caches des
  jobs, simulation par défaut), puis avec `--apply`. Il ouvre une tâche « Départ annoncé sans date » pour chaque départ
  validé sans aucune date, que la nouvelle règle compte de nouveau présent (7 à Nantes). Idempotent.
- druid-biblio : les effectifs suivent la nouvelle présence au prochain ETL (fiches parties dans
  `effectifs_partis.csv`).

## [3.5.0] — 2026-12-11

### Ajouté
- **Valeurs hors référentiel** (lot 6 de la consolidation des valeurs) : onglet de **À traiter** qui recense les grades
  hors typologie, les libellés d'équipe qui ne nomment aucune équipe déclarée sous le labo et les labos sans équipe
  déclarée, avec le nombre de fiches et un lien vers la liste filtrée. Dans les filtres Grade et Équipe, ces valeurs
  sont en italique, « (hors référentiel) », après les autres ; le libellé d'un code de grade s'affiche au survol.
- **Reprise des équipes par table du labo** : `scripts/consolidate_values.ts --team-aliases=<fichier.json>` réécrit les
  libellés d'équipe qu'une table du labo nomme (`{ "<labo>": { "<libellé>": "<libellé à écrire>" } }` : « E1 - F Altare »
  → ALTARE, « 1 » → TH1, une seule graphie pour une équipe non déclarée) avant la résolution vers les équipes du labo,
  avec le lien `membership_team`. La table appartient à l'instance, pas au dépôt. Simulation par défaut.
- **Appartenances confirmées** (premier pas du retrait de la validation de présence) : une liste fiable confirme les
  appartenances qu'elle nomme (`membership.confirmed_on`, `confirmed_source`, `confirmed_by`). La confirmation borne
  les effectifs de la bibliométrie et l'export ABES ; elle ne fixe jamais la présence. Lecture :
  `affiliations[].confirmation` sur les fiches et `GET /api/v1/people` ; écriture : `POST /api/v1/people/confirmations`
  (`null` retire la confirmation), journalisée. Pendant la transition, valider une fiche depuis une liste confirme aussi
  l'appartenance de la ligne. Rien ne change encore à l'écran ni dans le calcul de la présence.

### Migration
- `20261212090000_membership_confirmation` ajoute les trois colonnes et recopie la validation de chaque personne
  validée sur ses appartenances non terminées (les 18 validations sans date reçoivent le 2026-06-18). Ajout seulement :
  la version précédente (3.4.0) tourne sur le schéma migré.

## [3.4.0] — 2026-12-11

### Modifié
- **Associé et invité deviennent des types d'appartenance**, comme dans le modèle CRISalid (`assoc_mmb`,
  `visit_mmb`) : les grades Chercheur_Asso et Chercheur_inv sortent de la typologie (avec Benevole et CREM, inutilisés ;
  ChC est lu Ch_CDD). Un grade « Chercheur associé » / « Chercheur invité » lu dans un fichier ou un site renseigne le
  type d'appartenance et aucun grade ; aucune source ne peut plus l'écrire comme grade.
- **Doctorants** : le grade `Doctorant` et le type d'emploi `DOCTORANT` se suivent (source `grade_rule`, en tête de
  l'ordre des deux champs). En cas de désaccord, le champ dont la source est la mieux classée l'emporte, le grade à
  égalité : un type d'emploi lu dans le LDAP n'est jamais remplacé à cause d'un grade de l'ancien chargement, ni
  l'inverse.
- **« Sans obligation de recherche »** : un associé ou un invité sans corps est décoché d'office ; la valeur suit
  aussi un changement du type d'appartenance.

### Retiré
- **Colonne `person.employment_type_label`** (ancien libellé RH `LIB_TYPE_EMPLOI`), plus lue ni écrite depuis la
  3.3.0 : supprimée de la base.

### Migration
- `20261211100000_associates_membership_type` retire les 5 grades de `ref_corps_grade` et place la source
  `grade_rule` en tête du grade et du type d'emploi. Puis lancer `scripts/consolidate_associates.ts` (simulation, puis
  `--apply`) : grade associé/invité → type d'appartenance principale, grade = corps connu sinon vide ; règle des
  doctorants et valeur « Sans obligation de recherche » recalculées. **Après** le déploiement de druid-biblio qui lit
  les associés dans le type d'appartenance.
- `20261211170000_drop_person_employment_type_label` supprime la colonne. **Faire une sauvegarde de la base avant** :
  les libellés ne sont gardés nulle part ailleurs (le retour arrière recrée la colonne vide). La version précédente
  (3.3.0) ne lit plus la colonne et tourne sur le schéma migré.

## [3.3.0] — 2026-12-10

### Ajouté
- **Aide : page « Obligation de recherche »** (Comprendre les données, FR et EN) : sens de la case, ordre des
  sources, valeur d'après le corps, « À vérifier », saisie en masse (action groupée, fichier de personnes, site),
  effets sur les alignements, les exports, le tableau de bord et la console ETL. Renvois depuis la fiche, la liste,
  l'alignement, l'export ABES, la console ETL, les effectifs, les sources des fiches, le glossaire et les Nouveautés.
  Documentation technique : règles 19-23 de `docs/domaines/annuaire.md`.

### Corrigé
- **Note de méthode des effectifs** (tableau de bord) : elle annonçait un ETP recherche par défaut de 0 pour le
  personnel d'appui ; les corps d'appui n'ont plus de valeur par défaut, et une fiche cochée « Sans obligation de
  recherche » compte pour 0.

### Retiré
- **Ancien libellé RH `LIB_TYPE_EMPLOI`** (colonne `person.employment_type_label`), reste de Grist qu'aucune source
  n'alimentait plus : la case « Sans obligation de recherche » le remplace. Il n'est plus lu nulle part : ni comme
  trace d'éméritat (les 92 fiches « EMERITE » de Nantes ont toutes un corps d'émérite), ni par la reprise
  `backfill_no_research_duty`, qui n'enregistre plus que la valeur d'après le corps. Les valeurs déjà reprises
  (source `legacy`) restent, au rang le plus bas, et s'annulent toujours avec leur lot d'import. Un instantané du
  journal des fusions qui porte encore le champ l'ignore à la restauration ; le chargement d'un document Grist ne
  l'importe plus. La colonne reste en base pendant cette version (règle « ajouter avant de retirer » : la version
  précédente la lit encore) ; elle sera supprimée par la version suivante.

## [3.2.0] — 2026-12-10

### Ajouté
- **Case « Sans obligation de recherche » sur la fiche** (carte Emploi) : cochée ou décochée à la main, elle
  l'emporte sur les imports ; la source de la valeur est affichée, avec le retour aux sources. Une valeur que personne
  n'a vérifiée (aucune source, ou seulement l'ancien libellé RH) porte la mention « À vérifier » et un bouton
  « Confirmer ».
- **Liste des chercheurs** : filtre « Obligation de recherche » (sans obligation, personnel de recherche, à vérifier)
  dans « Plus de filtres », et action groupée « Sans obligation de recherche » (cocher ou décocher la sélection, dans
  le périmètre de son labo pour un correspondant). Route `PATCH /api/v1/people/no-research-duty`.
- **« Sans obligation de recherche » dans les imports** : colonne optionnelle du fichier de personnes (« Sans
  obligation de recherche », « Personnel d'appui » ; oui / non, x, 1 / 0, colonne ajoutée au modèle) et champ
  optionnel `noResearchDuty` du document d'import de site (seulement quand le site le dit, jamais déduit de la
  catégorie du parseur). La valeur est enregistrée comme celle du fichier ou du site, dans le lot d'import
  (annulable), seulement quand elle est retenue à la revue : complément d'une case que personne n'a vérifiée,
  différence cochée, ou création. Une case cochée à la main reste ; la valeur contraire de l'import devient un
  conflit à revoir.
- **Exports** : colonne « Sans obligation de recherche » dans les exports CSV et Excel de la liste (pour écarter ces
  personnels, filtrer la liste avant d'exporter) ; option « Exclure les personnels sans obligation de recherche »
  de l'export ABES, cochée par défaut ; option de la console ETL qui les exclut des effectifs envoyés au tableau de
  bord d'une structure (décochée par défaut, prise en compte par druid-biblio à la synchronisation des effectifs).

### Modifié
- **Liste des chercheurs** : sous le nom, le corps et une pastille « Sans obligation de recherche » remplacent
  l'ancien libellé RH (`LIB_TYPE_EMPLOI`).
- **Pages d'alignement** : l'onglet « Sans obligation de recherche » (et l'estimation des groupes, y compris pour les
  instances SaaS) lit la case de la fiche au lieu de l'ancien libellé RH ; « Personnel de recherche » regroupe toutes
  les autres fiches hors doctorants.
- **Fiche PDF** : la ligne « Typologie » (ancien libellé RH) laisse place à « Sans obligation de recherche ».
- **Tableau de bord, onglet Chercheurs** : la carte « ETP recherche » indique le nombre de personnels de recherche
  sans ETP recherche, hors du taux (ingénieurs et techniciens dont la case n'est pas cochée et l'ETP pas saisi, que
  druid-biblio n'estime plus à 0).
- **Typologie des grades = nomenclature HCÉRES** (celle de cdb, qui lit la colonne `position` de people.csv),
  complétée des codes propres à Druid (Doctorant, Chercheur_Asso, Chercheur_inv, ChC, Benevole, CREM) : 80 codes
  au lieu de 59 dans le menu d'édition du grade. Nouveaux codes : ATER, Stag, PAR_CDD, PAR_CDI, Autre_PAR, EC_CDD,
  EC_CDI, Ch_CDD, Ch_CDI, CJC, Invité, PATP, Docteur, CBIB, CPAT, SAENES, ADAENES, ADMAENES, CS-CEA et codes CEA.
- **Codes locaux ramenés à la typologie** à chaque écriture : TCH/TCE → TECH, TSH → TEC, INGH → Igh, MAST → PAST ;
  CT.A/B/C, CDD, Autre_AP → PAR_CDD ; CDI.A/B/C, CDI, Cadre_* → PAR_CDI (la catégorie A/B/C n'est pas gardée) ;
  Ch_contractuel → Ch_CDD ; STAGIAIRE → Stag ; Apprenti → Autre_PAR.
- **LDAP** : un ATER est lu `ATER` (et non plus `ECC`) ; les fiches concernées changent à la prochaine
  synchronisation.

### Migration
- `20261210180000_ref_corps_grade_hceres` recharge `ref_corps_grade` depuis la typologie (l'ancien chargement Grist
  était décalé). Puis relancer `consolidate_values` (à blanc, puis `--apply`) pour reprendre les grades déjà en base.

## [3.1.0] — 2026-12-10

### Ajouté
- **Champ « Sans obligation de recherche »** (modèle seulement) : colonne `person.no_research_duty`, fusionnée par
  source comme le grade (fichier du labo et site avant la liste RH, puis le corps, puis l'ancien libellé RH), exposée
  par l'API (`employment.noResearchDuty`, provenance). La fiche, les imports et les pages d'alignement suivront. Il
  remplacera `LIB_TYPE_EMPLOI`.
- **« Sans obligation de recherche » d'après le corps** : à chaque changement du corps ou du type d'emploi (LDAP,
  import, fiche, fusion), la valeur par défaut suit : décochée pour les enseignants-chercheurs, chercheurs,
  post-docs, associés, doctorants et émérites, cochée pour les corps administratifs et de bibliothèque, aucune pour
  les ingénieurs, techniciens, PH, PRAG et contractuels sans corps (au labo de décider).
- **Reprise** `scripts/backfill_no_research_duty.ts` (simulation par défaut, `--apply`) : ancien libellé
  `LIB_TYPE_EMPLOI` et valeur d'après le corps, chacun dans un lot d'import annulable.

### Modifié
- **Pages d'alignement** : le groupe « Personnel » devient « Personnel de recherche », pour le distinguer des
  doctorants et du personnel sans obligation de recherche (onglet, fenêtre « Rechercher partout… », aide).
- **Grades et équipes écrits sous une seule forme** : tout grade enregistré (LDAP, imports, fiche, arbitrages) prend
  le code de la typologie, quelle que soit la graphie de la source (`DOCTORANT` → `Doctorant`, `pr1` → `PR`) ; une
  valeur hors typologie reste telle quelle au lieu d'être mise en majuscules. Un libellé d'équipe rattaché à une
  équipe du labo prend l'acronyme de cette équipe (saisie, imports, création d'une équipe). Les imports de fichier et
  de site ne signalent plus comme écart une autre graphie du même grade ou de la même équipe.

### Migration
- **Graphies des grades et des équipes** (`scripts/consolidate_values.ts`, à blanc par défaut, `--apply` pour
  écrire) : ramène les grades à leur code de la typologie (`DOCTORANT` → `Doctorant`, `POST-DOC` → `Post-doc`…) et
  les échelons à leur corps (`PR1` → `PR`, `MCFHC` → `MCF`…), dans chaque source et sur la fiche ; réécrit un libellé
  d'équipe avec l'acronyme de l'équipe qu'il désigne déjà (`CODEx` → `CODEX`). Une seule transaction, journalisée
  sous `job:consolidate_values`. À lancer une fois, hors release.

### Migration
- **Reprise « Sans obligation de recherche »**, après le déploiement : `node scripts/.build/backfill_no_research_duty.cjs`
  (simulation, chiffres exacts), puis avec `--apply`. Sur une copie de la prod de Nantes du 2026-12-10 : 15 s, 3 703
  valeurs de l'ancien libellé et 5 391 d'après le corps ; parmi les 8 073 membres actuels, 1 135 cochés, 5 341
  décochés par une source, 1 597 sans source. Rejouable ; chaque source s'annule depuis la liste des imports.

## [3.0.0] — 2026-12-10

### Retiré
- **Stockage Grist de l'annuaire** : l'annuaire est stocké dans PostgreSQL uniquement (serveur, jobs, Cloudflare).
  `DRUID_STORAGE` n'accepte plus que `postgres` (le serveur et les jobs refusent `grist` au démarrage), le validateur
  d'instance refuse `storage: grist`, et les Functions ne lisent plus `DRUID_STORAGE`. Seule la copie nocturne en
  lecture seule vers un document Grist demeure (`scripts/copy_pg_to_grist.ts`, variables `GRIST_COPY_*`).
- **Corrections d'axes du document Grist de Centrale** : routes `/api/v1/axis-corrections` et tableau de curation de
  l'onglet Axes retirés ; la curation passe par les revues d'axes (`axis_review`), en place depuis octobre.
- Proxy Grist du serveur de développement Vite.
- **Scripts ponctuels de l'époque Grist** : import Grist → PostgreSQL (`migrate_grist_to_pg`, `npm run
  migrate:grist-to-pg`), import des brèves (`import_newsletter`), migrations de données 001 et 002, scripts qui
  créaient ou corrigeaient des tables et des colonnes dans un document Grist (`add_*_columns`, `add_*_table(s)`,
  `fix_date_cells`, `migrate_fuzzy_dates`, `migrate_review_tables`), ainsi que le schéma Grist des tâches
  (`tasks_schema.cjs`).
- **Anciens noms des variables de la copie nocturne** : seules `GRIST_COPY_DOC_ID` / `GRIST_COPY_API_KEY` sont lues
  (par la copie, et par `deploy.sh` pour sauvegarder le document) ; `VITE_GRIST_DOC_ID` / `GRIST_API_KEY` ne servent
  plus de repli.
- **Grist dans l'interface et l'aide** : le lien « ouvrir dans Grist » de la fiche chercheur, les champs `gristDocId`,
  `gristPublicBaseUrl` et `gristUiUrl` des infos d'instance (`/api/me`, serveur et Cloudflare) et la variable de build
  `VITE_GRIST_DOC_ID` (`.env.production.local` n'est plus écrit) sont retirés. Les textes de l'interface et du centre
  d'aide ne présentent plus Grist comme l'annuaire ; seule la copie nocturne en lecture seule y est mentionnée.

### Modifié
- **Console ETL et runner SaaS** : l'acronyme de la structure dans l'annuaire est écrit dans la section `directory:`
  du `config.yaml` de druid-biblio (ex-`grist:`, encore lue par druid-biblio pendant une version) ; l'import du site
  d'un labo cite le skill renommé `sync-annuaire-site`.
- Le chargeur des graines (démos, jeux de test) passe de `lib/migration/` à `lib/seed/`, sans changement de
  comportement.

### Corrigé
- **Lettre d'information** : sur le serveur Node, la génération répondait 500 depuis le passage des brèves sur
  PostgreSQL (lecture de l'annuaire par un client Grist qui n'existait plus) ; elle lit l'annuaire dans PostgreSQL.

## [2.28.0] — 2026-12-09

### Ajouté
- **Supprimer une fiche** : bouton **Supprimer** en haut de la fiche d'une personne (administrateurs de
  l'établissement, stockage PostgreSQL), pour une fiche parasite ou créée par erreur. La personne et toutes ses
  appartenances sont retirées ; chaque appartenance est d'abord journalisée dans **À traiter › Fusions**, marquée
  « Fiche supprimée », d'où **Restaurer** la fait revenir (les appartenances d'une même fiche reviennent sur une seule
  personne). Route `POST /api/v1/people/<id>/deletion`, capacité `HAS_RECORD_DELETE`.

### Modifié
- **Plus aucune variable Grist nécessaire sur PostgreSQL** : `DRUID_STORAGE` vaut `postgres` par défaut (serveur,
  jobs, validateur d'instance) ; le périmètre d'un compte labo à la connexion, la rubrique « À traiter », les
  conflits d'import, les listes de pairs, « Mes rapports », l'export `structures.csv` et les mentions de la veille ne
  dépendent plus de `VITE_GRIST_DOC_ID` / `GRIST_API_KEY`. Les corrections d'axes du document Grist de Centrale ne
  sont plus lues (plus utilisées depuis octobre).

### Corrigé
- **Synchroniser › LDAP › Vérifier les existants** : « Appliquer » échouait (« Stockage de l'annuaire indisponible »)
  quand on l'envoyait juste après une synchronisation, pendant que le serveur enregistrait encore les valeurs LDAP
  dans les fiches (~40 s) : les deux écritures se bloquaient l'une l'autre (*deadlock* PostgreSQL). La synchronisation
  reste affichée « en cours » (« Enregistrement des valeurs LDAP dans les fiches… ») jusqu'à la fin de cet
  enregistrement, et « Appliquer » attend. Plus largement, une écriture interrompue par un *deadlock* est rejouée
  automatiquement (3 essais) ; si elle échoue encore, le message dit qu'une autre écriture est en cours et qu'il faut
  réessayer.
- **Synchroniser › LDAP › Rechercher les manquants** : une proposition dont l'uid est déjà porté par une fiche d'un
  **autre labo** faisait échouer tout l'ajout (« Une autre fiche porte déjà cette valeur ») : sur PostgreSQL, un uid
  appartient à une seule personne. Elle est maintenant signalée comme doublon (non cochée, ignorée à l'ajout), avec la
  marche à suivre : ajouter l'appartenance à la fiche existante, puis supprimer le doublon. Le bouton « Fusionner »
  reste réservé aux doublons du même labo.

### Migration
- **Variables de la copie nocturne vers Grist** : renommer `VITE_GRIST_DOC_ID` → `GRIST_COPY_DOC_ID` et
  `GRIST_API_KEY` → `GRIST_COPY_API_KEY` dans `.env` (lus par `copy_pg_to_grist` et par la sauvegarde `.grist` de
  `deploy.sh` ; les anciens noms restent lus pendant cette version), puis retirer `GRIST_EXTRA_DOC_IDS`. Dans
  `instance.json` (cible docker) : `"storage": "postgres"`, bloc `grist` sans `extraDocIds`, secret
  `GRIST_COPY_API_KEY` à la place de `GRIST_API_KEY`.

## [2.27.0] — 2026-12-08

### Modifié
- **À traiter › Tâches — assignation** : la personne assignée se choisit dans un menu déroulant limité aux
  administrateurs (membres du groupe Keycloak `<établissement>/admin`, prénom, nom et identifiant), dans la création
  comme dans le détail d'une tâche ; le serveur refuse une autre valeur. Une ancienne assignation à un non-admin reste
  affichée, signalée « pas administrateur ». Sans compte de service Keycloak (ou Keycloak injoignable), le champ libre
  revient.
- **Présence des fiches validées** : une personne validée « Présent » passe d'elle-même en **Départ** ou **Parti**
  quand un départ est constaté après la validation (compte LDAP en fermeture ou disparu, fin d'emploi passée ou dans
  les 3 mois) ; une personne validée « Départ » passe en **Parti** de la même façon. Une fin d'emploi antérieure à la
  date de validation ne compte pas (contrat prolongé). La pastille **Validé — conflit** et l'arbitrage du « Statut
  validé » dans Synchroniser › LDAP disparaissent : il n'y a plus de fiche à revalider comme partie. La pastille
  **Validation dépassée** signale ces fiches (survol : présence validée et source). Les tâches automatiques suivent
  la même règle.
- **Personnels internes** : le raccourci de la liste (et le préréglage de l'export ABES) compte aussi les personnes
  **sur le départ** de l'établissement, encore dans l'unité ; le chiffre clé **Présents** (Personnel, tableau de bord ›
  Effectifs › Annuaire) les inclut aussi (« dont N en départ »).

## [2.26.0] — 2026-12-07

### Ajouté
- **À traiter › Tâches — filtre par labo** : liste des labos qui ont des tâches, avec le nombre de tâches ouvertes de
  chacun ; « Sans labo » regroupe les fiches sans labo (ou au labo `zzz`). Les compteurs, le filtre par type et les
  actions en lot (départs, fusions en série) suivent le labo choisi. Le filtre est gardé dans l'URL (`taskLab=`) pour
  partager la liste d'un labo.

### Modifié
- **Sources des champs fusionnés** (fiche, À traiter › Conflits de sources, Administration › Sources des fiches) :
  les sources « IdRef » et « Copie Grist de MM/AAAA » (copie datée de l'ancien annuaire Grist, code `grist_AAAA_MM`)
  ont un libellé ; elles s'affichaient sous leur code.
- **À traiter › Conflits d'annuaire** : le nom du chercheur ouvre sa fiche dans un nouvel onglet ; les conflits restent
  à l'écran.

### Corrigé
- **Fiche chercheur — « Sources » des identifiants** : la liste s'ouvre dans une fenêtre centrée ; la pop-up ancrée
  dans la colonne des identifiants débordait, était rognée et pouvait passer sous les blocs voisins.
- **Script de release `deploy.sh prod`** : il sortait en erreur (code 141) juste après la bascule, en lisant la
  rubrique « Migration » du CHANGELOG (`git show | awk` interrompu, SIGPIPE sous `pipefail`) ; le rappel des opérations
  de données et le ménage des anciennes images ne tournaient donc jamais. Le ménage ne casse plus non plus s'il n'y a
  aucune image versionnée.
- **Fusion de deux fiches** : quand un seul des deux comptes LDAP est actif (l'autre en fermeture, par exemple
  l'ancien compte étudiant ou post-doc d'une personne devenue personnel), la fusion propose par défaut les valeurs de
  la fiche au compte actif, validation comprise. Avant, la validation la plus récente l'emportait, souvent le
  « Départ » posé sur l'ancien compte, qui écrasait aussi le type d'emploi et la fin d'emploi.

## [2.25.1] — 2026-11-28

Version 2.25.0 complétée par une PR fusionnée après son tag (la 2.25.0 n'a pas été mise en production).

### Modifié
- **À traiter — statuts incohérents et identifiants suspects** : la détection nocturne ne signale plus, et ferme
  d'elle-même avec le motif, une fiche close qu'ORCID seul montre encore en poste quand une source fiable confirme le
  départ (liste fiabilisée, compte LDAP fermé ou en fermeture : c'est le profil ORCID qui n'est pas à jour), ni des
  identifiants « jamais affiliés à l'établissement » pour une personne employée par un autre établissement. Les deux
  règles sont sautées si le cache LDAP ou la table des employeurs est illisible.

## [2.25.0] — 2026-11-28

### Ajouté
- **Identifiants modifiés dans SoVisu+ repris dans Druid** (CRISalid, PostgreSQL) : le consommateur
  `scripts/graph_consume.ts` lit la file `druid-person-actions` du bus et applique à la fiche les retraits et ajouts
  faits par les chercheurs et les bibliothécaires dans SoVisu+ : un identifiant retiré est écarté (plus reproposé par
  les alignements), un ORCID ou un IdHAL authentifié devient principal, un ajout ne remplace jamais une autre valeur.
  Les cas à trancher deviennent des tâches « À traiter » (identifiant retiré, remplacé, différent de la fiche, porté
  par deux personnes). Chaque message est journalisé (`inbound_graph_action`) ; `DRUID_GRAPH_INBOUND=off|dry-run|on`,
  désactivé par défaut. Le publieur des retraits ne propose plus de retirer du graphe une valeur posée par SoVisu+.
- **Rapprochement nocturne avec SoVisu+** : `scripts/graph_reconcile_sovisuplus.ts` relit la table des actions de
  SoVisu+ (rôle en lecture seule, `SOVISUPLUS_DATABASE_URL`) et rejoue, par le même code que le consommateur, les
  retraits et ajouts d'identifiants que le bus n'a pas livrés à Druid (messages perdus par SoVisu+, consommateur
  arrêté) ; une action dépassée par une action plus récente déjà traitée sur le même identifiant n'est pas rejouée.
  Refus net si la table de SoVisu+ change de forme. Premier passage = rattrapage depuis la montée en CRISalid 1.7.
- **Identifiants modifiés dans SoVisu+ : écrans et aide.** Dans la fiche, une pastille signale un identifiant
  authentifié par le chercheur, saisi ou retiré dans SoVisu+ (date au survol) ; le panneau **Sources** nomme SoVisu+.
  **Administration** : bloc « Identifiants modifiés dans SoVisu+ » (actions appliquées, tâches à trancher, échecs,
  dernières actions reçues, part rejouée la nuit, actions lues en essai). Aide « Identifiants modifiés dans SoVisu+ »
  (FR/EN).
- **Appartenance principale choisie dans la fiche** : dans la carte « Appartenances & historique », un clic sur la pastille grise
  d'une appartenance en fait la principale ; les autres deviennent secondaires, ou historiques une fois leur date de
  fin passée, à l'enregistrement.
- **Tâche « Annuaire — appartenances à qualifier »** (règle nocturne `appartenance_a_qualifier`) : une personne dont
  les appartenances ne sont pas qualifiées (plusieurs lignes sans principale) ; la tâche porte le panneau de
  qualification (ligne principale, simultanées, successives, à revoir) et, pour deux lignes, l'assistant de fusion.
- **À traiter › Tâches — actions en lot** : filtre par type de tâche (avec le nombre de tâches ouvertes) ; bouton
  « Départs en lot » qui propose, pour chaque départ confirmé ou déclaré dans ORCID, la fin d'emploi suggérée par le
  parcours (même date que le bouton de la fiche), à cocher puis reporter : chaque fiche est enregistrée comme depuis le
  formulaire et sa tâche passe en « fait » ; bouton « Fusionner en série » qui ouvre l'assistant de fusion sur chaque
  doublon « même personne », l'un après l'autre (chaque fusion reste relue et confirmée, « Passer » ouvre la suivante).

### Modifié
- **À traiter — tâches « Employeur à renseigner »** (créées par la migration 002 de la 1.6.0) : la détection nocturne
  les ferme d'elle-même (« résolue auto », motif au fil de la tâche) quand la fiche n'a pas d'uid LDAP (`ext_` ou
  vide) — Druid la compte déjà externe sans employeur —, quand un employeur est saisi, quand la personne est validée
  partie ou quand la fiche a disparu. Nouvelle règle `employeur_a_renseigner`, qui ne crée ni ne rouvre aucune tâche.
- **À traiter — départs et doctorants** : la détection nocturne ne signale plus, et ferme d'elle-même (« résolue
  auto », motif au fil de la tâche), les tâches de départ (`parcours_depart_*`) et « doctorant ayant soutenu » d'une
  personne que Druid compte déjà partie ou sur le départ (compte LDAP disparu ou en fermeture, dates de fin, présence
  validée) ; un départ vu dans les seules publications cède devant un compte LDAP actif de l'établissement. Les deux
  règles sont sautées si le cache LDAP ou la table des employeurs est illisible.
- **Création d'une fiche pour un uid déjà présent** (PostgreSQL) : la nouvelle appartenance est qualifiée aussitôt —
  l'appartenance existante devient principale, la nouvelle secondaire (historique si elle est close) — au lieu de
  laisser deux fiches à qualifier. Hors du périmètre de l'auteur, ou si plusieurs appartenances sont déjà en suspens,
  rien n'est fixé et la règle `appartenance_a_qualifier` en fait une tâche.

### Corrigé
- **Fiche — identifiants changés pendant l'édition** (PostgreSQL) : enregistrer une fiche ouverte avant qu'un
  identifiant ne change ailleurs (retrait ou ajout dans SoVisu+, job d'alignement, autre gestionnaire) ne remet plus
  l'ancienne valeur ni ne l'écarte comme un retrait manuel : un identifiant que la personne n'a pas touché dans le
  formulaire garde sa valeur du moment ; celui qu'elle a modifié s'applique comme avant.

### Retiré
- **Onglet « À traiter › Doublons »** : sur PostgreSQL un uid est unique et il ne restait aucun groupe à traiter. Le
  journal des fusions (avec « Restaurer ») passe dans un onglet **Fusions**, présent sur toutes les instances ; les
  anciens liens `?tab=doublons` ouvrent l'onglet Tâches.

### Migration
- `20261128150000_inbound_graph_action` (dbmate) : journal des messages reçus ; origine `sovisuplus` dans
  `graph_identifier_state`.
- `20261128170000_inbound_graph_action_channel` (dbmate) : canal de réception (`bus` ou `reconcile`) des messages.
- **Mise en service du retour SoVisu+** (hors image) : le consommateur et le rapprochement sont désactivés par
  défaut (`DRUID_GRAPH_INBOUND=off`). Service compose `druid-graph-consume`, rôle en lecture seule sur la table
  `Action` de SoVisu+ et job de nuit : procédure dans druid-internal `docs/plan-retour-identifiants-sovisuplus.md`
  (lots 3 et 5), `dry-run` d'abord.

## [2.24.0] — 2026-11-27

### Ajouté
- **Administration › Sources des fiches** (PostgreSQL, droit établissement) : l'ordre de confiance des sources (LDAP,
  fichier RH, annuaire partenaire, site, fichier d'un labo…) se règle champ par champ ; un aperçu indique combien de
  fiches changeraient (avec des exemples), l'enregistrement les recalcule et entre au journal. Profils de départ « avec
  LDAP » et « sans LDAP », export JSON. Un ordre réglé n'est plus modifié par les migrations (`customized`). Aide
  « Régler l'ordre des sources des fiches ».

### Migration
- `20261128090000_field_source_priority_audit` (dbmate) : journal d'audit sur `field_source_priority`.

## [2.23.0] — 2026-11-27

### Ajouté
- **Identifiants écartés** (PostgreSQL ; À traiter › Conflits de sources) : une valeur retirée dans la fiche n'est
  plus réécrite par un import ni par un traitement automatique ; si une source la rapporte, elle est seulement notée et
  la fiche listée, comme une valeur écartée lors d'une revue d'alignement mais encore affichée (2 IdRef à Nantes).
  Choix : la garder écartée, ou l'accepter. Un réimport du même fichier ne relance pas un conflit tranché.
- **Provenance des identifiants** (PostgreSQL) : chaque ORCID, IdRef, IdHAL, IdHAL_i, Scopus et A-id OpenAlex garde
  la source qui l'a apporté (alignement, import, fiche, traitement automatique), son auteur et sa date ; bouton
  **Sources** dans la carte des identifiants de la fiche. Un identifiant **retiré dans la fiche** devient un « Rejeté »
  pour l'alignement de sa source : `sync_openalex` (vérification et passe ORCID) et `sync_hal` ne le réécrivent plus.
  Une application en lot de propositions d'alignement n'écarte rien (elle doit pouvoir être corrigée par un passage
  suivant).
  Ressaisir dans la fiche une valeur écartée lève le rejet.

### Migration
- `20261127090000_person_identifier_source` (dbmate) : table `person_identifier_source`, reprise des identifiants
  actuels en source `legacy` (24 129 à Nantes).

## [2.22.0] — 2026-11-25

### Ajouté
- **Employeur et dates d'emploi fusionnés par source** (PostgreSQL), comme l'état civil : une correction dans la fiche
  l'emporte sur les imports, une source qui change ensuite lève un conflit, étiquette de provenance et panneau des
  sources (noms des établissements). La fin d'emploi LDAP (« datefin ») devient une source, pour un employeur interne
  et quand le LDAP en donne une : la revue LDAP ne la propose plus. Les imports de fichier et de site enregistrent
  l'employeur qu'ils donnent.

### Migration
- `20261126150000_merge_employer_employment_dates` (dbmate) : rangs des sources pour `employer_id`,
  `employment_start`, `employment_end`, reprise des valeurs actuelles (à Nantes : 3 employeurs et 5 débuts d'emploi en
  correction manuelle, 222 fins d'emploi issues de la revue LDAP). **Après le déploiement : relancer la synchronisation
  LDAP** (une seule fin d'emploi nouvelle attendue à Nantes).

## [2.21.0] — 2026-11-25

### Ajouté
- **Civilité et type d'emploi fusionnés par source** (PostgreSQL), comme la date de naissance et le grade : le LDAP
  devient une source (plus de surcouche à l'affichage ni de verrou du type d'emploi), une valeur saisie dans la fiche
  devient une correction qui l'emporte, avec l'étiquette de provenance, le panneau des sources, les conflits de sources
  et le verrou des changements simultanés. Type d'emploi LDAP non repris pour un employeur externe ; les imports de
  site et de fichier enregistrent le type d'emploi des fiches qu'ils créent.
- **Annuler un import** (PostgreSQL ; À traiter › Conflits de sources › Imports récents, administrateurs) : chaque
  import de fichier ou de site enregistre son lot, et les valeurs qu'il apporte à la date de naissance et au grade le
  référencent. « Annuler les valeurs de cet import » les retire et recalcule les fiches ; les fiches, appartenances et
  identifiants créés par l'import restent.
- Tâches : la tâche **« Passer à l'uid LDAP »** repère aussi les fiches restées sur un **compte étudiant** (uid
  `E…U`) dont le n° agent est celui d'un compte personnel qu'aucune fiche ne porte : étudiant ou doctorant devenu
  personnel, que Druid affichait parti à la fermeture du compte étudiant. Après la bascule, la tâche de suivi SoVisu+
  est ouverte pour tout ancien uid, plus seulement pour les `ext_`.

### Corrigé
- **Fusion de doublons et fusion par source** (PostgreSQL) : quand la fiche absorbée était une autre personne, ses
  valeurs par source (date de naissance, grade), corrections manuelles comprises, disparaissaient avec elle. Elles
  passent désormais sur la personne gardée ; une correction de la fiche absorbée devient la source « Fiche fusionnée »,
  et un conflit de sources quand elle contredit une correction de la fiche gardée. Une fusion annulée recrée la personne
  avec des valeurs `legacy` (plus de correction manuelle implicite).

### Migration
- `20261125150000_import_batch_kind` (dbmate) : `import_batch.kind` (`arbitration` par défaut pour les lots existants,
  `import` pour les imports), `created_by`, `undone_at`, `undone_by` ; index sur `person_field_value.import_batch_id`.
  Les écrans d'arbitrage ne listent que les lots `arbitration`.
- `20261126090000_merge_civility_employment_type` (dbmate) : rangs des sources pour `civility` et `employment_type`,
  reprise des valeurs actuelles (27 civilités et 1 type d'emploi en correction manuelle à Nantes). **Après le
  déploiement : relancer la synchronisation LDAP** pour enregistrer les valeurs LDAP de ces deux champs.

## [2.20.0] — 2026-11-25

### Ajouté
- **Sources d'une valeur dans la fiche** (date de naissance, grade ; PostgreSQL) : un clic sur l'étiquette de provenance
  montre ce que dit chaque source (valeur, date, écart) ; sur une valeur corrigée, **Revenir aux sources** retire la
  correction depuis la fiche (droit d'écriture sur la fiche).

### Modifié
- **Changements simultanés de la date de naissance ou du grade** (D7) : la fiche renvoie la valeur qu'elle a lue. Si
  la valeur a changé entre-temps (synchronisation LDAP, autre gestionnaire), un champ laissé tel quel garde la valeur à
  jour au lieu de la remettre comme « correction », et une saisie par-dessus est refusée (409, fiche à recharger).

## [2.19.1] — 2026-11-25

### Corrigé
- **Étiquette de provenance absente de la fiche (2.19.0)** : la date de naissance et le grade n'affichaient ni leur
  source (LDAP, Fichier RH, Corrigée…) ni « À revoir », le schéma de la fiche ne déclarant pas ce champ. La fusion, les
  corrections et « À traiter › Conflits de sources » n'étaient pas touchés.

### Migration
- Aucune nouvelle migration. Une instance encore en 2.18.x (la 2.19.0 n'a pas été mise en production à Nantes) reçoit
  celles de la 2.19.0 : les appliquer (`druid-migrate`) **avant** de démarrer la nouvelle image, puis relancer la
  synchronisation LDAP et vérifier « À traiter › Conflits de sources » (voir 2.19.0).

## [2.19.0] — 2026-11-25

### Ajouté
- **Date de naissance et grade fusionnés par source** (PostgreSQL), sur le principe du module de fusion CRISalid-labo :
  chaque source (LDAP, fichier RH, annuaire partenaire, site du labo, fichier d'un labo) garde sa propre valeur
  (`person_field_value`), et la fiche affiche celle de la source la plus fiable (`field_source_priority`), avec une
  étiquette (LDAP, Fichier RH, Site du labo, Corrigée…). Ces champs restent modifiables : une valeur saisie devient une
  correction qui l'emporte sur le LDAP et les imports, et un réimport ne l'écrase plus ; réenregistrer sans changement
  n'en crée pas. Les valeurs LDAP sont enregistrées comme source après chaque synchronisation LDAP (grade non repris
  pour un employeur externe) ; les imports de fichier et de site enregistrent le grade lu, et une ligne cochée contre
  une source plus fiable devient une correction.
- **À traiter › Conflits de sources** : les corrections qu'une source contredit depuis leur saisie, avec trois choix
  (garder la correction, revenir aux sources, autre valeur). Aide « Lire une fiche » et « Tâches à traiter » à jour.

### Modifié
- Sur PostgreSQL, la revue LDAP ne propose plus la date de naissance ni le grade (la synchronisation les enregistre
  comme source), et ces champs ne sont plus verrouillés par le LDAP dans la fiche. Une date de naissance illisible est
  refusée (400) au lieu d'effacer le champ. Grist inchangé.

### Corrigé
- **Identifiants OpenAlex incomplets sur quelques fiches (PostgreSQL)** : pour une personne qui avait plusieurs lignes
  dans Grist, la migration gardait dans `person.extra.OpenAlex_ids` la cellule de sa ligne principale, et la liste
  comme la fiche affichaient cette copie partielle au lieu des A-ids réunis de toutes ses lignes (4 au lieu de 5 sur
  une fiche de Nantes). L'alignement OpenAlex, qui complète la liste lue sur la fiche, aurait pu effacer les A-ids
  manquants. La liste et la fiche lisent désormais `person_identifier` seulement ; l'enregistrement de
  `OpenAlex_ids` et la migration Grist → PostgreSQL ne recréent plus cette copie.

### Migration
- `20261120150000_person_extra_openalex_list.sql` : retire `OpenAlex_ids` de `person.extra` (3 fiches à Nantes).
  Rien à restaurer au retour arrière : les A-ids sont dans `person_identifier`.
- `20261121150000_person_field_value` puis `20261124150000_field_value_wiring` (dbmate, `druid-migrate`) : créent
  `person_field_value` et `field_source_priority` (rang unique par champ, colonne `customized` pour les réglages d'une
  instance), reprennent les valeurs actuelles (`seed_person_field_value`) et retirent `observed_at` du journal d'audit
  (une confirmation de source n'est pas un changement). Reprise : la dernière écriture de chaque valeur dans le journal
  d'audit décide de sa source, d'après la ligne datée qu'elle a ajoutée aux commentaires de la fiche (`MAJ LDAP` →
  `ldap`, `Arbitrage DRPI` → `hr_file`, autre arbitrage → `partner_directory`, `Fusion` → `legacy`) ; une écriture en
  lot (autre fiche du même auteur à moins de 2 s) ou technique → `legacy` ; sinon une saisie dans la fiche →
  correction manuelle (34 à Nantes). Les valeurs reprises de Grist passent en `legacy`, au dernier rang.
- **Après le déploiement en prod : relancer la synchronisation LDAP** (Synchroniser › LDAP) pour enregistrer les
  valeurs LDAP ; jusque-là, la fiche montre les valeurs stockées sans la surcouche LDAP. Puis vérifier
  « À traiter › Conflits de sources » (au plus 34 corrections reprises peuvent y apparaître).

## [2.18.0] — 2026-11-20

### Ajouté
- **Import de chercheurs depuis un fichier** (Synchroniser › « Importer des chercheurs depuis un fichier », droit
  établissement) : CSV (`;` ou `,`) ou XLSX, modèle téléchargeable, en-têtes reconnus en français et en anglais.
  Les lignes d'une même personne sont regroupées (deux labos = une fiche à deux appartenances) ; rapprochement par
  uid, e-mail, ORCID, IdRef ou IdHAL, puis par nom dans le labo ; une fiche trouvée reçoit des compléments (cochés),
  des différences (décochées) et les appartenances manquantes ; les équipes inconnues sont proposées à la création.
  Moteur `lib/directory/peopleImport.ts`, routes `POST /api/v1/people-imports/preview|apply`.
- **Identifiants OpenAlex sur la fiche chercheur** : ligne « OA » sous Scopus (une puce par A-id d'`OpenAlex_ids`,
  la première étant la principale, puis `openalex_author_id` s'il n'y figure pas, marqué ✓), en lecture seule.
- **Offre hébergée** (instances SaaS uniquement, sans effet sur Nantes) : premier tableau de bord lancé par
  l'établissement après l'alignement, avec sa progression ; collaborations rapportées aux labos de l'établissement ;
  « Mon établissement » (comptes, invitations, demandes d'accès) ; offres avec fonctions verrouillées, demandes de
  devis et bandeau d'essai ; clés API de l'établissement (modèle de langue, Elsevier) testées à la saisie ; export
  et suppression des données d'un établissement ; e-mails sur l'échec d'un job ou l'inactivité ; console
  d'exploitation (établissements, offre, suspension, relance de job, impersonation) ; liens vers les conditions
  d'utilisation et la politique de confidentialité sur le portail.

### Modifié
- **Assistant conversationnel (CRISalid 1.7)** : `/api/chat` relaie la question à l'API de chat des agents CRISalid
  (`CRISALID_CHAT_API_URL`, modèle `CHAT_MODEL`, défaut `generic_agent`) avec le jeton Keycloak de l'utilisateur,
  gardé en session et rafraîchi au besoin ; l'ancien serveur pipelines (`PIPELINES_URL`, `PIPELINES_API_KEY`) n'est
  plus utilisé. Session Keycloak expirée : le widget demande de recharger la page.
- **Fiche chercheur** : « État civil » et « Emploi & contrat » empilés dans la colonne de droite, grilles plus
  compactes, pour ne plus laisser de grand vide à côté de la carte des identifiants.
- **Messages sans « Grist »** : sur une instance PostgreSQL, les messages, info-bulles et erreurs d'API parlent de
  « l'Annuaire » au lieu de Grist (le lien vers le document Grist et les erreurs de configuration Grist restent, ils
  ne s'affichent que sur une instance Grist).
- **Appartenances multiples sans uid (PostgreSQL)** : les lignes de l'annuaire sont regroupées par uid, sinon par
  personne ; une appartenance peut s'ajouter à une fiche sans uid. Sans effet attendu sur Nantes (chaque ligne Grist
  sans uid y est devenue une personne distincte à la migration).
- **Aide en ligne** : les pages de l'offre hébergée sont retirées de l'aide publique (brouillons), l'onglet
  « Mon établissement » n'a plus de bouton d'aide.
- Dépendances : Lingui 5 → 6 (identifiants des messages recalculés, `@lingui/message-utils` déclaré), `vite` ≥ 6.3,
  `fast-xml-parser` 5.12.0, `hono` 4.13.16.

### Migration
- Nantes : `druid/druid.yaml` doit définir `CRISALID_CHAT_API_URL=http://crisalid-agents-chat-api:9100` et
  `CHAT_MODEL=generic_agent` (à la place de `PIPELINES_URL` / `PIPELINES_API_KEY`), et le client Keycloak `druid`
  porter le scope `crisalid-agents-audience`. Déjà en place depuis la montée CRISalid 1.7 du 2026-11-13.
- Offre hébergée : migrations de la base de contrôle `db/saas/migrations/20261109120000_quote_request.sql` à
  `20261111090000_inactivity_notice.sql` (aucune migration de la base d'une instance).

## [2.17.1] — 2026-11-09

### Corrigé
- **Alignement des identifiants, IdRef (moteur Qualinka)** : une fiche dont l'IdRef a été renseigné après la
  recherche ne montre plus les candidats IdRef de cette recherche (cas « ambigu » tranché à la main). Les autres
  sources ignoraient déjà ces fiches ; la vérification des IdRef existants passe par le mode « Vérifier ».

## [2.17.0] — 2026-11-09

### Modifié
- **Date de naissance imprécise** : la fiche accepte une date de naissance à l'année (`1980`) ou au mois
  (`1980-06`), comme les dates d'emploi (même champ `FuzzyDateInput`, `lib/dates.ts`). Une date incompatible avec
  celle du LDAP (`1981` contre `1980-05-01`) reste signalée par la tâche « uid LDAP disponible » ; une année ou un
  mois compatible ne l'est plus. L'âge du tableau de bord et l'export ABES ne lisaient déjà que l'année.

### Migration
- `20261109090000_person_birth_fuzzy.sql` : `person.birth_date` passe du type `date` au domaine `fuzzy_date`
  (texte `AAAA`, `AAAA-MM` ou `AAAA-MM-JJ`) ; les dates existantes gardent leur valeur `AAAA-MM-JJ`. Le retour
  arrière ramène une date imprécise à son premier jour : à faire avant de revenir à une version antérieure, qui
  n'afficherait pas une date imprécise et l'effacerait à l'enregistrement de la fiche.
- Instance encore sur Grist : `scripts/migrate_fuzzy_dates.cjs` passe aussi `DATE_DE_NAISSANCE_JJ_MM_AAAA` en
  Texte (dry-run puis `--apply`). Tant qu'elle reste en Date, une année ou un mois est enregistré au premier jour.

## [2.16.0] — 2026-11-04

### Ajouté
- **Filtre « Équipe » dans la liste du personnel**, à côté de « Labo » : équipes du rattachement principal
  (`lib/teamFilter.ts`), options restreintes aux labos sélectionnés, valeur « Non renseigné », paramètre d'URL
  `team`. Masqué quand aucune fiche ne porte d'équipe. Permet de sélectionner toute une équipe d'un coup pour
  l'ajouter à un groupe (demande IMN, équipe PCM, 2026-10-23).
- **Démo publique : onglet « Structures » de l'alignement des identifiants garni.** Le seed de la démo écrit désormais
  des identifiants fictifs pour les trois labos (RNSR, ROR, HAL, collection HAL, OpenAlex, IdRef) et les candidats qu'un
  passage du job d'alignement aurait laissés : candidats forts atteints par les passerelles, ambiguïté entre deux
  notices IdRef, notices à arbitrer, RNSR confirmé contredit par le registre, recherches sans résultat, type jamais
  cherché (`lib/migration/demoStructureIds.ts`). Les valeurs ne peuvent désigner aucune notice réelle (RNSR en « 0000… »,
  ROR hors alphabet, HAL à neuf chiffres, PPN à clé fausse) et sont projetées sur les fiches des structures.
- **Vue « Objectifs de développement durable » › bloc « Face au groupe de pairs »** (druid-internal
  `docs/plan-odd-sdg.md`, lot 3) : part de chaque ODD dans le corpus local rapportée à sa part chez les universités
  choisies dans la vue Benchmark (même sélection), ODD des pairs lus sur OpenAlex par `POST /api/benchmark/sdg-distribution`
  (relais vers druid-biblio, cache de 180 jours, 15 établissements au plus). Instances reliées à druid-biblio seulement.

### Corrigé
- **« À traiter » et « Nouveau » visibles par tous les super admins** dans l'en-tête du personnel : ces deux boutons
  exigeaient aussi le rôle realm `admin`, que le groupe `/NantesUniversite/admin` ne donne pas, si bien que ses membres
  n'atteignaient ni les tâches ni la création de fiche. Le menu « Synchroniser » garde sa condition.
- **`esbuild` déclaré en devDependency.** Une vingtaine de scripts npm (`build:server`, `build:saas`, `build:seed`…) et
  `scripts/functions_pg_bundle.cjs` l'appellent, mais il n'était présent qu'en dépendance transitive de `vite` 6 et de
  `@lingui/cli`. Vite 8 ne l'embarque plus (tests en échec « Cannot find module 'esbuild' » sur la PR Dependabot #220) :
  la déclaration explicite rend le build indépendant de ce détail. Version inchangée (0.25.12).

### Modifié
- **Serveur Node passé à Express 5** (4.22 → 5.3, `server.cjs`). Les quatre routes à joker adoptent la syntaxe de
  path-to-regexp 8 (`/api/v1/*splat`, `/api/grist/*splat`, `/api/reports/*splat`, page de l'application `/{*splat}`) et un
  petit middleware redonne à `req.body` sa valeur `{}` d'Express 4 quand aucun analyseur n'a lu la requête. Comportement
  inchangé pour les clients ; les erreurs des gestionnaires asynchrones remontent désormais d'elles-mêmes au gestionnaire
  d'erreurs JSON.

### Sécurité
- **Image Docker construite avec la dernière base Node.js.** `deploy.sh` ajoute `--pull` au `docker build` : la base
  `node:24-slim` est rafraîchie à chaque release au lieu de réutiliser la copie en cache sur le serveur (Nantes tournait
  en Node 24.21.0 alors que 24.22.2 corrige les avis de sécurité CERTFR-2026-AVI-1367). Un correctif Node.js
  s'applique donc par une simple release, et `CONTRIBUTING.md` le documente.
- **Dépendances corrigées (21 alertes Dependabot, 2026-11-02).** Mise à jour des lockfiles seuls, sans changement de
  `package.json` : `dompurify` 3.4.16 → 3.4.17 (tiré par `jspdf`, export PDF ; GHSA-cg2g-xh64-v4q7 critique,
  GHSA-mrv2-3pqr-j5jr, GHSA-c6gr-qvv4-5v3f), `vite` 6.4.1 → 6.4.5 (outil de build, hors image de production ;
  11 avis dont lecture de fichiers arbitraires par le serveur de dev et failles de `launch-editor`), et dans le centre
  d'aide `vite` 8.3.0 → 8.3.5 et `undici` 8.11.0 → 8.12.3 (dénis de service ; GHSA-xjj6-f33q-929c, GHSA-qq8j-7v2v-3rwp,
  GHSA-4qv8-2p9j-2685). Aucun de ces paquets n'est exposé par l'application servie : `dompurify` n'est utilisé qu'à
  l'export PDF côté navigateur, `vite`/`undici` au build et en développement.

## [2.15.0] — 2026-10-22

### Ajouté
- **Vue « Objectifs de développement durable »** (famille Pilotage, après les axes stratégiques ; druid-internal
  `docs/plan-odd-sdg.md`, lot 1) : les 17 ODD de l'ONU qu'OpenAlex attribue à chaque publication (champ
  `sustainable_development_goals`, exporté par druid-biblio depuis le 2026-10-22 sous `sdgs[]`). Chiffres clés
  (publications avec un ODD, ODD couverts, ODD principal, ODD par publication), répartition par ODD aux couleurs
  officielles, évolution annuelle et part étiquetée par année, ODD par labo ou équipe (effectifs ou parts), tableau
  accès ouvert / FWCI / top 10 % / international par ODD, case « hors ODD 3 ». Rebonds vers la liste des publications
  (nouveau filtre « Objectif de développement durable » : un ODD, avec / sans ODD ; colonne `sdgs` du CSV), quatre
  graphiques dans les intégrations et dans « Mes rapports » (`sdg-repartition`, `sdg-evolution`, `sdg-couverture`,
  `sdg-equipes`). La vue reste masquée tant que l'export de la structure ne porte aucun ODD.
- **Portail SaaS : bouton « Réessayer »** sur la page de construction quand le provisionnement d'un tenant a échoué
  (`POST /start/api/tenants/:slug/retry`, propriétaire seulement, refusé si une construction est déjà en file ou en
  cours) ; le seed de l'annuaire tolère une reprise (établissement déjà créé conservé).
- **Démo publique à jour des fonctionnalités récentes** (https://druid-demo.pages.dev) : les instances Cloudflare sur
  PostgreSQL servent désormais les routes des **appels à projets** (`/api/calls/*`, `/api/researchers/:key/calls`),
  des **thèses** (`/api/researchers/:key/theses`, `by-row`) et, quand leurs tableaux de bord embarquent le réseau de
  cosignatures de l'établissement (`features.network` dans `instance.json`, fichier `dashboard-data/network.json`
  version 5 de druid-biblio), celles du **réseau inter-labos et des binômes** (`/api/network/*`,
  `/api/researchers/:key/pairs` : onglet Réseau en mode inter-labos, sous-onglet Binômes avec les rapprochements
  suggérés, bloc « Binômes de recherche » de la fiche). Capacités `HAS_CALLS` (stockage PostgreSQL) et
  `HAS_NETWORK_API` (feature `network`) renvoyées par `/api/me` des Functions. Les données fictives de la démo
  s'enrichissent en conséquence (`lib/migration/demoExtras.ts`, chargées par le seed à chaque déploiement) : douze
  appels (clusters Horizon Europe, ERC Starting / Consolidator avec leur fenêtre de thèse, MSCA, axes ANR, un appel
  régional saisi à la main) appariés aux chercheurs avec leurs propres publications pour preuves, candidats par étape
  de carrière, thèse de chaque chercheur, quelques avis ; `network.json` fictif (binômes entre labos et entre pôles,
  références communes, citations directes) ; dates de la veille et des mentions rafraîchies. Sur une instance sans la
  feature ou sans PostgreSQL, ces routes répondent 404 / 501 et le front masque les vues, comme avant.

### Corrigé
- **Provisionnement d'un tenant SaaS sur une base dont le schéma `public` est vide** (Clever Cloud) : la version de
  l'annuaire était lue par deux requêtes SQL brutes sur `audit_log`, non qualifiées par le schéma du tenant ; le
  premier enregistrement de l'annuaire échouait (« relation "audit_log" does not exist ») et le tenant restait en
  `provisioning`. Lecture par le query builder (qualifiée) ; la CI rejoue les tests multi-tenants sur une base vierge.
- **`sslmode=require` sur une base managée** : node-postgres (serveur, runner, CLI des tenants) le lisait comme
  `verify-full` et refusait le certificat auto-signé de Clever Cloud (« self-signed certificate ») ; `sslmode` suit
  désormais la sémantique libpq (`require`/`prefer` = TLS sans vérification du certificat, `disable` = sans TLS,
  modes vérifiants inchangés), comme dbmate.

### Ajouté
- **Runner de jobs du SaaS** (druid-internal `docs/plan-druid-saas.md`, lot 3) : sur un déploiement multi-tenant,
  les alignements des personnes (`people.align` : scripts `sync_*.cjs` lancés par le runner sur le schéma du tenant,
  `DRUID_DATABASE_SCHEMA`, caches dans la table `align_cache` du tenant servis à `/<source>_align_cache.json`), la
  construction des tableaux de bord (`etl.build` : configuration druid-biblio par labo d'après les identifiants
  confirmés, ETL par labo, exports sur R2 servis à `/dashboard-data/*`) et l'alignement des structures sont des jobs
  de `saas.job` (`POST /api/jobs`, `GET /api/jobs/:id`, `POST /api/jobs/:id/cancel`) ; les routes
  `/api/align/*`, `/api/sync-idref-*` et `/api/structures-align/*` existent en Functions avec le même contrat que
  `server.cjs` (409 quand un run est en cours, « Stop » = fin du processus fils), `HAS_SERVER_JOBS` vaut vrai sur un
  tenant. Un job en cours par tenant, rafraîchissement planifié selon l'offre (fenêtre nocturne), alerte
  e-mail après deux échecs consécutifs, clés du client (Scopus…) chiffrées dans `saas.tenant_secret`.
- **Références communes à l'écran** (druid-internal `docs/plan-binomes-citations.md`, lot 3) : dans les rapprochements
  suggérés et le bloc « Binômes de recherche » de la fiche, chaque ligne dit « N références communes », affiche à la
  demande les trois plus rares avec leur titre lu sur OpenAlex, et « A cite déjà n publications de B » ; classements
  « Références communes seules » et « Citations directes seules », colonnes CSV, aide fr/en.
- **Binômes suggérés par les citations** (druid-internal `docs/plan-binomes-citations.md`, lot 2) : quand le
  `network.json` de druid-biblio porte les références citées (version 5), les rapprochements suggérés ajoutent deux
  signaux explicables — les références communes (couplage bibliographique, pondéré par la rareté de chaque référence,
  classement `signal=coupling`) et la citation directe (`cites`, publications de l'un citées par l'autre). Poids par
  défaut 2 : 1 : 0,5 : 1 d'après le rétro-test ; la réponse de l'API porte `references`, `coupling`, `sharedRefs` et
  `cites` par suggestion (affichage au lot 3).
- **Identifiants des structures et leur alignement** (stockage PostgreSQL) : chaque laboratoire ou équipe porte ses
  identifiants dans une table dédiée (`structure_identifier`, multivaluée : RNSR, ROR, structures HAL, collection HAL,
  OpenAlex, IdRef, Wikidata, ISNI, UAI, SIRET, GRID, affiliation Scopus) avec statut, source et date de vérification ;
  les colonnes et champs V2 (`ror`, `nns`, `idref`, `hal_collection`, `uai`, `isni`, `wikidata`, `scopus`,
  `hal_struct_ids`, `openalex_ids`) en sont la projection, toujours lue par les exports. Nouvel onglet **Structures** de
  la page Alignement : une ligne par structure, une colonne par identifiant, candidats avec preuves (notice, sigle,
  numéro d'unité, ville, tutelles, nombre de travaux, passerelles), validation en masse des candidats forts, refus avec
  motif (plus jamais proposé), saisie manuelle, conflits quand une notice confirmée a disparu, est fermée ou est
  contredite. Le job `scripts/align_structures.ts` lit RNSR, ROR, AuréHAL (structures et collections), OpenAlex, IdRef et
  Wikidata, **passerelles d'abord** (une valeur atteinte par deux chemins est forte) puis recherche par nom ; lancé
  depuis la page (`/api/structures-align/*`) ou en cron. Onglet **Identifiants** de la fiche structure refait sur ce
  modèle. Routes `/api/v1/structures/alignment`, `/api/v1/structures/<id>/identifiers`, et
  `/api/v1/structures/identifiers` (identifiants confirmés de toutes les structures, lisible par jeton de service pour
  le back-end bibliométrique). Sur un déploiement multi-établissements, le provisionnement d'un tenant met en file un
  job `structures.align` : les identifiants de ses laboratoires découlent du RNSR saisi au portail. Druid-internal
  `docs/plan-druid-saas.md`, lot 4.

### Migration
- `20261021140000_structure_identifiers.sql` : tables `structure_identifier`, `structure_alignment_candidate`,
  `structure_alignment_search`, reprise des identifiants déjà saisis (source `migration`). Puis
  `node scripts/.build/align_structures.cjs --mode=search` pour une première passe.
- **Déploiement multi-établissements (plan de contrôle)** : un déploiement Cloudflare qui lie la base de contrôle
  (`SAAS_HYPERDRIVE`) sert, en plus des instances déclarées au build, les **tenants** inscrits dans le schéma `saas`
  (tables `tenant`, `tenant_host`, `member`, `plan`, `magic_link`, `session`, `job`, `tenant_secret`,
  `db/saas/migrations`) : chaque établissement a son propre schéma PostgreSQL (`t_<slug>`, migré depuis
  `db/migrations` par `scripts/saas/tenant_db.ts` — `create`, `migrate-all`, `list`, `drop`), résolu à l'exécution par
  le nom d'hôte, sans build. Connexion par **lien magique** (`/auth/login`, `/api/auth/request`, `/api/auth/verify`,
  `/auth/logout`, e-mail Resend), session par cookie propre au tenant ; droits d'après le rôle du membre
  (`owner`, `admin`, `viewer`, `lab`), capacités d'après le plan (`trial`, `team`, `complete`) et les réglages du tenant ;
  `/api/me` renvoie un bloc `tenant`. Isolation vérifiée par les tests d'intégration (`saasTenants`, `saasFunctions`).
  Druid-internal `docs/plan-druid-saas.md`, lot 1 a-c et e.
- **Portail « Créer mon Druid »** (`/start` sur l'hôte `SAAS_PORTAL_HOST`) : connexion par lien magique, assistant en
  trois étapes — établissement cherché dans ROR (UAI, SIRET, IdRef, Wikidata et identifiant OpenAlex retrouvés pour un
  établissement français), structures de recherche prélistées depuis le RNSR par l'UAI de l'établissement (cases à
  cocher, ajout à la main), adresse `<slug>.<domaine>` et domaine des e-mails — puis page de construction et ouverture
  du nouveau Druid sur son hôte. Un seul essai par établissement (ROR), avec demande d'accès pour les suivants.
  **Runner de jobs** (`scripts/saas/runner.ts`) : traite `tenant.provision` (schéma migré, établissement et structures
  écrits par les commandes de l'annuaire, route Cloudflare de l'hôte, e-mail « votre Druid est prêt »). Lot 2.

### Modifié
- **Fiche chercheur › « Identité numérique »** (ex-« Présence médiatique ») : la carte garde les comptes et profils
  publics déclarés (réseaux sociaux, CV, profils académiques) ; le bloc « Dernières mentions du laboratoire » et la
  note sur les mentions individuelles sont retirés — les mentions dans les médias se consultent dans le tableau de
  bord (Veille › Médias). Toutes les instances.
- `README.md` : description du stockage PostgreSQL (le document Grist n'est plus la source de vérité), des
  fonctionnalités livrées depuis la version 2.0 (appels à projets, binômes, thèses, identifiants des structures,
  déploiement multi-établissements) et des variables d'environnement actuelles.
- Entrée de menu « Alignement des identifiants » (ex-« Alignement des identifiants chercheurs ») : la page porte
  désormais les personnes et les structures.

### Corrigé
- **Création d'une structure ou d'un établissement employeur sur une instance Cloudflare PostgreSQL** : la commande
  lisait le dépôt (pool de connexions) à l'intérieur de sa transaction ; avec une seule connexion par requête
  (Hyperdrive), la requête attendait indéfiniment. Les lectures précèdent maintenant la transaction.

### Migration
- `20261021090000_audit_row_search_path_current.sql` : `audit_row()` fige son `search_path` sur celui de sa création
  (`FROM CURRENT`, `public` sur une base mono-établissement) au lieu de `public` en dur, pour que chaque schéma de
  tenant journalise dans son propre `audit_log`. Sans reprise de données.

## [2.14.0] — 2026-10-20

### Ajouté
- **Fiche chercheur › Binômes de recherche** : en bas de la fiche d'un chercheur du réseau de l'université, ses
  coauteurs les plus fréquents en cartes (photo de la fiche, labo, publications communes, tendance, sujets principaux
  des publications communes ; filtres autres labos / autres pôles) et ses rapprochements suggérés des cinq dernières
  années en pile de cartes à juger une à une (glisser à droite = pertinent, à gauche = non pertinent, ou boutons
  pertinent / déjà en contact / non pertinent / annuler), avec les mêmes avis que le sous-onglet Binômes. Route
  `GET /api/researchers/:key/pairs` (droit sur un labo du chercheur, ou le chercheur lui-même).

### Modifié
- **Partenariats › Binômes › Rapprochements suggérés** : la proximité thématique compare les sujets (*topics*)
  OpenAlex des chercheurs au lieu de leurs sous-disciplines quand le réseau les contient (`network.json` version 4 de
  druid-biblio, seuil de similarité 0,1 ; sous-disciplines sinon). Les sujets communs sont nommés sur chaque ligne et
  dans l'export CSV (`shared_topics`). Rétro-test 2020-2022 → 2023-2026 : 15 % des 100 premières suggestions sont
  devenues des binômes, 10 % entre pôles (6 % avec les sous-disciplines).
- **Partenariats › Binômes** : la vue « Rapprochements suggérés » est gardée dans l'adresse (`view=suggested`) ; un
  lien partagé ou un rechargement de la page y ramène directement.

## [2.13.0] — 2026-10-20

### Ajouté
- **Partenariats › Binômes › Rapprochements suggérés › avis** : boutons « Pertinent », « Déjà en contact », « Non
  pertinent » sur chaque suggestion (un avis par personne et par paire, le dernier compte, second clic = retrait),
  nombre d'avis de tous les utilisateurs, suggestions écartées par soi rangées à part (case pour les réafficher),
  export CSV de tous les avis (droit établissement). La paire est identifiée par la fiche Druid des chercheurs (ou
  leur nom), stable d'une régénération du réseau à l'autre. Routes `POST /api/network/:slug/suggestions/feedback`
  et `GET /api/network/suggestions/feedback.csv` ; PostgreSQL seulement.

### Migration
- `20261020140000_collab_pair_feedback.sql` : table `collab_pair_feedback`, aucune reprise de données. À appliquer avec
  les migrations (`druid-migrate`) ; sur druid-test aussi.

## [2.12.0] — 2026-10-20

### Ajouté
- **Tableau de bord › Partenariats › Binômes** : les paires de chercheurs qui cosignent déjà, sur tout le réseau de
  l'université (un pôle voit ses binômes avec tous les labos). Filtres : labos différents, pôles différents ou
  couple de pôles, profils disciplinaires éloignés (distance entre les profils de disciplines OpenAlex, hors
  publications communes), appartenance d'après l'annuaire (membres, associés, labo déduit des seules publications),
  doctorants, grandes collaborations, minimum de publications communes. Pour chaque binôme : publications communes
  sur la période, part dans la production de chacun, tendance (nouveau, en hausse, stable, en sommeil), distance,
  sous-disciplines dominantes ; clic ⇒ publications communes. Lien depuis les sous-onglets « Au sein de la
  structure » et « Nantes Université ». Route `GET /api/network/:slug/pairs` ; absent sans `HAS_NETWORK_API`
  (Cloudflare). La distance et les appartenances demandent un `network.json` v3 (druid-biblio).
- **Partenariats › Binômes** : chiffres clés (binômes actifs, nouveaux, en sommeil, entre pôles, à profils éloignés,
  part des chercheurs de la structure engagés dans un binôme et dans un binôme entre pôles), cartes de chaleur des
  binômes par couple de pôles et par couple de labos (une case compte des binômes, pas des publications ; clic ⇒ le
  tableau ne liste que ce couple de labos), export CSV du tableau et page d'aide « Repérer les binômes de
  chercheurs ».
- **Partenariats › Binômes › Rapprochements suggérés** : chercheurs de labos différents qui n'ont jamais cosigné,
  classés par leurs coauteurs communs (Adamic-Adar, les plus spécifiques nommés) et la proximité de leurs
  sous-disciplines OpenAlex (atténuée pour les petits profils), 5 suggestions par chercheur au plus, doctorants exclus
  par défaut, mêmes filtres et mêmes droits que les binômes observés, export CSV. Route
  `GET /api/network/:slug/suggestions` (`suggestPairs` de `co_network.cjs`). Rétro-test 2020-2022 → 2023-2026 :
  environ une des 100 premières suggestions sur six a donné une publication commune (0,027 % au hasard).
- **Mes rapports › binômes de chercheurs** : les cartes de chaleur des binômes (par couple de pôles, par couple de
  labos) s'ajoutent à un rapport depuis le sous-onglet (bouton « Ajouter à un rapport », avec ses filtres) ou depuis
  l'éditeur ; nouveaux blocs « Chiffres clés — binômes de chercheurs » et tableau « Binômes de chercheurs ». Ces blocs
  lisent la route authentifiée `/api/network/:slug/pairs` : le rapport charge leurs données comme celles des
  structures (une requête par jeu d'options), puis l'aperçu et le PDF s'en servent. Ils n'ont pas de lien public
  (ni bouton « Partager », ni lien « version interactive » dans le PDF), ignorent les filtres de publications du
  rapport et ne sont pas proposés sans `HAS_NETWORK_API`.

### Corrigé
- **Mes rapports** : les libellés des réglages des blocs (seuil de conformité, nombre d'éléments, publications min.)
  et « Section sans titre » / « Texte vide » restaient en anglais dans l'interface française.

## [2.11.1] — 2026-10-20

### Modifié
- **Mise en production (`deploy.sh prod`)** : la base PostgreSQL de l'instance est sauvegardée avant la bascule
  (`pg_dump -Fc` dans le conteneur `DB_CONTAINER`, fichier `db-<horodatage>-before-<tag>.dump` dans `BACKUP_DIR`) et
  le dump est vérifié par `pg_restore -l` ; le déploiement s'arrête si l'un ou l'autre échoue. Les dumps sont purgés
  avec les autres sauvegardes (`KEEP_BACKUPS`). Jusqu'ici, seul le document Grist était sauvegardé.

### Corrigé
- **Journal d'audit (PostgreSQL)** : une mise à jour qui ne change que des colonnes de suivi (`updated_at`,
  `verified_at` des tâches revérifiées chaque nuit, `checked_at` d'un identifiant) n'écrit plus de ligne, pas plus
  qu'une fiche enregistrée sans changement. Mesuré à Nantes du 9 au 19 octobre : environ 70 % des lignes du journal
  (10 566 revérifications de tâches, soit 22 Mo sur 33, et 1 906 enregistrements sans changement). Les changements
  réels restent journalisés à l'identique, colonnes de suivi comprises dans leurs images.

### Migration
- `20261019150000_audit_skip_bookkeeping.sql` : nouvelle version de la fonction `audit_row()`, sans reprise de
  données (les lignes déjà écrites restent). À appliquer avec les migrations (`druid-migrate` à Nantes, job `migrate`
  du workflow `centrale-db` pour Centrale, hors des heures d'usage).
- Réglage d'instance `DB_CONTAINER` (et au besoin `DB_NAME`, `DB_USER`) à ajouter à la configuration de déploiement
  avant la mise en production ; sans lui, la base n'est pas sauvegardée par `deploy.sh`.

## [2.11.0] — 2026-10-19

### Ajouté
- **Import d'un annuaire de site — équipes et type d'appartenance** : le fichier `druid-site-import` peut déclarer les
  équipes (ou thèmes) du labo (`teams` : acronyme, nom, description, page) ; celles qui manquent sous le labo sont
  proposées à la création (cochées), créées avant les fiches. Chaque personne peut porter son type d'appartenance
  (`membershipType` : membre statutaire, associé, invité…), proposé en complément ou en différence comme les autres
  champs et écrit à la création. Les libellés d'équipe du site sans équipe correspondante sont signalés. Champs
  facultatifs : les fichiers existants restent valides.
- **Nouvelle équipe sur PostgreSQL** : à sa création, une équipe est reliée aux appartenances de son labo qui portent
  déjà son libellé (`membership_team`), sans réenregistrer chaque fiche.

### Modifié
- **Instances Cloudflare sur PostgreSQL — newsletter et veille** : la génération des brèves
  (`/api/newsletter/generate`) écrit dans `newsletter_item` par le store des publications de l'instance au lieu de la
  table Grist `Newsletter` ; la veille (`/api/news/:slug`) et les posts LinkedIn (`/api/newsletter/post`) lisent
  l'Annuaire de la base. Une instance en `storage: "postgres"` peut donc garder `features.newsletter` (Centrale,
  lot 10 d du plan de migration). Chaque route libère sa connexion à la base une fois la réponse construite.

## [2.10.0] — 2026-10-19

### Ajouté
- **Appels à projets — « Mon projet »** : un chercheur décrit un projet (français ou anglais) et l'assistant présente
  les appels ouverts ou annoncés qui lui correspondent, tous programmes confondus (Europe, ANR, France 2030, appels
  saisis à la main), avec l'échéance, le lien vers la page et une phrase sur l'adéquation (rapprochement lointain
  signalé). Le modèle ILaaS écrit 6 requêtes (anglais et français), comparées par similarité bge-m3 aux passages des
  appels (résumé, objectifs, périmètre ; fusion des rangs), puis présente 5 appels au plus parmi les 12 plus proches.
  Vue « Mon projet » de l'onglet et onglet du même nom dans l'assistant (`openChat`) ; route
  `POST /api/calls/project-chat` (SSE, comme l'aide), capacité `HAS_CALLS_CHAT`. Vecteurs dans la table
  `call_passage`, écrits par `scripts/embed_calls.ts` (passage revectorisé seulement si son texte ou le modèle change,
  passages des appels clos supprimés). Lot 7 du plan `plan-funding-calls.md`.
- **Fiche chercheur — carte « Appels à projets »** : les appels où l'appariement a retenu la personne (force,
  justification, publications, boutons d'avis ; appels clos masqués par défaut) et, pour le droit établissement
  seulement, les appels réservés à une étape de carrière où sa date de thèse la rend éligible ou à vérifier (fenêtre
  de l'appel, thèse de la fiche). Mêmes règles de visibilité que l'onglet (un droit labo voit les fiches de ses labos,
  le chercheur la sienne). Route `/api/researchers/:key/calls` ; carte masquée quand il n'y a rien. Lot 7 du plan
  `plan-funding-calls.md`.
- **Fiche chercheur — IdHAL_i secondaires** : sous l'IdHAL_i, un champ « Autres IdHAL_i (non moissonnés) » garde les
  autres personnes HAL du chercheur (un même chercheur en a souvent plusieurs, avec ou sans IdHAL), avec un lien vers
  leurs dépôts et un bouton « définir comme principal » qui échange un secondaire avec le principal. Seul l'IdHAL_i
  principal part dans people.csv (`idhali`) et est moissonné par CRISalid. PostgreSQL : lignes `idhal_i` sans
  `is_primary` ; Grist : colonne `IdHAL_i_secondaires`, écrite seulement si le document l'a. Les fusions de fiches
  font l'union des secondaires, et la tâche « identifiants partagés » voit aussi un IdHAL_i secondaire porté par une
  autre fiche. Premier lot de l'alignement des IdHAL_i (plan `plan-alignement-idhal-i.md`).

### Modifié
- **Alignement des identifiants — HAL multivalué** (vue unifiée) : chaque personne HAL forte d'un chercheur est
  cochable (une ligne par personne, comme OpenAlex) et les autres candidats s'arbitrent par cases à cocher. La
  première personne cochée devient l'IdHAL_i principal (avec son IdHAL et ses ORCID / IdRef), les suivantes des
  IdHAL_i secondaires ; une pastille « principal » / « secondaire » le montre avant d'appliquer. En vérification, les
  IdHAL_i secondaires proposés par le script apparaissent à cocher. L'écriture n'écrase jamais : un IdHAL_i principal
  déjà présent reste principal, la personne cochée devient secondaire. Lot 3 du plan `plan-alignement-idhal-i.md`.
- **Alignement HAL — personnes HAL sans IdHAL** (`scripts/sync_hal.cjs`) : un candidat est désormais une personne HAL
  (IdHAL_i), avec ou sans IdHAL, et plus seulement un IdHAL. Recherche : fiches sans IdHAL ni IdHAL_i ; plusieurs
  personnes fortes du même chercheur sont gardées ensemble, la principale choisie par IdHAL, puis dépôts sur le site,
  puis dépôts. Une personne qui porte l'ORCID ou l'IdRef de la fiche, au nom concordant et sans suspicion, est écrite
  directement (IdHAL_i, IdHAL_i secondaires, IdHAL s'il existe). Vérification : fiches avec IdHAL ou IdHAL_i ; propose
  des IdHAL_i secondaires (même ORCID / IdRef, ou même nom avec des dépôts sur le site, jamais au-dessus de « moyen »).
  Nouveau signal d'identité mêlée : la forme auteur qui rattache la fiche appartient aussi à une autre personne HAL.
  Liste noire `Alignement_HAL` indexée par l'IdHAL_i. Lot 2 du plan `plan-alignement-idhal-i.md`.

### Migration
- `20261017120000_hal_candidate_person.sql` : les décisions HAL (`alignment_candidate`, source `hal`) passent de
  l'IdHAL à l'IdHAL_i comme clé (2 lignes en prod Nantes). À appliquer avec les migrations (`druid-migrate`).
- Instances sur Grist (Centrale) : avant de remplir des IdHAL_i secondaires, créer la colonne avec
  `node scripts/add_align_columns.cjs --apply` (sur PostgreSQL, rien à faire pour ce champ).
- `20261017150000_call_passage.sql` (« Mon projet ») : passages vectorisés des appels ouverts. Variables
  `EMBEDDING_API_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_API_MODEL` (service bge-m3 des agents CRISalid) dans
  l'environnement du service druid ; sans elles l'assistant reste masqué. Première vectorisation
  `node scripts/.build/embed_calls.cjs` (≈ 3 min pour 342 appels, 2 041 passages), puis job ofelia après la collecte.

## [2.9.0] — 2026-10-17

### Ajouté
- **À traiter — doctorants ayant soutenu leur thèse** : nouvelle règle `doctorant_these` de la détection nocturne
  (`scripts/sync_tasks.cjs`, instances PostgreSQL) : une fiche encore « doctorant » (type d'emploi ou grade) dont l'IdRef
  porte une thèse soutenue sur theses.fr donne une tâche « Doctorant ayant soutenu sa thèse : mettre à jour le statut »
  (fermée seule quand la fiche ne dit plus « doctorant » ou que la personne est validée partie) ; une thèse de plus de
  six ans donne plutôt « Doctorant avec une thèse ancienne sur son IdRef : homonyme ? » (lien vers theses.fr). Les
  thèses sont lues par la table `Theses` de la façade PostgreSQL des jobs (`person_thesis`).
- **Appels à projets — appels saisis à la main** (Administration › Appels à projets, droit établissement) : les appels
  qu'aucun collecteur ne lit (Région, fondations, labex, autres opérateurs de France 2030, appels internes…) s'ajoutent
  depuis l'adresse de leur page, leur PDF, une page enregistrée (intranet) ou leur texte collé ; le serveur lit le texte
  et le modèle de langue de l'instance (ILaaS) propose intitulé, financeur, programme, dates, objectifs, périmètre,
  éligibilité et budget, que la personne relit avant d'enregistrer. Un appel reste « à valider » jusqu'à sa validation ;
  seuls les appels validés apparaissent dans l'onglet,
  même avant tout appariement (le filtre « avec chercheurs » ne les masque pas). Financeurs et programmes (source `manual`) sont créés à la volée
  et réutilisés par leur nom ; les doublons d'adresse sont signalés. Import d'un catalogue CSV ou Excel (aperçu puis
  import, une colonne « Référence » pour mettre à jour) et de l'export RTF d'une recherche ResearchConnect (un appel par
  fiche, source `researchconnect`). L'adresse lue doit être un site public (garde contre les adresses internes).

### Migration
- `20261017090000_call_manual.sql` : colonnes `added_by`, `reviewed_by`, `reviewed_at` de `funding_call` (appels saisis
  à la main). Aucune reprise de données.

## [2.8.1] — 2026-10-16

### Corrigé
- **Fiche chercheur — thèse d'une fiche sans uid** : la thèse lue sur theses.fr ne s'affichait que pour les fiches
  ayant un uid d'annuaire ; une fiche sans uid (identifiant `ext_…`) la retrouve maintenant par sa ligne d'annuaire
  (`/api/researchers/by-row/:rowId/theses`), comme la vue Candidats.

## [2.8.0] — 2026-10-16

### Ajouté
- **Collecte des appels de l'ANR** (druid-internal `docs/plan-funding-calls.md`, lot 4) :
  `scripts/.build/collect_calls.cjs --source=anr` lit la liste des appels ouverts ou annoncés d'anr.fr et la page de
  chacun (titre, état pré-annonce / ouvert / clos, dates de la frise, texte), pour deux programmes : **ANR — Appels
  spécifiques** (partenariats européens, réseaux…) et **France 2030** (PEPR, AMI opérés par l'ANR) ; un appel qui
  quitte la liste passe à clos. **AAPG** : les axes de recherche de la dernière édition publiée (57 en 2027) sont lus
  dans le PDF du texte de l'appel (description, mots-clés, panels ERC, ODD) et deviennent chacun un appel du programme
  `anr-aapg`, rangé par domaine disciplinaire (nouveau filtre « Domaine » de l'onglet), gardé après la clôture jusqu'à
  l'édition suivante. Nouvelle dépendance `unpdf` (pdf.js, sans dépendance système). L'import des rapports
  d'appariement ne relit plus le portail Funding & Tenders pour un programme qui n'en vient pas, et traduit le résumé
  (en anglais) d'un appel en français, auparavant laissé en anglais.
- **Thèse de doctorat des chercheurs** (druid-internal `docs/plan-funding-calls.md`, lot 5) :
  `scripts/.build/sync_theses.cjs` lit sur theses.fr, par l'IdRef de chaque fiche, les thèses dont la personne est
  l'auteur (NNT, titre, date de soutenance, établissement, discipline, statut soutenue / en cours) ; une fiche est
  revérifiée après 180 jours ou quand son IdRef change. Tables `person_thesis` et `person_thesis_check` (migration
  `20261016200000_person_thesis.sql`, PostgreSQL seulement) ; la fiche chercheur affiche la thèse sous la ligne HDR
  (lien vers theses.fr). La date de la thèse sert à l'éligibilité aux dispositifs jeunes chercheurs.
- **Candidats aux appels réservés par étape de carrière** (même lot, décision D5) : `scripts/.build/compute_eligibility.cjs`
  lit la règle de chaque appel ouvert ou à venir dans son texte collecté — fenêtre de soutenance de la thèse des ERC
  Starting et Consolidator, propre à chaque édition (2027 : StG = thèse de 2017 à 2026, CoG = de 2012 à 2021) — et
  classe les chercheurs présents ayant une thèse soutenue : éligible, à vérifier (date connue à l'année à une borne,
  ou thèse juste avant la fenêtre, que l'ERC prolonge pour maternité, congé parental, maladie, service national,
  formation clinique), les non-éligibles n'étant pas gardés. Vue **Candidats** de l'onglet Appels à projets, réservée
  au droit établissement : règle et phrase de l'appel, filtres verdict et grade, lien vers la fiche, export CSV.
  Migration `20261016210000_call_eligibility.sql` (`call_eligibility_rule`, `call_eligibility`).

### Migration
- `20261016200000_person_thesis.sql` : tables `person_thesis` et `person_thesis_check` (thèses lues sur theses.fr).
- `20261016210000_call_eligibility.sql` : tables `call_eligibility_rule` et `call_eligibility` (candidats).
- Instances PostgreSQL, dans l'ordre : sauvegarde de la base (`deploy.sh` ne sauvegarde que le document Grist), puis
  `druid-migrate` ; première collecte ANR
  `docker exec -e NODE_USE_ENV_PROXY=1 crisalid-druid-1 node scripts/.build/collect_calls.cjs --source=anr` (sortie par
  le proxy obligatoire : en accès direct, le pare-feu du réseau intercepte le TLS d'anr.fr) ; première synchronisation
  des thèses `docker exec -e NODE_USE_ENV_PROXY=1 crisalid-druid-1 node scripts/.build/sync_theses.cjs` (≈ 1 h pour
  5 000 fiches à IdRef) ; puis le calcul des candidats
  `docker exec crisalid-druid-1 node scripts/.build/compute_eligibility.cjs`.
- Jobs ofelia à déclarer (snippets dans druid-internal `docs/plan-funding-calls.md`) : `druid-calls-collect-anr`
  (hebdomadaire, `--source=anr`), `druid-theses-sync` (hebdomadaire), `druid-calls-eligibility` (nocturne, après la
  collecte des appels).
- Appariement des appels ANR thématiques : `export_calls.cjs --programme=anr-specific` / `france-2030`, run TRM, puis
  `import_calls.cjs --programme=…` (le titre n'est plus relu sur le portail Funding & Tenders pour ces programmes).

## [2.7.0] — 2026-10-16

### Ajouté
- **Appariement de tous les programmes du portail** (druid-internal `docs/plan-funding-calls.md`, lot 3) :
  `scripts/.build/export_calls.cjs --programme=<id> --out=<dossier>` écrit les appels ouverts ou à venir d'un programme
  (EIC, MSCA, missions, ERC…), un fichier par sous-ensemble, au format des topics de crisalid-agents
  (`topic_researcher_match.py --topics-file`) ; les rapports se réimportent par `import_calls.cjs --programme=<id>`.
- **Export des graphiques en SVG, en PDF vectoriel et de leurs données en CSV** : le bouton de téléchargement de
  chaque graphique du tableau de bord ouvre un menu PNG / SVG / PDF / CSV. SVG et PDF rejouent le graphique affiché
  (légende, zoom, disposition d'un réseau) dans une instance ECharts SVG hors écran, le PDF par svg2pdf.js avec les
  polices de la charte ; le CSV (`;`, virgule décimale, BOM) est relu dans l'option ECharts (`lib/chartExport.ts` :
  catégories × séries, nom / valeur, cellules de heatmap, points de carte, nœuds + liens, niveaux d'un sunburst,
  indicateurs d'un radar), proposé aussi sur les graphiques intégrés (`/embed`), journalisé comme les autres exports.
- **Collecte des appels du portail Funding & Tenders** (druid-internal `docs/plan-funding-calls.md`, lot 2) :
  `scripts/.build/collect_calls.cjs --source=ft-portal` lit en flux le fichier de référence public du portail (tous les
  topics, 130 Mo) et le texte de chaque topic nouveau ou modifié (objectifs, périmètre, budget, dates), pour les
  programmes actifs : Horizon Europe (clusters), ERC, MSCA, EIC, missions, infrastructures, Widening ; Euratom, Digital
  Europe, LIFE, FED, EU4Health, CEF, Erasmus+, Europe créative, CERV, écosystèmes d'innovation et entreprises communes
  déclarés mais inactifs. Migration `20261016090000_call_collections.sql` (journal `call_collection`,
  `funding_programme.last_collected_at`). **Administration › Appels à projets** (droit établissement, capacité
  `HAS_CALLS`) : programmes par financeur, activation, nombre d'appels et d'appariements, dernière collecte, journal
  des collectes. Le job nocturne est à déclarer dans ofelia (voir le plan).

### Modifié
- **Import des rapports d'appariement** : un appel collecté sur son portail garde ses textes, son sous-ensemble et
  sa classification ; le rapport n'apporte que son résumé (dont la traduction est refaite s'il change) et les
  appariements.
- **Appels à projets (ex-« Appels européens »)** : l'onglet du tableau de bord devient générique pour accueillir tous les
  guichets de financement (druid-internal `docs/plan-funding-calls.md`, lot 1) — modèle financeur → programme → appel →
  appariement (tables `funder`, `funding_programme`, `funding_call`, `call_match_run`, `call_match`, `call_feedback` à la
  place des `eu_*`), filtres par financeur, programme et sous-ensemble (cluster, axe, panel), routes `/api/calls/*`,
  clé d'onglet `calls` (les liens `?tab=eu-calls` sont redirigés). Le script d'import s'appelle désormais
  `scripts/.build/import_calls.cjs` (`npm run build:calls`) : `--perimeter=` remplace `--scope=` (toujours accepté),
  `--subset=` remplace `--cluster=`, `--programme=` (défaut `horizon-europe`).

### Migration
- `20261015150000_funding_calls.sql` : crée les tables génériques, y reporte les topics, runs, appariements et avis
  Horizon Europe déjà importés, puis supprime les tables `eu_*` (retour arrière possible : la migration `down` les
  reconstitue depuis le programme `horizon-europe`).
- `20261016090000_call_collections.sql` : journal `call_collection` et `funding_programme.last_collected_at`.
- Après le déploiement (instances PostgreSQL) : première collecte du portail
  `NODE_USE_ENV_PROXY=1 node scripts/.build/collect_calls.cjs --source=ft-portal` (≈ 400 textes par passage, relancer
  jusqu'à « 0 new »), puis job nocturne ofelia `collect_calls.cjs --source=ft-portal` (snippet dans druid-internal
  `docs/plan-funding-calls.md`) ; réimport des rapports d'appariement par `import_calls.cjs` (`--perimeter=`,
  `--programme=` hors Horizon Europe) — `import_trm.cjs` n'existe plus.

### Corrigé
- **Appels à projets — filtre de sous-ensemble sans libellé** : le second filtre de l'onglet (clusters, missions,
  dispositifs…) affichait une première option vide ; ses libellés sont maintenant extraits et traduits (« Toutes les
  missions », « Tous les dispositifs », « Toutes les destinations »…), distincts des pôles de l'annuaire.
- **Appels à projets — doublons du portail** : le portail Funding & Tenders liste certains topics une seconde fois sous
  un identifiant sans année (`HORIZON-EIC-PATHFINDERCHALLENGES-01-01` à côté de `HORIZON-EIC-2026-…`), même titre,
  mêmes dates, en « à venir » et sans sous-ensemble : la collecte écarte cette copie et supprime celles qu'une collecte
  précédente avait enregistrées (sauf si un run les a appariées).
- **Appels à projets** : l'avertissement « hors de ce périmètre » ne s'affiche plus pour une structure contenue dans le
  périmètre du calcul — un labo ou une équipe pour un run sur tout l'établissement (« Nantes Université »), une équipe
  pour un run sur son labo.

## [2.6.0] — 2026-10-15

### Ajouté
- **Appels européens : périmètre du calcul** : l'import d'un rapport TRM enregistre le périmètre sur lequel le batch a
  tourné (`import_trm.cjs --scope=<libellé>`, les structures dont les publications portent des vecteurs) ; l'onglet
  l'affiche et avertit quand la structure consultée est hors de ce périmètre (ses chercheurs n'y apparaissent qu'en
  cosignataires). Page du centre d'aide « Appels européens » (lecture d'un indice, avis, limites).
- **Appels européens en français** : les résumés des topics et les justifications des appariements, écrits en anglais par
  le batch, sont traduits une fois à l'import par le modèle de l'instance (`import_trm.cjs --translate-only` pour les
  données déjà importées) et affichés en français quand l'interface est en français (migration
  `20261015110000_eu_calls_fr.sql`).
- **Tableau de bord › Pilotage › Appels européens** : topics du programme de travail Horizon Europe 2026-2027 appariés
  aux chercheurs de la structure par le batch *Topic-to-Researcher Match* de crisalid-agents, en deux vues (par topic
  avec échéances, appel et lien vers le portail Funding & Tenders ; par chercheur), avec les avis des utilisateurs
  (« Pertinent », « Non pertinent », « Déjà en montage ») renvoyés au batch pour son évaluation (`/api/eu-calls/*`,
  export CSV des avis pour les droits établissement). L'onglet n'apparaît qu'une fois un rapport importé ; PostgreSQL
  seulement.
- **Tableau de bord › Pilotage › Axes stratégiques : curation** (instances PostgreSQL) : chaque publication de la période
  avec son axe automatique, sa confiance, ses axes secondaires et la motivation du classement (druid-biblio, axes par
  embeddings + modèle), et les décisions des relecteurs — Confirmer, Corriger (un ou plusieurs axes, note), Hors axes,
  Incertain, annulation — appliquées immédiatement aux graphiques ; filtres (à relire, relues, par décision, axe
  automatique, confiance faible, texte), avancement global et par axe, taux de confirmation, tirage d'un échantillon de
  40 publications à relire. Le texte d'introduction décrit la méthode effectivement utilisée.
- **Revues des axes stratégiques** (`/api/v1/axis-reviews/:slug`, PostgreSQL seulement) : décision d'un utilisateur sur
  la classification automatique d'une publication — confirmée, corrigée (un ou plusieurs axes), hors axes, incertaine —
  une par publication et structure, signée et journalisée ; socle de l'écran de curation de l'onglet Axes stratégiques
  (druid-internal `docs/plan-axes-embeddings.md`, lot 2). Les corrections Grist de Centrale restent lues comme avant.
- **Instances Cloudflare sur PostgreSQL** (lot 10 a du plan de migration) : `storage: "postgres"` dans `instance.json`
  et une liaison Hyperdrive `HYPERDRIVE` (`HYPERDRIVE__<SLUG>` sur un déploiement partagé) remplacent le document Grist
  et sa clé ; les Functions `/api/v1`, rapports, actualités et newsletter lisent la base de l'instance par la même
  fabrique de stockage que le serveur Node (`lib/directory/pg/storage.ts`). Sans liaison, `/api/v1` répond 500.
- **Seed PostgreSQL des instances de démonstration** (lot 10 b du plan de migration) : `npm run seed:demo -- --instance
  demo|demo-2 [--apply]` charge les données fictives de `instances/<slug>/demo-data.mjs` dans une base migrée par la
  même voie que l'import Grist ; `npm run build` le relance à chaque build de production Cloudflare Pages quand le
  secret de build `DEMO_DATABASE_URL` est présent (jamais sur une prévisualisation).

### Modifié
- **Démo publique sur PostgreSQL** (lot 10 c) : `instances/demo/instance.json` passe en `storage: "postgres"` ; l'instance
  lit une base Neon par la liaison Hyperdrive `HYPERDRIVE` du projet Pages (rechargée depuis `demo-data.mjs` à chaque
  déploiement de production, secret de build `DEMO_DATABASE_URL`). Le document Grist public n'est plus lu.

### Corrigé
- **Build Cloudflare Pages des instances PostgreSQL** : la compilation des Functions par le build system échouait
  (« Could not resolve "events" », 24 erreurs) même avec le flag `nodejs_compat` posé sur le projet. Le pilote
  node-postgres est désormais pré-assemblé par `npm run build` (`functions/_generated/pg.js`) avec ses modules Node en
  `node:*`, acceptés sans flag ; `lib/db/core.ts` porte la création Kysely commune au serveur et aux Functions.
- **Appels européens** : les titres des topics viennent désormais du portail Funding & Tenders (titre officiel et échéances),
  à l'import et par `import_trm.cjs --refresh-titles` — l'extraction des PDF coupait des mots (« Ne xt generation ») ;
  l'indice d'un appariement montre la force évaluée par le modèle (forte / plausible / faible) et, à part, le score relatif
  au sein du topic sous forme de barre : le meilleur candidat d'un topic valait toujours « 100 », même jugé faible.
- **Équipes d'une appartenance** : un libellé d'équipe n'est plus relié à une équipe d'un autre labo. Les codes
  génériques des annuaires de labos (E1, E2…) existent dans plusieurs labos, et le seul labo qui les déclarait comme
  structures recevait les membres des autres (à Nantes : 628 liens faux vers les équipes du CRCI2NA, dans 12 labos).
  Une équipe n'est reliée que sous le labo de l'appartenance ; sans labo résolu, seulement si l'acronyme est unique.

### Migration
- `db/migrations/20261015090000_eu_calls.sql` (tables `eu_topic`, `eu_topic_match_run`, `eu_topic_match`,
  `eu_topic_feedback`), puis `node scripts/.build/import_trm.cjs --file=<rapport TRM .json>` par cluster.
- `db/migrations/20261015100000_axis_review.sql` (table `axis_review`).
- `20261014120000_team_links_under_lab` (appliquée par `druid-migrate`) : supprime les liens d'équipe dont l'équipe
  n'est pas sous le labo de l'appartenance ; les libellés `team_labels` sont conservés et seront reliés à la création
  des équipes du labo (fait pour l'IMN le 2026-10-14).

## [2.5.0] — 2026-10-13

### Ajouté
- **Administration › Établissements** (droit établissement) : la liste des établissements employeurs proposée par le
  champ « Établissement employeur » des fiches se gère désormais dans Druid — ajout (nom, forme longue, UAI, ROR,
  PPN IdRef, avec contrôle de forme et refus des doublons de nom ou d'UAI), modification en ligne, nombre de fiches
  par établissement. Routes `POST` / `PUT /api/v1/institutions`, sur PostgreSQL comme sur Grist ; page d'aide
  « Gérer les établissements employeurs ».

## [2.4.0] — 2026-10-13

### Modifié
- **Tableau de bord en sept familles d'analyses** (Vue d'ensemble · Publications · Impact · Collaborations · Effectifs ·
  Pilotage · Veille) : les 17 onglets sont regroupés sur deux rangées (familles avec icône, puis vues de la famille
  ouverte) ; la Vue d'ensemble se termine par une grille « Explorer les analyses » (description, chiffre repère, vues
  cliquables). Les liens partagés `?tab=…`, les liens d'aide, le catalogue des rapports et `druid_tabs_hidden`
  gardent les clés d'onglet existantes.
- **Nouvelle vue Effectifs › Annuaire** : les statistiques d'annuaire de l'ancienne vue « Graphiques » de la page
  Personnel (présence et employeur, parité, couverture des identifiants, employeurs, grades, types d'emploi, labos),
  calculées à ce jour sur les fiches rattachées à la structure du tableau de bord (équipes comprises), en ECharts avec
  export PNG. Bouton « Ouvrir la liste dans Personnel » (filtre Labo).
- **Page Personnel** : la bascule Liste / Graphiques est remplacée par un bandeau « Chiffres clés » (fiches, présents,
  HDR, part de femmes, ORCID) qui suit les filtres, avec le bouton « Toutes les analyses d'effectifs » vers la vue
  Effectifs du labo filtré. `?mode=dashboard` n'est plus lu.

### Corrigé
- **Instances sur PostgreSQL : la liste des personnes n'était plus rafraîchie après une écriture hors de l'écran
  de la fiche** (arbitrage d'un conflit d'import, tâche, synchronisation). La version des listes mises en cache
  (dernière ligne du journal d'audit) était triée en texte (« 999 » devant « 5237 ») et ne bougeait plus ; un
  identifiant pris depuis l'annuaire Centrale restait invisible dans la fiche jusqu'au redémarrage. Tri numérique
  rétabli, test d'intégration ajouté.
- Un lien direct vers la vue Effectifs › Annuaire (`?tab=staff`) retombait sur la Vue d'ensemble, les fiches de
  l'annuaire arrivant après les données bibliométriques ; la vue attend désormais le chargement de l'annuaire.
- Centre d'aide : le build Cloudflare des branches de PR du Worker `druid-aide` échouait (bloc `previews` manquant
  dans `help/wrangler.jsonc`, réglages « Previews Base » à la racine du dépôt) ; chaque PR touchant `help/` a de
  nouveau une URL de prévisualisation.

### Retiré
- `components/ResearcherDashboard.tsx` (graphiques recharts de la page Personnel), remplacé par la vue Annuaire.
- Dépendance `recharts` (plus aucun graphique ne l'utilise : tout est en ECharts).

## [2.3.0] — 2026-10-12

### Modifié
- **Brèves de la newsletter dans PostgreSQL** (instances sur PostgreSQL, plan PostgreSQL lot 14 a) : table
  `newsletter_item` au lieu de la table Grist `Newsletter` ; génération, liste et validation passent par le store des
  publications, chaque écriture est signée dans le journal d'audit. Les instances sur Grist (Cloudflare) ne changent pas ;
  les corrections d'axes restent dans le document Grist de la structure (lot 10).

### Corrigé
- Administration › suivi des retraits envoyés au graphe CRISalid : l'encart ne montrait pas qu'il se déplie (ligne de
  titre sans triangle) ; chevron et lien « Détail » / « Masquer » ajoutés.

### Retiré
- **Contrôle des affiliations OpenAlex** (abandonné pour le moment, plan PostgreSQL lot 14 b) : onglet « À traiter ›
  Affiliations OpenAlex », route `/api/tasks/openalex-affiliations`, bloc « Vérification des affiliations OpenAlex » et
  mots-clés de contrôle de la console ETL. Aucune correction n'avait été traitée ; la table Grist
  `Corrections_affiliations_Openalex` reste en archive (554 lignes), les mots-clés restent dans les `config.yaml` de
  druid-biblio. Centre d'aide : « Une affiliation est fausse » renvoie au signalement chez OpenAlex.

### Migration
- `20261014090000_newsletter` (table `newsletter_item`), appliquée par `druid-migrate`, puis import des brèves depuis
  Grist : `docker exec crisalid-druid-1 node scripts/.build/import_newsletter.cjs --out=/app/logs/newsletter_import`
  (à blanc), puis avec `--apply` ; la table Grist `Newsletter` reste en archive.

## [2.2.0] — 2026-10-12

### Ajouté
- **Administration › suivi des retraits envoyés au graphe CRISalid** (publieur en `dry-run` ou `on`) : encart repliable
  sous l'état de l'export SoVisu+ — retraits envoyés (les 30 derniers, avec l'auteur de la correction), à envoyer, en
  échec (erreur, tentatives), bloqués (type refusé par l'IKG), valeurs de l'annuaire à corriger, personnes du graphe sans
  fiche, état connu du graphe (dernier export `people.csv`, dernier instantané) ; un clic sur un uid ouvre la fiche.
  Route `GET /api/graph-actions-status`. Centre d'aide : étape 8 du tutoriel « Identifiants d'un labo de A à Z ».

## [2.1.0] — 2026-10-12

### Ajouté
- **Retraits d'identifiants envoyés au graphe CRISalid** (instances sur PostgreSQL) : un identifiant retiré ou corrigé
  dans l'annuaire part vers l'IKG comme action utilisateur `REMOVE` (format SoVisu+), pour que le graphe nettoie les
  publications moissonnées avec lui — `people.csv` retire l'identifiant de la personne mais laissait ces publications
  attribuées. Publieur `scripts/.build/graph_publish.cjs` (une fois par nuit), `DRUID_GRAPH_ACTIONS=off|dry-run|on`
  (`off` par défaut), `DRUID_AMQP_URL` (utilisateur RabbitMQ limité à l'écriture sur l'exchange `graph`) ; message
  confirmé par le bus et routé vers une file, sinon en échec et rejoué. Point de départ : instantané du graphe
  (`scripts/graph/export_graph_identifiers.sh` sur l'hôte du graphe, `scripts/.build/import_graph_snapshot.cjs`).
  Gardes : valeur illisible ou personne sans fiche jamais traitées automatiquement, plus de 25 retraits en un passage
  refusés sauf `--force`, Scopus gardé en attente tant que l'IKG le refuse (`DRUID_GRAPH_ACCEPTED_TYPES`).

### Modifié
- **Export `people.csv` vers SoVisu+** avec le publieur actif : envoie d'abord au graphe les retraits en attente (sinon
  l'identifiant disparaîtrait sans nettoyage), et n'est refusé que s'ils n'ont pas pu partir (bus refusé ou injoignable,
  plus de 25 retraits d'un coup) ; un identifiant dont l'IKG refuse encore le retrait (Scopus) y garde la valeur du
  graphe ; l'export devient l'état connu du graphe.

### Migration
- `20261013090000_graph_actions` (tables `graph_identifier_state`, `graph_action`), appliquée par `druid-migrate`.

## [2.0.0] — 2026-10-09

### Ajouté
- **API de l'annuaire `/api/v1`** : toutes les lectures et écritures du navigateur (fiches, structures,
  établissements, doublons et fusions, revue LDAP, alignements des identifiants, newsletter, axes) passent par une
  API métier du serveur, qui applique elle-même les droits (établissement ou labo) et journalise chaque écriture
  (table, lignes, noms des champs). Les Functions Cloudflare servent la même API.
- **Annuaire sur PostgreSQL**, au choix de l'instance : `DRUID_STORAGE=grist|postgres` (`DRUID_DATABASE_URL`, rôle
  `druid_app`) vaut pour le serveur et les jobs ; Grist reste le défaut. Schéma versionné (`db/migrations`, dbmate,
  rôles `druid_owner` / `druid_app`) ; import du document Grist (`scripts/.build/migrate_grist_to_pg.cjs`, à blanc
  par défaut, rapport sans valeurs) ; copie nocturne de la base vers le document Grist, en lecture seule, ligne à
  ligne avec les mêmes ids (`scripts/.build/copy_pg_to_grist.cjs`, à blanc par défaut). Les publications, la
  newsletter et les corrections d'affiliations restent dans Grist.
- **Jetons de service** (`DRUID_SERVICE_TOKENS`, empreintes seulement) : un client machine (druid-biblio) lit
  l'annuaire sans session — `GET /api/v1/people[?lab=]`, `/structures`, `/institutions` uniquement — et chaque
  lecture est journalisée (`service.read`). Nouveau jeton : `node scripts/lib/service_tokens.cjs new <nom>`.
  `GET /api/v1/people?lab=<acronyme>` ne renvoie que les fiches d'un labo.
- Personnel › Synchroniser › **Importer un annuaire de site** : dépôt du fichier produit par le skill
  `sync-annuaire-grist` de druid-biblio (`--export`), revue du rapprochement (créations, compléments des champs
  vides, différences avec le site, présents à valider, homonymes écartés, absents) et application de ce qui est
  coché. Les fiches créées gardent leur source (`Data_source`) ; la page annuaire du site est enregistrée.

### Modifié
- Collaborations › Par pays et modèle de rapport « Collaboration avec un pays » : le pays partenaire se
  choisit dans une liste alphabétique avec recherche (accents ignorés, nom français ou anglais :
  « vietnam » trouve « Viêt Nam ») au lieu d'une liste déroulante triée par nombre de copublications.
- Liste du personnel : « Chargement des fiches… » pendant le chargement, au lieu de « Synchronisation avec Grist
  en cours… ».
- Jobs et scripts (alignements, synchronisations, fusions, export ABES, éméritat, tâches) : ils passent par le
  stockage de l'instance, et non plus directement par le document Grist.

### Sécurité
- Les écritures du navigateur sont des commandes contrôlées par le serveur (champs autorisés, périmètre du labo,
  refus explicites) : le proxy Grist laissait écrire n'importe quelle colonne des tables qu'il ouvrait.

### Retiré
- **Proxy Grist du navigateur** : `/api/grist/*` répond 410. Un client qui lisait ou écrivait le document par ce
  proxy doit passer par `/api/v1` (ou par un jeton de service pour un client machine).

### Migration
- Aucune opération obligatoire : la production reste sur Grist (`DRUID_STORAGE` absent = `grist`), sans base.
- Pour que druid-biblio lise l'annuaire par l'API : créer un jeton dans le conteneur
  (`docker exec crisalid-druid-1 node scripts/lib/service_tokens.cjs new druid-biblio`), ajouter
  `DRUID_SERVICE_TOKENS` à l'environnement de `druid.yaml`, puis `DRUID_API_URL` et `DRUID_SERVICE_TOKEN` à celui de
  druid-biblio ; sans eux, druid-biblio continue de lire le document Grist.

## [1.7.1] — 2026-10-07

### Modifié
- Rapports : la note méthodologique décrit les sources réellement fusionnées par druid-biblio (graphe CRISalid,
  BSO, OpenAlex, HAL), le dédoublonnage, la portée du périmètre « Affiliation » (les publications remontées par
  CRISalid peuvent précéder l'arrivée du chercheur), les indicateurs qui n'existent que pour les notices connues
  d'OpenAlex et l'origine du statut d'accès ouvert ; les lignes « Source » des rapports et des graphiques intégrés
  citent les quatre sources.
- Dépendances : `fast-xml-parser` 5 (synchronisation IdRef, analyse des notices inchangée), `http-proxy-middleware`
  4, `lucide-react` ; centre d'aide : `@astrojs/starlight`.

## [1.7.0] — 2026-10-07

### Ajouté
- Tableau de bord › Collaborations › **Par pays** : le bilan des collaborations avec un pays partenaire. Choix du
  pays (du plus fréquent au moins fréquent, gardé dans le lien `?sub=country&cc=`), options « Exclure les grandes
  collaborations (> 50 auteurs) » et « Regrouper hôpitaux et instituts avec leur université ». Chiffres clés
  (co-publications, part de l'international, rang parmi les pays partenaires, tendance, part bilatérale,
  chercheurs, labos, accès ouvert, grandes collaborations) ; évolution annuelle et rang du pays ; établissements
  **du pays seulement** (carte cadrée sur leurs coordonnées, classement, provinces ou régions quand l'export les
  connaît) ; labos et chercheurs impliqués, tableau « qui travaille avec qui » ; domaines, sous-disciplines et
  indice de spécialisation ; impact comparé aux autres co-publications internationales des mêmes
  sous-disciplines (hors publications de plus de 50 auteurs) ; financeurs par origine (pays, Europe, France,
  autres) ; part bilatérale, autres pays, langues. Les clics ouvrent la liste des publications filtrée.
- Rapports : modèle **« Collaboration avec un pays »** (présentation, synthèse IA, chiffres clés, dynamique et rang,
  établissements et carte, personnes et labos, thématiques et spécialisation, analyse IA par grand thème, impact,
  financements, autres pays et langues, liste des publications ; aucun chiffre écrit dans les textes). 15
  graphiques `pays-*` et deux jeux de chiffres clés (collaboration avec un pays, impact) partageables et
  ajoutables à un rapport depuis le sous-onglet, avec le pays et les options choisis. Ils lisent le pays dans les
  filtres du rapport et le corpus complet pour le rang, la part de l'international et la référence d'impact
  (aperçu, PDF, liens `/embed`).
- Centre d'aide (fr, en) : guide « Analyser les collaborations » (sous-onglet Par pays, spécialisation, impact),
  « Modèles de rapport », « Publications et attribution » (pays d'une publication), Nouveautés.

### Modifié
- Le pays d'une publication comprend aussi les pays de ses institutions partenaires (sous-onglet Par pays, filtre
  « Pays » de la liste des publications). Les exports druid-biblio du 2026-10-07 réunissent les pays de toutes les
  sources et recalculent le caractère international : les chiffres internationaux augmentent.
- Modèle « Collaborations internationales » : plus de paramètre pays, il porte sur tous les pays (les rapports
  enregistrés ne changent pas). Formulaire « Nouveau rapport » : le pays est obligatoire pour le modèle pays et la
  liste propose les pays étrangers, institutions comprises.
- Synthèse IA d'un rapport limité à un pays : traitée comme une collaboration (pistes de coopération, partenaire =
  le pays).
- Collaborations : le sous-onglet ouvert est gardé dans le lien (`?sub=`).

### Corrigé
- Notices d'encyclopédie « signées » par les directeurs de l'ouvrage (OpenAlex les donne comme auteurs de chaque
  entrée) : marquées par druid-biblio (`isEditorialEntry`), elles ne comptent plus comme collaborations ni dans les
  classements de chercheurs (classement, publications par membre et par âge, réseau de co-signatures), mais restent
  dans les volumes de la structure.

### Migration
- Aucune opération au déploiement : les exports druid-biblio (pays complétés, région et université de tutelle des
  établissements, pays des financeurs, notices éditoriales marquées) ont été régénérés le 2026-10-07 et sont déjà
  servis à la production.

## [1.6.1] — 2026-10-07

### Corrigé
- Session perdue (redéploiement, expiration après 8 h) : les onglets ouverts reviennent à la connexion au premier
  appel refusé (401), au lieu d'afficher une erreur par écran (« Erreur Grist (Annuaire) » sur l'onglet Doublons).
  Instances à session serveur seulement (`/api/me` renvoie `auth: 'session'`) ; rien ne change sur Cloudflare.

### Modifié
- À traiter › Doublons : même mise en page que les onglets Tâches et Conflits (barre d'outils avec la date de
  génération, contenu pleine largeur, plus de pied de page).

## [1.6.0] — 2026-10-07

### Ajouté
- Personnel : la **présence** (Présent, Départ, Parti), l'**employeur** et le **compte LDAP** de l'établissement
  (actif, en fermeture, aucun) remplacent le statut Interne / Externe, qui mélangeait les trois. La présence suit
  les dates de fin et les listes validées ; l'annuaire LDAP ne la détermine que pour le personnel de l'établissement
  (employeur établissement ou non renseigné) ; « Départ » = compte en fermeture ou fin d'emploi dans les 3 mois.
  Liste : colonne Présence avec la clé LDAP, filtres **Présence**, **Employeur** (Établissement / Autres employeurs /
  Non renseigné / un employeur) et **Compte LDAP**, raccourci **Personnels internes** (présents et employés par
  l'établissement) ; les anciens liens `?status=` sont traduits. Fiche : présence et compte LDAP dans l'en-tête.
  Tableau de bord du personnel : répartition par présence et employeur.
- Fiche chercheur : **n° agent** (identifiant RH, Mangue) en lecture seule, lu dans l'Annuaire
  (`N_ID_UNIV_NANTES_revu_SI_RH_MANGUE_`) ; la synchro LDAP le lit (`supannEmpId`) et la revue LDAP le propose
  quand il manque, ou le signale « N° agent différent » (décoché par défaut).
- Tâches : **passer une fiche `ext_` sur son uid LDAP** (n° agent = compte LDAP qu'aucune fiche ne porte), avec un
  bouton dans le détail de la tâche et une tâche de suivi SoVisu+ (retirer les identifiants de l'ancienne personne) ;
  **compte LDAP hébergé en fermeture** pour un employeur autre que l'établissement (départ probable à vérifier) ;
  **employeur à renseigner** (créées par la migration 002). Le n° agent rejoint les identifiants partagés (doublons).
- « Remplir depuis le LDAP » : l'employeur est déduit quand c'est sûr (personnel de l'établissement avec un corps,
  comptes ouverts par l'outil CNRS), sinon un message demande de le choisir.
- Centre d'aide (fr, en) : page « Statuts des personnes » réécrite pour les trois axes ; filtres, fiche, validation,
  tâches, glossaire et Nouveautés mis à jour.

### Modifié
- Validation manuelle : elle porte sur la présence (`validated_status` = PRESENT / DEPART / PARTI) ; les valeurs
  INTERNE et EXTERNE sont lues comme PRESENT. La revue LDAP ne propose plus d'aligner la validation d'une personne
  employée ailleurs sur son compte hébergé.
- Pastille « Validé — conflit » : elle compare des présences (Interne contre Externe n'est plus un conflit).

### Corrigé
- « Remplir depuis le LDAP » ouvert depuis l'onglet des arrivées LDAP : l'employeur restait vide (la recherche partait
  avant le chargement de la liste des employeurs).
- Liste du personnel : la pastille « Validé — conflit » et l'`eppn` étaient perdus au chargement (champs absents du
  schéma de validation des données).
- Instance sans cache LDAP : une fiche avec un vrai uid n'est plus classée « Parti » faute de le trouver dans le cache.

### Migration
- Après le déploiement : relancer la **synchro LDAP** (le cache doit porter le n° agent), puis **Lancer la
  détection** des tâches (bascules `ext_` → uid, comptes hébergés en fermeture).
- Puis seulement : `docker exec crisalid-druid-1 node scripts/migrations/002-validated-presence.cjs --apply`
  (`validated_status` INTERNE / EXTERNE → PRESENT, sauvegarde JSON, tâches « employeur à renseigner » ; idempotente).
  Une version antérieure de Druid lirait PRESENT comme une absence de validation. À Nantes : 5 343 valeurs, 355 tâches.
- Déjà faits à Nantes le 2026-10-07 : n° agent rempli depuis le LDAP (1 267 fiches) et employeur déduit du LDAP
  (668 fiches), par scripts hors dépôt.

## [1.5.0] — 2026-10-06

### Ajouté
- Liste du personnel : filtre **Appartenance** (statutaire, associé, affiliation secondaire, invité, non renseigné),
  appliqué à l'affiliation principale comme le filtre Labo ; paramètre d'URL `membership`.

### Modifié
- Liste du personnel : filtres sur une seule ligne de pastilles compactes (Labo, Appartenance, Statut, Employeur,
  Corps-grade) ; Validation, Parcours, Type d'emploi, Pôle, Identifiants présents et Période d'emploi passent dans
  un panneau « Plus de filtres », dont les valeurs actives restent visibles en puces supprimables ; bouton
  « Tout effacer ».

### Sécurité
- `proxy-addr` 2.0.8 : l'adresse IP du client (journaux d'accès et d'audit, derrière `TRUST_PROXY`) ne peut plus
  être usurpée par une adresse IPv6 encapsulant de l'IPv4 (alerte critique).
- Outillage de build et de test, sans effet sur l'application servie : `vitest` 5 et `tinypool` (deux alertes
  critiques), `source-map-js` 1.2.2 (application et centre d'aide), `@babel/core` 7.29.7.

## [1.4.0] — 2026-10-06

### Ajouté
- Tableau de bord, onglet **Chercheurs** : filtre de population (appartenance au labo, catégorie — permanents,
  non-permanents, doctorants, émérites — et présence : membres actuels ou présents sur la période, au prorata),
  raccourci « Statutaires et doctorants », période propre (par défaut les 4 dernières années complètes). Nouveaux
  indicateurs : effectif, ETP recherche, publications par ETP recherche et par an, part de membres publiants ;
  graphiques **taux de publication par tranche d'âge** (âge à la publication), publications par tranche et par année,
  pyramide des âges, publications par membre ; tableau exportable en CSV avec la note de méthode. Doctorants et
  émérites sont hors du taux ; les tranches de moins de 3 personnes sont fusionnées. Le classement des auteurs suit
  le filtre. Clic sur une tranche : liste des publications correspondantes (nouveau filtre « auteur × année »).
  Nécessite un export druid-biblio du 2026-10-06 ou plus récent (sinon l'onglet reste inchangé).
- Centre d'aide (fr, en) : page « Lire les effectifs et le taux de publication par ETP » (population, lecture des
  graphiques, export, méthode, limites), ETP sur la fiche, Nouveautés d'octobre ; le bouton « ? » de l'onglet
  Chercheurs y mène.
- Fiche chercheur, carte « Emploi & contrat » : deux champs **ETP (quotité)** et **ETP recherche** (0 à 1), enregistrés
  dans les colonnes `etp_quotite` / `etp_recherche` de l'Annuaire. Vide = non renseigné, distinct de 0 (aucun temps de
  recherche), y compris lors d'une fusion de doublons. Les champs n'apparaissent que si l'Annuaire de l'instance a les
  deux colonnes. Préalable au taux de publication par ETP recherche de l'onglet Chercheurs du tableau de bord.

### Migration
- Créer les colonnes ETP dans l'Annuaire d'une instance qui veut les saisir : `node scripts/add_fte_columns.cjs --apply`
  (colonnes Numeric vides, et formule « nouvelles lignes = vide » pour que Grist n'y mette pas 0). Fait sur les
  documents Nantes (prod et test) le 2026-10-06.

### Corrigé
- Fiche chercheur : le type d'appartenance au labo (membre statutaire, associé…) s'affiche à nouveau dans la carte
  « Appartenances » ; il était perdu à la lecture, et enregistrer la fiche effaçait la valeur dans Grist
  (`membership_type` remis à vide).
- Alignement des identifiants chercheurs : valider des candidats n'échoue plus (« Invalid column
  "Scopus_champs_modifies" ») sur une instance dont l'Annuaire n'a pas les colonnes de traçabilité d'une source
  (`<Source>_derniere_maj`, `<Source>_champs_modifies`) ; l'identifiant est écrit, la traçabilité absente est
  ignorée. Pour la créer : `node scripts/add_align_columns.cjs --apply`.

## [1.3.0] — 2026-10-05

### Modifié
- En-tête : le centre d'aide, la langue, le thème clair/sombre, l'Administration et la déconnexion sont regroupés
  dans un menu « Mon compte » (menu déroulant sur grand écran, section en bas du menu ☰ sur mobile). La langue et
  le thème s'y choisissent par un sélecteur qui montre le choix actif. La barre de navigation complète s'affiche
  dès 1 180 px de large au lieu de 1 320.

## [1.2.1] — 2026-10-02

### Sécurité
- La recherche d'une personne dans l'annuaire LDAP par uid (« Remplir depuis le LDAP » à la création d'une fiche)
  est réservée au droit établissement ; elle était ouverte à tout droit labo, donc à tout compte connecté.
- Les tableaux de bord de groupe (liste, création, calcul, suppression, recherche d'auteurs) sont réservés aux
  super-administrateurs côté serveur, comme la page Groupes ; tout compte connecté pouvait en créer et lancer un calcul.
- L'annuaire et les structures ne sont plus copiés dans le stockage local du navigateur (ils restaient sur le disque
  après la déconnexion, accessibles aux autres utilisateurs du poste) : cache en mémoire le temps de l'onglet, et les
  copies existantes sont effacées au chargement de Druid et à la déconnexion.

## [1.2.0] — 2026-10-02

### Sécurité
- En-têtes de sécurité HTTP sur toutes les réponses (`nosniff`, `Referrer-Policy`, `Permissions-Policy`,
  `X-Frame-Options` sauf pages `embed`), plus d'en-tête `X-Powered-By`.
- Export Excel : bibliothèque SheetJS 0.20.3 (distribution officielle) à la place de `xlsx` 0.18 du registre npm,
  qui portait deux vulnérabilités sans correctif (pollution de prototype, ReDoS).
- Image et CI sur Node.js 24 (LTS) ; Node 20 n'a plus de correctifs de sécurité depuis avril 2026.
- Lectures filtrées côté serveur pour les droits « labo » : l'`Annuaire` ne renvoie plus que les lignes de leurs
  laboratoires, les tables d'administration (tâches, revues d'alignement, arbitrages…) leur sont refusées, le cache
  LDAP (date de naissance, corps, statut de tout le personnel) est réduit aux agents de leurs laboratoires et les
  caches d'alignement sont réservés au droit établissement. Auparavant, le filtrage n'avait lieu que dans le
  navigateur : tout compte connecté pouvait obtenir l'annuaire complet.
- Vérification des certificats TLS rétablie partout : serveur (elle était coupée pour tous les appels sortants),
  scripts d'alignement (tunnel du proxy), client LDAPS, scripts ponctuels. Les services appelés présentent tous un
  certificat public valide, y compris à travers le proxy de l'université (vérifié le 2026-10-02).

## [1.1.0] — 2026-10-02

### Ajouté
- Journaux d'accès et d'audit (une ligne JSON par événement, dans `DRUID_LOG_DIR`) : chaque requête (utilisateur,
  adresse réelle derrière la passerelle, chemin sans paramètres, statut, durée) ; connexions et échecs, déconnexions,
  écritures Grist (table, lignes, noms des champs — jamais les valeurs), exports faits dans le navigateur, tâches
  lancées, consultations d'administration, appels aux modèles de langue, refus d'accès.

### Sécurité
- Les URL complètes des appels Grist (avec leurs filtres) ne sont plus écrites dans la sortie du conteneur.

## [1.0.0] — 2026-10-02

Première version numérotée : état de Druid à la mise en place des releases, avec les évolutions ci-dessous
(depuis la publication du code le 2026-09-24).


### Ajouté
- Version de l'application affichée sous le logo ; route `/api/health` et contrôle de santé de l'image Docker ;
  bandeau signalant une instance de test (`DRUID_ENV`).
- Procédure de release : `scripts/release/prepare.sh`, `tag.sh` (tag signé), `deploy.sh test|prod` (vérifications,
  sauvegarde, retour automatique à la version précédente, journal des déploiements).
- Instance hors production (`DRUID_ENV` ≠ `production`) réservée aux super-administrateurs, sans partage public
  (pages `embed` et `/api/public` fermées).
- Saisie du code entité (supannCodeEntite) à la création d'une structure.
- Onglet « Arrivées et départs » de l'alignement LDAP : personnels arrivés ou partis depuis une date.
- Bloc « Parcours » de la fiche chercheur (affiliations des publications, ORCID, Scopus), « Suggestions de
  l'établissement », filtre de liste et règles de détection associées.
- « À traiter » : conflits d'un import d'annuaire, fiches partageant un identifiant.
- « Mes rapports » : rapports personnalisables et partageables, modèles, textes générés par IA, historique et PDF archivés.
- Tableau de bord : liste des publications en fenêtre au clic sur un graphique, provenance des autres labos de l'université.
- Alignement des identifiants : « Rechercher partout » encadré (fenêtre de lancement, budget Elsevier, arrêt),
  recherche sur une seule fiche, tableau adapté aux téléphones ; clé Elsevier de secours.
- Remplissage d'une nouvelle fiche depuis le LDAP par uid ; mode inter-labos de l'onglet Réseau.
- Administration : une seule action « Synchroniser avec SoVisu+ » (structures puis personnes).

### Modifié
- Navigation : menu sous 1 320 px de large, bouton « précédent » du navigateur et page demandée conservée à la connexion.
- L'image Docker ne contient plus aucun réglage d'instance : la même image sert le test et la production.

- Tâches « À traiter » : le canal du correspondant autorités s'appelle désormais `correspondant_idref`.

### Corrigé
- Alignement IdRef : les fiches sans uid_dyna sont aussi recherchées.
- « Rechercher partout » masqué sur les instances sans tâches serveur (plantage sur Cloudflare).

### Sécurité
- Plus de mot de passe Neo4j par défaut dans les scripts d'alignement.
- Garde de publication insensible à la casse pour la liste de noms.

### Migration
- `scripts/migrations/001-tasks-channel-rename.cjs --from=<ancienne valeur> --apply` : renomme le canal des
  tâches existantes (table `Taches`) et met à jour les choix de la colonne. À lancer juste après le déploiement
  (déjà appliquée à Nantes le 2026-10-02 ; idempotente).
