# La bibliothèque de modèles

Tout ce que l’éditeur sait créer part d’un modèle : **1453 modèles** au 8 novembre 2026. Cette page les liste par type et par famille. La même liste, à jour, est dans le panneau **Bibliothèque** et dans l’action `library.list` (nom, description, famille, action à appeler).

Chaque modèle est un document normal, fait uniquement de ce que le moteur et l’éditeur savent déjà faire : aucun code spécial, rien de caché. Ce que le moteur ne permet pas encore est dans [ecarts-moteur.md](ecarts-moteur.md) (« Bibliothèque de modèles »).

| Type                       | Modèles | Créer avec                                                 |
| -------------------------- | ------: | ---------------------------------------------------------- |
| Effets de particules       |     758 | `particleSystem.create { template }`                       |
| Séquences                  |     156 | `levelSequence.create { template }`                        |
| Matières et effets d’écran |     273 | `material.create { template }`                             |
| Interfaces                 |      85 | `gui.create { template }`                                  |
| Cartes de contrôles        |      34 | `inputMap.create { preset }`                               |
| Scènes                     |      51 | `level.create { template }`, `project.create { template }` |
| Types de feuillage         |      42 | `foliage.createTypeAsset { template }`                     |
| Graphes d’animation        |      20 | `animationGraph.create { preset }`                         |
| Tables de données          |       3 | `dataTable.create { template }`                            |
| Couches HLOD               |       4 | `hlodLayer.create { template }`                            |
| Images                     |      12 | `image.create { template }`                                |
| Scripts                    |      15 | `script.create { template }`                               |

## Effets de particules

**Essentiels** (7) : Feu, Fumée, Étincelles, Pluie, Poussière, Magie, Vide.

**Feu** (55) : Allumette, Bougie, Briquet, Chandelier, Lanterne, Brûleur de gaz, Flamme de gaz, Chalumeau, Papier en feu, Torche, Brasero, Braises de barbecue, Feu de camp, Feu mourant, Feu de cheminée, Feu au vent, Bidon en feu, Pneu en feu, Feu de pétrole, Flaque en feu, Traînée d’essence, Corps en feu, Buisson en feu, Feu d’herbes, Arbre en feu, Grand bûcher, Voiture en feu, Maison en feu, Entrepôt en feu, Front de forêt, Mur de feu, Brasier, Colonne de feu, Jet de gaz, Torchère, Piège à flammes, Flamme de scène, Lance-flammes, Souffle de dragon, Cocktail Molotov, Boule de feu, Braises, Tempête de braises, Ruines fumantes, Flamme bleue, Flamme verte, Flamme violette, Feu de magnésium, Flamme colorée, Thermite, Feu infernal, Flamme spectrale, Flamme cartoon, Cercle de feu, Cerceau de feu.

**Explosions** (76) : Mini explosion, Petite explosion, Explosion moyenne, Grande explosion, Énorme explosion, Bombe atomique, Pétard, Pétards en chaîne, Gros pétard, Grenade, Impact de roquette, Obus de mortier, Obus de char, Obus d’artillerie, Bombe d’avion, Bombe lourde, Tapis de bombes, Tir de barrage, Sous-munitions, Éclat de DCA, Explosion en l’air, Mine antipersonnel, Mine antichar, Charge de C4, Grosse charge C4, Charge de brèche, Bâton de dynamite, Fagot de dynamite, Tir de carrière, Démolition, Conduite de gaz, Bouteille de gaz, Citerne de propane, Baril de carburant, Voiture qui saute, Camion-citerne, Raffinerie, Crash d’avion, Munitions en feu, Dépôt de munitions, Réaction en chaîne, Onde de poussière, Terre : petite, Terre : moyenne, Terre : grande, Explosion enterrée, Boue, Roche, Eau : petite, Eau : moyenne, Eau : grande, Grenade sous-marine, Coup de torpille, Neige : petite, Neige : moyenne, Neige : grande, Sable : petite, Sable : moyenne, Sable : grande, Chaudière, Transfo sur poteau, Transformateur, Éclat électrique, Éclair IEM, Plasma : petite, Plasma : moyenne, Plasma : grande, Antimatière, Réacteur, Explosion spatiale, Vaisseau qui saute, Explosion toxique, Bombe fumigène, Grenade aveuglante, Boum cartoon, Bombe cartoon.

**Armes** (66) : Tir de derringer, Tir de pistolet, Pistolet silencieux, Tir de revolver, Tir de magnum, Pistolet en rafale, Compensateur, Mitraillette, Tir de carabine, Tir de fusil, Fusil d’assaut, Rafale de trois, Fusil silencieux, Cache-flamme, Frein de bouche, Fusil de précision, Tir de sniper, Sniper à frein, Fusil-mitrailleur, Mitrailleuse lourde, Minigun, Canon automatique, Fusil à pompe, Fusil automatique, Canon scié, Canons doubles, Pistolet à silex, Tir de mousquet, Canon de marine, Canon de char, Obusier, Tir de mortier, Lance-grenades, Souffle de RPG, Canon à plasma, Tir de laser, Arme à impulsions, Tir de blaster, Canon électrique, Traçantes orange, Traçantes rouges, Traçantes vertes, Traçantes blanches, Traçantes colorées, Traçantes en flot, Tirs de DCA, Rayon laser, Trait de blaster, Boule de plasma, Tuyère de roquette, Traînée de missile, Traînée de RPG, Traînée blanche, Traînée noire, Leurres thermiques, Sillage de torpille, Canon qui fume, Fumée de poudre, Douilles éjectées, Cartouches, Grenade fumigène, Fumigène coloré, Gaz lacrymogène, Fusée à main, Tir de détresse, Fusée éclairante.

**Impacts** (57) : Impact béton, Gros impact béton, Impact brique, Gros impact brique, Impact roche, Gros impact roche, Impact bitume, Gros impact bitume, Impact carrelage, Gros carrelage, Impact métal, Gros impact métal, Impact tôle, Gros impact tôle, Impact bois, Gros impact bois, Impact terre, Gros impact terre, Impact sable, Gros impact sable, Impact neige, Gros impact neige, Impact boue, Gros impact boue, Impact eau, Gros impact eau, Impact verre, Gros impact verre, Impact glace, Gros impact glace, Impact plastique, Gros plastique, Impact feuillage, Gros feuillage, Impact chair, Gros impact chair, Chevrotine, Ricochet, Ricochet béton, Ricochet terre, Choc d’épées, Gros choc d’armes, Lame sur pierre, Hache sur bouclier, Impact d’énergie, Impact de plasma, Gros impact plasma, Impact de laser, Gros impact laser, Sang : touché, Sang : gerbe, Sang : brume, Sang : tête, Sang : au sol, Gore, Sang noir, Sang d’alien.

**Fumée** (54) : Encens, Encens de temple, Cigarette, Pipe, Bougie soufflée, Tasse fumante, Bouilloire, Marmite, Haleine froide, Vapotage, Fumée de cheminée, Fumée de camp, Fumée de barbecue, Feu qui couve, Colonne de pneu en feu, Épave fumante, Immeuble en feu, Feu de forêt, Fumée noire, Fumée blanche, Fumées lointaines, Volcan, Cheminée d’usine, Aéroréfrigérant, Cheminée de navire, Locomotive, Camion diesel, Pot d’échappement, Pot en hiver, Moteur deux-temps, Char d’assaut, Dérapage, Radiateur, Bouche de vapeur, Fuite de vapeur, Soupape, Plaque d’égout, Source chaude, Fumerolle, Hammam, Glace carbonique, Machine à fumée, Extincteur, Pouf de fumée, Fumée colorée, Fumigène rouge, Fumigène orange, Fumigène vert, Fumigène violet, Écran de fumée, Poudre noire, Gaz toxique, Gaz de combat, Gaz de marais.

**Météo** (54) : Bruine fine, Crachin, Pluie légère, Pluie moyenne, Forte pluie, Mousson, Tempête de pluie, Pluie battante, Averses en rafales, Pluie et soleil, Rideau de pluie, Bruine verglaçante, Neige fondue, Impacts de pluie, Flocons épars, Neige légère, Neige moyenne, Forte neige, Neige mouillée, Poudreuse, Poudre de glace, Blizzard, Jour blanc, Neige soufflée, Bourrasques, Grêle, Orage de grêle, Chute de cendres, Tempête de cendres, Tempête de sable, Tempête de terre, Mur de sable, Sable qui court, Coup de vent, Feuilles d’automne, Rafale de feuilles, Feuilles d’été, Feuilles mortes, Aiguilles de pin, Fleurs de cerisier, Pétales de rose, Graines d’érable, Coton de peuplier, Banc de brouillard, Brouillard épais, Brouillard roulant, Brume de mer, Mer de nuages, Smog, Couche de nuages, Nuages d’orage, Nuage de col, Ciel d’orage, Orage lointain.

**Liquides** (61) : Fontaine, Fontaine de place, Fontaine murale, Cascade, Grande chute, Pied de cascade, Filet d’eau, Déversoir, Éclaboussure, Caillou dans l’eau, Flaque, Plongeon, Goutte à goutte, Bord de toit, Gouttes de grotte, Lance, Tuyau d’arrosage, Lance d’incendie, Nettoyeur, Arroseur, Sprinkler, Rampe d’irrigation, Robinet, Douche, Fuite, Tuyau éclaté, Borne arrachée, Gouttière, Gouttière pleine, Seau renversé, Embruns, Sillage, Coup de mer, Vagues, Rapides, Évent, Geyser, Bulles, Plongeur, Eau bouillante, Soda, Champagne, Bulles de savon, Sang qui goutte, Jet de sang, Coulée de peinture, Bombe de peinture, Vin, Lait, Miel, Goudron, Produit chimique, Métal en fusion, Bave, Fuite d’huile, Acide, Jet de lave, Boue projetée, Marmite de boue, Nuage d’encre, Égout.

**Magie** (50) : Aura de soin, Onde de soin, Aura de bouclier, Orbe arcanique, Éclat arcanique, Nuage de poison, Aura de givre, Éclats de glace, Sort de foudre, Boule de feu tenue, Malédiction, Rayon sacré, Zone d’invocation, Arrivée téléportée, Portail, Âmes errantes, Poussière de fée, Bonus, Malus, Charge de sort, Canalisation, Incantation au sol, Trait magique, Impact magique, Zone de sort, Invocation, Départ téléporté, Résurrection, Arme enchantée, Lame de feu, Lame de givre, Lame de foudre, Lame empoisonnée, Potion qui bout, Chaudron, Potion brisée, Souffle magique, Sortie de tombe, Bout de baguette, Pluie d’étoiles, Aura de puissance, Métamorphose, Bouclier brisé, Dissipation, Sort raté, Lévitation, Invisibilité, Charme, Plumes d’ange, Âme libérée.

**Écoles de magie** (50) : Trait de feu, Nova de feu, Sol en feu, Pluie de feu, Chute de météore, Impact de météore, Trait de givre, Nova de givre, Sol gelé, Tempête de glace, Trait de foudre, Coup de tonnerre, Aura statique, Champ d’éclairs, Rocher lancé, Éruption de roche, Séisme, Peau de pierre, Lame de vent, Tourbillon, Aura de vent, Trait d’eau, Geyser magique, Pluie de soin, Bouclier de bulles, Éclat d’épines, Gerbe de feuilles, Floraison, Enchevêtrement, Nova sacrée, Châtiment, Bénédiction, Bouclier divin, Sol sacré, Trait d’ombre, Nova d’ombre, Zone de néant, Pas de l’ombre, Trait de sang, Nova de sang, Drain de vie, Rituel de sang, Missile arcanique, Salve arcanique, Runes au sol, Regain de mana, Temps suspendu, Faille temporelle, Hâte, Champ de lenteur.

**Science-fiction** (41) : Propulseur, Postcombustion, Jet de plasma, Noyau d’énergie, Champ de force, Arc électrique, Court-circuit, Étoiles en vitesse, Poussière spatiale, Tempête ionique, Bruit d’hologramme, Balayage montant, Moteur de chasseur, Moteur de frégate, Moteur de croiseur, Jets de manœuvre, Moteur ionique, Patin antigrav, Saut en vitesse, Sortie de saut, Charge de laser, Brûlure au laser, Coup sur bouclier, Bouclier effondré, Impulsion IEM, Cœur de réacteur, Fusion de réacteur, Évent cryogénique, Holo en panne, Téléporteur, Matérialisation, Bave alien, Crachat d’acide, Nanorobots, Débris spatiaux, Brèche de coque, Robot endommagé, Flot de données, Rayon tracteur, Rétrofusées, Camouflage optique.

**Industrie et machines** (35) : Soudure, Meuleuse, Forge, Câble arraché, Sciure, Poussière de béton, Effondrement, Chute de pierres, Souffle au sol, Décollage de fusée, Poussière de pas, Retombée au sol, Terre de rallye, Vanne de vapeur, Perçage du métal, Perçage de roche, Marteau-piqueur, Sablage, Poussière de tapis, Tronçonneuse, Souffle de rotor, Souffle d’hélice, Chenilles de char, Coup de frein, Burnout, Poussière de drift, Réception de saut, Fuite hydraulique, Chalumeau coupant, Goulotte de grain, Haut fourneau, Retour de flamme, Moteur cassé, Freins de train, Gerbe de terre.

**Ambiance** (58) : Poussières, Rayon de lumière, Grenier, Lueur de bougie, Grange, Contre-jour, Air profond, Coucher de soleil, Brume de lune, Lueurs floues, Salle enfumée, Brume de concert, Boîte de nuit, Néons, Air de vaisseau, Mine, Crypte, Brume au sol, Sous-bois, Marais, Lande hantée, Air du désert, Air polaire, Prairie d’été, Braises volantes, Étincelles lentes, Champ de bataille, Zone de guerre, Sous l’eau, Vase soulevée, Neige marine, Plancton, Méduses, Banc de poissons, Pollen, Spores, Champignons, Pissenlit, Poudre de papillon, Neige au réverbère, Pluie au réverbère, Plumes, Reflets sur l’eau, Lucioles, Nuit de lucioles, Moucherons, Moustiques, Mouches, Essaim d’abeilles, Colonne d’insectes, Chauves-souris, Oiseaux au loin, Champ d’étoiles, Scintillement, Étoiles filantes, Voie lactée, Aurore, Nébuleuse.

**Retours de jeu** (49) : Pièce ramassée, Objet ramassé, Orbes d’expérience, Niveau gagné, Bonus de puissance, Point de contrôle, Réapparition, Coup porté, Coup critique, Étourdi, Traînée, Bouffée de dash, Bouffée de saut, Pouf cartoon, Mort en fumée, Balise, Coup bloqué, Parade parfaite, Combo, Coup final, Attaque chargée, Essoufflé, Endurance rendue, Endormi, Dégât de poison, Dégât de brûlure, Dégât de gel, Saignement, Décharge, Foulées, Glissade murale, Double saut, Dash, Glissade, Frappe au sol, Accélérateur, Tremplin, Contrôle validé, Marqueur de quête, Objet interactif, Bloc détruit, Points marqués, But marqué, Victoire, Défaite, Ennemi qui arrive, Zone d’alerte, Boss en colère, Perte de bonus.

**Butin** (16) : Objet commun, Objet peu commun, Objet rare, Objet épique, Objet légendaire, Faisceau commun, Faisceau peu commun, Faisceau rare, Faisceau épique, Faisceau légendaire, Soin ramassé, Mana ramassé, Munitions prises, Coffre ouvert, Fontaine de pièces, Serrure ouverte.

**Fête** (29) : Confettis, Pluie de confettis, Artifice rouge, Artifice doré, Artifice tricolore, Gerbe d’artifice, Cierge magique, Ballon qui éclate, Paillettes disco, Pivoine, Saule, Chrysanthème, Palmier, Stroboscope, Bouquet final, Fusée au départ, Sphère arc-en-ciel, Canon à confettis, Cotillon, Serpentins, Boule à neige, Carnaval, Pluie d’or, Pyro de scène, Étincelles froides, Jet de CO2, Lanternes volantes, Lancer de pétales, Fontaine à gâteau.

## Séquences

**Essentiels** (5) : Cinématique, Dialogue, Introduction, Jeu, Personnalisée.

**Mouvements de caméra** (39) : Travelling avant, Avance lente, Avance rapide, Travelling arrière, Recul lent, Latéral gauche, Latéral droit, Monte tout droit, Descend tout droit, Grue montante, Grue descendante, Panoramique gauche, Panoramique droit, Tour d’horizon, Bascule haut, Bascule bas, Tour complet, Tour rapide, Demi-tour, Plateau tournant, Arc gauche, Arc droit, Spirale montante, Spirale plongeante, Zoom avant, Zoom arrière, Vertigo avant, Vertigo arrière, Plan penché, Panoramique filé, Approche lente, Recul révélateur, Descente du ciel, Vue du ciel, Lever du sol, Survol, Traversée, Plan suivi, Glissière lente.

**Tremblements de caméra** (11) : Caméra à l’épaule, Petite secousse, Secousse moyenne, Forte secousse, Onde d’explosion, Séisme, Vibration véhicule, Turbulences, Respiration, Balancement de pas, Tangage ivre.

**Temps forts du récit** (15) : Plan d’ensemble, Intro de scène, Ouverture en grue, Entrée du boss, Révélation héros, Tour de victoire, Fin de partie, Générique, Bande-annonce, Entrée du titre, Montrer l’objectif, Visite de la scène, Flottement de rêve, Départ final, Chute du joueur.

**Dialogues** (9) : Plan à deux, Champ-contrechamp, Par-dessus l’épaule, Discussion à trois, Interview, Monologue, Marche et parle, Large et gros plans, Duel de regards.

**Scènes d’action** (11) : Zoom choc, Poursuite, Explosion, Coup d’impact, Révélation lente, Embuscade, Tonneau, Recul d’arme, Réception lourde, Accélération, Lunette de visée.

**Effets de lumière** (22) : Lumière vacillante, Bougie, Lueur de feu, Torche portée, Lampe qui balance, Stroboscope, Éclair, Orage, Alarme, Gyrophare, Néon grésillant, Extinction, Allumage, Souffle lumineux, Disco, Arc-en-ciel, Chaud vers froid, Éclats de tir, Balayage de spot, Lever de soleil, Coucher de soleil, Jour vers nuit.

**Objets animés** (32) : Porte battante, Porte coulissante, Herse, Pont-levis, Plateforme navette, Ascenseur, Mur coulissant, Trappe, Levier, Rotation, Rotation rapide, Moulin, Lame de scie, Flottement, Objet à ramasser, Pendule, Lame pendulaire, Apparition, Disparition, Pulsation, Gelée, Pulsation couleur, Cycle de couleurs, Flash de dégâts, Clignotement, Tapis roulant, Piège à pointes, Presse, Rebonds, Chute et rebond, Vibration, Rocher qui roule.

**Boucles de jeu** (12) : Ronde en ligne, Ronde en carré, Fond de menu, Mode démo, Dérive au repos, Cycle jour-nuit, Cycle de danger, Porte minutée, Balise, Compte à rebours, Minuteur de vagues, Pulsation musicale.

## Matières et effets d’écran

**Essentiels** (10) : Par défaut, Métal, Verre, Lumineux, Graphe, Fonction de lumière, Post-traitement, Volume, Fonction, Instance.

**Métaux** (20) : Or, Or rose, Argent, Platine, Cuivre, Bronze, Laiton, Fer, Fonte, Acier, Inox, Métal à canon, Aluminium, Chrome, Miroir, Titane, Nickel, Zinc, Tungstène, Plomb.

**Métaux usés** (14) : Acier brossé, Alu brossé, Or brossé, Acier rouillé, Fer très rouillé, Cuivre oxydé, Bronze ancien, Argent noirci, Acier galvanisé, Cuivre martelé, Tôle ondulée, Acier de Damas, Métal griffé, Acier chauffé.

**Peintures** (11) : Peinture mate, Peinture satinée, Peinture brillante, Apprêt gris, Émail, Laque noire, Laque rouge, Vert militaire, Jaune sécurité, Bandes danger, Peinture écaillée.

**Plastiques et céramiques** (11) : Plastique blanc, Plastique noir, Plastique rouge, Plastique jouet, Caoutchouc, Pneu, Silicone, Vinyle, Fibre de carbone, Céramique, Porcelaine.

**Peintures auto** (11) : Carrosserie rouge, Carrosserie bleue, Carrosserie noire, Carrosserie blanche, Carrosserie grise, Carrosserie verte, Carrosserie jaune, Carrosserie orange, Paillettes, Nacré, Covering mat.

**Minéraux** (21) : Béton, Béton ciré, Asphalte, Asphalte mouillé, Plâtre, Marbre blanc, Marbre noir, Granit, Grès, Calcaire, Ardoise, Basalte, Obsidienne, Argile, Terre cuite, Brique unie, Mur de briques, Carrelage, Craie, Roche, Gravier.

**Bois** (11) : Chêne, Noyer, Pin, Acajou, Merisier, Bouleau, Ébène, Bois flotté, Bois verni, Planches, Bois calciné.

**Organique** (12) : Peau claire, Peau mate, Peau foncée, Peau de zombie, Cire, Os, Cuir, Cuir noir, Carapace, Écailles, Œil, Cheveux.

**Nature** (12) : Écorce, Feuille, Feuille d’automne, Feuilles au vent, Herbe, Herbe sèche, Mousse, Boue, Terre, Sable, Neige, Glace.

**Tissus** (14) : Coton, Lin, Velours, Jean, Soie, Satin, Laine, Feutre, Toile, Toile de jute, Daim, Moquette, Drapeau, Tartan.

**Verres** (11) : Verre clair, Verre dépoli, Verre teinté, Verre de bouteille, Verre ambré, Verre bleu, Cristal, Acrylique, Vitre, Vitrail, Vitre sous la pluie.

**Pierres précieuses** (11) : Diamant, Rubis, Émeraude, Saphir, Améthyste, Topaze, Quartz, Ambre, Jade, Perle, Opale.

**Liquides** (12) : Eau, Océan, Piscine, Eau de marais, Huile de moteur, Lait, Miel, Vin rouge, Café, Sang, Bave, Mercure.

**Lumineux** (12) : Néon rouge, Néon rose, Néon violet, Néon bleu, Néon cyan, Néon vert, Néon jaune, Néon blanc, LED froide, LED chaude, Filament, Lumière noire.

**Effets de surface** (16) : Lave, Hologramme, Champ de force, Dissolution, Flux d’énergie, Portail, Plasma, Fantôme, Lueur pulsée, Éclairs, Arc-en-ciel, Neige de télé, Surface solaire, Ciel étoilé, Cristal lumineux, Irisé.

**Stylisé et outils** (12) : Dessin animé, Sans lumière, Fil de fer, Fil de fer néon, Capteur d’ombres, Facettes, Rendu argile, Grille de maquette, Damier, Grille néon, Voir les UV, Voir les normales.

**Effets d’écran** (30) : Pluie sur l’écran, Givre sur l’écran, Noir et blanc, Sépia, Vignette, Grain de film, Aberration, Vision nocturne, Vision thermique, Sous l’eau, Écran cathodique, Pixelisé, Postérisé, Négatif, Brume de chaleur, Ivresse, Dégâts, Fondu, Lueur de rêve, Brouillard écran, Bande dessinée, Bleu et orange, Sans blanchiment, Bandes noires, Fisheye, Glitch, Flou radial, Netteté, Lunette de visée, Console portable.

**Fonctions de lumière** (12) : Stores, Croisée, Scintillement, Lueur de bougie, Néon qui grésille, Stroboscope, Ombres de nuages, Sous les feuilles, Caustiques, Boule à facettes, Gyrophare, Ombre de pales.

**Volumes** (10) : Brouillard dense, Fumée, Gaz toxique, Nuage de poussière, Brume au sol, Vapeur, Tempête de sable, Brume magique, Eau trouble, Lueur de feu.

## Interfaces

**Essentiels** (6) : Vide, HUD, Menu principal, Menu de pause, Menu + contrôles, Pause + contrôles.

**HUD par genre** (15) : HUD de tir, HUD de RPG, HUD de course, HUD de plateforme, HUD de survie, HUD de stratégie, Tableau de score, HUD de combat, HUD de vol, HUD spatial, HUD de défense, HUD de gestion, HUD furtif, HUD d’horreur, HUD de puzzle.

**Éléments de HUD** (14) : Réticule, Invite d’action, Barre de boss, Notification, Succès débloqué, Chrono, Objectifs, Mini-carte, Voile de dégâts, Raccourcis, Cap, Fil de combat, Action maintenue, Bandeau d’annonce.

**Dialogues** (6) : Boîte de dialogue, Dialogue à choix, Sous-titres, Roman visuel, Conseil, Lettre à lire.

**Cinéma** (9) : Bandes 2,39:1, Bandes 4:3, Carton de titre, Carton de chapitre, Lieu et date, Citation, Passer, Viseur de caméra, Repères de cadrage.

**Menus** (10) : Menu latéral, Menu en bandeau, Menu médiéval, Menu futuriste, Menu d’arcade, Pause latérale, Pause épurée, Pause et mission, Confirmation, Saisie du nom.

**Réglages** (4) : Réglages de jeu, Réglages audio, Réglages vidéo, Liste des touches.

**Écrans de partie** (11) : Écran d’accueil, Chargement, Fin de partie, Victoire, Générique, Choix de scène, Sauvegardes, Personnages, Difficulté, Classement, Bilan de manche.

**Jeu de rôle** (7) : Inventaire, Boutique, Journal de quêtes, Fiche du héros, Compétences, Fabrication, Carte du monde.

**Téléphone** (3) : Manette tactile, HUD de téléphone, Menu de téléphone.

## Cartes de contrôles

**Essentiels** (5) : Studio, Personnage, Véhicule, Vol, Menu.

**À pied** (8) : Tir subjectif, Action 3e personne, Infiltration, Survie, RPG vue de dessus, Deux sticks, Plateforme 2D, Metroidvania.

**Conduite** (5) : Course auto, Kart, Moto, Bateau, Char.

**Vol** (4) : Hélicoptère, Avion de chasse, Vol spatial, Drone.

**Arcade et sport** (5) : Combat, Sport d’équipe, Rythme, Blocs à empiler, Pointer-cliquer.

**Gestion** (2) : Stratégie, Construction.

**Caméra et menus** (5) : Mode photo, Cinématique, Dialogue, Menu à onglets, Spectateur.

## Scènes

**Essentiels** (11) : Vide, Base, 1re personne, 3e personne, Vue de dessus, Voiture, Avion, Studio photo, Cinéma, Architecture, Post-traitement.

**Lumière du jour** (8) : Grand soleil, Éclaircies, Heure dorée, Coucher de soleil, Désert à midi, Plage tropicale, Clairière, Aube en montagne.

**Météo** (7) : Ciel couvert, Matin brumeux, Soir de pluie, Orage, Neige, Blizzard, Tempête de sable.

**Nuit** (5) : Heure bleue, Clair de lune, Nuit néon, Feu de camp, Horreur.

**Intérieurs** (5) : Salon chaleureux, Open space, Entrepôt, Galerie de musée, Grotte.

**Studios** (6) : Studio blanc, Studio noir, Plateau tournant, Portrait, Fond vert, Showroom auto.

**Spectacle** (3) : Théâtre, Concert, Stade de nuit.

**Ailleurs** (6) : Sous l’eau, Espace profond, Surface lunaire, Planète étrangère, Caverne de lave, Couloir sci-fi.

## Types de feuillage

**Essentiels** (5) : Par défaut, Arbre, Buisson, Herbe, Rocher.

**Arbres** (6) : Conifère, Feuillu, Palmier, Arbre mort, Jeune arbre, Bambou.

**Arbustes** (5) : Haie, Fougère, Broussaille, Cactus, Figuier de Barbarie.

**Fleurs** (3) : Fleurs sauvages, Massif de fleurs, Grandes fleurs.

**Herbes** (3) : Hautes herbes, Gazon, Herbe sèche.

**Cultures** (3) : Blé, Maïs, Vigne.

**Couvre-sol** (4) : Champignons, Mousse, Feuilles mortes, Brindilles.

**Pierres et bois** (5) : Galets, Pierres, Blocs rocheux, Éboulis, Bois flotté.

**Plantes d’eau** (5) : Roseaux, Algues, Varech, Nénuphars, Corail.

**Urbain** (3) : Détritus, Gravats, Débris.

## Graphes d’animation

**Essentiels** (1) : Personnage.

**Boucles** (9) : Repos, Respiration, Mallette, Joyeux, Triste, Change d’appui, Attentes variées, Marche, Saut.

**Déplacement** (5) : Repos et marche, Sans saut, Sans pas de côté, Départ et arrêt, Saut en course.

**Mélanges** (2) : Marche et côté, Toutes directions.

**Réactions** (3) : Bruits de pas, Chute, Personnage complet.

## Tables de données

**Essentiels** (3) : Vide, Objets, Ennemis.

## Couches HLOD

**Essentiels** (4) : Allégé, Fusionné, Simplifié, Silhouette.

## Images

**Essentiels** (5) : Texture, Transparente, Ciel 2:1, Écran, Icône.

**Tailles** (4) : Texture 512, Texture 2048, Texture 4096, Ciel 8K.

**Cartes de matière** (3) : Normale neutre, Rugosité moyenne, Masque noir.

## Scripts

**Essentiels** (6) : Vide, Rotation, Pièce, Arrivée, Lanceur, Porte.

**Conduite** (3) : Joueur, Voiture, Avion.

**Déplacement** (4) : Rail, Ronde, Orbite, Suiveur.

**Visée et plans** (2) : Regarde, Plan de caméra.
