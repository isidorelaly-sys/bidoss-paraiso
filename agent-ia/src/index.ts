/**
 * Point d'entrée du Worker Cloudflare.
 *
 *   GET  /webhook         vérification de l'adresse par Meta (une seule fois)
 *   POST /webhook         messages WhatsApp et Messenger envoyés par Meta
 *   GET  /boite           boîte de réception du responsable (mot de passe ADMIN_TOKEN)
 *   GET  /boite/prospects liste des prospects (même connexion), et /boite/prospects.csv pour Excel
 *   GET  /                « en ligne »
 */
import Anthropic from '@anthropic-ai/sdk';
import { DurableObject } from 'cloudflare:workers';
import { csvProspects, pageProspects } from './admin.ts';
import { ressourceBoite } from './ressources.ts';
import {
  cookieConnexion,
  cookieDeconnexion,
  empreinte,
  lireChemin,
  lireCookie,
  pageConnexion,
  pageConversation,
  pageListe,
  redirection,
} from './boite.ts';
import { alerter } from './alertes.ts';
import { executerCommande, type Pilotage } from './commandes.ts';
import { reglages, type Env } from './config.ts';
import { construireConsignes } from './consignes.ts';
import { enBase64, lireWebhook, signalerLecture, signatureValide, type AccesMeta, type Fichier } from './meta.ts';
import {
  ajouterProspect,
  connexionBloquee,
  CONSERVATION_MS,
  effacerEchecsConnexion,
  garderAlerte,
  indexerConversation,
  listerConversations,
  listerProspects,
  noterEchecConnexion,
  oublierClient,
  viderAlertes,
} from './registre.ts';
import { repondreSecours, type DemandeSecours } from './secours.ts';
import { Traitement, type Dependances } from './traitement.ts';
import type { Canal, EchoHumain, EtatConversation, MessageEntrant, Prospect, ResumeConversation } from './types.ts';

// ---------------------------------------------------------------------------
// Une « boîte » par client : elle garde l'historique et traite les messages dans l'ordre.
// ---------------------------------------------------------------------------

export class ConversationClient extends DurableObject<Env> {
  private traitement(): Traitement {
    return new Traitement(dependances(this.env, this.ctx));
  }
  async recevoir(m: MessageEntrant) {
    return this.traitement().recevoir(m);
  }
  async echoHumain(e: EchoHumain) {
    return this.traitement().echoHumain(e);
  }
  async messageDuResponsable(canal: Canal, idClient: string, texte: string) {
    return this.traitement().messageDuResponsable(canal, idClient, texte);
  }
  async pause(canal: Canal, idClient: string) {
    return this.traitement().pause(canal, idClient);
  }
  async reprendre(canal: Canal, idClient: string) {
    return this.traitement().reprendre(canal, idClient);
  }
  async lire() {
    return this.traitement().lireEtat();
  }
  override async alarm() {
    await this.traitement().reveil();
    // Plus rien en attente : prochain réveil le jour où la conversation aura 3 ans sans activité.
    if (await this.ctx.storage.get('attente')) return;
    const etat = await this.ctx.storage.get<EtatConversation>('etat');
    if (!etat) return;
    const limite = etat.majLe + CONSERVATION_MS;
    if (Date.now() < limite) {
      await this.ctx.storage.setAlarm(limite);
      return;
    }
    await registre(this.env).oublier(etat.canal, etat.idClient);
    await this.ctx.storage.deleteAll();
  }
}

/** Le fichier des prospects, commun à toute l'agence. */
export class Registre extends DurableObject<Env> {
  async ajouter(p: Prospect) {
    await ajouterProspect(this.ctx.storage, p);
  }
  async lister(limite: number) {
    return listerProspects(this.ctx.storage, limite);
  }
  async garderAlerte(texte: string) {
    await garderAlerte(this.ctx.storage, texte, Date.now());
  }
  async viderAlertes() {
    return viderAlertes(this.ctx.storage);
  }
  async indexer(r: ResumeConversation) {
    await indexerConversation(this.ctx.storage, r);
  }
  async conversations(limite: number) {
    return listerConversations(this.ctx.storage, limite);
  }
  async oublier(canal: string, idClient: string) {
    await oublierClient(this.ctx.storage, canal, idClient);
  }
  async connexionBloquee(ip: string) {
    return connexionBloquee(this.ctx.storage, ip);
  }
  async noterEchecConnexion(ip: string) {
    await noterEchecConnexion(this.ctx.storage, ip);
  }
  async effacerEchecsConnexion(ip: string) {
    await effacerEchecsConnexion(this.ctx.storage, ip);
  }
}

// ---------------------------------------------------------------------------

const conversation = (env: Env, canal: Canal, idClient: string) =>
  env.CONVERSATIONS.get(env.CONVERSATIONS.idFromName(`${canal}:${idClient}`));

const registre = (env: Env) => env.REGISTRE.get(env.REGISTRE.idFromName('registre'));

function accesMeta(env: Env): AccesMeta {
  return {
    graph: reglages(env).graph,
    ...(env.WHATSAPP_TOKEN ? { whatsappToken: env.WHATSAPP_TOKEN } : {}),
    ...(env.WHATSAPP_PHONE_NUMBER_ID ? { whatsappNumeroId: env.WHATSAPP_PHONE_NUMBER_ID } : {}),
    ...(env.MESSENGER_PAGE_TOKEN ? { messengerToken: env.MESSENGER_PAGE_TOKEN } : {}),
  };
}

let consignesEnCache: { nom: string; texte: string } | undefined;
function consignes(nomResponsable: string): string {
  if (consignesEnCache?.nom !== nomResponsable) consignesEnCache = { nom: nomResponsable, texte: construireConsignes(nomResponsable) };
  return consignesEnCache.texte;
}

function dependances(env: Env, ctx: DurableObjectState): Dependances {
  const r = reglages(env);
  const acces = accesMeta(env);
  const claude = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}),
  });
  // Secours gratuit (Workers AI) quand le crédit Claude est épuisé.
  const ai = env.AI;
  const secours =
    ai && r.modeleSecours
      ? (d: DemandeSecours) =>
          repondreSecours({
            lancer: (modele, entree) => ai.run(modele, entree),
            modele: r.modeleSecours,
            consignes: consignes(r.nomResponsable),
            nomResponsable: r.nomResponsable,
            ...d,
          })
      : undefined;
  const pilotage: Pilotage = {
    dire: (canal, id, texte) => conversation(env, canal, id).messageDuResponsable(canal, id, texte),
    pause: (canal, id) => conversation(env, canal, id).pause(canal, id),
    reprendre: (canal, id) => conversation(env, canal, id).reprendre(canal, id),
    derniersProspects: async (n) => (await registre(env).lister(n)) as Prospect[],
    ...(secours ? { essayerSecours: (texte: string) => essayerSecours(secours, r.modeleSecours, texte) } : {}),
  };
  return {
    stockage: ctx.storage,
    planifierReveil: (ms) => ctx.storage.setAlarm(Date.now() + ms),
    acces,
    appelClaude: (params) => claude.beta.messages.create(params),
    consignes: consignes(r.nomResponsable),
    modele: r.modele,
    effort: r.effort,
    nomResponsable: r.nomResponsable,
    pauseHeures: r.pauseHeures,
    delaiRegroupementMs: r.delaiRegroupementMs,
    actif: r.actif,
    numeroResponsable: r.numeroAlerte,
    alerter: async (texte) => {
      const envoyee = await alerter(acces, { numero: r.numeroAlerte, modele: env.ALERTE_MODELE, langue: env.ALERTE_MODELE_LANGUE }, texte);
      // Refusée (fenêtre de 24 h fermée) : gardée et livrée au prochain message du responsable.
      if (!envoyee && r.numeroAlerte) await registre(env).garderAlerte(texte);
      return envoyee;
    },
    recupererAlertes: () => registre(env).viderAlertes(),
    enregistrerProspect: (p) => registre(env).ajouter(p),
    commande: (texte) => executerCommande(texte, pilotage),
    ...(env.AI ? { transcrire: (f: Fichier) => transcrire(env, f) } : {}),
    ...(secours ? { secours } : {}),
    indexer: (resume) => registre(env).indexer(resume),
    maintenant: () => Date.now(),
  };
}

/** Commande #secours : montre au responsable ce que répondrait le secours gratuit. */
async function essayerSecours(secours: (d: DemandeSecours) => Promise<string>, modele: string, texte: string): Promise<string> {
  try {
    const reponse = await secours({
      historique: [],
      entree: { texte, medias: [] },
      contexte: { canal: 'whatsapp', maintenant: new Date(), premierMessage: true },
    });
    return reponse
      ? `Réponse du secours gratuit (${modele}) :\n\n${reponse}`
      : 'Réponse écartée par le filtre (prix, délai ou texte vide) : le client recevrait le message d’attente.';
  } catch (e) {
    return `Secours gratuit indisponible : ${(e as Error).message}`;
  }
}

/** Transcrit un message vocal avec Whisper (Workers AI). En cas d'échec, l'agent demande d'écrire. */
async function transcrire(env: Env, f: Fichier): Promise<string | null> {
  try {
    const r = (await env.AI!.run('@cf/openai/whisper-large-v3-turbo', { audio: enBase64(f.octets) })) as { text?: string };
    return r?.text?.trim() || null;
  } catch (e) {
    console.warn('Transcription impossible :', (e as Error).message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Requêtes HTTP
// ---------------------------------------------------------------------------

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/webhook') {
      if (req.method === 'GET') return verifierAbonnement(url, env);
      if (req.method === 'POST') return recevoirWebhook(req, env, ctx);
      return new Response('Méthode non autorisée', { status: 405 });
    }

    // Ancienne adresse : le mot de passe ne passe plus dans l'adresse.
    if (url.pathname === '/prospects' || url.pathname === '/prospects.csv') return redirection('/boite/prospects');

    if (url.pathname === '/boite' || url.pathname.startsWith('/boite/')) return boite(req, url, env);

    if (url.pathname === '/') return new Response('Agent IA BIDOSS PARAISO : en ligne.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    return new Response('Introuvable', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

/** Boîte de réception du responsable (voir boite.ts). */
async function boite(req: Request, url: URL, env: Env): Promise<Response> {
  // Logo, icônes, polices, manifeste : publics (aucune donnée), nécessaires à la page de connexion.
  const fichier = req.method === 'GET' ? ressourceBoite(url.pathname) : null;
  if (fichier) return fichier;
  if (!env.ADMIN_TOKEN) return pageConnexion(false, true);
  const attendu = await empreinte(env.ADMIN_TOKEN);

  if (url.pathname === '/boite/connexion' && req.method === 'POST') {
    const ip = req.headers.get('cf-connecting-ip') ?? 'inconnue';
    const reg = registre(env);
    if (await reg.connexionBloquee(ip)) return pageConnexion(true, false, true);
    const cle = String((await req.formData()).get('cle') ?? '');
    if (!egal(cle, env.ADMIN_TOKEN)) {
      await reg.noterEchecConnexion(ip);
      return pageConnexion(true);
    }
    await reg.effacerEchecsConnexion(ip);
    return redirection('/boite', cookieConnexion(attendu));
  }
  if (url.pathname === '/boite/deconnexion' && req.method === 'POST') return redirection('/boite', cookieDeconnexion());
  if (!egal(lireCookie(req), attendu)) return pageConnexion();

  if (url.pathname === '/boite' && req.method === 'GET') {
    return pageListe(await registre(env).conversations(200), Date.now(), reglages(env).nomResponsable);
  }
  if ((url.pathname === '/boite/prospects' || url.pathname === '/boite/prospects.csv') && req.method === 'GET') {
    const liste = await registre(env).lister(2000);
    return url.pathname.endsWith('.csv') ? csvProspects(liste) : pageProspects(liste);
  }

  const cible = lireChemin(url.pathname);
  if (!cible) return new Response('Introuvable', { status: 404 });
  const { canal, idClient, action } = cible;
  const conv = conversation(env, canal, idClient);
  const retour = (message: string) => redirection(`${url.pathname.replace(/\/(envoyer|pause|reprendre)$/, '')}?m=${encodeURIComponent(message)}`);

  if (req.method === 'POST' && action === 'envoyer') {
    const texte = String((await req.formData()).get('texte') ?? '').trim();
    if (!texte) return retour('Message vide.');
    const resultat = await conv.messageDuResponsable(canal, idClient, texte);
    return retour(resultat.startsWith('Envoyé') ? 'Message envoyé. L’agent est en pause pour ce client.' : resultat);
  }
  if (req.method === 'POST' && action === 'pause') {
    await conv.pause(canal, idClient);
    return retour('Vous avez la main : l’agent ne répond plus à ce client.');
  }
  if (req.method === 'POST' && action === 'reprendre') {
    await conv.reprendre(canal, idClient);
    return retour('L’agent répond de nouveau à ce client.');
  }
  if (req.method === 'GET' && !action) {
    const etat = await conv.lire();
    if (!etat) return new Response('Conversation introuvable', { status: 404 });
    return pageConversation(etat, Date.now(), url.searchParams.get('m') ?? '');
  }
  return new Response('Méthode non autorisée', { status: 405 });
}

/** Meta vérifie l'adresse du webhook en envoyant le jeton choisi (META_VERIFY_TOKEN). */
function verifierAbonnement(url: URL, env: Env): Response {
  const jeton = url.searchParams.get('hub.verify_token') ?? '';
  if (url.searchParams.get('hub.mode') === 'subscribe' && env.META_VERIFY_TOKEN && egal(jeton, env.META_VERIFY_TOKEN)) {
    return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 });
  }
  return new Response('Jeton de vérification incorrect', { status: 403 });
}

async function recevoirWebhook(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const brut = await req.text();
  if (!(await signatureValide(brut, req.headers.get('x-hub-signature-256'), env.META_APP_SECRET))) {
    return new Response('Signature invalide', { status: 401 });
  }
  let corps: unknown;
  try {
    corps = JSON.parse(brut);
  } catch {
    return new Response('JSON invalide', { status: 400 });
  }

  const { messages, echos } = lireWebhook(corps as Record<string, unknown>, env.META_APP_ID);
  const acces = accesMeta(env);
  try {
    // On attend que chaque message soit bien rangé avant de répondre « reçu » à Meta :
    // en cas de problème, Meta le renverra plus tard.
    await Promise.all([
      ...messages.map(async (m) => {
        const issue = await conversation(env, m.canal, m.idClient).recevoir(m);
        if (issue === 'en_attente') ctx.waitUntil(signalerLecture(acces, m));
      }),
      ...echos.map((e) => conversation(env, e.canal, e.idClient).echoHumain(e)),
    ]);
  } catch (e) {
    console.error('Message non enregistré :', e);
    return new Response('Erreur temporaire', { status: 500 });
  }
  return new Response('EVENT_RECEIVED', { status: 200 });
}

function egal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
