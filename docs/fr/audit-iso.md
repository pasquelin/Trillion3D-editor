# Audit ISO — Trillion3D Editor face à AI Desktop Studio

Audit du 5 novembre 2026, en lecture seule. Chaque écart tient sur une ligne : **quoi** — `ed:` fichier:ligne de l'éditeur / `ads:` fichier:ligne d'ADS — **l'écart** — **le correctif** — _gravité_.

- `ed:` = `/Users/pasquelin/Applications/Trillion3D-Editor/src/`
- `ads:` = `/Users/pasquelin/Applications/AI Desktop Studio/src/renderer/src/`
- Gravité : **visible** (se voit sans chercher), **subtil** (se voit côte à côte, au pixel), **comportement** (ce que fait l'interface, pas son dessin).

Méthode : diff fichier par fichier des composants et des CSS, lecture des deux côtés pour chaque panneau et chaque fenêtre, application à l'éditeur des garde-fous de design d'ADS (`ads:components/*.test.ts`), et mesures dans l'éditeur lancé (http://localhost:5199, projet « Test First Person (play) », largeurs 2056, 1280, 1100 et 820 px). ADS n'a pas été lancé : son rendu est déduit du code.

## Synthèse

**264 écarts** : 139 visibles, 69 subtils, 56 de comportement.

| Zone                                              | Écarts | Visibles | Subtils | Comportement |
| ------------------------------------------------- | -----: | -------: | ------: | -----------: |
| 1. Fondations (versions, thème, densité)          |      7 |        3 |       0 |            4 |
| 2. Composants partagés                            |      4 |        0 |       3 |            1 |
| 3. Coquille (rails, en-tête, menus, barre d'état) |     23 |       10 |       9 |            4 |
| 4. Centre (onglets, centre vide)                  |     14 |        4 |       2 |            8 |
| 5. Outliner                                       |     17 |       10 |       2 |            5 |
| 6. Content Browser                                |     35 |       23 |       7 |            5 |
| 7. Output Log                                     |     11 |        6 |       2 |            3 |
| 8. Place Actors                                   |     11 |        6 |       4 |            1 |
| 9. Landscape                                      |      6 |        3 |       3 |            0 |
| 10. World Settings                                |     10 |        5 |       2 |            3 |
| 11. Fenêtres et dialogues                         |     23 |       11 |       6 |            6 |
| 12. Réglages                                      |     33 |       20 |       7 |            6 |
| 13. Compilation                                   |     16 |       12 |       3 |            1 |
| 14. Projets et nouveau document                   |     19 |       11 |       5 |            3 |
| 15. Document GUI                                  |      8 |        4 |       2 |            2 |
| 16. Éditeur de code                               |      7 |        4 |       1 |            2 |
| 17. Image, Jeu (+ cadre du niveau, en cours)      |      8 |        6 |       1 |            1 |
| 18. Transverse (garde-fous, textes, icônes)       |     12 |        1 |      10 |            1 |

**Les 15 écarts les plus visibles**

1. Boutons des rails à 28 px au lieu de 36 (`ShellPanelButton` non porté) — §3.
2. Pas de thème clair, de densité compacte, d'accent ni d'échelle de texte : `useAppearance` absent — §1.
3. Versions de daisyUI, dockview, Tailwind et tailwind-merge plus récentes qu'ADS — §1.
4. Content Browser entièrement refait : barre, grille 4 px non virtualisée, tuiles à légende dessous, fichiers colorés, liste en tableau qui fait une barre horizontale — §6.
5. Onglets de documents : onglet Dockview par défaut (pas d'icône, « • » dans le titre, pas de menu, fermeture sans question) et plantage à l'ouverture d'un fichier sans onglet niveau — §4.
6. Outliner : œil peint en bouton actif sur chaque ligne, ligne en 13 px, pas de barre de collection ni de racine, menu contextuel de trois lignes sans icône — §5.
7. Output Log : pastilles faites main, lignes en mono 11 px, heure à gauche, pas de glyphe de niveau ni d'état vide — §7.
8. Infobulles invisibles dans toutes les fenêtres et dialogues (`TooltipHost` z-50 sous `ModalWindow` z-60 et `.modal` z-999) — §11.
9. Réglages : clés i18n brutes à l'écran, pas de brouillon Appliquer/Annuler/OK, sélecteur Projet/Niveau fait main, libellés anglais — §12.
10. Dialogues : `modal-box` bordé, titre `text-base`, boutons des docks, bouton danger fait main, Entrée confirme l'action destructrice — §11.
11. Barre d'état : hauteur fixe, boutons qui passent sur deux lignes, icônes 14, aucune infobulle — §3.
12. Place Actors : pastilles de 40 px et texte 13 px au lieu de `Row`, description cachée, icônes différentes d'ADS (formes, lumières, caméra) — §8.
13. Fenêtres Compilation, Projets et Nouvelle interface en `Dialog` de 448/896 px au lieu de `WindowShell` à la taille ADS, avec cartes et barres de progression faites main — §13, §14.
14. World Settings : sections imbriquées sur trois niveaux, libellés moteur anglais préfixés « ● » — §10.
15. Visionneuse d'image et éditeur de code : damier et zoom différents, barres de défilement natives ; barre d'état de code en plus, thème Monaco et taille de police différents — §16, §17.

**Lots de correction** (détail au §20) : 0 Fondations et ports à l'identique (d'abord) · 1 Coquille · 2 Fenêtres et Réglages · 3 Compilation, Projets, Nouveau document (après 2) · 4 Content Browser · 5 Outliner et Place Actors · 6 Output Log et notifications · 7 Centre et documents · 8 Landscape et World Settings (après l'agent Détails) · 9 Finition des textes (en dernier).

## 0. Ce qui est déjà ISO — ne pas y toucher

- **Au début de l'audit (15 h 15), les 70 composants de `ed:components/` qui existent aussi dans ADS étaient identiques à l'octet** : Button, Checkbox, ColorField, ContextMenu, EmptyState, ErrorBoundary, Failure, FieldActions, Flyout, FormField, InlineRename, Input, MenuButton, MenuRow, NumberField, panelStyles, PropertyLabel/Line/Row/Section/SectionHead, Radio, Readout, ResetButton, ResizeHandle, Row, RowChevron, rowDrag, SearchField, Select, SelectField, Separator, Slider*, Spinner, styles, Tag, TextArea, TextField, Toast/_, Toggle, ToggleField, Toolbar/_, ToolButton, TooltipHost, Tree, TreeView, TreeViewRow, UiIcon, VectorField, WindowButton, WindowIconButton, WindowNav/*, WindowSearch, WindowShell, windowStyles, WindowTitleBar. **À 15 h 50, onze d'entre eux ne le sont plus** : les agents Détails et viewport les modifient en ce moment (voir §2, « Composants partagés qui divergent »). Les autres fichiers communs restent identiques.
- `ed:components/Setting/*` et `settingStyles.ts` = `ads:features/settings/components/Setting/*` (identiques) ; `ed:components/VisibilityToggle.tsx` = `ads:features/scene/components/VisibilityToggle.tsx` (identique).
- **Les jetons CSS sont identiques** : `index-foundation.css` (448 lignes), `index-components.css` (380), `index.css` : 0 ligne de différence. `dockview-theme.css` est identique à `ads:features/shell/components/dockview-theme.css`.
- `index-extras.css` est identique à celui d'ADS. Les règles propres à l'éditeur sont dans `ed:styles/editor.css`, chargé après : l'habillage du panneau de stats du moteur (`.viewport-stats-theme`, à garder tant que les compteurs ADS ne sont pas portés, §17), le fond de `#root`, les colonnes vides des menus et le pointillé de la sélection par rectangle.
- `helpers/` : identiques sauf `platform.ts` (20 lignes, le web) et `ids.ts` (2). `hooks/` : identiques sauf `useChordCapture` (8), `useShortcutLabel` (11), plus `useEngineSchema` et `useEscapeClose` propres à l'éditeur.
- `GuiSelectionFrame.tsx`, `guiTools.ts`, `NewDocumentTemplateTile.tsx` et le JSX de `GuiStage` sont ceux d'ADS.
- **La disposition du projet est celle d'ADS** (depuis la migration de la disposition, après l'audit) : plus de `Content/`, les dossiers à la racine aux noms de `DEFAULT_ROLE_PATHS` (`Scenes`, `Scripts`, `Images`, `Models`, `Audio`, `GUI`, `Controls`, `Animations`), chacun trouvé par le marqueur `.ai-desktop-studio-role` d'ADS (même nom, même contenu) avec repli sur le nom par défaut, le cache `.index/folder-roles.json` et le journal `.index/pending-files.ndjson` aux chemins d'ADS, les chemins à point cachés comme `isStudioPrivate`. Les scènes sont des `.scene.json`. Écart voulu par l'auteur : quatre rôles propres à l'éditeur (`sequences`, `effects`, `terrain`, `data`, dossiers `Sequences`, `Effects`, `Terrain`, `Data`), tous les dossiers posés dès la création du projet, les séquences hors du `Video` d'ADS ; et une couleur par sorte de fichier, huit jetons `--color-domain-*` ajoutés dans `editor.css` là où ADS encre six sortes du même jaune 3D (le huitième, `sequences`, depuis que les vidéos ont la sorte et l'encre de la vidéo d'ADS) (le cyan, le bleu et le gris-bleu sont à moins de 45° de la teinte de l'accent, ce que `tokensHue.test.ts` d'ADS refuse).

**Conclusion** : les écarts ne viennent pas des briques, mais de ce que les panneaux en font — balisage écrit à la main au lieu du composant ADS, composants ADS jamais portés, et réglages d'apparence absents.

## 1. Fondations : versions, thème, densité

- **[visible] Versions des bibliothèques de rendu** — `ed:package.json` (plages `^`) / `ads:package.json` + lockfile — installé : daisyUI **5.7.50** contre 5.7.28, dockview-react **8.8.3** contre 8.2.0, tailwindcss et @tailwindcss/vite **4.3.4** contre 4.3.3, tailwind-merge **3.7.0** contre 3.6.0 (c'est lui qui fusionne les classes de `cn()`), react-tooltip 6.0.9 contre 6.0.8, react/react-dom 19.3.1 contre 19.2.8. daisyUI 5.7.50 a déplacé les règles `.input:disabled` dans une autre couche CSS ; ADS documente que ses jauges sont calculées pour 5.7.28 (`ads:components/daisy-gauge.test.ts`) — **épingler les versions exactes d'ADS** (`"daisyui": "5.7.28"`, `"dockview-react": "8.2.0"`, `"tailwindcss": "4.3.3"`, `"@tailwindcss/vite": "4.3.3"`, `"tailwind-merge": "3.6.0"`, `"react-tooltip": "6.0.8"`) puis `pnpm install`. _visible (risque sur tout l'écran)_
- **[visible] Loupe des champs de recherche invisible** — `ed:components/SearchField.tsx:27-38` (identique à ADS) — mesuré : l'`<input class="input">` est `position: relative` avec un fond opaque et se peint par-dessus le SVG `absolute` (`elementFromPoint` au centre de la loupe = l'input). Même code dans ADS : à vérifier dans ADS ; si la loupe s'y voit, la cause est la version de daisyUI (point précédent), sinon c'est un défaut commun à corriger dans les deux (`z-10` sur l'icône). _visible_
- **[visible] Pas de thème clair, ni « Système »** — `ed:main.tsx`, `ed:App.tsx` : rien ne pose `data-theme` sur `<html>` (mesuré : `dataset.theme = null`) / `ads:hooks/useAppearance.ts:43-109`, appelé par `ads:hooks/useAppliedSettings.ts` — l'éditeur reste sur le thème daisy par défaut (sombre) ; le thème `aidesktopstudio-light` (`index-components.css:13`) est présent mais jamais atteint — **porter `useAppearance` + le réglage `appearance.theme` (dark/light/system)**. _visible_
- **[comportement] Pas de densité compacte** — même endroit — `data-density` jamais posé : les jauges `[data-density='compact']` (`index-components.css:350-368` : contrôles 24 px, rail 42, gouttière 4, en-tête 28) sont mortes — porter `appearance.density`. _comportement_
- **[comportement] Ni couleur d'accent, ni échelle de texte, ni réduction des animations** — `useAppearance` pose `--color-accent`, `--color-accent-ink/-content/-hover`, `--sc-font-scale`, `data-reduce-motion` ; l'éditeur rien — porter les cinq réglages `appearance.*` d'ADS (`ads:../shared/domain/settings.ts:101-110`) dans une section Apparence des Réglages (§12). _comportement_
- **[comportement] Thème du châssis forcé** — `ed:features/shell/Shell.tsx:90` `theme="dark"` / `ads:features/shell/components/Shell/Shell.tsx:159-179` (pas de `theme`) — mesuré : `data-pnl-theme="dark"`, `color-scheme: dark` sur `.pnl-root` même si un thème clair arrivait — retirer la prop. _comportement_
- **[comportement] Pas de taille minimale de fenêtre** — ADS impose 1280 × 720 à la fenêtre principale (`ads/src/main/window/windows.ts:30,156-157`) ; le web n'a pas de plancher. Mesuré à 820 px : la barre de menus chevauche Jouer (§3), la barre d'état passe sur deux lignes ; à 1100 et 820 px la zone droite rétrécie **est enregistrée** (`t3d-editor:layout` → `sizes.right`) et ne revient pas quand la fenêtre s'élargit — décider : `min-width: 1280px; min-height: 720px` sur `#root` (comme ADS, au prix d'un défilement de page sous 1280) ou garantir chaque barre sous 1280 ; dans les deux cas, ne pas persister une taille imposée par une fenêtre étroite. _comportement_

## 2. Composants partagés

- Identiques à l'octet (§0). Les écarts sont des **composants ADS non portés** que les panneaux ont refaits à la main, et des **composants propres à l'éditeur**.
- **Composants ADS absents de l'éditeur et refaits à la main ailleurs** (détail dans chaque section) : `Collection/`, `CollectionBar/`, `Thumbnail`, `MediaTile`, `FolderCrumbs`, `ViewSwitch/` (Content Browser) ; `StatusFlyout`, `StatusProgressFace` (barre d'état) ; `ProgressBar`, `ProgressRow`, `WindowTag`, `WindowNote`, `WindowFailure`, `WindowChip`, `TitleBarSelect`, `FolderPicker/` (fenêtres) ; `AssetDropTarget`, `AssetDropField`, `AssetDropList` (dépôts) ; `ToggleMenu/` (menus à bascule) ; `QuietNote`, `GhostText`, `NameField`.
- **[comportement] Composants portés mais jamais utilisés** — `ed:components/Toast/Toast.tsx`, `ToastStack.tsx` : aucun appelant / ADS : `ActivityToasts`, `AssistantToast` — l'éditeur ne montre jamais de toast (une erreur ne va qu'au journal) — porter `ads:features/shell/components/Activity/ActivityToasts.tsx` et le monter dans le Shell (§3). _comportement_
- **[subtil] Composants partagés qui divergent d'ADS depuis 15 h 50 (agents en cours)** — `ed:components/{ColorField,SliderField}.tsx` (prop `hint` ajoutée), `TextField.tsx`, `ToggleField.tsx`, `SelectField.tsx:88-89`, `VectorField.tsx:164-168` (l'aide passe du contrôle à la ligne), `NumberField.tsx:208` (`title={label}` retiré du « scrub »), `PropertyLabel.tsx` (`title` seulement si le nom est coupé), `PropertyControl.tsx` (+ `HINT_LEFT` et phrase d'aide, import `@shared/domain/propertySpec`), `DescriptorSection.tsx` (**sans la prop `gesture: GestureProps` obligatoire dans ADS** : un glissé n'est plus borné à un pas d'annulation), `ToggleMenu/ToggleMenu.tsx` (prop `disabled` ajoutée) / `ads:components/*` — chaque modification rompt « porter, ne pas redessiner » : soit la remonter dans ADS (même règle des deux côtés), soit l'annuler ; au minimum rétablir `gesture` dans `DescriptorSection`. _subtil_ Depuis, le 6 novembre : `CollectionBar`, `TooltipHost`, `Flyout`, `MenuRow`, `treeFolds`, `TextField` et `LinkField` (liste et raisons dans `regles-panneaux.md`) ; `SelectField` perd sa disposition `stacked` et `FormField` est retiré, faute d'appelant (les formulaires de génération et de clés, seuls à s'en servir dans ADS, sont passés au motif `PropertySection`).
- **[subtil] Composant propre à l'éditeur** — `ed:components/ModalWindow.tsx` (pas d'équivalent ADS : ADS ouvre une BrowserWindow) — à réécrire autour de `WindowShell` (§11).
- **[subtil] Code mort** — `ed:features/shell/MenuDropdown.tsx` : plus aucun appelant depuis le portage de la barre du viewport — supprimer. _subtil_

## 3. Coquille : châssis, rails, en-tête, barre de menus, barre d'état

Référence : `ads:features/shell/components/Shell/{Shell,ShellPanelButton,ShellPanelBody,ShellPanelActions}.tsx`, `TitleBar/`, `Footer.tsx`, `Activity/ActivityStatus.tsx`.

### Châssis et rails (`ed:features/shell/Shell.tsx`)

- **[visible] Boutons des rails trop petits** — `ed:features/shell/Shell.tsx:40-57` (`ShellButton`) / `ads:features/shell/components/Shell/ShellPanelButton.tsx:41` — il manque `className={acts === true ? undefined : 'size-(--sc-rail-button) rounded-(--radius-sc-md)'}` : mesuré **28 × 28 px** (la jauge `bar` de `ToolButton` = `--sc-control`) au lieu de **36 × 36** (`--sc-rail-button`), avec un glyphe de 22 px qui remplit presque la case — porter `ShellPanelButton.tsx` tel quel. _visible_
- **[subtil] Libellé du bouton Fermer d'un panneau** — `ed:Shell.tsx:44` `label={label}` (le châssis donne `panels.closePanel` « Fermer le panneau ») / `ads:ShellPanelButton.tsx:32` `t('actions.removeTool')` « Retirer le module » — garder le mot de l'éditeur si l'auteur le veut, mais le passer par le même chemin que ADS. _subtil_
- **[comportement] Le rail garde l'accent quand on revient au document** — `ed:Shell.tsx:121-125` (`Panels.Center` sans gestionnaire) / `ads:Shell.tsx:57,237` `<div className="size-full" onPointerDownCapture={dropFocus}>` — mesuré : après un clic dans l'Outliner puis un clic dans le centre, les icônes Outliner et Paramètres du monde restent en bleu plein — ajouter `dropFocus` (`panelsStore.getState().focus(null)`). _comportement_
- **[subtil] Corps de panneau sans repli de chargement ni frontière par outil** — `ed:Shell.tsx:115-117` (`<ErrorBoundary><Body/></ErrorBoundary>`) / `ads:ShellPanelBody.tsx:19-31` (`ErrorBoundary key={tool}` + `Suspense fallback={<EmptyState icon message={t('collection.loading')}/>}`) — porter `ShellPanelBody`. _subtil_
- **[subtil] Actions d'en-tête sans frontière** — `ed:Shell.tsx:104-112` (ternaire en ligne) / `ads:ShellPanelActions.tsx:15-28` (`ErrorBoundary fallback={() => null}` + `Suspense fallback={null}`, mémoïsé) — porter `ShellPanelActions` avec une table `ACTIONS: Partial<Record<PanelId, …>>`. _subtil_
- **[visible] Pas de bouton « + » en tête du rail gauche** — `ed:Shell.tsx:84-95` (pas de `railHeader`) / `ads:Shell.tsx:176` `railHeader={<RailNewButton />}` — à trancher : soit un `RailNewButton` qui ouvre « Nouveau… » (niveau, script, interface), soit l'écart est assumé et noté. _visible_
- **[comportement] Aucun toast** — `ed:Shell.tsx` / `ads:Shell.tsx:242-243` (`<ActivityToasts/>`, `<AssistantToast/>`) — un échec d'action n'apparaît que dans l'Output Log — porter `ActivityToasts` branché sur le journal (`writeLog('error'…)`). _comportement_
- **[subtil] `className="min-h-0 flex-1"` absent sur `<Panels>`** — `ed:Shell.tsx:84` / `ads:Shell.tsx:178` — sans effet aujourd'hui (le châssis est la racine), à reprendre pour l'ISO. _subtil_

### En-tête (`ed:features/shell/Header.tsx`) — **en cours (autre agent)**, seulement le cadre

- **[visible] Cadre de la ligne** — `ed:features/shell/Header.tsx:20` (version de 15 h 45, Jouer retiré de la ligne) `flex h-10 shrink-0 items-center justify-between gap-2 px-(--sc-rail-inset) pt-(--sc-gutter)` / `ads:features/shell/components/TitleBar/TitleBar.tsx:111-118` `text-body flex h-(--sc-title-bar) shrink-0 items-center gap-2 pr-6` — à reprendre par l'agent en cours. _visible_
- **[visible] La barre de menus ne cède pas de place** — mesuré à 820 px (version précédente) : `nav` de 529 px, qui ne rétrécit pas, repousse le reste de la ligne ; `ed:features/shell/MenuBar.tsx:35` `flex items-center gap-0.5` sans `min-w-0 overflow-hidden` — ADS : `nav … min-w-0 overflow-hidden` (`TitleBar.tsx:126`), actions `ml-auto shrink-0` (`:173`). _visible_
- **[visible] Projet — niveau en texte nu** — `ed:features/shell/Header.tsx:22-33` (`span text-muted text-tiny min-w-0 truncate` + pastille « ● » `text-warning`) / ADS : `ProjectSelect` sur `TitleBarSelect` (`TITLE_BAR_TRIGGER`), qui ouvre la liste des projets — porter `TitleBarSelect` + un `ProjectSelect` (lot Projets, §14). _visible_

### Barre de menus (`ed:features/shell/MenuBar.tsx`) — sans équivalent DOM dans ADS (menu natif macOS)

- **[subtil] Titres de menus écrits à la main** — `ed:MenuBar.tsx:45-49` `text-body h-7 … px-2.5`, encre `text-text/90`, ouvert `bg-elevated`, survol `hover:bg-elevated/60` / la seule commande de barre de titre d'ADS : `TITLE_BAR_GHOST` (`ed:components/styles.ts:121`, `text-muted … hover:bg-elevated/60 hover:text-text`) à la jauge `h-(--sc-control)` — `cn(TITLE_BAR_GHOST, 'h-(--sc-control) px-2.5', open && 'bg-elevated text-text')`. _subtil_
- **[subtil] Séparateurs et titres de groupe faits main** — `ed:MenuBar.tsx:82` `<div role="separator" className="bg-border mx-1 my-1 h-px"/>`, `:84` titre `text-muted text-mini … uppercase` — ADS n'en dessine aucun dans ses menus DOM ; garder, mais en constantes partagées (`PANEL_GROUP_LABEL`). _subtil_
- **[comportement] Ouverture au clic, pas de navigation clavier** — `ed:MenuBar.tsx:50-51` / ADS : menus natifs (clavier complet) et, pour les menus DOM, `useHoverFlyout` (survol + `Alt+↓`, `ed:components/MenuButton.tsx`) — ajouter `role="menubar"`, ←/→ entre titres, ↓ pour ouvrir, Échap pour revenir au titre. _comportement_
- **[subtil] Infobulle d'une ligne = son libellé** — `ed:MenuBar.tsx:108` `HINT_RIGHT(unavailable ?? label)` / ADS : `ContextMenuAction.tooltip` **obligatoire** et différent du libellé (`ads:helpers/contextMenu.ts:15-21`, `commandRow` → `helpKey`) — donner une aide à chaque entrée de `menus.ts` (clés `menus.help.*`). _subtil_

### Barre d'état (`ed:features/shell/StatusBar.tsx`) / `ads:features/shell/components/Footer.tsx`

- **[visible] Hauteur fixe et marges** — `ed:StatusBar.tsx:49` `text-muted text-tiny flex h-8 shrink-0 items-center gap-2 px-(--sc-rail-inset) pb-(--sc-gutter)` / `ads:Footer.tsx:19-22` `text-muted text-tiny flex shrink-0 items-center gap-3 px-(--sc-rail-inset) py-(--sc-gutter)`, gauche `<span className="truncate">`, droite `<span className="ml-auto flex shrink-0 items-center gap-3">` — porter `Footer.tsx` et y passer `left`/`right`. _visible_
- **[visible] Les boutons Content Browser / Output Log passent sur deux lignes** — mesuré à 820 px (« Content / Browser ») — `ed:StatusBar.tsx:37-40` `flex h-6 … rounded-(--radius-sc-sm) px-2` sans `whitespace-nowrap shrink-0` / ADS : `STATUS_BUTTON` (`ed:components/styles.ts:68`, `-my-(--sc-gutter) flex h-(--sc-control) min-w-(--sc-control) items-center justify-center gap-1.5`) — `cn(STATUS_BUTTON, 'shrink-0 px-2 whitespace-nowrap', shown && 'text-text')`. _visible_
- **[visible] Icônes de 14 px** — `ed:StatusBar.tsx:43,75,108` `size={14}` / ADS 12 (`ads:features/shell/components/Activity/ActivityStatus.tsx:27`) — passer à 12. _visible_
- **[comportement] Boutons sans infobulle ni état annoncé** — `ed:StatusBar.tsx:35-45` (aucun `HINT_*`, pas d'`aria-pressed`) / ADS : chaque bouton de la ligne a `TIP_TOP(label, false, hint)` (`ads:components/StatusFlyout.tsx:33`) — ajouter `TIP_TOP` + `aria-pressed`. _comportement_
- **[visible] Fond « tiroir ouvert »** — `ed:StatusBar.tsx:39` `bg-elevated text-text` sur le tiroir affiché / ADS : la ligne d'état ne remplit jamais un bouton, l'actif passe en `text-text` — retirer le fond. _visible_
- **[résolu] Champ Cmd** — retiré de la barre d'état le 6 novembre 2026, à la demande de l'auteur : ADS n'a pas ce champ.
- **[subtil] Indicateur IA** — `ed:StatusBar.tsx:59-77` pastille `size-2 rounded-full` + robot 14 + texte / ADS : `StatusFlyout` (`STATUS_BUTTON`, glyphe 12, panneau au-dessus) — en faire un `StatusFlyout` qui ouvre l'état du pont (au lieu d'ouvrir le dialogue MCP). _subtil_
- **[subtil] Gauche de la ligne** — ADS met à gauche le fil « projet — document » (`ads:features/shell/components/Breadcrumb.tsx`) ; l'éditeur met à gauche les tiroirs de référence et à droite « Navigateur · Scenes/Main.scene.json · 17 acteurs… » sans `truncate` sur le bloc — garder la disposition de référence (voulue), mais le chemin dans le `<span className="truncate">` du `Footer`. _subtil_

## 4. Centre : onglets de documents, centre vide

Référence : `ads:features/shell/components/Document/{DocumentArea,DocumentOverflow}.tsx`, `Document/Tab/{DocumentTab,closeTab,documentTabMenu}.ts(x)`, `Documents/{DocumentsIdle,DocumentsMessage,DocumentsGuard}.tsx`, `documents.tsx`, `dockviewApi.ts`.

- **[visible] Onglet par défaut de Dockview** — `ed:features/shell/DocumentArea.tsx:34` (`DockviewCenter`, onglet natif : titre + croix SVG dans `.dv-default-tab-action`) / `ads:…/Document/Tab/DocumentTab.tsx:105-135` (icône d'espace `UiIcon 14 text-muted` + `HINT_BOTTOM`, titre `min-w-0 truncate`, `font-semibold` si modifié + `*` `text-accent-ink shrink-0`, croix `ToolButton mdiClose variant="header" iconSize={12} className="mr-1 size-4 shrink-0 self-center"` « Fermer l’onglet ») — porter `DocumentTab.tsx`, passer `DockviewReact` avec `defaultTabComponent`. _visible_
- **[visible] Marque « modifié » collée au titre** — `ed:features/gui/GuiDocument.tsx:94` (`${basename} •`), `ed:features/code/useCodeEditor.ts:26,95`, `ed:features/shell/documents.ts:85-88` ; l'onglet du niveau n'est jamais marqué (`DocumentArea.tsx:31`) / `ads:…/dockviewApi.ts:240` `setDocumentTitle(id, title, modified)` + `ads:hooks/useDocumentModified.ts` — titre propre + drapeau. _visible_
- **[comportement] Plantage à l'ouverture d'un fichier sans onglet niveau** — `ed:features/shell/documents.ts:59` `position: { referencePanel: 'level', direction: 'within' }` : sans niveau ouvert ou après fermeture de son onglet, Dockview lève `referencePanel 'level' does not exist` et le fichier ne s'ouvre pas / `ads:dockviewApi.ts:163-168` (pas de position : groupe actif) — retirer `position`. _comportement_
- **[comportement] Fermeture sans question** — croix native : ferme sans demander, y compris l'onglet niveau / `ads:…/Tab/closeTab.ts` → `closeDocument` (demande si non enregistré) — porter `closeTab.ts`. _comportement_
- **[comportement] Pas de menu contextuel d'onglet** — / `ads:…/Tab/documentTabMenu.ts:38-85` (Renommer `mdiRenameOutline`, Fermer l’onglet, Fermer les autres, Supprimer le document…, chacun avec icône et aide) — porter. _comportement_
- **[comportement] Pas de double-clic pour renommer** — / `ads:DocumentTab.tsx:92-102,115-120` (`InlineRename gauge="inline"`) — porter. _comportement_
- **[visible] Débordement des onglets** — liste de Dockview (bleu marine par défaut, hors jetons) / `ads:DocumentArea.tsx:133-137` `disableTabsOverflowList` + `rightHeaderActionsComponent={DocumentOverflow}` (MenuButton chevron `variant="header" className="w-auto gap-1.5 px-1.5"`, compte `text-mini`, une `MenuRow` par onglet caché, `hooks/useClippedTabs.ts`) — porter `DocumentOverflow.tsx`. _visible_
- **[visible] Centre vide** — `ed:DocumentArea.tsx:37-59` (deux `EmptyState` : `mdiFolderOpenOutline` « Aucun niveau ouvert » / `mdiFolderPlusOutline` « Bienvenue… », `detail` rendu en `<pre>`, boutons, enveloppe `flex h-full items-center justify-center` en double) / `ads:…/Documents/DocumentsIdle.tsx:23-34` (`DocumentsMessage` `mdiFileOutline` + `documents.none` ; sans projet, `NoProject.tsx` : Ouvrir puis Créer, sans `detail`) — porter `DocumentsIdle` + `DocumentsMessage` + `NoProject`. _visible_
- **[subtil] Infobulles du centre vide** — `ed:DocumentArea.tsx:47` répète le `detail`, `:55` « Récents » n'explique rien / ADS `project.openHint`, `project.createHint` — reprendre. _subtil_
- **[comportement] Groupe scindé vide** — `NoDocument` ignore `group` : un groupe vide affiche tout l'accueil / `ads:DocumentsIdle.tsx:23` message simple quand `group !== undefined`. _comportement_
- **[comportement] Enveloppe par onglet** — un seul `ErrorBoundary` pour tout le centre (`ed:Shell.tsx:122`), pas d'activation au press / `ads:…/documents.tsx:54-72` (`size-full`, `onPointerDownCapture` qui active le panneau, `ErrorBoundary` + `DocumentsGuard` par onglet) — porter. _comportement_
- **[comportement] Disposition non mémorisée** — onglets et scissions perdus au rechargement / `ads:DocumentArea.tsx:65-87,128` (`fromJSON` + `remember` par projet) — porter. _comportement_
- **[comportement] Pas de dépôt de repli au centre** — / `ads:DocumentArea.tsx:116-126` (un asset déposé à côté des onglets s'ouvre). _comportement_
- **[subtil] Divers** — `'Level'` en dur (`ed:DocumentArea.tsx:28`) ; titre = nom de fichier avec extension (`ed:documents.ts:41`) au lieu du titre du document ; double habillage `.pnl-dockview` + `.dv-dockview` (rayons `--pnl-radius` et `--radius-sc-md`) qui dépend de l'ordre d'import (`ed:Shell.tsx:5-7`). _subtil_

## 5. Outliner

Référence : `ads:features/scene/components/Scene/{SceneTree,SceneNodeRow,sceneNodeMenu,SceneActions}.tsx`, `ads:features/scene/components/VisibilityToggle.tsx`.

- **[visible] Œil peint en bouton actif** — `ed:features/outliner/Outliner.tsx:76-88` (`ToolButton icon={mdiEye|mdiEyeOff} active={visible}` → mesuré : `bg-elevated text-text`, `aria-pressed=true` sur chaque œil visible ; `TIP_LEFT` ; pas de `stopPropagation` : cliquer l'œil sélectionne la ligne) / `ads:…/scene/components/VisibilityToggle.tsx:19-37` (`mdiEye`/`mdiEyeOffOutline`, `told`, `TIP_RIGHT`, gardes d'événements) — utiliser `ed:components/VisibilityToggle.tsx` (déjà là, identique), libellé `scene.visible` « Afficher ou masquer ». _visible_
- **[visible] Anatomie de la ligne** — `ed:Outliner.tsx:67-75` (`span flex min-w-0 flex-1 items-center gap-1.5` + `UiIcon 14` sans `shrink-0` + `span truncate` en `text-body` 13 px ; masqué = `text-muted` seul) / `ads:…/SceneNodeRow.tsx:73-92` (`ROW_WRAPPER` + `<Row icon title suffix hint muted>` : `px-1 gap-2 min-h-(--sc-control)`, titre `truncate text-xs leading-tight`, masqué barré et ré-éclairci si choisi) — porter `SceneNodeRow` en `OutlinerRow.tsx`. _visible_
- **[visible] Cadre et marges** — `ed:Outliner.tsx:42` `flex h-full min-h-0 flex-col gap-2 p-2` autour d'un `TreeView` qui a déjà `p-2` (16 px de retrait) / `ads:SceneTree.tsx:145,159` `flex h-full min-h-0 flex-col` puis `min-h-0 flex-1` — structure ADS. _visible_
- **[visible] Barre de recherche** — `ed:Outliner.tsx:43` `SearchField` nu, sans bordure ni aide ni tri / `ads:SceneTree.tsx:146-158` `CollectionBar layout="inline" growSearch display={false}` (`border-border flex items-center gap-2 border-b px-2 py-1.5`, champ `min-w-16 flex-1` + `TIP_BOTTOM(collection.search, …, collection.searchHint)`, `SelectField layout="bar"` « Ordre de la scène / Nom A→Z / Z→A ») — `CollectionBar` porté (Lot 0). _visible_
- **[comportement] Filtre** — `ed:Outliner.tsx:29-35` (un enfant trouvé remonte à la racine, `toLowerCase`, pas de tri) / `ads:SceneTree.tsx:291-321` (`filteredSceneItems` : garde les ancêtres, `toLocaleLowerCase(language)`, tri) — porter. _comportement_
- **[visible] Pas de ligne racine** — `ed:Outliner.tsx:45-63` / `ads:SceneTree.tsx:75,167,268` (ligne « Scène » `mdiCubeOutline`, non sélectionnable, sans œil, cible de dépôt pour sortir d'un groupe ; tout est indenté d'un cran) — ligne racine « Scène » (`outliner.root`), le mot d'ADS. _visible_
- **[visible] Icônes teintées et trop génériques** — `ed:features/outliner/actorIcons.ts:13-32` (`mdiCubeOutline` pour tout mesh, `mdiLightbulbOnOutline` pour toute lumière, `mdiCameraOutline`, teintes `text-domain-*`/`text-warning`/accent dans `ACTOR_TINTS`) / `ads:engines/scene/nodeFactory.ts:434-452`, `meshPrimitives.ts:51-108`, `lightTypes.ts:30-56` (`mdiCube`, `mdiSphere`, `mdiCylinder`, `mdiPill`, `mdiSquareOutline`, `mdiCircleDouble` ; `mdiWeatherSunny`, `mdiLightbulbOn`, `mdiSpotlightBeam`, `mdiCircleHalfFull`, `mdiLightbulbGroupOutline` ; caméra `mdiVideoOutline`, groupe `mdiFolderOutline`, joueur `mdiAccountOutline`, aucune teinte) — `iconOf(actor)` ISO, retirer `ACTOR_TINTS`. _visible_
- **[visible] Menu contextuel pauvre** — mesuré : trois lignes sans icône « Cadrer la sélection / Dupliquer / Supprimer », ouvert seulement sur le nom (`ed:Outliner.tsx:64-70,91-109`, `tip=HINT_RIGHT(label)`) / `ads:…/sceneNodeMenu.ts:69-110` (Renommer `mdiRenameOutline`, Dupliquer `mdiContentCopy`, Grouper `mdiFolderPlusOutline`, Cadrer `mdiCropFree`, Masquer/Afficher, Supprimer `mdiTrashCanOutline`, aides `commands.scene*.help`, ouvert par `Tree.onContextMenu` sur toute la ligne) — porter en `outlinerMenu.ts` + actions `level.group`. _visible_
- **[comportement] Pas de renommage** — rien (le commentaire `ed:Outliner.tsx:20` l'annonce) / `ads:SceneNodeRow.tsx:57-68`, `SceneTree.tsx:51-56` (double-clic → `InlineRename`) — `InlineRename` + `level.updateActor {name}`. _comportement_
- **[visible] Suffixe script absent** — / `ads:SceneNodeRow.tsx:80-81,103-107` (`ROW_SUFFIX` = nom du script, `text-muted ms-1 shrink-0 font-mono`) — ajouter. _visible_
- **[comportement] Pas de ligne d'insertion ni de réordonnancement** — `ed:Outliner.tsx:60-63` (`draggable`, `onDrop`, `onDropRoot` seulement) / `ads:SceneTree.tsx:171-197` (`onInsert`/`insertable` : trait `border-accent border-b-2`) — `onInsert` + action `level.reorder`. _comportement_
- **[comportement] Repli** — `ed:Outliner.tsx:37,51-58` (un seul nœud ; une branche repliée ne s'ouvre pas au dépôt) / `ads:SceneTree.tsx:57-71,107-119,141` (`foldTreeBranch`, ouverture à la première vue et sur la cible de dépôt) — porter `helpers/treeExpansion.ts`. _comportement_
- **[visible] Pas de « Tout replier » dans l'en-tête** — `ed:features/shell/Shell.tsx:104-112` / `ads:…/Scene/SceneActions.tsx:4-11` (`TreeFoldButton` + `stores/treeFolds`) — `OutlinerActions.tsx`, masqué quand une interface est devant. _visible_
- **[comportement] Entrée cadre l'acteur** — `ed:Outliner.tsx:59` `onActivate` → `viewport.frame` / ADS : Entrée sélectionne — à trancher (l'éditeur de référence cadre au double-clic). _comportement_
- **[visible] État vide** — `ed:Outliner.tsx:39` `mdiFolderOutline` + « Aucun niveau ouvert » / `ads:…/Scene/Scene.tsx:17` icône du panneau `mdiFileTreeOutline` + « Ouvrez une scène pour voir son contenu. » — « Ouvrez un niveau pour voir son contenu. ». _visible_
- **[subtil] Duplication décalée** — `ed:features/level/actions.ts` (`level.duplicate` décale de 0,5 m) alors que `commands.sceneDuplicate.help` dit « au même endroit » / ADS duplique sur place — aligner. _subtil_
- **[subtil] Clés** — `panels.outliner`, `outliner.search`, `common.search` / `panels.scene`, `scene.search`, `collection.search` — aligner sur `collection.*`. _subtil_
- `ed:features/gui/GuiOutliner.tsx` = `ads:…/gui/components/Gui/GuiOutliner.tsx` (seul `act()` change) : ISO.

## 6. Content Browser

Référence : `ads:features/explorer/components/{Explorer/*,Entry/*,FolderNav.tsx,ImportProgress/*}`, `ads:components/{Collection/*,CollectionBar/*,FolderCrumbs,MediaTile,ViewSwitch}`. **Aucun composant de collection d'ADS n'est utilisé : tout est refait.**

- **[visible] Barre d'outils en une ligne / dans la barre de titre** — `ed:features/content/ContentBar.tsx:8-10` (`PANEL_BAR shrink-0 px-2 py-1.5`), `ContentBrowserActions.tsx:14-28`, `useWideLayout.ts:5` (au-delà de 720 px tout monte dans la barre de titre, recherche comprise) / `ads:…/Explorer/ExplorerBody.tsx:106-123` + `CollectionBar.tsx:183-213` (disposition `stacked`, `PANEL_HEAD` = `border-border flex flex-col gap-2 border-b p-2` ; ligne 1 `FolderNav` + recherche `w-full` ; ligne 2 grille/liste, tri, zoom −/+ ; `ExplorerActions.tsx:23-31` refuse la recherche dans la barre de titre) — `CollectionBar` comme `ExplorerBody` ; supprimer `ContentBar.tsx`, `useWideLayout.ts`. _visible_
- **[visible] Navigation** — `ed:ContentTools.tsx:75-82` (↑ seul, sans `description`) / `ads:features/explorer/components/FolderNav.tsx:26-53` (Précédent, Suivant, Parent ; `ToolButton variant="header"` dans `flex shrink-0 items-center gap-2`, chacun avec aide) — porter `FolderNav` + `folderWalk.ts`. _visible_
- **[visible] Pas de tri** — `ed:useContentListing.ts:60` (`byKindThenName` fixe) / `ads:CollectionBar.tsx:84-103`, `helpers/folderSort.ts:9` (« Trier » Nom A→Z / Z→A). _visible_
- **[visible] Pas de zoom des vignettes** — `ed:FileArea.tsx:158` (`minmax(5.5rem,1fr)`) / `ads:CollectionBar.tsx:128-149`, `collectionState.ts:36-39,55` (−/+ par 24, de 64 à 208, 112 par défaut). _visible_
- **[visible] Bascule de vue** — `ed:ContentTools.tsx:96-113` « Vignettes/Liste » dans la barre de titre, active en bleu plein (mesuré) / `ads:CollectionBar.tsx:104-127` « Icônes/Liste » (`collection.gridView/listView`) en ligne 2 ; vue par défaut liste (`ads:stores/explorerView.ts:43`) contre grille (`ed:contentStore.ts:32-39`). _visible_
- **[visible] Barre de titre** — `ed:ContentTools.tsx:51-74,114-122` (Ajouter, Corbeille) / `ads:…/ExplorerActions.tsx:90-126` (Par dossier / Par domaine, Éléments cachés, `TreeFoldButton`) — au moins `TreeFoldButton` ; Ajouter et Corbeille = écarts web assumés à noter. _visible_
- **[visible] Volet de dossiers permanent** — `ed:ContentBrowser.tsx:42-47` (`FolderTree` `border-border w-[clamp(8rem,30%,14rem)] shrink-0 border-e`) / ADS : un seul volet (liste = `Tree` de tout le projet ; grille = `Collection` du dossier) — **décision de l'auteur** (Sources de l'éditeur de référence ou ADS). _visible_
- **[comportement] Pas de suivi d'import** — / `ads:…/ImportProgress/ImportProgress.tsx:20-33` (`ProgressRow` sous la barre, Annuler, Masquer) — porter. _comportement_
- **[visible] Fil d'Ariane** — `ed:Breadcrumb.tsx:22-62` (en tête, racine = nom du projet, `max-w-32 rounded-(--radius-sc-sm)`, `HINT_BOTTOM(chemin)`) / `ads:components/FolderCrumbs.tsx:29-56` en **pied** (`border-border border-t`, nav `flex min-w-0 items-center gap-2 px-2 py-1.5`, racine « Projet », bouton `text-muted hover:text-text text-mini shrink-0 cursor-pointer truncate`, `HINT_TOP` « Remonte à ce dossier ») — porter `FolderCrumbs`, supprimer `Breadcrumb.tsx`. _visible_
- **[visible] Grille non virtualisée et serrée** — `ed:FileArea.tsx:154-161` (`grid … gap-1` = 4 px) / `ads:Collection.tsx:132-137,184`, `CollectionVirtualRow.tsx:47-49`, `CollectionVirtualCell.tsx:63` (tanstack, `columnsIn(largeur,112)`, `GAP` 8 entre colonnes et rangées, cellule `p-1`, zone `h-full overflow-auto p-2`) — porter `Collection/*`. _visible_
- **[visible] Tuile** — `ed:FileTile.tsx:44-64` (`rowSkin(…,{surface:'tile'})` → survol `bg-elevated`, `flex flex-col items-center gap-1 p-1.5`, visage `max-w-16`, nom **sous** le visage `text-tiny … text-center`) / `ads:…/Entry/EntryCard.tsx:142-170`, `MediaTile.tsx:78-128` (`surface:'row'`, aucun survol ; carré plein `aspect-square`, visage `absolute inset-0 bottom-4`, légende **dans** le carré `text-tiny absolute inset-x-0 bottom-0 truncate px-1.5 pb-1`) — porter `MediaTile`, `LoadableImage`, `EntryCard` ; supprimer `FileTile.tsx`. _visible_
- **[visible] Fichiers colorés par type** — `ed:EntryFace.tsx:22-33,57-58` (silhouette pleine à la couleur du domaine `KIND_INK`) / `ads:…/Entry/EntryFace.tsx:26-35` (fichier `mdiFile` `text-muted/80`, document = glyphe de son espace `text-muted/80` ; seule la silhouette d'un dossier de section est colorée) — porter `EntryFace`. _visible_
- **[visible] Aperçu d'image** — `ed:EntryFace.tsx:35-52` (`<img size-full object-contain>` dans 64 px, textures seulement) / `ads:MediaTile.tsx:85-111` (découpe `document-cutout aspect-square h-full object-cover`, une relance, tout fichier) — porter. _visible_
- **[visible] Marques d'état absentes** — / `ads:EntryCard.tsx:139,157-168`, `EntryRow.tsx:111-115,123` (fichier ouvert : `mdiCircleMedium` 16 `text-accent-ink absolute top-0 left-0` ; coupé : `opacity-50` / `quiet`) — porter. _visible_
- **[subtil] Infobulle de tuile** — `ed:FileTile.tsx:43`, `entryFacts.ts:25-32` (`HINT_TOP` « nom · type · taille ») / `ads:MediaTile.tsx:119-120` (`title` natif sur la légende). _subtil_
- **[subtil] Renommage** — `ed:FileTile.tsx:54-59`, `FileListRow.tsx:49-55` (`gauge="inline"`, « Nouveau nom ») / `ads:EntryCard.tsx:150-156`, `EntryRow.tsx:77-81` (jauge `control`, « Nom du document », toute la ligne devient le champ). _subtil_
- **[visible] Liste en tableau à colonnes** — `ed:FileArea.tsx:162-173`, `FileListRow.tsx:29-72`, `kindStyle.ts:70` (`grid grid-cols-[minmax(0,1fr)_6rem_4.5rem_8rem] gap-2`, en-tête `ROW_QUIET text-mini … uppercase` Nom/Type/Taille/Modifié) / `ads:ExplorerBody.tsx:196-256`, `EntryRow.tsx:100-125` (`Tree` virtualisé de `Row`, extension en `suffix`, `hint`, ni colonnes ni en-tête) — porter `EntryRow` ; supprimer `FileListRow.tsx`, `LIST_COLUMNS`, `content.column.*`. _visible_
- **[visible] Barre de défilement horizontale** — les colonnes fixes font au moins 320 px dans un `overflow-auto` (`ed:FileArea.tsx:113`) : sous 320 px de zone, barre horizontale — disparaît avec le port ci-dessus. _visible_
- **[visible] Glyphes des dossiers et fichiers** — `ed:kindStyle.ts:18-42,57-67`, `FolderTree.tsx:99-103` (Levels `mdiEarth` `text-domain-skyboxes`, Models `mdiCubeOutline`, dossier toujours fermé, un glyphe par type) / `ads:hooks/useExplorerEntryPresentation.ts:38-52`, `helpers/workspaces.ts:42-50,88-116` (`roleIcon` : scènes `mdiCubeScan` `text-domain-3d`, modèles `mdiVectorTriangle`, gui `mdiViewDashboardOutline`, code `mdiCodeBraces`, image `mdiImageOutline` ; `mdiFolderOpenOutline` ouvert ; fichier `mdiFileOutline`) — porter. _visible_
- **[subtil] Aide des dossiers de section** — `ed:FolderTree.tsx:99-103` sans `hint` / `ads:useExplorerEntryPresentation.ts:53-58`. _subtil_
- **[subtil] Recherche** — `ed:FileListRow.tsx:60-64`, `useContentListing.ts:53-59`, `ContentTools.tsx:133-140` (à plat, sous-chaîne, aide « Cherche des fichiers… », `scId content-search`) / `ads:hooks/useExplorerListing.ts:34-45`, `CollectionBar.tsx:45-62` (arbre, `searchWords/matchesWords`, « Filtrer la collection par nom », `explorer.search`). _subtil_
- **[comportement] Arbre des dossiers** — `ed:FolderTree.tsx:73-97` (`Tree` sans `droppable`, `dragMultiple`, `onDropRoot`, `foreign` sans `tone`) / `ads:ExplorerBody.tsx:205-224`. _comportement_
- **[visible] Sans projet** — `ed:ContentBrowser.tsx:29-38` (`mdiFolderMultipleOutline`, une action) / `ads:features/shell/components/NoProject.tsx:23-46` (`mdiFolderOpenOutline`, « Aucun projet ouvert. Créez-en un ou ouvrez-en un pour voir ses documents. », Ouvrir + Créer en secondaire) — `NoProject`. _visible_
- **[visible] Dossier vide, recherche vide** — `ed:FileArea.tsx:134-153` (« Ce dossier est vide. Déposez-y… » + Importer ; « Rien ici ne correspond… ») / `ads:…/Explorer/ExplorerEmptyState.tsx:22-41` (« Ce dossier ne contient rien. » ; « Aucun fichier de ce projet ne porte ce nom. » ; « Chargement… ») — porter. _visible_
- **[comportement] Pas d'état de chargement ni d'échec** — `ed:useContentListing.ts:40-62` (« dossier vide » clignote ; l'erreur ne va qu'au journal) / ADS « Ce dossier de projet n'a pas pu être lu. ». _comportement_
- **[comportement] Lignes de menu cachées au lieu de grisées** — `ed:ContentMenuRows.tsx:59-128` / `ads:helpers/contextMenu.ts:13` « Greyed rather than dropped », `entryMenu.ts:161-219`. _comportement_
- **[visible] Contenu des menus** — `ed:ContentMenuRows.tsx:59-128` (Ouvrir | Renommer, Dupliquer | Copier le chemin | Supprimer | Nouveau…, Importer) / `ads:…/entryMenu.ts:97-136,222-239` (Ouvrir, Afficher dans le dossier, Informations | Couper, Copier, Coller | Nouveau dossier, Dupliquer, Renommer, Mettre à la corbeille | Annuler, Rétablir ; fond vide : Importer, Lier | Coller | Nouveau dossier | Annuler, Rétablir). _visible_
- **[visible] Icônes des menus** — `ed:ContentMenuRows.tsx:5,10,11`, `ContentTools.tsx:9` (`mdiFormTextbox`, `mdiDeleteOutline` « Supprimer », `mdiImport`) / `ads:entryMenu.ts:6,13,14` (`mdiRenameOutline`, `mdiTrashCanOutline` « Mettre à la corbeille », `mdiFileImportOutline`). _visible_
- **[subtil] Séparateurs de menu** — `ed:ContentMenuRows.tsx:146-151` (`div role="group" border-border mt-1 border-t pt-1`) / `<Separator orientation="horizontal" className="self-center"/>` (`ads:features/shell/components/ProjectSelect.tsx:89`). _subtil_
- **[subtil] Menu Ajouter** — `ed:ContentTools.tsx:58-73` (`rowCount` à la main) / `ads:components/menuRows.tsx:18-22` (`renderMenuRows`). _subtil_
- **[comportement] Clavier** — `ed:FileArea.tsx:105-122`, `fileKeys.ts:50-70` (un conteneur `listbox` `outline-none` sans anneau visible, flèches = sélection) / `ads:Collection.tsx:165-180`, `CollectionCell.tsx:30-56` (focus itinérant par cellule, flèches = focus, Entrée = activer, Espace = sélectionner, `aria-posinset/setsize`). _comportement_
- **[visible] Retour de dépôt** — `ed:FileTile.tsx:47`, `FileListRow.tsx:40`, `FileArea.tsx:75-82,114` (`outline-accent outline -outline-offset-1` rayon `sm` ; cadre de grille aussi pour les déplacements internes, pas d'état refusé) / `ads:EntryCard.tsx:132-140` (`rounded-(--radius-sc-md)`, variante `outline-danger`), `hooks/useExternalDropFrame.ts:17-21` (cadre seulement pour des fichiers du disque). _visible_
- **[visible] Calque de dépôt plein écran** — `ed:features/content/FileDropOverlay.tsx:15-19` (`border-accent bg-accent-veil fixed inset-0 z-60 border-2`) / ADS : aucun — supprimer (montage dans `Shell.tsx`) ou faire valider. _visible_
- **[visible] Clé `content.kind.gui` absente** (fr et en) — `ed:i18n/fr/content.json` : un fichier `.gui` affiche la clé brute (`entryFacts.ts:20`). _visible_
- **[subtil] Mots** — « Nouveau dossier » vs « dossier », « Supprimer » vs « Mettre à la corbeille », aides de Nouveau dossier/Renommer/Dupliquer, aide de « Dossier parent » absente — `ed:i18n/fr/content.json:11,27,46-56` / `ads:…/i18n/fr/shell.json:70-123`. _subtil_

## 7. Output Log

Référence : `ads:features/shell/components/Activity/{ActivityStatus,ActivityToasts,activityLevels}.ts(x)`, `Activity/List/*`.

- **[visible] Filtres en pastilles faites main** — `ed:features/log/OutputLog.tsx:42-56` (`text-mini h-6 cursor-pointer rounded-(--radius-sc-sm) px-2`, actif `bg-elevated text-text`, rangée `flex items-center gap-1` sans bordure) / `ads:…/List/ActivityList.tsx:62-91`, `ActivityListFilterMenu.tsx:50-92` (barre `border-border flex items-center gap-1.5 border-b p-1`, deux `MenuButton` `mdiFilterVariant` « Niveau : Tout » à choix multiple `MenuRow tick="on-off"`, « Ouvrir dans une fenêtre » en `ml-auto`) — porter. _visible_
- **[visible] Hauteurs et infobulles** — `ed:OutputLog.tsx:48,55` (`h-6` fixe ; filtres sans infobulle ; Vider `variant="row"` sans `description`). _visible_
- **[visible] Recherche sans aide** — `ed:OutputLog.tsx:54` (`SearchField ms-auto max-w-44`) / ADS : pas de recherche — si gardée, `hint`. _visible_
- **[visible] Boîte de liste en mono 11 px** — `ed:OutputLog.tsx:57` (`bg-panel … rounded-(--radius-sc-md) px-2 py-1 font-mono text-[11px] leading-5` : taille hors échelle, ignore `--sc-font-scale`) / `ads:ActivityList.tsx:49-56,106-131` (`min-h-0 flex-1 overflow-y-auto role=list`, virtualisée, `useRowHeight('control')`). _visible_
- **[visible] Ligne** — `ed:OutputLog.tsx:39,59-64` (`flex gap-2`, heure à gauche avec secondes, `[source]`, texte coloré par niveau, `whitespace-pre-wrap`) / `ads:ActivityListRow.tsx:32-47`, `ActivityListMessage.tsx:69-82`, `activityLevels.ts:5-22` (`flex items-start gap-2 px-2 py-1.5`, glyphe de niveau 14 `mt-px shrink-0` en `TONE_TEXT`, message `text-text text-tiny break-words`, détail `text-muted text-mini font-mono break-all line-clamp-3`, heure **à droite** `text-muted text-tiny shrink-0 tabular-nums` HH:MM). _visible_
- **[visible] État vide** — `ed:OutputLog.tsx:58` `<p class="text-muted">Rien pour l'instant.</p>`, même quand un filtre masque tout / `ads:ActivityList.tsx:93-104` (`EmptyState mdiHistory` « Rien à signaler. » ou « Rien ne correspond à ce filtre. » + « Tout afficher »). _visible_
- **[comportement] Ordre** — `ed:OutputLog.tsx:35-37`, `ed:stores/editor.ts:75` (plus ancien en haut, défilement auto) / `ads:stores/activity.ts:64-68` (plus récent en haut). _comportement_
- **[comportement] Niveaux et filtres** — `ed:stores/editor.ts:8-9`, `OutputLog.tsx:19` (info/warning/error/ai/game, filtre exclusif ; « Avertissements/Erreurs ») / ADS info/warn/error × sujets, choix multiple ; « Avertissement/Échec ». _comportement_
- **[comportement] Ni toasts ni compteur d'échecs** — `ed:StatusBar.tsx:34-51` / `ads:…/Activity/ActivityToasts.tsx:23-46`, `ActivityStatus.tsx:15-39` (glyphe 12 + « N échecs » `text-danger`, panneau `h-80 w-96`). _comportement_
- **[subtil] Pas de champ `detail`** — `ed:stores/editor.ts:9` (message et détail technique mêlés). _subtil_
- **[subtil] Accessibilité et forme** — pas de `role=list/listitem` ; apostrophe droite ; lignes > 100 caractères (prettier). _subtil_

## 8. Place Actors

Référence : `ads:components/Collection/*`, `ads:components/Row.tsx`, `ads:features/assets/components/Asset/{AssetRow,Browser/AssetBrowserList}.tsx`, `ads:features/home/components/Tools/ToolsGroup.tsx`, `ads:components/ViewSwitch/ViewSwitch.tsx`.

- **[visible] Lignes faites main, pastille 40 px** — `ed:features/place/PlaceActors.tsx:59-85` (`group flex w-full cursor-grab items-center gap-2.5 rounded-(--radius-sc-md) p-1 … hover:bg-elevated`, pastille `bg-surface size-10`, icône 22, libellé `text-body` 13 px ; mesuré : lignes de 48 px) / `ads:…/Browser/AssetBrowserList.tsx:34-70`, `AssetRow.tsx:32-44` (`Row` dans `Collection` : `px-1 gap-2`, titre `text-xs leading-tight`, sous-titre `ROW_QUIET text-mini`, pas de survol de ligne) — `Collection` + `Row` avec la description en `subtitle` (ou la forme tuile de `ToolsGroup.tsx:31-45`). _visible_
- **[visible] Description cachée** — `ed:PlaceActors.tsx:72` (seulement en `HINT_RIGHT`) / ADS l'écrit sous le libellé. _visible_
- **[visible] Onglets de catégories** — `ed:PlaceActors.tsx:39-55` (`ToolButton role="tab"` + `aria-pressed`, actif `bg-elevated` sans `accented`, rangée `gap-0.5` sans cuvette, infobulle = libellé) / `ads:components/ViewSwitch/ViewSwitch.tsx:41-105` (`tablist` réel, cuvette `bg-panel border-border inline-flex gap-0.5 rounded-(--radius-sc-md) border p-0.5`, flèches/Home/End) ou choix exclusifs `active`+`accented` `gap-2` (`ExplorerActions.tsx:90-109`). _visible_
- **[visible] Titre de section** — `ed:PlaceActors.tsx:56` (`text-muted text-mini px-1 font-semibold tracking-wide uppercase`) / `PANEL_GROUP_LABEL` = `text-muted text-tiny tracking-wide uppercase` (`ads:components/panelStyles.ts:263`). _visible_
- **[visible] États vides** — `ed:PlaceActors.tsx:60,65` (`<li class="text-muted text-tiny px-1">Rien à placer ici.</li>` ; sans niveau : liste grisée) / `ads:AssetBrowserList.tsx:56-69` (`EmptyState mdiMagnify` « Aucun résultat pour ce filtre. » ; « Ouvrez une scène pour voir … »). _visible_
- **[visible] Icônes** — `ed:features/place/placeItems.ts:22,31,49` (cube `mdiCubeOutline`, autres formes `mdiShapeOutline`, directionnelle `mdiWeatherSunny`, autres lumières `mdiLightbulbOnOutline`, caméra `mdiCameraOutline`) / `ads:engines/scene/meshPrimitives.ts:51-108`, `lightTypes.ts:30-56`, `nodeKinds.ts:63` (voir §5) — même table que l'Outliner ; alimente aussi les menus Ajouter de la vue (`ed:features/viewport/viewportTools.ts:103-145`, en cours). _visible_
- **[subtil] Icônes teintées** — `ed:features/outliner/actorIcons.ts:24-32` / glyphes neutres dans ADS. _subtil_
- **[subtil] Descriptions et libellés** — `ed:placeItems.ts:21` (une description pour les 7 formes) ; « Directionnelle (soleil) », « Ciel (hémisphère) » (`ed:i18n/fr/panels.json:29-38`, `details.json:68-72`) / `ads:…/i18n/fr/scene.json:38,57-69` (une aide par primitive ; « Directionnelle », « Hémisphérique »). _subtil_
- **[subtil] Recherche** — `ed:PlaceActors.tsx:25,38` (`SearchField` sans `hint`, sous-chaîne) / `filterLocally` par mots. _subtil_
- **[comportement] Clic = pose immédiate, curseur `grab`** — `ed:PlaceActors.tsx:63-77` / ADS : clic sélectionne, double-clic active, pose au glisser ou par menu ; `cursor-pointer` (`ads:CollectionCell.tsx:91`). _comportement_
- **[subtil] Liste** — non virtualisée ; `overflow-y-auto` sans `pe-2` (la barre macOS recouvre les lignes) ; `gap-0.5` (2 px) au lieu de `ROW_GAP` 4 px ; apostrophe droite. _subtil_

## 9. Landscape

Référence : `ads:features/scene/components/World/*`. Ports fidèles (écarts mécaniques seulement) : `WorldList`, `WorldRow`, `WorldRowTitle`, `WorldRowLocks`, `WorldToolsBrushes`, `WorldToolsMask*`, `WorldToolsScatter`, `WorldToolsScatterActions`, `WorldToolsScatterRules`, `LandscapeActions` (= `WorldActions`).

- **[subtil] Mise en page du panneau** — `ed:features/landscape/LandscapePanel.tsx:25-32` (enveloppe `flex min-h-0 flex-1 flex-col` autour de `WorldList`, enveloppe `max-h-[65%] shrink-0 overflow-y-auto` autour de `WorldTools` : second ascenseur, plafond 65 %) / `ads:…/World/WorldPanel.tsx:18-21` (`flex min-h-0 flex-1 flex-col`, enfants directs) — structure ADS. _subtil_
- **[visible] Deux sections ouvertes en plus** — `ed:…/landscape/WorldTools.tsx:27-28` (`WorldToolsGenerate` 10 lignes, `WorldToolsTerrain`, ouvertes par défaut) / ADS : absentes — `defaultOpen={false}` ; le commentaire `WorldToolsTerrain.tsx:8` (« ADS les règle dans l'inspecteur ») est faux. _visible_
- **[visible] PictureField en champ texte** — `ed:features/landscape/PictureField.tsx:23-41` (`TextField` qui montre le chemin brut) / `ads:components/PictureField.tsx:93-126` (`LinkField` : `SelectField` à vignette, « Aucune », « texture manquante », Parcourir et Effacer, menu contextuel, double-clic, `AssetDropTarget`) — porter `components/LinkField/*` + `AssetDropTarget` ; retirer le `hint` ajouté en `WorldToolsGroundMaterials.tsx:97,104`. _visible_
- **[visible] Zone de dépôt des assets de dispersion** — `ed:…/WorldToolsScatterAssets.tsx:65-88` (`outline-accent outline-1 outline-dashed`, accent pour tout `ASSET_MIME`, pas d'état refusé, pas d'`exclusive`) / `ads:…/World/WorldToolsScatterAssets.tsx:65-81` (`AssetDropTarget accepts=['mesh'] filesAreInternal exclusive` : `outline-2 -outline-offset-2 outline-accent` ou `outline-danger`). _visible_
- **[subtil] Titre d'un asset de dispersion** — `ed:WorldToolsScatterAssets.tsx:35,38` (`modelName`) / `ads:…:25` (`entry.assetId`) — adaptation acceptable, à noter. _subtil_
- **[subtil] Mots** — `world.dropAsset` « Déposer un modèle compilé (manifest.json) ici » / « Déposer un modèle statique ici » ; `panels.world` vaut « Paramètres du monde » ici et « Relief » dans ADS : un port verbatim de `WorldList` (`t('panels.world')`) afficherait le mauvais nom — garder `panels.landscape`. _subtil_

## 10. World Settings (`ed:features/details/WorldSettings.tsx`)

Référence : `ads:features/scene/components/Environment/*`, `ads:features/inspector/components/Inspector/*`. Le cadre `PANEL_SCROLL` et les `hint` viennent d'être ajoutés par l'agent Détails ; ce qui suit reste ouvert.

- **[visible] Pas de « Tout replier » dans l'en-tête** — `ed:features/shell/Shell.tsx:104-112` (pas de cas `world`) / `ads:…/Inspector/InspectorActions.tsx:28-30` (`TreeFoldButton`) — `spec.id === 'world'` → `<DetailsActions/>`. _visible_
- **[visible] Sections imbriquées sur trois niveaux** — `ed:WorldSettings.tsx:48-95` + `ed:features/settings/SchemaForm.tsx:~100-115` (Ciel › partie › objet ; têtes internes dans `PROPERTY_BODY` donc décalées de 8 px, un `border-b` par sous-section ; mesuré : « BROUILLARD DE HAUTEUR » passe sur deux lignes à 820 px) / `ads:…/Environment/EnvironmentPanel.tsx:51-95` (sections plates) — une section de premier niveau par partie (Atmosphère, Soleil, Lumière du ciel, Brouillard de hauteur, Nuages). _visible_
- **[visible] Paragraphe sous « Ciel »** — `ed:WorldSettings.tsx:50` / les sections d'inspecteur ADS n'ont pas de `description` — passer la phrase dans le `hint` de la bascule. _visible_
- **[visible] État vide** — `ed:WorldSettings.tsx:40` (`mdiEarth` + « Aucun niveau ouvert ») / `ads:…/Inspector/InspectorEmpty.tsx:7` (phrase d'instruction) — « Ouvrez une scène pour voir ses réglages. ». _visible_
- **[visible] Libellés moteur non traduits, préfixe « ● »** — `ed:SchemaForm.tsx:81-91` (libellés anglais dérivés du camelCase, puce `● ` pour « modifié ») / ADS : libellés traduits, pas de puce, l'état modifié se lit au `ResetButton` (`ads:components/PropertyControl.tsx:158`) — `engineFields.*.label`, retirer `●`. _visible_
- **[comportement] Bascules « Actif » par partie et « Ciel physique »** — `ed:WorldSettings.tsx:53-59,67-73` / motif ADS : un `SelectField` de type puis des lignes conditionnelles (`EnvironmentBackgroundSection.tsx:34-53`, `EnvironmentAtmosphereSection.tsx:36-53`) — à trancher. _comportement_
- **[comportement] Couleur de fond toujours affichée** — `ed:WorldSettings.tsx:88-94` / `ads:…/EnvironmentBackgroundSection.tsx:45-53` (seulement si le fond est une couleur) — ne l'afficher que ciel coupé. _comportement_
- **[subtil] Libellé** — « Couleur de fond » / « Couleur du fond » (« Backdrop colour »). _subtil_
- **[subtil] Pas de props de geste** — `ed:SchemaForm.tsx:169-180` (`NumberField` sans `onGestureStart/End` ; `editLevel('settings:gravity')` fusionne deux réglages successifs en un seul ⌘Z) / ADS `{...gesture}` (`EnvironmentLightingSection.tsx:43`, `DescriptorSection.tsx`). _subtil_
- **[comportement] Contenu différent** — ADS : mode de rendu et préréglages, environnement (choix, intensité, rotation), fond, sol, repères, guides, ombres, atmosphère, rendu ; éditeur : ciel moteur, fond, gravité, killZ, joueur — mapper ce qui existe dans le moteur, noter le reste dans `ecarts-moteur.md`. _comportement_

## 11. Fenêtres : cadre (`ModalWindow`) et dialogues (`Dialog`, `Dialogs`)

Référence : `ads:components/{WindowShell,WindowTitleBar,WindowIconButton,WindowButton}.tsx` (identiques dans l'éditeur, **non utilisés**), `ads:features/shell/components/Dialog.tsx`, tailles dans `ads/src/main/window/windows.ts`.

- **[visible] Cadre redessiné au lieu de `WindowShell`** — `ed:components/ModalWindow.tsx:45-72` (en-tête, colonne et `main` recopiés) / `ads:components/WindowShell.tsx:67-95` — `ModalWindow` ne garde que le cadre (taille en paramètre, comme `WindowSize` de `windows.ts:56`) et rend `<WindowShell>` ; colonne facultative. _visible_
- **[visible] Barre de titre** — `ed:ModalWindow.tsx:49` `text-body flex h-(--sc-title-bar) … gap-2 px-4 font-medium` (titre à 16 px du bord) / `ads:WindowTitleBar.tsx:31` `… pr-6 pl-24 font-medium` + `DRAGGABLE` (titre à 96 px, après les feux) — `WindowTitleBar`, fermeture dans la marge gauche à la place du feu rouge. _visible_
- **[visible] Bouton Fermer des docks** — `ed:ModalWindow.tsx:53-59` (`ToolButton variant="header"`) / `ads:WindowIconButton.tsx:9` (`btn btn-ghost btn-xs btn-square`, glyphe 14) — `WindowIconButton path={mdiClose}` + aide. _visible_
- **[visible] Infobulles sous les fenêtres** — `ed:components/TooltipHost.tsx:42` `z-50!` (monté une fois, `Shell.tsx:131`) sous `ModalWindow` `z-60` et `.modal` daisy `z-index: 999` / ADS : un `TooltipHost` par fenêtre (`WindowShell.tsx:93`) — passer les couches fenêtre et dialogue sous `z-50` (ex. `z-40`), `.modal` compris ; ne pas toucher `TooltipHost`. _visible_
- **[comportement] Réglages ouverts sous la Compilation** — `.modal` (999) au-dessus de `ModalWindow` (60) : l'engrenage de `ed:features/compile/CompileWindow.tsx:194-199` ouvre les Réglages **dessous** ; Échap ferme ces Réglages invisibles ; le commentaire `ed:features/shell/Shell.tsx:127` est faux — un seul hôte, un seul z, l'ordre du DOM décide. _comportement_
- **[subtil] Voiles différents** — `ed:ModalWindow.tsx:38` `bg-scrim` (#00000099) et `Dialog` `oklch(0 0 0/.4)` / ADS : aucun voile (fenêtre séparée) — un seul voile. _subtil_
- **[comportement] Clic sur le voile ferme** — `ed:ModalWindow.tsx:42`, `ed:features/shell/Dialog.tsx:24` / ADS : jamais — retirer `onPointerDown`. _comportement_
- **[comportement] Fenêtre non déplaçable** — `DRAGGABLE` n'a pas d'effet sur le web / ADS : la barre déplace la fenêtre — glisser au pointeur sur la barre. _comportement_
- **[subtil] Redimensionnement** — `ed:ModalWindow.tsx:47` (760 × 540, min 560 × 420 = `windows.ts:246` ✔ ; mais `min-w-[560px]` l'emporte sur `max-w-full` : défilement horizontal de page sous 592 px) — `min-w-[min(560px,100%)]`. _subtil_
- **[subtil] Bordure** — `ed:ModalWindow.tsx:47` `border-border` (#34363a) / vocabulaire fenêtre `border-base-300` (#3c3f44). _subtil_
- **[comportement] Focus** — `ed:ModalWindow.tsx:33-34` (`useEscapeClose` seul : pas de piège Tab malgré `aria-modal`, pas de focus initial, pas de retour au déclencheur) — ajouter les trois. _comportement_
- **[subtil] `role="dialog"` sur le voile** — `ed:ModalWindow.tsx:39-41` — le porter par le cadre. _subtil_
- **[visible] Boîte de dialogue** — `ed:features/shell/Dialog.tsx:28` (`modal-box bg-surface border-border border` + `max-w-md` 448 px ou `max-w-4xl` 896 px) / `ads:features/shell/components/Dialog.tsx:20` (`modal-box` nu, `base-100`, sans bordure, 512 px) — porter le fichier ADS, sans `wide`. _visible_
- **[visible] Titre** — `ed:Dialog.tsx:30` `text-base font-semibold` / `ads:Dialog.tsx:21` `text-lg font-semibold`. _visible_
- **[subtil] Corps et pied** — `ed:Dialog.tsx:31-32` `text-body py-4`, `modal-action mt-2` / ADS `py-4`, `modal-action` (24 px) — retirer `text-body` et `mt-2`. _subtil_
- **[visible] Boutons des docks dans les dialogues** — `ed:features/shell/Dialogs.tsx:75-78,110-118,135` (`Button`) / `WindowButton size="dialog"`, Annuler en `secondary` (`ads:features/models/components/ModelDownloadDialog.tsx:28-39`). _visible_
- **[visible] Bouton danger fait main** — `ed:Dialogs.tsx:113` `bg-danger hover:bg-danger/85 text-chassis` (alpha au survol, refusé par `tokensOpacityRules`) / `WindowButton variant="danger"` (`btn-error btn-outline`). _visible_
- **[comportement] Entrée valide l'action destructrice** — `ed:Dialogs.tsx:114` (`autoFocus` sur Confirmer) / ADS : Annuler par défaut (`windows.ts:263-266`). _comportement_
- **[subtil] Jetons studio dans les dialogues** — `ed:Dialogs.tsx:83,122,147,160,165,166` (`text-muted text-tiny`, `bg-panel border-border rounded-(--radius-sc-md)`) / `WINDOW_CAPTION` (`text-base-content/70 text-xs`), `bg-base-100` (règle `ads:components/no-studio-styles-in-a-window.test.ts`). _subtil_
- **[comportement] Seul le haut de la pile est dessiné** — `ed:Dialogs.tsx:13-17` (une confirmation ouverte depuis les Réglages démonte la fenêtre : page, recherche, défilement perdus) — rendre toute la pile. _comportement_
- **[visible] À propos** — `ed:Dialogs.tsx:142-150` (deux paragraphes, sans version) / panneau natif ADS (`ads/src/main/aboutPanel.ts` : nom, version, commit, « © 2026 Alban Pasquelin ») — afficher version + commit moteur (`trillion3d.commit`). _visible_
- **[visible] MCP dans un dialogue de 896 px** — `ed:Dialogs.tsx:135,154-168` (`ol text-muted ms-5`, `<pre bg-panel … overflow-x-auto select-all>`) / `ads:features/settings/components/McpSettings.tsx:19-54` (section des Réglages : `WINDOW_HELP`, `WINDOW_GROUP_LABEL`, listes `WINDOW_CAPTION`, deux `SettingActionLine` « Copier la commande / la configuration ») — une page MCP dans les Réglages ; `StatusBar` et `commands.ts:64` ouvrent `showSettings('mcp')`. _visible_
- **[visible] Fenêtre Licences absente** — / `ads:features/shell/components/LicencesWindow.tsx` (`WindowShell` sans colonne, 720 × 600, min 480 × 360, menu Aide) — la porter. _visible_

## 12. Réglages

Référence : `ads:features/settings/components/{SettingsWindow/*,Setting/*,sections.tsx,ShortcutsSettings/*,InputSettings.tsx,McpSettings.tsx}`. Taille, colonne `w-56` et rangées sont déjà conformes (mesuré : 760 × 540, colonne 224 px).

- **[visible] Clés i18n absentes (clé brute à l'écran)** — `ed:features/settings/ProjectSettings.tsx:58` `settings.results`, `:66` `settings.sections`, `:180` `settings.sectionHint`, `ed:features/settings/SettingSchemaList.tsx:47` `settings.modified` (vérifié : absentes de `ed:i18n/fr`) / ADS « Résultats », « Sections de réglages », « Affiche les réglages de cette section », « Modifié, pas encore appliqué ». _visible_
- **[visible] Titre de la fenêtre** — `ed:i18n/fr/settings.json` « Paramètres du projet » / ADS « Réglages » — décision de l'auteur (nom de référence ou ADS). _visible_
- **[visible] Descriptions de section vides** — `ed:ProjectSettings.tsx:109-113` (`settings.captions.<page>` n'existe que pour `shortcuts` : `<p>` vide sur 8 pages) / `ads:…/SettingsWindow/SettingsWindow.tsx:139-142` (une description par section, `<p>` conditionnel). _visible_
- **[subtil] En-tête de page** — `ed:ProjectSettings.tsx:106-114` (`div mb-4 flex items-start gap-4` > `h2 mb-1` + `p WINDOW_CAPTION`, 20 px même sans texte ; `settings.searchCaption` absent) / `ads:SettingsWindow.tsx:127,139-142` — copier le JSX ADS. _subtil_
- **[visible] Sélecteur Projet / Niveau fait main** — `ed:ProjectSettings.tsx:115-138` (`bg-panel ms-auto flex shrink-0 gap-0.5 rounded-(--radius-sc-md) p-0.5`, boutons `text-tiny h-6 … px-2.5`, sans infobulle) / `ads:features/usage/components/Usage/Window/UsageWindow.tsx:40-57` (`headerActions` : `WindowChip` = `cn(windowControl(selected),'justify-center px-2.5 font-normal')` + `HINT_BOTTOM`) — `WindowChip` dans la barre de titre. _visible_
- **[visible] Pas de brouillon Appliquer / Annuler / OK** — `ed:features/settings/SettingsPageView.tsx:39-41` (écriture immédiate) / `ads:SettingsWindow.tsx:102` + `SettingsWindowDraftBar.tsx:23-35` (`border-base-300 flex shrink-0 items-center justify-end gap-2 border-t px-4 py-2`, Annuler `secondary`/Appliquer/OK, `HINT_TOP`) + confirmation à la fermeture — porter (décision de l'auteur : le commentaire de `ShortcutsSettings.tsx` assume l'écart). _visible_
- **[comportement] Point « modifié » = ↺** — `ed:SettingSchemaList.tsx:30,46,57` (`staged={name in values}`, `restorable={set}`) / `ads:…/Setting/Row/SettingRow.tsx:20,32` (point = non appliqué, ↺ = ≠ défaut). _comportement_
- **[visible] Entrées de la colonne** — `ed:ProjectSettings.tsx:177-185` (`WindowNavItem` sans `className`, sans point) / `ads:…/SettingsWindowNavigationEntry.tsx:35-63` (`className="gap-1.5 pr-3"`, `SettingStagedDot`, aide `sectionStagedHint`) — porter. _visible_
- **[subtil] Colonne sur trois niveaux** — `ed:ProjectSettings.tsx:79-99` (Rendu › groupe › famille, ~60 entrées ; groupes jamais actifs `:86`) / ADS deux niveaux au plus. _subtil_
- **[comportement] « Rendu » affiche la première famille** — `ed:SettingsPageView.tsx:49-60` / ADS : une section montre ses propres réglages. _comportement_
- **[visible] Recherche** — `ed:i18n` « Rechercher un réglage… » / ADS sans « … » ; portée `ed:SettingsPageView.tsx:61-95` + `SchemaForm.tsx:55-60` (familles et monde seulement, nom camelCase et description anglaise, sans pliage des accents ; Projet, Qualité, Physique, Debug, Compilateur, Éditeur, Navigation, Caméra introuvables) / `matchSettings(query, t)` + `foldForSearch`. _visible_
- **[visible] Aucun résultat** — `ed:SettingsPageView.tsx:68` (`<p WINDOW_HELP>` « Aucun réglage ne correspond. », affiché même si des raccourcis correspondent) / `ads:…/SettingsWindowSearchResults.tsx:27-29` (`WindowNote` « Aucun réglage ne correspond à cette recherche. »). _visible_
- **[visible] Groupes de résultats** — `ed:SettingsPageView.tsx:127-134` (`h3 WINDOW_GROUP_LABEL` fixe) / `ads:SettingsWindowSearchResults.tsx:32-42` (titre = bouton `cn(WINDOW_GROUP_LABEL,'hover:text-base-content')` qui ouvre la section). _visible_
- **[comportement] Raccourcis modifiables dans les résultats** — `ed:ProjectSettings.tsx:156` + `ShortcutsSettingsCommands.tsx:72-101` / `ads:…/SettingsWindowResultRow.tsx:22-33` (`cn(WINDOW_ROW_BUTTON,'flex-col')`, le clic mène à la section). _comportement_
- **[visible] Titres et aides non traduits** — `ed:SettingSchemaList.tsx:42,45` (`labelOf(name)`, description anglaise du moteur) / `ads:SettingRow.tsx:39,47` (`t(titleKey)`, `t(helpKey)`). _visible_
- **[visible] Aide repliable** — `ed:SettingSchemaList.tsx:49-53` (`<button … line-clamp-2>`) / `ads:SettingRow.tsx:46` (`<p className={WINDOW_HELP}>` entier). _visible_
- **[comportement] Libellé non relié** — `ed:SettingSchemaList.tsx:44-56` (ni `labelFor`, ni `id`, ni `aria-describedby`) / `ads:SettingRow.tsx:34-35,40,61-63`. _comportement_
- **[visible] Options brutes et option vide** — `ed:SettingSchemaList.tsx:66-71` (`String(option)`, « — ») / `ads:…/Row/SettingRowControl.tsx:79-83` (`optionLabel(option,t)`). _visible_
- **[subtil] Largeurs** — nombres `w-28` (`ed:SettingSchemaList.tsx:78`, `SettingsPageView.tsx:278`) / `w-24` (`SettingRowControl.tsx:93`) ; textes `w-56`, `w-56 font-mono`, `w-72` (`ed:SettingSchemaList.tsx:94,97`, `SettingsPageView.tsx:241`) / `w-full max-w-xs` (`SettingRowTextControl.tsx:24`). _subtil_
- **[comportement] Écriture à chaque frappe** — `ed:SettingSchemaList.tsx:85-88,94`, `SettingsPageView.tsx:240-244` / `writableNumber`, `useCommittedText` (`SettingRowControl.tsx:31-36`, `SettingRowTextControl.tsx:17`). _comportement_
- **[visible] Pas de curseurs** — nombres bornés en champ / `ads:SettingRowControl.tsx:106-126` (`Slider w-40` + valeur `cn(WINDOW_CAPTION,'w-10 text-right tabular-nums')`). _visible_
- **[subtil] Couleur** — `ed:SettingSchemaList.tsx:92` (`<input type=color>` `h-7 w-12 … bg-transparent`, `#ffffff` en dur) / `ads:…/SettingRowColorControl.tsx:25` (`h-(--sc-control) w-16 cursor-pointer rounded-(--radius-sc-sm)`). _subtil_
- **[visible] Pages écrites à la main** — Qualité (`ed:SettingsPageView.tsx:164-176`, pas d'aide ni de ↺), Debug (`:186-212`, options brutes `{group} · {mode}`), Projet (`:247-257`, niveau de départ en texte libre au lieu d'un `Select`) / chaque ligne ADS est un `SettingRow` avec aide et ↺. _visible_
- **[visible] Langue** — `ed:SettingsPageView.tsx:266-275` (FR/EN, sans « Système ») / `general.language` : « Système » + 15 langues sous leur nom natif. _visible_
- **[visible] Sauvegarde automatique** — `ed:SettingsPageView.tsx:276-288` (champ en secondes « (s, 0 = jamais) », hors action) / `general.autosave` : interrupteur avec aide. _visible_
- **[visible] Section Apparence absente** — / `appearance` (Thème, Densité, accent, échelle, animations) — voir §1. _visible_
- **[visible] Pas de lignes d'action** — / `ads:SettingsWindow.tsx:144` (`SettingActions` + `SettingActionLine`). _visible_
- **[visible] Page « Raccourcis et souris » fusionnée** — `ed:features/settings/ShortcutsSettings/ShortcutsSettings.tsx:18-25` (navigation, caméra, raccourcis, périphériques dans `cn(SETTING_COLUMN,'gap-6')`) / ADS trois sections (`spaces.three`, `input` « Périphériques », `shortcuts` `mt-3 flex flex-col gap-4`). _visible_
- **[visible] Schéma de navigation en rangées à logo** — `ed:…/ShortcutsSettingsNavigation.tsx:125-158`, `ShortcutsSettingsNavigationRow.tsx:37-53` (`gap-3 rounded-(--radius-sc-sm) px-3 py-2` + `windowChosenFill`, `text-left`, `size-5`) / Réglages ADS : `Select w-full max-w-xs`. _visible_
- **[comportement] Gestes personnalisés masqués** — `ed:ShortcutsSettingsNavigation.tsx:160-167` (seulement en `custom`) / ADS : toujours affichés, grisés `opacity-50 pointer-events-none` + `settings.requires`. _comportement_
- **[subtil] Valeur des curseurs** — `ed:ShortcutsSettingsCamera.tsx:76-77` (`{digits: 1}` → « 3 » ; `w-10 text-right`) / `{digits, least: digits}` → « 3,0 ». _subtil_
- **[subtil] Périphériques** — `ed:ShortcutsSettingsDevices.tsx:29,34-42` (`section` sans `mt-5`, `cn(WINDOW_ROW,'text-xs')`, `ml-2`) / `ads:InputSettings.tsx:29,34-37` (`mt-5`, `WINDOW_ROW` seul) + `input.gamepadNavigation`. _subtil_
- **[subtil] Clé des portées** — `ed:ShortcutsSettingsScope.tsx:38` `settings.shortcutScope.*` / `settings.scope.*` — remettre le fichier à l'identique. _subtil_

## 13. Fenêtre Compilation (`ed:features/compile/CompileWindow.tsx`)

ADS n'a pas cette fenêtre ; modèle le plus proche : le Journal (`WindowShell` sans colonne, 760 × 720, min 420 × 320, `windows.ts:301-308`).

- **[visible] Cadre** — `ed:CompileWindow.tsx:126-140` (`Dialog wide` 896 px, hauteur au contenu, `bg-surface`) / `WindowShell` 760 × 720 — `ModalWindow` à cette taille. _visible_
- **[visible] Pied Effacer / Fermer** — `ed:CompileWindow.tsx:130-139` (Fermer en `primary`) / ADS : pas de pied hors brouillon — supprimer Fermer ; Effacer en `WindowButton secondary` dans `headerActions`. _visible_
- **[visible] Deux boutons primaires** — Fermer `:135` + Compiler `:200-206` / un seul ; Compiler en `WindowButton size="row"` (`ads:features/project/components/CopiesWindow/CopiesWindowCache.tsx:55-63`). _visible_
- **[visible] Boutons à icône des docks** — `ed:CompileWindow.tsx:194-199,285-316` (`ToolButton`, infobulle = libellé) / `WindowButton size="row"` / `WindowIconButton` + `HINT_*`. _visible_
- **[comportement] « Ajouter au niveau » refusé en silence** — `:308` `disabled` sans raison / `ads:components/ProgressRow.tsx:51-62` (`aria-disabled` + raison en infobulle). _comportement_
- **[visible] Lignes en cartes** — `:255` `bg-panel border-border flex flex-col gap-1.5 rounded-(--radius-sc-md) border px-3 py-2` / `<li className={WINDOW_ROW}>` (`CopiesWindowRow.tsx:39`). _visible_
- **[visible] Pas de sections** — `:141-158` / `PropertySection plate` — « Compiler un modèle », « Compilations ». _visible_
- **[visible] Barre de progression faite main** — `:320-332` (`bg-elevated h-1.5 rounded-full` + `bg-accent`) / `ads:components/ProgressBar.tsx:21-30` (`bg-surface h-1 rounded-(--radius-sc-sm)`, `w-24`) + `formatPercent`. _visible_
- **[visible] Statut affiché deux fois** — icône/`Spinner` `:257-265` + `Tag` `:281-283` / un seul `WindowTag` (`badge badge-sm`). _visible_
- **[visible] Bandeau « indisponible » fait main** — `:143-149` (`border-warning text-warning … border px-3 py-2`) / `alert alert-warning alert-soft` (`AiRoleEmptyNotices.tsx:13-16`). _visible_
- **[visible] Vide et échec** — `:154,215` (`text-muted text-tiny py-6 text-center`), `:217,342` (`text-danger text-tiny`) / `WindowNote`, `WindowFailure` (`role="alert" text-error text-xs` + Réessayer). _visible_
- **[visible] Journal déplié** — `:346-356` (sans `aria-expanded` ni infobulle, `text-[11px] font-mono`, `max-h-48`, `gap-1`) / `ads:LicencesWindow.tsx:40-45,60-64` (`aria-expanded`, `HINT_BOTTOM`, `<pre className={cn(WINDOW_CAPTION,'bg-base-100 max-h-72 overflow-auto rounded p-3 whitespace-pre-wrap')}>`). _visible_
- **[subtil] Trois défilements imbriqués** — la boîte, `:152` `max-h-[55vh] overflow-y-auto`, `:356` / un seul `main overflow-auto`. _subtil_
- **[subtil] Jetons studio dans toute la fenêtre** — `TONE` (`:44-48`), `STATE_INK` (`:50-54`), `bg-panel/elevated/surface` / vocabulaire daisy. _subtil_
- **[subtil] `title=` natif** — `:267` / `HINT_BOTTOM`. _subtil_
- **[visible] Mots** — `ed:i18n/fr/export.json:68-76` (« En attente / Terminé / Échec / Annulé », « Relancer », « Annuler ») / `jobs.status` « En file / Terminée / Échouée / Annulée », « Réessayer », « Annuler la tâche » ; tailles en `toFixed` (« 1.5 Mio » en français) au lieu de `useBytes` + `units.*` ; `toLocaleString` au lieu de `formatDecimal` ; pluriels absents (« 1 fichiers ») ; phrases anglaises du pont affichées (`:147,217`). _visible_

## 14. Projets et nouveau document

ADS : `NoProject`, `ProjectSelect`, `ads:features/project/components/Project/*`, `ads:features/document/components/NewDocument/*` (fenêtre 860 × 680, min 720 × 520, `windows.ts:364-371`).

- **[visible] Navigateur de projets en dialogue 896 px** — `ed:features/shell/ProjectBrowser.tsx:26` (`Dialog wide`) / `WindowShell` 860 × 680 avec colonne — `ModalWindow` 860 × 680. _visible_
- **[visible] Onglets faits main** — `ed:ProjectBrowser.tsx:27-38` (`text-body h-8 rounded-(--radius-sc-md) px-3`, actif `bg-accent text-accent-content`, sans `role="tab"`, `gap-1`) / `WindowNavItem` (`h-(--sc-control) text-xs`, choisi `bg-accent-soft`), colonne `WindowNav` comme `NewDocumentKinds`. _visible_
- **[visible] Lignes des récents** — `ed:ProjectBrowser.tsx:77-95` (`gap-1`, `hover:bg-elevated … px-2 py-1.5`, `mdiWeb`/`mdiHarddisk` 16, sous-titre `text-muted text-tiny`, date absolue) / `ads:…/NewDocumentNoProject.tsx:56-73` (`WINDOW_GROUP_LABEL` + `cn(WINDOW_ROW_BUTTON,'items-center px-2')`, `mdiFolderOutline` 14, `HINT project.useHint`), date relative (`ProjectRow.tsx:72,111,135`). _visible_
- **[comportement] Liste et actions** — ordre « dernier ouvert » (`ed:project/projects.ts:28`) / ordre de création ; projet ouvert non signalé / coché ; `ToolButton mdiDeleteOutline` (`:94`) / menu `…` Afficher / Renommer / Retirer de la liste / Corbeille (`projectMenuRows.ts:72-119`). _comportement_
- **[visible] État vide** — `ed:ProjectBrowser.tsx:69-75` (`border … border-dashed p-6 text-center` + `Button primary mt-4`) / `ads:NewDocumentNoProject.tsx:36-54` (`h2` + `WINDOW_CAPTION`, `WindowButton` Créer + `secondary` Ouvrir, `HINT_TOP`). _visible_
- **[subtil] « Chargement… »** — `ed:ProjectBrowser.tsx:65` / ADS ne dessine rien en attendant. _subtil_
- **[visible] « Ouvrir un dossier du disque… »** — `ed:ProjectBrowser.tsx:99-109` (`Button` sans aide) / `WindowButton secondary` « Ouvrir un projet » + `HINT_TOP(project.openHint)`. _visible_
- **[visible] Grille des modèles** — `ed:ProjectBrowser.tsx:130-147` (`grid grid-cols-2 gap-2 md:grid-cols-3`, cartes `border … rounded-(--radius-sc-lg) border p-3`, choisie `border-accent bg-accent-soft`, icône 28) / `ads:…/NewDocumentTemplates.tsx:59-78` (ligne `TEMPLATE_STRIP`, tuile `aspect-square w-24 p-2`, icône 32, `text-tiny truncate`, aide `HINT_BOTTOM`) — `NewDocumentTemplateTile` est déjà dans l'éditeur, à l'octet. _visible_
- **[subtil] Formulaire** — libellé « Modèle de départ » absent ; ordre modèles → nom (ADS nom → modèle → emplacement) ; nom en `text-tiny` ; ni focus initial ni `<form>` ; modèle par défaut par position (`:116`) au lieu de `DEFAULT_SCENE_TEMPLATE='basic'` — porter `NewDocumentForm`. _subtil_
- **[visible] Radios du stockage** — `ed:ProjectBrowser.tsx:152-170` (`<input className="radio radio-xs mt-0.5">`, `opacity-40`) / `Radio` (`radio radio-sm`, déjà là) dans des `WINDOW_ROW` `has-[:disabled]:opacity-60` (`AiChoiceRow.tsx:41-58`). _visible_
- **[subtil] Défilement imbriqué** — `ed:ProjectBrowser.tsx:77` `max-h-96 overflow-y-auto`. _subtil_
- **[subtil] Aucune infobulle** sur onglets, cartes, radios, boutons. _subtil_
- **[visible] Mots** — « Projets » / « Vos projets » ; « Récents » / « Projets récents » ; `menus.items.openFolder` en anglais « Open a Folder of the Disk… » ; majuscules à chaque mot en anglais (« New Project… ») / casse de phrase ADS. _visible_
- **[visible] Nouvelle interface en dialogue 448 px** — `ed:features/gui/NewGuiDialog.tsx:39` (`Dialog`) / `ads:…/NewDocumentWindow.tsx` (860 × 680, `h1` « Nouveau document » + `h2 mb-4 text-base font-semibold` « Nouvelle interface », colonne des types `NewDocumentKinds.tsx:41-71`) — une seule fenêtre « Nouveau document » pour niveau, script, interface (l'éditeur passe par `askText` pour niveau et script). _visible_
- **[visible] Pas d'emplacement** — / `FolderPicker` (`NewDocumentForm.tsx:206-242`). _visible_
- **[visible] Champ nom** — `ed:NewGuiDialog.tsx:52-60` (libellé `text-tiny`, `Input` nu) / `NewDocumentNameField.tsx:51-86` (`text-muted text-xs`, `Input flex-1 text-xs`, suffixe `.ui.json` `font-mono`). _visible_
- **[comportement] Nom par défaut et contrôle** — `ed:NewGuiDialog.tsx:30,36` (« HUD » en dur, refuse seulement le vide) / « Interface 1 », premier nom libre + `checkDocumentName` (`documentNames.ts:40-53`, `p role="alert" text-warning text-xs`). _comportement_
- **[subtil] Bandeau des modèles recopié** — `ed:NewGuiDialog.tsx:62-78` (« S'ouvre sur », `text-tiny`, `'text-domain-3d'` en dur) / `NewDocumentTemplateField.tsx:31-32`, `NewDocumentUiTemplates`. _subtil_
- **[comportement] Clavier** — `ed:NewGuiDialog.tsx:55-59` (Entrée seulement dans le champ, nom re-sélectionné à chaque focus) / `<form onKeyDown>` (Entrée partout sauf composition IME, sélection une fois). _comportement_

### Ma bibliothèque (`ed:features/cloud/*`, écarts assumés, 6 novembre 2026)

Portés d'ADS : `assetCatalog.ts`, `assetNormalizer.ts`, le `cloud:browse` de `assetCloudHandlers.ts` (curseurs `t:`, `o:`, `r:`, filtre de recherche, types distants), `assetTypeOfRemote`, `cloudPreviewUrl`, `cloudTileFace`, `AssetCard`, `AssetRow`, `AssetBadge`, `TileMark`, `CloudAssetInspector`, `usePages`, `useAutomaticPulls`, `useDebounced`, les actions `cloud.browseAccountLibrary` et `cloud.pull`, et leurs textes dans les 15 langues. Ce qui diffère :

- **Où** — `ed:features/content/FolderTree.tsx` (`LIBRARY_SOURCES`) / `ads:features/assets/tools/assets.ts` : ADS a un panneau à lui (« Bibliothèque », facette « Origine »), l'éditeur a déjà un panneau Bibliothèque (les modèles de départ) ; la bibliothèque distante est la première ligne de la liste des dossiers du Navigateur de contenu (choix de l'auteur, 6 novembre 2026), et montre ses assets à la place des fichiers comme une collection. _visible_
- **Une seule origine** — « Communauté » (`published`) et les générations en cours dans la liste (`runningRows`) ne sont pas encore portées ; `LIBRARY_SOURCES` et `facets.ts` les attendent. Pas de facette Origine dans la barre tant qu'il n'y a qu'une valeur. _visible_
- **Type** — les cinq types que l'API connaît (`CLOUD_ASSET_TYPES`) ; pas d'« Animation », que l'API ne classe pas (mesuré par ADS). _subtil_
- **Double-clic** — comme ADS : télécharge puis ouvre (`openFetched`, décidé par l'auteur le 7 novembre 2026). Un modèle est montré dans son dossier et n'entre pas dans la scène : ouvrir un modèle du projet l'y placerait. Le bouton de la barre et le menu téléchargent sans ouvrir ; une notification dit où (`assets.heldIn`, `jobs.filed`), et la bande ne reste qu'en cas d'échec. _comportement_
- **Liste vide alors qu'il reste des pages** (décidé par l'auteur, 7 novembre 2026) — ADS dit « aucun résultat » dès la première page lue, même quand un filtre de ce côté (`image`) n'a rien gardé. L'éditeur dit qu'il lit tant qu'une page est en route ou que sa lecture automatique n'est pas finie (`useAutomaticPulls` répond si une lecture est due), puis qu'il en reste à lire, avec **Lire la suite** (`assets.nothingYet`). Sous une liste trop courte pour défiler, le même bouton vient en pied de liste : la lecture automatique s'arrête après quatre pages, chacune coûtant du quota. _comportement_
- **Téléchargement sans bandeau** (décidé par l'auteur, 7 novembre 2026) — ADS montre une ligne par téléchargement au-dessus de ses fichiers ; ici elle poussait le panneau vers le bas. La tuile montre le téléchargement, et une erreur passe par une notification. Le bandeau reste pour les fichiers importés depuis le disque, où il permet d'annuler la file. _comportement_
- **Onglet d'aperçu des modèles** (décidé par l'auteur, 7 novembre 2026) — ADS montre un modèle dans son dossier ; ici un double-clic sur un modèle de « Ma bibliothèque » l'ouvre dans un onglet, seul sur un sol, et le compile d'abord si besoin (`ModelDocument`). Il ne rejoint pas la scène. _comportement_
- **Fichier supprimé, onglet fermé** (décidé par l'auteur, 7 novembre 2026) — ADS garde l'onglet d'un document dont le fichier est parti ; ici il se ferme avec le fichier, ses modifications non enregistrées aussi. Restaurer le fichier ne rouvre pas l'onglet. _comportement_
- **Page d'interface sur damier** (décidé par l'auteur, 7 novembre 2026) — le fond de la page montre la transparence, comme l'éditeur d'image, et son tour a le fond des panneaux. La barre d'outils flotte dans le coin, comme dans les autres documents. _visible_
- **Choix remis à zéro** (décidé par l'auteur, 7 novembre 2026) — ADS garde les assets choisis quand la recherche ou le filtre change ; l'éditeur les oublie, pour qu'un bouton « Télécharger 5 assets » ne porte pas sur des assets qu'on ne voit plus. _comportement_
- **Modèle ouvert comme personnage** (demandé par l'auteur, 7 novembre 2026) — comme ADS, un modèle s'ouvre dans l'onglet Personnage. Le moteur ne dessinant que du compilé, un onglet d'attente le précède le temps de la compilation et lui cède sa place, sans que les panneaux bougent. Détails commence par ce dont le modèle est fait, à la manière de `CharacterInspectorModel` d'ADS, mais sans ses dimensions tant que la boîte du moteur est fausse (`ecarts-moteur.md`), et sans changer ses matériaux : lecture seule pour l'instant. Les mouvements se choisissent dans une popup sous « Ajouter un mouvement », comme le `CharacterMotionPicker` d'ADS, avec le `CategoryPanel` de Placer des acteurs : un double-clic essaie le mouvement, là où ADS le fait d'un clic. _manque_
- **Fenêtre Animation** (demandée par l'auteur, 7 novembre 2026) — tout ce qui touche aux mouvements est au même endroit, plus dans Détails : la liste à gauche, où un clic fait jouer (dans ADS, un menu sous un bouton), le personnage au milieu, l'adaptation au squelette à droite. Elle emprunte le canvas de l'onglet plutôt que d'ouvrir un second monde (il mettait dix secondes à charger et faisait parfois perdre la carte graphique) : une seule vue donc, sans le squelette source à côté. _manque_
- **Onglet d'un modèle sur damier** (demandé par l'auteur, 8 novembre 2026) — sous la vue 3D de l'onglet Personnage et de la fenêtre Animation, le damier de transparence (`TRANSPARENCY_CHECKER`), comme l'éditeur d'image, au lieu du noir. L'image du moteur est opaque et le couvre : il ne se voit que là où rien n'est dessiné, l'onglet dont la fenêtre Animation a emprunté le canvas, ou une vue avant sa première image. _visible_
- **Compilation suivie dans l'onglet d'attente** (demandé par l'auteur, 8 novembre 2026) — l'onglet d'un modèle qui compile dit son étape (lecture, envoi au pont MCP, file d'attente, compilation, écriture) et, quand elle se mesure, sa barre et son pourcentage sous la phrase (`EmptyState`, `progress`). Les chiffres sont ceux de la fenêtre Compilation (`stepProgress`) : les fichiers lus, envoyés ou écrits, et pendant la compilation la part que le compilateur annonce (`ratio` de ses évènements `progress`). La file d'attente n'a pas de barre : rien ne la mesure. _visible_
- **Onglet flottant, une vraie fenêtre** (décidé par l'auteur, 7 novembre 2026) — un onglet sorti du centre garde les angles arrondis et le gris foncé du header. Seul dans sa fenêtre, il en devient le titre sur toute la largeur : on déplace la fenêtre en le tirant, Maj + tirer le remet dans le dock, et son menu et son double-clic ne répondent plus. À plusieurs, les onglets restent des onglets. _comportement_
- **Centre et canvas redimensionnés ensemble** (demandé par l'auteur, 7 novembre 2026) — les onglets et le canvas suivent le centre à la même image, là où Dockview a deux images de retard ; le temps que le moteur redessine, l'ancienne image est recadrée, pas déformée. _comportement_
- **Onglet qui change à la fin du clic** (décidé par l'auteur, 7 novembre 2026) — ADS fait passer un onglet devant dès l'appui ; l'éditeur le fait à la fin du clic. Un glissement ne change rien avant de déposer l'onglet, qui passe alors devant : ni le contenu ni les panneaux ne bougent sous le geste. Les panneaux suivent au même instant que le contenu. S'ils déplacent l'onglet, un second clic au même endroit, dans le délai d'un double-clic, le renomme quand même et ne touche pas à ce qui a pris sa place. _comportement_
- **Un téléchargement à la fois** — ADS grise le menu pendant un transfert ; l'éditeur met le suivant en file. _comportement_
- **Bouton « Télécharger » dans la barre** (voulu par l'auteur, 6 novembre 2026) — `ed:features/cloud/LibraryBar.tsx` / ADS n'offre le téléchargement que par le menu (`LibraryAsset`) et le double-clic : un nouveau venu doit voir comment faire entrer un asset. En fin de ligne avant ✕ (règle 7), `ToolButton` grisé avec sa raison tant que rien n'est choisi (règle 9), sa bulle dit où vont les fichiers ; il appelle `cloud.pull`. _visible_
- **Déjà là : rien n'est réécrit** (voulu par l'auteur, 6 novembre 2026) — ADS se souvient par la ligne du catalogue (`remoteAssetId`, `SyncStatus`) et rafraîchit le fichier en place ; l'éditeur n'écrase jamais un fichier que la personne a pu modifier : un second téléchargement n'écrit rien et dit « Déjà dans le projet ». Il se souvient dans `.index/remote-assets.json` (identifiant → chemin), suivi aux déplacements. Les états `to-pull`, `conflict`, `other-account` ne sont pas portés. Un projet exporté en zip perd l'index (`.index/` n'y va pas). _comportement_
- **Vignettes** — un film ou un modèle sans vignette garde son glyphe (`cloudPreviewUrl`) ; ADS retombe sur le fichier lui-même, qu'une image ne sait pas dessiner. Le glyphe est celui du Navigateur de contenu (`KIND_ICON`), pas celui des espaces d'ADS. _subtil_
- **Glisser** — porté d'ADS (`startLibraryDrag`, `droppedAsset`) : une vignette vole sous les mêmes types qu'un fichier du projet, sa sorte comprise (un ciel est une image), plus une marque « bibliothèque » ; la cible l'accepte comme un fichier et l'asset est téléchargé au dépôt par `cloud.pull`, dans la même bande, puis utilisé là par les mêmes actions qu'un fichier du projet. Un asset déjà dans le projet utilise ce fichier. Lâché sur un dossier du Navigateur de contenu, il y est téléchargé (`landAssetIn`) ; sur une collection, il est téléchargé à sa place habituelle puis ajouté à la collection. Écarts : dans la vue, un modèle est placé une fois compilé (la scène de l'éditeur ne lit pas un `.glb` brut), là où le pointeur l'a lâché — la même règle vaut pour un `.glb` du projet glissé depuis le Navigateur de contenu ; un asset déjà dans le projet, lâché sur un dossier, n'est pas déplacé (ADS le déplace) : rien de ce que la personne a rangé ne bouge. _comportement_
- **Refus** — la phrase d'ADS (« Votre bibliothèque n'a pas répondu. ») suivie de la raison (`errors.*`), Réessayer, et Configurer les identifiants quand la clé est en cause. Sans clé, une phrase propre à la bibliothèque, demandée par l'auteur : `assets.noKey` au lieu de `generation.noCredentials` (« … pour voir vos modèles »). Une limite de requêtes dit `errors.rateLimited`, partagé avec les générations et réécrit : « Le service a refusé : trop de requêtes avec cette clé. Attendez une minute, puis réessayez. » — la phrase d'ADS (« Nouvelle tentative en cours… ») est fausse une fois les nouvelles tentatives épuisées, seul cas où l'éditeur l'affiche. _subtil_
- **Trop tard pour annuler** — `ed:shared/domain/job.ts` (`Job.landing`), `ed:features/generation/components/JobRow/JobRow.tsx` / ADS n'a pas d'étape où les fichiers d'une génération finie se rangent : l'éditeur la garde (un projet fermé entre-temps, des fichiers déjà là qui n'attendent plus que leur ligne d'index). Le bouton Annuler y est grisé et sa bulle dit `jobs.cancelTooLate` ; `job.cancelCloudGeneration` refuse avec la même raison. `Job.cancellable` et `jobs.cancelRefused` restent ceux d'ADS, pour un service qui n'arrête pas une génération commencée (aucun dans l'éditeur aujourd'hui). _comportement_
- **`.exr` n'est pas une image** — `ed:model/project.ts` (`IMAGE_EXTENSIONS`) / `ads:shared/domain/fileRole.ts:63` (`'.exr': 'image'`) : ADS décode l'EXR jusque dans ses textures (`textureCache.ts`) ; l'éditeur charge les textures par `createImageBitmap`, qui ne lit pas l'EXR, et ses cartes de relief sont des `.exr` — classé image, il casserait les emplacements de texture. Un ciel l'accepte par sa propre règle (`isSkyPicture` : action, « Envoyer vers », double-clic sous `Skyboxes/`), mais les listes de choix et les dépôts, filtrés par sorte, ne le montrent pas. À faire : un décodage EXR sur le chemin des textures, puis `.exr` image comme dans ADS. _comportement_
- **Type d'un asset** — `ed:shared/domain/cloudAsset.ts` (`assetTypeOfRemote`) / ADS lit `metadata.type` avant le `kind` déclaré : l'éditeur écarte d'abord un `kind` qui n'est pas un média (json, texte, document), sans quoi la sortie json d'un job 3D serait rangée comme une maille et demandée en glb. Une maille est toujours demandée en glb, à la génération comme au téléchargement (comme `downloadFormatOf`) : Voxel Crafter répond un fichier MagicaVoxel sans type. _subtil_
- **Nom du fichier** — les mots de la personne (le prompt gardé sur le job), sinon ceux de l'asset (son nom sans sa propre extension, sinon son prompt), sinon le nom lisible du modèle ; un identifiant `asset_…` n'est jamais un nom. Un seul fichier n'est pas numéroté. _subtil_
- **Compte en pied** — « N assets » est dans le pied du navigateur, pas dans la barre de titre (`AssetBrowserActions`), où la barre de recherche est. _subtil_

### Bibliothèque de modèles (écarts assumés, demandés par l'auteur le 6 novembre 2026)

- **Ligne des modèles** — `ed:features/document/NewDocument/NewDocumentTemplateField.tsx` / `ads:…/NewDocumentTemplates.tsx` — la ligne d'ADS est gardée, ramenée aux essentiels du type, plus une tuile « Voir plus ». L'arborescence des dossiers garde sa hauteur, qui est la raison de la ligne unique d'ADS. _voulu_
- **Fenêtre et panneau Bibliothèque** — `ed:features/library/*` / ADS n'a pas d'équivalent — composés des pièces partagées (`ModalWindow`, `WindowNav`, `CollectionBar`, `PropertySectionHead`, `NewDocumentTemplateTile`). _voulu_

### Ciel (`ed:features/skybox/*`, écarts assumés, 6 novembre 2026)

Le document, ses sections, ses plages, sa barre et ses textes sont ceux d'ADS, et le fichier est le même `.gltf`. Ce qui diffère :

- **Une vidéo à 360° comme source**, demandée par l'auteur ; ADS ne prend que des images. Elle passe par `LinkField` plutôt que par `PictureField` ; la liste, le dépôt et le sélecteur prennent les images et les vidéos (`SKY_SOURCE_KINDS`), une vidéo y montrant sa première image.
- **Image dans le ciel physique** (demandée par l'auteur, 7 novembre 2026) — `ed:model/skyParts.ts` (`withSkyParts`, `physicalSkyOn`), `ed:features/details/backdrop.ts` (`backdropOf`, `backdropPatch`) / `ads:features/scene/components/Environment/Choice/EnvironmentChoice.tsx:55,76` : choisir une image ou un ciel dans l'emplacement change toujours la sorte d'environnement (studio → skybox), ADS n'ayant pas de ciel physique. Dans l'éditeur, une image choisie sous le Ciel physique se place derrière ses nuages et son brouillard, sans éteindre aucune partie, et le Fond reste Ciel physique ; sous Couleur, ou en choisissant Skybox dans le Fond, elle reste seule, l'air, le soleil, le brouillard et les nuages éteints et rendus au retour. _comportement_
- **Sorte `video`** (6 novembre 2026) : celle d'ADS (`fileRole.ts` : `.mp4`, `.webm`, `.mov`, `.mkv`, `.avi`, `.m4v`), rangée dans `Video`, son glyphe et son encre. Écart : un `.webm` qui n'a que du son continue de jouer là où une scène ou un script le nomme (`isSoundPath`) ; ADS n'a pas ce cas.
- **Dossier et fichiers `Sequences`** (décision de l'auteur, 6 novembre 2026) : ils portaient le glyphe et l'encre de la vidéo d'ADS, que les vidéos ont repris. Ils ont désormais les leurs : `mdiMovieOpenOutline`, le glyphe « cinématique » d'ADS (son modèle de scène Cinématique et son rendu de film ; une séquence part du modèle Cinématique), et un violet propre, `--color-domain-sequences` (`#d4b4fd` sombre, `#2c0066` clair), cherché sous les règles de `domainTokens.test.ts` : 3:1 sur les trois fonds, une ligne choisie et l'emblème d'un dossier teinté, au moins 9 d'écart OKLab avec les quatorze autres encres, 4,5 en protanopie et en deutéranopie, dans les deux thèmes. ADS n'a pas de séquence.
- **Double-clic sur une vidéo** : ADS l'ouvre dans son montage, que l'éditeur n'a pas ; elle s'ouvre dans l'onglet de la visionneuse d'image, avec le lecteur du navigateur (`<video controls>`). Une image ou une vidéo que le navigateur ne sait pas montrer le dit dans l'onglet.
- **Image rangée sous `Skyboxes/`** : ADS la classe `skybox` (`filingTypeOf`) et l'ouvre dans son espace Skybox ; l'éditeur, qui n'a pas de catalogue, l'ouvre dans le ciel qui l'accroche, ou crée ce ciel (`skybox.openPicture`). Les faces d'un export (`_Rt`, `_Lf`…) restent des images.
- **« Envoyer vers »** (`assetMenu.ts`) : portés, dans l'ordre d'ADS, « Utiliser comme ciel » (`skyboxes.source`) et « Utiliser comme couleur de base » (`materials.channel`), plus « Ouvrir comme ciel » ou « Afficher l'image ». Écart de la couleur de base, voulu par l'auteur : ADS remplit le canal de couleur de base du document de matière ouvert ; l'éditeur pose l'image comme `map` de la matière propre des maillages sélectionnés dans la scène (`level.updateActor`, un pas d'annulation). La ligne est grisée, en disant pourquoi, sans sélection, sans maillage dans la sélection, ou quand le maillage porte une matière de fichier (`.mtlx`). Son texte d'aide n'est pas celui d'ADS, qui parle d'ouvrir un document de matière. Manquent toujours : calque d'image (`image.layer`, l'éditeur n'a pas d'éditeur d'image), clip de montage (`video.clip`), « Modifier l'image ».
- **Fin d'une génération** : la ligne de la tâche dit où ses fichiers sont rangés et offre de les montrer (`JobRowDetail`) ; ADS n'a pas cette ligne. La barre d'état garde les générations réussies (« N générations terminées ») ; ADS ne montre que celles en cours et les échecs.
- **Pas de three.js** : le rendu passe par le moteur (`skyboxStage.ts`, `runtime/sky/`).
- **Une génération n'atterrit pas seule dans le ciel** : l'auteur a décidé que les fichiers générés sont seulement rangés. Une image accrochée à la main remplace la provenance comme dans ADS, mais l'éditeur ne garde que le modèle : ni prompt ni graine (`skybox.setSource`).
- **Un ciel se reconnaît à son dossier**, pas à l'en-tête du fichier : `assetKindOf` ne lit qu'un chemin. Hors du dossier du rôle `skyboxes`, un `.gltf` est un modèle, et `skybox.create` refuse d'y écrire. ADS range un ciel où l'on veut et lit `documentKind` dans le fichier.
- **La source est nommée par le seul lien du nœud Horizon** : l'état dans `extras` ne porte pas de `source`, puisque l'éditeur n'a pas d'identifiant de catalogue. ADS relit le lien. `asset.generator` vaut `Trillion3D Editor`.
- **Bulles** : chaque curseur explique ce qu'il règle (règle du projet) ; ceux d'ADS n'en ont pas tous.
- **Export** : **Fichier › Exporter le ciel** écrit dans le projet, dans un nouveau dossier `Skyboxes/<nom>/` (`<nom> 2`… sans jamais écraser) ; ADS demande un dossier, ce que l'éditeur n'a pas à faire pour un agent. La progression et l'arrêt sont ceux d'ADS (`TasksStatus`, porté ; `startTask` et `waitForTask` à la place de `runTask`, pour qu'un agent attende un export par son numéro avec `task.wait`, ce qu'ADS n'offre pas) ; la fin est dite par une notification qui offre d'afficher les fichiers (`announce`, `reveal` du journal), là où ADS laisse le dialogue natif et le journal parler. Écart voulu par l'auteur (6 novembre 2026) : qu'on voie tout de suite où les fichiers sont allés. **Pas de modèle de départ** dans la fenêtre « Nouveau », comme ADS, donc pas d'entrée dans la Bibliothèque de modèles.

## 15. Document GUI (`ed:features/gui/*`)

ISO : `GuiSelectionFrame.tsx`, `guiTools.ts`, le JSX de `GuiStage` (`bg-chassis relative min-h-0 flex-1 overflow-hidden`), la barre `Toolbar`, les chaînes `guiTools.*`.

- **[comportement] Clic droit ne sélectionne plus** — `ed:features/gui/GuiStage.tsx:175` `if (event.button !== 0) return` / `ads:features/gui/components/Gui/GuiStage.tsx:109` `if (event.button === 1) return`. _comportement_
- **[comportement] Raccourcis hors registre** — `ed:GuiDocument.tsx:45-56,97-111` (`chordAction` en dur : ⌘S, ⌘D, ⌘Y, Suppr, Échap ; pas de scope `gui` dans `ed:shared/domain/commandTypes.ts:11`) / `ads:…/Gui/Document/GuiDocument.tsx:61` `useShortcuts({scope:'gui'})` + `gui.undo`/`gui.redo` (`commandOtherRegistry.ts:86-99`). _comportement_
- **[visible] Chargement et document absent** — `ed:GuiDocument.tsx:113-120` (`Spinner` + `gui.loading` ; `EmptyState mdiFileAlertOutline` + `gui.missing`) / `ads:…/Documents/DocumentsGuard.tsx:15-17` (`DocumentsMessage mdiFileOutline`, « Chargement… », « Ce document n’est plus ouvert. »). _visible_
- **[visible] Racine de GuiDetails** — `ed:GuiDetails.tsx:61,741` `flex h-full min-h-0 flex-col overflow-y-auto pb-4` / `PANEL_SCROLL` (`… overflow-y-auto pe-2`, `ads:…/Inspector/Inspector.tsx:15`). _visible_
- **[visible] En-tête de GuiDetails** — `ed:GuiDetails.tsx:62-84,742-748` (`flex items-center gap-2 px-3 py-2`, icône 18 `text-domain-3d`, nom `text-body font-semibold`, Dupliquer/Supprimer) / ADS : pas d'en-tête (sections seulement) — suivre ce que l'agent Détails décide pour `Details.tsx`. _visible_
- **[visible] Lignes de liaison faites main** — `ed:GuiDetails.tsx:685-716` (`flex items-center gap-2 px-3 py-1`, nom `text-muted text-tiny w-16`, valeur `text-body … font-mono`, dans `PROPERTY_BODY` qui a déjà `px-2` : 20 px de retrait) / `PropertyLine root="div"` + bouton en `actions`, `text-tiny`. _visible_
- **[subtil] Infobulles = libellé** — `ed:GuiDetails.tsx:65-78,692-724` (Dupliquer, Supprimer, Délier, Lier sans `description`). _subtil_
- **[subtil] Note de sélection multiple** — `ed:GuiDetails.tsx:86` `px-3` dans un panneau `px-2` ; absente d'ADS. _subtil_

## 16. Éditeur de code (`ed:features/code/*`)

Référence : `ads:features/code/components/ScriptDocument.tsx`, `ads:engines/code/CodeEditor.ts`.

- **[visible] Barre d'état propre au document** — `ed:features/code/CodeDocument.tsx:33-42` (`bg-panel text-muted text-tiny border-border flex h-6 … border-t px-3` : chemin, « Non enregistré », erreurs, Ln/Col, langage) / ADS : aucune (`ScriptDocument.tsx:83`) — supprimer ; « modifié » → `*` de l'onglet ; erreurs → panneau Problems (`ads:features/code/components/Problems.tsx`). _visible_
- **[visible] Thème Monaco** — `ed:features/code/monacoSetup.ts:49-55` (+ `editorCursor.foreground`, `editor.selectionBackground` accent 35 %, `editorWidget.background`, `editorWidget.border` ; filtre `hex()` `:36-39`) / `ads:engines/code/CodeEditor.ts:195-202` (six couleurs) — retirer les quatre et le filtre. _visible_
- **[visible] Options** — `ed:useCodeEditor.ts:79-90` (`fontSize: 13`, `fixedOverflowWidgets: true` ; sans `hideCursorInOverviewRuler`, `fontLigatures`) / `ads:CodeEditor.ts:47-61` (taille Monaco par défaut, 12 px sur macOS) — recopier le bloc ADS. _visible_
- **[subtil] Racine** — `ed:CodeDocument.tsx:24-26` (`bg-surface flex h-full flex-col` > `relative min-h-0 flex-1` > `absolute inset-0`) / `ScriptDocument.tsx:83` (`relative h-full min-h-0 w-full`, `data-sc="section:code.editor"`). _subtil_
- **[visible] Chargement et échec** — `ed:CodeDocument.tsx:18-31` (`Spinner` + `code.loading` ; `mdiFileAlertOutline` + `code.missing`, qui confond fichier absent et Monaco absent) / ADS : rien en chargement ; `mdiCodeBraces` + « L’éditeur n’a pas pu se charger. ». _visible_
- **[comportement] Bibliothèques de types** — `ed:monacoSetup.ts:78` `['es2022','dom']` / `ads:CodeEditor.ts:260` `['es2020']` (un script qui touche `document` est vert ici, rouge dans ADS). _comportement_
- **[comportement] Problèmes** — `ed:useCodeEditor.ts:99-104` (erreurs seulement, comptées) / `ads:CodeEditor.ts:159-170` (erreurs et avertissements, cliquables). _comportement_

## 17. Document image, mode Jeu, cadre du niveau

- **[visible] Damier de l'image** — `ed:features/content/ImageDocument.tsx:14-18,75` (`repeating-conic-gradient(var(--color-elevated) 0 25%, var(--color-surface) 0 50%)` inline sur l'`<img>`, fond `bg-panel`) / `ads:features/image/components/ImageDocument/ImageDocument.tsx:73-76`, `ImageDocumentView.tsx:67` (`bg-[length:16px_16px] bg-[image:repeating-conic-gradient(var(--color-chassis)_0_25%,var(--color-panel)_0_50%)]` sur toute la toile). _visible_
- **[visible] Zoom de l'image** — `ed:ImageDocument.tsx:105-109` (pastille passive `bg-chassis/75 text-muted text-tiny … end-2 bottom-2 rounded-(--radius-sc-sm) px-2 py-1`) / `ads:features/image/components/ZoomBar.tsx:36-77` (`bg-surface border-border absolute right-2 bottom-2 flex items-center gap-0.5 rounded-(--radius-sc-md) border p-0.5`, −, % cliquable, +, Ajuster, ⌘- ⌘= ⌘1 ⌘0) — porter `ZoomBar` ; taille et poids en `VIEWPORT_READOUT` s'ils restent. _visible_
- **[visible] Barres de défilement natives** — `ed:ImageDocument.tsx:76` `h-full overflow-auto` (barres horizontale et verticale dès qu'on zoome) / `relative min-w-0 flex-1 overflow-hidden` + déplacement à la molette. _visible_
- **[comportement] Molette** — `ed:ImageDocument.tsx:53-59` (molette = zoom ×1,15, 0,05–32) / `ads:engines/canvas/CanvasInput.ts:157-172` (molette = déplacement, ⌘/Ctrl ou pincement = zoom par paliers, 0,02–64). _comportement_
- **[visible] Pastille d'aide du jeu** — `ed:features/play/PlayOverlay.tsx:51` (`bg-panel/90 text-muted text-tiny … bottom-3 left-1/2 rounded-(--radius-sc-lg) px-3 py-1.5 whitespace-nowrap shadow-lg backdrop-blur`, permanente) / `ads:…/Scene/SceneNavigationHint.tsx:16,40,60-69` (`cn(VIEWPORT_READOUT,'bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-3')`, `<kbd className="text-text">`, disparaît après 6 s). _visible_
- **[visible] Démarrage et échec du jeu** — `ed:PlayOverlay.tsx:31-41` (`Spinner` + `<p text-body>` en double ; échec `<p text-danger text-body>`) / `ads:features/game/components/GameWindow/GameWindow.tsx:101-105` (`EmptyState mdiGamepadVariantOutline`). _visible_
- **[visible] Tiroir de débogage absent** — / `ads:…/GameWindow/GameWindowDebug.tsx:23-69` (`ToolButton mdiBugOutline` `bottom-2 left-2`, tiroir `cn(VIEWPORT_READOUT,'static max-w-96 space-y-2 tabular-nums')`). _visible_
- **[subtil] Vocabulaire** — « jeu » (`play.view` « Vue du jeu ») / ADS « partie » (`game.window.title`). _subtil_
- Cadre du niveau — **en cours (agent viewport)**, constats à lui transmettre : cadre pointillé de dépôt (`ed:features/viewport/LevelDocument.tsx:79-84` `border-accent … border-2 border-dashed` / ADS `AssetDropTarget outlined={false}`, aucun cadre) ; clignotement du survol (`:40`, `onDragLeave` sans `relatedTarget`) ; message de démarrage en mise en page propre et « Erreur » sans explication (`:64-78` / `EmptyState`) ; barre d'outils masquée en jeu (`:61` / `SceneDocument.tsx:300` toujours montée) ; compteurs (`SceneCounters.tsx:58-72`, `VIEWPORT_READOUT bottom-2 left-2`) remplacés par le panneau stats du moteur ; région `sr-only` de l'état de navigation et `role="region"` « Viewport 3D » absents ; rectangle de sélection (`SceneDocumentMarquee.tsx`), aperçu caméra et vue quadruple absents.

## 18. Transverse

### Garde-fous ADS appliqués aux fonctionnalités de l'éditeur (`ads:components/*.test.ts`)

- **[subtil] `gap-1` interdit** (`spacing.test.ts`) — `ed:features/compile/CompileWindow.tsx:181,348`, `content/FileArea.tsx:158`, `content/FileTile.tsx:46`, `log/OutputLog.tsx:43`, `shell/ProjectBrowser.tsx:27,77` (+ `details/ComponentsSection.tsx:90`, en cours) / ADS : 0 occurrence. _subtil_
- **[visible] Tailles hors échelle** (`text-scale.test.ts`) — `text-[11px]` : `ed:log/OutputLog.tsx:57`, `compile/CompileWindow.tsx:356` ; `fontSize: 13` : `code/useCodeEditor.ts:86` / ADS : 0. _visible_
- **[subtil] Hauteurs en pixels au lieu des jauges** (règle « no pixel where a gauge exists ») — `h-6` : `code/CodeDocument.tsx:33`, `log/OutputLog.tsx:48`, `settings/ProjectSettings.tsx:129`, `shell/StatusBar.tsx:38,107` ; `h-7` : `shell/MenuBar.tsx:46`, `settings/SettingSchemaList.tsx:92` ; `h-8` : `shell/StatusBar.tsx:49`, `shell/ProjectBrowser.tsx:32` ; `h-10` : `shell/Header.tsx` (en cours) — `h-(--sc-control)` ou rien (la densité compacte ne les atteint pas). _subtil_
- **[subtil] Directions physiques** (`no-physical-direction.test.ts`) — `ml-2` (`settings/ShortcutsSettings/ShortcutsSettingsDevices.tsx:42`), `text-right` (`ShortcutsSettingsCamera.tsx:76`), `text-left` (`ShortcutsSettingsNavigationRow.tsx:43`), `left-1` (`play/PlayOverlay.tsx:51`) — `ms-`, `text-end`, `text-start`, `start-`. _subtil_
- **[subtil] `outline-none` sur un conteneur focusable** — `content/FileArea.tsx:113`, `shell/StatusBar.tsx:114`, `play/PlayOverlay.tsx:26` : le focus clavier n'a plus aucun signe — le reporter sur la ligne active (comme `Collection`). _subtil_
- **[subtil] Boutons et champs bruts** — `<button>` écrits à la main dans 15 endroits (`compile/CompileWindow.tsx:346`, `content/Breadcrumb.tsx:35`, `log/OutputLog.tsx:45`, `place/PlaceActors.tsx:63`, `settings/ProjectSettings.tsx:122`, `settings/SettingSchemaList.tsx:50`, `ShortcutsSettingsNavigationRow.tsx:37`, `shell/MenuBar.tsx:37`, `shell/ProjectBrowser.tsx:29,81,132`, `shell/StatusBar.tsx:35,59`…), `<input>` bruts (`settings/SettingSchemaList.tsx:92`, `shell/ProjectBrowser.tsx:156`, `shell/StatusBar.tsx:110`) — chacun est traité dans sa section. _subtil_
- **[subtil] Couleurs hexadécimales dans le code** — `gui/GuiDetails.tsx:216` `'#2a2a2a'`, `settings/SchemaForm.tsx:187` et `SettingSchemaList.tsx:92` `'#ffffff'` (valeurs par défaut de champs : acceptable si ce sont des données, pas un style). _subtil_

### Textes

- **[subtil] Typographie française** — ADS refuse une espace ordinaire avant `: ; ! ? »` et l'apostrophe droite (`ads:../shared/i18n/bundles.test.ts`, `typography.ts`) ; l'éditeur en compte **217** chaînes fr avec espace ordinaire avant ponctuation et **24** avec apostrophe droite (« Rien pour l'instant. », « S'applique à : », « Mode d'affichage »…) / ADS : 0 et 0 — `NO_BREAK_SPACE` et `’` partout ; porter le test `bundlesStyle`. _subtil_
- **[comportement] Langues** — l'éditeur vient de recevoir les 15 dossiers de langue (`ed:i18n/{ar,de,es,…}`) pendant l'audit ; toutes les clés ajoutées par les lots ci-dessous doivent y être reportées (ADS : `known-keys.i18n.test.ts`, `allLanguages.test.ts`). _comportement_
- **[subtil] Clés de collection et de documents absentes** — vérifié : `collection.*`, `documents.close/none/missing…`, `activity.*`, `imageView.*`, `explorer.*`, `content.kind.gui`, `settings.results/sections/sectionHint/modified` absentes de `ed:i18n/fr`. _subtil_
- **[subtil] Prettier** — `ed:i18n/fr/content.json:38-39,63-64` mal indenté ; `log/OutputLog.tsx:31,39,48,54,55`, `place/PlaceActors.tsx:10`, `place/placeItems.ts:1,52,64,89`, `shell/MenuBar.tsx` (une dizaine de lignes), `shell/MenuDropdown.tsx:10,22,23` dépassent 100 colonnes : `pnpm validate` rouge. _subtil_

### Icônes des panneaux (rail)

- **[subtil] Content Browser** `mdiFolderMultipleOutline` (`ed:features/shell/panels.ts:61`) / l'explorateur ADS `mdiFolderOutline` (`ads:helpers/toolRegistry.ts:60` ; `mdiFolderMultipleOutline` y est l'icône des **projets**) ; **Output Log** `mdiTextBoxOutline` / journal ADS `mdiHistory` (`ActivityStatus.tsx:27`) ; **World Settings** `mdiEarth` / ADS n'a pas de panneau équivalent (l'environnement vit dans l'Inspecteur `mdiTuneVariant`). Outliner `mdiFileTreeOutline`, Details `mdiTuneVariant`, Landscape `mdiTerrain` = ADS ✔. _subtil_

### Têtes des panneaux (`ads:Explorer/ExplorerActions.tsx`, `ads:components/CollectionBar`)

- **Règle** — une colonne garde sa ligne de titre au nom, à quelques boutons et à la fermeture, et met sa recherche dans UNE barre dessous : `CollectionBar layout="inline" growSearch display={false}` (recherche qui grandit, filtres en tête, facettes et tri derrière). Une bande du bas, large, met sa barre dans la ligne de titre. Sans recherche, pas de barre. Suivie par Placer des acteurs, Outliner, Détails, Feuillage, Palette (barre dessous), Content Browser, Journal de sortie, Statistiques (ligne de titre).
- **Écarts voulus** — `ed:character/components/CharacterMapping.tsx` met Auto, le filtre « seulement à corriger » et la recherche sur une ligne, là où `ads:RetargetMapping.tsx` empile la recherche au-dessus (même règle que les panneaux). Placer des acteurs donne ses catégories en facette « Catégorie » (une liste, comme la Palette) au lieu d'une rangée d'icônes, et une recherche repart de tous les acteurs comme avant. Détails, Feuillage et Palette prennent le libellé et l'aide de recherche de `CollectionBar` (« Rechercher… », « Filtrer la collection par nom »), copie à l'octet qu'on ne modifie pas.

## 19. En cours — non audité en profondeur

- `ed:features/viewport/ViewportToolbar.tsx` et voisins (agent viewport) : mesuré à 1280 px, la barre déborde du viewport (552 px de contenu pour 423) et « Mode sélection » passe sur deux lignes ; à 820 px, « Éclairé » est coupé. Les constats du cadre du niveau sont au §17.
- `ed:features/shell/Header.tsx` (transport) : cadre et débordement au §3.
- `ed:features/details/*` : seuls `WorldSettings.tsx` et `SchemaForm.tsx` sont audités (§10) ; `GuiDetails` suit la décision prise pour `Details.tsx` (§15).
- Les fichiers bougeaient pendant l'audit (i18n découpé, 15 langues, `TreeFoldButton`, `DetailsActions`) : chaque lot revérifie ses numéros de ligne avant d'éditer.

## 20. Liste de correction par lots

Chaque lot ne touche **que** ses fichiers : deux agents en parallèle ne se marchent pas dessus. Ordre : **lot 0 d'abord** (il crée ce dont les autres ont besoin), puis les lots 1, 2, 4, 5, 6, 7, 8 en parallèle, le lot 3 après le lot 2, le lot 9 en dernier. Règles communes : porter le fichier ADS au lieu de le redessiner ; un lot n'efface pas de clé i18n d'un fichier qu'il ne possède pas (le lot 9 nettoie) ; chaque lot corrige la typographie (`’`, espace insécable avant `: ; ! ? »`) des fichiers JSON qu'il possède ; revérifier les numéros de ligne avant d'éditer.

### Lot 0 — Fondations et ports à l'identique (bloquant, en premier)

Fichiers :

- `package.json`, `pnpm-lock.yaml` : épingler `daisyui@5.7.28`, `dockview-react@8.2.0`, `tailwindcss@4.3.3`, `@tailwindcss/vite@4.3.3`, `tailwind-merge@3.6.0`, `react-tooltip@6.0.8` (§1).
- Nouveaux `ed:hooks/useAppearance.ts` (port de `ads:hooks/useAppearance.ts`), `ed:stores/appearance.ts` (thème, densité, accent, échelle, animations ; persisté), appel dans `ed:App.tsx` (§1).
- `index.html` / `ed:styles/index-extras.css` : la décision « plancher 1280 × 720 » (§1).
- Copies à l'octet depuis `ads:` (imports adaptés seulement) : `ed:components/Collection/*`, `CollectionBar/CollectionBar.tsx`, `FoldRule.tsx`, `FolderCrumbs.tsx`, `MediaTile.tsx`, `LoadableImage.tsx`, `Thumbnail.tsx`, `ProgressBar.tsx`, `ProgressRow.tsx`, `ViewSwitch/ViewSwitch.tsx`, `menuRows.tsx`, `StatusFlyout.tsx`, `WindowChip.tsx`, `WindowNote.tsx`, `WindowTag.tsx`, `WindowFailure.tsx`, `TitleBarSelect.tsx`, `FolderPicker/*`, `AssetDropTarget.tsx`, `LinkField/*` ; `ed:helpers/{collectionState,folderSort,treeExpansion,relativeTime}.ts` ; `ed:hooks/{useGrid,useReachEnd,useLoadable,useExternalDropFrame,useCommittedText,useBytes,useClippedTabs,useDocumentModified}.ts` ; `ed:stores/treeFolds.ts` ; `ed:features/shell/NoProject.tsx` (branché sur `COMMANDS`).
- Textes de ces composants, **copiés d'ADS dans les 17 langues** (ADS les a déjà traduits) : nouveaux `ed:i18n/*/collection.json`, `explorer.json`, `activity.json`, `imageView.json` ; ajout des clés ADS `documents.*` (onglets, centre vide, nouveau document) dans `documents.json`, `commands.gui.*`/`commands.canvas.*` dans `shortcuts.json`, `units.*` dans `common.json` ; enregistrement dans chaque `ed:i18n/*/index.ts`.

### Lot 1 — Coquille (§3)

Fichiers : `ed:features/shell/Shell.tsx`, nouveaux `ShellPanelButton.tsx`, `ShellPanelBody.tsx`, `ShellPanelActions.tsx`, `Footer.tsx` ; `StatusBar.tsx`, `MenuBar.tsx`, `menus.ts`, `menuRunner.ts`, `panels.ts` ; suppression de `MenuDropdown.tsx` ; `ed:i18n/*/menus.json`, `common.json`.
Contenu : rails 36 px, `dropFocus`, `theme="dark"` retiré, corps et actions de panneau ADS, table des actions d'en-tête (`outliner` → `OutlinerActions` du lot 5, `world` → `DetailsActions`), `Footer` + `STATUS_BUTTON` + icônes 12 + infobulles, champ Cmd en `Input`, indicateur IA en `StatusFlyout`, menus en `TITLE_BAR_GHOST` + clavier + aides ; en dernier, monter ce que livrent les lots 6 (`ActivityToasts`, `ActivityStatus`) et 4 (retrait de `FileDropOverlay` si l'auteur le valide), et l'entrée « Licences » du menu Aide (commande du lot 2).

### Lot 2 — Fenêtres et Réglages (§11, §12)

Fichiers : `ed:components/ModalWindow.tsx` ; `ed:features/shell/{Dialog.tsx, Dialogs.tsx, dialogStore.ts, commands.ts}` ; nouveau `ed:features/shell/LicencesWindow.tsx` ; `ed:features/settings/**` **sauf** `SchemaForm.tsx` ; nouveaux `ed:features/settings/SettingsWindow/{SettingsWindowDraftBar, SettingsWindowNavigationEntry, SettingsWindowSearchResults, SettingsWindowResultRow}.tsx`, `McpSettings.tsx`, `AppearanceSettings.tsx` (sur le store du lot 0), `ed:components/Setting/{SettingActionLine, SettingRowColorControl, SettingRowTextControl}.tsx`, `ed:stores/settingsDraft.ts` ; `ed:i18n/*/settings.json`, `shortcuts.json`.
Contenu : `ModalWindow` = cadre + `WindowShell` (taille en paramètre, colonne facultative, fermeture `WindowIconButton`, pas de clic extérieur, piège à focus, z sous `TooltipHost`) ; `Dialog` d'ADS ; boutons `WindowButton` ; Annuler par défaut ; pile entière ; À propos complet ; MCP en page des Réglages ; brouillon Appliquer/Annuler/OK ; clés manquantes ; recherche sur toutes les pages ; pages Apparence, Vue 3D, Périphériques, Raccourcis séparées.

### Lot 3 — Compilation, Projets, Nouveau document (§13, §14) — après le lot 2

Fichiers : `ed:features/compile/*` ; `ed:features/shell/ProjectBrowser.tsx` ; nouveau `ed:features/shell/ProjectSelect.tsx` (monté ensuite par l'agent de l'en-tête) ; nouveaux `ed:features/document/NewDocument/*` (port de `ads:features/document/components/NewDocument/*`, avec `NewDocumentTemplateTile` déplacé) ; suppression de `ed:features/gui/NewGuiDialog.tsx` ; `ed:project/projects.ts` ; `ed:i18n/*/export.json`, `project.json`.

### Lot 4 — Content Browser (§6)

Fichiers : `ed:features/content/*` **sauf** `ImageDocument.tsx` ; nouveaux `ed:features/content/{EntryCard, EntryRow, FolderNav, ExplorerEmptyState}.tsx`, `folderWalk.ts`, `ImportProgress/*` ; suppression de `ContentBar.tsx`, `useWideLayout.ts`, `FileTile.tsx`, `FileListRow.tsx`, `Breadcrumb.tsx` (et `FileDropOverlay.tsx` si l'auteur valide) ; `ed:i18n/*/content.json`.
Décision de l'auteur avant de commencer : volet de dossiers permanent (l'éditeur de référence) ou volet unique (ADS).

### Lot 5 — Outliner et Place Actors (§5, §8)

Fichiers : `ed:features/outliner/*` (nouveaux `OutlinerRow.tsx`, `outlinerMenu.ts`, `OutlinerActions.tsx`) ; `ed:features/place/*` ; `ed:features/level/actions.ts` (`level.reorder`, `level.group`, duplication sur place) ; `ed:features/gui/GuiPanels.tsx` ; `ed:i18n/*/panels.json`, `actions.json`.
À coordonner : `actorIcons.ts` est lu par `Details` et `placeItems.ts` par la barre du viewport (agents en cours).

### Lot 6 — Output Log et notifications (§7)

Fichiers : `ed:features/log/*` (nouveaux `ActivityList.tsx`, `ActivityListRow.tsx`, `ActivityListMessage.tsx`, `ActivityListFilterMenu.tsx`, `activityLevels.ts`, `ActivityToasts.tsx`, `ActivityStatus.tsx`) ; `ed:stores/editor.ts` (`LogEntry` avec `detail` et `topic`, niveau `warn`, plus récent en tête). Le lot 1 monte `ActivityToasts` et `ActivityStatus`.

### Lot 7 — Centre et documents (§4, §15, §16, §17)

Fichiers : `ed:features/shell/{DocumentArea.tsx, documents.ts}`, nouveaux `ed:features/shell/Document/{DocumentTab, DocumentOverflow}.tsx`, `documentTabMenu.ts`, `closeTab.ts`, `ed:features/shell/Documents/{DocumentsIdle, DocumentsMessage, DocumentsGuard}.tsx` ; `ed:features/gui/{GuiDocument, GuiStage, GuiDetails}.tsx` ; `ed:features/code/*` (+ `Problems.tsx`) ; `ed:features/content/ImageDocument.tsx` + nouveau `ed:features/image/ZoomBar.tsx` ; `ed:features/play/PlayOverlay.tsx` + nouveau `PlayDebug.tsx` ; `ed:engines/canvas/viewport.ts` (exports) ; `ed:shared/domain/{commandTypes, commandRegistry}.ts` (scope `gui`, `canvas.zoom*`) ; `ed:i18n/*/documents.json`, `gui.json`, `code.json`, `play.json`.
À transmettre à l'agent viewport : les constats du cadre du niveau (§17).

### Lot 8 — Landscape et World Settings (§9, §10) — après l'agent Détails

Fichiers : `ed:features/landscape/*` ; `ed:features/details/WorldSettings.tsx` ; `ed:features/settings/SchemaForm.tsx` ; `ed:i18n/*/landscape.json`, `engineFields.json`, et dans `details.json` seulement `details.settings.*`.

### Lot 9 — Finition (en dernier)

Fichiers : tous les `ed:i18n/*/*.json` (typographie restante, clés mortes `log.*`, `help.mcp.*`, `content.column.*`, report des nouvelles clés dans les 15 langues), nouveau test `ed:shared/i18n/bundlesStyle.test.ts` (port d'ADS), `pnpm validate` (prettier).

### Décisions à demander à l'auteur

1. Plancher de fenêtre 1280 × 720 (comme ADS) ou mise en page garantie sous 1280 (§1).
2. Volet de dossiers permanent du Content Browser (§6).
3. Titre « Paramètres du projet » (l'éditeur de référence) ou « Réglages » (ADS) ; brouillon Appliquer/Annuler/OK dans les Réglages (§12).
4. Les modifications de composants partagés faites par les agents Détails et viewport (`hint` sur la ligne, `ToggleMenu.disabled`, `DescriptorSection` sans `gesture`) : les remonter dans ADS ou les annuler (§2).
5. Garder ou non : bouton « + » en tête du rail (§3), calque de dépôt plein écran (§6), Entrée qui cadre dans l'Outliner (§5), recherche de l'Output Log (§7), sections Générer/Terrain du Landscape (§9).

## 21. Génération par IA cloud (`ed:features/generation/*`, `ed:services/provider/*`)

Porté d'ADS : le moteur des générations (`jobManager*`, file, parallélisme, reprise après
fermeture), le catalogue Scenario (`modelRegistry*`, `modelCatalog`, `schema`), le devis
(`cost`), le forfait (`plan`), le limiteur de requêtes, les panneaux `Generator` (opération,
modèle, sources, progression, formulaire du modèle), `JobsStatus`/`Jobs`/`JobRow` dans la barre
d'état, `DynamicForm`, `ModelPicker` et la section des clés API. Les textes viennent d'ADS
(`pnpm i18n:assemble` reprend ses traductions).

Écarts assumés :

- **[comportement] Famille choisie dans le panneau** — ADS la lit sur l'espace de travail
  (image, scène, ciel) ; l'éditeur n'a qu'un niveau, d'où la ligne **Famille** en tête du panneau.
- **[demande de l'auteur] Champs du formulaire de modèle et des clés API** — ces formulaires
  utilisent les champs de l'éditeur (`TextField`, `NumberField`, `ToggleField`, `ColorField`,
  `SelectField`, `TextArea`, `LinkField`), là où ADS passe par ses primitives et `AssetDropField`.
- **[comportement] Rien de local** — pas de modèles de la machine (Ollama, llama.cpp, Python),
  donc ni téléchargement de poids ni filtre « Local / Installé ».
- **[comportement] Clés dans le navigateur** — ADS les chiffre par le trousseau du système ; une
  page n'en a pas : IndexedDB, hors projet. Les phrases d'ADS qui parlent du trousseau sont
  réécrites (`auth.explanation`, `accounts.addHint`, `accounts.removeHint`,
  `settings.accountDescription`).
- **[comportement] Section « Clés API » à la racine des réglages** — ADS la range sous « Modèles
  d'IA », page des rôles locaux et cloud que l'éditeur n'a pas.
- **[demande de l'auteur] Retouches d'image** — _Décision changée le 9 novembre 2026, à la demande
  de l'auteur._ Jusque-là l'éditeur générait sans retoucher : Agrandissement, Détourage et
  Vectorisation n'étaient pas proposés. Il a maintenant les cinq retouches d'ADS (Régénérer la
  sélection, Étendre, Détourer, Agrandir, Vectoriser) dans Image › Retouches par IA, préparées dans
  le panneau Génération comme dans ADS (`prepareEdit`). Leurs modèles sont la famille `retouch`,
  que la ligne Famille ne liste pas. Écarts : Étendre grandit vraiment le cadre (ADS ne touche pas
  à la toile) ; le résultat est toujours un nouveau calque au-dessus du calque actif ; l'image ou
  son calque actif peut aussi servir de source à toute génération (ligne **Image ouverte**) ; les
  fichiers envoyés vont dans `.ai/`, caché, et partent au moment de Générer, pas à la préparation
  (ADS les envoie aussitôt) ; un modèle changé dans le panneau reçoit encore l'image et le masque.
  Les commentaires épinglés d'ADS ne sont pas repris.
- **[demande de l'auteur] Rien n'est posé tout seul** — une génération est longue et l'on continue
  à travailler : ses fichiers sont seulement rangés, et un modèle compilé. ADS pose le modèle dans
  la scène, branche l'image sur la matière ouverte et montre le fichier (`generationLanding`).
  Seule exception, depuis le 9 novembre 2026 : une génération partie avec les pixels d'une image
  ouverte revient dans cette image, en calque.
- **[mieux qu'ADS] Texture** — la famille s'appelle Texture, ADS dit Matière : elle crée une image,
  pas une matière. La famille suit l'étiquette `sc:texture` de Scenario (Scenario
  Texture, Ideogram V4 Tiling), et les modèles des anciennes routes (`…_texture`), qui ne publient
  aucune entrée, ne sont plus proposés ; ADS les liste et affiche « aucun paramètre ».
- **[mieux qu'ADS] Devis** — un devis en attente pour des valeurs dépassées est oublié, et un
  formulaire incomplet n'affiche plus l'ancien prix (ADS garde la minuterie qui court).
- **[mieux qu'ADS] Forfait** — une lecture du forfait refusée n'est pas gardée dix minutes : la
  suivante redemande, comme le registre le fait déjà pour ses refus.
- **[mieux qu'ADS] « Aucun modèle »** — le champ Modèle dit « Chargement… » ou la raison d'un refus
  pendant que la liste vient, au lieu d'« aucun modèle ne sert cette opération » (l'angle mort
  qu'ADS note lui-même dans son `GeneratorModel`).
- **[mieux qu'ADS] Envoi des fichiers** — les fichiers d'une génération partent du projet où elle a
  été demandée, dès la demande, même si un autre projet est ouvert quand elle quitte la file.
- **[comportement] Sans équivalent ici** — commentaires sur l'image, contexte du projet, grille
  pixel art, choix document / nouvel onglet : l'éditeur n'a ni document image annoté ni contexte.
- **[comportement] Tripo en direct** — absent pour l'instant (son API refuse les appels venant
  d'une page : il faudra une route du pont). Ses modèles restent accessibles par Scenario.

## 22. Écarts acceptés par l'auteur le 7 novembre 2026

- **51 textes reformulés** — ces clés avaient le même texte qu'ADS et ont été reformulées pour rendre Détails plus clair, à la demande de l'auteur d'améliorer les options. Elles restent différentes d'ADS : `inspector.fields.{width,height,depth,radius,radiusTop,radiusBottom,tube,distance,angle,fov,tilesPerMetre,near,far}` ; `inspector.{rotation,castShadow,clipRootMotion,clipPart,clipFade,animationLibraryEmpty,animationRestart,animationPause,animationToEnd,animationPosition,animationFitsPartly,animationJointAtRest,animationJointDropped}` ; `character.retarget.{settings,scale,autoScale,root,name,alignmentHint,rotation}` ; `world.{addEditHint,alpha,regenerateHint,density,spacing,slopeAlign,tilt,assets,removeAsset,altitudeMin,altitudeMax,followRelief}` ; `game.section.{addHint,removeHint,empty,emptyHint}` ; `game.fields.speed` ; `guiTools.typeHints.scroll`. _visible_
- **Barre de titre en arabe** — `ed:components/WindowTitleBar.tsx` : `ps-24 pe-6` au lieu de `pl-24 pr-6` ; rien ne change dans les autres langues. _subtil_
