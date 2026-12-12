# Intégration NinoGames dans Plain OS

Le dépôt [`nino-exe/ninogames`](https://github.com/nino-exe/ninogames) contient
le code d'un lanceur Windows, pas les fichiers des jeux ni un manifeste de jeux
à distribuer. Plain OS n'en télécharge et n'en redistribue aucun.

## Jeux déjà installés (Windows)

Plain OS peut lire en lecture seule la bibliothèque locale NinoGames et afficher
ses jeux installés dans **Bibliothèque**. Il utilise le fichier par défaut
`%APPDATA%\NinoGames\sudata.json`. En mode portable, NinoGames place ses
fichiers dans `NinoGamesData\sudata.json`, à côté de son exécutable portable ;
choisissez ce fichier dans **Paramètres → Bibliothèque NinoGames → Parcourir…**
ou via **Configurer NinoGames…** dans la barre latérale. Le même sélecteur
permet de choisir le fichier d’une autre installation.

L’Accueil affiche les jeux NinoGames installés dans une rangée **Prêts à
jouer** : sélectionnez une carte pour lancer directement son `.exe`. Ils restent
visibles même si les listes SteamRIP ou AnkerGames sont disponibles. Si aucun
jeu n’est détecté et que les listes en ligne échouent, l’Accueil propose de
choisir `sudata.json`. Le bouton **Actualiser** de la Bibliothèque relit les
deux bibliothèques.

Seules les entrées marquées comme installées, avec un `.exe` existant sous leur
dossier d'installation, sont proposées. Plain OS lance ce `.exe` après votre
sélection, sans modifier le fichier `sudata.json` ni télécharger le jeu.
Cette intégration nécessite la version Windows de Plain OS ; l'ISO Linux ne
lance pas les exécutables Windows.

## Mise à jour du lanceur

L'onglet **Mises à jour** lit le `version.json` du dépôt configuré (par défaut
`nino-exe/ninogames`), affiche la dernière version publiée et ses notes, puis
ouvre sa page de release. Cela concerne **le lanceur NinoGames seulement**.
Plain OS ne l'installe pas automatiquement et ne gère pas les mises à jour
individuelles des jeux.

## Ce qui n'est pas intégré

- Le dépôt NinoGames ne contient pas la bibliothèque des fichiers de jeux ; son
  lanceur parcourt des sources tierces. Plain OS ne les scrape pas et ne lance
  pas leurs téléchargements.
- Aucun jeu NinoGames n'est inclus dans Plain OS ou dans ses installateurs.
- Le projet NinoGames n'indique pas de licence autorisant la redistribution de
  son code ou de ses ressources ; Plain OS ne les bundle pas.

Cette intégration donne accès uniquement aux exécutables déjà présents sur le
PC. Vérifiez que vous avez le droit d'utiliser les jeux et leurs fichiers.
