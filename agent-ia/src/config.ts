/**
 * Réglages de l'agent.
 * Les valeurs secrètes (clés, jetons) se règlent avec `npx wrangler secret put NOM`.
 * Les autres se règlent dans wrangler.toml, section [vars].
 */

import { MODELE_SECOURS_PAR_DEFAUT } from './secours.ts';

/** Variables d'environnement disponibles dans le Worker. */
export interface Env {
  CONVERSATIONS: DurableObjectNamespace<import('./index.ts').ConversationClient>;
  REGISTRE: DurableObjectNamespace<import('./index.ts').Registre>;
  /** Workers AI (facultatif) : transcrit les messages vocaux et sert de secours gratuit. */
  AI?: { run(modele: string, entree: Record<string, unknown>): Promise<unknown> };

  // --- Secrets ---
  ANTHROPIC_API_KEY: string;
  META_APP_SECRET: string;
  META_VERIFY_TOKEN: string;
  WHATSAPP_TOKEN?: string;
  MESSENGER_PAGE_TOKEN?: string;
  ADMIN_TOKEN?: string;

  // --- Réglages ---
  WHATSAPP_PHONE_NUMBER_ID?: string;
  META_APP_ID?: string;
  /** Compte WhatsApp Business (WABA) du numéro. */
  WHATSAPP_WABA_ID?: string;
  ALERTE_WHATSAPP?: string;
  /** Clé de l'API Google Maps (Places), facultative : source de prospects en plus d'OpenStreetMap. */
  GOOGLE_PLACES_KEY?: string;
  ALERTE_MODELE?: string;
  ALERTE_MODELE_LANGUE?: string;
  NOM_RESPONSABLE?: string;
  MODELE?: string;
  EFFORT?: string;
  GRAPH_VERSION?: string;
  PAUSE_HEURES?: string;
  /** Relance automatique d'un client silencieux, en heures après la réponse de l'agent (0 = désactivée). */
  RELANCE_HEURES?: string;
  DELAI_REGROUPEMENT_MS?: string;
  AGENT_ACTIF?: string;
  MODELE_SECOURS?: string;
  /** Pour les tests seulement : adresses de remplacement des API. */
  ANTHROPIC_BASE_URL?: string;
  GRAPH_URL?: string;
}

export const SITE = 'https://bidoss-paraiso.pages.dev';
/** Adresse publique de l'agent (pour les liens envoyés au responsable). */
export const WABA_PAR_DEFAUT = '893279746705605';
export const ADRESSE_AGENT = 'https://bidoss-agent-ia.bidoss-paraiso.workers.dev';

export const reglages = (env: Env) => ({
  modele: env.MODELE?.trim() || 'claude-sonnet-5-6',
  effort: (env.EFFORT?.trim() || 'low') as 'low' | 'medium' | 'high' | 'xhigh' | 'max',
  graph: `${(env.GRAPH_URL || 'https://graph.facebook.com').replace(/\/$/, '')}/${env.GRAPH_VERSION?.trim() || 'v24.0'}`,
  pauseHeures: nombre(env.PAUSE_HEURES, 12),
  relanceHeures: env.RELANCE_HEURES?.trim() === '0' ? 0 : nombre(env.RELANCE_HEURES, 3),
  delaiRegroupementMs: nombre(env.DELAI_REGROUPEMENT_MS, 2500),
  nomResponsable: env.NOM_RESPONSABLE?.trim() || 'Isidore',
  actif: (env.AGENT_ACTIF ?? 'oui').trim().toLowerCase() !== 'non',
  numeroAlerte: chiffres(env.ALERTE_WHATSAPP),
  // Vide = secours gratuit désactivé.
  modeleSecours: env.MODELE_SECOURS === undefined ? MODELE_SECOURS_PAR_DEFAUT : env.MODELE_SECOURS.trim(),
});

function nombre(valeur: string | undefined, parDefaut: number): number {
  const n = Number(valeur);
  return Number.isFinite(n) && n >= 0 ? n : parDefaut;
}

/** Garde seulement les chiffres d'un numéro (« +229 01 54 » → « 22901 54 » sans espaces). */
export function chiffres(numero: string | undefined): string {
  return (numero ?? '').replace(/\D/g, '');
}
