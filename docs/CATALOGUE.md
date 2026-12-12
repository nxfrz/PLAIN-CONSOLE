# Le catalogue Plain OS

Le catalogue est un simple fichier JSON. Plain OS le télécharge (ou lit un
fichier local), l'affiche, et **n'installe rien sans confirmation**.

## Format

```json
{
  "name": "Mon catalogue",
  "version": "1",
  "updated": "2026-12-12",
  "games": [
    {
      "id": "mon-jeu",
      "title": "Mon Jeu",
      "kind": "appimage",
      "url": "https://exemple.org/mon-jeu.AppImage",
      "sha256": "8f1e…(64 chiffres hexadécimaux)",
      "cover": "https://exemple.org/couverture.png",
      "description": "Un jeu que je possède.",
      "source": "catalogue-perso"
    },
    {
      "id": "vieux-jeu",
      "title": "Vieux Jeu",
      "kind": "linux",
      "path": "/home/plain/Games/vieux-jeu"
    }
  ]
}
```

Champs d'un jeu :

| Champ | Obligatoire | Description |
|---|---|---|
| `id` | oui | Identifiant unique (stable) |
| `title` | oui | Nom affiché |
| `kind` | non | `appimage`, `linux`, `catalog` ou `windows` (défaut `linux`) ; `windows` est uniquement pour l'application Windows `.exe` |
| `url` | `url` ou `path` | Adresse de téléchargement (validée par `sha256` si présent) |
| `path` | `url` ou `path` | Chemin local : ajouté à la bibliothèque sans téléchargement |
| `sha256` | non | Empreinte vérifiée après téléchargement |
| `cover` | non | Image de couverture (URL) |
| `description` | non | Texte affiché |
| `source` | non | Nom de la source (informatif) |

## Où il est chargé depuis

1. l'URL enregistrée dans **Paramètres → URL du catalogue** (défaut :
   `https://raw.githubusercontent.com/nxfrz/PLAIN-CONSOLE/main/catalog/manifest.json`) ;
2. un fichier local, via **Catalogue → Choisir un manifeste local…**.

## Ajouter ses propres jeux

### Sans téléchargement
Copiez l'AppImage ou le binaire dans `~/Games`, puis dans l'interface :
**Bibliothèque → Ajouter un jeu**, choisissez le fichier, validez le titre.

### Avec catalogue
1. créez un manifeste (voir `catalog/example.manifest.json`) ;
2. hébergez-le (dépôt GitHub, serveur personnel) ;
3. renseignez son URL dans Paramètres, puis **Catalogue → Actualiser**.

### Convertir une simple liste en manifeste

```bash
node plain-os/bin/make-catalog.mjs "Mes jeux" liste-jeux.json > catalog/mon-catalogue.json
```

`liste-jeux.json` est un tableau d'objets `{ "id", "title", "kind", "url"/"path",
"sha256", "cover", "description" }`.

## Ce que le catalogue ne fait pas

- pas de téléchargement en arrière-plan ;
- pas de vérification de licence : vous êtes responsable des fichiers que vous
  ajoutez ;
- pas de scraping : le catalogue est un fichier que **vous** contrôlez.
