# Trois directions pour le hero

Prototypes isolés. Rien ici n'est importé par le site : `src/`, `index.html`, `vite.config.js`, `package.json`, le PDF et `public/v4` sont inchangés, et `npm run build` ne construit pas ces pages.

## Les ouvrir

```sh
npm ci
npm run dev
```

- A « Tenir la lumière » : http://localhost:5173/prototypes/a.html
- B « Une feuille » : http://localhost:5173/prototypes/b.html
- C « Foyer » : http://localhost:5173/prototypes/c.html

Version construite : `npx vite build -c prototypes/vite.config.js`, puis servir `prototypes/dist`.

Essayer une palette : `document.documentElement.dataset.palette = "vermillon"` (ou `"platine"`) dans la console.
L'objet se tourne à la main et revient à sa pose.

## Organisation

- `shared/` : la vraie page avec un hero remplaçable, l'horloge et le contexte WebGL uniques (`stage.js`), la lumière du titre, l'image fixe.
- `a/`, `b/`, `c/` : une scène chacune. Le fond et l'objet sont dans la même scène, donc sous la même lampe.
- `tools/` : ce qui a fabriqué les données, à relancer seulement pour les modifier.

| Donnée | Outil | Rôle |
| --- | --- | --- |
| `a/sextant.bin` | `node prototypes/tools/bake-sextant.mjs` | géométrie du sextant et occlusion ambiante |
| `b/fold.json` | `python prototypes/tools/fold.py > prototypes/b/fold.json` | disque plissé à huit angles de pli, presque sans étirement |
| `c/lens.bin` | `python prototypes/tools/caustic.py fonte.ttf prototypes/c/lens.bin` | surface du verre qui range la lumière en « & » |
| `*/still/*.webp` | `node prototypes/tools/stills.mjs` | premier affichage et repli sans WebGL |

## Dépendances et licences

Aucune dépendance ajoutée, aucun asset externe : ni modèle 3D, ni texture, ni image HDR. Tout est calculé par les outils ci-dessus.
Le « & » de C est celui de Fraunces (SIL Open Font License 1.1), déjà utilisée par le site. Les outils Python demandent numpy, scipy, numba et pillow, `stills.mjs` demande playwright ; rien de cela n'est ajouté au projet.

## Paramètres de contrôle

`?gl=force` accepte un rendu WebGL logiciel, `&t=12` fige la scène à cet instant. Sans eux, un WebGL logiciel est refusé et l'image fixe reste affichée.
