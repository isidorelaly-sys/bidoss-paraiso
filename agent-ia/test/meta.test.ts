import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { decouper, envoyerTexte, lireWebhook, numeroBeninA10Chiffres, signatureValide } from '../src/meta.ts';

const wa = (valeur: object, field = 'messages') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1111' }, ...valeur } }] }],
});

describe('signature des webhooks', () => {
  const corps = JSON.stringify({ object: 'page', entry: [] });
  const bonne = `sha256=${createHmac('sha256', 'secret').update(corps).digest('hex')}`;

  it('accepte une signature correcte', async () => {
    assert.equal(await signatureValide(corps, bonne, 'secret'), true);
  });
  it('refuse une signature fausse, absente ou un corps modifié', async () => {
    assert.equal(await signatureValide(corps, bonne, 'autre-secret'), false);
    assert.equal(await signatureValide(corps, null, 'secret'), false);
    assert.equal(await signatureValide(`${corps} `, bonne, 'secret'), false);
    assert.equal(await signatureValide(corps, bonne, ''), false);
  });
});

describe('lecture WhatsApp', () => {
  it('lit un texte avec le nom du profil', () => {
    const r = lireWebhook(
      wa({
        contacts: [{ profile: { name: 'Kofi' }, wa_id: '22901020304' }],
        messages: [{ from: '22901020304', id: 'wamid.1', timestamp: '1766336400', type: 'text', text: { body: 'Bonjour' } }],
      }),
    );
    assert.equal(r.messages.length, 1);
    assert.deepEqual(
      { ...r.messages[0], horodatage: 0 },
      { canal: 'whatsapp', idMessage: 'wamid.1', idClient: '22901020304', nomProfil: 'Kofi', texte: 'Bonjour', horodatage: 0 },
    );
  });

  it('lit image + légende, vocal, PDF, position ; ignore réactions et accusés', () => {
    const r = lireWebhook(
      wa({
        messages: [
          { from: '229', id: 'a', type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg', caption: 'Mon logo actuel' } },
          { from: '229', id: 'b', type: 'audio', audio: { id: 'MEDIA2', mime_type: 'audio/ogg', voice: true } },
          { from: '229', id: 'c', type: 'document', document: { id: 'MEDIA3', mime_type: 'application/pdf', filename: 'cahier.pdf' } },
          { from: '229', id: 'd', type: 'location', location: { latitude: 6.37, longitude: 2.39, name: 'Boutique', address: 'Cadjèhoun' } },
          { from: '229', id: 'e', type: 'reaction', reaction: { emoji: 'x', message_id: 'a' } },
          { from: '229', id: 'f', type: 'document', document: { id: 'MEDIA4', mime_type: 'application/zip', filename: 'x.zip' } },
        ],
        statuses: [{ id: 'wamid.ENVOYE', status: 'read' }],
      }),
    );
    const [image, vocal, pdf, position, zip] = r.messages;
    assert.equal(r.messages.length, 5);
    assert.deepEqual(image!.pieces, [{ genre: 'image', idMedia: 'MEDIA1', mime: 'image/jpeg' }]);
    assert.equal(image!.texte, 'Mon logo actuel');
    assert.equal(vocal!.nonLu, 'un message vocal');
    assert.equal(vocal!.pieces![0]!.genre, 'audio');
    assert.equal(pdf!.pieces![0]!.nomFichier, 'cahier.pdf');
    assert.match(position!.texte!, /Boutique, Cadjèhoun/);
    assert.match(zip!.nonLu!, /x\.zip/);
  });

  it('repère les messages envoyés par un humain depuis WhatsApp Business (coexistence)', () => {
    const r = lireWebhook(wa({ message_echoes: [{ from: '22901544888', to: '22901020304', id: 'wamid.H', type: 'text', text: { body: 'Ici Isidore' } }] }, 'smb_message_echoes'));
    assert.deepEqual(r.echos, [{ canal: 'whatsapp', idClient: '22901020304', idMessage: 'wamid.H', texte: 'Ici Isidore' }]);
    assert.equal(r.messages.length, 0);
  });
});

describe('lecture Messenger', () => {
  const page = (messaging: object[]) => ({ object: 'page', entry: [{ id: 'PAGE', messaging }] });

  it('lit texte, image et bouton « Démarrer »', () => {
    const r = lireWebhook(
      page([
        { sender: { id: '777' }, recipient: { id: 'PAGE' }, timestamp: 1, message: { mid: 'm_1', text: 'Salut' } },
        { sender: { id: '777' }, recipient: { id: 'PAGE' }, timestamp: 2, message: { mid: 'm_2', attachments: [{ type: 'image', payload: { url: 'https://cdn.fb/x.jpg' } }] } },
        { sender: { id: '777' }, recipient: { id: 'PAGE' }, timestamp: 3, postback: { title: 'Commencer', payload: 'GET_STARTED', mid: 'm_3' } },
      ]),
    );
    assert.equal(r.messages.length, 3);
    assert.equal(r.messages[0]!.texte, 'Salut');
    assert.deepEqual(r.messages[1]!.pieces, [{ genre: 'image', url: 'https://cdn.fb/x.jpg' }]);
    assert.equal(r.messages[2]!.texte, 'Commencer');
  });

  it("ignore l'écho des messages de l'agent mais repère ceux d'un humain", () => {
    const r = lireWebhook(
      page([
        { sender: { id: 'PAGE' }, recipient: { id: '777' }, message: { mid: 'm_a', is_echo: true, app_id: 42, text: 'réponse agent' } },
        { sender: { id: 'PAGE' }, recipient: { id: '777' }, message: { mid: 'm_h', is_echo: true, app_id: 263902037430900, text: 'Ici Isidore' } },
      ]),
      '42',
    );
    assert.equal(r.messages.length, 0);
    assert.deepEqual(r.echos, [{ canal: 'messenger', idClient: '777', idMessage: 'm_h', texte: 'Ici Isidore' }]);
  });
});

describe('découpage des longs messages', () => {
  it('coupe entre les paragraphes sans dépasser la limite', () => {
    const texte = `${'a'.repeat(1500)}\n\n${'b'.repeat(1500)}`;
    const morceaux = decouper(texte, 2000);
    assert.deepEqual(morceaux.map((m) => m.length), [1500, 1500]);
    assert.ok(decouper('x'.repeat(5000), 2000).every((m) => m.length <= 2000));
  });
});

describe('numéros béninois', () => {
  it('ajoute 01 aux anciens numéros à 8 chiffres seulement', () => {
    assert.equal(numeroBeninA10Chiffres('22961201852'), '2290161201852');
    assert.equal(numeroBeninA10Chiffres('2290161201852'), null);
    assert.equal(numeroBeninA10Chiffres('33612345678'), null);
  });

  it('réessaie avec le numéro à 10 chiffres quand Meta refuse le destinataire', async () => {
    const original = globalThis.fetch;
    const destinataires: string[] = [];
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const corps = JSON.parse(String(init?.body)) as { to: string };
      destinataires.push(corps.to);
      if (corps.to === '22961201852') {
        return new Response(JSON.stringify({ error: { message: 'Recipient phone number not in allowed list', code: 131030 } }), { status: 400 });
      }
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const acces = { graph: 'https://graph.facebook.com/v24.0', whatsappToken: 'jeton', whatsappNumeroId: '1111' };
      await envoyerTexte(acces as never, 'whatsapp', '22961201852', 'Bonjour');
      assert.deepEqual(destinataires, ['22961201852', '2290161201852']);
    } finally {
      globalThis.fetch = original;
    }
  });
});
