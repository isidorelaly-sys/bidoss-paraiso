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

/** Complète un catalogue enregistré avec les services ajoutés depuis (ex. l'agent IA). */
export function completer(c: Catalogue | null | undefined): Catalogue {
  const base = catalogueVide();
  if (!c) return base;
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
