# Écarts moteur

Ce qui manque à Trillion3D pour que l'éditeur fasse comme l'éditeur de référence, ce que l'éditeur fait en
attendant, et ce qu'il faudrait ajouter au moteur. Une entrée par écart. On la retire quand le
moteur l'apporte et que l'éditeur s'en sert.

## Gizmo de transformation dessiné par-dessus la scène

- **Constat (corrigé)** : depuis le moteur `b450ca8a71`, `controls.transform` dessine ses
  poignées en guides du premier plan (comme le `SDPG_Foreground` de l'éditeur de référence) : après l'image finale
  et l'anticrénelage temporel, avec leur propre profondeur, sans ombre, et rien de la scène ne les
  cache. Le survol et le clic testent un rayon sur les seules poignées : une flèche plongée dans un
  mur s'attrape. En vue orthographique, l'axe tourné vers la caméra et les anneaux ou carrés vus
  par la tranche ne sont pas dessinés. Les options `size`, `thickness` et `colors` donnent son
  allure au gizmo, et `world.guides` accepte `foreground: true`.
- **Fait dans l'éditeur** : `src/engine/gizmoLook.ts` (`GIZMO_STYLE`) donne l'allure de three
  aux poignées des acteurs (`src/engine/viewport.ts`) et du feuillage (`foliageGizmo.ts`) :
  l'épaisseur fine (`0.55`), la taille d'ADS (entrée suivante) et les couleurs du
  `TransformControls` d'ADS (axes rouge, vert, bleu purs, poignée active jaune `#ffff00`). Les aides
  du joueur (`src/engine/rigAids.ts` : la capsule et le bras rouge de la caméra) sont des guides du
  premier plan, dessinés par-dessus le corps comme dans ADS.
- **Constat (corrigé)** : depuis le moteur `58d1338e96`, chaque poignée a son propre matériau ;
  survolé, un carré de plan s'allume avec les deux axes qu'il déplace, comme dans three.
- **Reste au moteur** : la transparence de three (carrés de plan à 50 %, cube central à 25 %) :
  les poignées du moteur sont opaques, d'où le cube central gardé blanc cassé. Une tige du moteur
  (`thickness` 0,55) est environ deux fois plus large que celle de three : plus fine, elle ne
  s'attraperait plus (voir « Poignées fines difficiles à attraper »).
- **Fait** : le réglage « Taille des poignées » (le `TransformWidgetSizeAdjustment` de l'éditeur de référence) est
  dans les réglages de la vue 3D, comme dans ADS (voir l'entrée suivante).

## Taille du gizmo réglable en direct

- **Constat (corrigé)** : depuis le moteur `5cee773763`, `TransformControls.setSize(part)` règle
  en direct la longueur des poignées (une part de la hauteur du canevas, lue par `size`), un
  glissé en cours suit, et la même valeur ne demande aucune image. Les options `tipScale` (pointes
  et cubes) et `squareScale` (carrés de plan) s'ajoutent à `thickness`.
- **Fait dans l'éditeur** (moteur épinglé à `4c50f985e3`) : `src/engine/gizmoSize.ts` porte celui
  d'ADS (plafond : jamais plus larges que ce qu'elles tiennent, corps des lampes et des caméras
  compris, un groupe vide gardant la taille préférée), compté en unités de three puis converti en
  part du canevas (`handleShareOf`), et
  `src/engine/viewport.ts` l'applique à l'attache, au changement du réglage et à chaque image. Les
  pointes sont à 5/6 (`tipScale`) pour qu'une flèche ait les proportions de celle de three : tige
  jusqu'à 0,5, pointe jusqu'à 0,6 ; les carrés de plan tombent alors sur ceux de three (0,15 à
  0,15). Le réglage `three.gizmoSize` (0,75 à 2, 0,75 par défaut, les textes d'ADS dans les 15
  langues) se règle aussi par l'action `viewport.setHandleSize`.
- **Fait** (moteur `58d1338e96`) : `bothSides` dessine la flèche et le bras d'échelle de l'autre
  côté de chaque axe, `scalePlanes` les carrés de plan en mode échelle, `tipWidth: 0.8` ramène le
  rayon d'une pointe à 0,04 (contre 0,05) et `cubeScale` (≈ 0,83) les cubes d'échelle à 0,08,
  de 0,5 à 0,58 comme ceux de three (`ENGINE_UNIT.scale` vaut 0,58 dans `gizmoSize.ts`).
- **Reste au moteur** : les deux anneaux de l'écran de three (gris à 0,5, jaune à 0,75) et ses
  anneaux d'axe en demi-cercles tournés vers la caméra ; de l'autre côté d'un axe, three pose la
  pointe ou le cube sans tige, le moteur trace la tige ; l'octaèdre central du mode déplacement ;
  les lignes d'aide de three le long des axes survolés ; le cube central d'échelle à 0,12 contre
  0,1 (une fois et demie un cube, contre une fois et quart chez three).

## Corps des lampes et des caméras (marqueurs d'ADS)

- **Constat** : ADS dessine chaque lampe par un corps (`lightBodies.ts` : soleil, ampoule, spot à
  volets, globe ciel-sol, sphère à anneaux) et chaque caméra par une caméra de cinéma
  (`cameraBody`), faits de maillages three à plusieurs matériaux et de `LineSegments`. Le moteur
  n'a pas de quoi les reprendre tels quels :
  - ses boîtes et cylindres n'ont pas de groupes de matériaux par face ;
  - sa sphère n'a pas d'ouverture (`phiStart` / `thetaLength`) ;
  - ses maillages projettent une ombre par défaut ;
  - `world.raycast` attrape une ligne à 1 m par défaut, là où le clic d'ADS passe sur des faces ;
  - aucun drapeau ne tient un repère d'éditeur hors de la lumière indirecte.
- **En attendant** : `src/engine/lightBodies.ts`, `cameraBody.ts`, `markerPaint.ts` et
  `markerPose.ts` portent ceux d'ADS sur les maillages du moteur. Les faces sont ombrées par
  couleurs de sommet, les demi-globes sont des `lathe`, et `castShadow` est coupé. Le rectangle
  (`rectArea`), absent d'ADS, a pour corps une boîte à lumière.
  - Un clic passe sur les contours d'un corps (`markerOutlines`).
  - Un dépôt passe sur les corps, comme le `isScenery` d'ADS (`markersIn`, `viewport.sceneryAt`).
    Cela vaut aussi pour la boîte d'un déclencheur et le départ du joueur.
  - Les modes argile et fil de fer ne touchent pas aux lignes (`displayMode.ts`).
  - Les corps des lampes pendent sous la lampe dans le seul monde de l'éditeur (ni en jeu, ni dans
    un export). Tous les marqueurs sont cachés pendant les captures.
- **À ajouter au moteur** : des groupes de matériaux sur les formes de base, une sphère partielle,
  une tolérance de clic en pixels, et un drapeau « aide d'éditeur » (pas d'ombre, pas de lumière
  indirecte, pas de capture).

## Quatre vues sur un seul canevas

- **Constat** : `world.addView({ viewport })` sait dessiner une vue sur un rectangle du canevas du
  monde, comme le scissor d'ADS. Mais la vue principale dessine toujours son canevas entier, à
  son rapport largeur/hauteur. Et `controls.transform`, `world.raycast` et `canvasRay` lisent le
  pointeur sur un canevas entier, à travers une seule caméra (`TransformHost.canvas`). Des poignées
  posées sur un quart du canevas recevraient donc des clics normalisés sur le tout.
- **En attendant** : `src/engine/quadView.ts` donne le premier quart au canevas du monde et les
  trois autres à trois canevas à eux (`world.addView({ canvas, camera })`), placés avec
  l'arithmétique d'ADS (`paneRects`). Chaque canevas a son contrôle de transformation ; seul celui
  du quart sous le pointeur est attaché.
- **À ajouter au moteur** : un rectangle pour la vue principale (ou ne pas la dessiner quand des
  vues la couvrent), et un rectangle sur `TransformHost` et `canvasRay`, comme le
  `TransformControls.viewport` de three qu'ADS utilise.

## Guides du premier plan dans chaque vue

- **Constat** : les guides (`world.guides`) sont dessinés dans toutes les vues d'un monde, les
  poignées du gizmo comprises. Un contrôle se dimensionne et cache ses axes vus par la pointe pour
  sa seule caméra : en quatre vues, la même paire de poignées paraît dans les quatre, à la taille
  du quart où l'on travaille. ADS fait de même avec son unique gizmo.
- **En attendant** : une seule paire de poignées attachée à la fois, celle du quart sous le
  pointeur.
- **À ajouter au moteur** : des guides par vue (ou des poignées dimensionnées par vue au moment
  du dessin), pour que chaque quart montre ses poignées à sa taille.

## Poignées fines difficiles à attraper

- **Constat** : le moteur choisit la poignée sous le pointeur sur ses seuls triangles dessinés
  (`transformPick.ts`). Avec l'épaisseur fine de l'éditeur (`thickness: 0.55`), la tige d'une
  flèche fait un à deux pixels de large dans un quart de vue : mesuré dans la vue de dessus, un
  clic à un pixel de la tige est parti en rectangle de sélection. Le gizmo de three qu'utilise ADS
  attrape sur des volumes invisibles plus gros que ce qu'il dessine.
- **En attendant** : la pointe de la flèche, plus large, s'attrape bien.
- **À ajouter au moteur** : une tolérance d'attrapé en pixels, ou des volumes d'attrapé plus
  larges que les pièces dessinées.

## Sens des champs du ciel

- **Constat** : les tables de règles du module de ciel (`atmosphere`, `sun`, `skyLight`,
  `heightFog`, `clouds`) donnent les types, bornes et défauts, mais pas de description lisible des
  champs.
- **En attendant** : le panneau Détails affiche le nom du champ.
- **À ajouter au moteur** : une description par champ, comme les familles de réglages.

## Terrain

- **Constat** : les exemples `a-terrain-from-a-height-map` (maillage depuis une carte de hauteurs)
  et `rolling-on-terrain` (vallée compilée, height field cuit) montrent ce que le moteur fait déjà.
  Les instances existent en partie : `scene.load` rend un autre placement sur les mêmes pages, et
  des maillages qui partagent leur géométrie en dessinent 100 000. Il n'a ni acteur terrain, ni
  heightfield public (la physique en cuit un pour les modèles compilés seulement), ni LOD de terrain, ni couches de matériaux peintes, ni
  forme de collision `heightfield` dans `PhysicsShape`. Une géométrie déclarée
  `usage = 'dynamic'` qui rejoint un monde déjà ouvert n'est pas dessinée (mesuré sur le commit
  épinglé `0703b4de` : le même maillage en `static` s'affiche, en `dynamic` non ; présent au
  chargement de la scène, il s'affiche ; devenu dynamique en cours de trait, il s'efface).
- **En attendant** : le mode Paysage de l'éditeur porte le terrain d'AI Desktop Studio dans son
  format (`world.layers` : heightmap OpenEXR float32, retouches en deltas compressés par chunk,
  masques, 4 matières de sol pondérées par une image RGBA, dispersions). Le rendu
  (`src/runtime/terrainSurface.ts`) découpe le terrain en chunks de 64 échantillons, un maillage
  moteur par chunk, réécrit en place à chaque coup de pinceau. Une géométrie réécrite sur deux
  images de suite devient dynamique d'elle-même (`geometry-dynamic`) et disparaît alors (mesuré :
  les chunks touchés par un trait s'effaçaient) ; l'éditeur espace donc les envois d'un même chunk
  de trois images, et le moteur le découpe de nouveau à chaque envoi. Les matières de sol sont mélangées
  par un graphe de matériau qui lit l'image des poids (texture de données mise à jour en place
  pendant la peinture). En jeu, chaque chunk est un corps statique `{ type: 'triangles' }`. La
  construction se fait sur le fil principal (ADS la fait dans un worker) : instantanée jusqu'à
  257², sensible à 1025². Pas de LOD : tous les chunks sont dessinés à pleine résolution, ce que
  la géométrie virtualisée du moteur absorbe tant que le terrain reste moyen. Les props d'une
  dispersion sont des placements de modèles compilés (`scene.load` d'un manifeste déjà lu), sans
  collision.
- **À ajouter au moteur** : un acteur terrain (heightfield par tuiles qui suit la vue, LOD sans
  couture, écriture partielle d'une région de hauteurs), une forme physique `heightfield` (Jolt
  `HeightFieldShape`) modifiable par région, des couches de matériaux peintes (poids par texture
  et mélange natif, normales comprises), une API d'instances placées à l'exécution pour le
  feuillage, et la géométrie dynamique ajoutée à un monde ouvert.

## Réécriture d'un terrain pendant un trait de pinceau

- **Constat** (mesuré le 2026-11-05, épingle `9298aa733e`, Chrome sans écran) : un chunk réécrit
  (géométrie statique) est découpé de nouveau, et chacune de ses pages servie par
  `URL.createObjectURL(new Blob(…))` (`geometry/streaming/served.ts`, `servePrimitive`) : environ
  0,5 ms par adresse, 56 adresses par déplacement du pinceau sur un terrain 513², 70 % du fil
  principal pendant un trait. À l'ouverture d'un terrain 2049² (1 024 chunks), le moteur en crée 500
  à 3 500 par seconde pendant plus de quatre minutes, et la vue reste vide tout ce temps. Déclaré
  dynamique (`usage: 'dynamic'` et un `maxBounds` à la hauteur que le relief peut prendre), un chunk
  n'est plus découpé (6 adresses par déplacement, images à 16,7 ms au 95e centile), mais un chunk
  réécrit cesse d'être dessiné. Enfin, un découpage de 43 chunks d'un coup (outil Miroir) laisse des
  trous deux à cinq secondes, le temps que les nouvelles pages arrivent.
- **En attendant** : chunks statiques, un envoi par chunk toutes les trois images. Le calcul de
  l'éditeur a été réduit (deltas tenus en tableau dense pendant les traits, lecteur du relief sans
  clés texte, hauteur extrême gardée par chunk) : il n'est plus ce qui coûte.
- **À ajouter au moteur** :
  1. une géométrie dynamique qui rejoint un monde ouvert, ou le devient après avoir été dessinée,
     est dessinée, ses sommets réécrits en place sous le `maxBounds` déclaré ;
  2. les pages d'un découpage servies sans une adresse `Blob` chacune (un tampon commun, ou des
     adresses réutilisées) ;
  3. un nouveau découpage garde les anciennes pages à l'écran jusqu'à l'arrivée des nouvelles ;
  4. à terme, l'acteur terrain demandé plus haut, avec l'écriture partielle d'une région de
     hauteurs, qui rend les trois points précédents inutiles pour le paysage.

## Trous, décalages et matériaux physiques d'un terrain

- **Constat** : les outils Visibilité (trous), Retopologie (décalage horizontal des sommets) et les
  « layer infos » de l'éditeur de référence (matériau physique par couche peinte) n'ont pas d'équivalent : un
  terrain est une grille de hauteurs, ses corps de jeu des triangles statiques sans matériau par
  zone, et le moteur n'a ni masque de trou (rendu et collision) ni décalage XY par sommet.
- **En attendant** : trous et retopologie, rien ; l'audit `audit-paysage.md` les marque
  « moteur ». Les infos de couche, si : chaque couche peinte d'un terrain porte, dans le champ
  `landscape.layerInfos` de la scène, un nom de matériau physique, une dureté et un poids minimal
  (`terrain.setLayerInfo`). La dureté sert à l'outil Érosion (« Dureté des couches »). Le nom est
  une donnée pour le jeu : `game.surfaceAt(x, z)` (et `terrain.surfaceAt`) rend la couche la plus
  peinte en un point et son matériau, lus dans l'image des poids. Un script en tire le son d'un pas
  ou l'adhérence d'un pneu ; la physique, elle, ne le voit pas : chaque morceau du terrain reste un
  corps `{ type: 'triangles' }` sans matériau par zone, la même friction partout.
- **À ajouter au moteur** : dans l'acteur terrain, un masque de visibilité par quad (le quad n'est
  ni dessiné ni heurté, pour les grottes et les tunnels), un décalage XY optionnel par sommet, et
  un matériau physique (friction, restitution, nom rendu par les rayons et les contacts) par
  couche peinte, pris dans une image de poids : L'éditeur de référence choisit la couche dominante de chaque quad
  (`ULandscapeLayerInfoObject::PhysMaterial`, `MinimumCollisionRelevanceWeight`). Avant l'acteur
  terrain, un matériau par triangle d'une forme `triangles` suffirait.

## Composants supprimés au milieu d'un terrain

- **Constat** : L'éditeur de référence supprime un composant n'importe où (Delete Component) et y laisse un trou.
  Un terrain de l'éditeur est une seule grille rectangulaire, dessinée chunk par chunk : retirer un
  composant intérieur demande que ses quads ne soient ni dessinés ni heurtés.
- **En attendant** : `terrain.grow` ajoute ou retire des composants le long des bords (le terrain
  reste un rectangle), `terrain.resample` change la taille ou le nombre des composants. La
  sélection de composants n'est pas proposée : sans suppression au milieu, elle ne servirait à rien.
- **À ajouter au moteur** : le masque de visibilité par quad demandé ci-dessus, avec un état
  « composant absent » qui ne coûte ni dessin ni collision ; les sections par composant attendent
  le niveau de détail par composant (section « Composants de paysage, niveaux de détail et
  chargement par zones »).

## Maillages le long d'une spline de paysage

- **Constat** : une spline de paysage de l'éditeur de référence pose aussi des maillages déformés le long de chaque
  segment (chaussée, berges, clôtures), avec leur collision. Le moteur ne place un modèle compilé
  que tel quel, déplacé, tourné et mis à l'échelle.
- **En attendant** : les splines sont gardées dans la scène (`landscape.splines`) et
  `terrain.applySplines` met le terrain à la hauteur de chaque route, dans sa retouche
  « Splines », et peint sa couche ; rien n'est posé dessus.
- **À ajouter au moteur** : un maillage déformé le long d'une courbe (points, tangentes, largeur),
  dessiné et heurté comme un modèle compilé.

## Compilateur de modèles dans le navigateur

- **Constat** : le compilateur de modèles était un programme Rust natif (`asset-compiler-rust`),
  que seul le pont local lançait : un visiteur du site ne pouvait pas importer son propre modèle
  sans l'installer.
- **Fait côté moteur** (`4c50f985e3`, « the model compiler runs in the page ») :
  `prepareInBrowser({ files, main }, { resourceBaseUrl, …options de `prepare`, scope,
triangleBudget, threads, ramBudgetMb, cache, onProgress, signal, compilerModule })` lance le
  même compilateur construit en WebAssembly (`trillion3d-compiler.wasm`, ses fils dans des
  workers, ses HLOD cuits sur le WebGPU de la page). Il rend le résultat de `prepare()` plus
  `files` (le dossier compilé, chemin → octets) et lève une `EngineError` avec le code du
  compilateur et, pour un code imprimé, `{ id, cause, action }`.
- **Fait dans l'éditeur** : une compilation se fait dans la page par défaut, sans pont.
  - **Publication** : `scripts/build-engine.ts` publie à côté de `engine.js` le module et ses
    deux workers (`scripts/engine-compiler.ts`). Le `.wasm` n'est pas versionné dans le moteur ;
    il est pris dans `TRILLION3D_COMPILER_WASM`, puis dans `.engine/`, puis dans le dépôt du
    moteur. Il est vérifié : son `implementationHash` (`--version`) doit être celui que donnent,
    au commit épinglé, les fichiers qu'il dit avoir hachés (`--build-inputs`). Un module absent
    ou d'un autre commit arrête la construction avec la marche à suivre ;
    `TRILLION3D_COMPILER_WASM=none` publie l'éditeur sans lui. `engine.json` dit s'il est là ;
    `files.json` le laisse hors des jeux exportés. Il n'est téléchargé qu'à la première
    compilation (17 Mo).
  - **Aiguillage** (`src/features/compile/compileRoute.ts`) : la page par défaut ; le pont
    quand on le demande (`runner: "bridge"`, « Compiler sur cet ordinateur ») ou quand la page
    ne peut pas et que le pont a son compilateur (module absent, page non isolée, pas
    d'`Atomics.waitAsync`, HLOD sans WebGPU, mémoire ou GPU insuffisants en cours de route). Le
    journal du travail dit pourquoi.
  - **Travail** (`jobs.ts`, `pageCompile.ts`) : la source et ses voisins lus dans le projet,
    tels quels ; les options du projet, du modèle puis du travail, celles que le modèle écarte
    (`null`) retirées, la forme simple de `hlod` envoyée telle quelle ; le dossier `native/`
    précédent passé en `cache`, plus la conversion laissée par la dernière liste des nœuds de
    cette source (`listSourceNodes`) ; `scope: 'full'` par
    défaut, comme le travail par lots du pont, donc le même `native/full/manifest.json` ; seuls
    les fichiers changés écrits, les anciens retirés, `.lock` et `derived/` laissés au
    compilateur. `onProgress` nourrit la barre et le journal, Annuler arrête par `signal`, et
    une `EngineError` devient une phrase en français suivie de l'id, de la cause et de l'action
    du catalogue. Une compilation à la fois dans la page, comme sur le pont.
- **À ajouter au moteur** :
  1. Le catalogue des messages du compilateur en français (et dans les 15 langues de
     l'éditeur) : aujourd'hui la cause et l'action restent en anglais derrière la phrase de
     l'éditeur.
  2. `UNSUPPORTED_FORMAT` (T3D-E009) sert aussi à un GLB d'une autre version que 2 ; sa cause
     et son action parlent d'un `manifest.json` de dossier source : un code à part, ou un
     texte qui couvre les deux.
  3. Une progression à l'intérieur d'une primitive : sur un maillage d'un million de
     triangles, `ratio` reste à 35 % pendant les 20 s du découpage en grappes.
  4. Le `default` de `scope` dans `COMPILER_OPTIONS_SCHEMA` est celui de `prepare()`
     (`slice`), alors qu'un travail par lots compile `full` : le formulaire affiche `slice`
     pour une option que le pont et la page compilent en `full`.
  5. Une empreinte du module publiée par le moteur (son `implementationHash` à chaque commit,
     ou le `.wasm` en artefact de version) : l'éditeur la refait aujourd'hui en hachant les
     sources lui-même.

## Composants de paysage, niveaux de détail et chargement par zones

- **Constat** : L'éditeur de référence découpe un paysage en composants (taille de section, sections par
  composant, nombre de composants) ; chaque composant a son niveau de détail selon sa taille à
  l'écran, sa collision et son tri par la vue, et World Partition ne charge que les cellules de la
  scène à portée d'une source (joueur, caméra). Le moteur diffuse déjà la géométrie des modèles
  COMPILÉS par grappes et pages selon la vue (`observatory-streamed`, `watch-a-world-load`,
  `createPageStreamer`) et la physique diffuse les tuiles d'un relief cuit (`rolling-on-terrain`).
  Le moteur a aussi une World Partition, mais À L'INTÉRIEUR d'un modèle compilé : grilles
  (`partitionGrid`, `partitionGrids`, schémas `hashSet` et `spatialHash`, `cellSize`,
  `loadingRange`, `priority`, `runtimeGrid` par objet, HLOD par grille ; docs du moteur
  `docs/compiler/the-partitions-grids.md`, `docs/compiler/hlod.md`,
  `docs/engine/a-partitioned-scene.md`), avec la caméra pour seule source. Manquent : un terrain
  construit à l'exécution avec niveaux de détail et diffusion, une partition sur toute une scène
  faite de modèles chargés séparément, d'autres sources que la caméra (le joueur), et des
  événements par cellule.
- **Fait dans l'éditeur (interface seulement)** : « Nouveau paysage » demande les nombres
  de l'éditeur de référence — taille d'un composant (16 à 256 carreaux, le `grain` du terrain), composants en X et
  en Z, espacement des points — et affiche la résolution, la taille et le total qui en découlent.
  Une grille verte montre le terrain à venir, ses composants et ses carreaux, avant « Créer ».
  `terrain.create` reçoit `components`, `grain` et `quad`. Chaque composant est déjà un maillage
  à part (`src/runtime/terrainSurface.ts`), à pleine résolution. Les « sections par composant »
  de l'éditeur de référence ne sont pas proposées : elles ne servent qu'aux niveaux de détail, absents.
- **À ajouter au moteur** :
  1. **Niveaux de détail par composant** : chaque composant dessiné à une résolution qui baisse
     avec sa taille à l'écran, sans couture entre deux composants voisins de niveaux différents
     (bords recousus), et mis à jour en place quand un pinceau le modifie. L'éditeur ajoutera alors
     les « sections par composant ».
  2. **Diffusion du terrain** : les composants et leurs tuiles de collision chargés et libérés
     selon la distance à la caméra ou au joueur, avec une distance de chargement réglable.
  3. **World Partition sur toute une scène**, bâtie sur celle des modèles compilés : chaque acteur
     de la scène rangé dans la cellule qui le contient, des sources de diffusion (la caméra de
     l'éditeur, le joueur), une distance de chargement par grille, et un événement par cellule
     chargée ou libérée pour que l'éditeur et les scripts suivent.
  4. **HLOD des acteurs posés à la main**, comme l'éditeur de référence : chaque acteur de la scène a « Couche
     HLOD », « Inclure dans le HLOD », « Chargé par zone » et « Grille d'exécution ». Les grilles
     de la scène portent leurs couches HLOD (instances, fusion, simplification, approximation).
     « Construire les HLOD » cuit les remplaçants des cellules, qui s'affichent au-delà de la
     distance de chargement.
     - **Réponse de la session moteur (`trillion3d-ce`, 7 novembre 2026)** : un seul monde
       partitionné, compilé par le même travail que les modèles (les acteurs deviennent des nœuds,
       avec progression et annulation de `prepareInBrowser`) ; la forme d'entrée viendra plus
       tard, l'éditeur ne construit pas contre elle. Noms retenus : `spatiallyLoaded`,
       `runtimeGrid`, `hlodInclude`, `hlodInstance` ; la couche vient de `hlod.assign` et
       `hlod.default`. Un modèle compilé posé entre **par sa source**, qui doit donc rester
       joignable (source manquante : refus qui la nomme). Maillages et modèles oui, feuillage en
       instances, lumières diffusées sans remplaçant, terrain plus tard. Le joueur comme source,
       la portée par grille, les événements par cellule et la vue de débogage ne sont pas
       encore audités. Le moteur le place après sa file en cours (trace des maillages,
       `LoadedModel.bounds`, ombre des modèles animés, ombre selon la distance, `awaitPages`,
       largeur du canevas pendant un glissé, instanciation), avec le paysage et les zones ;
       l'auteur peut le remonter.
     - **Fait dans l'éditeur** : la section HLOD des Détails de la scène et de chaque maillage ou
       modèle, en Simple (les étapes, de l'objet à la dernière maquette, « À l'infini » ; pour un
       acteur, « Visible jusqu'à » et les étapes qu'il traverse, partagées) ou en Expert (tous
       les réglages du moteur). Les couches sont des fichiers `.hlod.json` (`hlodLayer.*`, chaîne
       du moteur par `hlodLayer.createChain`) ; la scène garde ses grilles (`Level.partition`, `partitionGrids`) et le chemin de sa couche
       par défaut, l'acteur sa règle (`Actor.partition`, sous les noms ci-dessus plus `hlodLayer`,
       un chemin, `drawDistance`, `farField`), et un palier de distance choisi devient une grille.
       Actions : `level.getPartition`, `level.setDefaultHlodLayer`, `level.setHlodForever`,
       `level.setPartitionGrids`, `level.renamePartitionGrid`, `level.setActorPartition`.
       Enregistré avec la scène ; « Construire les HLOD » (`level.buildHlod`) le cuit, les
       acteurs en monde `.t3dworld` : la couche d'un acteur devient son `settings.hlod`, le reste
       de sa règle ses `settings`, les fichiers de couche les couches du travail, nommées par leur
       chemin (voir plus bas).
     - **Besoins de l'éditeur, transmis à la session moteur le 8 novembre 2026** (son plan en
       six lots : 1 monde compilé depuis les sources placées, 2 squelettes, animations,
       lumières, instances, physique, 3 contrat dans `prepareInBrowser`, 4 l'éditeur active
       « Construire les HLOD », 5 portée par grille et événements par cellule, 6 le joueur comme
       source) :
       1. **Les maillages de l'éditeur n'ont pas de fichier source.** Un acteur `mesh` est une
          forme (`box`, `sphere`, `cylinder`, `cone`, `torus`, `plane`, `capsule` et ses
          dimensions) avec un matériau décrit (`MaterialDesc` : couleur, rugosité, métallicité,
          émission, cartes) ou un fichier de matériau `.mtlx` (graphe). L'éditeur n'exporte pas de
          glTF. Il faut soit une forme d'entrée qui accepte ces formes et ces matériaux, soit dire
          à l'éditeur d'écrire un glTF par maillage dans `files` ; et dire si un matériau en graphe
          se cuit dans un HLOD.
       2. **Chaque nœud garde l'id de son acteur** (`Actor.id`), dans le dossier compilé et à
          l'exécution : un clic sur un remplaçant ou un objet diffusé doit nommer l'acteur
          (Outliner, Détails, contour), une erreur doit le nommer, les scripts le trouvent par
          `game.find`. Une règle vise un acteur par son id, et un nœud d'un modèle placé par
          (acteur, nœud) : deux modèles posés qui ont chacun un `Chair` ne doivent pas se mélanger.
       3. **Les réglages propres d'un modèle** (`<dossier>/.compile.json` : ses couches, ses
          règles par nœud) : dire si le monde de la scène les lit sous la règle de l'acteur, ou
          les ignore.
       4. **La règle d'un acteur, sous les noms du moteur** : `hlodLayer` (traduit en
          `hlod.assign`), `hlodInclude`, `hlodInstance`, `spatiallyLoaded`, `runtimeGrid`,
          `drawDistance`, `farField`. Les grilles de la scène avec `hlodLayerGrids` : au moteur
          (`f802a6fc60`), et dans l'éditeur, dans la section de chaque distance (Expert).
       5. **Reconstruire peu** : déplacer un acteur ne doit pas recuire toute la scène. Il faut
          une clé de cache par cellule, et la liste des acteurs de chaque cellule avec
          l'empreinte de ce qu'elle a cuit, pour que l'éditeur marque « HLOD à reconstruire »
          les seules cellules touchées et ne relance qu'elles.
       6. **Dans la vue d'édition**, les acteurs restent vivants (on les déplace) : il faut
          pouvoir charger les seuls remplaçants d'un monde cuit pour les prévisualiser, sans
          dessiner deux fois un acteur, et voir quel niveau chaque cellule affiche
          (`diagnostic.mode = 'hlod'` est public ; une vue des cellules et de leurs grilles
          manque).
       7. **En jeu et à l'export**, le monde cuit remplace les acteurs statiques, mais un acteur
          scripté, physique dynamique ou animé reste un objet à lui (une poignée par acteur,
          que le plan dit absente) : dire ce que le moteur fait d'un acteur `hlodInclude: false`
          ou `spatiallyLoaded: false`.
       8. **Les sortes d'acteurs** : ce que chaque sorte devient (maillage, modèle, modèle animé
          qui reste sans HLOD, lumière sans remplaçant, feuillage peint de `Level.foliage` en
          instances, terrain plus tard, le reste — particules, sons, déclencheurs, caméras —
          jamais), pour que l'éditeur grise exactement ce que le moteur refuse.
       9. **Progression, annulation, erreurs** comme `prepareInBrowser` aujourd'hui, avec l'id
          de l'acteur en cause ; le même dossier en natif et en WebAssembly.
     - **Réponse du moteur, lot 1 (`40e9f9b6c0`, sur `develop`, pas encore épinglé)** : un
       fichier monde `.t3dworld` (`{ "format": "trillion3d-world-1", "actors": [{ id, source,
       translation, rotation, scale | matrix, settings }] }`), donné comme `main` à
       `prepareInBrowser`, les modèles dans `files` ; les options du travail (`hlod`,
       `partitionGrids`, `objectSettings`) ne changent pas (docs du moteur
       `docs/compiler/input-formats.md`, « World files »). Point par point :
       1. un `.glb` par acteur `mesh`, à la tessellation que l'éditeur dessine ; un matériau en
          graphe (`.mtlx`) ne se compile pas : à griser ;
       2. chaque nœud porte `extras.actor` ; la racine d'un acteur porte son id pour nom ; règle
          `{ "extras": { "actor": id } }`, ou avec `node` pour un nœud précis ; erreurs
          `world actor "<id>": …` ;
       3. le `.compile.json` d'un modèle placé est ignoré ;
       4. la couche s'écrit `hlod` dans `settings` (pas `hlodLayer`), puis `hlodInclude`,
          `hlodInstance`, `spatiallyLoaded`, `runtimeGrid`, `drawDistance`, `farField`,
          `skinnedInstance` ; une règle `objectSettings` l'emporte ;
       5. et 6. clé de cache par cellule, liste des acteurs par cellule, aperçu des seuls
          remplaçants, vue des cellules : pas encore ;
       7. `hlodInclude: false` : diffusé dans sa cellule, sans remplaçant ; `spatiallyLoaded:
          false` : toujours chargé ; les acteurs scriptés, physiques ou animés restent hors du
          monde ;
       8. maillage (en `.glb`) et modèle statique : oui ; modèle animé, à squelette ou instancié :
          refusé (`WORLD_ACTOR_UNSUPPORTED`) ; feuillage au lot 2 ; lumières, caméras, particules,
          sons, déclencheurs : hors du monde ;
       9. progression et annulation comme `prepare`, même dossier en natif et en WebAssembly.
     - **Demandé au moteur le 8 novembre 2026 : cuire un matériau en graphe en images.** Sans
       cela, un objet qui porte un `.mtlx` reste hors du monde et du HLOD, alors que l'éditeur de
       matériaux ne fait que des graphes. Le compilateur évalue le graphe (le même `MaterialGraph`
       qu'au runtime, un seul mécanisme) et le cuit dans l'espace UV de la primitive : couleur,
       normale, rugosité, métal, émission, opacité, occlusion, aux tailles des couches. Les objets
       proches gardent leur graphe vivant ; ce qui dépend du temps ou de la caméra est figé et
       compté dans un avertissement ; les erreurs nomment l'acteur et le nœud. **En attendant** :
       le HLOD d'un tel objet est grisé, avec la raison. Si le moteur tarde, l'éditeur peut cuire
       lui-même le graphe avant d'écrire le `.glb` (`capture.surface`).
     - **Demandé au moteur le 9 novembre 2026 : voir une étape, sans reculer la caméra.** Pour un
       bâtiment, l'auteur veut voir la maquette cuite au niveau 3, pas deviner la distance où elle
       paraît. Aujourd'hui, `diagnostic.mode = 'hlod'` colore ce qui est dessiné (blanc : l'objet,
       bleu : HLOD 0, jaune et au-delà : les niveaux fusionnés), et rien d'autre : ni l'éditeur ni
       le moteur ne savent forcer un niveau. Il faut, pour un modèle compilé comme pour le monde
       d'une scène :
       1. **forcer un niveau HLOD dans une vue**, quel que soit l'éloignement (`0` l'objet,
          `n` le niveau `n`, rien pour la règle des distances), sans recharger ;
       2. **montrer la maquette d'une seule cellule**, seule ou par-dessus les objets ;
       3. **au clic** dans la vue `hlod`, dire la cellule, son niveau et les objets (acteurs ou
          nœuds) que sa maquette remplace.
     - **Vue des étapes et HLOD de la scène, où en est l'éditeur (9 novembre 2026, épingle
       `5d2c526124`)** :
       - **Fait au moteur** : les trois points. 1 : `world.worldStreaming = { hlodForcedLevel: n }`
         (`22f13c87e0`), là où une chaîne est dessinée. 2 : `world.diagnostic.hlodCell = { cell,
         level, over }`, la maquette d'une cellule seule ou par-dessus la règle des distances
         (`f1b7362967`). 3 : `hit.hlod` au clic (`9b40c38615`, corrigé en `b67e0aa233`),
         `world.diagnostic.hlodCellInfo(cell)` et `world.diagnostic.hlodCellsOf(actorId, level?)`
         (`e066aa33d1`), les cellules d'un acteur d'un monde, lues dans sa chaîne.
       - **Fait dans l'éditeur** : « Construire les HLOD » (`level.buildHlod`, relancé à l’enregistrement de la scène)
         écrit les acteurs modèles de la scène en un monde `.t3dworld` (chaque acteur par sa source,
         sous son id, à sa pose dans le monde, avec sa règle sous les noms du moteur ; la couche
         HLOD en `hlod`), les grilles de la scène et sa chaîne de couches en options, et le compile
         dans la page dans `<dossier de la scène>/<nom>_HLOD/`, avec le monde qu'il a compilé
         (`world.t3dworld`). La vue d'édition charge ce monde à la place des modèles qu'il tient
         (leurs objets restent, sans leur modèle, pour être choisis et déplacés) : le monde est
         alors la seule chaîne dessinée. Un acteur changé depuis (pose, règle, modèle) ou disparu
         rend la construction périmée : les modèles se redessinent eux-mêmes, une note dit de
         reconstruire. Les yeux de la scène forcent le niveau (`hlodForcedLevel`) ; ceux d'un
         acteur posent `hlodCell` sur la première de ses cellules à ce niveau (`hlodCellsOf`),
         seule, grisés avec la raison sans construction à jour ou pour un acteur qui n'y est pas.
         Mesuré sur deux tours compilées avec HLOD : avant la construction, à un niveau forcé, la
         seconde tour disparaît ; après, les deux montrent leur maquette, et l'œil d'une tour au
         niveau 3 pose `hlodCell = { cell: 2, level: 3 }`.
       - **Constat** : seule la maquette « seule » se lit (« par-dessus », elle se mêle aux objets
         du bâtiment, et cacher l'objet de l'acteur cache aussi sa maquette). Deux bâtiments d'une
         même cellule partagent leur maquette : « juste le bâtiment » montre aussi ses voisins de
         cellule. Les nœuds du monde chargé ne sont pas exposés : un acteur changé ne peut être
         retiré du seul monde, d'où le retour aux modèles séparés tant qu'il n'est pas reconstruit.
         Un clic sur le monde construit ne choisit pas encore l'acteur touché.
       - **En attendant** : les maillages posés à la main, les acteurs animés, scriptés ou cachés
         restent hors du monde (laissés dehors avec la raison, dans la réponse de
         `level.buildHlod`) ; la construction tourne dans la page seule.
       - **À ajouter au moteur** : cacher un acteur d'un monde chargé (ou le remplacer par son
         modèle à jour) sans recompiler, pour garder le monde affiché quand un seul acteur change.
     - **Construction à l'enregistrement (épingle `d9ad1546c9`)** :
       - **Fait au moteur** (`50b37ca5fa`) : un atlas automatique s'arrête à 1024, et tout atlas
         est réduit pour tenir dans 2 Go (`hlod-atlas-lowered`). Avant, la construction d'une
         ville prenait une demi-heure et dépassait la mémoire de la page : l'éditeur la relance
         donc de nouveau à chaque enregistrement qui change le monde de la scène.
         `hlodCellInfo` et `hlodCellsOf` répondent maintenant par une promesse.
       - **Constat** (session moteur, 9 novembre 2026) : la cuisson d'une couche `approximate` dont
         `approximation.multiSampling` vaut 3, 5, 6 ou 7 n'est pas sûre à cette épingle.
       - **En attendant** : `level.buildHlod` refuse une telle couche, en la nommant, et dit de
         prendre 0, 2, 4 ou 8.
       - **À ajouter au moteur** : la correction, déjà en cours dans la session moteur ; à
         l'épingle suivante, retirer ce refus (`buildHlodAction.ts`).
- **HLOD dans un modèle compilé (côté éditeur)** : la fenêtre Compilation reçoit des réglages
  propres à chaque modèle (préremplis depuis ceux du projet, enregistrés avec le modèle), un
  bouton « Recompiler », et la couche HLOD choisie objet par objet, écrite dans les options du
  compilateur (`hlod.assign`, `objectSettings.objects`) sans toucher au fichier source.
- **Suivi** : la session moteur `trillion3d-49` porte ces quatre points et le compilateur en
  WebAssembly ; elle envoie les noms, les formes et le commit de chaque API à l'éditeur, qui
  déplace l'épingle et branche l'interface.
- **Décidé avec elle** : le format de terrain d'ADS reste tel quel. Un composant fait 2^n
  carreaux (16 à 256, le `grain`), soit 2^n + 1 points partagés avec ses voisins. Chaque niveau
  de détail garde un point sur deux, sans rééchantillonner. L'acteur refuse toute autre forme,
  avec un code d'erreur stable, et ne rééchantillonne jamais. Pour un fichier modifié à la main
  avec un autre `grain`, l'éditeur proposera de regrouper les retouches stockées sur un `grain`
  en 2^n quand le nombre de points le permet (sans perte : aucune hauteur ne change) ; sinon, il
  affichera le refus. `terrain.create` et `terrain.update` n'acceptent déjà que 16, 32, 64, 128
  et 256.

## Reflets, éclairage indirect et distance d'affichage par objet

- **Constat** : un objet n'a aucun réglage pour sortir des reflets (captures, SSR, reflets
  tracés), du ray tracing ou de l'éclairage indirect, ni de distance d'affichage maximale. L'éditeur de référence
  les a : `bVisibleInReflectionCaptures`, `bVisibleInRayTracing`, `bAffectDynamicIndirectLighting`,
  `LDMaxDrawDistance`, ainsi que les Cull Distance Volumes. Pour optimiser une scène, on ne peut
  aujourd'hui que régler les familles globales (reflets : 95 réglages, ombres : 227).
- **En attendant** : rien par objet. Les réglages d'ombre par objet existent (`castShadow`,
  `castsShadowMaps`, `castContactShadow`, `mobility`…) et sont dans Détails › Moteur.
- **Précision** : la distance d'affichage existe déjà pour les modèles compilés
  (`objectSettings.drawDistance` du compilateur) et pour les lumières (`maxDrawDistance`) ; il
  manque seulement celle d'un `Mesh` placé par la page.
- **À ajouter au moteur** : les champs `visibleInReflections`, `visibleInRayTracing`,
  `affectIndirectLighting` et `maxDrawDistance` sur `Mesh`, avec leur sens. L'éditeur les
  affichera seul, car ses formulaires sont générés depuis les champs déclarés. La demande est
  transmise à la session moteur « reflets ».

## Rendu du monde de l'éditeur pendant le jeu

- **Constat (corrigé)** : le moteur sait déjà se reposer. Un monde cesse de dessiner après 120
  images sans changement (`interactive`) ; `interactive: false` avec `world.render()` laisse la
  page décider de chaque image, et `world.maxFrameRate` se règle en direct (182 exemples appellent
  `world.invalidate()`). Il n'y a donc pas d'écart moteur ici.
- **Fait dans l'éditeur** : pendant le jeu, le monde de l'éditeur est bridé à 2 images par
  seconde (`world.maxFrameRate`, `src/features/viewport/useViewport.ts`).

## Machine à états d'animation et fondus

- **Constat** : le mixeur (`animation.createMixer`) joue des clips pondérés (`weight`,
  `timeScale`), mais n'a ni fondu enchaîné (`crossFadeTo`, `fadeIn`), ni machine à états, ni
  mélange le long d'un paramètre (blend space), ni évènement : une action ne dit pas qu'elle passe
  un instant (les notifies de l'éditeur de référence) ni qu'elle a fini.
- **En attendant** : `src/runtime/animationMachine.ts` porte la machine d'AI Desktop Studio (états,
  transitions, priorités, fondus, `speedFrom`, marqueurs, état forcé) plus les Blend Spaces 1D et
  2D de l'éditeur de référence (`AnimationState.blend`, `paramY` ; bandes de gradient en 2D, horloge en cycles) ;
  `src/runtime/animation/clipPlayer.ts` joue une animation seule, le fondu enchaîné d'un script et
  ses notifies ; `src/runtime/animation/modelAnimator.ts` écrit chaque image les poids et les temps
  sur les actions du mixeur (`timeScale` à 0, `time` posé), y pose la piste Skeletal Animation
  d'une séquence (`runtime/sequenceAnimation.ts`) et met les évènements sur le bus du jeu ; les
  notifies d'un fichier de mouvement (`extras` glTF) sont entendus en comparant, d'une image à
  l'autre, le temps de chaque clip montré. Une même animation montrée deux fois à la fois (deux
  blocs du même clip en fondu) demande un second `Clip` (`animation.clip` sur les mêmes pistes) :
  `mixer.clipAction` rend une seule action par clip.
- **À ajouter au moteur** : un graphe d'animation (états, transitions conditionnées, fondus,
  paramètres lus sur le corps) ; `action.crossFadeTo(other, seconds)`, `fadeIn`, `fadeOut` ; des
  blend spaces 1D et 2D synchronisés (marqueurs de synchronisation) ; des évènements de clip
  (`clip.events` à un instant, lus et écrits dans le glTF, `action.onEvent`, `action.onFinished`) ;
  plusieurs actions d'un même clip (`mixer.clipAction(clip, { instance })`).

## Piste d'animation d'une séquence

- **Constat** : le moteur n'a pas de séquenceur ; son mixeur ne sait pas évaluer une liste de
  sections (clip, décalage, vitesse, boucle, fondus) à un instant donné, ni rendre un squelette à
  son animation propre après la séquence (« Restore State »).
- **En attendant** : `src/runtime/sequenceAnimation.ts` (portage de `clipBlendAt` d'ADS) donne les
  poses et leurs poids à la tête, et `modelAnimator.ts` les pose par-dessus l'animation du modèle,
  dans l'aperçu du Sequencer (le défilement compris), en mode Jeu et dans le jeu exporté. Les
  spawnables d'une séquence sont animés en jeu ; dans l'aperçu de l'éditeur, ils ne le sont pas
  encore (la vue n'anime que les acteurs de la scène).
- **À ajouter au moteur** : rien d'obligatoire ; un `mixer.evaluate(time)` sans horloge (pose à un
  instant pour tous les clips) éviterait d'écrire temps et poids action par action.

## Clips sans maillage et reciblage

- **Constat** : le compilateur refuse un glTF sans maillage (`INVALID_GLTF: meshes array is
required`) : un clip seul, comme ceux d'AI Desktop Studio (`resources/animations/*`), ne se
  compile pas. Le moteur n'a pas non plus de reciblage d'un squelette à l'autre à l'exécution.
- **En attendant** : `src/runtime/animation/motionGlb.ts` lit et écrit lui-même un fichier de
  mouvement (`.glb`, squelette au repos et pistes) ; `retarget.ts` recible dans la page (méthode
  d'ADS : os appariés par nom puis par rôle humanoïde, rotation monde relative au repos, bassin mis
  à l'échelle des troncs, sur place ou avec déplacement) et `modelClips.ts` en fait un `Clip` du
  moteur (`animation.clip`), dans le viewport, en jeu et dans le jeu exporté. L'onglet Personnage
  enregistre un mouvement reciblé dans `Animations/`. `scripts/build-hero.ts` cuit encore les cinq
  clips de Hero dans son modèle.
- **En plus** : la correspondance des os, la pose de référence et les chaînes se corrigent dans
  l'onglet Personnage et s'enregistrent en profils (`Data/SkeletonProfiles.json`, relus par
  `retargetProfile.ts` en jeu et dans le jeu exporté) ; les nœuds qui dessinent un maillage sont
  écartés des os proposés en lisant le graphe interne du chargeur.
- **À ajouter au moteur** : compiler un fichier d'animation seul (squelette et pistes), et
  `animation.retarget(clip, from, to, { roles, restPose, chains, rootMotion, scale })` d'après les
  poses de référence, avec des chaînes (l'IK Rig de l'éditeur de référence) pour les squelettes qui ne se
  ressemblent pas ; de quoi distinguer les articulations d'un modèle compilé de ses nœuds de
  maillage, et désigner un os dans une vue (sélection d'un os de `helper.skeleton`).

## Pose de repos d'un modèle compilé

- **Constat** : les nœuds d'un `LoadedModel` sont bâtis à la demande (`getObjectByName`) : ses
  `children` ne listent que ceux qu'une page a demandés, et un nœud qu'un mixeur a posé a perdu sa
  pose de repos. Aucune API publique ne donne le squelette d'un modèle (noms, parents, repos), ni
  ses matrices de liaison.
- **En attendant** : `skeletonOf` (`src/runtime/animation/modelClips.ts`) lit le graphe du
  chargeur, `model.record.scene.nodes`, qu'aucun mixeur n'écrit : un membre public mais interne.
- **À ajouter au moteur** : `model.skeleton()` (ou `model.restPose`) : chaque nœud du fichier, son
  parent et sa pose de repos, et les `inverseBindMatrices` de ses peaux ; un os public où accrocher
  un objet qui suit l'animation (les sockets de l'éditeur de référence, `model.bone(name)` stable), et
  `helper.skeleton(model)` pour l'afficher (vérifié au commit épinglé `8a3e074b` : aucun des trois
  n'existe, l'éditeur n'a donc ni affichage du squelette ni sockets).

## Masques d'os, montages et root motion

- **Constat** (vérifié au commit épinglé `8a3e074b`) : une action pèse sur tout le squelette : pas
  de masque d'os (le haut du corps seul, les « slots » des montages de l'éditeur de référence, les parties du corps
  d'ADS), pas d'extraction du déplacement de la racine (root motion). Les sous-pistes d'une piste
  Skeletal Animation se mélangent donc en moyenne, comme les couches d'ADS d'un même membre.
- **En attendant** : la partie du corps d'un état de graphe est lue mais tout le corps joue ; un
  script remplace la pose entière (`self.anim.play`, `crossfade`) ; le reciblage choisit « sur
  place » ou « avec déplacement », et le contrôleur de personnage fait avancer le corps.
- **À ajouter au moteur** : un masque par action (`action.bones` ou un poids par piste) et
  `action.rootMotion` (le déplacement et la rotation de la racine de l'image, retirés de la pose).

## Personnage vu de l'extérieur

- **Constat** : les contrôles `character` sont en première personne : la caméra est l'œil, et une
  caméra déplacée par la page téléporte le corps. Il n'y a pas de troisième personne ni de vue de
  dessus. Le corps physique (`CharacterBody`) n'est pas exposé, mais son état l'est : `velocity`,
  `onGround`, `onLand`, `onJump`, `pushStrength`.
- **En attendant** : `src/runtime/character.ts` passe `controls.autoUpdate` à `false`, remet
  l'œil à sa place avant `controls.update`, le garde de côté, puis place la caméra sur le bras
  (ADS `SpringArm` : distance, hauteur, retard) ou au-dessus (vue de dessus).
- **À ajouter au moteur** : une caméra suiveuse pour les contrôles `character` (bras, collision,
  retard, vue de dessus), ou l'accès public au corps du personnage.

## Un modèle compilé est un sol statique par défaut

- **Constat** : par défaut, le compilateur cuit chaque nœud dessiné en collisionneur statique
  (`physics.json`). Ce n'est pas « toujours » : un nœud qui déclare un `motion`
  `KHR_physics_rigid_bodies` devient un corps dynamique (`cooked-blocks-that-fall`), et un tissu
  déclaré dans les extras est cuit (`a-cooked-flag`). Il manque l'option inverse, « décoratif »,
  pour un modèle entier. Le personnage Hero porté par le joueur enfermait sa
  capsule dans ses 27 collisionneurs : le corps ne marchait plus.
- **En attendant** : `scripts/build-hero.ts` retire `physics.json` du cache de Hero (sans cuisson,
  pas de collision).
- **À ajouter au moteur** : une option de compilation ou de chargement « décoratif » (pas de
  collision), par modèle ou par nœud.

## Requête physique à chaque image

- **Constat** : un `world.raycast(ray, { shape })` (requête de la physique) lancé à chaque image
  pour garder la caméra hors des murs figeait le personnage : le corps ne recevait plus de pas.
- **En attendant** : la caméra à la troisième personne interroge le lancer de rayon GPU, qui ne
  bloque rien : `world.raycast(ray, { objects, skip, reach })` (`src/runtime/armProbe.ts`). Ce
  rayon ne sait pas ce qui est un collisionneur, alors `objects` en donne la liste : les maillages
  qui ont un corps (acteurs, morceaux de terrain) et le groupe de chaque acteur modèle dont le
  modèle compilé a un `physics.json`. Hero n'en a pas : un Hero de décor ne rentre pas la caméra.
  Les modèles dispersés par le Paysage ne sont pas dans la liste. `skip` laisse dehors le groupe du
  joueur et `reach` arrête le rayon au bout du bras (moteur `7e13b75ae7`). La liste est refaite
  toutes les 30 questions, pas à chaque image.
- **À ajouter au moteur** : des requêtes physiques qui ne retiennent pas les pas, ou un balayage
  de caméra intégré au bras. À défaut, un filtre « collisionneurs seulement » dans les
  `RaycastOptions` de `world.raycast`.

## Deuxième copie d'un modèle compilé

- **Constat (corrigé)** : depuis le moteur `0e040cb378`, un deuxième `scene.load` d'un même
  manifeste se dessine, même posé pendant que la session tourne. Avant (épingle `b450ca8a71`), ce
  placement n'était jamais dessiné, sans erreur ni avertissement.
- **Fait dans l'éditeur** (épingle `9298aa733e`) : `placementUrl` est retiré de
  `src/runtime/build.ts`. Chaque placement charge l'adresse de son manifeste : les pages et les
  images ne sont plus chargées en double. Mesuré le 2026-11-05 : le Hero du joueur et trois Hero
  posés pendant la session se dessinent tous, et encore après un rechargement.

## Rayon sur un modèle compilé

- **Constat (corrigé)** : avant le moteur `946b911471`, le `hit.object` d'un rayon sur un modèle
  chargé par `scene.load` était un nœud du modèle tel qu'il avait été lu, sans parent : on ne
  savait pas quel acteur le rayon avait touché. Il est maintenant un nœud du modèle posé, sous son
  `LoadedModel`, donc sous le groupe de l'acteur. Depuis `7e13b75ae7`, `objects` et `skip`
  reconnaissent un modèle chargé par son `LoadedModel` ou par un groupe qui le contient, un
  placement à la fois : laisser dehors le Hero du joueur ne laisse pas dehors un Hero de décor du
  même manifeste. `reach` borne la distance (`INVALID_RAYCAST_REACH` si ce n'est pas un nombre
  positif ou nul).
- **Fait dans l'éditeur** (épingle `9298aa733e`) : `rayObjects`, `actorIdOfHit`, `loadedModelOf`,
  `graphOf` et le suivi des graphes lus sont retirés de `src/runtime/build.ts`. Le clic du
  viewport et le pivot de la navigation passent la racine du niveau à `objects`, le dépôt n'en
  passe pas, et tous lisent l'acteur touché avec `actorIdOf`. Mesuré le 2026-11-05 : un clic sur
  un Hero posé le sélectionne, un script déposé sur un Hero s'y ajoute, et l'orbite sous le
  curseur garde le point touché sur le Hero à moins d'un pixel de sa place.
- **Reste au moteur** : un nœud intérieur d'un modèle posé (`getObjectByName`) donné à `objects`
  ou `skip` ne désigne encore rien. L'éditeur passe le groupe de l'acteur.

## Contour de sélection d'un modèle compilé

- **Constat (corrigé)** : avant le moteur `9298aa733e` (branche `1286-outline-models`),
  `effect.outline({ objects })` ne dessinait pas le contour d'un modèle compilé : un Hero
  sélectionné n'avait pas de contour. Le contour du groupe d'un acteur entoure maintenant le
  modèle qu'il contient, un placement à la fois.
- **Fait dans l'éditeur** : rien à changer, `src/engine/viewport.ts` donne déjà au contour les
  groupes des acteurs choisis, et ceux que le rectangle de sélection prendrait pendant qu'on le
  tire. Mesuré le 2026-11-05 : le Hero sélectionné a son contour bleu, les autres Hero du même
  manifeste n'en ont pas. L'aperçu du rectangle n'est pas mesuré : le rectangle prend aussi le sol
  sous le Hero, et le contour du sol englobe le sien.

## Masquer un modèle compilé

- **Constat (corrigé)** : jusqu'au moteur `6b0af0f7a0`, `visible = false` sur un modèle chargé ou
  sur le groupe de son acteur ne changeait rien à l'image (mesuré : 0 pixel de différence) ;
  l'œil de l'Organiseur et un script qui cache un modèle ne faisaient rien. Le moteur range
  maintenant les rangées que les cellules du modèle placent, ombre comprise, et un rayon ne le
  touche plus tant qu'il est caché.
- **Reste au moteur** : cacher un nœud À L'INTÉRIEUR du modèle (`getObjectByName`) ne cache pas
  encore les rangées qu'il place.

## Un rayon lancé pendant l'ouverture du monde

- **Constat (corrigé)** : jusqu'au moteur `8cc28b5c92`, `world.raycast` répondait `null` pendant
  les 2 à 3 premières secondes, le temps que la session du monde s'ouvre ; le bras de caméra
  sortait alors un instant au travers d'un mur. Un rayon attend maintenant l'ouverture et répond
  une fois la session ouverte ; il répond toujours `null` tout de suite quand rien n'est en route,
  monde fermé ou page cachée.
- **Dans l'éditeur** : le bras de caméra ne lance qu'un rayon à la fois (`armProbe.ts`, drapeau
  `probing`), donc aucune file ne s'accumule pendant l'ouverture. Épingle `8cc28b5c92` le
  2026-11-06.

## Gestes de la caméra par schéma de navigation

- **Constat** : le contrôleur `orbit` fige ses gestes — clic gauche pour tourner, tout autre bouton
  (ou Maj + gauche) pour déplacer, molette pour zoomer. Rien ne permet de les rattacher à un autre
  bouton ou à un modificateur (Alt + gauche de l'éditeur de référence, bouton du milieu de Blender), ni d'avancer en
  tirant (Alt + droit), ni de tourner autour d'un pivot hors de la ligne de visée (sélection, point
  sous le curseur) : `update()` recadre toujours sur `target`. Le vol (`fly`) est un autre
  contrôleur : on ne peut pas voler le temps qu'un bouton est tenu puis revenir à l'orbite. Enfin
  `world.raycast` répond une image plus tard : un pivot « sous le curseur » n'est pas connu à
  l'appui.
- **En attendant** : `src/engine/navigation.ts` passe `world.controls.kind` à `'none'` et écrit
  lui-même la caméra (orbite rigide autour d'un pivot, déplacement, travelling, molette vers le
  pointeur, vol ZQSD clic droit tenu, mode marche en pointer lock, tactile), d'après
  `@shared/domain/navigationPreset`. `world.controls.target` reste le point visé, sur la ligne de
  visée. Le pivot sous le curseur part du sol puis prend le point touché quand la requête répond.
- **À ajouter au moteur** : une table de gestes pour les contrôleurs à pivot (`{ rotate, pan,
dolly }` → bouton + modificateurs), un pivot d'orbite distinct de `target`, le travelling par
  glisser, un mode « vol tant que le bouton droit est tenu » dans `orbit`, et une requête de rayon
  synchrone (ou sur le BVH CPU) pour le pivot à l'appui.

## Couleurs dans les règles vectorielles

- **Constat** : une règle `vector('color', [1, 1, 1])` ne dit pas qu'elle est une couleur (ni si
  elle est linéaire). Un formulaire ne peut donc pas savoir s'il doit afficher un sélecteur de
  couleur.
- **En attendant** : `scripts/engine-schema.ts` (`coloured`) marque `format: 'color'` sur les
  vecteurs à trois nombres dont le nom finit par `color`, `tint` ou `albedo`. L'éditeur les
  convertit entre sRGB et linéaire (`src/shared/color.ts`).
- **À ajouter au moteur** : un genre de règle `colour` (linéaire), ou un marqueur sur
  `vector`.

## Capture avant que le monde soit prêt

- **Constat** : `capture.surface` ne patiente pas jusqu'à `world.ready`. Une capture demandée
  juste après l'ouverture rend une image vide.
- **En attendant** : `viewport.screenshot` attend `world.ready`, puis la fin du chargement des
  modèles.
- **À ajouter au moteur** : que `capture.surface` et `capture.buffer` attendent eux-mêmes
  `ready`.

## Valeurs par défaut des champs d'objet

- **Constat** : 23 champs de `Material` et 56 de `Light` n'ont ni `@defaultValue` ni valeur
  lisible dans leurs déclarations. Le formulaire les affiche vides, et ils ne prennent une valeur
  qu'une fois saisis.
- **En attendant** : Détails lit la valeur sur un objet du moteur fait comme l'éditeur fait celui
  de l'acteur (`src/features/details/freshValues.ts`) : une case « Ombres de contact » ne paraît
  plus décochée quand le moteur la tient cochée. Un `Mesh` dont `mobility` vaut `undefined` est lu
  comme `static`, ce que le moteur en fait pour une forme qu'aucun squelette ne déforme.
- **À ajouter au moteur** : un `@defaultValue` sur chaque champ public.

## Forces, couples et vitesse angulaire d'un corps

- **Constat** : `ObjectPhysics` n'offre que `applyImpulse` (au centre de masse) et la vitesse
  linéaire. Ni force continue, ni couple, ni vitesse angulaire lue ou écrite : le modèle de vol
  d'AI Desktop Studio (`Aircraft`, qui pousse forces et couples à chaque pas sur Jolt) n'a rien
  sur quoi s'appuyer, et un avion replacé (`respawn`) garde sa rotation.
- **En attendant** : `src/runtime/aircraft.ts` donne les forces en impulsions de l'image, et les
  couples par trois moteurs `joint.sixDof` reliant l'avion au monde, tous les axes libres, un par
  axe de l'appareil (le repère d'un six-DOF reste attaché au corps). Chaque moteur vise la
  rotation `contrôle / amortissement` avec au plus le couple du modèle : loin de cette rotation il
  pousse exactement le couple d'ADS, près d'elle le solveur s'y arrête au lieu de la dépasser. La
  vitesse angulaire est lue de deux poses successives. Mesuré : la trajectoire suit celle du
  modèle d'ADS intégré seul à quelques pour cent près (piqué au départ, puis boucle manche tirée).
- **À ajouter au moteur** : `physics.applyForce(f, point?)` et `physics.applyTorque(t)` (repère
  monde, pour le pas suivant), et `physics.angularVelocity` en lecture et en écriture.

## Contrôles du personnage pilotés par le jeu

- **Constat** : les contrôles `character` lisent le clavier seul, touches figées (W A S D, flèches,
  Espace). Rien ne leur donne une direction analogique (manette), une touche réassignée, ni une
  demande de script (l'`AddMovementInput` de l'éditeur de référence, le `walk` d'ADS).
- **En attendant** : `src/runtime/characterKeys.ts` retient ces touches du clavier
  (`GameInput.withhold`) et rend aux contrôles, à chaque image, celles que disent les actions
  `move` et `jump` de la carte d'entrées, ou `walk` et `jump` d'un script. Un stick poussé à plus de
  35 % tient la touche : l'allure est tout ou rien.
- **À ajouter au moteur** : une entrée de contrôles donnée par la page, lue à la place des
  touches quand elle est fournie (`controls.input = { wishX, wishZ, jump }`).

## Véhicule retiré après ses roues

- **Constat** : `world.physics.remove(vehicle)` remet les roues dans leur pose de repos à la
  réconciliation suivante (ou à la fermeture du monde). Si elles ont été détruites entre-temps,
  le moteur lève « Scene node … was destroyed » et le rendu automatique du monde s'arrête.
- **En attendant** : `src/runtime/vehicle.ts` détache les roues du corps et ne les détruit
  qu'une fois le véhicule lâché par la physique.
- **À ajouter au moteur** : ignorer une roue détruite en lâchant un véhicule.

## Réglages du véhicule d'ADS

- **Constat** : `vehicle.car` lit le rayon et la largeur de chaque roue dans ses bornes, son couple
  par kilogramme de caisse, son braquage par un rayon de virage, et part d'une Corvette (six
  rapports). Le `Vehicle` d'ADS donne `wheelRadius`, `wheelWidth`, un couple en N·m, un angle de
  braquage, et la boîte par défaut de Jolt (cinq rapports, les mêmes cinq premiers).
- **En attendant** : `src/runtime/machines.ts` convertit : `torquePerKg = maxTorque / masse`,
  `turnRadius = empattement / sin(maxSteerAngle)`, `suspensionTravel = suspensionLength`,
  `drive` tel quel. Les roues du modèle `car` ont exactement les tailles des réglages.
- **À ajouter au moteur** : un rayon et une largeur de roue donnés en option, et un couple moteur
  absolu à côté du couple par kilogramme.

## Modes d'affichage du viewport (ceux d'AI Desktop Studio)

- **Constat** : le viewport porte les dix modes d'ADS (`src/engine/displayMode.ts`), mais quatre
  bloquent côté moteur, mesuré sur le commit épinglé :
  - **Fil de fer** : le paramètre `wireframe` d'un matériau trace les arêtes mais le rendu par
    clusters dessine quand même les faces, en sombre. Des `lineSegments` dans la scène sont tracés
    à un pixel et se brisent en pointillés scintillants.
  - **Squelette** : aucune aide ne montre les os d'un squelette (`engine.helper` n'a pas l'équivalent
    du `SkeletonHelper` de three).
  - **Studio** : `scene.environment` n'est lu par aucun rendu, et le cube ambiant
    (`ambientCubemap`) est une option de `createWorld` : on ne peut pas remplacer l'éclairage
    d'ambiance de la scène (ciel compris) en cours de session.
  - **Matcap** : son image va dans le champ `matcap`, que `MaterialParameters` ne déclare pas ; et un
    matcap qui déclare un `map` est refusé au moment de le dessiner (« declares a map its surface
    model never reads »), ce qui arrête tout le rendu du monde (« Automatic rendering stopped »).
- **En attendant** : fil de fer et « les deux » passent par les guides du monde
  (`geometry.wireframe` + `world.guides.add`, les faces cachées par un matériau transparent) ; au-delà
  du plafond des guides (65 536 sommets), les arêtes s'arrêtent là. Squelette est grisé dans le menu
  et refusé par `viewport.setViewMode`. Studio et Matière éteignent les lumières de la scène et
  posent une lumière de studio neutre (hémisphère + lumière clé), mais le ciel de la scène éclaire
  encore. Le matcap reçoit son image dans `matcap`, passée à la création.
- **À ajouter au moteur** : un `wireframe` respecté par le rendu par clusters (arêtes seules), ou des
  lignes de scène à largeur écran ; un `helper.skeleton(objet)` ; un éclairage d'ambiance
  remplaçable à chaud (`scene.environment` lu, ou `world.ambientCubemap` modifiable) ; `matcap`
  déclaré dans `MaterialParameters`, et un matériau refusé à sa création plutôt qu'un rendu arrêté.

## Réglages pilotés par un groupe de qualité, sans nom lisible

- **Constat** : `world.quality.levels()` donne, pour chaque groupe et chaque niveau, les réglages
  écrits par leur identifiant (`shadowDistanceScale`, `screenProbes`…), sans famille ni
  description. Trois d'entre eux n'appartiennent à aucune famille de `SETTING_FAMILIES` : ce sont
  des entrées de `WORLD_SETTINGS` (`session/world/settings.ts`), `antialiasing`, `bounce` et
  `pixelError`.
- **En attendant** : le panneau _Qualité du rendu_ range chaque réglage dans sa famille du schéma
  (`familyOf`) et la nomme comme la page _Rendu_ des Paramètres du projet ; les trois orphelins
  sont rattachés à la main à `temporal`, `indirectLight` et `cut`
  (`src/features/quality/qualityReading.ts`).
- **À ajouter au moteur** : donner dans `levels()` la famille de chaque réglage (ou une table
  réglage → famille publique), et une description par réglage du registre, comme les familles en
  ont déjà une par champ.

## HLOD par objet d'un modèle compilé

- **Constat** : dans l'éditeur de référence, chaque acteur a sa « HLOD Layer », « Include Actor in HLOD », sa
  « HLOD Batching Policy », « Is Spatially Loaded » et sa « Runtime Grid ». Le compilateur reçoit
  la couche par `hlod.assign` et le chargement, la grille et les distances par
  `objectSettings.objects`. Il lui manquait quatre choses : `hlodInclude` et `hlodInstance` ne se
  lisaient que dans les `extras` d'un nœud glTF ; une règle ne visait un objet que par son nom (deux
  homonymes recevaient les mêmes réglages, un nœud sans nom aucun) ; le lot natif refusait la forme
  simple de `hlod` ; et la page ne connaissait les nœuds que d'un `.gltf` ou d'un `.glb`.
- **Fait côté moteur** (`f861e8a323`, épinglé avec `8a3e074b24`) :
  1. `hlodInclude` (vrai par défaut) et `hlodInstance` (faux par défaut) sont des réglages de
     `objectSettings`, pour toute la scène et par règle, quel que soit le format de la source.
     Priorité : la première règle qui correspond, puis la scène, puis les `extras` du nœud, puis
     le défaut ;
  2. `match: { index: N }` désigne un seul nœud par son rang dans la scène publiée (entier ≥ 0,
     sinon le travail est refusé), seul ou avec les autres champs ;
  3. le compilateur natif lit lui-même la forme simple `{ levels, default, assign }` (1 à 256
     niveaux) et la développe comme le faisait le SDK, avec les mêmes clés de cache. `levels` à
     côté de `layers` est refusé ; un champ `null` compte comme absent ;
  4. `listNodesInBrowser(source, options)` (page), `listNodes` (Node) et `--list-nodes` (CLI)
     listent les nœuds sans compiler (`index`, `name`, `parent`, `mesh`, et les `roots`), pour
     tous les formats ; la conversion reste dans le cache rendu (`files`), qu'une compilation
     reprend.
- **Fait dans l'éditeur** : chaque modèle garde ses réglages dans
  `<dossier du modèle>/.compile.json` (`src/features/compile/modelSettings.ts`). La couche d'un
  objet s'écrit en règle `hlod.assign`, ses autres réglages, inclusion et « tel quel » compris, en
  règle `objectSettings.objects`, en tête pour qu'elles l'emportent (`hlodModel.ts`). Une règle
  vise l'objet par son nom quand il est seul à le porter, sinon par `{ index }`. La forme simple
  reste simple quand on range un objet dans une couche, et part telle quelle au compilateur ; la
  fenêtre la dessine en couches (une copie de la chaîne, vérifiée : même clé de cache que celle du
  compilateur) et ne l'écrit en couches que si l'on en modifie une. Une forme que le compilateur
  refuserait (`levels` avec `layers`, champ inconnu, `levels` hors bornes) est dite en français
  dans la fenêtre et refusée avant tout travail. L'arbre « Objets » vient de
  `listNodesInBrowser` pour tous les formats (`sourceObjects.ts`), dans la file des compilations
  de la page ; la conversion qu'il laisse est donnée en `cache` à la compilation suivante de la
  même source, qui ne reconvertit pas. Un ancien `.compile.json` avec `marks` est relu en règles,
  écrites ainsi à la modification suivante.
- **En attendant** : sous `hashSet`, le découpage par défaut, `cellSize` et `loadingRange` d'une
  couche ne sont pas lus : la grille de chaque niveau vient des `hlodGrids` de la grille de
  chargement, là où l'éditeur de référence donne sa grille à chaque HLOD Layer. La fenêtre le dit dans l'aide de
  ces deux champs.
- **À ajouter au moteur** : sous `hashSet`, une grille par couche HLOD (`cellSize`,
  `loadingRange`), comme la HLOD Layer de l'éditeur de référence (demande 5, ouverte). `match: { path }` (un nœud
  par son chemin, plus stable qu'un rang quand la source change) reste une piste.

## Paramètres de matériau qu'un matériau de page ne lit pas

- **Constat** : un matériau fait par la page (`material.meshStandard`…) ne transmet à sa surface ni
  `normalScale` (force des normales), ni `aoMapIntensity` (force de l'occlusion), ni
  `displacementMap` sans graphe (le déplacement ne vient que de la sortie `displacement` d'un
  graphe, `session/world/materials/surface.ts`). `anisotropy` et `iridescence` sont déclarés « not
  rendered yet » / « not drawn ». L'éditeur de référence a Normal Intensity, AO, Displacement, Anisotropy et
  Iridescence (Substrate). Le moteur n'a pas non plus de table qui dise quels paramètres chaque
  sorte lit.
- **En attendant** : Détails n'offre que ce que chaque sorte lit (`src/runtime/materialParams.ts`,
  `kindReads`, relevé dans `surfaceRecord.ts`) ; la carte de déplacement d'ADS n'est pas offerte.
- **À ajouter au moteur** : `normalScale`, `aoMapIntensity` et `displacementMap` (avec
  `displacementMagnitude` et `displacementCenter`) lus sur un matériau de page ; l'anisotropie ;
  une table publique « sorte → paramètres et cartes lus ».

## Réglages de lumière de l'éditeur de référence sans champ

- **Constat** : `Light.decay` est déclaré mais jamais écrit dans la lumière enregistrée
  (`lightRecord.ts` ; la chute est `inverseSquared` et `radialExponent`). Il n'y a ni Shadow Bias,
  Slope Bias ni Filter Sharpen par lumière, ni portes (Barn Door Angle, Length) pour une lumière
  rectangulaire, ni profil IES à l'exécution (le compilateur seul lit `iesProfile`), ni image
  publique sur une lumière rectangulaire (`setRectLightTexture` est en explorer seulement), ni Max
  Distance Fade Range, ni Distance Fadeout Fraction des cascades du soleil.
- **En attendant** : `decay` n'est pas dessiné ; le reste n'a pas de ligne dans Détails.
- **À ajouter au moteur** : `shadowBias`, `shadowSlopeBias`, `shadowSharpen` ; `barnDoorAngle`,
  `barnDoorLength` ; `iesProfile` (et `useIesIntensity`, `iesIntensityScale`) sur `Light` ;
  `sourceTexture` public ; `maxDistanceFadeRange` ; `shadowDistanceFadeoutFraction` ; et soit
  lire `decay`, soit le retirer.

## Caméra : aspect imposé, sur-cadrage, post-process

- **Constat** : `Camera` n'a ni Constrain Aspect Ratio (bandes noires), ni Overscan, ni réglages de
  post-process par caméra avec leur poids (l'éditeur de référence : Post Process Settings, Blend Weight ; ADS :
  `CameraPost`). La largeur orthographique n'est pas un champ : la caméra garde la hauteur de sa
  boîte (`fitAspect`).
- **En attendant** : l'éditeur règle une caméra orthographique par sa hauteur (`orthoHeight`), et
  le post-process reste celui de la scène.
- **À ajouter au moteur** : `constrainAspectRatio` avec `aspect` imposé, `overscan`, et un
  post-process par vue (la couche `RenderSettingSource` par caméra).

## Corps : ce que BodyInstance règle en plus

- **Constat** : `PhysicsBodyOptions` n'a ni vitesse angulaire maximale, ni décalage du centre de
  masse, ni échelle d'inertie, ni « démarre endormi ». Le schéma ne liste pas `damping` (objet),
  `lightingChannels`, `customDepthStencilWriteMask` ni `shadowCapsules` : le générateur ne garde que
  les champs simples (D5).
- **En attendant** : Détails dessine l'amortissement à la main (deux nombres, écrits par
  `engine.setActorFields { damping }`) ; les autres n'ont pas de ligne.
- **À ajouter au moteur** : `maxAngularVelocity`, `centerOfMassOffset`, `inertiaScale`,
  `startAwake` ; des descriptions de ces champs structurés dans une table que le schéma lit.

## Feuillage

- **Constat** : le moteur n'a pas de tampon d'instances public (`InstancedMesh` est interne,
  `PlacementRows` n'est exporté qu'en type) : une instance de feuillage est un placement de son
  modèle compilé (`scene.load` d'un manifeste déjà lu), un objet JS chacun. Mesuré (Chrome sans
  tête, M2 Max) sur un modèle à quatre maillages : 20 000 placements s'affichent à 60 images par
  seconde mais pèsent 2,4 Go de mémoire JS, environ 100 ko chacun ; 100 000 `object.mesh` qui
  partagent géométrie et matériau tombent à 12 images par seconde (+1,6 Go). Écrire
  `castShadow = true` sur 8 000 placements fait passer des images à plus d'une seconde (p95
  1 144 ms) : l'ombre ne se règle pas par placement. Il n'y a pas non plus de distance d'affichage
  par instance à l'exécution (seulement `objectSettings.drawDistance` du compilateur), de valeur
  aléatoire par instance dans le graphe de matériau, ni de rayon synchrone sur la géométrie d'un
  modèle compilé (le rayon du monde répond une image plus tard, sur le GPU) : le pinceau ne peut
  pas se poser sur un modèle compilé, ni tester une collision avec lui, ni lire ses couleurs de
  sommets. Un placement ne peut pas non plus renoncer à la collision cuite de son modèle.
  Conséquence mesurée sur une scène de 1 040 836 instances : seules les 3 900 à 5 000 plus
  proches sont dessinées (orbite : image médiane 16,7 ms, p95 17,5 ms, 1,4 Go de tas JS).
- **En attendant** : le mode Feuillage stocke les instances par cellules de 32 m (base64 de
  float32) et ne bâtit des placements que pour les cellules les plus proches de l'œil, deux à la
  fois, dans la limite de 5 000 (`FOLIAGE_LIVE_BUDGET`) ; la distance d'affichage d'un type
  (début, fin) éclaircit puis masque des cellules entières. Le pinceau se pose sur les terrains et
  sur les cubes, sphères, cylindres et plans de la scène, dont la surface se calcule depuis le
  document ; la collision avec le monde (Collision With World) teste la boîte du modèle contre ces
  mêmes acteurs, pas contre un modèle compilé. L'ombre et la collision sont celles du modèle.
  L'herbe d'une couche repousse sur le processeur, quatre cellules de 32 m par image autour de
  l'œil. Les vignettes de la palette sont celles du Navigateur de contenu, prises dans le monde
  hors champ des vignettes (`engine/captureStage.ts`) : le modèle y est chargé une seconde fois,
  environ une seconde par vignette, puis gardé dans le cache du projet.
- **À ajouter au moteur** : une API d'instances, par exemple
  `object.instances(source: LoadedModel | Mesh, { capacity })` qui rend un seul objet avec
  `setMatrices(from, matrices: Float32Array)`, `setCount(n)`, `visible` et `castShadow` par lot, et
  une distance de fondu par instance (`cullDistance: { start, end }`, l'éditeur de référence
  `InstanceStart/EndCullDistance`) appliquée par le culling GPU ; `PerInstanceRandom` et des
  données par instance lisibles dans le graphe de matériau ; `world.raycastNow(ray, { objects })`
  synchrone sur les pages résidentes (ou un lot de rayons verticaux) ; une option « décoratif »
  (sans collision) par placement ; l'herbe générée sur le GPU d'après une couche de poids (l'éditeur de référence
  `LandscapeGrassType`) ; un test de chevauchement synchrone d'une boîte contre les modèles
  compilés (`OverlapBlockingTestByChannel`) ; une vignette d'un modèle prise dans le monde existant
  sans en changer la vue (`capture.model(model, { size, direction })`) ; un groupe de qualité
  « Feuillage » (l'éditeur de référence `sg.FoliageQuality`, qui règle `foliage.DensityScale` et
  `grass.DensityScale`) : en attendant, la densité des types qui le demandent suit le groupe
  Distance de vue (0 / 40 / 80 / 100 % de Lisse à Max), dans l'éditeur hors du mode Feuillage et en
  jeu ; les triangles d'un modèle compilé lisibles par la page, pour que Remplir couvre un modèle
  comme il couvre déjà un cube ou un plan (`ApplyPaintBucket_Add`), et le filtre Feuillage
  (peindre sur des instances) avec le rayon synchrone demandé plus haut. À corriger : des
  placements détruits restent suivis par la session (`scene/drive/partitionFrame.ts`, tableau
  `partitions`, jamais quitté par `leaveCells`), dont chaque entrée tient le placement par sa
  fermeture `world` ; `followCells` y cherche chaque nouvel arrivant (`includes`). Sur un terrain
  de 512 m couvert de feuillage et d'herbe, survolé : le tas passe de 1,0 à 2,35 Go en huit
  arrêts, chaque déplacement de caméra devient plus lent (1,3 puis 10,5 s) et l'onglet finit à
  court de mémoire (V8, 4 Go) vers le vingtième arrêt. Les 3 932 placements du type peint
  restent aussi en mémoire, détruits, après qu'on a quitté la scène. Les cas isolés (1 000
  placements chargés puis détruits, à vue ou non, seuls ou sous un groupe) ne retiennent rien. Et
  que les états par placement de la découpe (`CutReadiness`, tables `createSparseInts`) soient
  rendus quand le monde oublie un placement, non gardés pour le suivant : herbe retirée, 0,25 Go
  restent au-dessus du tas d'avant l'herbe.
- **Corrigé** (moteur `256ff2e787`) : un placement détruit (`destroy()`) n'arrête plus la capture
  (`capture.surface` levait « Scene node … was destroyed », `viewport.screenshot` échouait), ni la
  boucle de rendu (« Automatic rendering stopped ») ; en partie, sa mémoire : herbe affichée puis
  retirée sur un terrain de 64 m, plus aucun placement retenu, et le tas après ramasse-miettes
  redescend à 0,50 Go (0,25 Go avant l'herbe) au lieu des 0,94 Go mesurés avec le contournement,
  sans plus grandir d'un cycle à l'autre (0,50, 0,51, 0,51, 0,53 Go). Le feuillage détruit donc
  chaque placement dès qu'il part, sans réserve de 500 ni délai de trois images, et la vignette de
  la palette détruit son modèle une fois prise.

## Sequencer : courbes, booléens, évènements, son et caméra ciné

- **Constat** : le mixeur d'animation du moteur (`animation.clip`, `createMixer`) joue des pistes
  de nombres, de vecteurs, de quaternions et de couleurs, mais avec une seule interpolation par
  piste (`linear`, `step`, `cubic` au sens glTF), sans tangente par clé : ni le mode
  constant / linéaire / courbe clé par clé de l'éditeur de référence, ni les tangentes auto, utilisateur ou
  brisées. Un booléen (`visible`) ne s'anime pas : `publish` n'écrit que des nombres. Une action
  ne prévient de rien (ni fin, ni boucle, ni passage d'une clé) : il faut lire `playingNow`. Le
  moteur n'a pas d'API son. `Camera` n'a ni focale ni capteur : la lentille ne vit que dans la
  profondeur de champ (`effect.depthOfField`, `sensorWidth`), qui n'est pas un nœud qu'une piste
  atteint.
- **En attendant** : l'éditeur évalue lui-même les courbes (`src/runtime/sequenceCurve.ts`,
  tangentes auto de l'éditeur de référence « sans dépassement ») et écrit chaque image les transformations, la
  visibilité, l'intensité et la couleur des lumières, la couleur des matériaux et l'angle de vue
  (`src/runtime/sequencePlayer.ts`), dans l'éditeur comme en jeu. Un plan de caméra prête au
  monde une caméra posée sur l'acteur caméra (`world.camera = …`) et rend la sienne à la fin. Les
  évènements sont mis sur le bus du jeu quand la tête les passe. Le son passe par Web Audio
  (`src/runtime/sequenceAudio.ts`) : un son démarre à l'endroit de la tête et repart après un
  saut, mais son horloge n'est pas celle du monde : la pause d'un jeu suspend tout le contexte
  audio de la page. Pas de focale.
- **À ajouter au moteur** :
  1. des clés à interpolation propre (constante, linéaire, Hermite) avec tangentes d'arrivée et de
     départ et leurs poids, comme `FMovieSceneDoubleChannel`, pour que le mixeur joue un
     Sequencer sans évaluation côté éditeur ;
  2. des pistes booléennes et d'énumérations à paliers (`visible`, `castShadow`) ;
  3. des évènements d'action : fin, tour de boucle, et marqueurs à un instant (`onEvent`) ;
  4. une API son : jouer un fichier à un instant, avec volume, hauteur, boucle, `seek` et
     position dans l'espace, synchronisée à l'horloge du monde ;
  5. une caméra ciné : focale, capteur (l'éditeur de référence 23,76 × 13,365 mm), ouverture et mise au point
     portées par la caméra elle-même et animables.

## Performances : découpe du terrain, bruit bleu, bundle

Mesures : `docs/fr/audit-performances.md`.

- **Constat** :
  1. une scène avec un terrain 1025² occupe le fil principal 3 à 5 minutes après son ouverture
     (184 à 295 s mesurées) : `Ja` et `Jn` (`engine.js`, la découpe en clusters des maillages faits
     à l'exécution) emballent chaque page dans un `Blob` et une URL `blob:` — ≈ 500 par seconde,
     40 % non révoquées pendant le travail —, puis la relisent par `fetch`. Tâches longues sur 20 à
     100 % de chaque fenêtre de 5 s ; sans le terrain, tout est fini en moins de 5 s ;
  2. `blueNoise.bin` : 3 Mo incompressibles chargés avant la première image, 40 % des octets du
     chemin jusqu'à elle ;
  3. le bundle : 202 requêtes JS et 2,7 Mo gzip avant la première image, dont `chunk-webgpuCode`
     (3 Mo bruts, surtout du WGSL).
- **En attendant** : rien côté éditeur ; les mesures d'usage attendent la fin de la découpe.
- **À ajouter au moteur** :
  1. passer les octets des pages en `ArrayBuffer` transférés, sans Blob, URL ni `fetch` ;
     emballer dans le worker ; borner le travail par image ; garder la découpe d'un terrain
     inchangé d'une ouverture à l'autre ;
  2. une tuile de bruit bleu plus petite, ou générée au démarrage, ou chargée après la première
     image ;
  3. moins de morceaux sur le chemin du démarrage, les passes optionnelles à la demande, le WGSL
     minifié.

## Matériau d'un modèle compilé, par placement

- **Constat** : L'éditeur de référence habille chaque acteur Static Mesh par sa liste « Materials » (une surcharge
  par emplacement, propre à ce composant). Le moteur n'offre que des matériaux du monde :
  `world.materials()` liste la table des caches sans dire de quel modèle vient chaque entrée,
  `setMaterial(id, patch)` change toutes les surfaces faites de cette entrée, et
  `assignMaterial('mesh/primitive', id)` vise une primitive du manifeste, donc toutes les copies du
  modèle. `LoadedModel` n'expose ni ses matériaux ni ses emplacements.
- **En attendant** : l'éditeur n'habille pas un modèle compilé ; le modèle garde les matériaux de
  son fichier.
- **À ajouter au moteur** : `LoadedModel.materials` (ses emplacements, par nom et par rang) et
  `LoadedModel.setMaterial(slot, patch | Material)`, propres à ce placement, avec les cartes d'une
  page (`map`, `normalMap`…) comme sur un `Mesh`.

## Image d'un modèle compilé

- **Constat** (lu dans le moteur épinglé `0bb440fb97`, 9 novembre 2026) : la compilation cuit chaque
  image d'un modèle en chaîne de niveaux (BC7, ASTC, ETC2) que le texturage virtuel lit depuis le
  cache (`tileCatalogue`, `materials/virtual/catalogue.ts`) ; la texture hôte, qu'un
  `texture.image = …; texture.needsUpdate = true` recopierait en place (`copyLiveTexture`), n'est la
  source que d'une image que la cuisson a laissée. `LoadedModel` n'expose ni ses matériaux ni ses
  textures. La seule voie publique, `world.createMaterial({ map })` puis
  `world.assignMaterial('mesh/primitive', id)`, ne porte qu'une carte de couleur (les normales, la
  rugosité, l'occlusion et l'émission du matériau disparaîtraient pendant qu'on peint), vise une
  primitive par un rang que le monde décale pour chaque modèle (`WorldRanks.model`, non public : dans
  une scène à plusieurs modèles, le nom `mesh/primitive` est introuvable ou en vise un autre), et
  tombe à chaque réouverture de la session du monde, c'est-à-dire à chaque acteur ajouté. Le moteur
  ne dessine pas non plus une source glTF sans la compiler.
- **En attendant** : l'image d'un modèle s'ouvre dans l'éditeur d'images
  (`Models/Car.glb#images/2.png`) et s'y peint comme toute image, mais la scène garde l'ancienne tant
  qu'elle n'est pas enregistrée (rien n'est publié en direct pour elle, `livePublisher.ts`). ⌘S
  l'écrit dans le fichier du modèle, dans son format, puis recompile le modèle ; la scène recharge
  les acteurs qui le portent dès la fin de la compilation (`onModelCompiled`). Mesuré dans Chrome
  (Apple M2 Max) sur un modèle de 14 triangles à deux images 128² : enregistrement, compilation
  dans la page et rechargement en 0,4 s.
- **À ajouter au moteur** : remplacer en place l'image d'un modèle chargé, pour toutes ses copies,
  sans recompiler : `LoadedModel.setImage(index, ImageBitmap)` (l'index de l'image dans la source,
  celui que gardent les `texturePreviews`), qui prend la place de la chaîne cuite dans l'atlas comme
  une texture vivante (`copyLiveTexture`), et `LoadedModel.resetImage(index)` pour rendre la chaîne
  cuite. À défaut, `LoadedModel.materials` avec les cartes d'une page (entrée précédente).

## Graphe de matériau : vérifier un graphe et nommer le nœud refusé

- **Constat** : le compilateur des graphes (`compileGraph`, `sdk-browser/src/materials/graph`) n’est
  pas public, ni `validateGraph`. Une erreur de type (« arithmetic between float3 and float2 »,
  « Can't append float3 to float2 ») ne dit pas son nœud (`details` vide), et un graphe refusé au
  rendu n’est nommé qu’une fois (`material-graph-refused`), par son message seul. Les tables des
  nœuds et des sorties (`NODE_SPECS`, `GRAPH_OUTPUTS`, `DOMAIN_OUTPUTS`) ne sont pas publiées.
- **En attendant** : `scripts/engine-material-graph.ts` écrit `public/engine/material-graph.json`
  depuis ces tables et empaquette le compilateur du moteur pour la page
  (`public/engine/material-check.js`) ; une erreur sans nœud est trouvée en compilant chaque nœud
  seul dans l’émission (`engine/materialCheck.ts`).
- **À ajouter au moteur** : `material.check(graph, { blend, lit })` public, qui rend
  `[{ node, output, message }]` ; `details.node` sur toute erreur `INVALID_MATERIAL` ; la table des
  nœuds (entrées, propriétés, sorties, description) dans le schéma publié.

## Instances de matière et collections de paramètres

- **Constat** : le moteur n’a ni instance de matière (un parent et des valeurs surchargées qui
  partagent son programme), ni collection de paramètres partagée entre matières, ni interrupteur
  statique, ni fonction de matière (sous-graphe appelé).
- **En attendant** : l’éditeur résout la chaîne d’instances, écrit les surcharges dans les nœuds de
  paramètres et donne leurs valeurs par `set`, si bien qu’une valeur changée ne recompile rien ; il
  résout lui-même les interrupteurs statiques (`runtime/materialGraph.ts`). Les fonctions de matière
  sont à faire.
- **À ajouter au moteur** : `material.instance(parent, values)`, `material.parameterCollection`, un
  nœud d’appel de sous-graphe.
- **Fait au moteur** (vu à l’épingle `d9ad1546c9`, `nodeSpecs.ts`) : son graphe a ses propres nœuds
  d’appel de fonction (`call`, et `functionInput` typé, avec sa valeur d’aperçu par défaut) et de
  paramètre de collection (`collectionParameter`). L’éditeur les nomme mais ne les offre pas
  encore dans la palette : il résout toujours les siens avant le moteur. Les lui confier est un lot
  à part.

## Un matériau porté dans deux mondes

- **Constat** : un même `Material` à graphe porté par un maillage de l’aperçu et par un maillage de
  la scène (deux mondes, deux appareils) n’est dessiné que dans l’un ; l’autre reste à son matériau
  par défaut, sans message (mesuré dans l’éditeur de matières).
- **En attendant** : un fichier de matière est construit une fois par scène, pour tous les
  maillages de la même face (simple ou double) qui le portent, et ses images lues une fois par
  scène ; jamais d’une scène à l’autre (`runtime/materialFiles.ts`). Un porteur qu’un script a
  changé garde le sien.
- **À ajouter au moteur** : des matériaux et des textures partageables entre mondes, ou un refus
  qui le dise.

## Un appareil WebGPU par monde

- **Constat** : chaque monde demande son propre appareil WebGPU (`probeWorldDevice`, gardé toute
  la vie du monde). `world.addView` dessine une scène par plusieurs caméras sur un appareil, mais
  ses vues partagent la scène, le ciel, le fond, l’exposition et la courbe d’affichage, et seule la
  vue principale a des contrôles d’orbite : des aperçus aux studios différents (matière, système de
  particules, personnage) n’y tiennent pas.
- **En attendant** : un monde par onglet d’aperçu, ouvert tant que l’onglet est devant et rendu dix
  secondes après qu’il passe derrière (`hooks/usePreviewWorld.ts`) ; un seul monde hors champ pour
  les vignettes et les aperçus des nœuds (`engine/captureStage.ts`), rendu après trente secondes
  sans prise. Avec deux onglets de matière et deux de particules ouverts : le viewport, l’onglet
  devant et, pendant une prise, le monde des vignettes, soit deux ou trois appareils au lieu de
  huit. L'aperçu de la bibliothèque rend aussi son monde dix secondes après que le pointeur l'a
  quittée : un seul, sur un canvas de 256 × 144, compte 937 Mio au compteur du moteur
  (`gpuAllocatedBytes`, mesuré), dont 391 Mio de pool d'ombres malgré `castShadow: false`, et
  `world.budget.geometryPool` ou `shadowVirtualEnable: false` ne le baissent pas.
- **À ajouter au moteur** : plusieurs mondes sur un appareil (`createWorld(canvas, { device })`, ou
  des scènes par vue avec leur ciel, leur exposition et leurs contrôles) ; un monde d'aperçu qui
  n'alloue que ce qu'il dessine.

## Coût d’un graphe, décals et modes de fusion manquants

- **Constat** : rien ne dit ce que coûte un graphe compilé : ni le nombre d’instructions de chaque
  étage (sommets, pixels), ni les échantillonneurs pris sur ceux que la passe permet. Le
  compilateur que la page reçoit (`public/engine/material-check.js`) n’exporte que `checkGraph`,
  qui rend les erreurs ; `compileGraph` (`sdk-browser/src/materials/graph/compile.ts`) rend le texte
  WGSL et ses lectures (`CompiledOutput.samples`), mais il n’est pas public. Pas de domaine décal,
  ni d’AlphaComposite ou d’AlphaHoldout ; la couleur de sommet est refusée tant qu’aucune passe ne
  la porte.
- **En attendant** : le panneau Statistiques de l’éditeur de matières compte les nœuds que les
  sorties atteignent et les lectures de texture du graphe, et dit si le moteur le compile, avec ses
  erreurs une par ligne ; il n’affiche aucun nombre d’instructions plutôt que d’en inventer un. La
  palette n’offre pas la couleur de sommet ni les volumes creux (aucun projet n’en porte).
- **À ajouter au moteur** : le coût d’un programme compilé (`material.cost(graph, options)` ou
  `CompiledGraph.cost` : instructions par étage, échantillonneurs et textures sur leur maximum), un
  domaine décal, les deux modes de fusion, la couleur de sommet dans les passes de surface.

## Graphe de matériau : fonctions, compilation prête, aperçus

- **Constat** : le graphe du moteur n’a pas de sous-graphe (fonction de matière) ni de nœud de
  réacheminement. Un matériau à graphe posé sur un maillage est compilé pendant que le monde
  dessine encore l’ancien : rien ne dit quand il est prêt (mesuré : une dizaine d’images pour un
  petit graphe), et `capture.surface` refuse un monde qui n’a pas encore dessiné (« This world draws
  nothing yet ») même quand un objet y est. Les nœuds de texture de scène n’ont de valeur que dans
  un matériau de post-process : leur aperçu dans un matériau de surface est noir.
- **En attendant** : l’éditeur aplatit les fonctions et résout les réacheminements avant le moteur
  (`model/materialFunctions.ts`, `runtime/materialGraph.ts`) ; l’aperçu d’un nœud relit l’image du
  monde hors champ des vignettes jusqu’à ce qu’elle tienne plus que le fond, douze secondes au plus
  (`engine/materialNodePreviews.ts`) : une attente fixe de quatorze images rendait le fond sur un
  graphe de vingt nœuds de bruit, et sur tout graphe demandé après lui (mesuré le 6 novembre 2026).
- **À ajouter au moteur** : des sous-graphes nommés (entrées, sorties) dans `MaterialGraph`, une
  promesse « compilé » par matériau (ou une capture qui attend les programmes du monde), et un
  aperçu d’un nœud de graphe sans monde.

## Particules

- **Constat** : `world.particles.add(spec)` fait un pool GPU par émetteur. Sa capacité, son
  origine, son accélération, son mélange, sa couleur, sa taille, son fondu et sa douceur sont
  fixés à sa création ; seuls le taux, la durée de vie, la vitesse, l'axe et l'angle du cône,
  `active` et la graine se changent ensuite. Chaque particule naît à l'origine du pool, en disque
  rond face caméra, sans texture ; sa couleur va en ligne droite vers `couleur × fade`, sa taille
  ne change pas. Rien ne freine, ne tourbillonne ni ne heurte une particule. Un pool ne se met pas
  en pause, ne se rembobine pas, n'avance pas plus vite que les images (pas de préchauffage) et ne
  dit pas combien de particules il porte (`emitted` reste dans le pool, que le handle ne montre
  pas). Un monde dont la scène n'a aucun maillage n'ouvre pas de session : des particules seules
  ne sont jamais dessinées. Mesuré dans le viewport (Chrome sans fenêtre, WebGPU, 1 600 × 1 000) :
  un pool de 100 000 petites particules coûte environ 1 ms de GPU, 200 000 environ 1,8 ms ; mais
  chaque pool coûte environ 0,08 ms passé une douzaine (128 pools : +10 ms), quel que soit son
  nombre de particules.
- **En attendant** : l'éditeur joue un système de particules (`src/runtime/particles/`) avec ce
  que le pool permet. Un acteur déplacé, une taille ou une couleur changée repartent d'un nouveau
  pool, l'ancien cessant de produire et gardant ses particules jusqu'à leur mort (au plus un
  nouveau pool tous les dixièmes de seconde) : un effet qui bouge sans cesse laisse une traînée en
  marches. La forme d'apparition (Shape Location) répartit l'émetteur sur des points tirés dans
  la boîte ou la sphère, un pool chacun : la pluie tombe en colonnes, et les modèles gardent peu
  de points pour le coût. Le dégradé de couleur n'a que deux arrêts ; ni courbe de taille, ni
  traînée, ni collision, ni texture ne sont proposés. L'aperçu se relance et s'arrête, il ne se
  met pas en pause ni ne se parcourt dans le temps ; son monde porte un sol pour s'ouvrir. Le
  nombre de particules affiché est une estimation (taux × durée de vie + rafales).
- **À ajouter au moteur** :
  1. une origine mobile et un espace local : `handle.update({ origin })` (ou un nœud suivi), pour
     qu'un émetteur attaché suive son acteur sans changer de pool ;
  2. des lieux d'apparition : boîte, sphère, cylindre, disque, surface d'un maillage, sur le GPU ;
  3. l'apparence par particule au lancement (`ParticleLook` : taille et rotation tirées dans une
     plage, couleur tirée) accessible depuis le handle, et le changement en place de la couleur,
     de la taille, de l'accélération et du mélange d'un pool ;
  4. des courbes sur la vie : couleur et opacité à plusieurs arrêts, taille, vitesse de rotation ;
  5. des forces : traînée, vent, bruit de curl, attraction vers un point, tourbillon ;
  6. les collisions sur la profondeur (rebond, mort, frottement) et un volume qui tue ;
  7. le rendu : sprites texturés et planches d'animation (sub-UV), alignements (vitesse, axe),
     rubans (traînées), maillages instanciés, et un mélange alpha trié ;
  8. le temps : pause, vitesse de lecture, `advance(seconds)` pour un préchauffage et un
     déplacement dans la timeline de l'aperçu ;
  9. des bornes et la scalabilité : culling hors champ, distance d'arrêt, part du taux selon la
     qualité ; et le nombre de particules vivantes lisible sur le handle ;
  10. un monde qui s'ouvre sans maillage, pour un aperçu fait seulement de particules, et qui
      s'ouvre quand son canevas reçoit une taille (fait sur un canevas encore sans taille, il
      refuse — « Give the canvas a positive CSS size » — et ne réessaie jamais ; l'aperçu attend
      donc la taille avant de le faire) ;
  11. plusieurs émetteurs dans un pool, ou un pool qui coûte moins à vide, pour que des dizaines
      de petits effets ne coûtent pas une passe chacun.

## Bibliothèque de modèles

- **Constat** : la bibliothèque (`features/library`) est faite sans une ligne de code moteur, à la
  demande de l'auteur. Écrire ses modèles a fait la liste de ce qui les limite le plus.
- **En attendant** :
  - les effets empilent des émetteurs étagés par leurs rafales. Les grandes surfaces de lumière sont
    baissées sous le point où la courbe de tons les aplatit (`particleLibrary/recipes.ts`, `settled`),
    et la matière est dessinée avant la lumière quel que soit l'ordre du fichier
    (`runtime/particles/effectInstance.ts`) ;
  - une fumée ne grossit pas : des couches plus larges arrivent plus tard. La pluie reste en points,
    et tombe en colonnes près de son lieu de naissance : poser l'acteur plus haut que le cadre ;
  - sans préchauffage, nuages, étoiles et fumées lointaines mettent 20 à 30 s à se former ;
  - un flash n'éclaire rien : une séquence peut y ajouter une lumière (`explosionBeat`).
- **À ajouter au moteur**, par ce que chaque ajout débloquerait :

  | Ajout                                                | Ce qu'il débloque                                                        |
  | ---------------------------------------------------- | ------------------------------------------------------------------------ |
  | Taille sur la vie                                    | Fumée et boule de feu qui grossissent, onde de choc, cercles de sort     |
  | Sprites alignés sur la vitesse, étirés               | Vraies gouttes de pluie, traçantes, étincelles, échardes                 |
  | Sprites texturés, planches d'animation               | Flammes, fumée détaillée, feuilles, confettis, étoiles, cœurs            |
  | Traînée (drag)                                       | Papier, feux d'artifice, onde de poussière qui freinent                  |
  | Tourbillon, attraction vers un point, bruit de curl  | Tornade, portail qui aspire, charge d'un sort, fumée vivante             |
  | Rubans                                               | Éclairs, traînées d'épée, serpentins                                     |
  | Collision sur la profondeur                          | Rebonds, éclaboussures, douilles et mottes qui ne traversent plus le sol |
  | Émission sur anneau, disque, surface                 | Vrais cercles et anneaux, pluie sans colonnes                            |
  | Émetteurs enfants                                    | Une traînée par fusée, une explosion en fin de vol                       |
  | Particules éclairées                                 | Une brume qui révèle un faisceau, une fumée sombre la nuit               |
  | Préchauffage (`advance`)                             | Nuages et étoiles formés dès le départ                                   |
  | Émission de lumière depuis un effet                  | Un flash ou une fusée qui éclaire la scène                               |
  | Dessiner les réservoirs opaques avant les additifs   | Une fumée qui passe devant un feu, même d'une origine différente         |
  | Décalage du lieu d'émission (`shapeLocation.offset`) | Une couche posée en hauteur sans émetteur factice (`boxReaching`)        |

  Côté matières : nœud de dérivée (ddx, ddy) pour un relief tiré d'une hauteur, identifiant de cellule
  du bruit Voronoi (couleur par cellule, vrais hexagones), flou dans un post-traitement. Côté
  séquences, pistes qui manquent : fondu de l'image, mise au point et profondeur de champ, exposition
  et post-process, ciel et soleil du module sky, brouillard, opacité et émission d'une matière, ralenti
  du jeu. Côté interfaces : remplissage d'une barre depuis la droite, liste qui défile, dégradé, image
  changée par un script, reconfiguration des touches. Côté contrôles : mouvement de la souris comme
  liaison, croix directionnelle sur un `axis2`, manette par joueur. Côté feuillage et animation : clips
  avec rotation de racine (demi-tours), paramètres du contrôleur hors du Player Start.

## Son : écouteur, sources spatiales, horloge et occlusion

- **Constat** : le moteur n'a aucun son. Ni écouteur porté par une caméra, ni source posée sur un
  nœud, ni horloge audio : rien ne relie ce qu'on entend au temps du monde (pause, ralenti, pas
  fixe). Ses exemples (`sound-in-space.html`, `kit/sound.ts`) font eux-mêmes du Web Audio et
  recopient la caméra dans l'écouteur avant chaque image. Aucune requête ne dit non plus ce qui se
  tient entre deux points sur un canal de visibilité sans passer par la physique ou par le GPU.
- **En attendant** : `src/runtime/audio/` joue les sons par Web Audio, sur un seul contexte de la
  page : l'écouteur recopie la caméra à chaque image, chaque son a sa chaîne (fondu, volume,
  occlusion, zone, passe-bas, `PannerNode` sans atténuation propre, gain d'atténuation calculé
  comme l'éditeur de référence), les classes de son sont des gains, la réverbération d'un Volume audio un
  `ConvolverNode` dont la réponse est tirée de ses champs. L'occlusion lance un rayon du moteur
  (`world.raycast`, sur ce qu'il dessine, un tir toutes les 0,1 s par son) : une vitre ou un
  feuillage occultent comme un mur, et un objet sans maillage n'occulte rien. Les sons suivent
  l'horloge de la page : la pause d'un jeu (`game.pause()`, `play.pause`, l'onglet caché du jeu
  exporté) suspend le contexte entier, si bien qu'un son joué pendant la pause (le clic d'un menu)
  attend la reprise, et l'arrêt d'un fondu de sortie suit l'horloge audio, pas celle du mur ; le
  Sequencer recale un son à chaque saut de la tête (voir plus haut). Le monde lui-même n'a pas de
  pause : pendant celle du jeu, les effets de particules n'avancent plus (boucles, rafales,
  destruction automatique : ils suivent le pas du jeu) et leurs pools cessent d'émettre, mais les
  particules déjà en vol bougent et meurent (un pool ne se met pas en pause, voir Particules), et
  le `time` des graphes de matériau continue.
- **À ajouter au moteur** :
  1. un écouteur (`world.listener`, porté par la caméra du monde ou par un nœud) et des sources
     spatiales posées sur un nœud (`object.sound(buffer, { loop, volume, pitch, attenuation })`),
     placées par le moteur à chaque image, sans recopie par la page ;
  2. une horloge audio liée à celle du monde : pause, reprise, ralenti, et un `seek` exact pour le
     Sequencer ;
  3. une requête d'occlusion sur un canal (visibilité), synchrone ou groupée par image, qui dise
     ce qui bloque et ce qui laisse passer (une vitre, un feuillage) ;
  4. la réverbération d'un volume et des zones intérieur / extérieur calculées par le moteur, avec
     les réflexions précoces que la convolution de l'éditeur ne fait pas.

## Vignettes du Navigateur de contenu : savoir quand un monde a fini de dessiner

- **Constat** : un monde neuf ouvre sa session une à deux secondes après qu'un objet le rejoint
  (mesuré le 6 novembre 2026 : après 40 images, `capture.surface` ne rend que le fond ; après 150,
  la sphère), puis un modèle compilé charge ses pages. Ni `world.ready`, ni `onFrame`, ni la
  capture ne disent quand la session est ouverte et le contenu posé : capturé trop tôt, l'image est
  vide, sans erreur. Une sphère ajoutée sans image tirée (`invalidate`) n'ouvre même pas de session
  (« This world draws nothing yet »).
- **En attendant** : `src/engine/assetThumbnails.ts` (dans le monde hors champ de
  `captureStage.ts`, pour les modèles, les matières et les particules) relit l'image (`capture.buffer`) toutes les dix images jusqu'à ce qu'elle tienne autre
  chose que le fond et ne change plus (`thumbnailSettle.ts`), douze secondes au plus ; une vignette
  coûte de 0,5 à 1,7 s. L'anticrénelage temporel est coupé dans ce monde : son tremblement ferait de
  chaque lecture une image nouvelle. Une matière ou un modèle est tiré seul, sur fond transparent :
  `film.propagateAlpha` donne la part du fond laissée visible, l'inverse d'une opacité (255 sur le
  fond, 0 sur une surface), à côté d'une couleur qu'il ne multiplie pas : c'est le contrat du moteur
  (`packages/sdk-core/src/contracts/filmOptions.ts`), pas un bogue. Ces prises sont donc tirées sur
  un fond noir (`captureStage.ts`), qui n'éclaire et ne reflète rien (mesuré : une sphère de métal
  ne change pas) et n'ajoute rien à la couleur d'un verre ; `clearedPixels` inverse l'alpha et divise
  la couleur par la couverture. Une capture ne lisse rien d'autre que par le temporel : l'image est
  tirée au double de sa taille, chaque pixel la moyenne de son bloc.
- **À ajouter au moteur** :
  1. une promesse « dessiné » (`world.drawn` ou `capture.surface(world, { settled: true })`) qui se
     résout quand la session est ouverte, le contenu posé et les pages visibles chargées ;
  2. un rendu hors écran d'un objet seul (`capture.object(object, { size, direction, sky })`), sans
     monde ni canevas à tenir, pour les vignettes et les aperçus ;
  3. une capture à l'alpha droit et sans fond, lissée (`capture.buffer(world, { size, samples })`) :
     l'éditeur n'aurait plus à poser un fond noir, ni à diviser par la couverture, ni à tirer au double.

## Un monde sans maillage ne tire aucune image

- **Constat** : un monde dont la scène ne tient ni maillage ni modèle n'ouvre pas de session
  (« nothing to draw: the scene holds no mesh and no loaded model ») : `beforeFrame` et `onFrame` ne
  sont jamais appelés, le ciel n'est pas dessiné, `capture` refuse, et `world.ready` se résout quand
  même. Un jeu qui attend sa première image attendait donc pour toujours sur un niveau vide.
- **En attendant** : `src/runtime/game.ts` (`openOnNothing`) ajoute un maillage caché une fois les
  modèles demandés arrivés ou refusés, si la scène ne tient toujours rien.
- **À ajouter au moteur** : une session ouverte sur une scène vide dès qu'une image est demandée
  (`invalidate`), ou une option de `createWorld` qui le demande.

## Un maillage qui change de géométrie ou de matériau disparaît quelques images

- **Constat** (mesuré le 6 novembre 2026, Chrome sans tête, cylindre de 16 000 pixels) : un
  maillage qui porte une nouvelle géométrie ou un nouveau matériau, ou un maillage neuf, n'est pas
  dessiné pendant trois images (cinq à dix quand un programme compile, seize quand il devient
  transparent) : le moteur le range dans un autre lot, dessiné seulement une fois ce lot rejoint
  par la session. Écrire en place une couleur, une rugosité ou une émission le garde dessiné ;
  écrire en place un interrupteur (`transparent`, `side`, `flatShading`, `wireframe`, une texture)
  ou allumer une fonction (`transmission`, `clearcoat`, `subsurfaceColor`) le cache comme un
  nouveau matériau. Rien ne dit quand le nouveau lot est dessinable.
- **Constat** : le moteur range les matériaux de mêmes champs dans une seule entrée de sa table.
  La première écriture dans l'un d'eux en fait une copie (une entrée n'est repeinte en place que si
  un seul matériau la tient) : le maillage change de lot et disparaît quatre à sept images. D'où
  le scintillement de la première modification d'un maillage peint comme un autre (le Cube et le
  Sol du modèle de départ), les suivantes, l'entrée devenue la sienne, passant en place.
- **En attendant** : l'éditeur écrit en place tout ce qui le permet (`runtime/build.ts`,
  `applyValues` ; `runtime/drawnChange.ts` trie les modifications). Dans l'éditeur, le matériau
  propre de chaque maillage est tenu à part : son intensité d'émission porte une part à lui, au
  plus 1e-4, qu'aucun pixel ne montre (`meshMaterial`) ; un jeu garde le partage du moteur. Le reste
  est porté d'abord par un jumeau caché (`runtime/dress.ts`), et le vrai maillage le prend quand le
  monde dit l'avoir posé : `awaitPages`, une image, puis `awaitPages` encore (`engine/viewport.ts`).
  Un objet neuf (autre type de lampe, autre modèle) est construit caché à côté de l'ancien, qui
  reste dessiné jusque-là (`runtime/levelSync.ts`). Mesuré : un défilement de couleur sur 30 pas
  perdait 85 images sur 150, il n'en perd plus aucune ; après une page rechargée et cinq secondes
  de calme, la première couleur, rugosité ou intensité d'une lampe, et un premier changement de
  type, aucune. Les porteurs d'un fichier de matériau (`.mtlx`) le sont aussi : ceux habillés
  ensemble partagent une construction, tenue à part, et un porteur habillé plus tard en a une à
  lui, à part elle aussi (`runtime/apartShare.ts`).
- **À ajouter au moteur** : garder un maillage dessiné dans son ancien lot jusqu'à ce que le
  nouveau ait rejoint la session (la copie d'une entrée partagée comprise), ou une promesse
  « dessinable » par objet.

## Image de fond et ciel généré

- **Constat** : le moteur montre une image de fond sans rien de plus. Une grande sphère vue de
  l'intérieur, non éclairée, porte une image ou une vidéo 360° :
  `object.mesh(geometry.sphere(R, 96, 48), material.meshBasic({ map: texture.canvas(c) | texture.video(v), side: side.back }))`,
  comme ses exemples `inside-a-panorama` et `a-video-panorama`. La lumière d'une image a trois
  portes : `light.probe({ sh })` (diffus seul), `ambientCubemap` (diffus et reflets, cube donné à
  l'ouverture du monde : le changer ensuite passe par une méthode interne) et la lumière du ciel à
  cube donné (`scene.sky = { skyLight: { realTimeCapture: false, sourceType: 'specifiedCubemap', cubemap } }`),
  qui donne diffus et reflets et se change à tout moment, avec son intensité et son angle. Restent
  trois écarts :
  1. la sphère est un objet à une distance : ce qui est plus loin qu'elle est caché, alors qu'un
     fond n'a pas de distance ;
  2. la documentation du `cubemap` dit que le cube se lit dans le repère de la scène, +y en haut ;
     le code le lit dans un repère dont le troisième axe est le haut (`cubeToScene`, mesuré à
     l'écran : une normale vers le haut lit la face +z) ;
  3. `texture.canvas` annonce qu'une nouvelle taille refait la texture ; mesuré, un canvas
     redimensionné garde son ancienne image, même avec `needsUpdate`.
- **En attendant** : `src/runtime/sky/` s'en sert ainsi : un rayon à l'intérieur du plan lointain et
  au-delà de ce qu'il entoure (`skyDome.ts`), le cube écrit dans le repère que le moteur lit
  (`skyLight.ts`), et une nouvelle texture à chaque nouvelle taille.
- **À ajouter au moteur** : corriger la documentation du `cubemap` ou son repère, et le changement
  de taille d'un canvas. Un vrai fond à l'infini serait un plus, pas un manque pour un ciel seul.

## Une image de ciel à côté du module

- **Constat** : depuis le moteur `a64b90580e` (mesuré à nouveau sur `159ee8012d` puis `0d93ac390c`), le dôme d'une image est un matériau de ciel créé à l'exécution (`material.meshBasic({ sky: true })`, `skyDome.ts`) : dessiné après les surfaces opaques, sans profondeur à lui, l'air, le brouillard et les nuages posés dessus, et vu par la capture en temps réel de la lumière du ciel. Mesuré le 6 novembre 2026 en lisant les pixels (exposition 1, sans courbe, sans effets, 960 × 540), image `#4080c0` en haut (64, 128, 192), `#806040` en bas, dôme de 100 km. « Avant » : le même dôme en `meshBasic` ordinaire (moteur `05e03f4af8`).

  | Parties allumées                      | Avant : dôme (haut ; horizon) · surfaces                                                           | Matériau de ciel : dôme (haut ; horizon) · surfaces                                                                                                                                                                                                                                                            |
  | ------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Module éteint (`scene.sky = false`)   | (64, 128, 191), le fichier                                                                         | (64, 128, 191) aussi. Mais 3 s après la création du premier dôme d'un monde, encore le fond (16, 32, 48) : sa première image tarde                                                                                                                                                                             |
  | Lumière du ciel, cube donné           | inchangé · sol (37, 64, 99), mate (100, 118, 160), chrome (70, 127, 188)                           | inchangé · sol (37, 65, 99), mate (100, 118, 160), chrome (69, 127, 188)                                                                                                                                                                                                                                       |
  | Lumière du ciel, temps réel, sans air | inchangé · sol (0, 0, 0), chrome (0, 0, 0)                                                         | inchangé · `a64b905` : sol (1, 2, 3), mate (2, 4, 11), chrome (69, 127, 188), le reflet sans le diffus. `159ee80`, monde neuf : sol (36, 64, 97), mate (99, 118, 160), chrome (69, 127, 188), à 1 ou 2 près du cube donné ; allumée après une scène sans lumière du ciel : sol (2, 2, 3) encore au bout de 8 s |
  | Temps réel, air et soleil             | (87, 134, 188) · sol (114, 100, 88), mate (236, 207, 180), chrome (159, 165, 159), comme sans dôme | (88, 134, 188) · sol (117, 112, 120), mate (243, 222, 223), chrome (69, 127, 188), comme le cube donné                                                                                                                                                                                                         |
  | Soleil seul                           | inchangé · sol (124, 121, 123)                                                                     | inchangé · sol (124, 121, 124)                                                                                                                                                                                                                                                                                 |
  | Air seul, sans soleil                 | (50, 103, 155) ; (35, 74, 114)                                                                     | `159ee80` : (50, 102, 155) ; (43, 90, 137), voilé. `0d93ac3` : (64, 128, 192) ; (64, 128, 192), plus rien                                                                                                                                                                                                      |
  | Air et soleil                         | (87, 134, 188) ; (113, 139, 164)                                                                   | `159ee80` : (88, 134, 188) ; (102, 136, 173). `0d93ac3` : (64, 128, 191) ; (64, 128, 192), plus rien                                                                                                                                                                                                           |
  | Brouillard de hauteur seul            | (58, 117, 176) ; (24, 55, 86)                                                                      | `159ee80` : (52, 106, 161) ; (6, 22, 38). `0d93ac3` : (58, 117, 175) ; (24, 55, 86), sans dôme le fond (13, 28, 43) ; (3, 8, 16)                                                                                                                                                                               |
  | Tout, cube donné                      | (95, 128, 171) ; (72, 90, 114) · sol (115, 110, 120)                                               | `0d93ac3` : (94, 126, 172) ; (62, 87, 120) · sol (115, 110, 120), mate (243, 221, 222), chrome (69, 127, 188)                                                                                                                                                                                                  |
  | Tout, temps réel                      | —                                                                                                  | `0d93ac3` : (93, 126, 172) ; (61, 87, 121) · sol (120, 112, 115), mate (248, 224, 217), chrome (125, 131, 152)                                                                                                                                                                                                 |

  **Nuages** : avant, le dôme cachait ce qui était au-delà de lui, et à 100 km une bande basse manquait encore à l'horizon. Avec le matériau de ciel ils sont posés sur l'image jusqu'à l'horizon, vus d'en haut comme au ras du sol, avec ou sans l'air. **Disque du soleil** : caché par le dôme, avant (181, 193, 225) comme maintenant (179, 192, 224), contre (255, 255, 255) sans dôme ; la lueur autour reste.

  **Vidéo** (webm lu par le navigateur) : non réglée, elle passe par `texture.video` ; le dôme suit ses images (vert puis magenta toutes les 0,7 s) et la lumière du ciel en temps réel aussi, sol et chrome changent de couleur avec un léger retard (`a64b905`). Réglée (exposition + 0,5, chemin du canevas), même chose, plus claire. Sur `159ee80`, dans l'éditeur : la vidéo joue sur le dôme dans la vue et en Play ; dans le banc, une fois, ni le dôme ni la lumière n'ont rien montré 7 s après avoir remplacé l'image par le film, une autre fois le reflet suivait le film mais pas le diffus, figé pendant qu'un objet bougé ne se posait pas (`casterSettling`).

  **Image tenue au repos** (lecteur `world.diagnostic.why`, après 14 s de pose, rien ne bouge) :

  | Cas, avec le dôme                      | `a64b905`                                     | `159ee80`                                                                                                                           |
  | -------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
  | Temps réel, sans air                   | 171 images dessinées sur 171 (`screenProbes`) | 0 sur 171, les 100 dernières tenues                                                                                                 |
  | Temps réel, air et soleil              | non mesuré                                    | 0 sur 171, les 100 dernières tenues                                                                                                 |
  | Cube donné                             | 0 sur 360                                     | 0 sur 360                                                                                                                           |
  | Nuages, air et soleil                  | 0 sur 360                                     | non refait                                                                                                                          |
  | Image réglée à nouveau, cube donné     | 110 images puis tenue                         | 25 images (`taaConverging` 24) puis tenue                                                                                           |
  | Image réglée à nouveau, temps réel     | jamais tenue                                  | tenue au bout de 10 s, la lumière suit : sol (36, 64, 97) → (45, 79, 118), chrome (69, 127, 188) → (86, 152, 223)                   |
  | La boule mate bougée 0,5 s, temps réel | non mesuré                                    | une fois jamais tenue en 10 s (`casterSettling`), une autre fois tenue au bout de 20 s ; cube donné et sans lumière du ciel : tenue |

  Les « 171 images » de ces mesures ne sont pas une cadence : `diagnostic.why.read().images` ne détaille que les 512 dernières lignes de toutes les vues, et un monde avec un dôme en écrit trois par image (la vue et deux faces de capture) — 512 ÷ 3 ≈ 171. Recompté par la session moteur avec `why.read().counts` sur `0d93ac3` : 360 images en 6 s au repos, toutes tenues, en temps réel comme avec un cube donné, aucune tâche longue au-delà de 53 ms. Le même plafond explique les rafales courtes comptées à 0 et le « 171 sur 171 » de `a64b905` (en vrai plus). Pour compter : `counts`, lu assez souvent.

  Le dôme passe par l'exposition et la courbe de la scène comme tout pixel : en jeu, une image n'est pas exactement son fichier. `capturedScene` n'a pas été mesuré : écrit dans un monde déjà en marche, il arrêtait le rendu (`SURFACE_CAPTURE_BUSY`, moteur `05e03f4af8`).

- **En attendant** : `LevelSettings.skybox`, `src/runtime/sky/levelSky.ts`. Un dôme de 100 km qui suit la caméra, à côté de `scene.sky`. La lumière du ciel allumée reçoit le cube de l'image (`specifiedCubemap`), ce que le moteur rend sans coût au repos ; la capture en temps réel le vaudrait sur `159ee80` dans un monde neuf (même lumière à 1 ou 2 près, vue tenue), mais pas encore partout (voir plus haut). Choisir Skybox éteint l'air, le soleil, le brouillard et les nuages. Une vue orthographique (les côtés des quatre vues) s'arrête à son plan : pas de dôme.
- **À ajouter au moteur** : en temps réel, une lumière diffuse qui suive le dôme quand la lumière du ciel est allumée après coup, et après un objet bougé (un essai n'a pas tenu en 10 s, `casterSettling`) ; la première image d'un dôme qui tarde plus de 3 s ; et `capturedScene` qui ne s'arrête pas sur `SURFACE_CAPTURE_BUSY`.

## Un ciel en flottants retouché dans l'éditeur d'images

- **Constat** : l'éditeur d'images peint un `.hdr` ou un `.exr` en flottants et publie chaque
  retouche dans le format du fichier (`livePublisher.ts`) ; le ciel la relit en flottants. Sa
  lumière va dans la lumière du ciel en flottants (`specifiedCubemap`, `skyLight.ts`) : un soleil
  peint à 20 000 éclaire la scène comme tel. Le fond, lui, est le dôme de l'éditeur (`skyDome.ts`),
  un `material.meshBasic({ sky: true })` dont la carte est `texture.canvas` : l'image y est
  étalonnée en lumière linéaire puis écrite en octets sRGB sur un canevas, et ce qui passe le blanc
  s'arrête au blanc avant l'exposition et la courbe de tons de la scène.
  `texture.data(pixels, width, height, format)` dit lire des « nombres plutôt que des couleurs »,
  sans dire si un `Float32Array` donne une texture en flottants (la voie `hdr` du moteur,
  `rgba16float` ou `rgba32float`) qu'une carte de `meshBasic({ sky: true })` peut porter et changer
  en place : non mesuré. Chaque retouche réécrit aussi l'image entière (relue, décodée et étalonnée
  sur la page) : mesuré dans l'éditeur, enregistrer un ciel en RGBE (lecture des flottants,
  encodage) prenait 248 ms quand un ciel avait quatre fois les pixels d'aujourd'hui ; à 2048 × 1024,
  le travail est quatre fois moindre (non remesuré), avant la relecture du ciel.
- **En attendant** : le fond du ciel montre la lumière coupée au blanc après son étalonnage ; la
  lumière du ciel et les reflets ont la lumière entière. L'éditeur publie au plus une image par
  quart de seconde de calme (`SETTLE_MS`).
- **À ajouter au moteur** : une texture en flottants tirée de données de la page (`Float32Array` ou
  demi-flottants), documentée, que la carte d'un `meshBasic({ sky: true })` porte et que
  `needsUpdate` réécrit en place, pour un fond de ciel qui passe le blanc sous l'exposition et la
  courbe de tons de la scène ; et l'écriture d'une région seulement (les tuiles d'un trait) plutôt
  que de toute l'image.

## Une texture tournée : le repère de sa carte de normales ne tourne pas

- **Constat** : `Texture.rotation` (et `repeat`, `offset`, `KHR_texture_transform`) transforme la
  coordonnée lue dans le shader, mais le repère de la carte de normales de base se calcule sur les
  UV de la géométrie sans cette transformation (`shadeWgsl.ts` : `cotangentFrame(N,…,c.d1,c.d2)`,
  là où le vernis passe par `physicalUvMatrix`). Tournée d'un quart de tour, une carte de normales
  éclairerait ses reliefs depuis le mauvais côté.
- **En attendant** : le Placement (`src/runtime/uvTiling.ts`) écrit répétition, décalage et rotation
  sur les UV de la géométrie : le repère les suit, et toutes les cartes bougent ensemble. Un réglage
  coûte une géométrie neuve à chaque pas au lieu d'une écriture en place.
- **À ajouter au moteur** : appliquer la matrice de la texture aux dérivées du repère de la carte de
  normales de base, comme `physicalUvMatrix` le fait pour le vernis.

## Des champs déclarés que rien ne lit

- **Constat** : le schéma déclare des champs qu'aucun état du moteur ne lit, donc qu'aucun réglage
  ne peut faire agir :
  - lumière : `shadowDistance`, `shadowCascades`, `shadowCascadeExponent`, `shadowCascadeTransition`,
    `farShadowCascades`, `farShadowDistance` (`sunCascades.ts` : les niveaux proches sont une seule
    carte, leur découpe ne change aucun pixel) et `decay` (déclaré, jamais enregistré : la chute
    d'une lampe est `inverseSquared` et `radialExponent`) ;
  - objet : `castsShadowMaps` (`castingMark.ts:87`, ce que dit déjà « Fait de l'ombre » sur un
    maillage d'une primitive) et `farField` (`object3d.ts:101`, « rien de l'image dessinée ») ;
  - matériau : `depthTest`, `depthWrite` (`surfaceRecord.ts:289`, écrits sur la surface, lus par
    aucune passe) ;
  - ciel : le `shadowDistance` du soleil et le `undersideSkyLoss` des nuages.
- **En attendant** : Détails ne les dessine pas (`src/features/details/engineCategories.ts`,
  `HIDDEN` ; `skyRows.ts`, `never`). Les actions les acceptent encore, sans effet.
- **À ajouter au moteur** : les lire, ou les retirer du schéma.

## Réglages de la fenêtre Paramètres que rien n'atteint

Lu dans le moteur au commit `a64b90580e`. Chaque réglage ci-dessous est masqué de l'écran et de la
recherche (`src/features/settings/gates/tables/hidden.ts`), avec sa preuve en commentaire. Les actions
et `engine.schema` les gardent : un agent peut encore les écrire, sans effet.

### Monde : 12 réglages que la session ne reçoit jamais

- **Constat** : `geometryPoolBytes`, `texturePoolBytes`, `maxTextureUploadMsPerFrame`, `exposureCurve`,
  `localExposureHighlightContrastCurve`, `localExposureShadowContrastCurve`, `importedLights`, `preload`,
  `stageProfile`, `diagnosticDetail`, `replicaCount`, `clearColor`. La session les lit, mais
  `sessionOptions` (`session/world/options.ts`) ne les lui transmet pas, et force
  `importedLights: false`. L'éditeur les écrit par `createWorld` et `world[champ] = valeur`, ce qui crée
  une propriété que rien ne lit, sans refus ni message.
- **En attendant** : masqués. Ce qui agit à la place : `scene.background` pour la couleur de fond, et
  les lumières d'un modèle sont toujours chargées.
- **À ajouter au moteur** : les transmettre dans `sessionOptions`, ou les retirer du schéma.

### Surface cache : 16 réglages coupés par le matériel, pour toujours

- **Constat** : `hardwareRayTracing()` vaut toujours `false` sur WebGPU
  (`lighting/rays/hardwareRayTracing.ts`), et `surfaceCacheRaysOf` force les deux interrupteurs à
  `false`. Sont donc sans effet : `surfaceCacheDirectLightingHardwareRayTracing` et ses `ShadowRayBias`,
  `EndBias`, `AdaptiveShadowTracing`, `ForceTwoSided` ; `surfaceCacheDirectLightingStochastic` et ses
  `Temporal`, `TemporalMaxFramesAccumulated`, `TemporalNeighborhoodClampScale`, `SamplePerTexel`,
  `MinWeight` ; `surfaceCacheRadiosityHardwareRayTracing` et ses `Bias`, `NormalBias` ;
  `surfaceCacheRadiosityProbeOcclusion` et `surfaceCacheRadiosityProbeOcclusionStrength`.
- **En attendant** : masqués. Rien à activer : griser enverrait la personne chercher un interrupteur
  qui n'existe pas.
- **À ajouter au moteur** : un tracé par triangles en calcul pour ce cache, ou retirer ces réglages du
  schéma tant que `hardwareRayTracing()` vaut `false`.

### Réglages déclarés qu'aucun code ne lit

- **Constat** :
  - profondeur personnalisée : `customDepthOrder`, `customDepthEnableFastClear` ;
  - ombres : `shadowFarDistanceOverride`, `shadowCsmSplitPenumbraScale`, `shadowTransitionScale` ;
  - lumières échantillonnées : `sampledLightsHairFastClear`, `sampledLightsLightingChannels` ;
  - mèches : `shadowSmrtSamplesPerRayHair` ;
  - volumes hétérogènes : `heterogeneousVolumesSparseVoxel`,
    `heterogeneousVolumesSparseVoxelPerTileCulling`,
    `heterogeneousVolumesShadowsCameraDownsampleFactor`.
- **En attendant** : masqués.
- **À ajouter au moteur** : les lire, ou les retirer du schéma.

### Réglages lus, dont le résultat n'atteint rien

- **Constat** :
  - ombres : `farShadowCulling`, `shadowOverlapScale`, `shadowFarField`, `shadowMaxFarCascades`,
    `shadowNearLevels` n'alimentent que `sunCascades`, dont le seul champ `edge` n'est jamais relu
    (`contracts/sunCascades.ts`). Les niveaux de qualité les écrivent, sans effet non plus ;
  - lumière indirecte : `directLightingMeshDistanceFieldTrace` est copié dans
    `settings.directLighting`, que rien ne lit ;
  - réflexions : `reflectionRadianceCacheReprojectionRadiusScale` est écrit dans `cache.w`, qu'aucun
    shader ne lit ;
  - streaming : `worldStreamingPriority` n'entre que dans une clé de recalcul
    (`geometry/partition/streamingUpdate.ts`), jamais dans un ordre ;
  - translucidité : `oitMethod` ne change qu'un mot du texte de débogage (`blend/oit/oitDebug.ts`) ;
  - ciel : `cloudReprojectionBoxConstraint` n'est lu que par le chemin `plain`, qu'aucun mode ne prend
    (`modules/sky/clouds/reconstructWgsl.ts`) ; `cloudEmptySpaceSkippingCorners` n'a aucun effet, car
    le seul matériau de nuages répond toujours 1 (`materialWgsl.ts`) ; `skyLightAlwaysClear` : le ciel
    réécrit toute la couleur de la face (`skyLight/captureFaces.ts`). Prouvé pour la couleur, le canal
    alpha n'a pas été suivi ;
  - volumes hétérogènes : `heterogeneousVolumesFrustumGrid`, ses `ShadingRate`, `NearPlaneDistance`,
    `FarPlaneDistance`, `DepthSliceCount`, `MaxBottomLevelMemoryInMegabytes`, et
    `heterogeneousVolumesFarPlaneAutoTransition`, `heterogeneousVolumesOrthoGridShadingRate` : leur seul
    appel lit une constante du moteur, `SHADOW_GRID_BUILD.frustumGrid`, qui vaut `false`
    (`lighting/heterogeneousVolumes/voxelGridSettings.ts`).
- **En attendant** : masqués.
- **À ajouter au moteur** : relier ces valeurs à ce qu'elles promettent, ou les retirer du schéma.

### Une seule valeur sans effet

- **Constat** : l'interrupteur agit, mais une de ses valeurs ne fait pas ce que sa description promet :
  `reflectionMethod` = `off` ne coupe que le repli sur l'écran ; `globalIlluminationMethod` = `off` vaut
  `scene` ; `hardwareRayTracingHitLightingSkylight` = `standalone` vaut `off` ;
  `surfaceCacheDilationMode` = 1 vaut 0.
- **En attendant** : le réglage reste affiché et actif : griser une valeur seule n'a pas de sens ici.
- **À ajouter au moteur** : donner à ces valeurs l'effet annoncé, ou les retirer de leur liste.

### Ombres qui changent avec la caméra, et arcs de cercle sur un modèle

- **Constat** : sur un modèle voxel seul (onglet d'un `.glb`, soleil fixe `[3, 6, 4]`), l'ombre portée
  sur le modèle lui-même change avec la distance de la caméra. Sur le modèle réel, sa limite dessine
  des arcs de cercle. Sur une caisse de test de 1 m, à la même caméra et après 5 s :
  - à 1,7 m et plus, le X d'ombre est là ; à 1,2 m il a presque disparu ; à 0,9 m il n'en reste qu'un
    morceau, toujours le même ;
  - juste après le chargement, il n'y a aucune ombre sur le modèle pendant une soixantaine d'images ;
  - une fois, deux prises à la même caméra (1,7 m) ont différé d'une plaque d'ombre à bord droit.
- **Écarté par mesure** : `shadowScreenRayLength` à 0, `contactShadows` à `false`,
  `shadowGeometryLodBias` à -8, `shadowClipmapFirstLevel` à 1 et à 5, `shadowOcclusionCulling` à
  `false` ne changent rien à ce qu'on voit. Avec `shadowVirtualEnable` à `false`, l'ombre disparaît
  aussi de près : la cause n'est donc pas propre aux cartes virtuelles.
- **Cause** : pas encore trouvée. L'arc fait penser à une limite centrée sur l'œil, mais le réglage des
  niveaux ne le déplace pas sur la caisse de test, où l'arc lui-même ne s'est pas reproduit.
- **En attendant** : rien côté éditeur ; aucun réglage essayé ne l'améliore.
- **À ajouter au moteur** : une ombre sur un objet immobile, sous un soleil immobile, qui ne dépend pas
  de la caméra au-delà de sa précision.

### La boîte d'un modèle compilé est fausse — corrigé

- Corrigé au moteur `0bb440fb97` (épingle passée le 7 novembre 2026) : la boîte est celle de ce que
  le modèle contient. Un modèle compilé avant garde l'ancienne boîte tant qu'il n'est pas recompilé.

### `pose.fromBounds` ne tient pas compte de l'angle de vue

- **Constat** : `frameBounds` (`camera/framing.ts`) place l'œil à 1,9 rayon du centre quelle que
  soit l'optique ; `fov` est seulement recopié dans la pose. À l'angle par défaut de 50°, la
  demi-hauteur vue à cette distance vaut 0,89 rayon : la sphère de la boîte est coupée. Un cube de
  2 m dans l'onglet d'un modèle dépasse en bas.
- **En attendant** : rien côté éditeur ; les quatre cadrages (onglet du modèle, touche F de la vue,
  vignettes, feuillage) passent par `pose.fromBounds`.
- **À ajouter au moteur** : reculer l'œil selon `fov` et `aspect` (rayon ÷ sinus du plus petit
  demi-angle).

### Un matériau ne passe pas en mélange dans une vue ouverte

- **Constat** : `world.setMaterial(id, { alphaMode: 'blend' })` sur un matériau opaque est refusé
  (`MATERIAL_CLASS_CHANGE`) par `webgpu-page-raster` : « its blended clusters are laid out in their
  forward pass when the session opens » (`frame/io/refreshMaterials.ts`). Même refus pour sortir du
  mélange. Opaque ↔ masqué passe.
- **En attendant** : l'onglet d'un modèle garde le choix, l'écrit au ⌘S et recompile ; une note
  sous le matériau dit que le changement s'affichera après l'enregistrement. L'opacité n'a pas
  d'effet visible avant.
- **À ajouter au moteur** : faire entrer ou sortir les grappes d'un matériau de la passe de mélange
  dans une session ouverte.

## `world.awaitPages()` ne se termine pas pendant qu'un modèle animé joue

**Constat.** Sur `Models/Hero` (47 os), `world.awaitPages()` répond en 320 ms au repos ; lancé pendant un mouvement, il n'a pas répondu au bout de 12 s.

**En attendant.** L'éditeur ne s'en sert plus pour les matériaux : il interroge `world.materials()` jusqu'à ce que la liste contienne ceux que le modèle porte (`characterPreview.ts`).

**À ajouter au moteur.** Que l'attente se termine pendant une animation.

## Modifier et sculpter un modèle dans l'éditeur

- **Constat** (réponse de `trillion3d-ce`, 7 novembre 2026, moteur `43cc465c40`, soit l'épingle
  `af6ac1f05e` plus le correctif de la trace des maillages ; mesuré sur Dawn à 800×600, pas dans
  Chrome ; « lu » veut dire lu dans le code, pas exécuté) :
  - Une géométrie dynamique réécrite reste dessinée : 0 pixel à plus de 8 niveaux d'écart avec une
    ouverture neuve. Les chunks du terrain n'ont pas été remesurés : à refaire avant de retirer
    l'envoi toutes les trois images (« Réécriture d'un terrain pendant un trait de pinceau »).
  - Les 4 Mio par image ne plafonnent pas un maillage (lu) : le premier envoi d'une image part
    entier, les autres attendent, rien n'est perdu. L'envoi va du premier au dernier sommet changé,
    trouvés par comparaison : un pinceau à indices dispersés envoie tout l'intervalle.
  - `world.render()` sur 499 849 sommets, temps CPU médian : 11,6 ms pour 5 000 sommets réécrits,
    18,4 ms pour tous, sans le GPU ni le JS de l'éditeur.
  - Normales (lu) : un attribut `normal` fourni est pris tel quel ; sans lui, le moteur recalcule
    tout le maillage à chaque réécriture.
  - Un maillage à squelette déclaré dynamique n'est PAS plié par ses os (mesuré, même scène, pliure
    de 0,7 contre 0 : 2 424 pixels bougent en statique, 0 en dynamique ; lu : les découpes dynamiques
    ne portent pas de déformation). Corrige une première réponse du moteur, le même jour.
  - Seules l'ombre et `world.raycast` suivent une réécriture (lu) : le cache de surface reste
    périmé, et les champs de distance et les traces de triangles laissent le maillage de côté. La
    lumière renvoyée et les reflets d'un maillage sculpté ne suivent donc pas le trait.
  - Les tangentes ne passent pas par le chemin dynamique (lu) : le repère est recalculé par triangle
    depuis les UV, les cartes de normales suivent, les tangentes d'origine sont perdues.
  - `world.raycast` suit la réécriture, mais `face` vaut grappe × 256 + rang, pas un triangle de la
    source, et la réponse arrive environ une image plus tard. Rien ne relie un triangle dessiné à
    celui de la source, et le moteur n'a pas de parcours de rayon sur le CPU à réutiliser (lu).
  - Repères : `world.guides.lines`, `.points`, `.add(objet, { faces: true })` (lu). Couleur par
    morceau et non par sommet, pas de mélange, faces sans écriture de profondeur qui cachent les
    arêtes, pas de décalage de profondeur, et tout changement renvoie la couche entière : une
    sélection franche marche aujourd'hui, le dégradé d'un pinceau non.
  - Reconstruire après un changement de topologie coûte des secondes sur un gros maillage : 7,2 s
    jusqu'à tenue avec un index réduit à 1/6 de 1 M de triangles, environ 0,76 s pour une sphère
    64×48. Fuite et pages anciennes à l'écran pendant la découpe : non mesurées.
  - Soupçons à vérifier (lu, non observé) : l'ancien maillage disparaîtrait pendant la jonction après
    une découpe, ce qui expliquerait les chunks de terrain qui s'effacent ; les `Blob` de pages et
    le bloc flottant resteraient jusqu'à la fermeture, donc une fuite possible à chaque découpe.
- **En attendant** : rien n'est commencé. Le plan de l'éditeur : travailler sur la SOURCE du modèle,
  une copie en mémoire dessinée en géométrie dynamique, avec sa propre structure pour trouver le
  sommet et le triangle sous le pinceau, ses normales écrites par lui ; enregistrer dans la source,
  puis recompiler. La sculpture ne change pas la topologie et peut commencer sans rien attendre,
  avec deux limites : un modèle à squelette se sculpte sans ses os, en pose de référence (les poids
  et le squelette restent dans la source), et le dégradé du pinceau ne se dessine pas encore.
- **À ajouter au moteur** :
  1. **Plus de repères** : `GUIDE_VERTEX_CEILING` vaut 65 536 pour tous les repères réunis, donc les
     points ou les arêtes d'un maillage dense sont refusés (`GUIDE_CEILING`). C'est une limite
     déclarée, pas celle d'un tampon (lu) : environ 80 octets CPU et 32 octets GPU par segment ou point.
  2. **Repère mis à jour en place** : une poignée n'a que `setVisible`, `setTransform` et `remove` ;
     changer ses positions oblige à le retirer et le redessiner.
  3. **Changement de topologie sans tout redécouper**, pour extruder ou couper sans attendre, avec
     l'ancien maillage tenu à l'écran jusqu'à l'arrivée du nouveau, et ses ressources libérées.
  4. **Squelette dynamique** : une pose de référence réécrite que les os plient encore.
  5. **Recapture et mise à jour après une sculpture** : cache de surface, champs de distance et traces
     de triangles qui suivent le maillage réécrit.
  6. **Repères pour le pinceau** : couleur par sommet et mise à jour en place, pour le dégradé.
- **Côté moteur, en cours** : le travail commence par l'ombre coupée d'un maillage dynamique dès sa
  première image, qui reste ainsi jusqu'à sa première réécriture.

## Ce que la liste des nœuds d'un modèle ne dit pas

- **Constat** : `listSourceNodes` (`CompiledNode`) donne de chaque nœud son rang, son nom, son
  parent et s'il porte un maillage, rien d'autre. Une règle d'objet (`objectSettings.objects`,
  `hlod.assign`) peut aussi désigner un nœud par le nom de son maillage, celui d'un de ses
  matériaux ou une valeur de ses `extras` (`name_match.rs`), et un nœud règle lui-même ses
  réglages dans ses `extras` (troisième source, après les règles et le réglage commun du modèle,
  `objects.rs`). L'éditeur ne peut donc pas dire d'un nœud ce que ces règles-là lui font.
- **En attendant** : l'éditeur lit les règles comme le compilateur pour ce qu'il connaît (rang,
  nom exact ou expression régulière, ordre des règles, réglage commun du modèle :
  `objectRulesOf`). Une règle par maillage, matériau ou `extras` qui touche au chargement rend les
  comptes de la fenêtre de compilation inconnus, et le volet d'un objet le dit par une note. Les
  `extras` propres d'un nœud ne sont pas lus.
- **À ajouter au moteur** : dans `CompiledNode`, le nom du maillage, les noms des matériaux de ses
  primitives et ses `extras`, ou mieux, les réglages résolus de chaque nœud (`ObjectSetting`) tels
  que le compilateur les lira, pour que l'éditeur n'ait plus à refaire sa résolution.

## Ombre d'un modèle animé vu de loin

- **Constat** (moteur `7e28b0a2cf`, mesuré le 2026-11-08 sur le robot Hero, 425 336 triangles,
  47 os) : de près, l'ombre d'un modèle à squelette est entière ; quand on s'éloigne, elle se
  casse en morceaux, et quand il bouge, des morceaux gardent une pose ancienne (le robot marche,
  son ombre reste bras écartés). Chaque vue d'ombre choisit ses propres grappes, plus simples que
  celles de l'image quand la carte d'ombre devient grossière autour du modèle. Le passage d'ombre
  les décode (`renderEncode.ts`, `scene.decode`) mais ne les déforme jamais : seule la passe de
  la caméra déforme les grappes qu'elle dessine (`encodeDeformedClusters`, `binning.ts`). Une
  grappe que la caméra n'a jamais dessinée ne projette rien ; une grappe dessinée plus tôt
  projette la pose de ce moment-là. Le correctif `033ec470f4` (nœuds de la descente des vues
  d'ombre, pris avec l'épingle `7e28b0a2cf`) a fait disparaître les taches d'ombre sur la tête,
  pas ce défaut-là. Un objet sans squelette n'est pas touché.
- **En attendant** : rien dans l'éditeur ne le règle sans défaut. Un modèle compilé sans
  simplification (`simplification: 'none'`) n'a qu'un niveau de grappes : son ombre est entière et
  suit l'animation, mais il perd tout niveau de détail. Un `shadowGeometryLodBias` négatif ne fait
  que cacher le défaut : l'ombre reste figée dans une pose ancienne.
- **À ajouter au moteur** : déformer, dans le passage d'ombre, les grappes à squelette ou à
  morphes que les vues d'ombre retiennent et que la caméra n'a pas déformées dans cette image (la
  liste `DEFORM` que le décodage des ombres remplit déjà), ou faire prendre aux vues d'ombre les
  grappes de l'image pour un objet qui se déforme.

## Deux géométries sur les mêmes nombres

- **Constat** (moteur `57294dc642`, vu le 2026-11-09 sur un modèle ouvert comme une scène) : deux
  `Geometry` faites de `BufferAttribute` posés sur le même `Float32Array` partagent leurs pages
  tenues. En lâcher une (un maillage redessiné, une pièce séparée) lâche aussi les pages de
  l'autre. La session du monde échoue alors (`PAGE_STREAM_FAILED … HELD_PAGE_RELEASED`), et la
  vue ne dessine plus rien jusqu'à ce que son onglet soit caché puis remontré.
- **En attendant** : `engineGeometry` (`src/runtime/geometryBlocks.ts`) donne à chaque géométrie sa
  propre copie des nombres du bloc. N nœuds qui dessinent un même maillage en tiennent donc N
  copies, et chaque reconstruction en fait une de plus.
- **À ajouter au moteur** : tenir les pages par géométrie, pas par tableau, ou compter les
  géométries qui tiennent un même tableau. L'éditeur pourrait alors partager une géométrie par
  bloc entre les nœuds qui le dessinent.
- **Constat** (épingle `d9ad1546c9`, vu le 2026-11-09) : même avec une copie par géométrie, une
  géométrie lâchée pendant que la session du monde s'ouvre la fait échouer pour de bon
  (`PAGE_STREAM_FAILED: held:222 … HELD_PAGE_RELEASED`). Les maillages ajoutés ensuite sont dans
  la scène mais jamais dessinés. Vu sur `block-1.glb` restauré au chargement de la page : ni cadres
  ni vitres. Le rouvrir ensuite marche.
- **En attendant** : fermer l'onglet du modèle et le rouvrir.
- **À ajouter au moteur** : en cours dans la session moteur, sans règle d'ordre pour la page :
  oublier les pages d'une géométrie lâchée, laisser de côté une géométrie dont le flux échoue,
  et ouvrir une session pour les maillages ajoutés après un échec.
