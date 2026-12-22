import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decrireContexte } from '../src/agent.ts';
import { pageOffres } from '../src/boite.ts';
import { aDesTarifs, catalogueVide, completer, decrireCatalogue, lireFormulaire } from '../src/catalogue.ts';
import { lireCatalogue, ecrireCatalogue } from '../src/registre.ts';
import { messagesSecours } from '../src/secours.ts';
import { StockageMemoire } from './aides.ts';

const T = Date.parse('2026-12-22T10:00:00Z');

function formulaire(champs: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
}

describe('offres et tarifs', () => {
  it('lit le formulaire, ignore ce qui n’est pas rempli, garde les services décochés', () => {
    const c = lireFormulaire(
      formulaire({ 'logo:prix': '  à partir de 50 000 F ', 'logo:delai': '5 à 7 jours', 'logo:actif': 'oui', 'site_web:actif': 'oui', paiement: '50 % à la commande' }),
      T,
    );
    const logo = c.offres.find((o) => o.service === 'logo')!;
    assert.deepEqual([logo.prix, logo.delai, logo.actif], ['à partir de 50 000 F', '5 à 7 jours', true]);
    assert.equal(c.offres.find((o) => o.service === 'video_motion_design')!.actif, false);
    assert.equal(aDesTarifs(c), true);
    assert.equal(aDesTarifs(catalogueVide()), false);
  });

  it('décrit le catalogue pour l’agent, avec « sur devis » pour ce qui est vide', () => {
    const c = lireFormulaire(formulaire({ 'logo:prix': 'à partir de 50 000 F', 'logo:actif': 'oui', 'site_web:actif': 'oui' }), T);
    const t = decrireCatalogue(c);
    assert.match(t, /^<catalogue>/);
    assert.match(t, /Logo et identité visuelle : prix : à partir de 50 000 F ; délai : précisé dans le devis/);
    assert.match(t, /Site web : prix : sur devis/);
    assert.match(t, /Vidéo motion design : non proposé pour l'instant/);
  });

  it('se conserve et se complète avec les nouveaux services', async () => {
    const s = new StockageMemoire();
    assert.equal((await lireCatalogue(s)).offres.length, 6);
    const ancien = catalogueVide();
    ancien.offres = ancien.offres.filter((o) => o.service !== 'agent_ia');
    ancien.offres[0]!.prix = '40 000 F';
    await ecrireCatalogue(s, ancien);
    const lu = await lireCatalogue(s);
    assert.equal(lu.offres.length, 6);
    assert.equal(lu.offres[0]!.prix, '40 000 F');
    assert.equal(completer(null).offres.length, 6);
  });

  it('démarre avec la grille de la période des fêtes tant que rien n’est enregistré', async () => {
    const s = new StockageMemoire();
    const c = await lireCatalogue(s);
    assert.equal(aDesTarifs(c), true);
    assert.match(c.offres.find((o) => o.service === 'site_web')!.prix, /site vitrine complet à partir de 115 000 F/);
    assert.match(c.offres.find((o) => o.service === 'logo')!.prix, /logo à partir de 5 000 F ; identité visuelle complète .* à partir de 20 000 F/);
    assert.match(decrireCatalogue(c), /Tarifs spéciaux de la période des fêtes/);
    assert.match(decrireCatalogue(c), /Fiche Google : paiement après la livraison/);
  });

  it('Claude et le secours gratuit reçoivent le catalogue', () => {
    const catalogue = decrireCatalogue(lireFormulaire(formulaire({ 'logo:prix': '50 000 F', 'logo:actif': 'oui' }), T));
    const contexte = { canal: 'whatsapp' as const, maintenant: new Date(T), premierMessage: true, catalogue };
    assert.match(decrireContexte(contexte, 'Isidore'), /50 000 F/);
    const m = messagesSecours({ historique: [], entree: { texte: 'Combien ?', medias: [] }, contexte, consignes: 'C', nomResponsable: 'Isidore' });
    assert.match(JSON.stringify(m), /50 000 F/);
  });

  it('la page montre les exemples en gris sans les enregistrer, et échappe les valeurs', async () => {
    const c = catalogueVide();
    c.offres[0]!.prix = '<b>50 000 F</b>';
    const html = await pageOffres(c).text();
    assert.match(html, /placeholder="ex. à partir de 250 000 F"/);
    assert.match(html, /value="&lt;b&gt;50 000 F&lt;\/b&gt;"/);
    assert.match(html, /Aucun prix renseigné|L’agent annonce les prix/);
  });
});

describe('le secours gratuit et les prix', () => {
  it('accepte un prix recopié du catalogue, écarte un prix inventé', async () => {
    const { nettoyerSecours } = await import('../src/secours.ts');
    const cat = decrireCatalogue(lireFormulaire(formulaire({ 'site_web:prix': 'site vitrine à partir de 115 000 F', 'site_web:delai': '1 à 2 semaines', 'site_web:actif': 'oui' }), T));
    assert.equal(nettoyerSecours('Un site vitrine est à partir de 115 000 F, livré en 1 à 2 semaines. On commence ?', cat), 'Un site vitrine est à partir de 115 000 F, livré en 1 à 2 semaines. On commence ?');
    assert.equal(nettoyerSecours('Un site coûte 90 000 F.', cat), '');
    assert.equal(nettoyerSecours('Un site coûte 115 000 F.', ''), '', 'sans catalogue, aucun prix');
  });
});
