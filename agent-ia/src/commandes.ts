/**
 * Commandes que le responsable envoie à l'agent depuis son WhatsApp personnel
 * (le numéro réglé dans ALERTE_WHATSAPP), en écrivant au numéro de l'agence.
 */
import type { Canal, Prospect } from './types.ts';

export interface Pilotage {
  dire(canal: Canal, idClient: string, texte: string): Promise<string>;
  pause(canal: Canal, idClient: string): Promise<string>;
  reprendre(canal: Canal, idClient: string): Promise<string>;
  derniersProspects(nombre: number): Promise<Prospect[]>;
  /** Essaie le secours gratuit sur un message, sans rien envoyer au client. */
  essayerSecours?(texte: string): Promise<string>;
}

export const AIDE = [
  'Commandes de l’agent :',
  '#dire 22901XXXXXXXX votre message : écrire à ce client avec le numéro de l’agence (l’agent se met en pause pour lui)',
  '#pause 22901XXXXXXXX : l’agent ne répond plus à ce client (ses messages vous sont transférés)',
  '#reprendre 22901XXXXXXXX : l’agent répond de nouveau à ce client',
  '#prospects : les 5 derniers prospects (#prospects 10 pour 10)',
  '#secours votre message : voir ce que répondrait le secours gratuit (utilisé quand le crédit Claude est épuisé)',
  'Pour un client Messenger, utilisez la référence m:… donnée dans l’alerte.',
  'Écrivez au numéro de l’agence au moins une fois par jour (par exemple #prospects) : WhatsApp ne laisse passer les alertes que dans les 24 h qui suivent votre dernier message. Les alertes bloquées vous sont livrées dès votre message suivant.',
].join('\n');

/** Lit une référence client : un numéro WhatsApp (chiffres, + accepté) ou « m:<id> » pour Messenger. */
export function lireReference(ref: string | undefined): { canal: Canal; idClient: string } | null {
  if (!ref) return null;
  if (/^m:\d{5,}$/i.test(ref)) return { canal: 'messenger', idClient: ref.slice(2) };
  const chiffres = ref.replace(/^\+/, '');
  if (/^\d{8,15}$/.test(chiffres)) return { canal: 'whatsapp', idClient: chiffres };
  return null;
}

export async function executerCommande(texte: string, p: Pilotage): Promise<string> {
  const [mot = '', ref, ...reste] = texte.trim().split(/\s+/);
  const commande = mot.toLowerCase();

  if (commande === '#aide' || commande === '#help') return AIDE;

  if (commande === '#prospects') {
    const n = Math.min(Math.max(Number(ref) || 5, 1), 20);
    const liste = await p.derniersProspects(n);
    if (!liste.length) return 'Aucun prospect enregistré pour l’instant.';
    return liste
      .map((x) => {
        const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Porto-Novo', dateStyle: 'short', timeStyle: 'short' }).format(x.date);
        const contact = x.canal === 'whatsapp' ? `+${x.idClient}` : `m:${x.idClient}`;
        return `${date} - ${x.nom || x.nomProfil || '?'} (${x.entreprise || x.activite || '?'}) - ${x.services.join(', ') || '?'} - ${contact}`;
      })
      .join('\n');
  }

  if (commande === '#dire' || commande === '#pause' || commande === '#reprendre') {
    const cible = lireReference(ref);
    if (!cible) return `Référence client manquante ou invalide.\n\n${AIDE}`;
    if (commande === '#pause') return p.pause(cible.canal, cible.idClient);
    if (commande === '#reprendre') return p.reprendre(cible.canal, cible.idClient);
    // Garder les retours à la ligne du message : on reprend le texte après la référence.
    const message = texte.trim().slice(texte.trim().indexOf(ref!) + ref!.length).trim();
    if (!message || !reste.length) return 'Message vide. Exemple : #dire 22901XXXXXXXX Bonjour, ici Isidore…';
    return p.dire(cible.canal, cible.idClient, message);
  }

  if (commande === '#secours') {
    if (!p.essayerSecours) return 'Le secours gratuit est désactivé (MODELE_SECOURS vide ou Workers AI absent).';
    const message = texte.trim().slice(mot.length).trim();
    if (!message) return 'Exemple : #secours Bonjour, je veux un logo pour ma boutique. C’est combien ?';
    return p.essayerSecours(message);
  }

  return `Commande inconnue.\n\n${AIDE}`;
}
