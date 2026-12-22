/**
 * Le fichier des prospects (une seule « boîte » pour toute l'agence).
 * Un client = une fiche : s'il précise sa demande, la fiche est complétée.
 */
import { completer, type Catalogue } from './catalogue.ts';
import { creneauxLibres, disponibilitesParDefaut, type Disponibilites, type RendezVous } from './rendezvous.ts';
import type { Cible, StatutCible } from './prospection.ts';
import { calculerConcurrents, strategiePour } from './strategie.ts';
import type { Prospect, ResumeConversation } from './types.ts';
import type { Stockage } from './traitement.ts';

export interface StockageListable extends Stockage {
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
}

export interface FicheProspect extends Prospect {
  creeLe: number;
}

export async function ajouterProspect(s: StockageListable, p: Prospect): Promise<FicheProspect> {
  const cle = `prospect:${p.canal}:${p.idClient}`;
  const ancienne = await s.get<FicheProspect>(cle);
  const garder = (nouveau: string, ancien?: string) => nouveau || ancien || '';
  const fiche: FicheProspect = ancienne
    ? {
        ...ancienne,
        ...p,
        nom: garder(p.nom, ancienne.nom),
        entreprise: garder(p.entreprise, ancienne.entreprise),
        activite: garder(p.activite, ancienne.activite),
        ville: garder(p.ville, ancienne.ville),
        resume: garder(p.resume, ancienne.resume),
        aDejaUnLogo: p.aDejaUnLogo !== 'inconnu' ? p.aDejaUnLogo : ancienne.aDejaUnLogo,
        services: [...new Set([...ancienne.services, ...p.services])],
        creeLe: ancienne.creeLe,
      }
    : { ...p, creeLe: p.date };
  await s.put(cle, fiche);
  return fiche;
}

/** Conversations et fiches sans nouvelle activité depuis 3 ans : supprimées (politique de confidentialité). */
export const CONSERVATION_MS = 3 * 365 * 24 * 3600_000;

/** Les prospects, du plus récent au plus ancien (les fiches de plus de 3 ans sont supprimées au passage). */
export async function listerProspects(s: StockageListable, limite = 500, maintenant = Date.now()): Promise<FicheProspect[]> {
  const toutes = await s.list<FicheProspect>({ prefix: 'prospect:' });
  const gardees: FicheProspect[] = [];
  for (const [cle, f] of toutes) {
    if (maintenant - f.date > CONSERVATION_MS) await s.delete(cle);
    else gardees.push(f);
  }
  return gardees.sort((a, b) => b.date - a.date).slice(0, limite);
}

/** Efface tout ce que le registre garde sur un client (résumé de conversation et fiche prospect). */
export async function oublierClient(s: StockageListable, canal: string, idClient: string): Promise<void> {
  await s.delete(`conv:${canal}:${idClient}`);
  await s.delete(`prospect:${canal}:${idClient}`);
}

// ---------------------------------------------------------------------------
// Connexion à la boîte de réception : blocage après plusieurs mots de passe faux.
// ---------------------------------------------------------------------------

export const ECHECS_MAX = 5;
export const BLOCAGE_MS = 15 * 60_000;

interface Echecs {
  n: number;
  debut: number;
}

/** Vrai si cette adresse a fait trop d'essais ratés dans les 15 dernières minutes. */
export async function connexionBloquee(s: StockageListable, ip: string, maintenant = Date.now()): Promise<boolean> {
  const e = await s.get<Echecs>(`echecs:${ip}`);
  return !!e && maintenant - e.debut < BLOCAGE_MS && e.n >= ECHECS_MAX;
}

export async function noterEchecConnexion(s: StockageListable, ip: string, maintenant = Date.now()): Promise<void> {
  const e = await s.get<Echecs>(`echecs:${ip}`);
  const frais = !e || maintenant - e.debut >= BLOCAGE_MS;
  await s.put(`echecs:${ip}`, frais ? { n: 1, debut: maintenant } : { n: e.n + 1, debut: e.debut });
}

export async function effacerEchecsConnexion(s: StockageListable, ip: string): Promise<void> {
  await s.delete(`echecs:${ip}`);
}

// ---------------------------------------------------------------------------
// Alertes en attente : celles que WhatsApp a refusées parce que le responsable
// n'avait pas écrit au numéro de l'agence depuis plus de 24 h.
// ---------------------------------------------------------------------------

const ALERTES_GARDEES = 50;

export async function garderAlerte(s: StockageListable, texte: string, date: number): Promise<void> {
  await s.put(`alerte:${String(date).padStart(15, '0')}:${Math.random().toString(36).slice(2, 8)}`, texte);
  const cles = [...(await s.list<string>({ prefix: 'alerte:' })).keys()].sort();
  for (const cle of cles.slice(0, Math.max(0, cles.length - ALERTES_GARDEES))) await s.delete(cle);
}

/** Rend les alertes gardées, de la plus ancienne à la plus récente, et les efface. */
export async function viderAlertes(s: StockageListable): Promise<string[]> {
  const alertes = [...(await s.list<string>({ prefix: 'alerte:' })).entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [cle] of alertes) await s.delete(cle);
  return alertes.map(([, texte]) => texte);
}

// ---------------------------------------------------------------------------
// Boîte de réception : un résumé par conversation, pour la liste du responsable.
// ---------------------------------------------------------------------------

export async function indexerConversation(s: StockageListable, r: ResumeConversation): Promise<void> {
  await s.put(`conv:${r.canal}:${r.idClient}`, r);
}

/** Les conversations, de la plus récente à la plus ancienne (celles de plus de 3 ans sont retirées). */
export async function listerConversations(s: StockageListable, limite = 200, maintenant = Date.now()): Promise<ResumeConversation[]> {
  const toutes = await s.list<ResumeConversation>({ prefix: 'conv:' });
  const gardees: ResumeConversation[] = [];
  for (const [cle, r] of toutes) {
    if (maintenant - r.majLe > CONSERVATION_MS) await s.delete(cle);
    else gardees.push(r);
  }
  return gardees.sort((a, b) => b.majLe - a.majLe).slice(0, limite);
}

// ---------------------------------------------------------------------------
// Prospection : les entreprises trouvées sur OpenStreetMap et leur suivi.
// ---------------------------------------------------------------------------

/** Ajoute les nouvelles cibles ; celles déjà connues gardent leur statut et leur note. */
export async function ajouterCibles(s: StockageListable, cibles: Cible[], maintenant = Date.now()): Promise<{ nouvelles: number; total: number }> {
  let nouvelles = 0;
  // Une même entreprise peut venir de plusieurs sources : on la reconnaît à son téléphone.
  const telephones = new Map<string, string>();
  for (const [cle, c] of await s.list<Cible>({ prefix: 'cible:' })) if (c.telephone) telephones.set(c.telephone, cle);
  for (const c of cibles) {
    const cle = `cible:${c.id}`;
    const doublon = c.telephone ? telephones.get(c.telephone) : undefined;
    if (doublon && doublon !== cle) continue;
    if (c.telephone) telephones.set(c.telephone, cle);
    const ancienne = await s.get<Cible>(cle);
    if (ancienne) {
      // Coordonnées et téléphone peuvent avoir été complétés sur la carte depuis.
      await s.put(cle, { ...ancienne, nom: c.nom, categorie: c.categorie, lieu: c.lieu, telephone: c.telephone || ancienne.telephone, lat: c.lat, lon: c.lon });
    } else {
      await s.put(cle, c);
      nouvelles++;
    }
  }
  await s.put('prospection:derniere', { date: maintenant, trouvees: cibles.length, nouvelles });
  // Concurrents recalculés une fois ici, pour que les pages n'aient plus rien de lourd à faire.
  const toutes = [...(await s.list<Cible>({ prefix: 'cible:' })).entries()];
  const nombres = calculerConcurrents(toutes.map(([, c]) => c));
  for (let k = 0; k < toutes.length; k++) {
    const [cle, c] = toutes[k]!;
    if (c.concurrents !== nombres[k]) await s.put(cle, { ...c, concurrents: nombres[k] });
  }
  return { nouvelles, total: toutes.length };
}

export async function listerCibles(s: StockageListable): Promise<{ cibles: Cible[]; derniere?: { date: number; trouvees: number; nouvelles: number } }> {
  const cibles = [...(await s.list<Cible>({ prefix: 'cible:' })).values()];
  // À contacter d'abord, celles avec un numéro en tête.
  const ordre: Record<StatutCible, number> = { a_repondu: 0, a_contacter: 1, contacte: 2, client: 3, pas_interesse: 4 };
  // Puis le plus fort potentiel commercial d'abord (hôtel, clinique, école avant un maquis).
  const potentiel = new Map(cibles.map((c) => [c.id, strategiePour(c).potentiel]));
  cibles.sort(
    (a, b) =>
      ordre[a.statut] - ordre[b.statut] ||
      Number(!a.telephone) - Number(!b.telephone) ||
      potentiel.get(b.id)! - potentiel.get(a.id)! ||
      a.nom.localeCompare(b.nom, 'fr'),
  );
  const derniere = await s.get<{ date: number; trouvees: number; nouvelles: number }>('prospection:derniere');
  return derniere ? { cibles, derniere } : { cibles };
}

export async function modifierCible(
  s: StockageListable,
  id: string,
  changement: { statut?: StatutCible; note?: string; whatsapp?: boolean },
  maintenant = Date.now(),
): Promise<Cible | undefined> {
  const c = await s.get<Cible>(`cible:${id}`);
  if (!c) return undefined;
  const nouvelle: Cible = { ...c, ...changement, majLe: maintenant };
  await s.put(`cible:${id}`, nouvelle);
  return nouvelle;
}

export async function lireCible(s: StockageListable, id: string): Promise<Cible | undefined> {
  return s.get<Cible>(`cible:${id}`);
}

// ---------------------------------------------------------------------------
// Compteur mensuel des requêtes Google Maps (pour rester dans la limite gratuite)
// ---------------------------------------------------------------------------

const moisDe = (ms: number) => new Date(ms).toISOString().slice(0, 7);

export async function requetesGoogleRestantes(s: StockageListable, plafond: number, maintenant = Date.now()): Promise<number> {
  const faites = (await s.get<number>(`google:${moisDe(maintenant)}`)) ?? 0;
  return Math.max(0, plafond - faites);
}

export async function compterRequetesGoogle(s: StockageListable, n: number, maintenant = Date.now()): Promise<void> {
  const cle = `google:${moisDe(maintenant)}`;
  await s.put(cle, ((await s.get<number>(cle)) ?? 0) + n);
}

/**
 * La cible de prospection qui a ce numéro (format international, ex. 2290197978771), s'il y en a une.
 * Elle passe en « A répondu » si elle était à contacter ou contactée.
 */
export async function ciblePourTelephone(
  s: StockageListable,
  telephone: string,
  maintenant = Date.now(),
): Promise<{ cible: Cible; nouvelle: boolean } | null> {
  if (!telephone) return null;
  for (const [cle, c] of await s.list<Cible>({ prefix: 'cible:' })) {
    if (c.telephone !== telephone) continue;
    const nouvelle = c.statut === 'a_contacter' || c.statut === 'contacte';
    const cible: Cible = nouvelle ? { ...c, statut: 'a_repondu', majLe: maintenant } : c;
    if (nouvelle) await s.put(cle, cible);
    return { cible, nouvelle };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Offres et tarifs
// ---------------------------------------------------------------------------

export async function lireCatalogue(s: StockageListable): Promise<Catalogue> {
  return completer(await s.get<Catalogue>('catalogue'));
}

export async function ecrireCatalogue(s: StockageListable, c: Catalogue): Promise<void> {
  await s.put('catalogue', c);
}

// ---------------------------------------------------------------------------
// Agenda : disponibilités et rendez-vous (clés « agenda:dispo » et « rdv:<début>:<id> »)
// ---------------------------------------------------------------------------

const RDV_GARDES_MS = 90 * 86_400_000; // les rendez-vous passés sont effacés après 90 jours

export async function lireDisponibilites(s: StockageListable): Promise<Disponibilites> {
  return (await s.get<Disponibilites>('agenda:dispo')) ?? disponibilitesParDefaut();
}

export async function ecrireDisponibilites(s: StockageListable, d: Disponibilites): Promise<void> {
  await s.put('agenda:dispo', d);
}

/** Rendez-vous non annulés à partir de `depuis`, du plus proche au plus lointain. */
export async function listerRendezVous(s: StockageListable, depuis: number, maintenant = depuis): Promise<RendezVous[]> {
  const tous = [...(await s.list<RendezVous>({ prefix: 'rdv:' })).entries()];
  const garder: RendezVous[] = [];
  for (const [cle, r] of tous) {
    if (r.fin < maintenant - RDV_GARDES_MS) await s.delete(cle);
    else if (!r.annuleLe && r.fin > depuis) garder.push(r);
  }
  return garder.sort((a, b) => a.debut - b.debut);
}

/**
 * Réserve un créneau s'il est encore libre (le registre traite une demande à la fois :
 * deux clients ne peuvent pas obtenir le même créneau).
 */
export async function reserverRendezVous(
  s: StockageListable,
  r: Omit<RendezVous, 'id' | 'fin' | 'creeLe'>,
  maintenant: number,
): Promise<{ ok: true; rdv: RendezVous } | { ok: false; libres: number[] }> {
  const d = await lireDisponibilites(s);
  const pris = await listerRendezVous(s, maintenant);
  const libres = creneauxLibres(d, pris, maintenant, 500);
  if (!libres.includes(r.debut)) return { ok: false, libres: libres.slice(0, 8) };
  const rdv: RendezVous = { ...r, id: crypto.randomUUID(), fin: r.debut + d.dureeMin * 60_000, creeLe: maintenant };
  await s.put(`rdv:${String(rdv.debut).padStart(15, '0')}:${rdv.id}`, rdv);
  return { ok: true, rdv };
}

/** Annule les rendez-vous à venir d'un client (ou un seul, par son identifiant). Renvoie ceux annulés. */
export async function annulerRendezVous(
  s: StockageListable,
  qui: { canal: string; idClient: string } | { id: string },
  maintenant: number,
): Promise<RendezVous[]> {
  const annules: RendezVous[] = [];
  for (const [cle, r] of (await s.list<RendezVous>({ prefix: 'rdv:' })).entries()) {
    if (r.annuleLe || r.fin < maintenant) continue;
    const vise = 'id' in qui ? r.id === qui.id : r.canal === qui.canal && r.idClient === qui.idClient;
    if (!vise) continue;
    const a = { ...r, annuleLe: maintenant };
    await s.put(cle, a);
    annules.push(a);
  }
  return annules;
}
