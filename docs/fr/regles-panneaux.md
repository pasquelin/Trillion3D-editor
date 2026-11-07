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
   une seule ligne, jamais empilés.
   - Panneau de côté : la barre est une ligne à elle, sous le titre (`layout="inline"`).
   - Panneau de la bande du bas : la barre est dans la ligne de titre.
   - Marges : 8 px à gauche et à droite.
3. **Filet.** Un seul : sous la barre d'un panneau de côté (`PANEL_BAR`, `PANEL_HEAD`). La liste
   défile sous la barre, et sans filet sa première ligne semblerait faire partie des filtres. Un
   panneau sans barre n'a pas de filet. Source : `panelStyles.ts`.
4. **Sections.** Un corps découpé en groupes utilise `PropertySection` ou `PropertySectionHead`
   (chevron, titre en capitales, filet entre deux sections). Un panneau en sections a le bouton
   « Tout replier / Tout déplier » (`TreeFoldButton`) dans son titre, qui ne replie que ce panneau
   (`SectionFoldScope`). Source : `InspectorActions`.
5. **Listes.** `Collection` et `Row`. Un panneau d'éléments à ajouter par catégorie (acteurs, nœuds)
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

## Écarts encore ouverts

| Panneau                                  | Écart                                                               | Règle | Correction proposée                                              |
| ---------------------------------------- | ------------------------------------------------------------------- | ----- | ---------------------------------------------------------------- |
| Feuillage                                | Phrase libre sous la barre, hors section ; boutons empilés à droite | 4     | À aligner sur Détails après lecture d'AI Desktop Studio          |
| Journal de sortie, Navigateur de contenu | Filtres faits à la main dans le titre                               | 2     | `CollectionBar` en `layout="header"`, prévu pour ça et inutilisé |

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

- `CollectionBar.tsx` : pas de case vide en fin de barre.
- `TooltipHost.tsx` : la bulle se ferme au défilement, dès que la souris arrive sur un autre élément
  à bulle, et n'a plus d'opacité forcée pendant sa fermeture.
- `Flyout.tsx` : un menu qui défile garde la place de sa barre (`SCROLL_ROOM`).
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
  section « Origine » d'AI Desktop Studio (demandé par l'auteur le 6 novembre 2026).
- `treeFolds.ts` : la Palette et Placer des acteurs ajoutés aux panneaux qui plient tout.
- Graphe de matière et page de l'éditeur d'interface : de gauche à droite dans toutes les langues
  (`dir="ltr"`), car leurs positions comptent depuis la gauche. En arabe, ils partaient hors de la vue.
- `ImportProgressRow.tsx` : les téléchargements de « Ma bibliothèque » passent par la même bande
  (étape `fetching`), qui disparaît à la fin, comme dans AI Desktop Studio. `ContentSources.tsx` : les
  sections coupées plutôt que débordantes dans un dock bas.
- `TextField.tsx` (`type`, `autoFocus`) et `LinkField.tsx` (`hint`) : props facultatives de la
  génération.
- `SelectField.tsx` : la disposition `stacked` et `FormField.tsx` sont retirés, plus aucun appelant
  (6 novembre 2026).
- `SelectField.tsx` et `LinkField.tsx` (`files`) : une liste de fichiers montre l'image de
  chacun, demandé par l'auteur le 6 novembre 2026. Une liste où un choix a une image n'est plus le
  `<select>` natif, qui n'écrit que des mots, mais les lignes de `MenuRow` sous le champ
  (`SelectFieldMenu`). Une liste sans image reste native. Chaque ligne est un `fileChoice`
  (`FilePicture.tsx`), et l'image du choix vient de `useThumbnail` : `LinkOption.url` d'ADS est
  retiré (plus rien ne le remplissait).
- `LinkField.tsx` : `picturePath` (l'image d'un choix qui n'est pas le fichier montré, un document
  de ciel) et `unnamedLabel` (« valeurs multiples » de `PictureField`, devenu une fine enveloppe de
  `LinkField` comme dans ADS).
- `ToggleField.tsx` : `disabled`, pour griser une case dont dépend autre chose (règle 9).
- `LinkField.tsx` : `waiting`, pour griser un emplacement de fichier (règle 9) ; sa vignette et ses
  boutons sont dans un `GreyedGroup`, et il refuse un dépôt.
- `AssetDropTarget.tsx` : `DropAimContext`, la visée d'un dépôt, prise quand il commence. Le panneau
  Détails la donne : le niveau ouvert (`aimAtLevel`), et pour un acteur, aussi qu'il existe encore.
  Un fichier de la bibliothèque, téléchargé, ou un fichier du bureau, importé, se pose en une étape
  d'annulation à lui (`landAimed`, `stores/level.ts`), sinon le journal dit qu'il n'a pas été posé.
  Aucun champ ne fait plus passer de prop pour cela.
- `panelStyles.ts` : `PANEL_FOOT`, `UNCHOSEN` et `STATUS_FLYOUT_LIST`, que les panneaux de l'éditeur
  partagent.
- `NumberField.tsx` : le nom d'un champ ne change plus sa valeur, on glisse sur le champ lui-même
  (demandé par l'auteur le 6 novembre 2026).
