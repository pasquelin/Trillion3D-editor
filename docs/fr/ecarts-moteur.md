# Écarts moteur

Ce qui manque encore à Trillion3D pour l'éditeur : une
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

## HLOD d'une scène : un acteur changé après la construction

- **Constat** : un acteur changé après la construction ne peut être ni caché ni remplacé dans les
  substituts du HLOD, et un clic sur un substitut ne nomme pas l'acteur du monde qu'il remplace.
- **En attendant** : `src/features/level/builtWorld.ts` (`staleActors`) : un acteur changé depuis
  la construction est dessiné par lui-même jusqu'à la suivante, et une note dit de reconstruire.
- **À ajouter au moteur** : cacher ou remplacer un acteur dans les substituts du HLOD sans
  recompiler ; un clic sur un substitut qui nomme l'acteur du monde.
- **Constat (maillages posés)** : un maillage posé à la main entre dans le monde comme un glTF
  (`src/features/compile/meshWorld.ts`). Ses champs moteur de matériau et d'objet
  (`engine.material`, `engine.object`) et son `castShadow` n'ont pas de place dans un glTF : le
  HLOD ne les voit pas, et la clef du glTF n'en tient pas compte.
- **À ajouter au moteur (maillages)** : un réglage du job qui nomme ces champs par acteur.
- **Constat (maillage couvert)** : un maillage que le monde construit dessine est caché par
  `onlyOwnerSee`, mais le moteur ne contourne pas une racine qu'aucune vue ne dessine (pas de
  contour, ni au survol ni au rectangle), et un objet du monde construit ne peut pas être caché :
  un nœud placé par une cellule d'une partition n'est pas atteignable.
- **En attendant** : `src/engine/viewport.ts` (`hiddenByWorld`) redessine le maillage tant qu'il
  est sélectionné, en double avec le monde.
- **À ajouter au moteur (contour)** : un contour pour une racine que la vue ne dessine pas, et
  cacher un objet d'un monde construit (par nœud, nom ou identifiant).
- **Statut** : en partie fait.

## Machine à états d'animation et fondus

- **Constat** : les évènements d'un clip ne sont ni lus ni écrits dans le glTF. Le graphe du
  moteur (`animation.graph`) ne sait pas encore ce que le jeu demande à un état : être tenu par un
  script contre ses transitions ; verrouiller une transition « depuis n'importe quel état » sur
  l'état où elle a mené ; dire la fin d'un état sans boucle ; rentrer dans un état qui compte
  encore ; un temps propre à un modèle (pause, vitesse 0, fondus compris) ; la position d'un état.
- **En attendant** : `src/runtime/animation/motionGlb.ts` range les évènements dans les `extras`
  de l'animation ; le jeu joue ses graphes par la machine de l'éditeur
  (`src/runtime/animation/modelAnimator.ts`), qui ignore `rootMotion` d'un état et `part` d'une
  couche. Passer au graphe du moteur sans ces fonctions demanderait un jumeau de chaque état et
  des paramètres cachés : l'auteur a choisi (13 novembre 2026) de les demander d'abord.
- **À ajouter au moteur** : `clip.events` lus et écrits dans le glTF ; `AnimationGraph.hold(état)`
  (tenu jusqu'à ce qu'on le lâche) ; `lockedBy` (une transition qui attend qu'une autre, prise
  depuis n'importe quel état, ne tienne plus) ; `onFinished(état)` ; `restart(état, secondes)` ;
  `AnimationGraph.timeScale` ou `Mixer.timeScale` (fondus compris) et `speedFrom` borné ;
  `StateRun.phase` lisible ; `Mixer.forget(action)` public.
- **Statut** : en partie fait (`animation.graph`, fondus, évènements de clip) ; demandé au moteur.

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
  cette caméra ne s'accroche pas à un os du modèle. Le corps du joueur est dessiné entier pour sa
  propre vue : une caméra posée aux yeux voit l'intérieur de la tête. Le moteur sépare un objet
  `firstPerson` (vu de près par sa vue) et `firstPersonWorldSpaceRepresentation` (caché à sa vue,
  son ombre dans la carte première personne des soleils), « jamais les deux » ; il ne sait pas
  cacher des os dans une seule vue.
- **En attendant** : `src/runtime/character.ts` fait avancer les contrôles lui-même et pose la
  caméra tournée du seul lacet (`seatedEye`), accrochée à l'os de la tête (`headMount.ts`) ; le
  corps reste dessiné entier.
- **À ajouter au moteur** : un décalage de la caméra dans le repère du corps (lacet seul), et une
  caméra accrochée à un os du modèle. Pour la première personne réaliste choisie par l'auteur (13
  novembre 2026), un seul modèle et une seule animation : la vue qui possède le corps
  (`camera.owner`) le dessine en `firstPerson` avec des os cachés (tête et cou : leurs sommets
  repliés à l'os, enfants compris), toute autre vue, capture et carte d'ombre le dessine entier,
  son ombre dans la carte première personne (`shadowFirstPersonClipmap`, auto-ombrage compris) ;
  par exemple `model.ownerHiddenBones = [noms]`, sans coût hors de cette vue. L'éditeur posera
  alors en première personne : la vue propriétaire de l'avatar, la caméra sur l'os de la tête, ces os
  par défaut (trouvés par `rolesOf`) et une ligne de l'avatar pour les choisir.
- **Statut** : en partie fait ; première personne réaliste demandée au moteur.

## Des angles sans unité publiée

- **Constat** : le moteur publie l'unité de chaque nombre, sauf de la rotation de
  `sky.clouds.placement`, quatrième nombre d'une liste. La sensibilité du regard (`lookSpeed`, en
  radians par pixel) n'en a pas par choix : le moteur ne publie aucune unité par pixel.
- **En attendant** : cette rotation s'affiche en radians, son libellé le dit (« rad »), à côté des
  angles en degrés (`shownField`, `src/features/settings/schemaControl.ts`).
- **À ajouter au moteur** : l'unité de chaque nombre d'une liste.
- **Statut** : en cours.

## Le brouillard : la part de la lumière du ciel sans maximum publié

- **Constat** : la part de la lumière du ciel dans le brouillard (`skyLightScattering.strength`, de
  0 à 1) n'a pas de maximum publié : le schéma ne donne que son minimum.
- **En attendant** : le panneau la laisse monter sans borne haute.
- **À ajouter au moteur** : le maximum de `strength` dans le schéma publié.
- **Statut** : à demander.

## La sphère de brouillard : ni valeurs ni bornes publiées

- **Constat** : les champs de `object.fogSphere` n'ont ni valeur par défaut ni borne dans le schéma
  du moteur. Ses constantes (`FOG_SPHERE_DEFAULTS`) ne sont pas exportées non plus.
- **En attendant** : `src/model/fogSphere.ts` les recopie. `fogSpheres.engine.test.ts` les compare à
  ce que le moteur résout, et échoue si l'une change.
- **À ajouter au moteur** : une famille `fogSphere` dans `objects` du schéma publié.
- **Statut** : à demander.

## La réflexion plane : image de référence refusée, une seule vue

- **Constat** (lu dans le code du moteur à `1296821edb`, non mesuré) :
  1. une image de référence refuse une vue où un miroir se voit (`referenceStand.ts`) ;
  2. seule la vue principale lit les miroirs : les trois autres vues, et l'onglet d'une séquence,
     ne les montrent pas ;
  3. le miroir laisse de côté des objets de la scène (`hidden`), jamais un objet d'un monde construit ;
  4. le miroir ne lit ni `visibleInReflections` ni `editorHelper` : il montre les repères de l'éditeur
     (cadres, cages, corps des lumières), que les captures laissent de côté ;
  5. sous des lumières en unités physiques, un métal vu dans le miroir d'une pièce fermée reflète le
     ciel, comme en plein air.
- **En attendant** : `createMirrorMarks` (`src/runtime/planarReflections.ts`) ajoute les repères à la
  liste `hidden` de chaque miroir avant chaque image. Le reste n'a pas de contournement.
- **Contournement à retirer** : `src/model/planarReflection.ts` lit encore les valeurs et les bornes dans
  la copie du moteur. Le schéma les publie depuis `1296821edb` (`objectDefaults`).
- **À ajouter au moteur** : les miroirs dans une image de référence et dans toutes les vues ; les
  objets d'un monde construit dans `hidden` ; `editorHelper` lu par le miroir comme par les captures ;
  la même réponse pour une pièce fermée dans les deux sortes d'unités.
- **Statut** : demandé, pasquelin/Trillion3D#1739 (l'image de référence, les vues, le monde construit) et
  pasquelin/Trillion3D#1746 (la pièce fermée) ; `editorHelper` à demander.

## La capture de réflexion : aucun ordre pour une seule capture

- **Constat** (lu dans le code du moteur à `1296821edb`, non mesuré) : `world.recaptureCubeCaptures()`
  refait toutes les captures de la scène. Il ne prend pas la liste de celles à refaire, que le bouton
  « Capturer » et l'action `viewport.captureReflections` acceptent.
- **En attendant** : le bouton « Capturer » déplace le point de capture d'un millionième de mètre
  (`recapture`, `src/runtime/cubeCaptures.ts`). Le moteur refait alors cette capture seule, et montre
  l'ancienne image jusqu'à la fin.
- **Contournement à retirer** : `src/model/cubeCapture.ts` lit encore les valeurs et les bornes dans la
  copie du moteur. Le schéma les publie depuis `1296821edb` (`objectDefaults`).
- **À ajouter au moteur** : `world.recaptureCubeCaptures(ids?)`.
- **Statut** : à demander.

## L'eau : effacée devant le ciel, et aucune image sous la surface

- **Constat** (vu dans l'éditeur, puis lu dans le code du moteur à `5d844346c6`) :
  - Une eau sans objet derrière elle disparaît. Le ciel est posé après l'eau quand la caméra est hors
    de l'eau (`stage: 'after'`, `sdk-browser/src/modules/water/waterView.ts`), et la recouvre. La
    couche opaque disparaît aussi. Étapes : une scène « Empty », une Water, la caméra à (0, 4, 16)
    vers (0, 1, 0) ; un sol sous l'eau la fait réapparaître.
  - `mesh.waterBody.underwaterPostProcess` annonce une matière posée sur l'image quand la caméra est
    sous la surface. Aucune passe ne la dessine : le champ change seulement l'ordre du ciel, du
    brouillard et des nuages. Le sol et les objets vus sous l'eau ne prennent ni teinte ni flou.
- **En attendant** : poser un sol plus large que l'eau. Le texte du champ dit que le reste de l'image
  n'est pas teinté.
- **À ajouter au moteur** : l'eau gardée devant le ciel ; l'image teintée et troublée sous la surface.
- **Statut** : demandé, pasquelin/Trillion3D#1819 (le ciel) et pasquelin/Trillion3D#1820 (sous la surface).

## L'eau : une seule par monde

- **Constat** (lu dans le code du moteur à `1296821edb`, non mesuré) :
  - `world.physics.water` est un seul plan sans bord, à une seule hauteur
    (`sdk-browser/src/physics/worldPhysics.ts:175-186`). Un volume sans eau ne le coupe pas : un objet
    flotte aussi dans la coque d'un bateau.
  - `WaterSurface` est publiée comme type seul (`sdk-browser/src/index.ts:59`,
    `sdk/browser/fluids.ts:42`). Une page ne peut pas en créer une pour une eau à une autre hauteur.
  - Les vagues dessinées et la poussée viennent du même objet : on ne peut pas avoir l'une sans l'autre.
  - Changer la hauteur de l'eau relance ses vagues à 0 seconde et réveille tous les corps. L'éditeur
    compte lui-même le temps des vagues, donne leurs phases et ignore un écart de moins d'un millimètre.
  - Les vagues déplacent les points du maillage. Une grande mer demande donc trop de points :
    le découpage s'arrête à 256 mailles par côté.
  - Le schéma ne publie ni les champs, ni les valeurs, ni les bornes de `physics.water`,
    `mesh.waterBody` et `object.waterExclusion`.
  - L'eau d'un modèle chargé ne prend ni petites rides ni motifs de lumière.
  - L'eau ne reflète aucun objet, même avec `thinWaterReflection` activé.
- **En attendant** : l'eau de plus haute priorité porte la physique (`floatingWater`,
  `src/model/water.ts`). Une eau à une autre hauteur reste sans vagues, avec ses petites
  rides. `src/model/water.ts` tient les valeurs du moteur et `src/model/waterRanges.ts` les bornes.
  Une vague de moins de quatre mailles est retirée du dessin et
  de la flottaison (`heldWaves`) ; les petites rides gardent le détail.
- **À ajouter au moteur** : plusieurs eaux physiques, avec des bords et une hauteur chacune ; le volume
  sans eau lu par la physique ; `WaterSurface` publiée comme classe ; une surface de mer
  dont les mailles suivent la caméra, pour une grande étendue ; ces champs dans le schéma publié ; les
  rides, les motifs et les reflets qui manquent.
- **Statut** : demandé, pasquelin/Trillion3D#1748 (plusieurs eaux), pasquelin/Trillion3D#1759 (l'eau
  d'un modèle) et pasquelin/Trillion3D#1743 (les reflets) ; le schéma et la surface de mer sont à demander.

## L'export glTF d'une scène : ce que le moteur ne peut pas écrire

- **Constat** : `scene.exportGlb` écrit un modèle compilé comme un nœud vide. Ses triangles sont dans
  la mémoire de la carte graphique, sans copie lisible.
- **Constat** : le moteur ne signale pas dans `skipped` une sphère de brouillard, le ciel ou le fond.
- **En attendant** : `sceneGltf.ts` écrit la scène construite à part et ajoute ses propres pertes à
  celles du moteur (`ownLosses`).
- **À ajouter au moteur** : la lecture des triangles d'un modèle compilé pour l'export, et une raison
  dans `skipped` pour chaque objet que glTF ne connaît pas.
- **Statut** : à demander.

## L'image de référence : ni progression, ni arrêt

- **Constat** : le moteur ne dit pas combien d'échantillons sont dessinés. `world.reference` donne
  leur nombre total, et la prise n'appelle aucun crochet d'image.
- **Constat** : `engine.capture.surface` ne prend pas de signal d'arrêt. Seul `world.dispose()` met fin
  à la prise.
- **Constat** : le mode se choisit à la création du monde. Une vue ouverte ne peut pas le prendre.
- **En attendant** : `referenceShot.ts` ouvre un second monde pour la prise. La barre avance par étapes :
  monde ouvert, niveau chargé, image prise. L'arrêt ferme ce monde.
- **À ajouter au moteur** : un rappel par échantillon et un `signal` sur la capture de référence.
- **Statut** : à demander.

## Le terrain du moteur : ce que l'éditeur ne peut pas encore faire

- **Constat** (lu dans le code du moteur à `2d50a600bb`, par sa session, non mesuré) :
  - le niveau de détail et `loadingRange` comptent en unités du terrain, sans l'échelle de son
    nœud : un terrain aux échantillons non carrés s'étire sur un axe ;
  - un composant qui contient le contour d'un trou garde son niveau le plus fin, de très loin ;
  - `surfaceAt` rend encore le dernier quad un quad au-delà du bord lointain, au lieu de rien
    (gardé côté éditeur) ;
  - un rayon touche le maillage interne d'un composant, jamais le terrain ni son quad ;
  - le terrain est de la géométrie dynamique : ni champ de distance ni triangles tracés, donc pas
    d'éclairage indirect (non vu à l'écran) ;
  - il veut exactement `composants · grain + 1` échantillons de côté, un seul grain pour x et z
    (`terrain.ts`, `grid.ts`) : un terrain d'une autre taille se complète en trous ;
  - rien ne dit quand tous ses composants sont construits, collision comprise : ils le sont au fil
    des images (`builds.ts`) ;
  - `blendLayers` n'existe que sur un terrain déjà fait (`terrain.blendLayers`) : le graphe du sol
    ne se construit qu'une fois un terrain là ;
  - les couches d'un terrain (nombre, mélange, matière physique, poids minimal) se fixent à la
    création, sans réglage après coup : un changement refait le terrain ;
  - le mélange par poids ne normalise pas : l'éditeur écrit lui-même des poids de somme 1 ;
  - le mélange « hauteur » n'a pas de hauteur par couche dans les données du document : il n'agit
    que comme renormalisation ;
  - `surfaceAt` ne dit pas le poids de la couche, seulement laquelle domine.
- **En attendant** : `src/runtime/terrainGrid.ts` prend pour `quad` le plus court des deux pas et
  étire l'autre ; il choisit un grain qui divise les côtés du terrain, et ne complète en trous
  qu'en dernier recours ; le pinceau garde le rayon de l'éditeur sur ses propres hauteurs
  (`reliefRay.ts`) ; le sol est les couches du moteur (`engineGround`, `groundWeightReader`) : les
  poids sont écrits par région (un coup de pinceau n'écrit que ses lignes, `changedWeightsRect`), le
  graphe est celui de `terrain.blendLayers` ; l'éditeur ne dessine qu'avec le mélange et les noms
  des couches, et ne refait le terrain que pour eux (une matière physique ou un poids minimal ne
  dessine rien) ; le jeu les passe aussi, et un changement le refait ; `game.surfaceAt` et l'action
  `terrain.surfaceAt` répondent du document seul (le terrain le plus haut au point, la couche
  dominante selon la règle du moteur, `dominantLayer`) : le document ne porte aucun trou, seuls
  ceux du remplissage (`paddingHoles`) passent par `writeHoles` ; le jeu attend que chaque composant
  ait un niveau (`levelOf`, `onStreaming`), 20 s au plus.
- **À ajouter au moteur** : le niveau de détail et la distance à l'échelle du nœud ; `surfaceAt`
  borné au terrain ; un impact qui nomme le terrain et son quad ; l'éclairage indirect du terrain ;
  un nombre d'échantillons quelconque, le bord laissé hors du terrain par le moteur ; une promesse
  « construit » (tous les composants chargés, collision comprise) ; des couches réglables après la
  création et un `blendLayers` sans terrain ; le poids de la couche dans la réponse de `surfaceAt` ;
  une hauteur par couche pour le mélange « hauteur ».
  En file sur la branche `1286-editor-gaps`.
- **Statut** : en cours.

## Une écriture du ciel relit tout son cube

- **Constat** : chaque `scene.sky = …` passe par `partsKey` (`modules/manager.ts`), qui sérialise
  les parties triées clé par clé. Un `skyLight.cubemap` donné en données (`{ size, texels }`) y est
  parcouru nombre par nombre : à 256 de côté, 1,18 million de clés à chaque écriture, même quand le
  cube n'a pas changé. Rien ne règle à l'exécution la rotation ou l'intensité du fond
  (`backdrop`) sans réécrire tout le module.
- **En attendant** : `createSkyWrites` (`src/runtime/sky/skyBackdrop.ts`) n'écrit le ciel que s'il
  a bougé, et une seule fois pour un changement fait d'un coup (une image accrochée, un niveau
  appliqué). Un glissé de rotation ou d'intensité réécrit encore le ciel à chaque pas.
- **À ajouter au moteur** : une clé qui ne parcourt jamais une donnée volumineuse (tableau typé,
  image) ; une écriture de `backdrop.rotation` ou `intensity` seule qui ne regarde pas le cube. En
  cours sur la branche `1286-editor-gaps`.
- **Statut** : en cours.

## Les réglages d'un ragdoll vivant

- **Constat** : `RAGDOLL_SCHEMA` ne dit pas lesquelles de ses familles sont des réglages d'un
  ragdoll vivant, écrits par correctif (`reflexes`, `damping`, `tuning` :
  `ragdoll.tuning = { fall: { land: 0.6 } }`), lesquelles se règlent partie par partie
  (`partControl` : `ragdoll.parts[i].strength`) ou d'un bloc sur le ragdoll (`getUpClips`), et
  lesquelles sont les options d'un appel (`shot`, `grab`, `weapon`, `recover`, `staging`), des
  commandes (`acts`, `behaviours`), des événements (`on`), des mesures lues (`measures`), le
  compilateur (`fit`), l'aide de la vue (`guides`) ou le monde (`budget`).
- **En attendant** : `model.setRagdoll`, Détails › Ragdoll et le jeu (`FAMILIES`, `PARTS`,
  `GET_UP_CLIPS`, `src/runtime/ragdolls.ts`) nomment `reflexes`, `damping`, `tuning`, `parts` et
  `getUpClips`.
- **À ajouter au moteur** : dans `packages/sdk-core/src/llm/ragdollSchema.ts`, une marque de ce
  que chaque famille est : un correctif d'un ragdoll vivant, un réglage d'une partie, une
  propriété du ragdoll, les options d'un appel.
- **Statut** : ouvert.

## Un ragdoll vivant ne remet au défaut qu'une famille entière

- **Constat** : un ragdoll vivant ne rend ses défauts que famille par famille (`resetTuning`,
  `resetReflexes`, `resetDamping`, `packages/sdk-browser/src/physics/ragdoll/ragdoll.ts`), ce qu'un
  script y a posé compris ; un correctif ne remet aucune valeur seule à son défaut (un `null` est
  refusé). Ses commandes (`mode`, `strength`, `hold`) n'ont pas de retour au défaut, et `mode` n'a
  pas le sien dans `RAGDOLL_CONTROLS` (`packages/sdk-core/src/physics/ragdoll/ragdollSpec.ts`).
  Une partie (`RagdollPartControl`) prend `null` pour sa pose et sa collision, pas pour sa force
  (`strength`) ni sa part dessinée (`blend`).
- **En attendant** : une valeur ou une commande remise au défaut dans Détails pendant le jeu
  reprend, seule, celle que son ragdoll tenait avant que l'acteur la pose, lue sur le ragdoll vivant
  juste avant sa première écriture (`Held.start`, `setFamily`, `src/runtime/ragdolls.ts`) : le
  défaut du moteur, ou celui de l'asset pour `tuning`. Le reste de sa famille, ce qu'un script y a
  posé compris, ne bouge pas ; la valeur elle-même reprend celle d'avant l'acteur, même si un
  script l'a changée depuis. Reposée ensuite, elle est relue. Il en va de même d'une valeur d'une
  partie (`setParts`) et des clips de relevé (`setGetUpClips`).
- **À ajouter au moteur** : `null` dans le correctif d'une famille, qui remet cette valeur seule à
  son défaut, celui de l'asset pour `tuning` (`ragdoll.tuning = { fall: { land: null } }`) ; le
  défaut de chaque commande, `mode` compris, dans `RAGDOLL_CONTROLS` ; `part.strength = null` et
  `part.blend = null`, qui remettent la partie à son défaut.
- **Statut** : ouvert.

## Un correctif d'un ragdoll vivant est refusé en entier

- **Constat** : `ragdoll.tuning`, `ragdoll.reflexes` et `ragdoll.damping` vérifient chaque valeur
  d'un correctif avant d'en poser une, et le refusent en entier au premier problème (une
  `RangeError` : `checkRagdollTuning` dans `packages/sdk-browser/src/physics/ragdoll/ragdollTune.ts`,
  `assign` dans `ragdollReflexes.ts`). La liste des problèmes d'un correctif n'est pas publiée :
  `checkRagdollTuning` (`packages/sdk-core/src/physics/ragdoll/ragdollCheck.ts`) n'est pas exporté,
  `checkRagdollAsset` l'est. Une valeur qu'un acteur garde et qu'un autre pin du moteur ne prend
  plus (un groupe, un nom retiré, une borne resserrée) empêcherait toutes les autres de sa famille.
- **En attendant** : le jeu écrit chaque valeur dans son propre correctif et dit chaque refus par
  son nom (`valuesOf`, `write`, `src/runtime/ragdolls.ts`).
- **À ajouter au moteur** : la liste des problèmes d'un correctif de `tuning`, `reflexes` et
  `damping` exportée, comme `checkRagdollAsset` ; le jeu écrira alors un seul correctif par
  famille, sans les valeurs qu'elle nomme.
- **Statut** : ouvert.

## Les unités des réglages fins d'un ragdoll

- **Constat** : le `unit` d'une valeur de `tuning` (`RAGDOLL_SCHEMA.tuning`) n'est publié que pour
  cinq unités (`SHOWN`) : les longueurs et vitesses comptées dans le corps (`legs`, `arms`,
  `heights`, `legsPerSecond`), les mégapascals et les rad/s² n'en ont pas, seule la phrase anglaise
  le dit.
- **En attendant** : le nom traduit de chaque valeur (`engineFields.labels.ragdoll.tuning`) porte
  son unité ; une valeur que le moteur ajoute la montre dans sa bulle (la phrase du moteur).
- **À ajouter au moteur** : dans `packages/sdk-core/src/llm/ragdollSchema.ts`, le `unit` de chaque
  valeur de `tuning`, toutes les unités de `RagdollTuningUnit` comprises.
- **Statut** : ouvert.

## Un événement d'un ragdoll ne coûte que s'il est écouté

- **Constat** : `ragdoll.on('struck')` fait écrire au module physique chaque coup que reçoit le
  ragdoll, dans le tampon que partagent les contacts des scripts, lu à chaque image (« a ragdoll
  none hears has none written », `packages/sdk-browser/src/physics/ragdoll/ragdoll.ts`) ; les
  autres événements sont dits de toute façon. `RAGDOLL_SCHEMA.on.event` ne dit pas lequel ne
  s'écrit qu'à la demande.
- **En attendant** : le jeu n'écoute `struck` que tant qu'un script écoute `RagdollStruck` sur son
  bus (`ON_DEMAND`, `src/runtime/ragdolls.ts` ; `listened`, `src/runtime/gameApi.ts`) ; il écoute
  les autres tant que le ragdoll vit.
- **À ajouter au moteur** : dans `RAGDOLL_SCHEMA.on`, la marque des événements écrits à la demande.
- **Statut** : ouvert.

## Une partie d'un ragdoll ne se trouve que par son rang ou son rôle

- **Constat** : `ragdoll.part(index)` et `ragdoll.part(role, side)` trouvent une partie par son
  rang dans l'asset ou par son rôle ; rien ne la trouve par son os, alors que l'asset la lie par le
  nom de son os (`boneName`) et que deux parties ont souvent le même rôle (trois `spine`).
- **En attendant** : un acteur range les réglages d'une partie sous le nom de son os, `nom#rang`
  quand plusieurs os du corps portent ce nom, son rang pour un os sans nom (`keyedParts`,
  `src/model/ragdollAsset.ts`) ; le jeu retrouve la partie par l'asset du ragdoll
  (`ragdoll.asset.parts`, `setParts`, `src/runtime/ragdolls.ts`). Un réglage reste sous l'os pour
  lequel il a été posé : changer le nom d'os d'une partie dans l'asset ne renomme aucune clé des
  acteurs. Ce nom (`boneName`) est en effet le lien même de la partie à l'os qu'elle bouge, et une
  clé qui ne nomme plus aucune partie est déjà dite dans Détails (« os absent de ce modèle », avec
  son ↺), par `model.setRagdoll` (`warnings`) et par `model.ragdollParts` (`orphans`).
- **À ajouter au moteur** : `ragdoll.part({ bone: 'thigh_l' })` (nom ou rang de l'os), qui rende
  la partie qui le bouge.
- **Statut** : ouvert.

## La partie racine d'un ragdoll n'a pas de pose

- **Constat** : `RAGDOLL_SCHEMA.partControl` offre `pose` à chaque partie ; le moteur la refuse à
  la racine, qu'aucune articulation ne tient (`RagdollPartControl.pose` : « A ragdoll's root part
  has no joint to pose », une `RangeError`), et rien dans le schéma ne le dit.
- **En attendant** : Détails › Ragdoll › Parties du corps dessine sans `pose` la racine, comme
  toute autre partie sans parent d'un asset écrit à la main, et `model.setRagdoll` refuse une pose
  de l'une d'elles quand les parties du modèle sont connues (`JOINT_POSE`, `jointlessKeys`,
  `src/features/ragdoll/ragdollBody.ts`). Une pose posée avant qu'elles le soient est dessinée, se
  remet valeur par valeur, et `model.setRagdoll` la dit (`warnings`) tant qu'elle reste.
- **À ajouter au moteur** : dans `RAGDOLL_SCHEMA`, la marque des contrôles qu'une partie racine
  n'a pas (`partControl.pose`), ou les contrôles de la racine à part.
- **Statut** : ouvert.

## Les clips de relevé d'un ragdoll ne se nomment pas

- **Constat** : `RAGDOLL_SCHEMA.getUpClips` donne `faceUp` et `faceDown` pour `{ type: 'object' }`
  : rien ne dit que ce sont des clips, ni comment en nommer un ; `ragdoll.getUpClips` ne prend que
  des objets `Clip` déjà faits.
- **En attendant** : Détails › Ragdoll › Clips de relevé (`RagdollGetUpClips.tsx`) offre, côté
  par côté, les clips de Détails › Animation, gardés par leur nom ; le jeu fait chaque `Clip` pour
  le modèle de l'acteur (`clipOf`, `src/runtime/animator.ts`) puis les pose d'un bloc.
- **À ajouter au moteur** : dans `RAGDOLL_SCHEMA.getUpClips`, la marque d'un champ qui tient un
  clip (`format: 'clip'`), ou `ragdoll.getUpClips = { faceUp: 'GetUp' }` qui prenne le nom d'un
  clip du modèle.
- **Statut** : ouvert.

## Les couleurs des guides d'un ragdoll

- **Constat** : les quatre couleurs de `RAGDOLL_SCHEMA.guides` (`capsule`, `joint`, `selected`,
  `hovered`) sont publiées `{ type: 'string' }`, sans `format: 'color'` : un formulaire les
  dessinerait en texte. Elles ne se donnent qu'à la création de l'aide
  (`helper.ragdoll(ragdoll, couleurs)`) : `RagdollGuides` n'a rien pour les changer ensuite.
- **En attendant** : l'onglet d'un asset de ragdoll dessine ses guides aux couleurs du moteur
  (`src/features/physics/physicsPreview.ts`) ; rien ne les règle.
- **À ajouter au moteur** : `format: 'color'` sur les quatre champs de `guides` ;
  `guides.colours = { capsule: '#ff8800' }` sur une aide déjà faite.
- **Statut** : ouvert.

## Ce qu'un ragdoll laisse régler, et où l'éditeur le règle

Relevé sur l'API épinglée (`RAGDOLL_SCHEMA`, `Ragdoll`, `RagdollPartControl`, `RagdollAsset`,
`RagdollOptions`), le 24 novembre 2026. « Détails » est Détails › Ragdoll d'un acteur modèle ;
« l'onglet de l'asset », les Détails d'un asset de ragdoll ; « scripts », `self.ragdoll`.

- **Création** (`model.ragdoll(asset, options)`) : l'asset (celui de la compilation, ou un asset
  du projet) — Détails, « Asset de ragdoll » ; `options.collision` — posée juste après, par la
  commande `collision` (même effet).
- **Commandes** (`RAGDOLL_SCHEMA.ragdoll`) : `mode` (animated, active, limp ; animated),
  `strength` (0 à 4 ; 1), `hold` (0 à 1 ; 1), `collision` (profil, canal, réponses, prise en
  compte ; profil `ragdoll`), `selfCollision` (oui), `struckBy` (canaux ; tous) — Détails.
- **Réflexes** (`reflexes`, 9, de 0 à 1) et **amortissement** (`damping`, 4) — Détails, une
  section chacun.
- **Réglages fins** (`tuning`, 72 groupes, 514 valeurs, chacune son unité, son défaut et ses
  bornes) — Détails, un groupe par section ; ceux de l'asset — l'onglet de l'asset.
- **Par partie** (`partControl` : `strength` 0 à 4 ; 1, `blend` 0 à 1 ; 1, `pose` { plane, normal,
  twist } de −π à π ; aucune, `collision` ; celle du ragdoll) — Détails, « Parties du corps », une
  section par partie de l'asset ou de la compilation, la racine sans `pose` ; `model.ragdollParts`
  les liste avec leur clé.
- **Clips de relevé** (`getUpClips` : `faceUp`, `faceDown` ; aucun, il se relève par ses muscles)
  — Détails, « Clips de relevé ».
- **Asset** (`RAGDOLL_SCHEMA.part` : `boneName`, `role`, `side`, `center`, `rotation`, `radius`,
  `halfHeight`, `mass`, `joint` avec `planeCentre`, `normalCentre` et `soft`) — l'onglet de
  l'asset, partie par partie ; `bone` et `parent` tiennent l'arbre et ne se tapent pas.
- **Ajustement** (`fit.ragdoll` : oui, non, ou 56 réglages ; `ragdoll.refit`, `ragdoll.fitPart`) —
  Paramètres › Compilateur ne dessine que oui ou non (le formulaire partagé ne dessine que la
  première forme d'un champ qui en a deux) ; les 56 réglages, et un nouvel ajustement dans
  l'onglet de l'asset (`ragdoll.refit`, qui veut les fichiers sources du modèle dans la page),
  manquent encore dans l'éditeur.
- **Guides** (`guides`) — manquent (« Les couleurs des guides d'un ragdoll », plus haut).
- **Budget** (`budget.ragdolls`, entier ; 8) — Paramètres › Physique (`engine.setPhysicsWorld`).
- **Événements** (`on.event`, 13) — sur le bus du jeu, chacun `Ragdoll` puis son nom, avec
  `{ actor }`, la partie et l'acteur qui a frappé quand il les dit ; `struck` écouté seulement
  tant qu'un script l'écoute.
- **Options d'un appel**, réglées par les scripts au moment de l'appel : `recover.seconds`
  (`recover`), `shot` (`shot`), `grab` (`grab`), `acts` (`act`), `behaviours` (`perform`, `is`).
  `weapon` (`ragdoll.weapon`) et `staging` (`ragdoll.show`) n'ont pas d'entrée dans
  `self.ragdoll`.
- **Lectures** : `measures`, `fallen`, `settled`, `gripping`, `demoted`, `partsApart` — rien à
  régler.

## L'avatar : avion, bateau, sous-marin et fusée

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

## Image peinte d'un modèle dans son HLOD

- **Constat** : `LoadedModel.setImage` montre l'image peinte sur chaque copie du modèle, mais pas
  sur les acteurs lointains du HLOD de sa compilation, qui dessinent leurs propres images aplaties
  (`image-override-not-drawn`).
- **En attendant** : `src/features/image/liveModelImages.ts` ne montre l'image en direct que de
  près ; la maquette lointaine garde l'image cuite jusqu'à la recompilation que lance ⌘S.
- **À ajouter au moteur** : l'image aplatie du HLOD refaite depuis l'image en direct, ou celle-ci
  lue par les acteurs lointains.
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

- **Constat** : l'herbe d'une couche de poids faite de copies d'un modèle pousse sur le
  processeur, au moteur (`terrain.grass`) comme dans l'éditeur (`src/runtime/grassField.ts`),
  cellule par cellule. Le moteur épinglé n'a pas d'herbe générée sur le GPU.
- **En attendant** : `grassField.ts` fait pousser autour de l'œil quelques cellules par image
  (`CELLS_A_FRAME`), les plus proches d'abord. L'éditeur porte déjà la variété de brins
  (`GrassBladesVariety`, `kind: 'blades'`) : le mode Feuillage la crée et la règle, et
  `src/runtime/bladesField.ts` la donne à `terrain.grass` sur chaque terrain dessiné et la change
  en direct (`TerrainGrass.setVariety`), ses défauts lus dans ceux que le moteur publie
  (`varietyDefaults.ts`), une couche « masque seul » (`TerrainLayer.mask`) la guide ; le vent
  (`world.wind`) est dans les réglages du moteur. Rien ne pousse tant que le moteur épinglé n'a
  pas les brins.
- **À ajouter au moteur** : l'herbe générée sur le GPU d'après une couche de poids. En cours sur
  la branche `1682-grass-blades` (moteur #1682) : la variété de brins de `terrain.grass`,
  `setVariety`, ses défauts publiés, la couche masque et `world.wind` y sont ; l'entrée se ferme quand l'épingle porte la branche fusionnée.
- **Statut** : en cours.

## Instances de matière et collections de paramètres

- **Constat** : le moteur n'a pas d'interrupteur statique.
- **En attendant** : `src/runtime/materialGraph.ts` résout les interrupteurs statiques.
- **À ajouter au moteur** : un interrupteur statique.
- **Statut** : en partie fait (instances de matière).

## Un matériau partagé écrit pour un seul maillage

- **Constat** : un fichier de matériau construit un seul matériau pour tous les maillages de la
  scène qui le portent. `material.instance` refuse toute écriture de champ (seuls les paramètres
  de son graphe, par `instance.graph.set`), et son `color` est la `Color` de son parent : un
  `setRGB` dessus repeint tous les porteurs. Le moteur n'a pas non plus de surcharge de paramètre
  par objet. Une piste de matériau d'une séquence, ou le `setColor` d'un script, ne peut donc pas
  écrire le matériau d'un seul maillage.
- **En attendant** : le maillage écrit porte sa propre copie du matériau (`material.clone()`, soit
  `copyMaterial`), qui garde le programme et les textures, sans rien compiler, le temps de la
  lecture, de l'aperçu ou de la partie (`ownMaterialFile`, `src/runtime/materialFiles.ts` ;
  `src/runtime/ownedMaterials.ts`). La copie est refaite à chaque construction du fichier, ce qui
  a été écrit reporté, et rendue à la fin, le matériau partagé remis.
- **À ajouter au moteur** : une instance qui accepte des surcharges de champs, couleurs comprises
  (copiées, jamais partagées avec le parent), ou une surcharge de paramètre par objet.
- **Statut** : ouvert.

## Glissement et rotation des textures : ils restent dans les UV

- **Constat** : `Texture.transform` (répétition, décalage, rotation) est celle d'une texture, pas
  d'un acteur. Les nœuds de graphe qui lisent d'autres coordonnées que l'UV0 ne la suivent pas
  comme le glissement le demande, un modèle enregistré ne porte pas de `KHR_texture_transform`,
  et une même texture lue par plusieurs acteurs glissés différemment imposerait un clone par
  acteur, donc une copie de plus sur le GPU et la relecture de chaque carte à chaque cran de
  curseur (`engine.loader.texture` ne met rien en cache).
- **En attendant** : `src/runtime/uvTiling.ts` (`turnAndSlide`) glisse et tourne les UV de la
  géométrie, comme le font déjà les modes de répétition et d'alignement sur le monde.
- **À ajouter au moteur** : une transformation d'UV par matériau (ou par emplacement de carte),
  lue par les nœuds de graphe sur leurs coordonnées, et écrite par l'export glTF.
- **Statut** : ouvert.

## Distance de l'iris laissée vide : deux valeurs

- **Constat** : un `irisDistance` absent se lit 0.1 dans une page compilée (`surfaceRecord.ts`)
  et 0 dans un matériau vivant (`materialRecord.ts`) : un œil n'a pas la même profondeur sur un
  modèle compilé et sur un maillage de la scène, dans la même vue.
- **En attendant** : `SURFACE_UNSET` (`src/runtime/materialParams.ts`) montre 0.1, la valeur des
  pages, dans les Détails comme dans les paramètres d'une instance.
- **À ajouter au moteur** : une seule valeur par défaut, publiée dans `objectDefaults` du schéma.
- **Statut** : ouvert.

## Un matériau ne dit pas quand il est libéré

- **Constat** : `Material` n'a ni événement `dispose` ni crochet : `dispose()` n'oublie que ses
  porteurs, et le monde garde ses matériaux dans sa table tant qu'il vit. Écrire sur
  `material.dispose` passerait par le proxy du matériau et serait copié par `clone()`.
- **En attendant** : `src/runtime/textureShelf.ts` compte les porteurs de chaque texture ; les
  chemins de l'éditeur libèrent par `disposeMaterial`, sauf le matériau propre d'un maillage, que
  `letGoOwnMaterial` (`src/runtime/build.ts`, ses images retenues dans `ownMaps`) libère avec ses
  images après l'image de relève ; un `FinalizationRegistry` ne rattrape qu'à la collecte du
  matériau ce qu'un chemin aurait oublié.
- **À ajouter au moteur** : un événement `dispose` (ou un crochet) sur `Material`, et la libération
  d'un matériau par le monde qui n'en a plus besoin.
- **Statut** : ouvert.

## Une texture libérée quitte tous les mondes à la fois

- **Constat** : `Texture.dispose` retire l'image de tous les mondes à la fois, alors que le moteur
  peut encore dessiner un maillage retiré pendant son image de relève, ou pendant une image
  retenue (verdicts `heldOnAnswer`, `targetsAwaited`) : libérée trop tôt, elle manque à ce dessin.
- **En attendant** : l'éditeur choisit le moment de chaque libération avec `freeAfterFrame`
  (`src/runtime/afterFrame.ts`) : ce qu'un objet sorti lisait pour lui seul (les fichiers d'une
  lampe, le matériau propre d'un maillage et ses images, le matériau du fichier qu'il portait
  quand il était le dernier à le porter) part après la prochaine image que le monde a dessinée,
  lue dans les verdicts d'image du moteur (`frameVerdict`), ou au plus tard une seconde après.
- **À ajouter au moteur** : libérer une texture ou un matériau `dispose`é après la dernière image
  qui peut le dessiner (ou un `dispose` différé).
- **Statut** : ouvert.

## Un appareil WebGPU par monde

- **Constat** : un monde d'aperçu alloue bien plus qu'il ne dessine (937 Mio pour un canvas de
  256 × 144, dont 391 Mio d'ombres).
- **En attendant** : `src/hooks/usePreviewWorld.ts` ouvre un monde par onglet d'aperçu, rendu dix
  secondes après qu'il passe derrière ; `src/engine/captureStage.ts` en tient un seul pour les
  vignettes.
- **À ajouter au moteur** : un monde d'aperçu qui n'alloue que ce qu'il dessine.
- **Statut** : en partie fait.

## Un modèle ne dit pas que son monde est fermé

- **Constat** : `world.dispose()` libère l'appareil mais ne détruit pas les nœuds de sa scène : un
  modèle chargé dans un monde fermé garde `_alive` à vrai, et rien ne dit à qui le suit qu'il ne
  sera plus dessiné.
- **En attendant** : `src/runtime/worldGone.ts` ferme chaque monde de l'éditeur et le dit
  (`worldClosed`) ; les images peintes en direct (`src/features/image/liveModelImages.ts`)
  oublient alors les modèles de cette scène, retenus par monde.
- **À ajouter au moteur** : un modèle (ou un nœud) qui sait que son monde est fermé, ou un
  événement `dispose` sur le monde.
- **Statut** : ouvert.

## Le son : ce que l'éditeur ne peut pas confier au moteur

- **Constat** : l'éditeur joue ses sons sur son propre contexte audio, avec son propre graphe
  (`src/runtime/audio/`) ; l'écouteur (`world.listener`), l'occlusion (`listener.trace`) et le
  rythme (`world.clock.timeDilation`) du moteur ne lui servent qu'en lecture.
- **En attendant** : le nœud et le rythme de l'écouteur, son volume, sa pause et son budget de
  traces sont lus à chaque image (`hearingFor`) ; l'occlusion, en jeu comme dans la vue, est un
  rayon de `world.raycast` sur ce qui est dessiné, qui passe par l'acteur du son et celui de
  l'écouteur (`skip`) ; les lignes sont écartées (`lineThreshold` 0) et un maillage instancié
  (herbe, feuillage) est passé par, avec un tir de plus chacun (trois au plus), pour atteindre le
  mur derrière lui, mais un point dessiné couvre encore : la requête n'a pas de seuil pour eux. Elle
  ne suit donc pas le canal de visibilité de la physique, que seul `listener.trace` lit, sans liste
  à ignorer : un mur sans corps couvre le son, une vitre à corps transparent aussi. La pause du jeu
  suspend le contexte audio de la page, comme avant : un son `ui: true` s'y tait aussi, car les sons
  des séquences (`sequenceAudio.ts`) et leur tête n'ont pas d'autre moyen de s'arrêter ; les retenir
  par l'écoute (rythme 0) attend que ces sons la suivent aussi.
- **À ajouter au moteur** :
  1. `listener.trace(from, to, { ignore })` avec une liste de nœuds (le son, l'écouteur, les
     marqueurs de l'éditeur) : l'occlusion suivrait le canal de visibilité de la physique, en un
     seul rayon ;
  2. le contexte audio de la page public (`pageAudioContext`), pour que le jeu joue sur le
     `WorldAudio` du moteur au lieu d'un graphe à lui ;
  3. le volume, la pause, `maxVoices` et `hrtf` de l'écouteur atteignent les sons de l'éditeur : il
     lit le volume et la pause, jamais `maxVoices` ni `hrtf`, qui ne règlent que les sons du moteur.
- **Statut** : en partie fait.

## Les sons des véhicules : des bornes et un module requis que le moteur ne publie pas

- **Constat** : `VehicleSoundOptions` (`modules/vehicleSounds/options/vehicleSoundOptions.ts`) ne
  dit ses bornes que dans ses phrases et dans `vehicleSoundFault`, qui les vérifie : `cylinders`,
  un entier de 0 à 16 (`MOST_CYLINDERS`), `timbre`, de 0 à 1, et `volume`, 0 ou plus. Le schéma
  publié les donne en nombres libres : une valeur hors bornes est gardée, puis refusée au lancement
  du jeu, qui refuse alors le véhicule entier. Le module `vehicleSounds` déclare `requires: []`
  alors que ses sons passent par le module audio, qui les tait tant qu'il est désactivé (sa
  description, `modules/vehicleSounds/descriptor.ts`) : l'audio désactivé, la ligne Son d'un
  véhicule reste dessinée et rien ne s'entend.
- **En attendant** : rien dans l'éditeur. Les trois champs se tapent sans bornes, et la ligne Son
  ne suit que le module `vehicleSounds` (`engineCategories.ts`). `strokes` (`2 | 4`), une union que
  le générateur lit, est seul proposé en choix.
- **À ajouter au moteur** : les bornes de `cylinders` (entier, de 0 à 16), de `timbre` (de 0 à 1)
  et de `volume` (0 ou plus) là où le générateur du schéma les lit — une table de règles publiée,
  comme `STREAMING_SOURCE_RULES`, ou des balises de la déclaration — ; `requires: ['audio']` au
  module `vehicleSounds`.
- **Statut** : à demander.

## Le rang d'une lumière dans le ciel : un choix déclaré, un entier publié

- **Constat** : la déclaration du moteur type `atmosphereSunIndex` en `0 | 1`
  (`AtmosphereSunIndex`, `scene/light/contracts.ts`), que le générateur du schéma lit en choix dans
  `objects.light` : `{"type":"number","enum":[0,1]}`. Les deux tables du moteur qui publient le
  même champ le donnent en entier borné, `{"type":"integer","minimum":0,"maximum":1}` : la partie
  Soleil du ciel (`sky.sun` de `SKY_SCHEMA`, par `SUN_LIGHT_RULES`, `modules/sky/sunPart.ts`, qui
  reprend la règle `integerSetting` de `scene/light/lightNumberRules.ts`) et les valeurs par défaut
  des objets (`objectDefaults.fields.Light`, `llm/objectDefaultsSchema.ts`), d'où une clé de
  séquence tient son schéma.
- **En attendant** : l'éditeur dessine ce que publie chaque table, sans cas écrit pour ce champ. Sur
  une lumière directionnelle, dans Détails, un menu « Soleil / Seconde lumière » ; sur la partie
  Soleil du ciel et sur une clé de séquence d'une lumière, un curseur entier de 0 à 1. L'explication
  du champ sur la lumière, que reprend la clé, nomme chaque choix avec son rang : juste devant le
  menu comme devant le curseur.
- **À ajouter au moteur** : `enum: [0, 1]` à `atmosphereSunIndex` dans ses deux tables, la règle
  de la partie Soleil (`LIGHT_NUMBER_RULES.atmosphereSunIndex`) et `objectDefaultsSchema.ts` : les
  trois endroits dessineront alors le même menu.
- **Statut** : à demander.

## La physique sous un ralenti accéléré

- **Constat** : la physique du moteur avance par pas fixes (`PHYSICS_STEP`, 1/60 s) et une image
  en doit au plus `MAX_CATCH_UP_STEPS` (4) : le temps au-delà est abandonné. À un rythme
  (`world.clock.timeDilation`) supérieur à environ 4 à 60 images par seconde, la physique avance
  donc moins vite que l'horloge du monde, alors que les scripts, les animations et les particules
  suivent le `dt` dilaté. Le personnage et la caméra du moteur prennent, eux, les secondes
  dilatées d'une image sans les découper.
- **En attendant** : l'éditeur rend à chaque image le `dt` dilaté, plafonné comme une image
  réelle de 0,1 s l'aurait été (`game.ts`), et n'appelle le joueur (personnage, avion) qu'une fois
  par image : découper l'appel ferait appliquer ses forces autant de fois sans que la physique
  avance entre elles.
- **À ajouter au moteur** : un pas de physique qui suit l'horloge du monde à tout rythme (des pas
  plus longs, ou un plafond de rattrapage lié à `timeDilation`), et un personnage et des contrôleurs
  qui découpent un `dt` long.
- **Statut** : ouvert.

## Particules

- **Constat** : chaque pool coûte environ 0,08 ms passé une douzaine, quel que soit son nombre de
  particules ; un maillage de particule ne se prend pas directement d'un modèle chargé.
- **En attendant** : `src/runtime/particles/` fait un pool par émetteur ; à un rythme élevé, les
  rafales d'un émetteur qui bouge, pour une même image, partent toutes de sa place d'alors ; les
  maillages de particule (cube, éclat, gemme, feuille) sont faits par l'éditeur.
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
  dérivée (ddx, ddy), l'identifiant de cellule du bruit Voronoi, un flou de post-traitement.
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

## Réglages structurés d'un effet par nom

- **Constat** : `fields()` prend les réglages simples d'un effet (`Bloom`, `DepthOfField`,
  `MotionBlur`, `Outline`), mais pas ses réglages structurés : les niveaux, la convolution et le
  masque de saleté d'un bloom, le pare-soleil d'une profondeur de champ. Leur valeur lue contient
  des images, qu'aucun JSON ne rend.
- **En attendant** : `src/runtime/objectFields.ts` les écrit et les relit par leur membre
  (`STRUCTURED_PASS_SETTINGS`, `throughMember`). L'éditeur vérifie la forme de la valeur
  (`checkShape`), le membre ses valeurs. Un post qui s'en va rend les seuls champs qu'il a écrits,
  tels qu'ils étaient (`namedOf`). Le noyau de la convolution est une image du projet, nommée à
  part (`post.bloomKernel`) et donnée au membre une fois lue (`bloomKernel.ts`). Un test échoue dès que `fields()` en prend un.
- **À ajouter au moteur** : ces réglages par nom dans `fields()`, écrits et lus sous la forme que
  prennent leurs options (les champs qu'ils nomment), une image par son chemin ou sans elle.
- **Statut** : ouvert.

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

## Réglages de la fenêtre Paramètres que rien n'atteint

- **Constat** (lu au commit `b0acd55fdd`) : ces réglages ne sont nommés que dans leur table de
  règles, lus nulle part : `shadowCascadeSplitSoftness`, `shadowBlendScale`,
  `sampledLightsHairFastClear`, `sampledLightsLightGroups`, `densityVolumesSparseVoxel`
  et `densityVolumesSparseVoxelPerTileCulling`,
  `densityVolumesShadowsCameraDownsampleFactor`, `directLightingMeshFieldTrace`,
  `reflectionProbeCacheReprojectionRadiusScale`.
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

## Matériau d'un modèle par placement

- **Constat** : `world.setMaterial` et `assignMaterial` s'adressent à une primitive du monde, par
  son nom : ils valent pour tous les placements du même modèle, sans lien à l'un d'eux.
- **En attendant** : Détails n'offre pas de surcharge de cartes sur un modèle posé.
- **À ajouter au moteur** : un matériau (ou une surcharge de ses cartes) attaché à un placement,
  sans toucher aux autres placements du même modèle.
- **Statut** : ouvert.

## Navigation de la vue : confier au contrôleur d'orbite ce qu'il sait faire

- **Constat** : `world.controls.gestures` dit quel bouton fait quoi, mais l'éditeur ne peut pas
  s'en servir sans casser le jeu ni la vue en quatre : le contrôleur écoute chaque appui sur le
  canevas, qu'un autre geste de l'éditeur (marquee, marche, vol) le réclame ou non ; ses réglages
  (`gestures`, `enableZoom`, `pivot`) sont ceux du monde, pas ceux d'une vue, et ils passent dans
  le contrôleur d'orbite d'une partie ; sa vitesse se mesure sur tout le canevas, pas sur le
  rectangle d'une vue ; son ordre de préséance entre deux accords diffère de celui de l'éditeur ;
  un second bouton de la souris pendant un tour se lit comme un pincement.
- **En attendant** : `src/engine/navigation.ts` écrit lui-même la rotation, le glissement et la
  dolly sur `world.camera`, avec le contrôleur sur `none`.
- **À ajouter au moteur** :
  1. un droit de veto par appui sur `controls.gestures` (l'hôte dit « pas celui-ci » avant que le
     contrôleur le prenne) ;
  2. l'accord à deux boutons (`held` : un bouton déjà enfoncé) ;
  3. `gestureOf` exporté, ou le geste joué rapporté à l'hôte (pour son `settle` et son compte de
     mouvements) ;
  4. un pincement réservé au tactile ;
  5. une vitesse mesurée sur le rectangle d'une vue (`world.viewport`) ;
  6. les réglages du contrôleur gardés par vue ou par contrôleur, qui ne passent pas de l'un à
     l'autre.
- **Statut** : ouvert.

## l'éditeur de séquences sur les séquences du moteur

- **Constat** : le lecteur du moteur (`animation.sequence`) joue la séquence de l'éditeur, mais il
  ne sait pas : remplacer les pistes d'une séquence en gardant sa tête (chaque modification
  recompile tout et remet la tête à la main) ; jouer une piste dans une fenêtre, ou une
  sous-séquence (les courbes d'un plan sont recoupées à la main) ; écrire une piste de couleur en
  sRGB (l'éditeur clé en sRGB, le moteur écrit en linéaire) ; lier un plan de caméra à l'acteur
  caméra (l'éditeur pend une caméra du moteur sous chaque acteur) ; lire une courbe de façon
  synchrone (`animation.curve` répond par une promesse). Une piste de nombre ou de booléen voit
  ses clés vérifiées une fois, quand elle se lie, par la règle de son champ : une clé refusée
  (au-delà d'une borne, entre deux entiers) lève une erreur et la séquence entière n'est pas
  faite ; puis chaque image écrit le champ sans le vérifier, et une valeur hors de la règle entre
  deux clés (le dépassement d'une courbe cubique, un entier entre deux clés) est écrite telle
  quelle. Elle ne se lie pas à un champ que le moteur laisse non défini (`UNSET_FIELDS` : la
  brillance d'un matériau phong, sa densité…), ni ne le rend non défini à la fin. Aucune piste ne
  joue un vecteur, un champ de plusieurs nombres (`translucentMultipleScatteringExtinction` d'un
  matériau). Le tableau des champs (`objectDefaults.fields`) ne borne ni l'angle de vue d'une
  caméra (`fov`, tout nombre) ni l'intensité d'une lumière, et ne donne de pas (`step`) à aucun
  champ d'objet.
- **En attendant** : `src/runtime/sequenceSpec.ts` recompile la séquence à chaque changement
  (une fois par image dans l'aperçu). Faute de courbe fenêtrée, `cutKeys` recoupe à la main la
  courbe d'un plan aux bords de sa section : des clés aux bords, avec la valeur, la pente et, sur
  un segment pondéré, les poignées exactes de la partie gardée ; les tours d'un cycle ou d'une
  oscillation sont posés clé par clé, plafonnés à 500 tours (`MAX_LAPS`) dans la section. Faute
  d'espace ni de plage de piste, les couleurs restent en sRGB dans les courbes et sont converties
  en linéaire à l'écriture, par une cible passée à la piste (`heldColour`), et l'intensité d'une
  lumière (≥ 0) comme les couleurs (0–1) sont bornées par ces cibles (`FLOORS`, `heldColour`),
  pas par le moteur. Une piste de champ écrit par une cible (`heldField`) qui passe par l'accesseur
  vérifié du champ : un entier y est arrondi, une valeur refusée, clé ou entre deux clés, laisse au
  champ la dernière qu'il a prise, les autres pistes jouant. Un champ non défini est dit `unset` par
  `levelSequence.fields`, sa piste sautée tant que l'acteur ne lui donne pas de valeur ; un vecteur
  n'est pas proposé. `sequenceCurve.ts` lit les courbes pour le panneau Courbes,
  « Ajouter une clé » et `levelSequence.evaluate`. En jeu, le moteur joue les séquences avant les
  scripts et le rig : `sequences.ts` réécrit donc l'image de chaque séquence en cours après eux
  (`update(0)`, les événements de ce second passage ignorés), et les caméras des plans suivent
  leur acteur au même moment. Les sons d'une séquence sont des sources Web Audio de la page
  (classes du projet) : ils suivent le rythme du monde — horloge, dilatation, pause — par
  `sequencePace.ts`, et le listener, qui n'a pas d'événement de changement, y est relu à chaque
  image, comme pour les sons du monde.
  Une séquence refaite en cours de lecture (un modèle chargé, une modification) est replacée à sa
  tête, et le lecteur ignore une fois les événements qui y sont posés, déjà dits par l'ancienne.
  Une piste à choix garde la liste de ses options (`options`), chaque clé tenant le rang de la
  sienne : le moteur n'en reçoit que des options de cette liste, une clé hors d'elle laissée de
  côté. La clé d'un champ prend les bornes du tableau (`keyedSchema`) : l'intensité d'une lumière
  y garde le plancher de sa piste (`floorOf`), l'angle de vue s'y tape sans bornes, et le pas est
  celui que Détails tire de l'étendue (`controlOf`).
- **À ajouter au moteur** :
  1. `setSpec` : remplacer les pistes d'une séquence en place, sa tête gardée, une séquence refaite
     reprenant sans redire les événements posés sur sa tête ;
  2. une fenêtre par piste, ou une piste de sous-séquence : la courbe coupée à une section, sans
     rien écrire hors d'elle, ses tours de cycle compris ;
  3. un espace de couleur par piste (sRGB ou linéaire) ;
  4. un plan de caméra lié à l'acteur caméra ;
  5. une lecture de courbe synchrone ;
  6. un point d'écriture des séquences au choix de la page (après les scripts et le rig), sans
     rejouer l'image ni ses événements ;
  7. une borne minimale et maximale par piste de nombre et de couleur ;
  8. un événement de changement du listener (volume, pause, rythme), ou des voix de séquence qui
     passent par les classes et le rythme du moteur ;
  9. une piste de nombre qui tient ses valeurs entre deux clés à la règle de son champ (bornées,
     arrondies), et une clé refusée qui laisse jouer les autres pistes plutôt que d'empêcher la
     séquence ;
  10. une piste sur un champ non défini, qui le rend non défini à la fin ;
  11. une piste de vecteur : les nombres d'un champ, une courbe chacun ;
  12. des bornes à l'angle de vue d'une caméra (au-dessus de 0, sous 180°) et à l'intensité d'une
      lumière (0 et plus) dans le tableau des champs, et un pas aux champs qui en demandent un.
- **Statut** : ouvert.

## La vue d'une séquence dans un second canevas

- **Constat** : l'onglet d'une séquence dessine le monde de la scène dans un canevas à lui
  (`world.addView({ canvas })`), et ce que le moteur garde par monde y passe tel quel :
  1. les ombres du soleil suivent la vue principale (`castersFilter`) : une doublure cachée de la
     vue de la scène (`Camera.hidden`) ne porte d'ombre dans aucune vue, celle de la séquence
     comprise ;
  2. un guide sans caméra se dessine dans toutes les vues, et le contour de la sélection est un
     effet du monde : la vue de la séquence qui regarde par un plan de caméra montre la grille, les
     aides du joueur et le contour, que la vue de la scène garde ;
  3. les vues posées sur des rectangles ne le sont que sur le canevas du monde
     (`ViewOptions.viewport`) : la vue à quatre panneaux ne se fait pas dans un second canevas ;
  4. `capture.surface` ne prend que la vue principale du monde ;
  5. une vue n'a pas de pause : un `maxFrameRate` nul ou infini la dessine à chaque image
     (`capFloor`, `cadence.ts`), et rien ne retient la vue principale d'un monde de se dessiner
     sans retenir les autres (`world.maxFrameRate` plafonne toute la boucle). Un onglet caché reste
     dans la page (`visibility: hidden`) : celui de la séquence, ou celui de la scène derrière lui,
     se dessinerait à chaque image ;
  6. une sphère de brouillard se dessine dans toutes les vues du monde (`publishFogSphere` lit celles
     de la scène entière) : `Camera.hidden` ne l'en ôte pas. Celle qu'une séquence porte paraît
     aussi dans l'onglet de la scène, sans ses cercles.
- **En attendant** : la vue de la séquence n'a pas la vue à quatre panneaux (`viewport.ts`,
  `addView`), elle range seulement ses poignées quand elle regarde par un plan, et sa capture
  (`viewport.screenshot`) prête sa caméra à la vue principale le temps de la prise, une prise après
  l'autre. Cachée, elle est plafonnée au plus petit débit qui soit (`setDrawn`,
  `Number.MIN_VALUE`), dont l'attente entre deux images déborde en infini : elle n'est plus
  dessinée, sauf une fois si elle ne l'a jamais été et tant que la fréquence de l'écran n'est pas
  mesurée. La vue de la scène cachée derrière l'onglet de la séquence se dessine encore.
- **À ajouter au moteur** :
  1. des ombres qui suivent la vue qui les dessine, ou un objet caché d'une vue qui porte encore
     son ombre dans les autres ;
  2. des guides et des effets qu'une vue peut taire (`Camera.guides`, un contour par vue) ;
  3. des rectangles de vue dans tout canevas ;
  4. la capture d'une vue ajoutée (`capture.surface(view)`) ;
  5. une vue que l'on suspend (`view.paused`, ou un `maxFrameRate` nul qui ne la dessine plus), la
     vue principale du monde comprise, les autres vues dessinées ;
  6. les sphères de brouillard cachées d'une vue (`Camera.hidden`) ôtées de son brouillard.
- **Statut** : ouvert.

## Une séquence jouée en jeu sur le joueur

- **Constat** :
  1. les contrôles du monde n'ont pas d'interrupteur qui coupe les seules commandes du joueur :
     `world.controls.enabled = false` met tout le contrôleur en pause — il lâche le verrou du
     pointeur (`look.ts`, `onPause`), fige le corps en l'air et la caméra ; en mode jeu de
     l'éditeur, l'invite « cliquer » revient et Échap arrête tout le jeu ;
  2. une séquence n'a pas de fin à la demande : `playTo(end)` écrit sa dernière image et dit les
     événements du chemin, mais seule `update` sur une tête qui joue la finit ; en pause, ses
     pistes ne sont jamais achevées et son plan de caméra reste à l'antenne ;
  3. un corps dynamique ne passe pas cinématique le temps d'une séquence sans être refait
     (`obj.physics = 'kinematic'` crée un nouveau corps, et perd le véhicule posé dessus) ; écrit
     par une piste, il est téléporté à chaque image et garde la vitesse que la physique lui donne
     entre deux ;
  4. une piste de transformation écrit son nœud dans le repère de son parent, sans repère à
     elle : les clés d'une liaison « Joueur », posées sur sa doublure (le modèle sous le Player
     Start), ne se jouent pas telles quelles sur l'avatar, qui pend ailleurs ;
  5. le corps du personnage ne se pose qu'en déplaçant la caméra : la caméra déplacée par l'hôte
     téléporte l'œil du corps à la mise à jour suivante (`characterUpdate.ts`,
     `advanceCharacter`), et l'image d'avant la montre à l'œil, hors de son bras ; une séquence
     qui mène l'avatar le déplace à chaque image ;
  6. un plan de caméra prête la vue en donnant au contrôleur la caméra du plan : `world.camera`
     appelle `controls.follow()` (`worldView.ts`), qui y repointe le personnage
     (`followCharacter`) ; l'éditeur remet la caméra du plan sur son acteur à chaque image, et la
     mise à jour suivante (`advanceCharacter`) prend ce déplacement pour celui de l'hôte : le corps
     est posé à la caméra du plan, la tête prend son orientation. Le héros quitte sa place pendant
     le plan (ses déclencheurs le suivent) et reste où était la dernière caméra ; un plan final
     tenu (`pauseAtEnd`) est repris par le contrôleur ;
  7. la piste de coupes de caméra ne partage pas une vue entre plusieurs séquences : chaque
     lecture (`cameraCutTrack.ts`, `CameraCutRun`) lit la caméra à rendre (`own = view.camera`)
     à son premier plan, puis écrit son plan à chaque image où la vue en montre un autre ; deux
     séquences qui jouent un plan sur la même vue y posent leurs caméras tour à tour, deux fois
     par image, le personnage repointé à chacune (point 6), et chacune, en rendant la vue, y remet
     la caméra qu'elle avait lue : une séquence commencée sous le plan d'une autre y remet ce
     plan, même une fois celle-ci finie.
- **En attendant** :
  1. « Verrouiller les commandes » laisse tourner le contrôleur (`session.ts`, `lockControls`) :
     le rig lit la carte de contrôle au repos (`lockableActions.ts`) et le pointeur ne tourne plus
     le regard (`world.controls.lookSpeed = 0`, rendu ensuite) ;
  2. le saut d'une séquence (`sequencePlayer.ts`, `finish`) mène la tête au bout (`playTo`), l'y
     met en pause, puis l'arrête (`stop` : pistes achevées, caméra rendue), ou l'y laisse quand le
     lecteur de séquence tient sa dernière image ; l'éditeur dit la fin lui-même, une fois : une
     tête laissée en lecture finirait à l'image suivante, une lecture relancée entre-temps avec ;
  3. tant qu'une séquence le déplace, l'avatar véhicule (`avatarRig.ts`, `hold`) perd à chaque image
     la vitesse que la physique lui a donnée, ses pédales lâchées, aucune chute ne le ramène au
     départ, et il repart au repos là où la séquence l'a laissé ; en pause, rien ne le tient contre
     la gravité : un avatar en l'air descend lentement ;
  4. `castSequence` recompose la piste de transformation d'une liaison « Joueur » dans le repère
     du parent de l'avatar (`sequenceAvatarFrame.ts`), à la première lecture de la séquence : une clé à
     chaque image de la plage qu'elle joue et à chacune des siennes (une clé hors de la plage
     reportée seule, à son instant), position et échelle cubiques avec leur pente exacte, rotation
     en ligne droite d'une image à l'autre ;
  5. tant qu'une séquence mène l'avatar à pied, en lecture ou en pause, le rig (`character.ts`,
     `follow`) pose à chaque image la caméra à l'œil du Player Start qu'elle a écrit et fait
     avancer le contrôleur de zéro seconde (`world.controls.update(0)`) : le corps y est posé au
     repos, et la caméra remise sur son bras avant l'image ;
  6. tant qu'une caméra de plan est à l'antenne (`world.camera` n'est plus celle du jeu), le rig
     ne fait plus avancer le contrôleur (`character.ts`, `viewed` : `world.controls.autoUpdate =
false`, ni `update` dans `move` ou `follow`) ; la vue que la partie prête aux séquences
     (`session.ts`, `view`) le lui dit à chaque caméra posée. Le corps reste où il était, les
     commandes ne le mènent plus, et au retour de la caméra du jeu le contrôleur y réécrit la pose
     d'avant le plan : rien ne saute. Son animation le lit au repos, au sol (`readingOf`) : le
     contrôleur arrêté garde la vitesse et l'appui d'avant le plan, qui la feraient marcher, courir
     ou sauter sur place. Un plan final tenu laisse le joueur immobile jusqu'à ce qu'un script
     arrête la séquence. Une scène sans personnage ni caméra, vue en orbite, fait de même
     (`orbitRig`) : l'orbite ne fait tourner que la caméra du jeu. Jamais
     `controls.enabled = false` (point 1) ;
  7. la partie partage sa vue entre ses séquences (`sequences.ts`, `sharedView`) : chaque lecture
     prête ses plans par une vue à elle (`lend`) et, des lectures qui demandent un plan, celle
     commencée en dernier a la vue ; sa place, prise au début de sa lecture, est gardée jusqu'à sa
     fin : ni ses plans suivants, ni sa séquence refaite (un modèle chargé), ni une dernière image
     tenue ne la remettent devant une lecture commencée après elle. Le plan d'une lecture plus
     ancienne revient quand la dernière rend le sien, la caméra du jeu quand aucune n'en demande,
     une écriture par changement. Refaite, une séquence passe son plan à celle qui la remplace
     (`sequencePlayer.ts`, `remake`) sans remettre la caméra du jeu entre les deux ; une lecture
     relancée (`game.playSequence`, un bouton) passe de même son plan à la nouvelle (`handOn`),
     qui écrit sa tête dès qu'elle est faite et ne rend la caméra du jeu que si aucun de ses plans
     n'y est ; l'arrêt du jeu ou un changement de scène rend la caméra du jeu une fois, avant de
     lâcher les lectures ; une séquence qui ne joue pas replace à chaque image sa caméra de plan
     revenue à l'antenne sur son acteur (`rewrite`), le personnage y ayant écrit sa pose
     (point 6). Une séquence cherchée (`seek`) quand elle ne joue pas — jamais lancée, arrêtée ou
     finie — prend sa place à sa première demande, comme une lecture commencée à cet instant.
     Pendant un plan, la vue est à la séquence : une caméra que le jeu y met (un script,
     `game.world.camera`) devient la caméra du jeu, rendue quand plus aucune lecture ne demande de
     plan, et le plan revient à l'antenne à la fin de l'image (`keep`) ; la caméra qu'une lecture
     rend, lue avant ce changement, est reconnue comme celle du jeu.
- **À ajouter au moteur** :
  1. un interrupteur des seules commandes du joueur (par exemple `controls.inputEnabled`), le
     contrôleur, le corps et le verrou du pointeur gardés ;
  2. `sequence.finish()` : la tête au bout, les événements du chemin dits, la fin faite comme en
     lecture (pistes achevées, ou dernière image tenue selon `pauseAtEnd`) et `onFinished` dit ;
  3. un corps qui passe cinématique puis redevient dynamique sans être refait (le
     `SetMotionType` de Jolt), ses contraintes et son véhicule gardés ;
  4. un repère par piste de transformation (une origine composée avec ses clés) ;
  5. une pose du corps du personnage sans passer par la caméra (par exemple
     `controls.place(pieds, lacet)`) : au repos, le bras recalé, la caméra placée sur son bras
     dans la même image ;
  6. prêter la vue à une caméra de plan sans donner au contrôleur une nouvelle caméra : une
     caméra de vue distincte de celle des contrôles (par exemple `world.viewCamera`), le
     personnage avançant et plaçant sa propre caméra pendant le plan ;
  7. un propriétaire de la vue (un gestionnaire de caméra) que les pistes de coupes interrogent
     au lieu d'écrire la vue : chaque lecture lui demande son plan et le lui rend, le plan de la
     dernière lecture commencée à l'antenne, la caméra du jeu rendue quand plus aucune n'en
     demande.
- **Statut** : ouvert.

## Un fondu de caméra entre deux plans

- **Constat** : la piste de coupes de caméra (`cameraCutTrack.ts`, `CameraCutRun`) met le plan
  sous la tête sur sa vue d'un coup : une section n'a ni transition d'entrée ni de sortie, et le
  moteur ne sait pas mêler deux caméras dans une vue.
- **En attendant** : un plan porte ses transitions et leur courbe (`CameraCut.easeIn`, `easeOut`,
  `blend`), et l'éditeur fait le fondu lui-même, sur la vue que la partie partage entre ses
  séquences (`sequences.ts`, `sharedView`) : tant qu'un plan de la lecture à l'antenne est dans
  une transition, une caméra de fondu, une seule par partie (`cutBlend.ts`, `createBlendCamera`),
  est à l'antenne à sa place, reposée à chaque image entre le plan et la caméra d'avant — le plan
  qui finit quand il commence, sinon la caméra du jeu, lue là où elle est —, position, rotation et
  optique ; la transition finie, la vue revient au plan et plus rien n'est écrit. La transition se
  lit à la tête de la lecture (`shotBlends`), pas à l'horloge : en pause comme sous la tête qu'on
  déplace, l'onglet de la séquence montre le même fondu par la même vue partagée
  (`sequencePreview.ts`). Pendant un fondu qui lit la caméra du jeu — l'entrée du premier plan, la
  sortie du dernier —, la vue partagée le dit au rig (`blendReads`, `PlayerRig.underBlend`), qui
  fait avancer le contrôleur sur elle comme si elle était à l'antenne : il l'y remet le temps de
  son pas (`character.ts`, `stepOwn`), puis y remet la caméra du fondu, que la vue pose ensuite.
  Le fondu part ainsi d'une caméra qui suit le joueur, et y revient ; tant qu'il dure, la caméra à
  l'antenne change deux fois par image, le personnage repointé à chaque fois (section précédente,
  point 6). Une scène vue en orbite n'avance pas sous un fondu (section suivante).
- **À ajouter au moteur** :
  1. une transition d'entrée et de sortie par section de la piste de coupes, avec sa courbe : celle
     du premier plan depuis la caméra de la vue, celle du dernier vers elle, entre deux plans de
     l'un à l'autre ;
  2. un fondu de vue entre deux caméras (position, rotation et optique mêlées) qu'une piste comme
     une page demandent, la caméra du jeu avançant pendant le fondu.
- **Statut** : ouvert.

## Une orbite ne suit pas une caméra qui n'est pas à l'antenne

- **Constat** : le contrôleur d'orbite ne suit pas la caméra qu'on lui donne : `world.camera`
  appelle `controls.follow()` (`worldView.ts`), qui refait sur la nouvelle caméra tout contrôleur
  autre que le personnage (`controlsHandle.ts`, `rebuild`), ses écouteurs du canevas retirés puis
  remis. Pour faire avancer l'orbite sur la caméra du jeu pendant un fondu qui la lit, comme le
  personnage (`character.ts`, `onWorld`), il faudrait l'y remettre le temps du pas, puis remettre
  la caméra du fondu : le contrôleur serait refait deux fois par image tout le fondu, et un
  glissement de souris commencé y serait perdu.
- **En attendant** : l'orbite n'avance pas sous un fondu (`character.ts`, `orbitRig`). Elle ne
  tourne que quand on la fait glisser : la caméra du jeu reste où le joueur l'a laissée, le fondu
  part d'elle et y revient, et l'orbite reprend au retour de la caméra du jeu à l'antenne.
- **À ajouter au moteur** : un contrôleur qui garde sa caméra quand la vue en montre une autre (la
  caméra de vue distincte de celle des contrôles, section « Une séquence jouée en jeu sur le
  joueur », point 6), ou un `follow` de l'orbite qui la repointe sans la refaire, ses écouteurs et
  le glissement en cours gardés.
- **Statut** : ouvert.

## Une caméra de séquence qui vise ou suit une liaison

- **Constat** : la séquence du moteur n'a ni piste d'attache ni suivi du regard : une piste de
  transformation écrit ses clés telles quelles, et rien ne garde une caméra tournée vers un acteur
  qui bouge, ou posée à côté de lui.
- **En attendant** : une liaison caméra porte sa visée (`SequenceBinding.lookAt`, `follow`), et
  l'éditeur pose lui-même sa caméra de plan à chaque image, après que la séquence a écrit ses
  pistes (`sequenceCameras.ts`, `aimsOf`, `createCutCameras`) : à la place de la cible plus
  l'écart, sa position clé lue depuis la cible, tournée vers le point regardé (`lookAt` du
  moteur), le tour amorti à sa vitesse. Seule la caméra de plan vise : l'acteur caméra reste où
  ses clés le posent, et son corps, dans la vue de l'éditeur de séquences qui ne regarde pas par les plans, ne
  suit pas la cible.
- **À ajouter au moteur** : une piste d'attache (un nœud posé sur un autre à chaque image, ses clés
  lues depuis sa cible) et un suivi du regard d'une caméra (l'acteur suivi, un point sur lui, une
  vitesse), que la séquence et le jeu écrivent, l'acteur caméra et sa caméra ensemble.
- **Statut** : ouvert.

## Une courbe lue à la longueur

- **Constat** : le moteur ne publie aucune courbe qu'on lit à une part de sa longueur : `SplineCurve` se lit
  à son paramètre, sans tangente par point, et la courbe d'un `SplineMesh` (ses segments d'Hermite,
  `lengthTable`, `parameterAt`) reste interne.
- **En attendant** : `src/model/cameraRail.ts` lit ces fonctions dans la copie du moteur
  (`#engine/packages/sdk-core/src/world/spline/curve.ts`, comme `outputWait.ts` lit les sorties
  d'un graphe) et tourne lui-même la monture dans le sens de la courbe (cap puis pente, sans
  roulis).
- **À ajouter au moteur** : une courbe publique par points (tangentes et roulis facultatifs, comme
  `SplinePoint`) qui donne, à une part de sa longueur, un point et un repère (direction, haut),
  écrits dans des objets fournis, sans rien allouer par image.

## Une profondeur de champ par caméra

- **Constat** : la caméra de cinéma du moteur (`camera.cine`, `FilmCamera`) porte la focale,
  l'ouverture, la mise au point, le capteur et les limites de l'objectif, son angle de vue et sa
  forme en découlent, et elle donne son objectif à la passe de profondeur de champ qu'on lui tend
  (`depthOfField`). Mais le moteur ne dessine qu'une passe par monde (`effect.depthOfField`, dans
  `world.effects`), que toutes ses vues prennent, et le post-process d'une caméra
  (`Camera.postProcessSettings`) n'en porte aucune. Sa mise au point est manuelle ou absente : pas
  de suivi d'un acteur. Elle n'a pas de préréglages de capteur : une
  taille, sans nom. Elle ne se fait qu'en promesse (`camera.cine`, sa famille chargée au premier
  usage), et l'angle de vue d'un objectif ne se lit que sur une caméra faite.
- **En attendant** : une caméra qui nomme un objectif (`cine`) est la caméra de cinéma du moteur —
  plan d'une séquence, caméra du jeu —, faite à l'instant par copie (`clone`) d'une caméra de cinéma demandée à part du moteur
  (`loadFilmCamera`, `filmCamera`, `loadEngine.ts`), et seulement pour un projet qui garde le
  module d'animation ; l'éditeur lit l'angle de vue et la
  forme qu'un objectif donne sur une telle copie (`opticsOf`, `lens.ts`). La caméra à l'antenne
  qui fait le point reçoit la passe du monde (`focusBy`, `post.ts`, seul propriétaire de la
  passe) : son objectif s'y pose par-dessus celui du niveau, qui revient quand elle part. Le suivi
  d'un acteur est la mise au point manuelle, dont l'éditeur écrit la distance à chaque image
  (`cameraFocus.ts`) ; les préréglages de capteur sont les données de l'éditeur (`SENSORS`). Dans
  l'éditeur, seule la vue d'une séquence verrouillée sur ses plans tend la passe (`focusThrough`),
  tant que son onglet est montré et le post-traitement actif ; les volets de la vue à quatre et le
  pilotage d'une caméra gardent la profondeur de champ du niveau.
- **À ajouter au moteur** : la profondeur de champ parmi les réglages de post-process d'une caméra,
  mêlée par son poids et prise par chaque vue qui la regarde ; la mise au point qui suit un nœud
  (`focusMethod: 'tracking'`, avec un décalage et un lissage) ; les préréglages de capteur ; une caméra de cinéma faite à l'instant une fois sa famille chargée, ou l'angle de vue
  d'un objectif lu sans caméra.
- **Statut** : ouvert.

## Le post-traitement d'une caméra animé par une séquence

- **Constat** : le moteur ne prend le post-traitement d'une caméra qu'en entier
  (`Camera.postProcessSettings`) : une écriture d'autres valeurs revérifie et recopie tous les
  champs, et une valeur refusée (une courbe qui sort d'une borne) refuse l'écriture entière. Son
  lecteur de séquences n'anime aucun de ces champs : une piste lie un chemin de propriété, et ce
  réglage se relit en copie gelée. Une caméra ne porte qu'un post-traitement et un poids, mêlés
  depuis ceux du monde : rien ne pose celui d'une caméra qui part sous celui d'une caméra qui
  arrive. Rien non plus ne dessine le plan de mise au point
  de la caméra de cinéma.
- **En attendant** : une piste de cible `post` anime un champ du post-traitement de sa caméra de
  plan (`cameraLook.ts`) : chaque caméra garde un enregistrement de ses réglages, où les pistes
  écrivent, et le moteur le reçoit en entier au plus une fois par image, seulement si une valeur a
  changé, depuis le moment où les lecteurs posent leurs caméras (`createCutCameras().follow`) ;
  une valeur refusée laisse à la caméra le rendu qu'elle avait. Un champ que la caméra laisse au
  monde se lit NaN, que la fin d'une piste qui restaure réécrit pour le rendre au monde. Le poids
  est le champ propre de la caméra (`postProcessBlendWeight`), animé comme un autre. Pendant un
  fondu de plans, la caméra de fondu porte le rendu d'un des deux plans, son poids pris à la part
  du fondu si l'autre n'en a pas, celui du plan le plus proche sinon (`cutBlend.ts`, `wearLook`).
  Le plan de mise au point est un marqueur de l'éditeur (`focusPlane.ts`), posé avant chaque image
  par la vue.
- **À ajouter au moteur** : l'écriture d'un champ du post-traitement d'une caméra seul
  (`camera.postProcess.vignette = 0.5`), qu'une piste de séquence lie ; deux post-traitements
  mêlés pendant un fondu de vue, celui qui part sous celui qui arrive, chacun à sa part ; un plan de
  mise au point de la caméra de cinéma, dessiné par l'éditeur seulement.
- **Statut** : ouvert.

## La mesure du GPU d'un monde déjà ouvert

- **Constat** : un monde ouvert sur le préréglage `auto` lit une fois, à son ouverture, le résultat
  de la mesure gardé pour son adaptateur (`QualityBenchmark.saved`) et s'y tient. Quand la mesure
  est relancée sur un autre monde (`world.quality.benchmark()`), le résultat neuf est gardé pour la
  page, mais un monde déjà ouvert garde les niveaux d'avant : le moteur n'a aucun moyen de lui
  faire relire le résultat gardé, ni de lui dire qu'il a changé.
- **En attendant** : `engine.benchmark` mesure sur le monde de la scène éditée, qui prend aussitôt
  les niveaux du résultat (`src/features/engine/actions.ts`). Un monde ouvert ensuite prend le
  résultat gardé ; un monde déjà ouvert en `auto` — celui d'un modèle, la scène propre d'une
  séquence — garde les siens jusqu'à ce qu'il se rouvre, ce que la description de l'action dit.
- **À ajouter au moteur** : un monde en `auto` qui suit le résultat gardé pour son adaptateur quand
  une mesure de la page le change (un événement du magasin des résultats), ou une relecture à la
  demande (`world.quality.reread()`).
- **Statut** : ouvert.

## La mesure du GPU sous un préréglage nommé

- **Constat** : seul le préréglage `auto` lit le résultat de la mesure gardé pour l'adaptateur
  (`quality.ts`, `writePreset` → `hardware.look()`). Un monde ouvert sur un préréglage nommé —
  celui de la scène éditée, qui s'ouvre sur le préréglage du projet — laisse
  `world.quality.hardware` à `null`, même sur une machine déjà mesurée : la page ne peut pas dire
  ce que la mesure a trouvé. Et quand ce monde passe en `auto`, chaque groupe est écrit d'abord au
  niveau que `hardware.level()` donne tant que le résultat gardé se lit, `max`
  (`qualityHardware.ts`), puis au niveau du résultat. La lecture n'attend que l'appareil, déjà là
  dans un monde ouvert, et le stockage de la page, lu sans attendre : aucune image ne devrait être
  dessinée en `max` entre les deux, mais ce que l'écriture de `max` lance à elle seule n'est pas
  vérifié.
- **En attendant** : le panneau Qualité (`src/features/quality/QualityPresetSection.tsx`) ne dit
  « Ce GPU n'a pas encore été mesuré » que sous `auto` ; sous un préréglage nommé sans résultat lu,
  il ne montre pas de ligne de mesure, le bouton « Mesurer le GPU » reste.
- **À ajouter au moteur** : `world.quality.hardware` rempli du résultat gardé quel que soit le
  préréglage ; un passage en `auto` qui écrit le niveau de mesure (`MEASURING_LEVEL`), pas `max`,
  tant que le résultat gardé se lit.
- **Statut** : ouvert.

## Les fichiers que seuls les modules demandent, pour une autre construction du moteur

- **Constat** : le moteur dit, pour son propre paquet, quels fichiers seuls ses modules demandent
  (`bundleModules`, `scripts/build/build-bundle.ts`, qui écrit
  `trillion3d.module.js.modules.json`). Mais cette fonction est liée à la forme de sa construction
  — son point d'entrée `trillion3d.module.js`, ses morceaux nommés dans `dist/` : l'éditeur ne peut
  pas l'appliquer à sa propre construction du moteur.
- **En attendant** : `scripts/build-engine.ts` (`engineModuleFiles`) refait ce travail pour la
  construction de l'éditeur avec les tables et la règle du moteur (`MODULE_FILES`,
  `FAMILY_MODULES`, `moduleRoots`, `filesOfModules`) : il trouve le morceau de chaque famille dans
  le `metafile` de sa construction, et refuse une construction qui n'en a pas fait un pour une
  famille. Il écrit `public/engine/modules.json`, que l'export lit pour laisser de côté les fichiers
  des modules désactivés.
- **À ajouter au moteur** : une variante de `bundleModules` libre de la forme de sa construction —
  le `metafile`, le nom du point d'entrée et un moyen de nommer le morceau d'une famille donnés par
  l'appelant.
- **Statut** : ouvert.

## Les anciens noms des réglages

- **Constat** : le moteur garde la table des noms qu'il a changés (`RENAMED`,
  `packages/sdk-core/src/contracts/renamedNames.ts`) et lit sous le nouveau nom ce qu'une page ou un
  fichier écrit sous l'ancien. Mais il ne la publie pas : ni `trillion3d` ni ses types ne
  l'exportent.
- **En attendant** : `src/shared/legacyNames.ts` lit `RENAMED` et `RENAMED_VALUES` dans la copie
  du moteur (`#engine/…/renamedNames.ts`, comme `cameraRail.ts` lit sa courbe) et n'ajoute que les
  noms propres à l'éditeur : chaque document du projet (scène, projet, avatar, séquence, matériau,
  et les autres) se lit sous les nouveaux noms une fois, à sa lecture (`model/documentNames.ts`),
  dans l'éditeur comme dans le jeu exporté, qui emporte les fichiers tels qu'ils ont été
  enregistrés ; une action d'agent aussi (`runAction`). Aucune version ne date un fichier d'avant
  le changement : le renommage suit le schéma du document (`currentNames`), qui ne renomme qu'une
  clé que son objet nomme, un mot que sa liste prend et ce que le schéma dit être au moteur
  (`engineFields`, `engineKey`) ; les données de l'utilisateur (props d'un script, lignes d'une
  table, charge d'un évènement) restent telles qu'il les a écrites. La recherche des réglages
  (`fieldSearch.ts`) trouve un réglage par le nom qu'il portait, `bloom screen percentage` trouve
  `bloomResolutionShare`.
- **À ajouter au moteur** : la table des noms changés, publique et en lecture seule (l'ancien nom
  par le nouveau), ou l'ancien nom de chaque champ dans ses schémas.
- **Statut** : ouvert.

## Le temps du GPU d'une image après la fermeture de son minuteur

- **Constat** : `FrameMetrics.gpuFrameMs` doit être nul « sans lecteur » (son contrat,
  `sdk-core/src/contracts/metrics.ts`). Mais le moteur ne l'écrit qu'à l'arrivée d'un échantillon
  (`noteSample`, `frame/prepare/timing.ts`) et ne l'efface que sur une image tenue
  (`frame/loop/hold.ts`) : quand l'échelle de rendu automatique est coupée et que personne ne lit le
  temps du GPU, le minuteur se ferme (`gpuTimer.sampleEveryFrames` à `Infinity`) et chaque image
  dessinée ensuite porte le dernier échantillon, si vieux soit-il.
- **En attendant** : la lecture du bandeau (`src/engine/frameReadout.ts`) compte chaque échantillon
  une seule fois, par l'image qu'il décrit (`gpuPassMs.frame`) : un échantillon ancien ne revient
  plus à chaque image.
- **À ajouter au moteur** : `gpuFrameMs` (et les temps qui vont avec) remis à `null` quand le
  minuteur se ferme, comme sur une image tenue.
- **Statut** : corrigé dans le moteur, branche `1598-fps-audit` (pas encore fusionnée) ; la règle
  « une fois par échantillon » reste juste après le déplacement de l'épingle.

## L'étape de la préparation du moteur, que personne n'entend

- **Constat** : `prepareEngine` donne l'étape en cours par `loading`, une simple lecture : rien ne
  prévient quand elle change, alors qu'un monde le dit (`world.onLoading`).
- **En attendant** : l'écran de démarrage relit `loading` tous les dixièmes de seconde tant que la
  préparation dure (`PREPARATION_READ_MS`, `src/features/shell/editorStart.ts`), et s'arrête dès
  qu'elle est finie ou que l'écran s'en va.
- **À ajouter au moteur** : un `onLoading(écoute)` sur ce que rend `prepareEngine`, comme celui
  d'un monde.
- **Statut** : ouvert.

## Test WebGPU du moteur : une demande d'adaptateur qui échoue

- **Constat** : `detectCapabilities` attend `gpu.requestAdapter()` sans le protéger : quand le
  navigateur rejette la demande au lieu de rendre `null`, le test rejette au lieu de répondre
  `unavailable` avec sa raison.
- **En attendant** : `src/engine/webGpuRefusal.ts` attrape ce rejet et en fait un refus, dans les
  mots de l'erreur, qu'il ne garde pas.
- **À ajouter au moteur** : `detectCapabilities` répond `unavailable`, raison comprise, quand la
  demande d'adaptateur échoue.
- **Statut** : demandé (moteur #1628).

## La garde des objets du moteur, lancée par un autre dépôt

- **Constat** : le moteur publie la règle de sa garde (`joinedHits`,
  `scripts/check/check-joined-spreads.ts`), pas son lancement : `checkJoined` lit ses projets depuis
  la racine du moteur, son refus d'un projet sans types ne connaît que le `dist/` du moteur, et
  l'affichage — les constats, le conseil, la ligne `check:joined` — reste dans son bloc de
  lancement. La garde charge aussi son propre `typescript`, celui que trouve le chemin réel de
  `.engine` : quand `.engine` est un lien — vers une copie locale du moteur (`TRILLION3D_ENGINE`),
  ou, dans un arbre de travail, vers le dossier principal —, le `tsconfig.json` est lu par le
  compilateur de cet autre dossier, pas par celui de l'arbre où la garde est lancée.
- **En attendant** : `scripts/check-joined.ts` refait ce lancement pour le programme de l'éditeur
  (`tsconfig.json`) : il le construit avec les outils du moteur (`parseProject`,
  `projectProgram`), refuse un projet où `trillion3d` ne se résout pas (`readsDist`, le test du
  moteur), appelle `joinedHits` et affiche. Les scripts et le pont (`tsconfig.node.json`) ne sont
  pas lus.
- **À ajouter au moteur** : un `checkJoined(projets, racine)` qui prend la racine de l'appelant et
  refuse un projet qui importe `trillion3d` sans le résoudre ; une fonction publiée qui affiche et
  rend le code de sortie ; le compilateur de l'appelant, quand il en donne un. L'éditeur lui
  passera alors ses deux projets.
- **Statut** : demandé (moteur #1630).
