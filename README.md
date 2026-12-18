# Plancote

Du fichier **STL** au **plan coté**, directement dans le navigateur.

1. Importez un STL (binaire ou ASCII, unités en mm).
2. Choisissez la face à coter : vues standard (dessus, face, droite…) ou clic sur une face de la pièce 3D.
3. Vérifiez la vue 2D générée : arêtes visibles, arêtes cachées en pointillés, cotes automatiques
   (encombrement, diamètres, rayons). Ajoutez vos propres cotes (horizontale, verticale, alignée, Ø/R),
   déplacez-les, remplacez leur texte (ex. `40 ±0,1`).
4. Ajoutez autant de vues que nécessaire, plus un rendu 3D, disposez-les sur la feuille (A4 → A2),
   remplissez le cartouche (double-clic sur une case : le titre sert aussi de nom au fichier exporté).
5. Exportez en **PDF vectoriel** ou en **PNG 300 dpi**.

Aucune donnée ne quitte le navigateur : tout le calcul est fait côté client.

## Stack

- [Nuxt 4](https://nuxt.com) / Vue 3 en mode SPA statique (`ssr: false`)
- [Tailwind CSS v4](https://tailwindcss.com), composants dans le style Tailwind Plus, [Headless UI](https://headlessui.com), [Heroicons](https://heroicons.com)
- [three.js](https://threejs.org) (lecture STL, vue 3D) + [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) (élimination des arêtes cachées)
- [jsPDF](https://github.com/parallax/jsPDF) + [svg2pdf.js](https://github.com/yWorks/svg2pdf.js) (export PDF vectoriel)

## Développement

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm test       # tests du moteur de projection (vitest)
```

Organisation :

| Dossier | Rôle |
| --- | --- |
| `app/lib/projection.ts` | Projection orthographique, arêtes vives/silhouettes, arêtes cachées, détection des cercles |
| `app/lib/dimensions.ts` | Cotes automatiques, valeurs, format français |
| `app/lib/render.ts` | Géométrie des cotes sur papier (flèches, lignes d'attache, textes) |
| `app/lib/three.ts` | Lecture STL, rendu 3D, surbrillance de face |
| `app/lib/export.ts` | Export PDF / PNG |
| `app/components/` | Visionneuse 3D, éditeur de cotes, feuille |
| `scripts/make-example.mjs` | Génère `public/exemple.stl` (pièce de démonstration) |

## Déploiement sur Cloudflare Workers

Le site est 100 % statique ; `wrangler.jsonc` sert le dossier `.output/public` comme assets.

```bash
pnpm generate
pnpm wrangler deploy
```

Ou en une commande : `pnpm run deploy`.

### Mention « generated on »

Chaque plan porte en bas à gauche la mention `generated on <site>` (lien cliquable dans le PDF).
L'adresse vient de `NUXT_PUBLIC_SITE_URL`, lue **au moment du build** (site statique) ;
par défaut `https://plancote.dromaderp.fr`. Une valeur vide retire la mention.

```bash
NUXT_PUBLIC_SITE_URL=https://mon-domaine.fr pnpm generate
```

## Limites connues

- Les unités du STL sont supposées en millimètres.
- Les cercles sont reconnus à partir du maillage : un STL très grossier (peu de facettes) peut ne pas être reconnu comme cercle.
- Les arêtes cachées sont calculées par lancer de rayons échantillonné : sur des pièces très fines, quelques segments peuvent être mal classés.
- Le projet (vues, cotes) n'est pas sauvegardé : exportez avant de fermer l'onglet.

## Licence

MIT, voir [LICENSE](LICENSE).
