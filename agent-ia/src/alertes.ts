/**
 * Alertes envoyées au responsable sur son WhatsApp personnel.
 *
 * WhatsApp n'autorise un message libre que si la personne a écrit au numéro de
 * l'agence dans les dernières 24 h. Sinon, il faut un « modèle » approuvé par
 * Meta (réglage ALERTE_MODELE) : l'agent l'utilise automatiquement en secours.
 */
import { envoyerModele, envoyerTexte, type AccesMeta } from './meta.ts';

export interface ReglagesAlerte {
  numero: string;
  modele?: string | undefined;
  langue?: string | undefined;
}

export async function alerter(acces: AccesMeta, r: ReglagesAlerte, texte: string): Promise<boolean> {
  if (!r.numero) {
    console.log('[alerte, aucun numéro ALERTE_WHATSAPP réglé]', texte);
    return false;
  }
  try {
    await envoyerTexte(acces, 'whatsapp', r.numero, texte);
    return true;
  } catch (e) {
    console.warn('Alerte texte refusée :', (e as Error).message);
  }
  if (!r.modele) return false;
  try {
    await envoyerModele(acces, r.numero, r.modele, r.langue || 'fr', [aplatir(texte)]);
    return true;
  } catch (e) {
    console.error('Alerte par modèle refusée :', (e as Error).message);
    return false;
  }
}

/** Les paramètres de modèle WhatsApp n'acceptent ni retour à la ligne ni tabulation. */
export function aplatir(texte: string, max = 900): string {
  const plat = texte
    .replace(/\s*\n+\s*/g, ' | ')
    .replace(/\t/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  return plat.length > max ? `${plat.slice(0, max - 1)}…` : plat;
}
