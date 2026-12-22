/**
 * Agent de prospection : trouve des entreprises de Cotonou sans site web sur OpenStreetMap
 * (carte libre et gratuite), prépare une fiche et un message d'approche pour chacune.
 *
 * Il n'envoie RIEN tout seul : le responsable contacte chaque cible depuis son propre
 * WhatsApp, un par un, avec le message prérempli (le numéro de l'agence ne démarche jamais).
 */

export type Secteur = 'restauration' | 'hebergement' | 'sante' | 'commerce';
export type StatutCible = 'a_contacter' | 'contacte' | 'a_repondu' | 'client' | 'pas_interesse';

export interface Cible {
  /** Identifiant OpenStreetMap, ex. « n123 » (nœud) ou « w456 » (bâtiment). */
  id: string;
  nom: string;
  secteur: Secteur;
  /** Libellé lisible : « Restaurant », « Pharmacie »… */
  categorie: string;
  lieu: string;
  /** Numéro au format international sans « + » (ex. 2290197978771), ou vide. */
  telephone: string;
  siteWeb: string;
  lat: number;
  lon: number;
  statut: StatutCible;
  note: string;
  ajouteLe: number;
  majLe: number;
}

export const SECTEURS: Record<Secteur, string> = {
  restauration: 'Restaurants, maquis, bars',
  hebergement: 'Hôtels et résidences',
  sante: 'Santé',
  commerce: 'Écoles, boutiques, salons',
};

export const STATUTS: Record<StatutCible, string> = {
  a_contacter: 'À contacter',
  contacte: 'Contacté',
  a_repondu: 'A répondu',
  client: 'Client',
  pas_interesse: 'Pas intéressé',
};

/** Cotonou (sud, ouest, nord, est). */
export const ZONE_COTONOU: [number, number, number, number] = [6.33, 2.33, 6.42, 2.5];

const CATEGORIES: Array<{ cle: string; valeur: string; secteur: Secteur; libelle: string }> = [
  { cle: 'amenity', valeur: 'restaurant', secteur: 'restauration', libelle: 'Restaurant' },
  { cle: 'amenity', valeur: 'fast_food', secteur: 'restauration', libelle: 'Restauration rapide' },
  { cle: 'amenity', valeur: 'bar', secteur: 'restauration', libelle: 'Bar' },
  { cle: 'amenity', valeur: 'pub', secteur: 'restauration', libelle: 'Bar' },
  { cle: 'amenity', valeur: 'cafe', secteur: 'restauration', libelle: 'Café' },
  { cle: 'tourism', valeur: 'hotel', secteur: 'hebergement', libelle: 'Hôtel' },
  { cle: 'tourism', valeur: 'guest_house', secteur: 'hebergement', libelle: 'Maison d’hôtes' },
  { cle: 'tourism', valeur: 'apartment', secteur: 'hebergement', libelle: 'Résidence' },
  { cle: 'tourism', valeur: 'motel', secteur: 'hebergement', libelle: 'Motel' },
  { cle: 'amenity', valeur: 'pharmacy', secteur: 'sante', libelle: 'Pharmacie' },
  { cle: 'amenity', valeur: 'clinic', secteur: 'sante', libelle: 'Clinique' },
  { cle: 'amenity', valeur: 'doctors', secteur: 'sante', libelle: 'Cabinet médical' },
  { cle: 'amenity', valeur: 'dentist', secteur: 'sante', libelle: 'Dentiste' },
  { cle: 'amenity', valeur: 'hospital', secteur: 'sante', libelle: 'Hôpital' },
  { cle: 'amenity', valeur: 'school', secteur: 'commerce', libelle: 'École' },
  { cle: 'amenity', valeur: 'kindergarten', secteur: 'commerce', libelle: 'École maternelle' },
  { cle: 'amenity', valeur: 'college', secteur: 'commerce', libelle: 'Établissement d’enseignement' },
  { cle: 'shop', valeur: 'hairdresser', secteur: 'commerce', libelle: 'Salon de coiffure' },
  { cle: 'shop', valeur: 'beauty', secteur: 'commerce', libelle: 'Institut de beauté' },
  { cle: 'shop', valeur: 'clothes', secteur: 'commerce', libelle: 'Boutique de vêtements' },
  { cle: 'shop', valeur: 'supermarket', secteur: 'commerce', libelle: 'Supermarché' },
  { cle: 'shop', valeur: 'mobile_phone', secteur: 'commerce', libelle: 'Boutique de téléphones' },
  { cle: 'shop', valeur: 'electronics', secteur: 'commerce', libelle: 'Boutique d’électronique' },
  { cle: 'shop', valeur: 'furniture', secteur: 'commerce', libelle: 'Magasin de meubles' },
  { cle: 'shop', valeur: 'shoes', secteur: 'commerce', libelle: 'Boutique de chaussures' },
  { cle: 'shop', valeur: 'cosmetics', secteur: 'commerce', libelle: 'Boutique de cosmétiques' },
];

/** La requête Overpass : toutes les entreprises nommées de ces catégories dans la zone. */
export function requeteOverpass(zone = ZONE_COTONOU): string {
  const b = zone.join(',');
  const parCle = new Map<string, string[]>();
  for (const c of CATEGORIES) parCle.set(c.cle, [...(parCle.get(c.cle) ?? []), c.valeur]);
  const filtres = [...parCle]
    .map(([cle, valeurs]) => `nwr["${cle}"~"^(${valeurs.join('|')})$"]["name"](${b});`)
    .join('\n');
  return `[out:json][timeout:90];\n(\n${filtres}\n);\nout center tags;`;
}

/**
 * Numéro béninois au format international sans « + », prêt pour wa.me.
 * Les anciens numéros à 8 chiffres reçoivent le préfixe 01 (numérotation de 2024).
 * Renvoie '' si le numéro n'est pas béninois ou pas lisible.
 */
export function telephoneBenin(brut: string | undefined): string {
  if (!brut) return '';
  const premier = brut.split(/[;,/]/)[0]!;
  let n = premier.replace(/\D/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  if (n.startsWith('229')) n = n.slice(3);
  if (/^\d{8}$/.test(n)) n = `01${n}`;
  return /^01\d{8}$/.test(n) ? `229${n}` : '';
}

/** Affichage : +229 01 97 97 87 71. */
export function telephoneLisible(n: string): string {
  const m = n.match(/^229(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  return m ? `+229 ${m.slice(1).join(' ')}` : n ? `+${n}` : '';
}

type ElementOsm = {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

/** Transforme la réponse Overpass en cibles : seulement les entreprises SANS site web. */
export function lireOverpass(reponse: { elements?: ElementOsm[] }, maintenant: number): Cible[] {
  const vues = new Set<string>();
  const cibles: Cible[] = [];
  for (const e of reponse.elements ?? []) {
    const t = e.tags ?? {};
    const nom = (t.name ?? '').trim();
    if (!nom) continue;
    const cat = CATEGORIES.find((c) => t[c.cle] === c.valeur);
    if (!cat) continue;
    const siteWeb = t.website ?? t['contact:website'] ?? t.url ?? '';
    if (siteWeb) continue; // elle a déjà un site : pas la cible prioritaire
    const id = `${e.type[0]}${e.id}`;
    if (vues.has(id)) continue;
    vues.add(id);
    const lieu = [t['addr:suburb'] ?? t['addr:neighbourhood'] ?? t['addr:quarter'], t['addr:street']].filter(Boolean).join(', ') || 'Cotonou';
    cibles.push({
      id,
      nom,
      secteur: cat.secteur,
      categorie: cat.libelle,
      lieu,
      telephone: telephoneBenin(t.phone ?? t['contact:phone'] ?? t.mobile ?? t['contact:mobile'] ?? t['contact:whatsapp']),
      siteWeb: '',
      lat: e.lat ?? e.center?.lat ?? 0,
      lon: e.lon ?? e.center?.lon ?? 0,
      statut: 'a_contacter',
      note: '',
      ajouteLe: maintenant,
      majLe: maintenant,
    });
  }
  return cibles;
}

/** Interroge OpenStreetMap (serveur Overpass public, gratuit). */
export async function chercherCibles(maintenant: number, zone = ZONE_COTONOU): Promise<Cible[]> {
  const serveurs = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  let derniere: unknown;
  for (const url of serveurs) {
    try {
      const rep = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'BIDOSS-PARAISO-prospection/1.0' },
        body: `data=${encodeURIComponent(requeteOverpass(zone))}`,
      });
      if (!rep.ok) throw new Error(`OpenStreetMap a répondu ${rep.status}`);
      return lireOverpass((await rep.json()) as { elements?: ElementOsm[] }, maintenant);
    } catch (e) {
      derniere = e;
    }
  }
  throw derniere instanceof Error ? derniere : new Error('OpenStreetMap injoignable');
}

const ACCROCHES: Record<Secteur, string> = {
  restauration:
    'Aujourd’hui, beaucoup de clients cherchent où manger sur Google et WhatsApp avant de se déplacer. Un site simple avec votre menu, vos photos et un bouton WhatsApp peut vous amener de nouvelles tables chaque semaine.',
  hebergement:
    'Les voyageurs réservent de plus en plus en ligne. Un site avec vos chambres, vos prix et une réservation directe par WhatsApp vous évite les commissions des plateformes.',
  sante:
    'Quand un patient cherche une pharmacie ou une clinique ouverte près de chez lui, il regarde d’abord Google. Une fiche Google à jour et un petit site vous rendent faciles à trouver, avec vos horaires et votre numéro.',
  commerce:
    'Vos clients regardent souvent sur Internet avant de venir. Un site ou une page soignée avec vos produits, vos prix et un bouton WhatsApp peut vous apporter de nouveaux clients.',
};

/** Message d'approche prérempli, à relire et envoyer depuis le WhatsApp du responsable. */
export function messageApproche(c: Pick<Cible, 'nom' | 'secteur'>, nomResponsable: string): string {
  return [
    `Bonjour ${c.nom} 👋`,
    '',
    `Je suis ${nomResponsable}, de BIDOSS PARAISO, une agence de Cotonou qui aide les entreprises à être visibles sur Internet : site web, fiche Google, réseaux sociaux et logo.`,
    '',
    `J’ai vu que ${c.nom} n’avait pas encore de site web. ${ACCROCHES[c.secteur]}`,
    '',
    'Seriez-vous d’accord pour en parler quelques minutes cette semaine ? Je peux vous montrer des exemples.',
    '',
    `${nomResponsable} · BIDOSS PARAISO`,
  ].join('\n');
}

/** Lien qui ouvre WhatsApp avec le message déjà écrit (envoi par le responsable lui-même). */
export function lienWhatsApp(telephone: string, message: string): string {
  return `https://wa.me/${telephone}?text=${encodeURIComponent(message)}`;
}
