/**
 * Prise de rendez-vous : disponibilités saisies dans la boîte, créneaux libres proposés
 * par l'agent, réservation sans doublon. Toutes les heures sont celles du Bénin (UTC+1,
 * sans heure d'été).
 */

import type { Canal } from './types.ts';

const BENIN_MS = 3600_000;
const MINUTE = 60_000;

export const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'] as const;

export interface Plage {
  debut: string; // « 09:00 »
  fin: string; // « 17:00 »
}

export interface Disponibilites {
  actif: boolean;
  /** Index 0 = dimanche ; null = fermé ce jour-là. */
  jours: Array<Plage | null>;
  dureeMin: number;
  /** Délai minimal entre la demande et le rendez-vous. */
  delaiMinHeures: number;
  /** Jusqu'où l'agent peut proposer des créneaux. */
  horizonJours: number;
  /** Comment se passe le rendez-vous, dit au client tel quel. */
  forme: string;
  majLe: number;
}

export interface RendezVous {
  id: string;
  debut: number;
  fin: number;
  canal: Canal;
  idClient: string;
  nom: string;
  entreprise: string;
  telephone: string;
  objet: string;
  creeLe: number;
  annuleLe?: number;
}

export function disponibilitesParDefaut(): Disponibilites {
  const semaine: Plage = { debut: '09:00', fin: '17:00' };
  return {
    actif: true,
    jours: [null, semaine, semaine, semaine, semaine, semaine, { debut: '09:00', fin: '12:00' }],
    dureeMin: 30,
    delaiMinHeures: 3,
    horizonJours: 7,
    forme: 'appel téléphonique ou WhatsApp avec un conseiller de l’équipe',
    majLe: 0,
  };
}

function minutes(h: string): number | null {
  const m = /^(\d{1,2})[:hH](\d{2})?$/.exec(h.trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2] ?? 0);
  return v >= 0 && v <= 24 * 60 ? v : null;
}

/** Début de la journée (minuit au Bénin) contenant `t`. */
function minuitBenin(t: number): number {
  const local = t + BENIN_MS;
  return local - (local % 86_400_000) - BENIN_MS;
}

/** Créneaux libres, du plus proche au plus lointain. */
export function creneauxLibres(d: Disponibilites, rdv: RendezVous[], maintenant: number, max = 8): number[] {
  if (!d.actif) return [];
  const duree = Math.max(15, d.dureeMin) * MINUTE;
  const pris = rdv.filter((r) => !r.annuleLe);
  const libres: number[] = [];
  const premier = maintenant + d.delaiMinHeures * 3600_000;
  for (let j = 0; j <= d.horizonJours && libres.length < max; j++) {
    const minuit = minuitBenin(maintenant) + j * 86_400_000;
    const plage = d.jours[new Date(minuit + BENIN_MS).getUTCDay()];
    const debut = plage ? minutes(plage.debut) : null;
    const fin = plage ? minutes(plage.fin) : null;
    if (debut === null || fin === null) continue;
    for (let m = debut; m + duree / MINUTE <= fin && libres.length < max; m += duree / MINUTE) {
      const t = minuit + m * MINUTE;
      if (t < premier) continue;
      if (pris.some((r) => t < r.fin && t + duree > r.debut)) continue;
      libres.push(t);
    }
  }
  return libres;
}

/** « mardi 23 décembre à 10:00 » (heure du Bénin). */
export function dateLisible(t: number): string {
  const d = new Date(t + BENIN_MS);
  const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${JOURS[d.getUTCDay()]} ${d.getUTCDate()} ${mois[d.getUTCMonth()]} à ${hh}:${mm}`;
}

/** Identifiant d'un créneau donné à l'agent : « 2026-12-23 10:00 » (heure du Bénin). */
export function codeCreneau(t: number): string {
  return new Date(t + BENIN_MS).toISOString().slice(0, 16).replace('T', ' ');
}

export function lireCodeCreneau(code: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(code.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) - BENIN_MS;
}

/** Bloc <rendez_vous> donné à l'agent à chaque tour : les créneaux libres, jour par jour. */
export function decrireAgenda(d: Disponibilites, libres: number[], aVenir: RendezVous[]): string {
  const parJour = new Map<string, string[]>();
  for (const t of libres) {
    const [jour, heure] = codeCreneau(t).split(' ') as [string, string];
    parJour.set(jour, [...(parJour.get(jour) ?? []), heure]);
  }
  const lignes = [
    '<rendez_vous>',
    `Rendez-vous possibles : ${d.forme}, ${d.dureeMin} minutes. Créneaux libres ci-dessous (heure du Bénin), jour par jour. Propose deux ou trois créneaux à la fois (par exemple un le matin, un l'après-midi, sur les jours qui arrangent la personne), jamais une heure absente de la liste. Pour réserver, donne à reserver_rendez_vous le code « date heure », par exemple « 2026-12-23 10:00 ».`,
    ...(parJour.size
      ? [...parJour].map(([jour, heures]) => `- ${dateLisible(lireCodeCreneau(`${jour} 12:00`)!).replace(/ à .*/, '')} [${jour}] : ${heures.join(', ')}`)
      : ['- Aucun créneau libre en ce moment : propose de transmettre la demande à l’équipe (prevenir_responsable, raison rendez_vous).']),
  ];
  if (aVenir.length) {
    lignes.push('Rendez-vous déjà réservés par cette personne :', ...aVenir.map((r) => `- ${dateLisible(r.debut)} (${r.objet || 'sans objet précisé'})`));
    lignes.push('Pour le déplacer : annuler_rendez_vous, puis reserver_rendez_vous sur un nouveau créneau.');
  }
  lignes.push('</rendez_vous>');
  return lignes.join('\n');
}

function texte(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** Lit le formulaire « Disponibilités » de la boîte. */
export function lireFormulaireDispo(f: { get(nom: string): unknown }, maintenant: number): Disponibilites {
  const base = disponibilitesParDefaut();
  const nombre = (nom: string, min: number, max: number, defaut: number) => {
    const n = Number(texte(f.get(nom), 6));
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : defaut;
  };
  return {
    actif: f.get('actif') === 'oui',
    jours: JOURS.map((_, i) => {
      if (f.get(`j${i}:ouvert`) !== 'oui') return null;
      const debut = texte(f.get(`j${i}:debut`), 5);
      const fin = texte(f.get(`j${i}:fin`), 5);
      const a = minutes(debut);
      const b = minutes(fin);
      return a !== null && b !== null && b > a ? { debut, fin } : null;
    }),
    dureeMin: nombre('duree', 15, 180, base.dureeMin),
    delaiMinHeures: nombre('delai', 0, 72, base.delaiMinHeures),
    horizonJours: nombre('horizon', 1, 30, base.horizonJours),
    forme: texte(f.get('forme'), 160) || base.forme,
    majLe: maintenant,
  };
}

/** Rendez-vous au format calendrier (.ics), pour l'ajouter d'un geste à l'agenda du téléphone. */
export function fichierIcs(r: RendezVous, forme: string): string {
  const z = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const echap = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BIDOSS PARAISO//Agent IA//FR',
    'BEGIN:VEVENT',
    `UID:${r.id}@bidoss-paraiso`,
    `DTSTAMP:${z(r.creeLe)}`,
    `DTSTART:${z(r.debut)}`,
    `DTEND:${z(r.fin)}`,
    `SUMMARY:${echap(`RDV ${r.nom || r.entreprise || 'client'}${r.entreprise && r.nom ? ` (${r.entreprise})` : ''}`)}`,
    `DESCRIPTION:${echap(`${r.objet}\n${forme}\nTéléphone : ${r.telephone || r.idClient}`)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Rendez-vous client',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
