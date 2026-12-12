# Compatibilité et limites actuelles

Cette page sépare ce que le code contient de ce qui a réellement été validé.
La suite de tests unitaires ne remplace pas un démarrage ISO, un essai de jeu
réel ni un test avec une manette physique.

## Cibles prévues (validation complète en attente)

| Cible | État actuel | Limites |
|---|---|---|
| Linux x86_64 | ⚠️ prototype | Le lanceur et le store ont des tests unitaires ; un jeu réel n'a pas été lancé depuis l'ISO |
| AppImage x86_64 | ⚠️ prototype | Tentative directe avec FUSE, sinon `--appimage-extract-and-run` ; compatibilité selon le paquet, non validée sur l'ISO |
| Clavier | ⚠️ code écrit | Flèches, Entrée, Retour et F11 ; pas de test de bout en bout dans Electron |
| Manette | ⚠️ expérimental | Mapping standard et tests unitaires ; aucun test matériel ou VM n'a été fait |
| Catalogue distant | ⚠️ prototype | Le lecteur de manifeste est testé sur serveur HTTP local ; catalogue embarqué vide, endpoint réel non validé |

## Non pris en charge

### Jeux Windows

L'image n'inclut **ni Wine ni Proton**. Les `.exe` et jeux Windows ne sont
donc pas pris en charge. Même si une couche de compatibilité était ajoutée
ultérieurement, les anti-triches, DRM, codecs et exigences de GPU peuvent
empêcher certains jeux de fonctionner.

### Catalogue de jeux fourni par NinoGames

Le dépôt `nino-exe/ninogames` contient un lanceur Windows et un fichier de
version, pas une bibliothèque de jeux Linux prête à intégrer. Son mécanisme
pointe vers des sources tierces dont Plain OS ne vérifie pas les licences ni
la provenance. Plain OS ne scrape pas ces sources et ne télécharge pas les jeux
via NinoGames.

L'intégration actuelle est strictement limitée à :

- lire `version.json` et afficher le numéro de version/notes (réseau réel à
  valider dans l'ISO) ;
- ouvrir dans le navigateur la page de release associée au lien de mise à
  jour — l'archive est destinée à Windows et n'est pas appliquée par Plain OS.

Plain OS ne lance pas le programme NinoGames, ne télécharge pas son catalogue
de jeux et n'annonce aucune compatibilité Windows. Vous pouvez ajouter des
programmes Linux/AppImage que vous possédez ou que vous êtes autorisé à
redistribuer. Voir [le document d'intégration](../integrations/ninogames/README.md).

### Persistance USB

Non implémentée. La bibliothèque et les réglages écrits pendant une session
live sont perdus au redémarrage. Le script USB copie seulement l'image ; il ne
crée pas de partition de persistance.

### Mises à jour de Plain OS

Le prototype peut vérifier le manifeste de version et télécharger une archive
si une URL est fournie. Il **n'applique pas** l'archive et ne remplace pas les
fichiers de l'ISO ; la voie prévue est de reconstruire et re-flasher l'image.
Aucun service de mises à jour automatiques n'est livré.

## Limites d'usage salon

- Pas de clavier virtuel : saisir un titre ou une URL nécessite un clavier.
- Le mapping manette est standard, non configurable et non vérifié sur
  matériel ; les manettes atypiques peuvent ne pas répondre.
- Le passage d'une fenêtre de jeu à l'interface dépend du comportement du
  programme lancé ; les jeux avec lanceurs intermédiaires peuvent nécessiter
  un test dédié.
- Le logo personnel n'a pas été fourni : les SVG actuels sont des substituts.
