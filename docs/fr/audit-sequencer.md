# Audit : le Sequencer de l'éditeur de référence

Ce que fait le Sequencer de l'éditeur de référence (Level Sequence), ce qu'AI Desktop Studio en a déjà, ce que
le moteur Trillion3D offre, et ce que l'éditeur en fait. Les chemins de référence partent de
`Engine/Source`, ceux d'ADS de `src/renderer/src`.

## Le format

Une séquence est un fichier **`.otio`** (OpenTimelineIO), le format des montages d'ADS. La règle
d'ADS (`rule-formats`) interdit toute extension inventée : `.seq` est l'un des six formats maison
supprimés, et `.sequence.json` en serait un septième. Une cinématique est une **œuvre**, pas un
réglage de projet comme `.input.json` ou `.anim.json`. Elle va donc dans le format ouvert de la
timeline. OTIO porte nativement presque tout :

- la cadence (`RationalTime.rate`) et la plage de lecture (`source_range` de la pile) ;
- les **plans de caméra** : une piste `Video` dont chaque clip est un plan, en `MissingReference`
  (c'est ainsi qu'ADS note une scène 3D vivante : le montage reste juste, seule l'image manque) ;
- les **évènements** : des marqueurs (`Marker.2`) ;
- le son : des pistes `Audio` ; les sous-séquences : des piles imbriquées dans une piste `Video`.

Les liaisons d'acteurs et leurs clés, que le standard ne prévoit pas, vont **telles quelles** sous
`metadata.aidesktopstudio`, l'espace qu'OTIO réserve aux tiers. ADS y range déjà les fondus et
la chaîne d'effets. Resolve ou Premiere ouvrent donc le découpage des plans et les marqueurs.

## Fonctions

| Fonction                                  | L'éditeur de référence (source)                                                                                                                                          | ADS                                                                                            | Moteur                                                                             | Plan                                                                                                                                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asset séquence, liaisons d'acteurs        | `Runtime/LevelSequence/Public/LevelSequence.h`, `Runtime/MovieScene/Public/MovieScene.h` (possessables, `FMovieSceneBindingReference`)                   | `AnimationTimeline` dans la scène (`shared/domain/animation.ts`), une ligne par nœud (`sheet`) | —                                                                                  | **v1** : un `.otio` par séquence, chaque liaison nomme un acteur par son id ; la séquence garde l'id de sa scène                                                                                                          |
| Piste de transformation                   | `MovieScene3DTransformTrack.h` / `Section.h` (9 canaux double)                                                                                           | pistes `position`, `rotation`, `scale` en deltas                                               | écriture directe `position` / `rotation` / `scale` (bon marché)                    | **v1** : une piste, 9 canaux, valeurs absolues comme l'éditeur de référence                                                                                                                                                               |
| Visibilité                                | `MovieSceneVisibilityTrack.h` (booléen)                                                                                                                  | —                                                                                              | `visible` ; une piste du mixeur ne sait pas l'animer                               | **v1** : canal à paliers                                                                                                                                                                                                  |
| Propriétés : lumière, matériau, caméra    | `MovieScenePropertyTrack.h` (float, couleur), `MovieSceneMaterialTrack.h`, accesseurs `SetIntensity` / `SetLightColor`                                   | `fov`, `post`                                                                                  | `light.intensity`, `light.color`, `material.color`, `camera.fov` réécrits en place | **v1** : intensité et couleur de lumière, couleur du matériau, angle de vue                                                                                                                                               |
| Clés et interpolation                     | `MovieSceneDoubleChannel.h` : `RCIM_Cubic` / `Linear` / `Constant`, `RCTM_Auto` / `User` / `Break`, `AutoSetTangents` (`MovieSceneCurveChannelImpl.cpp`) | linéaire seulement                                                                             | une interpolation par piste, sans tangente par clé                                 | **v1** : évaluation dans l'éditeur (`runtime/sequenceCurve.ts`) avec clé cubique auto par défaut, tangentes auto aplaties aux extremums                                                                                   |
| « Ajouter une clé » (S)                   | `FSequencerCommands::AddTransformKey` (S), `SetKey` (Entrée)                                                                                             | `keySubject`, `keyAll`                                                                         | —                                                                                  | **v1** : S et le bouton prennent l'état courant de l'acteur sélectionné                                                                                                                                                   |
| Camera Cut, caméra ciné                   | `MovieSceneCameraCutTrack.h`, `ACineCameraActor` (capteur 23,76 × 13,365 mm, focale 35 mm)                                                               | `CameraShot` (plans à l'antenne)                                                               | `world.camera = …` ; ni focale ni capteur sur `Camera`                             | **v1** : une piste de plans ; aperçu par la vue verrouillée sur les plans ; focale : écart moteur                                                                                                                         |
| Évènements                                | `MovieSceneEventTrack.h` (Trigger, Repeater → fonction du Director)                                                                                      | `TimelineEvent` mis sur le bus                                                                 | —                                                                                  | **v1** : marqueurs, `game.emit(nom, données)` quand la tête les passe                                                                                                                                                     |
| Son                                       | `MovieSceneAudioTrack.h` (volume, hauteur, boucle)                                                                                                       | `TimelineMedia` (gain, fondus)                                                                 | aucune API son                                                                     | **fait** : pistes `Audio` (un clip par son, en couloirs s'ils se chevauchent), jouées en Web Audio dans l'aperçu, en jeu et dans le jeu exporté                                                                           |
| Sous-séquences, plans                     | `MovieSceneSubTrack.h`, `MovieSceneCinematicShotTrack.h`                                                                                                 | —                                                                                              | —                                                                                  | **fait** : une piste `Video` de piles `Stack` imbriquées (une par plan, nommant son fichier) ; ses pistes, plans de caméra, évènements et sons jouent dans sa section, la séquence englobante l'emportant canal par canal |
| Acteurs générés (spawnables)              | `MovieSceneSpawnable.h`, « Convert to Spawnable / Possessable »                                                                                          | —                                                                                              | construction d'un acteur à la volée                                                | **fait** : la liaison porte l'acteur ; construit à la lecture, retiré à l'arrêt, dans l'aperçu, en jeu et à l'export (ni script ni physique dessus)                                                                       |
| Plage, cadence, boucle                    | `UMovieScene::PlaybackRange`, `DisplayRate` 30 i/s, `TickResolution` 24000                                                                               | `duration`, `fps` 25, boucle                                                                   | —                                                                                  | **v1** : plage (début, fin), cadence (25 i/s comme ADS), boucle ; temps en microsecondes comme ADS                                                                                                                        |
| Lecture au démarrage, pilotage par script | `FMovieSceneSequencePlaybackSettings::bAutoPlay`, `ULevelSequencePlayer` (`Play`, `Pause`, `Stop`, `SetPlaybackPosition`, `OnFinished`)                  | —                                                                                              | —                                                                                  | **v1** : « Lire au démarrage » et `game.sequence(nom)` : `play`, `pause`, `stop`, `seek`, `onFinished`                                                                                                                    |
| Transport, défilement, magnétisme         | `SequencerCommands.cpp` : Espace, ← →, `,` `.`, `[` `]`, ↑                                                                                               | `TimelineTransport`, `useTimelineWheel`, règle, tête calée sur l'image                         | —                                                                                  | **v1** : composants d'ADS portés ; raccourcis de l'éditeur de référence là où ADS n'en a pas                                                                                                                                               |
| Éditeur de courbes                        | `Editor/CurveEditor/Public/CurveEditor.h` (vues absolue, normalisée, empilée ; poignées de tangentes)                                                    | —                                                                                              | —                                                                                  | **fait** : courbe jouée, carrés des clés glissés en valeur et en temps, poignées de tangentes, vue normalisée                                                                                                             |
| Clé automatique                           | `EAutoChangeMode` (désactivée par défaut)                                                                                                                | `autoKey`                                                                                      | —                                                                                  | **fait** : une modification d'un acteur lié (gizmo, Détails, action) pose une clé à la tête de lecture ; la scène garde l'acteur au repos ; un glissement = une annulation                                                |

## Le périmètre de la v1

L'auteur veut un éditeur « aussi puissant et optimisé que celui de l'éditeur de référence ». Un Sequencer qui
marche et qui sert vaut mieux qu'un large qui casse. La v1 couvre donc ce qui fait une
cinématique jouable :

- le document, son onglet sous la vue 3D et ses modèles ADS ;
- les liaisons, les six pistes et les clés interpolées ;
- les plans de caméra, les évènements, le transport et l'aperçu dans la vue ;
- la lecture en jeu et dans le jeu exporté, et l'API de script ;
- annuler, rétablir, enregistrer, et une action par geste.

Le son, les sous-séquences, l'éditeur de courbes et la clé automatique viennent ensuite, dans cet
ordre.

## Après la v1

Faits depuis, chacun avec ses actions (`levelSequence.addAudio`, `addSub`, `spawnable`,
`autoKey`, `showCurves`…) :

- l'éditeur de courbes : poignées de tangentes, vue normalisée, clés déplacées dans le temps ;
- le son, synchronisé sur l'horloge de la séquence (Web Audio, en attendant le son du moteur) ;
- un aperçu sans aides d'éditeur quand la vue regarde par un plan (la « Game View ») ;
- la réouverture des onglets de séquence après un rechargement de la page ;
- les sous-séquences et plans, les acteurs générés par la séquence, la clé automatique ;
- un glissement de champ numérique compte pour une seule annulation, dans tout l'éditeur.

Reste : le biais hiérarchique de l'éditeur de référence (ici la séquence englobante gagne toujours), les sections
de génération (un spawnable vit de la lecture à l'arrêt, pas seulement sur sa section), la vue
empilée de l'éditeur de courbes.
