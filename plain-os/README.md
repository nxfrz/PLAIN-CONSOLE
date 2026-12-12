# plain-os — application Electron

Interface plein écran de Plain OS (noir et blanc). La navigation manette est expérimentale et n'a pas été validée sur matériel.

## Lancer

```bash
npm install
npm start
```

## Tests

```bash
npm test        # 40 tests unitaires (node:test)
```

Les tests couvrent : persistance de la bibliothèque, lancement (Linux/AppImage,
bascule sans FUSE), validation et téléchargement de catalogue, vérification de
mises à jour, mapping manette, suivi de version NinoGames.

## Modules

| Fichier | Rôle |
|---|---|
| `main.js` | Fenêtre kiosque, IPC, actions système |
| `preload.js` | Pont `window.plain` (contextIsolation actif) |
| `lib/store.js` | Bibliothèque + réglages, écriture atomique |
| `lib/launcher.js` | Construction/exécution des commandes de jeu |
| `lib/catalog.js` | Manifeste distant/local, téléchargement vérifié |
| `lib/updater.js` | Version, comparaison semver, téléchargement |
| `lib/transfer.js` | Téléchargements en flux, empreinte SHA-256 et progression |
| `lib/ninogames.js` | Suivi de version NinoGames + import de manifeste |
| `lib/gamepad.js` | Mapping manette (utilisable dans le rendu et en test) |
| `renderer/` | Interface (HTML/CSS/JS) |

## Sécurité

- Le rendu n'a pas accès à Node (`contextIsolation`, pas de `nodeIntegration`).
- Les URL ouvertes extérieurement sont limitées à `http(s)`.
- Les téléchargements de catalogue sont vérifiés par SHA-256 quand il est fourni.
- Les jeux sont lancés détachés, avec l'environnement du session X.

## Limites connues

- Pas de clavier virtuel : la saisie de texte exige un clavier physique.
- La manette suit un mapping standard, testé en unité seulement ; aucun essai
  matériel n'a été fait.
- Le catalogue livré est vide. L'accès réseau distant doit être validé sur l'ISO.
- L'updater peut vérifier une version et télécharger une archive ; il ne
  l'applique pas. Pour mettre à jour l'ISO, il faut la reconstruire.
