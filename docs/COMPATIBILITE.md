# Compatibilité et limites actuelles

Cette page distingue les cibles du prototype de ce qui a été validé sur une
machine réelle. Les tests unitaires ne remplacent pas un démarrage ISO ni un
essai d'application ou de manette sur le système visé.

## Cibles prévues (validation de bout en bout en attente)

| Cible | État actuel | Limites |
|---|---|---|
| Windows x64 (`.exe`) | ⚠️ build automatisé | CI prépare un installateur et une version portable ; test sur PC Windows à faire |
| Linux x86_64 | ⚠️ prototype | Le lanceur et le store ont des tests unitaires ; aucun vrai jeu testé depuis l'ISO |
| AppImage x86_64 | ⚠️ prototype | FUSE direct ou `--appimage-extract-and-run` ; compatibilité selon l'AppImage |
| Clavier | ⚠️ code écrit | Flèches, Entrée, Retour, F11 ; pas de test de bout en bout |
| Manette | ⚠️ expérimental | Mapping standard testé en unité ; aucun test matériel |
| Catalogue distant | ⚠️ prototype | Manifeste testé sur HTTP local ; catalogue livré vide, endpoint public non validé |

## Différence entre les deux éditions

### Application Windows `.exe`

- L'interface Electron est empaquetée pour **Windows 10/11 x64** en installateur
  et en version portable.
- Elle peut ajouter/lancer des exécutables Windows `.exe` choisis par
  l'utilisateur. Elle ne lance pas les AppImage ni les binaires ELF Linux.
- Ce binaire n'est pas un OS et ne démarre pas le PC depuis une clé.
- Il n'est pas signé ; Windows SmartScreen peut avertir que l'éditeur est
  inconnu.
- L'essai sur une machine Windows réelle reste à faire.

### ISO Debian live

L'ISO est une image Linux amd64. Elle vise les binaires Linux et les AppImage
compatibles. Elle **n'inclut ni Wine ni Proton** : les `.exe`/jeux Windows ne
sont donc pas pris en charge. Les anti-triches, DRM, codecs et exigences GPU
resteraient aussi des limites même si une couche de compatibilité était
ajoutée plus tard.

## Catalogue NinoGames

Le dépôt `nino-exe/ninogames` contient un lanceur Windows et un fichier de
version, pas une bibliothèque de jeux Linux prête à intégrer. Son mécanisme
pointe vers des sources tierces dont Plain OS ne vérifie pas les licences ni
la provenance. Plain OS ne scrape pas ces sources et ne télécharge pas les jeux
via NinoGames.

L'intégration actuelle se limite à :

- lire `version.json` et afficher le numéro de version/notes (réseau réel dans
  l'image live à valider) ;
- ouvrir la page de release associée. Le téléchargement de l'archive est
  laissé à l'utilisateur et Plain OS ne l'installe pas.

La version Windows de Plain OS peut exécuter des `.exe` choisis localement,
mais elle ne bundle pas le lanceur NinoGames, ses ressources ou ses jeux.
Aucune compatibilité avec les jeux Windows n'est revendiquée pour l'ISO.
Voir [l'intégration NinoGames](../integrations/ninogames/README.md).

## Persistance USB

Non implémentée. La bibliothèque et les réglages écrits dans une session live
sont perdus au redémarrage ; le script USB ne crée pas de partition
`persistence`.

## Mises à jour Plain OS

Le prototype peut vérifier un manifeste de version et télécharger une archive
si une URL est fournie. Il **n'applique pas** cette archive. Pour mettre à jour
l'ISO, il faut reconstruire et re-flasher. Le workflow Windows fournit un
artefact de build CI ; le programme n'installe pas automatiquement une nouvelle
version.

## Limites d'usage salon

- Pas de clavier virtuel : saisir un titre ou une URL nécessite un clavier.
- Le mapping manette est standard, non configurable et non vérifié sur
  matériel ; les manettes atypiques peuvent ne pas répondre.
- Le passage d'une fenêtre de jeu à l'interface dépend du comportement du
  programme lancé ; les jeux avec lanceurs intermédiaires peuvent nécessiter
  un test dédié.
