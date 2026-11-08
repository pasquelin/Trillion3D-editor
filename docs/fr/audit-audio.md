# Audit : le son de l'éditeur de référence

Ce que fait l'audio de l'éditeur de référence, ce qu'AI Desktop Studio en a, ce que le moteur Trillion3D offre, et
ce que l'éditeur en fait. Les chemins de référence partent de `Engine/Source/Runtime/Engine`.

**Le moteur n'a aucun son** : ni écouteur, ni source, ni horloge audio (vérifié dans le dépôt, sa
documentation `docs/sdk` et ses exemples ; `sound-in-space.html` place lui-même des `PannerNode` de
Web Audio et recopie la caméra dans l'écouteur avant chaque image). L'éditeur fait donc de même :
**Web Audio**, l'écouteur sur la caméra, partagé par la vue, le mode Jeu et le jeu exporté
(`src/runtime/audio/`).

**ADS** a l'éditeur de prise (onde, région, rogner, fondus, normaliser, couper les silences, A/B,
vumètre, spectre) : porté tel quel, pour un son du projet ouvert dans son onglet. Son jeu a un
`AudioPort` (`play(ref, { volume, loop })` → `stop`, `gain`), inerte : aucun son spatial à reprendre.

## Les formats

- **Un son est son fichier audio** (`.wav`, `.ogg`, `.mp3`, `.m4a`, `.flac`) : lu par tout navigateur
  et tout logiciel, c'est la règle d'ADS (`rule-formats` : aucune extension inventée). L'éditeur de
  prise écrit du WAV PCM 16 bits, comme ADS : « Appliquer » réécrit un `.wav` ; « Enregistrer comme
  nouveau » écrit `<nom> (édité).wav` dans le dossier Audio.
- **Pas de Sound Wave, Sound Attenuation ni Sound Concurrency en fichier** : ce que l'éditeur de référence garde dans
  ces assets est porté par qui joue le son — l'acteur Son ambiant (ses champs, l'atténuation
  « surchargée » de l'éditeur de référence), l'appel `game.playSound`, la piste du Sequencer — et par le projet pour
  les classes. Un format d'asset de plus serait une configuration sans œuvre derrière.
- **Les classes de son et leur concurrence** vont dans `.project.json` (`audio.groups`) : c'est une
  configuration de projet, que la règle d'ADS range hors des documents.
- **La classe d'un son du Sequencer** voyage dans les métadonnées `iastudio` du clip OTIO, comme son
  volume.

## Fonctions

| Fonction de référence                                                           | Source de référence                                                            | ADS                                 | Moteur / Web Audio                                  | État                                                                                   |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Éditeur de Sound Wave (onde, lecture)                                           | `Editor/AudioEditor`                                                           | `AudioDocument`, `TakeEditor`       | wavesurfer.js, `AudioBuffer`                        | **fait** : onglet `audio:<chemin>`, porté d'ADS                                        |
| Rogner, fondus, normaliser, silences                                            | —                                                                              | `audioTools`, `engines/audio/edits` | worker + WAV                                        | **fait** : actions `audio.*`, annulables                                               |
| Vumètre, spectre                                                                | —                                                                              | `OutputMeter`, `SpectrumBand`       | `AnalyserNode`                                      | **fait**, sur la lecture de la prise                                                   |
| Ambient Sound (Auto Activate, multiplicateurs de volume et de hauteur)          | `Classes/Sound/AmbientSound.h`, `Components/AudioComponent.h`                  | —                                   | `AudioBufferSourceNode`, `GainNode`, `playbackRate` | **fait** : acteur « Son ambiant »                                                      |
| Boucle, départ, fondu d'entrée                                                  | `SoundWave.h` `bLooping`, `AudioComponent::Play(StartTime)`, `FadeIn`          | —                                   | `loop`, `start(offset)`                             | **fait** (boucle vraie par défaut sur l'acteur)                                        |
| Atténuation : rayon intérieur, distance, formes sphère / capsule / boîte / cône | `Classes/Engine/Attenuation.h`, `Private/Attenuation.cpp`                      | —                                   | calcul de l'éditeur + `GainNode`                    | **fait** : les formules de l'éditeur de référence, en mètres                           |
| Courbes linéaire, log, inverse, log inversée, son naturel                       | `EAttenuationDistanceModel`                                                    | —                                   | idem                                                | **fait** ; la courbe sur mesure (asset) non                                            |
| Spatialisation                                                                  | `bSpatialize`, `SpatializationAlgorithm`                                       | —                                   | `PannerNode` « equalpower » sans atténuation propre | **fait** ; HRTF non (plugin chez l'éditeur de référence)                               |
| Absorption de l'air                                                             | `bAttenuateWithLPF`, `LPFRadiusMin/Max`                                        | —                                   | `BiquadFilterNode`                                  | **fait**                                                                               |
| Occlusion                                                                       | `bEnableOcclusion`, `OcclusionLowPassFilterFrequency`                          | —                                   | `world.raycast` (GPU), dix fois par seconde         | **fait**, sur ce que le monde dessine ; voir les écarts du moteur                      |
| Aperçu de l'atténuation dans la vue                                             | `AttenuatedComponentVisualizer.h`                                              | —                                   | guides du moteur                                    | **fait** : l'acteur sélectionné, aux couleurs de l'éditeur de référence                |
| Son dans la vue de l'éditeur                                                    | `LevelEditorMiscSettings` `bEnableRealTimeAudio`                               | —                                   | —                                                   | **fait** : Fenêtre › Son en temps réel, éteint par défaut comme l'éditeur de référence |
| Classes de son Master / Music / SFX / Voice                                     | `SoundClass.h`, `Engine/Content/EngineSounds`                                  | —                                   | un `GainNode` par classe                            | **fait** : Paramètres du projet › Audio, en jeu et à l'export                          |
| Sound Mix (surcharge de classe)                                                 | `SoundMix.h`, `SetSoundMixClassOverride`                                       | —                                   | rampe de gain                                       | **fait** : `game.audio.setVolume`, effacé à la fin du jeu                              |
| Concurrence (nombre, règle)                                                     | `SoundConcurrency.h`                                                           | —                                   | —                                                   | **fait** par classe : Master 32 (Max Channels), règles sans priorité                   |
| Jouer un son d'un script                                                        | `GameplayStatics.h` `PlaySoundAtLocation`, `SpawnSoundAttached`, `PlaySound2D` | —                                   | —                                                   | **fait** : `game.playSound`, `game.sound`, `docs/fr/scripts.md`                        |
| Piste audio du Sequencer                                                        | `MovieSceneAudioTrack`                                                         | montage `.otio`                     | Web Audio                                           | **déjà là** ; passe maintenant par les classes, une classe par son                     |
| Audio Volume : réverbération                                                    | `Classes/Sound/AudioVolume.h`, `ReverbSettings.h`, `ReverbEffect.h`            | —                                   | `ConvolverNode`, réponse tirée des champs           | **fait** : acteur « Volume audio »                                                     |
| Audio Volume : zone ambiante (intérieur / extérieur)                            | `FInteriorSettings`                                                            | —                                   | gain + passe-bas par son                            | **fait**                                                                               |
| Sound Cue (graphe)                                                              | `SoundCue.h`                                                                   | —                                   | —                                                   | à faire : un graphe sans format ouvert ; le script en tient lieu                       |
| Focus de l'écouteur, priorité, virtualisation                                   | `bEnableListenerFocus`, `Priority`, `EVirtualizationMode`                      | —                                   | —                                                   | non                                                                                    |
| Sous-titres                                                                     | `FSubtitleCue`                                                                 | —                                   | —                                                   | non                                                                                    |
| Sous-mix, effets de source, MetaSounds                                          | `SoundSubmix.h`, plugin MetaSound                                              | —                                   | —                                                   | non                                                                                    |
