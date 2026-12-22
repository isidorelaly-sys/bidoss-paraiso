import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { pageRendezVous } from '../src/boite.ts';
import { annulerRendezVous, ecrireDisponibilites, lireDisponibilites, listerRendezVous, reserverRendezVous } from '../src/registre.ts';
import { codeCreneau, creneauxLibres, dateLisible, decrireAgenda, disponibilitesParDefaut, fichierIcs, lireCodeCreneau, lireFormulaireDispo } from '../src/rendezvous.ts';
import { Traitement } from '../src/traitement.ts';
import type { MessageEntrant } from '../src/types.ts';
import { dependancesTest, fauxClaude, fauxMeta, reponseClaude, StockageMemoire } from './aides.ts';

const LUNDI_8H = Date.parse('2026-12-21T07:00:00Z'); // lundi 21 décembre, 8 h au Bénin
const base = { canal: 'whatsapp' as const, idClient: '22901020304', nom: 'Kofi', entreprise: 'Chez Kofi', telephone: '+22901020304', objet: 'Site vitrine' };

let meta: ReturnType<typeof fauxMeta>;
afterEach(() => meta?.restaurer());

describe('prise de rendez-vous', () => {
  it('propose des créneaux dans les horaires, après le délai minimal, sans le dimanche', () => {
    const d = disponibilitesParDefaut();
    const libres = creneauxLibres(d, [], LUNDI_8H, 300);
    assert.equal(dateLisible(libres[0]!), 'lundi 21 décembre à 11:00', '8 h + 3 h de délai');
    assert.ok(libres.every((t) => new Date(t + 3600_000).getUTCDay() !== 0));
    const samedi = libres.filter((t) => new Date(t + 3600_000).getUTCDay() === 6).map(dateLisible);
    assert.deepEqual(samedi.slice(0, 1), ['samedi 26 décembre à 09:00']);
    assert.ok(!samedi.includes('samedi 26 décembre à 12:00'), 'le samedi ferme à 12 h');
    assert.equal(lireCodeCreneau(codeCreneau(libres[3]!)), libres[3]);
  });

  it('réserve, refuse un créneau pris ou hors horaires, annule', async () => {
    const s = new StockageMemoire();
    const debut = Date.parse('2026-12-22T09:00:00Z'); // mardi 10 h
    const r1 = await reserverRendezVous(s, { ...base, debut }, LUNDI_8H);
    assert.ok(r1.ok);
    const r2 = await reserverRendezVous(s, { ...base, idClient: '229019999', debut }, LUNDI_8H);
    assert.equal(r2.ok, false, 'déjà pris');
    assert.ok(!r2.ok && !r2.libres.includes(debut));
    const r3 = await reserverRendezVous(s, { ...base, debut: Date.parse('2026-12-22T21:00:00Z') }, LUNDI_8H);
    assert.equal(r3.ok, false, '22 h : hors horaires');
    assert.equal((await listerRendezVous(s, LUNDI_8H)).length, 1);
    const annules = await annulerRendezVous(s, { canal: 'whatsapp', idClient: base.idClient }, LUNDI_8H);
    assert.equal(annules.length, 1);
    assert.equal((await listerRendezVous(s, LUNDI_8H)).length, 0);
    assert.ok((await reserverRendezVous(s, { ...base, debut }, LUNDI_8H)).ok, 'le créneau est de nouveau libre');
  });

  it('lit les disponibilités saisies et peut couper la prise de rendez-vous', async () => {
    const f = new FormData();
    f.set('j1:ouvert', 'oui');
    f.set('j1:debut', '10:00');
    f.set('j1:fin', '12:00');
    f.set('duree', '60');
    f.set('delai', '0');
    const d = lireFormulaireDispo(f, LUNDI_8H);
    assert.equal(d.actif, false);
    assert.deepEqual(d.jours[1], { debut: '10:00', fin: '12:00' });
    assert.equal(d.jours[2], null);
    assert.deepEqual(creneauxLibres(d, [], LUNDI_8H), []);
    d.actif = true;
    assert.deepEqual(creneauxLibres(d, [], LUNDI_8H, 9).map(dateLisible), ['lundi 21 décembre à 10:00', 'lundi 21 décembre à 11:00', 'lundi 28 décembre à 10:00', 'lundi 28 décembre à 11:00']);
    const s = new StockageMemoire();
    await ecrireDisponibilites(s, d);
    assert.equal((await lireDisponibilites(s)).dureeMin, 60);
  });

  it('l’agent réserve avec l’outil, le responsable est prévenu', async () => {
    meta = fauxMeta();
    const d = disponibilitesParDefaut();
    const s = new StockageMemoire();
    const claude = fauxClaude([
      reponseClaude([{ type: 'tool_use', id: 'o1', name: 'reserver_rendez_vous', input: { creneau: '2026-12-22 10:00', nom: 'Kofi', entreprise: 'Chez Kofi', telephone: '', objet: 'Site vitrine' } }], 'tool_use'),
      reponseClaude([{ type: 'text', text: 'C’est noté pour mardi 22 décembre à 10:00 !' }]),
    ]);
    const t = dependancesTest({
      appelClaude: claude.appel,
      maintenant: () => LUNDI_8H,
      agenda: {
        bloc: async () => decrireAgenda(d, creneauxLibres(d, await listerRendezVous(s, LUNDI_8H), LUNDI_8H, 300), []),
        reserver: (r) => reserverRendezVous(s, r, LUNDI_8H),
        annuler: (canal, id) => annulerRendezVous(s, { canal, idClient: id }, LUNDI_8H),
        lienAgenda: 'https://agent/boite/rendez-vous',
      },
    });
    const tr = new Traitement(t.d);
    const m: MessageEntrant = { canal: 'whatsapp', idMessage: 'w1', idClient: base.idClient, nomProfil: 'Kofi', texte: 'Mardi 10 h, c’est bon', horodatage: 0 };
    await tr.recevoir(m);
    await tr.reveil();
    const agenda = JSON.stringify(claude.requetes[0]!.messages);
    assert.match(agenda, /- lundi 21 décembre \[2026-12-21\] : 11:00, 11:30,/);
    assert.match(agenda, /- mardi 22 décembre \[2026-12-22\] : 09:00, 09:30, 10:00,.* 16:30\\n/);
    assert.match(agenda, /- samedi 26 décembre \[2026-12-26\] : 09:00, 09:30, 10:00, 10:30, 11:00, 11:30\\n/);
    assert.doesNotMatch(agenda, /dimanche/);
    assert.match(JSON.stringify(claude.requetes[1]!.messages), /Rendez-vous réservé : mardi 22 décembre à 10:00/);
    assert.match(t.alertes.at(-1)!, /^Nouveau rendez-vous : mardi 22 décembre à 10:00 \(30 min\)\nClient : Kofi · Chez Kofi\nObjet : Site vitrine\nTéléphone : \+22901020304/);
    assert.equal((await listerRendezVous(s, LUNDI_8H)).length, 1);
  });

  it('la page Agenda liste les rendez-vous et le fichier calendrier est valide', async () => {
    const s = new StockageMemoire();
    const r = await reserverRendezVous(s, { ...base, nom: '<Kofi>', debut: Date.parse('2026-12-22T09:00:00Z') }, LUNDI_8H);
    assert.ok(r.ok);
    const html = await pageRendezVous(disponibilitesParDefaut(), await listerRendezVous(s, LUNDI_8H), LUNDI_8H).text();
    assert.match(html, /&lt;Kofi&gt; · Chez Kofi/);
    assert.match(html, /<b>22<\/b>déc\.<br>10:00/);
    assert.match(html, /href="tel:\+22901020304"/);
    const ics = fichierIcs(r.rdv, 'appel');
    assert.match(ics, /DTSTART:20261222T090000Z\r\nDTEND:20261222T093000Z/);
  });
});
