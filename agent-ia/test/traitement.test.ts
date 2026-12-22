import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { executerCommande, lireReference, type Pilotage } from '../src/commandes.ts';
import { ajouterProspect, garderAlerte, listerProspects, viderAlertes } from '../src/registre.ts';
import { estCreditEpuise, Traitement } from '../src/traitement.ts';
import type { EtatConversation, MessageEntrant, Prospect } from '../src/types.ts';
import { dependancesTest, fauxClaude, fauxMeta, reponseClaude, StockageMemoire } from './aides.ts';

const CLIENT = '22901020304';
const msg = (id: string, texte: string, sur: Partial<MessageEntrant> = {}): MessageEntrant => ({
  canal: 'whatsapp',
  idMessage: id,
  idClient: CLIENT,
  nomProfil: 'Kofi',
  texte,
  horodatage: 0,
  ...sur,
});

let meta: ReturnType<typeof fauxMeta>;
afterEach(() => meta?.restaurer());

describe("conversation d'un client", () => {
  it('regroupe les messages envoyés d’affilée et répond une seule fois', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Bonjour Kofi ! Avec plaisir pour votre logo.' }])]);
    const t = dependancesTest({ appelClaude: claude.appel });
    const tr = new Traitement(t.d);

    assert.equal(await tr.recevoir(msg('w1', 'Bonjour')), 'en_attente');
    assert.equal(await tr.recevoir(msg('w2', 'je veux un logo')), 'en_attente');
    assert.equal(await tr.recevoir(msg('w2', 'je veux un logo')), 'doublon');
    assert.equal(await tr.recevoir(msg('w3', 'pour mon resto')), 'en_attente');
    assert.deepEqual(t.reveils, [2500, 2500, 2500]);

    await tr.reveil();
    await tr.reveil(); // un second réveil sans nouveau message ne fait rien
    assert.equal(claude.requetes.length, 1);
    const dernierClient = claude.requetes[0]!.messages.at(-2)!.content as any[];
    assert.equal(dernierClient.at(-1).text, 'Bonjour\nje veux un logo\npour mon resto');
    assert.deepEqual(meta.envois(), [{ a: CLIENT, texte: 'Bonjour Kofi ! Avec plaisir pour votre logo.' }]);

    const etat = (await t.stockage.get<EtatConversation>('etat'))!;
    assert.deepEqual(etat.tours.map((x) => x.role), ['client', 'agent']);
    assert.equal(etat.nomProfil, 'Kofi');
  });

  it("enregistre un prospect et prévient le responsable, sans alerte en double", async () => {
    meta = fauxMeta();
    const claude = fauxClaude([
      reponseClaude([{ type: 'tool_use', id: 't1', name: 'enregistrer_prospect', input: { nom: 'Kofi', entreprise: 'Chez Kofi', activite: 'restaurant', ville: 'Cotonou', services: ['logo', 'fiche_google'], a_deja_un_logo: 'non', resume: 'Logo et fiche Google pour un maquis.' } }], 'tool_use'),
      reponseClaude([{ type: 'text', text: 'Merci Kofi, c’est noté.' }]),
      reponseClaude([{ type: 'tool_use', id: 't2', name: 'prevenir_responsable', input: { raison: 'devis_ou_prix', resume: 'Veut le prix.' } }], 'tool_use'),
      reponseClaude([{ type: 'text', text: 'Isidore va vous répondre.' }]),
      reponseClaude([{ type: 'tool_use', id: 't3', name: 'prevenir_responsable', input: { raison: 'devis_ou_prix', resume: 'Insiste.' } }], 'tool_use'),
      reponseClaude([{ type: 'text', text: 'Isidore est déjà prévenu.' }]),
    ]);
    const t = dependancesTest({ appelClaude: claude.appel });
    const tr = new Traitement(t.d);

    await tr.recevoir(msg('w1', 'Je suis Kofi, je veux un logo et une fiche Google pour mon maquis Chez Kofi à Cotonou'));
    await tr.reveil();
    assert.equal(t.prospects.length, 1);
    assert.equal(t.prospects[0]!.entreprise, 'Chez Kofi');
    assert.match(t.alertes[0]!, /Nouveau prospect \(WhatsApp\)/);
    assert.match(t.alertes[0]!, /https:\/\/wa\.me\/22901020304/);
    assert.match(t.alertes[0]!, /#dire 22901020304/);

    await tr.recevoir(msg('w2', 'Combien ça coûte ?'));
    await tr.reveil();
    assert.match(t.alertes[1]!, /Un client attend votre réponse/);

    t.avancer(30 * 60 * 1000);
    await tr.recevoir(msg('w3', 'Alors, combien ?'));
    await tr.reveil();
    assert.equal(t.alertes.length, 2, 'pas de deuxième alerte en moins de 2 h');
    const resultat = (claude.requetes[5]!.messages.at(-1)!.content as any[])[0].content;
    assert.match(resultat, /déjà été prévenu/);
    // Le contexte du tour suivant indique que le prospect et le responsable sont déjà connus
    assert.match(String(claude.requetes[4]!.messages.at(-1)!.content), /Prospect déjà enregistré : oui/);
  });

  it('montre les images à Claude mais ne garde que leur mention dans l’historique', async () => {
    meta = fauxMeta({ medias: { MEDIA1: { mime: 'image/jpeg', octets: new Uint8Array([1, 2, 3]) } } });
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Merci pour ce logo.' }])]);
    const t = dependancesTest({ appelClaude: claude.appel });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Voici mon logo', { pieces: [{ genre: 'image', idMedia: 'MEDIA1', mime: 'image/jpeg' }] }));
    await tr.reveil();

    const contenu = claude.requetes[0]!.messages.at(-2)!.content as any[];
    assert.deepEqual(contenu[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AQID' } });
    assert.ok(meta.appels.some((a) => a.url.endsWith('/MEDIA1') && a.entetes.authorization === 'Bearer JETON_WA'));
    const etat = (await t.stockage.get<EtatConversation>('etat'))!;
    assert.match(etat.tours[0]!.texte, /a envoyé une image/);
    assert.doesNotMatch(etat.tours[0]!.texte, /AQID/);
  });

  it('demande gentiment d’écrire quand un vocal ne peut pas être écouté', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Pouvez-vous l’écrire ?' }])]);
    const t = dependancesTest({ appelClaude: claude.appel });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', '', { texte: undefined as any, pieces: [{ genre: 'audio', idMedia: 'MEDIA9' }], nonLu: 'un message vocal' }));
    await tr.reveil();
    const texte = (claude.requetes[0]!.messages.at(-2)!.content as any[]).at(-1).text;
    assert.match(texte, /message vocal\. Tu ne peux pas l'ouvrir/);
  });

  it('utilise la transcription du vocal quand elle est disponible', async () => {
    meta = fauxMeta({ medias: { MEDIA9: { mime: 'audio/ogg', octets: new Uint8Array([9]) } } });
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Très bien.' }])]);
    const t = dependancesTest({ appelClaude: claude.appel, transcrire: async () => 'je veux un site pour mon école' });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', '', { texte: undefined as any, pieces: [{ genre: 'audio', idMedia: 'MEDIA9' }], nonLu: 'un message vocal' }));
    await tr.reveil();
    const texte = (claude.requetes[0]!.messages.at(-2)!.content as any[]).at(-1).text;
    assert.match(texte, /transcrit automatiquement.*je veux un site pour mon école/);
    assert.doesNotMatch(texte, /Tu ne peux pas/);
  });

  it("répond poliment et alerte le responsable si l'API ne répond pas", async () => {
    meta = fauxMeta();
    const claude = fauxClaude([new Error('Surcharge'), new Error('Surcharge')]);
    const t = dependancesTest({ appelClaude: claude.appel });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Bonjour'));
    await tr.reveil();
    assert.match(meta.envois()[0]!.texte, /Je regarde votre demande et je reviens vers vous ici même/);
    assert.match(t.alertes[0]!, /n'a pas pu répondre \(Surcharge\)/);
    await tr.recevoir(msg('w2', 'Allô ?'));
    await tr.reveil();
    assert.equal(t.alertes.length, 1, 'une seule alerte pour une panne qui dure');
  });

  it('fait répondre le secours gratuit quand le crédit Claude est épuisé', async () => {
    meta = fauxMeta();
    const panne = Object.assign(new Error('Your credit balance is too low'), { status: 402, type: 'billing_error' });
    const demandes: unknown[] = [];
    const t = dependancesTest({
      appelClaude: fauxClaude([panne]).appel,
      secours: async (d) => (demandes.push(d), 'Merci Kofi ! Isidore vous répond ici même.'),
    });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Je veux un logo'));
    await tr.reveil();
    assert.equal(meta.envois()[0]!.texte, 'Merci Kofi ! Isidore vous répond ici même.');
    assert.equal((demandes[0] as any).entree.texte, 'Je veux un logo');
    assert.match(t.alertes[0]!, /secours gratuit a répondu à Kofi/);
    assert.match(t.alertes[0]!, /crédit de l’API Claude épuisé/);
    assert.match(t.alertes[0]!, /Réponse envoyée : Merci Kofi/);
    assert.match(t.alertes[0]!, new RegExp(`#pause ${CLIENT}`));
    const etat = (await t.stockage.get<EtatConversation>('etat'))!;
    assert.deepEqual(etat.tours.map((x) => x.role), ['client', 'agent']);
  });

  it('envoie le message d’attente si le secours est écarté ou en panne', async () => {
    const panne = Object.assign(new Error('credit'), { status: 402 });
    for (const [secours, motif] of [
      [async () => '', /écartée/],
      [async () => Promise.reject(new Error('quota du jour atteint')), /secours gratuit indisponible \(quota du jour atteint\)/],
    ] as const) {
      meta = fauxMeta();
      const t = dependancesTest({ appelClaude: fauxClaude([panne]).appel, secours });
      const tr = new Traitement(t.d);
      await tr.recevoir(msg('w1', 'Bonjour'));
      await tr.reveil();
      assert.match(meta.envois()[0]!.texte, /Je regarde votre demande et je reviens vers vous ici même/);
      assert.match(t.alertes[0]!, motif);
      meta.restaurer();
    }
  });

  it("n'appelle pas le secours pour une autre panne que le crédit", async () => {
    meta = fauxMeta();
    let appele = false;
    const t = dependancesTest({
      appelClaude: fauxClaude([new Error('Surcharge'), new Error('Surcharge')]).appel,
      secours: async () => ((appele = true), 'non'),
    });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Bonjour'));
    await tr.reveil();
    assert.equal(appele, false);
    assert.match(meta.envois()[0]!.texte, /Je regarde votre demande et je reviens vers vous ici même/);
  });

  it('reconnaît le crédit épuisé annoncé par une erreur 400', () => {
    const panne = Object.assign(new Error('400 Your credit balance is too low to access the Anthropic API.'), { status: 400 });
    assert.equal(estCreditEpuise(panne), true);
    assert.equal(estCreditEpuise(Object.assign(new Error('max_tokens trop grand'), { status: 400 })), false);
  });

  it('passe aussi au secours gratuit quand la clé Claude est refusée', async () => {
    meta = fauxMeta();
    const panne = Object.assign(new Error('invalid x-api-key'), { status: 401, type: 'authentication_error' });
    let appele = false;
    const t = dependancesTest({
      appelClaude: fauxClaude([panne]).appel,
      secours: async () => {
        appele = true;
        return 'Bonjour ! Parlez-moi de votre projet de site.';
      },
    });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Bonjour'));
    await tr.reveil();
    assert.equal(appele, true);
    assert.equal(meta.envois()[0]!.texte, 'Bonjour ! Parlez-moi de votre projet de site.');
    assert.match(t.alertes[0]!, /clé API Claude refusée/);
  });

  it('dit clairement au responsable que le crédit Claude est épuisé', async () => {
    meta = fauxMeta();
    const panne = Object.assign(new Error('Your credit balance is too low'), { status: 402, type: 'billing_error' });
    const t = dependancesTest({ appelClaude: fauxClaude([panne]).appel });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Bonjour'));
    await tr.reveil();
    assert.match(meta.envois()[0]!.texte, /Je regarde votre demande et je reviens vers vous ici même/);
    assert.match(t.alertes[0]!, /crédit de l’API Claude épuisé/);
  });
});

describe('quand un humain reprend la main', () => {
  it("se tait après une réponse d'Isidore dans l'application, sans lui retransmettre les messages", async () => {
    meta = fauxMeta();
    const claude = fauxClaude([]);
    const t = dependancesTest({ appelClaude: claude.appel });
    const tr = new Traitement(t.d);
    await tr.echoHumain({ canal: 'messenger', idClient: '777', idMessage: 'm_h', texte: 'Bonjour, ici Isidore' });
    assert.equal(await tr.recevoir(msg('m_2', 'Merci !', { canal: 'messenger', idClient: '777' })), 'pause');
    assert.equal(claude.requetes.length, 0);
    assert.equal(t.alertes.length, 0);
    const etat = (await t.stockage.get<EtatConversation>('etat'))!;
    assert.deepEqual(etat.tours.map((x) => x.role), ['humain', 'client']);

    t.avancer(13 * 3600 * 1000); // la pause de 12 h est finie
    assert.equal(await tr.recevoir(msg('m_3', 'Vous êtes là ?', { canal: 'messenger', idClient: '777' })), 'en_attente');
  });

  it('#dire envoie le message au client, met l’agent en pause et transfère les réponses', async () => {
    meta = fauxMeta();
    const t = dependancesTest({ appelClaude: fauxClaude([]).appel });
    const tr = new Traitement(t.d);
    const r = await tr.messageDuResponsable('whatsapp', CLIENT, 'Bonjour Kofi, ici Isidore.');
    assert.match(r, /Envoyé/);
    assert.deepEqual(meta.envois(), [{ a: CLIENT, texte: 'Bonjour Kofi, ici Isidore.' }]);
    assert.equal(await tr.recevoir(msg('w9', 'Super, merci')), 'pause');
    assert.match(t.alertes[0]!, /Message de Kofi \(\+22901020304\)/);
    assert.match(t.alertes[0]!, /Super, merci/);
    assert.match(await tr.reprendre('whatsapp', CLIENT), /répond de nouveau/);
    assert.equal(await tr.recevoir(msg('w10', 'Et le logo ?')), 'en_attente');
  });

  it("exécute les commandes envoyées par le numéro du responsable", async () => {
    meta = fauxMeta();
    const commandes: string[] = [];
    const t = dependancesTest({
      appelClaude: fauxClaude([]).appel,
      commande: async (texte) => {
        commandes.push(texte);
        return 'OK';
      },
    });
    const tr = new Traitement(t.d);
    assert.equal(await tr.recevoir(msg('w1', '#aide', { idClient: '22990000000' })), 'commande');
    assert.deepEqual(commandes, ['#aide']);
    assert.deepEqual(meta.envois(), [{ a: '22990000000', texte: 'OK' }]);
    // un client qui écrit « #aide » est traité normalement
    assert.equal(await tr.recevoir(msg('w2', '#aide')), 'en_attente');
  });

  it('livre les alertes gardées dès que le responsable écrit, une seule fois', async () => {
    meta = fauxMeta();
    let enAttente = ['Nouveau prospect : Kofi', 'Un client attend : Awa'];
    const t = dependancesTest({
      appelClaude: fauxClaude([]).appel,
      recupererAlertes: async () => {
        const r = enAttente;
        enAttente = [];
        return r;
      },
      commande: async () => 'OK',
    });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'Bonjour', { idClient: CLIENT })); // un client : rien n'est livré
    assert.equal(t.alertes.length, 0);
    await tr.recevoir(msg('w2', '#prospects', { idClient: '22990000000' }));
    assert.equal(t.alertes.length, 1);
    assert.match(t.alertes[0]!, /pendant votre absence \(2\)/);
    assert.match(t.alertes[0]!, /Kofi[\s\S]*-----[\s\S]*Awa/);
    await tr.recevoir(msg('w3', '#aide', { idClient: '22990000000' }));
    assert.equal(t.alertes.length, 1, 'rien de plus à livrer');
  });

  it("transfère les messages au responsable quand l'agent est désactivé", async () => {
    meta = fauxMeta();
    const t = dependancesTest({ appelClaude: fauxClaude([]).appel, actif: false });
    const tr = new Traitement(t.d);
    assert.equal(await tr.recevoir(msg('w1', 'Bonjour')), 'inactif');
    assert.match(t.alertes[0]!, /agent désactivé/);
  });
});

describe('commandes du responsable', () => {
  const journal: string[] = [];
  const pilotage: Pilotage = {
    dire: async (c, id, texte) => (journal.push(`dire ${c} ${id} ${texte}`), 'envoyé'),
    pause: async (c, id) => (journal.push(`pause ${c} ${id}`), 'pause'),
    reprendre: async (c, id) => (journal.push(`reprendre ${c} ${id}`), 'repris'),
    derniersProspects: async () => [
      { canal: 'whatsapp', idClient: CLIENT, nom: 'Kofi', entreprise: 'Chez Kofi', activite: '', ville: '', services: ['logo'], aDejaUnLogo: 'non', resume: '', date: Date.parse('2026-12-21T17:00:00Z') } as Prospect,
    ],
  };

  it('lit les références WhatsApp et Messenger', () => {
    assert.deepEqual(lireReference('+22901020304'), { canal: 'whatsapp', idClient: CLIENT });
    assert.deepEqual(lireReference('m:123456789'), { canal: 'messenger', idClient: '123456789' });
    assert.equal(lireReference('Kofi'), null);
  });

  it('#dire garde les retours à la ligne du message', async () => {
    await executerCommande(`#dire ${CLIENT} Bonjour Kofi,\nvoici le devis.`, pilotage);
    assert.equal(journal.at(-1), `dire whatsapp ${CLIENT} Bonjour Kofi,\nvoici le devis.`);
  });

  it('#pause, #reprendre, #prospects et erreurs', async () => {
    assert.equal(await executerCommande('#pause m:123456789', pilotage), 'pause');
    assert.equal(await executerCommande(`#reprendre ${CLIENT}`, pilotage), 'repris');
    assert.match(await executerCommande('#prospects', pilotage), /Kofi \(Chez Kofi\) - logo - \+22901020304/);
    assert.match(await executerCommande('#dire Kofi bonjour', pilotage), /invalide/);
    assert.match(await executerCommande(`#dire ${CLIENT}`, pilotage), /Message vide/);
    assert.match(await executerCommande('#nimportequoi', pilotage), /Commande inconnue/);
  });
});

describe('alertes en attente', () => {
  it('garde au plus 50 alertes et les rend de la plus ancienne à la plus récente', async () => {
    const s = new StockageMemoire();
    for (let i = 1; i <= 52; i++) await garderAlerte(s, `alerte ${i}`, i);
    const alertes = await viderAlertes(s);
    assert.equal(alertes.length, 50);
    assert.equal(alertes[0], 'alerte 3');
    assert.equal(alertes.at(-1), 'alerte 52');
    assert.deepEqual(await viderAlertes(s), []);
  });
});

describe('fichier des prospects', () => {
  it('complète la fiche d’un même client et trie du plus récent au plus ancien', async () => {
    const s = new StockageMemoire();
    const p = (sur: Partial<Prospect>): Prospect => ({ canal: 'whatsapp', idClient: 'A', nom: '', entreprise: '', activite: '', ville: '', services: [], aDejaUnLogo: 'inconnu', resume: '', date: 1, ...sur });
    await ajouterProspect(s, p({ nom: 'Kofi', services: ['logo'], date: 1 }));
    await ajouterProspect(s, p({ idClient: 'B', nom: 'Awa', date: 2 }));
    await ajouterProspect(s, p({ ville: 'Cotonou', services: ['site_web'], aDejaUnLogo: 'non', date: 3 }));
    const liste = await listerProspects(s, 500, 10);
    assert.deepEqual(liste.map((x) => x.nom), ['Kofi', 'Awa']);
    assert.deepEqual(liste[0]!.services, ['logo', 'site_web']);
    assert.equal(liste[0]!.ville, 'Cotonou');
    assert.equal(liste[0]!.creeLe, 1);
  });
});

describe('quand un prospect contacté répond', () => {
  it('l’agent reçoit le contexte de la prospection, et le responsable est prévenu une seule fois', async () => {
    meta = fauxMeta();
    const claude = fauxClaude([reponseClaude([{ type: 'text', text: 'Merci pour votre retour !' }]), reponseClaude([{ type: 'text', text: 'Très bien.' }])]);
    let appels = 0;
    const t = dependancesTest({
      appelClaude: claude.appel,
      reponseProspection: async () => ({
        nouvelle: ++appels === 1,
        infos: { entreprise: 'Hôtel du Lac', metier: 'Hôtel', offre: 'un site web et une fiche Google', objectif: 'plus de réservations directes', argumentCle: 'Il y a au moins 3 autres hôtels à Akpakpa.' },
      }),
    });
    const tr = new Traitement(t.d);
    await tr.recevoir(msg('w1', 'OUI'));
    await tr.reveil();
    const systeme = JSON.stringify(claude.requetes[0]!.messages);
    assert.match(systeme, /Prospection : BIDOSS PARAISO a écrit à « Hôtel du Lac »/);
    assert.match(systeme, /un site web et une fiche Google/);
    assert.equal(t.alertes.filter((a) => a.startsWith('Un prospect a répondu')).length, 1);
    await tr.recevoir(msg('w2', 'Combien ça coûte ?'));
    await tr.reveil();
    assert.equal(t.alertes.filter((a) => a.startsWith('Un prospect a répondu')).length, 1, 'pas de deuxième alerte');
  });
});
