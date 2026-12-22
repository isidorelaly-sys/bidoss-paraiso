import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cookieConnexion, empreinte, lireChemin, lireCookie, pageConversation, pageListe } from '../src/boite.ts';
import {
  BLOCAGE_MS,
  connexionBloquee,
  CONSERVATION_MS,
  effacerEchecsConnexion,
  ECHECS_MAX,
  indexerConversation,
  listerConversations,
  listerProspects,
  noterEchecConnexion,
  oublierClient,
} from '../src/registre.ts';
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
    assert.deepEqual((await listerConversations(s, 200, 100)).map((c) => c.idClient), ['1', '2']);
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

  it('bloque une adresse après trop de mots de passe faux, puis la libère', async () => {
    const s = new StockageMemoire();
    for (let i = 0; i < ECHECS_MAX - 1; i++) await noterEchecConnexion(s, '1.2.3.4', MAINTENANT);
    assert.equal(await connexionBloquee(s, '1.2.3.4', MAINTENANT), false);
    await noterEchecConnexion(s, '1.2.3.4', MAINTENANT);
    assert.equal(await connexionBloquee(s, '1.2.3.4', MAINTENANT), true);
    assert.equal(await connexionBloquee(s, '5.6.7.8', MAINTENANT), false, 'les autres adresses ne sont pas touchées');
    assert.equal(await connexionBloquee(s, '1.2.3.4', MAINTENANT + BLOCAGE_MS), false, 'débloquée après 15 minutes');
    await effacerEchecsConnexion(s, '1.2.3.4');
    assert.equal(await connexionBloquee(s, '1.2.3.4', MAINTENANT), false);
  });

  it('supprime les conversations et fiches de plus de 3 ans', async () => {
    const s = new StockageMemoire();
    const vieux = MAINTENANT - CONSERVATION_MS - 1;
    await indexerConversation(s, { canal: 'whatsapp', idClient: 'ancien', majLe: vieux });
    await indexerConversation(s, { canal: 'whatsapp', idClient: 'recent', majLe: MAINTENANT });
    await s.put('prospect:whatsapp:ancien', { canal: 'whatsapp', idClient: 'ancien', date: vieux, services: [] });
    assert.deepEqual((await listerConversations(s, 200, MAINTENANT)).map((c) => c.idClient), ['recent']);
    assert.deepEqual(await listerProspects(s, 500, MAINTENANT), []);
    assert.equal(await s.get('conv:whatsapp:ancien'), undefined);
  });

  it('oublie un client sur demande', async () => {
    const s = new StockageMemoire();
    await indexerConversation(s, { canal: 'whatsapp', idClient: 'x', majLe: MAINTENANT });
    await s.put('prospect:whatsapp:x', { idClient: 'x' });
    await oublierClient(s, 'whatsapp', 'x');
    assert.equal(s.donnees.size, 0);
  });
});

describe('connexion WhatsApp', () => {
  it('dit si le 54 est débranché et propose le rebranchement', async () => {
    const { pageConnexionWhatsApp } = await import('../src/boite.ts');
    const off = await pageConnexionWhatsApp({ ok: false, numero: '+229 54 88 88 81', statut: 'CONNECTED', plateforme: 'NOT_APPLICABLE', abonne: true }).text();
    assert.match(off, /Débranché\./);
    assert.match(off, /name="pin"/);
    const on = await pageConnexionWhatsApp({ ok: true, numero: '+229 54 88 88 81', statut: 'CONNECTED', plateforme: 'CLOUD_API', abonne: true }).text();
    assert.match(on, /Branché\./);
  });
  it('refuse un code PIN mal formé sans appeler Meta', async () => {
    const { rebrancher } = await import('../src/connexion.ts');
    const r = await rebrancher({ graph: 'https://graph.facebook.com/v24.0', whatsappToken: 'x', whatsappNumeroId: '1' }, '2', '12ab');
    assert.equal(r.ok, false);
  });
});
