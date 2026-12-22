/**
 * Les autres sources de prospects, en plus d'OpenStreetMap :
 * - Google Maps (API Places, « Text Search »), dans la limite gratuite mensuelle ;
 * - les contacts entrants à relancer (personnes qui ont écrit au numéro de l'agence).
 */
import { devinerSecteur, telephoneBenin, ZONE_COTONOU, type Cible, type Secteur } from './prospection.ts';
import type { FicheProspect } from './registre.ts';
import type { ResumeConversation } from './types.ts';

// ---------------------------------------------------------------------------
// Google Maps (Places API, nouvelle version)
// ---------------------------------------------------------------------------

/**
 * Plafond de requêtes Google par mois. Le niveau « Enterprise » de Text Search (qui donne
 * le téléphone et le site) est gratuit jusqu'à 1 000 requêtes par mois : on s'arrête bien avant.
 */
export const GOOGLE_REQUETES_PAR_MOIS = 800;
/** Pages de 20 résultats lues au plus par recherche. */
const PAGES_PAR_RECHERCHE = 3;

const RECHERCHES_GOOGLE: Array<[string, Secteur]> = [
  ['restaurant', 'restauration'],
  ['maquis', 'restauration'],
  ['bar lounge', 'restauration'],
  ['fast food', 'restauration'],
  ['hôtel', 'hebergement'],
  ['résidence meublée', 'hebergement'],
  ['pharmacie', 'sante'],
  ['clinique', 'sante'],
  ['cabinet médical', 'sante'],
  ['école privée', 'commerce'],
  ['salon de coiffure', 'commerce'],
  ['institut de beauté', 'commerce'],
  ['boutique de vêtements', 'commerce'],
  ['supermarché', 'commerce'],
];

type LieuGoogle = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  location?: { latitude?: number; longitude?: number };
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
};

const CHAMPS_GOOGLE = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.googleMapsUri',
  'places.location',
  'places.primaryTypeDisplayName',
  'places.businessStatus',
  'places.rating',
  'places.userRatingCount',
  'nextPageToken',
].join(',');

/** Transforme les lieux Google en cibles : ouverts, nommés, et SANS site web. */
export function lireGoogle(lieux: LieuGoogle[], secteur: Secteur, maintenant: number): Cible[] {
  const cibles: Cible[] = [];
  for (const l of lieux) {
    const nom = l.displayName?.text?.trim() ?? '';
    if (!l.id || !nom || l.websiteUri) continue;
    if (l.businessStatus && l.businessStatus !== 'OPERATIONAL') continue;
    const adresse = (l.formattedAddress ?? '').replace(/,?\s*B[ée]nin\s*$/i, '').trim();
    cibles.push({
      id: `g${l.id}`,
      nom,
      secteur: secteur === 'autre' ? devinerSecteur(`${nom} ${l.primaryTypeDisplayName?.text ?? ''}`) : secteur,
      categorie: l.primaryTypeDisplayName?.text ?? '',
      lieu: adresse || 'Cotonou',
      telephone: telephoneBenin(l.internationalPhoneNumber ?? l.nationalPhoneNumber),
      siteWeb: '',
      lat: l.location?.latitude ?? 0,
      lon: l.location?.longitude ?? 0,
      statut: 'a_contacter',
      note: '',
      ajouteLe: maintenant,
      majLe: maintenant,
      source: 'google',
      ...(l.googleMapsUri ? { lien: l.googleMapsUri } : {}),
      ...(l.rating && l.userRatingCount ? { avis: { note: l.rating, nombre: l.userRatingCount } } : {}),
    });
  }
  return cibles;
}

/**
 * Cherche sur Google Maps, sans jamais dépasser `requetesMax` requêtes.
 * Renvoie les cibles et le nombre de requêtes réellement faites (à décompter du mois).
 */
export async function chercherGoogle(
  cle: string,
  requetesMax: number,
  maintenant: number,
): Promise<{ cibles: Cible[]; requetes: number; erreur?: string }> {
  const [sud, ouest, nord, est] = ZONE_COTONOU;
  const cibles: Cible[] = [];
  let requetes = 0;
  for (const [requete, secteur] of RECHERCHES_GOOGLE) {
    let jeton: string | undefined;
    for (let page = 0; page < PAGES_PAR_RECHERCHE; page++) {
      if (requetes >= requetesMax) return { cibles, requetes };
      requetes++;
      let rep: Response;
      try {
        rep = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': cle, 'X-Goog-FieldMask': CHAMPS_GOOGLE },
        body: JSON.stringify({
          textQuery: `${requete} Cotonou`,
          languageCode: 'fr',
          regionCode: 'BJ',
          pageSize: 20,
          locationRestriction: { rectangle: { low: { latitude: sud, longitude: ouest }, high: { latitude: nord, longitude: est } } },
          ...(jeton ? { pageToken: jeton } : {}),
        }),
        });
      } catch (e) {
        return { cibles, requetes, erreur: `Google Maps injoignable : ${(e as Error).message}` };
      }
      if (!rep.ok) {
        const detail = ((await rep.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? '';
        // Requêtes déjà faites : on garde ce qui a été trouvé et le décompte reste juste.
        return { cibles, requetes, erreur: `Google Maps a refusé la recherche (${rep.status}) ${detail}`.trim() };
      }
      const donnees = (await rep.json()) as { places?: LieuGoogle[]; nextPageToken?: string };
      cibles.push(...lireGoogle(donnees.places ?? [], secteur, maintenant));
      jeton = donnees.nextPageToken;
      if (!jeton) break;
    }
  }
  return { cibles, requetes };
}

// ---------------------------------------------------------------------------
// Contacts entrants à relancer
// ---------------------------------------------------------------------------

const JOUR = 86_400_000;
/** Relance proposée entre 3 et 45 jours après le dernier échange. */
export const RELANCE_APRES_JOURS = 3;
export const RELANCE_JUSQUA_JOURS = 45;

const SERVICES_LISIBLES: Record<string, string> = {
  logo: 'votre logo',
  site_web: 'votre site web',
  fiche_google: 'votre fiche Google',
  reseaux_sociaux: 'vos réseaux sociaux',
  video_motion_design: 'votre vidéo',
  agent_ia: 'votre assistant IA WhatsApp',
};

/**
 * Les personnes qui ont écrit au numéro de l'agence (WhatsApp) et dont l'échange s'est arrêté
 * depuis quelques jours. Le responsable les relance depuis son WhatsApp personnel : au-delà
 * de 24 h, le numéro de l'agence ne peut plus leur écrire librement.
 */
export function ciblesRelance(
  conversations: ResumeConversation[],
  prospects: FicheProspect[],
  nomResponsable: string,
  numeroResponsable: string,
  maintenant: number,
): Cible[] {
  const fiches = new Map(prospects.map((p) => [`${p.canal}:${p.idClient}`, p]));
  const cibles: Cible[] = [];
  for (const c of conversations) {
    if (c.canal !== 'whatsapp' || c.idClient === numeroResponsable) continue;
    const silence = maintenant - c.majLe;
    if (silence < RELANCE_APRES_JOURS * JOUR || silence > RELANCE_JUSQUA_JOURS * JOUR) continue;
    const telephone = telephoneBenin(c.idClient) || c.idClient;
    const fiche = fiches.get(`whatsapp:${c.idClient}`);
    const nom = fiche?.nom || c.nomProfil || `+${c.idClient}`;
    const sujet = fiche?.services.map((s) => SERVICES_LISIBLES[s]).filter(Boolean).join(' et ') || 'votre projet';
    const prenom = (fiche?.nom || c.nomProfil || '').split(/\s+/)[0] ?? '';
    cibles.push({
      id: `r${c.idClient}`,
      nom,
      secteur: devinerSecteur(`${fiche?.activite ?? ''} ${fiche?.entreprise ?? ''}`),
      categorie: fiche?.entreprise || fiche?.activite || 'A écrit au numéro de l’agence',
      lieu: fiche?.ville || 'Cotonou',
      telephone,
      siteWeb: '',
      lat: 0,
      lon: 0,
      statut: 'a_contacter',
      note: fiche?.resume ?? '',
      ajouteLe: maintenant,
      majLe: maintenant,
      source: 'relance',
      message: [
        `Bonjour${prenom ? ` ${prenom}` : ''}, ici l’équipe commerciale de BIDOSS PARAISO.`,
        '',
        `Vous nous aviez écrit au sujet de ${sujet}. Nous revenons vers vous pour savoir où vous en êtes : avez-vous encore besoin d’aide ?`,
        '',
        'Nous pouvons vous envoyer quelques exemples de nos réalisations et une proposition adaptée à votre budget.',
        '',
        'L’équipe commerciale · BIDOSS PARAISO',
      ].join('\n'),
    });
  }
  return cibles;
}
