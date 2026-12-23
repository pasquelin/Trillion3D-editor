# Architecture

## Le principe

Le document est la vérité : une scène est un fichier JSON (`.scene.json`) validé par zod
(`src/model/level.ts`). La scène du moteur n'en est qu'une projection, refaite à chaque
changement (`src/runtime/levelSync.ts`). Toute modification passe par une **action** :

```
bouton, raccourci, menu, IA (MCP / WebMCP)
        │
        ▼
runAction(nom, entrée)  ── zod vérifie l'entrée ── journal (Journal de sortie, activité IA)
        │
        ▼
édition pure du document (src/model/edits.ts) ── historique (annuler / rétablir)
        │
        ▼
store zustand (src/stores/level.ts)
        │
        ├──► panneaux React (Outliner, Détails…)
        └──► viewport (src/engine/viewport.ts) ──► scène Trillion3D
```

Un glisser du gizmo donne une seule étape d'annulation : chaque pas porte le même identifiant
de geste, que l'historique fusionne.

## Les panneaux

Le cadre est `@pasquelin/panels` ; la liste des panneaux est `features/shell/panels.ts`
(`PANEL_SPECS`), le mécanisme d'ADS (`helpers/toolRegistry.ts`, `shared/domain/tool.ts`) :

- **Un panneau qu'on n'offre pas est un panneau qu'on ne déclare pas** : son icône quitte le rail,
  sa moitié retombe sur le panneau déclaré avant lui, et le reprend quand il revient.
- `modes` : les modes qui l'apportent (Paysage, Feuillage). `requires` : ce que l'onglet devant
  doit être, comme `ToolPlacement.requires` d'ADS — `levelDocument` (la scène ou une séquence ; pas
  d'onglet compte comme la scène), `outlinedDocument` (la scène ou une interface),
  `materialGraph` (une matière ou une fonction), `materialInstance`, `sequenceDocument` (l'onglet
  d'une séquence à l'écran, devant ou à côté de celui devant : l'éditeur de séquences). `meets` y répond
  depuis `panelStateOf()` : le genre de l'onglet devant (`useFrontDocument`), pour une matière son
  type une fois lu (une matière en cours de lecture compte comme une matière à graphe), et si
  l'onglet d'une séquence se voit (`sequenceTabSeen`).
- Un panneau peut être **placé deux fois** pour des onglets qui le veulent ailleurs : Détails est à
  droite sous l'Outliner, à gauche sous l'Aperçu d'une matière, en haut à gauche d'une instance.
  `panelsOffered` garde le premier placement que l'onglet satisfait ; `PANELS_ONCE` liste chaque
  panneau une fois (le menu Fenêtre). `panelRefusal` dit ce qu'attend un panneau absent : le menu
  Fenêtre le grise avec cette raison, `editor.showPanel` le refuse.
- Les **vues** du cadre (chacune garde ses panneaux ouverts, les largeurs sont partagées) : la vue
  `default` pour la scène et tout autre onglet, la vue `material` pour l'éditeur de matières,
  ouverte la première fois sur ses moitiés (`MATERIAL_OPEN`) avant que le cadre ne la règle contre
  les panneaux de la scène. `followDocuments` y suit l'onglet devant ; la vue agrandie (`maximize.ts`)
  passe par-dessus et rend, en sortant, celle de l'onglet devant (`enterDocumentView`).
- `followModes` lie un mode et ses panneaux, et ne quitte pas le mode quand c'est l'onglet devant
  qui les retire : le mode attend le retour de la scène.

## Les actions

`defineAction({ name, title, description, input, risk, run })` dans
`src/core/actions/registry.ts`. Le catalogue (`catalog.ts`) les enregistre par domaine :
éditeur, projet, scène (`level.*`), viewport, moteur, fichiers, code, jeu, export, compilation. La
description et le schéma zod (converti par `z.toJSONSchema`) deviennent l'outil MCP, sous le même
nom avec `_` à la place de `.`.

Le `risk` dit ce qu'une action peut faire :

- `read` : lit sans rien changer ;
- `edit` : modifie la scène ou le projet, et s'annule ;
- `files` : écrit des fichiers — et toute action qui prend `saveFirst` (`LeavingAnswer`,
  `UnsavedAnswer` de l'export), puisqu'elle peut enregistrer ou abandonner du travail ;
- `destructive` : supprime.

## Les Détails et l'historique d'annulation

- **Plusieurs acteurs** : les Détails écrivent sur l'ancre (le dernier acteur choisi) et sur les
  acteurs choisis de son genre (`features/details/detailsTargets.ts`), en un pas
  (`level.updateActor { ids }`, `engine.setActorFields { ids }`). La fusion par acteur se fait
  dans l'action, si bien qu'un agent obtient la même chose que le panneau. Les lignes moteur
  écrivent par les deux modes de l'action (`useEngineWrite`) : `set` (`values`) pose une valeur
  entière sur chacun (un Coller, un préréglage), `edit` (`patch`) ne pose que les clés touchées
  d'un champ structuré (une réponse de collision, une moitié de l'amortissement, un canal de
  lumière), fusionnées dans la valeur propre de chaque acteur (`model/engineFields.ts`, à partir
  du défaut du moteur quand l'acteur n'en a pas) : chacun les prend, même celui qui les avait
  déjà, et ce qui différait ailleurs entre eux reste à eux. Un champ où ils diffèrent dit
  « Valeurs multiples » (le `mixed` des champs) ; un champ que l'un d'eux n'a pas n'est pas
  dessiné. Des genres différents ne gardent que Transformation et Acteur.
- **Recherche** (`details.search`) : `components/propertyFilter.tsx`. Une ligne (`PropertyLine`)
  dont le nom ne contient pas les mots n'est pas dessinée, sauf sous une section dont le titre les
  contient (`PropertySection`) ; une section sans ligne dessinée est masquée par `:has` ; toute
  section s'ouvre pendant la recherche, et le corps est remonté sous une autre clé, si bien que les
  plis reviennent à leur défaut une fois la recherche effacée.
- **Historique d'annulation** : celui du document au premier plan — la scène, une matière, une
  interface, un système de particules, une séquence, une carte de commandes, un graphe
  d'animation, un son (`features/history/historySources.ts`, qui lit chacun par la même forme). Chaque
  pas est nommé d'après l'action qui l'a poussé (`actionInProgress` du registre : celle dont le
  `run` est en cours, sinon la dernière action d'édition qui attend sa réponse, pour un document
  écrit après la lecture de son fichier), un pas sans action (un glisser des poignées, un calque
  tracé sur la toile) d'après l'opération que dit son id (`stepFacts`), que `history.list` rend
  aussi. `history.list`, `history.undoTo` (un seul passage dans le store, quel que soit le nombre de
  pas franchis), `history.clear` (l'état modifié reste juste), chacune avec un `path` facultatif.

## Le moteur

- **Version figée** : le commit de `package.json` (`trillion3d.commit`). `pnpm engine` récupère
  les sources et génère les types.
- **Bundle d'exécution** : `public/engine/engine.js`, chargé à la demande.
- **Compilateur de la page** : `scripts/engine-compiler.ts` publie à côté de lui
  `trillion3d-compiler.wasm` et ses deux workers, après avoir vérifié que le module vient bien du
  commit épinglé (son `implementationHash` refait depuis les sources qu'il dit avoir hachées).
  `src/features/compile/compileRoute.ts` choisit la page ou le pont, `pageCompile.ts` appelle
  `prepareInBrowser` et `listNodesInBrowser`, `jobs.ts` lit la source, écrit le dossier compilé
  et suit le travail. Dans la page, les compilations passent une à une, chacune prenant tous les
  cœurs et jusqu'à 3,5 Go : deux à la fois pourraient faire tomber l'onglet, son travail perdu.
  Celles des modèles, et les listes de nœuds, passent devant les HLOD de scène qui attendent leur
  tour (`inPageTurn`) ; celle qui tourne va à son terme, si bien qu'un modèle peut attendre derrière
  un HLOD en calcul, parfois une demi-heure. `sourceObjects.ts` montre les nœuds de toute source
  (glTF, FBX, OBJ, USD, `.blend`) tels que le compilateur les publie, et passe la conversion à la
  compilation suivante.
- **Schéma** : `public/engine/schema.json` est généré depuis les tables du moteur
  (`scripts/engine-schema.ts`). Il couvre 52 familles et plus de 1 800 réglages, la qualité,
  83 vues de diagnostic, les champs des matériaux, des lumières, des objets et des corps
  physiques, les cinq parties du ciel et les options du compilateur. Les formulaires
  (`SchemaForm`, `SettingSchemaList`) et l'action `engine.schema` lisent ce fichier. Les phrases
  anglaises des champs sont à part (`schema-descriptions.json`, 3/4 du poids) : le démarrage s'en
  passe, le premier formulaire qui dessine un champ et `engine.schema` les chargent
  (`loadEngineDescriptions`). Chaque nombre porte l'unité que le moteur publie (`unit` : son
  `@unit`, ou ses tables des réglages et du ciel) ; un formulaire montre et prend en degrés un
  angle compté en radians.
- **Application des réglages** : `src/engine/engineSettings.ts` fusionne le projet et la scène,
  puis écrit chaque famille par `world.<membre> = { champ: valeur }`.

## Les modules

Les fonctions du moteur sont des **modules**, chacun allumé ou éteint pour tout un projet. Le moteur
en déclare la liste : `schema.json` porte `modules` (nom, phrase, `requires`), que lit
`src/engine/engineSchema.ts`. Aucune liste de modules n'est écrite à la main dans l'éditeur.
Aujourd'hui le moteur en liste cinq : le ciel, les statistiques, la physique, les particules et le
paysage. L'éditeur suit déjà, par leur nom, quatre autres que le moteur ne liste pas encore :
l'animation (« Animation »), l'audio (« Audio »), les effets d'image (« Effets d’image ») et le
feuillage (« Feuillage »). La fenêtre Modules ne montre un module que lorsque le schéma du moteur
le liste, et `modules.set` refuse un nom que le moteur n'a pas : tant que ce n'est pas le cas, ces
quatre-là ne s'éteignent pas depuis l'éditeur et leurs surfaces restent offertes.

- **Où vit l'état.** `Project.modules` (`src/model/project.ts`, écrit dans `.project.json` par
  `updateProject`) : un nom à `false` est un module éteint ; un nom absent est allumé, et seul un
  « éteint » s'écrit (`withModuleWords` retire le mot d'un module rallumé, et le champ disparaît
  quand il est vide). Un projet qui n'en nomme aucun fait tourner tous les modules. La règle est
  dans `src/engine/projectModules.ts`, en un seul prédicat : `moduleOn(modules, nom)`, vrai pour un
  nom absent et pour `undefined` (une surface sans module est toujours allumée). `openProjectModules.ts`
  le lit dans le store du projet (`projectModules()`, et pour un composant `useProjectModules`,
  `useModuleOn`). « Allumé » est la permission du projet, pas un démarrage : le module tourne là où
  quelque chose l'allume (le ciel d'une scène, la physique du jeu, la surimpression des
  statistiques), comme le moteur le décide.
- **Dépendances et usage.** `moduleSwitch.ts` lit `requires` dans la table du moteur : allumer un
  module allume ceux qu'il demande ; l'éteindre éteint, une fois demandé, ceux qui le demandent et
  sont encore allumés (`dependents`). `moduleUsage.ts` compte, sur toutes les scènes du projet
  (celle d'ouvert comme elle est, modifications non enregistrées comprises, les autres telles que
  le disque les tient) et sur les fichiers, ce que le projet fait d'un module (`MODULE_USAGE`) :
  pour la physique, `bodies`, `constraints`, `machines`, `ragdolls`, `ragdollAssets` et
  `characters` (les Départs du joueur, dont le personnage reste immobile sans elle) ; pour le ciel,
  `skies` (les scènes sous un ciel), `hungSkies` (celles qui ont un ciel accroché) et `skyFiles`
  (les fichiers ciel) ; pour les particules, `effects` (les acteurs effet de particules, sur toutes
  les scènes) et `particleSystems` (les fichiers) ; pour le paysage, `landscapes`, `scatters` et
  `grass` (les scènes qui ont un relief, une dispersion, de l'herbe) ; pour l'animation,
  `sequencePlayers` (les scènes avec un Lecteur de séquence), `sequences`, `animatedModels` (les
  modèles qui jouent un mouvement ou un graphe, ceux des scènes et ceux des avatars), `animationGraphs`, `motions` (les fichiers de
  mouvement du dossier des animations) et `filmCameras` (les caméras à objectif de cinéma) ; pour
  l'audio, `ambientSounds`, `audioVolumes` et `soundFiles` (les sons d'une séquence ne sont pas
  comptés : le décompte ne lit aucun fichier de séquence) ; pour le brouillard, `fogSpheres` ; pour
  les réflexions planes, `mirrors` ; pour les captures de réflexion, `cubeCaptures` ;
  pour l'eau, `waters` et `waterExclusions` ; pour
  les effets d'image, `bloomScenes`, `blurScenes` et `focusScenes` (les scènes qui règlent un halo,
  un flou de mouvement, une profondeur de champ) et `focusCameras` (les
  caméras qui font le point) ; pour le feuillage, `plantedScenes` (les scènes avec au moins une
  instance posée), `unplantedScenes` (celles sans rien de posé qui gardent un type, un volume
  procédural ou un volume bloquant) et `foliageTypes` (les fichiers de type de feuillage). Un
  module sans entrée n'a aucun usage connu : il s'éteint sans question.
- **Comment un monde suit.** Le « éteint » du projet s'écrit comme **le mot de l'éditeur** sur
  chaque monde du moteur (`world.modules.editor.set(nom, false)`, `.clear(nom)` quand il est
  rallumé), qui l'emporte sur celui de la page, de la qualité et de la scène : un script de jeu, la
  surimpression des statistiques ou un aperçu qui écrit le mot de la page ne rallume rien, et ce mot
  reste dessous, vivant dès que celui de l'éditeur est retiré. `applyProjectModules(monde, modules,
avant)` n'écrit que ce qui a changé depuis `avant`, puis redessine le monde (`invalidate`) ; un
  nom que le moteur de ce monde ne liste pas est laissé au projet. `followProjectModules(monde, {
appliqué, garde })` l'applique tout de suite puis à chaque changement du store (un autre projet
  ouvert compris), et rend la fonction qui arrête. `garde` (`keeps`) nomme les modules que le décor
  d'un monde exige quoi qu'en dise le projet : les instruments de l'éditeur gardent le ciel, leur
  lumière d'atelier, soit le monde des captures (`captureStage.ts`, qui garde aussi les particules :
  la vignette d'un fichier de particules se dessine toujours, `keeps: ['sky', 'particles']`) et
  l'aperçu d'un matériau (`materialPreview.ts`, par l'option `keeps` de `previewStage.ts`).
  `keepsParts` (`KeptParts`) nomme, par module, les parties qu'un monde garde quand le projet éteint
  le module, les autres parties suivant le projet : `applyProjectModules(monde, modules, avant,
gardées)` écrit alors le mot de l'éditeur comme un module allumé dont les autres parties sont à
  `false` (`{ bloom: false, … }`, `offWord`), non comme un module à `false`. La vue d'édition garde
  ainsi la partie `outline` des effets (`followProjectModules(monde, { keepsParts: { effects:
['outline'] } })`, `viewport.ts`) : projet sans effets d'image, elle ne dessine ni halo, ni
  profondeur de champ, ni flou de mouvement, mais le contour de la sélection reste. Tout autre monde
  suit tous les modules, sans rien garder : les autres aperçus d'assets (`previewStage.ts` :
  particules, ressource physique, onglet ciel), le jeu lancé dans l'éditeur (`usePlayGame.ts`, qui
  passe le mot déjà donné à la création) et le lecteur autonome (`src/runtime/game.ts`, qui applique
  le mot avant tout script). Un projet sans physique crée son monde sans l'option `physics`
  (`gameSettings.ts`), si bien que le moteur n'en charge pas le code ; `game.ts` dit alors que le
  jeu en a une (`world.physics.enabled`, son mot gardé sous celui de l'éditeur) : une partie qui
  voit le module rallumé simule de nouveau. Un jeu exporté n'exécute pas un module éteint et ne va
  jamais chercher le code que le moteur charge à la demande, et l'export ne l'emporte pas : le build
  du moteur écrit `public/engine/modules.json` (`scripts/build-engine.ts`), qui liste les fichiers
  que seuls des modules demandent, chacun avec les modules qui le demandent ; `buildGame` lit le
  manifeste une seule fois, puis `engineFilesOf` (`features/export/engineFiles.ts`) écarte du
  dossier `engine/` chaque fichier dont tous les demandeurs sont éteints dans le projet et qu'aucun
  module resté allumé ne demande à son tour (`requires`), cartes de sources comprises. Un projet qui
  n'éteint rien emporte tout ; un jeu sans physique est plus léger de son worker et de son
  WebAssembly. Le manifeste emporté est celui qui a décidé des fichiers : un module éteint pendant
  l'export n'y change rien.
- **Ce qu'un monde fait d'un module éteint.** Les particules : la vue ne joue aucun effet
  (`features/particles/viewportEffects.ts`) tant que le module est éteint. Ce qu'un monde
  construit d'une scène se décide en UN endroit, `sceneBuilt(niveau, modules)`
  (`src/model/sceneBuilt.ts`), qui enchaîne les décisions des modules — le paysage, le feuillage
  posé, l'animation, chacune dans son fichier — et rend le même objet pour la même scène sous les
  mêmes mots (un monde à qui l'on redit la même scène ne reconstruit rien). La vue l'appelle
  (`syncLevel`, `viewport.ts`, qui reconstruit ou lâche aussitôt qu'un module change ;
  `syncWorldViews` et les mouvements joués dans la vue lisent le même objet), le jeu lancé et le
  jeu exporté aussi (`playedLevel`, `src/runtime/gameSettings.ts`, qui lit le mot du projet à
  chaque scène où le jeu entre : `GameOptions.modules`, `src/runtime/game.ts`), ainsi que le
  contrôle de la carte et le panneau Problèmes. Un module de plus y entre en une ligne
  (`SCENE_DECISIONS`). La décision du paysage est `landscapeBuilt(niveau, modules)`
  (`src/model/landscapeModule.ts`) : elle rend la scène sans son paysage (`world`, `landscape`,
  `foliage.grass`). Le document n'est jamais touché : tout reste enregistré et revient
  avec le module. Un jeu joué sans paysage joue une scène sans paysage : rien n'est demandé au
  moteur, `game.surfaceAt` ne lit rien, et un Départ du joueur au-dessus d'un terrain est dit se
  tenir au-dessus de rien. L'herbe est la part du paysage : `foliage.addGrass`, `updateGrass` et
  `removeGrass` refusent, la section Herbe du panneau Feuillage et la section « Couches du
  terrain » d'un type sont cachées, et `foliage.fill` sur un terrain refuse (dans la vue, aucun
  terrain n'est construit : un clic de Remplir n'en touche aucun ; sur une boîte ou un plan, il
  marche). Ce qui juge ou refait pousser le
  feuillage déjà posé contre le sol — Réappliquer, Resimuler, Sélectionner les invalides, Poser au
  sol — refuse tant que la scène tient un terrain (`groundJudgedModules`, `foliageStore.ts`) : rien
  de ce qui est posé sur le terrain n'est retiré. Les drapeaux de Réappliquer, les filtres du
  pinceau et les champs de placement d'un type qui ne lisent que le terrain sont d'une seule
  table, `FOLIAGE_MODULES` (`foliageStore.ts`), lue par le panneau, par les actions et par le coup
  de pinceau ; le sol que rend `groundNow` laisse ces règles sans effet (`unruled`) tant qu'aucun
  terrain n'est construit, le type gardant ses données. Tant que le feuillage est allumé, le reste
  du mode Feuillage demeure ; son extinction est dite plus bas.

  Le feuillage posé a lui aussi une seule décision, `foliageBuilt(niveau, modules)`
  (`src/model/foliageModule.ts`), qui s'appuie sur `foliageShown(feuillage, modules)` : feuillage
  éteint, la scène n'a plus ni type, ni instance, ni volume de pousse ni volume bloquant (l'herbe,
  elle, est celle du paysage et reste). Aucune instance n'est dessinée ni demandée au moteur,
  aucun volume n'est tracé, aucun modèle de type n'est lu. Elle est la deuxième de la chaîne de
  `sceneBuilt` : la vue, le jeu lancé, le jeu exporté et le contrôle de la carte la suivent par
  là, et la liste des fichiers que cite le contrôle ne compte plus les modèles des types.
  Le mode Feuillage n'est offert que tant que le feuillage **ou** le paysage est allumé
  (`FOLIAGE_MODE = ['foliage', 'terrain']`, `foliageModule.ts`) : sa liste (`foliage.list`) rend
  l'herbe seule quand le feuillage est éteint, et refuse quand les deux le sont.

  L'animation a la sienne, `animationBuilt(niveau, modules)` (`src/model/animationModule.ts`) :
  animation éteinte, la scène est immobile — aucun modèle ne joue de mouvement ni de graphe
  (`animation`, `animator`), aucune caméra n'est la caméra de cinéma du moteur (`cine`, avec sa mise
  au point et son plan de mise au point : elle se dessine par son seul angle de vue), aucun Lecteur
  de séquence ne joue sa séquence —, et rien de tout cela n'est demandé au moteur ni lu dans un
  fichier. La scène enregistrée garde tout. Troisième de la chaîne de `sceneBuilt`, elle
  s'applique à la vue (les plans de mise au point suivent la même scène), au jeu lancé et au jeu
  exporté — où `game.ts` l'applique une fois de plus, seule, aux acteurs de l'avatar, lus dans leur
  fichier une fois la scène construite —, au contrôle de la carte (qui ne lit
  plus un mouvement, un objectif ni une séquence, ne vérifie plus le « Ensuite » des évènements et
  laisse de côté les clics qui jouent une séquence). `actorBuilt(acteur, modules)` rend un acteur
  ainsi pour Détails, et `animationPlayed(modules)` dit seulement si le monde joue de l'animation.
  La caméra de cinéma n'est plus chargée avec le moteur : `loadFilmCamera(moteur)` (`loadEngine.ts`)
  la demande à part, une seule fois, et une seule fonction décide de la demander,
  `filmCameraFor(moteur, modules)` (`lens.ts`) : seulement si le projet garde l'animation. La
  partie l'attend à l'entrée de chaque scène (`game.ts`, avec les modules d'alors), seule, en jeu
  comme dans le jeu exporté : un jeu sans animation ne télécharge pas ce code. `filmCameraAsked`
  (`openProjectModules.ts`) la demande pour le projet ouvert — la vue à sa création, à chaque
  changement de modules et, tant qu'elle n'est pas arrivée, à chaque synchronisation, si bien
  qu'un échec se rattrape —, et les actions qui lisent un objectif sur le papier
  (`levelSequence.create`, `.fields`, `.addKey`, `.updateSpawn`) l'attendent d'abord
  (`filmCameraIn`). Son
  export l'emporte pourtant toujours — le moteur ne déclare aucun fichier pour l'animation, ses
  fabriques ne nommant aucun monde (`module-files.ts` du moteur). Pour les scripts, une
  partie sans animation ne lit aucun fichier de séquence (`readSequences`, `keptOnce`, `game.ts`) et
  la session reçoit `sequences: null` : `stillSequences` (`src/runtime/sequences.ts`) répond une
  poignée immobile à tout nom (`game.sequence`, `game.playSequence`, un bouton, la fin d'une
  séquence), la même pour un nom — jamais `null`, rien de jeté ni de journalisé, `loop` gardé tel
  qu'écrit —, et rien n'attend pour toujours un module éteint : jouée, lancée ou passée, elle finit
  à l'étape suivante, ses `onFinished` appelés puis ce que sa fin demande fait (une scène ouverte,
  une séquence jouée, qui finit de même) ; la séquence de départ et les lectures reportées d'une
  scène d'avant finissent ainsi au début de la partie, et un Lecteur de séquence là où il jouerait
  (avec la scène, à son déclencheur, à son évènement), avec ses propres réglages. Aucun modèle ne joue non plus :
  `stillAnimators` (`animator.ts`) ne demande au moteur ni mixeur ni clip, et `self.anim` rend une
  commande immobile qui garde sa `speed` et finit à l'étape suivante, par `AnimationFinished`, un
  clip demandé sans boucle. La vue de l'éditeur ne fait aucun animateur (`viewportAnimation.ts`).

  Le son a la sienne, `worldAudio(modules)` (`src/runtime/audio/worldAudio.ts`) : elle rend le
  contexte audio unique de la page et ses classes de son (`context()`, `mixer()`), ou rien tant que
  le projet éteint l'audio, et se relit à chaque demande, si bien qu'un monde qui survit au
  changement le suit. Chaque sorte de monde la demande là où il fait son son : la vue
  (`viewportSounds.ts`), l'aperçu d'une séquence (`sequencePreview.ts`) et la partie
  (`SessionHost.sound`, `session.ts`). Audio éteint, le monde ne fait aucun contexte, ne décode rien
  et ne joue rien ; ses Sons ambiants, ses Volumes audio et les sons d'une séquence restent dans la
  scène et les fichiers, et un script qui joue un son n'entend rien, sans erreur (`game.d.ts` le
  dit). Un contexte déjà fait avant l'extinction est retenu muet : `holdSoundWhileAudioOff()`
  (`features/sound/audioOff.ts`, lancé par `main.tsx`) pose la retenue `audioOff` de
  `holdPageAudio`, puis dit le changement à chaque monde (`audioSwitched`, entendu par
  `WorldAudio.onSwitch`). La règle, un seul signal : audio éteint, rien ne garde un son suspendu —
  les voix d'une séquence coupent leur son et gardent leur demande, datée sur l'horloge du monde ;
  la partie arrête ses sons, dont `onFinished` est appelé — ; audio rallumé, ce qui doit sonner
  repart là où l'horloge du monde le place : chaque voix à `offset + (horloge − date) × pitch`, les
  Sons ambiants de la partie, et les volumes qu'un script a posés (gardés par la partie, lus par
  `getVolume` sur les réglages du projet tant qu'il n'y a pas de classes). La fin d'une partie rend
  ses volumes sur le mixeur de la page s'il existe, quel que soit le mot du module.

  Les effets d'image ont la leur, `effectsBuilt(niveau, modules)` (`src/model/effectsModule.ts`),
  quatrième de la chaîne de `sceneBuilt` : effets éteints, aucune caméra ne demande son plan de
  mise au point, que l'éditeur dessine lui-même ; la scène garde le mot de chaque caméra. Le reste
  — le flou lumineux et la profondeur de champ de la scène (`settings.post`), l'objectif qu'une
  caméra passe à la profondeur de champ — est écrit au moteur comme toujours : son module garde ce
  qui est déclaré pendant qu'il est éteint et n'en dessine rien (l'exposition physique lit même
  l'ouverture d'une profondeur de champ déclarée, dessinée ou non). Les mondes suivent le mot du
  module, la vue d'édition gardant seulement la partie `outline` (`keepsParts`, plus haut).

- **Les surfaces suivent par un seul mécanisme.** Chaque entrée d'un registre porte un `module`
  facultatif, et `moduleOn` décide. Les registres :
  - les panneaux (`PanelSpec.module`, `features/shell/panels.ts`) : un placement d'un module éteint
    n'est pas offert, et `panelRefusal` dit à un agent quel module le retient. Le champ `module` de
    tout registre est un `ModuleTag` (`projectModules.ts`) : un nom, ou plusieurs, la surface étant
    alors offerte tant que l'un d'eux est allumé (`moduleOn`) et la phrase de refus nommant le
    premier (`moduleSaid`) — le panneau et le mode Feuillage sont `FOLIAGE_MODE`. l'éditeur de séquences et
    le panneau des mouvements du mode Animation sont ceux de l'animation ;
  - les lignes et sous-menus de menu (`features/shell/menus.ts`) : la ligne est cachée, et sa
    touche ne fait rien (« Son en temps réel » est celle de l'audio, la lecture des animations
    dans la vue celle de l'animation) ;
  - les sortes de document (`DocumentKindSpec.module`, `features/document/documentKinds.ts`) :
    `openFile` refuse d'ouvrir un fichier d'un module éteint ; le fichier reste listé et gardé
    (le graphe d'animation et la séquence de niveau sont à l'animation, la prise de son à l'audio) ;
  - les sections et sous-sections des réglages (`SettingsSection.module`,
    `features/settings/sections.tsx`) et leur recherche (`shownHits`, `search.ts`). La page
    Paramètres du projet › Audio est celle de l'audio. Un écran de Rendu, lui, n'écrit le module
    d'aucune liste : `sectionModule(id, schéma)` le lit dans le schéma du moteur, que
    `shownSections` et `sectionModuleOff` reçoivent — le module que `families[].module` donne à
    chaque famille de l'écran, quand toutes en donnent le même ; le schéma d'aujourd'hui n'en nomme
    qu'un, `skyQuality` (le ciel), si bien que seul l'écran Ciel a son module. `EngineFamilies.tsx`
    ne dessine pas non plus une famille d'un module éteint. Le brouillon de la fenêtre
    (`settingsDraft.ts`) laisse tomber les valeurs d'un module que le projet vient d'éteindre
    (`dropModulesOff`, via `StagedSetting.module`) et le dit une fois dans le Journal de sortie :
    Appliquer les enverrait à une action qui les refuse, et avec elles tout l'appel ;
  - les éléments de Placer des acteurs (`PlaceItem.module`, `placeableIn`) : le Lecteur de séquence
    est à l'animation, la palette du Feuillage à `FOLIAGE_MODE` ;
  - les sortes d'acteur, les champs d'acteur et les modes du joueur (`src/model/kindModules.ts` :
    `moduleOfKind`, `moduleOfField`, `modulesOfNew`, `modulesOfEdit`, `moduleOfPlayerMode`) : le Son
    ambiant et le Volume audio sont de l'audio, la Sphère de brouillard du brouillard (`fog`), la Réflexion plane du module de ce nom (`planarReflections`), la Capture de réflexion du sien (`cubeCaptures`), l'Eau et le Volume sans eau du module `water`, le Lecteur de séquence de l'animation, dont sont
    aussi les champs `animation` et `animator` d'un modèle et ceux d'une caméra qui lisent sa caméra
    de cinéma (`cine`, `focusActor`, `focusOffset`, `focusSmoothing`, `focusPlane`,
    `focusPlaneColor`). Une caméra, un rail et une grue restent à tout le monde : seuls leur
    objectif et leurs clés sont de l'animation. Détails (`KindSections.tsx`), `level.addActor`,
    `level.updateActor`, `level.duplicate`, `level.paste`, le Mode de jeu ; une copie est des
    modules de chaque acteur choisi et de tout ce qui est dessous (`modulesOfDuplicate`), pour
    `level.duplicate` comme pour le glisser avec Alt de la vue (`duplicateDragged`,
    `features/level/duplicateDrag.ts`), qui ne copie alors rien et déplace la sélection ; l'acteur
    effet de particules est celui des particules, et `levelSequence.spawn` comme
    `levelSequence.updateSpawn` le refusent aussi. La profondeur de champ d'une caméra (la méthode
    et la distance de mise au point, l'acteur suivi avec son point et son adoucissement, le plan de
    mise au point et sa couleur, l'ouverture et ses bornes, la mise au point la plus proche, les
    lames) est un champ de **deux** modules, l'animation de l'objectif et les effets de la passe :
    `DEPTH_OF_FIELD`, la seule liste de ces champs (`kindModules.ts`, d'où Détails tire sa section
    Mise au point et les champs qui attendent une mise au point), et `moduleOfLens` ajoute le
    second, et il faut les deux allumés pour la montrer ou l'écrire ; la focale et le capteur ne
    sont pas des effets ;
  - les pistes de l'éditeur de séquences (`OWN_FACTS.<piste>.module`, `moduleOfTrack`, `src/model/sequence.ts` :
    la piste Actif est celle des particules ; une piste de caméra sur un champ de profondeur de
    champ est celle des effets, `moduleOfTrack({ target: 'camera', champ })`) : « Ajouter une
    piste », `levelSequence.addTrack` et `addKey` n'en font plus une ; les pistes qu'une séquence
    tient déjà restent, mais ne sont plus des lignes de l'éditeur de séquences (`trackShown`,
    `sequenceRows(…, modules)` : ni leur ligne, ni leurs clés sur celle de leur liaison), aucune de
    leurs clés ne reste choisie à la lecture (`picksIn`, l'Éditeur de courbes compris) et les
    actions qui les nomment refusent (`moveKeys`, `editKeys`, `removeKeys`, `selectKeys`,
    `trackSettings`, `removeTrack`) ; la séquence les garde, clés comprises. Les sons d'une séquence sont une rangée de clips : `LANE_MODULES`
    (`src/engines/timeline/sequenceBandRows.ts`) dit que la rangée audio est celle de l'audio ;
    audio éteint, `sequenceRows(…, modules)` ne la dessine plus et `picksIn(…, modules)` écarte ses
    sélections, la séquence gardant chaque clip. l'éditeur de séquences, enfin, est entier de l'animation
    (le panneau, la sorte de document, les actions `levelSequence.*`) ;
  - les modes du viewport (`MODE_MODULES`, `moduleOfMode`, `modesOf(sorte, modules)`,
    `features/viewport/documentModes.ts` : le mode Paysage est celui du paysage, le mode Animation
    d'un modèle celui de l'animation, son mode Squelette n'étant d'aucun, et le mode Feuillage est
    `FOLIAGE_MODE`) : le menu de mode,
    la barre d'accrochage et `editor.setMode` suivent, et le mode de devant retombe sur Sélection
    (`keepToOfferedMode`, `frontDocument.ts`) ;
  - les sections et les champs du moteur dans Détails (`AvatarPartSections.tsx`, `SceneDetails.tsx`,
    `engineCategories.ts` par `TARGET_MODULES`, `engineWorld.ts` par `WorldFacts.moduleOn`) ;
  - les groupes du Mode de jeu (`characterGroups.ts`, `GameModeRows.tsx`) ;
  - les curseurs de couche du paysage (`WorldToolsGroundMaterials.tsx`) ;
  - les réglages de scène d'un module (`SETTING_MODULES`, `moduleOfSetting`, `src/model/kindModules.ts` :
    `sky`, `skybox`, `skyAside` pour le ciel, `gravity` pour la physique) : `level.updateSettings`
    les refuse module éteint. L'image de la scène (`settings.post`) a sa table, `POST_MODULES`
    (`moduleOfPost`, `modulesOfPost`) : le halo (`bloom`, `bloomKernel`), le flou de mouvement (`motionBlur`) et la profondeur de champ
    (`depthOfField`) sont des effets, l'exposition, la courbe, la vignette, la netteté et les
    matières de post-traitement n'en sont pas. `level.updateSettings` ne refuse un `post` que s'il
    change l'un d'eux (écrit tel quel, il ne touche rien ; retiré, il touche le module), et
    Détails ne montre plus ces trois sections (`PostSettingsSection.tsx`). Les champs du Mode
    de jeu sont aussi suivis : `GAME_MODE_MODULES` (`moduleOfGameMode`) met `startSequence` à
    l'animation, et le panneau Mode de jeu comme `project.update` s'y rangent ;
  - les types de ligne et de bouton qui créent un document (`KindFacts.module`,
    `features/document/creatable.ts`) : le ciel n'est offert ni dans Nouveau, ni dans Fichier ›
    Nouveau fichier, ni dans le « + » du Navigateur de contenu, et le système de particules non
    plus ; la Bibliothèque n'offre aucune sorte de particules (`libraryKindsIn(modules)`,
    `libraryCatalog.ts`), `library.list` la laisse de côté et la refuse par son nom. Le graphe
    d'animation et la séquence de niveau sont à l'animation, le type de feuillage au feuillage ;
  - ce qu'un bouton d'interface fait au clic (`CLICK_MODULES`, `moduleOfClick`, `kindModules.ts` :
    « Jouer une séquence », `playSequence`, est de l'animation) : le choix « Au clic » du panneau
    ne l'offre plus, `gui.addElement` et `gui.updateElement` refusent d'écrire ce clic
    (`modulesOfClick`, `guiPatch.ts`), le contrôle de la carte ne le compte plus, et un jeu joué
    l'ignore ;
  - les réglages à la pièce (`SettingDescriptor.module`, `isShown`, `settingDescriptor.ts`) : les
    interrupteurs `debug.stats` et `debug.profiling` ;
  - les règles des champs du moteur dans Détails (`Rule.module`, `engineCategories.ts`) ;
  - les drapeaux d'affichage (`SHOW_FLAG_MODULES`, `features/viewport/showFlags.ts` : le brouillard
    est celui du ciel) : `viewport.setShowFlags` refuse `fog` ciel éteint ;
  - le contrôle de la carte (`mapCheck.ts` : une seule règle générale sur `moduleOfKind(acteur.kind)`,
    qui ne dit rien d'un acteur dont la sorte est d'un module éteint — un joint sans physique, un
    effet sans particules —, ni d'un ciel accroché quand le ciel est éteint ; il lit la scène telle
    que les mondes la construisent, par `sceneBuilt`, et ne tient plus compte
    de la séquence de départ du Mode de jeu ni des clics qui jouent une séquence quand l'animation
    est éteinte) ;
  - les actions (`ActionDef.module`, `src/core/actions/registry.ts`) : une liste entière porte le
    mot là où elle est assemblée, par `ofModule(nom, [...])` — les 13 `particleSystem.*`, les
    quelque 47 `terrain.*`, celles du ciel, tous les `sound.*` et `audio.*` (l'audio), les
    `animationGraph.*`, les `levelSequence.*` (hors les pistes, voir plus haut) et les notifications
    d'un mouvement (l'animation ; parmi elles `levelSequence.addAudio`, `editAudio` et `removeAudio`
    sont une liste de l'audio aussi, `AUDIO_CLIP_ACTIONS`), les actions de palette, de pinceau, de vue et de volumes du mode
    Feuillage (le feuillage ; l'herbe est au paysage, et la liste à `FOLIAGE_MODE`) —, à côté des
    modules que l'entrée de chaque action demande ; `model.open` refuse le mode d'un module éteint
    (Animation) avant d'ouvrir l'onglet ;
  - le panneau Paysage (`panels.ts`) et la section Herbe du panneau Feuillage, qui restent au
    paysage quand le feuillage est éteint.

  Étiqueter une nouvelle surface : lui donner le champ `module` du registre qui la tient (le nom du
  module, comme `schema.modules` le donne), rien d'autre ; une surface hors d'un registre appelle
  `moduleOn(useProjectModules(), nom)` (ou `useModuleOn(nom)`) et n'ajoute ni liste ni second
  prédicat. Une surface sans `module` n'est jamais cachée. Ce que la scène contient d'un module
  éteint y reste, gardé : seule la surface disparaît.

- **Une action d'un module éteint est refusée.** `ActionDef.module` est un `ModuleTag` (un nom, ou
  plusieurs : refusée une fois chacun éteint), ou une fonction de l'entrée qui rend les modules que
  cet appel touche (`level.addActor` : celui de la sorte et des champs écrits ;
  `engine.setActorFields` : `TARGET_MODULES[target]` ; `level.updateSettings` : ceux des réglages
  et du `post` changé ; `project.update` : ceux des champs du Mode de jeu ; `gui.addElement` et
  `gui.updateElement` : celui du clic écrit ; `levelSequence.*` : celui de la piste ou du champ
  de caméra ; `model.open` : celui du mode demandé). `engine.setSettings` lit le module de chaque
  champ dans le schéma du moteur (`familyOf(schéma, champ)?.module`, `families[].module`) et
  refuse tout l'appel dès qu'un champ est d'une famille dont le module est éteint ; le schéma que
  `engine.schema` rend nomme ce module. `settle` (le cœur de `runAction`) la refuse avant
  de l'exécuter, avec une seule phrase partagée (`moduleOffRefusal`, `moduleOff.ts`) qui dit que le
  module est éteint pour ce projet et où le rallumer (`Edit › Modules…`, `modules.set { name,
enabled: true }`) ; la personne reçoit la même phrase dans sa langue. Un geste de la vue qui
  fait ce qu'une action ferait — le glisser avec Alt, l'appui de Réappliquer — lit le même refus
  (`refusalOfModules`, `registry.ts`) et le dit à la personne (`sayToPerson`). L'action reste dans la
  liste de l'agent. Un fichier d'un module éteint, ouvert depuis le Navigateur de contenu, ou une
  page de réglages de ce module montrent la même chose (`offerModules`, `ModuleOffNote`), avec un
  accès à la fenêtre Modules.
- **La fenêtre Modules** (Édition › Modules…, `ModulesWindow.tsx`) liste les modules du schéma avec
  leur phrase, ce qu'ils demandent et ce qui les demande, et un interrupteur. Son interrupteur lance
  `modules.set`, comme l'appel d'un agent. Éteindre demande d'abord : les modules allumés qui en
  dépendent, qui s'éteignent avec lui ; ce que le projet en fait (les décomptes de `moduleUsage`) ;
  les onglets qui portent un travail non enregistré. Rien n'est supprimé.
- **Les onglets ouverts.** `moduleTabs.ts` repère les onglets dont la sorte porte le module éteint
  (la ressource physique, le ciel, le système de particules, le graphe d'animation, la séquence de
  niveau, la prise de son : toute sorte de document qui porte `module`). `modules.set` les ferme
  avant d'écrire le mot, par `closeTabs`
  (`unsavedDocuments.ts`) et la réponse `LeavingAnswer` des autres fermetures : le travail non enregistré est
  enregistré (`saveFirst`) ou abandonné (`discardUnsaved`) comme demandé, sinon l'appel est refusé
  et rien ne se ferme. Les onglets ne se rouvrent pas quand le module revient. L'opération n'est
  pas dans l'historique : Cmd+Z ne la défait pas.
- **Les actions.** `modules.list` (lecture : pour chaque module, `name`, `summary`, `requires`,
  `requiredBy`, `enabled`, `uses`) et `modules.set` (risque `files` : `name`, `enabled`,
  `withDependents`, `acknowledgeUse`, `saveFirst` / `discardUnsaved`).
- **Ce qui est testé, où.** La règle et l'application sur un monde : `projectModules.test.ts`,
  `openProjectModules.test.ts` ; les dépendances, l'usage et les onglets : `moduleSwitch.test.ts`,
  `moduleUsage.test.ts`, `moduleTabs.test.ts` ; la fenêtre et la note : `ModulesWindow.test.tsx`,
  `ModuleOffNote.test.tsx` ; les actions : `modules/actions.test.ts`, `physicsActions.test.ts`,
  `animationActions.test.ts`, `audioActions.test.ts`, `effectsActions.test.ts`,
  `foliageActions.test.ts` ; le refus d'une action : `core/actions/moduleRefusal.test.ts` ; les
  Détails : `DetailsModules.test.tsx`, `DetailsEffects.test.tsx` ; les parties gardées d'un monde :
  `keptParts.test.ts` ; la scène telle qu'un monde la construit : `animationModule.test.ts`,
  `foliageModule.test.ts` ; le son : `audioOff.test.ts` (`runtime/audio/`, `features/sound/`) ; les
  fichiers du moteur d'un jeu exporté : `engineFiles.test.ts`, `scripts/build-engine.test.ts`.

Les statistiques n'ont aucun usage compté : les éteindre ne pose pas de question. Leur ligne de
menu, leurs réglages Debug et la section Diagnostic du panneau Qualité suivent l'interrupteur
(`QualityDebugSection.tsx`) ; le chiffre de l'en-tête (`EngineReadout.tsx`) reste en texte simple.

## Le jeu

`src/runtime/` ne dépend pas de React : le même code tourne en mode Jeu et dans le jeu exporté
(`player.ts`). Les scripts sont compilés par sucrase, en gardant les lignes d'origine, puis
reçoivent l'API `@game` (`game.d.ts` en est la référence unique). La physique est celle du
moteur.

Les deux reçoivent le manifeste du projet entier (`GameOptions.project`), jamais une partie :
`createGame` en tire ce qu'il applique par `gameSettings` (Paramètres du projet › Moteur sous ceux
de la scène, la qualité, la physique, › Audio). `player.test.ts` compare ce que le mode Jeu et le
jeu exporté donnent à `createGame` pour un même projet. La pause (`game.pause()`, `play.pause`,
l'onglet caché du jeu exporté) est celle de `createGame` : elle fige la partie et sa physique, et
suspend le contexte audio de la page (`holdPageAudio`, retenue `paused` ; l'audio éteint pose la
sienne, `audioOff`, et le contexte ne reprend qu'une fois toutes levées).

Pendant qu'une scène se charge, l'horloge du monde est arrêtée aussi (`world.clock.paused`, le seul
interrupteur du moteur pour la physique, les clips, les particules, le contrôleur de l'avatar, le
`time` des matières et les sons) : à la première scène, puis à chaque changement de scène, de la
fin de l'ancienne jusqu'au début de la nouvelle (ses scripts compilés, ses modèles et ses fichiers
arrivés). Elle repart quand la partie commence, ses séquences lancées et les `onStart` de ses
scripts passés : la première image montrée est le premier instant de la scène, rien n'y est déjà
tombé ni à moitié joué. Le monde reste dessiné pendant le chargement ; une pause demandée pendant
ce temps est gardée.

L'export copie `public/player`, le bundle de `player.ts` (`pnpm player:build`). Il ne peut pas
être périmé : `build-player.ts` écrit à côté `inputs.json`, l'empreinte de chaque fichier lu par
esbuild ; le plugin Vite `scripts/fresh-player.ts` la compare aux sources à chaque requête
`player/…` (l'export lit `player/files.json` en premier) et avant `vite build`, et reconstruit le
bundle s'il le faut (une demi-seconde). Un échec de cette reconstruction refuse l'export avec
l'erreur d'esbuild. Rien n'est reconstruit à chaque enregistrement : une source laissée à moitié
écrite par quelqu'un d'autre ne gêne qu'au moment d'exporter.

Un sol sans corps physique (Physique › Simulation : Aucune, comme le sol du modèle « Basique »)
est traversé, en mode Jeu comme dans le jeu exporté, puis la hauteur de chute ramène le
personnage au départ. `model/playerGround.ts` le repère avant de jouer (une ligne du panneau
Problèmes) et le journal du jeu le redit au démarrage, puis à chaque chute.

Un terrain est celui du moteur (`engine.terrain`, `runtime/terrainSurface.ts`) : des composants
dessinés au niveau de détail que leur taille à l'écran demande, raccordés à leurs voisins, et en
jeu solides, chacun un champ de hauteurs. L'éditeur garde le document du relief (la carte de
hauteurs, les couches d'édition par morceau, l'annulation) et sa lecture combinée : il écrit dans
le terrain les hauteurs du rectangle qu'un coup de pinceau a bougé (`terrainGrid.ts`), et son
rayon CPU répond au pinceau sur l'événement même du pointeur (`reliefRay.ts`). Un terrain dont les
échantillons ne tombent pas sur le grain du moteur est complété au bord, la bande en trop en trous.
Les images du sol et la teinte des masques peints sont lues là où le point se tient sur le terrain
(`terrainMaterial.ts`).

## La bibliothèque de modèles

Un modèle de départ est de la donnée, jamais du code spécial : `particleSystem.create { template }`
et ses pareils restent l'unique façon de créer un document, pour un bouton comme pour un agent.

- **Les modèles** restent chez leur type : `model/particleLibrary/` (recettes et familles d'effets),
  `features/material/materialLibrary/`, `features/sequenceEditor/sequenceLibrary/`,
  `features/gui/guiLibrary.ts`, `features/input/inputLibrary.ts`,
  `features/animation/animationLibrary.ts`, `features/foliage/foliageTemplates.ts`,
  `templates/templates.ts`, `templates/scripts.ts`. Chacun exporte ses familles
  (`model/templateFamily.ts`), `essentials` en tête : ce que montre la ligne de « Nouveau document ».
- **Le catalogue** (`features/library/libraryCatalog.ts`) les réunit : une table par type, ses
  familles et l'endroit de ses textes, la recherche et le découpage en groupes. `libraryIcons.ts` tient
  le glyphe de chaque modèle. `library.list` donne le tout aux agents.
- **L'interface.** `LibraryRail`, `LibraryGrid` et `LibraryPreview` sont les trois colonnes,
  assemblées par `LibraryWindow` (« Voir plus », un seul type, répond par le modèle choisi) et
  `LibraryPanel` (tous les types, crée et glisse). Une tuile est `NewDocumentTemplateTile`, celle de
  la ligne de la fenêtre.
- **Créer.** `libraryMaking.ts` appelle l'action du type (`creationOf`) sous un nom libre, tiré de la
  légende du modèle. Une tuile lâchée sur le viewport (`viewport/dropLibraryTile.ts`) crée le fichier
  puis suit le chemin d'un fichier lâché depuis le Navigateur de contenu.
- **Les particules n'ont pas de module de plus.** Toute la richesse vient de l'empilement d'émetteurs
  étagés par leurs rafales (`particleLibrary/recipes.ts`) : ce que le moteur ne sait pas faire est
  dans `ecarts-moteur.md`, jamais simulé par du code propre à un modèle.
  `particleLibrary.test.ts` vérifie chaque système : schéma, budget de pools, paramètres liés.

## Les particules

Un système de particules est un fichier `.particles.json` (`src/model/particleSystem.ts`),
réduit à ce que le moteur joue : des émetteurs faits d'une pile de modules,
et des paramètres utilisateur. `src/runtime/particles/` le joue sans React, dans le viewport, en
jeu et dans le jeu exporté : `plan.ts` le traduit en pools du moteur (`world.particles.add`),
`effectInstance.ts` tient les boucles, les rafales, les courbes, les paramètres et refait un pool
quand ce qu'un pool fixe change, `effects.ts` suit les acteurs « Effet de particules » d'un monde,
`gameEffects.ts` donne `game.effect` et `game.spawnEffect`. L'éditeur (`src/features/particles/`)
a son onglet, avec un aperçu dans un monde à lui, et ses actions `particleSystem.*`.

## Les tables de données

Une table de données est un fichier `.table.json` (`src/model/dataTable.ts`) : des colonnes typées
et des lignes nommées, la colonne `Name` n'étant pas une colonne du fichier mais le nom de chaque
ligne. `dataTableEdits.ts` tient les modifications et leurs refus, `dataTableCsv.ts` le CSV dans les
deux sens. L'éditeur (`src/features/dataTable/`) montre les lignes au centre et les modifie dans
Détails ; ses actions sont `dataTable.*`. `src/runtime/gameData.ts` lit, avant les scripts, les
tables et les fichiers JSON du rôle `data` par la même voie que les interfaces (`DocumentSource`),
et donne `game.data`. Le jeu exporté les liste dans `game/tables.json` et `game/data.json`.

## Les personnages et l'animation

Un acteur modèle joue ce que disent ses Détails › Animation (`ModelActor.animation`, la catégorie
Animation d'un modèle) : une animation seule, ou son graphe (`animator`). Le même
code tourne dans le viewport (`features/animation/viewportAnimation.ts`, « Temps réel »), en jeu
et dans le jeu exporté :

- `runtime/animation/modelAnimator.ts` : un modèle, son mixeur, le mode, ce que demande `self.anim`
  (jouer, fondu enchaîné, état forcé, pause), les évènements mis sur le bus ;
- `runtime/animationMachine.ts` : la machine d'ADS (marqueurs, état forcé) et le Blend Grid 1D ;
  `runtime/animation/clipPlayer.ts` : une animation seule, ses fondus et ses notifies ;
- `runtime/animation/modelClips.ts` : la clé d'un clip (`clipKeyOf`) en `Clip` du moteur — un clip
  du modèle, un mouvement du projet (`Animations/*.glb`), un clip de la bibliothèque d'ADS
  (`public/animations`, copiée par `scripts/copy-animations.ts`) — reciblé au premier usage
  (`retarget.ts`, rôles d'`engines/scene/boneRoles.ts`) ; `motionGlb.ts` lit et écrit le glTF.

Un modèle s'ouvre comme une scène dans son onglet (`features/model/modelScene.ts`), comme un avatar
(`features/avatar/avatarScene.ts`) : tous deux sont des documents de niveau à eux
(`features/document/sceneDocument.ts` — lecture, relecture, déplacement, fermeture — et son
onglet `SceneDocumentTab.tsx`), et la vue édite celui de l'onglet de devant
(`features/viewport/frontDocument.ts`). Le modèle travaille dans ses modes
(`features/viewport/documentModes.ts` : `modesOf`, `modeShows`) : Maillage,
Squelette, Animation, Sculpture — ce que l'Organiseur liste, ce qu'un clic prend
(`engine/bonePicking.ts` pour les os, mesurés à l'écran) et la colonne d'outils
(`viewportToolFacts.ts`) en suivent. Le squelette est dessiné en guides au premier plan
(`features/model/modelSkeleton.ts`, les octaèdres d'ADS). Son mode Animation (`features/character/`,
l'atelier d'ADS) joue sur l'arbre de la vue (`modelMotion.ts`, le squelette et les clips du fichier)
un mouvement reciblé, en dit l'ajustement et l'enregistre ; son panneau Mouvements, ses Détails et
les actions `character.*` passent par `characterDocs.ts`. La section Évènements de ses Détails
(`components/CharacterNotifies.tsx`, la piste Notifies) pose, déplace et renomme les notifies d'un
mouvement du projet : `motionNotifies.ts` les écrit dans son fichier (glTF,
`animations[i].extras.aidesktopstudio.notifies`, en secondes), chaque geste étant un pas de
l'historique du mode (`pushCharacterStep`, `modeHistory`). Un modèle qui joue le clip les entend en
comparant, d'une image à l'autre, le temps de chaque clip montré (`passedNotify`). L'export joint
les clips de la bibliothèque qu'un graphe, un script ou une séquence nomme (`exportClips.ts`).

Une séquence anime un modèle par sa piste d'animation du modèle (`SequenceBinding.animation` : des
sous-pistes de blocs, les `ClipLane` d'ADS ; chaque bloc un clip, son décalage, sa vitesse, sa
boucle, ses transitions d'entrée et de sortie). `runtime/sequenceSpec.ts` les traduit en pistes
d'animation du moteur (`animation.sequence`) : chaque sous-piste devient une piste sur le mélangeur
du modèle (`modelAnimator.tracks`), au-dessus de son animation propre, et le moteur pose le clip de
chaque bloc à la tête, pondéré par ses transitions. Hors des blocs, le modèle rejoue son animation
propre. Même chemin dans l'aperçu (`features/animation/viewportAnimation.ts`,
`sequenceViewportModel`), en mode Jeu et dans le jeu exporté. Dans le `.seq.json`, la piste est
écrite telle que le schéma la tient : ses sous-pistes (`lanes`) et leurs blocs (`sections`), chacun
nommant son clip ou son fichier de mouvement.

## Les séquences

Une séquence (`.seq.json`) est un film, un document à elle : elle s'ouvre dans son onglet, une à
la fois, qu'une scène soit ouverte ou non, et ses pistes dans l'éditeur de séquences, un panneau de la bande
du bas (`features/sequenceEditor/components/SequenceEditorPanel.tsx`), montré tant que l'onglet se voit
(`followSequenceEditor`), caché ailleurs ; caché, sa séquence s'arrête. Le fil des sous-séquences
parcourues est son fil d'Ariane (`sequenceEditorTrail.ts`) : descendre ou remonter remplace l'onglet, et
le travail non enregistré du fil se règle quand il finit — l'onglet fermé, ou une séquence hors du
fil ouverte. Fermer la scène ou en ouvrir une autre laisse la séquence où elle est, avec son fil.

- **La scène de travail.** `Sequence.levelId` est un lien que la personne choisit
  (`workingScene.ts`) : à la création (Nouveau › Séquence, « Scène de travail » : la scène ouverte
  par défaut, aucune sinon ; `levelSequence.create { scene }`, qui accepte aussi une autre scène du
  projet), puis dans Détails (un `AssetField` de scènes) ou par `levelSequence.link`, qui ne lit que
  l'id du fichier. Lier un acteur ne change pas le lien. Une seule règle : le monde que montre l'onglet est celui sur lequel la séquence agit (`actedScene`). Sa
  scène de travail ouverte, elle en lie, en nomme, en filme les acteurs et leur pose des clés, la
  clé auto aussi (dans la scène éditée, jamais dans l'onglet d'un modèle), et la scène partage son
  ⌘Z ; sinon elle n'agit que sur ce qu'elle apporte, sans scène ouverte aussi : lier un acteur,
  « Convertir en possédé » et « Convertir en spawnable » y sont grisés, leur bulle disant comment
  montrer la scène, et refusés par l'action avec la même raison. Converti dans un sens ou dans
  l'autre, l'acteur prend un id neuf, que suivent son lien et les plans qui le filment
  (`renameActors`) : une doublure ne partage jamais l'id d'un acteur d'une scène, quelle que soit
  l'étape, de la séquence ou de la scène, qu'un ⌘Z reprend seule. Ce que seule une scène tient (un
  départ du joueur, un déclencheur, un groupe, une contrainte, un volume audio, un lecteur de
  séquence, `isSceneOnly`) ne devient pas un spawnable : le bouton est grisé, sa bulle dit pourquoi,
  et l'action le refuse. Un lien d'un acteur absent de la scène montrée est marqué dans l'éditeur de séquences
  (sa bulle dit pourquoi) et ne joue rien, le reste joue. `levelSequence.get` et `editor.state`
  disent le lien (`workingScene`, son fichier retrouvé par son id, d'une recherche partagée refaite
  quand un fichier de scène change) et ce que l'onglet montre (`tabShows`).
- **Ce que l'onglet montre.** La scène de travail ouverte : sa vue du monde de cette scène, titrée
  « Intro — Main ». Sinon — aucune scène, ou une scène fermée — une scène vide à elle
  (`useStageViewport`), titrée du seul nom de la séquence : un monde à part (`createViewport` en
  `stage`, dont l'œil montre les doublures, et qui ne prend pas l'isolation de la scène, dont les
  acteurs n'y sont pas), dessinant une nouvelle scène vide (`stageLevel` : le ciel du moteur et son
  soleil) et la grille, où ne se tient que ce que la séquence apporte. Ce qui s'y dépose et
  fait un acteur sur la vue de la scène (un acteur de Placer des acteurs, un son, un système de
  particules, un modèle, compilé d'abord s'il le faut, une tuile de la Bibliothèque qui en fait un)
  devient un acteur de la séquence, là où il tombe (`stageDrops`, `levelSequence.spawn`) ; une
  scène déposée s'ouvre, comme partout ; le reste est refusé comme la vue de la scène le refuse.
  Placer des acteurs, le menu Placer et les boutons d'ajout de la colonne d'outils y font de même
  un acteur de la séquence (`placementOf`). Ce que seule une scène tient (un départ du joueur, un
  déclencheur, un groupe, une contrainte, un volume audio, un lecteur de séquence) n'y est pas
  offert : ni dans les sections de Placer des acteurs, ni parmi ses derniers placés, ni dans les
  menus de la colonne (`placeableIn`) ; le menu Placer le grise, un dépôt le refuse comme ce dont la
  vue n'a que faire, et `levelSequence.spawn` le refuse, sa raison dite. Une image ou une matière
  déposée sur une de ses doublures, ici comme dans la vue de la scène de l'onglet
  (`sequenceSceneDrops`), habille son modèle. Pour une scène fermée, une ligne le dit dans le coin
  de début, avec un bouton qui l'ouvre (l'onglet montre alors son monde). Le monde de la scène vide
  part avec l'onglet, ses écoutes avec lui.
- **Les caméras et acteurs de la séquence.** Le « + » de la piste des plans met à l'antenne la
  caméra sélectionnée, sinon une caméra nouvelle de la séquence (un spawnable, dans aucun fichier de
  scène), posée à l'œil de la vue ; `levelSequence.addCut` fait de même sans `cameraId`, et
  `levelSequence.spawn` ajoute tout acteur à la séquence, fait comme `level.addActor` le fait.
- **Une scène, un monde.** Sur la scène de travail ouverte, la vue de l'onglet (`SequenceView.tsx`)
  ne fait pas de monde : elle emprunte celui de la vue de la scène (`SceneViewport.addView`,
  `useBorrowedViewport`), qui le dessine dans le canevas de l'onglet (`world.addView({ canvas })`)
  avec son œil, sa navigation, ses poignées et son pointeur à elle (`viewport.ts`, `Eye`) ; un seul
  niveau synchronisé. Une modification faite dans une vue se voit aussitôt dans l'autre, et ce que
  l'aperçu anime bouge dans les deux. La vue de chaque document se trouve par `ownedView`
  (`viewportRegistry.ts`).
- **La vue éditée.** Les actions atteignent la vue de l'onglet de niveau venu devant en dernier
  (`useEditedTab`, `frontDocument.ts`) : la scène ou sa séquence, une scène ouverte ou non. Sans
  scène ouverte, l'onglet d'une séquence laisse derrière lui le modèle ou l'avatar édité
  (`showSceneDocument`), qu'aucune action ne touche plus depuis sa scène vide, et ses outils avec
  lui. Avec une scène ouverte qu'il ne montre pas, elle reste éditée derrière lui, mais les
  commandes de la scène ne l'atteignent pas : chacune est refusée par son action avec sa raison
  (`noLevel`, que `holdLevelCommands` retient au démarrage : `STAGE_IN_FRONT`), sa ligne de menu et
  « Nouveau dossier » de l'Organiseur grisés la disant, comme la partie de la scène du Mode de jeu,
  la portée « niveau » des réglages et « Ajouter à la scène » d'une compilation
  (`useSceneRefusal`) ; une lecture (`noLevelOpen`) répond encore. Une séquence illisible montre
  aussi sa scène vide (`unreadable`, `tabLevelId`) ; l'échec n'est retenu que tant qu'un onglet ou
  un panneau la montre (`shown`) : rouverte, elle ne montre rien avant sa nouvelle lecture. Un
  modèle compilé pour la scène s'y pose quand même, derrière la scène vide, comme `level.addActor`
  l'ajoute (`addActorIn`).
  Les effets, l'animation et les sons restent attachés à la vue de la scène, qui tient le monde.
  L'objectif, la projection et le suivi de la sélection valent pour chaque vue ; le pilotage, la
  marche et la vue immersive, pour la vue éditée seule.
- **Un seul ⌘Z.** La scène et la séquence de l'onglet ouvert qui la montre partagent ⌘Z et ⇧⌘Z
  (`jointHistory.ts`) : quel que soit l'onglet devant, ⌘Z reprend le pas le plus récent des deux
  historiques, ⇧⌘Z rend celui défait en dernier, et `level.undo` comme `levelSequence.undo` disent
  lequel (`history`). Comme dans un seul historique, une modification d'un côté efface ce que
  l'autre pouvait rétablir, et deux pas de la scène séparés par un pas de la séquence ne fusionnent
  pas (`steppedBeside`). Sur sa scène vide, la séquence garde son historique seul : ⌘Z n'y reprend
  jamais un pas de la scène qu'on ne voit pas. Le panneau Historique liste encore celui de l'onglet
  devant.
- **Caché, l'onglet se tait.** Derrière un autre onglet, celui de la séquence ne tient plus ni la
  clé auto, ni l'aperçu (ce qu'il écrivait revient aux valeurs de la scène), ni la lecture, et sa
  vue n'est plus dessinée (`setDrawn`). La vue de la scène se prête une fois son œil posé là où le
  niveau l'a enregistré : la vue de la séquence s'ouvre là, et l'enregistrement le lit.
- **Ce que chaque vue montre.** Les doublures de la séquence (ses spawnables) sont sous
  `standInRoot` : chaque caméra de la vue de la scène les cache (`Camera.hidden` : l'œil, la
  projection plate, les panneaux de la vue à quatre), et ses clics les traversent ; la vue de la
  séquence les montre, et l'œil de sa scène vide aussi. L'Organiseur de l'onglet de la séquence les
  liste sous « Séquence » ; sur sa scène vide, il ne liste qu'elles, sans scène ouverte aussi, et
  Détails n'y montre aucun acteur de la scène. Une doublure de la séquence se choisit dans
  l'Organiseur ou d'un clic dans la vue qui la montre (`levelSequence.selectSpawn`) — un acteur de
  la scène qui partage son id reste celui de la scène : le clic, F et S lisent où l'objet est
  pendu, jamais l'id seul ; un clic dans la scène, sur rien aussi, ou sur la doublure d'une
  sous-séquence la laisse. Une doublure choisie et une sélection de la scène ne se tiennent jamais
  ensemble : la choisir laisse la sélection de la scène, même derrière l'onglet d'un modèle, et
  l'onglet qui revient à une scène qui a gardé sa sélection (liée de nouveau, ouverte, un ⌘Z)
  laisse la doublure choisie. Choisie, la vue la cerne et la tient dans ses poignées, qu'elle seule
  dessine (`setSpawnPicked`) ; la glisser pose une clé de ce qu'elle a bougé à la tête de lecture,
  la clé auto allumée, et déplace sa place de repos dans la séquence sinon (`moveSpawn`), sauf sur
  les axes que sa piste de transformation tient par des clés : rien n'y est écrit, le journal dit
  qu'il faut la clé auto ou une clé, et un glissement qui n'a bougé qu'eux ne fait aucune étape.
  S, le « + » des plans, F et Entrée dans l'Organiseur la prennent, Suppr la retire avec son lien
  (`levelSequence.deletePicked`). Sans rien de la séquence choisi, Suppr de l'onglet qui montre la
  scène supprime les acteurs sélectionnés de la scène, comme sur l'onglet de la scène (`passes`),
  et S sans rien à poser ne fait rien, jamais l'échelle de la scène (`keeps`). Détails édite alors
  son modèle, enregistré dans la séquence (`SpawnDetails`, `levelSequence.updateSpawn`) : son nom,
  ses ombres, ce qu'elle est et dessine, jamais sa place, que ses clés et les poignées tiennent.
- **Les options de la vue**, éteintes au départ et gardées pour la visite
  (`stores/sequenceView.ts`) : voir par les plans (`levelSequence.lockCameraCuts`, le cadenas de
  la piste des plans), qui prête les caméras des plans à cette vue seule ; les bandes noires et
  leur format (`levelSequence.letterbox`) ; les cadres de sécurité (`levelSequence.safeFrames`).
  Les deux dernières sont dans la barre de la vue, dessinées par-dessus le canevas.
- La vue de la séquence ne fait que Sélection : les pinceaux de terrain et de feuillage écoutent le
  canevas de la scène. Ce que le moteur ne sait pas encore faire d'une vue ajoutée est dans
  `ecarts-moteur.md` (« La vue d'une séquence dans un second canevas »).

Le `.seq.json` ne tient que le film (version 2) : ce qui le joue dans une scène est un acteur
Lecteur de séquence (`sequencePlayer`, `model/level.ts`). Il dit quand il démarre (`when` : au démarrage de la scène, à l'entrée du joueur dans
un déclencheur, sur un évènement du bus, ou par un script seul), comment il joue (boucle, vitesse,
dernière image gardée), ce qu'il fait au jeu pendant la lecture (commandes bloquées, avatar caché, HUD
caché, touche pour passer) et à la fin (rien, ouvrir une scène, jouer une autre séquence), et quels
acteurs de la scène jouent les liaisons de la séquence à la place des leurs (`bindings`). Une
liaison marquée « Joueur » (`SequenceBinding.player`) joue partout l'avatar du joueur, son modèle
prenant la piste d'animation du modèle. `runtime/sequences.ts` donne à chaque lecteur de la scène sa
propre lecture (`castSequence` pose les liaisons, `createSequencePlayer` joue), compte ce que les
lecteurs tiennent (`counted`) et le rend à la fin ; la session lui prête le jeu (`SequenceStage` :
le regard immobile, `world.controls.lookSpeed` à 0, et les actions de la carte au repos,
`lockableActions`, la visibilité de l'avatar, le calque du HUD) et les déclencheurs que les scripts
surveillent déjà (`sessionScripts.ts`). `game.sequence(nom)` rend la lecture du premier lecteur de
cette séquence, sinon la séquence seule, une fois à la vitesse de l'horloge ; animation éteinte,
elle rend une poignée immobile (`stillSequences`, « Les modules »), jamais `null`. Un fichier de
version 1 tenait sa lecture : à l'ouverture du projet, `project/sequenceMigration.ts` la passe sur
un lecteur ajouté à la scène de la séquence, puis réécrit le fichier sans elle. Un évènement de la
séquence peut aussi agir sans code (« Ensuite » dans ses Détails, `then` dans le fichier,
`EventThen`) : ouvrir une scène (`openScene`, comme la porte d'un déclencheur) ou jouer une séquence
(`playSequence`, trouvée comme `game.sequence` la trouve). Le jeu le fait quand la tête passe
l'évènement, en plus du message que les scripts entendent ; l'aperçu de l'éditeur de séquences ne le fait jamais.
l'éditeur de séquences prévisualise à vitesse 1, une fois, ou en boucle tant que la boucle de son transport
est allumée (`levelSequence.loopPreview`).

Une lecture peut continuer pendant un changement de scène (« Continuer pendant un changement de
scène », `carryOver`, d'un lecteur ou de `game.playSequence`) : le jeu la tient, pas la session. Une
lecture est faite des pièces de sa session (ses acteurs, ses animateurs, le personnage que ses plans
préviennent), qui partent avec elle ; en finissant, la session note donc chaque lecture en cours
qui continue — sa séquence, ses réglages, sa tête, en pause ou non — dans le `SequenceCarry` que
`createGame` garde d'une scène à l'autre, et la session suivante la reprend dès que son jeu
commence, là où sa tête était (`SequencePlayer.resume`, sans redire l'évènement posé là). La tête
attend pendant le chargement. Ses propres acteurs (spawnables) et ses plans continuent, refaits dans la nouvelle scène, sa
liaison Joueur prend l'avatar de celle-ci, et ses liaisons à la scène où elle a commencé, comme ses
remplacements, n'y jouent plus rien, même sur un acteur qui en partage l'identifiant
(`carriedInHost`) ; revenue dans cette scène (une scène qui recommence, un retour), elle y rejoue
ses acteurs et ses remplacements. Un lecteur de la nouvelle scène qui démarre avec elle et joue la
même séquence la reprend à sa tête, ses liaisons et ses réglages avec lui : une seule lecture.
`game.sequence` atteint aussi une lecture continuée. Ce qu'elle tient (commandes, avatar, HUD) est
rendu avec l'ancienne session, repris dans la nouvelle, et rendu une fois à sa fin ou à l'arrêt du
jeu. Chaque session a sa vue partagée (`sharedView`) : l'ancienne rend la caméra du jeu en partant,
la nouvelle la prête ensuite, jamais deux à la fois. `game.newGame()` part sans aucune lecture
continuée. Éteint (par défaut), un changement de scène arrête la lecture, comme avant.

Le Mode de jeu peut jouer une séquence au lancement du jeu (« Séquence de départ »,
`GameMode.startSequence`, avec les réglages de `game.playSequence`, que l'action `project.update`
fusionne un à un) : la première session qui commence la prend dans le `SequenceCarry`, quelle que
soit sa scène, et la joue juste après ses lecteurs qui démarrent avec elle. Commencée la dernière,
ses plans ont la vue. Ni un changement de scène ni une scène qui recommence ne la rejouent ; `game.newGame()` la
rejoue, une partie sauvegardée qui reprend non. `game.sequence` atteint sa lecture.
Map Check (`level.check`, Problèmes) la suit comme un lecteur : celle que le projet n'a pas,
cherchée parmi ses seules séquences, ce que sa fin ouvre ou joue et les évènements des séquences
qu'elle joue ; une ligne sans acteur ouvre le Mode de jeu.

## L'éditeur d'images

Le moteur de toile d'AI Desktop Studio est porté sans son IA dans `src/engines/canvas/` : Pixi.js 8
sur WebGL (`engines/core/mount.ts`, avec `pixi.js/unsafe-eval` et les modes de fusion avancés), une
chaîne de classes de `CanvasStateBinding` à `CanvasEngine`. Le document est une pile de calques en
données pures (`canvasState.ts`, `canvasLayers.ts`) ; les pixels vivent dans une texture par
calque, et l'annulation d'un trait rejoue des tuiles GPU d'avant et d'après (`tiles.ts`,
`PixelPatches.ts`), l'historique ne tenant qu'un identifiant de patch (`commands.ts`,
`paintPixels`). `CanvasPixels.flatten` compose la pile en PNG — le document seul (`asDocument`) :
la vue d'un masque seul écartée, le texte qu'on tape dessiné — et rend ses octets de la fois
d'avant tant que rien de ce qui se dessine n'a changé (un nom, un verrou, un repère ne comptent
pas ; en PNG seulement, quelle que soit la qualité demandée : ⌘S et l'export PNG partagent les
mêmes octets) ; `oraDocument.ts` et `shared/domain/openRasterFile.ts` écrivent et lisent
l'OpenRaster dans la page — l'écriture à la main (`zipOf`), chaque en-tête portant son CRC, gardé
par octets d'une sauvegarde à l'autre (`crcOf`) : un calque qu'on n'a pas repeint n'est pas relu ;
la lecture par fflate.
`strokeAlong` est l'ajout de l'éditeur : un trait posé par appel, pour les agents.

Côté éditeur (`features/image/`), une image est tenue par chemin tant que son onglet est ouvert
(`stores/canvases.ts` : pile, historique, octets lus jusqu'à ce que le moteur les tienne, et une
génération par lecture du fichier ; `stores/canvasViews.ts` : vue, outil, pinceau). Le moteur
vit à part de l'onglet (`imageEngines.ts`), un par génération : l'onglet (`ImageEditor`,
`hooks/useImageEngine.ts`) l'affiche dans son élément, et quand le fichier bouge, l'entrée garde
sa génération et le même moteur passe dans l'onglet reposé (`CanvasEngine.rehost`). Un seul
registre, `canvasHosts.ts`, tient sa vie par génération, de sa construction à son arrêt quand sa
génération n'est plus tenue ; il le trouve et attend qu'il tienne tous les pixels avant une
sauvegarde ou un trait. Les ports (`pixelPort`, `guidePort`,
`layerPort`) changent ses gestes en commandes. Un geste (un glisser, un texte qu'on tape) est un
geste d'édition (`newEditGesture`, `core/gesture.ts`) ; `runCanvasCommand` (`stores/canvases.ts`)
ne fusionne une commande que dans l'entrée que le même geste vient de pousser, tant qu'elle est
la dernière : un ⌘-glisser du bloc ou un ⌘Z au milieu de la frappe ne coupe pas la frappe en une
étape par touche. Un réglage partiel (`setLayerText`,
`setLayerShape`) porte dans son id les champs qu'il règle, pour ne jamais fusionner avec un autre
champ. Enregistrer un JPG ou un WebP écrit un PNG à côté, et l'image le suit comme un renommage
(`followDocument`, le pas même d'un déplacement de fichiers) : historique, outil, couleurs, vue et
onglet compris ; `image.save` répond le chemin où elle vit — la source quand un onglet tient déjà
le PNG —, que lit la fermeture de l'onglet (`saveDocument`) : un PNG écrit à côté pendant qu'un
autre onglet le tient laisse la source non enregistrée, et la fermeture, l'export ou le départ
s'arrêtent sur elle. L'enregistrement suit l'image
(`followPicture`) après chaque attente, comme toute action : un renommage pendant qu'il attend
l'emmène. `imageFiles.ts` lit (la taille d'un PNG, d'un JPEG ou d'un WebP dans son
en-tête, `pictureSize.ts`, sans rien décoder ; le `.ora` à côté d'un PNG quand son
`mergedimage.png`, lu seul, est le PNG même), enregistre (et retire le `.ora` devenu périmé ; le
PNG n'est pas réécrit quand ses octets sont ceux qu'il a écrits là et que le fichier n'a pas bougé
depuis, sans quoi tout ce qui le porte le rechargerait) et relit ; le genre `image` de
`documentKinds.ts` expose l'enregistrement (`image.save`), l'abandon, l'état modifié, le
déplacement, la relecture et l'historique. Le `.ora` voyage avec son PNG dans le seul
déplacement de fichiers (`project/fileOps.ts`, `withCompanions`) : renommer, déplacer, la
corbeille et le retour ; et dans la copie (`copyWithCompanions`). Une seule règle dit si la place
est libre (`firstTaken`), lue sur le disque tel que le lot le laisse : un `.ora` qui attend déjà
là refuse tout le déplacement ou la copie, plutôt que de laisser les calques derrière ; une copie
dans un dossier prend un nom libre pour les deux. Un lot part par vagues (`inWaves`) : un fichier
qui arrive là où un autre du lot part attend qu'il soit parti (`B→C` puis `A→B`), chaque vague
notée, faite et suivie à part. `image.get` d'une image fermée ne dézippe que la pile du `.ora`
(`openRasterStackOf`).

Une image a 2048 pixels de côté au plus (`MAX_PICTURE_SIDE`), sa taille lue sur son en-tête
(`pictureSizeOf`) telle que le navigateur la décode : un JPEG que son EXIF tourne d'un quart
(orientations 5 à 8, le portrait d'un téléphone) a ses côtés échangés. Une plus grande est refusée à
l'ouverture par un refus typé qui porte sa taille (`PictureTooLarge`) : l'onglet montre l'état vide
partagé (`EmptyState`) avec un bouton « Réduire à 2048 px », l'agent lit la taille, la limite et
`image.open { path, reduce: true }`. Réduite, elle est décodée déjà réduite à la plus grande taille
qui tient (`fittedSize`, `reducedBytes`) : des octets par le navigateur en la décodant
(`bitmapOf`, `resizeWidth`, `resizeHeight`), des flottants décodés puis moyennés en lumière
linéaire, l'alpha avec eux, chaque couleur rendue droite (`reduceLinear` en `'straight'` : un
`.exr` garde sa transparence) et réécrits dans leur format. Elle est tenue non enregistrée
(`holdCanvas` et `unsaved`, `heldAsNoFile`), et son fichier n'est jamais écrit : le premier ⌘S
l'écrit à côté (`besideReason` `'reduced'` : la même raison, lue une fois, pour l'enregistrement,
le bandeau de l'onglet et l'avertissement d'un export, qui dit que le jeu garde l'original), sous
son nom et la limite (`freeBeside` : `Mur-2048.png`, puis `-2048 2`… quand le
PNG ou son `.ora` est pris ; un `.hdr` ou un `.exr` dans son format ; l'image d'un modèle à côté
du modèle, `savesIntoModel` faux), avec son `.ora` quand la pile en demande un. L'onglet suit ce
fichier comme un enregistrement à côté (`Beside` `'reduced'`, `followDocument`), sans que les
documents qui nommaient l'original le quittent (`repoint` n'est pas appelé), et son calque garde le
nom que sa lecture lui a donné : chaque lecture l'inscrit sur l'entrée de l'image (`flatName` de
`holdCanvas`, lu par `flatLayerName`), qui le porte quand son fichier bouge (`moveCanvas`) — un
renommage dans le Content Browser aussi — et le perd avec elle : une image plate le reste, sans
`.ora` pour un nom. Deux lectures demandées en même temps, entière et réduite, se font chacune
(`opening.whole`, `opening.reduced`), la première arrivée gardée. Un `.ora` trop grand est refusé
de même, lu sur sa pile avant qu'un calque soit décompressé ; réduit, il s'ouvre comme l'image
qu'il montre, le `.ora` laissé tel quel, puisque rien n'est écrit à côté de l'original. Un
fichier réécrit du dehors au-delà de la limite est relu réduit,
non enregistré, et le journal le dit (`rereadPicture`). Une image de modèle glTF suit le même
chemin ; sa taille est un fait de `listModelImages` (`imageEntry`), montré avant de l'ouvrir.
Un calque né d'une source (Placer, le résultat d'un modèle, un calque dont les pixels enregistrés
ne se décodent pas) la décode de la seule lecture de son fichier, déjà réduite si elle est plus
grande — un GIF ou un AVIF, dont l'en-tête ne dit pas la taille, réduit une fois décodé
(`fittedPicture`, l'option `decode` du moteur, `loadSource`) ;
un agrandissement par un modèle s'arrête à la limite (`grownTo`, `landedFitted`), et
une image déjà à 2048 sur un côté ne s'agrandit plus (`upscaleFull`).

Un seul genre de document, `image`, ouvre à la fois les images que l'éditeur peint (PNG, JPEG,
WebP, GIF, AVIF : `DECODED_PICTURE_EXTENSIONS` ; et en flottants `.hdr`, `.exr` :
`FLOAT_PICTURE_EXTENSIONS`, `isPaintedPicture`) et celles qu'il montre seulement (un film, un
`.ktx2`). Un genre `picture` à part demanderait de partager entre deux genres
l'onglet, le Navigateur de contenu qui l'ouvre, les identifiants d'onglet déjà enregistrés et
l'aperçu : c'est remis à plus tard. En attendant, `isPaintedPicture` (`model/project.ts`) décide
en un seul endroit, lu par les points qui séparent les deux : l'onglet (`DocumentArea.tsx` :
l'éditeur ou la visionneuse), l'enregistrement et l'état modifié (`documentKinds.ts`), les
panneaux Calques, Détails et Texte (`panels.ts`, `frontPicture.ts`), les actions `image.*`
(`actionSupport.ts`, qui refusent une image qu'elles ne peignent pas) ; la vignette du Navigateur
de contenu n'est l'image même que pour une image que la page décode (`isDecodedPicture`,
`thumbnails.ts`). Un `.exr` n'est pas une texture pour le reste du projet (`isSkyPicture`) : son
onglet d'image vient de `kindOfFile` (`documentKinds.ts`), qui le donne au genre `image`.

**Les images en flottants.** Un `.hdr` (Radiance RGBE) ou un `.exr` (OpenEXR) s'ouvre en flottants :
`CanvasState.depth` (`half` ou `float`, absent pour des octets), lu une fois dans l'en-tête du
fichier (`floatHeaderOf`, `shared/domain/floatPicture.ts`, qui réunit les lecteurs et les écrivains
de `rgbe.ts` et `openExr.ts`, ceux que le ciel lit déjà). Les octets du fichier en décident, non
son nom. Un `.hdr` est en flottants 32 bits, sa puissance partagée dépassant ce que tient un
demi-flottant ; un `.exr` en demi-flottants quand chaque canal lu en est, en 32 bits sinon. Sa
disposition est gardée dans `CanvasState.exr` (`ExrLayout` : ses canaux dans l'ordre du fichier,
chacun dans son type, `A` gardé même tout opaque, un `Y` restant un `Y` ; ses fenêtres de données et
d'affichage ; les canaux qu'il ne lit pas, `dropped`), pour que l'enregistrement le réécrive tel
qu'il a été lu. Le fichier reste les octets de la pile (`LayerPixels`) jusqu'au moteur, qui le décode
lui-même, hors du fil de la page (`loadFloatInto`, `decodeOffThread` : le worker des images en
flottants, `floatWorker.ts`, reçoit une copie des octets et rend les pixels, transférés), et le verse
texel pour texel dans la surface (`textureOfPixels`, le seul faiseur d'une texture de pixels de la
page : flottants 32 bits, échantillonnés au plus proche). OpenEXR range chaque couleur multipliée
par son alpha, comme une surface la tient : rien n'est multiplié à la lecture, et l'écriture
remultiplie la lumière lue droite (`encodeFloatPicture`).
Un worker qui meurt (script non chargé, mémoire épuisée) refuse chaque travail en attente, et le
suivant en démarre un autre : un enregistrement n'attend jamais une réponse qui ne viendra pas.

Le format d'une surface est celui de l'image (`surfaceFormatOf` : `bgra8unorm`, le défaut de Pixi,
`rgba16float`, `rgba32float`, ou celui que la page sait tenir, `surfaceFormat`), et tout ce qui est
fait d'une surface prend le sien, par un seul faiseur (`textureIn`, `textureLike`,
`surfaceFormat.ts`) : une tuile d'annulation (`PixelPatches`, pesée par sa texture, `weightOf`), une
copie (`copyOf`), ce qu'un trait lit (`workingFor`), la copie du tampon (`TextureSpares.take`), les
passes d'un filtre (`FilterKit`), l'aperçu, ce que lit une sélection adoucie, l'image aplatie
(`flattenInto`). La couverture d'un trait et la pointe restent en octets : ce sont des opacités.

Les filtres, masques, réglages et fusions de Pixi passent par un seul réservoir de textures pour
toute la fenêtre, en octets, rangé par taille, qu'aucun renderer ne peut remplacer : Pixi n'offre
aucune voie pour en tenir deux. Le moteur d'une image en flottants dessine donc avec un réservoir de
son format (`renderInFormat`, `floatSurfaces.ts`) : la table privée de `TexturePool` échangée le
temps d'un rendu de ce moteur (`renderer.render` enveloppé), et chaque texture rendue au réservoir
de son format quel que soit celui qui la rend (`returnTexture` enveloppé). C'est un appui sur
l'intérieur de Pixi 8.20.1 : `poolHeld` vérifie au montage que la table, les clés, les options et le
retour sont encore là, et un test épinglé à cette version le redit (`floatSurfaces.test.ts`) — une
autre version de Pixi doit le relire avant d'être prise. Les autres images et le reste de la page
gardent leur réservoir.

Au montage, `floatSupport` vérifie que la page peut tenir ces surfaces (WebGL 2,
`EXT_color_buffer_float`, et pour 32 bits `EXT_float_blend` et `OES_texture_float_linear`, que Pixi
n'allume pas). Sans les deux derniers, l'image est tenue en demi-flottants (`heldIn`) : trois
chiffres de lumière, peinte et enregistrée quand même. Sans aucun, ou si le réservoir de Pixi n'est
plus celui que l'éditeur connaît (`poolHeld`), elle est tenue en octets de sRGB, convertie par le
worker avant d'être versée (`bytesOfLight`) — l'écran et la pipette lisent alors du sRGB, sans vue
d'exposition —, montrée coupée à 1, toute
écriture refusée (`paintNoFloat`, `floatsHeld` qui s'en déduit), l'enregistrement aussi
(`flattenFloat` lève une erreur), et le journal dit pourquoi une fois (`image.noFloat`,
`image.noFloatLibrary`).

L'écran montre une image en flottants par une passe posée sur le clip autour du monde, jamais sur
le monde que lisent un enregistrement et une lecture (`viewTransform.ts`) : chaque couleur sortie de
son alpha, multipliée par 2^exposition, ramenée sous 1 par la courbe de tons (couper, Reinhard, ACES),
encodée en sRGB. L'exposition et la courbe sont dans la vue de la session (`CanvasView`), comme les
règles : `image.setView` les règle, Détails › Lumière les montre, rien n'est poussé dans
l'historique. `CanvasViewport.setView` voit le changement une fois, redessine l'écran une fois, et
le dit à `exposureChanged`, que les vignettes écoutent. Ce qui montre la lumière comme l'œil la
voit passe par les mêmes aides (`CanvasStateBinding`) : `viewScreen` pour l'écran — retirée tant
qu'il montre un masque seul, des gris de couverture que nulle exposition ne concerne —,
`throughView` le temps d'une lecture, qui remet après les passes d'avant : les vignettes de Calques,
ce que lisent la baguette et la sélection rapide (`seenPixels`), les calques d'un `.psd`.

Une couleur est posée en lumière linéaire sur les pixels d'une image en flottants, jamais sur un
masque, qui est une couverture. Pixi porte une teinte ou un remplissage sur un octet par canal, ce
qui baguait un dégradé sombre : un trait, un remplissage et un dégradé sont donc dessinés en gris
— blanc pour une couverture, de blanc à noir pour la rampe d'un dégradé — et une passe pose la
lumière en flottants (`Ink.light`, `inkPass`, `inkFilter.ts`), dans le mode de fusion de l'encre.
Un texte et une forme, que Pixi dessine lui-même, le sont de même : en blanc, une passe posant
la lumière de chaque couleur par-dessus (`inkOf` sur `pixelInk`, que `laidOn` partage ; `lightUp`)
— l'intérieur et le contour d'une forme dessinés à part, chacun dans sa lumière, par deux passes
que le moteur garde et vise à nouveau à chaque dessin (`inks.fill`, `inks.stroke` ; `keptInk`
tient leurs uniformes dans des `Float32Array` écrits en place) : un texte est redessiné à chaque
touche. Sur une image en
octets, sans lumière à poser, un seul dessin prend l'intérieur puis le contour. Leur intensité
(`Intensity`, en diaphs, ±10, `INTENSITY_RANGE`) multiplie cette lumière par 2^intensité :
au-dessus de 0, un texte ou une forme brille au-delà du blanc, comme l'intensité d'une couleur
HDR ; une image en octets n'en a pas, et `image.addText`, `image.setText`, `image.addShape`,
`image.setShape` et `image.addTextOnPath` la refusent là où elle entre (`textChanges`, `paintOf`,
par `needLight`, sur `needFloats`, la seule garde de ce qu'une image en flottants a seule, qui sert
aussi l'exposition et le tone mapping de la vue ; `holdsLight` le dit aux actions comme aux
panneaux) ; le panneau Texte et Détails › Forme ne montrent son champ qu'en flottants, que
`IntensityRow` lit lui-même. Un remplissage, celui d'un tracé compris, passe par `flood`, qui pose sa
feuille par `inked` : jamais le blanc de la couverture écrit comme lumière. Une image en octets
posée sur une image en flottants — une image placée, le PNG d'un calque — est décodée en lumière
linéaire au moment où elle est dessinée dans la surface (`drawTexture`, `linearizing`, une
passe que le moteur tient comme `straightening`), comme la vue la réencode : un gris sRGB 128
devient 0,216, jamais 0,502 délavé. La lumière se lit par
`readLight` (`readFloat`) : ce qui est montré, dessiné dans une texture du format de l'image, rendu
droit sur le GPU par la passe des lectures en octets (`straightened`), lu par `readPixels` en
flottants 32 bits. Un pixel opaque revient tel qu'il est tenu ; un pixel translucide en flottants
32 bits à une unité du dernier chiffre près, sa couleur divisée par l'alpha qui l'avait multipliée.
La pipette lit ainsi le sprite du calque — ce qu'il montre, l'aperçu d'un filtre compris, comme sur
une image en octets —, une seule fois (`pickAt`), en fait la couleur de nuancier qui le montre, en
sRGB coupé à 1 (`swatchOf`), et la lumière va dans la session (`light`, Détails, `image.pickColor`,
`image.get`). Sur un masque, elle lit son gris. Les réglages à cadrans pivotent leur contraste sur le
gris moyen linéaire, 0,18 (`createAdjustFilter(light)`), l'exposition étant une multiplication de la
lumière ; la netteté du pinceau n'est coupée qu'à 0 (`createRetouch(…, light)`).

Ce qui lit des tons entre 0 et 1 est refusé sur une image en flottants, d'une seule table
(`floatRules.ts`) que lisent les actions, les menus et le moteur : les réglages autres que les
cadrans (`gradesFloat`, opération `addToneAdjustment`), les filtres autres que les flous, la mosaïque
et le décalage (`filtersFloat`, opérations `toneFilter`, `showToneFilter` — les filtres en attente et
« Dernier filtre » passent par la même opération —, et `filterFloat` du moteur), les modes de fusion
autres que normal, produit, obscurcir, éclaircir, différence et soustraction (`blendsFloat`,
`blendRefusal` ; Détails les grise avec la raison, et la commande elle-même, `setLayerBlend`,
ne les pose jamais), l'export en octets (`floatExport`). Chaque texte qui dit ce qu'une image en flottants prend —
les descriptions des actions, les refus, dans chaque langue — est fait de ces listes
(`FLOAT_BLENDS`, `FLOAT_GRADES`, `FLOAT_FILTERS`, `refusalWords`).

Un enregistrement suit la profondeur de l'image, jamais son nom, décidé en un seul endroit
(`savePlanOf` : encodage, refus, à côté ou non, `.ora` ou non, ce que dit le journal) : une image en
flottants dans son format (RGBE pour un `.hdr`, OpenEXR pour un `.exr`), une image en octets en PNG.
Un nom de l'autre sorte — un ciel renommé `.png`, des octets renommés `.hdr` — est refusé avec sa
raison, plutôt qu'écrit coupé ou lu comme lumière. Il lit la lumière du monde (`lightPicture`), et
l'écrit hors du fil de la page (`encodeOffThread`, `floatEncoding.worker.ts`, la lumière transférée
au worker, non copiée) : RGBE, ou OpenEXR compressé disposé comme il a été lu (`CanvasState.exr`), à
défaut en bleu, vert, rouge dans la profondeur de l'image, son alpha quand un pixel n'est pas
opaque. Les fenêtres gardent leur coin, et suivent la taille d'une image recadrée ou redimensionnée.
Le journal dit les canaux qu'il n'a pas pu garder (`image.savedWithoutChannels`). Une image dont
des pixels sont transparents gagne un canal `A` dans un `.exr` lu sans (`image.savedAlphaAdded`,
la seule entorse à la disposition lue) ; un `.hdr` ne tient pas d'alpha, et le journal dit que la
transparence est perdue (`image.savedAlphaLost`). Gardé comme le PNG
tant que rien de dessiné ne change ; jamais de `.ora`, qui tient des PNG : les calques sont fusionnés
dans le fichier (`savedFlatFloat`). L'écrivain RGBE est l'inverse exact du lecteur (une mantisse sur
255, arrondie ; un NaN y est noir, l'infini le plus clair qu'il tienne) et l'écrivain OpenEXR rend un
demi-flottant lu bit pour bit : une image ouverte puis enregistrée garde chaque pixel qu'on n'a pas
touché.

Une image en flottants n'est montrée vivante que dans un ciel qui la pend (`livePublisher.ts`) : le
fond d'un niveau et l'onglet d'un ciel tiennent les chemins qu'ils pendent (`PAINTED_SKIES.hang`,
`stores/livePictures.ts`), et une image que nul ne pend ne coûte aucune lecture. Pendue, sa lumière
est lue à chaque étape, à sa taille (2048 × 1024 au plus : rien à réduire pour le fond,
`lightPicture`), et remise telle quelle au ciel (`showLiveLight`, `paintedPanorama`), sans fichier
écrit puis relu entre les deux. Le moteur garde la dernière
lecture tant que rien de dessiné ne change : une étape qui ne dessine rien (un nom, un verrou, un
repère) rend le même objet, et l'éditeur n'envoie rien ; un ciel qui se met à
la pendre la reçoit aussitôt (`onSkyHang`). Une fois enregistrée, le ciel relit son fichier. Le
poids d'une surface compte son format (`weightOf`) : les tuiles d'annulation, les surfaces gardées
et les copies d'une étape pèsent deux ou quatre fois plus, et les budgets en tiennent d'autant
moins.

Une image qu'un modèle glTF porte est un document du même genre, sous un chemin à elle :
`<modèle>#images/<rang><extension>` (`Models/Car.glb#images/2.png`, `model/modelImage.ts`, les
formats lus dans `shared/domain/assetMime.ts`, KTX2 et DDS en plus). Le modèle et le rang la
trouvent, quel que soit son nom ; l'extension dit son format, que `isDecodedPicture` lit comme celui
d'un fichier, si bien que l'onglet, l'historique, l'état modifié et les actions `image.*` la
prennent sans rien savoir d'autre. `runtime/gltfContainer.ts` ouvre le fichier (`openGltf` : le
JSON et les morceaux d'un `.glb`, ou le texte d'un `.gltf`, sa marque d'ordre des octets comprise),
dit où chaque buffer garde ses octets (`bufferPlace`, `heldBuffer`, une adresse `data:` décodée une
fois) et le réécrit (`rewritten` : le JSON gardé octet pour octet quand il n'a pas changé, le texte
d'un `.gltf` avec son retrait, ses fins de ligne et sa marque, les autres morceaux d'un `.glb`
gardés, chaque morceau écrit par pièces — une seule copie du fichier). `runtime/gltfImages.ts` lit
et écrit ses images : dans une vue de buffer (le morceau binaire d'un `.glb`, un buffer du `.gltf`
en adresse `data:`), dans une adresse `data:` à elle, ou dans une image que le `.gltf` nomme à côté.
Une image de même longueur prend la place de l'ancienne, le JSON intact ; une autre longueur refait
le buffer autour d'elle, ce qui la suit décalé d'un multiple de quatre (l'alignement des accesseurs
tient), sa vue, les vues suivantes et la longueur du buffer réécrites, une vue compressée
(`EXT_meshopt_compression`) comprise. Une seule règle (`writableView`) dit ce qui ne s'écrit pas,
pour le bouton, `model.listImages` et la sauvegarde ensemble : un buffer que le `.gltf` garde dans
un fichier `.bin` (réécrire les deux fichiers ensemble laisserait, sur une écriture interrompue,
des maillages lisant de mauvais octets), une vue qui dépasse son buffer, une vue dont plusieurs
images sont lues, une vue qui partage ses octets ; une adresse `data:` qui n'est pas en base64 est
refusée aussi.
Dans un `.gltf`, une adresse `data:` est remplacée là où elle est écrite, le reste du texte intact.
`gltfMaterials` donne la table des cartes de chaque matériau, la source propre de la texture avant
celle d'une extension ; les `uses` d'une image en sont le regroupement, et les Détails la prennent
telle quelle. `features/image/modelPictures.ts` lit les images d'une source par ce même module
et fait le lien avec le projet : `model.listImages` (`imageEntry` : rang, nom, format — lu au
besoin sur ses octets, ceux de l'image à côté compris —, taille, rangement, cartes qui
la montrent, chemin à ouvrir, refus par genre — `compressed`, `unknown`, `unwritable` — et en mots),
`modelFileOf` par `resolveModel`, la lecture (`imageFiles.ts` la prend par `pictureBytes`, sans
`.ora` : le modèle ne garde que l'image, nommant son calque ; telle que ses pixels sont rangés,
`asStored` remettant à 1 l'orientation EXIF d'un JPEG — le navigateur la suit en décodant, même
avec `imageOrientation: 'none'` (Chrome 156), et le compilateur du moteur ne la suit pas : peinte
tournée, elle était réécrite tournée sur le modèle. Les octets sont lus tels que le modèle les
tient, sans copie (`imageBytesOf`) : sa taille et son format s'y lisent (`imageEntry`), la
taille telle que rangée (`storedSizeOf`) ; seuls ceux que l'éditeur ouvre sont mis ainsi
(`readModelPicture`) — `asStored` copie le JPEG qu'il remet, sans jamais écrire les octets reçus,
et une vue dans le binaire du modèle est copiée (`ownBytes`), qui le garderait entier en mémoire ;
les onglets d'un même modèle relus ensemble le lisent une fois), et l'écriture : ⌘S aplatit dans le format du chemin (`flatten` en PNG,
JPEG ou WebP à `LOSSY_QUALITY`, 90 %), refuse ce que le navigateur a encodé dans un autre format
(`pictureKindOf`), puis `writeModelPicture` réécrit le fichier dans le tour de sa source
(`inSourceTurn`, `sourceFile.ts`, la même clé pour une image, des matériaux, les notifies d'un
mouvement ou un retour à l'original), refusant sans rien écrire une image d'un autre format depuis
l'ouverture (le modèle remplacé entre-temps). Les modèles compilés depuis ce fichier se trouvent
dans tout le projet, quel que soit le dossier visé, par la source que nomme leur `.compile.json` —
qu'un déplacement réécrit —
(`modelsCompiledFrom`, `compile/sourceModels.ts`, sur `projectFiles` et `untilFilesChange`, tenu à
jour : un `.compile.json` écrit ou supprimé relit son dossier, une suppression oublie les dossiers
qui étaient dessous). Toute écriture d'une source passe par `rewriteSource(source, first, write)` :
les modèles compilés depuis elle, `write` — `editSource(source, models, edit)`, où chaque modèle
garde la copie `.original.<ext>` du fichier tel qu'il était d'abord (lue seulement pour un modèle
qui n'a pas la sienne), refusé avant toute écriture quand aucune compilation ne peut tourner, ou
`restoreOriginal` —, puis la recompilation de chacun, qui rend son travail ou l'erreur qui l'a
arrêté — la même forme (`compiles`) pour `image.save`, `model.save` et
`character.restoreSource`, un échec étant aussi dit au journal pour une image ; sa propre
recompilation refusée, `model.save` le dit en nommant les travaux des autres modèles, que
`compile.wait` attend, et ⌘S dans l'onglet du modèle le dit à la personne avec ses mots — la
raison que le refus lui donne, sinon celle de la page (`BLOCKED`, comme la fenêtre Compilation) ou
que la compilation n'a pas démarré, puis, quand l'un d'eux compile, que les autres modèles compilent
(`RefusalForPerson`, `character.material.notRecompiled`, `compileNotStarted`, `othersRecompiled`) —,
jamais avec la phrase de l'agent. Un export attend, juste avant de construire le jeu, chaque
compilation encore en cours d'un modèle qu'une scène du projet nomme, telle qu'enregistrée, qui que
soit qui l'a lancée — un enregistrement, `compile.rebuild`, les modèles qu'une scène prépare un à
un, dont il attend ceux qu'elle n'a pas fini de lancer (`modelsPrepared`, relu à chaque tour : une
préparation commencée pendant l'attente compte) : chacun attend les vérifications de la page avant
d'entrer dans la liste. Il regarde de nouveau jusqu'à ce qu'aucune ne tourne (`buildAfterCompiles`,
sur `waitForJob` sans limite) et le dit une fois au journal : l'archive porte la nouvelle image,
jamais l'ancienne ni une compilation à moitié écrite. Un modèle qu'aucune scène ne nomme, ou dont la
source n'est plus là, ne retient rien (`nameSceneModels`). Le HLOD d'une scène n'est attendu que
pendant qu'il écrit ses fichiers, ou attend de les écrire, peu de temps — ses fichiers, puis son
manifeste, puis les anciens supprimés ; pendant qu'il calcule, parfois une demi-heure, le journal et
les notes de la réponse disent que le jeu prend le dernier HLOD fini de la scène, Puis aucune
compilation, d'un modèle ou d'un HLOD, que le jeu emporte ou non, n'écrit tant qu'il se construit :
l'export prend `holdPacking` dans le tour même de son dernier regard et attend chaque écriture déjà
en cours ; une compilation qui finit entre-temps attend de pouvoir écrire (`afterPacking`, pour la
page comme pour le pont), son dernier regard et son passage à `writing` sans `await` entre eux,
marquée `waitingToWrite` pendant l'attente — si bien que l'archive ne prend jamais un modèle ni un
HLOD à moitié neuf. Les sources des modèles arrêtés sont lues ensemble avant le verrou, chacune une
fois. Un modèle qui attend son tour derrière un HLOD en calcul — pas un HLOD qui attend d'écrire :
celui-là s'attend — refuse l'export en nommant le modèle et le HLOD, avec le remède — l'attendre
(`compile.wait`) ou l'arrêter (`compile.cancel`) —, que la personne lit dans sa langue
(`export.behindHlod`). La dernière compilation d'un modèle nommé dans la session, échouée ou
arrêtée, avant l'attente ou pendant, refuse l'export en nommant le modèle et `compile.rebuild` : le
jeu livrerait un modèle qui ne correspond plus à sa source. L'agent le lit en anglais, avec la cause
du compilateur ou de l'éditeur (`cause`, que `finish` garde à côté de l'`error` de la personne, et
que `compile.jobs` montre) ; la personne dans sa langue, avec la raison du travail, ou son état. Le
pont qui s'en va fait échouer ses travaux (`onBridgeLink`), et un travail qui écrit ses fichiers
échoue si son téléchargement casse. Seuls les travaux finis quittent la liste
(`clearFinishedJobs`) ; un qui la quitterait avant de finir, `waitForJob` le refuse, et
`compile.wait` le dit au lieu de répondre `compiling`. `restoreOriginal` remet le fichier depuis la
copie de n'importe lequel (un modèle compilé après la première modification n'en a pas) et les
laisse toutes aller. Une image à côté du `.gltf` est écrite par-dessus, le `.gltf` inchangé
(`editSource` ne copie rien quand l'édition rend `null`), puis l'onglet de cette image, ou celui
d'un autre modèle qui la nomme, la relit. Peinte, elle est publiée en direct
(`livePublisher.ts`, `showModelPicture`) : son aplat, décodé sans prémultiplier ni tourner, est
donné tel quel par `features/image/liveModelImages.ts` à `LoadedModel.setImage`, pour un modèle
vivant de chaque enregistrement — un manifeste dans un monde —, de préférence un posé dans sa scène
pour que le moteur redessine, compilé de son fichier (`cachesCompiledFrom`, relu à chaque trait),
et à un modèle chargé après, une fois par enregistrement (`modelLoaded`, depuis `loadModel` et une
copie par cellule du feuillage) ; l'image d'avant est fermée une fois la suivante prise.
Enregistrée, elle reste montrée tant que son onglet est ouvert : seule l'image peinte est sûre
d'être celle que montre la scène, une compilation pouvant encore lire une version d'avant ; le
manifeste écrit, dernier fichier d'une compilation, dans cet onglet ou un autre (`drawnFiles`,
`useViewport.ts`), la vue recharge les acteurs qui le portent (`levelSync.fileChanged`), et la
dernière copie détruite laisse aller l'image vivante ; l'onglet fermé, `resetImage` rend l'image
cuite.
Une écriture du modèle, ou de l'image à côté, venue d'ailleurs la relit
quand rien n'est modifié : `heldIn` d'un genre de document (`modelPicturesIn` pour les images) dit
les documents qu'un fichier porte, `startDocumentKinds` les relit, jamais pendant une sauvegarde de
l'éditeur (`writing`, compté par fichier, `keyedRuns` : de deux sauvegardes d'une image à la fois,
la première finie ne rend pas le fichier que la seconde écrit encore). L'entrée de l'image
(`canvases.ts`, `model`) retient l'image à côté qui la garde et l'empreinte de ses octets, la suit
quand son fichier bouge, et l'empreinte est comparée dès la lecture : une écriture du modèle qui les laisse tels
quels (un matériau enregistré) ne décode rien, ne reconstruit pas l'onglet et garde son historique.
Le cas d'un document qui n'est pas un fichier tient dans un seul crochet du genre de document,
`fileOf` (`documentKinds.ts`, lu par `documentFileOf`) : l'image suit son modèle quand il bouge et
part avec lui à la corbeille (`documentFollow.ts`), son onglet se rouvre tant que le modèle est là
(`documentsMemory.ts`), et ne se renomme ni ne se supprime (`DocumentTab.tsx`,
`documentTabMenu.ts`) : le modèle est son fichier.

Les masques (lot 3, `maskActions.ts`) suivent le même chemin : donner, appliquer et supprimer un
masque sont des commandes à moitié pixels (`commandsSurfaces.ts`) — le remplissage refait au
rétablissement, les surfaces gardées pour l'annulation, puisque le moteur ne garde pas un masque
parti — et l'inversion est un trait enregistré (`CanvasMasks.ts`). Le moteur peint le masque quand
l'outil le vise (`paintsMask`, `setPaintTarget`), en gris (`greyOf`), la gomme et Effacer dans le
gris de la couleur d'arrière-plan (`laidOn`) ; la vue « afficher seul » est un sprite du masque
posé sur l'image, sous les groupes du calque comme le masque qu'il porte (`surfaceMatrix`).

Un trait (`CanvasStrokes.ts`) s'ouvre à l'appui (`openStroke`), avec son enregistrement, et garde
jusqu'au relâchement sa cible, son outil, sa brosse et son intensité (`Stroke`, `StrokeSettings`).
Ce sont ceux de la main, ou ceux qu'un appel nomme (`layAlong`) : un trait par appel ne touche
jamais l'outil, la brosse ni l'intensité de la main. Une brosse ou une intensité changée en cours de
trait (`setBrush`, `setStrength`) vaut dès la touche suivante. Un trait a une seule fin
(`endStroke`) : le relâchement, ou la fin de l'appel, même quand une touche lève une erreur. Tant
qu'il court, un second appui n'en ouvre pas d'autre. Des surfaces refaites sous lui (recadrage,
taille de l'image, quart de tour, ou leur annulation : `retexture`) l'arrêtent net
(`abandonStroke`) : sa couverture et son enregistrement nomment des tuiles de l'ancienne surface ; ce
qu'il a posé suit la surface, rien n'est enregistré, et ses mouvements suivants ne posent rien.
Les touches sont espacées d'un quart de la taille le long du trait, quelle que soit la vitesse de la
main : le reste du pas passe d'un mouvement au suivant, et chaque touche tombe à un nombre entier de
pas du début du mouvement (`dabsBetween`, `brush.ts`). Le garde-fou des traits par appel les compte
avec la même règle, mouvement par mouvement, sans les poser (`dabsAlong`). `dab` dit s'il a écrit :
l'écran est redessiné une fois par mouvement de la main, une fois pour tout un trait par appel. Un
trait par appel pose ses touches par paquets de 256 (`dabsThrough`) : leur couverture s'empile en
`max`, l'ordre n'y change rien, et des milliers de points ne coûtent plus deux passes par point. Le
tampon garde une lecture par segment : ce qu'il pose doit pouvoir être recopié par la suite.

Le pinceau, le crayon, la gomme et le tampon empilent leurs touches dans une couverture
(`StrokeBuffer`, `strokeBuffer.ts`), comme Photoshop. Chaque touche y est posée à l'opacité du
moment, en mode `max` : elle monte la couverture jusqu'à son opacité, jamais au-delà. Puis ce que
les touches du mouvement ont atteint est reposé en une passe : remis tel que c'était à l'appui (la
photo de la tuile que l'annulation a prise, `PixelPatches.before`, posée à la place de ce qui est
là, mode `copy`), et la couverture posée une fois par-dessus, dans l'encre fixée à l'appui
(`laidOn`), ou en `erase` pour la gomme. Un trait à 50 % reste donc à 50 %, même là où ses touches
se recouvrent. La couverture suit la grille des tuiles de l'annulation, et les tuiles se cherchent
touche par touche (`reach`) : chaque tuile qu'une touche atteint, avec la part que les touches du
mouvement y couvrent ; un long mouvement en diagonale ne touche que les tuiles proches de ses
touches, jamais les coins de sa boîte. Une passe d'empilement par tuile atteinte, une passe sur la
surface par mouvement. Les textures des tuiles viennent d'une réserve du moteur (`TextureSpares`,
`textureSpares.ts`, rangée par taille et par format, bornée en octets, la même que celle des passes
des filtres et des styles) : 16 Mio au plus sont gardés d'un trait à l'autre (seize tuiles
d'octets ; une copie du tampon d'une image en flottants pèse dans son format), les plus anciennes
rendues au-delà — le pool de Pixi garderait tout pour toujours. En RGBA et non sur un canal : la
couverture est posée teintée, et un sprite multiplie sa couleur par sa teinte. La sélection découpe
les touches au moment où elles s'empilent. Chaque touche est une pointe (`tipFor`) posée en sprite,
dessinée une fois pour une forme dans les pixels de la surface. Une pointe dure porte un bord d'un
texel, calculé sur la page (`smoothDisc`) : la couverture de chaque texel tirée de sa distance au
bord de l'ellipse, comptée en texels quelle que soit l'échelle du calque — un disque tracé par le
GPU n'aurait que sa règle de remplissage, chaque texel du bord plein ou vide. Le crayon et la gomme,
qui ne lisent aucune dureté (`paintsWholePixels`), posent des pixels entiers : une pointe des texels
dont le centre tombe dans leur disque (`wholeDisc`, une course par rangée), son centre sur la grille
des texels de la surface (`onTexelGrid` : le centre d'un texel pour une taille impaire, un coin pour
une paire) ; un disque lisse de 1 centré entre deux rangées n'en peindrait aucune. Une pointe douce
est le disque (`disc`) adouci : son étalement compte des pixels du document (`spreadOf`), porté sur
la surface comme son disque (`surfaceSpread`). Le moteur garde les deux dernières pointes dessinées
(`tips`), la plus récente d'abord : celle de la main et celle d'un appel tiennent ensemble ; une
pointe plus grande qu'une tuile part avec son trait.

Le tampon garde sa copie, tuile par tuile (`copyOf`) : à chaque mouvement, il lit la surface au
décalage telle qu'elle était à l'appui, comme le correcteur (`pressedOver`, ci-dessous), sous
l'empreinte des touches de ce mouvement seulement — chaque pixel qu'elles touchent, rendu entier (`footprinting`) — et la pose dans la copie
à la place de ce qu'elle tenait là (empreinte effacée, lecture ajoutée). Un pixel garde ainsi ce que
sa source tenait quand une touche l'a couvert pour la dernière fois : relue sur toute la couverture
à chaque mouvement, la copie reprendrait ce que le trait vient de poser, et le trait baverait. La
source est lue à un nombre entier de pixels : à une fraction près, elle serait rééchantillonnée, et
là où elle recouvre ce que le trait a déjà recopié, floutée un peu plus à chaque génération. Toutes
les lectures d'un mouvement passent avant sa première écriture ; puis, part par part, la copie est
découpée selon la couverture (mode `destination-in`) dans la texture de travail du moteur
(`reading`), et posée par-dessus ce que la surface tenait à l'appui. `reading` et `aside`
(l'empreinte ; la source du correcteur) sont agrandies quand il le faut et gardées d'un trait à
l'autre tant qu'elles ne dépassent pas une tuile (`keptSmall`). Une passe lâche ce qu'elle a lu dès
sa touche dessinée, le blanc de Pixi lié à la place (`unbind`), toujours par `drawBound` — qui
lie les textures qu'on lui nomme, dessine, et délie dans un `finally` celles-là exactement : un
dessin qui lève ne laisse rien lié, et ce qui est délié ne peut s'écarter de ce qui a été lié — :
une pointe lâchée, une lecture agrandie ou une surface détruite pendant qu'une passe la tenait
faisait avertir Pixi (« destroyed while still bound to a shader »), et la table des tons d'un
réglage est déliée avant de partir avec sa passe. Le lecteur y pose la surface à la
place de ce qui y est (`copy`), sans effacer d'abord : un effacement prend toute la texture, quelle
que soit la vue ; il n'efface que quand la source du tampon sort de la surface. Le sprite qui lit
est tenu par un conteneur (`readerOf`) : Pixi pose en `normal` le nœud qu'on lui donne à dessiner,
quel que soit son mode, et une lecture donnée seule se poserait par-dessus ce que la texture tenait
de son usage précédent. La doublure de Pixi des tests refuse un tel rendu. Une tuile de l'annulation
se repose de même : un sprite en `copy` dans un conteneur (`PixelPatches.copyIn`).

Le flou et la netteté travaillent touche par touche, et s'accumulent donc : la région sous la
touche, et autour aussi loin que leurs passes lisent, passe par leurs filtres (`retouchFilter.ts`).
Le flou la lit d'abord dans `reading` : sa dernière passe a besoin de l'original à côté de ce que la
première en a fait (`uOld`). La netteté montre la surface elle-même, par une vue : Pixi copie
l'entrée d'un sprite filtré avant de lier la surface où il pose. La dernière passe pèse le pixel par
la pointe fois l'intensité, k — calculé avant toute lecture : un pixel hors de la pointe s'arrête là
— et sort le pixel final, posé à la place de l'ancien (`copy`) : `mix(ancien, retouché, k)`, en
alpha prémultiplié, l'ancien tel quel là où k est nul. Un seul arrondi à 8 bits. La passe réécrit
toute la région, inchangée hors de la pointe : l'annulation la garde entière. Leur pointe et leur
réglage sont pris une fois par appel de `dab` (`reworkAll`). Le flou, comme le bord doux du pinceau, est un gaussien de l'éditeur
en deux passes (`gaussian.ts`) et non le `BlurFilter` de Pixi : sur un vrai GPU, celui-ci lit
au-delà de ce qu'on lui donne (la marge de la texture du pool où il dessine, vide ou périmée), ce
qui mangeait l'alpha d'une bande du flou et laissait des cadres autour d'un trait doux. Chaque
échantillon y est borné à l'entrée. Chaque lecture tombe entre deux texels, que le filtrage linéaire
pèse comme le gaussien : aucun texel n'est sauté. Leurs places et leurs poids sont calculés une fois
par réglage (`gaussianTaps`), jamais par pixel ; ceux de la netteté sont des constantes du shader.
Au-delà d'un écart type de 32 texels, les passes travaillent à une résolution plus grossière, d'un
nombre entier de fois (`coarserOf`) : Pixi arrondit à ce grain la boîte où une passe écrit, et la
région lue l'est aussi (`alignedTo`), sans quoi la dernière passe écrirait au-delà de ce que
l'annulation a photographié.

Le correcteur et le correcteur localisé (`heal`, `spotHeal`) travaillent aussi touche par touche et
sur place, comme le flou (`healAll`, `healDab`, `healFilter.ts`) : chaque touche est une petite
réparation de Poisson, résolue exactement sur son disque. Elle pose la source, plus la membrane : la
seule fonction harmonique dans l'anneau qui vaut, sur l'anneau, ce qui s'y trouve moins la source à
cet endroit. Le grain de la source reste, la lumière et la couleur sont celles du pourtour. Sur un
disque, cette fonction a une forme close, l'intégrale de Poisson : la moyenne des valeurs de
l'anneau, chacune pesée par l'inverse du carré de sa distance au pixel — le numérateur du noyau, le
même pour tout l'anneau, part dans la normalisation. Une seule passe, sans itération, exacte à
l'échantillonnage de l'anneau près : un point par pixel du cercle, de 16 à 256. Le dénominateur est
toujours adouci du quart du carré de l'écart entre deux points : lu à un point par pixel (un anneau
d'une quarantaine de pixels au plus), cela fait un quart de pixel carré, qui ne change rien de
visible ; au-delà, l'anneau est lu plus clairsemé, et sans cet adoucissement le bord d'une grande
touche prendrait le point le plus proche seul et montrerait les points comme des perles. Chaque
pixel de la touche lit les mêmes points de l'anneau, que le GPU sert de son cache : calculés une
fois par touche dans une rangée de demi-flottants (une passe de plus), un trait de touches de 60 px
a été mesuré 5 % plus lent, des touches douces de 512 px au mieux un sixième plus rapides ; ce n'est
donc pas fait. Une relaxation demanderait des milliers de passes pour converger sur un disque de
quelques centaines de pixels ; une séparation par fréquences (le détail de la source sur le ton
flouté de l'endroit) laisserait le défaut lui-même déteindre dans sa réparation, quand l'intégrale
ne lit que l'anneau, hors de lui. L'anneau passe un pixel au-delà de la plus longue portée de la
pointe (`ringOf` : son disque étiré par la carte du calque — sa plus grande valeur singulière —, son
pixel de bord, son bord adouci), là où la touche ne change rien. La passe pèse ensuite le pixel par
la pointe, à pleine intensité : `mix(ancien, réparé, k)` ; sous le verrou de transparence, la
couleur réparée droite à l'alpha de l'ancien pixel, comme le flou : la dernière passe pesée est la
même pour les trois (`weighedPass.ts`). En alpha prémultiplié, la transparence se répare avec la
couleur, et le résultat est ramené à un pixel valide (couleur ≤ alpha). La touche lit la boîte de
son anneau, et deux pixels pour l'échantillonneur, dans `reading` — et le correcteur sa source dans
`aside`, au décalage arrondi au pixel comme le tampon (`sourceRegion`), son bord relu au-delà de la
surface plutôt que le vide qu'une lecture y trouve (`onSurface`, `uSourceBox`) —, mais seule la
boîte de la pointe est dessinée et écrite : l'annulation ne garde qu'elle. Le correcteur lit sa
source telle qu'elle était à l'appui : sur la lecture de la surface, les tuiles que le trait a déjà
écrites et qu'elle atteint sont reposées telles que l'annulation les a photographiées
(`pressedOver`, `PixelPatches.before`), dans la même passe, après le sprite du lecteur. Décalée le
long du trait et plus courte que lui, la source relisait les touches du trait lui-même, bords
compris : un arc à chaque décalage — et le tampon les recopiait, le motif répété à chaque
décalage. Aucune copie de la surface : l'annulation a déjà photographié ces tuiles. À l'appui, la boîte que l'anneau de la première touche lit à la source doit tenir entière sur la
surface du calque visé, à travers sa place et ses groupes (`sourceFits`, dans `openStroke`) :
au-delà, la lecture était tenue au bord — sa dernière rangée étalée sur la source, en rayures —, ou
ne trouvait rien, et le trait corrigeait sans grain. Le trait est alors refusé (`sourceOff`), à la
main comme par un appel : la main l'apprend par le journal (`onPressRefused`, qui dit aussi un
appui sans source, `sourceUnset`, avec les mots de la table des refus — après ceux du calque, que
le curseur montre), l'agent par le refus de `image.healStroke`. Sur une image en flottants, la
réparation garde la lumière au-delà de 1 (`uLight`) : sur des octets seulement, une couleur est
tenue sous son alpha ; et le correcteur localisé note ses morceaux sur la lumière ramenée sous 1,
`x / (1 + x)` par canal, tenue à 0 par en dessous (un `.exr` peut tenir −1, où `1 + x` diviserait
par zéro) — sur un soleil, chaque écart dépassait la note la plus haute, et tous les morceaux se
valaient. Les touches suivantes qui sortent gardent la retenue au bord. Le correcteur partage la
source et le décalage du tampon (`sourcePoint`, `sourceOffset`, `takesSource`) ; le trait la tient
dans sa part (`Cloning`, `Sourcing`), avec sa croix. Les passes des deux correcteurs sont gardées
d'un trait à l'autre, comme l'adoucisseur (`heals`), et réglées pour chaque trait (`Heal.start`) :
épousseter une image clic après clic les créait et les libérait à chaque clic — 200 clics du
correcteur localisé passent de 305–312 à 276–284 ms.

Le correcteur localisé n'a pas de source : il prend le grain d'un de huit morceaux autour de la
touche, à deux anneaux d'elle aux points du compas, en pixels entiers (`patchesAround`). Le choix
est fait sur le GPU, sans rien relire côté page : une passe écrit une rangée de huit pixels
(`SCORING`), un par morceau, côte à côte — dans un seul pixel, le GPU lirait l'anneau neuf fois de
suite, un point après l'autre, et une touche de 200 px coûtait le double de celle du correcteur.
Chaque pixel note son morceau par la variation totale de son écart avec la touche le long de
l'anneau — ce qu'un écart de ton constant ne change pas —, le tour fermé (du dernier point au
premier), un point tous les deux pixels du cercle, de 32 à 256 ; la moyenne par pas est écrite sur
seize bits (rouge, vert), et dans le bleu si le morceau peut être pris. Lesquels le peuvent, la
page le sait (`usableOf`) et le passe en masque (`uUsable`) : pas un morceau dont l'anneau sort de
la surface, ni celui qui est devant la touche sur la direction du trait, à 30° près ; celui de
derrière reste permis — il est sur ce que le trait a déjà corrigé, et près d'un bord c'est souvent
le seul propre. Le choix tient pour le trait : noté à l'appui, de nouveau à la deuxième touche, qui
connaît la direction, puis seulement quand les morceaux permis changent — le long d'un bord, quand
leurs anneaux entrent sur l'image (`Heal.drawHealed`, `scoredFor`) ; la première touche reprise
à la fin du trait suit la même règle. Un morceau repris à chaque touche laissait un arc pâle là où
chaque touche rencontrait la précédente. Une seconde passe (`PLACING`) copie, texel pour texel, la
boîte de l'anneau de la surface et pose à côté, à droite, le morceau le moins noté, comme s'il
était à la place de la touche : la réparation l'y lit comme le correcteur lit sa source
(`besideOf`, `uSourceFrame`). Elle ne lit donc que l'anneau et un morceau, une texture de deux
boîtes d'anneau, dans une tuile jusqu'à des touches d'environ 330 px ; sans morceau à prendre, la
membrane seule remplit la touche. Chaque lecture est tenue aux centres des texels lus
(`uReadBox`, `uSourceBox`) : au-delà, une texture de travail plus grande tient ce qu'un usage
précédent y a laissé.

Le long d'un trait, le défaut continue devant chaque touche — on suit une rayure : une touche qui
connaît la direction du trait (`wayOf`, depuis la touche d'avant) laisse hors de ses sommes l'arc de
l'anneau devant elle, à 45° de part et d'autre, encore à corriger, et le correcteur localisé ne
prend pas le morceau devant elle sur cette direction : celui dont l'anneau ressemblait le plus était
la rayure elle-même, qu'il recopiait. La dernière touche garde cette règle : un trait
qui s'arrête avant la fin du défaut — un relâchement au milieu d'une rayure, un trait d'agent coupé
en plusieurs appels — trouve encore le défaut devant elle, et la reprendre avec tout son anneau
posait une tache à chaque raccord. La première touche, elle, ne connaissait pas la direction à
l'appui : elle lisait le défaut devant elle et en prenait le ton, en tête de chaque trait. Elle est
corrigée de nouveau à la fin du trait, pour les deux outils, avec tout son anneau — les touches
suivantes ont corrigé ce qui était devant — et, pour le correcteur localisé, sans le morceau devant
(`settleHeal`, par `finishStroke`, ce que chaque genre de trait fait en finissant, comme `dab` pour
ses touches : à la fin de tout trait gardé, relâchement, changement d'outil ou panoramique, comme à
la fin d'un appel, dans son étape d'annulation — une touche de plus, pour la touche qu'on voit en
premier) ; un clic seul ne l'est qu'une fois. Un appel dont une touche lève une erreur ferme son
trait sans le finir : la reprise pourrait lever à son tour et cacher l'erreur qui l'a interrompu ;
l'écran est redessiné quoi qu'il arrive. Mesuré sur un GPU (Chrome, Metal) : un point sombre de 6 px
sur un dégradé, jusqu'à un niveau par pixel, revient à un niveau au plus du dégradé, rien ne bouge
hors de la touche ; une rayure blanche de 3 px sur du grain, suivie d'un trait, revient à un niveau
de l'image propre en moyenne, et coupée en deux appels, pas plus de raccord qu'en un seul ; la tête
d'un trait du correcteur sur une rayure sombre revient à un demi niveau du propre, quand l'appui
seul la noircissait de cinq ; un grain soigné depuis une moitié non éclairée garde l'écart type de
la source à la moyenne de l'endroit (corrélation 0,999 avec la source). Sur un nuage lisse sans
défaut, un trait de touches de 24 px (dureté 80 %) devrait rendre le nuage : la rugosité (moyenne
|laplacien| sur la bande, 0,755 pour le nuage) passe de 1,02 à 0,97 pour le correcteur localisé,
dont les croissants à chaque changement de morceau ont disparu, et de 1,25 à 0,95 pour le correcteur
à source 30 px derrière, qui ne recopie plus ses propres arcs.

Toutes les passes de la toile s'ouvrent sur le même prélude (`FRAGMENT_PRELUDE`,
`shaderPrelude.ts`) : GLSL ES 3.00, nommé en première ligne — sans lui, Pixi compile en ES 1.00, où
un tableau constant ou une boucle sur un tableau d'uniformes échoue, et la passe pose du noir —, en
pleine précision, et ce qu'une passe reçoit. `shaderPrelude.test.ts` construit chacune et le
vérifie. La relecture d'une surface (`readback.ts` : enregistrer, la pipette, la baguette) la rend
droite sur le GPU, par la passe que le moteur garde (`straighteningPass`), dans une texture à elle,
avant de la lire : une boucle sur chaque octet, sur le fil de la page, prenait deux fois la passe
et sa lecture ensemble à chaque enregistrement d'un calque de 2048² (28 ms contre 15). WebGL 1, qui
ne compile pas le GLSL ES 3.00, la rend droite sur la page ; WebGPU la rend déjà droite.

Le verrou de transparence (`locked.alpha`, `keepsAlpha` sur la cible) se fait dans l'écriture même :
toute écriture sur la cible a le même mode (`blendOf`), `source-atop`
(`KEEPING_ALPHA`) sur un calque verrouillé, la couleur posée à l'alpha que chaque pixel avait. Rien
n'est relu, ni avant ni après. Ce mode, `destination-in` et `copy` sont ajoutés à l'état WebGL de
Pixi au montage, et de nouveau après une perte de contexte (`registerStrokeBlends`,
`strokeBlends.ts`) : le moteur des images demande WebGL (`preference: 'webgl'`) et, s'il obtient un
autre moteur de rendu ou WebGL 1, le journal le dit une fois par session et toute écriture est
refusée (`paintNoWebGL`, grisée et expliquée comme les autres refus) : sans ces modes, devenus
`normal`, ni les passes en GLSL ES 3.00, une écriture abîmerait le calque. Lire reste permis. Sous le verrou, le flou et
la netteté gardent l'alpha dans leur dernière passe : la couleur retouchée, rendue droite, à l'alpha
de l'ancien pixel, mêlée à l'ancienne par k ; l'alpha ne baisse jamais, et la couleur ne passe pas
par un alpha faible. La gomme et Effacer y posent la couleur d'arrière-plan de l'onglet (`laidOn`),
que la session pousse dans son moteur, l'onglet devant ou non (`useImageEngine`). Les modes de
fusion sont ceux que Pixi dessine, plus la teinte, que le moteur ajoute (`hueBlend.ts`) ; leur nom
OpenRaster est dans `canvasBlend.ts`.

Les réglages vont plus loin qu'ADS, qui n'avait que quatre curseurs. Un réglage appartient à un
calque, comme un effet : `LayerBase.adjustments` (`LayerAdjustment` : genre, `params`, `visible`,
`opacity`), de bas en haut, gardé avec la pile dans l'état du studio (`studio` du `.ora`, relu par
`reviveAdjustments`). Seul un calque qui dessine en porte (`holdsAdjustments`) : pixels, texte,
forme, et un groupe, réglé comme un tout. Chaque ajout, suppression, réglage ou déplacement est une
commande (`commandsAdjustments.ts`), donc une étape, que mènent `image.addAdjustment`,
`image.setAdjustment`, `image.removeAdjustment`, `image.moveAdjustment` ; `image.selectAdjustment`
choisit l'un d'eux, un état de session (`part` de la session, `pickedAdjustmentOf`) que
Détails montre et que Suppr supprime (`imageKeys.ts`, `aims`). Le moteur pose une passe par
réglage visible, dans l'ordre (`CanvasLayerGradings.ts`) : elles ne règlent que ce calque ; le
tableau n'est réécrit que s'il change, et une passe part avec son réglage. Pixi pose en `normal` un
nœud qui porte des passes, et le mode de fusion d'un sprite dans une passe lit la texture vide de
la passe, pas la pile ; un masque et un écrêtage sont de telles passes. Un calque réglé, ou dans un
autre mode que Normal sous un masque ou un écrêtage (`drawnApart`), est donc dessiné dans un nœud à
lui (`apartHolder`), autour de son écrêtage, son sprite posé en `normal` dedans ; ce nœud porte son
masque (la passe de masque de Pixi, `MaskFilter`, en tête plutôt qu'imbriquée sous l'écrêtage, où
elle ne coupait rien), ses réglages, puis son mode de fusion, une passe de plus qui lit ce qui est
dessous (`BLEND_PASSES` : les filtres de fusion de Pixi, ou une passe neutre dans le mélange du GPU
pour Produit et Écran). Un calque simple garde le chemin léger : son sprite fusionne lui-même.
Un groupe composé à part prend son mode de fusion de la même façon, après ses réglages — jamais
sur son nœud, dont les nœuds dedans qui héritent du leur (un hôte d'écrêtage, un calque à part)
prendraient le mode. Son opacité aussi est une passe à lui, entre ses réglages et son mode
(`fadeOf`) : sur le nœud, Pixi la multipliait dans chaque enfant, et deux calques qui se
recouvrent dans un groupe à 50 % se voyaient l'un à travers l'autre — ce qu'une fusion dans le
groupe, elle, ne montrait plus ; elle est gardée avec les autres passes de ses calques et de ses
groupes, et lâchée par le même balayage (`fadeOf`, `dropUnseen`). L'opacité
d'un réglage mêle le calque réglé au calque tel qu'il était (`uAmount`, `mixAmount`). Une fusion
passe d'abord l'aspect du calque du dessous dans ses pixels — son masque, ses réglages, son opacité
et son remplissage dans leur alpha (`bakeLook`) —, puis pose chaque calque du dessus tel qu'on le
voyait, ses réglages passés dans ses pixels avant qu'il soit posé dans son mode ; le calque
fusionné garde ce qu'une fusion garde (`keptByMerge`) : opacité et remplissage pleins, ni masque,
ni réglage, ni leur pli, et des pixels à la place d'un texte ou d'une forme — il se voit comme
avant, et rien de ce qui y est posé n'est coupé ni estompé par lui. Son masque est gardé pour
l'annulation avec ses pixels : un masque qui part alors que son calque reste est lâché, et ⌘Z le
rendait blanc. Un calque du dessous dans un autre mode que Normal est refusé (`mergeBlend`) : son
aspect dépend de ce qui est sous lui, que ses pixels ne peuvent pas garder ; aux pixels verrouillés
aussi (`paintLocked`) ; masqué, tant qu'un calque laissé hors de la fusion reste écrêté sur lui
(`mergeLook`) : la scène découpe celui-là par les pixels de sa base, masque ou pas, et la fusion
y passe le masque. Chaque calque du dessus est lu tel qu'on le voit puis lâché, l'un après
l'autre : dix calques réglés de 2048² tenus ensemble font 160 Mio. Un calque qui ne se voit
pas — masqué, ou dans un groupe masqué — n'entre jamais dans une fusion, et n'en sort pas sans être
vu : choisi avec d'autres, il reste où il est, tel qu'il est (`mergedOf`, `mergedDown`, sur
`shownLayers`). Un calque écrêté sur celui où il est fusionné y est posé découpé comme la scène le
découpe, par le même masque sur l'alpha : seul, coupé par ce que lit le pochoir de la scène — les
pixels du calque du dessous, sans son masque ni ses réglages, estompés par son opacité, copiés
avant que son aspect y passe (`clipOf`) —, puis posé dans son mode (`layClipped`) ; rien de cela
ne demande WebGL 2. Ce par quoi un calque est vu — la base où il est écrêté, les anciens
calques de réglage visibles au-dessus de lui, sur son niveau ou, écrêtés, sur son seul groupe
d'écrêtage, et chaque groupe qui le contient par ses réglages visibles, son opacité, son mode, son
masque, son isolement ou parce qu'il est masqué — se lit sur l'arbre que le moteur compose
(`lookChains`, dans `compositor.ts`, à partir de `composite`) ; une fusion, un groupement ou un
dégroupement qui le changerait pour un calque est refusé (`relooks` : `mergeLook`, `groupLook`,
`ungroupLook`), dans la commande comme dans les menus, sans rien calculer quand rien de tout cela
n'est dans la pile (`seenThrough`). Leurs passes sont en GLSL ES 3.00 : sans WebGL 2
(`gradesPixels`, une capacité de la page, qui ne change jamais, inconnue — donc permise — tant que
le moteur n'est pas monté ; `gradesPixelsAt` dans `canvasHosts.ts`, la seule lecture qu'en font les
règles et le port), rien ne les inscrit ni ne les lit. Les calques d'un `.psd` sont lus par les mêmes passes. Un trait s'écrit dans les pixels du calque à mesure qu'il avance : ce que la main voit
pendant qu'elle peint est déjà réglé. Un ancien calque
de réglage, `kind: 'adjustment'`, que plus rien ne crée, est un filtre posé sur ce qui est dessous
(`CanvasLayerTree.syncAdjustment`), lu et réglé comme avant, son opacité dosant son effet. Pour les deux, `layerFilters.ts` donne
sa passe à chaque genre (`gradingFor`, selon sa famille dans `KIND_PASS`, la seule table qui les
range) — les quatre curseurs par `createAdjustFilter`, Niveaux,
Courbes, Inverser, Seuil et Postériser par une table de 256 tons (`toneTable`,
`adjustmentParams.ts`) lue dans le shader, Teinte/Saturation et Noir et blanc par leur shader ; les
uniformes ne sont réécrits que quand les réglages que le genre lit changent. Les réglages, les
quatre curseurs compris (de -100 à 100, l'exposition en IL), sont une seule donnée (`params`, lus
par `readParams`, gardés dans le `.ora` ; un curseur enregistré avant dans la pile d'ADS, `values`,
y est relu), que règle `image.setAdjustment` (`adjustmentActions.ts`) pour tous les genres. `KIND_SETTINGS` dit ce que
chaque genre lit : le passage ne se redessine que sur eux, l'action refuse les autres champs,
`image.get` les rend (`settings`) et Détails les montre (`AdjustmentSettings.tsx`) ; l'éditeur de
courbe est le composant partagé `components/CurveField.tsx`, celui des particules et du feuillage.
Le gris d'une couleur, celui du Seuil comme celui d'un pinceau sur un masque (`greyOf`), est pesé
par `LUMA_WEIGHTS` (`color.ts`).

Deux sortes de règles gardent une fusion et un aplatissement. Les règles **pures**
(`paintRule.ts` : `mergeRule` — le calque du dessous absent, ou écrasé sur une ligne (le menu et
l'action le nomment : `mergeCrushed`), ou ses pixels verrouillés (`mergeLocked`), ou dans un autre
mode que Normal, ou un réglage que la page ne compile pas — et `composedRule`
pour l'image composée : aplatissement, export à plat, image vivante de la scène) se lisent sur la
pile seule : les menus (`layerRules.ts`), l'action et la commande les appellent, et la commande les
relit sur la pile que reçoit chaque application, un rétablissement ou un saut dans l'historique
compris (`withPixels`, `restructure`). La **disponibilité** du moteur (`mergeReady`, et `mergePlan`
derrière lui, que `mergeInto` suit aussi ; `flattenReady`) n'est vraie que de la pile qu'il
dessine : elle n'est demandée qu'au moment où la modification est faite, et refuse alors sans rien
pousser.

Pendant un saut, la pile n'est écrite qu'à la fin (`canvasSteps`) : le moteur est en retard sur
les pas que l'historique rejoue. Chaque pas qui touche des pixels l'amène donc d'abord à la pile
d'où il part (`sync`, dans `withPixels` à l'application comme à l'annulation, le quart de tour,
l'inversion d'un masque, un trait rejoué) : ce qu'il garde, recoupe, copie ou pose est celui de
cette pile — un calque ajouté juste avant un recadrage est recoupé où le recadrage l'a coupé, la
copie où va une fusion est gardée pour l'annulation. Un pas qui ne peut pas être fait — sa règle
pure refusant la pile qu'il reçoit, le moteur toujours incapable de le dessiner, un trait sans
tuiles, des pixels gardés qui ne sont plus là à l'annulation — le dit tout de suite (`failed`, dans
`@/core/history`), l'état restant ce qu'il était : pas fait, il n'est jamais poussé, ou, rétabli,
il part avec tous les pas enregistrés après lui ; pas défait, il reste fait — l'historique se tient
sur lui (`dropped`) — et part avec tous les pas sous lui, le futur restant : les pas au-dessus
ont été défaits proprement et se refont toujours. Une pile où il n'a rien à faire n'est pas un
échec : rien n'est gardé ni changé, et un geste dont une partie ne bouge pas est fait quand même,
comme le dit `refuses` de `composed`. Un saut va dans un seul sens et s'arrête là, sans jamais
refaire ce qu'il vient de défaire. Ce qu'il avait gardé est
rendu au moteur (`release`). Abandonner le dernier pas (`discardLastCanvasStep`, un geste qui
n'aboutit pas : un repère ramené sur sa règle, un texte laissé vide) ne vise que le pas nommé, tant
qu'il est la dernière entrée — jamais celui sur lequel se tient un historique vidé — et suit la
même règle (`discardLast`, par `undo`) ; ces pas-là (un repère, un calque ajouté) sont simples
et ne peuvent pas échouer. Un geste (`runCoalescing`) ne fusionne que des pas simples — leur
`apply` et leur `revert`, rien d'autre : l'entrée garde l'annulation du premier et l'application
du dernier, et une copie gardée, un maintien ou des parties se perdraient avec le reste. Un pas
qui peut échouer fusionne : l'entrée demande `failed` à la moitié qui a joué en dernier, le
premier après une annulation, le dernier après un rétablissement (`coalesce`). Un pas fait de
plusieurs (`composed`) est fait ou défait en entier, jamais à moitié, et ne porte `failed`,
`canRevert`, `hold`, `discard` et ses `parts` que si une partie en a : un geste de parties simples
reste simple et fusionne. Une partie qui ne peut pas être faite défait celles faites avant elle — ce
qu'elles viennent de garder est là, elles le peuvent — et leur fait lâcher ce qu'elles tenaient
(`discard` : les copies gardées, une image en attente d'un calque qui ne viendra pas, une surface
qu'il a quittée, `dropPictures`). Avant de défaire, il demande à chaque partie si elle le peut
(`canRevert` : les copies qu'elle a gardées encore là, `holdsSurfaces`) ; une seule qui ne le
peut pas, et aucune n'est défaite : le pas reste fait, selon la règle de `failed`. `canRevert`
n'est demandé qu'à ce qui peut être une partie : un trait ne l'est jamais et n'en a pas. Une
partie qui échouerait quand même serait une erreur de programme, levée comme toute autre.
Chaque entrée appliquée ou défaite est un pas pour le budget des copies (`holdStep`, le
`hold` du port de `withPixels`), et un pas composé tient ses parties d'un bout à l'autre
(`holding`) : ce qu'elles gardent reste sur la carte jusqu'au pas suivant (`taking`) — sorties de
la carte par une partie suivante, les copies d'une partie manquaient à son retour en arrière et au
⌘Z d'après —, et les plus anciens partent. Un saut, dont les pas se suivent d'un trait, est pesé à
chaque pas : la carte n'y garde jamais plus que son budget et un pas. Un pas plus lourd que tout
le budget de la carte reste annulable tant qu'il est le dernier. Le pas suivant peut évincer les
tuiles d'un trait (`PixelPatches.end`) et les copies d'une modification de structure qui ne tiennent
plus dans le budget de la carte (plus bas) : l'historique s'arrête alors là, avec les pas sous
lui. Ses parties gardent sous leur propre
identifiant, et `sweepSteps` les lâche avec lui (`parts`, les identifiants de ce qui
reste comparés à ceux de ce qui était). Un pas qui échoue à moitié redonne au moteur la pile d'où
il partait (`rehand`, l'hôte appelé directement), que le magasin, la voyant inchangée, ne lui
aurait jamais rendue. Un ⌘Z, un ⇧⌘Z ou un saut qui s'arrête ainsi avant le pas demandé
(`reached`) répond `stopped` (`CanvasMove`) et l'écrit une fois au Journal ; `image.undo`,
`image.redo` et `history.undoTo`, pour tout historique, le disent à l'agent par la même phrase,
qui ne prête aucune cause à l'arrêt (`undoHistory.stopped`, `stoppedWords`).
Un déplacement dit avoir bougé quand l'historique a changé (`moved`, `createKeyedHistory`) ; pour
une image, il dit d'abord s'il est arrivé au pas demandé (`reached`), sinon `stopped`. ⌘Z, ⇧⌘Z,
le saut et une modification de structure attendent qu'un geste à la main dans l'onglet soit fini
(`handsOff`, comme un trait par appel) : passés sur un trait en cours, ils lui faisaient reposer
ses pixels du moment de la pression par-dessus ce qu'ils changeaient. Annulé, un pas de structure
rend sa pile en gardant le calque armé et les dépliages faits depuis (`restructure`, `kept`) ;
une règle qui refuse au rétablissement le fait échouer (`failed`). Un pas qui avance d'un cran —
un quart de tour, un retournement, un masque inversé (`relative`) — ne fusionne jamais. Amené à
un pas, le moteur peut refaire ses surfaces et lâcher les tuiles
des traits (un redimensionnement) : les traits qu'il oublie ainsi sont mis de côté pendant le
déplacement et ôtés de l'historique en une écriture une fois qu'il a écrit (`moving`,
`forgetCanvasStep`), jamais avant, sans quoi son écriture les remettait ; un déplacement fait à
l'intérieur d'un autre les laisse à celui du dehors. Là où un pas s'arrête, le magasin donne la
pile au moteur — celle qu'il écrit, ou la même redonnée (`rehand`) — : `mergeInto`,
`restoreSurfaces`, `recutSurfaces`, `resampleSurfaces` et `applyMask` ne dessinent pas eux-mêmes,
et l'écran attend la fin du déplacement (`stepTo`) — un saut par-dessus soixante traits le
dessine une fois, non soixante ; ce que lit un pas est dans les textures des calques, écrites tout
de suite. Ce qu'une application précédente avait gardé n'est jamais rendu par l'annulation d'une
application qui n'a rien fait.

Les copies d'une modification de structure (recadrage, taille de l'image ou du canevas, fusion,
aplatissement, masque supprimé ou appliqué, calque supprimé) tiennent dans un seul budget de la
carte, pour toutes les images ouvertes : 768 Mio (`CARD_BUDGET`, `cardBudget.ts`). Une image a
2048 pixels de côté au plus (`MAX_PICTURE_SIDE`) : 16 Mio un calque en octets, 64 en flottants.
Chaque moteur y inscrit ce qu'il garde (`holdOnCard`, `holdings`), et la carte est pesée à la fin
de chaque pas, tout de suite (`weighCard`) : rien n'est relu, rien n'attend que la page soit au
repos, et WebGPU, WebGL et les flottants passent par le même chemin. Du plus récent au plus ancien,
quelle que soit l'image (`stepOrder`) : la copie la plus récente reste toujours, par sa place et
non son poids (une copie de rien, un groupe, faisait passer celle d'avant pour la plus récente), et
celles du dernier pas restent jusqu'au pas suivant (`taking`). De la première qui n'y tient plus,
toutes les plus anciennes de son image partent avec elle, même légères (`loseFrom`) :
l'annulation s'arrête à son pas, et rien sous lui ne serait plus atteint. `holdsSurfaces` dit si
les copies d'un pas sont encore là, et `canRevert` le dit à l'historique, qui s'arrête plutôt que
de rendre un calque vide. Les tuiles d'un trait (`PixelPatches`) sont pesées dans le même budget,
au rang du trait, une fois le trait fini : tenues à part (256 Mio par image), quatre images en
gardaient un gigaoctet à côté de ce que la carte comptait. Le dernier trait reste gardé jusqu'au
suivant qui enregistre quelque chose : un appui que la sélection coupe tout entier ne l'ôte pas.

Les calques qu'un pas ôte de la pile (aplatir, fusionner, supprimer : `departingOf`) ne sont pas
copiés : leur surface même passe aux copies de ce pas (`keepSurfaces` et ses `departing`, `hold`),
pesée avec elles, et revient au ⌘Z. Tenues à part, dans un petit budget à elles (64 Mio, quatre
calques de 2048²), ces surfaces partaient sans rien dire : vingt calques aplatis puis
l'aplatissement annulé en rendaient seize vides. Au ⌘Z, `restoreSurfaces` les rend toutes au même
rang, le plus récent, jusqu'à ce que la pile les reprenne (`takeHeld`) : chacune à son rang, la
plus récente seule était gardée, et treize calques en flottants aplatis revenaient en partie
vides. Une surface qu'aucun pas ne réclame (un calque de
texte resté vide, ôté par l'éditeur) est pesée seule, la plus récente gardée. Un recadrage d'une
image de 2048² à cinq calques pèse 80 Mio : six se défont un à un ; vingt calques aplatis reviennent
tous, chacun avec sa surface ; cinquante aplatis puis recadrés, le recadrage se défait, puis
l'historique s'arrête à l'aplatissement (`imageCropUndo.test.ts`).

Le menu Filtre est l'ajout de l'éditeur. Un filtre est d'abord une donnée : `pictureFilter.ts` le
dit avec chacun de ses réglages résolus, comme le moteur le fait tourner ; `filterSettings.ts`, côté
éditeur, dit ses réglages tels qu'on les donne (ce qu'il lit, bornes, défauts) : une seule table,
que lisent le schéma de `image.applyFilter`, ses refus, les lignes de Détails et ses défauts.
`filterPlan.ts` change un filtre en passes GPU, en données, sans Pixi, et donc testé sans GPU :
chaque passe est un shader de `filterPasses.ts`, avec ses uniformes, la texture qu'elle lit et celle
qu'elle écrit. Une passe est un maillage sur toute sa texture (`meshPasses.ts`, comme les styles de
calque) et lit ses sources elle-même, par leurs pixels, bornées au bord ou repliées (`uWrap`, pour
le Décalage et une carte de normales sans couture). Elle lit des pixels
prémultipliés : celles qui travaillent la couleur (netteté, bruit, estampage, normales) la
reprennent d'abord en couleur pure. Le flou gaussien divise l'image par deux tant que l'écart
dépasse 6 pixels, puis la regrandit (`halvingBlur`, que les styles de calque suivent aussi) : ses
prises restent à un pixel l'une de l'autre, et un grand flou ne fait pas de peigne. Un flou
rectangulaire ou directionnel va par étages de 32 prises au plus, chaque étage espacé de la longueur
du précédent. La médiane trie le carré entier jusqu'à 5 × 5, puis une ligne et une colonne. Chaque
passe commence par le prélude de la toile (`FRAGMENT_PRELUDE`, `#version 300 es`) : sans cette
ligne, Pixi compile le fragment en GLSL ES 1.00, où `texelFetch` et les entiers n'existent pas.
`FilterKit` exécute un plan et garde ses textures d'un aperçu à l'autre, aux seules tailles du
dernier plan ; il vérifie d'abord que chaque programme se lie sur la carte : sinon rien n'est
dessiné ni écrit, et l'action le dit (`filterBroken`), au lieu de vider le calque.
`CanvasFilters.filterLayer` pose le résultat à la place de l'ancien par la seule écriture de tous
les outils (`layDown`, `writeOn`) : un sprite en `REPLACING`, sous le pochoir de la sélection et
estompé le long d'une sélection adoucie (`CanvasSoftCut`) ; les tuiles de la boîte de la sélection,
ou du calque entier, sont gardées pour l'annulation. Sur une transparence verrouillée, le plan finit
par une passe `opaque` (la couleur pure du résultat, couvrant tout), posée en `KEEPING_ALPHA` à
l'alpha de chaque pixel, comme les outils. Un filtre travaille les pixels du calque, jamais son
aspect réglé : ses réglages se posent ensuite par-dessus. `previewFilter` montre la même chose sur
le sprite du calque, à la place de ses pixels : le résultat du filtre tel quel quand rien de
l'ancien ne reste, sinon une copie du calque où il est posé (une sélection, une transparence
verrouillée). Rien n'est écrit, aucune étape ; une seule méthode change ce que montre le sprite d'un
calque (`showOnSurface`, `CanvasMasks.ts`), et avec lui les pochoirs des calques écrêtés, la vue du
masque seul et le look d'un calque stylé : l'aperçu, sa fin et `asDocument`, qui le retire le temps
d'un enregistrement. Un filtre qu'on règle n'a pas de fenêtre : il est un état de session de l'image
(`filtering`, `stores/canvasViews.ts`), comme le cadre de recadrage. `image.showFilter` le commence,
`image.setFilter` change ses réglages (la section en tête de Détails, `FilterSection.tsx`, faite des
lignes partagées), `image.applyFilter` sans filtre l'applique et `image.cancelFilter` l'abandonne —
✓ et ✕ de la barre d'options, comme le recadrage. `filterSession.ts` suit les stores : un aperçu par
image d'affichage quand ses réglages, la sélection ou les couleurs des Nuages changent, et l'abandon
quand un autre outil est armé, que le masque change ou que l'image ou son historique bouge. Pendant
ce temps la toile est à la main (`useImageEngine`). ⏎ est la touche du recadrage et du filtre à la
fois : les deux ne sont jamais en attente ensemble, et `commandsFor` rend les commandes qui se
partagent une touche (`IN_TURN`, `command.ts`), dans leur ordre, dont la première qui répond la
prend. Échap de même : abandonner le filtre, terminer le sous-tracé de la plume
(`image.endSubpath`), abandonner le recadrage, puis désélectionner — `image.deselect` ne fait que
désélectionner, si bien qu'un agent qui désélectionne pendant un filtre garde le filtre en attente.
Le tour ne passe à la portée de la scène que tant que Désélectionner répond à la même touche
(`passesTurn`) : une commande de l'image remappée ailleurs garde sa touche. `filterMemory.ts` garde
le dernier filtre (`image.repeatFilter`, ⌃⌥F sur Mac, Ctrl+Alt+F ailleurs) et les derniers réglages
de chacun.

Les styles de calque sont l'ajout de l'éditeur (ADS n'en avait pas) : une donnée du calque
(`styles`, `LayerStyles` dans `canvasLayers.ts`), un style par genre, chacun portant tous les champs
et ne lisant que les siens (`STYLE_FIELDS`), comme les réglages ; leurs défauts, leurs intervalles
et le calcul des passes sont purs (`layerStyles.ts`). Une seule commande (`setLayerStyles`, nommée
par le genre et les champs réglés : un curseur tiré se fond en une étape), que posent
`image.setLayerStyle` et `image.removeLayerStyle` (`styleActions.ts`) ; les refus sont dans
`layerRules.ts` (`styleless`, `styleOn`, `unstyled`, `styleMissing`, `mergeStyled`), lus par
l'action, le menu Image › Styles de calque et le bouton « Ajouter un style » de Calques, qui tracent
les mêmes lignes (`STYLE_ENTRIES`). Dans Calques, les styles sont des lignes sous leur calque comme
les réglages, par le même chemin : `LayerPart` (`layerNodes.ts`, les styles au-dessus des réglages,
dans l'ordre de Photoshop, sans glisser) et `LayerPartRow`, l'œil posant `enabled`. Le choix d'une
de ces lignes est un état de session unique, réglage ou style (`part`, `PartPick`,
`stores/canvasViews.ts`) : `pickedAdjustmentOf` et `pickedStyleOf` le lisent contre la pile, et
`letGoOfStalePicks` le lâche quand un autre calque est armé ou que la partie s'en va, annulation
comprise. `image.selectLayerStyle` le pose (`pickPart`), un style ajouté est choisi d'office,
Détails montre alors `LayerStyleDetails.tsx`, et Suppr ou la corbeille prennent `removeStyle`
(`removalOf`) : `image.removeLayerStyle` sans style retire celui choisi, `all` les retire tous. Le
repli des lignes d'un calque (`adjustmentsFolded`, nom gardé pour les `.ora`) couvre ses styles
(`folds`, `wearsStyles`) et s'en va avec la dernière (`carrying`). Le `.ora` les garde dans
`studio`, relus champ par champ dans leurs bornes (`readStyles`) ; un style tracé rend un calque non
« simple » (`drawsPlain`), et un style éteint garde le `.ora` à ⌘S (`needsLayers`) : un PNG n'en
garderait rien.

Le moteur dessine le « look » de chaque calque stylé (`layerStyler.ts`) : une texture à la taille de
l'image, ses pixels et ses effets, que l'arbre montre à la place du sprite du calque (`attach`, le
nœud `styled` de `compositor.ts`), sous la fusion et l'opacité du calque — ou, dans son nœud à part
(`drawnApart` : écrêté dans un autre mode que Normal), à la place de ce que ce nœud dessine, la
fusion en dernière passe. Le masque et les réglages sont alors dans le look, pas dans les passes du
nœud (`hangLayerPasses`). Dans l'espace de l'image
et non à l'écran : une ombre tombe du même côté quel que soit le calque tourné, et ⌘S, une fusion,
un aplatissement et le `.psd` lisent les pixels mêmes que l'écran montre, en couleur droite
(`readStraight`). Il part de la source du calque — ses pixels placés dans l'image, passés par ses
réglages (`gradingsOf`, dans `drawMasked` : les réglages d'abord, les styles ensuite, si bien qu'un
contour garde sa couleur), son masque découpé comme l'arbre le découpe, avec une marge
autour de l'image pour ce qui en dépasse (`styleMargin`, plafonnée à 512) — puis, selon les styles :
la distance de chaque pixel au bord du calque, par un remplissage par sauts (jump flood : les pixels
du bord marqués, puis log2 de la portée passes de 9 lectures, `jumpSteps`), que lisent le contour et
le grossi ; les caches (`matteOf` : la part de la taille grossie net, le reste flouté, d'un écart de
la moitié, comme le « Copier le CSS » de Photoshop), coupées à pleine taille ou déjà à demi-taille,
réduites de moitié jusqu'au niveau où le flou garde des prises espacées d'un pixel (`blurPlan`, le
planificateur du flou gaussien, `halvingBlur` : un écart de 4 pixels au plus à ce niveau, ce que les
réductions et l'agrandissement bilinéaire floutent déjà retranché), floutées en travers puis en
long par les passes `half` et `gauss` du menu Filtre ; enfin la composition, en une passe, dans
l'ordre de Photoshop. Elle compose deux régions séparées par l'alpha du calque, chacune relative à
elle-même, puis les additionne : dedans, les pixels à l'opacité du fond puis l'incrustation (les 24
modes de fusion du calque), la lueur interne, l'ombre interne et le contour intérieur ; dehors,
l'ombre portée, la lueur externe et le contour extérieur. Un pixel couvert à moitié reçoit la moitié
de chacune : un bord lissé garde sa couverture, sans l'anneau pâle que laisseraient le contour et
les pixels posés l'un sur l'autre. Chaque partie est gardée tant que ce qui l'a faite tient (`Look`)
: une couleur réglée ne refait que la composition, un trait refait tout, dans les textures déjà
tenues. Le moteur compose avant chaque image et chaque lecture (`refreshStyles` dans `render` et
`asDocument`, `lookOf` pour une fusion et le `.psd`), et ne refait rien tant que ni la pile ni un
pixel n'a changé (`refreshed`) : un panoramique, un zoom, un survol ne coûtent rien. Le look d'un
calque caché, ou dans un groupe caché, attend d'être montré ou lu ; il garde ses textures (quatre ou
cinq à la taille de l'image), que libèrent seulement ses styles retirés ou tous éteints, le calque retiré et la
fermeture de l'image (`forget`, `dispose`). Un filtre qu'on règle sur un calque stylé refait son
look à chaque aperçu (`stale`). Taille de l'image met les tailles et distances des styles à
l'échelle (`scaledStyles`). Une fusion dessine le look d'un calque stylé dans celui du dessous ;
celui du dessous, s'il est stylé, y inscrit d'abord le sien (`bakeLook`) — exact seulement là où
le look recouvre ses pixels point pour point, si bien que `mergeRule` refuse (`mergeStyled`) quand
lui ou ses groupes sont déplacés, tournés ou mis à l'échelle ; `keptByMerge` lui retire ses styles.
Sans WebGL 2, les styles comptent parmi ce qui ne s'inscrit pas dans des pixels (`runsGrading`).

Les sept passes (`styleShaders.ts`, et `half` et `gauss` de `filterPasses.ts`, réunies dans
`stylePasses.ts`) passent, comme celles du menu Filtre, par `MeshPasses` (`meshPasses.ts`) : des
maillages Pixi (`Mesh`), un quadrilatère à la taille de leur cible et un shader chacun, et une
réserve de textures par taille et par format (`TextureSpares`) : celle des styles ne garde que les
tailles de la dernière passe (`keepOnly`, comme les filtres) — un filtre Pixi tracerait d'abord son
nœud dans une texture de la réserve de Pixi, arrondie à la puissance de deux (un calque de 2048² et
la marge d'un style en garderaient une de 4096², quatre fois sa taille) et la remplirait à chaque
passe : chaque fragment est en GLSL ES 3.00 (`#version 300 es` en tête, sans quoi Pixi le
compile en GLSL ES 1.00), lit chaque texture à sa propre taille et travaille en couleur droite, la
source prémultipliée divisée par son alpha. Leur tête est le `FRAGMENT_PRELUDE` de toutes les
passes, que `shaderPrelude.test.ts` vérifie, et le pixel qu'une passe écrit se trouve d'une seule
façon (`PIXEL_HERE`, la coordonnée dans son entrée plus le coin de son cadre de sortie, nul pour un
maillage qui couvre sa cible). Sur une image en flottants, la source d'un look et le look lui-même
sont dans le format de l'image, ses couleurs en lumière linéaire : la lumière au-delà de 1 traverse
les styles (un éclat intérieur sur une lumière de 4 en garde plus de 3) ; la distance et les caches,
qui ne tiennent pas de lumière, restent en octets. Un calque stylé ne garde que son look composé
(`Look`) : la source, la distance et les caches sont empruntés à la réserve pour le dessiner et lui
sont rendus — gardés par calque, ils pesaient cinq images un calque stylé, 82 Mio à 2048² en
octets et 230 en flottants. Le mode de fusion d'un style (celui de la
superposition de couleur) suit la règle des calques (`blendRefusal`) : grisé, avec sa raison, quand
il couperait la lumière. `setLayerStyles` refuse, comme `setLayerBlend` pour un calque, un
changement qui en fait entrer un — un style ajouté avec lui, ou un mode changé pour lui —, si bien
qu'un style collé ou rejoué n'en coupe pas davantage. Allumer ou éteindre un style n'est jamais
refusé : un `.exr` arrivé avec une incrustation couleur en Superposition l'éteint et la rallume
librement. La règle est écrite une fois (`blendCutsFloat`, `styleCutsFloat`, `floatRules.ts`) ;
`image.setLayerStyle` refuse le reste avec la phrase de la règle des calques, le style nommé et un
remède de plus, le supprimer. Le refus est la règle `refuses` de la commande : ni étape vide sous
⌘Z, ni geste ramené avant son premier mouvement. Toutes sont compilées et liées une fois sur le GPU
avant la première (`failure`) : une qui échoue, et les calques se dessinent sans leurs styles, le
journal disant pourquoi avec les mots du compilateur — jamais un calque vidé. Le `.psd` ne porte pas
les effets de Photoshop (`lfx2`) : un calque stylé y est son look, opacité du fond comprise, sur ce
que ses effets couvrent (`styleReach` ; `LayerPicture.styled`, `rasterized` dans la réponse
d'`image.exportPsd`).

Plusieurs calques se choisissent comme les acteurs de l'Outliner : le même `Tree` et les mêmes
règles (`helpers/selection.ts`), ⇧ + flèche compris, que `Tree` porte pour toutes les listes. Le
choix est un état de session (`layers` de la session, `stores/canvasViews.ts`), jamais une étape :
`picksOf` le lit contre la pile et ne le garde que tant que son dernier calque est l'actif — un
ajout, une suppression ou un `image.selectLayers` d'un seul calque le ramène à l'actif seul ; le
même tableau revient tant que le choix ne change pas, si bien qu'une ligne de Calques ne se
redessine que pour elle-même. Les actions sur la
pile prennent `layerIds` (ou les calques choisis) et font une seule commande : plusieurs commandes
d'un calque réunies (`composed`), ou les commandes de plusieurs de `commandsStructure.ts` —
`groupLayers` d'où qu'ils viennent, `mergeLayers` (le moteur dessine chacun dans le plus bas,
`mergeLayersKeeping`), `moveBlock` pour un glisser de plusieurs lignes. `pickedInOrderOf` les met
dans l'ordre du dessin et laisse à un groupe choisi ce qu'il contient. Les refus de `layerRules.ts`
prennent l'ensemble et nomment le calque en cause (`Refused`) ; le menu Image les lit sur les
calques choisis. L'outil Déplacer emporte les calques choisis (`layerPort`) et les flèches les
décalent (`image.nudge`) du même pas dans l'image, chacun pris dans l'espace de ses groupes
(`movedBy`) : sous un groupe tourné, un pas à droite n'est pas un pas le long de son `x`. Un calque
verrouillé en position parmi eux, et rien ne bouge (`moveRefusal`, une seule phrase pour les deux).

Pivoter, retourner et rééchantillonner (`transformActions.ts`) passent par les commandes de
`commandsStructure.ts` : un quart de tour fait tourner les pixels par le moteur (`turnQuarter`,
port `turn`) et conjugue la place de chaque calque, groupes et calques des groupes compris — un
texte et une forme, redessinés depuis leur état, gardent leurs pixels et prennent le quart dans
leur angle, à tous les niveaux ; un demi-tour et une symétrie sont des échelles négatives posées sur le premier niveau (exactes, sans
rééchantillonnage) ; Taille de l'image redessine chaque surface à la nouvelle taille
(`resampleSurfaces`, `resampleKeeping`) et ne garde dans l'état que les positions ; les repères
suivent (`guidesThrough`). Un calque qui change de groupe garde sa place à l'écran : `hungUnder`
recompose sa transformation avec celles des groupes qu'il quitte et qu'il rejoint
(`levelMatrix`, `rehung`, `transformOf` dans `layerSpace.ts`). La grille de pixel art, la
densité, le mode colorimétrique et la profondeur d'ADS sont retirés : une texture de jeu n'en a
pas besoin.

Les vignettes de Calques viennent du moteur (`CanvasPictures.ts`) : chaque surface porte une
version, montée à chaque écriture de pixels (`wrote`) ; après un trait fini, un retour de pixels ou
une commande, il attend 200 ms de calme puis réduit à 48 px les seules surfaces écrites depuis
(`onThumbnails`) — les autres vignettes gardent le même objet. ⌘S lit la même version : une
surface que rien n'a touchée garde ses octets déjà encodés (`pixelSnapshots`), lâchés dès qu'elle
est écrite — un PNG seulement : un calque lu d'un JPEG est encodé, jamais rangé tel quel en
`data/….png`. Un texte et une forme, redessinés depuis leur état, n'y sont pas ; leurs masques si.
`stores/canvasViews.ts` garde les vignettes avec le reste de la session de l'image (`sessions` :
vue, outil, sélection, couleurs, vignettes).

L'export (`exportActions.ts`, `exportPicture.ts`) écrit à côté de l'image sous un nom libre : PNG,
JPEG et WebP sont encodés par le navigateur depuis la toile que le moteur extrait (`flatten`,
`encodedOf`), jamais en passant par un PNG, et le `.psd` est écrit sans bibliothèque (`shared/domain/psdDocument.ts` :
en-tête, calques en PackBits, nom unicode `luni`, clé de fusion de chacun des 24 modes, l'image
composée en dernier). Ses calques viennent du moteur (`layerPictures`, un générateur) : chacun placé
sous ses groupes (`placementOf`, le même placement que le pinceau, le champ de texte et le cadre
de l'outil Déplacement, dont une poignée tirée est ramenée sous les groupes du calque), coupé
par son masque (`maskedPixels`), lu sur la seule zone qu'il couvre dans le cadre, puis emballé
avant que le suivant soit lu ; l'image composée n'est lue qu'après eux, et les morceaux ne sont
joints qu'une fois, à la fin. Les réglages d'un calque sont pris dans ses pixels ; les groupes
sont dépliés, leurs réglages et un ancien calque de réglage ne sont que dans la composition, et
leurs noms reviennent dans `skipped`.

Les outils et les opérations (lot 2) suivent le même chemin. Chaque capacité est une action
`image.*` (`features/image/actions.ts`, `layerActions.ts`, `selectionActions.ts`,
`drawActions.ts`, l'aide commune dans `actionSupport.ts`) ; une modification est une commande, donc
une étape d'annulation. Une action prend le geste d'un champ (`editStep`) avant sa première
attente : un curseur tiré dans un panneau fait une seule étape. Les opérations dont les pixels
changent avec la pile — fusionner, aplatir, dupliquer, recadrer, redimensionner — sont l'ajout de
l'éditeur (`commandsSurfaces.ts`, `CanvasStructure.ts`, `structurePort.ts`) : la commande copie
d'abord les surfaces qu'elle va changer et les rend à l'annulation, et refait sa moitié pixels au
rétablissement ; chaque entrée a son propre id (son genre et un jeton), au nom duquel sont
gardées ses copies. Elles partent, avec les tuiles d'un trait, quand l'entrée quitte l'historique
sans être annulée — Abandonner l'historique, la limite de 100 pas (`releaseSteps`,
`canvasHosts.ts`) ; un calque retiré retrouve ses pixels par les surfaces que le moteur garde déjà.
Le cadre de recadrage part avec le moteur où il est tracé : une image relue n'en a plus.
ADS faisait la moitié pixels hors de l'historique : ⌘Z rendait le cadre d'un recadrage, pas ses
pixels. Un recadrage et une taille de zone de travail recoupent chaque surface là où se trouve sa
partie visible (`reframe.ts`) : un calque déplacé, ou dans un groupe déplacé, tourné ou mis à
l'échelle, garde exactement ce que le cadre montrait — par un décalage en pixels entiers quand il
suffit, sinon redessiné tel qu'il est vu ; un groupe garde sa place, sauf s'il porte un masque non
lié. Les sélections se combinent sur une grille (`selectionOps.ts` : ajouter, soustraire,
intersecter, inverser, déplacer), posée sur la seule zone que la combinaison peut changer, une case
par pixel — une image a 2048 de côté au plus, quatre millions de cases ; elles restent un état de
session, hors historique.

Une case de sélection va de 0 à 255 : entre les deux, le pixel est pris en partie (un contour
progressif, le lissage de la baguette). Les combinaisons gardent ce fondu (le plus pris pour
ajouter, le moins pour intersecter, ce qui reste pour soustraire) ; les fourmis, le clic qui
déplace une sélection et ce que lisent Étendre et Généraliser suivent la ligne des cases prises à
moitié (`HALF`, `canvasSelection.ts`). Modifier la sélection (`selectionRefine.ts`) travaille sur
une grille posée sur la sélection et ce qu'elle peut atteindre : le contour progressif est un
gaussien (trois boîtes, ou le noyau lui-même sous trois écarts), Dilater, Contracter et Cadre une
transformée de distance exacte (Felzenszwalb), Lisser une majorité sur un carré ; tout est
linéaire en cases, quel que soit le rayon (de 0,1 à 0,7 s pour 2048² cases). La baguette
(`wand.ts`) lisse son bord en moyennant chaque case sur ses huit voisines (`meanOfNine`, que la
sélection rapide prend aussi), tenue de son côté de la moitié, et lit l'image vue (`sampleAll`) en
dessinant le monde au pixel, une case par pixel (`CanvasRegions.ts`, qui tient la baguette, Étendre,
Généraliser et la sélection rapide). Ce qu'elle peut lire, une seule règle le dit
(`colourReadRule`, `paintRule.ts`) : la règle de l'image composée pour l'image vue, celle du calque
et de ses réglages sinon ; la lecture la suit, l'outil avant l'appui, et le menu Étendre.

Ce qui découpe une écriture dépend de la sélection. Dure, c'est le pochoir de toujours (`clipped`,
un passage). Adoucie, `writeOn` demande à `CanvasSoftCut.ts` avant et après l'écriture : la région
que l'écriture peut changer est lue avant, l'écriture passe par le pochoir de tout ce que la
sélection prend un peu, la région est relue, la sélection est posée dans les pixels de la surface
(`selectionMask.ts`, une texture de ses cases), puis la région est vidée et reposée en une passe
`avant × (1 − m) + après × m` (`SOFT_CUT`). Une seule règle pour tous les outils, quel que soit
leur mode de fusion : la gomme, le flou et Effacer s'estompent comme le pinceau. Un trait, dont
chaque passe repose ce que la surface tenait à l'appui avec sa couverture par-dessus
(`StrokeBuffer`), s'estompe depuis ce même état (`under`) et jamais depuis ce que sa passe
précédente a laissé, déjà estompé : une main lente durcirait sinon le bord. Un masque fait d'une
sélection adoucie est dessiné de ses cases (`paintMask`).

La sélection rapide (`quickSelect.ts`) lit l'image une fois par trait, sur les cases de la
baguette, en couleurs droites puis adoucies sur 3 × 3 (le grain d'une texture ne fait pas un bord),
et la garde tant que rien n'a changé (`readQuick`). Chaque touche prend les cases sous le disque et
pousse depuis chacune vers les voisines dont la couleur reste à la tolérance de la case de départ
(24 à 72, selon la dispersion sous le disque) et ne saute pas plus de la moitié de cette tolérance
d'une case à l'autre ; puis l'anneau de cases brutes que l'adoucissement a brouillé le long du
bord. Une case ne change qu'une fois par trait : un trait coûte ce qu'il atteint. La sélection
affichée est refaite une fois par image (`showQuick`), jamais à chaque mouvement.

Le dégradé linéaire et le réfléchi (un linéaire depuis le miroir de son bout, trois arrêts) sont le
`FillGradient` de Pixi ; le radial, l'angulaire et le losange, que Pixi ne dessine pas, sont
calculés dans la page (`gradientPixels`, une table de 1024 teintes) sur la boîte de la sélection,
ou l'image, à des cases pas plus fines que celles d'une sélection, et posés comme une image.

La colonne d'outils (`imageTools.ts`) et la barre d'options (`ImageToolOptions.tsx`) sont le
`Toolbar` partagé ; un outil armé est un identifiant (`selectEllipse`, `shapeStar`…) que
`engineToolOf` traduit pour le moteur. Le menu Image et les lignes de la fenêtre
(`imageMenus.ts`) portent chaque outil et chaque opération avec sa commande (`canvas.*`,
`commandRegistry.ts`) : l'onglet d'image tient la portée `canvas` (`holdFrontScope`) dès qu'il
est devant — pendant que l'image s'ouvre et qu'un texte se tape aussi : ⌘= zoome l'image, pas la
page —, que le seul écouteur de la page (`useGlobalShortcuts`) parcourt avant celles du niveau, et
ses touches passent par ces lignes (`commandAnswer`) : elles ne font rien là où la ligne est grisée.
Chaque opération sur la pile est écrite une fois avec son action et la règle par laquelle l'action
refuse (`PICTURE_OPERATIONS`, `layerRules.ts`) ; le menu Image, les verbes d'Édition d'une image
(`imageKeys.ts` : Dupliquer, Grouper, Dégrouper, Supprimer…) et le panneau Calques, ses boutons
comme ses menus, se grisent tous par `refusalAt` (`imageMenus.ts`) : d'abord l'image ouverte et
aucun texte en saisie — le texte en saisie ne compte que tant que son calque en est un de la pile
(`typingOf`) —, puis la règle. Annuler et Rétablir se grisent sur l'historique devant, lu
une fois (`frontHistory`, `historySources.ts`) : celui du document qui en garde un, celui de la
scène sur son onglet. Un genre porte aussi les titres de ses pas qu'aucune action ne nomme
(`DocumentHistory.titles` : un trait de pinceau, un calque tracé sur la toile). Toute touche,
quel que soit l'écouteur (la page, un document, une fenêtre, un panneau), suit un seul chemin,
`hearKey` (`shell/shortcuts.ts`) : les portées dans l'ordre, ce que garde le contrôle qui a le
focus, la répétition, puis la commande. Une touche simple agit depuis n'importe où sauf du
contrôle qui l'utilise : `takesKey` (`helpers/typing.ts`) donne toutes les touches à un champ de
texte ou une liste, Entrée et Espace à un bouton, une case, un carré de couleur, les flèches à un
curseur, un groupe radio, un arbre, un menu, Échap à un menu ouvert ; B depuis une ligne de
Calques arme le pinceau, mais les flèches de Calques ne déplacent jamais le calque. Une ligne
grisée laisse sa touche simple à la page (Entrée appuie le bouton qui a le focus) et ne garde que
son accord ⌘ (⌘R ne recharge pas la page). Un champ ne laisse passer que les accords dont il n'a
que faire (`reachesFromField`) : ceux de l'éditeur (⌘S) et ceux que leur commande déclare
(`fromField` : le zoom, les règles, les repères, le magnétisme et la grille d'une image) ; ⌘Z y
reste l'annulation du champ, et ⌘E n'y fusionne aucun calque. Une commande qui se répète tant
que sa touche est tenue le déclare (`repeats` : les décalages, les pas du pinceau, une image du
Éditeur de séquences) ; les autres partent une fois, ⌘D tenu dans le Navigateur de contenu compris. Chaque bascule des menus
porte sa coche, le store qu'elle lit, l'action et le champ qui la basculent (`MenuToggle`) ; une
ligne qui se grise déclare de même les stores que lit son refus (`follows`), et les surfaces de
l'onglet devant ceux de leurs verbes. Un menu ouvert suit ces stores (`entryFollows`) : une coche
bouge quand un agent la change, qu'elle soit de l'éditeur, du dock (Agrandir la vue) ou de la vue
d'une image (règles, repères, magnétisme, grille), le menu Image se réveille quand l'image a fini
de se lire, et Annuler après la modification d'un agent. Les panneaux
Calques, Détails (l'image puis le calque actif) et Texte sont déclarés pour une image
(`pictureDocument`, `panels.ts`) ; le panneau Texte vient devant quand l'outil Texte ou un calque
de texte est armé. Un texte se tape dans un champ posé sur la toile (`ImageText.tsx`).
Les couleurs de premier plan et d'arrière-plan sont un état de l'outil (`stores/canvasViews.ts`),
réglées au pied de la colonne (`ImageColors.tsx`). L'écran ne montre que le rectangle de l'image :
le monde est sous un conteneur masqué par ce rectangle (`screenClip`, `frameMask`), que
l'aplatissement ne traverse pas. Un texte ou une forme se dessine depuis son état : leur copie
dans un `.ora` n'est pas reversée à l'ouverture (`imageEngines.ts`), et un recadrage déplace leur
place avec le cadre (`reframed`).

Les tracés vectoriels (la plume), les tranches et l'image placée sont l'ajout de l'éditeur. Un
tracé (`VectorPath`, `canvasLayers.ts`) est une liste de sous-tracés de points à poignées (`in`,
`out`, `smooth`), en pixels de l'image, dans `CanvasState.paths` ; une tranche est un rectangle
nommé de `CanvasState.slices`. Les deux sont des données de la pile : gardés dans le `.ora` (le
`studio`, `needsLayers`), relus par `canvasStatePersistence.ts`, portés par un recadrage, une taille
de zone, un quart de tour, une symétrie et un rééchantillonnage (`pathsThrough`, `slicesThrough`,
`slicesIn`, `commandsStructure.ts`) ; une modification est une commande (`setEntry`, `removeEntry`,
du champ `paths` ou `slices`), écrite entière et fusionnée dans le geste, donc un clic de la plume
et son glissement font une étape. Le tracé et la tranche actifs sont un état de session (`path`,
`slice` de la session, `stores/canvasViews.ts`, lus par `chosenOf` et `activeOf`, posés par
`setActive`), poussés au moteur tels quels : un tracé que la plume vient de commencer est choisi un
instant avant que la pile le tienne. La
géométrie est pure (`vectorPath.ts` : découpe des Bézier en segments, toucher d'un point, d'une
poignée ou d'un segment, ajout de point par de Casteljau, régions d'un remplissage — un sous-tracé
qui en contient un autre entièrement y fait un trou, deux qui se chevauchent sont remplis tous deux —,
lettres le long d'un tracé ; les contours d'un tracé, gardés par tableau de sous-tracés,
`cachedContours`, `enclosesSomething`), comme ce que fait un appui de la plume (`penEdits.ts` :
`penPress`, `penDrag`, `penMark`, la marque du curseur, `cursors.ts`). `CanvasVectors.ts` est la
classe du moteur qui lit la main pour la plume, la découpe et le texte sur tracé, et écrit par ses
ports (`PathPort`, `SlicePort`, un même `entryPort` dans `vectorPorts.ts`) ; la superposition
dessine le tracé actif, ses points et poignées, le segment que poserait le prochain clic, et les
tranches nommées (`canvasOverlayChrome.ts`). La plume modifie ce que `penTargetOf` désigne — une
seule règle, que les actions des points suivent aussi (`penShapeOf`, `targetKey` les compare) : le
tracé actif, ou sans lui le contour du calque de forme actif, porté sur la page (`outlineOf`,
`outlineOnPage`) et écrit par `PathPort.outline` (`setShapeOutline`, qui le repose depuis le coin
de sa boîte, la même règle qu'une forme faite d'un tracé, `pathBox`, et fait porter le décalage à
la place du calque : une forme simple devient une forme de tracé). Sous un masque lié, placé par
cette même place, le coin ne recule que vers l'extérieur, d'un nombre entier de pixels, et le
moteur décale les pixels du masque d'autant dans l'autre sens (`MaskShiftPort`, `maskShifter`,
`CanvasMasks.shiftMask`), dans le même pas que le contour : chaque application et chaque retour
le posent à l'écart dont la place a bougé depuis que le geste l'a trouvé (`maskOffsetOf`), depuis
la copie que l'entrée en garde, prise au premier décalage (`keptBy`, au nom de l'entrée ; le port
d'un glissement est fait de son geste, `canvasDrag.gesture`, celui qui fusionne ses pas : une seule
source dit à quel glissement un pas appartient, un appel d'agent ayant le sien, `newEditGesture` ;
chaque décalage un pas du budget de la carte, que `shiftMask` ouvre) : l'annulation la repose
telle quelle, pixels poussés au-delà du bord opposé compris, un rendu par mouvement et aucune
texture de plus. Copie perdue au-delà du budget — le glissement fini, son pas n'étant plus le plus
récent —, l'annulation s'arrête à ce pas, comme tout pas qui garde des pixels (`holdsMask`, que
le port ne demande qu'une fois qu'un moteur a décalé les pixels pour l'entrée : sans moteur, rien
n'a bougé). Le masque n'est décalé depuis là où il est que pour un pas dont l'entrée a quitté
l'historique, jamais gardé de nouveau une fois décalé. Ce
qu'on demande à un masque dont les pixels ne sont pas arrivés — son remplissage, son décalage, les
mouvements d'un glissement n'en faisant qu'un — attend qu'ils arrivent et que la scène soit
réconciliée, dans l'ordre demandé (`afterPixels`, que `CanvasDocument.reconcile` vide après la part
de chaque classe, `syncStage`) — sa copie pesée à la place du pas qui l'a demandée —, et part avec
le masque qui quitte la pile. La bande qui entre est blanche, comme naît
un masque ; un coin rentré pousserait hors de la surface les pixels du masque sous la forme, et un
coin fractionnaire les rééchantillonnerait tous. Elle garde les points sélectionnés (`penPicked`,
avec le nombre de points de chaque sous-tracé : un tracé changé sous eux par une annulation n'en a
plus) ; Suppr les supprime
(`deletionOf` dans `imageKeys.ts`, `image.removeAnchors`, `withoutAnchors`), ⌘ les déplace
(`image.moveAnchors`, `movedAnchors`). Échap termine le sous-tracé en cours à son tour
(`image.endSubpath`, `endPenPath`), après un filtre en attente et avant le recadrage et la
désélection (`IN_TURN`). Un tracé devient une sélection (`pathSelection`, `selectionOps.ts` : un
lasso exact pour une région sans trou, la grille des combinaisons sinon — le modèle de toutes les
sélections, que `antiAliasedSelection` adoucit d'un pixel comme la baguette et que `refineSelection`
estompe comme Image › Modifier la sélection, sur demande), un remplissage
(`CanvasStructure.fillPath` : chaque région par `poly` puis `fill`, ses trous coupés ensemble par un
seul `cut` — coupés un à un, Pixi accrochait le second à la région d'avant —, posé par `flood` comme
le pot de peinture : `layDown`, la coupe douce de la sélection, la transparence verrouillée), un
trait du pinceau (`CanvasEngine.strokeRuns` : le `layAlong` des traits par appel, chaque sous-tracé
une course dont l'espacement repart de son premier point, `restartRun`, le tout une entrée), un
calque de forme (`shape: 'path'`, `subpaths` dans l'espace du calque, dessiné par `fillRegions` puis
`paintShape` pour le contour) ou un texte le long de lui (`TextLayer.along` : une copie du
sous-tracé, un départ, un côté ; `CanvasLayerDrawing.drawTextAlong` pose chaque lettre, avancée
depuis la précédente de ce que mesure leur paire, crénage compris (`CanvasTextMetrics`, une mesure
par paire et non par début de mot), pied au milieu sur le tracé et tournée comme lui ; le champ de
saisie reste transparent et la courbe dessine les mots pendant la frappe, `standsAside`). L'image
placée est un calque de pixels qui nomme son image (`source`), dessinée à sa naissance par
`loadSource`, réduite pour tenir dans l'image ou, `fit: false`, à sa taille (`containIn`). Une
fois dessinée, la surface est à elle (`fromDocument`) : un ⌘Z qui la rend ne redessine pas l'image
sur ce qu'on y a peint, mais un calque défait avant que son image arrive la reçoit à son retour ;
et une image décodée après les pixels enregistrés du calque, à la réouverture, n'est pas posée
dessus. Chaque image en attente d'une surface (`pendingPictures`) dit si elle porte la
revendication de son calque : un aplatissement, le double d'un calque placé (`copyInto`, sa copie
revendiquée comme l'original), la copie qu'un ⌘Z rend (`restoreSurfaces`, revendiquée comme la
surface copiée) ; l'image n'est pas redessinée par-dessus. Les pixels enregistrés pas encore dans
leur surface tiennent dans une seule table (`incomingBytes`) : en attente de la surface, ou en
route vers elle (`loading`), retirés quand ils s'y posent (`loadPixelsInto`). Un double fait
pendant que ceux de l'original se décodent encore — sa surface vide, mais déjà revendiquée —
reçoit ces octets à décoder lui-même : sa copie restait vide pour de bon. Une lecture de l'image
entière attend qu'ils soient tous posés (`readBusy`), comme elle attend une image en attente :
elle lisait le calque vide. Le cadre du déplacement d'un calque
de pixels vient de ses pixels, `contents` n'en est que la mémoire : l'image placée y pose son
rectangle jusqu'à la première écriture du calque, un texte ses mots après chaque dessin ; chaque
écriture d'un calque, quel qu'il soit encore dans la pile (trait, remplissage, filtre, fusion
dans un texte ou une forme, leurs annulations, des pixels enregistrés posés, la copie d'un double,
un recadrage), l'efface (`pixelsWritten`), et `frameOf` relit celui d'un calque de pixels la fois
suivante où le cadre est montré, sur ce que les pixels montrent (`laidOf`, `shownBox` : l'alpha
au-dessus de 0) — une relecture de cette seule surface, 2048² : environ 9 ms de passe et de
relecture et 6 ms de parcours, mesurés sur un M2 Max —, gardée, le calque vide compris ; jamais à
l'ouverture, jamais pendant qu'on tire le cadre, une fois au retour d'un calque défait. Un trait
ne redessine le cadre qu'à sa fin (`endPixels`), pas à chaque touche ; un calque qui ne montre
rien est cadré en entier. Les pixels
enregistrés se décodent comme l'image, par la page (`createImageBitmap`, `drawBitmap` en `clear`,
`drawTexture`) : aucune URL, aucun cache de chargeur de Pixi. Chaque décodage — une source, des
pixels enregistrés, la lumière d'une image en flottants — passe par `afterDecode` : remonté ou sa
surface refaite entre-temps, ce qu'il a décodé est lâché, jamais posé ailleurs ;
« Image… » et Image › Placer une image… passent par le sélecteur des emplacements de fichiers
(`mountedAssetPicker`, `placeChosenPicture`), et un dépôt depuis le Navigateur de contenu sur la
toile par `AssetDropTarget`. L'export des tranches lit chaque rectangle tel que l'onglet le montre
(`CanvasPixels.flattenRegion`, extrait par le GPU comme `flatten`, en couleur droite, styles de
calque compris, jamais en recoupant un PNG) et
écrit l'atlas JSON (`sliceActions.ts`). L'ancien mode « Section » d'AI Desktop Studio est retiré :
il n'a pas d'usage dans l'éditeur.

**Les retouches par IA.** Cinq retouches (`aiEdits.ts`, la table `AI_EDITS` d'ADS : l'opération de
chacune, d'où vient son masque, si l'image grandit à l'arrivée) et une action qui les prépare,
`image.prepareAiEdit` (`aiActions.ts`, risque `files`). Elle est refusée par la table des refus des
calques (`aiRegenerate`… dans `PICTURE_OPERATIONS` : une image en flottants, `floatAi` ; pas de
sélection pour Régénérer ; l'image composée que la page ne sait pas dessiner), et par l'absence de
clé, que le menu lit aussi (`aiKeyHeld`, `keyServes`). L'image aplatie (`flatten`) et le masque
(`selectionMaskPng` : les cases de la sélection, une par pixel, posées par `putImageData`, contour
progressif compris ; `borderMaskPng` : deux `fillRect`) sont encodés en PNG par le navigateur,
jamais pixel par pixel en script, plus de dix fois plus lent.
`src/helpers/pictureEncoding.ts` est le seul encodeur d'un canevas (`encodePicture`, dont `pngOf`
n'est que la forme PNG ; le moteur de toile, une exportation, une vignette de son passent par lui),
et `imageDataOf` y prête des pixels à un canevas sans les copier. Ils sont écrits dans `.ai/`
(`AI_FOLDER`, à côté d'`INDEX_FOLDER`), un dossier privé (pointé, donc caché du Content Browser et
absent d'un jeu exporté), que le zip du projet laisse aussi de côté (`zipFolder`), sous un nom
propre à l'offre (`offerFile` : `Wall regenerate 3f9a2c1d.png`) : deux images du même nom, ou une
seconde préparation, n'écrasent jamais un fichier qu'un travail n'a pas encore envoyé. Une offre
remplacée ou reprise voit ses fichiers effacés aussitôt, sauf si un travail en cours a été envoyé
avec eux (`connectPictureLanding`) : `.ai/` tient ce qui sert, pas une séance de retouches. Étendre
compose à part l'image grandie (`grownPng` : les pixels de l'image lus une fois, `flattenedPixels`,
posés décalés dans le cadre agrandi, encodés une fois, la bordure transparente) et le masque de sa
bordure, écrit les fichiers, arme le Générateur, et ne grandit le cadre qu'en dernier, par le
recadrage même (`cropKeeping` sur un cadre qui déborde, `grownFrame`) : une étape, chaque calque
gardé où il se voit. Si l'image a changé de taille pendant ce temps, rien n'est grandi : le cadre
donné au modèle ne serait plus le sien, et la personne comme l'agent l'apprennent
(`imageAi.changedWhilePrepared`). Une étape qui échoue ne laisse rien : ni cadre grandi, ni fichier,
ni offre — et l'offre reprise retire ses fichiers des champs du Générateur, qui les y avait versés
sans que personne les tape (une source retirée s'en va, `defaultValues`). L'offre garde le cadre et
la taille sur lesquels la retouche a été préparée (`prepared`), et Régénérer la sélection dont son
masque est tiré (`selection`), si bien qu'une sélection changée entre-temps ne compte pas. Ils
deviennent l'offre de l'image (`pictureOffer.ts`) : un seul magasin, une offre à la fois, liée à la
génération de lecture de l'image et montrée par le Générateur tant que cette image est au premier
plan (`useGenerationContext`, origine `picture`). Le panneau la verse dans les champs du modèle par
`sourcesFor` (`generationInputs.ts`) : le masque dans le champ qui dit ce qu'il masque (`maskFrom`),
l'image dans ce champ-là d'abord, jamais une image choisie dans un masque. L'action pointe ensuite
le Générateur sur l'opération (`generator.prepare` avec le modèle choisi pour elle, sinon
`generator.aim` et le sélecteur de modèle : aucun modèle n'est choisi à la place de la personne).
`generator.submit` reste la seule action qui dépense. La ligne **Image ouverte** des Sources
(`GeneratorPicture`, `generator.usePicture`) fait la même offre sans masque, de l'image entière ou
du calque actif seul (`layerPicture`, lu seul sur le GPU et posé sur une image de la taille
entière), reprise à l'envoi (`refreshOffer`) — et refusée là comme l'action la refuse (`cleared`) :
un calque actif qui ne tient plus de pixels à lui (un groupe ou un calque de réglage activé depuis)
donnerait une image transparente payée pour rien (`sendLayer`). Un refus d'un calque
(`refusalError`) porte toujours les mots de la personne (`RefusalForPerson`, ceux de sa ligne
grisée, `refusalWords`) : appuyé à la main, il lui arrive traduit.

À l'envoi, le Générateur lit l'offre que son corps nomme avant l'envoi (`refreshOffer`), puis
réclame le travail pour elle (`claimForPicture`, `aiLanding.ts`, en session seulement, comme ADS) :
une offre préparée pendant que l'envoi voyage ne prend pas ce travail. Quand il réussit, chaque
image rendue devient un calque de pixels au-dessus du calque actif (`placedLayer`, le chemin de
Placer une image), une étape d'annulation chacun. Celui d'une retouche couvre l'image exactement,
quelle que soit la taille rendue (`fit: 'fill'`, que le moteur pose par `laidIn`) ; Agrandir y joint
le rééchantillonnage de l'image à la taille du résultat, Régénérer un masque de calque tiré de la
sélection gardée, contour progressif compris (`addMaskKeeping`), pour que la dérive du modèle hors
de la sélection ne se voie pas (`composed`, une seule étape). Si l'image n'a plus le cadre préparé
(Étendre annulé, un recadrage pendant le travail), le résultat n'est pas étiré : il est posé à la
taille préparée (`fit` rectangle, `landingOf`), là où le cadre se tenait si l'image a retrouvé sa
taille d'avant, sinon dans le coin haut gauche, son masque déplacé d'autant (`translateSelection`),
Agrandir ne touche pas à la taille, et une ligne du journal le dit (`imageAi.landedMoved`). Une
erreur hors de la pose de chaque image est dite à la personne (`imageAi.notLanded`), et les fichiers
partent quand même (`landAndLetGo`). Le travail fini, réussi, échoué ou annulé, les fichiers de
son offre s'en vont, ceux d'une retouche comme ceux d'une source simple, sauf si l'offre debout ou
un autre travail en cours les nomme encore (`letGo`) ; une retouche emporte son offre avec eux,
une source simple encore debout garde son image, reprise à l'envoi suivant. Chaque projet
ouvert balaie de `.ai/` ce qui a plus d'un jour (`sweepAiFolder`) : une retouche préparée et jamais
envoyée y laisse ses fichiers. Un dessin vectoriel (`.svg`, que le catalogue range désormais sous ce
nom) est d'abord rendu en PNG à côté, à la taille où il se pose : celle du cadre préparé quand
l'image a changé, sans quoi il serait écrasé puis étiré. Une image fermée entre-temps (sa
génération de lecture n'est plus tenue) ne reçoit rien et le journal le dit. Les modèles
d'agrandissement, de détourage et de vectorisation sont la famille `retouch` (`FAMILY_TAGS`,
`STUDIO_CAPABILITIES` par étiquette d'auteur), hors de `MODEL_FAMILIES` que liste la ligne Famille,
mais dans `ROLE_FAMILIES`, que prennent les actions de génération et que Scenario sert.

## Les sons

Un son du projet (`.wav`, `.mp3`, `.ogg`, `.m4a`, `.flac`) s'ouvre dans l'éditeur de prise d'AI
Desktop Studio (`features/audio/`, onglet `audio:<chemin>`) : l'onde (wavesurfer), le vumètre et le
spectre, et les outils Rogner, Fondus, Normaliser, Couper les silences, A/B. Rien n'est écrit avant
« Appliquer » : la prise garde ses bornes et sa chaîne de retouches (`engines/audio/edits.ts`),
rejouées dans un worker sur le fichier décodé (`audioRender.ts`), avec un historique par fichier
(`audioEdits.ts`). « Appliquer » réécrit un `.wav` à son propre taux et efface la chaîne ;
« Enregistrer comme nouveau » écrit `<nom> (édité).wav` dans le dossier Audio. Chaque outil est une
action `audio.*`, qui marche sans onglet ouvert.

Le jeu les entend par Web Audio, le moteur n'ayant pas de son (`src/runtime/audio/`, sans React) :

- `attenuation.ts` : l'atténuation (formes, courbes, absorption de l'air), pure ;
- `pageContext.ts` : le contexte audio unique de la page (la vue, l'éditeur de séquences, l'éditeur de prise,
  le jeu), que la pause d'une partie suspend, et l'audio éteint (`holdPageAudio`) ;
  `soundBuffers.ts` : le décodeur et le cache uniques des sons, un décodage par version d'un fichier
  (l'URL porte sa révision), relu après « Appliquer » ou un fichier remplacé (`forgetSound`) ;
- `mixer.ts`, `pageMixer.ts` : les classes Master, Music, SFX, Voice sur le contexte unique de la
  page, réglées par Paramètres du projet › Audio (`project.audio`) et surchargées par `game.audio` ;
- `worldAudio.ts` : le contexte et les classes tels qu'un monde les atteint sous le mot du projet
  sur les modules (`worldAudio(modules)`), ou rien quand l'audio est éteint — la seule décision, que
  la vue, l'aperçu d'une séquence et la partie demandent à chaque fois (« Les modules ») ;
- `voice.ts` : un son qui joue, sa chaîne de nœuds ; `soundWorld.ts` : les sons d'un monde,
  l'écouteur du moteur (`world.listener` : son nœud, sinon la caméra), la concurrence des classes,
  les Volumes audio (réverbération, zones), l'occlusion et le rythme (`hearing`, `hearingFor` de
  `worldEars.ts`, lu à chaque image : `timeScale` de l'écouteur × `timeDilation` de l'horloge,
  aucun tant que l'un ou l'autre est en pause, son volume, son budget de traces → vitesse de
  lecture, niveau, rayons par image). L'occlusion est un rayon de `world.raycast`
  (`drawnBetween`), qui passe par l'acteur du son et celui de l'écouteur en jeu, par les marqueurs
  de l'éditeur dans la vue ; `reverb.ts` : la pièce d'un volume ;
- `sessionSounds.ts`, `gameSounds.ts` : une partie (mode Jeu et jeu exporté), ses Sons ambiants et
  `game.sound`, `game.playSound`, `game.audio`.

Dans l'éditeur, `features/sound/viewportSounds.ts` dessine l'atténuation du Son ambiant
sélectionné (`engine/soundAids.ts`) et, Fenêtre › Son en temps réel allumé (`sound.setRealtime`),
fait entendre la scène depuis la caméra de la vue. l'éditeur de séquences joue ses sons dans leur classe.
`sound.status` dit ce qui s'entend, dans la vue comme dans le jeu.

## Les interfaces (GUI)

Le format, la mise en page et le rendu sont ceux d'AI Desktop Studio, portés à l'identique :

- `src/shared/domain/ui*.ts` : le format `.ui.json` (types, lecture tolérante `uiFromPayload`,
  modèles, résolutions, schéma zod publié par `gui.schema`) ;
- `src/runtime/ui/` : l'arbre (`uiTree`), le solveur pur (`uiLayout`), le choix sous le pointeur
  (`uiPick`), le rendu DOM à plat (`domUiRenderer`), la mesure du texte (`canvasUiMeasure`) ;
- `src/engines/gui/guiCommands.ts` : les éditions annulables, `src/stores/gui.ts` : un historique
  par interface, à part de celui de la scène ;
- `src/features/gui/` : l'onglet (barre d'outils, page), l'Outliner et les Détails quand
  l'onglet est devant, les actions `gui.*`.

En jeu, `runtime/ui/guiLayer.ts` charge toutes les interfaces du jeu, ouvre celles de la scène
(`settings.gui`), lit les liaisons à chaque image, et répond au pointeur par `pickAt` (jamais par
le DOM) : `onUiAction` et les évènements `UiOpened`, `UiClosed`, `UiAction` déclarés par ADS.
Un bouton fait aussi, sans script, ce que dit son `onClick` (Détails › Interaction › Au clic,
`gui.updateElement`), une fois son action entendue : ouvrir une scène par le chemin de la porte
d'un déclencheur, ou lancer une séquence avec les réglages d'un Lecteur de séquence, comme
`game.playSequence` ; rien une fois la partie finie. L'export ajoute `game/gui.json` (la liste des
interfaces) et `fonts/` (les polices embarquées).

Map Check (`level.check`, Problèmes) lit ces clics dans les interfaces que la scène montre
(`gameModeOf(…).gui`, relues quand leur fichier change) : un clic, ou la fin de la séquence qu'il
lance, qui ne nomme rien est un avertissement, une scène ou une séquence que le jeu ne trouve pas
une erreur, comme la fin d'un lecteur ; les évènements de cette séquence sont suivis, et la ligne
ouvre l'interface, le bouton sélectionné. Une interface que seul un script ouvre (`game.ui.open`)
n'est montrée par aucune scène : ses boutons ne sont pas vérifiés.

## Les matières

Une matière ou une instance de matière est un `.mtlx` (MaterialX 1.39, le format d’ADS) : la partie
standard est écrite par l’écrivain d’ADS porté tel quel (`shared/domain/materialXFile.ts`), l’état
de l’éditeur (`model/materialAsset.ts`) voyage dans l’attribut du studio (`model/materialMtlx.ts`).

- `model/materialGraphEdits.ts` : les éditions pures du graphe (nœuds, fils, sorties,
  commentaires, réacheminements, copier-coller) ; `model/materialParameters.ts` : les paramètres
  d’une matière et les surcharges d’une instance ; `model/materialParts.ts` : une fonction de
  matière (un `.mtlx` de type `function`) aplatie dans le graphe qui l’appelle, ses nœuds nommés
  `appel/nœud` pour qu’une erreur retombe sur l’appel.
- `runtime/materialGraph.ts` : le graphe de l’éditeur en `MaterialGraph` du moteur (interrupteurs
  statiques résolus, paramètres donnés par `set`) ; `runtime/materialFiles.ts` : la chaîne
  d’instances résolue, le matériau construit une fois pour les porteurs (maillages, lampes) du même
  fichier et de la même face habillés ensemble, et reconstruit quand un fichier de sa chaîne
  change (ses fonctions comprises) ; un script y change
  les paramètres d’un porteur seul (`wornMaterial`, `self.material`) ; une matière de post-process
  rejoint l’image par `wearBlendable` (`runtime/post.ts`). Le jeu exporté lit le `.mtlx` par
  `fetch`.
- `engine/materialNodePreviews.ts` : l’aperçu de chaque nœud, capturé dans le monde hors champ
  des vignettes (`engine/captureStage.ts`).
- Les onglets d’aperçu (matière, système de particules) posent leur sujet sur un même studio
  (`engine/previewStage.ts`) et ouvrent leur monde par `hooks/usePreviewWorld.ts` : une fois le
  canevas mesuré, rendu quand l’onglet ferme ou reste derrière dix secondes (un appareil WebGPU
  par monde).
- `features/material/` : le document (onglet), ses actions `material.*`, les Détails quand
  l’onglet est devant, et `materialLive.ts`, qui fait porter à la scène ce que l’éditeur tient,
  modifications non enregistrées comprises. Le document d’une matière ou d’une fonction est son
  graphe seul ; l’Aperçu (`MaterialPreviewPanel`, le même `MaterialPreviewStage` que le centre
  d’une instance), la Palette (`MaterialPalettePanel`, la liste du menu du clic droit,
  `usePaletteSearch` et `PaletteRows`) et les Statistiques (`MaterialStatsPanel`) sont des
  panneaux. Détails et les Statistiques lisent ce que le document a calculé (`materialReadout.ts`)
  plutôt que de compiler le graphe une seconde fois ; la Palette demande au graphe, par sa vue
  (`placeInGraph`), de poser un nœud au milieu de ce qu’il montre, le seul à connaître sa taille.
  Une matière sans graphe est dessinée avec son graphe de départ (`shownGraph` dans
  `MaterialDocument`) ; la première édition qui pose quelque chose dessus l’écrit (`growGraph` dans
  `actions.ts`, le même que `material.useGraph`). La scène ne reconstruit les porteurs d’une
  matière que si ce qu’elle dessine change (`drawnKeyOf`, `model/materialDrawn.ts`) : déplacer un
  nœud ou poser un commentaire ne reconstruit rien.
- `scripts/engine-material-graph.ts` écrit `public/engine/material-graph.json` (les nœuds, les
  sorties et les domaines, depuis les tables du moteur). Le moteur vérifie lui-même un graphe
  (`material.check`, `engine/materialCheck.ts`) et nomme chaque nœud qu’il refuse.

## Les fichiers

`src/vfs/` offre une seule interface pour deux stockages :

- **OPFS** : le stockage privé du navigateur, utilisé par défaut ;
- **dossier réel** : un dossier du disque ouvert par File System Access.

Un projet a la disposition d'AI Desktop Studio : `.project.json` (le `MANIFEST_FILE` d'ADS ;
`project.json`, l'ancien nom, est encore lu), puis à la racine un dossier par rôle, aux noms de
`DEFAULT_ROLE_PATHS` d'ADS (`Scenes`, `Scripts`, `Images`, `Models`, `Materials`, `Audio`, `GUI`,
`Controls`, `Animations`), plus quatre rôles propres à l'éditeur, `Sequences`, `Effects`, `Terrain`
et `Data` (qu'ADS lit comme des dossiers ordinaires). Tous sont posés à la création
(`PROJECT_ROLES`, `layProjectRoles`) et ceux qui manquent à chaque ouverture (`settleRoleFolders`).
Chaque dossier de rôle porte le marqueur d'ADS (`ROLE_MARKER`, `.ai-desktop-studio-role`, qui
contient le rôle) : l'éditeur cherche un dossier par son rôle, comme ADS, et retombe sur le nom par
défaut quand aucun dossier ne le porte. Un dossier renommé ou déplacé garde donc son rôle, et ADS
reconnaît les dossiers de l'éditeur comme l'éditeur reconnaît les siens. Les rôles trouvés sont
gardés dans `.index/folder-roles.json`, un cache que la marche dans le projet refait quand il ment.
Tout chemin dont un segment commence par un point (manifeste, marqueurs, `.index/`) est caché des
listes, comme `isStudioPrivate` le fait chez ADS ; seule la corbeille `.trash` a sa vue.

Un fichier ne bouge que d'une façon, celle d'ADS (`project/fileOps.ts`, portage de
`main/project/fileOps.ts`) : renommer, glisser dans le Content Browser, `files.move`, la
corbeille et la restauration, la migration. `apply` fait chaque déplacement, `follow` passe ce
qui a bougé à `pathsChanged`, puis efface le journal. Ni l'OPFS ni un dossier choisi ne savent
renommer : chaque fichier est copié, relu et comparé avant que l'original parte, huit à la fois.
Une marche du projet faite pendant ce temps (`walkEntries`, sous les Références, les sources des
modèles, la fenêtre de compilation ; `listEntries`, sous le Content Browser) laisse de côté un
dossier qu'elle a trouvé et qui est parti avant d'être listé, avec ce qu'il tenait, plutôt que
d'échouer toute : le pendant, pour un dossier, de `list` qui laisse un fichier parti entre sa liste
et sa lecture (`walkLevels`, la marche des deux). Un dossier qui n'en est plus un se reconnaît à ce
que chaque stockage dit : parti (`NotFoundError`, `isGone`, `goneOrThrow`), ou un fichier à sa place
(`TypeMismatchError`, `isNoFolder`, `noFolderOrThrow`) ; une lecture qui échoue dans un dossier
encore là — une compilation récrite sous lui — le laisse dossier. Le dossier demandé est listé à
part, avant, ou la marche échoue, et le changement qui a pris l'autre fait relire.
Le lot est écrit d'abord dans `.index/pending-files.ndjson`, le journal d'ADS (`fileJournal.ts`) ;
ADS l'écrit après son `rename`, l'éditeur avant, parce qu'un déplacement coupé en deux ne peut être
fini que par qui sait où il allait : l'ouverture suivante le finit (`finishMoves`). `pathsChanged`
réécrit les chemins enregistrés dans les seuls documents de l'éditeur (manifeste, scènes,
interfaces, cartes de commandes, graphes d'animation, séquences `.seq.json`, matériaux, systèmes de
particules, types de feuillage, réglages de compilation, profils de squelette, chaînes des scripts
`.ts`, `.collections.json` — les collections et favoris du Navigateur de contenu —, la corbeille
comprise), lus en UTF-8 strict. Chaque format a un seul codec de chemins (`storedPathCodec`,
`project/storedPaths.ts`), lu par la réécriture sur disque, par les Références et par le suivi en
mémoire : les trois ne peuvent plus diverger ; un fichier sous un dossier `native/` (le cache d'un modèle
compilé, dont le manifeste annonce la taille et l'empreinte de chaque objet) n'est jamais rouvert.
Un dossier est suivi par ce qu'il contient, jamais par son nom nu, qu'une étiquette peut écrire ;
un fichier jeté à la corbeille n'est pas suivi : ce qui le nomme garde son chemin, et une
restauration le rend entier. La scène ouverte suit de même, en un pas d'annulation, et chaque
document tenu (`features/shell/Document/documentFollow.ts`, sur la table des genres de documents
`features/document/documentKinds.ts`, l'`IO_BY_KIND` d'ADS) : ce qu'il tient — modifications et
historique — passe au nouveau chemin, son onglet avec lui, et les chemins qu'il cite suivent en un
pas d'annulation. Un document dont le fichier part à la corbeille garde son onglet, comme chez ADS.
Un changement de casse seule (`a.png` → `A.png`) est un renommage, jamais un doublon : sur un
dossier qui confond les casses (APFS, NTFS), il passe par un nom d'étape à côté, chaque moitié
reprise par le journal.

L'ancienne disposition (`Content/…`, `.level.json`) est migrée à l'ouverture du projet et à
l'import d'un `.zip`, en un lot de ces déplacements, puis `project.json` devient `.project.json`,
en dernier, une fois que rien n'est resté en arrière. Elle se reconnaît au manifeste, jamais aux
dossiers : l'ancien `project.json` seul, ou une scène de départ en `.level.json` ; un dossier
`Content/` créé aujourd'hui est laissé tel quel. Sa réécriture suit en plus les chemins de l'ancienne disposition ; elle ne touche
pas un chemin déjà nouveau, si bien qu'elle peut repasser sans rien abîmer. Le Journal de sortie dit
ce qui a été migré. Après coup, une action dont un chemin `Content/…` ou `.level.json` ne mène à
rien répond par une erreur qui donne le chemin nouveau.

Un service worker sert `/@project/<id du projet>/<chemin>` à partir des octets que la page lui
donne, ce qui permet au moteur de charger textures et modèles par URL (`public/project-sw.js`).
L'id du projet est dans le chemin, pas dans la requête, pour qu'un modèle dont le manifeste nomme
ses pages en relatif le garde. Sans projet ouvert, il n'y a pas d'URL (`projectUrl` répond null,
`openProjectUrl` refuse), et ce qui garde une URL la garde avec l'id du projet
(`useProjectFileUrl`, `SourcePicture`, les images d'une interface, les vignettes) : un autre projet
ouvert donne une autre URL pour un fichier du même chemin. La requête d'un onglet est posée à cet
onglet seul ; celle d'un worker d'une page — une image décodée hors du fil principal —, qui ne lit
aucun projet, est posée à tous les onglets à la fois, et le premier qui tient le fichier le sert.
La question se répond en deux temps : un onglet qui tient le projet dit « mine » aussitôt, puis
envoie les octets, attendus 60 s ; un onglet qui tient un autre projet répond 404 aussitôt, et un
onglet qui ne dit rien est laissé après 5 s, sans retarder les autres. Deux onglets sur deux
projets ne se servent donc jamais l'un l'autre un fichier du même chemin. Chaque réponse renvoie
l'id demandé : celle d'une page chargée avant que les projets soient nommés, qui servirait le
fichier de son propre projet, ne compte pas ; et une page répond à un worker d'avant, qui ne nomme
aucun projet, pour son projet ouvert, en un seul message (`projectSw.test.ts`,
`projectUrls.test.ts`). Le registre des projets est dans IndexedDB.

## Les langues

Le français et l'anglais s'écrivent à la main (`src/i18n/{fr,en}/<section>.json`). Les treize
autres langues sont construites par `scripts/i18n/assemble.ts` (`pnpm i18n:assemble`), qui écrit
aussi les `index.ts` de chaque langue ; on ne les modifie à la main que pour corriger une
traduction.

**Les fichiers construits sont la mémoire de traduction.** À côté d'eux, `scripts/i18n/sources.json`
garde, pour chaque ligne, l'empreinte courte (6 caractères du SHA-256) de l'anglais et du français
dont ses traductions ont été faites. À chaque assemblage, une ligne prend, dans l'ordre :

1. sa traduction actuelle, quand l'empreinte enregistrée est celle d'aujourd'hui : une ligne
   corrigée à la main garde sa correction ;
2. la traduction d'AI Desktop Studio, quand ADS a la même clé avec le même anglais et le même
   français — un point de départ pour une ligne nouvelle, plus une règle (l'éditeur suit sa
   propre voie) ;
3. la traduction d'ADS du même couple anglais + français, sous une autre clé ;
4. la sortie vérifiée d'un traducteur, quand une passe est appliquée ;
5. sinon l'anglais, noté « en attente » (`pending`) : `allLanguages.test.ts` le signale.

Une ligne dont le français ou l'anglais change retombe donc seule en anglais, dans les treize
langues. Sa traduction est mise de côté (`stale`) : la passe suivante la montre au traducteur
(`before`), et elle revient d'elle-même si le texte d'origine revient. L'assemblage tient aussi
`src/i18n/englishCognates.testFixtures.ts` : il y nomme les lignes traduites qui reprennent le mot
anglais (un emprunt accepté par le vérificateur, ou celui d'ADS), jamais une ligne en attente.

Pour traduire des lignes nouvelles :

1. écrire la clé en français et en anglais, jamais dans les autres langues ;
2. `pnpm i18n:assemble` : les treize langues reçoivent l'anglais, le typecheck reste vert, et
   `allLanguages.test.ts` liste les lignes à traduire ;
3. `pnpm i18n:round` : écrit `.i18n-round/` (hors git), les lignes en attente de chaque langue en
   parties d'environ 4 200 caractères, chacune avec le glossaire (`scripts/i18n/glossary.json`), les
   lignes voisines déjà traduites et l'ancienne traduction ; une passe en cours n'est jamais
   écrasée (sauf `--force`) ;
4. traduire : un sous-agent **Sonnet** par langue et par partie (la règle de l'auteur), avec pour
   consigne « Lis `scripts/i18n/TRANSLATOR.md`, puis traduis `.i18n-round/parts/<lang>/<part>.json` ».
   Il écrit `.i18n-round/out/<lang>/<part>.json` et relance `node scripts/i18n/check.ts <lang>
<part>` jusqu'à `0 missing, 0 problems` ;
5. `pnpm i18n:check all` : une ligne par partie ;
6. `pnpm i18n:apply` : prend chaque partie sans problème (guillemets ramenés au style de la
   langue), assemble et enregistre les empreintes. Quand tout est passé, `.i18n-round/` est
   supprimé ; sinon les parties refusées restent, à reprendre puis à réappliquer ;
7. `npx vitest run src/i18n src/*.i18n.test.ts scripts/i18n` et `pnpm typecheck`.

Pour corriger une ligne déjà traduite dont le français n'a pas bougé (une relecture l'a trouvée
fausse) : `pnpm i18n:round --keys <clé,clé…> --langs <langue,langue…> --why "<ce qui ne va pas>"`
(toutes les langues sans `--langs`), ou `--redo <fichier.json>` pour plusieurs groupes
`[{ "keys": […], "langs": […], "why": "…" }]`. Cette passe de relecture ne contient que ces lignes,
chacune avec sa traduction actuelle et la note (`redo`) ; la suite est la même (traduire,
`i18n:check`, `i18n:apply`), et la sortie vérifiée remplace la traduction, que l'assemblage suivant
garde. Une clé qu'ADS a avec le même anglais et le même français est refusée : c'est dans ADS
qu'elle se corrige. Avec `--round <dossier>`, elle ne gêne pas une passe en cours.

Les gardes sont `src/i18n/allLanguages.test.ts` (aucune ligne restée en anglais, mêmes
`{{trous}}`, toutes les formes du pluriel, pas de guillemet ASCII), `bundles.test.ts`,
`sections.test.ts`, `src/known-keys.i18n.test.ts`, `src/dynamic-keys.i18n.test.ts`,
`src/no-hardcoded-text.test.ts` et `scripts/i18n/assemble.test.ts` (un assemblage ne remet aucune
traduction en anglais sans la mettre de côté : `sources.json` suit les langues construites).

Les scripts prennent `--dir <dossier i18n>`, `--memory <sources.json>` et `--round <dossier>` pour
travailler sur une copie. Si `sources.json` était perdu, `assemble.ts --seed` le refait depuis les
fichiers construits : chaque ligne actuelle compte pour traduite, sauf celle qui reste en anglais
sans que `englishCognates.testFixtures.ts` la nomme.

## L'IA

`bridge/` est un serveur Node (`pnpm bridge`) :

- **pour les IA** : MCP en HTTP sur 127.0.0.1:5198, ou en stdio (`pnpm mcp`) ;
- **pour l'éditeur** : une WebSocket sur laquelle la page exécute les actions ;
- **compilateur natif** : il lance les compilations de modèles qu'on lui confie, ou que la page ne
  peut pas faire elle-même.

Dans le navigateur, `src/mcp/webmcp.ts` enregistre les mêmes actions auprès de WebMCP quand le
navigateur le propose, et expose toujours `window.trillion3d`.
