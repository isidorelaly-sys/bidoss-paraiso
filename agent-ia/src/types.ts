/**
 * Types partagés par tout l'agent.
 * Ce fichier ne contient que des types : il ne fait rien tout seul.
 */

export type Canal = 'whatsapp' | 'messenger';

/** Pièce jointe que l'agent peut regarder (image) ou lire (PDF). */
export interface PieceJointe {
  genre: 'image' | 'pdf' | 'audio';
  /** WhatsApp : identifiant du média à télécharger avec le jeton. */
  idMedia?: string;
  /** Messenger : adresse directe du fichier. */
  url?: string;
  mime?: string;
  nomFichier?: string;
}

/** Un message reçu d'un client, sous une forme commune aux deux canaux. */
export interface MessageEntrant {
  canal: Canal;
  /** Identifiant unique donné par Meta (wamid… ou m_…), sert à ignorer les doublons. */
  idMessage: string;
  /** WhatsApp : numéro du client (ex. 22901…). Messenger : identifiant de page (PSID). */
  idClient: string;
  nomProfil?: string;
  /** Texte tapé, légende d'une image, titre d'un bouton… */
  texte?: string;
  pieces?: PieceJointe[];
  /** Ce que l'agent ne peut pas lire, décrit en clair (ex. « une vidéo »). */
  nonLu?: string;
  horodatage: number;
}

/**
 * Message envoyé au client par un humain depuis l'application
 * (boîte de réception Facebook, ou WhatsApp Business en coexistence).
 * Quand on en voit un, l'agent se met en pause pour ce client.
 */
export interface EchoHumain {
  canal: Canal;
  idClient: string;
  texte?: string;
  idMessage: string;
}

export interface Tour {
  role: 'client' | 'agent' | 'humain';
  texte: string;
  date: number;
}

export interface EtatConversation {
  canal: Canal;
  idClient: string;
  nomProfil?: string;
  tours: Tour[];
  /** Date du dernier enregistrement comme prospect. */
  prospectLe?: number;
  /** Date de la dernière alerte « un humain doit reprendre la main ». */
  responsablePrevenuLe?: number;
  /** Tant que cette date n'est pas passée, l'agent ne répond pas (un humain a pris le relais). */
  pauseJusqua?: number;
  /** echo : un humain répond depuis l'application ; relais : via #dire ; manuelle : via #pause. */
  pauseRaison?: 'echo' | 'relais' | 'manuelle';
  creeLe: number;
  majLe: number;
}

export interface Prospect {
  canal: Canal;
  idClient: string;
  nomProfil?: string;
  nom: string;
  entreprise: string;
  activite: string;
  ville: string;
  services: string[];
  aDejaUnLogo: string;
  resume: string;
  date: number;
}

/** Ce que la boîte de réception du responsable affiche pour une conversation, sans l'ouvrir. */
export interface ResumeConversation {
  canal: Canal;
  idClient: string;
  nomProfil?: string;
  dernier?: Tour;
  /** Date du dernier message du client : au-delà de 24 h, WhatsApp bloque les messages libres. */
  dernierClientLe?: number;
  /** Messages du client à la suite, sans réponse depuis (pastille de la liste). */
  nonRepondus?: number;
  pauseJusqua?: number;
  majLe: number;
}
