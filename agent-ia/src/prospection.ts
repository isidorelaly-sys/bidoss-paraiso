/**
 * Agent de prospection : trouve des entreprises de Cotonou sans site web sur OpenStreetMap
 * (carte libre et gratuite), prépare une fiche et un message d'approche pour chacune.
 *
 * Il n'envoie RIEN tout seul : le responsable contacte chaque cible depuis son propre
 * WhatsApp, un par un, avec le message prérempli (le numéro de l'agence ne démarche jamais).
 */

export type Secteur = 'restauration' | 'hebergement' | 'sante' | 'commerce' | 'autre';
/** D'où vient la cible. */
export type Source = 'carte' | 'google' | 'partage' | 'manuel' | 'relance';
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
  /** Absent sur les premières cibles : OpenStreetMap. */
  source?: Source;
  /** Lien Google Maps ou partagé, s'il y en a un. */
  lien?: string;
  /** Message prérempli propre à cette cible (relances) ; sinon message d'approche du secteur. */
  message?: string;
  /** false quand WhatsApp a indiqué que ce numéro n'a pas de compte. */
  whatsapp?: boolean;
}

export const SOURCES: Record<Source, string> = {
  carte: 'Carte',
  google: 'Google',
  partage: 'Partagé',
  manuel: 'Ajouté',
  relance: 'Relance',
};

export const SECTEURS: Record<Secteur, string> = {
  restauration: 'Restaurants, maquis, bars',
  hebergement: 'Hôtels et résidences',
  sante: 'Santé',
  commerce: 'Écoles, boutiques, salons',
  autre: 'Autre',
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

/**
 * Ligne fixe ou mobile. Au Bénin, les fixes commencent par 2 après le préfixe 01
 * (01 21…, 01 22…) : ils n'ont presque jamais WhatsApp.
 */
export function typeLigne(telephone: string): 'fixe' | 'mobile' | '' {
  const m = telephone.match(/^22901(\d)/);
  if (!m) return '';
  return m[1] === '2' ? 'fixe' : 'mobile';
}

/** Vrai si l'on peut tenter WhatsApp : numéro mobile, pas déjà signalé sans compte. */
export function whatsappPossible(c: Pick<Cible, 'telephone' | 'whatsapp'>): boolean {
  return !!c.telephone && typeLigne(c.telephone) === 'mobile' && c.whatsapp !== false;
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
      source: 'carte',
    });
  }
  return cibles;
}

/** Serveurs Overpass publics et gratuits, essayés dans l'ordre (le premier est souvent saturé). */
export const SERVEURS_OVERPASS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/** Interroge OpenStreetMap ; en cas d'échec, l'erreur dit ce que chaque serveur a répondu. */
export async function chercherCibles(maintenant: number, zone = ZONE_COTONOU): Promise<Cible[]> {
  const echecs: string[] = [];
  const corps = `data=${encodeURIComponent(requeteOverpass(zone))}`;
  for (const url of SERVEURS_OVERPASS) {
    const hote = new URL(url).hostname;
    try {
      const rep = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          'user-agent': 'BIDOSS-PARAISO-prospection/1.0 (+https://bidoss-paraiso.pages.dev)',
        },
        body: corps,
        signal: AbortSignal.timeout(100_000),
      });
      const texte = await rep.text();
      if (!rep.ok) {
        echecs.push(`${hote} ${rep.status} ${texte.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}`);
        continue;
      }
      try {
        return lireOverpass(JSON.parse(texte) as { elements?: ElementOsm[] }, maintenant);
      } catch {
        echecs.push(`${hote} réponse illisible (${texte.slice(0, 80)})`);
      }
    } catch (e) {
      echecs.push(`${hote} ${(e as Error).name}: ${(e as Error).message}`);
    }
  }
  throw new Error(`OpenStreetMap injoignable : ${echecs.join(' | ')}`);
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
  autre:
    'Aujourd’hui, vos futurs clients vous cherchent d’abord sur Internet. Un site simple, une fiche Google et un bouton WhatsApp peuvent vous en amener de nouveaux chaque semaine.',
};

/** Message d'approche prérempli, à relire et envoyer depuis le WhatsApp du responsable. */
export function messageApproche(c: Pick<Cible, 'nom' | 'secteur'> & { message?: string }, nomResponsable: string): string {
  if (c.message) return c.message;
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

// ---------------------------------------------------------------------------
// Ajout à la main, import d'une liste, partage depuis Google Maps
// ---------------------------------------------------------------------------

const MOTS_SECTEUR: Array<[RegExp, Secteur]> = [
  [/restau|maquis|bar\b|buvette|caf[ée]|fast.?food|grill|pizz|cuisine|traiteur/i, 'restauration'],
  [/h[ôo]tel|r[ée]sidence|auberge|lodge|guest|appart|motel/i, 'hebergement'],
  [/pharma|clinique|cabinet|m[ée]dic|sant[ée]|dentist|h[ôo]pital|laboratoire|optique/i, 'sante'],
  [/[ée]cole|coll[èe]ge|lyc[ée]e|cr[èe]che|institut|salon|coiff|beaut[ée]|boutique|magasin|shop|supermarch|commerce|quincaill|couture|mode/i, 'commerce'],
];

/** Devine le secteur à partir d'un nom ou d'une catégorie ; « autre » si rien ne correspond. */
export function devinerSecteur(texte: string): Secteur {
  for (const [motif, secteur] of MOTS_SECTEUR) if (motif.test(texte)) return secteur;
  return 'autre';
}

/** Identifiant court et unique pour une cible ajoutée à la main. */
export function idManuel(maintenant: number): string {
  return `m${maintenant.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Une cible créée à la main (formulaire, liste importée, partage). */
export function cibleManuelle(
  champs: { nom: string; telephone?: string; secteur?: Secteur; lieu?: string; lien?: string; note?: string },
  source: Source,
  maintenant: number,
): Cible | null {
  const nom = champs.nom.trim().slice(0, 120);
  if (!nom) return null;
  return {
    id: idManuel(maintenant),
    nom,
    secteur: champs.secteur ?? devinerSecteur(nom),
    categorie: SECTEURS[champs.secteur ?? devinerSecteur(nom)],
    lieu: (champs.lieu ?? '').trim().slice(0, 120) || 'Cotonou',
    telephone: telephoneBenin(champs.telephone),
    siteWeb: '',
    lat: 0,
    lon: 0,
    statut: 'a_contacter',
    note: (champs.note ?? '').trim().slice(0, 500),
    ajouteLe: maintenant,
    majLe: maintenant,
    source,
    ...(champs.lien && /^https:\/\//.test(champs.lien) ? { lien: champs.lien.slice(0, 500) } : {}),
  };
}

/**
 * Liste collée, une entreprise par ligne : « Nom ; téléphone ; quartier ».
 * Le secteur est deviné d'après le nom. Les lignes sans nom sont ignorées.
 */
export function lireImport(texte: string, maintenant: number): Cible[] {
  const cibles: Cible[] = [];
  for (const ligne of texte.split(/\r?\n/).slice(0, 500)) {
    const [nom = '', telephone = '', lieu = ''] = ligne.split(/[;\t]/).map((x) => x.trim());
    const c = cibleManuelle({ nom, telephone, lieu }, 'manuel', maintenant + cibles.length);
    if (c) cibles.push(c);
  }
  return cibles;
}

/**
 * Ce que Google Maps envoie quand on « partage » un lieu vers l'application :
 * en général le nom sur la première ligne, l'adresse ensuite, puis un lien maps.app.goo.gl.
 */
export function lirePartage(titre = '', texte = '', lien = ''): { nom: string; lieu: string; lien: string; telephone: string } {
  const tout = [titre, texte, lien].join('\n');
  const url = tout.match(/https:\/\/\S+/)?.[0] ?? '';
  const lignes = [titre, ...texte.split(/\r?\n/)]
    .map((l) => l.replace(/https:\/\/\S+/g, '').trim())
    .filter(Boolean);
  const telephone = tout.match(/(?:\+?229[\s.]?)?(?:01[\s.]?)?\d{2}[\s.]?\d{2}[\s.]?\d{2}[\s.]?\d{2}/)?.[0] ?? '';
  return { nom: lignes[0] ?? '', lieu: lignes[1] ?? '', lien: url, telephone };
}
