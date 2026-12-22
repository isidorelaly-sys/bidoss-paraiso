/**
 * État de la connexion du numéro WhatsApp à l'API de Meta, et rebranchement.
 * Quand le responsable ouvre l'application WhatsApp Business sur le numéro, Meta le
 * retire de l'API : l'agent ne reçoit plus rien jusqu'à ce qu'on l'enregistre de nouveau.
 */

import type { AccesMeta } from './meta.ts';

export interface EtatConnexion {
  ok: boolean;
  numero?: string;
  nom?: string;
  /** Valeurs brutes de Meta, pour le diagnostic. */
  statut?: string;
  plateforme?: string;
  qualite?: string;
  abonne?: boolean;
  erreur?: string;
}

async function graph(acces: AccesMeta, chemin: string, init?: RequestInit): Promise<{ ok: boolean; corps: any }> {
  const r = await fetch(`${acces.graph}/${chemin}`, {
    ...init,
    headers: { Authorization: `Bearer ${acces.whatsappToken}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  return { ok: r.ok, corps: await r.json().catch(() => ({})) };
}

export async function lireConnexion(acces: AccesMeta, waba: string): Promise<EtatConnexion> {
  if (!acces.whatsappToken || !acces.whatsappNumeroId) return { ok: false, erreur: 'Jeton ou identifiant du numéro manquant.' };
  try {
    const n = await graph(acces, `${acces.whatsappNumeroId}?fields=display_phone_number,verified_name,status,platform_type,quality_rating`);
    if (!n.ok) return { ok: false, erreur: n.corps?.error?.message ?? 'Réponse de Meta illisible.' };
    const a = waba ? await graph(acces, `${waba}/subscribed_apps`) : { ok: false, corps: {} };
    const abonne = a.ok ? Array.isArray(a.corps?.data) && a.corps.data.length > 0 : undefined;
    const plateforme = String(n.corps.platform_type ?? '');
    const statut = String(n.corps.status ?? '');
    return {
      ok: plateforme === 'CLOUD_API' && statut !== 'DISCONNECTED' && abonne !== false,
      numero: n.corps.display_phone_number,
      nom: n.corps.verified_name,
      statut,
      plateforme,
      qualite: n.corps.quality_rating,
      ...(abonne !== undefined ? { abonne } : {}),
    };
  } catch (e) {
    return { ok: false, erreur: (e as Error).message };
  }
}

/** Réenregistre le numéro sur l'API (code PIN à 6 chiffres de la validation en deux étapes) et réabonne les messages. */
export async function rebrancher(acces: AccesMeta, waba: string, pin: string): Promise<{ ok: boolean; message: string }> {
  if (!/^\d{6}$/.test(pin)) return { ok: false, message: 'Le code PIN doit comporter 6 chiffres.' };
  const r = await graph(acces, `${acces.whatsappNumeroId}/register`, {
    method: 'POST',
    body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
  });
  if (!r.ok) return { ok: false, message: `Meta a refusé : ${r.corps?.error?.error_user_msg ?? r.corps?.error?.message ?? 'erreur inconnue'}` };
  if (waba) await graph(acces, `${waba}/subscribed_apps`, { method: 'POST' });
  return { ok: true, message: 'Le 54 est rebranché : l’agent répond de nouveau aux messages.' };
}
