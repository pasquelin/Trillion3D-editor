# Audit : les particules de l'éditeur de référence

Ce que fait l'éditeur de référence, ce qu'AI Desktop Studio en a, ce que le moteur Trillion3D offre, et ce que
l'éditeur en fait.

**ADS n'a aucune particule** (ni émetteur, ni éditeur de courbe, ni de dégradé). Il reste la
référence de l'interface : sections d'inspecteur, champ nombre qu'on glisse, couleur, et son
`RangeField` (deux poignées sur un rail), porté pour les valeurs « entre min et max » de l'éditeur de référence.

## Le format

Un système de particules est un fichier **`.particles.json`**. Aucun format ouvert ne décrit un
émetteur : glTF 2.0 n'a pas d'extension de particules ratifiée, USD n'a que `UsdGeomPoints` (des
points déjà calculés, pas une règle qui les fait naître), MaterialX décrit des surfaces et OTIO des
montages. La règle d'ADS (`rule-formats`) interdit l'extension inventée pour une **œuvre**, et
range à part la **configuration de projet** : `.input.json` et `.anim.json` sont du JSON qu'un
éditeur de texte ouvre, et « une troisième famille suit ce chemin ». Un système de particules est
de cette famille : des réglages qu'un acteur ou un script joue, pas une image ni un montage. Il
porte donc `format: "trillion3d.particles"` et `version` en tête, comme `.foliage.json`.

## Le moteur

`world.particles.add(spec)` rend un `ParticleHandle { update, burst, dispose }`. Un émetteur est
**un pool GPU** : capacité, origine, accélération constante, mélange (`additive` ou
`premultiplied`), couleur, taille, fondu linéaire de la couleur (`fade`), douceur et passe sont
**fixés à sa création** ; seuls le taux, la durée de vie, la vitesse, l'axe et l'angle du cône,
`active` et la graine se règlent. Chaque particule est un disque rond, face caméra, sans texture.
Rien ne se met en pause, ne se rembobine ni n'avance plus vite que les images.

## Fonctions

| Fonction                                      | ADS | API moteur                                                  | Plan                                                                                                                                                                     |
| --------------------------------------------- | --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Système fait d'émetteurs                      | —   | un `add` par émetteur                                       | **v1** : un fichier, plusieurs émetteurs, chacun un pool                                                                                                                 |
| Espace local / monde                          | —   | origine fixée à la création                                 | **v1** monde seulement ; un acteur déplacé repart d'un nouveau pool (les particules déjà nées finissent sur place). Local : écart moteur                                 |
| Graine déterministe                           | —   | `seed`                                                      | **v1** : « Déterministe » et graine par émetteur                                                                                                                         |
| CPU / GPU                                     | —   | GPU seul                                                    | aucun choix montré (il n'y en a qu'un)                                                                                                                                   |
| Capacité                                      | —   | `capacity`, `emitPerFrame`                                  | **v1** : automatique (taux × durée de vie + rafales), réglable                                                                                                           |
| Emitter State : boucle, durée, délai          | —   | `active`                                                    | **v1** : infinie, plusieurs fois, une fois ; durée ; délai avant chaque boucle                                                                                           |
| Spawn Rate                                    | —   | `rate` (réglable en direct)                                 | **v1**, plus une courbe du taux sur la boucle                                                                                                                            |
| Spawn Burst Instantaneous                     | —   | `burst(n)`                                                  | **v1** : plusieurs rafales, chacune à son temps de boucle                                                                                                                |
| Initialize Particle                           | —   | `lifetime`, `size`, `color`                                 | **v1** : durée de vie min–max, rayon, couleur, opacité, intensité. Masse : sans objet (aucune force n'en dépend)                                                         |
| Add Velocity in Cone / sphère                 | —   | `direction`, `spread`, `speed`                              | **v1** : axe (tourné avec l'acteur), angle 0–180° (180° = sphère), vitesse min–max                                                                                       |
| Lieu d'apparition (Shape Location)            | —   | `shape` (boîte, sphère…) et son `offset`                    | **v1** : boîte ou sphère du moteur, et son décalage. Cylindre, disque, maillage : pas encore proposés                                                                    |
| Gravity Force, Acceleration Force             | —   | `acceleration` (constante)                                  | **v1** : leur somme                                                                                                                                                      |
| Drag, Curl Noise, Wind                        | —   | `drag`, `curlNoise`, `wind`                                 | le moteur l'a ; pas encore proposé (nouveau module, maquette d'abord)                                                                                                    |
| Color over Life (dégradé)                     | —   | `fade` : linéaire de la naissance à la mort                 | **v1** : dégradé à deux arrêts (début, fin). Plus d'arrêts : `colorOverLife` du moteur, pas encore proposé                                                               |
| Scale Sprite Size over Life (courbe)          | —   | `sizeOverLife`                                              | le moteur l'a ; pas encore proposé                                                                                                                                       |
| Courbes                                       | —   | `update({ rate })` à chaque image                           | **v1** : courbe du taux sur la boucle (seule courbe que le moteur sait jouer)                                                                                            |
| Collision                                     | —   | —                                                           | écart moteur                                                                                                                                                             |
| Kill Particles in Volume                      | —   | —                                                           | écart moteur                                                                                                                                                             |
| Sprite Renderer : mélange, alignement, sub-UV | —   | disque face caméra, `blend`, `softness`, `translucencyPass` | **v1** : mélange, douceur, passe. Texture, flipbook, alignement : écart moteur                                                                                           |
| Mesh Renderer, Ribbon Renderer                | —   | —                                                           | écart moteur                                                                                                                                                             |
| Bornes, scalabilité, LOD                      | —   | —                                                           | écart moteur                                                                                                                                                             |
| Préchauffage                                  | —   | — (pas d'avance de temps)                                   | écart moteur                                                                                                                                                             |
| Paramètres utilisateur                        | —   | `update` (vivants) ; le reste refait le pool                | **v1** : float, vecteur, couleur, liés aux entrées ; valeur par acteur et par script                                                                                     |
| Acteur d'effet, Auto Activate                 | —   | —                                                           | **v1** : acteur « Effet de particules » (système, activation auto, paramètres)                                                                                           |
| Spawn System at Location                      | —   | —                                                           | **v1** : `game.spawnEffect`                                                                                                                                              |
| Piste d'effet du Sequencer                    | —   | —                                                           | **v1** : propriété « Actif » (paliers)                                                                                                                                   |
| Aperçu : lecture, pause, relance, timeline    | —   | ni pause ni avance                                          | **v1** : relancer, activer / désactiver, rafale ; la timeline montre la boucle et les rafales sans se déplacer. Pause, vitesse, déplacement dans le temps : écart moteur |

## La première version

Un système qui marche, avec de bons modèles : **Feu, Fumée, Étincelles, Pluie, Poussière,
Magie**. Seuls les modules que le moteur joue sont proposés ; les autres sont dans
`ecarts-moteur.md` (« Particules »), jamais montrés comme des contrôles inertes.

## Le coût

Mesuré dans le viewport de l'éditeur (Chrome sans fenêtre, WebGPU, 1 600 × 1 000, Mac Apple),
temps GPU d'une image :

| Cas                                                     | GPU                                                        |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| Scène de départ, sans particule                         | 7 à 9 ms (60 i/s)                                          |
| Un pool de 10 000 petites particules                    | + 0,03 ms                                                  |
| Un pool de 100 000                                      | + 1 ms (60 i/s)                                            |
| Un pool de 200 000                                      | + 1,8 ms (51 i/s : l'émission de 100 000 par seconde pèse) |
| 16 pools / 32 / 64 / 128 de 64 particules               | + 0,5 / + 3 / + 5 / + 10 ms                                |
| Les six modèles ensemble (≈ 1 400 particules, 46 pools) | ≈ + 0,1 à 0,2 ms (60 i/s)                                  |

Le coût suit le **nombre de pools** bien plus que le nombre de particules : un émetteur est un
pool (mesures faites quand chaque point d'une forme en était un aussi). Un acteur qui bouge garde
son pool ; seule une autre capacité en crée un nouveau, le temps que l'ancien se vide. D'où
l'aperçu qui affiche ses pools à côté de ses particules.
