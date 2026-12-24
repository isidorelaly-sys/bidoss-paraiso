/**
 * TOUS LES TEXTES DU SITE.
 * Modifiez-les ici : la page se met à jour toute seule.
 * (Devant « ? », « : » et « ! », l'espace est insécable pour ne pas finir seul à la ligne.)
 * Les éléments entre crochets [à compléter] doivent être fournis
 * avant la mise en ligne (liste complète dans CONTENU_A_FOURNIR.md).
 */

export const contact = {
  telephoneAffiche: '01 54 88 88 81',
  telephoneInternational: '+2290154888881',
  whatsapp:
    'https://wa.me/2290154888881?text=Bonjour%20BIDOSS%20PARAISO%2C%20je%20souhaite%20un%20devis%20pour%20ma%20pr%C3%A9sence%20en%20ligne.',
  /** Lien de la page officielle (Facebook…). Laissez '' tant qu'il n'existe pas. */
  pageOfficielle: 'https://www.facebook.com/bidossParaiso',
  email: 'bidossparaiso@gmail.com',
  ville: 'Cotonou',
  zoneDesservie: 'Bénin',
} as const;

export const seo = {
  titre: 'Création de logo et site web au Bénin | BIDOSS PARAISO',
  description:
    'Logo, site web, fiche Google et community manager au Bénin. Prix affichés, devis gratuit sur WhatsApp. BIDOSS PARAISO rend votre entreprise visible.',
  ogTitre: "Votre entreprise mérite d’être vue.",
  ogDescription:
    'Logo, site web, fiche Google et réseaux sociaux pour les entreprises au Bénin.',
  slogan: 'Votre paradis digital',
} as const;

export const menu = [
  { libelle: 'Prix', ancre: '#services' },
  { libelle: 'Réalisations', ancre: '#realisations' },
  { libelle: 'Méthode', ancre: '#methode' },
  { libelle: 'Questions', ancre: '#faq' },
  { libelle: 'Contact', ancre: '#contact' },
] as const;

/**
 * Message de saison, affiché au-dessus des prix.
 * Mettez '' quand la période est finie : il disparaît du site.
 */
export const saison = 'Tarifs de la période des fêtes';

export const hero = {
  titre: "Votre entreprise mérite d’être vue.",
  sousTitre: "Logo, site web, fiche Google, réseaux sociaux : on s’occupe de tout.",
  champ: 'Écrivez le nom de votre entreprise',
  champExemple: 'Ex. : Chez Afi',
  metier: 'Votre activité',
  boutonPrincipal: 'Devis gratuit sur WhatsApp',
  boutonSecondaire: 'Voir les prix',
} as const;

/** L'enseigne de l'accueil, tant que le visiteur n'a rien écrit. */
export const enseigne = { nom: 'Votre nom ici', metier: 'Votre activité' } as const;

/**
 * Activités proposées sous le champ. Elles changent les trois aperçus
 * (fiche Google, site, publication). « autre » reste en dernier.
 * fond : couleur de la charte utilisée pour l'exemple (or, or-pale, vert, corail, petrole, nuit).
 */
export const metiers = [
  { id: 'restaurant', libelle: 'Restaurant', fond: 'corail', bouton: 'Commander', rubriques: ['Le menu', 'Réserver', 'Nous trouver'], publication: 'Au menu ce midi' },
  { id: 'boutique', libelle: 'Boutique', fond: 'or', bouton: 'Commander', rubriques: ['Nos articles', 'Livraison', 'Nous trouver'], publication: 'Nouvel arrivage' },
  { id: 'couture', libelle: 'Couture', fond: 'vert', bouton: 'Demander un modèle', rubriques: ['Nos modèles', 'Sur mesure', 'Nous trouver'], publication: 'La nouvelle collection' },
  { id: 'coiffure', libelle: 'Coiffure', fond: 'or-pale', bouton: 'Prendre rendez-vous', rubriques: ['Nos coiffures', 'Rendez-vous', 'Nous trouver'], publication: 'Prête pour la fête ?' },
  { id: 'garage', libelle: 'Garage', fond: 'nuit', bouton: 'Prendre rendez-vous', rubriques: ['Réparations', 'Entretien', 'Nous trouver'], publication: 'Révision avant la route' },
  { id: 'ecole', libelle: 'École', fond: 'petrole', bouton: "S’inscrire", rubriques: ['Nos classes', 'Inscriptions', 'Nous trouver'], publication: 'Inscriptions ouvertes' },
  { id: 'autre', libelle: 'Autre', fond: 'petrole', bouton: 'Nous écrire', rubriques: ['Nos services', 'Nos horaires', 'Nous trouver'], publication: 'Du nouveau chez nous' },
] as const;

export const vitrine = {
  titre: 'Votre nom, là où vos clients vous cherchent.',
  texte:
    "Aujourd’hui, on cherche d’abord sur son téléphone. Sans logo clair, sans fiche Google, sans page active, votre entreprise passe inaperçue.",
  apercu: 'Aperçus d’exemple, avec le nom écrit sur l’enseigne.',
  fiche: { titre: 'Votre fiche Google', texte: 'On vous trouve, on vous appelle, on vient chez vous.', lignes: ['Votre adresse', 'Vos horaires', 'Vos photos'] },
  site: { titre: 'Votre site web', texte: 'Votre vitrine ouverte jour et nuit, sur tous les téléphones.' },
  page: { titre: 'Vos réseaux sociaux', texte: 'Des publications régulières qui font revenir vos clients.' },
} as const;

/** Les quatre services de base, lus par l'agent IA (agent-ia/src/consignes.ts). */
export const services = {
  surtitre: 'Nos services',
  titre: 'Tout pour être visible, au même endroit.',
  liste: [
    {
      id: 'logo',
      titre: 'Logo et identité visuelle',
      benefice: "Une image claire, reconnue au premier coup d’œil.",
    },
    {
      id: 'site',
      titre: 'Site web',
      benefice: 'Votre vitrine ouverte jour et nuit, sur tous les téléphones.',
    },
    {
      id: 'google',
      titre: 'Fiche Google',
      benefice: 'Apparaissez quand on cherche votre activité près de chez vous.',
    },
    {
      id: 'reseaux',
      titre: 'Réseaux sociaux',
      benefice: 'Des publications régulières qui font revenir vos clients.',
    },
  ],
} as const;

/**
 * Les offres et leurs prix de départ, en FCFA (chiffres seuls).
 * ATTENTION : l'agent IA annonce les prix de sa propre grille (boîte, onglet Offres).
 * Si vous changez un prix ici, changez-le aussi là-bas, et inversement.
 */
export interface Offre {
  id: string;
  nom: string;
  prix: number;
  parMois?: boolean;
  /** Montant mensuel qui s'ajoute après l'installation. */
  puisParMois?: number;
  delai: string;
  inclus: string;
  /** Condition mise en avant sur la ligne. */
  note?: string;
}

export const offres = {
  titre: "Combien ça coûte ? C’est écrit ici.",
  texte: 'Cochez ce qu’il vous faut : votre demande part sur WhatsApp, déjà rédigée.',
  aPartirDe: 'à partir de',
  parMois: 'par mois',
  bouton: 'Envoyer ma demande',
  paiement: [
    { titre: 'Le devis est gratuit', texte: 'Il fixe le prix exact selon votre projet.' },
    { titre: 'Vous payez en deux fois', texte: '50 % à la commande, le solde à la livraison.' },
    { titre: 'Mobile Money ou virement', texte: 'Comme cela vous arrange.' },
  ],
  groupes: [
    {
      but: 'Se faire reconnaître',
      liste: [
        { id: 'logo', nom: 'Logo', prix: 5000, delai: '2 à 3 jours', inclus: 'Plusieurs propositions, des retouches, et les fichiers pour l’impression et les réseaux.' },
        { id: 'identite', nom: 'Identité visuelle complète', prix: 20000, delai: '5 à 7 jours', inclus: 'Le logo, la charte graphique (couleurs, polices), la carte de visite, l’en-tête et le profil réseaux.' },
      ],
    },
    {
      but: 'Se faire trouver',
      liste: [
        { id: 'fiche', nom: 'Fiche Google', prix: 10000, delai: '2 à 3 jours', inclus: 'Création ou reprise de la fiche : catégories, horaires, photos, lien WhatsApp.', note: 'Vous payez après la livraison' },
        { id: 'page', nom: 'Page web simple', prix: 50000, delai: '1 à 2 semaines', inclus: 'Adaptée aux téléphones, avec bouton WhatsApp, formulaire de contact et mise en ligne.' },
        { id: 'site', nom: 'Site vitrine complet', prix: 115000, delai: '1 à 2 semaines', inclus: 'Adapté aux téléphones, avec bouton WhatsApp, formulaire de contact et mise en ligne. Nom de domaine en option.' },
      ],
    },
    {
      but: 'Se faire suivre',
      liste: [
        { id: 'reseaux', nom: 'Réseaux sociaux', prix: 25000, parMois: true, delai: 'démarrage sous 3 jours', inclus: 'Pages Facebook et Instagram créées ou remises à neuf, 8 publications par mois avec visuels.' },
        { id: 'video', nom: 'Vidéo motion design', prix: 15000, delai: '3 à 5 jours', inclus: 'Une vidéo animée d’environ 30 secondes, avec musique, adaptée aux réseaux sociaux.' },
      ],
    },
    {
      but: 'Répondre à tous',
      liste: [
        { id: 'agent', nom: 'Agent IA WhatsApp', prix: 50000, puisParMois: 10000, delai: 'environ 1 semaine', inclus: 'Un assistant répond à vos clients jour et nuit. Vous gardez la main dans votre boîte de réception.' },
      ],
    },
  ] as { but: string; liste: Offre[] }[],
};

/** Le message WhatsApp, rédigé tout seul à partir des choix du visiteur. */
export const message = {
  salut: 'Bonjour BIDOSS PARAISO.',
  entreprise: 'Mon entreprise :',
  demande: 'Je souhaite un devis pour :',
  defaut: 'Je souhaite un devis pour ma présence en ligne.',
} as const;

export const methode = {
  surtitre: 'Notre méthode',
  titre: 'Quatre étapes, aucune surprise.',
  etapes: [
    {
      nom: 'Échange',
      texte: 'Vous nous parlez de votre activité sur WhatsApp ou en rendez-vous.',
    },
    { nom: 'Création', texte: 'Logo, site, fiche et visuels, à vos couleurs.' },
    { nom: 'Validation', texte: "Rien n’est publié sans votre accord." },
    { nom: 'Mise en ligne', texte: 'Votre entreprise devient visible, puis on suit vos réseaux.' },
  ],
} as const;

export const realisations = {
  surtitre: 'Réalisations',
  titre: 'Nos réalisations',
  casTitre: 'Notre propre cas : BIDOSS PARAISO',
  casTexte: 'Glissez le curseur pour comparer l’ancien et le nouveau logo.',
  avant: 'Avant',
  apres: 'Après',
  curseurLibelle: 'Comparer l’ancien et le nouveau logo',
  avantManquant: '[Ancien logo à fournir]',
  /**
   * Réalisations clients. Pour en ajouter une : déposez une capture dans
   * assets/realisations/ et copiez un bloc ci-dessous (lien facultatif : '' si aucun).
   * Pour une vidéo : déposez le fichier .mp4 dans public/videos/ et indiquez son nom dans « video ».
   */
  clients: [
    {
      titre: 'Dixtri Textile : « Le fil d’ici »',
      secteur: 'Linges Sùsù, fabriqués au Bénin',
      travail: 'Vidéo motion design',
      image: 'dixtri-le-fil-dici.jpg',
      alt: 'Image de la vidéo Dixtri Textile : serviettes Sùsù avec leur étiquette rouge',
      lien: '',
      video: 'dixtri-le-fil-dici.mp4',
      duree: '50 s',
    },
    {
      titre: 'IUFIP : « Expert »',
      secteur: 'Université privée, Parakou',
      travail: 'Vidéo motion design',
      image: 'iufip-expert.jpg',
      alt: 'Image de la vidéo IUFIP : étudiants en salle informatique, avec le texte « En présentiel »',
      lien: '',
      video: 'iufip-expert.mp4',
      duree: '54 s',
    },
    {
      titre: 'Portfolio d’Isidore Laly',
      secteur: 'Chef de projet marketing digital',
      travail: 'Site web',
      image: 'portfolio-isidore-laly.png',
      alt: 'Page d’accueil du portfolio d’Isidore Laly',
      lien: 'https://isidorelaly-sys.github.io/Portfolio/',
      video: '',
    },
    {
      titre: 'MoMo Manager',
      secteur: 'Gestion de points de vente Mobile Money',
      travail: 'Application web',
      image: 'momo-manager.jpg',
      alt: 'Écran de connexion de l’application MoMo Manager',
      lien: 'https://momo-manager1-dashboard.netlify.app/',
      video: '',
    },
  ],
  lireVideo: 'Regarder la vidéo',
  fermerVideo: 'Fermer la vidéo',
} as const;

export const pourquoi = {
  surtitre: 'Pourquoi nous',
  titre: 'Une équipe sérieuse, et proche de vous.',
  valeurs: [
    { id: 'confiance', titre: 'Confiance', texte: 'Vous validez chaque étape. Pas de surprise.' },
    { id: 'proximite', titre: 'Proximité', texte: 'Une équipe au Bénin, joignable sur WhatsApp.' },
    { id: 'rapidite', titre: 'Rapidité', texte: 'Des réponses rapides, des délais tenus.' },
    { id: 'rigueur', titre: 'Rigueur', texte: 'Des fichiers propres, un travail soigné.' },
  ],
} as const;

export const faq = {
  surtitre: 'Questions fréquentes',
  titre: 'Vos questions, nos réponses.',
  questions: [
    {
      q: 'En combien de temps mon projet est-il prêt ?',
      r: 'Cela dépend de ce que vous demandez : un logo seul va plus vite qu’un site complet. Un délai de départ est affiché sur le site, à côté de chaque prix, et le délai précis est écrit dans votre devis, avant de commencer.',
    },
    {
      q: 'Comment se passent les étapes ?',
      r: 'On échange sur votre activité, on crée, vous validez, puis on met en ligne. Rien n’est publié sans votre accord.',
    },
    {
      q: 'Quels documents dois-je fournir ?',
      r: 'Le nom de votre entreprise, vos coordonnées et, si vous en avez, votre logo et des photos. Pour la fiche Google, il faut aussi votre adresse ou votre zone d’activité.',
    },
    {
      q: 'Combien ça coûte ?',
      r: 'Les prix de départ sont affichés sur le site, dans la partie « Prix ». Le devis est gratuit et fixe le prix exact selon votre projet.',
    },
    {
      q: 'Est-ce que vous assurez le suivi ?',
      r: 'Oui. Après la mise en ligne, on peut gérer vos réseaux sociaux et tenir votre fiche Google à jour.',
    },
  ],
  autreQuestion: 'Une autre question ?',
  autreBouton: 'Posez-la sur WhatsApp',
} as const;

export const contacts = {
  titre: 'Nos contacts',
  whatsapp: 'WhatsApp',
  appel: 'Appeler',
  email: 'E-mail',
  facebook: 'Facebook',
  facebookNom: 'BIDOSS PARAISO',
} as const;

export const ctaFinal = {
  titre: 'Prêt à être vu ?',
  texte: 'Votre message est prêt. Un dernier coup d’œil, et envoyez : on vous répond sur WhatsApp.',
  bouton: 'Envoyer sur WhatsApp',
} as const;

export const footer = {
  mentions: 'Mentions légales',
  confidentialite: 'Confidentialité',
  copyright: `© ${new Date().getFullYear()} BIDOSS PARAISO`,
  barre: 'Devis gratuit',
  barreChoix: 'Envoyer ma demande',
} as const;
