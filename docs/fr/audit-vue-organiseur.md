# Audit : le viewport et l'Outliner

Ce que font le viewport de niveau et l'Outliner pour l'édition de tous les jours, ce
qu'AI Desktop Studio (ADS) en a, et ce que l'éditeur en fait. Règle : ce qu'ADS a est porté tel
quel (touche, texte, comportement). Les chemins d'ADS partent de `src/renderer/src`.

Légende de l'état : **fait** (avant ce lot), **ajouté** (ce lot), **reste** (à faire, avec la raison).

## Viewport

| Fonction | ADS | État dans l'éditeur |
| --- | --- | --- |
| Cadrer la sélection (F) | `scene.frame` F | **fait** `viewport.frame` |
| Temps réel | — | **fait** `viewport.setRealtime`, Fenêtre |
| Vue quadruple, vues de côté | `scene.quad` ⇧Q, `paneView` | **fait** `viewport.setLayout`, `viewport.setPaneView` |
| Modes de rendu | `scene.display` Z, `sceneView.nextDisplayMode` | menu **fait**; la touche Z (faire défiler) **ajoutée** |
| Magnétisme, pas des aimants | barre d'aimants, `surfaceSnap.ts` | **fait**; l'aimant de surface **ajouté** côté éditeur (`viewport.setSurfaceSnap`, Réglages › Vue 3D: orienter, décalage): rayon vers le bas sous ce qui est glissé, à chaque pas. Les poignées montrent la pose non posée jusqu'au pas suivant (le moteur place les poignées avant d'émettre `change`; correctif annoncé côté moteur) |
| Vitesse de la caméra, préréglages | `SceneSpeedControl` | **fait** (barre d'aimants, molette en vol) |
| Statistiques (FPS, appels, triangles) | — | **fait** panneau du moteur (`scene.stats`) |
| Masquer la sélection (H), tout afficher (⌥H), isoler (/) | `scene.hide` H, `scene.showAll` ⌥H, `scene.isolate` /, `engines/scene/isolation.ts` | **ajouté**: `isolation.ts` porté à l'octet, actions `viewport.hide`, `viewport.showAll`, `viewport.isolate`, boutons de la colonne activés |
| Copier, couper, coller entre scènes | `scene.copy/cut/paste` ⌘C ⌘X ⌘V, presse-papiers du studio | **ajouté** `level.copy`, `level.cut`, `level.paste` |
| Grouper (⌘G) / dégrouper | `scene.group` ⌘G | grouper **fait** ; dégrouper ⇧⌘G **ajouté** |
| Attacher la sélection au dernier choisi (⌥B) | glisser dans l'arbre | **ajouté** `scene.attach` sur `level.reparent` |
| Poser au sol (Fin) | — | **ajouté** `viewport.snapToFloor` (lancer de rayon vers le bas, l'acteur et les icônes passés) |
| Vue jeu (G) | — (G déplace chez ADS) | **ajouté** `viewport.setGameView`, ⇧G |
| Signets de caméra (⌃0…9 placer, 0…9 aller) | — | **ajouté** `viewport.setBookmark`, `viewport.jumpToBookmark`, `viewport.clearBookmarks`, enregistrés dans `.scene.json` (`bookmarks`) |
| Sélectionner les enfants / les descendants / la même sorte | — | **ajouté** `level.selectChildren`, `level.selectSameKind` |
| Dupliquer en glissant avec ⌥ | — | **ajouté**: la copie reste en place, un seul pas d'annulation |
| Immersif (F11, ⌃F11 sur Mac) | — | **ajouté** `viewport.setImmersive`: la vue et ses deux barres sur toute la fenêtre (pas le plein écran du navigateur, où menus et bulles ne s'afficheraient plus) |
| Indicateurs d'affichage (show flags) | grille, squelettes (B) | grille **fait**; icônes, volumes, boîtes englobantes, brouillard, post-traitement **ajoutés** (`viewport.setShowFlags`, Fenêtre › Afficher, qui range aussi la grille, les statistiques, la vue jeu et la vue immersive); collisions et navigation **reste** (le moteur ne dessine ni les corps ni de maillage de navigation) |
| Champ de vision, plan proche | — | **ajouté** `viewport.setLens` et le contrôle « Objectif » de la barre d'aimants, à côté de la vitesse (session) |
| Agrandir la vue (⇧Espace) | — | **ajouté** `viewport.setMaximized`: une vue du dock (`@pasquelin/panels`, `setView`) aux zones vides; les panneaux reviennent tels quels |
| Piloter un acteur (⇧⌘P) | — | **ajouté** `viewport.pilot`: la caméra prend la place de l'acteur, le vol l'emmène, un seul pas d'annulation; la même touche éjecte |
| Placer à la caméra | — | **ajouté** `viewport.snapToView` (Édition, sans touche) |
| Suivre la sélection (⇧F), projection (O) | `scene.frameFollow`, `scene.projection` | les deux **ajoutés** à l'identique : `viewport.follow` ; `viewport.setProjection` (O, Blender pavé 5, ligne cochable Fenêtre) — même place, même direction, boîte aussi haute à la cible que le champ de vision, zoom rendu en distance au retour ; seule la vue unique bascule, la vue quadruple garde sa perspective |

## Outliner

| Fonction | ADS | État dans l'éditeur |
| --- | --- | --- |
| Arbre, sélection synchronisée avec la vue | `SceneTree` | **fait** |
| Renommer (F2, double-clic) | `InlineRename` | **fait** |
| Glisser pour attacher ou réordonner | `SceneTree` onInsert | **fait** `level.reparent`, `level.reorder` |
| Dossiers (créer, déplacer, imbriquer) | le groupe (icône dossier) | **fait**: le dossier est le groupe d'ADS (« Nouveau dossier », imbriqué, glissé), enregistré dans la scène. Le groupe d'ADS porte une transformation, à l'identité tant qu'on ne le bouge pas |
| Recherche | `CollectionBar` | **fait** ; le surlignage du mot trouvé **ajouté** (CSS Custom Highlight, le `Row` d'ADS reste intact) |
| Filtres: par type, masqués, sélection seule | — | **ajouté**: menu Filtres à gauche de la recherche (sortes, sélection seule, masqués seulement), les parents gardés pour situer |
| Colonnes: œil, type, nom d'ID | œil | œil **fait**; Sorte et Identifiant **ajoutés** (même menu); épingle **reste** (sans objet ici) |
| Menu contextuel | `sceneNodeMenu` | **fait**; Couper, Copier, Coller, Dégrouper, Sélectionner les enfants / les descendants / la même sorte, Rechercher dans le navigateur de contenu, Isoler, Poser au sol **ajoutés** (à plat: le menu d'ADS n'a pas de sous-menu) |
| Aller à l'acteur choisi dans la vue | — | **ajouté**: les branches s'ouvrent et la ligne défile jusqu'à l'acteur |
| Verrouiller un acteur | cadenas par axe | cadenas par axe **fait** ; « Verrouiller le déplacement » **ajouté** (`level.lockMovement`) : ferme les neuf cadenas d'ADS, le temps de la visite comme eux |

## Ce que le moteur n'offre pas

- Aucun dessin des corps physiques ni de maillage de navigation : les indicateurs Collision et
  Navigation ne sont pas montrés (règle : aucun contrôle qui ne marche pas).
