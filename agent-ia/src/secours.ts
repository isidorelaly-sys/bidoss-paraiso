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

function consignesSecours(): string {
  return `<mode_secours>
Tu réponds pendant que l'assistant principal est indisponible. Tu n'as aucun outil, mais l'équipe reçoit déjà une copie de cette conversation.
- Réponds en 1 à 3 phrases courtes, avec énergie, et termine par une question qui fait avancer.
- Si la personne parle d'un service présent dans le bloc <catalogue>, donne son prix et son délai exactement comme ils y sont écrits, et précise que le devis gratuit fixe le prix exact. N'écris aucun autre montant, aucune autre durée.
- Ne cite jamais de prénom ni de nom de membre de l'équipe : parle en ton nom (« je ») ou au nom de BIDOSS PARAISO.
- Si la personne veut un rendez-vous ou être rappelée, dis que tu notes sa demande et que l'équipe lui propose un horaire ici même ; ne donne aucune heure.
- Si la personne décrit un besoin, pose au plus une question utile (nom, entreprise, activité ou ville) et dis que tu prépares sa demande et que tu reviens vers elle ici même.
</mode_secours>`;
}

/** Construit la conversation au format des modèles de Workers AI (texte seulement). */
export function messagesSecours(o: Omit<OptionsSecours, 'lancer' | 'modele'>): MessageSecours[] {
  // Pas d'agenda pour le secours : il n'a pas d'outil pour réserver.
  const { agenda: _sansAgenda, ...contexte } = o.contexte;
  const systeme = [o.consignes, consignesSecours(), decrireContexte(contexte, o.nomResponsable)].join('\n\n');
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

/** Les nombres d'un texte, sans espaces ni séparateurs : « 115 000 F » donne « 115000 ». */
function nombres(t: string): string[] {
  return (t.replace(/(\d)[\s\u00a0\u202f.,](?=\d{3}\b)/g, '$1').match(/\d+/g) ?? []);
}

/**
 * Nettoie la réponse du modèle de secours. Renvoie une chaîne vide si elle doit être
 * écartée : le client reçoit alors le message d'attente. Un montant ou un délai n'est
 * accepté que si chacun de ses nombres figure dans le catalogue (le modèle a recopié
 * un tarif) ; sinon la réponse est écartée, pour ne jamais annoncer un prix inventé.
 */
export function nettoyerSecours(brut: string, catalogue = ''): string {
  let t = brut.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '').trim();
  if (!t) return '';
  if (MONTANT.test(t) || DELAI.test(t) || MONNAIE.test(t)) {
    const autorises = new Set(nombres(catalogue));
    if (!catalogue || !nombres(t).every((n) => autorises.has(n))) return '';
  }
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
  return nettoyerSecours(texteProduit(r), o.contexte.catalogue ?? '');
}
