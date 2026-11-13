# Audit : personnages et animation squelettique de l'éditeur de référence

Ce que font l'atelier de personnage, l'éditeur de Skeletal Mesh, l'éditeur d'animation et l'IK Retargeter, ce
qu'AI Desktop Studio en a, ce que le moteur Trillion3D offre, et ce que l'éditeur en fait. Les
chemins de référence partent de `Engine/Source` (et `Engine/Plugins/Animation/IKRig` pour l'IK).

## Le moteur

`animation.createMixer(root)` joue des `Clip` sur les nœuds sous `root`, nommés par leur nom
(`Hips.quaternion`). `mixer.clipAction(clip)` a `play`, `stop`, `seek`, `loop` (`once`, `repeat`,
`pingpong`), `weight`, `timeScale`, `time` et `blendMode` (`additive`). La boucle du monde avance
les mixeurs, dans le viewport de l'éditeur comme en jeu. Les poids se mélangent (le reste va au
repos). `animation.clip` et `quaternionTrack` / `vectorTrack` font un clip dans la page : un clip
reciblé est donc un clip du moteur comme un autre. Manquent : fondu enchaîné, évènements de clip,
reciblage, compilation d'un clip sans maillage, aide « squelette » (voir `ecarts-moteur.md`).

## Les formats

Un mouvement du projet est un **`.glb`** (glTF 2.0) dans `Animations/` : un squelette (nœuds au
repos) et une animation, exactement comme la bibliothèque d'ADS (`resources/animations/<Nom>/
animation.glb`, livrée dans `public/animations/`). Le graphe reste le `.anim.json` d'ADS ; le
mélange 1D y est un champ facultatif d'un état (`blend`), qu'ADS ignore et remplace par `source`.

## Fonctions

| Fonction de référence                                | Source de référence                                                                               | ADS                                                         | API moteur                        | Plan                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Section « Animation » d'un acteur Skeletal Mesh      | `Classes/Components/SkeletalMeshComponent.h` `EAnimationMode`, `Public/SingleAnimationPlayData.h` | `ModelRef.lanes` (blocs sur la bande)                       | `createMixer`, `clipAction`       | **v1** : mode (aucun, animation seule, graphe), clip, boucle, lecture, vitesse, position initiale ; viewport, jeu et jeu exporté                                                                                                                                                                                                                                                                     |
| « Realtime » du viewport                             | `LevelEditorViewport.cpp` `SetRealtime`                                                           | horloge de la scène                                         | boucle du monde                   | **v1** : bouton « Temps réel » de la barre du viewport, action `viewport.setRealtime`                                                                                                                                                                                                                                                                                                                |
| Lecture par script (`PlayAnimation`, `Montage_Play`) | `SkeletalMeshComponent.h` `PlayAnimation`, `SetPlayRate`, `Stop`                                  | `self.anim.{state, time, set, play, stop}`                  | poids et temps des actions        | **v1** : `self.anim` (jouer, fondu enchaîné, arrêter, vitesse, aller à, paramètres du graphe)                                                                                                                                                                                                                                                                                                        |
| Graphe d'animation (Anim Blueprint, machine à états) | `Editor/AnimGraph`, `Runtime/AnimGraphRuntime`                                                    | `.anim.json`, `animationMachine.ts`                         | aucune machine                    | existant (ADS) ; **v1** : état forcé par script, marqueurs                                                                                                                                                                                                                                                                                                                                           |
| Blend Space 1D                                       | `Classes/Animation/BlendSpace1D.h`, `BlendSpace.h`                                                | —                                                           | `weight` par action               | **v1** : état « mélange 1D » d'un graphe (paramètre, échantillons), temps synchronisés en fraction de cycle                                                                                                                                                                                                                                                                                          |
| Blend Space 2D, Aim Offset                           | `BlendSpace.h`, `AimOffsetBlendSpace.h`                                                           | —                                                           | `weight`, `blendMode: 'additive'` | **v2** : `blend.paramY` d'un état (second paramètre, `atY` par clip), bandes de gradient (pas de triangulation à refaire) ; Aim Offset additif : plus tard                                                                                                                                                                                                                                           |
| Notifies                                             | `Classes/Animation/AnimNotifies/AnimNotify.h`, `AnimNotifyDetails.cpp`                            | `AnimationState.events` (marqueurs en fraction)             | aucun évènement                   | **v1** : marqueurs d'un état de graphe et d'une animation seule ; **v2** : notifies d'un mouvement du projet, sur la frise de l'onglet Personnage, enregistrés dans son `.glb` (`extras`), entendus partout où le clip joue (`game.on(nom)`, `AnimationEvent`) ; actions `character.{list,add,edit,remove}Notify`                                                                                    |
| Montages, slots, sections                            | `Classes/Animation/AnimMontage.h`                                                                 | lanes et parties du corps                                   | `weight` (pas de masque d'os)     | moteur : pas de masque d'os au commit épinglé ; `self.anim.play(…, { fade })` couvre le « jouer par-dessus puis revenir » simple                                                                                                                                                                                                                                                                     |
| Navigateur d'assets d'animation et aperçu            | `SAnimationEditorViewport`                                                                        | onglet personnage, sélecteur de mouvement                   | mixeur dans un monde à part       | **v1** : onglet Personnage (aperçu, liste, lecture, position)                                                                                                                                                                                                                                                                                                                                        |
| Timeline d'une séquence (`AnimTimeline`)             | `AnimTimeline`                                                                                    | `CharacterMotionPickerPreview` (lecture, curseur)           | `action.time`                     | **v1** : transport d'ADS ; **v2** : frise des notifies sous la vue (poser à la tête, glisser, renommer, retirer)                                                                                                                                                                                                                                                                                     |
| Éditeur de squelette (os, sockets, pose de repos)    | `Editor/SkeletalMeshEditor`, `Editor/SkeletonEditor`                                              | `CharacterInspector` (squelette, sockets, morphs, auto-rig) | pas d'aide squelette              | moteur : ni `helper.skeleton`, ni squelette public, ni os où accrocher un objet (sockets) au commit épinglé                                                                                                                                                                                                                                                                                          |
| IK Rig (chaînes)                                     | `IKRig/Source/IKRig/Public/Rig`                                                                   | rôles humanoïdes (`boneRoles.ts`, `humanoid.ts`)            | `twoBoneIK`                       | **v1** : rôles d'ADS ; **v2** : chaînes (colonne, cou, bras, jambes, doigts) déduites des rôles, une chaîne du personnage lisant la chaîne source à la même fraction de sa longueur ; `character.mapChain`, `character.setChain` ; pas de chaînes IK (buts, pieds plantés)                                                                                                                           |
| IK Retargeter : rigs source / cible, correspondance  | `IKRig/Source/IKRig/Public/Retargeter/IKRetargeter.h`, `IKRetargetChainMapping.h`                 | `features/retarget`, `engines/scene/retarget.ts`            | aucun : fait dans la page         | **v1** : reciblage d'ADS ; **v2** : correspondance à la main (`RetargetMapping` d'ADS : Auto, à corriger, recherche, cadenas), pose de référence (A / T, alignement des membres), profils `Data/SkeletonProfiles.json` appliqués en jeu et dans le jeu exporté ; `character.{mapping,mapBone,autoMap,lockRole,setReferencePose,alignPose,resetPose,saveProfile,listProfiles,applyProfile,undo,redo}` |
| Aperçu du reciblage                                  | `IKRigEditor/Public/RetargetEditor`                                                               | `RetargetViewport`, transport                               | mixeur                            | **v1** : dans l'onglet Personnage                                                                                                                                                                                                                                                                                                                                                                    |
| Export par lot des animations reciblées              | `IKRetargetBatchOperation.h`                                                                      | « Enregistrer le mouvement »                                | —                                 | **v1** : un mouvement à la fois (`Animations/<Nom>.glb`), action `character.retarget` ; le lot par agent                                                                                                                                                                                                                                                                                             |
| Piste d'animation du Sequencer                       | `MovieSceneTracks/.../MovieSceneSkeletalAnimationTrack.h`                                         | blocs sur la bande                                          | `seek`                            | **v2** : piste Skeletal Animation d'un modèle : blocs (clip, début, décalage, vitesse, boucle, transitions d'entrée et de sortie), sous-pistes ; aperçu au défilement, mode Jeu, jeu exporté ; `.seq.json` (couloirs et blocs du schéma) ; actions `levelSequence.{add,edit,remove}Animation`, `…AnimationLane`, `addTrack { property: "animation" }`                                                |
| Root motion                                          | `AnimSequence.h` `bEnableRootMotion`                                                              | `RootMotion` (`inPlace`, `travel`)                          | aucun                             | **v1** : « sur place » ou « avec déplacement » au reciblage ; un vrai root motion : écart moteur                                                                                                                                                                                                                                                                                                     |
| Foules (Animation Sharing, instances)                | `Plugins/Developer/AnimationSharing`                                                              | —                                                           | `objectSettings.skinnedInstance`  | plus tard (option de compilation)                                                                                                                                                                                                                                                                                                                                                                    |

## La première version

1. Un acteur modèle joue ses clips : Détails › Animation, comme le Skeletal Mesh de l'éditeur de référence, visible
   dans le viewport (« Temps réel »), en jeu et dans le jeu exporté ; `self.anim` pour les scripts.
2. Un onglet Personnage (ADS) : choisir un mouvement du modèle, de la bibliothèque d'ADS, du
   projet ou d'un autre modèle, le voir reciblé, l'enregistrer en `.glb`.
3. Le mélange 1D (marche, course selon la vitesse) dans un état du graphe.
4. Les marqueurs (notifies), entendus par `game.on`.

## La deuxième version

1. **Piste Skeletal Animation du Sequencer** (`MovieSceneSkeletalAnimationSection`) : un acteur
   modèle reçoit des blocs de clips dans une séquence, sur une ou plusieurs sous-pistes (les lanes
   d'ADS) ; chaque bloc a son clip (du modèle, du projet, de la bibliothèque copiée dans le
   projet), son début, son décalage dans le clip, sa vitesse, sa boucle (sinon la dernière pose
   tient) et ses transitions d'entrée et de sortie (l'Ease In / Out de l'éditeur de référence) qui fondent les blocs
   entre eux et avec l'animation propre du personnage avant le premier et après le dernier
   (Restore State). Sur la bande : glisser, rogner (le début mord dans le clip à sa vitesse), les
   transitions dessinées en biseau ; Réglages de la séquence pour le bloc choisi. L'aperçu suit la
   tête (défilement compris) ; le mode Jeu et le jeu exporté le jouent. Chaque geste est une
   action, un pas d'annulation de la séquence ; le `.seq.json` garde chaque sous-piste et ses blocs
   tels que le schéma les tient.
2. **Correspondance des os et pose de référence** (Détails de l'onglet Personnage, portés d'ADS :
   `RetargetMapping`, `RetargetAlignment`, `RetargetProfiles`) : par rôle humanoïde, l'os source et
   l'os du personnage, corrigés à la main (Auto, « à corriger uniquement », recherche, cadenas) ; la
   pose de référence réglée os par os ou alignée sur l'autre squelette (une pose A sur une pose T) ;
   les chaînes (colonne, bras, jambes, doigts), là où ADS n'en a pas, pour des squelettes qui n'ont
   pas le même nombre d'os par membre. Un profil s'enregistre dans `Data/SkeletonProfiles.json` (la
   forme qu'ADS garde par projet, plus `chains`) : il voyage avec le projet et s'applique à chaque
   fichier du même squelette, dans l'onglet, la vue, le jeu et le jeu exporté. Chaque correction est
   un pas de l'historique de l'onglet (⌘Z, ⌘S).
3. **Notifies d'un mouvement** : sur la frise de l'onglet Personnage, enregistrés dans le `.glb`
   du mouvement — glTF n'a pas de canal d'évènements ; `animations[i].extras` est la place que le
   format donne aux données qu'un lecteur peut ignorer, sous la clé de domaine d'ADS
   (`aidesktopstudio`), en secondes comme les clés des pistes. Tout personnage qui joue le clip les
   envoie aux scripts, quel que soit le chemin (animation seule, graphe, bloc de séquence,
   `self.anim.play`). Chaque geste est un pas de l'historique de l'onglet.
4. **Blend Space 2D** : un état de graphe mélange ses clips sur deux paramètres (`paramY`).
   Montages (masques d'os), affichage du squelette et sockets restent des écarts moteur.

## Le reste

- Les spawnables d'une séquence ne sont pas animés dans l'aperçu de l'éditeur (ils le sont en
  jeu).
- Glisser un bloc d'une sous-piste à l'autre sur la bande (la liste « Sous-piste » de ses réglages
  le fait) ; réordonner les sous-pistes.
- Les notifies d'un clip du modèle lui-même ou de la bibliothèque : il faut d'abord enregistrer le
  mouvement dans le projet.
- Aim Offset (blend space additif), synchronisation par marqueurs (sync groups).
- Le début et la fin d'une chaîne ne se règlent que par `character.setChain` ; pas de chaînes IK ;
  l'alignement automatique ne traite pas les doigts ; l'os choisi n'est pas montré dans l'aperçu
  (le moteur ne dessine pas de squelette).
- Montages et slots, affichage du squelette, sockets : le moteur les offre ; l'éditeur ne les
  expose pas encore.
