import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageAjoutCible } from '../src/boite.ts';
import { devinerSecteur, lireImport, lirePartage, messageApproche } from '../src/prospection.ts';
import { ajouterCibles, compterRequetesGoogle, listerCibles, requetesGoogleRestantes } from '../src/registre.ts';
import { chercherGoogle, ciblesRelance, lireGoogle } from '../src/sources.ts';
import { StockageMemoire } from './aides.ts';

const T = Date.parse('2026-12-22T10:00:00Z');
const JOUR = 86_400_000;

describe('sources de prospects', () => {
  it('devine le secteur d’après le nom', () => {
    assert.equal(devinerSecteur('Maquis Chez Rose'), 'restauration');
    assert.equal(devinerSecteur('Hôtel du Lac'), 'hebergement');
    assert.equal(devinerSecteur('Pharmacie de l’Étoile'), 'sante');
    assert.equal(devinerSecteur('Salon Belle Afrique'), 'commerce');
    assert.equal(devinerSecteur('Ets Agbodjan'), 'autre');
  });

  it('importe une liste collée, une entreprise par ligne', () => {
    const c = lireImport('Maquis Chez Rose ; 97 11 22 33 ; Fidjrossè\n\n  ;  \nPharmacie de l’Étoile\t01 66 44 22 11', T);
    assert.deepEqual(c.map((x) => [x.nom, x.telephone, x.lieu, x.secteur, x.source]), [
      ['Maquis Chez Rose', '2290197112233', 'Fidjrossè', 'restauration', 'manuel'],
      ['Pharmacie de l’Étoile', '2290166442211', 'Cotonou', 'sante', 'manuel'],
    ]);
    assert.notEqual(c[0]!.id, c[1]!.id);
  });

  it('lit un lieu partagé depuis Google Maps', () => {
    const p = lirePartage('', 'Restaurant Le Lagon\nRue 12.110, Cotonou\nhttps://maps.app.goo.gl/AbC123');
    assert.deepEqual(p, { nom: 'Restaurant Le Lagon', lieu: 'Rue 12.110, Cotonou', lien: 'https://maps.app.goo.gl/AbC123', telephone: '' });
    const html = pageAjoutCible({ ...p, source: 'partage' });
    return html.text().then((t) => {
      assert.match(t, /value="Restaurant Le Lagon"/);
      assert.match(t, /Reçue depuis Google Maps/);
    });
  });

  it('ne garde de Google que les lieux ouverts et sans site web', () => {
    const c = lireGoogle(
      [
        { id: 'A1', displayName: { text: 'Chez Mama' }, formattedAddress: 'Fidjrossè, Cotonou, Bénin', internationalPhoneNumber: '+229 97 00 00 01', googleMapsUri: 'https://maps.google.com/?cid=1' },
        { id: 'A2', displayName: { text: 'Avec site' }, websiteUri: 'https://exemple.bj' },
        { id: 'A3', displayName: { text: 'Fermé' }, businessStatus: 'CLOSED_PERMANENTLY' },
        { displayName: { text: 'Sans identifiant' } },
      ],
      'restauration',
      T,
    );
    assert.deepEqual(c.map((x) => [x.id, x.telephone, x.lieu, x.source, x.lien]), [
      ['gA1', '2290197000001', 'Fidjrossè, Cotonou', 'google', 'https://maps.google.com/?cid=1'],
    ]);
  });

  it('ne dépasse jamais le nombre de requêtes Google autorisé et garde le décompte en cas d’erreur', async () => {
    const original = globalThis.fetch;
    let appels = 0;
    globalThis.fetch = (async () => {
      appels++;
      if (appels === 3) return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 });
      return Response.json({ places: [{ id: `P${appels}`, displayName: { text: `Lieu ${appels}` } }], nextPageToken: 'suite' });
    }) as typeof fetch;
    try {
      const limite = await chercherGoogle('CLE', 2, T);
      assert.equal(limite.requetes, 2);
      assert.equal(limite.cibles.length, 2);
      assert.equal(limite.erreur, undefined);
      appels = 0;
      const erreur = await chercherGoogle('CLE', 10, T);
      assert.equal(erreur.requetes, 3);
      assert.match(erreur.erreur!, /API key not valid/);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('compte les requêtes Google du mois', async () => {
    const s = new StockageMemoire();
    assert.equal(await requetesGoogleRestantes(s, 800, T), 800);
    await compterRequetesGoogle(s, 42, T);
    assert.equal(await requetesGoogleRestantes(s, 800, T), 758);
    assert.equal(await requetesGoogleRestantes(s, 800, Date.parse('2027-01-02T00:00:00Z')), 800, 'remis à zéro le mois suivant');
  });

  it('propose de relancer les contacts silencieux depuis 3 à 45 jours, avec un message personnel', () => {
    const conv = (id: string, joursSilence: number, sur = {}) => ({ canal: 'whatsapp' as const, idClient: id, nomProfil: 'Awa Houngbo', majLe: T - joursSilence * JOUR, ...sur });
    const cibles = ciblesRelance(
      [conv('22997000001', 5), conv('22997000002', 1), conv('22997000003', 60), conv('22961201852', 5), conv('123', 5, { canal: 'messenger' })],
      [{ canal: 'whatsapp', idClient: '22997000001', nom: 'Awa', entreprise: 'Resto Awa', activite: 'restaurant', ville: 'Calavi', services: ['site_web'], aDejaUnLogo: 'oui', resume: 'Veut un site', date: T, creeLe: T } as never],
      'Isidore',
      '22961201852',
      T,
    );
    assert.deepEqual(cibles.map((c) => [c.id, c.telephone, c.source, c.lieu]), [['r22997000001', '2290197000001', 'relance', 'Calavi']]);
    const m = messageApproche(cibles[0]!, 'Isidore');
    assert.match(m, /^Bonjour Awa, ici l’équipe commerciale de BIDOSS PARAISO/);
    assert.match(m, /au sujet de votre site web/);
  });

  it('reconnaît une même entreprise venue de deux sources grâce au téléphone', async () => {
    const s = new StockageMemoire();
    const [a] = lireImport('Maquis Rose ; 97 11 22 33', T);
    const [b] = lireGoogle([{ id: 'X', displayName: { text: 'Maquis Chez Rose' }, nationalPhoneNumber: '01 97 11 22 33' }], 'restauration', T);
    assert.deepEqual(await ajouterCibles(s, [a!], T), { nouvelles: 1, total: 1 });
    assert.deepEqual(await ajouterCibles(s, [b!], T), { nouvelles: 0, total: 1 });
    assert.equal((await listerCibles(s)).cibles[0]!.nom, 'Maquis Rose');
  });
});

describe('feu vert (tournée de prospection)', () => {
  it('ne propose que les cibles à contacter qui ont un numéro, sans pouvoir casser la page', async () => {
    const { pageTournee } = await import('../src/boite.ts');
    const [a, b, c] = lireImport('</script><b>Piège ; 97 00 00 01\nSans numéro\nDéjà fait ; 97 00 00 02', T);
    c!.statut = 'contacte';
    const html = await pageTournee([a!, b!, c!], 'Isidore').text();
    assert.doesNotMatch(html, /<\/script><b>/);
    assert.match(html, /\\u003c\/script>\\u003cb>Piège/);
    assert.match(html, /"tel":"2290197000001"/);
    assert.doesNotMatch(html, /2290197000002/);
    assert.match(html, /Ouvrir dans WhatsApp Business/);
  });

  it('indique quand il n’y a plus personne à contacter', async () => {
    const { pageTournee } = await import('../src/boite.ts');
    assert.match(await pageTournee([], 'Isidore').text(), /Aucune cible à contacter/);
  });
});

describe('vérification des numéros WhatsApp', () => {
  it('distingue les lignes fixes des mobiles', async () => {
    const { typeLigne, whatsappPossible } = await import('../src/prospection.ts');
    assert.equal(typeLigne('2290121308440'), 'fixe');
    assert.equal(typeLigne('2290197978771'), 'mobile');
    assert.equal(typeLigne('2290161201852'), 'mobile');
    assert.equal(typeLigne(''), '');
    assert.equal(whatsappPossible({ telephone: '2290197978771' }), true);
    assert.equal(whatsappPossible({ telephone: '2290121308440' }), false);
    assert.equal(whatsappPossible({ telephone: '2290197978771', whatsapp: false }), false);
    assert.equal(whatsappPossible({ telephone: '' }), false);
  });

  it('le Feu vert écarte les fixes et les numéros sans WhatsApp, la liste propose d’appeler', async () => {
    const { pageTournee, pageProspection } = await import('../src/boite.ts');
    const [mobile, fixe, sansWa] = lireImport('Mobile ; 97 00 00 01\nFixe ; 21 30 84 40\nSans WA ; 96 00 00 03', T);
    sansWa!.whatsapp = false;
    const tournee = await pageTournee([mobile!, fixe!, sansWa!], 'Isidore').text();
    assert.match(tournee, /2290197000001/);
    assert.doesNotMatch(tournee, /2290121308440/);
    assert.doesNotMatch(tournee, /2290196000003/);
    assert.match(tournee, /Pas de WhatsApp/);
    const liste = await pageProspection([mobile!, fixe!, sansWa!], T, 'Isidore').text();
    assert.match(liste, /Ligne fixe : appeler/);
    assert.match(liste, /<span class="pas-wa">Pas de WhatsApp<\/span>/);
    assert.equal((liste.match(/\/ecrire"/g) ?? []).length, 1, 'un seul bouton Écrire, pour le mobile');
  });
});

describe('réponse d’un prospect', () => {
  it('retrouve la cible par son numéro et la passe en « A répondu » une seule fois', async () => {
    const { ciblePourTelephone } = await import('../src/registre.ts');
    const s = new StockageMemoire();
    const [a] = lireImport('Hôtel du Lac ; 97 00 00 01', T);
    a!.statut = 'contacte';
    await ajouterCibles(s, [a!], T);
    const r1 = await ciblePourTelephone(s, '2290197000001', T);
    assert.equal(r1?.nouvelle, true);
    assert.equal(r1?.cible.statut, 'a_repondu');
    const r2 = await ciblePourTelephone(s, '2290197000001', T);
    assert.equal(r2?.nouvelle, false);
    assert.equal(await ciblePourTelephone(s, '2290199999999', T), null);
  });

});

describe('Prospection sur une grande liste', () => {
  it('filtre et découpe en pages de 40, avec les compteurs de toute la liste', async () => {
    const { filtrerCibles, pageProspection, CIBLES_PAR_PAGE } = await import('../src/boite.ts');
    const lignes = Array.from({ length: 95 }, (_, i) => `Maquis ${i} ; 97 ${String(100000 + i).slice(0, 2)} ${String(100000 + i).slice(2, 4)} ${String(100000 + i).slice(4, 6)}`);
    const toutes = lireImport(lignes.join('\n') + '\nPharmacie Fixe ; 21 30 84 40', T);
    toutes[0]!.statut = 'client';
    const p1 = filtrerCibles(toutes, {});
    assert.equal(p1.cibles.length, CIBLES_PAR_PAGE);
    assert.equal(p1.pages, 3);
    assert.equal(p1.comptes.client, 1);
    const p3 = filtrerCibles(toutes, { page: 3 });
    assert.equal(p3.cibles.length, 96 - 2 * CIBLES_PAR_PAGE);
    assert.equal(filtrerCibles(toutes, { tel: 'oui' }).filtrees, 1, 'seule la ligne fixe');
    assert.equal(filtrerCibles(toutes, { q: 'maquis 4' }).filtrees, 11);
    const html = await pageProspection(p1, T, 'Isidore', undefined, '', {}).text();
    assert.match(html, /96 cibles · page 1 sur 3/);
    assert.match(html, /href="\/boite\/prospection\?page=2">Suivantes/);
    assert.equal((html.match(/class="cible"/g) ?? []).length, CIBLES_PAR_PAGE);
  });
});
