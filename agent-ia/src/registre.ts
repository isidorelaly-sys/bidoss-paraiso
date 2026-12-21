/**
 * Le fichier des prospects (une seule « boîte » pour toute l'agence).
 * Un client = une fiche : s'il précise sa demande, la fiche est complétée.
 */
import type { Prospect } from './types.ts';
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

/** Les prospects, du plus récent au plus ancien. */
export async function listerProspects(s: StockageListable, limite = 500): Promise<FicheProspect[]> {
  const toutes = await s.list<FicheProspect>({ prefix: 'prospect:' });
  return [...toutes.values()].sort((a, b) => b.date - a.date).slice(0, limite);
}
