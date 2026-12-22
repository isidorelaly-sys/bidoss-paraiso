import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { finDeDiscussion, heureRelance, Traitement } from '../src/traitement.ts';
import type { EtatConversation, MessageEntrant } from '../src/types.ts';
import { dependancesTest, fauxClaude, fauxMeta, reponseClaude } from './aides.ts';

const CLIENT = '22901020304';
const H = 3600_000;
const msg = (id: string, texte: string): MessageEntrant => ({ canal: 'whatsapp', idMessage: id, idClient: CLIENT, nomProfil: 'Kofi', texte, horodatage: 0 });
const panneCredit = () => Object.assign(new Error('Your credit balance is too low'), { status: 400, type: 'invalid_request_error' });

let meta: ReturnType<typeof fauxMeta>;
afterEach(() => meta?.restaurer());

describe('relance automatique', () => {
  it('part 3 h après, entre 8 h et 20 h au Bénin, et jamais après la fenêtre de 24 h', () => {
    const midi = Date.parse('2026-12-22T11:00:00Z'); // 12 h au Bénin
    assert.equal(heureRelance(midi, midi, 3 * H), midi + 3 * H);
    const soir = Date.parse('2026-12-22T17:00:00Z'); // 18 h : 21 h tomberait la nuit
    assert.equal(heureRelance(soir, soir, 3 * H), Date.parse('2026-12-23T07:30:00Z'));
    const nuit = Date.parse('2026-12-22T22:00:00Z'); // 23 h : 8 h 30 le lendemain, 9 h 30 après
    assert.equal(heureRelance(nuit, nuit, 3 * H), Date.parse('2026-12-23T07:30:00Z'));
    const tot = Date.parse('2026-12-22T06:30:00Z'); // 7 h 30 : 10 h 30, en journée
    assert.equal(heureRelance(tot, tot, 3 * H), tot + 3 * H);
    // Le client a écrit il y a 22 h : la relance sortirait de la fenêtre.
    assert.equal(heureRelance(soir - 22 * H, soir, 3 * H), null);
  });

  it('reconnaît une discussion close', () => {
    for (const t of ['Merci', 'ok merci 🙏', 'Non merci, pas intéressé', 'Je vais réfléchir', 'Bonne soirée']) assert.ok(finDeDiscussion(t), t);
    for (const t of ['Merci, combien pour un logo ?', 'Je veux un site', 'ok pour le devis']) assert.ok(!finDeDiscussion(t), t);
  });

  it('relance une seule fois un client silencieux, avec un texte rédigé par Claude', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([
      reponseClaude([{ type: 'text', text: 'Un logo est à partir de 5 000 F. On commence ?' }]),
      reponseClaude([{ type: 'text', text: 'Bonjour Kofi ! Avez-vous pu réfléchir à votre logo ? Je vous prépare le devis ?' }]),
    ]);
    const t = dependancesTest({ appelClaude: claude.appel, relanceApresMs: 3 * H });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Je veux un logo'));
    await tr.reveil();
    const prevue = await tr.relancePrevue();
    assert.equal(prevue, Date.parse('2026-12-22T07:30:00Z'), '18 h + 3 h = la nuit : reportée à 8 h 30');

    assert.equal(await tr.relancer(), false, 'pas encore l’heure');
    t.avancer(prevue! - Date.parse('2026-12-21T17:00:00Z'));
    assert.equal(await tr.relancer(), true);
    assert.equal(await tr.relancer(), false, 'une seule relance');
    assert.match(JSON.stringify(claude.requetes[1]!.messages), /Relance automatique/);
    assert.equal(meta.envois().at(-1)!.texte, 'Bonjour Kofi ! Avez-vous pu réfléchir à votre logo ? Je vous prépare le devis ?');
    const etat = (await t.stockage.get<EtatConversation>('etat'))!;
    assert.deepEqual(etat.tours.map((x) => x.role), ['client', 'agent', 'agent'], 'la consigne de relance n’est pas gardée comme message du client');
  });

  it('ne relance pas si le client a répondu, s’il a clos la discussion ou si Claude juge inutile', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([
      reponseClaude([{ type: 'text', text: 'Avec plaisir !' }]),
      reponseClaude([{ type: 'text', text: 'Très bien.' }]),
      reponseClaude([{ type: 'text', text: 'PAS_DE_RELANCE' }]),
    ]);
    const t = dependancesTest({ appelClaude: claude.appel, relanceApresMs: 3 * H });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Merci beaucoup'));
    await tr.reveil();
    assert.equal(await tr.relancePrevue(), null, 'discussion close');

    await tr.recevoir(msg('w2', 'Et pour un site ?'));
    await tr.reveil();
    assert.ok(await tr.relancePrevue());
    t.avancer(20 * H);
    assert.equal(await tr.relancer(), false, 'Claude a répondu PAS_DE_RELANCE');
    assert.equal(meta.envois().length, 2);
  });

  it('sans crédit Claude, envoie un message type sans prix', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Bonjour !' }]), panneCredit()]);
    const t = dependancesTest({ appelClaude: claude.appel, relanceApresMs: 3 * H });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Bonjour, je veux une page Facebook'));
    await tr.reveil();
    t.avancer(20 * H);
    assert.equal(await tr.relancer(), true);
    assert.match(meta.envois().at(-1)!.texte, /^Bonjour Kofi ! Je reviens vers vous au sujet de votre projet/);
    assert.doesNotMatch(meta.envois().at(-1)!.texte, /\d/);
  });

  it('se tait si un humain a pris la main ou si la relance est désactivée', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Bonjour !' }]), reponseClaude([{ type: 'text', text: 'Bonjour !' }])]);
    const t = dependancesTest({ appelClaude: claude.appel, relanceApresMs: 3 * H });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Je veux un logo'));
    await tr.reveil();
    await tr.pause('whatsapp', CLIENT);
    t.avancer(20 * H);
    assert.equal(await tr.relancer(), false);

    const t2 = dependancesTest({ appelClaude: claude.appel });
    const tr2 = new Traitement(t2.d);
    await tr2.recevoir(msg('w9', 'Je veux un logo'));
    await tr2.reveil();
    assert.equal(await tr2.relancePrevue(), null);
  });
});
