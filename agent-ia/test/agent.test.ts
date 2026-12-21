import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adapterFormat, faireRepondre, OUTILS, versMessagesApi, type OptionsAgent } from '../src/agent.ts';
import { construireConsignes } from '../src/consignes.ts';
import { fauxClaude, reponseClaude } from './aides.ts';

const base = (sur: Partial<OptionsAgent> & Pick<OptionsAgent, 'appelClaude'>): OptionsAgent => ({
  consignes: 'CONSIGNES',
  modele: 'claude-opus-5-5',
  effort: 'low',
  nomResponsable: 'Isidore',
  historique: [],
  entree: { texte: 'Bonjour, je veux un logo pour mon restaurant', medias: [] },
  contexte: { canal: 'whatsapp', nomProfil: 'Kofi', maintenant: new Date('2026-12-21T17:00:00Z'), premierMessage: true },
  executerOutil: async () => 'ok',
  ...sur,
});

describe("boucle de l'agent", () => {
  it('envoie une requête bien formée (cache, repli, effort, outils stricts, contexte après historique)', async () => {
    const claude = fauxClaude([reponseClaude([{ type: 'thinking', thinking: '', signature: 's' } as any, { type: 'text', text: 'Bonjour Kofi !' }])]);
    const r = await faireRepondre(
      base({
        appelClaude: claude.appel,
        historique: [
          { role: 'agent', texte: 'orphelin', date: 1 },
          { role: 'client', texte: 'Salut', date: 2 },
          { role: 'agent', texte: 'Bonjour !', date: 3 },
        ],
      }),
    );
    assert.equal(r.reponse, 'Bonjour Kofi !');
    const p = claude.requetes[0]!;
    assert.equal(p.model, 'claude-opus-5-5');
    assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(p.fallbacks, 'default');
    assert.deepEqual(p.output_config, { effort: 'low' });
    assert.equal('thinking' in p, false, 'Opus 5.5 : pas de paramètre thinking');
    assert.deepEqual(p.system, [{ type: 'text', text: 'CONSIGNES', cache_control: { type: 'ephemeral' } }]);
    assert.ok(p.tools!.every((t: any) => t.strict === true));
    assert.equal('tool_choice' in p, false);
    const roles = p.messages.map((m) => m.role);
    assert.deepEqual(roles, ['user', 'assistant', 'user', 'system'], "l'historique commence par le client, le contexte est en dernier");
    assert.match(String(p.messages[3]!.content), /Kofi/);
  });

  it('exécute un outil puis renvoie la réponse finale', async () => {
    const appels: Array<[string, unknown]> = [];
    const claude = fauxClaude([
      reponseClaude(
        [
          { type: 'tool_use', id: 'toolu_1', name: 'enregistrer_prospect', input: { nom: 'Kofi', services: ['logo'] } },
        ],
        'tool_use',
      ),
      reponseClaude([{ type: 'text', text: 'C’est noté, Isidore prépare votre devis.' }]),
    ]);
    const r = await faireRepondre(
      base({
        appelClaude: claude.appel,
        executerOutil: async (nom, donnees) => {
          appels.push([nom, donnees]);
          return 'Prospect enregistré.';
        },
      }),
    );
    assert.equal(r.reponse, 'C’est noté, Isidore prépare votre devis.');
    assert.deepEqual(r.outilsAppeles, ['enregistrer_prospect']);
    assert.deepEqual(appels, [['enregistrer_prospect', { nom: 'Kofi', services: ['logo'] }]]);
    const suite = claude.requetes[1]!.messages;
    assert.deepEqual(suite.slice(-2).map((m) => m.role), ['assistant', 'user']);
    assert.equal((suite.at(-1)!.content as any[])[0].type, 'tool_result');
    assert.equal((suite.at(-1)!.content as any[])[0].tool_use_id, 'toolu_1');
  });

  it('signale un refus sans texte', async () => {
    const claude = fauxClaude([reponseClaude([], 'refusal')]);
    const r = await faireRepondre(base({ appelClaude: claude.appel }));
    assert.equal(r.refus, true);
    assert.equal(r.reponse, '');
  });

  it("met l'image avant le texte du client", async () => {
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Joli logo.' }])]);
    await faireRepondre(base({ appelClaude: claude.appel, entree: { texte: '[image] Mon logo', medias: [{ genre: 'image', mime: 'image/png', base64: 'QUJD' }] } }));
    const contenu = claude.requetes[0]!.messages.at(-2)!.content as any[];
    assert.equal(contenu[0].type, 'image');
    assert.equal(contenu[0].source.data, 'QUJD');
    assert.equal(contenu[1].type, 'text');
  });
});

describe('historique et mise en forme', () => {
  it('fusionne les tours consécutifs et signale les messages du responsable', () => {
    const m = versMessagesApi(
      [
        { role: 'client', texte: 'Bonjour', date: 1 },
        { role: 'client', texte: 'Je veux un site', date: 2 },
        { role: 'humain', texte: 'Je vous appelle demain', date: 3 },
      ],
      'Isidore',
    );
    assert.deepEqual(m, [
      { role: 'user', content: 'Bonjour\n\nJe veux un site' },
      { role: 'assistant', content: '(Message écrit par Isidore lui-même) Je vous appelle demain' },
    ]);
  });

  it('adapte le gras et les liens au canal', () => {
    assert.equal(adapterFormat('Un **logo** [ici](https://x.bj)', 'whatsapp'), 'Un *logo* ici : https://x.bj');
    assert.equal(adapterFormat('Un **logo** et _vite_', 'messenger'), 'Un logo et vite');
  });
});

describe('consignes', () => {
  const c = construireConsignes('Isidore');
  it('reprennent les informations du site et les règles de la marque', () => {
    assert.match(c, /01 54 88 88 81/);
    assert.match(c, /bidoss-paraiso\.pages\.dev/);
    assert.match(c, /Fiche Google/);
    assert.match(c, /Ne donne jamais de prix/);
    assert.match(c, /Dixtri Textile/);
  });
  it('sont identiques à chaque appel (condition du cache)', () => {
    assert.equal(construireConsignes('Isidore'), c);
    assert.doesNotMatch(c, /2026|\d{1,2}:\d{2}/, 'aucune date ni heure dans les consignes');
  });
  it('correspondent aux outils déclarés', () => {
    for (const outil of OUTILS) assert.match(c, new RegExp(outil.name));
  });
});
