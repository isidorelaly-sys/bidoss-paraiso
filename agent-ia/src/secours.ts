/**
 * Secours gratuit : quand le crédit de l'API Claude est épuisé, un modèle ouvert de
 * Cloudflare Workers AI répond à la place de Claude, dans la limite du quota gratuit
 * quotidien de Workers AI.
 *
 * Ce modèle n'a pas d'outils : il n'enregistre pas de prospect. Le responsable reçoit
 * l'alerte habituelle avec le message du client et la réponse envoyée.
 */
import { decrireContexte, versMessagesApi, type ContexteTour, type EntreeTour } from './agent.ts';
import type { Tour } from './types.ts';

export const MODELE_SECOURS_PAR_DEFAUT = '@cf/mistralai/mistral-small-3.1-24b-instruct';

export interface MessageSecours {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Appelle un modèle Workers AI (env.AI.run, remplaçable dans les tests). */
export type LancerModele = (modele: string, entree: Record<string, unknown>) => Promise<unknown>;

export interface DemandeSecours {
  historique: Tour[];
  entree: EntreeTour;
  contexte: ContexteTour;
}

export interface OptionsSecours extends DemandeSecours {
  lancer: LancerModele;
  modele: string;
  consignes: string;
  nomResponsable: string;
}

/** Moins d'historique que pour Claude : le quota gratuit se compte en tokens. */
const TOURS_MAX = 12;
const LONGUEUR_MAX = 1200;

function consignesSecours(nom: string): string {
  return `<mode_secours>
Tu remplaces l'assistant habituel pendant une courte panne. Tu n'as aucun outil : tu ne peux ni enregistrer la demande ni prévenir ${nom} toi-même, mais ${nom} reçoit déjà une copie de cette conversation.
- Réponds en 1 à 3 phrases courtes.
- N'écris jamais de montant, de prix, de tarif, de fourchette, de durée ni de délai, sous aucune forme.
- Si la personne décrit un besoin, remercie-la, pose au plus une question utile (nom, entreprise, activité ou ville) et dis que ${nom} lui répond ici même dès que possible.
- En cas de doute, dis simplement que ${nom} lui répondra ici même.
</mode_secours>`;
}

/** Construit la conversation au format des modèles de Workers AI (texte seulement). */
export function messagesSecours(o: Omit<OptionsSecours, 'lancer' | 'modele'>): MessageSecours[] {
  // Pas de tarifs pour le secours : il n'en donne jamais (filtre plus bas).
  const { catalogue: _sansTarifs, ...contexte } = o.contexte;
  const systeme = [o.consignes, consignesSecours(o.nomResponsable), decrireContexte(contexte, o.nomResponsable)].join('\n\n');
  const messages: MessageSecours[] = [{ role: 'system', content: systeme }];
  for (const m of versMessagesApi(o.historique.slice(-TOURS_MAX), o.nomResponsable)) {
    if (typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')) {
      messages.push({ role: m.role, content: m.content });
    }
  }
  let texte = o.entree.texte || '[Message vide]';
  if (o.entree.medias.length) {
    texte += '\n[La personne a aussi envoyé une image ou un document que tu ne peux pas voir : demande-lui de le décrire en quelques mots.]';
  }
  const dernier = messages.at(-1);
  // Les modèles ouverts attendent une alternance stricte client / assistant.
  if (dernier?.role === 'user') dernier.content += `\n\n${texte}`;
  else messages.push({ role: 'user', content: texte });
  return messages;
}

const MONTANT = /\d[\d\s.,]*\s*(?:f\b|fr\b|fcfa|cfa|xof|francs?|€|euros?|\$|dollars?|k\b|mille)/i;
const DELAI = /\d+\s*(?:h\b|heures?|jours?|semaines?|mois|minutes?|min\b)/i;
const MONNAIE = /\b(?:fcfa|xof|cfa)\b/i;

/**
 * Nettoie la réponse du modèle de secours. Renvoie une chaîne vide si elle doit être
 * écartée (prix, délai, texte vide) : le client reçoit alors le message d'attente.
 */
export function nettoyerSecours(brut: string): string {
  let t = brut.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '').trim();
  if (!t || MONTANT.test(t) || DELAI.test(t) || MONNAIE.test(t)) return '';
  if (t.length > LONGUEUR_MAX) {
    const coupe = t.slice(0, LONGUEUR_MAX);
    const fin = Math.max(coupe.lastIndexOf('. '), coupe.lastIndexOf('? '), coupe.lastIndexOf('! '));
    t = fin > 0 ? coupe.slice(0, fin + 1) : coupe;
  }
  return t;
}

/** Lit le texte produit, quel que soit le format de sortie du modèle. */
function texteProduit(r: unknown): string {
  const sortie = r as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> } | null;
  if (typeof sortie?.response === 'string') return sortie.response;
  const choix = sortie?.choices?.[0]?.message?.content;
  if (typeof choix === 'string') return choix;
  throw new Error('format de réponse inattendu');
}

/** Fait répondre le modèle de secours. Une chaîne vide veut dire « réponse écartée ». */
export async function repondreSecours(o: OptionsSecours): Promise<string> {
  const r = await o.lancer(o.modele, {
    messages: messagesSecours(o),
    max_tokens: 400,
    temperature: 0.3,
  });
  return nettoyerSecours(texteProduit(r));
}
