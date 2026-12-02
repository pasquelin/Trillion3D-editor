# Règles des panneaux

Un seul modèle visuel pour tous les panneaux, repris d'AI Desktop Studio. Un panneau ne dessine
qu'avec les composants partagés et les constantes de `src/components/panelStyles.ts` : aucune
bordure, marge, couleur, libellé ou ligne écrits à la main. Ce que ces pièces ne savent pas faire
(une nouvelle apparence, une table d'icônes, une information en plus) se demande à l'auteur avant
d'être écrit.

## Les règles

1. **Ligne de titre.** Le nom, quelques boutons (`ToolButton` en variante `header`), puis ✕.
   Jamais de filet sous le titre. Source : `ExplorerActions.tsx`, `PanelHeader`.
2. **Barre de recherche et de filtres.** Toujours `CollectionBar` : recherche, filtres et tri sur
   une seule ligne, jamais empilés. La bulle de la recherche dit ce qu'elle garde
   (`hints.search`) ; celle par défaut ne vaut que pour une liste sans rien de plus à dire.
   - Panneau de côté : la barre est une ligne à elle, sous le titre (`layout="inline"`).
   - Panneau de la bande du bas : la barre est dans la ligne de titre (`layout="header"`), dans le
     même ordre partout : les outils du panneau (`start`), la recherche, les facettes, puis en fin
     de ligne ses autres outils (`end`), le tri, Icônes / Liste et la taille des vignettes, cachée
     en liste. Navigateur de contenu et Bibliothèque la dessinent ainsi.
   - Largeur de la recherche : dans une ligne de titre, toujours `HEADER_SEARCH`, une largeur
     confortable fixe qui rétrécit jusqu'à son minimum quand la place manque, jamais étirée sur
     toute la ligne. Ensuite seulement, les commandes passent dans « ⋯ », dans l'ordre de leur
     `folds` : le tri et la taille d'abord, Icônes / Liste en dernier ; ce qui n'en a pas reste.
     Dans un panneau de côté, la barre est une ligne à elle et la recherche y prend la place
     restante (`growSearch`).
   - Marges : 8 px à gauche et à droite.
3. **Filet.** Un seul : sous la barre d'un panneau de côté (`PANEL_BAR`, `PANEL_HEAD`). La liste
   défile sous la barre, et sans filet sa première ligne semblerait faire partie des filtres. Un
   panneau sans barre n'a pas de filet. Source : `panelStyles.ts`.
4. **Sections.** Un corps découpé en groupes utilise `PropertySection` ou `PropertySectionHead`
   (chevron, titre en capitales, filet entre deux sections). Un panneau en sections a le bouton
   « Tout replier / Tout déplier » (`TreeFoldButton`) dans son titre, qui ne replie que ce panneau
   (`SectionFoldScope`). Source : `InspectorActions`. Un panneau à arbre ou à catégories a le même
   (`PanelFoldButton`) : sa bulle nomme ce qu'il replie (`PANEL_FOLDS`), et il est grisé, sa bulle
   disant pourquoi, tant qu'aucun arbre n'est dessiné pour l'entendre ou qu'aucun n'a de branche
   (chaque arbre s'inscrit par `useFoldOrder`).
5. **Listes.** `Collection` et `Row` ; une liste à colonnes, un `Tree` sous `TreeColumnHead`
   (`TreeColumns.tsx`). Un panneau d'éléments à ajouter par catégorie (acteurs, nœuds)
   est `CategoryPanel`, et rien d'autre : barre, sections pliables, lignes pastille + nom +
   explication. Il lui donne ses groupes et ne dessine rien lui-même. Le mot qui découpe une liste en
   groupes est `PANEL_GROUP_LABEL`.
6. **Panneau vide.** `EmptyState` : icône, phrase, bouton s'il y a une action. Jamais une phrase
   libre en haut à gauche.
7. **Boutons d'un panneau du bas.** En fin de ligne, juste avant ✕. La barre, s'il y en a une,
   prend la place entre le titre et eux. Le bouton principal d'un formulaire qui défile reste au
   pied du panneau (`PANEL_FOOT`).

8. **Défilement.** Sur Mac la barre se dessine par-dessus le contenu : tout ce qui défile lui garde
   sa place. `PANEL_SCROLL` pour le corps d'un panneau, une marge d'au moins 8 px pour une liste,
   `SCROLL_ROOM` pour un menu, qui ne la réserve que s'il défile. `src/scroll-room.test.ts` le
   vérifie.
9. **Dépendances.** Ce qui dépend d'une chose inactive ne s'active pas : la ligne est grisée
   (`aria-disabled`, jamais `disabled`), ne prend aucun changement, et sa bulle dit quoi activer. Une
   option qui n'a aucun sens pour cet objet reste cachée, comme les champs sous un interrupteur
   éteint de leur propre section. Une dépendance se prouve dans le code qui lit la valeur.
10. **Zoom.** Le pincement du trackpad ne zoome jamais la page (`holdPageZoom`) : il zoome la surface
    qui sait zoomer, à la même vitesse partout (`WHEEL_PER_DOUBLING`). ⌘+ et ⌘- restent au navigateur.
11. **Champ de fichier.** Tout champ qui désigne un fichier du projet — texture, modèle, matière, son,
    scène, avatar, interface, contrôles, graphe, clip, script, ciel, couche HLOD, données — est
    `AssetField` (`src/components/AssetField/`), et rien d'autre : ni `SelectField` de fichiers, ni
    `TextField` de chemin. Une ligne de propriété comme les autres (`PropertyLine` : colonne du nom,
    retrait, gouttière, ↺ en fin de ligne quand l'hôte passe `resettable`), qui montre :
    - l'aperçu du fichier (`useThumbnail`) ou la glyphe de sa sorte (`KIND_ICON`), choisi par les
      sortes acceptées (`look` le force) ; un appui ouvre la liste, un double-clic ouvre le fichier ;
    - son NOM tel que le Navigateur de contenu l'écrit (un modèle compilé est un seul asset,
      « Hero », jamais son `manifest.json`), son chemin, sa sorte et son poids dans la bulle ; vide,
      « Aucun » ou le mot de l'hôte ; un fichier disparu reste nommé, « Nom (introuvable) » ;
    - ← (prend le fichier sélectionné dans le Navigateur de contenu), 🔍 (`files.reveal`), ↗
      (`files.open`, ou l'action de l'hôte) : toujours dessinés, grisés avec leur raison (règle 9).
    La liste qui s'ouvre sous le champ a sa recherche en tête, déjà active ; les fichiers que la scène
    utilise, puis les derniers choisis, puis les autres ; « Aucun » quand le champ peut se vider ;
    les flèches, Entrée et Échap ; elle ne dessine que les lignes visibles (20 000 fichiers s'ouvrent
    aussi vite que 20). À son pied, les fichiers à créer pour le champ (`create`) et « Parcourir… »,
    la fenêtre `AssetPicker` : dossiers en colonne (un modèle compilé reste rangé dans le dossier
    qui le tient), recherche, sortes, vignettes ou liste et leur taille, double-clic pour choisir.
    Un dépôt depuis le Navigateur de contenu remplit le champ ; un clic droit offre les mêmes
    commandes. La liste vient de l'index partagé du projet (`useProjectPaths`), jamais d'un parcours
    par champ. Un hôte qui a une règle à lui la garde (les types d'une matière, la peinture d'une
    image, les sources d'un ciel) et dessine par ce champ.
12. **Modules.** Ce qui ne sert qu'à un module du moteur porte son `module` : un panneau, une
    section de Détails ou de réglages, une ligne de menu, une sorte de document, un élément de Placer
    des acteurs, un mode, un groupe du Mode de jeu, une action, un réglage. Le champ nomme le module comme
    `schema.modules` le donne, et le registre du lieu le lit par `moduleOn` (`src/engine/projectModules.ts`) :
    la surface disparaît quand le projet éteint le module. Une entrée peut nommer **plusieurs**
    modules (`ModuleTag` : un nom, ou une liste, comme `FOLIAGE_MODE`, le feuillage et le paysage
    pour l'herbe) : elle est offerte tant que l'un d'eux est allumé, et le refus nomme le premier. Jamais un second mécanisme (un drapeau
    propre au panneau, un test de nom à la main) ni une liste de surfaces par module : une surface
    qui n'a pas de registre appelle `moduleOn(useProjectModules(), nom)` ou `useModuleOn(nom)`.
    Une action d'un module éteint est refusée par `ActionDef.module`, sans code propre. La
    description complète est dans `architecture.md`, « Les modules ».

## Écarts encore ouverts

| Panneau             | Écart                                                                                               | Règle | Correction proposée                                                             |
| ------------------- | --------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------- |
| Feuillage           | Phrase libre sous la barre, hors section ; boutons empilés à droite                                 | 4     | À aligner sur Détails après lecture d'AI Desktop Studio                         |
| Journal de sortie   | Filtres faits à la main dans le titre                                                               | 2     | `CollectionBar` en `layout="header"`, comme le Navigateur de contenu            |
| Éditeur d'interface | Zoom avant, arrière, ajuster et taille réelle sont des outils de sa barre, pas le `ZoomBar` partagé | —     | Adopter `ZoomBar` dans un coin du canevas, avec ses commandes `gui.*` (à faire) |

## Corrigé le 11 novembre 2026 (éditeur d'image)

- « Tout replier / Tout déplier » des panneaux à arbre (`PanelFoldButton`) : sans arbre dessiné —
  pas de scène pour l'Outliner et Placer des acteurs, une matière qui s'ouvre, une instance ou pas
  de matière pour la Palette —, ou sur un arbre sans branche (scène vide, recherche sans résultat),
  il disait « Tout déplier », allumé, et son clic se perdait ; il est grisé, la raison dans sa
  bulle (`useTreeFolds`, chaque arbre s'y inscrit avec ce qu'il montre). Sa bulle nomme ce qu'il
  replie : dossiers (Navigateur de contenu), catégories (Placer des acteurs, Palette,
  Bibliothèque), groupes et acteurs parents (Outliner), groupes (Calques).
- Recherche : la bulle par défaut de `CollectionBar` disait « Filtrer la collection par nom »
  partout. L'Outliner, le Navigateur de contenu, Détails, les panneaux par catégorie, la
  Bibliothèque et la bibliothèque du cloud disent ce que la leur garde ; le défaut ne parle plus de
  collection.

- Calques : la recherche de l'Organiseur, `CollectionBar` en `layout="inline"` sous le titre, filtre
  les nœuds avant `Tree` (`searchedLayers`) : les calques dont le nom contient les lettres, leurs
  réglages, et les groupes au-dessus, montrés ouverts le temps de la recherche sans toucher la pile.
  Sa bulle dit ce qu'elle filtre (`CollectionBarHints.search`) ; rien trouvé, `EmptyState`.
- Lectures isolées pour l'arabe hors de la barre aussi : la lumière prélevée des Détails
  (`joinReadings`) et les deux tailles d'Étendre (`isolate`).

## Corrigé le 9 novembre 2026 (éditeur d'image)

- Barre d'options : chaque réglage d'un outil vient d'une table (`toolOptions.ts`) et se dessine par
  `ToolOptionRows` ; plus de lignes recopiées outil par outil. Un seul menu « Réglages de l'outil »
  (`image.toolSettings`), dont la bulle dit, outil par outil, ce qu'il règle (la baguette comprise).
  Chaque ligne a son retour à la valeur par défaut, comme une ligne de Détails.
- Lectures de la barre en décimales, par la règle des champs partagés (`readingOf`, `Readout`) :
  « 24 px · 0,8 · 1 », plus de « 80 % ». Chaque lecture est isolée pour l'arabe (`joinReadings`),
  celles du coin aussi.
- « Inverser » du dégradé : un `ToolbarItem` enfoncé, après les cinq sortes, plus une case du menu.
- Un filet (`Separator`) entre les modes d'un outil et son menu, comme la barre de magnétisme.
- Réglages de sélection (contiguë, lissage, échantillonnage, rayon de Modifier la sélection) : section
  « Sélection » de Détails (`SelectionSection`, `PropertySection`) tant qu'un outil de sélection est
  armé. La barre garde le mode, la tolérance de la baguette et la taille de la sélection rapide.
- Pointes d'un polygone ou d'une étoile : même nom dans la barre et dans Détails, reset vers 5 ; un
  nombre hors limites, dans un fichier écrit à la main, devient à la lecture celui que la forme
  dessine (`sideCount` dans `reviveShape`).
- Barre d'options : suit la colonne d'outils quand elle passe sur deux colonnes, par la même mesure
  que la vue 3D (`useColumnWidth`, `besideColumn`), et passe à la ligne si la vue est étroite.
- Calques : « Tout replier / Tout déplier » (`TreeFoldButton`) dans le titre, par
  `image.foldLayer { all: true }`, son mot suivant ce que la liste montre ouvert, recherche comprise
  (`useTreeFolds`, comme l'Outliner) ; grisé quand rien ne se replie, sa bulle disant ce qui se
  replie (règle 9, `refusal`). Les vignettes pixels et masque sont des `ToolButton`.
- Zoom et lecture « 512 × 512 px » : `ZoomBar` (sur `Toolbar`) et `CanvasReadout`, partagés par
  l'éditeur d'image et la visionneuse, sur une même ligne (le coin, le bord et la marge de la
  barre) ; chaque bouton du zoom a une bulle qui l'explique.
- Droite à gauche : début et fin partout (paire de couleurs, coins, `ROW_ACTIONS`). Seules les
  règles du canevas restent à gauche, une marge en code (`marginLeft`) les dégage.

## Corrigé le 7 novembre 2026

- Navigateur de contenu : sa barre est `CollectionBar` en `layout="header"`, comme la
  Bibliothèque ; `FolderNav.tsx` et la barre faite à la main sont retirés.
- Bibliothèque : la recherche n'est plus étirée sur toute la ligne (règle 2).

## Corrigé le 6 novembre 2026

- Palette et Placer des acteurs : un seul composant, `CategoryPanel`. Les nœuds portent la couleur
  de leur famille (`materialFamilies.ts`).
- Menu clic droit de la Palette : `MenuRow` avec l'icône et la couleur de la famille.
- Barres : marge de droite égale à celle de gauche (une case vide prenait un espace).
- Détails : la barre sur toutes les vues (`DetailsSearchFrame`).
- Détails sans sélection : la scène (résumé, ciel, monde, joueur, post-traitement). L'onglet
  Paramètres du monde n'existe plus, ses réglages étaient les mêmes.
- Qualité du rendu : « Tout replier ».
- Problèmes, Statistiques : `EmptyState`.
- Historique : bouton en fin de ligne (`fillActions: false`).

## Bibliothèque de modèles

Panneau de la bande du bas, barre dans la ligne de titre (règle 2). Trois colonnes comme le Navigateur
de contenu : les types et familles (`WindowNav`), les tuiles par section (`PropertySectionHead`,
`NewDocumentTemplateTile`), le modèle choisi. Aucune apparence nouvelle.

## Fichiers communs qui s'écartent désormais d'AI Desktop Studio

Corrections valables aussi là-bas, à y reporter si l'auteur le souhaite :

- `CollectionBar.tsx` : pas de case vide en fin de barre. En `layout="header"` (`CollectionBarHeader.tsx`,
  `barTools.tsx`) : les outils du panneau déclarés une fois (`start`, `end`), bouton tant qu'ils
  tiennent, ligne de « ⋯ » une fois repliés (`useBarFolding`, passé de `features/content` à
  `hooks`) ; la recherche à `HEADER_SEARCH` ; les bulles des commandes propres à la barre
  (`hints`). Dans toutes les dispositions, la taille des vignettes est cachée en liste au lieu
  d'être grisée.
- `FolderCrumbs.tsx` : chaque élément du chemin est un bouton, le dossier affiché compris (il le
  remontre en entier, sans la recherche), souligné au survol.
- `TooltipHost.tsx` : la bulle se ferme au défilement, dès que la souris arrive sur un autre élément
  à bulle, et n'a plus d'opacité forcée pendant sa fermeture.
- `Flyout.tsx` : un menu qui défile garde la place de sa barre (`SCROLL_ROOM`). Un menu posé sous
  ou sur son élément (`under`, `below`, `below-left`, `above`) s'ouvre de l'autre côté quand le sien
  manque de place, et sa hauteur s'arrête à la place qui reste : il défile au lieu de sortir de la
  fenêtre, où ses dernières lignes ne s'atteignaient plus (`flyoutStack.ts`).
- `MenuRow.tsx` : l'état `lit`, pour un menu avec recherche, et `picture`, l'image d'un fichier dans
  la boîte qu'une ligne garde pour une image (`ROW_MEDIA_CONTROL`), à la hauteur de la ligne.
- `Table/` : le tableau d'AI Desktop Studio (`UsageTable`), avec une marge horizontale aux cellules,
  une ligne qu'on choisit (`rowSkin`) et `TableCell`, que les tableaux d'ADS écrivent à la main.
- `Button.tsx` : grisé par `aria-disabled` au lieu de `disabled`, clic bloqué, même aspect : un bouton `disabled` n'ouvre aucune bulle.
- `WindowButton.tsx` : idem, et rend le pointeur que daisyUI retire à `.btn[aria-disabled=true]`, sans quoi la bulle reste fermée.
- `WindowIconButton.tsx` : idem que `WindowButton.tsx`, le clic restant retenu dans sa ligne.
- `WindowNav/WindowNavItem.tsx` : grisé par `aria-disabled` au lieu de `disabled`, avec les trois classes de `windowChoice`.
- `FolderPicker/FolderPickerCreate.tsx` : sans nom, sa bulle dit d'en écrire un.
- `WindowTitleBar.tsx` : `ps-24 pe-6` au lieu de `pl-24 pr-6`, pour que le titre se place bien en arabe
  (accepté par l'auteur le 7 novembre 2026).
- `SliderTrack.tsx` : un geste se ferme où que le clic se relâche, même sur un champ grisé entre-temps.
- `SectionFoldScope.ts`, `useSectionFold.ts`, `sectionFolds.ts` : chaque panneau a son propre ordre de
  repli, au lieu d'un seul pour toute la fenêtre.
- `useTimelineWheel.ts`, `useWaveSurferWheel.ts` : le zoom (Ctrl, ⌘, pincement) suit la course de la
  molette (`WHEEL_PER_DOUBLING`) au lieu d'un pas fixe par événement, qui envoyait un pincement à la
  limite. La molette simple ne change pas.

Propre à l'éditeur :

- Navigateur de contenu : « Ma bibliothèque » est la première ligne de la liste des dossiers, sans la
  section « Origine » d'AI Desktop Studio (demandé par l'auteur le 6 novembre 2026). Juste dessous,
  la ligne « Collections » se plie comme un dossier (son pli est gardé avec celui des dossiers) et
  liste chaque collection, puis la ligne « Favoris », qui liste les dossiers favoris, puis la ligne
  au nom du projet, qui porte ses dossiers en retrait sous elle : plus de section à part, une seule
  liste qui défile (demandé par l'auteur le 7 novembre 2026). Chacune se plie, dépliée à
  l'ouverture d'un projet ; un clic sur la ligne du projet montre sa racine. Une ligne Collections
  ou Favoris sans rien dessous est grisée (`aria-disabled`, sans chevron) et sa bulle dit comment la
  remplir. Le « + » de Collections en crée une : au survol, et toujours visible tant qu'il n'y en a
  aucune. « Nouvelle collection » n'est plus dans le menu Ajouter, qui crée des fichiers (une seule
  entrée par action).
- Navigateur de contenu, vue liste : une liste détaillée comme celle d'un gestionnaire de fichiers
  (demandé par l'auteur le 7 novembre 2026). Colonnes Nom, Type, Taille, Modifié, et Dossier pendant
  une recherche, un filtre ou une collection. Un clic sur un titre trie, un second inverse ; le menu
  Trier de la barre suit, les deux lisant le même tri. Étroite, la liste lâche Modifié, puis Dossier,
  puis Type, puis Taille ; le nom reste.
- `TreeColumns.tsx` : des colonnes à côté des noms d'un `Tree`, plat ou en arbre, sous une tête qui
  les nomme et trie (`TreeColumnHead`, `TreeColumnCell`, `TREE_COLUMNS_BODY`). La tête reste en
  haut, hors du défilement, et garde la même gouttière que les lignes, pour que les colonnes restent
  alignées avec une barre de défilement classique. Le nom prend la place qui reste, retrait compris :
  les autres colonnes gardent leur place à toute profondeur. La tête garde aussi la case de fin de
  ligne (`trailing`, l'œil de l'Organiseur). Largeurs en rem, à la taille de lecture ; une liste
  étroite lâche des colonnes pour garder au nom sa place (`useColumnsThatFit`).
- Organiseur : ses colonnes Sorte et Identifiant (menu Filtres) sont celles de `TreeColumns.tsx`,
  sous une tête Nom, Sorte, Identifiant, affichée tant que l'une est cochée. Un clic sur Nom range
  de A à Z, un deuxième de Z à A, un troisième rend l'ordre de la scène, le seul où l'on glisse un
  acteur entre deux autres ; le menu de tri de la barre suit. Sorte et Identifiant ne trient pas,
  leur bulle dit ce qu'elles montrent. Étroit, l'Organiseur lâche Identifiant, puis Sorte ; à sa
  largeur d'ouverture (460 px), les deux tiennent.
- `treeFolds.ts` : la Palette et Placer des acteurs ajoutés aux panneaux qui plient tout.
- Graphe de matière et page de l'éditeur d'interface : de gauche à droite dans toutes les langues
  (`dir="ltr"`), car leurs positions comptent depuis la gauche. En arabe, ils partaient hors de la vue.
- `ImportProgressRow.tsx` : la bande sert aux fichiers importés depuis le disque. Les téléchargements
  de « Ma bibliothèque » n'y passent pas : la vignette les montre, une erreur passe par une
  notification. `ContentSources.tsx` et sa
  section Favoris à part sont retirés : les favoris sont dans la liste des dossiers.
- `Tree` : `greyed`, des lignes en attente (`aria-disabled`, curseur refusé) dont un bouton reste
  actif, comme le « + » de Collections.
- `PropertySection` : une section à interrupteur, dépliée alors qu'il est éteint, dit pourquoi elle
  est vide dans une ligne d'aide (`FIELD_HELP`) : quoi allumer d'abord s'il attend une autre partie
  (`blocked`), sinon de l'allumer dans le titre.
- `TextField.tsx` (`type`, `autoFocus`) : props facultatives de la génération.
- `SelectField.tsx` : la disposition `stacked` et `FormField.tsx` sont retirés, plus aucun appelant
  (6 novembre 2026). Le 10 novembre 2026, sa liste à images (`SelectFieldMenu`), `leading` et
  `compactActions` sont retirés : les fichiers passent tous par `AssetField` ; `SelectField` reste
  la liste native des choix qui ne sont pas des fichiers.
- `LinkField` d'ADS devient `AssetField` (10 novembre 2026, demandé par l'auteur) : le champ de
  fichier unique de la règle 11. Il
  garde de `LinkField` le dépôt (`AssetFieldSlot`), la vignette agrandie au survol, le menu du clic
  droit, `picturePath` (l'image d'un document de ciel), `unnamedLabel` (« valeurs multiples ») et
  `waiting` (règle 9 : vignette et boutons dans un `GreyedGroup`, dépôt refusé). Il remplace aussi
  `DataAssetField`, le `PictureField` texte du paysage, les listes de fichiers faites à la main
  (`useDocumentChoices`, `fileChoice`, `OpenFileButton`) et les champs texte de chemin (modèle
  compilé, clip d'un échantillon de graphe d'animation). `PictureField`, `MaterialFileField`,
  `ScriptField` et `HlodLayerFileField` restent des enveloppes qui portent une règle à elles et
  dessinent par lui.
- `ToggleField.tsx` : `disabled`, pour griser une case dont dépend autre chose (règle 9).
- `AssetDropTarget.tsx` : `DropAimContext`, la visée d'un dépôt, prise quand il commence. Le panneau
  Détails la donne : le niveau ouvert (`aimAtLevel`), et pour un acteur, aussi qu'il existe encore.
  Un fichier de la bibliothèque, téléchargé, ou un fichier du bureau, importé, se pose en une étape
  d'annulation à lui (`landAimed`, `stores/level.ts`), sinon le journal dit qu'il n'a pas été posé.
  Aucun champ ne fait plus passer de prop pour cela.
- `panelStyles.ts` : `PANEL_FOOT`, `UNCHOSEN` et `STATUS_FLYOUT_LIST`, que les panneaux de l'éditeur
  partagent ; `FLYOUT_FORM`, le formulaire d'un menu de barre (sa marge de fin en `pe-2`), que portent
  les menus de la barre d'options de l'image et ceux de la barre de magnétisme
  (`src/scroll-room.test.ts`) ; `PANE_TOOLBAR_ASIDE` passe à la ligne et s'arrête avant le
  bord ; `ROW_ACTIONS` mord sur la marge de fin (`-me-`), plus de la droite.
- `ZoomBar.tsx` (sortie de `features/image`) : la barre de zoom d'un canevas, sur le `Toolbar`
  partagé, avec les commandes de son hôte (`commands`) ; `CanvasReadout.tsx`, la lecture du coin
  d'en face, à la même hauteur. Image et visionneuse les partagent.
- `TreeFoldButton.tsx` : `refusal`, pour griser le bouton quand l'arbre ne tient rien qui se replie,
  sa bulle disant pourquoi (règle 9).
- `Toolbar/paneColumn.ts` : `useColumnWidth` mesure la colonne d'outils d'un volet, `besideColumn`
  place la barre d'à côté ; la vue 3D et l'image n'ont plus qu'une mesure.
- `NumberField.tsx` : le nom d'un champ ne change plus sa valeur, on glisse sur le champ lui-même
  (demandé par l'auteur le 6 novembre 2026).
- `PropertySection.tsx` : la recherche des Détails lit aussi le titre d'une section, qui reste alors
  affichée avec toutes ses lignes (« Nuages » trouve les nuages, même éteints), et ouvre toute
  section pliée pendant qu'elle cherche (`propertyFilter.tsx`, que l'éditeur seul a).
- `PropertySection.tsx` et `PropertySectionHead.tsx` (`enable`) : l'interrupteur d'une section dont
  les lignes sont une seule chose allumée ou éteinte, comme une partie du ciel. Il est dans la ligne
  de titre, après le titre, que la section soit pliée ou non : on voit ce qui est allumé sans rien
  déplier, et un clic l'allume ou l'éteint sans plier ni déplier la section. C'est le `Toggle`
  partagé, au clavier comme à la souris, nommé par le titre pour un lecteur d'écran. Sa bulle dit ce
  qu'il allume ; grisé (règle 9), elle dit d'abord quoi activer (`tipOf`). Les lignes de la section
  ne s'affichent que tant qu'il est allumé.
- `PropertySection.tsx` et `PropertySectionHead.tsx` (`nested`) : une section dans le corps d’une
  autre n’ajoute aucun retrait ; son titre, sa phrase et ses lignes s’alignent sur celles de la
  section autour, à toute profondeur (demandé par l’auteur le 8 novembre 2026). `aside` : une
  courte valeur au bout du titre, pliée ou non (« 100 m »), pour qu’une liste de sections pliées
  se lise sans en ouvrir aucune.
- `SpanField.tsx` : un intervalle sur une ligne, « de [256] m à [512] m », chaque bout tapé ou
  glissé sur place, ou un mot grisé (« infinie ») pour un bout sans fin, l’unité gardant sa place.
  Une liste de ces lignes se lit comme une seule échelle (les étapes HLOD de la scène et d’un
  acteur, demandé par l’auteur les 8 et 9 novembre 2026).
- `NumberField.tsx` (`follows`) : une valeur que le champ ne tient pas en propre — un défaut, qui
  peut bouger avec un autre champ — s’écrit en gris (`text-muted`, pas l’opacité d’un champ
  désactivé) ; tapée ou glissée, elle devient la sienne et passe en blanc (demandé par l’auteur
  le 9 novembre 2026).
- `PropertyControl.tsx` : sa bulle passe par `tipOf` (`fieldDisabled.ts`), comme celle de toute
  ligne grisée : la raison finit sa phrase avant l'aide.
- `ResetButton.tsx` (`label`, `description`, `tooltip`) : le même ↺ remet aussi toute une section,
  dans sa ligne de titre. Son nom, celui qu'entend un lecteur d'écran, et sa bulle disent alors ce
  qu'il remet (« Tout remettre par défaut : Amortissement ») ; `tooltip` ouvre sa bulle ailleurs
  qu'à sa gauche, dessous dans une ligne de titre. Sans eux, c'est le ↺ d'une ligne. Les familles
  d'un ragdoll dans Détails : réflexes, amortissement, chaque groupe des réglages fins.
- `PropertySection.tsx` (`foldedUnderAnswer`) : repliée par défaut, une section le reste sous une
  recherche qu'un titre au-dessus d'elle a trouvée — toutes ses lignes y répondent alors, comme
  sans recherche — au lieu de s'ouvrir comme toute section sous une recherche. Les groupes des
  réglages fins d'un ragdoll : sous « Réglages fins » ou « Ragdoll », ils se lisent repliés comme
  sans recherche, et aucune ligne n'est montée avant qu'on en ouvre un.
- `LinesOnSight.tsx`, `useSeenParent` (`lines`) : des lignes de propriété montées quand leur place
  approche de l'écran — une vue d'avance dans ce qui les fait défiler, et dès le premier dessin
  quand elles y sont déjà ; jusque-là, autant de lignes vides de la jauge partagée (`FIELD_ROW`)
  gardent leur place, et rien ne bouge. Une lettre tapée dans la recherche de Détails monte ainsi
  les lignes des groupes des réglages fins proches de l'écran, et non plus les quelque 400 qui y
  répondent.
- `SchemaForm.tsx` : le ↺ d'une ligne en « valeurs multiples » agit, même quand l'objet de tête ne
  tient rien sur ce champ : un autre objet édité avec lui y tient une valeur, qu'il remet au défaut,
  comme `commonFields` garde le ↺ d'une telle ligne.
- `EmptyState.tsx` (`progress`) : une attente qui se mesure montre, sous sa phrase, la
  `ProgressBar` partagée et son pourcentage dessous, pour que rien ne bouge de côté quand il
  grandit. Sans mesure, pas de barre. L'onglet d'un modèle qui compile (demandé par l'auteur le
  8 novembre 2026).
- `EmptyState.tsx` (`step`) : une attente faite d'étapes dit, sous sa phrase et en plus petit,
  l'étape en cours, première lettre en capitale ; le lecteur d'écran entend les deux. L'écran de
  démarrage : « Chargement de l’éditeur… », puis « Compilation des programmes d’éclairage »
  (demandé par l'auteur le 2 décembre 2026).
