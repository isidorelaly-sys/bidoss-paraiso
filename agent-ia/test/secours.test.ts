import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executerCommande, type Pilotage } from '../src/commandes.ts';
import { messagesSecours, nettoyerSecours, repondreSecours, type OptionsSecours } from '../src/secours.ts';

const base: Omit<OptionsSecours, 'lancer' | 'modele'> = {
  consignes: 'CONSIGNES',
  nomResponsable: 'Isidore',
  historique: [
    { role: 'agent', texte: 'orphelin', date: 1 },
    { role: 'client', texte: 'Bonjour', date: 2 },
    { role: 'agent', texte: 'Bonjour, je suis l’assistant de BIDOSS PARAISO.', date: 3 },
  ],
  entree: { texte: 'Je veux un logo', medias: [] },
  contexte: { canal: 'whatsapp', nomProfil: 'Kofi', maintenant: new Date('2026-12-21T17:00:00Z'), premierMessage: false },
};

describe('secours gratuit (Workers AI)', () => {
  it('construit une conversation texte qui alterne client et assistant', () => {
    const m = messagesSecours(base);
    assert.deepEqual(m.map((x) => x.role), ['system', 'user', 'assistant', 'user']);
    assert.match(m[0]!.content, /^CONSIGNES/);
    assert.match(m[0]!.content, /<mode_secours>[\s\S]*Tu n'as aucun outil/);
    assert.match(m[0]!.content, /Kofi/, 'le contexte du tour est inclus');
    assert.equal(m.at(-1)!.content, 'Je veux un logo');
  });

  it('fusionne avec un message client resté sans réponse et signale les images', () => {
    const m = messagesSecours({
      ...base,
      historique: [{ role: 'client', texte: 'Allô ?', date: 1 }],
      entree: { texte: 'Voici mon logo', medias: [{ genre: 'image', mime: 'image/jpeg', base64: 'xx' }] },
    });
    assert.deepEqual(m.map((x) => x.role), ['system', 'user']);
    assert.match(m[1]!.content, /Allô \?\n\nVoici mon logo\n\[La personne a aussi envoyé une image/);
  });

  it('écarte les prix, les délais et le vide, garde le reste', () => {
    for (const mauvais of [
      'Un logo coûte environ 50 000 FCFA.',
      'Comptez 15000F pour commencer.',
      'Le prix est de 25 000 francs.',
      'Votre site sera prêt en 3 jours.',
      'Isidore vous rappelle sous 24 h.',
      'Nos tarifs sont en FCFA.',
      '<think>réflexion</think>   ',
      '',
    ]) {
      assert.equal(nettoyerSecours(mauvais), '', mauvais);
    }
    assert.equal(nettoyerSecours('<think>Je réfléchis.</think>Bonjour Kofi !'), 'Bonjour Kofi !');
    const ok = 'Merci Kofi ! Isidore vous répond ici même. Notre numéro : 01 54 88 88 81.';
    assert.equal(nettoyerSecours(ok), ok);
  });

  it('coupe une réponse trop longue à la fin d’une phrase', () => {
    const t = nettoyerSecours('Une phrase assez longue pour remplir. '.repeat(60));
    assert.ok(t.length <= 1200);
    assert.ok(t.endsWith('.'));
  });

  it('appelle le modèle choisi et lit les deux formats de sortie', async () => {
    const appels: Array<[string, Record<string, unknown>]> = [];
    const r = await repondreSecours({
      ...base,
      modele: '@cf/mistralai/mistral-small-3.1-24b-instruct',
      lancer: async (modele, entree) => {
        appels.push([modele, entree]);
        return { response: ' Merci, Isidore vous répond ici même. ' };
      },
    });
    assert.equal(r, 'Merci, Isidore vous répond ici même.');
    assert.equal(appels[0]![0], '@cf/mistralai/mistral-small-3.1-24b-instruct');
    assert.equal(appels[0]![1].max_tokens, 400);
    assert.ok(Array.isArray(appels[0]![1].messages));

    const r2 = await repondreSecours({ ...base, modele: 'x', lancer: async () => ({ choices: [{ message: { content: 'Bonjour !' } }] }) });
    assert.equal(r2, 'Bonjour !');
    await assert.rejects(repondreSecours({ ...base, modele: 'x', lancer: async () => ({ autre: 1 }) }), /format de réponse inattendu/);
  });

  it('commande #secours', async () => {
    const pilotage: Pilotage = {
      dire: async () => '',
      pause: async () => '',
      reprendre: async () => '',
      derniersProspects: async () => [],
    };
    assert.match(await executerCommande('#secours Bonjour', pilotage), /désactivé/);
    const vus: string[] = [];
    const avec: Pilotage = { ...pilotage, essayerSecours: async (t) => (vus.push(t), 'réponse') };
    assert.match(await executerCommande('#secours', avec), /Exemple/);
    assert.equal(await executerCommande('#secours Bonjour,\nc’est combien ?', avec), 'réponse');
    assert.deepEqual(vus, ['Bonjour,\nc’est combien ?']);
  });
});
