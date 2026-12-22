import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lienWhatsApp, lireOverpass, messageApproche, requeteOverpass, telephoneBenin, telephoneLisible } from '../src/prospection.ts';
import { ajouterCibles, listerCibles, modifierCible } from '../src/registre.ts';
import { pageProspection } from '../src/boite.ts';
import { StockageMemoire } from './aides.ts';

const T = Date.parse('2026-12-22T10:00:00Z');

describe('prospection', () => {
  it('lit les numéros béninois, anciens et nouveaux', () => {
    assert.equal(telephoneBenin('+229 97 97 87 71'), '2290197978771');
    assert.equal(telephoneBenin('+229 01 97 97 87 71'), '2290197978771');
    assert.equal(telephoneBenin('0197978771'), '2290197978771');
    assert.equal(telephoneBenin('00229 61201852; +229 90000000'), '2290161201852');
    assert.equal(telephoneBenin('+33 6 12 34 56 78'), '');
    assert.equal(telephoneBenin(undefined), '');
    assert.equal(telephoneLisible('2290197978771'), '+229 01 97 97 87 71');
  });

  it('demande à OpenStreetMap les entreprises nommées de Cotonou', () => {
    const q = requeteOverpass();
    assert.match(q, /\[out:json\]/);
    assert.match(q, /"amenity"~"\^\(restaurant\|/);
    assert.match(q, /\["name"\]\(6\.33,2\.33,6\.42,2\.5\)/);
    assert.match(q, /out center tags/);
  });

  it('ne garde que les entreprises sans site web', () => {
    const cibles = lireOverpass(
      {
        elements: [
          { type: 'node', id: 1, lat: 6.36, lon: 2.4, tags: { amenity: 'restaurant', name: 'Chez Mama', phone: '+229 97 00 00 01', 'addr:suburb': 'Fidjrossè' } },
          { type: 'node', id: 2, lat: 6.36, lon: 2.4, tags: { amenity: 'restaurant', name: 'Le Site', website: 'https://exemple.bj' } },
          { type: 'way', id: 3, center: { lat: 6.37, lon: 2.41 }, tags: { amenity: 'pharmacy', name: 'Pharmacie Camp Guézo' } },
          { type: 'node', id: 4, lat: 6.36, lon: 2.4, tags: { amenity: 'bench' } },
          { type: 'node', id: 5, lat: 6.36, lon: 2.4, tags: { shop: 'hairdresser' } },
        ],
      },
      T,
    );
    assert.deepEqual(cibles.map((c) => [c.id, c.secteur, c.telephone, c.lieu]), [
      ['n1', 'restauration', '2290197000001', 'Fidjrossè'],
      ['w3', 'sante', '', 'Cotonou'],
    ]);
  });

  it('prépare un message personnalisé et un lien WhatsApp prérempli', () => {
    const m = messageApproche({ nom: 'Chez Mama', categorie: 'Restaurant' }, 'Isidore');
    assert.match(m, /BIDOSS PARAISO (agence digitale, Cotonou), au sujet de Chez Mama/);
    assert.match(m, /Ici l’équipe commerciale de BIDOSS PARAISO/);
    assert.match(m, /L’équipe commerciale · BIDOSS PARAISO$/);
    assert.doesNotMatch(m, /Isidore/);
    assert.match(m, /plus de tables remplies/);
    assert.match(m, /Répondez simplement OUI/);
    assert.equal(lienWhatsApp('2290197000001', 'Salut à vous'), 'https://wa.me/2290197000001?text=Salut%20%C3%A0%20vous');
  });

  it('garde le statut des cibles déjà connues lors d’une nouvelle recherche', async () => {
    const s = new StockageMemoire();
    const [c] = lireOverpass({ elements: [{ type: 'node', id: 1, lat: 0, lon: 0, tags: { amenity: 'bar', name: 'Le Maquis' } }] }, T);
    assert.deepEqual(await ajouterCibles(s, [c!], T), { nouvelles: 1, total: 1 });
    await modifierCible(s, 'n1', { statut: 'client' }, T);
    assert.deepEqual(await ajouterCibles(s, [{ ...c!, telephone: '2290197000002' }], T), { nouvelles: 0, total: 1 });
    const { cibles, derniere } = await listerCibles(s);
    assert.equal(cibles[0]!.statut, 'client');
    assert.equal(cibles[0]!.telephone, '2290197000002');
    assert.equal(derniere?.nouvelles, 0);
  });

  it('affiche les cibles avec le bouton Écrire seulement si un numéro est connu', async () => {
    const cibles = lireOverpass(
      {
        elements: [
          { type: 'node', id: 1, lat: 0, lon: 0, tags: { amenity: 'bar', name: '<Maquis>', phone: '97000001' } },
          { type: 'node', id: 2, lat: 0, lon: 0, tags: { amenity: 'bar', name: 'Sans numéro' } },
        ],
      },
      T,
    );
    const html = await pageProspection(cibles, T, 'Isidore').text();
    assert.match(html, /&lt;Maquis&gt;/);
    assert.doesNotMatch(html, /<Maquis>/);
    assert.match(html, /\/boite\/prospection\/n1\/ecrire/);
    assert.doesNotMatch(html, /\/boite\/prospection\/n2\/ecrire/);
    assert.match(html, /Pas de numéro sur la carte/);
  });
});
