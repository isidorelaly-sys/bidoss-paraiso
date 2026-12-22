/**
 * Offres et tarifs de l'agence, remplis par le responsable dans la boîte (/boite/offres).
 * L'agent (Claude) peut annoncer ce qui figure ici, tel quel ; rien d'autre.
 * Le secours gratuit, lui, ne donne jamais de prix.
 */
import type { Service } from './strategie.ts';

export interface Offre {
  service: Service;
  nom: string;
  /** Texte libre : « à partir de 150 000 F », « 75 000 F par mois »… Vide = pas de prix annoncé. */
  prix: string;
  /** Texte libre : « 5 à 7 jours ouvrés ». Vide = pas de délai annoncé. */
  delai: string;
  /** Ce qui est inclus, en quelques mots. */
  inclus: string;
  /** Faux : l'agent ne propose pas ce service pour l'instant. */
  actif: boolean;
}

export interface Catalogue {
  offres: Offre[];
  /** Modalités de paiement : acompte, Mobile Money, virement… */
  paiement: string;
  /** Autres conditions : devis gratuit, révisions incluses, hébergement… */
  conditions: string;
  majLe: number;
}

const NOMS: Record<Service, string> = {
  logo: 'Logo et identité visuelle',
  site_web: 'Site web',
  fiche_google: 'Fiche Google',
  reseaux_sociaux: 'Réseaux sociaux (gestion de pages)',
  video_motion_design: 'Vidéo motion design',
  agent_ia: 'Agent IA WhatsApp',
};

export const SERVICES_CATALOGUE = Object.keys(NOMS) as Service[];

export function catalogueVide(): Catalogue {
  return {
    offres: SERVICES_CATALOGUE.map((service) => ({ service, nom: NOMS[service], prix: '', delai: '', inclus: '', actif: true })),
    paiement: '',
    conditions: '',
    majLe: 0,
  };
}

/**
 * Grille de départ, fixée avec le responsable (décembre 2026, période des fêtes) :
 * prix d'appel bas pour trouver des clients. Utilisée tant qu'aucun tarif n'a été enregistré
 * dans l'onglet Offres ; ensuite, c'est la grille enregistrée qui compte.
 */
const DEPART: Record<Service, Pick<Offre, 'prix' | 'delai' | 'inclus'>> = {
  logo: {
    prix: 'logo à partir de 5 000 F ; identité visuelle complète (logo, charte graphique, déclinaisons) à partir de 20 000 F',
    delai: '2 à 3 jours pour un logo, 5 à 7 jours pour une identité complète',
    inclus: 'plusieurs propositions, retouches, fichiers pour l’impression et les réseaux ; l’identité complète ajoute la charte graphique (couleurs, polices) et les déclinaisons (carte de visite, en-tête, profil réseaux)',
  },
  site_web: {
    prix: 'page web simple à partir de 50 000 F ; site vitrine complet à partir de 115 000 F',
    delai: '1 à 2 semaines',
    inclus: 'site adapté aux téléphones, bouton WhatsApp, formulaire de contact, mise en ligne ; nom de domaine en option',
  },
  fiche_google: {
    prix: 'à partir de 10 000 F',
    delai: '2 à 3 jours',
    inclus: 'création ou reprise de la fiche, catégories, horaires, photos, lien WhatsApp ; paiement après la livraison',
  },
  reseaux_sociaux: {
    prix: 'à partir de 25 000 F par mois',
    delai: 'démarrage sous 3 jours',
    inclus: 'création ou remise à neuf de la page Facebook et Instagram, 8 publications par mois avec visuels',
  },
  video_motion_design: {
    prix: 'à partir de 15 000 F',
    delai: '3 à 5 jours',
    inclus: 'vidéo animée d’environ 30 secondes, musique, adaptée aux réseaux sociaux',
  },
  agent_ia: {
    prix: 'à partir de 50 000 F à l’installation, puis 10 000 F par mois',
    delai: 'environ 1 semaine',
    inclus: 'assistant qui répond aux messages WhatsApp jour et nuit, boîte de réception, alertes au responsable',
  },
};

export function catalogueDeDepart(): Catalogue {
  return {
    offres: SERVICES_CATALOGUE.map((service) => ({ service, nom: NOMS[service], ...DEPART[service], actif: true })),
    paiement:
      'Fiche Google : paiement après la livraison (la fiche est créée et mise en ligne d’abord, le client paie ensuite). Autres services : 50 % à la commande, le solde à la livraison. Par Mobile Money ou virement.',
    conditions: 'Tarifs spéciaux de la période des fêtes. Devis gratuit. Le prix exact dépend du projet.',
    majLe: 0,
  };
}

/** Complète un catalogue enregistré avec les services ajoutés depuis (ex. l'agent IA). */
export function completer(c: Catalogue | null | undefined): Catalogue {
  const base = catalogueVide();
  if (!c) return catalogueDeDepart();
  const parService = new Map(c.offres.map((o) => [o.service, o]));
  return { ...c, offres: base.offres.map((o) => ({ ...o, ...(parService.get(o.service) ?? {}), nom: NOMS[o.service] })) };
}

const propre = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Lit le formulaire de la page Offres et tarifs. */
export function lireFormulaire(f: FormData, maintenant: number): Catalogue {
  return {
    offres: SERVICES_CATALOGUE.map((service) => ({
      service,
      nom: NOMS[service],
      prix: propre(f.get(`${service}:prix`), 120),
      delai: propre(f.get(`${service}:delai`), 80),
      inclus: propre(f.get(`${service}:inclus`), 400),
      actif: f.get(`${service}:actif`) === 'oui',
    })),
    paiement: propre(f.get('paiement'), 400),
    conditions: propre(f.get('conditions'), 600),
    majLe: maintenant,
  };
}

/** Vrai si au moins un prix ou un délai est renseigné. */
export function aDesTarifs(c: Catalogue): boolean {
  return c.offres.some((o) => o.actif && (o.prix || o.delai));
}

/**
 * Le catalogue tel que l'agent le reçoit à chaque tour. Les services désactivés sont
 * signalés pour qu'il ne les propose pas.
 */
export function decrireCatalogue(c: Catalogue): string {
  const lignes = c.offres.map((o) => {
    if (!o.actif) return `- ${o.nom} : non proposé pour l'instant (ne le propose pas).`;
    const morceaux = [o.prix ? `prix : ${o.prix}` : 'prix : sur devis', o.delai ? `délai : ${o.delai}` : 'délai : précisé dans le devis'];
    if (o.inclus) morceaux.push(`inclus : ${o.inclus}`);
    return `- ${o.nom} : ${morceaux.join(' ; ')}.`;
  });
  return [
    '<catalogue>',
    'Tarifs et délais fixés par le responsable. Annonce-les tels qu’écrits ici, sans les arrondir, les combiner ni les modifier, et précise que le devis gratuit fixe le prix exact selon le projet.',
    ...lignes,
    ...(c.paiement ? [`- Paiement : ${c.paiement}`] : []),
    ...(c.conditions ? [`- Conditions : ${c.conditions}`] : []),
    '</catalogue>',
  ].join('\n');
}
