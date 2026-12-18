# Audit : la végétation dans l'éditeur

Comparaison, fonction par fonction, du mode Feuillage, de la végétation procédurale et de
l'herbe de paysage avec AI Desktop Studio (ADS) et l'éditeur.

Légende de la colonne Éditeur : **fait** (déjà là avant ce lot), **ajouté** (ce lot), **partiel**,
**à faire**, **—** (sans objet). « Manque au moteur » renvoie à `ecarts-moteur.md`, « Feuillage ».

## Bilan

|                                                | Lignes (sur 54)                                                                                            |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Fait avant ce lot (la dispersion d'ADS)        | 2                                                                                                          |
| Ajouté dans ce lot                             | 40                                                                                                         |
| Ajouté au lot 2 (**lot 2** dans les tableaux)  | 3, et 4 lignes complétées (remplir un acteur, filtre Translucide, courbe d'échelle éditable, menu Retirer) |
| Partiel                                        | 3                                                                                                          |
| À faire côté éditeur                           | 2                                                                                                          |
| Sans objet                                     | 4                                                                                                          |
| Dont un manque du moteur bloque tout ou partie | 10                                                                                                         |

## Un mode à part

Le feuillage a son propre mode, à côté du mode Paysage : ses outils
(sélection d'instances, lasso, peinture, réapplication, remplissage) n'ont rien de commun avec ceux
du terrain, et le feuillage se pose sur tout (terrains et maillages), pas seulement sur un paysage.
ADS n'a pas de feuillage peint : sa dispersion est un calque du panneau Monde, réglée par des règles
et un masque, que l'éditeur garde telle quelle dans le mode Paysage. La colonne d'outils du mode
Paysage compte déjà neuf outils ; y ajouter les onze du feuillage la rendait illisible, et la
sélection d'instances n'a pas de sens sur un terrain. D'où un mode **Feuillage** (`editor.setMode
{ mode: 'foliage' }`, menu des modes de la barre du viewport) : sa colonne porte ses outils dans
leur ordre, son panneau (à la place de Placer des acteurs) les réglages de l'outil,
les filtres, la palette et les volumes procéduraux, et le panneau Détails le type ou le volume
choisi dans la palette. La dispersion d'ADS reste au mode Paysage, à l'identique.

## Outils

| Fonction | ADS | Éditeur | Moteur | Plan |
| --- | --- | --- | --- | --- |
| Peindre | Peindre le masque d'une dispersion | ajouté : colonne, glisser, `foliage.paint` | placements `scene.load` | — |
| Effacer (et Maj en peignant) | Effacer le masque (tout le calque) | ajouté : `foliage.erase`, Maj | — | — |
| Réappliquer | absent | ajouté : 11 drapeaux (échelle, décalage Z, alignement, lacet, tangage, pente, hauteur, couches, rayon, densité par le facteur d'ajustement, collision avec le monde), une fois par trait | — | — |
| Une instance (touche I) | absent | ajouté : `foliage.placeSingle`, les deux modes (tous, à tour de rôle) ; I maintenu, un clic de Peindre pose une instance | — | — |
| Remplir | absent | partiel : tout un terrain, Maj le vide (`foliage.fill`) ; **lot 2** : un cube ou un plan cliqué, chaque face que la pente permet à densité × surface, debout le long de la face, Maj retire ce qui s'y tient (`foliage.fill { actorId }`) | manque au moteur : les triangles d'un modèle compilé | sphères, cylindres ; modèles compilés avec le moteur |
| Sélectionner (clic, Ctrl) | absent | ajouté : `foliage.select { mode: at }` | — | — |
| Lasso (Maj retire) | absent | ajouté | — | — |
| Tout / Rien / Invalides | absent | ajouté | — | — |
| Supprimer (Suppr) | absent | ajouté : colonne, Suppr | — | — |
| Poser au sol (Fin) | absent | ajouté : colonne, Fin | — | — |
| Gizmo sur la sélection (Alt duplique) | absent | ajouté: les poignées de l'éditeur (W E R, aimantation) au milieu de la sélection, Alt déplace des copies, un pas d'annulation; `foliage.transformSelected` | — | — |
| Cadrer la sélection (F) | absent | ajouté : `foliage.frame`, la touche de « Cadrer » (F) | — | — |
| Déplacer vers le niveau courant | absent | — (une scène) | — | — |
| Taille du pinceau `[` `]` | — | ajouté, avec Ctrl+`[` `]` (densité de peinture) et Ctrl+Maj+`[` `]` (d'effacement) par 0,02, sur les touches du Paysage | — | — |
| Pression de la tablette | absent | ajouté : la pression d'un stylet règle ce qu'un coup pose ou retire (`pressure` des actions) | — | — |

## Pinceau et filtres

| Réglage | ADS | Éditeur | Moteur | Plan |
| --- | --- | --- | --- | --- |
| Taille du pinceau | rayon 2 m (sculpture) | ajouté : 2,5 m | — | — |
| Densité de peinture | — | ajouté | — | — |
| Densité d'effacement | — | ajouté | — | — |
| Filtre Paysage | — | ajouté | — | — |
| Filtre Maillages statiques | — | partiel : cubes, sphères, cylindres et plans de la scène | manque au moteur : rayon synchrone sur un modèle compilé | — |
| Filtres Feuillage, Translucide | — | Feuillage : moteur ; **lot 2** Translucide (désactivé par défaut) : opacité sous 1, matière Ombre, ou fichier de matière translucide / additif / multiplicatif, instances suivies jusqu'au parent ; Remplir refuse un acteur translucide filtre éteint | Feuillage : rayon synchrone sur un modèle compilé (une instance est un placement de modèle) | — |

## Palette

| Fonction | ADS | Éditeur | Moteur | Plan |
| --- | --- | --- | --- | --- |
| Ajouter un type (déposer un maillage) | déposer un modèle sur une dispersion | ajouté : déposer un modèle compilé, `foliage.addType` | — | — |
| Cocher pour peindre, compte d'instances, visibilité | œil et cadenas des calques | ajouté, avec le cadenas d'ADS | — | — |
| Retirer un type | Supprimer le calque | ajouté : `foliage.removeType` ; **lot 2** : menu de la ligne (clic droit ou bouton « … », comme les lignes de styles d'ADS) : Sélectionner les instances, Retirer de la palette | — | — |
| Type de feuillage en asset partagé, Remplacer par…, recherche, vignettes | — | ajouté: fichier `.foliage.json` (« Nouveau… » › Type de feuillage, 5 modèles de départ; « Enregistrer comme type partagé »; déposé sur la palette), suivi par chaque scène qui l'a; recherche; vignettes; « Remplacer par… »: déposer un modèle sur la ligne Modèle | — | — |

## Réglages par type

| Réglage | ADS | Éditeur | Moteur | Plan |
| --- | --- | --- | --- | --- |
| Densité | densité par m² (0,1) | ajouté | — | — |
| Rayon | espacement (grille) | ajouté | — | — |
| Échelle, échelle X/Y/Z | échelle min./max. | ajouté, les 5 modes (verrou X Z fait ce qu'il dit) | — | — |
| Décalage Z | — | ajouté | — | — |
| Alignement à la normale, angle d'alignement maximal | alignement à la pente (0–100) | ajouté | — | — |
| Lacet aléatoire, tangage aléatoire | rotation aléatoire, inclinaison | ajouté | — | — |
| Angle de pente du sol | pente min./max. | ajouté | — | — |
| Hauteur | altitude min./max. | ajouté | — | — |
| Couches de paysage, poids minimal de couche | masque dérivé d'une couche (une fois) | ajouté : couches r g b a des poids du terrain, au poids | — | — |
| Couches de paysage exclues | — | ajouté | — | — |
| Collision avec le monde, échelle de collision | — | partiel : boîte du modèle × échelle de collision contre les cubes, sphères, cylindres et plans, rebord par 4 traces ; Peindre, Une instance, Remplir, Réappliquer | manque au moteur : chevauchement synchrone sur un modèle compilé | — |
| Normale moyenne | — | **lot 2** : la normale moyenne de 10 tracés de plus au pied du modèle (sa boîte tient lieu du rayon d'origine), lue par la pente et l'alignement ; Peindre, Une instance, Remplir un terrain, Réappliquer | les terrains comptent pour une seule surface | — |
| Masque de couleur de sommet | — | — | manque au moteur : couleurs de sommets d'un modèle compilé | — |
| Distance de coupure (début, fin) | distance de dispersion 1 000 m | ajouté : par cellule de 32 m, s'éclaircit entre début et fin | manque au moteur : distance par instance à l'exécution | — |
| Ombre portée | non (cellules sans ombre) | à faire : pas montré | manque au moteur : l'ombre d'un placement de modèle compilé | — |
| Collision | collision (capsules, 4 096) | — : le modèle compilé porte sa collision cuite | manque au moteur : modèle « décoratif » | — |
| Échelle de densité | — | **lot 2** : hors du mode Feuillage et en jeu, la part `foliageDensityScale` des instances (`grassDensityScale` pour l'herbe) : 0 / 40 / 80 / 100 % en Fluide, Équilibrée, Fine, Max, Cinématique ; `foliage.stats` dit la part | groupe de qualité « Feuillage » (`world.foliage`) | — |
| Groupes de lumière, décalques, distance de coupure du déplacement de sommets… | — | à faire | exposés par nœud (`Object3D`) | — |

## Procédural

| Fonction | ADS | Éditeur | Moteur | Plan |
| --- | --- | --- | --- | --- |
| Volume de feuillage procédural | la dispersion (rectangle, graine, règles) | ajouté : `foliage.addVolume`, liste et Détails | — | — |
| Générateur : graine, taille de tuile | graine 1 | ajouté ; simulé d'un seul bloc, sans tuiles répétées | — | tuiles uniques sans objet |
| Simulation: semis, étapes, dispersion, vieillissement, courbe d'échelle, ombre, rayon de collision, priorité, pousse à l'ombre | — | ajouté; **lot 2**: courbe d'échelle éditable (clés linéaires, comme l'éditeur de courbe des particules); âge max. 0 = pleine taille | — | — |
| Resimuler | Régénérer | ajouté : `foliage.resimulate`, le peint reste | — | — |
| Retirer le volume | Supprimer | ajouté : `foliage.removeVolume` | — | — |
| Surfaces permises | — | ajouté : paysage, maillages | — | — |
| Volumes bloquants, atténuation de densité | — | **lot 2** : volumes bloquants (`foliage.addBlockingVolume`, `updateBlockingVolume`, `removeBlockingVolume`), un volume visé ou tous, atténuation par courbe ; atténuation de densité par type vers le bord du volume ; boîtes des volumes tracées au sol en mode Feuillage | — | — |

## Herbe de paysage et dispersion d'ADS

| Fonction | ADS | Éditeur | Moteur | Plan |
| --- | --- | --- | --- | --- |
| Herbe par couche | catégorie Herbe + « Générer automatiquement » (masque copié une fois) | ajouté : types d'herbe (`foliage.addGrass`) dont les variétés repoussent autour de la caméra d'après le poids de la couche, à chaque peinture du terrain | variétés de modèles : sur le processeur, cellule par cellule (`grassField.ts`) | — |
| Herbe en brins | — | ajouté : variété de brins (`kind: 'blades'`) sans modèle, créée par « Ajouter de l'herbe en brins » ou « Ajouter des brins », chaque champ du moteur réglable dans Détails (hauteur, largeur, forme, touffes, ondulation, couche de hauteur, couleurs, sécheresse, lumière, ombre, distances, densité) ; `foliage.addGrass` (`blades: true`) et `foliage.updateGrass` la prennent ; `bladesField.ts` la donne à `terrain.grass` sur chaque terrain dessiné, et un réglage de la variété la change en direct (`setVariety`) sans faire repousser l'herbe ; ses défauts sont ceux que le moteur publie (`terrain.grassBladeDefaults`, `terrain.grassModelDefaults`) | herbe générée sur le GPU (`terrain.grass`, variété `blades`) : en cours sur la branche moteur `1682-grass-blades`, absente du moteur épinglé | épingle à monter |
| Couche masque seul | — | ajouté : « Masque seul » dans l'info de couche (mode Paysage, `terrain.setLayerInfo` `mask`) : la couche peinte n'est lue que par l'herbe qui la nomme (sa couche, la couche de hauteur de ses brins), jamais dessinée ni sol sous les pieds | `TerrainLayer.mask` (branche `1682-grass-blades`) | épingle à monter |
| Vent | — | ajouté : famille `wind` dans les réglages du moteur (direction, vitesse, rafales, taille des tourbillons) | `world.wind` (branche `1682-grass-blades`) | épingle à monter |
| Règles de dispersion d'ADS (densité, espacement, échelle, rotation, inclinaison, alignement, altitude, pente, suivi du relief, graine, catégorie) | oui | fait | — | — |
| Masques peint / hauteur / pente | oui | fait | — | — |
| Rendu de la dispersion | `InstancedMesh`, LOD, cellules, distance 1 000 m | ajouté : dessinée par les cellules du feuillage, plus de plafond de 4 000 (les cellules les plus proches dans le budget) | manque au moteur : tampon d'instances | — |

## Performance

| Point | Éditeur | Moteur |
| --- | --- | --- |
| Stockage | cellules de 32 m, base64 de float32 (44 o l'instance) ; un trait ne réécrit que ses cellules | — |
| Affichage | une cellule = un groupe ; les plus proches d'abord, deux cellules construites à la fois, budget de placements | culling GPU et DAG de clusters automatiques ; pas de tampon d'instances public |
| Mesures | voir ci-dessous | — |

Mesures (Chrome sans tête, M2 Max, WebGPU, terrain de 512 m, modèle compilé « crates » à quatre
maillages) :

| Scène               | Remplir          | Enregistrer | Un trait de peinture (77 coups) | Un trait d'effacement | Image en orbite (médiane / p95 / pire) | Saut de caméra de 200 m (pire image) | Tas JS |
| ------------------- | ---------------- | ----------- | ------------------------------- | --------------------- | -------------------------------------- | ------------------------------------ | ------ |
| 94 709 instances    | 254 ms           | 252 ms      | 15 ms (+239)                    | —                     | 16,7 / 18,2 / 184 ms                   | 57 ms                                | 0,6 Go |
| 1 040 836 instances | 2,2 s (+947 469) | 907 ms      | 53 ms (+1 745)                  | 50 ms (−3 087)        | 16,7 / 17,5 / 195 ms                   | 207 ms                               | 1,4 Go |

Dans les deux cas, 3 900 à 5 000 instances sont dessinées : les cellules les plus proches, dans
le budget de placements. Repères sans feuillage : 100 000 `object.mesh` qui partagent géométrie et
matériau tombent à 12 images par seconde (+1,6 Go) ; 20 000 placements du modèle s'affichent à
60 images par seconde mais pèsent 2,4 Go ; écrire `castShadow` sur 8 000 placements fait des
images de plus d'une seconde. Le million d'instances tient dans la scène et se peint sans
attente ; le dessiner entier demande l'API d'instances du moteur (`ecarts-moteur.md`).
