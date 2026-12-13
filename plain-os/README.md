# plain-os — application Electron

Interface Plain OS noir et blanc, packagée pour Debian live et en application
Windows x64. La navigation à la manette reste expérimentale.

## Développement

```bash
npm ci
npm start
npm test
```

Avec `npm start`, l’application surveille les sources en mode développement : une
modification de l’interface (HTML, CSS, JavaScript du rendu ou ressources)
recharge la fenêtre après une courte pause; une modification de `main.js` ou des
modules `lib/` redémarre Electron, sauf `lib/gamepad.js` qui recharge l’interface.
Ce mécanisme est désactivé dans les builds packagés. Il ne publie ni ne pousse les changements.

## Produire les `.exe` Windows

Sur Windows x64 avec Node.js 22 :

```powershell
npm ci
npm test
npm run dist:win
```

Les deux exécutables apparaissent dans `release/` : installateur NSIS et
version portable. La CI réalise le même build sur un runner Windows et dépose
les `.exe` comme artefact de workflow. Voir [../docs/WINDOWS.md](../docs/WINDOWS.md).

## Tests

La suite `node:test` couvre 62 cas : store, lanceur (Linux/AppImage/Windows simulé),
les sources de jeux, les manifestes du catalogue, les transferts vérifiés,
l'updater, le mapping manette, le suivi NinoGames et l'import de sa bibliothèque. Les tests ne remplacent pas
les validations sur un PC Windows, une VM Debian ou une manette réelle.

## Modules

| Fichier | Rôle |
|---|---|
| `main.js` | Fenêtre kiosque, IPC, actions système |
| `preload.js` | Pont `window.plain` (contextIsolation actif) |
| `lib/store.js` | Bibliothèque + réglages, écriture atomique |
| `lib/launcher.js` | Lancement Linux/AppImage et `.exe` Windows sur sa plateforme |
| `lib/catalog.js` | Manifeste local/distant, téléchargement vérifié, liens vers fiches externes |
| `lib/game-sources.js` | Listes SteamRIP/AnkerGames, cache six heures, aucune résolution de fichier |
| `lib/updater.js` | Vérification de version et téléchargement d'archive |
| `lib/transfer.js` | Téléchargements en flux, empreinte SHA-256 et progression |
| `lib/ninogames.js` | Suivi de la version du lanceur NinoGames |
| `lib/ninogames-library.js` | Lecture en lecture seule des jeux installés dans NinoGames sous Windows |
| `lib/gamepad.js` | Mapping manette (logique pure et tests unitaires) |
| `lib/dev-watcher.js` | Rechargement à chaud du rendu en mode développement |
| `renderer/` | Interface HTML/CSS/JS et marque utilisateur |

## Sécurité et limites

- Le rendu n'a pas accès à Node (`contextIsolation`, pas de `nodeIntegration`).
- Les URL ouvertes extérieurement sont limitées à `http(s)`.
- Les téléchargements de catalogue sont vérifiés par SHA-256 quand il est fourni.
- Les `.exe` ne sont lancés que par le build Windows ; l'ISO Debian ne lance pas
  les applications Windows (Wine/Proton absents).
- Le catalogue demande les listes SteamRIP et AnkerGames, conserve un cache
  de six heures et ouvre uniquement les fiches web de ces sources. Il ne résout
  pas leurs liens de fichiers et ne télécharge pas les jeux listés.
- Sous Windows, l'intégration NinoGames lit la bibliothèque locale et lance
  uniquement des `.exe` déjà installés ; elle ne télécharge ni ne met à jour
  les jeux. Les mises à jour du lanceur sont proposées via sa page de release.
- Le build Windows est non signé et peut déclencher SmartScreen.
- Aucun build Windows ou test end-to-end n'a été réalisé dans le sandbox ; la
  CI Windows doit confirmer la création des artefacts avant distribution.
