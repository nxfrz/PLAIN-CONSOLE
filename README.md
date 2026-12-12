# Plain OS

Prototype de console de jeux noir et blanc, utilisable de deux façons :

1. **ISO Debian live** amorçable sur un PC depuis une clé USB ;
2. **application Windows x64 `.exe`** (installateur ou version portable).

![Emblème Plain OS](brand/logo-app-icon.png)

Le logo fourni par l'utilisateur est conservé dans `brand/logo-source.png`,
préparé en marque transparente dans `brand/logo-mark.png` et utilisé par
l'interface et l'icône Windows.

---

## Télécharger la version Windows `.exe`

La version publiée v0.1.2 ouvre directement l'onglet **Catalogue**, sans écran
de démarrage. Les exécutables sont disponibles
dans les [releases GitHub](https://github.com/nxfrz/PLAIN-CONSOLE/releases/latest).

Le workflow GitHub **Windows executables** construit un installateur et une
version portable pour les commits de `main` et les pull requests :

1. ouvrez **Actions → Windows executables** ;
2. choisissez l'exécution liée à la PR ;
3. téléchargez l'artefact `Plain-OS-Windows-…` en bas de cette exécution.

Les instructions de build et les limites de la version Windows sont dans
[docs/WINDOWS.md](docs/WINDOWS.md). Le binaire n'est pas signé : SmartScreen
peut avertir qu'il provient d'un éditeur inconnu.

> La version `.exe` est une **application Windows**, pas une conversion de
> l'ISO Debian. Elle peut lancer les applications Windows `.exe` que vous
> ajoutez, mais ne lance ni AppImage ni exécutables Linux.

---

## État réel (sans promesse implicite)

| Fonction | État | Détail |
|---|---|---|
| Interface noir et blanc plein écran | ⚠️ code écrit | Electron kiosque ; pas encore validé en VM/TV |
| Build Windows x64 `.exe` | ⚙️ workflow ajouté | CI construit l'installateur et le portable ; build à vérifier par le workflow |
| Bibliothèque Linux / AppImage | ⚠️ prototype + tests unitaires | Un vrai jeu n'a pas été lancé depuis l'ISO |
| Bibliothèque Windows `.exe` | ⚠️ code écrit | Disponible dans le build Windows ; pas encore testé sur un PC Windows réel |
| Catalogue des jeux | ⚠️ prototype | Listes SteamRIP/AnkerGames et manifestes JSON ; réseau et structure des sites à valider sur ISO/Windows |
| Navigation clavier | ⚠️ code écrit | Flèches, Entrée, Retour, F11 ; pas de test de bout en bout |
| Navigation manette | ⚠️ expérimental | Mapping unitaire uniquement ; aucun test matériel |
| Mises à jour Plain OS | ⚠️ partiel | Vérification et téléchargement ; aucune installation automatique |
| Intégration NinoGames | ⚠️ Windows seulement | Affiche/lance les jeux déjà installés ; suivi de version du lanceur, sans téléchargement des jeux |
| Image `Plain.iso` | 📦 scripts fournis | Non construite dans cet environnement |
| Persistance USB | ❌ non prise en charge | Les données du live sont perdues au redémarrage |
| Jeux Windows dans l'ISO Debian | ❌ non pris en charge | Wine/Proton absent |

Les fonctions ⚠️ ne sont pas déclarées terminées : les tests unitaires ne
remplacent pas les essais sur une vraie machine.

### Catalogue et NinoGames

Le catalogue peut afficher les fiches listées par SteamRIP et AnkerGames ; ces
cartes ouvrent leurs pages web et ne déclenchent aucun téléchargement de jeu.
Plain OS peut aussi lire des manifestes JSON personnels. Cette fonction ne
remplace pas l'intégration locale NinoGames : sur Windows, Plain OS peut lire
les jeux **déjà installés** dans la bibliothèque NinoGames et lancer leurs
`.exe`, sans télécharger ni modifier ces installations. L'ISO Linux ne lance
pas les exécutables Windows. Voir
[integrations/ninogames/README.md](integrations/ninogames/README.md).

---

## Développement

```bash
cd plain-os
npm ci
npm start
npm test            # tests unitaires
npm run dist:win     # à lancer sous Windows : produit release/*.exe
```

La suite actuelle couvre le store, le lancement simulé, le catalogue, les
transferts, les mises à jour, le mapping manette, le suivi de version du lanceur
et l'import de la bibliothèque locale NinoGames.

## Documents

- [docs/WINDOWS.md](docs/WINDOWS.md) — télécharger/construire les `.exe` et les diagnostics de démarrage.
- [docs/GUIDE.md](docs/GUIDE.md) — construire/tester l'ISO et la copier sur USB.
- [docs/COMPATIBILITE.md](docs/COMPATIBILITE.md) — limites par plateforme.
- [docs/CATALOGUE.md](docs/CATALOGUE.md) — format du manifeste et ajout de jeux.
- [integrations/ninogames/README.md](integrations/ninogames/README.md) — portée de l'intégration NinoGames.
