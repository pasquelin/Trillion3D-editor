# Audit de parité : moteur Trillion3D, éditeur web, AI Desktop Studio

> **Correction (2026-11-05)** : la première version disait le moteur sans son, terrain, decals ni texte. C'est faux : les 215 exemples du site les réalisent avec ses primitives. Le détail, exemple par exemple, est dans `couverture-exemples.md`.

**Date :** 5 novembre 2026.

**Ce qui a été lu, sans rien modifier :**
- **Moteur :** `/Users/pasquelin/Applications/Trillion3D`, au commit `0703b4de`. C'est aussi le commit épinglé par l'éditeur dans `package.json` → `trillion3d.commit`.
- **Éditeur web :** `/Users/pasquelin/Applications/Trillion3D-Editor`, en cours d'écriture. Certains fichiers sont à mi-chemin : `CODE_ACTIONS` et `PLAY_ACTIONS` sont vides, `compile.setDefaults` est appelé mais n'est pas déclaré, `runtime/sessionScripts.ts` est nouveau.
- **ADS :** `/Users/pasquelin/Applications/AI Desktop Studio`, version 2.1.0.

**Convention :** « à vérifier » marque ce que je n'ai pas confirmé dans le code.

---

## 1. Synthèse

Le moteur est solide sur ce qu'il vise : rendu, streaming, éclairage et physique (52 familles, 1820 réglages, Jolt, joints, véhicules, corps mous, eau, HLOD). Le son, les decals, le texte 3D, les reflets d'objectif, les booléens et la sculpture n'ont pas d'API dédiée, mais les exemples du site (215, `Trillion3D-site/site/examples`) les font avec les briques du moteur : Web Audio synchronisé à la caméra, triangles découpés et texture canvas, `geometry.extrude` de contours, sprites. Le terrain existe (height field cuit, `rolling-on-terrain`), l'animation a son mixer, ses pistes, l'IK à deux os et des poses de locomotion. Manquent vraiment : le navmesh, une machine d'animation native et les volumes post-process locaux. L'éditeur web expose déjà tous les réglages globaux du moteur (Project Settings tirés de `public/engine/schema.json`), mais son modèle de scène est mince : 7 sortes d'acteurs, une seule texture par matériau, 3 composants, et une API de script courte et non isolée. ADS a le framework de jeu complet : 18 composants, cartes d'entrées, graphes d'animation, UI, timeline, terrain, 310 actions MCP. Mais il tourne sur three.js, et ne contient aucune ligne Trillion3D.

**Les 5 écarts les plus importants :**
1. **Deux produits qui ne partagent rien.** Il y a deux modèles de scène, deux API de script, deux registres d'actions, et 59 fichiers d'interface copiés à l'identique (diff nul).
2. **La chaîne d'assets.** Le compilateur est natif seulement. Sur le web, importer un `.glb` exige le pont Node local, et ce chemin n'est pas encore branché.
3. **L'animation.** Le moteur n'a ni fondu enchaîné, ni root motion, ni retargeting, ni machine à états. Celle d'ADS vit sur three.js.
4. **Les briques de jeu sans API dédiée dans le moteur.** Le son, les decals, le texte 3D et le foliage se font avec ses primitives (les exemples le montrent) ; l'éditeur doit les porter comme acteurs ou composants. Seuls les volumes post-process locaux et le navmesh n'existent pas du tout.
5. **Ce que l'éditeur web n'expose pas des objets du moteur.** Il manque les particules, les joints, les véhicules, le ciel détaillé, les effets, les vues multiples, et les champs moteur par acteur dans l'interface (aujourd'hui seulement par MCP).

---

## 2. Réglages du moteur non exposés dans l'éditeur web

### 2.1 Ce qui est déjà bien couvert

| Surface moteur | Dans l'éditeur | Où |
|---|---|---|
| 52 familles et 1820 réglages (`SETTING_FAMILIES` + `EXPLORER_OPTIONS_SCHEMA`) | Oui, page *Rendering* de Project Settings, aux portées projet et scène | `features/settings/SettingsPageView.tsx`, `engine.setSettings`, `engine/engineSettings.ts` (`applyEngineSettings` écrit `world[member]`) |
| 15 options de monde hors familles (`geometryPoolBytes`, `pixelError`, `bounce`…) | Oui, page *World* | `schema.world` |
| Qualité : `preset`, 7 groupes, résolution, mesure du GPU | Oui, panneau *Qualité du rendu* et page *Quality* | `engine.setQuality`, `engine.quality`, `engine.benchmark`, `world.quality` |
| 83 vues de diagnostic, stats, profilage | Oui | `engine.debug`, page *Debug*, 8 view modes (`features/viewport/viewModes.ts`) |
| Options du compilateur (`COMPILER_OPTIONS_SCHEMA`, HLOD compris) | Formulaire oui ; compilation pas encore | page *Compiler* (appelle `compile.setDefaults`, non déclaré) |
| Gizmo, outline, grille, picking | Oui | `engine/viewport.ts` : `controls.transform`, `effect.outline`, `helper.grid`, `world.raycast` |
| Personnage première personne | Oui, par le contrôleur du moteur | `runtime/character.ts` (`world.controls` 'character') |

L'approche est la bonne : le schéma est généré depuis les tables du moteur (`scripts/engine-schema.ts`), donc il ne dérive pas. ADS n'a rien d'équivalent.

### 2.2 Défauts trouvés dans ce qui existe

| # | Constat | Preuve | Correction |
|---|---|---|---|
| D1 | `engine.setActorFields` promet `transmission`, `clearcoat`, `sheen`, `ior`, mais le schéma `objects.material` ne les contient pas, donc l'action les **refuse**. | `schema.objects.material` vient de la classe de base `Material` (47 champs simples, aucune texture, aucun champ physique) ; `materialOf` crée toujours un `meshStandard`. | ~~…~~ Corrigé (6 nov.) : la scène choisit la sorte (`material.kind`) et porte les champs physiques ; l'action le dit (`audit-details.md`). |
| D2 | Les champs moteur d'un acteur ne sont **pas dans le panneau Details** : seul MCP y accède. | Aucun `SchemaForm` ni `setActorFields` dans `features/details/*.tsx`. | ~~…~~ Corrigé : chaque champ est dessiné dans sa catégorie de référence (`details/engineCategories.ts`), le reste dans « Moteur (avancé) ». |
| D3 | ~~`quality.resolution` est dans le modèle, mais aucune action ni aucune interface ne l'écrit.~~ Corrigé : `engine.setQuality { resolution }` et le panneau *Qualité du rendu*. | `model/level.ts` (`QualityResolution`), `engine/engineSettings.ts`. | — |
| D4 | La famille `streaming` est une option de création seulement (pas d'accesseur). Une écriture à chaud peut donc échouer. | Rapport moteur §0 ; `applyEngineSettings` écrit toutes les familles à chaud. | Recréer le monde pour ces champs (à vérifier). |
| D5 | Les champs de type objet ou tableau ne s'affichent pas dans `SchemaForm` : courbes `exposureCurve` et `localExposure*Curve`, champs `anyOf` du compilateur (`partitionGrid`, `lightmapBake`, `voxelize`). | `schemaOf` ne garde que les types simples. | En partie : `SchemaForm` ouvre un objet en sous-formulaire ; restent les champs non simples des objets du moteur (`damping` dessiné à la main, `lightingChannels`) et l'`anyOf` du compilateur. |
| D6 | Les scripts tournent dans la page, sans bac à sable, avec un accès direct à `world` et `engine`. | `runtime/compile.ts` (sucrase + Blob URL), `game.d.ts` (`world`, `engine`, `object`). | Passer au QuickJS d'ADS (§4). |

### 2.3 Ce qui manque, par groupe, avec l'API moteur à utiliser

Légende : **MCP seul** veut dire atteignable seulement par `engine.setActorFields` ou `engine.setSettings`, sans interface.

**Ciel, atmosphère, brouillard, nuages, volumes**

| Manque | API moteur | État dans l'éditeur |
|---|---|---|
| Atmosphère, soleil, sky light, nuages | `world.scene.sky = { atmosphere, sun, skyLight, heightFog, clouds }` (`docs/sdk/lights/sky-module.md`) ou `world.modules.set('sky', …)` | `LevelSettings.sky` par partie et `LevelSettings.skybox` à côté, écrits par `runtime/sky/levelSky.ts` dans la vue, en Play et à l'export |
| Brouillard de hauteur et volumétrique | `heightFog { color, density, heightFalloff, baseHeight, maxOpacity, volumetric }` + famille `volumetricFog` | Famille exposée, contenu `heightFog` absent |
| Environnement image (IBL diffuse) | `scene.environment: Texture`, famille `ambientCubemap` | Absent. L'IBL spéculaire par envmap n'existe pas dans le moteur (README) |
| Volumes de brouillard locaux, volumes hétérogènes (`.vdb`) | `addFogVolume`, `addLocalFogVolume`, `addHeterogeneousVolume` : **explorer seulement**, absents du type public `World` | Inaccessibles. C'est au moteur de les publier, l'éditeur ne doit pas lire ses internes (`docs/sdk/principles.md` §1) |
| Matériau volume | `material.volume({ albedo, extinction, graph })` | Absent |

**Objets et maillages**

| Manque | API moteur | État |
|---|---|---|
| 28 champs `Mesh` (`mobility`, `farField`, `holdout`, `renderCustomDepth`, `customDepthStencilValue`, ombres capsule ou contact, `ownerNoSee`…) | assignation directe (`applyFields`) | Fait : Transformation, Ombres, Rendu ; ombres capsule, vue propriétaire et WPO masqués (`audit-details.md`) |
| `lightingChannels`, `customDepthStencilWriteMask`, `shadowCapsules` | champs non simples | Absents du schéma |
| Primitives `torusKnot`, `circle`, `ring`, `lathe`, `extrude`, `tube`, `shape`, `polyhedron` | `geometry.*` | 7 formes seulement (`Shape`) |
| Sprites, lignes, points | `object.sprite`, `object.line*`, `object.points` | Absents |
| Géométrie dynamique (CSG, procédural) | `geometry.usage = 'dynamic'`, `geometry.createBuffer` | Absente |
| Morph targets | `mesh.morphTargetInfluences` | Absents |

**Matériaux**

| Manque | API moteur | État |
|---|---|---|
| Sortes de matériau | `material.meshPhysical`, `meshToon`, `meshBasic` (unlit), `meshLambert`… | Fait : 7 sortes (`material.kind`) |
| Cartes | `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `emissiveMap`, `subsurfaceMap`, `clearcoat*Map`, `sheen*Map`, `anisotropyMap`, `specularIntensityMap` | Fait : les 6 cartes d'ADS et les 6 du physique ; `subsurfaceMap`, `anisotropyMap` restent |
| Répétition des cartes | à vérifier côté moteur (`tiling` existe sur les matériaux de page) | Fait : `tilesPerMetre` d'ADS, sur les UV |
| 89 `MaterialParameters` : transmission, ior, clearcoat, sheen, iridescence, sous-surface, `shadingModel`, déplacement, translucidité… | factories `material.*` | Pour la plupart inaccessibles (D1) |
| Graphe de matériau : plus de 70 nœuds, 12 modèles d'ombrage, paramètres `g.set()` | `material.graph('surface'|'lightFunction'|'volume'|'postProcess')`, `MaterialGraph` | Absent : ni éditeur de graphe, ni stockage |
| Matériaux d'un modèle compilé | `world.materials()`, `setMaterial(id, patch)`, `createMaterial`, `assignMaterial` | Absents : un modèle ne se rhabille pas |
| Physique du matériau | `material.physics` (`PHYSICS_MATERIALS` : wood, metal, rubber, ice, stone, glass), `friction`, `restitution`, `density` | Fait : Détails › Physique |

**Lumières**

| Manque | API moteur | État |
|---|---|---|
| Lumière rectangulaire, sonde SH | `light.rectArea`, `light.probe` | `rectArea` fait ; sonde à faire |
| Unités, température, forme, parts | `intensityUnits`, `useTemperature`/`temperatureKelvin`, `radius`/`softRadius`/`width`/`height`, `diffuseShare`/`specularShare`, `decay` | Fait dans Détails › Lumière (`decay` n'est pas lu par le moteur) |
| Cône intérieur | `innerConeAngle` | Fait : `innerAngle` (absent : 0,6 de l'angle) |
| Fonctions de lumière, rayons crépusculaires, ombres des nuages, soleil d'atmosphère | `lightFunction*`, `shaftOcclusion*`, `shaftBloom*`, `castCloudShadows`, `atmosphereSun` | Fait, sauf la fonction de lumière (pas de matériau à lui donner) |
| IES | compilateur seulement (`iesProfile`) | Absent |
| Image d'une rect light | `setRectLightTexture` (explorer seulement) | Inaccessible |

**Caméras et vues**

| Manque | API moteur | État |
|---|---|---|
| `near`, `far`, `zoom` | `CameraParameters` | Fait (vue de caméra et jeu) |
| Caméra orthographique | `camera.orthographic` | Fait : `projection`, `orthoHeight` |
| Plan de coupe, `hidden`, `showOnly`, `owner` (vue propriétaire) | `Camera.clipPlane`, `hidden`, `showOnly`, `owner` | Absents |
| Exposition manuelle « physique » | `exposureSettings` (`exposureMethod: 'manual'`, `exposureCameraShutterSpeed`, `exposureCameraIso`) | Famille exposée, pas par caméra |
| Vues multiples : 4 vues comme l'éditeur de référence, écran partagé, minicarte | `world.addView({ canvas | viewport, camera, renderScale })`, `world.views` | Une seule vue (`engine/viewportRegistry.ts`) |
| Navigation volante (WASD) dans l'éditeur | `world.controls.kind = 'fly'` | Orbite seulement (à vérifier) |
| Captures haute définition, vignettes du Content Browser | `capture.surface(world, { width, height })`, `capture.buffer` | `viewport.screenshot` existe ; captures hors vue absentes |
| Rendu vers une texture, réflexion planaire | absent ; `addPlanarReflection` en explorer seulement | — |

**Effets et post-process**

| Manque | API moteur | État |
|---|---|---|
| Passes d'effet avec leurs paramètres : bloom (`threshold`, `levels`, `dirtMask`), DOF (`focusDistance`, `aperture`, `bladeCount`…), motion blur (`amount`, `max`) | `world.effects.add(effect.bloom|depthOfField|motionBlur(...))` | Seules les familles de qualité sont exposées, pas les passes |
| Tonemapping, exposition, vignette, netteté | `world.toneMapping` ('none'|'filmic'), `world.exposure` ('auto'|nombre), `world.vignette`, `world.sharpness` | Absents |
| Matériaux post-process | `material.postProcess({ graph, blendable* })` + `world.effects.blendables.add(mat, weight)` | Absents |
| Volumes post-process locaux | **absents du moteur** | — |

**Physique**

| Manque | API moteur | État |
|---|---|---|
| Forme du corps : box, sphere, capsule, cylinder, hull, compound, triangles | `mesh.physics = { shape, … }` | Fait : Collision › Forme |
| Amortissement, collisions | `damping { linear, angular }`, `collision { profile, objectType, responses }`, 64 `COLLISION_CHANNELS`, 18 `COLLISION_PROFILES` | Fait : Physique (amortissement) et Collision (profils, canaux) |
| Joints : 12 sortes, moteurs, ruptures | `joint.hinge|slider|…(a, b, opts)` + `world.physics.add(j)`, événement `on('break')` | Absents |
| Véhicules | `vehicle.car|motorcycle|tracked(body, spec)`, `VEHICLE_SPECS`, `world.controls = 'vehicle'` | Absents |
| Corps mous : tissu, corde, volume | `mesh.physics = { type: 'cloth'|'rope'|'volume', pins, … }` | Absents |
| Eau et flottaison | `world.physics.water: WaterSpec`, `Waves`, `mesh.waves`, `mesh.waterBody`, `object.waterExclusion` | Absents |
| Personnage | environ 45 réglages du contrôleur (accroupi, nage, vol, pente, marche) | 3 seulement (`walkSpeed`, `jumpSpeed`, `jumps`) |
| Monde physique | `world.physics.paused`, `timeScale`, `world.budget.physics` | 3 champs (`simulationRange`, `step`, `restitutionThreshold`) |
| Requêtes pour les scripts | `world.raycast(at, { exact, shape, channel })` ; `overlap` hors du type public (à vérifier) | Aucune dans `game.d.ts` |

**Particules, animation, cheveux**

| Manque | API moteur | État |
|---|---|---|
| Émetteurs | `world.particles.add(spec)` → `ParticleHandle { update, burst, dispose }` | **v1** : système `.particles.json`, acteur « Effet de particules », `game.effect` / `spawnEffect`, piste « Actif » (`audit-particules.md`) |
| Lecture des clips d'un modèle | `animation.createMixer(root)`, `mixer.clipAction(clip)`, `Action.loop/weight/timeScale/blendMode`, `model.animations` | Détails › Animation (animation seule ou graphe, boucle, lecture, vitesse, position initiale, notifies), viewport « Temps réel », jeu, `self.anim` ; voir `audit-personnages.md` |
| IK et vent | `animation.twoBoneIK`, `animation.windClip` | Absents |
| Foules skinnées | `objectSettings.skinnedInstance` (compilateur) + famille `animation` | Option de compilateur seulement |
| Cheveux | courbes compilées, famille `hairStrands` (109) | Réglages exposés, import non branché |

**Streaming, partition, HLOD, compilation**

| Manque | API moteur | État |
|---|---|---|
| Compiler un modèle importé | Node : `prepare` / `createCompilationJob` (`packages/sdk-node`) ; le pont a le protocole `compile` (`src/mcp/protocol.ts`) | Protocole présent, pas branché à l'import (en cours, à vérifier) |
| **Compiler la scène elle-même**, pour profiter de la partition, du HLOD, du lightmap volumétrique et des distance fields | le compilateur lit le glTF ; options `partitionGrid(s)`, `hlod`, `lightmapBake`, `objectSettings` | **Absent.** Une scène faite d'acteurs n'est jamais cuite : tout ce qui est « open world » ne s'applique qu'aux modèles importés |
| Format des textures | `--textures-format` du CLI, absent du schéma | Absent |
| Sources et budgets mémoire | `world.budget.*`, `world.awaitPages`, `scene.load(url, { onProgress })` | Budgets via la page *World* ; progression de chargement absente de l'interface |

**Diagnostics avancés**

| Manque | API moteur | État |
|---|---|---|
| Inspection d'une image, explication d'un pixel, minutage | `world.diagnostic.inspect()`, `why.open()`, `time.open()` | Absents |
| Profil par étape, mesures GPU | `world.stageProfile()`, `cpuSteps`, `metric.gpuPasses(world)` | `engine.metrics` donne la dernière image seulement |
| Benchmark matériel (réglage automatique) | `world.quality.benchmark()`, `quality.hardware` | Absent |

---

## 3. Fonctions manquantes dans le moteur, comparées à l'éditeur de référence

**Lecture de la colonne « Où construire ».** Elle applique la règle 7 du moteur (« Reuse the engine's API; a second mechanism beside it is a defect ») et sa règle « One mechanism per concern » (CONTRIBUTING, Streaming).
- Ce qui touche à l'image, à la physique, au streaming ou à l'animation GPU va **dans le moteur**, ouvert par `/t3d-writer` (une issue, une PR).
- Ce que le moteur ne fait pas par principe (gameplay, audio, UI, réseau ; « no core package imports Electron », `packages/README.md`) va dans le **runtime partagé** `@pasquelin/t3d-game` (§4).
- Les outils d'édition vont dans l'**éditeur partagé**.

Légende : **P** = présent, **Pa** = partiel, **A** = absent.

| Fonction | Moteur | ADS | Web | Où construire |
|---|---|---|---|---|
| Landscape, sculpture, couches de matériau | **A** (heightfield cuit pour la physique seulement : `rc/physics_cook/height.rs`) | **P** sur three : `ReliefLayer`, édits de sculpture, 4 matériaux de sol, `colliderFromRelief` | A | **Moteur** : terrain virtualisé qui suit la vue (« work follows what is seen ») et heightfield public en physique. **Éditeur partagé** : outils de sculpture et de peinture. **Format** : `ReliefLayer` d'ADS |
| Foliage, scatter | **Pa** : instancing natif, `EXT_mesh_gpu_instancing`, HLOD `instanced`, `windClip`, mais pas d'`InstancedMesh` public | **P** : `ScatterLayer` (règles, masque, graine) | A | **Moteur** : API publique d'instances placées à l'exécution. **Éditeur** : mode Feuillage de l'éditeur de référence (peinture, procédural), voir `audit-vegetation.md` |
| Decals | **A** | A | A | **Moteur** (domaine de matériau `decal` et passe dédiée) |
| Squelette : skinning, clips, additif | **P** : `Skeleton`, `Mixer`, `Action`, morphs, déformation GPU | **P** sur three | A | Moteur (existe déjà) |
| Fondu enchaîné, root motion, événements d'animation | **A** | **P** (`ClipRef.fadeIn/fadeOut`, `RootMotion`, `events`) | **Pa** : fondu par poids (`clipPlayer.ts`), notifies et marqueurs sur le bus ; pas de root motion | **Moteur** pour le root motion et les événements ; le fondu peut rester un poids piloté par le runtime (`PosedClip.weight` → `Action.weight`) |
| Retargeting | **A** | **P** (`features/retarget`, three) | **Pa** : reciblage d'ADS dans la page (`runtime/animation/retarget.ts`), onglet Personnage, `character.retarget` ; pas de correction d'os à la main | **Compilateur ou moteur** (squelette commun à la cuisson), à trancher |
| IK : FABRIK, pied | **Pa** : `twoBoneIK` seulement | **Pa** (`CCDIKSolver` de three, actions `ik.*`) | A | **Moteur** (`animation.*IK`) |
| Machines à états, blend spaces | **A** | **Pa** : `.anim.json`, 1 couche, conditions, sans blend space | **Pa** : la machine d'ADS, marqueurs, état forcé, Blend Space 1D ; pas de 2D | **Runtime partagé** (`animationMachine.ts`), qui pilote le `Mixer` du moteur ; y ajouter les blend spaces 1D et 2D |
| Audio 3D, atténuation, bus, mixeur | **A** | **Pa** : `AudioPort` déclaré, adaptateur inerte | A | **Runtime partagé** : adaptateur WebAudio (`PannerNode` HRTF, `GainNode` en bus), position lue sur les entités |
| Particules : authoring, collisions, rubans | **Pa** : pool GPU, disques non éclairés, émetteur fixe | A | A | **Moteur** : forces, collisions sur la profondeur, flipbooks, rubans, émetteur attaché. **Éditeur** : panneau d'authoring |
| Navmesh, pathfinding, foules | **A** | A (waypoints `Path`, `Patrol`, `Follow`) | A | **Runtime partagé** pour la requête (Recast/Detour en WASM) ; **cuisson** dans l'éditeur ou le compilateur, à partir des colliders cuits (`physics.json`), à trancher |
| UI de jeu (UMG) | **A** (aucun texte) | **P** modèle : `.ui.json`, 13 widgets, bindings. Renderer DOM branché dans l'éditeur seulement | Pa (`ui.text`, `ui.message`) | **Runtime partagé** (overlay DOM `UiRenderPort`). **Moteur** pour l'UI dans le monde : texte SDF et texture depuis un canvas |
| Texte 3D | **A** | P (géométrie de texte three) | A | **Moteur** |
| Sequencer, cinématiques | **A** (`pose.runPath` pour le bench) | **P** : `AnimationTimeline`, pistes, plans caméra, transitions | A | **Runtime partagé** (`systems/timeline.ts`) qui écrit les champs du moteur ; pistes caméra à vérifier côté moteur |
| Prefabs | A (Unity aplati à la cuisson) | **P** (`GamePrefab`, `prefab.define`/`instantiate`) | A | **Format partagé** |
| Blueprints, script visuel | A | A | A | Plus tard. Le script TS en bac à sable couvre le besoin, et les agents IA écrivent du code |
| Sauvegarde de partie | **Pa** (`scene.toJSON` sans textures ni vitesses) | A (`scene.keep` non persisté) | A | **Runtime partagé** : `SavePort` (IndexedDB sur le web, fichiers sur le bureau) |
| Cartes d'entrées, manette, remappage | **Pa** (touches des contrôleurs caméra, pas de manette) | **P** : `.input.json` v2, contextes, 23 contrôles manette, remappage persisté | Pa (clavier et souris) | **Runtime partagé** (celui d'ADS) |
| Réseau, réplication | A | Pa (`NetPort` solo) | A | Runtime partagé, en dernier |
| Localisation du jeu | A | A (`UiText.value` brut) | A | **Format partagé** (tables de chaînes) + bindings UI |
| Packaging et profils de build | **Pa** (formats de texture BC7/ASTC/ETC2, seul macOS arm64 construit) | Pa (export web, compression géométrie et textures) | Pa (export dossier ou zip) | **Partagé** : profils d'export (qualité, compression, cible web ou bureau) |
| LOD, HLOD | **P** (DAG, QEM, 5 builders HLOD) | Pa (`optimization`, three) | Pa (options du compilateur) | **Éditeur** : cuire la scène (§2.3) et régler `objectSettings` par acteur |
| GI, lightmaps | **P** dynamique (sondes écran, surface cache, réservoirs, path tracer) ; **Pa** précalculé (lightmap volumétrique seulement, pas de lightmap UV) | — | Réglages seulement | **Éditeur** : bouton « Build Lighting » = cuisson de la scène avec `lightmapBake` |
| Volumes post-process | **A** (poids global des blendables) | Pa (`CameraPost` par caméra) | A | **Moteur** : mélange des réglages par volume et priorité, sur la couche `RenderSettingSource` existante (à vérifier) |
| Matériaux physiques | **P** (`PHYSICS_MATERIALS` ; modes de combinaison à vérifier) | P (`Collider.friction/restitution`) | MCP seul | Éditeur |
| Ragdoll, destruction | **A** (nom de profil ; morceaux Voronoï cuits mais inutilisés) | A | A | **Moteur** |
| Eau : océan, rivières | **Pa** (single layer water, vagues, flottaison, un seul plan d'eau physique) | A | A | **Moteur** pour les splines d'eau et plusieurs plans d'eau |
| World partition, data layers | **P** partition (cuite) ; **A** data layers | A | A | Moteur (data layers) + éditeur (cuisson de la scène) |
| Éditeur de matériaux | **P** graphe en code | Pa (`.mtlx` sur three) | A | **Éditeur partagé** (graphe ↔ `MaterialGraph`) ; correspondance `.mtlx` ↔ graphe à vérifier |
| CSG, brosses | A | **P** (`carved`, `three-bvh-csg`) | A | **Éditeur partagé**, sortie en `geometry.createBuffer` |
| Cadre gameplay : acteurs, composants, timers | **A** (hors périmètre ; l'hôte possède la boucle via `beforeFrame`/`onFrame`) | **P** (ECS, 16 systèmes, pas fixe à 60 Hz) | Pa | **Runtime partagé** |
| Gizmos, dessin de debug | **P** (`controls.transform`, `helper.*`, `world.guides`) | P (three) | P | Moteur (déjà là) |
| Import FBX, USD, Alembic, Unity | **P** (compilateur natif) | P (loaders three) | Pa (copie de fichiers) | Moteur. **Compilateur dans le navigateur absent** (voir §4.5) |
| Scalability, benchmark | **P** | — | Pa | Éditeur : exposer `benchmark()` |
| Split-screen, multi-vues | **P** (`addView`) ; **A** rendu vers texture et portails | — | A | Éditeur (vues) ; moteur (scene capture) |

**API du moteur publiées seulement sur « explorer », à rendre publiques sur `World` (travail moteur) :**
- `addReflectionCapture`, `addPlanarReflection` ;
- `addFogVolume`, `addLocalFogVolume`, `addHeterogeneousVolume` ;
- `setSimpleLights`, `setRectLightTexture` ;
- `physics.overlap`.

Sans elles, l'éditeur devrait passer par les internes, ce qu'interdit `docs/sdk/principles.md`.

**Ce qui manque au moteur pour porter ADS en restant dans la règle 7 :**
- `applyForce`, `applyTorque`, la vitesse angulaire et le verrou d'axes, pour `Aircraft` et `RigidBody.lockRotation` ;
- plusieurs personnages hors caméra pour les PNJ ; le contrôleur `character` est lié à `world.controls` (à vérifier dans `characterAccessors`).

---

## 4. Parité bureau ↔ web : l'architecture

### 4.1 Principe

**Un seul éditeur, deux hôtes.** Pour que les fonctions et les réglages soient identiques, il ne suffit pas de partager le modèle. Il faut partager **l'éditeur lui-même** : panneaux, actions, runtime, formulaires de réglages. Chaque hôte ne fournit que les services de plateforme.

Les deux dépôts ont déjà la même pile : React 19, zustand 5, dockview-react 8, Tailwind 4 et daisyUI 5, zod 4, `@modelcontextprotocol/sdk` 1.30, monaco 0.56, et `@pasquelin/panels` 0.4.1 publié et utilisé par les deux. Le partage est donc mécanique, pas une réécriture.

### 4.2 Les paquets partagés

| Paquet | Contenu | Vient de | Licence proposée |
|---|---|---|---|
| `@pasquelin/studio-ui` | Les 59 composants (`Tree`, `NumberField`, `VectorField`, `SelectField`, `Flyout`, `MenuRow`, `PropertySection`…), les 3 CSS (`index-foundation`, `index-components`, `index-extras`), les tokens, `palette.ts`, les helpers i18n | Les fichiers ADS que l'éditeur a copiés à l'identique (`src/renderer/src/components`) | MIT, comme `panels` |
| `@pasquelin/t3d-format` | Schémas zod du projet, de la scène, des nœuds, des 18 composants, du monde et des réglages moteur ; lecture et écriture glTF ; `.input.json`, `.anim.json`, `.ui.json` ; migrations | ADS : `shared/domain/{scene,sceneModel,component,componentRegistry,gltf,ui,animationGraph,animation}.ts`, `engines/scene/gltfDocument.ts`. Web : `model/*`, `EngineSettings` | MIT (il est livré dans chaque jeu exporté) — **décision de licence à prendre** |
| `@pasquelin/t3d-game` | Le runtime d'ADS `src/game/**` (ECS, systèmes, ports, kernel QuickJS, UI, input, machine d'animation) **et** ses adaptateurs Trillion3D dans `t3d-game/trillion3d` | ADS `src/game` (déjà MIT et sans three). Web : `runtime/build.ts`, `levelSync.ts`, `bodies.ts`, `character.ts`, `hud.ts` deviennent les adaptateurs | MIT |
| `@pasquelin/t3d-actions` | Le registre (définition, validation, « ne jette jamais », annotations MCP), les descripteurs d'outils, le relais vers la fenêtre, et les familles d'actions scène, jeu, moteur et fichiers | ADS : `assistantAction*.ts`, `main/mcp/*`. Web : `core/actions/registry.ts`, `bridge/*`, `mcp/*` | PolyForm NC |
| `@pasquelin/t3d-editor` | L'éditeur en bibliothèque : `mountEditor(element, host)`. Il contient Outliner, Details, Viewport, Content Browser, Project Settings tirés du schéma, Place Actors, Play, Output Log et éditeur de code | Le web (`src/features/*`, `src/engine/*`) + les éditeurs d'ADS (timeline, GUI, graphe d'animation, terrain) | PolyForm NC |
| `@pasquelin/t3d-host` | Les seules interfaces que chaque hôte implémente (§4.3) | `vfs/types.ts` du web + `StudioBridge` d'ADS | MIT |

**Emplacement.** Je propose un monorepo pnpm unique, par exemple `pasquelin/studio-kit`, publié sur npm comme `panels`. Chaque application épingle une version. Le moteur reste un dépôt à part, épinglé par commit, comme le fait déjà `scripts/engine.ts`.

### 4.3 Ce que chaque hôte fournit

| Service (`t3d-host`) | Web (Trillion3D-Editor) | Bureau (ADS, Electron) |
|---|---|---|
| `fs: FileSystem` (`list`, `stat`, `read`, `write`, `mkdir`, `remove`) | OPFS, File System Access (`vfs/handleFs.ts`), mémoire, IndexedDB (`vfs/database.ts`) | IPC `project:*` vers `main/project/*` (`fs` de Node, écriture atomique) |
| `url(path)` : une URL que le moteur peut lire | Service worker `public/project-sw.js` (`vfs/projectUrls.ts`) | Protocole `ai-desktop-studio://` |
| `compiler.compile(job)` → progression, fichiers | Pont Node local : WebSocket `ws://127.0.0.1:5198/editor` + `PUT/GET /compile/<job>` (`src/mcp/protocol.ts`) | `main` lance `trillion3d-compiler` (`@trillion3d/compiler-<os>-<arch>`) par `prepare` ou `createCompilationJob` de `trillion3d/node`, progression par IPC |
| `mcp` : relais d'un appel d'agent vers `runAction` | `bridge/` (HTTP `/mcp` sur 5198, stdio `pnpm mcp`) + WebMCP (`mcp/webmcp.ts`) | `main/mcp/server.ts` (Streamable HTTP en loopback avec jeton, relais stdio `--mcp-stdio`) + `main/mcp/asking.ts` |
| `engine` : le bundle Trillion3D | `public/engine/` (`scripts/build-engine.ts`) | Le même bundle, servi par le protocole et épinglé au même commit |
| Scripts | QuickJS navigateur (`@jitl/quickjs-singlefile-browser-release-sync`) | Le même |
| Dialogues, presse-papiers, « Révéler » | API du navigateur | `shell` et `dialog` d'Electron |
| Export | dossier (File System Access) ou zip | `fs`, plus un paquet bureau (absent aujourd'hui des deux côtés) |
| Préférences | `localStorage` | `settings` de main |

**La règle de parité.** Une fonction n'existe que si ses deux hôtes l'implémentent. Un test de contrat commun (`t3d-host/contract.test.ts`) passe contre `memoryFs`, contre OPFS et contre l'IPC simulé. Les réglages sont identiques par construction : le même `schema.json` est généré depuis le même commit du moteur, et le même `project.json` est lu par les deux.

### 4.4 Les deux modèles d'aujourd'hui, et lequel gagne

**Recommandation.**
- **Conteneur :** le document glTF d'ADS gagne.
- **Modèle d'entité et API de script :** ceux d'ADS gagnent, enrichis de ce que le web fait mieux.
- **Réglages moteur, schéma généré et VFS :** ceux du web gagnent.

**Pourquoi le glTF d'ADS :**
1. C'est la décision de l'auteur, consignée dans `.claude/skills/rule-formats` d'ADS : « a studio document is written in a format other software already reads. An extension invented here is forbidden ». `.level.json` (devenu `.scene.json`) / `t3d-level` serait justement une extension inventée.
2. Le compilateur du moteur lit le glTF. Une scène en glTF, une fois la géométrie cuite (`sceneExport.ts` d'ADS), peut donc passer au compilateur pour la partition, le HLOD et le lightmap volumétrique (§2.3). Il n'y a pas de second format à convertir.
3. Le mécanisme est déjà prouvé : l'état est copié **tel quel** dans `scenes[0].extras.aidesktopstudio`, avec refus d'enregistrer un fichier « enrichi ».

**Pourquoi le modèle et l'API d'ADS :**
- 18 composants en JSON pur avec leurs systèmes, au lieu de 3.
- Un bac à sable QuickJS avec budget de 4 ms par image.
- Un pas fixe déterministe, des cartes d'entrées et la manette.
- Un ensemble déjà mesuré par 440 scénarios de banc.

**Ce que le web apporte et qu'il faut garder :**
- `tags` ;
- `engine: { object, material, light, physics }`, c'est-à-dire les champs moteur par leur nom, vérifiés contre `schema.json` (règle 7) ;
- `EngineSettings` aux portées projet et scène ;
- ~~les dossiers `Content/` comme l'éditeur de référence~~ : abandonnés, l'éditeur a pris la disposition d'ADS (dossiers de rôle à la racine, aux noms de `DEFAULT_ROLE_PATHS`, trouvés par le marqueur `.ai-desktop-studio-role`), et migre les anciens projets à l'ouverture ;
- `unavailable()` et le risque sur chaque action ;
- l'acteur `playerStart`, qui devient un composant.

**À trancher par l'auteur.**
- **Unités d'angle.** ADS travaille en radians (`Transform`, `Self.turnTo`), le web en degrés. Je recommande les **degrés aux frontières** (Details, MCP, scripts), comme l'éditeur de référence, et moins d'erreurs d'agents, avec les **radians en interne**. Cela demande un codemod des scripts d'ADS.
- **Vecteurs.** `{x,y,z}` (ADS) ou tuples (web). Je recommande `{x,y,z}`.

#### Correspondance du modèle de scène

| Concept | ADS `SceneNode` (`sceneState.ts`) | Web `Actor` (`model/level.ts`) | Modèle unifié |
|---|---|---|---|
| Identité | `id`, `name` | `id`, `name` | identique |
| Hiérarchie | `parentId`, liste plate ; `attach.socket` | `parentId`, liste plate, parents d'abord | `parentId` + `attach.socket` |
| Visibilité | `visible` | `visible` | identique |
| Transform | `{position, rotation, scale}` en `{x,y,z}`, rotation Euler en radians | tuples `[x,y,z]`, degrés XYZ | `{x,y,z}`, unité à trancher |
| Ombres | `castShadow`, `receiveShadow` | `castShadow` (mesh, light) | `castShadow` ; `receiveShadow` n'est pas un champ moteur (à vérifier), il est abandonné ou remplacé par `engine.object` |
| Étiquettes | — | `tags[]` | `tags[]` |
| Sorte | `type` : mesh, light, model, sprite, text, carved, group, camera, path | `kind` : mesh, light, camera, group, playerStart, trigger, model | `type` d'ADS ; `playerStart` → `group` + `Player` ; `trigger` → `Trigger` + `Collider` box |
| Primitive | `geometry: GeometryDescriptor` (16 sortes) | `shape` (7) + `size{}` | `GeometryDescriptor` (correspond à `geometry.*` ; les polyèdres → `geometry.polyhedron`, à vérifier) |
| Matériau | `{kind:'standard', color|null, roughness, metalness, tilesPerMetre}` + 7 cartes `TextureRef` + `.mtlx` | `{color, roughness, metalness, emissive, emissiveIntensity, opacity, map}` | ADS + `emissive*` et `opacity` du web + `kind` (`standard|physical|unlit|graph`) + `engine.material` |
| Lumière | 5 sortes, `target` en point, `penumbra`, `decay` | `light`, `color`, `intensity`, `distance`, `angle` ; cible = -Z | ADS + `rectArea`, `probe`. Cible : le -Z du web (une rotation, pas un point fantôme), à trancher |
| Caméra | `{fov, near, far, post?}` | `{fov, main}` | ADS + `main` ; `post` → effets moteur |
| Modèle | `ModelRef {assetId, clips, lanes, animation, dress, materialDocumentId}` | `source` (chemin d'un `manifest.json`) | `ModelRef` dont l'asset est la **source** (glTF, FBX) ; le manifeste compilé est un cache résolu par la chaîne d'import |
| Composants | `{type, …champs}[]` (18 types, un par type, à vérifier) | `{id, type, enabled, props}[]` (script, rotator, oscillator) | Les 18 types d'ADS + `id` et `enabled` du web (plusieurs scripts par nœud) ; `rotator` → `Spin`, `oscillator` → `Movement` |
| Physique | composants `Collider`, `RigidBody` | `physics` (none, static, dynamic, kinematic), `mass` | composants d'ADS, traduits en `mesh.physics` du moteur + `engine.physics` |
| Champs moteur | — | `engine{object, material, light, physics}` | gardés (web) |
| Optimisation | `optimization {mode, groupId}`, `instances` | — | à revoir : le moteur instancie lui-même ; à traduire en `objectSettings` du compilateur |
| CSG, sprite, texte, rail | `carved`, `sprite`, `text`, `path` | — | gardés (le texte attend le moteur) |

| Monde | ADS `SceneWorld` | Web `LevelSettings` | Unifié, sur l'API moteur |
|---|---|---|---|
| Moteur de rendu | `engine: 'gl'|'gpu'` | implicite | `'trillion3d'` ; `gl`/`gpu` lus en migration |
| Ciel et environnement | `environment` (studio, skybox, sky) + `envIntensity`, `envRotation` | `sky` (les parties du module) + `skybox` (chemin d'un ciel, d'une image ou d'une vidéo à 360°) | forme de `scene.sky`, et `skybox` à côté : la lumière du ciel prend le cube de l'image (`runtime/sky/levelSky.ts`). Reste d'ADS : `envIntensity` et `envRotation` propres à la scène, le flou du fond |
| Fond | `background` (environment avec flou, color, transparent) | `background` (couleur) | forme d'ADS |
| Brouillard | `fog` : linear ou exp2 (three) | — | `sky.heightFog` (+ `volumetric`) du moteur ; linear et exp2 disparaissent |
| Tonemapping, exposition | 6 valeurs three, `exposure` | — | `world.toneMapping`, `world.exposure`, `colorGrading` |
| Sol | `ground` | — | devient un nœud plan |
| Jeu | `play {camera, eyeHeight, moveSpeed, gravity}` | `gravity`, `player {walkSpeed, jumpSpeed, jumps}`, `killZ` | fusion des deux ; `gravity` → `world.physics.gravity` |
| Post-process | `post: PostStack` (31 effets three) | familles dans `engine` | `world.effects` + familles ; les effets sans équivalent (glitch, crt, vhs, kuwahara, pixelate…) → matériaux post-process (`material.postProcess`), à vérifier un par un |
| Calques | `layers` : relief, scatter | — | gardés ; rendu moteur à venir |
| Réglages moteur | — | `engine: {values, quality, physics}` | gardés (web) |
| Timeline | `SceneState.animation` | — | gardée (ADS) |
| Projet | `game.json` (`GameManifest` : scènes, `entryScene`, prefabs) | `.project.json` (`startLevel`, `engine`, `compiler`, `editor`) | un seul `project.json` : `startLevel` = `entryScene`, + prefabs, + réglages moteur et compilateur ; dossiers de rôle d'ADS à la racine (déjà communs) |

#### Correspondance des API de script (web `@game` → unifié, base ADS `@studio`)

| Web `runtime/game.d.ts` | ADS `src/game/api/studio.d.ts` | Unifié |
|---|---|---|
| `defineScript({ props, onStart, onUpdate, onTriggerEnter, onTriggerLeave, onCollision, onDestroy })` | `+ onCreate, onLateUpdate, onMessage, onAnimationEvent, onTriggerExit` | ADS ; `onTriggerLeave` → `onTriggerExit` |
| hooks `(self, game, dt)`, `game` en argument | `(self, ctx, dt)`, `game` en global | ADS |
| `self.id`, `name`, `tags`, `props`, `alive` | `self.id`, `name`, `props` | ADS + `tags`, `alive` |
| `getPosition`, `setPosition`, `move` | `position` (lecture), `placeAt`, `moveBy` | ADS |
| `getRotation`, `setRotation`, `rotate` (degrés) | `rotation`, `turnTo` (radians) | ADS + `turnBy` ; unité à trancher |
| `getScale`, `setScale` | — | ajouter l'intention `scaleTo` |
| `lookAt(x,y,z)` | composant `LookAt` | ajouter `self.lookAt` (intention) |
| `visible` | — | ajouter l'intention `visible` |
| `setColor(hex)` | — | `self.material.set(field, value)`, champ moteur nommé (règle 7) |
| `distanceTo(other?)` | — | ajouter (calcul pur dans le bac à sable) |
| `impulse(x,y,z)`, `getVelocity`, `setVelocity` | — (forces internes au port) | ajouter les intentions `impulse` et `velocity` → `ObjectPhysics.applyImpulse` / `velocity` ; la vitesse lue vient du frame |
| `hasTag(tag)` | `has(componentType)`, `get`, `set` | les deux |
| `destroy()` | `destroy()` | identique |
| `object` (objet moteur) | — | **supprimé** : impossible dans un bac à sable, et c'est un second mécanisme |
| — | `walk`, `jump`, `look`, `drive`, `fly` | gardés |
| — | `say(name, payload)`, `anim.{state, time, set, play, stop}` | gardés |
| `game.time` | `ctx.tick`, `ctx.dt` | + `ctx.time` |
| `input.down`, `pressed`, `released`, `axis(neg, pos)`, `mouseDown`, `mousePressed` | `ctx.input.down`, `pressed`, `released`, `button(id)`, `axis(id)`, `axis2`, `bindings`, `gamepads`, `pointer` | ADS ; `axis(neg, pos)` devient une action de carte d'entrées |
| `ui.text(id, text, anchor)`, `message`, `clear` | — (les `.ui.json` n'ont pas d'API de script) | ajouter `game.ui.open(doc)`, `close`, `set(element, prop, value)` ; `text` et `message` deviennent des raccourcis vers un document HUD |
| `game.player` (`exists`, `getPosition`, `setPosition`, `respawn`) | composant `Player` + possession | entité portant `Player` ; ajouter `respawn` |
| `game.state` (partagé) | `game.scene.keep`, `kept` | ADS (survit au changement de scène) |
| `find(name)`, `findAll(tag)` | — | ajouter (poignées lues dans le frame) |
| `spawn(shape, options)` | `spawn(name, at?)` (prefab) | ADS + options `{ transform, components }` |
| `log(...)` | `log.info`, `warn`, `error` | ADS |
| `emit`, `on` | `events.emit` + `onMessage` | ADS |
| `restart()` | `scene.load(nom)` | ajouter le raccourci `restart` |
| `after(seconds, cb)` | — | ajouter des minuteurs côté kernel |
| `world`, `engine` | — | **supprimés** |
| — | `random`, `ai`, `input.pushContext`, `rebind`, `reset` | gardés |

#### Registres d'actions

| | ADS | Web | Unifié |
|---|---|---|---|
| Volume | 310 noms (`assistantActionNames.ts`), banc de 440 scénarios | 66 actions | ADS + familles `engine.*`, `files.*`, `viewport.*` du web |
| Entrée | `ActionField[]`, partagé avec l'inspecteur et les composants | zod, puis `z.toJSONSchema` | `ActionField` (une déclaration sert le formulaire, MCP, la validation et Monaco) ; zod garde ce qu'il valide en interne |
| Effet | `commitment` (none, files, asset, remote, studio, credits), `reach` | `risk` (read, edit, files, destructive) + annotations MCP | les deux : `commitment` pour la confirmation, `risk` → `readOnlyHint` et `destructiveHint` |
| Disponibilité | `requires` | `unavailable()` → raison en anglais | `unavailable()` |
| Exécution | `runConfirmedAction` dans la fenêtre | `runAction`, qui ne jette jamais | une seule porte, qui ne jette jamais |

### 4.5 Les points durs de la parité

1. **La compilation sur le web.** Le compilateur est natif (Rust) et n'existe pas en WASM (rapport moteur §15). Un éditeur web hébergé, sans pont Node local, ne peut donc pas importer de modèle. Deux voies :
   - un service de cuisson distant derrière la même interface `compiler` ;
   - une issue moteur pour une cible WASM du compilateur, au moins pour glTF.
   
   À trancher. En attendant, la parité exige le pont local (`pnpm bridge`).
2. **La physique.** ADS embarque son propre Jolt (`vendor/jolt-physics`, `host/joltPhysics*.ts`). Sur Trillion3D, ce serait un second Jolt à côté de celui du moteur (`packages/physics-jolt-wasm`), donc un défaut au sens de la règle 7. Le `PhysicsPort` doit être réimplémenté sur `mesh.physics`, `joint`, `vehicle`, `world.raycast` et les événements `contact`, `enter`, `leave`. Il manque au moteur les forces, les couples et les PNJ (§3).
3. **Le post-process d'ADS** compte 31 effets three. Seuls bloom, DOF, motion blur, outline, vignette, grain, aberration chromatique, AO et étalonnage ont un équivalent moteur. Les autres deviennent des matériaux post-process ou disparaissent.

### 4.6 La migration three.js → Trillion3D du rendu d'ADS

**Le terrain est favorable :**
- `src/game` n'importe pas three (sauf un test) ;
- le rendu passe par 3 ports étroits : `RenderPort {place, veil, view}`, `AnimationPort`, `UiRenderPort` ;
- `SceneWorld.engine` prévoit déjà plusieurs moteurs, avec la couture `engines/render/renderDriver.ts`.

**Le poids :** environ 400 fichiers importent three, dont 122 à 250 dans `engines/scene` (le chiffre dépend de ce qu'on compte, tests compris ou non).

`docs/sdk/migration-from-threejs.md` le dit clairement : aucun adaptateur, il faut réécrire avec les familles. La bonne nouvelle est que les noms sont proches : `geometry.box`, `material.meshStandard`, `light.directional`, `animation.createMixer`, `world.effects`, `controls.transform`, `world.raycast`.

**Les ruptures :**
- pas de `GLTFLoader` : tout passe par le compilateur, puis `scene.load(manifest)` ;
- pas d'`InstancedMesh`, de `LOD` ni de `ShaderMaterial` ;
- pas de `crossFade` ;
- WebGPU obligatoire.

**L'ordre recommandé :**
1. le runtime de jeu (adaptateurs dans `t3d-game/trillion3d`) ;
2. le viewport de scène, remplacé par `t3d-editor`, plutôt que porté fichier par fichier ;
3. les surfaces restantes : skybox, aperçu de matériau, personnage et retarget, CSG, postfx. three reste pour elles tant qu'elles ne sont pas portées, mais aucune nouvelle scène n'est créée en `gl` ou `gpu`.

Le document ciel est porté côté web (novembre 2026) : mêmes sections et même fichier `.gltf` qu'ADS, un `Dusk.gltf` s'ouvre et s'enregistre des deux côtés, le rendu passant par le moteur (`features/skybox/`, `runtime/sky/`). Une scène suit un ciel depuis (`LevelSettings.skybox`, l'environnement `sky` d'ADS, ou `skybox` pour une image seule), dans la vue, en Play et à l'export, en direct depuis l'onglet du ciel. Le dôme reste un maillage ordinaire : ce qu'il lui manque est dans `ecarts-moteur.md`, « Une image de ciel à côté du module ».

---

## 5. Plan par étapes

Chaque étape tient dans une session d'agent. L'ordre donne d'abord un jeu de qualité dans l'éditeur web (déjà sur Trillion3D), puis le socle partagé, puis la parité bureau, puis le moteur.

**Décisions à prendre d'abord (l'auteur, pas un agent) :**
- **P1** : glTF comme conteneur des scènes.
- **P2** : degrés ou radians aux frontières.
- **P3** : licences de `t3d-format` et `t3d-game`.
- **P4** : un monorepo `studio-kit` ou des `packages/` dans un dépôt existant.
- **P5** : compilation sur le web (service distant ou WASM).

### Phase A — Un jeu de qualité dans l'éditeur web, vite

| # | Étape | Critères d'acceptation |
|---|---|---|
| A1 | Section **Engine** de Details (object, material, light, body) par `SchemaForm` ; schéma de matériau par sorte (`meshPhysical`) et choix de la sorte dans `MaterialDesc` (corrige D1 et D2) | `transmission` et `clearcoat` se règlent dans l'interface et par MCP ; annuler (⌘Z) les défait ; test de `engine.setActorFields` avec un champ physique |
| A2 | Cartes PBR : `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `emissiveMap` + `tilesPerMetre`, aux noms d'ADS pour préparer la fusion | Un sol texturé PBR s'affiche identique dans l'éditeur, en Play et dans l'export ; l'export copie les textures |
| A3 | Ciel détaillé : `LevelSettings.sky` devient `boolean | SkyOptions`, appliqué à `scene.sky` (atmosphere, sun, skyLight, heightFog avec volumetric, clouds), section *World Settings > Sky* | Brouillard volumétrique et nuages visibles en Play ; `level.updateSettings` les accepte ; une ancienne scène (`sky: true`) s'ouvre sans changement |
| A4 | Chaîne d'import : action `compile.model` (+ `compile.setDefaults`) par le pont ; un `.glb` ou `.fbx` déposé donne `Models/X/native/<scope>/manifest.json` puis un acteur `model` | Déposer un glb donne un modèle streamé ; progression dans l'Output Log ; annulation possible ; erreur claire sans pont |
| A5 | Animation des modèles : `ModelActor.animation {clip, loop, speed, playing}` via `animation.createMixer` et `clipAction` | Un personnage skinné importé joue son clip dans l'éditeur et en Play |
| A6 | Pile d'effets de la scène : passes `effect.bloom`, `depthOfField`, `motionBlur` avec leurs paramètres, plus `toneMapping`, `exposure`, `vignette`, `sharpness`, `quality.resolution` (D3) | Un DOF réglé par focale et ouverture se voit et s'enregistre ; actions MCP couvertes |
| A7 | Physique riche : forme, amortissement, profil de collision, matériaux physiques ; composant ou acteur `joint` (12 sortes) ; véhicule `vehicle.car` | Le template « physics » gagne une porte à charnière et une voiture conduite au clavier |
| A8 | Particules (`world.particles.add`) et eau (`world.physics.water`, `mesh.waves`) comme acteurs | Un feu et une mer avec flottaison dans un template |

### Phase B — Le socle partagé

| # | Étape | Critères d'acceptation |
|---|---|---|
| B1 | Extraire `@pasquelin/studio-ui` (59 composants + 3 CSS + tokens) ; ADS et le web l'importent | Plus aucune copie : un test refuse un fichier identique à un fichier du paquet ; les gates des deux dépôts sont vertes |
| B2 | `@pasquelin/t3d-host` : interfaces `FileSystem`, `url`, `compiler`, `mcp`, `dialogs` + test de contrat commun | Le test de contrat passe contre `memoryFs` et contre OPFS (web) |
| B3 | `@pasquelin/t3d-format` v0 : schémas unifiés (§4.4) + E/S glTF reprises de `gltfDocument.ts` ; lecteurs de migration ADS `.gltf` et web `t3d-level` v1 | Aller-retour sans perte sur les 11 templates d'ADS et les 5 du web ; refus d'enregistrer un fichier enrichi conservé ; aucune extension inventée |
| B4 | Extraire `src/game` d'ADS en `@pasquelin/t3d-game`, sans changer son comportement ; ADS le consomme | Les tests et benchs de `src/game` passent depuis le paquet ; `game-imports.test` garde l'absence de three |
| B5 | Adaptateurs Trillion3D, partie 1 : `RenderPort` et construction des nœuds (reprend `runtime/build.ts` et `levelSync.ts`), `UiRenderPort` DOM, `AssetPort` | Le template `basic` d'ADS se joue sur Trillion3D dans une page de test |
| B6 | Adaptateurs Trillion3D, partie 2 : `PhysicsPort` sur la physique du moteur (corps, `Trigger`, contacts, `cast` → `world.raycast`, véhicules → `vehicle.car`, personnage → contrôleur du moteur) ; liste des manques remontée en issues moteur | `firstPerson`, `thirdPerson` et `car` se jouent ; aucun import de `jolt-physics` d'ADS dans le chemin Trillion3D |
| B7 | Adaptateurs Trillion3D, partie 3 : `AnimationPort` sur `Mixer` et `Action` (poids pour les fondus) ; `AudioPort` WebAudio (spatial, bus) | Le personnage passe de la marche à la course en fondu ; un son 3D s'atténue avec la distance |
| B8 | Play et export de l'éditeur web sur `t3d-game` ; scripts en QuickJS ; ajouts du §4.4 dans `studio.d.ts` ; migration des scripts des 5 templates du web | Les 5 templates du web et les 11 d'ADS se jouent dans l'éditeur web ; `game.d.ts` supprimé ; un script en boucle infinie est désarmé sans geler la page |
| B9 | Éditeur web sur le modèle unifié : scènes en `.gltf`, Details et Outliner sur les nœuds, inspecteur des 18 composants tiré de `ComponentDescriptor.fields` | Un projet ADS s'ouvre dans l'éditeur web, et l'inverse |
| B10 | `@pasquelin/t3d-actions` : registre unifié (§4.4), familles scène, jeu, moteur et fichiers communes ; descripteurs MCP | La même liste d'outils est publiée par les deux hôtes (test d'instantané) ; le banc `scripts/banc` d'ADS tourne contre l'hôte web pour les actions communes |

### Phase C — La parité bureau

| # | Étape | Critères d'acceptation |
|---|---|---|
| C1 | `@pasquelin/t3d-editor` : l'éditeur web devient une bibliothèque `mountEditor(el, host)` ; l'application web n'est plus qu'un hôte mince | L'application web ne contient plus que `main.tsx` et l'hôte ; toutes les fonctions sont identiques |
| C2 | Hôte Electron dans ADS : `fs` par IPC, URLs par protocole, compilateur natif dans main (`trillion3d/node`), MCP par `main/mcp` ; espace de travail « Jeu 3D » d'ADS = `t3d-editor` | Un même projet s'ouvre dans les deux ; mêmes pages de Project Settings, même liste d'actions, mêmes résultats de Play |
| C3 | Retraite de three dans les scènes et le jeu d'ADS : `SceneWorld.engine = 'trillion3d'` par défaut, lecture des anciens `gl`/`gpu` en migration, suppression de `engines/scene` du chemin de jeu | Aucun import three dans les chemins scène et jeu (test d'imports) ; les anciens documents s'ouvrent |
| C4 | Portage des surfaces three restantes d'ADS (skybox, dont le document est déjà porté côté web, → `scene.sky`, aperçu de matériau, CSG, retarget) ou décision écrite de les garder | Liste à jour des fichiers three restants, chacun avec sa raison |
| C5 | Test de parité continu : mêmes scénarios, mêmes réglages (hachage de `schema.json` et du commit moteur) sur les deux hôtes | Une CI échoue si un hôte n'implémente pas une interface de `t3d-host` ou si les deux commits moteur diffèrent |

### Phase D — Moteur et runtime : les briques de jeu

Les issues moteur passent par `/t3d-writer`, une par sujet.

| # | Étape | Où | Critères d'acceptation |
|---|---|---|---|
| D1 | API publiques : forces et couples, vitesse angulaire, verrous d'axes, `overlap` typé, personnages multiples ; captures de réflexion, réflexions planaires, volumes de brouillard et volumes hétérogènes sur `World` | Moteur | Plus aucune fonction documentée en `explorer.*` seulement ; l'avion d'ADS vole sur Trillion3D |
| D2 | Animation : root motion, événements de clip, IK à plus de deux os, retargeting à la compilation | Moteur et compilateur | Un clip en `travel` déplace le personnage ; un événement atteint `onAnimationEvent` |
| D3 | Decals | Moteur | Un decal projeté suit la surface sous les lumières dynamiques |
| D4 | Terrain virtualisé et instances placées publiques (foliage) | Moteur | Un `ReliefLayer` d'ADS s'affiche et se heurte sur Trillion3D ; coût borné par la vue |
| D5 | Volumes post-process | Moteur | Entrer dans un volume change l'exposition avec un fondu et une priorité |
| D6 | Particules v2 : forces, collisions, flipbook, rubans, émetteur attaché | Moteur, puis éditeur | Fumée texturée attachée à un véhicule |
| D7 | Texte SDF (UI dans le monde, texte 3D) | Moteur | Une étiquette dans le monde reste nette à toute distance |
| D8 | Navmesh : cuisson depuis les colliders, requêtes et agents | Runtime partagé (+ compilateur, à trancher) | Un PNJ `Follow` contourne un mur |
| D9 | Sauvegarde de partie, localisation, profils d'export (dont un paquet bureau) | Runtime et format partagés | Sauvegarder puis charger restaure positions et état ; un jeu bascule en anglais ou en français |
| D10 | Cuisson de la scène : export glTF cuit → compilateur (partition, HLOD, `lightmapBake`), bouton « Build » | Éditeur partagé | Une scène de 1 km se streame par cellules ; le lightmap volumétrique est lu en Play |

**Ce qui donne le plus vite un jeu de qualité :** A1 à A5 (environ 5 sessions), puis B4 à B8 (environ 5 sessions). L'utilisateur obtient alors, sur Trillion3D, le framework complet d'ADS (18 composants, cartes d'entrées, manette, graphes d'animation, UI) dans l'éditeur web, avec les modèles importés et animés.

---

## Annexe : chiffres et fichiers de référence

| Mesure | Valeur | Source |
|---|---|---|
| Familles et réglages moteur | 52 et 1820 (1838 propriétés de schéma) | `public/engine/schema.json`, `sdk-core/src/llm/explorerOptionsSchema.ts` |
| Champs d'objets moteur dans le schéma | material 47, light 103, object 28, body 8, physicsWorld 3 | `schema.json` → `objects` |
| Vues de diagnostic | 83 | `sdk-core/src/diagnostic/views.ts` |
| Outils LLM du moteur | 59 | `sdk-core/src/llm/runtimeToolsSchema.ts` |
| Actions de l'éditeur web | 66 | `src/features/*/actions.ts`, `content/file*Actions.ts` |
| Actions d'ADS | 310 noms, 440 scénarios de banc | `shared/domain/assistantActionNames.ts`, `.claude/skills/rule-mcp` |
| Composants ADS et web | 18 et 3 | `shared/domain/component.ts`, `model/level.ts` |
| Fichiers ADS important three | environ 400 (dont `engines/scene`) ; 0 dans `src/game` (hors un test), `src/shared` et `src/main` | grep `from 'three` |
| Interface copiée d'ADS vers le web | 59 fichiers, diff nul (`Tree.tsx`, `NumberField.tsx`, `styles.ts`, `panelStyles.ts`, `index-foundation.css`…) | `diff` |
| Moteur épinglé par l'éditeur | `0703b4de` (= HEAD du moteur le 5 novembre 2026) | `package.json` → `trillion3d.commit` |
