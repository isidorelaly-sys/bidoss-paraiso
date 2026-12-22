/**
 * L'intelligence commerciale de l'agent de prospection : pour chaque entreprise,
 * l'offre BIDOSS qui lui apporte vraiment des clients au Bénin, selon son métier
 * et ce qu'elle a déjà (fiche Google, page Facebook ou Instagram).
 *
 * Un salon de coiffure n'a pas besoin d'un site web : il a besoin de montrer ses
 * coiffures sur Instagram et d'être trouvé sur Google. Un hôtel, une clinique ou
 * une école, eux, gagnent à avoir un site.
 */

/** Les services de l'agence (mêmes codes que les fiches prospects). */
export type Service = 'logo' | 'site_web' | 'fiche_google' | 'reseaux_sociaux' | 'video_motion_design' | 'agent_ia';

export const SERVICES_OFFRE: Record<Service, string> = {
  reseaux_sociaux: 'Page Facebook et Instagram',
  fiche_google: 'Fiche Google',
  site_web: 'Site web',
  logo: 'Logo',
  video_motion_design: 'Vidéo',
  agent_ia: 'Agent IA WhatsApp',
};

/** Pour la phrase du message : « une fiche Google », « une page Facebook et Instagram »… */
const SERVICES_PHRASE: Record<Service, string> = {
  reseaux_sociaux: 'une page Facebook et Instagram soignée',
  fiche_google: 'une fiche Google complète (photos, horaires, itinéraire)',
  site_web: 'un site web simple et rapide',
  logo: 'un logo professionnel',
  video_motion_design: 'une courte vidéo de présentation',
  agent_ia: 'un assistant IA qui répond tout seul à vos clients sur WhatsApp, jour et nuit',
};

interface Profil {
  cle: string;
  /** Reconnu dans la catégorie ou le nom de l'entreprise. */
  motif: RegExp;
  /** Services proposés, du plus utile au moins utile pour ce métier. */
  offre: Service[];
  /** Valeur commerciale pour l'agence : 3 = forte (projet plus complet), 1 = modeste. */
  potentiel: 1 | 2 | 3;
  /** Pourquoi cette offre lui rapporte des clients, en une ou deux phrases. */
  argument: string;
  /** Métier qui reçoit beaucoup de messages : on propose aussi l'agent IA qui répond tout seul. */
  agentIa?: boolean;
}

// L'ordre compte : le premier profil reconnu l'emporte (« Bar Restaurant » est un restaurant).
const PROFILS: Profil[] = [
  {
    cle: 'hotel',
    agentIa: true,
    motif: /h[ôo]tel|motel/i,
    offre: ['site_web', 'fiche_google', 'video_motion_design'],
    potentiel: 3,
    argument:
      'Les voyageurs choisissent et réservent leur hôtel en ligne. Un site avec vos chambres, vos prix et la réservation directe par WhatsApp vous évite les commissions des plateformes, et une fiche Google bien notée vous fait apparaître quand on cherche un hôtel à Cotonou.',
  },
  {
    cle: 'clinique',
    agentIa: true,
    motif: /clinique|h[ôo]pital|cabinet|m[ée]dic|dentist|laboratoire|centre de sant[ée]|soins/i,
    offre: ['site_web', 'fiche_google', 'logo'],
    potentiel: 3,
    argument:
      'Avant de choisir une clinique ou un cabinet, les patients cherchent sur Google et veulent être rassurés. Un site clair avec vos services, vos médecins et la prise de rendez-vous, plus une fiche Google à jour, donnent confiance et amènent de nouveaux patients.',
  },
  {
    cle: 'ecole',
    agentIa: true,
    motif: /[ée]cole|coll[èe]ge|lyc[ée]e|cr[èe]che|maternelle|complexe scolaire|institut|enseignement|universit/i,
    offre: ['site_web', 'reseaux_sociaux', 'fiche_google'],
    potentiel: 3,
    argument:
      'Les parents comparent les écoles en ligne avant les inscriptions. Un site avec vos programmes, vos résultats et des photos de l’établissement, et une page Facebook pour la vie de l’école, rassurent les parents et remplissent vos classes.',
  },
  {
    cle: 'pharmacie',
    agentIa: true,
    motif: /pharma/i,
    offre: ['fiche_google', 'reseaux_sociaux'],
    potentiel: 2,
    argument:
      'Quand quelqu’un cherche une pharmacie ouverte ou de garde, il regarde Google. Une fiche à jour avec vos horaires et votre itinéraire, et une page Facebook pour annoncer vos gardes, vous amènent les clients du quartier.',
  },
  {
    cle: 'restaurant',
    agentIa: true,
    motif: /restaurant|caf[ée]|pizz|grill|traiteur|cuisine|brasserie/i,
    offre: ['fiche_google', 'reseaux_sociaux', 'site_web'],
    potentiel: 2,
    argument:
      'Beaucoup de clients choisissent où manger en regardant Google et Instagram. Une fiche Google avec de belles photos, une page Instagram et Facebook pour vos plats, et un menu en ligne avec commande par WhatsApp peuvent vous amener de nouvelles tables chaque semaine.',
  },
  {
    cle: 'maquis',
    motif: /maquis|bar\b|buvette|lounge|pub\b|fast|restauration rapide|snack|cave/i,
    offre: ['reseaux_sociaux', 'fiche_google', 'video_motion_design'],
    potentiel: 1,
    argument:
      'Pour un maquis ou un bar, ce qui fait venir du monde, c’est de se montrer : une page Facebook et Instagram pour annoncer vos soirées et vos plats du jour, et une fiche Google pour qu’on vous trouve facilement. Pas besoin d’un site.',
  },
  {
    cle: 'residence',
    agentIa: true,
    motif: /r[ée]sidence|maison d.h[ôo]tes|auberge|lodge|appart|guest/i,
    offre: ['fiche_google', 'reseaux_sociaux', 'site_web'],
    potentiel: 2,
    argument:
      'Les clients d’une résidence ou d’une maison d’hôtes la trouvent sur Google et veulent voir les chambres avant de réserver. Une fiche Google avec photos, une page Instagram et Facebook, et si vous le souhaitez une petite page de réservation par WhatsApp, suffisent pour remplir vos chambres.',
  },
  {
    cle: 'coiffure',
    motif: /coiff|salon|beaut[ée]|ongle|onglerie|esth[ée]ti|spa\b|barber|tresse/i,
    offre: ['reseaux_sociaux', 'fiche_google', 'video_motion_design'],
    potentiel: 2,
    argument:
      'Pour un salon, ce qui attire de nouvelles clientes, ce sont les photos de vos réalisations : une page Instagram et Facebook bien tenue, une fiche Google pour qu’on vous trouve dans le quartier, et de courtes vidéos de vos coiffures. Pas besoin d’un site web.',
  },
  {
    cle: 'mode',
    agentIa: true,
    motif: /v[êe]tement|friperie|chaussure|cosm[ée]tique|parfum|mode|boutique|pagne|couture|bijou/i,
    offre: ['reseaux_sociaux', 'logo', 'video_motion_design'],
    potentiel: 2,
    argument:
      'Vos clients achètent souvent après avoir vu vos articles en photo. Une page Instagram et Facebook bien présentée, avec vos nouveautés et un bouton WhatsApp, vend mieux qu’un site ; un logo propre et de courtes vidéos donnent envie et confiance.',
  },
  {
    cle: 'telephones',
    agentIa: true,
    motif: /t[ée]l[ée]phone|gsm|mobile|[ée]lectroni|informatique|ordinateur/i,
    offre: ['reseaux_sociaux', 'fiche_google', 'logo'],
    potentiel: 2,
    argument:
      'Pour une boutique de téléphones ou d’électronique, les clients comparent les prix et les arrivages sur Facebook et WhatsApp. Une page à jour avec vos produits, et une fiche Google pour qu’on trouve votre boutique, font la différence face à la concurrence.',
  },
  {
    cle: 'magasin',
    motif: /supermarch|sup[ée]rette|alimentation|meuble|quincaill|magasin|march[ée]/i,
    offre: ['fiche_google', 'reseaux_sociaux', 'logo'],
    potentiel: 2,
    argument:
      'Une fiche Google avec vos horaires et votre emplacement, et une page Facebook pour vos promotions et nouveautés, font venir les clients du quartier et les fidélisent.',
  },
];

const PAR_DEFAUT: Profil = {
  cle: 'autre',
  motif: /.*/,
  offre: ['fiche_google', 'reseaux_sociaux', 'logo'],
  potentiel: 1,
  argument:
    'Aujourd’hui, vos futurs clients vous cherchent d’abord sur Google et sur les réseaux sociaux. Une fiche Google complète et une page Facebook et Instagram soignée suffisent souvent pour en attirer de nouveaux.',
};

export interface Strategie {
  profil: string;
  potentiel: 1 | 2 | 3;
  offre: Service[];
  argument: string;
  /** Ce que l'entreprise a déjà, pour le dire dans le message. */
  dejaPresent: Service[];
  /** Proposer en plus l'agent IA qui répond aux messages. */
  agentIa: boolean;
}

/**
 * Choisit l'offre adaptée : selon le métier, puis en retirant ce que l'entreprise a déjà
 * (une fiche trouvée sur Google Maps, une page Facebook ou Instagram connue).
 */
export function strategiePour(c: { nom: string; categorie?: string; source?: string; reseaux?: string[] }): Strategie {
  const texte = `${c.categorie ?? ''} ${c.nom}`;
  const p = PROFILS.find((x) => x.motif.test(texte)) ?? PAR_DEFAUT;
  const deja: Service[] = [];
  if (c.source === 'google') deja.push('fiche_google');
  if (c.reseaux?.length) deja.push('reseaux_sociaux');
  let offre = p.offre.filter((s) => !deja.includes(s));
  if (!offre.length) offre = ['video_motion_design', 'logo'];
  return { profil: p.cle, potentiel: p.potentiel, offre: offre.slice(0, 3), argument: p.argument, dejaPresent: deja, agentIa: !!p.agentIa };
}

const SERVICES_COURTS: Record<Service, string> = {
  reseaux_sociaux: 'une page Facebook et Instagram',
  fiche_google: 'une fiche Google',
  site_web: 'un site web',
  logo: 'un logo',
  video_motion_design: 'des vidéos courtes',
  agent_ia: 'un assistant IA WhatsApp',
};

/** « une page Facebook et Instagram, une fiche Google et des vidéos courtes ». */
export function listeOffre(offre: Service[]): string {
  const m = offre.map((x) => SERVICES_COURTS[x]);
  return m.length <= 1 ? m.join('') : `${m.slice(0, -1).join(', ')} et ${m.at(-1)}`;
}

/** « une fiche Google, une page Facebook et Instagram et un logo ». */
export function phraseOffre(offre: Service[]): string {
  const morceaux = offre.map((s) => SERVICES_PHRASE[s]);
  if (morceaux.length <= 1) return morceaux.join('');
  return `${morceaux.slice(0, -1).join(', ')} et ${morceaux.at(-1)}`;
}

/** La phrase sur l'agent IA, pour les métiers qui reçoivent beaucoup de messages. */
export const PHRASE_AGENT_IA =
  'Et si vous recevez beaucoup de messages, nous installons aussi un assistant IA qui répond tout seul à vos clients sur WhatsApp, jour et nuit : il renseigne, prend les commandes ou les rendez-vous, et vous prévient quand il faut intervenir.';

// ---------------------------------------------------------------------------
// Stratégie marketing propre à chaque client
// ---------------------------------------------------------------------------

/** Ce que chaque métier cherche à obtenir d'Internet. */
const OBJECTIFS: Record<string, string> = {
  hotel: 'plus de réservations directes, sans commission',
  clinique: 'plus de rendez-vous de nouveaux patients',
  ecole: 'plus d’inscriptions à la rentrée',
  pharmacie: 'plus de clients du quartier, surtout les jours de garde',
  restaurant: 'plus de tables remplies et de commandes à emporter',
  maquis: 'plus de monde en soirée et le week-end',
  residence: 'un meilleur taux de remplissage des chambres',
  coiffure: 'plus de nouvelles clientes et de rendez-vous',
  mode: 'plus de ventes, en boutique et par WhatsApp',
  telephones: 'plus de ventes face aux boutiques voisines',
  magasin: 'plus de clients réguliers dans le quartier',
  autre: 'plus de nouveaux clients',
};

/** Les noms de métier, pour parler des concurrents : « 6 autres salons ». */
const PLURIELS: Record<string, [string, 'f' | 'm']> = {
  hotel: ['hôtels', 'm'],
  clinique: ['cliniques et cabinets', 'm'],
  ecole: ['écoles', 'f'],
  pharmacie: ['pharmacies', 'f'],
  restaurant: ['restaurants', 'm'],
  maquis: ['maquis et bars', 'm'],
  residence: ['résidences', 'f'],
  coiffure: ['salons', 'm'],
  mode: ['boutiques', 'f'],
  telephones: ['boutiques de téléphones', 'f'],
  magasin: ['commerces', 'm'],
  autre: ['entreprises', 'f'],
};

export interface InfosClient {
  nom: string;
  categorie?: string;
  source?: string;
  reseaux?: string[];
  lieu?: string;
  lat?: number;
  lon?: number;
  /** Note et nombre d'avis Google, quand la cible vient de Google Maps. */
  avis?: { note: number; nombre: number };
  /** Concurrents proches déjà calculés (au moment de la recherche), pour ne pas tout recompter. */
  concurrents?: number;
}

export interface StrategieClient extends Strategie {
  objectif: string;
  /** Ce sur quoi on peut s'appuyer (avis, emplacement, présence existante). */
  pointFort: string;
  /** Ce qui lui manque, face aux concurrents. */
  manque: string;
  /** La phrase qui doit faire mouche dans le message. */
  argumentCle: string;
  /** Concurrents du même métier à moins de 1 km (parmi les entreprises connues). */
  concurrents: number;
}

/** Distance en mètres entre deux points (formule de haversine). */
function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Nombre d'entreprises du même métier à moins de `rayon` mètres. */
export function concurrentsProches(c: InfosClient, toutes: InfosClient[], rayon = 1000): number {
  if (!c.lat || !c.lon) return 0;
  const profil = strategiePour(c).profil;
  let n = 0;
  for (const x of toutes) {
    if (x === c || !x.lat || !x.lon || (x.nom === c.nom && x.lat === c.lat)) continue;
    if (strategiePour(x).profil === profil && distance(c as { lat: number; lon: number }, x as { lat: number; lon: number }) <= rayon) n++;
  }
  return n;
}

const quartier = (lieu?: string) => {
  const q = (lieu ?? '').split(',')[0]!.trim();
  return q && q.toLowerCase() !== 'cotonou' ? q : '';
};

/**
 * La stratégie complète pour un client : objectif, point fort, manque, argument clé.
 * Elle s'appuie sur ce que l'on sait vraiment de lui (métier, quartier, avis Google,
 * présence sur les réseaux, concurrents voisins) et n'invente rien.
 */
export function strategieClient(c: InfosClient, toutes: InfosClient[] = []): StrategieClient {
  const base = strategiePour(c);
  const objectif = OBJECTIFS[base.profil] ?? OBJECTIFS.autre!;
  const [pluriel, genre] = PLURIELS[base.profil] ?? PLURIELS.autre!;
  const presentes = genre === 'f' ? 'présentées' : 'présentés';
  const concurrents = c.concurrents ?? concurrentsProches(c, toutes);
  const q = quartier(c.lieu);
  const ici = q ? `à ${q}` : 'dans votre quartier';

  // Point fort : ce que les clients pensent déjà de lui, ou sa présence existante.
  let pointFort = 'Une entreprise déjà installée, avec une clientèle locale';
  if (c.avis && c.avis.nombre >= 5 && c.avis.note >= 4.2) pointFort = `Très bien noté sur Google (${c.avis.note.toFixed(1).replace('.', ',')}/5, ${c.avis.nombre} avis)`;
  else if (base.dejaPresent.includes('fiche_google')) pointFort = 'Déjà visible sur Google Maps';
  else if (base.dejaPresent.includes('reseaux_sociaux')) pointFort = 'Déjà présent sur les réseaux sociaux';
  else if (q) pointFort = `Bien situé ${ici}`;

  // Manque : ce qui l'empêche de gagner face aux concurrents.
  let manque = 'Peu visible en ligne : les nouveaux clients ne le trouvent pas';
  if (c.avis && c.avis.nombre < 10) manque = `Seulement ${c.avis.nombre} avis Google : il en faut plus pour rassurer`;
  else if (base.dejaPresent.includes('fiche_google') && !base.dejaPresent.includes('reseaux_sociaux')) manque = 'Pas de page Facebook ni Instagram pour montrer son travail';
  else if (!base.dejaPresent.length) manque = 'Pas de fiche Google ni de page sur les réseaux sociaux';

  // Argument clé : la phrase la plus percutante, dans l'ordre de ce qui touche le plus.
  let argumentCle: string;
  if (c.avis && c.avis.nombre >= 5 && c.avis.note >= 4.2) {
    argumentCle = `Vos clients vous notent ${c.avis.note.toFixed(1).replace('.', ',')}/5 sur Google : c’est une vraie force, et elle mérite d’être montrée à ceux qui ne vous connaissent pas encore.`;
  } else if (concurrents >= 3) {
    argumentCle = `Il y a au moins ${concurrents} autres ${pluriel} ${ici}. Quand un client cherche sur son téléphone, c’est celui qui est le mieux présenté en ligne qu’il choisit.`;
  } else if (concurrents >= 1) {
    argumentCle = `Vous avez de la concurrence ${ici}, mais encore peu de ${pluriel} du quartier sont bien ${presentes} en ligne : c’est le bon moment pour prendre de l’avance.`;
  } else {
    argumentCle = `Peu de ${pluriel} sont bien ${presentes} en ligne ${ici} : être le premier, c’est récupérer les clients qui cherchent sur leur téléphone.`;
  }

  return { ...base, objectif, pointFort, manque, argumentCle, concurrents };
}

/**
 * Concurrents proches pour toute une liste, en une passe : les entreprises sont rangées
 * par métier et par case d'environ 1 km, et on ne compare que les cases voisines.
 * (Comparer chaque fiche à toutes les autres coûterait des secondes de calcul.)
 */
export function calculerConcurrents(liste: InfosClient[], rayon = 1000): number[] {
  const pas = 0.01; // ~1,1 km
  const profils = liste.map((c) => strategiePour(c).profil);
  const cases = new Map<string, number[]>();
  const cle = (p: string, i: number, j: number) => `${p}|${i}|${j}`;
  liste.forEach((c, k) => {
    if (!c.lat || !c.lon) return;
    const k2 = cle(profils[k]!, Math.floor(c.lat / pas), Math.floor(c.lon / pas));
    const l = cases.get(k2);
    if (l) l.push(k);
    else cases.set(k2, [k]);
  });
  return liste.map((c, k) => {
    if (!c.lat || !c.lon) return 0;
    const i = Math.floor(c.lat / pas);
    const j = Math.floor(c.lon / pas);
    let n = 0;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const x of cases.get(cle(profils[k]!, i + di, j + dj)) ?? []) {
          if (x === k) continue;
          const autre = liste[x]!;
          if (autre.nom === c.nom && autre.lat === c.lat) continue;
          if (distance(c as { lat: number; lon: number }, autre as { lat: number; lon: number }) <= rayon) n++;
        }
    return n;
  });
}
