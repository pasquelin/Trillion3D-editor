# Audit des performances

Mesures des 5 et 6 novembre 2026, dans un Chrome sans tête isolé (WebGPU, 1600 × 1000), sur mes
propres projets, par le protocole des DevTools : `Network`, `Tracing`, `Profiler`,
`HeapProfiler`, et le crochet des DevTools de React pour compter les composants rendus.

## Méthode

- **Premier chargement** : build de production (`vite build` hors de `dist`), servi en gzip avec
  les en-têtes COOP/COEP, cache HTTP vidé, visite de retour sur un projet (la scène s'ouvre).
  « Rapide » = sans bridage ; « réseau » = 40 Mbit/s et 30 ms d'aller-retour. Médiane de trois.
  Avant et après sont **le même arbre du 6 novembre**, avec et sans mes changements : les autres
  chantiers avancent en même temps.
- **En usage** : build de production avec le React de profilage, scène construite par actions —
  325 acteurs (20 groupes de 14 formes, 20 lampes), terrain 1025² sur 512 m, dispersion de
  5 170 rochers, 2 000 fichiers dans un dossier. Les mesures commencent une fois fini le travail
  du moteur après l'ouverture (voir « Moteur »). « Rendus » = composants dont la fonction a
  tourné ; « ms React » = durée de rendu que donne React.

## Premier chargement

|                                                     |                           Avant |                                Après |
| --------------------------------------------------- | ------------------------------: | -----------------------------------: |
| JS du démarrage (l'entrée et ses imports statiques) |        2 968 Kio · 871 Kio gzip |             1 968 Kio · 623 Kio gzip |
| Textes au démarrage, lecteur français               | fr complet 880 Kio + en 800 Kio | fr sans les champs du moteur 187 Kio |
| Transfert jusqu'à la 1re image du viewport          |                        7 404 Ko |                             7 137 Ko |
| Rapide : 1er rendu / 1re image                      |               156 ms / 1 973 ms |                    103 ms / 1 586 ms |
| Réseau : 1er rendu / interactif / 1re image         |            580 / 583 / 4 282 ms |                 510 / 512 / 4 048 ms |
| Réseau : fil principal pendant le chargement        |                        ≈ 910 ms |                             ≈ 760 ms |

- **Ce que l'entrée portait** : `dockview-core` 348 Kio, `react-dom` 203, **sucrase 175** (le
  compilateur des scripts), zod 97, `@mdi/js` 62, i18next 48 ; et le chunk français de 880 Kio,
  dont **663 Kio de `engineFields.json`**. L'anglais (800 Kio) suivait au démarrage, attendu avant
  le premier rendu, pour les agents.
- **Déjà à la demande** : Monaco (`CodeDocument` et `editor.api`, 2,6 Mo), le moteur (au montage
  du viewport), les panneaux, les documents. Aucune police au démarrage (`public/fonts` sert aux
  jeux exportés). CSS : 300 Kio, 38 Kio gzip.
- **Ce qui reste lourd** : le moteur fait 82 % des octets avant la 1re image — 2 727 Ko de JS en
  202 requêtes, `blueNoise.bin` 3 073 Ko, `kernels.wasm` 245 Ko ; `schema.json` 163 Ko gzip.
- Le prix : 73 morceaux statiques au lieu de 57 (Rolldown isole les modules partagés avec les
  fenêtres devenues paresseuses) ; sous bridage, `DOMContentLoaded` arrive 50 ms plus tard, mais
  le premier rendu 70 ms plus tôt.

## En usage

| Action (scène moyenne)                            |                              Avant |            Après |
| ------------------------------------------------- | ---------------------------------: | ---------------: |
| Rectangle de sélection, 30 pas                    |         5 020 rendus · 35 ms React |       684 · 4 ms |
| Gizmo, 30 pas : lignes de l'Outliner              |                       2 015 rendus |                0 |
| Gizmo, 30 pas : en tout                           |                     13 190 · 56 ms | 14 512 · 64 ms ¹ |
| Ouvrir les Réglages                               | 48 ms React, tâche longue de 60 ms |     8 ms, aucune |
| Sélection, 10 clics dans l'Outliner               |                      3 928 · 29 ms |  5 459 · 45 ms ¹ |
| Saisie dans « Nom », 20 touches                   |                      8 526 · 41 ms | 12 499 · 53 ms ¹ |
| Outliner, 20 crans de molette                     |                      4 450 · 16 ms |    4 638 · 16 ms |
| Content Browser, 2 000 fichiers, grille, 20 crans |                      9 192 · 22 ms |    8 406 · 22 ms |
| Idem en liste                                     |                      1 753 · 11 ms |    1 753 · 11 ms |
| Ouvrir le dossier de 2 000 fichiers               |    458 · 3 ms, fil principal 95 ms |             idem |

¹ Le panneau Détails a grossi entre les deux mesures (le chantier Détails ajoute des champs) :
≈ +3 300 rendus par glisser. Voir « Laissé aux autres chantiers ».

- **Au repos** : 0,5 à 0,6 ms de CPU moteur par image, fil principal à ≈ 5 %, aucun rendu React.
- **Tâches longues** : aucune dans l'éditeur une fois le moteur posé ; celles qui restent sont
  des messages de worker du moteur (60 à 300 ms).
- **Mémoire** : 20 puis 40 ouvertures et fermetures des Réglages laissent le tas stable
  (± 0,6 Mo après collecte) et les nœuds DOM en plateau après la première ouverture ; 100
  sélections : + 1 à 5 Mo, sans croissance continue.
- **Le coût par action est surtout celui du moteur** : React reste sous 2 ms par pas de gizmo ou
  par touche ; le rendu du moteur qui suit chaque changement pèse 3 à 5 ms par image.
- **Abonnements zustand** : aucun composant abonné à un store entier ; les sélecteurs rendent des
  valeurs stables (des nombres, `useShallow`) ; le journal a son propre store. Trois cascades
  trouvées : le rectangle de sélection tenu dans l'état de `LevelDocument`, l'Outliner abonné aux
  acteurs entiers, les Détails (plus bas).

## Moteur

Une scène avec un terrain 1025² occupe le fil principal **3 à 5 minutes** après son ouverture
(184 à 295 s selon les mesures) : ≈ 500 `Blob` et URL `blob:` par seconde, des tâches longues sur
20 à 100 % de chaque fenêtre de 5 s, un viewport figé au début. Sans le terrain, ce travail
s'arrête en moins de 5 s. Détail et demande au moteur : `docs/fr/ecarts-moteur.md`.

## Ce qui a changé

- **Textes** (`src/i18n/i18n.ts`, `vite.config.ts`) : la page lit les sections d'une langue
  elles-mêmes, un chunk par langue ; `engineFields.json` est à part, demandé par ce qui dessine un
  champ du moteur (`fieldWords.ts`) et préchargé quand l'éditeur est inactif ; l'anglais n'arrive
  qu'à la première question d'un agent (`englishReady` : WebMCP, `project.templates`,
  `editor.getBindings`). Les `index.ts` générés restent pour le typage et les gardes ; une
  section ajoutée (`foliage`, `sequenceEditor`) arrive sans liste à tenir.
- **Code à la demande** : le compilateur des scripts (sucrase, `compileErrors.ts` séparé de
  `compile.ts`), la construction du jeu exporté, les fenêtres Réglages, Licences, Nouveau
  document et Compilation (comme `main.tsx` d'ADS).
- **Cascades** : le rectangle de sélection se redessine seul (`useViewport.ts`,
  `LevelDocument.tsx`) ; l'Outliner garde sa liste tant que seules les poses changent
  (`Outliner.tsx`) ; la fenêtre Réglages ne replie l'index de ses 1 800 champs qu'à la première
  lettre cherchée (`SettingsWindow.tsx`).

## Laissé aux autres chantiers

- **Détails (fait)** : les sections sous Transformation reçoivent l'acteur choisi qui garde son
  identité tant que seuls sa pose et son nom changent (`src/model/sameButPose.ts`, partagé avec
  l'Outliner) et sont passées dans `memo` ; `patchedActor` (`src/model/edits.ts`) garde les objets
  qu'une modification laisse tels quels. Mesuré (comptage des composants rendus sous `Details`,
  build de dev) : 575 → 102 composants par pas de gizmo, 523 → 93 par touche dans « Nom ».
- **Paysage (fait en partie)** : seuls `heightmapTransfer.ts`, `heightmapFiles.ts` et
  `terrainResize.ts` ne tenaient à l'entrée que par les actions ; ils se chargent au premier
  import, export, agrandissement ou rééchantillonnage (les choix dans `heightmapOptions.ts`).
  Entrée : 1 278 389 → 1 270 194 octets (−8 Kio, −2,7 Kio gzip). `openExr.ts` et `png.ts`
  restent : le jeu lit les terrains (`runtime/session.ts` → `runtime/terrainFiles.ts`) ;
  `terrainProject.ts` a huit importeurs statiques, et `terrainOps.ts` (avec `sculptTools.ts`,
  `reliefNoise.ts`) tient aussi par le pinceau de la vue (`engine/terrainBrush.ts`).
- **Schéma du moteur (fait)** : `schema.json` passe de 738 à 215 Kio (163 → 32 Kio gzip) ; les
  phrases anglaises des champs vont dans `schema-descriptions.json`, nommé par `schema.json`
  avec son empreinte, chargé par le premier formulaire qui dessine un champ (`fieldHint`) ou par
  `engine.schema` pour un agent.
