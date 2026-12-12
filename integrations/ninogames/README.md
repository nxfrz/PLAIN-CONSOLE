# Suivi NinoGames dans Plain OS

Vous avez demandé d'intégrer les jeux et prochaines mises à jour de
[`nino-exe/ninogames`](https://github.com/nino-exe/ninogames). L'intégration
actuelle est volontairement **en lecture seule** : le dépôt fournit un
lanceur Windows et un `version.json`, pas un catalogue de jeux Linux autonome.

## Fonctionnalité présente

- À la première ouverture de l'onglet **Mises à jour**, Plain OS lit le
  `version.json` du dépôt configuré (par défaut `nino-exe/ninogames`).
- Il affiche le numéro de version et les notes disponibles.
- Il propose la page de release correspondante dans le navigateur externe.
  L'archive de cette release est une mise à jour Windows ; Plain OS ne la
  télécharge ni ne l'installe.
- La lecture du format est couverte par des tests HTTP locaux. L'accès réseau
  depuis l'image live reste à vérifier.

## Ce qui n'est pas intégré

- Aucun jeu NinoGames n'est inclus ou ajouté à la bibliothèque Plain OS.
- Plain OS ne lance pas le programme NinoGames : il est conçu pour Windows,
  tandis que Plain OS est une image Debian Linux.
- Plain OS n'automatise pas les téléchargements de jeux à partir de sources
  tierces. Leur provenance et leurs licences ne sont pas validées par Plain OS.
- Le suivi de version n'est pas un système de mise à jour de Plain OS.

Les jeux Windows ne sont pas pris en charge : Wine/Proton ne sont pas inclus.

## Ajouter ses propres jeux Linux

Vous pouvez créer un manifeste Plain à partir d'une liste de fichiers que
vous êtes autorisé à utiliser :

```bash
node plain-os/bin/make-catalog.mjs "Mes jeux" mes-jeux.json > catalog/mes-jeux.json
```

La liste d'entrée est un tableau JSON d'objets contenant au minimum `title` et
l'un de `path` ou `url` (voir [docs/CATALOGUE.md](../../docs/CATALOGUE.md)).
Les fichiers téléchargés depuis un manifeste devraient inclure leur SHA-256.

Pour embarquer le manifeste dans l'image, placez-le sous `catalog/` avant de
lancer `sudo ./scripts/build-iso.sh`. Dans la console, l'onglet Catalogue peut
également charger un manifeste distant ou local. Le catalogue par défaut livré
avec Plain OS est vide.

## Réglages

Dans **Paramètres → Dépôt NinoGames**, indiquez un dépôt GitHub au format
`propriétaire/dépôt`. Le fichier lu est `main/version.json` via
`raw.githubusercontent.com`.
