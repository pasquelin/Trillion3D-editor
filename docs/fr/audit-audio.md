# Audit : le son

Ce que l'audio doit faire, ce qu'AI Desktop Studio en a, ce que le moteur Trillion3D offre, et
ce que l'éditeur en fait.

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
- **Pas de fichier pour l'onde, l'atténuation ni la concurrence** : ce que ces réglages portent
  est porté par qui joue le son — l'acteur Son ambiant (ses champs, l'atténuation
  « surchargée »), l'appel `game.playSound`, la piste de l'éditeur de séquences — et par le projet pour
  les classes. Un format d'asset de plus serait une configuration sans œuvre derrière.
- **Les classes de son et leur concurrence** vont dans `.project.json` (`audio.groups`) : c'est une
  configuration de projet, que la règle d'ADS range hors des documents.
- **La classe d'un son de l'éditeur de séquences** est un champ du son dans le `.seq.json` (`group`), comme son
  volume.

## Fonctions

| Fonction | ADS | Moteur / Web Audio | État |
| --- | --- | --- | --- |
| Éditeur d'onde (onde, lecture) | `AudioDocument`, `TakeEditor` | wavesurfer.js, `AudioBuffer` | **fait** : onglet `audio:<chemin>`, porté d'ADS |
| Rogner, fondus, normaliser, silences | `audioTools`, `engines/audio/edits` | worker + WAV | **fait** : actions `audio.*`, annulables |
| Vumètre, spectre | `OutputMeter`, `SpectrumBand` | `AnalyserNode` | **fait**, sur la lecture de la prise |
| Son ambiant (activation automatique, multiplicateurs de volume et de hauteur) | — | `AudioBufferSourceNode`, `GainNode`, `playbackRate` | **fait**: acteur « Son ambiant » |
| Boucle, départ, fondu d'entrée | — | `loop`, `start(offset)` | **fait** (boucle vraie par défaut sur l'acteur) |
| Atténuation: rayon intérieur, distance, formes sphère / capsule / boîte / cône | — | calcul de l'éditeur + `GainNode` | **fait**: formules en mètres |
| Courbes linéaire, log, inverse, log inversée, son naturel | — | idem | **fait**; la courbe sur mesure (asset) non |
| Spatialisation | — | `PannerNode` « equalpower » sans atténuation propre | **fait**; HRTF non |
| Absorption de l'air | — | `BiquadFilterNode` | **fait** |
| Occlusion | — | `world.raycast` (GPU), dix fois par seconde | **fait**, sur ce que le monde dessine; voir les écarts du moteur |
| Aperçu de l'atténuation dans la vue | — | guides du moteur | **fait**: l'acteur sélectionné |
| Son dans la vue de l'éditeur | — | — | **fait**: Fenêtre › Son en temps réel, éteint par défaut |
| Classes de son Master / Music / SFX / Voice | — | un `GainNode` par classe | **fait**: Paramètres du projet › Audio, en jeu et à l'export |
| Surcharge du volume d'une classe | — | rampe de gain | **fait**: `game.audio.setVolume`, effacé à la fin du jeu |
| Concurrence (nombre, règle) | — | — | **fait** par classe: Master 32 (nombre de canaux maximal), règles sans priorité |
| Jouer un son d'un script | — | — | **fait**: `game.playSound`, `game.sound`, `docs/fr/scripts.md` |
| Piste audio de l'éditeur de séquences | piste son de sa timeline | Web Audio | **déjà là** ; passe maintenant par les classes, une classe par son |
| Volume audio: réverbération | — | `ConvolverNode`, réponse tirée des champs | **fait**: acteur « Volume audio » |
| Volume audio: zone ambiante (intérieur / extérieur) | — | gain + passe-bas par son | **fait** |
| Graphe de son | — | — | à faire: un graphe sans format ouvert; le script en tient lieu |
| Focus de l'écouteur, priorité, virtualisation | — | — | non |
| Sous-titres | — | — | non |
| Sous-mix, effets de source, sons procéduraux | — | — | non |
