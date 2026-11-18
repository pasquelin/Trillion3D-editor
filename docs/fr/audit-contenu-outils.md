# Audit : Content Browser et outils d’édition

**Date :** 6 novembre 2026. **Références :** AI Desktop Studio (ADS : `features/explorer`, `features/inspector`,
`features/document/components/FileInfoWindow`, `features/git/components/History`).

**Lecture.** Une ligne par fonction. _ADS_ : ce que le studio en a (à porter tel quel quand il
l’a). _État_ : **fait** (avant ce lot), **ajouté** (ce lot), **à faire**, **écarté** (avec la
raison). Le plan dit où la fonction vit : un outil dans une barre, un réglage dans une section,
toujours une action.

## Content Browser

| Fonction                                                                                  | ADS                                | État avant                                                                 | Plan                                                                                                                      |
| ----------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Filtres par type, barre de filtres | aucun | à faire | bouton « Filtres » dans la barre, une puce par filtre actif, recherche récursive |
| Collections | aucun | à faire | section « Collections » sous l’arbre; fichier `.collections.json` suivi par les déplacements |
| Favoris                                                         | aucun                              | à faire                                                                    | section « Favoris » au-dessus de l’arbre, ligne de menu « Ajouter aux favoris »                                           |
| Afficher dans le gestionnaire de fichiers                              | « Afficher dans le dossier »       | « Afficher dans le dossier » (dossier du browser)                          | écarté pour le Finder : une page web ne peut pas ouvrir le gestionnaire de fichiers                                       |
| Copier la référence / le chemin           | aucun                              | fait (« Copier le chemin », le chemin projet est la référence)             | —                                                                                                                         |
| Qui utilise le fichier, ce qu’il utilise   | `FileInfoWindow` › « Utilisé par » | à faire                                                                    | fenêtre « Informations » d’ADS (⌘I), plus une section « Utilise » ; index tiré de `storedPaths` |
| Carte des tailles / taille disque | `FileInfoWindow` › Taille | taille du fichier seule (liste) | Informations: taille, et taille avec ce que le fichier utilise |
| Chemins réécrits après un déplacement | `pathsChanged` | fait (déplacements journalisés, chemins réécrits) | — |
| Renommage en masse                                                                        | aucun                              | à faire                                                                    | fenêtre de renommage (préfixe, suffixe, remplacer), une action                                                            |
| Dupliquer (Ctrl+W)                                                                        | Dupliquer                          | fait (⌘D : le navigateur garde Ctrl/⌘W pour fermer l’onglet)               | —                                                                                                                         |
| Vignettes des modèles, matières, effets, types de végétation, sons | images seulement                   | images seulement                                                           | onde pour les sons, rendu dans un monde caché pour modèles et matières, cache `.index/thumbnails`                         |
| Infobulles d’asset avec métadonnées          | `title` natif                      | nom seul                                                                   | type, taille, date, dossier dans la bulle de chaque entrée                                                                |
| Trouver dans le Content Browser, Ctrl+B | aucun | à faire | action `content.findActorAssets`, commande Ctrl+B (⌘B), ligne du menu Édition |
| Glisser un asset sur un champ des Détails                        | `LinkField`, `AssetDropTarget`     | fait (images, matières, scripts, modèles)                                  | —                                                                                                                         |
| Vue en colonnes avec métadonnées                                     | liste sans colonnes                | écarté : la liste d’ADS fait foi (ISO), les métadonnées vont dans la bulle | —                                                                                                                         |
| Sélectionner les acteurs qui utilisent l’asset                            | aucun                              | à faire                                                                    | ligne du menu contextuel, action `level.selectUsing`                                                                      |

## Détails

| Fonction                                                             | ADS                  | État avant                                                               | Plan                                                                                           |
| -------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Recherche des propriétés | aucun | à faire | champ de recherche en tête du panneau; sections ouvertes, lignes et sections filtrées |
| Multi-sélection, « Valeurs multiples » | Transformation seule | Transformation écrite sur toute la sélection, sans « Valeurs multiples » | sections communes aux acteurs du même genre, écrites sur tous en un pas, « Valeurs multiples » |
| Copier / coller une propriété, une section  | aucun                | à faire                                                                  | menu contextuel du libellé : Copier, Coller ; action `level.pasteFields`                       |
| Favoris                      | aucun                | à faire                                                                  | après la recherche                                                                             |
| Réinitialiser                      | `ResetButton`        | fait sur les champs décrits, du moteur et des composants                 | manque sur les lignes faites main (amortissement, échelle de la fonction de lumière, tags)     |
| Historique des changements de propriété dans l’annulation            | `history.ts`         | fait (un pas par geste)                                                  | nommé dans l’Historique d’annulation                                                           |

## Historique d’annulation, vérification de la carte, recherche dans le niveau

| Fonction                                                                        | ADS                    | État avant                                                       | Plan                                                                                                                                         |
| ------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Historique d’annulation : liste des transactions, clic pour y revenir | aucun (Historique Git) | ⌘Z / ⇧⌘Z seulement | panneau « Historique d’annulation » en bas, lignes d’`HistoryRow` d’ADS; actions `history.list`, `history.undoTo` |
| Effacer l’historique                           | aucun                  | à faire                                                          | bouton de la barre de titre, `history.clear` (l’état modifié reste juste)                                                                    |
| Vérification de la carte, journal de messages | `troubles` | départ du joueur au-dessus du vide, cartes de commandes, scripts | lignes dans Problèmes: asset manquant, modèle sans source valide, départs superposés, matière / son / effet introuvables; clic = sélection |
| Recherche dans le niveau : par nom, genre, valeur de propriété                             | aucun                  | `level.find` par nom, tag, genre                                 | `level.find` reçoit `property` / `value` ; la recherche de l’Organiseur appartient à son agent                                               |

## Bilan du lot (6 novembre 2026)

**Ajouté**, chaque fois avec son action :

- **Détails** : recherche en tête du panneau (`details.search`) ; multi-édition des acteurs du même
  genre en un pas, « Valeurs multiples » là où ils diffèrent, seules Transformation et Acteur pour
  des genres différents (`level.updateActor { ids }`, `engine.setActorFields { ids }`) ; Copier /
  Coller au clic droit d’une propriété décrite (la collure passe par le champ, donc par son action).
- **Historique d’annulation** : panneau en bas, pas nommés d’après leur action, clic pour y
  revenir, « Effacer l’historique », pour la scène et chaque document au premier plan
  (`history.list`, `history.undoTo`, `history.clear`).
- **Ctrl+B / ⌘B** (`content.findActorAssets`), « Sélectionner les acteurs qui l’utilisent »
  (`level.selectUsing`), fenêtre « Informations » d’ADS avec « Utilisé par », « Utilise » et la
  taille avec ce qu’il utilise (`files.info`), infobulles avec type, taille et date.
- **Vérification de la carte** dans Problèmes (`level.check`) ; **recherche dans le niveau** : `level.find` par propriété,
  valeur ou texte.
- **Filtres** par type avec barre de puces, **collections** et **favoris** (`content.view
{ filters, collection }`, `content.*Collection`, `content.setFavorite`), suivis par les
  déplacements.
- **Vignettes** : sons (forme d’onde), matières de surface (sphère), modèles compilés et types de
  végétation (rendus dans un monde caché), cache `.index/thumbnails/` porté d’ADS
  (`content.thumbnail`) ; les systèmes de particules gardent leur icône.

**Ajouté au deuxième passage** : colonne de droite ouverte à 460 px, la largeur qu’ADS donne à
une colonne dont le premier panneau demande de la place (le X / Y / Z replié des Détails restait
sous 30 px aux 260 px du châssis, composants et jetons identiques à ADS) ; historique
d’annulation des matières, interfaces, systèmes de particules, séquences, cartes de commandes et
graphes d’animation (`history.*`) ; « Valeurs multiples » sur les images des matières, les
réponses de collision et l’animation des modèles (`model.setAnimation { ids }`) ; lignes
d’« Utilisé par » / « Utilise » cliquables (la fenêtre se recentre, retour possible) ; favoris des
Détails (`details.setFavorite`, `details.search { favourites }`) et copier / coller d’une section
en un pas ; renommage en masse (`files.rename`) ; carte des tailles en cases proportionnelles ;
vignettes des systèmes de particules ; vignette d’une instance redessinée quand son parent change.

**Troisième passage** : une multi-édition n'écrit plus que le champ touché, fusionné dans la
valeur de chaque acteur (collision, amortissement, canaux de lumière, objets imbriqués du moteur ;
images, animation et axes l'étaient déjà par leur action) ; favoris et copier / coller sur les
champs du moteur, section entière pour une catégorie d'un seul objet ; historique des sons ; un
onglet de code dit qu'il garde le sien.

**Reste**, par priorité : la carte des tailles aux dépendances directes seulement ; le collage
d'une catégorie du moteur qui couvre deux objets (deux pas) ; l'historique du texte des scripts,
que Monaco ne liste pas.
