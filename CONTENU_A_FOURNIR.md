# Contenu à fournir avant la mise en ligne

Tout ce qui est entre crochets sur le site attend une information de votre part.
Rien n'a été inventé : les tarifs et délais viennent de la grille de l'agent IA (décembre 2026),
et aucun témoignage ni client n'a été ajouté.

## Où modifier
- **Textes de la page d'accueil** : `src/content/textes.ts`
- **Mentions légales** : `src/pages/mentions-legales.astro`
- **Images avant / après** : dossier `assets/avant-apres/`
- **Adresse du site** : `astro.config.mjs` (ligne `SITE`) ou variable `SITE_URL` chez l'hébergeur

## Liste

| # | Élément | Où il apparaît | Fichier |
|---|---|---|---|
| 2 | **Prochaines réalisations** (capture dans `assets/realisations/` + accord du client) | Réalisations | `src/content/textes.ts` → `realisations.clients` |
| 1 | Vérifier que les **prix et délais** du site sont ceux de la boîte de l'agent IA (onglet Offres) | Prix | `src/content/textes.ts` → `offres` |
| 3 | Relire les **réponses de la FAQ** (elles renvoient aux prix affichés et au devis) | FAQ | `src/content/textes.ts` → `faq` |
| 15 | Phrase de **propriété intellectuelle** à valider | Mentions légales | idem |
| 16 | Phrase **données personnelles** à valider | Mentions légales | idem |
| 17 | **Nom de domaine** : pas pour l'instant, le site utilise l'adresse gratuite Cloudflare Pages (`bidoss-paraiso.pages.dev`). À changer le jour où un domaine est acheté | Liens de partage, sitemap | variable `SITE_URL` |
| 18 | **Photos réelles** (équipe, terrain, lumière naturelle) — emplacements à prévoir dans une prochaine version | — | — |
