# Audit : l’éditeur de matières de l'éditeur de référence dans l’éditeur

**Date :** 6 novembre 2026. **Références :** L'éditeur de référence (`Editor/MaterialEditor/Private` :


`Runtime/Engine/Public/Materials`:,
`MaterialExpression*.h`;
), AI Desktop Studio (ADS, `features/material`, `rule-formats`) et le moteur
épinglé (`docs/sdk/material-graph*`, `world/material/graph`).

**Lecture.** Une ligne par fonction de l'éditeur de référence. _État_ : **fait** (avant ce lot), **ajouté** (ce lot),
**partiel**, **à faire**, **manque au moteur** (voir `ecarts-moteur.md` et son historique dans git).

## Le format : `.mtlx` (MaterialX 1.39), celui d’ADS

La règle d’ADS (`.claude/skills/rule-formats`) interdit toute extension inventée et nomme le format
des matières : **MaterialX 1.39**. Une matière (ou une instance) de l’éditeur est donc un `.mtlx`,
fait comme ADS les fait :

- la **partie standard** est celle qu’une autre application lit : un `standard_surface` nourri de
  `tiledimage` (couleur, rugosité, métal, normale, émission), écrite par l’écrivain d’ADS porté à
  l’octet près (`shared/domain/materialX.ts`, `materialXFile.ts`, `xmlText.ts`) ;
- l’**état de l’éditeur** voyage tel quel dans l’attribut du studio (`aidesktopstudiostate`), sous
  `trillion3d` : domaine, propriétés (mode de fusion, double face, seuil), attributs de base, graphe
  de nœuds, ou, pour une instance, son parent et ses surcharges ; à côté, le bloc `material` qu’ADS
  lit, si bien qu’ADS ouvre le même fichier sur sa couleur, sa rugosité, son métal et son émission ;
- un `.mtlx` d’ADS ou d’ailleurs s’ouvre sur sa partie standard et le bloc d’ADS ; un fichier qui
  contient plus que ce que l’éditeur réécrit (une seconde matière, un `look`, une entrée `coat`)
  s’ouvre mais refuse d’être enregistré, comme chez ADS.

Pourquoi pas un `.json` : ce serait l’extension inventée que la règle refuse, et un projet doit
passer d’ADS à l’éditeur sans perte. Limite connue : le graphe n’est pas encore traduit en nœuds
MaterialX (`add`, `multiply`…) ; un autre lecteur voit les attributs de base.

## Le périmètre de cette version

Un éditeur qui marche, instances comprises, plutôt qu’un éditeur immense et cassé : document et
modèles, graphe des nœuds que le moteur compile (palette, fils, aperçu, erreurs sur les nœuds),
paramètres et instances, domaines surface et fonction de lumière, porté par les acteurs en jeu et à
l’export, chaque geste une action annulable. Ce lot ajoute les fonctions de matière, les domaines
post-process et volume, le modèle d’éclairage « depuis le graphe », les aperçus par nœud, les
commentaires, les réacheminements, le copier-coller, une palette mieux cherchable et l’instance
dynamique des scripts. La traduction du graphe en nœuds MaterialX vient ensuite.

## Fonctions

| Fonction de l'éditeur de référence                     | Source de référence                                        | ADS                          | Moteur                                                   | État                                                                                                                                                                                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------- | ---------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matière, document à part | | document Matière (`.mtlx`) | `material.*` | ajouté: onglet `material`, « Nouveau… » (7 modèles), Navigateur, ⌘S ⌘Z |
| Graphe de nœuds |, `SGraphEditor` | absent (formulaires) | `material.graph(domain)`, 61 nœuds | ajouté: canevas, fils, déplacement, Suppr, Alt+clic, zoom, défilement, « Tout cadrer » (F) |
| Palette | | — | `NODE_SPECS` (table non publiée) | ajouté: menu du clic droit, par catégorie, depuis `public/engine/material-graph.json` généré des tables du moteur; recherche par mots du nom, de ce que fait le nœud ou de sa famille, sans accents, flèches et Entrée; un fil lâché sur le fond l’ouvre |
| Nœud de la matière (ses entrées)                       | `MaterialGraphNode_Root`                                   | —                            | `DOMAIN_OUTPUTS`                                         | ajouté : une entrée par sortie que le domaine lit                                                                                                                                                                                                           |
| Compilation, erreurs sur les nœuds | (« ERROR! ») | — | `compileGraph` (sans GPU), interne | ajouté: le compilateur du moteur, empaqueté pour la page, nomme le nœud; une erreur de type, que le moteur ne place pas, est trouvée nœud par nœud |
| Statistiques | | — | aucun coût publié | partiel: nœuds atteints, lectures de texture, compile ou non; le coût en instructions manque au moteur |
| Aperçu sphère, cube, plan, cylindre | | `MaterialRenderer`, 5 formes | `createWorld` | ajouté: monde à part, les 5 formes d’ADS, ciel ou studio, rotation, recentrer; une fonction de lumière vue par une lampe |
| Aperçu par nœud                                        | `MaterialGraphNode` (preview)                              | —                            | `capture.surface`                                        | ajouté : outil « Aperçus des nœuds », la valeur de chaque nœud sur un carré (un monde caché, une capture par nœud, gardée tant que l’amont ne change pas)                                                                                                   |
| Paramètres scalaire, vecteur, texture |… | — | `scalarParameter`, `vectorParameter`, `textureParameter` | ajouté: valeurs par `set`, rien ne recompile; groupe (`Group`) |
| Interrupteur statique | | — | aucun | ajouté: résolu par l’éditeur avant le moteur |
| Instance de matière | | — | aucune notion d’instance | ajouté: parent (matière ou instance), surcharges, remise au parent, chaîne refusée si elle boucle; sans graphe, chaque attribut de base est un paramètre |
| Surcharges de propriétés | | — | — | ajouté: mode de fusion, double face, seuil, modèle d’éclairage, emplacement, priorité et alpha du post-process |
| Instance dynamique (script) | | — | `g.set` | ajouté: `self.material` (`setScalar`, `setVector`, `setColor`, `setTexture`, `setSwitch`, `reset`), propre à l’acteur, documenté dans `scripts.md` |
| Collection de paramètres | | — | aucune | manque au moteur |
| Fonctions de matière | | — | aucun sous-graphe: aplati par l’éditeur | ajouté: un `.mtlx` de type fonction (nœuds Entrée et Sortie de fonction), appelé par un nœud « Appel de fonction »; l’éditeur l’aplatit avant le moteur (`materialParts.ts`), fonctions dans des fonctions comprises |
| Domaine surface | | — | toutes les sorties | ajouté |
| Domaine fonction de lumière | | — | `material.lightPattern({ graph })` | ajouté: le champ « fonction de lumière » d’une lampe prend un `.mtlx` |
| Domaines post-process, volume | | — | `material.postProcess`, `material.volume` | ajouté: post-process porté par les « Matières de post-traitement » des Réglages du monde (emplacement, priorité, alpha); volume porté par un maillage, dans le brouillard volumétrique; un modèle chacun |
| Domaine décal | | — | absent | manque au moteur |
| Modes de fusion | | — | `transparent`, `blending`, `alphaTest`, masque | ajouté: opaque, masqué, translucide, additif, multiplié; AlphaComposite et AlphaHoldout manquent au moteur |
| Modèles d’éclairage                                    | `MSM_*`                                                    | —                            | `shadingModel`, sortie `shadingModel`                    | ajouté : sans graphe, les attributs de base ; avec un graphe, le modèle de la matière ou « Depuis le graphe » (`fromMaterialExpression`), la sortie grisée sinon                                                                                            |
| Double face                                            | `TwoSided`                                                 | —                            | `side`                                                   | ajouté                                                                                                                                                                                                                                                      |
| Textures dans le graphe | (Sampler Type) | canaux | `textureSample` | ajouté: image du projet, lecture couleur ou linéaire |
| Commentaires, reroutes, copier-coller, chercher | | — | — | ajouté: cadres de commentaire (C, titre, teinte, déplacent leurs nœuds), réacheminement (double-clic sur un fil), ⌘C ⌘V ⌘D; chercher dans le graphe à faire |
| Porter une matière (emplacement, glisser sur l’acteur) | `StaticMeshComponent` (Materials)                          | `modelSetMaterialDocument`   | `mesh.material`                                          | ajouté : « Fichier de matière » des Détails, glisser du Navigateur sur un maillage                                                                                                                                                                          |
| Créer une matière depuis un acteur                     | « Create Material » (Details)                              | —                            | —                                                        | ajouté : `material.extract` ; la matière propre de l’acteur reste dessous                                                                                                                                                                                   |
| Créer une instance                                     | « Create Material Instance »                               | —                            | —                                                        | ajouté : outil de la barre, `material.create { parent }`                                                                                                                                                                                                    |
| Suivi en direct, jeu, export | (Apply) | — | écritures entendues | ajouté: les acteurs suivent les modifications non enregistrées; le jeu et l’export lisent le `.mtlx` |
| Sorties décalage de position, déplacement, profondeur | | — | sorties du graphe | ajouté (offertes par le nœud de la matière) |
| Substrate, couches                                     | `Substrate*`                                               | —                            | fermetures (`slab`, `verticalLayer`)                     | à faire                                                                                                                                                                                                                                                     |
| Nœud Custom (HLSL) | | — | le moteur n’exécute aucun code de page | sans objet |
| Couleur de sommet | | — | refusée tant qu’une passe ne la porte pas | manque au moteur (absente de la palette) |

## Les actions

`material.list`, `get`, `nodes`, `check`, `create`, `set`, `assign`, `extract`, `setProperties`,
`setSurface`, `setPreview`, `setParameter`, `setParent`, `useGraph`, `addNode`, `removeNodes`,
`connect`, `disconnect`, `setNode`, `moveNodes`, `describeFunction`, `setPostMaterials`,
`insertReroute`, `addComment`, `setComment`, `copyNodes`, `pasteNodes`, `save`, `undo`, `redo` :
chaque bouton et chaque geste du canevas en appelle une, chacune un pas d’annulation de son fichier
(`assign`, `extract` et `setPostMaterials`, de la scène).

## Ce qui reste, par priorité

1. Écrire le graphe en nœuds MaterialX standard (`multiply`, `mix`, `texcoord`, `tiledimage`…)
   reliés au `standard_surface`, et les reconnaître à la lecture, pour qu’un autre outil voie le
   graphe et pas seulement les attributs de base.
2. Chercher dans le graphe (`FindInMaterial`) et des appels de fonction listés par fichier dans la
   palette.
3. Rafraîchir les broches d’un appel quand sa fonction change (aujourd’hui : rechoisir la fonction ;
   une sortie disparue est signalée sur l’appel).
4. Substrate et couches ; décal et couleur de sommet quand le moteur les porte.
