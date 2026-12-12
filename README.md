# Plain OS

Prototype d'interface de console de jeux **noir et blanc**, pensée pour un
écran de téléviseur et un démarrage depuis une clé USB.

Plain OS utilise une application **Electron** plein écran et une base **Debian
live-build**. Le projet contient l'application, la configuration live-build,
un script de construction ISO et des scripts de test QEMU et de copie USB.

> **Logo** : aucun fichier de logo personnel n'a été fourni dans le dépôt. Les
> SVG de [`brand/`](brand/) sont des substituts temporaires. Remplacez-les par
> votre logo en gardant les noms ; pour l'application de développement,
> remplacez aussi `plain-os/renderer/assets/logo-mark.svg`. Le script ISO
> copie le `brand/logo-mark.svg` fourni dans l'application embarquée.

---

## État réel (sans promesse implicite)

| Fonction | État | Détail |
|---|---|---|
| Interface noir et blanc plein écran | ⚠️ code écrit | Le démarrage Electron/kiosque n'a pas été vérifié dans une VM ou sur un téléviseur |
| Bibliothèque Linux / AppImage | ⚠️ code + tests unitaires | Ajout et commandes testés ; lancement d'un vrai jeu sur l'ISO non vérifié |
| Catalogue en ligne | ⚠️ prototype | Lecteur de manifeste JSON présent, mais catalogue livré vide et accès réseau non validé sur l'ISO |
| Navigation clavier | ⚠️ code écrit | Flèches, Entrée, Retour, F11 ; pas de test de bout en bout dans Electron |
| Navigation manette | ⚠️ expérimental | Mapping et tests unitaires seulement ; aucun test matériel, donc pas annoncé comme fonctionnel |
| Mises à jour Plain OS | ⚠️ partiel | Vérification et téléchargement d'archive ; aucune installation automatique de mise à jour |
| Suivi NinoGames | ⚠️ lecture seule | Le code lit `version.json` ; intégration réseau à vérifier. Aucun jeu ni update Windows n'est installé |
| Image `Plain.iso` | 📦 scripts fournis | ISO non construite ici (live-build absent de l'environnement) |
| Persistance sur USB | ❌ non prise en charge | Chaque démarrage live repart sans les modifications de la session précédente |
| Jeux Windows | ❌ non pris en charge | Wine/Proton n'est pas inclus |
| Logo personnel | ⏳ en attente | À fournir par l'utilisateur |

Les fonctionnalités notées ⚠️ ou ❌ ne sont **pas déclarées terminées**. Les
tests unitaires seuls ne valident ni le démarrage live, ni l'usage sur un vrai
PC, une manette ou un téléviseur.

### NinoGames

Le dépôt demandé est un lanceur Windows, et son dépôt ne fournit pas les
fichiers de jeux dans son code source. Plain OS peut lire la version publiée
et les notes ; il **ne lance pas NinoGames**, ne télécharge pas ses jeux et
n'applique pas ses mises à jour Windows. Vous pouvez ajouter des exécutables
Linux/AppImage que vous possédez. Voir
[integrations/ninogames/README.md](integrations/ninogames/README.md) et
[docs/COMPATIBILITE.md](docs/COMPATIBILITE.md).

---

## Structure

```
brand/                     Logos SVG (substituts provisoires)
plain-os/                  Application Electron
  main.js                  Fenêtre kiosque, IPC, actions système
  preload.js               Pont contextBridge
  lib/                     Store, lancement, catalogue, mises à jour, manette
  renderer/                Interface HTML/CSS/JS
  test/                    Tests Node (node:test)
build/                     Configuration Debian live-build
catalog/                   Manifeste vide, exemple, version Plain OS
integrations/ninogames/    Intégration de suivi de version (lecture seule)
docs/                      Guide et limites de compatibilité
scripts/                   Construction ISO, test QEMU, copie USB
```

## Développement

```bash
cd plain-os
npm install
npm start
npm test        # 40 tests unitaires Node
```

Le téléchargement d'Electron peut nécessiter l'accès aux releases GitHub. La
construction ISO, le test en VM et la copie sur USB sont décrits dans
**[docs/GUIDE.md](docs/GUIDE.md)**.

## Documentation

- [docs/GUIDE.md](docs/GUIDE.md) — construire l'ISO, tester en VM, copier sur USB.
- [docs/COMPATIBILITE.md](docs/COMPATIBILITE.md) — limites actuelles.
- [docs/CATALOGUE.md](docs/CATALOGUE.md) — format du manifeste et ajout de jeux.
- [integrations/ninogames/README.md](integrations/ninogames/README.md) — portée réelle du suivi NinoGames.
