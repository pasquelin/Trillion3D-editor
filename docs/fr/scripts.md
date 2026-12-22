# Scripts de jeu

Un script est un fichier TypeScript dans `Scripts/`. On l'attache à un acteur depuis le
panneau Détails (section Composants) ou par l'action `script.attach`. Il tourne en mode Jeu et
dans le jeu exporté.

```ts
import { defineScript } from '@game'

export default defineScript({
  props: { speed: 90 },
  onUpdate(self, game, dt) {
    self.rotate(0, self.props.speed * dt, 0)
  },
})
```

L'éditeur de code complète `@game` : la référence exacte est `src/runtime/game.d.ts`, que le
moteur de jeu implémente et que l'éditeur lit.

## Cycle de vie

| Fonction                                               | Quand                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `onStart(self, game)`                                  | Au lancement du jeu                                                                              |
| `onUpdate(self, game, dt)`                             | À chaque image ; `dt` en secondes                                                                |
| `onTriggerEnter(self, game, other)` / `onTriggerLeave` | Le joueur entre dans / sort d'un déclencheur                                                     |
| `onCollision(self, game, other)`                       | Le corps physique de l'acteur en touche un autre (`other` vaut `null` pour un corps sans acteur) |
| `onDestroy(self, game)`                                | L'acteur est retiré du jeu                                                                       |
| `onUiAction(self, game, évènement)`                    | Un élément d'interface a été actionné (bouton, case, glissière, Entrée dans un champ)            |

`props` donne les valeurs par défaut. Le panneau Détails permet de les changer acteur par acteur.

## L'acteur : `self`

Position, rotation (en degrés) et échelle se lisent et s'écrivent : `getPosition`, `setPosition`,
`move`, `getRotation`, `setRotation`, `rotate`, `getScale`, `setScale`, `lookAt`. Autres membres :

- `visible` (lecture et écriture) ;
- `setColor('#ff8800')` pour peindre le matériau ; `material`, le fichier de matière porté (voir
  [Les matières](#les-matières)) ;
- `hasTag`, `distanceTo` ;
- `destroy()` retire l'acteur du jeu, sans toucher au fichier de la scène ; sa poignée lit encore
  où il est tombé (`alive` faux, `material` et `ragdoll` à `null`), et ce qu'on y écrit ne fait
  plus rien.

Sur un corps physique : `impulse(x, y, z)` (en N·s), `getVelocity` et `setVelocity`.

Sur le corps joué (mêmes appels qu'AI Desktop Studio) :

- `walk(x, z)` fait marcher le personnage du Départ du joueur qui porte le script : une
  direction relative au regard, `walk(0, -1)` tout droit (le sens d'un stick poussé vers
  l'avant). La gravité, les pentes et les murs s'appliquent ; l'allure est celle des réglages du
  joueur. L'appel remplace les touches pour cette image : appelé à chaque image, le script tient
  le corps ; `walk(0, 0)` l'arrête ;
- `jump()` s'ajoute au bouton de saut ;
- `drive(accélérateur, volant, frein à main?)` conduit le véhicule qui porte le script (mode
  véhicule), de −1 à 1 ;
- `fly(tangage, roulis, lacet, gaz)` pilote l'avion qui porte le script (mode avion) ; les gaz
  sont une vitesse de levier (−1 à 1), le levier restant où on le laisse.

Une demande sur un acteur que rien ne joue est ignorée et signalée une fois dans le Journal.

Sur un modèle : `self.anim`, ce qu'il joue (voir [Les animations](#les-animations)), et
`self.ragdoll`, son corps physique (voir [Le ragdoll](#le-ragdoll)).

`self.object` donne l'objet du moteur, pour tout ce que l'API ne couvre pas ; détruit, l'acteur le
donne encore jusqu'à la fin de la frame, puis `null`.

## Le jeu : `game`

| Membre                                                | Rôle                                                                                                                                                                                                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `time`                                                | Secondes depuis le début                                                                                                                                                                                                                                  |
| `input`                                               | `down`, `pressed` et `released` sur une touche ; `axis('KeyA', 'KeyD')` ; les actions nommées `axis('steer')`, `axis2('move')`, `button('jump')` ; `pushContext`, `popContext` ; `mouseDown`, `mousePressed`                                              |
| `ui`                                                  | `text(id, texte, ancre)`, `message(texte, secondes)`, `clear(id?)`, et les interfaces : `open`, `close`, `isOpen`, `set`, `get`, `setVisible`, `setEnabled` (voir plus bas)                                                                               |
| `player`                                              | `getPosition`, `setPosition`, `respawn()` : le personnage, ou le véhicule ou l'avion joué                                                                                                                                                                 |
| `post`                                                | `exposure`, `vignette`, `sharpness`, `bloom` (`intensity`, `threshold`, `sizeScale`) et `depthOfField` (`focusDistance`, `aperture`), en direct                                                                                                           |
| `state`                                               | Un état partagé par tous les scripts de la scène (score, clé trouvée…) ; il repart vide à chaque scène                                                                                                                                                    |
| `saved`                                               | Les valeurs gardées d'une scène à l'autre et d'une visite à l'autre : `get`, `set`, `delete`, `keys`, `clear` (voir plus bas)                                                                                                                             |
| `data`                                                | Les tables de données et les fichiers JSON du dossier `Data`, en lecture : `table(nom)`, `json(nom)`, voir plus bas                                                                                                                                       |
| `find(nom)`, `findAll(tag)`                           | Retrouver des acteurs                                                                                                                                                                                                                                     |
| `spawn(forme, options)`                               | Créer un acteur en jeu, avec physique, masse, couleur, taille                                                                                                                                                                                             |
| `log(...)`                                            | Écrit dans le Journal de sortie                                                                                                                                                                                                                           |
| `emit(évènement, données)`, `on(évènement, écouteur)` | Messages entre scripts                                                                                                                                                                                                                                    |
| `after(secondes, rappel)`                             | Retarder une action                                                                                                                                                                                                                                       |
| `sequence(nom)`                                       | Une séquence de l'éditeur de séquences (`Sequences/Intro.seq.json` : `'Intro'`), voir plus bas                                                                                                                                                                         |
| `effect(nom)`, `spawnEffect(système, options)`        | Un effet de particules de la scène, ou un système joué à un endroit, voir plus bas                                                                                                                                                                        |
| `sound(nom)`, `playSound(son, options)`, `audio`      | Un son ambiant de la scène, un son joué à un endroit, sur un acteur ou partout, et les volumes des classes de son, voir plus bas                                                                                                                          |
| `surfaceAt(x, z)`                                     | Le sol en un point d'un terrain : `terrain`, `height`, la couche de peinture la plus peinte (`layer`, `weight`) et son `physicalMaterial` (l'info de couche du mode Paysage), ou `null` hors des terrains ; pour le son d'un pas ou l'adhérence d'un pneu |
| `streaming`                                           | Le streaming des cellules du monde : `isComplete(acteurs?)`, `onCell(écouteur)`, `grids(acteur)`, `whenReady()` (voir plus bas)                                                                                                                       |
| `restart()`                                           | Relancer la scène où l'on est, depuis son fichier, au départ par lequel on y est entré (une partie en pause repart)                                                                                                                                       |
| `loadScene(scène, { start })`                         | Aller dans une autre scène, par son nom (`'Maison'`) ou son chemin, au Départ du joueur `start` (voir plus bas)                                                                                                                                           |
| `newGame()`                                           | Oublier les valeurs gardées et repartir de la scène de départ du jeu                                                                                                                                                                                      |
| `pause()`, `resume()`, `paused`                       | Mettre la partie en pause, la reprendre, savoir si elle l'est (voir plus bas)                                                                                                                                                                             |
| `timeDilation`                                        | Lire ou régler le rythme du jeu : 0,25 ralentit, 2 accélère (voir plus bas)                                                                                                                                                                               |
| `world`, `engine`                                     | Le monde et le module Trillion3D, en accès direct                                                                                                                                                                                                         |

## La pause

`game.pause()` met le jeu en pause : l'horloge du monde s'arrête (`world.clock`), et avec elle
`game.time`, `onUpdate`, `game.after`, le joueur, la physique, les animations, les séquences, les
particules (celles en vol comprises), le `time` des matières et tous les sons (sons ambiants,
`playSound`, sons de l'éditeur de séquences), là où ils sont, jusqu'à `game.resume()`. Le monde reste dessiné.
Le mode Jeu de l'éditeur (`play.pause`, le bouton des erreurs) et le jeu exporté (onglet caché)
mettent la même pause.

Les interfaces continuent : leurs liaisons se mettent à jour, et leurs gestes arrivent aux scripts,
par `onUiAction` et `game.on('UiAction' | 'UiOpened' | 'UiClosed', …)`, ainsi que tout écouteur
de `game.on`. C'est par là qu'un menu de pause reprend la partie : `onUpdate` ne tourne plus, une
touche lue dans `onUpdate` ne peut donc pas la reprendre, son bouton Reprendre le peut. Un son
joué pendant la pause commence à la reprise.

## Le ralenti

`game.timeDilation` lit ou règle le rythme du jeu face au temps réel (`world.clock.timeDilation`) :
1 par défaut, 0,25 pour un ralenti, 2 pour une accélération ; le moteur refuse toute valeur hors de
0,0001 à 20 (l'erreur est dite dans le journal). `game.time`, le `dt` d'`onUpdate`, `game.after`, le
joueur, les animations, les séquences, les particules et les sons le suivent. Un script reçoit le
`dt` dilaté d'une image : une image réelle de 0,1 s au plus, fois le rythme, soit jusqu'à 2 s à 20 ;
c'est ce `dt` qu'il applique à ce qu'il déplace. Le joueur reçoit ce pas en un seul appel, et la
physique suit le pas du moteur lui-même, qui ne rattrape qu'un nombre borné de pas par image :
au-delà d'environ 4× elle avance moins vite que l'horloge. À un rythme élevé, les rafales d'un
émetteur qui bouge, pour une même image, partent toutes de sa place d'alors ; si la boucle d'un
émetteur est plus courte que l'image, seules les rafales du tour quitté et du tour où l'image finit
partent, la phase avançant sur les tours entre les deux. Les sons suivent aussi, la hauteur avec eux
(leurs fondus s'allongent d'autant) ; l'écouteur du moteur y joint, pour les sons seuls, son
`timeScale`, sa pause et son volume. Les interfaces restent en temps réel, et un son joué avec `ui:
true` aussi, sauf pendant la pause du jeu, qui suspend le son de la page ; il ignore aussi
`timeScale` et la pause de l'écouteur, comme les sons `ui` du moteur. Un changement de scène remet
le rythme à 1. L'action `play.timeDilation` le règle de même pendant une partie (`play.state` le
lit).

## L'écoute : l'écouteur et l'occlusion

Les sons s'entendent depuis l'écouteur du moteur (`world.listener`) : le nœud qu'on lui donne, sinon
la caméra du jeu (aussi quand ce nœud n'est plus dans la scène). L'occlusion
(`attenuation.occlusion`) lance un rayon de la requête du moteur (`world.raycast`) de l'écouteur au
son, une image après l'autre : ce qui est dessiné entre eux couvre le son, que ce soit un corps
physique ou non. Le rayon passe par l'acteur du son lui-même (le nœud où il est accroché et ce qui
en fait partie, les roues d'une voiture) et par celui de l'écouteur (l'avatar tout entier, sa
capsule) ; l'acteur qui les contient, une maison ou la coque d'un navire, couvre bien le son. Seule
la géométrie pleine dessinée couvre : ni les lignes ; l'herbe, le feuillage et les maillages
instanciés sont passés par. L'éditeur, dans sa vue, passe de même ses propres marqueurs.

## Les commandes : actions et contextes

Les commandes sont les cartes d'entrées d'AI Desktop Studio : `Controls/<contexte>.input.json`
(même format, version 2). Une carte nomme des actions (`move`, `jump`, `steer`, `throttle`…), chacune
liée à des touches (`KeyboardEvent.code`) et à des contrôles de manette standard (sticks,
gâchettes, boutons). Un script lit l'action, jamais la touche : la même ligne répond au clavier et
à la manette, et changer une touche se fait dans le fichier.

- `axis(action)` : −1 à 1 (les demi-axes s'additionnent, le stick le plus poussé l'emporte) ;
- `axis2(action)` : `{ x, y }`, l'avant étant négatif en y ;
- `button(action)` : maintenu ou non ;
- `pushContext('menu')`, `popContext('menu')` : active ou retire un contexte déclaré par une
  carte. Le contexte de plus haute `priority` l'emporte sur une action de même nom.

Sans fichier, les trois contextes d'ADS jouent : `character` (`move`, `look`, `jump`, `run`,
`interact`), `vehicle` (`steer`, `accelerate`, `brake`, `handBrake`, `exit`) et `flight` (`pitch`,
`roll`, `yaw`, `throttle`). Un fichier qui oublie une de leurs actions en reçoit la version
d'origine. `axis('KeyA', 'KeyD')` à deux touches reste disponible.

Les **Commandes** du panneau **Mode de jeu** (pour le projet ou pour la scène ouverte) choisissent
la carte du joueur : active dès le départ, elle passe devant le contexte joué (`character` à pied,
`vehicle`, `flight`), dont les actions qu'elle oublie la complètent. Les autres fichiers de
`Controls` restent chargés : un script active toujours `menu` par son nom.
« Par défaut » garde les cartes du projet telles quelles, complétées par celles d'ADS.

## Les modes de jeu

Le mode de jeu du projet (panneau **Mode de jeu**, partie Projet) donne à toutes les scènes leur
joueur, sa marche, son saut, son nombre de sauts, leurs interfaces et leurs commandes. Une scène
qui en change une (même panneau, partie Cette scène ; `settings.player`, `settings.gui`,
`settings.controls`) garde la sienne ; ↺ la rend au projet. `settings.player.mode` choisit ce qui
est joué :

- `firstPerson`, `thirdPerson`, `topDown` : le personnage du Départ du joueur, qui marche et saute
  par le contexte `character` (clavier, manette, ou `walk` et `jump`) ;
- `vehicle` : l'acteur `avatar`, un corps dynamique, devient la voiture du moteur (`vehicle.car`) ;
  ses roues sont ses enfants nommés dans `vehicle.wheels` ; le contexte `vehicle` (ou `drive`) la
  conduit ;
- `aircraft` : l'acteur `avatar` vole selon le modèle de vol d'ADS (`aircraft`) ; le contexte
  `flight` (ou `fly`) le pilote, gaz à 0,6 au départ comme dans ADS.

Dans les deux derniers modes, la caméra suit le corps sur un bras (`camera` : distance, hauteur,
retard, collision), comme le `ArmCamera` d'ADS.

## Changer de scène

Un jeu se joue sur plusieurs scènes : une ville, la maison où l'on entre, une grotte. La scène
de départ du jeu est celle du panneau **Mode de jeu**.

- **Sans code** : un Déclencheur avec, dans ses Détails, **Changer de scène** (la scène et
  son Départ du joueur d'arrivée) y emmène le joueur dès qu'il y entre.
- **Par script** : `game.loadScene('Maison', { start: 'Porte' })`. La scène se nomme par son
  fichier (`Scenes/Maison.scene.json` : `'Maison'`) ou par son chemin ; `start` est l'étiquette
  d'un Départ du joueur de cette scène, sinon celui que la scène désigne. Un nom inconnu, ou que
  deux scènes portent, est dit dans le Journal de sortie et rien ne change.

Le changement se fait entre deux images : les scripts de la scène quittée s'arrêtent
(`onDestroy`), ceux de l'autre démarrent (`onStart`). `game.state` repart vide ; ce qui doit
durer va dans `game.saved` :

```ts
export default defineScript({
  onTriggerEnter(self, game) {
    game.saved.set('coins', ((game.saved.get('coins') as number | undefined) ?? 0) + 1)
    game.loadScene('Maison', { start: 'Porte' })
  },
})
```

`game.saved` garde des valeurs JSON (nombres, textes, booléens, listes, objets) dans le
navigateur : elles survivent au changement de scène, au rechargement de la page et à une nouvelle
visite. Le jeu exporté retient aussi la scène où l'on est et le départ par lequel on y est entré :
une nouvelle visite reprend là. `game.newGame()` oublie tout et repart de la scène de départ.

Dans l'éditeur, Jouer part toujours de la scène ouverte, telle qu'elle est (modifications non
enregistrées comprises) ; les autres scènes se lisent depuis leur fichier enregistré, et l'éditeur
garde sa scène ouverte. `game.saved` y a sa propre sauvegarde, à part de celle du jeu exporté,
gardée d'une partie à l'autre ; l'action `play.clearSave` l'efface.

Les réglages du moteur d'une scène (Paramètres du projet › Moteur, au-dessus des siens) passent
au monde en changeant de scène, ceux de la physique compris : le pas (`step`) et le seuil de
rebond (`restitutionThreshold`) au pas suivant, un budget différent en rouvrant la physique, les
corps gardés où ils étaient. Une exception : les débris sur la carte graphique (`gpuDebris`), que
le monde lit une seule fois, à sa création. Une scène qui les veut autrement laisse un
avertissement dans le journal du jeu.

## Les interfaces (GUI)

Une interface est un fichier `.ui.json` de `GUI/`, fait dans l'éditeur d'interface
(Content Browser › `+` › Nouvelle interface) ou par les actions `gui.*`. Le format est celui
d'AI Desktop Studio : un même fichier s'ouvre dans les deux éditeurs.

- Une scène affiche dès son lancement les interfaces de `settings.gui` (case « Affichée au
  lancement de la scène » du panneau Détails de l'interface, ou action `gui.showInLevel`).
- Un script en ouvre et en ferme d'autres : `game.ui.open('Pause')`, `game.ui.close('Pause')`,
  `game.ui.close()` pour toutes. La dernière ouverte est au-dessus. Une interface qui contient un
  bouton, une case, une glissière ou un champ libère le curseur du jeu.
- Un élément se nomme par son nom (ou son id) : `game.ui.set('Score', 'Score : 12')` change le
  texte, `set('Vie', 0.5)` la jauge, `set('Musique', true)` la case. `get` relit la valeur, y
  compris ce que le joueur a tapé ou glissé. `setVisible` et `setEnabled` cachent ou désactivent
  un élément pour la partie en cours.
- Une liaison (`gui.bind`, section Liaisons du panneau Détails) affiche une valeur de
  `game.state` sans code : `game.state.score = 12` met le texte lié à jour à chaque image.
- Un clic sur un bouton appelle `onUiAction` de chaque script, et `game.on('UiAction', …)`, avec
  `{ gui, element, name, action, value }`. `action` est le mot de la section Interaction de
  l'élément (`play`, `quit`, `resume` dans les modèles). `UiOpened` et `UiClosed` passent aussi
  par `game.on`.

```ts
export default defineScript({
  onUpdate(self, game) {
    game.state.score = (game.state.score as number) + 1
  },
  onUiAction(self, game, event) {
    if (event.action === 'pause') {
      game.pause()
      game.ui.open('Pause')
    }
    if (event.action === 'resume') {
      game.ui.close('Pause')
      game.resume()
    }
  },
})
```

## Les séquences (Éditeur de séquences)

Une séquence de niveau (`.seq.json`, faite dans l'éditeur de séquences) se pilote depuis un script.
Dans une scène, un acteur Lecteur de séquence la joue : au démarrage, à l'entrée d'un déclencheur,
sur un évènement, ou quand un script la lance ; `game.sequence('Intro')` rend la lecture du
premier lecteur de cette séquence, avec ses réglages (boucle, vitesse…), sinon la séquence seule,
une fois. Pendant un plan
de caméra, le jeu est vu par cette caméra ; entre deux plans, à l'arrêt et à la fin, par la sienne.
À la fin, les acteurs gardent leur dernière pose. Les évènements de la séquence arrivent sur le bus :
`game.on('OuvrirPorte', …)`, et la fin aussi : `game.on('SequenceFinished', ({ sequence }) => …)`.
Ses sous-séquences jouent avec elle, sur sa propre horloge, avec leurs évènements et leurs sons.
Les acteurs qu'elle génère (« Convertir en spawnable ») apparaissent à sa première lecture et
disparaissent à `stop()` ; `game.find` ne les connaît pas.

```ts
import { defineScript } from '@game'

export default defineScript({
  onTriggerEnter(self, game) {
    const cinematique = game.sequence('Intro')
    cinematique?.play()
    cinematique?.onFinished(() => game.ui.message('À vous !'))
  },
})
```

| Membre                                | Rôle                                                              |
| ------------------------------------- | ----------------------------------------------------------------- |
| `play()`, `pause()`, `stop()`         | Lire, figer, revenir au début en rendant la caméra                |
| `seek(secondes)`                      | Aller à un instant et l'afficher                                  |
| `time`, `duration`, `playing`, `loop` | L'horloge, la durée de la plage, l'état, la boucle                |
| `skip()`                              | Passer : la tête court à la fin, ce qui suit la fin se joue       |
| `onFinished(rappel)`                  | Appelé à chaque fin sans boucle ; renvoie de quoi ne plus écouter |

Si le projet éteint le module d'animation (Édition › Modules…), aucune séquence ne joue :
`game.sequence` et `game.playSequence` rendent quand même une poignée, jamais `null`, la même
pour un nom, mais immobile (`playing` à `false`, `time` et `duration` à 0, `loop` gardé tel
qu'écrit, `pause()` et `seek()` ne font rien), sans erreur ni message. Rien ne l'attend pour
toujours : `play()`, `skip()` ou `game.playSequence` la finissent à l'image suivante, ses
`onFinished` appelés puis ce que sa fin demande fait (ouvrir une scène, jouer une séquence), sauf
`stop()` d'ici là ; la séquence de départ du Mode de jeu et un Lecteur de séquence là où il
jouerait finissent de même. `self.anim` d'un modèle est immobile aussi (aucun clip, `speed` gardée),
et un clip joué avec `loop: false` finit à l'image suivante par `AnimationFinished`.

`game.playSequence(nom, options?)` lance une séquence depuis son début, comme le ferait un
Lecteur de séquence réglé de même. `nom` la trouve comme `game.sequence` la trouve : par son nom
de fichier (`'Intro'`) ou son chemin dans le projet — le premier Lecteur de séquence de la scène
qui la joue, sinon la séquence seule —, sinon par le nom d'un Lecteur de séquence de la scène ;
les acteurs que ce Lecteur met à la place des liaisons les jouent. Les `options` sont les
réglages d'un Lecteur, chacune au défaut du lecteur si elle manque : `loop` (boucle), `playRate`
(vitesse, au-dessus de 0 et jusqu'à 16), `pauseAtEnd` (garder la dernière image), `lockControls`
(bloquer les commandes), `hidePlayer` (cacher l'avatar), `hideHud` (cacher le HUD), `carryOver`
(continuer pendant un changement de scène : la scène suivante la reprend où elle en était, ses
propres acteurs et ses plans avec elle, sa liaison Joueur sur le nouveau avatar), `skipKey` (touche
pour passer, un `KeyboardEvent.code` comme `'Space'`) et `atEnd` (à la fin : `'nothing'`,
`'openScene'` avec `endScene: { scene, start? }`, ou `'playSequence'` avec `endSequence`). Elle
rend la poignée de la lecture, déjà en marche. Ce que les options tiennent (commandes, avatar, HUD)
est rendu à la fin, à un `stop()`, à un `skip()`, au changement de scène (sauf avec `carryOver`) et
à la fin du jeu. Un
second appel pour la même séquence arrête la lecture du premier, dont la poignée ne fait plus
rien, et commence la sienne. Elle rend `null` (dit dans le journal) si aucune séquence ne porte
ce nom, ou si une option n'en est pas une.

```ts
const intro = game.playSequence('Intro', { lockControls: true, hideHud: true, skipKey: 'Space' })
intro?.onFinished(() => game.ui.message('À vous !'))
```

## Les matières

Un acteur maillage qui porte un fichier de matière (Détails › Fichier de matière, un `.mtlx`) le
donne à ses scripts par `self.material` : l'instance de matière dynamique
(`CreateDynamicMaterialInstance`, `SetScalarParameterValue`…). Ce qu'un script y change ne vaut que
pour cet acteur : le fichier, et les autres acteurs qui le portent, restent tels quels, jusqu'à
`reset()` ou la fin du jeu. `self.material` vaut `null` pour un acteur qui ne porte pas de fichier.

```ts
import { defineScript } from '@game'

export default defineScript({
  props: { vitesse: 2 },
  onUpdate(self, game) {
    // Le paramètre scalaire Glow du graphe : écrit dans la matière, rien n'est recompilé.
    const t = game.time * self.props.vitesse
    self.material?.setScalar('Glow', 2 + Math.sin(t))
  },
  onTriggerEnter(self) {
    self.material?.setColor('Tint', '#ff4020') // un paramètre vecteur, son alpha gardé
    self.material?.setTexture('Albedo', 'Images/Rouille.png')
  },
  onTriggerLeave(self) {
    self.material?.reset()
  },
})
```

| Membre                         | Rôle                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `file`                         | Le fichier porté, `Materials/Rock.mtlx`                                                                                                                                                                                                    |
| `parameters`                   | Les noms de ses paramètres : les nœuds paramètres du graphe (et des fonctions qu'il appelle), ou les attributs d'une matière sans graphe (`color`, `roughness`…) ; vide tant que le fichier n'est pas lu, un instant après le début du jeu |
| `get(nom)`                     | La valeur que l'acteur dessine : un nombre, `'#rrggbb'`, `[r, g, b, a]`, un chemin d'image, un booléen                                                                                                                                     |
| `setScalar(nom, nombre)`       | Un paramètre scalaire                                                                                                                                                                                                                      |
| `setVector(nom, [r, g, b, a])` | Un paramètre vecteur, en valeurs linéaires                                                                                                                                                                                                 |
| `setColor(nom, '#rrggbb')`     | La couleur d'un paramètre vecteur (son alpha gardé), ou la couleur d'une matière sans graphe                                                                                                                                               |
| `setTexture(nom, chemin)`      | L'image d'un paramètre texture, une image du projet                                                                                                                                                                                        |
| `setSwitch(nom, booléen)`      | Un commutateur statique : la matière est recompilée                                                                                                                                                                                        |
| `reset()`                      | Rend chaque paramètre au fichier                                                                                                                                                                                                           |

Un nombre ou une couleur d'un paramètre du graphe est écrit tout de suite dans la matière de
l'acteur et ne coûte rien : on peut l'animer à chaque image. Une image, un commutateur ou un
attribut d'une matière sans graphe reconstruit la matière de l'acteur (un commutateur la
recompile) : à réserver aux changements ponctuels. Un nom que le fichier n'a pas, ou une valeur du
mauvais type, est signalé dans le Journal et ignoré, comme un nom de paramètre
inconnu. Une modification du fichier dans l'éditeur pendant le jeu le reconstruit, les
changements du script par-dessus.

## Les effets de particules

Un acteur « Effet de particules » joue un système de particules (`Effects/Feu.particles.json`, fait
dans son éditeur) ; un script le pilote. `game.effect(nom)`
rend l'effet d'un acteur de la scène, par son nom ; `game.spawnEffect(système, options)` joue un
système à un endroit, comme `SpawnSystemAtLocation` : son chemin, ou son nom dans `Effects/`
(`'Etincelles'`). Par défaut il démarre tout de suite et disparaît de lui-même une fois fini.

```ts
import { defineScript } from '@game'

export default defineScript({
  onCollision(self, game) {
    const [x, y, z] = self.getPosition()
    game.spawnEffect('Etincelles', { position: [x, y + 0.5, z] })
  },
  onTriggerEnter(self, game) {
    const feu = game.effect('Feu de camp')
    feu?.setParameter('Rate', 300) // le paramètre utilisateur Rate du modèle Feu
    feu?.activate()
  },
  onTriggerLeave(self, game) {
    game.effect('Feu de camp')?.deactivate()
  },
})
```

| Membre                                           | Rôle                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `activate(reset?)`, `deactivate()`               | Produire des particules ; arrêter (celles déjà nées finissent leur vie). `activate(true)` efface tout et reprend chaque boucle |
| `setParameter(nom, valeur)`, `getParameter(nom)` | Un paramètre utilisateur du système : un nombre, `[x, y, z]` ou `'#rrggbb'`                                                    |
| `burst(nombre, émetteur?)`                       | Fait naître des particules tout de suite, dans chaque émetteur ou dans celui nommé                                             |
| `getPosition()`, `setPosition(x, y, z)`          | Sa place ; déplacé, l'effet repart d'un nouveau pool (voir les écarts du moteur)                                               |
| `active`, `finished`, `name`, `system`           | Produit-il, est-il fini, son nom, son système                                                                                  |
| `destroy()`                                      | Le retire du jeu, tout de suite                                                                                                |

Les options de `spawnEffect` : `position`, `rotation` (en degrés, elle oriente les cônes),
`parameters` (`{ Rate: 50 }`), `autoActivate` (vrai par défaut), `autoDestroy` (vrai par défaut).
Une séquence peut aussi activer ou désactiver un effet : sa piste « Actif » (1 active, 0 désactive).

## Les animations

Un acteur modèle joue ce que disent ses Détails › Animation (la catégorie Animation d'un Skeletal
Mesh) : une animation, en boucle ou non, à une vitesse, depuis une position ; ou un graphe
d'animation (`.anim.json`). `self.anim` le pilote, comme le `self.anim` d'AI Desktop Studio. Un clip se nomme comme dans les Détails : un clip
du modèle (`'Walk'`), un mouvement du projet (`'Animations/Run.glb'`), ou un clip de la
bibliothèque de l'éditeur (`'TurnLeft'`), adapté au squelette du modèle.

| Membre                               | Ce qu'il fait                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `play(nom, options?)`                | Joue un clip ; en mode graphe, l'id d'un état le force jusqu'à `stop()`                              |
| `crossfade(nom, secondes, options?)` | Joue un clip, celui d'avant s'effaçant pendant `secondes`                                            |
| `stop(fondu?)`                       | Arrête le clip (vers la pose de repos en `fondu` secondes) ; en mode graphe, rend le corps au graphe |
| `pause()`, `resume()`                | Garde la pose, puis repart                                                                           |
| `seek(secondes)`                     | Va à un instant du clip joué                                                                         |
| `speed`                              | Multiplie toutes les vitesses (lecture et écriture), 1 par défaut                                    |
| `set(paramètre, valeur)`             | Écrit un paramètre du graphe (un des siens) ; il reste écrit                                         |
| `state`, `time`, `playing`           | Le clip joué (ou l'état du graphe), l'instant en secondes, s'il joue                                 |
| `clips`                              | Les clips du modèle lui-même                                                                         |

Les options de `play` : `loop` (vrai par défaut), `rate` (0 à 4), `start` (en secondes), `fade`.

Les évènements (les notifies) d'une animation seule se posent dans ses Détails, ceux d'un
état de graphe dans son éditeur (« mélange et marqueurs »), ceux d'un mouvement du projet dans la
section Évènements du mode Animation d'un modèle, qui les enregistre dans son fichier
(`character.addNotify`) : quand
le clip passe l'instant — joué seul, par un graphe, par un bloc d'une séquence ou par
`self.anim.play` —, le jeu envoie l'évènement sous son nom, et `AnimationEvent` avec
`{ actor, clip | state, event }`. Un clip qui ne boucle pas envoie `AnimationFinished` à sa fin.

```ts
import { defineScript } from '@game'

export default defineScript({
  onStart(self, game) {
    game.on('Pas', () => game.playSound('Audio/Pas.wav'))
    game.after(2, () => self.anim.crossfade('Walk', 0.4))
  },
  onTriggerEnter(self) {
    self.anim.play('Jump', { loop: false, fade: 0.1 })
  },
})
```

## Le ragdoll

Un acteur modèle dont les Détails › Ragdoll « Simuler la physique » est coché reçoit en jeu le
ragdoll que la compilation de son modèle a ajusté : une capsule par os qui compte, reliée à sa
parente par une articulation limitée. Ses muscles le tirent vers son animation, et ses réflexes
(Détails › Ragdoll › Réflexes) le rattrapent : il fait un pas pour garder l'équilibre, tend les
mains en tombant, protège sa tête, se débat au sol puis se relève de lui-même. `self.ragdoll`
le pilote ; il vaut `null` tant que le modèle n'est pas chargé, et pour un acteur sans ragdoll.
Un modèle compilé avant que le moteur ajuste les ragdolls n'en a pas : le recompiler.

| Membre                       | Ce qu'il fait                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `mode`                       | `'animated'` suit l'animation, `'active'` y est tiré par ses muscles et réagit aux coups, `'limp'` tombe |
| `strength`                   | La force de tous les muscles à la fois, de 0 à 4                                                  |
| `hold`                       | En `'active'`, à quel point le corps tient à la place de l'animation, de 0 à 1                    |
| `fall()`                     | Le lâche d'un coup : il tombe                                                                     |
| `recover(secondes?)`         | Le relève : retour à l'animation en `secondes` (0,5 par défaut)                                   |
| `hit(point, impulsion, partie?)` | Pousse la partie la plus proche de `point` (monde, mètres), ou celle de rang `partie`, de `impulsion` (N·s) ; rend le rang de la partie touchée ; un corps `'animated'` passe d'abord `'active'` |
| `shot(point, impulsion, réactions?, partie?)` | Une balle : comme `hit`, et le corps réagit en blessé (bras, genoux, regard, ventre, vrille, secousse : chacune de 0 à 1) |
| `act(nom, options?)`, `acting(nom)` | Demande un acte (32 : `'lean'`, `'crouch'`, `'curl'`, `'shiver'`, `'dodge'`, `'drag'`, `'blast'`, `'health'`…, liste dans `engine.schema` ragdoll) ; options : nombres, mots et points `[x, y, z]` (une option `object` est un acteur, par sa poignée ou son nom) ; `null` le lâche ; `acting` dit s'il tient |
| `perform(id, paramètres?)`   | Joue un comportement du catalogue (97 : un pas de rattrapage, une chute par-dessus un mur, un vacillement…) ; `object` est un acteur, par sa poignée ou son nom (une arme, un point d'ancrage) |
| `is(état)`                   | Vrai dans cet état : `'standing'`, `'stumbling'`, `'fallen'`, `'gripping'`, `'acting'`, `'floating'`, `'hanging'`, `'pulled'`, `'broken'`, `'animated'`… |
| `lookAt(point)`, `aim(point, côté?)` | Tourne la tête, pointe un bras (-1 gauche, 1 droit, 0 les deux) vers `point` ; `null` rend la main à l'animation |
| `grab(point, options?)`, `release(côté?)`, `gripping` | Tend les mains vers `point` et s'y agrippe ; lâche ; vrai tant qu'une main tient. Options : `object` (l'acteur, par sa poignée ou son nom, dont le corps porte le point), `hands` (-1, 0, 1), `strength` (newtons au-delà desquels il lâche), `pull` (0 à 1) |
| `tuning`, `resetTuning()`    | Ses réglages groupe par groupe (`fall`, `step`, `fracture`…), chacun dans son unité ; lus, figés (les changer sur place lève une `TypeError`), écrits comme un correctif : `self.ragdoll.tuning = { fall: { land: 0.6 } }` ; `resetTuning()` oublie ceux des scripts |
| `reflexes`                   | Ses réflexes, chacun de 0 (coupé) à 1, en direct, tels que le moteur les nomme (`RAGDOLL_SCHEMA.reflexes` : `balance`, `getUp`, `teeter`…) |
| `fallen`, `settled`          | À terre (bassin sous la moitié de sa hauteur debout) ; toutes ses parties au repos                |

Le jeu envoie chaque événement que le moteur dit d'un ragdoll (`RAGDOLL_EVENTS`), nommé `Ragdoll`
puis l'événement : `RagdollStumbled` (un pas pour se rattraper), `RagdollFallen`, `RagdollGotUp`,
`RagdollGrabbed` (une main agrippe), `RagdollTorn` (une partie arrachée), `RagdollStruck` (le coup
d'un corps qui bouge)… Il les envoie avec `{ actor }`, le nom de l'acteur ; un événement qui parle
d'une partie (`RagdollTorn`, `RagdollStruck`) y ajoute `part` — sa clé `key` (le nom de son os,
`nom#rang` quand plusieurs os du corps le portent, son rang pour un os sans nom), `bone` (le rang
de son os), `role`, `side` —, et un coup porté par un acteur `by`, le nom de cet acteur
(`RagdollEventData`). `RagdollStruck` n'est écouté dans le moteur que tant qu'un script l'écoute :
sans script, ses coups ne coûtent rien. `self.ragdoll.reflexes.getUp = 0` le laisse à terre.

```ts
import { defineScript } from '@game'

// Sur le modèle : une explosion le projette, il se relève trois secondes plus tard.
export default defineScript({
  onStart(self, game) {
    game.on('Explosion', () => {
      const body = self.ragdoll
      if (!body) return
      const [x, y, z] = self.getPosition()
      body.hit([x, y + 1.2, z], [0, 80, -400])
      game.after(3, () => body.recover(0.8))
    })
    game.on('RagdollFallen', () => game.log('à terre'))
    game.on('RagdollStruck', data => game.log('frappé', data))
  },
})
```

## Le streaming du monde

Une scène dont les modèles ont été compilés avec une partition charge ses cellules autour des
sources de streaming (composant « Source de streaming » d'un acteur) et de la caméra.
`game.streaming` le rend aux scripts. Le code de la partition ne se charge qu'au premier usage :
tant que `await game.streaming.whenReady()` n'a pas répondu (`true`, ou `false` si le moteur ne
peut pas la fournir), `isComplete` dit `false` et `grids` ne rend rien.

| Membre                   | Ce qu'il fait                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `whenReady()`            | Promesse : le streaming peut être interrogé                                                                    |
| `isComplete(acteurs?)`   | Vrai quand tout ce que les sources demandent est dans l'état demandé : chaque cellule atteinte montrée (ou chargée, pour une source qui ne demande que cela), aucune page en attente. Avec `acteurs` (poignées ou noms) : les sources de ces acteurs seulement, vrai si aucun n'en porte. Une source ajoutée ou déplacée attend une image ; vrai si aucun modèle n'est partitionné |
| `onCell(écouteur)`       | Entend chaque cellule chargée, montrée, cachée ou lâchée : d'abord, aussitôt, celles qu'un autre écouteur a déjà entendues chargées, puis chaque changement dès l'image suivante ; rien n'est suivi tant que personne n'écoute, le premier écouteur n'entend donc que les changements ; rend de quoi s'arrêter. L'évènement porte `actor` (le modèle, ou `null`), `state` (`'loaded'`, `'shown'`, `'hidden'`, `'unloaded'`), `kind` (`'cell'` ou `'hlod'`), `cell`, `grid` (rang), `level`, `coordinates` et `bounds` |
| `grids(acteur)`          | Les grilles du modèle d'un acteur (poignée ou nom), les principales d'abord ; aucune pour un modèle compilé sans partition ou pas encore chargé. Chacune : `name`, `rank`, `main`, `level`, `cellSize`, `priority` et `loadingRange` (mètres, lu et écrit en jeu, pris en compte dès l'image suivante ; `null` rend la valeur compilée) |

Les écouteurs sont lâchés à la fin de la scène. Un acteur créé en jeu qui porte un composant
« Source de streaming » (celui d'une séquence, par exemple) reçoit sa source comme au départ, et la
perd avec lui ; `game.spawn` ne crée que des formes, sans composant.

```ts
export default defineScript({
  async onStart(self, game) {
    await game.streaming.whenReady()
    game.streaming.grids('Ville')[0]!.loadingRange = 400
    game.streaming.onCell(({ state, grid, coordinates }) => game.log(state, grid, coordinates))
  },
  onUpdate(self, game) {
    if (game.streaming.isComplete()) game.player.setPosition(0, 2, 0)
  },
})
```

## Les sons

Un acteur « Son ambiant » joue un son du projet (`Audio/Vent.ogg`) là où il se tient ; un script le
pilote comme le composant audio. `game.sound(nom)` rend le son d'un acteur de la scène,
par son nom ; `game.playSound(son, options)` joue un son, comme `PlaySoundAtLocation` (avec
`position`), `SpawnSoundAttached` (avec `attachTo`, un acteur ou son nom) ou `PlaySound2D` (sans
l'un ni l'autre : entendu partout pareil). Le son est son chemin, ou son nom de fichier dans
`Audio/` (`'Boum.wav'`). L'oreille est la caméra du jeu.

```ts
import { defineScript } from '@game'

export default defineScript({
  onCollision(self, game) {
    game.playSound('Choc.wav', { position: self.getPosition(), group: 'sfx', pitch: 0.9 })
  },
  onTriggerEnter(self, game) {
    game.sound('Musique du donjon')?.fadeIn(2)
    game.audio.setVolume('sfx', 0.3, 1) // les effets baissent d'un coup pendant la musique
  },
  onTriggerLeave(self, game) {
    game.sound('Musique du donjon')?.fadeOut(3)
    game.audio.clearVolumes()
  },
})
```

| Membre d'un son                               | Rôle                                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `play(départ?)`, `stop()`                     | Le joue depuis `départ` secondes (son propre départ par défaut), recommencé s'il jouait ; l'arrête |
| `fadeIn(secondes, niveau?, départ?, courbe?)` | Le démarre muet et le monte jusqu'à `niveau` (1)                                                   |
| `fadeOut(secondes, niveau?, courbe?)`         | Le descend jusqu'à `niveau` (0), puis l'arrête                                                     |
| `adjustVolume(secondes, niveau, courbe?)`     | Le mène à `niveau` sans l'arrêter                                                                  |
| `volume`, `pitch`                             | Multiplicateurs de volume (1) et de hauteur (0,125 à 4 ; 2 joue une octave plus haut), en direct   |
| `getPosition()`, `setPosition(x, y, z)`       | D'où il s'entend (`null` en 2D) ; déplace l'acteur du son ambiant, ou le point où il a été joué    |
| `onFinished(écouteur)`                        | Appelé à chaque fin ou arrêt ; le résultat arrête d'écouter                                        |
| `playing`, `name`, `sound`, `group`           | Joue-t-il (ou se charge-t-il), son nom, son fichier, sa classe                                     |

Les courbes des fondus : `linear`, `logarithmic`, `sCurve`, `sin`. Les options de `playSound` :
`position`, `attachTo`, `volume`, `pitch`, `startTime`, `loop` (faux par défaut), `group` (`music`,
`sfx`, `voice` ; sans, Master seul), `fadeIn`, `ui` (un son d'interface, qui garde le temps réel),
et `attenuation` quand il a une place : `{ radius: 4, falloffDistance: 36, curve: 'linear', shape:
'sphere', … }`, chaque champ absent gardant sa valeur par défaut (en mètres et en degrés ; voir
`game.d.ts`).

`game.audio` règle les classes de son (Paramètres du projet › Audio) un temps :
`getVolume(classe)`, `setVolume(classe, volume, secondes = 1)` (`master`, `music`, `sfx`
ou `voice`, de 0 à 1), `clearVolumes(secondes = 1)` et `stopAll()`. Ce qu'un script règle là s'en va
à la fin du jeu. Une classe peut limiter combien de ses sons jouent à la fois (Master : 32) ; au-delà,
le plus lointain cède sa place, sinon le plus ancien.

Si le projet éteint le module Audio (Édition › Modules…), rien ne s'entend : `game.playSound` et le
reste de `game.sound` et `game.audio` s'appellent comme avant, ne font rien et ne jettent rien
(`game.d.ts` le dit).

## Les données

`game.data` lit ce que le jeu range dans ses tables de données (`Data/Objets.table.json`, faites
dans leur éditeur) et dans les fichiers JSON du dossier `Data`. Tout est lu avant que les scripts
démarrent, donc sans attendre. En mode Jeu, c'est ce qui est à l'écran, modifications non
enregistrées comprises ; le jeu exporté les emporte. Un script ne peut rien y changer : les valeurs
sont figées, et une écriture lève une erreur.

```ts
import { defineScript } from '@game'

export default defineScript({
  onStart(self, game) {
    const objets = game.data.table('Objets') // son nom, ou 'Data/Objets.table.json'
    const epee = objets?.row('Sword')
    if (epee) game.ui.message(`${epee.Name} : ${epee.Price} pièces`)
    for (const objet of objets?.rows() ?? []) game.log(objet.Name, objet.Price)

    const reglages = game.data.json('config') // Data/config.json, déjà lu
    game.log(reglages)
  },
})
```

| Membre       | Rôle                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------- |
| `table(nom)` | La table de ce nom (le nom de son fichier, ou son chemin dans le projet), ou `undefined` |
| `json(nom)`  | Un fichier JSON du dossier `Data`, déjà lu, ou `undefined`                               |

Une table répond à :

| Membre     | Rôle                                             |
| ---------- | ------------------------------------------------ |
| `rows()`   | Toutes ses lignes, dans l'ordre de la table      |
| `row(clé)` | La ligne de ce nom, ou `undefined`               |
| `keys()`   | Le nom de chaque ligne, dans l'ordre de la table |

Une ligne est un objet : sa clé sous `Name`, puis un champ par colonne (`epee.Price`, ou
`epee['Prix de vente']` si le nom de la colonne a une espace). Un nombre est un nombre, un booléen
un booléen, une couleur `'#rrggbb'`, un fichier son chemin dans le projet, ou `null` s'il n'y en a
pas. Un fichier illisible est dit dans le Journal de sortie et laissé de côté ; les autres restent.

## Erreurs

Une erreur de syntaxe s'affiche avec sa ligne, à la sauvegarde ou par l'action `script.check`.
En jeu, une fonction qui échoue est journalisée sous la forme `chemin:ligne:colonne (acteur,
fonction) : message`. Au bout de trois échecs, le script s'arrête et le reste du jeu continue.

Un script ne peut importer que `@game`. Les autres imports, `import()` et les ré-exports sont
refusés avec leur position.
