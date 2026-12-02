# Audit : les formulaires

**Date :** 2 décembre 2026, sur `develop` à `19844457`. **Demande de l'auteur :** « je veux un vrai
pattern et une cohérence partout, et surtout que des components, jamais de custom code en direct ».

**Ce qui l'a déclenchée**, devant l'éditeur :

- Mode de jeu : quatre lignes l'une sous l'autre. Trois sont des champs de fichier (une icône, une
  liste, trois petits boutons). La quatrième est une liste simple, sans icône, bien plus large : ses
  bords ne tombent sur rien. Quand un champ de fichier ne tient rien, la place de son icône reste vide.
- Qualité du rendu › Résolution : la liste dit « Native · 100 % » à côté d'une échelle à 33. Deux
  lignes voisines se contredisent.
- Même panneau : la case « Adaptative » change le sens de la ligne du dessus, et rien ne le dit.

**Ce qu'est un formulaire ici :** tout panneau, section, fenêtre, menu ou volet de barre qui montre
des réglages nommés qu'une personne change. Il y en a dans `src/features/**`, et le schéma du
moteur en dessine d'autres (`SchemaForm`, `DescriptorSection`, `DynamicForm`).

**Lecture.** Chaque écart a son `fichier:ligne` (chemins sous `src/`) et sa sorte :

- **A** : du code écrit dans la fonctionnalité à la place d'un composant partagé ;
- **B** : des colonnes qui ne tombent pas juste ;
- **C** : des icônes présentes sur une ligne, absentes sur la voisine, ou vides ;
- **D** : des lignes voisines qui se contredisent ou dépendent l'une de l'autre sans le dire ;
- **E** : une bulle d'aide absente, ou qui répète le nom ;
- **F** : le même réglage dessiné de deux façons.

Les lignes citées sont celles de `develop` à la date ci-dessus. Le garde
(`src/no-custom-form.test.ts`) suit ses comptes par fichier, pas par ligne : c'est lui qui fait foi
quand les lignes bougent.

## Synthèse

Environ 154 formulaires lus, plus les pièces partagées. Environ 460 paires nom / bulle relues en
français.

| Famille                                                             | Formulaires | A   | B (sections) | C (sections) | D          | E (sans bulle)       | F   |
| ------------------------------------------------------------------- | ----------- | --- | ------------ | ------------ | ---------- | -------------------- | --- |
| Détails et monde (details, outliner, camera, hlod, physics)         | 28          | 8   | 7            | 7            | 1          | 1 + 4 lectures       | 1   |
| Réglages, qualité, mode de jeu, vue 3D, modules                     | 14          | 22  | 4            | 2            | 2          | 4 + fenêtre Réglages | 2   |
| Matière, image, ciel, feuillage, paysage, particules                | 58          | 20  | 5            | 5            | 0 (+1)     | 1 (+ 9 faibles)      | 1   |
| Animation, personnage, ragdoll, séquence, touches, interface, code  | 40          | 10  | 10           | 10           | 0 (+1)     | 13                   | 1   |
| Contenu, coque, compilation, document, génération, tables, partagés | 26          | 20  | 5            | 3            | 0          | 7 + 3 chemins vides  | 1   |
| **Total**                                                           | **≈ 166**   | ≈80 | ≈31          | ≈27          | **3** (+2) | **≈ 30**             | 6   |

Le total de 166 compte aussi les volets de barre. Une bulle qui répète simplement le nom : **aucune**
sur les 460 paires lues. Environ 25 sont faibles (listées en E). Le défaut, ce sont les bulles
absentes.

## 1. Le modèle qui existe

### Les couches

1. **Les primitives** (`components/`) : `Input`, `Select` (la liste du navigateur, remise en forme), `Checkbox`,
   `Toggle`, `Radio`, `Slider`, `ColorSwatch`, `TextArea`.
2. **Les champs**, tous dessinés sur `PropertyLine` : `SelectField`, `AssetField`, `NumberField`,
   `SliderField` et `RangeField` (par `SliderFieldShell`), `ToggleField`, `ColorField`, `CurveField`,
   `TextField`, `VectorField`, `SpanField`, `JsonField`, `DraftNameField`.
3. **Les lignes toutes faites** (`components/rows.tsx`) : `ChoiceRow`, `NumberRow`, `ToggleRow`,
   `ColorRow`, `TextRow`, `Vec3Field`. Elles prennent `hint` (une phrase) et `blocked`, et passent
   par `rowState`.
4. **Les formulaires tirés d'un schéma** : `DescriptorSection` → `PropertyControl` ;
   `features/settings/SchemaForm.tsx` (le schéma du moteur dans les panneaux) ; `DynamicForm` (la
   génération). Les trois posent les champs ci-dessus.

### Une ligne aujourd'hui (`components/PropertyLine.tsx:63-75`)

À l'écran, une ligne montre le nom, puis le contrôle, puis, tout à droite, la place de la flèche ↺ et d'un autre bouton.
La ligne porte `FIELD_ROW` (`components/panelStyles.ts:122`) : `flex min-h-(--sc-control) min-w-0
items-center gap-2 text-tiny`. Ses colonnes, dans l'ordre :

| Colonne     | Qui la tient    | Sa largeur, et où elle s'écrit                                                                                                                                             |
| ----------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Nom      | `PropertyLabel` | `FIELD_LABEL` (`panelStyles.ts:164`) : `w-(--sc-label-share) max-w-(--sc-label-max)`, 30 % plafonné à 200 px, 180 px en dense (`styles/index-components.css:300-301, 365`) |
| 2. Contrôle | chaque champ    | `flex-1`, écrit dans chaque champ (`SelectField.tsx:124`, `AssetField.tsx:241`…)                                                                                           |
| 3. ↺        | `FieldActions`  | `ROW_ACTIONS` (`panelStyles.ts:129`) : `w-(--sc-row-actions)`, deux boutons (`index-components.css:231`), gardée même vide                                                 |

- **La bulle** : `hint` (les attributs de la bulle, déjà prêts), portée par le nom (`PropertyLine.tsx:67-70`).
  `rowState` et `tipOf` (`components/fieldDisabled.ts:21-33`) mettent d'abord ce qu'il faut allumer.
- **Le grisé** : `greyed()` donne `aria-disabled`, `FIELD_DISABLED` (`opacity-40`) et la bulle ;
  `GreyedGroup` fait de même pour un groupe.
- **L'alignement** : deux lignes d'une section tombent juste parce que le nom et la fin ont la même
  largeur. Seule la colonne du contrôle est laissée à chaque champ.
- **Sous la ligne** : `FieldAlert` pour une erreur, `FIELD_HELP` pour une phrase d'aide.
- **L'espacement** : `PropertySection` et `PROPERTY_BODY` (`gap-2 px-2`).

## 2. Où le modèle n'est pas un

1. **Le champ de fichier a deux colonnes que les autres n'ont pas** (`components/AssetField/AssetField.tsx:241-297`) :
   à l'écran, sa liste est plus étroite que celle d'une liste voisine. Il a une place pour son icône
   avant la liste (`AssetFieldPicture`, `FIELD_THUMBNAIL`). Il a aussi ses trois boutons ←🔍↗
   **dans** la colonne du contrôle, pas dans `FieldActions` (`AssetField.tsx:290-296`). Sa liste
   commence donc plus loin, et finit plus tôt, que celle d'un `SelectField` voisin, qui prend toute
   la colonne (`SelectField.tsx:124`). Quand il ne tient rien, la place de l'icône reste vide
   (`AssetFieldPicture.tsx:44-48`). C'est le cas du Mode de jeu.
2. **La flèche ↺ n'a pas de règle commune.** `SelectField` et `AssetField` ne la dessinent qu'avec
   `resettable` (`SelectField.tsx:219`, `AssetField.tsx:236`) : 11 lignes l'ont. Les autres champs la
   dessinent toujours (`ResetButton.tsx:21`), même quand elle ne peut rien faire : 165 lignes
   (voir « Les comptes »).
3. **Une valeur en lecture seule ne peut pas s'expliquer** : `PropertyRow` n'a pas de `hint`
   (`components/PropertyRow.tsx:18-25`). Les fonctionnalités refont donc la ligne à la main sur
   `PropertyLine` (`features/quality/QualityResolutionSection.tsx:94-110`, qui dit pourquoi).
4. **Des sortes de champ sans composant partagé**, écrites à la main :
   - une rangée de cases : `details/LightGroupsRow.tsx:37-56`, `foliage/FoliageDetails.tsx:661-680` et `:728-747` ;
   - une grille de boutons radio : `details/CollisionSection.tsx:191-230` ;
   - une ligne dont le contrôle est un bouton : `gameMode/GameModePanel.tsx:125-131`,
     `quality/QualityPresetSection.tsx:104`, `details/ScenePartitionSection.tsx:345` ;
   - un texte sur plusieurs lignes : `components/DynamicForm/DynamicFormControl.tsx:175-187` ;
   - plusieurs petits champs dans une ligne : `gui/GuiFields.tsx:41, 81`,
     `character/components/CharacterMappingRow.tsx:41-51` ;
   - un curseur et sa valeur dans une barre : `viewport/snap/ViewportSpeedMenu.tsx:40`,
     `character/components/CharacterTransport.tsx:62-66`, `settings/Setting/SettingRowControl.tsx:100-114` ;
   - un champ de fichier avec un bouton ✕ : `AssetField` ne prend pas `actions`, donc
     `material/components/PostMaterialsSection.tsx:66-87` l'enveloppe et le rétrécit.
5. **Une deuxième construction de ligne : la fenêtre Réglages** (`components/Setting/SettingLine.tsx:54-72`).
   Elle n'a pas de colonne du nom : le titre et le contrôle sont poussés aux deux bouts (`justify-between`).
   Chaque sorte écrit sa largeur : liste `w-full max-w-xs` (`settings/Setting/SettingRowControl.tsx:82`,
   `settings/SettingSchemaList.tsx:259`), curseur `w-40` et valeur `w-10 text-right`
   (`SettingRowControl.tsx:105, 114`), nombre `w-24` (`SettingSchemaList.tsx:307`), couleur `w-16`
   (`components/Setting/SettingRowColorControl.tsx:25`), texte `max-w-xs`
   (`components/Setting/SettingRowTextControl.tsx:24`). L'aide est sous la ligne, pas dans une bulle. Une
   ligne grisée prend `pointer-events-none opacity-50` (`SettingLine.tsx:54`) : contre la règle 9 des
   panneaux, rien ne s'explique au survol. Le même schéma est lu à deux endroits, qui choisissent
   chacun le contrôle : `SettingRowControl.tsx:68-140` et `SettingSchemaList.tsx:244-330`.
6. **Une troisième construction de ligne : les fenêtres de dialogue.** Elles mettent une légende
   au-dessus d'un `Input` (`WINDOW_CAPTION`) : `content/BulkRenameDialog.tsx:69-90`,
   `shell/Dialogs.tsx:128-130`, `document/NewDocument/*`. Pourtant `compile/CompileWindowStart.tsx`
   montre qu'une fenêtre peut reprendre les lignes des panneaux.
7. **La ligne empilée** (`PropertyRow shape="stacked"`) perd toutes les colonnes. Elle sert de solution de repli :
   `DynamicFormControl.tsx:175`, `generation/components/Generator/GeneratorModel.tsx:72`,
   `CharacterMappingRow.tsx`.

## 3. L'inventaire, famille par famille

### Détails et monde

| Où                                                                        | Sorte | Ce qui s'écarte                                                                                                                                                        |
| ------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/details/LightGroupsRow.tsx:37-56`                               | A, F  | Huit `<label>` + `Checkbox` faits main (`:38`, `:40`, `:41`), nommés par des chiffres. Même rangée de cases que le Feuillage, dessinée autrement.                      |
| `features/details/CollisionSection.tsx:191-207`                           | A, B  | Grille de `Radio` sur un `PropertyLine` (`grid-cols-3`), colonnes qui ne tombent sur aucune autre ligne.                                                               |
| `features/details/CollisionSection.tsx:212-224`                           | A     | Une ligne de mots en tête de grille, faite main.                                                                                                                       |
| `features/details/CollisionSection.tsx:97-147`                            | **D** | « Préréglage » garde son nom (ou « Par défaut (Pawn) ») quand on a changé dessous le canal, les réponses ou le mode (`editCollision`, `:93`). Rien ne dit « modifié ». |
| `features/details/ScenePartitionSection.tsx:345`                          | A     | `PropertyRow` qui tient un `Button`.                                                                                                                                   |
| `features/details/ComponentsSection.tsx:100`                              | A     | `PropertyLine` assemblé à la main.                                                                                                                                     |
| `features/details/SceneDetails.tsx:80, 82, 86, 87`                        | E     | Lignes en lecture seule (`PropertyRow`) qui ne peuvent pas s'expliquer.                                                                                                |
| `features/details/EngineSections.tsx:245`                                 | E     | `SearchField` sans bulle.                                                                                                                                              |
| `features/details/ChangeSceneSection.tsx:127, 143, 185`                   | B, C  | `AssetField` parmi `SelectField` et `ChoiceRow`.                                                                                                                       |
| `features/details/SequencePlayerSection.tsx:146, 159, 173` et `:306, 333` | B, C  | Idem, deux sections.                                                                                                                                                   |
| `features/details/KindSections.tsx:333` et `:386, 397, 407`               | B, C  | Modèle ; lumière (`AssetField`, `PictureField`, `LightGroupsRow`).                                                                                                     |
| `features/details/ParticleEffectSection.tsx:45-71`                        | B, C  | `AssetField`, `ToggleField`, lignes de paramètres.                                                                                                                     |
| `features/details/SceneDetails.tsx:244-304`                               | B, C  | `LevelSkyRow` (un `AssetField`) parmi `ChoiceRow`, `ColorRow`, `NumberRow`.                                                                                            |

### Réglages, qualité, mode de jeu, vue 3D, modules

| Où                                                                                                                                          | Sorte      | Ce qui s'écarte                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/gameMode/GameModeRows.tsx:358` avec `:288`, `:324`                                                                                | B, C       | « Joueur » (`ChoiceRow`) parmi Avatar, Interface et Contrôles (`AssetField`). Le cas montré par l'auteur.                                                           |
| `features/gameMode/GameModeRows.tsx:120`                                                                                                    | B, C       | `AvatarRow` (véhicule) est un `SelectField` sans ↺, parmi des champs qui en ont.                                                                                    |
| `features/gameMode/GameModeRows.tsx:288, 324`                                                                                               | C          | Place de l'icône vide quand le champ ne tient rien (« Aucun », « touches intégrées »).                                                                              |
| `features/gameMode/GameModePanel.tsx:95, 104`                                                                                               | B          | Scène de départ et scène de l'éditeur sans ↺, dans la même section que des lignes qui en ont.                                                                       |
| `features/gameMode/GameModePanel.tsx:125-131`                                                                                               | A          | Ligne-bouton faite main (`PropertyLine` + `Button`).                                                                                                                |
| `features/quality/QualityResolutionSection.tsx:48` et `:73`                                                                                 | **D**      | Mode dit « Native · 100 % » quand Échelle tient 33. Le lot `lot-resolution-mode` ajoute le choix « Personnalisée ».                                                 |
| `features/quality/QualityResolutionSection.tsx:87` et `:73`                                                                                 | **D**      | « Adaptative » fait de l'Échelle un plafond (`quality.dynamicHint`) ; la ligne Échelle n'en dit rien.                                                               |
| `features/quality/QualityResolutionSection.tsx:48, 81, 87`                                                                                  | B          | ↺ seulement sur le curseur.                                                                                                                                         |
| `features/quality/QualityResolutionSection.tsx:96-110`                                                                                      | A          | Lecture « Image calculée » faite main, car `PropertyRow` ne prend pas de bulle.                                                                                     |
| `features/quality/QualityPresetSection.tsx:104-116`                                                                                         | A          | `PropertyLine` + `Button` + une `div` à bulle.                                                                                                                      |
| `features/settings/Setting/SettingRowControl.tsx:78, 90, 100-114, 124`                                                                      | A, B, E    | `Select` (`w-full max-w-xs`), `<option>`, curseur et valeur faits main (`w-40`, `w-10 text-right`), `Toggle` ; pas de bulle.                                        |
| `features/settings/SettingSchemaList.tsx:257, 267, 269, 277, 305`                                                                           | A, B, E, F | Deuxième aiguillage du même schéma : `Select`, `<option>`, `Toggle`, `Input type=number w-24`.                                                                      |
| `components/Setting/SettingLine.tsx:54-64`                                                                                                  | B, E       | Pas de colonnes ; grisé sans explication.                                                                                                                           |
| `components/Setting/SettingRowColorControl.tsx:21`                                                                                          | A          | `<input type="color">` brut.                                                                                                                                        |
| `features/settings/AccountSettings/AccountSettingsRowEditor.tsx:31-32`, `AccountSettingsRowDisplay.tsx:20`                                  | A          | Lignes faites main.                                                                                                                                                 |
| `features/settings/ShortcutsSettings/ShortcutsSettingsCommandRow.tsx:61`                                                                    | B          | `w-40` sur un bouton de raccourci.                                                                                                                                  |
| `features/modules/ModulesWindow.tsx:137-153`                                                                                                | A          | `Toggle` brut dans une ligne `li` faite main.                                                                                                                       |
| `features/viewport/snap/ViewportSpeedMenu.tsx:40-41`                                                                                        | A          | `Slider` + valeur faits main.                                                                                                                                       |
| `features/viewport/snap/ViewportLensControl.tsx:51`, `ViewportSnapSurfaceMenu.tsx:33`, `features/image/components/ImageToolOptions.tsx:281` | B          | Trois largeurs de volet : `w-96`, `w-80`, `w-80`.                                                                                                                   |
| `features/quality/QualityPresetSection.tsx:77`, `QualityGroupsSection.tsx:43` et `features/settings/Engine/QualitySettings.tsx:115, 126`    | **F**      | Préréglage et groupes de qualité dans le panneau (bulle `quality.presetHint`) et dans Réglages › Moteur (aide dessous, autre phrase `settings.qualityPreset.help`). |
| `features/settings/SchemaForm.tsx:521-660` et `SettingSchemaList.tsx:257-305`                                                               | **F**      | Le même champ du moteur : `NumberField` qu'on glisse dans un panneau, `Input type=number` dans la fenêtre.                                                          |

### Matière, image, ciel, feuillage, paysage, particules

| Où                                                                                                                                                                                                  | Sorte    | Ce qui s'écarte                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `features/foliage/FoliageDetails.tsx:661-680`, `:728-747`                                                                                                                                           | A, F     | `<label>` + `Checkbox` faits main (`:664`, `:665`, `:735`, `:736`).                                  |
| `features/foliage/FoliageDetails.tsx:736`                                                                                                                                                           | E        | `Checkbox` sans bulle.                                                                               |
| `features/foliage/FoliageDetails.tsx:210`, `:698`                                                                                                                                                   | B, C     | Sections mêlant texte, fichiers, nombres et boutons.                                                 |
| `features/foliage/FoliageDetails.tsx:211, 699, 809, 219, 233, 455, 817`                                                                                                                             | B        | Texte, fichier, vecteur et liste sans ↺, à côté de nombres, curseurs, cases et courbes qui l'ont.    |
| `features/foliage/FoliagePanel.tsx:392`                                                                                                                                                             | A        | `Checkbox` dans une ligne de liste (elle a sa bulle ; c'est une liste).                              |
| `features/material/components/PostMaterialsSection.tsx:66-87`                                                                                                                                       | A, B     | Champ de fichier enveloppé avec un ✕ hors de la colonne de fin : plus étroit que le curseur dessous. |
| `features/material/components/MaterialNodeDetails.tsx:241`                                                                                                                                          | B, C     | Fichier et texte dans la même section.                                                               |
| `features/particles/components/ParticleEmitterList.tsx:70-71`                                                                                                                                       | A        | `<button>` brut (ligne de liste).                                                                    |
| `features/particles/components/ParticleLink.tsx:83`, `ParticleGradientField.tsx:25`, `ParticleModuleBlock.tsx:100`                                                                                  | A        | Lectures faites main sur `PropertyLine`.                                                             |
| `features/landscape/WorldToolsCreate.tsx:151`, `WorldToolsRamp.tsx:58`, `WorldToolsSpline.tsx:82`, `WorldToolsRegion.tsx:74`, `WorldToolsMask.tsx:34`, `WorldToolsScatterAssets.tsx:34`             | A        | Idem.                                                                                                |
| `features/landscape/WorldToolsImport.tsx:81`                                                                                                                                                        | B, C     | `AssetField` parmi nombres et cases.                                                                 |
| `features/image/components/LayerDetails.tsx:81`, `LayerStyleDetails.tsx:94`, `features/skybox/components/SkyboxDetailsView.tsx:31, 59`, `features/landscape/WorldToolsSpline.tsx:67, 122, 145, 194` | B        | ↺ absent sur une partie des lignes.                                                                  |
| `features/image/components/ImageColors.tsx:58-72`                                                                                                                                                   | A        | `ColorSwatch` ×2 : la paire avant-plan / arrière-plan. Exception nommée du garde.                    |
| `material.propHints` (via `MaterialNodeDetails.tsx`)                                                                                                                                                | E faible | « Inverse » → « Un sur la taille » ; « R » → « Garde la première composante » (et V, B, A).          |

### Animation, personnage, ragdoll, séquence, touches, interface

| Où                                                                                                                                                                                                                                                                                                                                                                                          | Sorte    | Ce qui s'écarte                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `features/animation/components/AnimationGraphConditionRow.tsx:76, 83, 91, 98`                                                                                                                                                                                                                                                                                                               | E        | Quatre champs sans bulle.                                                                                |
| `features/animation/components/AnimationGraphExpert.tsx:115`                                                                                                                                                                                                                                                                                                                                | E        | Nom de paramètre sans bulle.                                                                             |
| `features/animation/components/AnimationGraphStateForm.tsx:52, 68, 75, 81`                                                                                                                                                                                                                                                                                                                  | E        | Quatre champs sans bulle.                                                                                |
| `features/animation/components/AnimationGraphTransitionForm.tsx:62`                                                                                                                                                                                                                                                                                                                         | E        | « Vers » sans bulle.                                                                                     |
| `features/input/components/InputMapExpertBinding.tsx:75`, `InputMapExpertGamepad.tsx:42`, `InputMapExpertKeyboard.tsx:34`                                                                                                                                                                                                                                                                   | E        | Liaisons sans bulle.                                                                                     |
| `features/animation/components/AnimationGraphConditionRow.tsx:62-66`                                                                                                                                                                                                                                                                                                                        | A        | Tête faite main avec `FieldActions`.                                                                     |
| `features/input/components/InputMapExpertGamepad.tsx:63`                                                                                                                                                                                                                                                                                                                                    | A        | `ROW_ACTION_SPACER` posé à la main.                                                                      |
| `features/character/components/CharacterNotifies.tsx:191-206`                                                                                                                                                                                                                                                                                                                               | A        | `PropertyLine` + `Input` brut.                                                                           |
| `features/character/components/CharacterTransport.tsx:62-66`                                                                                                                                                                                                                                                                                                                                | A, B     | `Slider` en `w-48`.                                                                                      |
| `features/character/components/CharacterRetargetControls.tsx:136`, `features/sequenceEditor/components/SequenceView.tsx:184`                                                                                                                                                                                                                                                                | A        | `<button>` bruts en lien.                                                                                |
| `features/gui/GuiFields.tsx:41, 81`                                                                                                                                                                                                                                                                                                                                                         | A, B     | Grilles de petits nombres (`grid-cols-4`, `grid-cols-2`).                                                |
| `features/character/components/CharacterMappingRow.tsx:41-51`                                                                                                                                                                                                                                                                                                                               | B        | Ligne empilée, deux listes en ligne, `gap-(--sc-gutter)`.                                                |
| `features/gui/GuiDetails.tsx:952-1003`                                                                                                                                                                                                                                                                                                                                                      | A        | `PropertyLine` + texte + bouton, puis une rangée de boutons faite main.                                  |
| `features/character/components/ModelAnimationSection.tsx:140`, `features/sequenceEditor/components/Sequence/Settings/SequenceSettingsAnimation.tsx:81`, `SequenceSettingsPlayback.tsx:50`, `SequenceSettingsEvent.tsx:121`, `features/animation/components/AnimationGraphStateMore.tsx:192`, `features/ragdoll/components/ModelRagdollSection.tsx:140`, `features/gui/GuiClickRows.tsx:132` | B, C     | Un champ de fichier (icône) parmi des lignes sans icône.                                                 |
| `SequenceSettingsAnimation.tsx`, `SequenceSettingsAudio.tsx`                                                                                                                                                                                                                                                                                                                                | B        | ↺ sur le seul curseur.                                                                                   |
| `features/gui/GuiDetails.tsx`                                                                                                                                                                                                                                                                                                                                                               | B        | 12 `ChoiceRow`, 6 `ColorRow`, 6 `TextRow`, 8 `ToggleRow` sans ↺ qui agisse ; chaque `NumberRow` en a un. |
| `features/gui/GuiDetails.tsx:218, 227`                                                                                                                                                                                                                                                                                                                                                      | E faible | « Largeur » → « La place que l'élément prend en largeur. »                                               |
| `features/sequenceEditor/components/Sequence/Settings/SequenceSettingsAim.tsx:77`                                                                                                                                                                                                                                                                                                           | D ?      | « Viser » remplace la rotation des clés ; la bulle le dit, les lignes de clés n'ont pas été vérifiées.   |

### Contenu, coque, compilation, document, génération, tables, formulaires partagés

| Où                                                                                                                                | Sorte   | Ce qui s'écarte                                                               |
| --------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------- |
| `features/content/BulkRenameDialog.tsx:69-90`                                                                                     | A, B, E | `<label>` ×3, `grid-cols-2`, `Input`, `Checkbox`, aucune bulle.               |
| `features/shell/Dialogs.tsx:128-130`                                                                                              | A, E    | Légende au-dessus d'un `Input`.                                               |
| `features/document/NewDocument/NewDocumentNameField.tsx:38-49`                                                                    | A, E    | `<label>` brut, `Input`, extension à côté.                                    |
| `features/document/NewDocument/NewDocumentChoiceField.tsx:39-50`                                                                  | A, E    | `fieldset`, `legend`, `<label>`, `Radio`, aide écrite en ligne.               |
| `features/document/NewDocument/NewDocumentForm.tsx:229`, `NewDocumentTemplateField.tsx:42`                                        | A       | Légendes faites main.                                                         |
| `features/compile/ModelOptionsForm.tsx:101-110`                                                                                   | A       | Rangée de pastilles avec `ResetButton`.                                       |
| `components/DynamicForm/DynamicFormControl.tsx:175-187`, `features/generation/components/Generator/GeneratorModel.tsx:85`         | A       | `TextArea` empilé, aide dessous.                                              |
| `components/DynamicForm/DynamicFormControl.tsx:75`, `components/DescriptorSection.tsx:70`, `features/compile/compilerItems.ts:56` | E       | Une bulle qui peut être vide à l'exécution (`undefined`, ou `HINT_LEFT('')`). |
| `features/dataTable/components/DataRowSection.tsx`, `DataColumnsSection.tsx:68-134`, `DynamicForm`                                | B, C    | `AssetField` parmi d'autres sortes.                                           |
| `DraftNameField`, `TextField`, `InlineRename`, `shell/Dialogs.tsx:130`, `NewDocumentNameField.tsx:43`                             | **F**   | Un nom se tape de cinq façons.                                                |

## 4. Les comptes, et ce qui les donne

**Éléments bruts dans les fonctionnalités** (40 lignes, dont 3 dans des commentaires) :

```bash
rg -n "<(input|select|textarea|label|button|option)\b" src/features -g '*.tsx' -g '!*.test.tsx'
```

`label` 9, `input` 2, `textarea` 1, `option` 5, `button` 23.

**Styles en ligne** (51 lignes dans 24 fichiers ; aucun ne pose une ligne de formulaire, tous placent
un dessin, une frise ou une liste virtuelle) :

```bash
rg -n "style=\{" src/features -g '*.tsx' -g '!*.test.tsx'
```

**Ce que le garde compte aujourd'hui** (`src/no-custom-form.test.ts`, lu sur l'arbre syntaxique, c'est-à-dire la
structure du code et non son texte : les commentaires ne comptent pas) :

| Règle | Ce qu'elle refuse                                           | Aujourd'hui (hors exceptions) |
| ----- | ----------------------------------------------------------- | ----------------------------- |
| R1    | `<input>`, `<select>`, `<textarea>`, `<label>`, `<option>`… | 15, dans 10 fichiers          |
| R2    | une primitive (`Input`, `Checkbox`, `PropertyLine`…)        | 46, dans 33 fichiers          |
| R3    | un champ sans bulle                                         | 14, dans 8 fichiers           |
| R4    | une largeur ou des colonnes sur ce qui tient un formulaire  | 15, dans 12 fichiers          |
| R5    | `<button>` brut                                             | 22, dans 21 fichiers          |
| R6    | une ligne rangée à la main                                  | 17, dans 16 fichiers          |

**La flèche ↺** (compté sur l'arbre syntaxique de `src/features`, sans les petits champs en ligne,
qui n'en ont pas) :

Comment refaire le compte : pour chaque balise d'un champ (hors `layout` en ligne), la flèche est
morte si la balise n'a ni `onReset` (ni `fallback` / `defaults` pour `NumberRow`, `Vec3Field`,
`Vec2Field`) ni `{...}` autre qu'`EDIT_GESTURE` ou `rowState(…)` ; avec un tel `{...}`, elle ne se
juge pas.

- **165 flèches ne peuvent jamais agir** à l'endroit où elles sont posées : la personne voit un
  bouton qui ne fait rien.
  - 43 par construction : `ToggleRow` (23), `ColorRow` (12) et `TextRow` (8) ne transmettent jamais
    `onReset` (`components/rows.tsx:111-130`) ;
  - 122 champs posés sans `onReset` (ou sans `fallback` / `defaults` pour `NumberRow`,
    `Vec3Field`, `Vec2Field`) : `NumberField` 49, `ToggleField` 35, `TextField` 26, `NumberRow` 6,
    `Vec3Field` 2, `ColorField` 2, `SliderField` 1, `Vec2Field` 1.
  - Les plus touchés : `gui/GuiDetails.tsx` 22, `sequenceEditor/.../SequenceSettingsAnimation.tsx` 6,
    `landscape/WorldToolsTerrain.tsx` 6, `SequenceSettingsEvent.tsx` 5, puis 4 chacun
    `SequenceSettingsKey.tsx`, `SequenceSettingsCut.tsx`, `image/components/LayerShapeSection.tsx`,
    `LayerMaskSection.tsx`, `animation/components/AnimationGraphStateMore.tsx`,
    `AnimationGraphStateForm.tsx`.
- **29 ne se jugent pas en lisant la ligne** : leurs paramètres arrivent par un `{...}`
  (`settings/SchemaForm.tsx:538-660`, `compile/ObjectPartitionFields.tsx:154-183`,
  `details/ComponentField.tsx:51-68`, `details/PostSettingsSection.tsx:138-193`,
  `material/components/MaterialNodeDetails.tsx:127-166`, `SequenceSettingsKey.tsx:146-154`,
  `character/components/ModelAnimationSection.tsx:185-187`, `landscape/WorldToolsRegion.tsx:176`).
- **181 peuvent agir.**
- **142 lignes de liste ou de fichier n'ont pas de ↺** : `SelectField` 60, `ChoiceRow` 52,
  `AssetField` 30 ; 11 l'ont. **Combien d'entre elles ont une valeur par défaut que la
  fonctionnalité connaît : pas établi.** Il faut lire chaque ligne avec sa donnée (le schéma
  du moteur, le modèle `zod`, un `DEFAULTS` local). C'est la première étape du lot L2b, famille par
  famille.

## 5. Les vingt pires formulaires

1. **Mode de jeu**, projet et scène (`gameMode/GameModeRows.tsx:288-403`,
   `gameMode/GameModePanel.tsx:95-131`) : quatre largeurs de liste, des bords qui ne tombent pas,
   un carré vide à la place d'une icône, ↺ sur une partie des lignes.
2. **Qualité › Résolution** (`quality/QualityResolutionSection.tsx:48-110`) : Mode contredit
   Échelle ; Adaptative change Échelle sans le dire.
3. **Fenêtre Réglages, chaque famille du moteur** (`settings/SettingSchemaList.tsx:257-305`,
   `settings/Setting/SettingRowControl.tsx:78-124`, `components/Setting/SettingLine.tsx:54`) :
   contrôles de largeurs différentes, en escalier ; une ligne grisée ne dit rien au survol.
4. **Détails › Collision** (`details/CollisionSection.tsx:97-230`) : le préréglage garde son nom
   quand les boutons dessous disent autre chose ; une grille qui ne ressemble à aucune ligne.
5. **Graphe d'animation : état, transition, condition** (`AnimationGraphStateForm.tsx:52-81`,
   `AnimationGraphTransitionForm.tsx:62`, `AnimationGraphConditionRow.tsx:62-98`,
   `AnimationGraphExpert.tsx:115`) : dix lignes sans bulle.
6. **Carte de touches, vue experte** (`InputMapExpertBinding.tsx:75`, `InputMapExpertGamepad.tsx:42-63`,
   `InputMapExpertKeyboard.tsx:34`) : liaisons sans bulle, une fin de ligne calée à la main.
7. **Nouveau document** (`document/NewDocument/*`) : sa propre mise en page (légende au-dessus),
   aucune bulle.
8. **Renommer en série** (`content/BulkRenameDialog.tsx:69-90`) : idem, plus une grille en deux
   colonnes.
9. **Feuillage › volume et sol** (`foliage/FoliageDetails.tsx:661-760`, `:210`) : rangées de cases
   à part ; ↺ absent sur sept sortes de lignes.
10. **Détails › Groupes de lumière** (`details/LightGroupsRow.tsx:37-56`) : huit cases nommées de 0
    à 7.
11. **Interface › Placement et Liaisons** (`gui/GuiFields.tsx:41, 81`, `gui/GuiDetails.tsx:952-1003`) :
    grilles de petits nombres ; 22 flèches qui ne peuvent pas agir.
12. **Séquence › Animation** (`SequenceSettingsAnimation.tsx:59-170`) : une icône parmi douze lignes,
    ↺ sur une seule.
13. **Personnage › Animation** (`character/components/ModelAnimationSection.tsx:53-187`) : idem.
14. **Génération** (`DynamicFormControl.tsx:175-187`, `GeneratorModel.tsx:72-85`) : texte long sans
    colonnes ; bulles absentes quand le modèle n'en donne pas.
15. **Correspondance des os** (`character/components/CharacterMappingRow.tsx:41-63`) : ligne empilée,
    deux listes à leur taille.
16. **Fenêtre de texte** (`shell/Dialogs.tsx:128`) : légende au-dessus du champ.
17. **Compilation › options du modèle** (`compile/ModelOptionsForm.tsx:101-110`) : pastilles et ↺
    dans une rangée libre.
18. **Matières de post-traitement** (`material/components/PostMaterialsSection.tsx:66-87`) : un champ
    de fichier plus étroit que le curseur dessous.
19. **Volets de la vue 3D** (`viewport/snap/ViewportLensControl.tsx:51`, `ViewportSnapSurfaceMenu.tsx:33`,
    `ViewportSpeedMenu.tsx:40`) : trois largeurs, un curseur fait main.
20. **Fenêtre Modules et Réglages › Qualité** (`modules/ModulesWindow.tsx:137-153`,
    `settings/Engine/QualitySettings.tsx:115-127`) : un interrupteur brut ; la qualité dessinée une
    deuxième fois.

## 6. Le modèle à tenir

**Proposé, à confirmer par l'auteur, à l'œil, dans l'éditeur.**

### 6.1 Les colonnes d'une ligne

À l'écran, une ligne a toujours les mêmes cinq places, dans le même ordre : **nom | icône | contrôle |
outils | ↺**. Leurs largeurs viennent d'une seule source : les mesures de `styles/index-components.css`, nommées dans `components/panelStyles.ts`. Aucune
fonctionnalité n'écrit `w-*`, `grid-cols-*` ni `gap-*` sur une ligne.

- Nom : `PropertyLabel`, `FIELD_LABEL` (comme aujourd'hui).
- Icône : `FIELD_GLYPH`, une case de `--sc-control`.
- Contrôle : `flex-1`, jamais dimensionné par l'appelant.
- Outils : `FIELD_TOOLS`, `--sc-field-tools` (← 🔍 ↗ d'un champ de fichier), seulement sur une
  ligne qui a des outils.
- ↺ : `FieldActions`, `--sc-row-actions` (comme aujourd'hui).

Les pièces existent déjà en partie, dans le lot `lot-game-mode-rows` : `components/FieldColumns.tsx`
(`FieldColumns`, `FieldGlyph`), `FIELD_COLUMNS`, `FIELD_GLYPH`, `FIELD_TOOLS`, `--sc-field-tools`,
`glyphOf` sur `SelectField`, `glyphs` sur `ChoiceRow`, `emptyIcon` sur `AssetField`. Elles
s'appliquent ligne par ligne, quand la fonctionnalité le demande.

### 6.2 La section décide, sans code dans la fonctionnalité

En clair : dans une section où une seule ligne a une icône, toutes les listes gardent leur place
d'icône, et les autres lignes s'étirent. Plus précisément, dans une section où **une** ligne porte
une icône :

- chaque ligne **de liste** (liste, choix, fichier) garde la colonne icône, et porte une icône :
  celle qu'on lui donne ; une icône neutre si on ne lui en donne pas ; celle de sa sorte, d'une
  teinte discrète, quand elle ne tient rien ;
- seule une ligne qui a des outils (un fichier) garde la colonne outils. Une liste sans outils va
  jusqu'au bout de la zone, là où finissent les champs de nombre ;
- les autres sortes (nombre, curseur, case, couleur, texte) ne prennent pas d'icône : leur contrôle
  remplit toute la zone icône + contrôle + outils. Chaque ligne de la section a donc les mêmes bords
  extérieurs.

Sans icône dans la section, rien ne change : les colonnes icône et outils valent zéro.

**Le mécanisme : `:has()` en CSS, plutôt que des lignes qui s'inscrivent auprès de la section.** En
clair : la section regarde si une de ses lignes porte une icône, et ouvre alors les colonnes pour
toutes.

- Le corps de la section porte deux variables, à zéro par défaut. Une règle
  `:has([data-field-glyph])` sur ce corps leur donne la largeur d'une icône et des outils. Les
  marques `data-field-*` sont déjà écrites dans `lot-game-mode-rows`.
- Une ligne de liste pose toujours sa case d'icône, et une ligne qui a des outils, la leur, larges
  de ces variables. Hors d'une section à icônes, elles ne prennent aucune place.
- Pourquoi `:has()` :
  - aucun code dans la fonctionnalité ;
  - aucun dessin de plus ;
  - pas de saut au premier dessin. Des lignes qui s'inscrivent passent par un effet (un calcul lancé après le premier dessin) : la section se
    dessine d'abord sans colonnes, puis une deuxième fois avec, et les listes bougent sous les yeux ;
  - le navigateur de l'éditeur (Chromium) le sait faire.
- Ses deux limites, à vérifier dans le lot :
  - une section imbriquée (`nested`) qui porte une icône la donne aussi à la section qui l'entoure.
    C'est voulu : elles s'alignent déjà l'une sur l'autre ;
  - une ligne pas encore dessinée (`LinesOnSight`) ne compte pas tant qu'elle est loin de l'écran. Sa
    place vide doit porter la marque, ou la section la sait d'avance.

### 6.3 La flèche ↺

Une règle pour toutes les sortes : **une ligne dessine ↺ quand son réglage a une valeur par défaut**,
grisée tant qu'elle y est. Sans valeur par défaut, pas de flèche : une flèche qui ne peut jamais
agir est un contrôle mort. `resettable` disparaît.

Aujourd'hui : 165 flèches mortes, 142 lignes de liste ou de fichier sans flèche, dont on ne sait
pas encore combien ont une valeur par défaut (section 4).

### 6.4 Les voisins qui dépendent l'un de l'autre

- **Une ligne dont la valeur est remplacée par une voisine** montre la valeur vraiment utilisée.
  Elle nomme le remplacement comme un choix que personne n'enregistre : « Personnalisée · 33 % »,
  « Pawn (modifié) ». `lot-resolution-mode` l'écrit à la main pour la Résolution ; la cure le met
  dans `SelectField` (`override`).
- **Une voisine change le sens ou l'usage d'une ligne** : la ligne reste active, et le dit d'abord
  dans sa bulle, comme `blocked` mais sans griser (`rowState(hint, blocked, because)`). Quand la
  valeur utilisée diffère, elle la montre en gris, comme `NumberField` le fait déjà (`follows`).
- **Elle ne sert plus à rien** : règle 9, grisée avec sa raison.

### 6.5 Les bulles

Chaque champ a une bulle, portée par son nom. `hint` devient obligatoire dans les paramètres des champs ;
une bulle vide est refusée (`compile/compilerItems.ts:56`). `PropertyRow` prend `hint`. La fenêtre
Réglages garde sa phrase sous la ligne et la met aussi dans la bulle du titre.

### 6.6 Ce qui reste comme c'est

`PropertyLine`, `FIELD_ROW`, `FIELD_LABEL`, `ROW_ACTIONS`, `rowState`, `GreyedGroup`, les lignes de
`rows.tsx`, `SchemaForm`, `DescriptorSection`, `DynamicForm`, et `SettingLine` comme ligne de la
fenêtre Réglages. Pas de second système : les fenêtres de dialogue prennent les lignes des panneaux,
comme `compile/CompileWindowStart.tsx` le fait déjà.

## 7. Ce qui manque aux composants partagés

| Manque                                                                                           | Composant                                                                           | Qui en a besoin                                                                                |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| La section décide des colonnes icône et outils                                                   | `panelStyles.ts`, `index-components.css`, `PropertySection.tsx`, `FieldColumns.tsx` | toutes les sections qui mêlent des fichiers (≈ 27)                                             |
| Icône neutre par défaut d'une liste                                                              | `SelectField`, `ChoiceRow`                                                          | Mode de jeu, Collision, toute liste dans une section à icônes                                  |
| Bouton ✕ d'un champ de fichier                                                                   | `AssetField` (`actions`)                                                            | `PostMaterialsSection`                                                                         |
| ↺ seulement quand il y a une valeur par défaut                                                   | tous les champs, `ResetButton`, `helpers/resetTo`                                   | 165 flèches mortes, 142 lignes sans flèche                                                     |
| Remplacement montré                                                                              | `SelectField` (`override`)                                                          | Résolution, Collision                                                                          |
| Dépendance dite sans griser                                                                      | `fieldDisabled.ts` (`rowState`, `because`)                                          | Résolution (Échelle), les cas D à venir                                                        |
| Lecture qui s'explique                                                                           | `PropertyRow` (`hint`)                                                              | Qualité, six `WorldTools*`, trois fichiers de particules, `SceneDetails`, `GuiDetails.tsx:952` |
| Ligne dont le contrôle est un bouton                                                             | nouveau `ActionField`                                                               | `GameModePanel.tsx:125`, `QualityPresetSection.tsx:104`, `ScenePartitionSection.tsx:345`       |
| Rangée de cases                                                                                  | nouveau `ChecklistField`                                                            | `LightGroupsRow`, `FoliageDetails` ×2                                                          |
| Grille de boutons radio                                                                          | nouveau `RadioGridField`                                                            | `CollisionSection`                                                                             |
| Liste de choix avec une phrase chacun                                                            | nouveau `RadioListField`                                                            | `NewDocumentChoiceField` (deux usages)                                                         |
| Petits champs dans une ligne                                                                     | nouveau `SplitField` (ou `VectorField` à axes nommés)                               | `GuiFields` ×2, `CharacterMappingRow`                                                          |
| Texte sur plusieurs lignes                                                                       | nouveau `TextAreaField`                                                             | `DynamicForm`, `GeneratorModel`                                                                |
| Texte avec un suffixe                                                                            | `TextField` (`suffix`)                                                              | `NewDocumentNameField`, fenêtres de dialogue                                                   |
| Curseur et valeur dans une barre                                                                 | nouveau `BarSlider`                                                                 | `ViewportSpeedMenu`, `CharacterTransport`                                                      |
| Une largeur de volet                                                                             | valeur de largeur nommée de `FLYOUT_FORM`                                           | objectif, surface d'accroche, options d'image                                                  |
| Un seul aiguillage de la fenêtre Réglages, largeurs dans `settingStyles`, grisé selon la règle 9 | nouveau `components/Setting/SettingControl.tsx`                                     | `SettingRowControl`, `SettingSchemaList`, `ModulesWindow`, `QualitySettings` (par L12)         |

## 8. Le garde

`src/no-custom-form.test.ts`, sur le modèle de `src/no-hardcoded-text.test.ts` (l'arbre
syntaxique) et de `src/scroll-room.test.ts` (une liste de ce qui reste, et une vérification
qu'elle ne garde rien de trop). Il lit chaque `.tsx` de `src/features/**`, de
`src/components/Setting/**` (les lignes de la fenêtre Réglages) et de `src/components/DynamicForm/**`
(les formulaires générés), hors tests. Un composant écrit dans le même fichier compte pour ce qu'il
dessine. Les chiffres ci-dessous sont ceux des listes du garde, exceptions nommées déjà retirées.

- **R1** (15, dans 10 fichiers) : un élément de formulaire brut (`<input>`, `<select>`, `<label>`…). Sauf le
  `<input type="file">` caché qu'un bouton ouvre : c'est la seule façon de lire un fichier du disque.
- **R2** (46, dans 33 fichiers) : une primitive (`Input`, `Select`, `Checkbox`, `Toggle`, `Radio`, `Slider`,
  `TextArea`, `ColorSwatch`, `PropertyLabel`, `PropertyLine`, `FieldActions`, `ResetButton`) posée dans
  la fonctionnalité : c'est le champ qui les dessine. Sauf un `ResetButton` qui porte un `label` et une
  `description` : c'est le retour à zéro d'une section.
- **R3** (14, dans 8 fichiers) : un champ sans `hint`, ou avec un `hint` vide. Un `{...}` compte comme une bulle
  possible, sauf `EDIT_GESTURE` : c'est un angle mort, que fermera un `hint` obligatoire dans le type.
- **R4** (15, dans 12 fichiers) : une largeur, des colonnes ou une base (`w-<n>`, `w-[…]`, `grid-cols-`, `basis-`,
  `max-w-…` sauf `full` et `none`, ou un `style` de taille) écrites sur une pièce de ligne, sur la
  boîte qui range cette pièce à côté d'une autre, sur la boîte qui l'enveloppe seule, ou sur un volet
  de barre (`FLYOUT_FORM`) dont l'appelant fixe la largeur. Une palette ou une boîte qui ne range
  aucun champ n'est pas visée.
- **R5** (22, dans 21 fichiers) : `<button>` brut, dans une liste à part (`BUTTONS_NOT_YET`) : ce
  sont surtout des lignes de liste, des tuiles et des liens.
- **R6** (17, dans 16 fichiers) : une ligne rangée à la main. Quatre cas : une boîte qui met un champ à côté d'autre
  chose ; un champ à qui l'appelant donne sa place (`flex-1`, `min-w-0`, `gap-*`) alors que la ligne la
  lui donne déjà ; un `Button` ou un `ToolButton` comme contrôle d'un `PropertyRow` ; un texte écrit à
  la main juste avant un champ. Une recherche parmi les boutons d'une barre (`HEADER_SEARCH`) et
  `FieldActions` à côté d'un titre ne comptent pas. Une boîte ne fait une ligne qu'avec deux
  enfants écrits ; une grille nue ou `grid-cols-1` n'est pas une ligne.

**Exceptions nommées**, avec leur raison. Chacune est comptée, et refusée dès que le fichier n'en
a plus besoin :

- `features/image/components/ImageText.tsx` (R1 ×1) : le texte qu'on tape posé sur le dessin, à la
  place et à la taille du calque ;
- `features/image/components/ImageColors.tsx` (R2 ×2, R4 ×2) : la paire avant-plan / arrière-plan
  de l'éditeur d'image, un objet à elle, pas une ligne.

**Ce qui reste** est listé dans `NOT_YET` (R1 à R4 et R6) et `BUTTONS_NOT_YET` (R5), **par fichier
et par règle, avec un nombre, jamais par ligne**. Un fichier qui dépasse son nombre fait échouer le
test. Le message donne ses lignes et le composant partagé à prendre : c'est à corriger, jamais à
recoller, et aucune liste imprimée ne laisse un fichier faire plus que son nombre. Un nombre plus
grand que ce que le fichier fait encore le fait échouer aussi (ainsi qu'un fichier disparu, ou un
nombre à 0) : la liste ne fait que rétrécir. Cet échec-là écrit la liste baissée, à recoller : elle
ne peut que baisser un nombre ou retirer un fichier. Une nouvelle faute n'est donc jamais une ligne à
ajouter : c'est une erreur qui nomme les lignes et le composant à employer.

**Refaire toute la liste**, seulement pour une remise à zéro voulue par la session principale (dans
l'arbre du lot, jamais par `pnpm` dans un arbre léger) :

```bash
FORM_GUARD_REBASE=1 node_modules/.bin/vitest run src/no-custom-form.test.ts --maxWorkers=1
```

Le test imprime alors `const NOT_YET: Counts = { … }` et `const BUTTONS_NOT_YET: Counts = { … }`
avec tout ce qu'il trouve, **les nouvelles fautes comprises** : il le dit en tête de la liste. C'est
le seul cas où il imprime une liste complète.

**Ce que le garde ne voit pas encore** :

- un composant venu d'un autre fichier : il lit la balise, pas ce qu'elle dessine dedans. Seuls
  ceux du même fichier sont suivis ;
- une classe tenue dans une constante : elle est lue en haut du fichier, ou dans le fichier de la
  fonctionnalité d'où elle vient ;
- un import renommé (`import { Input as Champ }`) : la balise est lue sous son nouveau nom, que le
  garde ne connaît pas ;
- un `{...}` sur un champ : il passe pour une bulle possible (R3) ;
- une largeur sur une colonne de champs (`flex w-80 flex-col`) : R4 ne lit que les lignes et les
  pièces seules ;
- `createElement`, une taille donnée sous un autre nom de prop, une constante déclarée dans une
  fonction ;
- six lignes faites à la main de l'inventaire, qu'aucune règle ne reconnaît, et que les lots guérissent
  une à une : `NewDocumentTemplateField.tsx` (~42), `InputMapExpertGamepad.tsx` (~63), `GuiDetails.tsx`
  (~1003), `ShortcutsSettingsCommandRow.tsx` (~61), `CollisionSection.tsx` (~212 à 224),
  `ModulesWindow.tsx` (~138).

## 9. Les lots

Dix fichiers au plus par lot. Chaque lot fait baisser la liste du garde. Marques : **fait**, **en
cours**, **à faire**.

| Lot                               | État                                   | Fichiers                                                                                                                                                                                                                                               | Ce que l'auteur verra changer                                                                                                                                                                                  |
| --------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lot-game-mode-rows`              | fait                                   | `components/FieldColumns.tsx`, `SelectField.tsx`, `AssetField/AssetField.tsx`, `AssetField/AssetFieldPicture.tsx`, `rows.tsx`, `panelStyles.ts`, `styles/index-components.css`, `gameMode/GameModePanel.tsx`, `gameMode/GameModeRows.tsx`, leurs tests | Mode de jeu : les listes alignées, une icône à chaque ligne. Aussi : icône discrète d'un champ vide, trois outils gardés en lecture seule, une table des icônes des modes de joueur partagée avec les modèles. |
| `lot-resolution-mode`             | fait                                   | `quality/QualityResolutionSection.tsx`, `engine/actions.ts`, `engine/quality.ts`, tests, `panels.json`                                                                                                                                                 | Résolution : « Personnalisée » quand une échelle à soi est réglée ; au niveau de la scène, un changement partiel part de la résolution en vigueur (`nextQuality(current, change, inherited)`).                 |
| `lot-startup-ready`               | fait                                   | `App.tsx`, `main.tsx`, `shell/*`, `viewport/ViewFailed.tsx`…                                                                                                                                                                                           | L'écran de démarrage (hors formulaires ; L10 l'attend pour `shell/Dialogs.tsx`).                                                                                                                               |
| `lot-section-columns`             | fait                                   | `panelStyles.ts`, `index-components.css`, `PropertySection.tsx`, `FieldColumns.tsx`, `SelectField.tsx`, `AssetField/*`, `MenuRow.tsx`, `CollectionBar/barTools.tsx`, tests                                                                             | La section décide : voir la note sous le tableau.                                                                                                                                                              |
| `lot-form-guard`                  | en cours                               | ce document, `README.md`, `src/no-custom-form.test.ts`                                                                                                                                                                                                 | Rien à l'écran. Le garde refuse tout nouveau code fait main.                                                                                                                                                   |
| L1 La section décide              | fait                                   | `panelStyles.ts`, `index-components.css`, `PropertySection.tsx`, `FieldColumns.tsx`, `SelectField.tsx`, `AssetField.tsx`, `rows.tsx`, tests                                                                                                            | Partout où une section mêle des fichiers et des listes : bords alignés, une icône à chaque liste, sans code dans les panneaux.                                                                                 |
| L2a ↺ : la règle                  | à faire                                | tous les champs (`NumberField`, `SliderFieldShell`, `ToggleField`, `ColorField`, `TextField`, `CurveField`, `SpanField`, `VectorField`), `ResetButton.tsx`, `helpers/resetTo.ts`                                                                       | Une flèche seulement là où il y a un défaut.                                                                                                                                                                   |
| L2b ↺ : les lignes                | à faire                                | `rows.tsx` (`fallback` pour `ToggleRow`, `ColorRow`, `TextRow`), `SelectField.tsx`, `AssetField.tsx`, les 11 appels à `resettable`                                                                                                                     | Les 142 listes : une flèche si elles ont un défaut, lu ligne par ligne ; les 165 flèches mortes partent ou se mettent à agir, famille par famille, dans L5 à L11.                                              |
| L3 Les voisins                    | à faire                                | `SelectField.tsx` (`override`), `fieldDisabled.ts` (`because`), `rows.tsx`, `QualityResolutionSection.tsx`, `CollisionSection.tsx`, `panels.json` et `details.json` (fr, en), tests                                                                    | Résolution et Collision ne se contredisent plus ; Échelle dit quand Adaptative la change.                                                                                                                      |
| L4a Nouvelles pièces I            | à faire                                | `PropertyRow.tsx` (`hint`), `ActionField.tsx`, `TextAreaField.tsx`, `TextField.tsx` (`suffix`), tests                                                                                                                                                  | Rien.                                                                                                                                                                                                          |
| L4b Nouvelles pièces II           | à faire                                | `ChecklistField.tsx`, `RadioGridField.tsx`, `RadioListField.tsx`, `SplitField.tsx`, `BarSlider.tsx`, tests                                                                                                                                             | Rien.                                                                                                                                                                                                          |
| L5 Détails et monde               | à faire                                | `LightGroupsRow`, `CollisionSection`, `ScenePartitionSection`, `SceneDetails`, `EngineSections`, `ComponentsSection`                                                                                                                                   | Groupes de lumière et Collision comme les autres lignes ; les lectures s'expliquent.                                                                                                                           |
| L6 Réglages et vue 3D             | à faire                                | `GameModePanel`, `QualityPresetSection`, `ViewportSpeedMenu`, `ViewportLensControl`, `ViewportSnapSurfaceMenu`, `ImageToolOptions`, `panelStyles.ts`                                                                                                   | Une largeur de volet ; le test de performance est une ligne comme les autres.                                                                                                                                  |
| L7 Monde et matières              | à faire                                | `FoliageDetails`, `PostMaterialsSection`, `WorldToolsCreate`, `WorldToolsRamp`, `WorldToolsSpline`, `WorldToolsRegion`, `WorldToolsMask`, `WorldToolsScatterAssets`, `ParticleLink`, `ParticleGradientField`                                           | Cases du Feuillage et champs de post-traitement à la bonne largeur.                                                                                                                                            |
| L8 Bulles                         | à faire                                | `AnimationGraphConditionRow`, `AnimationGraphExpert`, `AnimationGraphStateForm`, `AnimationGraphTransitionForm`, `InputMapExpertBinding`, `InputMapExpertGamepad`, `InputMapExpertKeyboard`, fr et en                                                  | Chaque ligne du graphe d'animation et des cartes de touches s'explique.                                                                                                                                        |
| L9 Interface et personnage        | à faire                                | `GuiFields`, `GuiDetails`, `CharacterMappingRow`, `CharacterNotifies`, `CharacterTransport`, `ParticleModuleBlock`                                                                                                                                     | Petits champs alignés ; liaisons de l'interface comme des lignes.                                                                                                                                              |
| L10 Fenêtres de dialogue          | à faire (après `lot-startup-ready`)    | `BulkRenameDialog`, `NewDocumentNameField`, `NewDocumentChoiceField`, `NewDocumentForm`, `NewDocumentTemplateField`, `shell/Dialogs.tsx`, `ModelOptionsForm`, `DynamicFormControl`, `GeneratorModel`                                                   | Les fenêtres prennent les lignes des panneaux.                                                                                                                                                                 |
| L11 Fenêtre Réglages              | à faire (après le choix 2 de l'auteur) | `components/Setting/SettingControl.tsx` (nouveau), `SettingRowControl.tsx` (retiré), `SettingSchemaList.tsx`, `SettingLine.tsx`, `settingStyles.ts`, `SettingRowColorControl.tsx`, `SettingRowTextControl.tsx`, `ModulesWindow.tsx`, tests             | Contrôles d'un groupe à une même largeur ; une ligne grisée s'explique au survol.                                                                                                                              |
| L12 La qualité dessinée deux fois | à faire (après le choix 1 de l'auteur) | `settings/Engine/QualitySettings.tsx`, `QualityPresetSection.tsx`, `QualityGroupsSection.tsx`                                                                                                                                                          | Une seule façon de régler le préréglage et les groupes.                                                                                                                                                        |
| `<button>` bruts (R5)             | à faire, hors formulaires              | les 21 fichiers de `BUTTONS_NOT_YET`                                                                                                                                                                                                                   | Lignes de liste, tuiles et liens par les composants partagés (`Row`, `MediaTile`, `Button`).                                                                                                                   |

L1 a été faite par `lot-section-columns` : une section où une ligne porte une icône fait réserver à toutes ses listes la colonne de l'icône et la place des outils, avec une icône neutre `mdiFormDropdown` d'une teinte discrète. Sous environ 443 px de panneau, les trois outils d'un champ de fichier se replient en un seul « ⋯ ». Sous environ 352 px, une liste simple reprend toute la place du contrôle.

## 10. Choix laissés à l'auteur

1. **La qualité dessinée deux fois.** Le panneau Qualité et la fenêtre Réglages › Moteur › Qualité
   règlent le même préréglage et les mêmes groupes, avec deux phrases différentes. Lequel est
   l'entrée ? L'autre peut dessiner les mêmes lignes, ou renvoyer vers la première (règle 4
   d'`AGENTS.md` : une seule entrée par action).
2. **La fenêtre Réglages.** Prend-elle les colonnes des panneaux (nom | contrôle | ↺) ? Ou
   garde-t-elle sa ligne (titre à gauche, contrôle à droite, aide dessous), avec seulement des
   largeurs mises en commun ?

## 11. Ce qui ne se juge qu'en voyant l'éditeur

- Si les colonnes tiennent dans un panneau étroit (140 px) : 30 % pour le nom, une icône, trois
  outils et ↺ peuvent écraser la liste.
- Ce qu'Échelle doit montrer quand Adaptative est cochée : une valeur « max », ou la bulle seule.
- Si l'icône discrète d'un champ vide se lit bien comme « rien de choisi ».
- Si l'icône neutre d'une liste sans icône à elle aide ou encombre.
- La réponse aux deux choix de la section 10.
- Deux cas de voisins à vérifier : l'échelle procédurale du Feuillage face aux tailles de Peinture
  (`foliage.proceduralScaleHint`), et « Viser » d'une caméra de séquence face aux rotations de ses
  clés (`SequenceSettingsAim.tsx:77`).
