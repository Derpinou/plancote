# Plancote

Du fichier **STL** au **plan coté**, directement dans le navigateur.

1. Importez un STL (binaire ou ASCII) et indiquez son unité (mm, cm ou pouces : le format STL n'en stocke pas).
2. Choisissez la face à coter : vues standard (dessus, face, droite…) ou clic sur une face de la pièce 3D.
3. Vérifiez la vue 2D générée : arêtes visibles, arêtes cachées en pointillés, cotes automatiques
   (encombrement, diamètres, rayons). Ajoutez vos propres cotes (horizontale, verticale, alignée, Ø/R),
   déplacez-les, remplacez leur texte (ex. `40 ±0,1`).
4. Ajoutez autant de vues que nécessaire, plus un rendu 3D, disposez-les sur la feuille (A4 → A2),
   remplissez le cartouche (double-clic sur une case : le titre sert aussi de nom au fichier exporté).
5. Exportez en **PDF vectoriel** ou en **PNG 300 dpi**, coté en millimètres ou en pouces (choix « Unités du plan »).

Aucune donnée ne quitte le navigateur : tout le calcul est fait côté client. Le projet en cours
(pièce, vues, cotes, cartouche) est sauvegardé automatiquement dans le navigateur (IndexedDB) et
retrouvé au rechargement ; le bouton « Réinitialiser » efface tout.

Interface disponible en français, anglais, allemand et espagnol (détection automatique, choix mémorisé).

## Stack

- [Nuxt 4](https://nuxt.com) / Vue 3, site statique : chaque langue est pré-rendue en HTML (`/` en anglais, langue par défaut, puis `/fr`, `/de`, `/es`), puis l'app tourne dans le navigateur
- [@nuxtjs/i18n](https://i18n.nuxtjs.org) (traductions dans `i18n/locales/`, liste des langues dans `i18n/locales.ts`)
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
| `scripts/make-example.mjs` | Génère `public/example.stl` (pièce de démonstration) |

## Déploiement sur Cloudflare Workers

Le site est 100 % statique ; `wrangler.jsonc` sert le dossier `.output/public` comme assets.

```bash
pnpm generate
pnpm wrangler deploy
```

Ou en une commande : `pnpm run deploy`. `wrangler.jsonc` sert `/fr` sans barre finale (URL canonique) et renvoie
un vrai 404 pour les adresses inconnues.

Le site n'est publié que sur le domaine déclaré dans `routes` (`plancote.dromaderp.fr`) : pas d'adresse
`*.workers.dev` ni d'URL de preview (`workers_dev` et `preview_urls` à `false`, réappliqués à chaque déploiement).
Pour un fork, remplacez ce domaine par le vôtre, géré dans le même compte Cloudflare. Dans Workers Builds, désactivez
les builds des branches hors production.

### SEO

- Une URL par langue, pré-rendue avec titre, description, `canonical`, `hreflang` (+ `x-default`), Open Graph,
  Twitter Card et données structurées JSON-LD (`WebApplication`).
- `robots.txt` et `sitemap.xml` (avec les alternates de langue) générés au build depuis `NUXT_PUBLIC_SITE_URL`.
- Pas de redirection automatique selon la langue du navigateur (recommandation Google) : le sélecteur de langue
  change d'URL.
- Image de partage `public/og-image.png` (1200×630) : un vrai export PNG de la pièce d'exemple (`public/example.stl`).
- `apple-touch-icon.png` : source dans `scripts/assets/`, conversion sous macOS avec
  `sips -s format png scripts/assets/apple-touch-icon.svg --out public/apple-touch-icon.png`.

### Variables d'environnement (lues au build, le site étant statique)

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `NUXT_PUBLIC_SITE_URL` | Adresse publique : mention `generated on <site>` sur les plans, URL canoniques, hreflang, Open Graph, `sitemap.xml`. Vide = pas de mention. | `https://plancote.dromaderp.fr` |
| `NUXT_PUBLIC_SOURCE_URL` | Lien « Code source » du pied de page (AGPL §13 : un fork en ligne doit pointer vers son propre code). | `https://github.com/Derpinou/plancote` |

```bash
NUXT_PUBLIC_SITE_URL=https://mon-domaine.fr NUXT_PUBLIC_SOURCE_URL=https://github.com/moi/plancote pnpm generate
```

## Limites connues

- Les unités du STL sont supposées en millimètres.
- Les cercles sont reconnus à partir du maillage : un STL très grossier (peu de facettes) peut ne pas être reconnu comme cercle.
- Les arêtes cachées sont calculées par lancer de rayons échantillonné : sur des pièces très fines, quelques segments peuvent être mal classés.
- Le projet (vues, cotes) n'est pas sauvegardé : exportez avant de fermer l'onglet.

## Licence

[GNU AGPL-3.0-or-later](LICENSE) avec un terme additionnel d'attribution ([ADDITIONAL-TERMS](ADDITIONAL-TERMS), §7 de l'AGPL).

- **Utiliser** le service ou le code : libre, y compris commercialement.
- **Forker / réutiliser** : libre, à condition de publier le code source de votre version (y compris si elle est
  seulement hébergée en ligne) et d'afficher visiblement « Based on Plancote (https://plancote.dromaderp.fr) »
  (pied de page ou écran « À propos »).
- Un fork n'a **pas** à garder la mention « generated on plancote.dromaderp.fr » sur les plans exportés : il peut
  afficher sa propre adresse via `NUXT_PUBLIC_SITE_URL`.

Les plans produits sur le site officiel portent la mention « generated on plancote.dromaderp.fr » ; ils
appartiennent à leurs auteurs (une licence logicielle ne s'applique pas aux fichiers produits par le programme).
