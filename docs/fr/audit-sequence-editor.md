# Audit : l'éditeur de séquences de l'éditeur de référence

Ce que fait l'éditeur de séquences de l'éditeur de référence (Level Sequence), ce qu'AI Desktop Studio en a déjà, ce que
le moteur Trillion3D offre, et ce que l'éditeur en fait. Les chemins de référence partent de
`Engine/Source`, ceux d'ADS de `src/renderer/src`.

## Le format

Une séquence est un fichier **`<nom>.seq.json`** du rôle `sequences` (`Sequences/Intro.seq.json`).
Comme une scène dans son `.scene.json`, il contient le schéma `Sequence` de l'éditeur
(`src/model/sequence.ts`) écrit en JSON, et se relit avec ce même schéma : ce que l'éditeur tient
est ce qu'il écrit, comme l'éditeur de référence garde une séquence dans son propre format d'asset.
`format` (`trillion3d.levelSequence`) et `version` (2) disent ce qu'est le fichier ; le reste porte
le film :

- la scène animée (`levelId`), la cadence (`fps`) et la plage de lecture (`start`, `end`). Comment
  il joue — la vitesse, la boucle, l'arrêt sur la dernière image, quand il démarre — est au
  Lecteur de séquence qui le joue dans une scène (`sequencePlayer`), comme au Level Sequence Actor ;
- les **liaisons** (`bindings`) : un acteur par son id, ses pistes de clés, sa piste d'animation
  squelettique (des couloirs de sections) et, pour un acteur que la séquence génère, l'acteur
  entier ;
- les **plans de caméra** (`cuts`), les **évènements** (`events`), les **sons** (`audio`) et les
  **sous-séquences** (`subs`, chacune nommant son fichier).

Les temps sont en microsecondes. Un fichier lu est vérifié par le schéma, puis les tangentes de ses
courbes sont calculées comme l'éditeur les calcule quand il édite (`src/model/sequenceFile.ts`) : un
fichier écrit à la main ou par un agent se dessine comme il se joue. Un fichier d'un autre format
n'est lu ni converti : il reste un fichier ordinaire du projet.

## Fonctions

| Fonction                                  | L'éditeur de référence (source)                                                                                                                          | ADS                                                                                            | Moteur                                                                             | Plan                                                                                                                                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asset séquence, liaisons d'acteurs | (possessables) | `AnimationTimeline` dans la scène (`shared/domain/animation.ts`), une ligne par nœud (`sheet`) | — | **v1**: un `.seq.json` par séquence, chaque liaison nomme un acteur par son id; la séquence garde l'id de sa scène |
| Piste de transformation | / (9 canaux double) | pistes `position`, `rotation`, `scale` en deltas | écriture directe `position` / `rotation` / `scale` (bon marché) | **v1**: une piste, 9 canaux, valeurs absolues comme l'éditeur de référence |
| Visibilité | (booléen) | — | `visible`; une piste du mixeur ne sait pas l'animer | **v1**: canal à paliers |
| Propriétés: acteur, lumière, caméra | (float, bool, couleur); « + Track » liste chaque propriété animable de l'acteur | `fov`, `post` | pistes `number`, `bool`, `enum`, `color` sur un champ nommé; pas de vecteur | **fait**: tout réglage de nombre, de booléen, à choix (tenu de clé en clé) ou de couleur de l'acteur, de sa lumière, de sa caméra, du post-traitement de sa caméra (cible `post`, chaque champ de la table du moteur `cameraPostProcess`, et son poids) et de ses matériaux, une piste chacun, que « + Piste » liste (`levelSequence.fields`); le maillage dont une piste anime le matériau porte, le temps du jeu ou de l'aperçu, sa propre copie du fichier de matériau partagé (`material.clone()`, même programme, mêmes textures: l'instance dynamique de la référence), les autres porteurs du fichier gardent le partagé (`ownedMaterials.ts`) |
| Clés et interpolation |: `RCIM_Cubic` / `Linear` / `Constant`, `RCTM_Auto` / `User` / `Break`, `AutoSetTangents` | linéaire seulement | une interpolation par piste, sans tangente par clé | **v1**: évaluation dans l'éditeur (`runtime/sequenceCurve.ts`) avec clé cubique auto par défaut, tangentes auto aplaties aux extremums |
| « Ajouter une clé » (S) | (S), `SetKey` (Entrée) | `keySubject`, `keyAll` | — | **v1**: S et le bouton prennent l'état courant de l'acteur sélectionné |
| Camera Cut, caméra ciné | (capteur 23,76 × 13,365 mm, focale 35 mm) | `CameraShot` (plans à l'antenne) | `world.camera = …`; `camera.cine`, une passe de profondeur de champ par monde | **v1**: une piste de plans; aperçu par la vue verrouillée sur les plans; objectif et mise au point sur l'acteur caméra (`cine`, les champs de la caméra de cinéma du moteur): un plan qui le nomme, le focalise sur une liaison ou en anime l'objectif regarde par la caméra de cinéma du moteur, qui donne son objectif à la profondeur de champ du monde tant qu'il est à l'antenne (`cameraFocus.ts`, `post.ts`); focale, ouverture, distance de mise au point et tout champ de l'objectif sont des pistes de champ de la caméra (« + Piste », clé auto, clé de Détails, éditeur de courbes), la distance dite sans effet hors mise au point manuelle (`focusDistanceSkipped`), en jeu, à l'export et dans l'aperçu; mise au point sur une autre liaison (`focusOn`, « Mise au point sur » dans « Visée »); les zooms de la bibliothèque passent par la focale d'une caméra ciné |
| Évènements | (Trigger, Repeater → fonction du Director) | `TimelineEvent` mis sur le bus | — | **v1**: liste `events`, `game.emit(nom, données)` quand la tête les passe |
| Son | (volume, hauteur, boucle) | `TimelineMedia` (gain, fondus) | aucune API son | **fait**: une liste `audio` dans le `.seq.json` (une entrée par son), jouée en Web Audio dans l'aperçu, en jeu et dans le jeu exporté |
| Sous-séquences, plans | | — | — | **fait**: une liste `subs` (une section par plan, nommant son fichier); ses pistes, plans de caméra, évènements et sons jouent dans sa section; la plus haute priorité (`bias`, le biais hiérarchique, sommé d'un niveau à l'autre) l'emporte canal par canal, la séquence englobante à égalité |
| Acteurs générés (spawnables) |, « Convert to Spawnable / Possessable » | — | construction d'un acteur à la volée | **fait**: la liaison porte l'acteur; construit à la lecture, retiré à l'arrêt, dans l'aperçu, en jeu et à l'export (ni script ni physique dessus); dans le monde seulement quand sa piste Généré est à 1 et, dans une sous-séquence, pendant sa section; il peut pendre à un autre acteur porté par la même séquence, sur sa monture (une caméra sur son rail), sorti du monde avec lui; une famille se convertit et se supprime entière |
| Plage, cadence, boucle |, `DisplayRate` 30 i/s, `TickResolution` 24000 | `duration`, `fps` 25, boucle | — | **v1**: plage (début, fin), cadence (25 i/s comme ADS), boucle; temps en microsecondes comme ADS |
| Lecture au démarrage, pilotage par script | (`Play`, `Pause`, `Stop`, `SetPlaybackPosition`, `OnFinished`) | — | — | **fait**: l'acteur Lecteur de séquence (au démarrage, déclencheur, évènement, script; boucle, vitesse, dernière image; commandes, avatar, HUD, touche pour passer; fin; liaisons remplacées, liaison Joueur) et `game.sequence(nom)`: `play`, `pause`, `stop`, `seek`, `onFinished` |
| Transport, défilement, magnétisme |: Espace, ← →, `,` `.`, `[` `]`, ↑ | `TimelineTransport`, `useTimelineWheel`, règle, tête calée sur l'image | — | **v1**: composants d'ADS portés; raccourcis de l'éditeur de référence là où ADS n'en a pas |
| Éditeur de courbes | (vues absolue, normalisée, empilée; poignées de tangentes) | — | — | **fait**: courbe jouée, carrés des clés glissés en valeur et en temps, poignées de tangentes, vues absolue, empilée (un couloir par canal, son nom en tête) et normalisée |
| Rail de caméra | (`CurrentPositionOnRail`, `RailCameraMount`) | — | courbe de spline interne (`spline/curve.ts`); aucune lue à la longueur publiée | **fait**: l'acteur Rail de caméra (points, position sur le rail, orientation verrouillée), sa caméra posée sur la monture; la piste Position sur le rail fait glisser la monture dans l'aperçu, en jeu et à l'export. Une séquence porte aussi le sien, comme un spawnable de la référence attaché à un autre: placé sur sa scène propre (Placer des acteurs, menu Placer, `levelSequence.spawn`), le rail est à elle, sa caméra aussi, accrochée à la monture; un acteur porté pend à un autre porté (`spawn.parentId`, jamais à un acteur de la scène), sort du monde avec lui (piste Généré) et y revient accroché; supprimé ou converti, le rail emmène sa caméra. Reste: les points au gizmo dans la vue |
| Grue de caméra | (`CranePitch`, `CraneYaw`, `CraneArmLength`) | — | — | **fait**: l'acteur Grue de caméra (longueur, tangage et lacet du bras, tangage et lacet de la monture verrouillés), sa caméra posée sur la monture; les pistes Longueur, Tangage et Lacet du bras la font bouger dans l'aperçu, en jeu et à l'export. Une séquence porte aussi la sienne, sa caméra accrochée à la monture, comme le rail. Reste: le bras au gizmo dans la vue |
| Clé automatique | (désactivée par défaut) | `autoKey` | — | **fait**: une modification d'un acteur lié (gizmo, Détails, action), ou d'un acteur propre à la séquence, pose une clé à la tête de lecture sur ce qu'elle change — sa place, sa visibilité, tout réglage du moteur qu'une piste anime —; la scène (ou le modèle de l'acteur propre) le garde au repos; un glissement = une annulation. Dans Détails, chaque réglage animable a sa clé: pas animé, animé, clé à la tête — un réglage du moteur, la position sur un rail, le bras d'une grue, les lignes Position et Rotation; pas encore Échelle, dont la ligne porte déjà le lien des axes |

## Le périmètre de la v1

L'auteur veut un éditeur « aussi puissant et optimisé que celui de l'éditeur de référence ». Un Éditeur de séquences qui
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

- l'éditeur de courbes : poignées de tangentes, vues empilée et normalisée, clés déplacées dans
  le temps ;
- le son, synchronisé sur l'horloge de la séquence (Web Audio, en attendant le son du moteur) ;
- un aperçu sans aides d'éditeur quand la vue regarde par un plan (la « Game View ») ;
- la réouverture des onglets de séquence après un rechargement de la page ;
- les sous-séquences et plans, les acteurs générés par la séquence, la clé automatique ;
- un glissement de champ numérique compte pour une seule annulation, dans tout l'éditeur.

Faits ensuite : le biais hiérarchique (la priorité d'une sous-séquence, `levelSequence.editSub`) et
la piste Généré d'un spawnable, qui ne vit que sur sa section dans une sous-séquence.

Puis le rendu d'une caméra animé : chaque champ de son post-traitement (saturation, contraste,
vignettage, grain, exposition, balance des blancs…) et son poids sont des pistes, que « + Piste »
range sous « Post-traitement » avec les mots de Détails, que la clé auto et la clé de chaque ligne
posent, jouées en jeu, à l'export et dans l'aperçu ; un fondu de plans fait entrer ou sortir le
rendu d'un plan quand l'autre n'en a pas (le moteur n'en mêle pas deux : `docs/fr/ecarts-moteur.md`).
Et le plan de mise au point de la référence (Draw Debug Focus Plane) : coché dans « Mise au point »,
avec sa couleur, un plan translucide à la distance nette d'une caméra qui fait le point, dans la vue
de l'éditeur seulement, qui suit la distance animée ou suivie pendant l'aperçu.

Reste : dans l'éditeur de courbes, la sélection au cadre et des couloirs empilés de hauteur fixe
qui défilent, comme ceux de l'éditeur de référence (ici les couloirs se partagent la hauteur).
