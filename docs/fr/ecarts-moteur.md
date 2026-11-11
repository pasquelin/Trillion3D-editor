# Écarts moteur

Ce qui manque encore à Trillion3D pour que l'éditeur fasse comme l'éditeur de référence : une
entrée par écart ouvert, avec ce que l'éditeur fait en attendant, ce qu'il faut ajouter au moteur
et où en est la demande. On retire l'entrée dès que le moteur l'apporte, ce qui reste à faire dans
l'éditeur compris ; l'historique est dans git.

## Gizmo de transformation : l'allure de celui de three

- **Constat** : une poignée du moteur n'a pas de transparence à elle (three : carrés de plan à
  50 %, cube central à 25 %) ; un axe survolé ne montre pas ses lignes d'aide, et rien ne pose une
  pointe seule, sans tige, de l'autre côté d'un axe.
- **En attendant** : `src/engine/gizmoLook.ts` (`GIZMO_STYLE`) garde le cube central blanc cassé.
- **À ajouter au moteur** : une transparence par poignée ; les lignes d'aide d'un axe survolé ; la
  pointe sans tige de l'autre côté d'un axe.
- **Statut** : en partie fait (`5f12816794`, `TransformStyle`).

## Corps des lampes et des caméras (marqueurs d'ADS)

- **Constat** : les groupes de matériaux d'une géométrie ne sont pas dessinés : `addGroup` n'a pas
  d'effet, un maillage dessine son premier matériau.
- **En attendant** : `src/engine/lightBodies.ts`, `cameraBody.ts` et `markerPaint.ts` les font de
  maillages du moteur peints par couleurs de sommet.
- **À ajouter au moteur** : des groupes de matériaux dessinés, un matériau par groupe.
- **Statut** : en partie fait (`c5ca9e1c49` : sphère partielle, `linePixels`, `editorHelper`).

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
- **Statut** : ouvert.

## Chargement par zones d'une scène

- **Constat** : une scène compilée en monde (`.t3dworld`) charge ses cellules autour de la caméra
  seule ; il manque d'autres sources, une distance de chargement par grille et des événements par
  cellule.
- **À ajouter au moteur** : d'autres sources de diffusion que la caméra (le joueur), une distance de
  chargement par grille, et un événement par cellule chargée ou libérée, que l'éditeur et les
  scripts suivent.
- **Statut** : en cours.

## HLOD d'une scène : un acteur changé après la construction

- **Constat** : un acteur changé après la construction ne peut être ni caché ni remplacé dans les
  substituts du HLOD, et un clic sur un substitut ne nomme pas l'acteur du monde qu'il remplace.
- **En attendant** : `src/features/level/builtWorld.ts` (`staleActors`) : un acteur changé depuis
  la construction est dessiné par lui-même jusqu'à la suivante, et une note dit de reconstruire.
- **À ajouter au moteur** : cacher ou remplacer un acteur dans les substituts du HLOD sans
  recompiler ; un clic sur un substitut qui nomme l'acteur du monde.
- **Statut** : en partie fait.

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

- **Constat** : les évènements d'un clip ne sont ni lus ni écrits dans le glTF.
- **En attendant** : `src/runtime/animation/motionGlb.ts` les range dans les `extras` de
  l'animation.
- **À ajouter au moteur** : `clip.events` lus et écrits dans le glTF.
- **Statut** : en partie fait (`animation.graph`, fondus, évènements de clip).

## Clips sans maillage et reciblage

- **Constat** : le compilateur refuse un glTF sans maillage, un clip seul (`IMPORT_EMPTY`) ; le
  moteur ne recible pas un clip d'un squelette à l'autre ; un os de `helper.skeleton` ne se choisit
  pas dans une vue.
- **En attendant** : `src/runtime/animation/motionGlb.ts` lit et écrit les fichiers de mouvement,
  `retarget.ts` recible dans la page et `modelClips.ts` en fait un `Clip` du moteur.
- **À ajouter au moteur** : compiler un fichier d'animation seul ; `animation.retarget(clip, from,
  to, { roles, restPose, chains, rootMotion, scale })`, avec des chaînes pour les squelettes qui ne
  se ressemblent pas ; choisir un os de `helper.skeleton` dans une vue.
- **Statut** : en partie fait.

## Un modèle compilé est un sol statique par défaut

- **Constat** : un nœud seul d'un modèle compilé ne se dit pas « décoratif » : le compilateur le
  cuit en collisionneur statique.
- **À ajouter au moteur** : l'option « décoratif » (sans collision) par nœud.
- **Statut** : en partie fait (`4e82b694e2` : `collision: false` par modèle).

## Caméra posée sur le personnage

- **Constat** : en première personne, rien ne décale la caméra des contrôles `character` dans le
  repère du corps, tourné du seul lacet : en regardant en bas, la caméra entre dans la tête ; et
  cette caméra ne s'accroche pas à un os du modèle.
- **En attendant** : `src/runtime/character.ts` fait avancer les contrôles lui-même et pose la
  caméra tournée du seul lacet (`seatedEye`), accrochée à l'os de la tête (`headMount.ts`).
- **À ajouter au moteur** : un décalage de la caméra dans le repère du corps (lacet seul), et une
  caméra accrochée à un os du modèle.
- **Statut** : en partie fait.

## Ce qu'un type de véhicule ne lit pas

- **Constat** : la table `IGNORED` (`physics/vehicle/vehicle.ts`), qui dit les options qu'un type
  de véhicule ne lit pas, n'est pas exportée.
- **En attendant** : `scripts/engine-schema.ts` l'exporte pour sa seule construction
  (`PRIVATE_TABLES`) et l'écrit dans `vehicleKinds` du schéma.
- **À ajouter au moteur** : exporter `IGNORED`, à côté de `VEHICLE_SPECS`.
- **Statut** : ouvert.

## L'unité d'un angle

- **Constat** : les tables du moteur ne disent pas l'unité d'un champ ; seule sa phrase dit
  « radian ».
- **En attendant** : `scripts/engine-schema.ts` (`withAngles`) marque `format: 'angle'` les champs
  dont la phrase anglaise dit « radian » : une phrase reformulée changerait l'unité sans bruit.
- **À ajouter au moteur** : l'unité de chaque champ dans ses tables.
- **Statut** : ouvert.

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
- **Statut** : ouvert ; se ferme avec le pion, partie A.

## Le bras ressort contre un obstacle

- **Constat** : devant un obstacle, le bras rentre et ressort d'un coup (`characterArm.ts` pose la
  caméra à la part libre, sans vitesse) ; il ne sait que se raccourcir, jamais arrêter la caméra
  contre l'obstacle en gardant sa longueur.
- **En attendant** : `src/features/details/PawnPartSections.tsx` laisse la ligne « Contre un
  obstacle » grisée sur « Raccourcir le bras ».
- **À ajouter au moteur** : deux vitesses du bras, vive pour rentrer, douce pour ressortir ; un
  choix `armObstacle` : `shorten` (aujourd'hui) ou `block`, une sphère de rayon `armProbeRadius`
  qui glisse le long de l'obstacle et s'y arrête, sans raccourcir le bras.
- **Statut** : ouvert ; se ferme avec le pion, partie A.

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
- **Statut** : ouvert.

## HLOD par objet d'un modèle compilé

- **Constat** : une règle du compilateur vise un nœud par son nom ou par son rang
  (`match: { index }`), et un rang change quand la source change.
- **En attendant** : `src/features/compile/hlodModel.ts` vise l'objet par son nom quand il est seul
  à le porter, sinon par `{ index }`.
- **À ajouter au moteur** : `match: { path }`, un nœud par son chemin (une piste).
- **Statut** : ouvert.

## Paramètres de matériau qu'un matériau de page ne lit pas

- **Constat** : `iridescence` n'est pas dessinée, et aucune table publique ne dit quels paramètres
  chaque sorte lit.
- **En attendant** : `src/runtime/materialParams.ts` (`kindReads`) n'offre dans Détails que ce que
  chaque sorte lit.
- **À ajouter au moteur** : l'iridescence dessinée ; une table publique « sorte → paramètres et
  cartes lus ».
- **Statut** : en partie fait (`normalScale`, `aoMapIntensity`, `displacementMap`, `anisotropy`).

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

## Image d'un modèle compilé

- **Constat** : l'image d'un modèle est cuite en chaîne de niveaux que le texturage virtuel lit
  depuis le cache ; rien de public ne la remplace en place pour toutes les copies du modèle.
- **En attendant** : `src/features/image/livePublisher.ts` ne publie rien en direct pour elle : ⌘S
  l'écrit dans le modèle, le recompile, et la scène recharge les acteurs qui le portent.
- **À ajouter au moteur** : `LoadedModel.setImage(index, ImageBitmap)`, qui remplace la chaîne cuite
  comme une texture vivante, et `LoadedModel.resetImage(index)`. Le repli existe déjà :
  `model.setMaterial` (`04e3245f97`).
- **Statut** : en partie fait.

## Instances de matière et collections de paramètres

- **Constat** : le moteur n'a pas d'interrupteur statique.
- **En attendant** : `src/runtime/materialGraph.ts` résout les interrupteurs statiques.
- **À ajouter au moteur** : un interrupteur statique.
- **Statut** : en partie fait (instances de matière).

## Un appareil WebGPU par monde

- **Constat** : un monde d'aperçu alloue bien plus qu'il ne dessine (937 Mio pour un canvas de
  256 × 144, dont 391 Mio d'ombres).
- **En attendant** : `src/hooks/usePreviewWorld.ts` ouvre un monde par onglet d'aperçu, rendu dix
  secondes après qu'il passe derrière ; `src/engine/captureStage.ts` en tient un seul pour les
  vignettes.
- **À ajouter au moteur** : un monde d'aperçu qui n'alloue que ce qu'il dessine.
- **Statut** : en partie fait.

## Particules

- **Constat** : chaque pool coûte environ 0,08 ms passé une douzaine, quel que soit son nombre de
  particules ; un maillage de particule ne se prend pas directement d'un modèle chargé.
- **En attendant** : `src/runtime/particles/` fait un pool par émetteur ; les maillages de
  particule (cube, éclat, gemme, feuille) sont faits par l'éditeur.
- **À ajouter au moteur** : plusieurs émetteurs dans un pool, ou un pool qui coûte moins à vide ;
  un maillage de particule pris directement d'un `LoadedModel`.
- **Statut** : en partie fait.

## Bibliothèque de modèles

- **Constat** : la bibliothèque (`features/library`) est faite sans code moteur ; il lui manque
  surtout des émetteurs enfants, des particules éclairées et la lumière émise par un effet.
- **En attendant** : `src/model/particleLibrary/recipes.ts` empile des émetteurs étagés par leurs
  rafales ; un flash s'accompagne d'une lumière posée par une séquence (`explosionBeat`).
- **À ajouter au moteur** : des émetteurs enfants (une traînée par fusée, une explosion en fin de
  vol), des particules éclairées, une lumière émise par un effet ; côté matières, un nœud de
  dérivée (ddx, ddy), l'identifiant de cellule du bruit Voronoi, un flou de post-traitement ; un
  ralenti du monde.
- **Statut** : en partie fait.

## Son : écouteur, sources spatiales, horloge et occlusion

- **Constat** : le monde n'a ni pause (le `time` des graphes de matériau continue) ni horloge
  publique à laquelle lier un son (pause, reprise, ralenti, `seek` exact).
- **En attendant** : `src/runtime/audio/` joue les sons par Web Audio sur un contexte de la page ;
  à la pause du jeu, `src/runtime/session.ts` (`hold`) arrête l'émission des particules, celles en
  vol bougent encore.
- **À ajouter au moteur** : une pause du monde et une horloge du monde publique.
- **Statut** : en partie fait.

## Vignettes du Navigateur de contenu : un rendu hors écran

- **Constat** : une vignette demande un monde et un canevas ; une capture rend une couleur à alpha
  inversé (`film.propagateAlpha`), sur un fond, sans lissage.
- **En attendant** : `src/engine/captureStage.ts` tire l'objet seul sur fond noir, au double de sa
  taille, et `clearedPixels` inverse l'alpha et divise la couleur par la couverture.
- **À ajouter au moteur** : `capture.object(object, { size, direction, sky })` hors écran, sans
  monde ni canevas à tenir ; `capture.buffer(world, { size, samples })` à l'alpha droit, sans fond,
  lissée.
- **Statut** : ouvert.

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
  `engine.setActorFields` essaie de même chaque valeur avant de la garder (`refusedEdit`). Un
  champ refusé reprend la valeur par défaut de sa sorte, lue sur un objet neuf
  (`src/runtime/objectFields.ts`, `madeAfresh`) : l'éditeur refait ainsi ce que font les
  fabriques du moteur.
- **À ajouter au moteur** : des constructeurs qui vérifient leurs options comme `fields().set`, avec
  la même erreur ; ces bornes dans le schéma des champs (`OBJECT_DEFAULTS_SCHEMA.fields`) ; la
  valeur par défaut d'un champ pour la sorte d'un objet, par exemple
  `fields().defaultOf(objet, nom)`.
- **Statut** : en file d'attente.

## Image de fond et ciel généré

- **Constat** : une image ou une vidéo de fond est une grande sphère vue de l'intérieur : ce qui est
  plus loin qu'elle est caché, alors qu'un fond n'a pas de distance.
- **En attendant** : `src/runtime/sky/skyDome.ts` lui donne un rayon entre le plan lointain et ce
  qu'il entoure.
- **À ajouter au moteur** : un vrai fond à l'infini.
- **Statut** : en cours.

## Une image de ciel à côté du module

- **Constat** : la première image d'un dôme d'image (`material.meshBasic({ sky: true })`) tarde
  parfois plus de 3 s.
- **À ajouter au moteur** : une première image du dôme sans retard.
- **Statut** : en partie fait.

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

## Réglages de la fenêtre Paramètres que rien n'atteint

- **Constat** (lu au commit `b0acd55fdd`) : ces réglages ne sont nommés que dans leur table de
  règles, lus nulle part : `shadowCsmSplitPenumbraScale`, `shadowTransitionScale`,
  `sampledLightsHairFastClear`, `sampledLightsLightingChannels`, `heterogeneousVolumesSparseVoxel`
  et `heterogeneousVolumesSparseVoxelPerTileCulling`,
  `heterogeneousVolumesShadowsCameraDownsampleFactor`, `directLightingMeshDistanceFieldTrace`,
  `reflectionRadianceCacheReprojectionRadiusScale`.
- **En attendant** : `src/features/settings/gates/tables/hidden.ts` masque chacun, avec sa preuve.
- **À ajouter au moteur** : relier chacun à ce qu'il promet, ou le retirer du schéma.
- **Statut** : en partie fait.

## Ombres qui changent avec la caméra, et arcs de cercle sur un modèle

- **Constat** : sur un modèle seul sous un soleil fixe, l'ombre portée sur lui-même change avec la
  distance de la caméra, et sa limite dessine parfois des arcs de cercle ; la cause n'est pas
  trouvée, aucun réglage d'ombre essayé n'y change rien.
- **À ajouter au moteur** : une ombre sur un objet immobile, sous un soleil immobile, qui ne dépend
  pas de la caméra au-delà de sa précision.
- **Statut** : ouvert.

## Un matériau ne passe pas en mélange dans une vue ouverte

- **Constat** : `world.setMaterial(id, { alphaMode: 'blend' })` est refusé
  (`MATERIAL_CLASS_CHANGE`) pour entrer dans le mélange ou en sortir ; opaque ↔ masqué passe.
- **En attendant** : l'onglet d'un modèle garde le choix, l'écrit au ⌘S et recompile ; une note le
  dit sous le matériau.
- **À ajouter au moteur** : faire entrer ou sortir les grappes d'un matériau de la passe de mélange
  dans une session ouverte.
- **Statut** : ouvert.

## Modifier et sculpter un modèle dans l'éditeur

- **Constat** : un changement de topologie redécoupe encore tout le maillage, et rien n'est fait
  pendant le trait ; une pose de référence réécrite n'est pas pliée par les os.
- **À ajouter au moteur** :
  1. un changement de topologie qui ne redécoupe que ce qui change, et dès le trait ;
  2. un squelette dynamique : une pose de référence réécrite que les os plient encore.
- **Statut** : en partie fait.

## Physique d'une scène où le jeu arrive

- **Constat** : `budget`, `step` et `restitutionThreshold` (`WorldPhysicsOptions`) ne sont lus
  qu'au démarrage de la physique : une scène où le jeu arrive ne peut pas les changer.
- **En attendant** : `src/runtime/game.ts` (`creationPhysicsChanged`) garde ceux de la première
  scène et le dit dans le Journal de sortie.
- **À ajouter au moteur** : relire ces options sur un monde vivant, quitte à rouvrir sa session de
  physique.
- **Statut** : ouvert.
