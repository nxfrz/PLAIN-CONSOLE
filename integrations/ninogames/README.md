# Suivi NinoGames dans Plain OS

Vous avez demandé d'intégrer les jeux et prochaines mises à jour de
[`nino-exe/ninogames`](https://github.com/nino-exe/ninogames). L'intégration
reste limitée au suivi de version ; Plain OS ne redistribue pas son catalogue
de jeux.

## Fonctionnalité présente

- À la première ouverture de l'onglet **Mises à jour**, Plain OS lit le
  `version.json` du dépôt configuré (par défaut `nino-exe/ninogames`).
- Il affiche le numéro de version et les notes disponibles.
- Il peut ouvrir la page de release associée dans le navigateur externe.
  L'archive publiée est une mise à jour destinée à Windows ; Plain OS ne la
  télécharge ni ne l'installe automatiquement.
- Le format est couvert par des tests HTTP locaux ; l'accès réseau de l'ISO
  live et l'affichage sur une machine réelle restent à valider.

## Ce qui n'est pas intégré

- Aucun jeu NinoGames n'est inclus ou ajouté à la bibliothèque.
- L'ISO Debian ne lance pas NinoGames : c'est un programme Windows et l'ISO
  n'embarque ni Wine ni Proton.
- Le build Windows de Plain OS peut lancer un `.exe` local choisi par
  l'utilisateur, mais ne bundle pas NinoGames, ses ressources ou ses
  dépendances. Son fonctionnement n'est donc pas garanti même si son
  exécutable est ajouté.
- Plain OS n'automatise pas les téléchargements de jeux depuis les sources
  tierces de NinoGames. Leur provenance et leurs licences ne sont pas validées
  par Plain OS.
- Le suivi de version n'est pas un système de mise à jour de Plain OS.

## Ajouter ses propres jeux

- Dans l'ISO Debian, ajoutez des exécutables Linux x86_64 ou des AppImage que
  vous avez le droit d'utiliser.
- Dans la version Windows `.exe`, vous pouvez ajouter vos applications ou jeux
  Windows `.exe` locaux.
- Pour un manifeste personnalisé, créez une liste JSON, puis :

  ```bash
  node plain-os/bin/make-catalog.mjs "Mes jeux" mes-jeux.json > catalog/mes-jeux.json
  ```

  Le format est décrit dans [docs/CATALOGUE.md](../../docs/CATALOGUE.md). Pour
  embarquer le manifeste dans l'ISO, placez-le sous `catalog/` avant de
  construire ; la version par défaut du catalogue est vide.

## Réglages

Dans **Paramètres → Dépôt NinoGames**, indiquez un dépôt GitHub au format
`propriétaire/dépôt`. Le fichier lu est `main/version.json` via
`raw.githubusercontent.com`.
