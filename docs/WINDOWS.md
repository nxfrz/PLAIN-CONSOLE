# Version Windows de Plain OS (.exe)

Plain OS peut aussi être livré comme une **application Windows x64**. Ce n'est
pas une conversion de Debian en `.exe` : l'installateur contient l'application
Electron et tourne sous Windows 10/11 64 bits.

## Deux fichiers `.exe`

La compilation produit deux variantes :

- **`Plain OS-Setup-0.1.0-x64.exe`** — installateur Windows par utilisateur,
  avec raccourcis Bureau et menu Démarrer ;
- **`Plain OS-Portable-0.1.0-x64.exe`** — version portable, sans installation.

Les noms peuvent évoluer avec le numéro de version. Aucun certificat de code
signé n'est configuré ; Windows SmartScreen peut donc afficher un avertissement
« éditeur inconnu » au premier lancement.

## Récupérer les builds de cette branche

Le workflow GitHub **Windows executables** construit les deux `.exe` pour les
pull requests et les commits sur `main`. Pour cette branche :

1. ouvrez l'onglet **Actions** du dépôt GitHub ;
2. ouvrez l'exécution du workflow **Windows executables** liée à la PR ;
3. téléchargez l'artefact `Plain-OS-Windows-…` en bas de la page.

Les artefacts de CI expirent après 30 jours. Une release de version publiée
sous un tag `plain-os-vX.Y.Z` reçoit aussi automatiquement les `.exe` dans ses
assets.

## Construire soi-même sous Windows

Installez Node.js 22 (x64), clonez le dépôt, puis dans PowerShell :

```powershell
cd plain-os
npm ci
npm test
npm run dist:win
```

Les fichiers sont produits dans `plain-os/release/`. Pour ne produire qu'une
variante :

```powershell
npm run dist:win:nsis
npm run dist:win:portable
```

La compilation croisée de Windows depuis Linux n'est pas utilisée : le
workflow effectue la construction sur un runner Windows propre.

## Fonctionnalités selon le système

- La version Windows peut ajouter et lancer des programmes **Windows `.exe`**
  que vous choisissez dans la bibliothèque.
- Elle ne lance pas les AppImage ni les binaires Linux.
- L'ISO Debian conserve son rôle : elle lance les programmes Linux x86_64 et
  les AppImage compatibles, pas les jeux Windows (Wine/Proton ne sont pas
  inclus).
- Le catalogue livré est vide. Plain OS n'embarque aucun jeu NinoGames.
- Le bouton « Éteindre le PC » reste réservé à l'ISO live Linux ; sous Windows,
  on peut quitter ou redémarrer l'interface sans demander l'arrêt de Windows.

Les jeux, la saisie au clavier et la navigation manette n'ont pas encore été
validés de bout en bout sur une machine Windows réelle. Les tests unitaires ne
remplacent pas cette vérification.
