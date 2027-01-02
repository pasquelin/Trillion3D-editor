# Ce qui est grisé, et pourquoi

Application de la règle 9 de `regles-panneaux.md` : une option qui dépend d'une chose inactive est
grisée, ne prend aucun changement, et sa bulle dit quoi activer. Une dépendance se prouve dans le
code qui lit la valeur. Ce qui n'a aucun sens pour l'objet en face reste caché.

## Où vivent les règles

| Surface             | Fichier                                                                  |
| ------------------- | ------------------------------------------------------------------------ |
| Réglages du moteur  | `src/features/settings/gates/tables/`, faits dans `settingFacts.ts`      |
| Parties du ciel     | `src/model/skyDrawn.ts`, lignes dans `src/features/details/skyRows.ts`   |
| Champs de Détails   | `src/features/details/engineCategories.ts`, phrases dans `fieldNeeds.ts` |
| Champs partagés     | `src/components/fieldDisabled.ts`                                        |
| Bras de caméra      | `src/features/details/AvatarPartSections.tsx` (`WAITS`)                  |
| Broches de matière  | `src/features/material/outputWait.ts`                                    |
| Barre de magnétisme | `src/components/GreyedGroup.tsx`, gris dans `snap/snapBarWaits.ts`       |

## Détails

- **Scène, ciel :** les nuages sans atmosphère (règle de l'éditeur : le moteur dessinerait des taches
  sombres sur le fond) ; environ 78 lignes sur 226 selon leur partie, leur case voisine, les Réglages,
  la mobilité ou un nombre à 0.
- **Lumière :** température, unité, exposant ; tout ce qui lit l'ombre ; image projetée ; halo et
  rayons ; air et nuages ; champ de distance ; cheveux.
- **Maillage :** seuil de découpe, faces, force d'émission, IOR, épaisseur, vernis, duvet,
  translucidité, friction, rebond.
- **Caméra :** l'angle de vue et les proportions gardées suivent la focale et le capteur tant
  qu'une focale est donnée ; l'ouverture, ses limites, les lamelles et la mise au point minimale
  attendent une méthode de mise au point, la distance la méthode manuelle, l'acteur suivi, son
  point et la transition le suivi (`cineWaits`, `CameraLensSections`). Une caméra orthographique
  n'a ni objectif ni mise au point : les deux sections sont cachées.
- **Halo de la scène :** la méthode « Gaussienne » grise le noyau et la convolution ; la méthode
  « Convolution », une fois son noyau donné, grise les flous gaussiens, leur seuil et leur rayon.
  Sans noyau, le moteur refuse la convolution : ses réglages attendent l'image, et les flous
  gaussiens restent actifs. Une image illisible compte comme absente : l'infobulle et le journal le
  disent. Pendant la lecture, rien n'est grisé. L'état lu vient de la vue (`stores/bloomKernels.ts`),
  et la fenêtre des réglages lit la même méthode (`settingFacts.ts`). La force du renfort attend un
  plafond au-dessus du seuil. Une « Intensité » à 0 ou « Qualité du bloom » éteinte grise le reste
  (`bloomWaits`, `bloomFields.ts`). La qualité lue est celle en vigueur, préréglage compris
  (`useSettingInForce`).
- **Flou de mouvement de la scène :** « Qualité du flou de mouvement » éteinte grise tout. Une
  valeur imposée dans les Réglages (0 ou plus) grise celle qu'elle remplace : force, traînée,
  fréquence. L'échelle à 0 grise la force ; une force à 0 grise le reste ; une traînée à 0, la
  fréquence et le mouvement de la caméra (`motionBlurWaits`, `motionBlurFields.ts`).
- **Profondeur de champ de la scène :** les lamelles attendent une ouverture plus grande que
  l'ouverture maximale ; la distance du flou de profondeur, son rayon ; la progression et la zone
  sans tourbillon, le tourbillon ; l'arrondi de la zone, sa largeur et sa hauteur ; le rayon du
  fût, sa longueur ou un volet du pare-soleil. La qualité « Profondeur de champ » éteinte, par sa
  valeur ou par un préréglage, grise tout, mise au point et ouverture comprises (`lensWaits`,
  `lensFields.ts`). Une qualité peut aussi ne pas dessiner une partie de l'objectif, comme
  « balanced » et « fine » (`drawnBy`). Sans aucun des trois réglages « Bokeh » en action, les
  lamelles et l'ouverture maximale sont grisées. Avec l'accumulateur bas, sans recombinaison ni
  diffusion par occlusion, le tourbillon est grisé. Le fût attend une diffusion à cette même
  qualité, et une part maximale diffusée au-dessus de 0. Une caméra à objectif de cinéma qui fait le point remplace, tant qu'elle est à
  l'antenne, la mise au point, l'ouverture, l'ouverture maximale, les lamelles, la largeur du
  capteur, le facteur anamorphique et l'échelle des proportions (`HANDED`, `runtime/post.ts`) : une
  note le dit et rien n'est grisé, ces valeurs servant dès qu'elle quitte l'antenne. Sans le module
  de l'animation, aucune caméra n'a cet objectif : pas de note (`LensRows.tsx`).
- **Cartes de texture (maillage et fichier de matière) :** métal à 0, rugosité à 0, émission noire ou de force 0,
  vernis à 0, duvet à 0 ou effacé par le verre et le vernis, reflet sans valeur. Une carte multiplie
  sa valeur : à 0 elle n'a rien à peindre (`materialWaitsOn`).
- **Fichier de matière et nœuds :** opacité, seuil, constante branchée, mip, période, répétition.
- **Particules :** graine, flux, salve, cône, couleurs, durée de boucle, paramètre lu par personne,
  démarrage automatique.
- **Interfaces :** actif et curseur sans action ; largeur et hauteur selon l'alignement du parent ;
  trait, arrondi, opacité, ajustement, teinte ; valeur et pas ; écart et répartition.
- **Bras de caméra :** les réglages d'un retard tant que ce retard est éteint ; le pas de temps max
  tant que les sous-pas sont décochés (`AvatarPartSections.tsx`).
- **Personnage :** échelle, reciblage, pose, profils, animation ; matériau sans place dans une source glTF, opacité hors mélange, seuil hors découpe (`materialFieldsOf`).
- **Feuillage :** sans modèle, verrouillé, caché ; procédural ; couches ; herbe.
- **Couche de paysage :** verrouillée ou cachée ; dispersion ; retouche, hauteurs, placement.
- **Chargement et HLOD d’un acteur :** « Garder tel quel » attend « Dans le HLOD » ; un objet d’un modèle sans HLOD a ces deux lignes grisées ; le chargement par zones coupé (`partitionGrid: false`) grise « Chargement » et, en Simple, « Visible jusqu’à » ; un acteur que la construction laisse à part (modèle animé, script ou composant, physique dynamique ou cinématique, source de chargement) a toute la section grisée, avec la raison (`partitionRefusal`).
- **Chargement et HLOD de la scène (Simple) :** les étapes sont grisées quand le chargement par zones est coupé ou sous le découpage « Hachage spatial » ; « À l’infini » attend que la chaîne de couches soit lue ; « Aperçu » reste grisé tant que le moteur ne cuit pas une scène.
- **Son :** sans fichier ; air ; transition ; cône ; volume audio ; réverbération.
- **Sphère de brouillard :** une densité à 0 grise les autres lignes, car les deux se multiplient ; la
  densité à 0 reste active. La force de la lumière propre attend une couleur autre que le noir
  (`FogSphereSection.tsx`).
- **Réflexion plane :** un flou à 0 grise la distance du flou entier (`PlanarReflectionSection.tsx`).
- **Capture de réflexion :** la boîte grise le rayon, la sphère grise le fondu aux faces. Une
  luminosité à 0 grise les autres lignes et le bouton « Capturer ». Le réglage `cubeCaptures` éteint
  grise tout. Un acteur montré par une séquence grise le bouton. Un acteur caché
  aussi : par lui-même, par un parent, ou par la vue. Avec plusieurs captures choisies, le bouton
  reste actif si une seule est possible (`captureWait.ts`, `CubeCaptureSection.tsx`).
- **Eau :** une hauteur à 0 grise les autres lignes des vagues. Les vagues et la flottaison sont grisées
  si l'eau est cachée, elle ou un parent, ou si une autre eau les porte : la bulle dit laquelle des deux
  raisons (`waterWait`). Si l'eau est trop grande pour ses vagues, leur écart reste seul réglable. « Eau choisie d'abord » se montre avec deux eaux ou plus. Sans le module de
  physique, la flottaison et la boue ne sont pas montrées. L'image sous l'eau éteinte grise la distance
  jusqu'au fond. Une couche opaque à 0 grise sa couleur. Les motifs de lumière
  attendent un soleil qui projette des ombres : celui du ciel, ou une lumière directionnelle
  affichée. Ils sont aussi grisés si les lumières échantillonnées éclairent les soleils. Les autres attentes viennent des tables de la fenêtre des réglages (`useSettingWaits`,
  `WaterSection.tsx`).
- **Volume sans eau :** le choix et la liste se montrent avec deux eaux ou plus, ou si un choix est déjà
  fait (`WaterExclusionSection.tsx`).
- **Composants :** actif éteint, aller-retour, réglages de script sans fichier.
- **Séquence :** transition, pentes, fondus, boucle, sous-piste, caméra, visée (ce qui attend sa
  cible : « Regarder », « Suivre », « Mise au point sur ») ; « Jouée par le joueur » sur un acteur
  emmené qui pend à un autre ou en porte un, comme un rail et sa caméra (`playerRefusal`).
- **Lecteur de séquence :** chaque ligne attend une séquence ; le déclencheur, l'évènement, la scène
  et la séquence de la fin ne se montrent que pour le choix qui les lit ; la liaison « Joueur » ne
  prend aucun acteur de la scène.
- **Qualité du rendu :** mesurer le GPU, portée, profilage.
- **Mode de jeu (panneau) :** dans « Cette scène », ↺ n'est actif que sur une ligne que la scène
  règle elle-même ; il la rend au projet (`holdsOwn`, `level.updateSettings { inherit }`). Dans
  « Projet », il n'est actif que sur une valeur que le projet écrit, et remet la valeur par défaut.
  Rien n'est grisé : chaque ligne montre la valeur jouée, celle du projet tant que la scène n'en
  choisit pas.

## Paramètres du projet

529 règles couvrent 1 599 champs. Sans scène ouverte, un projet neuf en grise 732 sur environ 1 770 ; en préréglage `smooth`, 1 145. La valeur lue est celle en vigueur : projet, scène, préréglage.

Une règle générale s'ajoute aux tables (`GROUP_LEVEL_REASON`, `gate.ts`) : un réglage qu'écrit le niveau
nommé d'un groupe de qualité est grisé tant que ce groupe est sur ce niveau, car le moteur l'écrit par-dessus
la valeur à chaque application. Sur un projet neuf et en préréglage `smooth` (groupes sur « Préréglage »),
elle ne grise aucune ligne ; tous les groupes posés sur `smooth`, elle en grise 41, sur `max` 85. La bulle
dit de remettre le groupe sur « Préréglage » dans Qualité du rendu, et `engine.setSettings` répond
`noEffect` pour ces champs.

Ligne du projet que la scène ouverte règle elle-même : elle reste modifiable (le projet s'applique aux
autres scènes) ; sa phrase dit que le changement n'a pas d'effet sur la scène ouverte, à changer dans
« Cette scène seulement » (`settings.gates.levelOverrides`).

| Famille                  | Grisés / affichés |
| ------------------------ | ----------------- |
| `hairStrands`            | 107 / 108         |
| `sampledLights`          | 88 / 91           |
| `shadows`                | 87 / 219          |
| `pathTracing`            | 65 / 66           |
| `indirectLight`          | 56 / 194          |
| `skyQuality`             | 56 / 93           |
| `ambientOcclusion`       | 47 / 47           |
| `densityVolumeRendering` | 46 / 79           |
| `reflections`            | 31 / 94           |
| `screenSpaceTracing`     | 25 / 27           |
| `exposure`               | 23 / 30           |
| `film`                   | 21 / 32           |

Hors moteur : Audio (3), Vue 3D (6), Debug (1).

Le contenu de la scène compte aussi, pour ce que le document de la scène peut dire : fonctions de
lumière, distance d'affichage des lumières, objets et corps en première personne
(`gates/sceneContent.ts`). Mèches, volumes, eau, profils IES et captures restent actifs : le document
ne dit pas s'il y en a.

Exposition, vignette et halo se règlent dans Détails, sans sélection (`PostSettingsSection.tsx`).

**Masqués, 59 réglages :** 12 de Monde jamais transmis au moteur, 16 coupés par
`hardwareRayTracing()`, 31 jamais lus. La liste et ses preuves sont dans
`src/features/settings/gates/tables/hidden.ts` et `ecarts-moteur.md`.

## Le reste de l'éditeur

- **Cadre de l'éditeur (`editorHeld`) :** pendant le chargement, tout est grisé : titres des menus,
  bouton +, sélecteur de projet, réglages, plein écran, icônes des rails, boutons de la barre d'état.
  Pendant le chargement, aucun panneau ne s'ouvre (`panelRefusal`). Sans projet, aucun panneau ne
  s'ouvre, sauf le Journal de sortie et les Problèmes : le Journal de sortie dit pourquoi le dernier
  projet ne s'est pas rouvert. Les autres icônes des rails et le tiroir Navigateur de contenu
  restent grisés. Restent actifs : les menus, le bouton +, le sélecteur de projet, les réglages, le
  plein écran, le Journal de sortie (icône et tiroir), les Problèmes (icône) et la barre d'état à
  droite. Chaque bulle dit quoi faire. « Afficher l'éditeur » n'apparaît qu'une fois la réouverture du
  dernier projet finie.
- **Barre de magnétisme :** tout pendant le jeu ; magnétisme de surface hors Déplacer ; Orienter et
  Décalage sans magnétisme de surface ; grille, angle, échelle en Sélectionner ; vitesse et Naviguer
  en orthographique.
- **Vues du moteur :** lumières échantillonnées, mèches, volumes hétérogènes.
- **Menus :** Couper, Copier, Dupliquer, Grouper et les autres sans sélection ; Annuler, Rétablir ;
  Arrêter sans jeu ; Fermer, Importer, Compiler sans projet ; Grille, Icônes, Volumes, Boîtes en Vue
  jeu.
- **Paysage :** outils de sculpture sans retouche libre ; Peindre le masque selon le masque choisi ;
  Suivre la région, Masque négatif, Normale, Générer automatiquement, Dureté, Relancer ; menus Ajouter
  et Retirer.
- **Feuillage :** Peindre, Réappliquer, Une instance, Remplir, Effacer sans type utilisable ; Ajouter
  un volume sans type coché.
- **Navigateur de contenu :** lignes de menu et Corbeille.
- **Fenêtres :** compilation, nouveau document, Cette scène seulement, renommage en masse,
  Bibliothèque, boîte de dialogue.
- **Broches de matière :** selon la règle du moteur (`outputActive`). Une broche morte garde son
  aspect et accepte encore un fil : le fil n'a pas d'effet tant qu'elle reste morte.
- **Image › Retouches par IA :** toutes sans clé API pour leur opération (`aiKeyHeld`), puis sur une
  image en flottants (`floatAi`) ; Régénérer sans sélection. La ligne **Image ouverte** du panneau
  Génération grise ses choix de la même table (`sendPicture`, `sendLayer` : un groupe ou un calque
  de réglage n'a pas de pixels à envoyer), sa bulle disant pourquoi. Les règles vivent dans
  `PICTURE_OPERATIONS` (`src/features/image/layerRules.ts`), comme celles des autres lignes du menu
  Image.

## Choix de l'auteur, le 7 novembre 2026

Ces quatre comportements restent tels quels :

- Un acteur par défaut montre des sections repliées pleines de lignes grisées (Translucidité, Ombre
  des cheveux…), et la durée de boucle est grisée sur chaque nouvel émetteur (`needs.steadyLoop`).
- Une broche de matière morte accepte encore un fil, ce qui fait exception à la règle 9.
- Sur une forme ronde en « Aligner sur le monde », une couture reste visible là où la projection
  change d'axe : la fondre demanderait un graphe de matière.
- Le Décalage suit le sens du moteur : le motif glisse à l'opposé de la valeur.

## Volontairement cachés, pas grisés

Outils de la colonne sans sélection, lignes de menu d'un autre type de fichier, réglages d'un autre
outil de paysage, lignes sous l'interrupteur éteint de leur propre section, champs d'un autre type de
lumière ou de forme, outil Animation d'un modèle qui n'a rien à jouer (l'auteur, le 7 novembre 2026).
Ils ne peuvent pas être cliqués pour rien. Dans le panneau Mode de jeu, la marche, le saut et le
nombre de sauts au volant ou aux commandes d'un avion, que la machine ne lit pas (`character.ts`), et
l'acteur piloté à pied ; le point d'arrivée d'un déclencheur qui n'emmène nulle part. La partie
Projet ne propose que les trois modes à pied : le véhicule et l'avion conduisent un acteur d'une
scène. Le panneau ne vient qu'avec la scène ou une de ses séquences, comme la Qualité du rendu.

## Non prouvé, donc laissé actif

- Vues `paged-shadow-map-*`, sondes, cache de surface, atlas.
- Exporter le jeu : le refus des scripts n'arrive qu'après la compilation.
- Déplacement sans tessellation.
- Valeurs lues par un script ou une liaison même grisées : paramètres de particules, composant éteint,
  valeur d'interface à maximum ≤ minimum.
