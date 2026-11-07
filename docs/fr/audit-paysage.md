# Audit : le mode Paysage face à l'éditeur de référence

Une ligne par fonction du mode Landscape de l'éditeur de référence (`Engine/Source/Editor/LandscapeEditor`).
ADS est la référence là où il a l'outil ; L'éditeur de référence l'est pour le reste (réglages et valeurs par défaut
de `LandscapeEditorObject.h` / `.cpp`, convertis des centimètres en mètres).

État de l'éditeur : **fait** (avant ce travail), **ajouté** (premier lot), **lot 2** (second lot),
**lot 3** (troisième lot), **à faire**, **moteur** (bloqué par le moteur, voir `ecarts-moteur.md`).

## Bilan

| | Fonctions |
|---|---|
| Fait avant ce travail | 9 |
| Ajouté dans le premier lot | 17, dont 4 qui complètent une fonction déjà là |
| Ajouté dans le lot 2 | 13, dont 3 qui complètent une fonction déjà là |
| Ajouté dans le lot 3 | 10, qui complètent tous une fonction déjà là (gizmo, splines, infos de couche, lissage de détail, aperçu et pipette d'Aplanir, bouts de rampe, export d'une retouche, dureté des couches, lissage de l'érosion par l'eau) |
| À faire dans l'éditeur | 3 (pinceaux Blueprint, couches peintes copiées avec le gizmo, réseaux de splines) |
| Bloqué par le moteur | 6, dont le matériau physique lu par la physique |

## Gérer (Manage)

| Fonction | L'éditeur de référence | ADS | Éditeur | Moteur | Plan |
|---|---|---|---|---|---|
| Nouveau paysage : composants, taille de quad | `LandscapeEditorDetailCustomization_NewLandscape.cpp`, `NewLandscape_*` | absent (un terrain naît d'une heightmap) | fait : composants X/Z, grain 16–256, espacement (`terrain.create`) | — | — |
| Sections par composant | `NewLandscape_SectionsPerComponent` | absent | moteur | pas de LOD par composant | les proposer avec le LOD du moteur |
| Sélectionner des composants | `LandscapeEdModeComponentTools.cpp`, `FLandscapeToolSelect` | absent | moteur | sans trou, sélectionner ne servirait qu'à supprimer au milieu | avec le masque de visibilité |
| Ajouter / supprimer des composants | `FLandscapeToolAddComponent`, `FLandscapeToolDeleteComponent` | absent | **lot 2** : par bord, une rangée entière à la fois ; le sol neuf prolonge le bord, retouches et peinture restent en place (`terrain.grow`) | un composant supprimé au milieu est un trou : voir Visibilité | supprimer au milieu avec le moteur |
| Déplacer vers un niveau | `FLandscapeToolMoveToLevel` | absent | moteur | pas de World Partition sur toute une scène | avec la partition du moteur |
| Changer la taille des composants | `LandscapeEditorDetailCustomization_ResizeLandscape.cpp` | absent | fait sans rééchantillonnage (`terrain.update grain`) ; **lot 2** : mode « rééchantillonner », taille et nombre des composants, étendue gardée, retouches comprises (`terrain.resample`) | — | — |
| Splines | `LandscapeEdModeSplineTools.cpp`, `LandscapeSplineRaster.cpp` | absent | **lot 2** : outil Spline, un clic par point, courbe par chaque point ; largeur 20 m, côtés 10 m, bouts 20 m (défauts de l'éditeur de référence), remblayer / creuser, couche peinte, guides dans la vue ; **lot 3** : gardées dans la scène (`landscape.splines`, à côté du `world` d'ADS, qu'il ignore ; une scène plus ancienne s'ouvre), éditées à la souris (un clic prend et glisse un point, un clic sur la route en insère un, ailleurs en ajoute un au bout ; Suppr, Fin, Échap), largeur et côtés par point mêlés d'un point au suivant par le cosinus de l'éditeur de référence, réappliquées dans une retouche « Splines » redessinée entière (`terrain.addSpline`, `updateSpline`, `setSplinePoint`, `insertSplinePoint`, `removeSplinePoint`, `removeSpline`, `selectSpline`, `listSplines`, `applySplines`) | maillages le long de la spline | réseaux (jonctions entre splines), tangentes réglables à la main |
| Importer une heightmap | `LandscapeEditorDetailCustomization_ImportExport.cpp` | import OpenEXR | fait : OpenEXR ; **lot 2** : RAW 16 bits, PNG 8 et 16 bits, ajustement (garder, rééchantillonner, compléter, rogner), taille de quad, plage d'altitude (± 256 m de l'éditeur de référence), inversion Z (`terrain.importHeightmap`) | — | — |
| Exporter | idem, `bExportEditLayer` | absent | **lot 2** : EXR, PNG 16, RAW 16 ; relief combiné ou de base ; plage ajustée ou celle du terrain (`terrain.exportHeightmap`) ; **lot 3** : une retouche seule, ce qu'elle ajoute au relief (alpha et masque compris), centrée sur le gris moyen en 16 bits (`content: edit`, `editId`) | — | — |
| Couches d'édition | `LandscapeEditorDetailCustomization_EditLayersStack.cpp` | retouches : alpha, masque, verrou, ordre | fait (portage ADS) | — | — |

## Sculpter (Sculpt)

| Fonction | L'éditeur de référence | ADS | Éditeur | Moteur | Plan |
|---|---|---|---|---|---|
| Sculpter, Maj creuse | `FLandscapeToolStrokeSculpt` | `raiseDisk` (sans Maj) | fait | — | — |
| Effacer | `FLandscapeToolStrokeErase` | absent | **ajouté** : ramène la retouche armée vers zéro | — | — |
| Lisser | `FLandscapeToolStrokeSmooth`, `SmoothFilterKernelSize` | lissage 3 × 3 | fait ; **ajouté** le rayon du filtre (1 = celui d'ADS, défaut gardé) ; **lot 3** : « Lissage fin » (Detail Smooth : le filtre passe-bas de l'éditeur de référence par transformée de Fourier, à la taille exacte de la fenêtre ; éteint, 0,3 par défaut) | — | — |
| Aplanir : modes, cible, pente, relecture | `FLandscapeToolStrokeFlatten`, `FlattenMode`, `bUseFlattenTarget`, `bUseSlopeFlatten`, `bPickValuePerApply`, `TerraceInterval`, `TerraceSmooth` | aplanit vers la hauteur du début du trait | **ajouté** : 5 modes (monter et creuser, monter, creuser, palier le plus proche, terrasses), hauteur imposée, pente, relecture ; **lot 3** : grille d'aperçu à la hauteur cible qui suit le pinceau (allumée par défaut, comme l'éditeur de référence) et pipette, dont la grille suit la hauteur survolée (`flattenShowPreview`, `terrain.pickFlattenTarget`) | — | — |
| Rampe | `LandscapeEdModeRampTool.cpp` | absent | **ajouté** : deux clics, largeur 20 m, côtés 0,4, guides dans la vue (`terrain.ramp`) ; **lot 3** : un bout se glisse à la souris | — | — |
| Érosion | `LandscapeEdModeErosionTools.cpp`, `FLandscapeToolStrokeErosion` | absent | **ajouté** : seuil 64, 28 passes, rugosité ; **lot 3** : « Dureté des couches » (`erosionUseLayerHardness`, éteinte comme l'éditeur de référence) lit la dureté des infos de couche | — | — |
| Érosion par l'eau | `FLandscapeToolStrokeHydraErosion` | absent | **ajouté** : pluie 128, charge 0,3, 75 passes, répartition, plaques ; **lot 3** : son lissage fin, allumé à 0,01 comme l'éditeur de référence (`hydroDetail`) | — | — |
| Bruit | `FLandscapeToolStrokeNoise`, `FNoiseParameter` | absent | **ajouté** : modes, taille ; le bruit de Perlin de l'éditeur de référence, même table | — | — |
| Retopologie | `FLandscapeToolRetopologize` | absent | moteur | pas de décalage XY par sommet | — |
| Visibilité (trous) | `FLandscapeToolStrokeVisibility` | absent | moteur | pas de trou dans un terrain, collision comprise | masque de visibilité dans le format |
| Miroir | `LandscapeEdModeMirrorTool.cpp` | absent | **ajouté** : 8 opérations, ligne (milieu par défaut), fondu, ligne dessinée (`terrain.mirror`) | — | — |
| Sélection de région (masque) | `FLandscapeToolMask`, `bUseSelectedRegion`, `bUseNegativeMask` | masque peint par retouche | fait (masque peint d'une retouche, Maj l'efface **ajouté**) ; **lot 2** : outil Région, masque commun à tous les pinceaux, négatif par défaut comme l'éditeur de référence, teinte orange sur le terrain (`terrain.sculpt tool region`, `terrain.clearRegion`) | — | — |
| Copier / coller une région | `FLandscapeToolCopyPaste`, gizmo | absent | **lot 2** : copie du relief sous la région, collage au clic, monter et creuser / monter / creuser (`terrain.copyRegion`, `terrain.paste`) ; **lot 3** : le gizmo de l'éditeur de référence, posé sur la copie ; un clic le dépose, les poignées de l'éditeur le déplacent (hauteur comprise), le tournent autour de la verticale et l'étirent (X, Z, et Y pour les hauteurs) ; empreinte et aperçu du relief dessinés ; lecture entre les points comme l'éditeur de référence ; **Coller** (`terrain.setPasteGizmo`, `terrain.paste` avec `rotation`, `scale`, `heightScale`) | — | copier aussi les couches peintes (« Gizmo copy/paste all layers »), aimanter le gizmo à la grille |
| Pinceaux Blueprint | `LandscapeEdModeBPCustomTools.cpp` | absent | à faire | — | brosses procédurales par script |

## Peindre (Paint)

| Fonction | L'éditeur de référence | ADS | Éditeur | Moteur | Plan |
|---|---|---|---|---|---|
| Couches cibles | `LandscapeEditorDetailCustomization_TargetLayers.cpp` | 4 matières de sol (canaux RGBA) | fait (4 au plus) | pas de couches peintes natives au-delà de 4 | — |
| Mélange des poids | `WeightBlendedTargetLayerPaintMode` | normalisés au rendu | fait (ADS) | — | — |
| Layer infos (dureté, matériau physique) | `ULandscapeLayerInfoObject` | absent | **lot 3** : par couche peinte, dans la scène (`landscape.layerInfos`) : matériau physique (un nom, lu par `game.surfaceAt` et `terrain.surfaceAt` là où la couche domine), dureté (lue par l'Érosion), poids minimal ; section Couches de peinture (`terrain.setLayerInfo`) | moteur : la physique ne lit pas de matériau par couche (friction, son des contacts) | — |
| Peindre, Maj efface | `FLandscapeToolStrokePaint` | peindre le sol (sans Maj) | fait ; **ajouté** Maj efface | — | — |
| Valeur cible | `bUseWeightTargetValue`, `WeightTargetValue` | absent | **lot 2** (désactivée par défaut, cible 1 comme l'éditeur de référence) | — | — |
| Lisser, aplanir, bruit sur les poids | mêmes outils, cible weightmap | absent | **lot 2** : mode du pinceau de sol (`terrain.paint mode`) | — | — |

## Pinceaux

| Fonction | L'éditeur de référence | ADS | Éditeur | Moteur | Plan |
|---|---|---|---|---|---|
| Cercle | `FLandscapeBrushCircle` | disque | fait | — | — |
| Alpha, motif | `FLandscapeBrushAlpha*`, `AlphaTexture` | absent | **lot 2** : un PNG du projet, canal, rotation (auto par défaut pour l'alpha), échelle et décalage du motif | — | — |
| Composant | `FLandscapeBrushComponent` | absent | **lot 2** : composants entiers sous le pointeur, 1 à 64 | — | — |
| Rayon, adoucissement, intensité | `BrushRadius`, `BrushFalloff`, `ToolStrength` | les trois curseurs | fait (bornes d'ADS) | — | — |
| Profil : doux, linéaire, sphérique, pointe | `FLandscapeBrushCircle_*::CalculateFalloff` | linéaire | **ajouté** (linéaire par défaut, celui d'ADS) | — | — |
| Pinceau d'argile | `bUseClayBrush` | absent | **ajouté** | — | — |
| Pression du stylet | `GetTabletPressure` | absent | **ajouté** (`PointerEvent.pressure`) | — | — |
| Appliquer sans bouger | `bApplyWithoutMovingSculpt` | absent (un coup par déplacement) | **lot 2** (désactivé par défaut comme ADS ; L'éditeur de référence l'active) | — | — |
| Gizmo | gizmo de copier / coller | absent | **lot 3** : dans la vue, avec les poignées W, E, R de l'éditeur (voir Copier / coller) | — | — |

## Raccourcis

| Fonction | L'éditeur de référence | ADS | Éditeur | Moteur | Plan |
|---|---|---|---|---|---|
| ] et [ : taille, ± 5 % | `IncreaseBrushSize` | absent | **ajouté** | — | — |
| Ctrl (⌘) + ] et [ : intensité | `IncreaseBrushStrength` | absent | **ajouté** | — | — |
| Ctrl (⌘) + Maj + ] et [ : adoucissement | `IncreaseBrushFalloff` | absent | **ajouté** | — | — |
| Maj inverse l'outil | `bInvert` | absent | fait (Sculpter) ; **ajouté** (peindre, masque) | — | — |
| Ctrl + Alt + glisser : taille et adoucissement | `DragBrushSizeAndFalloff` | absent | **lot 2** : vers la droite agrandit, vers le haut adoucit (`terrain.setBrush`) | — | — |

## Performance (terrain 2049², 1024 composants)

Mesuré le 2026-11-05 dans Chrome sans écran (WebGPU), traits synthétiques de 60 déplacements.

| Mesure | Avant | Après |
|---|---|---|
| Calcul d'un déplacement, rayon 50 m (2 coups, node) : sculpter / lisser | 3,6 / 7,3 ms | 2,5 / 2,1 ms |
| Réécriture des chunks touchés, rayon 50 m (node) | 11,1 ms | 5,4 ms |
| Rayon et cercles du pinceau à chaque déplacement du pointeur | 4,6 ms | 0,2 ms |
| Temps de l'éditeur par déplacement dans Chrome (sculpter, lisser, bruit, érosion, eau ; rayon 20 à 60 m) | — | 1 à 1,7 ms |
| Images pendant un trait, terrain 513² | — | 18 ms en moyenne, 33 ms au 95e centile, aucune tâche longue |

Ce qui reste coûteux est dans le moteur : chaque chunk réécrit est redécoupé en pages servies une
à une par `URL.createObjectURL` (56 adresses par déplacement), et l'ouverture d'un terrain 2049²
en crée assez pour occuper le fil principal plusieurs minutes (voir `ecarts-moteur.md`).
