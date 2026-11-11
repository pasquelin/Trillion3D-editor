# Écarts moteur

Ce qui manque encore à Trillion3D pour que l'éditeur fasse comme l'éditeur de référence : une
entrée par écart ouvert, avec ce que l'éditeur fait en attendant, ce qu'il faut ajouter au moteur
et où en est la demande. On retire l'entrée quand le moteur l'apporte et que l'éditeur s'en sert ;
l'historique est dans git.

## Gizmo de transformation : l'allure de celui de three

- **Constat** : les poignées du moteur sont opaques (three : carrés de plan à 50 %, cube central à
  25 %), sans anneaux de l'écran, anneaux d'axe en demi-cercles, octaèdre central ni lignes d'aide
  d'un axe survolé. Une poignée s'attrape sur ses seuls triangles : une tige fine est dure à viser.
- **En attendant** : `src/engine/gizmoLook.ts` (`GIZMO_STYLE`) garde le cube central blanc cassé
  et donne l'épaisseur fine ; la pointe de la flèche, plus large, s'attrape bien.
- **À ajouter au moteur** : une transparence par poignée ; ces formes de three, la pointe sans tige
  de l'autre côté d'un axe et un cube central d'échelle à 0,1 (0,12 aujourd'hui) ; une tolérance
  d'attrapé en pixels, ou des volumes d'attrapé plus larges que les pièces dessinées.
- **Statut** : à demander.

## Corps des lampes et des caméras (marqueurs d'ADS)

- **Constat** : pour les corps de lampes et de caméras d'ADS, le moteur n'a ni groupes de matériaux
  par face, ni sphère ouverte, ni tolérance de clic en pixels (une ligne s'attrape à 1 m), ni
  drapeau qui tienne un repère d'éditeur hors des ombres, de la lumière indirecte et des captures.
- **En attendant** : `src/engine/lightBodies.ts`, `cameraBody.ts`, `markerPaint.ts` et
  `markerPose.ts` les font de maillages du moteur (couleurs de sommet, `lathe`, ombre coupée).
- **À ajouter au moteur** : des groupes de matériaux sur les formes de base, une sphère partielle,
  une tolérance de clic en pixels, un drapeau « aide d'éditeur » (ni ombre, ni lumière indirecte,
  ni capture).
- **Statut** : à demander.

## Sens des champs du ciel

- **Constat** : les tables du module de ciel (`atmosphere`, `sun`, `skyLight`, `heightFog`,
  `clouds`) donnent types, bornes et défauts, sans description lisible des champs.
- **À ajouter au moteur** : une description par champ, comme les familles de réglages.
- **Statut** : à demander.

## Terrain

- **Constat** : l'éditeur dessine son propre terrain : un maillage par chunk, sans niveaux de
  détail ni diffusion, des corps de jeu `triangles`. Le moteur a maintenant un acteur terrain
  (`terrain.create`), que l'éditeur n'utilise pas encore : ce qu'il couvre reste à vérifier.
- **En attendant** : `src/runtime/terrainSurface.ts` construit les chunks sur le fil principal (ADS
  le fait dans un worker) et mélange les matières de sol par un graphe de matériau.
- **À ajouter au moteur** : un terrain par composants, chacun à un niveau de détail selon sa taille
  à l'écran, sans couture, chargé et libéré avec sa collision selon la distance ; une forme
  physique `heightfield` modifiable par région ; des couches de matériaux peintes (poids et mélange
  natifs, normales comprises).
- **Statut** : à demander.

## Réécriture d'un terrain pendant un trait de pinceau

- **Constat** : un chunk réécrit à chaque image d'un trait devient dynamique de lui-même, mais
  montre encore sa dernière forme statique environ trois images au début du trait.
- **En attendant** : `src/runtime/terrainSurface.ts` ne déclare pas ses chunks dynamiques et envoie
  chacun dès qu'il est réécrit.
- **À ajouter au moteur** : une géométrie réécrite dessinée dès l'image suivante.
- **Statut** : à demander.

## Trous, décalages et matériaux physiques d'un terrain

- **Constat** : ni masque de trou (rendu et collision), ni décalage XY par sommet, ni matériau
  physique par zone : chaque morceau de terrain est un corps `triangles` à friction unique, et un
  composant ne se retire pas au milieu d'un terrain.
- **En attendant** : le matériau d'une couche peinte (`terrain.setLayerInfo`) est une donnée pour le
  jeu, lue par `game.surfaceAt(x, z)` ; `terrain.grow` ne retire des composants qu'au bord.
- **À ajouter au moteur** : dans l'acteur terrain, un masque de visibilité par quad (ni dessiné ni
  heurté, et un « composant absent » qui ne coûte rien), un décalage XY optionnel par sommet, un
  matériau physique par couche peinte (la couche dominante de chaque quad) ; à défaut, un matériau
  par triangle d'une forme `triangles`.
- **Statut** : à demander.

## Maillages le long d'une spline de paysage

- **Constat** : le moteur ne place un modèle compilé que tel quel (déplacé, tourné, mis à
  l'échelle) : rien ne pose une chaussée ou une clôture déformée le long d'une spline.
- **À ajouter au moteur** : un maillage déformé le long d'une courbe (points, tangentes, largeur),
  dessiné et heurté comme un modèle compilé.
- **Statut** : à demander.

## Compilateur de modèles dans le navigateur

- **Constat** : messages du compilateur en anglais, un code d'erreur pour deux causes, progression
  figée dans une grosse primitive, défaut de `scope` faux pour un travail par lots, empreinte du
  module WebAssembly non publiée.
- **En attendant** : `src/features/compile/pageCompile.ts` dit l'erreur en français devant la cause
  et l'action en anglais ; `scripts/engine-compiler.ts` refait l'empreinte en hachant les sources.
- **À ajouter au moteur** :
  1. le catalogue des messages du compilateur dans les 15 langues de l'éditeur ;
  2. un code à part pour un GLB d'une autre version que 2 (`UNSUPPORTED_FORMAT`, T3D-E009) ;
  3. une progression à l'intérieur d'une primitive, pendant le découpage en grappes ;
  4. un `default` de `scope` (`COMPILER_OPTIONS_SCHEMA`) qui soit celui d'un travail par lots
     (`full`), pas celui de `prepare()` (`slice`) ;
  5. l'`implementationHash` du module publié à chaque commit, ou le `.wasm` en artefact.
- **Statut** : à demander.

## Chargement par zones d'une scène

- **Constat** : une scène compilée en monde (`.t3dworld`) charge ses cellules autour de la caméra
  seule ; il manque d'autres sources, une distance de chargement par grille et des événements par
  cellule.
- **À ajouter au moteur** : d'autres sources de diffusion que la caméra (le joueur), une distance de
  chargement par grille, et un événement par cellule chargée ou libérée, que l'éditeur et les
  scripts suivent.
- **Statut** : en cours.

## HLOD d'une scène : un acteur changé après la construction

- **Constat** : les nœuds d'un monde chargé ne sont pas exposés : un acteur changé ne peut y être ni
  caché ni remplacé, toute retouche recuit toute la scène, et un clic sur le monde construit ne
  nomme pas l'acteur touché.
- **En attendant** : `src/features/level/builtWorld.ts` (`staleActors`) : un acteur changé depuis
  la construction est dessiné par lui-même jusqu'à la suivante, et une note dit de reconstruire.
- **À ajouter au moteur** : cacher ou remplacer un acteur d'un monde chargé sans recompiler ; une
  clé de cache et la liste des acteurs par cellule, pour ne recuire que les cellules touchées ; un
  clic qui nomme l'acteur.
- **Statut** : à demander.

## Cuire un matériau en graphe dans un HLOD

- **Constat** : un matériau en graphe (`.mtlx`) ne se compile pas dans un monde : l'objet qui le
  porte reste hors du monde de la scène et de son HLOD, alors que l'éditeur de matériaux ne fait que
  des graphes.
- **En attendant** : `src/features/level/buildHlodAction.ts` laisse les maillages posés à la main
  hors du monde (`leftOut`, avec la raison).
- **À ajouter au moteur** : le compilateur évalue le graphe (le même `MaterialGraph` qu'à
  l'exécution) et le cuit en images dans l'espace UV de la primitive (couleur, normale, rugosité,
  métal, émission, opacité, occlusion) ; ce qui dépend du temps ou de la caméra est figé, avec un
  avertissement.
- **Statut** : en cours.

## Machine à états d'animation et fondus

- **Constat** : le mixeur (`animation.createMixer`) joue des clips pondérés, sans fondu enchaîné,
  machine à états, blend space ni évènement de clip ; `mixer.clipAction` rend une action par clip.
- **En attendant** : `src/runtime/animationMachine.ts` (états, transitions, fondus, blend spaces),
  `animation/clipPlayer.ts`, et `animation/modelAnimator.ts`, qui écrit poids et temps chaque image.
- **À ajouter au moteur** : un graphe d'animation (états, transitions, paramètres lus sur le
  corps) ; `action.crossFadeTo`, `fadeIn`, `fadeOut` ; des blend spaces 1D et 2D synchronisés ;
  des évènements de clip (`clip.events` lus et écrits dans le glTF, `action.onEvent`,
  `action.onFinished`) ; plusieurs actions d'un même clip.
- **Statut** : à demander.

## Clips sans maillage et reciblage

- **Constat** : le compilateur refuse un glTF sans maillage (un clip seul) ; le moteur ne recible
  pas un clip d'un squelette à l'autre et ne distingue pas les articulations d'un modèle compilé de
  ses nœuds de maillage.
- **En attendant** : `src/runtime/animation/motionGlb.ts` lit et écrit les fichiers de mouvement,
  `retarget.ts` recible dans la page et `modelClips.ts` en fait un `Clip` du moteur.
- **À ajouter au moteur** : compiler un fichier d'animation seul ; `animation.retarget(clip, from,
  to, { roles, restPose, chains, rootMotion, scale })`, avec des chaînes pour les squelettes qui ne
  se ressemblent pas ; les articulations à part des nœuds de maillage ; choisir un os de
  `helper.skeleton` dans une vue.
- **Statut** : à demander.

## Masques d'os, montages et root motion

- **Constat** : une action pèse sur tout le squelette : pas de masque d'os (le haut du corps seul,
  les slots d'un montage), pas d'extraction du déplacement de la racine (root motion).
- **À ajouter au moteur** : un masque par action (`action.bones` ou un poids par piste) et
  `action.rootMotion` (déplacement et rotation de la racine, retirés de la pose).
- **Statut** : à demander.

## Un modèle compilé est un sol statique par défaut

- **Constat** : le compilateur cuit chaque nœud dessiné en collisionneur statique ; rien ne dit
  « décoratif » pour un modèle entier ou pour un nœud.
- **En attendant** : `scripts/build-hero.ts` retire `physics.json` du cache de Hero.
- **À ajouter au moteur** : une option de compilation ou de chargement « décoratif » (sans
  collision), par modèle ou par nœud.
- **Statut** : à demander.

## Requête physique à chaque image

- **Constat** : un `world.raycast(ray, { shape })` de la physique lancé à chaque image (la caméra
  hors des murs) retient les pas : le personnage se fige.
- **En attendant** : `src/runtime/armProbe.ts` lance le rayon GPU (`objects`, `skip`, `reach`) sur
  la liste des objets qui ont un corps, refaite toutes les 30 questions.
- **À ajouter au moteur** : des requêtes physiques qui ne retiennent pas les pas, ou un filtre
  « collisionneurs seulement » dans les `RaycastOptions` de `world.raycast`.
- **Statut** : à demander.

## Caméra posée sur le personnage

- **Constat** : en première personne, la caméra des contrôles `character` est l'œil : le décalage
  du bras est ignoré sans longueur et tourne avec le tangage, si bien qu'en regardant en bas la
  caméra entre dans la tête.
- **En attendant** : `src/runtime/character.ts` fait avancer les contrôles lui-même et pose la
  caméra tournée du seul lacet (`seatedEye`), accrochée à l'os de la tête (`headMount.ts`).
- **À ajouter au moteur** : un décalage de la caméra dans le repère du corps (lacet seul), et une
  caméra accrochée à un os du modèle.
- **Statut** : à demander.

## Ce qu'un type de véhicule ne lit pas

- **Constat** : la table `IGNORED` (`physics/vehicle/vehicle.ts`), qui dit les options qu'un type
  de véhicule ne lit pas, n'est pas exportée.
- **En attendant** : `scripts/engine-schema.ts` l'exporte pour sa seule construction
  (`PRIVATE_TABLES`) et l'écrit dans `vehicleKinds` du schéma.
- **À ajouter au moteur** : exporter `IGNORED`, à côté de `VEHICLE_SPECS`.
- **Statut** : à demander.

## L'unité d'un angle

- **Constat** : les tables du moteur ne disent pas l'unité d'un champ ; seule sa phrase dit
  « radian ».
- **En attendant** : `scripts/engine-schema.ts` (`withAngles`) marque `format: 'angle'` les champs
  dont la phrase anglaise dit « radian » : une phrase reformulée changerait l'unité sans bruit.
- **À ajouter au moteur** : l'unité de chaque champ dans ses tables.
- **Statut** : à demander.

## Le pion : un bras de caméra et une prise en main pour tout corps

- **Constat** : seul le personnage a un bras de caméra (`characterArm.ts`), sans tous les champs du
  bras de référence ; un véhicule, un avion ou un pion mû par script n'en ont pas, et chaque sorte
  de contrôles prend sa cible à sa façon.
- **En attendant** : `src/runtime/pawnRig.ts` (`chaseArm`) suit les autres corps et relie chaque
  Déplacement à ses contrôles ; les champs absents sont grisés (`PawnPartSections.tsx`).
- **À ajouter au moteur** : un bras accroché à n'importe quel objet, que les contrôles `character`
  utilisent aussi (longueur, décalages du bout et de la cible, héritage axe par axe ou regard du
  joueur, retards en position et en rotation, sonde dans le canal de la caméra, caméra posée sans
  une image de retard), et `world.controls.possess(cible)` pour un personnage, un véhicule ou un
  pion de la page. Les champs du bras sous les noms que l'éditeur lit : `armTargetOffset`,
  `armProbeChannel`, `armFollowsLook`, `armInheritYaw`, `armInheritRoll`, `armRotationLag`,
  `armRotationLagSpeed`, `armLagSubstepping`, `armLagMaxTimeStep`, `armDrawLagMarkers`.
- **Statut** : en cours (partie A).

## Le pivot du bras hors de l'axe du corps

- **Constat** : le bras du moteur tourne toujours autour de l'œil, sur l'axe du corps
  (`characterUpdate.ts`, `onArm`) ; il n'a pas de pivot à lui.
- **En attendant** : `src/runtime/character.ts` (`pivotHeightOf`) donne la hauteur de l'origine du
  Bras ressort comme hauteur de l'œil ; un bras décalé de côté ou vers l'avant tourne quand même
  autour de l'axe.
- **À ajouter au moteur** : un pivot du bras réglable (`armPivot`, un point dans le repère du corps,
  l'œil par défaut, descendu avec le corps accroupi).
- **Statut** : à demander.

## Le bras ressort contre un obstacle

- **Constat** : devant un obstacle, le bras rentre et ressort d'un coup (`characterArm.ts` pose la
  caméra à la part libre, sans vitesse) ; il ne sait que se raccourcir, jamais arrêter la caméra
  contre l'obstacle en gardant sa longueur.
- **En attendant** : `src/features/details/PawnPartSections.tsx` laisse la ligne « Contre un
  obstacle » grisée sur « Raccourcir le bras ».
- **À ajouter au moteur** : deux vitesses du bras, vive pour rentrer, douce pour ressortir ; un
  choix `armObstacle` : `shorten` (aujourd'hui) ou `block`, une sphère de rayon `armProbeRadius`
  qui glisse le long de l'obstacle et s'y arrête, sans raccourcir le bras.
- **Statut** : à demander.

## Le pion : avion, bateau, sous-marin et fusée

- **Constat** : la famille `vehicle` n'a ni avion (portance, décrochage, gouvernes), ni bateau
  (hélice, gouvernail), ni ballast de sous-marin, ni propulseur ; l'eau (`world.physics.water`)
  fait flotter mais ne pilote pas.
- **En attendant** : `src/runtime/aerodynamics.ts` fait voler l'avion par des forces données une
  fois par image ; bateau, sous-marin et fusée prennent le Déplacement « Par script ».
- **À ajouter au moteur** :
  - `vehicle.aircraft(body, options)`, à chaque pas de la physique : surfaces portantes avec leur
    courbe et leur décrochage, gouvernes, poussée, train d'atterrissage ;
  - `vehicle.boat(body, options)` : hélices, gouvernail selon la vitesse de l'eau, traînée de coque
    en long et en travers ; un ballast et une tenue de profondeur pour un sous-marin ;
  - un propulseur sur un corps (point, direction, poussée, manette, tuyère orientable), appliqué à
    chaque pas.
- **Statut** : à demander.

## Modes d'affichage du viewport (ceux d'AI Desktop Studio)

- **Constat** : remplacer le cube ambiant (`world.ambientCubemap`) n'ôte pas la lumière du ciel du
  module : les modes Studio et Matière restent éclairés par le ciel.
- **En attendant** : `src/engine/displayMode.ts` éteint les lumières de la scène et pose une
  lumière de studio neutre.
- **À ajouter au moteur** : un éclairage de studio qui remplace aussi la lumière du ciel le temps
  d'une vue.
- **Statut** : à demander.

## HLOD par objet d'un modèle compilé

- **Constat** : une règle du compilateur vise un nœud par son nom ou par son rang
  (`match: { index }`), et un rang change quand la source change.
- **En attendant** : `src/features/compile/hlodModel.ts` vise l'objet par son nom quand il est seul
  à le porter, sinon par `{ index }`.
- **À ajouter au moteur** : `match: { path }`, un nœud par son chemin (une piste).
- **Statut** : à demander.

## Paramètres de matériau qu'un matériau de page ne lit pas

- **Constat** : un matériau de page ne transmet ni `normalScale`, ni `aoMapIntensity`, ni
  `displacementMap` sans graphe ; `anisotropy` et `iridescence` ne sont pas dessinés ; aucune table
  ne dit quels paramètres chaque sorte lit.
- **En attendant** : `src/runtime/materialParams.ts` (`kindReads`) n'offre dans Détails que ce que
  chaque sorte lit.
- **À ajouter au moteur** : ces paramètres lus sur un matériau de page (`displacementMagnitude` et
  `displacementCenter` compris), l'anisotropie, et une table publique « sorte → paramètres et
  cartes lus ».
- **Statut** : à demander.

## Réglages de lumière de l'éditeur de référence sans champ

- **Constat** : `Light.decay` est déclaré mais jamais lu ; ni biais ni netteté d'ombre par lumière,
  ni portes ni image publique sur une lumière rectangulaire, ni profil IES à l'exécution, ni fondu
  des cascades du soleil.
- **À ajouter au moteur** : `shadowBias`, `shadowSlopeBias`, `shadowSharpen` ; `barnDoorAngle`,
  `barnDoorLength` ; `iesProfile` (avec `useIesIntensity`, `iesIntensityScale`) sur `Light` ;
  `sourceTexture` public ; `maxDistanceFadeRange` ; `shadowDistanceFadeoutFraction` ; lire `decay`
  ou le retirer.
- **Statut** : à demander.

## Corps : ce que BodyInstance règle en plus

- **Constat** : `PhysicsBodyOptions` n'a ni vitesse angulaire maximale, ni décalage du centre de
  masse, ni échelle d'inertie, ni « démarre endormi » ; le schéma ne décrit pas les champs
  structurés (`damping`, `customDepthStencilWriteMask`, `shadowCapsules`).
- **En attendant** : Détails dessine l'amortissement à la main, écrit par `engine.setActorFields`.
- **À ajouter au moteur** : `maxAngularVelocity`, `centerOfMassOffset`, `inertiaScale`,
  `startAwake` ; la description des champs structurés dans une table que le schéma lit.
- **Statut** : à demander.

## Feuillage

- **Constat** : pas de tampon d'instances public : chaque instance est un placement de son modèle
  (environ 100 ko de mémoire JS), `castShadow` écrit sur des milliers coûte plus d'une seconde par
  image, et il n'y a ni distance d'affichage par instance ni rayon synchrone sur un modèle compilé.
- **En attendant** : `src/runtime/foliageSurface.ts` ne bâtit des placements que pour les cellules
  proches (`FOLIAGE_LIVE_BUDGET`) ; `foliageTrace.ts` pose le pinceau sur les terrains et les
  formes simples de la scène seulement.
- **À ajouter au moteur** :
  - une API d'instances (`object.instances(source, { capacity })`, `setMatrices`, `setCount`,
    `visible` et `castShadow` par lot) avec une distance de fondu par instance (`cullDistance`) ;
  - `PerInstanceRandom` et des données par instance lisibles dans le graphe de matériau ;
  - un rayon synchrone et un test de chevauchement sur un modèle compilé, et ses triangles
    lisibles par la page (Remplir, filtre Feuillage) ;
  - une option « décoratif » (sans collision) par placement ;
  - l'herbe générée sur le GPU d'après une couche de poids ;
  - une vignette d'un modèle prise dans le monde existant sans en changer la vue ;
  - un groupe de qualité « Feuillage » ;
  - les états de découpe d'un placement (`CutReadiness`) rendus quand le monde l'oublie.
- **Statut** : en cours.

## Sequencer : courbes, booléens, évènements, son et caméra ciné

- **Constat** : le mixeur n'a qu'une interpolation par piste, sans tangente par clé ; un booléen
  ne s'anime pas ; une action ne prévient de rien ; `Camera` n'a ni focale ni capteur ; rien ne
  pose tous les clips à un instant donné.
- **En attendant** : `src/runtime/sequenceCurve.ts` évalue les courbes, `sequencePlayer.ts` écrit
  chaque image ce qu'elles animent, `sequenceAnimation.ts` donne les poses à la tête et
  `sequenceAudio.ts` joue les sons par Web Audio.
- **À ajouter au moteur** :
  1. des clés à interpolation propre (constante, linéaire, Hermite) avec tangentes et poids ;
  2. des pistes booléennes et d'énumérations à paliers (`visible`, `castShadow`) ;
  3. des évènements d'action : fin, tour de boucle, marqueurs (`onEvent`) ;
  4. une API son synchronisée à l'horloge du monde (voir « Son ») ;
  5. une caméra ciné : focale, capteur, ouverture et mise au point portées par la caméra et
     animables ;
  6. `mixer.evaluate(time)`, une pose à un instant pour tous les clips (facultatif).
- **Statut** : à demander.

## Matériau d'un modèle compilé, par placement

- **Constat** : `world.setMaterial` et `assignMaterial` changent toutes les copies d'un modèle ;
  `LoadedModel` n'expose ni ses matériaux ni ses emplacements.
- **À ajouter au moteur** : `LoadedModel.materials` (par nom et par rang) et
  `LoadedModel.setMaterial(slot, patch | Material)`, propres à ce placement, avec les cartes d'une
  page.
- **Statut** : à demander.

## Image d'un modèle compilé

- **Constat** : l'image d'un modèle est cuite en chaîne de niveaux que le texturage virtuel lit
  depuis le cache ; rien de public ne la remplace en place pour toutes les copies du modèle.
- **En attendant** : `src/features/image/livePublisher.ts` ne publie rien en direct pour elle : ⌘S
  l'écrit dans le modèle, le recompile, et la scène recharge les acteurs qui le portent.
- **À ajouter au moteur** : `LoadedModel.setImage(index, ImageBitmap)`, qui remplace la chaîne cuite
  comme une texture vivante, et `LoadedModel.resetImage(index)` ; à défaut,
  `LoadedModel.materials` (entrée précédente).
- **Statut** : à demander.

## Graphe de matériau : la table des nœuds hors du schéma publié

- **Constat** : la table des nœuds du graphe (entrées, propriétés, sorties, description) n'est pas
  dans le schéma publié par le moteur.
- **En attendant** : `scripts/engine-material-graph.ts` l'écrit depuis `NODE_SPECS`.
- **À ajouter au moteur** : cette table dans le schéma publié.
- **Statut** : à demander.

## Instances de matière et collections de paramètres

- **Constat** : le moteur n'a ni instance de matière (un parent et des valeurs surchargées qui
  partagent son programme), ni interrupteur statique.
- **En attendant** : `src/runtime/materialGraph.ts` résout les instances, leurs surcharges et les
  interrupteurs statiques ; `src/model/materialFunctions.ts` aplatit les fonctions, que le moteur
  sait appeler mais que l'éditeur ne lui confie pas encore.
- **À ajouter au moteur** : `material.instance(parent, values)` et un interrupteur statique.
- **Statut** : à demander.

## Un matériau porté dans deux mondes

- **Constat** : un même `Material` à graphe porté dans deux mondes n'est dessiné que dans l'un ;
  l'autre garde son matériau par défaut, sans message.
- **En attendant** : `src/runtime/materialFiles.ts` construit un fichier de matière une fois par
  scène, jamais partagé d'une scène à l'autre.
- **À ajouter au moteur** : des matériaux et des textures partageables entre mondes, ou un refus qui
  le dise.
- **Statut** : à demander.

## Un appareil WebGPU par monde

- **Constat** : chaque monde demande son propre appareil WebGPU ; les vues de `world.addView`
  partagent scène, ciel, fond et exposition ; un monde d'aperçu alloue bien plus qu'il ne dessine
  (937 Mio pour un canvas de 256 × 144, dont 391 Mio d'ombres).
- **En attendant** : `src/hooks/usePreviewWorld.ts` ouvre un monde par onglet d'aperçu, rendu dix
  secondes après qu'il passe derrière ; `src/engine/captureStage.ts` en tient un seul pour les
  vignettes.
- **À ajouter au moteur** : plusieurs mondes sur un appareil (`createWorld(canvas, { device })`, ou
  des scènes par vue avec leur ciel, leur exposition et leurs contrôles) ; un monde d'aperçu qui
  n'alloue que ce qu'il dessine.
- **Statut** : à demander.

## Particules

- **Constat** : chaque pool coûte environ 0,08 ms passé une douzaine, quel que soit son nombre de
  particules ; un maillage de particule ne se prend pas d'un modèle chargé.
- **En attendant** : `src/runtime/particles/` fait un pool par émetteur ; les maillages de
  particule (cube, éclat, gemme, feuille) sont faits par l'éditeur.
- **À ajouter au moteur** : plusieurs émetteurs dans un pool, ou un pool qui coûte moins à vide ;
  un maillage de particule pris d'un `LoadedModel`.
- **Statut** : à demander.

## Bibliothèque de modèles

- **Constat** : la bibliothèque (`features/library`) est faite sans code moteur ; il lui manque
  surtout des émetteurs enfants, des particules éclairées et la lumière émise par un effet.
- **En attendant** : `src/model/particleLibrary/recipes.ts` empile des émetteurs étagés par leurs
  rafales ; un flash s'accompagne d'une lumière posée par une séquence (`explosionBeat`).
- **À ajouter au moteur** : des émetteurs enfants (une traînée par fusée, une explosion en fin de
  vol), des particules éclairées, une lumière émise par un effet. Puis, côté matières : un nœud de
  dérivée (ddx, ddy), l'identifiant de cellule du bruit Voronoi, un flou de post-traitement ; côté
  séquences : fondu de l'image, mise au point, exposition, ciel et soleil, brouillard, opacité et
  émission d'une matière, ralenti ; côté interfaces et contrôles : barre remplie depuis la droite,
  liste qui défile, dégradé, image changée par un script, reconfiguration des touches, souris comme
  liaison, croix sur un `axis2`, manette par joueur ; côté animation : rotation de racine.
- **Statut** : à demander.

## Son : écouteur, sources spatiales, horloge et occlusion

- **Constat** : le moteur n'a aucun son : ni écouteur, ni source posée sur un nœud, ni horloge
  audio liée au monde, ni requête d'occlusion sur un canal ; le monde lui-même n'a pas de pause (le
  `time` des graphes de matériau continue).
- **En attendant** : `src/runtime/audio/` joue les sons par Web Audio sur un contexte de la page,
  l'écouteur recopié de la caméra à chaque image, l'occlusion par `world.raycast`.
- **À ajouter au moteur** :
  1. un écouteur (`world.listener`) et des sources spatiales posées sur un nœud
     (`object.sound(buffer, { loop, volume, pitch, attenuation })`) ;
  2. une horloge audio liée à celle du monde (pause, reprise, ralenti, `seek` exact), et une pause
     du monde ;
  3. une requête d'occlusion sur un canal de visibilité, qui dise ce qui bloque et ce qui laisse
     passer ;
  4. la réverbération d'un volume et des zones intérieur / extérieur, réflexions précoces comprises.
- **Statut** : à demander.

## Vignettes du Navigateur de contenu : un rendu hors écran

- **Constat** : une vignette demande un monde et un canevas ; une capture rend une couleur à alpha
  inversé (`film.propagateAlpha`), sur un fond, sans lissage.
- **En attendant** : `src/engine/captureStage.ts` tire l'objet seul sur fond noir, au double de sa
  taille, et `clearedPixels` inverse l'alpha et divise la couleur par la couverture.
- **À ajouter au moteur** : `capture.object(object, { size, direction, sky })` hors écran, sans
  monde ni canevas à tenir ; `capture.buffer(world, { size, samples })` à l'alpha droit, sans fond,
  lissée.
- **Statut** : à demander.

## Un modèle chargé remplacé dans le même changement

- **Constat** : un modèle chargé retiré dans le changement qui ajoute sa nouvelle copie laisse une
  image sans l'un ni l'autre ; un maillage, lui, reste dessiné jusqu'à l'arrivée du nouveau.
- **En attendant** : `src/engine/viewport.ts` construit l'objet refait caché à côté de l'ancien et
  lui donne sa place quand `world.awaitPages` se résout.
- **À ajouter au moteur** : garder dessiné un modèle chargé retiré dans la même image qu'un ajout,
  jusqu'à ce que l'ajout ait rejoint, comme `47396316b6` le fait pour un maillage.
- **Statut** : en cours.

## Champs par nom que `fields()` ne prend pas

- **Constat** : `fields()` refuse les effets ajoutés à l'image (`Bloom`, `DepthOfField`) et ne
  liste pas `lightingChannels` d'un maillage ou d'une lumière.
- **En attendant** : `src/runtime/objectFields.ts` écrit les champs d'un effet (`writePassFields`,
  pour `runtime/post.ts`, qui en garde les valeurs par `passValues` ; un champ est un membre à
  mutateur, ou une couleur que l'effet tient, `isPassField`) et les canaux d'éclairage
  (`writeChannels`), sans les vérifications de `fields()`.
- **À ajouter au moteur** : les effets de post-process dans `fields()`, avec leurs bornes ; les
  canaux d'éclairage d'un maillage et d'une lumière.
- **Statut** : en cours.

## Réglages du monde par nom : aucun monde de test

- **Constat** : `fields().settings` et `fields().physics` refusent tout monde que `createWorld` n'a
  pas fait, et `createWorld` veut un GPU, que les tests de l'éditeur n'ont pas.
- **En attendant** : `src/engine/engineSettings.ts` écrit les réglages par les membres du monde
  (`writeValues`, `writePhysics`), sans les vérifications de `fields()`.
- **À ajouter au moteur** : un monde de test public, sans GPU, que `fields()` accepte.
- **Statut** : en cours.

## Un constructeur prend ce que `fields()` refuse

- **Constat** : `light.spot({ outerConeAngle: -1 })` ou `material.meshStandard({ roughness: NaN })`
  sont faits sans un mot, alors que `fields().set` refuse ces valeurs. Le schéma publié ne donne
  pas non plus ces bornes : un formulaire ne peut pas les montrer.
- **En attendant** : `src/runtime/build.ts` fait chaque lumière aux valeurs du moteur, puis écrit
  les siennes par nom (`writeOverrides`) ; les paramètres d'un matériau, d'un acteur ou d'un
  fichier, sont d'abord essayés sur un matériau de sa sorte (`checkedParameters`), et l'action
  `engine.setActorFields` essaie de même chaque valeur avant de la garder (`refusedAfresh`).
- **À ajouter au moteur** : des constructeurs qui vérifient leurs options comme `fields().set`, avec
  la même erreur ; ces bornes dans le schéma des champs (`OBJECT_DEFAULTS_SCHEMA.fields`).
- **Statut** : en file d'attente.

## Image de fond et ciel généré

- **Constat** : une image ou une vidéo de fond est une grande sphère vue de l'intérieur : ce qui est
  plus loin qu'elle est caché, alors qu'un fond n'a pas de distance.
- **En attendant** : `src/runtime/sky/skyDome.ts` lui donne un rayon entre le plan lointain et ce
  qu'il entoure.
- **À ajouter au moteur** : un vrai fond à l'infini.
- **Statut** : en cours.

## Une image de ciel à côté du module

- **Constat** : avec un dôme d'image (`material.meshBasic({ sky: true })`), la lumière du ciel en
  temps réel ne suit pas quand elle est allumée après coup ou qu'un objet bouge ; la première image
  d'un dôme tarde parfois plus de 3 s ; `capturedScene` s'arrête sur `SURFACE_CAPTURE_BUSY`.
- **En attendant** : `src/runtime/sky/levelSky.ts` pose un dôme de 100 km qui suit la caméra, et
  `skyLight.ts` donne son cube à la lumière du ciel (`specifiedCubemap`).
- **À ajouter au moteur** : une lumière du ciel en temps réel qui suive le dôme dans ces deux cas ;
  une première image sans retard ; `capturedScene` qui ne s'arrête pas sur `SURFACE_CAPTURE_BUSY`.
- **Statut** : à demander.

## Un ciel en flottants retouché dans l'éditeur d'images

- **Constat** : le fond du ciel passe par un canevas en octets sRGB : ce qui passe le blanc s'arrête
  au blanc avant l'exposition. Rien ne dit qu'une texture tirée d'un `Float32Array` reste en
  flottants et se réécrit en place, ni n'en réécrit une seule région.
- **En attendant** : `src/runtime/sky/skyDome.ts` écrit l'image sur `texture.canvas` ; la lumière du
  ciel garde la lumière entière (`skyLight.ts`) ; `livePublisher.ts` publie au plus une image par
  quart de seconde (`SETTLE_MS`).
- **À ajouter au moteur** : une texture en flottants tirée de données de la page, documentée, que la
  carte d'un `meshBasic({ sky: true })` porte et que `needsUpdate` réécrit en place ; l'écriture
  d'une région seulement.
- **Statut** : en cours.

## Une texture tournée : le repère de sa carte de normales ne tourne pas

- **Constat** : `Texture.rotation` (et `repeat`, `offset`) transforme la coordonnée lue, mais le
  repère de la carte de normales de base se calcule sur les UV sans elle (`shadeWgsl.ts`) : tournée,
  une carte de normales éclaire ses reliefs du mauvais côté.
- **En attendant** : `src/runtime/uvTiling.ts` écrit répétition, décalage et rotation sur les UV de
  la géométrie : une géométrie neuve à chaque pas de réglage.
- **À ajouter au moteur** : appliquer la matrice de la texture aux dérivées de ce repère, comme
  `physicalUvMatrix` le fait pour le vernis.
- **Statut** : à demander.

## Réglages de la fenêtre Paramètres que rien n'atteint

- **Constat** (lu au commit `a64b90580e`) :
  - jamais transmis à la session par `sessionOptions` (`session/world/options.ts`) :
    `geometryPoolBytes`, `texturePoolBytes`, `maxTextureUploadMsPerFrame`, `exposureCurve`,
    `localExposureHighlightContrastCurve`, `localExposureShadowContrastCurve`, `importedLights`
    (forcé à `false`), `preload`, `stageProfile`, `diagnosticDetail`, `replicaCount`,
    `clearColor` ;
  - coupés par le matériel (`hardwareRayTracing()` vaut toujours `false` sur WebGPU) :
    `surfaceCacheDirectLightingHardwareRayTracing` et ses `ShadowRayBias`, `EndBias`,
    `AdaptiveShadowTracing`, `ForceTwoSided` ; `surfaceCacheDirectLightingStochastic` et ses
    `Temporal`, `TemporalMaxFramesAccumulated`, `TemporalNeighborhoodClampScale`,
    `SamplePerTexel`, `MinWeight` ; `surfaceCacheRadiosityHardwareRayTracing` et ses `Bias`,
    `NormalBias` ; `surfaceCacheRadiosityProbeOcclusion` et
    `surfaceCacheRadiosityProbeOcclusionStrength` ;
  - déclarés, lus nulle part : `customDepthOrder`, `customDepthEnableFastClear`,
    `shadowFarDistanceOverride`, `shadowCsmSplitPenumbraScale`, `shadowTransitionScale`,
    `sampledLightsHairFastClear`, `sampledLightsLightingChannels`, `shadowSmrtSamplesPerRayHair`,
    `heterogeneousVolumesSparseVoxel`, `heterogeneousVolumesSparseVoxelPerTileCulling`,
    `heterogeneousVolumesShadowsCameraDownsampleFactor` ;
  - lus, sans rien atteindre : `farShadowCulling`, `shadowOverlapScale`, `shadowFarField`,
    `shadowMaxFarCascades`, `shadowNearLevels` (seulement `sunCascades.edge`, jamais relu) ;
    `directLightingMeshDistanceFieldTrace` ; `reflectionRadianceCacheReprojectionRadiusScale` ;
    `worldStreamingPriority` (une clé de recalcul, jamais un ordre) ; `oitMethod` (un mot du texte
    de débogage) ; `cloudReprojectionBoxConstraint`, `cloudEmptySpaceSkippingCorners`,
    `skyLightAlwaysClear` ; `heterogeneousVolumesFrustumGrid` et ses `ShadingRate`,
    `NearPlaneDistance`, `FarPlaneDistance`, `DepthSliceCount`, `MaxBottomLevelMemoryInMegabytes`,
    `heterogeneousVolumesFarPlaneAutoTransition`, `heterogeneousVolumesOrthoGridShadingRate`
    (`SHADOW_GRID_BUILD.frustumGrid` vaut `false`) ;
  - une valeur sans effet : `reflectionMethod` = `off` ne coupe que le repli sur l'écran,
    `globalIlluminationMethod` = `off` vaut `scene`, `hardwareRayTracingHitLightingSkylight` =
    `standalone` vaut `off`, `surfaceCacheDilationMode` = 1 vaut 0.
- **En attendant** : `src/features/settings/gates/tables/hidden.ts` masque chacun, avec sa preuve,
  sauf les valeurs sans effet ; `scene.background` donne la couleur de fond.
- **À ajouter au moteur** : relier chaque réglage et chaque valeur à ce qu'ils promettent, ou les
  retirer du schéma ; pour le cache de surface, un tracé par triangles en calcul.
- **Statut** : à demander.

## Ombres qui changent avec la caméra, et arcs de cercle sur un modèle

- **Constat** : sur un modèle seul sous un soleil fixe, l'ombre portée sur lui-même change avec la
  distance de la caméra, et sa limite dessine parfois des arcs de cercle ; la cause n'est pas
  trouvée, aucun réglage d'ombre essayé n'y change rien.
- **À ajouter au moteur** : une ombre sur un objet immobile, sous un soleil immobile, qui ne dépend
  pas de la caméra au-delà de sa précision.
- **Statut** : à demander.

## `pose.fromBounds` ne tient pas compte de l'angle de vue

- **Constat** : `frameBounds` (`camera/framing.ts`) place l'œil à 1,9 rayon du centre quelle que
  soit l'optique : à 50°, la sphère de la boîte est coupée.
- **À ajouter au moteur** : reculer l'œil selon `fov` et `aspect` (rayon ÷ sinus du plus petit
  demi-angle).
- **Statut** : à demander.

## Un matériau ne passe pas en mélange dans une vue ouverte

- **Constat** : `world.setMaterial(id, { alphaMode: 'blend' })` est refusé
  (`MATERIAL_CLASS_CHANGE`) pour entrer dans le mélange ou en sortir ; opaque ↔ masqué passe.
- **En attendant** : l'onglet d'un modèle garde le choix, l'écrit au ⌘S et recompile ; une note le
  dit sous le matériau.
- **À ajouter au moteur** : faire entrer ou sortir les grappes d'un matériau de la passe de mélange
  dans une session ouverte.
- **Statut** : à demander.

## Modifier et sculpter un modèle dans l'éditeur

- **Constat** : une géométrie dynamique réécrite reste dessinée, mais ses os ne la plient pas, et
  seuls l'ombre et `world.raycast` la suivent ; les repères plafonnent à 65 536 sommets, sans mise
  à jour en place ; un changement de topologie redécoupe tout, en secondes.
- **À ajouter au moteur** :
  1. plus de repères que `GUIDE_VERTEX_CEILING`, et un repère mis à jour en place ;
  2. un changement de topologie sans tout redécouper, l'ancien maillage tenu à l'écran jusqu'au
     nouveau et ses ressources libérées ;
  3. un squelette dynamique : une pose de référence réécrite que les os plient encore ;
  4. cache de surface, champs de distance et traces de triangles qui suivent un maillage réécrit ;
  5. des repères à couleur par sommet, pour le dégradé du pinceau.
- **Statut** : à demander.

## Deux géométries sur les mêmes nombres

- **Constat** : deux `Geometry` posées sur le même `Float32Array` partagent leurs pages : en lâcher
  une lâche celles de l'autre, et la session échoue (`PAGE_STREAM_FAILED … HELD_PAGE_RELEASED`).
- **En attendant** : `src/runtime/geometryBlocks.ts` (`engineGeometry`) donne à chaque géométrie sa
  propre copie des nombres.
- **À ajouter au moteur** : tenir les pages par géométrie, pas par tableau, ou compter les
  géométries qui tiennent un même tableau.
- **Statut** : à demander.

## Physique d'une scène où le jeu arrive

- **Constat** : `budget`, `step` et `restitutionThreshold` (`WorldPhysicsOptions`) ne sont lus
  qu'au démarrage de la physique : une scène où le jeu arrive ne peut pas les changer.
- **En attendant** : `src/runtime/game.ts` (`creationPhysicsChanged`) garde ceux de la première
  scène et le dit dans le Journal de sortie.
- **À ajouter au moteur** : relire ces options sur un monde vivant, quitte à rouvrir sa session de
  physique.
- **Statut** : à demander.
