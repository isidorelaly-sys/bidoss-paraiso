/**
 * Tout ce qui parle à Meta : vérification des webhooks, lecture des messages
 * reçus (WhatsApp et Messenger), envoi des réponses, téléchargement des médias.
 */
import type { Canal, EchoHumain, MessageEntrant, PieceJointe } from './types.ts';

// ---------------------------------------------------------------------------
// Sécurité : signature des webhooks
// ---------------------------------------------------------------------------

/**
 * Vérifie l'en-tête X-Hub-Signature-256 envoyé par Meta.
 * Sans cette vérification, n'importe qui pourrait se faire passer pour un client.
 */
export async function signatureValide(
  corpsBrut: string,
  entete: string | null,
  secretApp: string,
): Promise<boolean> {
  if (!entete?.startsWith('sha256=') || !secretApp) return false;
  const cle = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secretApp),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const empreinte = await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(corpsBrut));
  const attendu = [...new Uint8Array(empreinte)].map((o) => o.toString(16).padStart(2, '0')).join('');
  return egaliteConstante(attendu, entete.slice('sha256='.length).toLowerCase());
}

function egaliteConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Lecture des webhooks
// ---------------------------------------------------------------------------

export interface Evenements {
  messages: MessageEntrant[];
  echos: EchoHumain[];
}

type Json = Record<string, any>;

/** Transforme le corps d'un webhook Meta en messages lisibles par l'agent. */
export function lireWebhook(corps: Json, idAppAgent?: string): Evenements {
  const resultat: Evenements = { messages: [], echos: [] };
  if (corps?.object === 'whatsapp_business_account') lireWhatsApp(corps, resultat);
  else if (corps?.object === 'page') lireMessenger(corps, resultat, idAppAgent);
  return resultat;
}

function lireWhatsApp(corps: Json, r: Evenements): void {
  for (const entree of corps.entry ?? []) {
    for (const changement of entree.changes ?? []) {
      const v = changement.value ?? {};

      // Messages envoyés par un humain depuis l'application WhatsApp Business (coexistence)
      if (changement.field === 'smb_message_echoes') {
        for (const echo of v.message_echoes ?? []) {
          if (!echo?.to || !echo?.id) continue;
          r.echos.push({ canal: 'whatsapp', idClient: String(echo.to), idMessage: String(echo.id), texte: echo.text?.body });
        }
        continue;
      }
      if (changement.field !== 'messages') continue;

      // Messages de l'agent que WhatsApp n'a pas pu livrer : on note la raison dans les journaux.
      for (const st of v.statuses ?? []) {
        if (st?.status !== 'failed') continue;
        const err = (st.errors ?? [])[0] ?? {};
        console.error(`Message non livré au client (${err.code ?? '?'}) : ${err.title ?? ''} ${err.error_data?.details ?? err.message ?? ''}`.trim());
      }

      const noms = new Map<string, string>();
      for (const c of v.contacts ?? []) if (c?.wa_id) noms.set(String(c.wa_id), c.profile?.name);

      for (const m of v.messages ?? []) {
        if (!m?.from || !m?.id) continue;
        const message: MessageEntrant = {
          canal: 'whatsapp',
          idMessage: String(m.id),
          idClient: String(m.from),
          horodatage: Number(m.timestamp) * 1000 || Date.now(),
        };
        const nom = noms.get(String(m.from));
        if (nom) message.nomProfil = nom;
        if (!remplirWhatsApp(message, m)) continue;
        r.messages.push(message);
      }
    }
  }
}

/** Remplit le message selon son type. Renvoie false pour ce qu'il faut ignorer (réactions…). */
function remplirWhatsApp(message: MessageEntrant, m: Json): boolean {
  switch (m.type) {
    case 'text':
      message.texte = m.text?.body ?? '';
      return true;
    case 'image':
      message.pieces = [{ genre: 'image', idMedia: m.image?.id, mime: m.image?.mime_type }];
      if (m.image?.caption) message.texte = m.image.caption;
      return true;
    case 'document': {
      const d = m.document ?? {};
      if (d.caption) message.texte = d.caption;
      if (d.mime_type === 'application/pdf') {
        message.pieces = [{ genre: 'pdf', idMedia: d.id, mime: d.mime_type, nomFichier: d.filename }];
      } else {
        message.nonLu = `un fichier « ${d.filename ?? 'sans nom'} » (${d.mime_type ?? 'type inconnu'})`;
      }
      return true;
    }
    case 'audio':
      message.pieces = [{ genre: 'audio', idMedia: m.audio?.id, mime: m.audio?.mime_type }];
      message.nonLu = m.audio?.voice ? 'un message vocal' : 'un fichier audio';
      return true;
    case 'video':
      message.nonLu = 'une vidéo';
      if (m.video?.caption) message.texte = m.video.caption;
      return true;
    case 'sticker':
      message.nonLu = 'un autocollant (sticker)';
      return true;
    case 'location': {
      const l = m.location ?? {};
      const lieu = [l.name, l.address].filter(Boolean).join(', ');
      message.texte = `[Position partagée${lieu ? ` : ${lieu}` : ''} (latitude ${l.latitude}, longitude ${l.longitude})]`;
      return true;
    }
    case 'contacts':
      message.texte = `[Fiche contact partagée : ${(m.contacts ?? []).map((c: Json) => c?.name?.formatted_name).filter(Boolean).join(', ') || 'sans nom'}]`;
      return true;
    case 'interactive':
      message.texte = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
      return Boolean(message.texte);
    case 'button':
      message.texte = m.button?.text ?? m.button?.payload ?? '';
      return Boolean(message.texte);
    case 'reaction':
    case 'system':
    case 'ephemeral':
      return false;
    default:
      message.nonLu = 'un type de message que WhatsApp ne transmet pas';
      return true;
  }
}

function lireMessenger(corps: Json, r: Evenements, idAppAgent?: string): void {
  for (const entree of corps.entry ?? []) {
    for (const ev of entree.messaging ?? []) {
      const m = ev.message;

      // Message envoyé depuis la page : par l'agent lui-même (on l'ignore) ou par un humain.
      if (m?.is_echo) {
        const parAgent = idAppAgent && String(m.app_id ?? '') === String(idAppAgent);
        if (!parAgent && ev.recipient?.id && m.mid) {
          r.echos.push({ canal: 'messenger', idClient: String(ev.recipient.id), idMessage: String(m.mid), texte: m.text });
        }
        continue;
      }

      const idClient = ev.sender?.id;
      if (!idClient) continue;
      const base = { canal: 'messenger' as Canal, idClient: String(idClient), horodatage: Number(ev.timestamp) || Date.now() };

      if (ev.postback) {
        r.messages.push({
          ...base,
          idMessage: String(ev.postback.mid ?? `postback-${idClient}-${ev.timestamp}`),
          texte: ev.postback.title || ev.postback.payload || 'Démarrer',
        });
        continue;
      }
      if (!m?.mid) continue;

      const message: MessageEntrant = { ...base, idMessage: String(m.mid) };
      if (m.text) message.texte = m.text;
      const pieces: PieceJointe[] = [];
      const nonLus: string[] = [];
      for (const pj of m.attachments ?? []) {
        const url = pj?.payload?.url;
        if (pj?.type === 'image' && url) pieces.push({ genre: 'image', url });
        else if (pj?.type === 'file' && url && /\.pdf(\?|$)/i.test(url)) pieces.push({ genre: 'pdf', url, mime: 'application/pdf' });
        else if (pj?.type === 'audio' && url) {
          pieces.push({ genre: 'audio', url });
          nonLus.push('un message vocal');
        } else if (pj?.type === 'video') nonLus.push('une vidéo');
        else if (pj?.type === 'file') nonLus.push('un fichier');
        else if (pj?.type === 'fallback' && pj.payload?.url) message.texte = [message.texte, pj.payload.url].filter(Boolean).join('\n');
        else if (pj?.type) nonLus.push(`une pièce jointe (${pj.type})`);
      }
      if (pieces.length) message.pieces = pieces;
      if (nonLus.length) message.nonLu = nonLus.join(', ');
      if (!message.texte && !message.pieces && !message.nonLu) continue; // ex. simple « J'aime »
      r.messages.push(message);
    }
  }
}

// ---------------------------------------------------------------------------
// Envoi
// ---------------------------------------------------------------------------

export interface AccesMeta {
  graph: string; // ex. https://graph.facebook.com/v24.0
  whatsappToken?: string;
  whatsappNumeroId?: string;
  messengerToken?: string;
}

export class ErreurMeta extends Error {
  readonly statut: number;
  readonly code: number | undefined;
  constructor(message: string, statut: number, code?: number) {
    super(message);
    this.statut = statut;
    this.code = code;
  }
}

async function appelGraph(url: string, corps: unknown, jeton: string, jetonEnUrl = false): Promise<Json> {
  const adresse = jetonEnUrl ? `${url}${url.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(jeton)}` : url;
  const entetes: Record<string, string> = { 'content-type': 'application/json' };
  if (!jetonEnUrl) entetes.authorization = `Bearer ${jeton}`;
  const rep = await fetch(adresse, { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
  const donnees = (await rep.json().catch(() => ({}))) as Json;
  if (!rep.ok) {
    throw new ErreurMeta(donnees?.error?.message ?? `Erreur Meta ${rep.status}`, rep.status, donnees?.error?.code);
  }
  return donnees;
}

/** Longueur maximale d'un message : 4096 caractères sur WhatsApp, 2000 sur Messenger. */
export const LIMITE: Record<Canal, number> = { whatsapp: 4096, messenger: 2000 };

/** Coupe un long texte en morceaux, de préférence entre deux paragraphes. */
export function decouper(texte: string, limite: number): string[] {
  const morceaux: string[] = [];
  let reste = texte.trim();
  while (reste.length > limite) {
    let coupe = reste.lastIndexOf('\n\n', limite);
    if (coupe < limite * 0.5) coupe = reste.lastIndexOf('\n', limite);
    if (coupe < limite * 0.5) coupe = reste.lastIndexOf(' ', limite);
    if (coupe <= 0) coupe = limite;
    morceaux.push(reste.slice(0, coupe).trim());
    reste = reste.slice(coupe).trim();
  }
  if (reste) morceaux.push(reste);
  return morceaux;
}

/** 229XXXXXXXX (ancien numéro béninois à 8 chiffres) devient 22901XXXXXXXX ; sinon null. */
export function numeroBeninA10Chiffres(numero: string): string | null {
  return /^229\d{8}$/.test(numero) ? `22901${numero.slice(3)}` : null;
}

/** Envoie un texte au client, en plusieurs messages si nécessaire. */
export async function envoyerTexte(acces: AccesMeta, canal: Canal, idClient: string, texte: string): Promise<void> {
  for (const morceau of decouper(texte, LIMITE[canal])) {
    if (canal === 'whatsapp') {
      if (!acces.whatsappToken || !acces.whatsappNumeroId) throw new Error('WHATSAPP_TOKEN ou WHATSAPP_PHONE_NUMBER_ID manquant');
      const envoyer = (to: string) =>
        appelGraph(
          `${acces.graph}/${acces.whatsappNumeroId}/messages`,
          { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: morceau, preview_url: false } },
          acces.whatsappToken!,
        );
      try {
        await envoyer(idClient);
      } catch (e) {
        // Bénin : WhatsApp donne encore l'ancien numéro à 8 chiffres (229 XX XX XX XX), mais la liste
        // des destinataires de test de Meta n'accepte que le nouveau, avec 01 devant.
        const nouveau = numeroBeninA10Chiffres(idClient);
        if (!(e instanceof ErreurMeta && e.code === 131030 && nouveau)) throw e;
        await envoyer(nouveau);
      }
    } else {
      if (!acces.messengerToken) throw new Error('MESSENGER_PAGE_TOKEN manquant');
      await appelGraph(
        `${acces.graph}/me/messages`,
        { recipient: { id: idClient }, messaging_type: 'RESPONSE', message: { text: morceau } },
        acces.messengerToken,
        true,
      );
    }
  }
}

/** Envoie un modèle WhatsApp approuvé (pour joindre quelqu'un hors de la fenêtre de 24 h). */
export async function envoyerModele(
  acces: AccesMeta,
  numero: string,
  nomModele: string,
  langue: string,
  parametres: string[],
): Promise<void> {
  if (!acces.whatsappToken || !acces.whatsappNumeroId) throw new Error('WHATSAPP_TOKEN ou WHATSAPP_PHONE_NUMBER_ID manquant');
  await appelGraph(
    `${acces.graph}/${acces.whatsappNumeroId}/messages`,
    {
      messaging_product: 'whatsapp',
      to: numero,
      type: 'template',
      template: {
        name: nomModele,
        language: { code: langue },
        components: parametres.length
          ? [{ type: 'body', parameters: parametres.map((text) => ({ type: 'text', text })) }]
          : [],
      },
    },
    acces.whatsappToken,
  );
}

/** Affiche « vu » et « en train d'écrire… » chez le client. Les erreurs sont sans gravité. */
export async function signalerLecture(acces: AccesMeta, message: MessageEntrant): Promise<void> {
  try {
    if (message.canal === 'whatsapp' && acces.whatsappToken && acces.whatsappNumeroId) {
      await appelGraph(
        `${acces.graph}/${acces.whatsappNumeroId}/messages`,
        { messaging_product: 'whatsapp', status: 'read', message_id: message.idMessage, typing_indicator: { type: 'text' } },
        acces.whatsappToken,
      );
    } else if (message.canal === 'messenger' && acces.messengerToken) {
      for (const action of ['mark_seen', 'typing_on']) {
        await appelGraph(`${acces.graph}/me/messages`, { recipient: { id: message.idClient }, sender_action: action }, acces.messengerToken, true);
      }
    }
  } catch (e) {
    console.warn('Indicateur de lecture non envoyé :', (e as Error).message);
  }
}

// ---------------------------------------------------------------------------
// Médias
// ---------------------------------------------------------------------------

export interface Fichier {
  octets: Uint8Array;
  mime: string;
}

const TAILLE_MAX = 5 * 1024 * 1024; // 5 Mo : limite des images acceptées par Claude

/** Télécharge une pièce jointe. Renvoie null si elle est trop lourde ou introuvable. */
export async function telechargerPiece(acces: AccesMeta, piece: PieceJointe, tailleMax = TAILLE_MAX): Promise<Fichier | null> {
  let url = piece.url;
  let mime = piece.mime ?? '';
  const entetes: Record<string, string> = {};

  if (piece.idMedia) {
    // WhatsApp : 1) demander l'adresse du média, 2) le télécharger avec le même jeton.
    if (!acces.whatsappToken) return null;
    entetes.authorization = `Bearer ${acces.whatsappToken}`;
    const infos = await fetch(`${acces.graph}/${piece.idMedia}`, { headers: entetes });
    if (!infos.ok) return null;
    const json = (await infos.json()) as Json;
    if (Number(json.file_size) > tailleMax) return null;
    url = json.url;
    mime = json.mime_type ?? mime;
  }
  if (!url) return null;

  const rep = await fetch(url, { headers: entetes });
  if (!rep.ok) return null;
  const octets = new Uint8Array(await rep.arrayBuffer());
  if (octets.byteLength > tailleMax) return null;
  return { octets, mime: (mime || rep.headers.get('content-type') || '').split(';')[0]!.trim() };
}

/** Encode en base64 (rapide avec Buffer, disponible grâce à nodejs_compat). */
export function enBase64(octets: Uint8Array): string {
  const B = (globalThis as any).Buffer;
  if (B) return B.from(octets.buffer, octets.byteOffset, octets.byteLength).toString('base64');
  let binaire = '';
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
}
