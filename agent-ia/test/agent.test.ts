import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adapterFormat, faireRepondre, OUTILS, versMessagesApi, type OptionsAgent } from '../src/agent.ts';
import { construireConsignes } from '../src/consignes.ts';
import { fauxClaude, reponseClaude } from './aides.ts';

const base = (sur: Partial<OptionsAgent> & Pick<OptionsAgent, 'appelClaude'>): OptionsAgent => ({
  consignes: 'CONSIGNES',
  modele: 'claude-sonnet-5-6',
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
    assert.equal(p.model, 'claude-sonnet-5-6');
    assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(p.fallbacks, 'default');
    assert.deepEqual(p.output_config, { effort: 'low' });
    assert.equal('thinking' in p, false, 'réflexion toujours active : pas de paramètre thinking');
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

  it("n'envoie pas de repli côté serveur à Haiku 5.5, qui n'en a pas", async () => {
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Bonjour !' }])]);
    await faireRepondre(base({ appelClaude: claude.appel, modele: 'claude-haiku-5-5' }));
    const p = claude.requetes[0]!;
    assert.equal(p.model, 'claude-haiku-5-5');
    assert.equal('betas' in p, false);
    assert.equal('fallbacks' in p, false);
  });

  it('jette une réponse hors schéma sans exécuter ses outils, puis redemande', async () => {
    const appels: string[] = [];
    const claude = fauxClaude([
      reponseClaude([{ type: 'tool_use', id: 'toolu_x', name: 'enregistrer_prospect', input: { nom: 'Ko' } }], 'schema_enforcement_failed' as any),
      reponseClaude([{ type: 'text', text: 'Bonjour, que puis-je faire pour vous ?' }]),
    ]);
    const r = await faireRepondre(
      base({
        appelClaude: claude.appel,
        executerOutil: async (nom) => {
          appels.push(nom);
          return 'ok';
        },
      }),
    );
    assert.equal(r.reponse, 'Bonjour, que puis-je faire pour vous ?');
    assert.deepEqual(appels, [], "l'outil de la réponse jetée ne doit pas tourner");
    assert.equal(claude.requetes.length, 2);
    assert.deepEqual(claude.requetes[1]!.messages, claude.requetes[0]!.messages, 'même demande renvoyée');
  });

  it('lève une erreur après deux réponses hors schéma', async () => {
    const claude = fauxClaude([
      reponseClaude([], 'schema_enforcement_failed' as any),
      reponseClaude([], 'schema_enforcement_failed' as any),
    ]);
    await assert.rejects(faireRepondre(base({ appelClaude: claude.appel })), /schéma/);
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
      { role: 'assistant', content: "(Message écrit par un membre de l'équipe) Je vous appelle demain" },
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
    assert.match(c, /donner tout de suite le prix « à partir de » et le délai du bloc <catalogue>/);
    assert.match(c, /annonce ceux du bloc <catalogue> du contexte, tels qu'ils y sont écrits/);
    assert.match(c, /Ne cite jamais de prénom ni de nom de membre de l'équipe/);
    // Le prénom du responsable n'apparaît qu'une fois, dans la note qui interdit de le dire.
    assert.equal(c.split('Isidore').length - 1, 1);
    assert.match(c, /Dixtri Textile/);
    assert.match(c, /https:\/\/bidoss-paraiso\.pages\.dev\/#realisations/);
  });
  it('sont identiques à chaque appel (condition du cache)', () => {
    assert.equal(construireConsignes('Isidore'), c);
    assert.doesNotMatch(c, /2026|\d{1,2}:\d{2}/, 'aucune date ni heure dans les consignes');
  });
  it('correspondent aux outils déclarés', () => {
    for (const outil of OUTILS) assert.match(c, new RegExp(outil.name));
  });
});
