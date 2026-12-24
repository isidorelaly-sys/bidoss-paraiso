# Refonte 2027 — « L'Enseigne »

Mesures du 24/12/2026 sur la version de production (`npm run build` puis `npm run preview`),
Lighthouse 12, même machine pour les deux versions. Les règles visuelles sont dans [`DESIGN.md`](../DESIGN.md).

## Ce qui n'allait pas
- **Sur mobile, le menu et le bouton WhatsApp flottant étaient hors de l'écran.** Le menu du pied de page
  élargissait la page à 528 px : sur un téléphone de 390 px, le menu était à 468 px et le bouton à 397 px.
- Les hexagones 3D passaient sur les titres et les textes ; un écran vide suivait l'accueil.
- Aucun prix, alors que l'agent IA les annonce. La vidéo et l'agent IA n'étaient pas dans les services.
- Les vidéos, verticales, étaient recadrées en petites vignettes horizontales.

## Avant / après (mobile 390 × 844)

| | Avant | Après |
|---|---|---|
| Lighthouse mobile : performance | 79 | **100** |
| Lighthouse mobile : accessibilité | 96 | **100** |
| Temps de blocage | 880 ms | **0 ms** |
| Poids transféré au chargement | 298 Ko | **110 Ko** |
| Hauteur de la page | 14 523 px | **9 196 px** |
| Menu et bouton WhatsApp visibles sur mobile | non | **oui** |

Bonnes pratiques et SEO : 100 avant et après. Ordinateur : 100 partout après la refonte.

## Vérifié
- Largeurs 320, 360, 390, 820, 1366 et 1440 px ; noms longs (« Établissements Houngbédji & Fils »).
- Clavier, mouvement réduit, page sans JavaScript, lecteur vidéo, curseur avant / après.
- Message WhatsApp construit à partir du nom, de l'activité et des offres cochées.
- Tests de l'agent IA (106) : il lit `src/content/textes.ts`, rien n'est cassé.

## Pas encore vérifié
- Un vrai téléphone Android d'entrée de gamme, et un vrai visiteur qui va jusqu'à WhatsApp.

## Captures
![Accueil mobile](captures/2027-accueil-mobile.png)
![Accueil ordinateur](captures/2027-accueil-ordinateur.png)
![Aperçus](captures/2027-apercus-ordinateur.png)
