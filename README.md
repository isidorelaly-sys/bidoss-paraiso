# BIDOSS PARAISO — site vitrine

« Votre paradis digital ». Le visiteur écrit le nom de son entreprise, le voit sur une enseigne,
une fiche Google, un site et une publication, coche ce qu'il lui faut, et envoie sa demande
déjà rédigée sur WhatsApp.

- **Astro** (site 100 % statique) + TypeScript strict
- **Tailwind CSS** branché sur les couleurs de la charte
- Aucune bibliothèque côté visiteur : environ 3 Ko de JavaScript maison (`src/scripts/`)

La direction visuelle (« L'Enseigne ») et ses règles sont dans [`DESIGN.md`](DESIGN.md).

## Installer et lancer

Il faut [Node.js](https://nodejs.org) 22 ou plus.

```bash
npm install        # une seule fois
npm run dev        # site de travail sur http://localhost:4321
npm run build      # vérifie le code puis fabrique le site dans dist/
npm run preview    # affiche le site fabriqué
npm run contrastes # contrôle les contrastes de couleurs (WCAG AA)
```

Captures d'écran (le site doit tourner avec `npm run preview`) :

```bash
node outils/captures.mjs http://localhost:4321/ hero --temps=300,1200,2600   # moments de l'intro
node outils/parcours.mjs                                                       # toutes les sections
node outils/parcours.mjs --reduit                                              # mouvement réduit
```

## Modifier le contenu

| Je veux changer… | Fichier |
|---|---|
| Un texte de la page d'accueil, le numéro, le lien WhatsApp | `src/content/textes.ts` |
| Un **prix**, un délai, ce qui est inclus | `src/content/textes.ts` → `offres` **et** la boîte de l'agent IA, onglet Offres (sinon le site et l'agent annoncent deux prix différents) |
| Retirer « Tarifs de la période des fêtes » | `src/content/textes.ts` → `saison` : mettre `''` |
| Les activités proposées (Restaurant, Couture…) et leurs exemples | `src/content/textes.ts` → `metiers` |
| Une réalisation | `src/content/textes.ts` → `realisations.clients` (image dans `assets/realisations/`, vidéo dans `public/videos/`) |
| L'image de partage WhatsApp / Facebook | `npm run preview`, puis `node outils/og-image.mjs` |
| Les mentions légales | `src/pages/mentions-legales.astro` |
| L'image « avant » ou « après » | `assets/avant-apres/avant.png` et `apres.png` (même nom, le site s'adapte) |
| Le titre Google, la description | `src/content/textes.ts` → `seo` |
| Une couleur | `src/styles/global.css` (bloc `:root`) — à ne pas faire sans mettre à jour la charte |

Le logo vient **uniquement** des fichiers officiels de `assets/logo/`. Le composant
`src/components/ui/Logo.astro` les insère sans modifier aucun tracé : il retire
seulement les métadonnées et nomme les calques pour l'animation.

La liste de ce qui reste à fournir est dans [`CONTENU_A_FOURNIR.md`](CONTENU_A_FOURNIR.md).

## Mettre en ligne

### Cloudflare Pages (recommandé, gratuit)
1. Cloudflare → Workers & Pages → Créer → Pages → Connecter à Git → choisir ce dépôt.
2. Préréglage : **Astro**. Commande : `npm run build`. Dossier : `dist`.
3. Variable d'environnement : `SITE_URL` = l'adresse définitive (ex. `https://bidossparaiso.com`).
4. Le fichier `public/_headers` règle la sécurité et le cache automatiquement.

### Netlify
Importer le dépôt : `netlify.toml` contient déjà la configuration. Ajouter `SITE_URL`.

### Vercel
Importer le dépôt : `vercel.json` contient déjà la configuration. Ajouter `SITE_URL`.

## Agent IA WhatsApp + Messenger

Le dossier [`agent-ia/`](agent-ia/README.md) contient l'assistant qui répond aux clients sur
WhatsApp et Messenger (Worker Cloudflare + Claude). Il lit ses informations dans
`src/content/textes.ts` : modifier un texte du site met aussi l'agent à jour.
Il se déploie à part, avec ses propres commandes : voir [`agent-ia/README.md`](agent-ia/README.md).

## Organisation

```
assets/logo/            logos officiels (SVG du kit, jamais modifiés)
assets/avant-apres/     images du curseur avant / après
public/                 polices woff2, favicon, icônes, manifest, image de partage
src/content/textes.ts   tous les textes
src/components/ui/      Enseigne, Logo, Bouton, Icone
src/components/sections/ une section = un fichier
src/scripts/main.ts     essai du nom, message WhatsApp, barre mobile, menu, avant/après, vidéos
src/scripts/enseigne.ts balancement de l'enseigne et taille des lettres
outils/                 contrastes, captures, parcours, image de partage
docs/                   rapports et captures
```

## Mouvement et accessibilité
- L'enseigne est une boîte 3D en CSS. Elle bouge avec la brise, le défilement, la frappe et le doigt,
  et s'arrête hors écran ou onglet caché.
- Si le téléphone demande moins d'animations, l'enseigne reste immobile et tout est visible tout de suite.
- Sans JavaScript, toute la page reste lisible et les liens WhatsApp fonctionnent.
- Le nom, l'activité et les cases cochées restent dans la page : rien n'est enregistré, et rien n'est
  envoyé tant que le visiteur n'envoie pas lui-même son message dans WhatsApp.
