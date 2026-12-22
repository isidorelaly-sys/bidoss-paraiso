import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cookieConnexion, empreinte, lireChemin, lireCookie, pageConversation, pageListe } from '../src/boite.ts';
import { indexerConversation, listerConversations } from '../src/registre.ts';
import { Traitement } from '../src/traitement.ts';
import type { EtatConversation, ResumeConversation } from '../src/types.ts';
import { dependancesTest, fauxClaude, fauxMeta, StockageMemoire } from './aides.ts';

const MAINTENANT = Date.parse('2026-12-22T10:00:00Z');

describe('boîte de réception', () => {
  it('reconnaît les adresses de conversation et refuse les identifiants bizarres', () => {
    assert.deepEqual(lireChemin('/boite/c/whatsapp/22961201852'), { canal: 'whatsapp', idClient: '22961201852', action: '' });
    assert.deepEqual(lireChemin('/boite/c/messenger/123/envoyer'), { canal: 'messenger', idClient: '123', action: 'envoyer' });
    assert.equal(lireChemin('/boite/c/sms/123'), null);
    assert.equal(lireChemin('/boite/c/whatsapp/%3Cscript%3E'), null);
  });

  it('garde une empreinte du mot de passe dans le cookie, pas le mot de passe', async () => {
    const valeur = await empreinte('motdepasse-secret');
    assert.match(valeur, /^[0-9a-f]{64}$/);
    const cookie = cookieConnexion(valeur);
    assert.doesNotMatch(cookie, /motdepasse-secret/);
    assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
    const req = new Request('https://x/boite', { headers: { cookie: `autre=1; ${cookie.split(';')[0]}` } });
    assert.equal(lireCookie(req), valeur);
  });

  it('liste les conversations de la plus récente à la plus ancienne', async () => {
    const s = new StockageMemoire();
    const r = (id: string, majLe: number): ResumeConversation => ({ canal: 'whatsapp', idClient: id, majLe });
    await indexerConversation(s, r('1', 10));
    await indexerConversation(s, r('2', 30));
    await indexerConversation(s, r('1', 50));
    assert.deepEqual((await listerConversations(s)).map((c) => c.idClient), ['1', '2']);
  });

  it('met la liste à jour à chaque modification de conversation', async () => {
    const meta = fauxMeta();
    try {
      const resumes: ResumeConversation[] = [];
      const t = dependancesTest({ appelClaude: fauxClaude([]).appel, indexer: async (r) => void resumes.push(r) });
      const tr = new Traitement(t.d);
      await tr.messageDuResponsable('whatsapp', '22961201852', 'Bonjour, ici Isidore');
      const dernier = resumes.at(-1)!;
      assert.equal(dernier.idClient, '22961201852');
      assert.equal(dernier.dernier?.role, 'humain');
      assert.ok(dernier.pauseJusqua);
    } finally {
      meta.restaurer();
    }
  });

  it("échappe les textes et bloque l'envoi quand la fenêtre de 24 h est fermée", async () => {
    const etat: EtatConversation = {
      canal: 'whatsapp',
      idClient: '22961201852',
      nomProfil: '<b>Kofi</b>',
      tours: [{ role: 'client', texte: '<script>alert(1)</script>', date: MAINTENANT - 30 * 3600_000 }],
      creeLe: 0,
      majLe: 0,
    };
    const html = await pageConversation(etat, MAINTENANT).text();
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /&lt;b&gt;Kofi/);
    assert.match(html, /plus de 24 h/);
    assert.match(html, /<textarea[^>]*disabled/);
  });

  it('affiche le nom ou le numéro dans la liste', async () => {
    const html = await pageListe([{ canal: 'whatsapp', idClient: '22961201852', majLe: MAINTENANT }], MAINTENANT).text();
    assert.match(html, /\+22961201852/);
  });
});
