import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { messageApproche } from '../src/prospection.ts';
import { concurrentsProches, strategieClient, strategiePour } from '../src/strategie.ts';

describe('stratégie commerciale', () => {
  it('ne propose pas de site web à un salon ni à un maquis, mais à un hôtel, une clinique, une école', () => {
    assert.ok(!strategiePour({ nom: 'Salon Belle Afrique', categorie: 'Salon de coiffure' }).offre.includes('site_web'));
    assert.ok(!strategiePour({ nom: 'Maquis Chez Rose', categorie: 'Bar' }).offre.includes('site_web'));
    assert.equal(strategiePour({ nom: 'Hôtel du Lac', categorie: 'Hôtel' }).offre[0], 'site_web');
    assert.equal(strategiePour({ nom: 'Clinique Sainte Marie', categorie: 'Clinique' }).offre[0], 'site_web');
    assert.equal(strategiePour({ nom: 'Complexe scolaire Les Lauriers', categorie: 'École' }).offre[0], 'site_web');
  });

  it('propose l’agent IA aux métiers qui reçoivent beaucoup de messages', () => {
    assert.equal(strategiePour({ nom: 'Hôtel du Lac', categorie: 'Hôtel' }).agentIa, true);
    assert.equal(strategiePour({ nom: 'Maquis Chez Rose', categorie: 'Bar' }).agentIa, false);
    assert.match(messageApproche({ nom: 'Hôtel du Lac', categorie: 'Hôtel' }, 'Isidore'), /assistant IA qui répond à vos clients sur WhatsApp/);
  });

  it('retire ce que l’entreprise a déjà', () => {
    const google = strategiePour({ nom: 'Pharmacie X', categorie: 'Pharmacie', source: 'google' });
    assert.ok(!google.offre.includes('fiche_google'));
    assert.deepEqual(google.dejaPresent, ['fiche_google']);
    const reseaux = strategiePour({ nom: 'Salon Y', categorie: 'Salon de coiffure', reseaux: ['facebook'] });
    assert.ok(!reseaux.offre.includes('reseaux_sociaux'));
  });

  it('compte les concurrents du même métier à moins d’un kilomètre', () => {
    const a = { nom: 'Salon A', categorie: 'Salon de coiffure', lat: 6.36, lon: 2.4 };
    const proche = { nom: 'Salon B', categorie: 'Salon de coiffure', lat: 6.364, lon: 2.4 }; // ~450 m
    const loin = { nom: 'Salon C', categorie: 'Salon de coiffure', lat: 6.4, lon: 2.4 }; // ~4,4 km
    const autreMetier = { nom: 'Pharmacie D', categorie: 'Pharmacie', lat: 6.3601, lon: 2.4 };
    assert.equal(concurrentsProches(a, [a, proche, loin, autreMetier]), 1);
  });

  it('s’appuie sur une bonne note Google quand elle existe, sinon sur la concurrence du quartier', () => {
    const note = strategieClient({ nom: 'Resto Z', categorie: 'Restaurant', source: 'google', avis: { note: 4.6, nombre: 38 } });
    assert.match(note.pointFort, /4,6\/5, 38 avis/);
    assert.match(note.argumentCle, /4,6\/5 sur Google/);
    const peuAvis = strategieClient({ nom: 'Resto W', categorie: 'Restaurant', source: 'google', avis: { note: 3.9, nombre: 4 } });
    assert.match(peuAvis.manque, /Seulement 4 avis/);
    const a = { nom: 'Resto A', categorie: 'Restaurant', lieu: 'Fidjrossè', lat: 6.36, lon: 2.4 };
    const voisins = [1, 2, 3].map((i) => ({ nom: `Resto ${i}`, categorie: 'Restaurant', lat: 6.36 + i * 0.001, lon: 2.4 }));
    assert.match(strategieClient(a, [a, ...voisins]).argumentCle, /au moins 3 autres restaurants à Fidjrossè/);
  });

  it('écrit un message court avec une question qui appelle une réponse simple', () => {
    const m = messageApproche({ nom: 'Salon Belle Afrique', categorie: 'Salon de coiffure' }, 'Isidore');
    assert.ok(m.length < 800, `message trop long : ${m.length}`);
    assert.doesNotMatch(m, /site web/);
    assert.match(m, /une page Facebook et Instagram, une fiche Google et des vidéos courtes/);
    assert.match(m, /Répondez simplement OUI/);
  });
});
