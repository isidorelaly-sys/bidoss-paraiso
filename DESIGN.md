# Direction visuelle du site : « L'Enseigne »

La charte graphique BIDOSS PARAISO reste la règle. Ce fichier dit comment le site l'applique.

## L'idée
Montserrat, la police des titres de la charte, a été dessinée d'après les enseignes de boutiques
d'un quartier de Buenos Aires. Le site part de là : une enseigne peinte, suspendue à l'en-tête, attend
le nom du visiteur. Tout le reste est calme pour lui laisser la place.

- **Accueil** : mur pétrole, bas du mur bleu nuit, enseigne or. C'est la seule pièce en 3D du site.
- **Dernier écran** : la même enseigne vue de près (fond or, filet peint, lettres bleu nuit).

## Couleurs
| Fond | Texte | Où |
|---|---|---|
| Pétrole `#075560` | ivoire, or pour les titres de 24 px et plus | en-tête, accueil, méthode |
| Bleu nuit `#04343C` | ivoire, or, or pâle | prix, pied de page |
| Ivoire `#F8F5EC` | ardoise, titres pétrole | aperçus, réalisations, questions |
| Or `#D9B24A` | bleu nuit uniquement | enseigne, boutons, dernier écran |

Vert et corail : seulement comme fond des aperçus par activité, avec un grand texte bleu nuit.
Chaque paire est contrôlée par `npm run contrastes`.

## Typographie
Montserrat 600 pour les titres, serrée (−0,025 à −0,035 em) ; Inter pour le texte et les prix
(chiffres tabulaires, « 25 000 FCFA » avec espaces insécables). Pas de petit surtitre en capitales
au-dessus des titres.

## Formes
Aplats, coins de 8 px, filets de 2 ou 3 px, aucune ombre portée. L'hexagone sert à quelque chose :
case à cocher, numéro d'étape, repère sur la carte, poignée du curseur. Jamais de décor flottant,
et jamais rien qui passe devant un texte.

## Mouvement
Une pièce bouge vraiment : l'enseigne. Ailleurs, le mouvement suit le défilement (les aperçus montent,
le fil des étapes se tire) et ne cache jamais un texte. Pas de section qui bloque le défilement.

## À faire / à éviter
- Montrer les vraies réalisations en grand, dans leur format d'origine (les vidéos sont verticales).
- Afficher le poids d'une vidéo avant de la lancer : le visiteur paie ses Mo.
- Tester chaque changement à 320, 390 et 1440 px de large : rien ne doit élargir la page
  (un menu trop large avait rendu le bouton WhatsApp invisible sur mobile).
- Ne pas ajouter d'animation permanente, de carte à ombre, ni de deuxième objet 3D.
