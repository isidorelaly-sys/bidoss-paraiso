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
  pageAjoutCible,
  filtrerCibles,
  lireFiltres,
  pageListe,
  pageConnexionWhatsApp,
  pageOffres,
  pageRendezVous,
  pageTournee,
  type FiltresProspection,
  type PageCibles,
  pageProspection,
  redirection,
} from './boite.ts';
import {
  chercherCibles,
  cibleManuelle,
  devinerSecteur,
  lienWhatsApp,
  lireImport,
  lirePartage,
  messageApproche,
  SECTEURS,
  STATUTS,
  telephoneBenin,
  whatsappPossible,
  type Cible,
  type Secteur,
  type StatutCible,
} from './prospection.ts';
import { chercherGoogle, ciblesRelance, GOOGLE_REQUETES_PAR_MOIS } from './sources.ts';
import { listeOffre, strategieClient } from './strategie.ts';
import { alerter } from './alertes.ts';
import { executerCommande, type Pilotage } from './commandes.ts';
import { ADRESSE_AGENT, reglages, WABA_PAR_DEFAUT, type Env } from './config.ts';
import { lireConnexion, rebrancher } from './connexion.ts';
import { construireConsignes } from './consignes.ts';
import { enBase64, lireWebhook, signalerLecture, signatureValide, type AccesMeta, type Fichier } from './meta.ts';
import { aDesTarifs, decrireCatalogue, lireFormulaire, type Catalogue } from './catalogue.ts';
import {
  creneauxLibres,
  decrireAgenda,
  fichierIcs,
  lireFormulaireDispo,
  type Disponibilites,
  type RendezVous,
} from './rendezvous.ts';
import {
  annulerRendezVous,
  ecrireDisponibilites,
  lireDisponibilites,
  listerRendezVous,
  reserverRendezVous,
  ajouterCibles,
  ajouterProspect,
  ciblePourTelephone,
  ecrireCatalogue,
  lireCatalogue,
  compterRequetesGoogle,
  requetesGoogleRestantes,
  lireCible,
  listerCibles,
  modifierCible,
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
  type FicheProspect,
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
    const t = this.traitement();
    await t.reveil();
    await t.relancer();
    // Plus rien en attente : prochain réveil à la relance prévue, sinon le jour où la conversation aura 3 ans sans activité.
    if (await this.ctx.storage.get('attente')) return;
    const etat = await this.ctx.storage.get<EtatConversation>('etat');
    if (!etat) return;
    const limite = etat.majLe + CONSERVATION_MS;
    if (Date.now() < limite) {
      const relance = await t.relancePrevue();
      await this.ctx.storage.setAlarm(relance && relance < limite ? relance : limite);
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
  async ajouterCibles(cibles: Cible[]) {
    return ajouterCibles(this.ctx.storage, cibles);
  }
  async listerCibles() {
    return listerCibles(this.ctx.storage);
  }
  async modifierCible(id: string, changement: { statut?: StatutCible; note?: string; whatsapp?: boolean }) {
    return modifierCible(this.ctx.storage, id, changement);
  }
  async lireCible(id: string) {
    return lireCible(this.ctx.storage, id);
  }
  async lireCatalogue() {
    return lireCatalogue(this.ctx.storage);
  }
  async ecrireCatalogue(c: Catalogue) {
    await ecrireCatalogue(this.ctx.storage, c);
  }
  /** Seulement la page affichée : envoyer toutes les cibles au Worker coûterait trop de calcul. */
  async pageCibles(f: FiltresProspection) {
    const { cibles, derniere } = await listerCibles(this.ctx.storage);
    return { ...filtrerCibles(cibles, f), ...(derniere ? { derniere } : {}) };
  }
  /** Seulement ce qu'il faut au Feu vert : les cibles à contacter avec WhatsApp possible. */
  async ciblesTournee(max: number) {
    const { cibles } = await listerCibles(this.ctx.storage);
    return cibles.filter((c) => c.statut === 'a_contacter' && whatsappPossible(c)).slice(0, max);
  }
  async noterConnexion(ok: boolean, le: number) {
    await this.ctx.storage.put('connexion', { ok, le });
  }
  async etatConnexion() {
    return (await this.ctx.storage.get<{ ok: boolean; le: number }>('connexion')) ?? null;
  }
  async blocAgenda(canal: string, idClient: string) {
    const maintenant = Date.now();
    const d = await lireDisponibilites(this.ctx.storage);
    if (!d.actif) return null;
    const rdv = await listerRendezVous(this.ctx.storage, maintenant);
    return decrireAgenda(
      d,
      creneauxLibres(d, rdv, maintenant, 300),
      rdv.filter((r) => r.canal === canal && r.idClient === idClient),
    );
  }
  async reserverRendezVous(r: Omit<RendezVous, 'id' | 'fin' | 'creeLe'>) {
    return reserverRendezVous(this.ctx.storage, r, Date.now());
  }
  async annulerRendezVous(qui: { canal: string; idClient: string } | { id: string }) {
    return annulerRendezVous(this.ctx.storage, qui, Date.now());
  }
  async agenda() {
    const maintenant = Date.now();
    return { dispo: await lireDisponibilites(this.ctx.storage), rdv: await listerRendezVous(this.ctx.storage, maintenant - 3 * 3600_000, maintenant) };
  }
  async ecrireDisponibilites(d: Disponibilites) {
    await ecrireDisponibilites(this.ctx.storage, d);
  }
  async ciblePourTelephone(telephone: string) {
    return ciblePourTelephone(this.ctx.storage, telephone);
  }
  async requetesGoogleRestantes() {
    return requetesGoogleRestantes(this.ctx.storage, GOOGLE_REQUETES_PAR_MOIS);
  }
  async compterRequetesGoogle(n: number) {
    await compterRequetesGoogle(this.ctx.storage, n);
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
    relanceApresMs: r.relanceHeures * 3600_000,
    agenda: {
      bloc: (canal, id) => registre(env).blocAgenda(canal, id),
      reserver: async (rdv) => (await registre(env).reserverRendezVous(rdv)) as { ok: true; rdv: RendezVous } | { ok: false; libres: number[] },
      annuler: async (canal, id) => (await registre(env).annulerRendezVous({ canal, idClient: id })) as RendezVous[],
      lienAgenda: `${ADRESSE_AGENT}/boite/rendez-vous`,
    },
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
    catalogue: async () => {
      const c = (await registre(env).lireCatalogue()) as Catalogue;
      return aDesTarifs(c) || c.offres.some((o) => !o.actif) || c.paiement || c.conditions ? decrireCatalogue(c) : null;
    },
    reponseProspection: async (idClient) => {
      const r = await registre(env).ciblePourTelephone(telephoneBenin(idClient) || idClient);
      if (!r) return null;
      const st = strategieClient(r.cible);
      return {
        nouvelle: r.nouvelle,
        infos: {
          entreprise: r.cible.nom,
          metier: r.cible.categorie || SECTEURS[r.cible.secteur],
          offre: r.cible.source === 'relance' ? 'relance' : listeOffre(st.offre) + (st.agentIa ? ' et un assistant IA WhatsApp' : ''),
          objectif: st.objectif,
          argumentCle: st.argumentCle,
        },
      };
    },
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

  /** Chaque lundi matin : nouvelle recherche de cibles, et un mot au responsable s'il y en a. */
  async scheduled(evenement: ScheduledController, env: Env): Promise<void> {
    // Toutes les 10 minutes : le 54 est-il toujours relié à l'agent ?
    if (evenement.cron === '*/10 * * * *') {
      const e = await lireConnexion(accesMeta(env), env.WHATSAPP_WABA_ID || WABA_PAR_DEFAUT);
      console.log(`Veille connexion WhatsApp : ${e.ok ? 'branché' : 'DÉBRANCHÉ'} ${JSON.stringify(e)}`);
      await registre(env).noterConnexion(e.ok, Date.now());
      return;
    }
    try {
      const bilan = await chercherProspects(env);
      const r = reglages(env);
      if (!bilan.startsWith('0 ') && r.numeroAlerte) {
        const texte = `Prospection de la semaine : ${bilan} Ouvrez l’onglet Prospection de votre boîte de réception.`;
        const envoyee = await alerter(accesMeta(env), { numero: r.numeroAlerte, modele: env.ALERTE_MODELE, langue: env.ALERTE_MODELE_LANGUE }, texte);
        if (!envoyee) await registre(env).garderAlerte(texte);
      }
    } catch (e) {
      console.error('Prospection automatique :', e);
    }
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
    const reg = registre(env);
    const connexion = (await reg.etatConnexion()) as { ok: boolean; le: number } | null;
    return pageListe(await reg.conversations(200), Date.now(), reglages(env).nomResponsable, connexion?.ok === false);
  }
  if ((url.pathname === '/boite/prospects' || url.pathname === '/boite/prospects.csv') && req.method === 'GET') {
    const liste = await registre(env).lister(2000);
    return url.pathname.endsWith('.csv') ? csvProspects(liste) : pageProspects(liste);
  }

  if (url.pathname === '/boite/rendez-vous' && req.method === 'GET') {
    const a = (await registre(env).agenda()) as { dispo: Disponibilites; rdv: RendezVous[] };
    return pageRendezVous(a.dispo, a.rdv, Date.now(), url.searchParams.get('m') ?? '');
  }
  if (url.pathname === '/boite/rendez-vous' && req.method === 'POST') {
    await registre(env).ecrireDisponibilites(lireFormulaireDispo(await req.formData(), Date.now()));
    return redirection(`/boite/rendez-vous?m=${encodeURIComponent('Disponibilités enregistrées.')}`);
  }
  const rdvAction = /^\/boite\/rendez-vous\/([0-9a-f-]{36})\/(annuler|ics)$/.exec(url.pathname);
  if (rdvAction) {
    const [, id, action] = rdvAction;
    if (action === 'annuler' && req.method === 'POST') {
      await registre(env).annulerRendezVous({ id: id! });
      return redirection(`/boite/rendez-vous?m=${encodeURIComponent('Rendez-vous annulé. Prévenez le client depuis sa conversation.')}`);
    }
    if (action === 'ics' && req.method === 'GET') {
      const a = (await registre(env).agenda()) as { dispo: Disponibilites; rdv: RendezVous[] };
      const r = a.rdv.find((x) => x.id === id);
      if (!r) return new Response('Rendez-vous introuvable', { status: 404 });
      return new Response(fichierIcs(r, a.dispo.forme), {
        headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="rendez-vous.ics"' },
      });
    }
  }
  if (url.pathname === '/boite/whatsapp' && req.method === 'GET') {
    const e = await lireConnexion(accesMeta(env), env.WHATSAPP_WABA_ID || WABA_PAR_DEFAUT);
    console.log('Connexion WhatsApp :', JSON.stringify(e));
    return pageConnexionWhatsApp(e, url.searchParams.get('m') ?? '');
  }
  if (url.pathname === '/boite/whatsapp' && req.method === 'POST') {
    const f = await req.formData();
    const r = await rebrancher(accesMeta(env), env.WHATSAPP_WABA_ID || WABA_PAR_DEFAUT, String(f.get('pin') ?? '').trim());
    console.log('Rebranchement WhatsApp :', r.message);
    return redirection(`/boite/whatsapp?m=${encodeURIComponent(r.message)}`);
  }
  if (url.pathname === '/boite/offres' && req.method === 'GET') {
    return pageOffres((await registre(env).lireCatalogue()) as Catalogue, url.searchParams.get('m') ?? '');
  }
  if (url.pathname === '/boite/offres' && req.method === 'POST') {
    await registre(env).ecrireCatalogue(lireFormulaire(await req.formData(), Date.now()));
    return redirection(`/boite/offres?m=${encodeURIComponent('Enregistré : l’agent utilise ces offres dès le prochain message.')}`);
  }
  if (url.pathname === '/boite/partage' && req.method === 'GET') {
    const p = lirePartage(url.searchParams.get('titre') ?? '', url.searchParams.get('texte') ?? '', url.searchParams.get('lien') ?? '');
    return pageAjoutCible({ ...p, secteur: devinerSecteur(`${p.nom} ${p.lieu}`), source: 'partage' });
  }
  if (url.pathname === '/boite/prospection' || url.pathname.startsWith('/boite/prospection/')) return prospection(req, url, env);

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

/**
 * Lance toutes les sources automatiques : OpenStreetMap, Google Maps (si une clé est réglée,
 * dans la limite gratuite du mois) et les contacts entrants à relancer. Renvoie un bilan lisible.
 */
async function chercherProspects(env: Env): Promise<string> {
  const reg = registre(env);
  const r = reglages(env);
  const maintenant = Date.now();
  const cibles: Cible[] = [];
  const bilan: string[] = [];

  try {
    const carte = await chercherCibles(maintenant);
    cibles.push(...carte);
    bilan.push(`carte : ${carte.length}`);
  } catch (e) {
    console.error(`Prospection, OpenStreetMap : ${(e as Error).message}`);
    bilan.push('carte indisponible');
  }

  if (env.GOOGLE_PLACES_KEY) {
    const reste = await reg.requetesGoogleRestantes();
    if (reste > 0) {
      const g = await chercherGoogle(env.GOOGLE_PLACES_KEY, Math.min(reste, 60), maintenant);
      await reg.compterRequetesGoogle(g.requetes);
      cibles.push(...g.cibles);
      bilan.push(g.erreur ? `Google : ${g.cibles.length} (interrompu)` : `Google : ${g.cibles.length}`);
      if (g.erreur) console.error('Prospection, Google Maps :', g.erreur);
    } else {
      bilan.push('Google : limite gratuite du mois atteinte');
    }
  }

  const relances = ciblesRelance(await reg.conversations(1000), (await reg.lister(2000)) as unknown as FicheProspect[], r.nomResponsable, r.numeroAlerte, maintenant);
  cibles.push(...relances);
  bilan.push(`relances : ${relances.length}`);

  const { nouvelles, total } = await reg.ajouterCibles(cibles);
  return `${nouvelles} nouvelle(s) cible(s) (${bilan.join(', ')}). ${total} au total.`;
}

/** Onglet Prospection de la boîte (connexion déjà vérifiée). */
async function prospection(req: Request, url: URL, env: Env): Promise<Response> {
  const reg = registre(env);
  const nom = reglages(env).nomResponsable;
  if (url.pathname === '/boite/prospection' && req.method === 'GET') {
    const filtres = lireFiltres(url);
    const p = (await reg.pageCibles(filtres)) as PageCibles & { derniere?: { date: number; trouvees: number; nouvelles: number } };
    return pageProspection(p, Date.now(), nom, p.derniere, url.searchParams.get('m') ?? '', filtres);
  }
  if (url.pathname === '/boite/prospection/chercher' && req.method === 'POST') {
    return redirection(`/boite/prospection?m=${encodeURIComponent(await chercherProspects(env))}`);
  }
  if (url.pathname === '/boite/prospection/ajouter' && req.method === 'GET') return pageAjoutCible();
  if (url.pathname === '/boite/prospection/tournee' && req.method === 'GET') return pageTournee((await reg.ciblesTournee(150)) as Cible[], nom);
  if (url.pathname === '/boite/prospection/ajouter' && req.method === 'POST') {
    const f = await req.formData();
    const champ = (k: string) => String(f.get(k) ?? '');
    const secteur = champ('secteur') in SECTEURS ? (champ('secteur') as Secteur) : devinerSecteur(champ('nom'));
    const c = cibleManuelle(
      { nom: champ('nom'), telephone: champ('telephone'), secteur, lieu: champ('lieu'), lien: champ('lien'), note: champ('note') },
      champ('source') === 'partage' ? 'partage' : 'manuel',
      Date.now(),
    );
    if (!c) return pageAjoutCible({ erreur: 'Indiquez au moins le nom de l’entreprise.' });
    const { nouvelles } = await reg.ajouterCibles([c]);
    return redirection(`/boite/prospection?m=${encodeURIComponent(nouvelles ? `${c.nom} ajoutée.` : `${c.nom} est déjà dans la liste (même numéro).`)}`);
  }
  if (url.pathname === '/boite/prospection/importer' && req.method === 'POST') {
    const cibles = lireImport(String((await req.formData()).get('liste') ?? ''), Date.now());
    if (!cibles.length) return pageAjoutCible({ erreur: 'La liste est vide : une entreprise par ligne, « Nom ; téléphone ; quartier ».' });
    const { nouvelles } = await reg.ajouterCibles(cibles);
    return redirection(`/boite/prospection?m=${encodeURIComponent(`${nouvelles} entreprise(s) importée(s) sur ${cibles.length}.`)}`);
  }
  const m = url.pathname.match(/^\/boite\/prospection\/([a-z][\w-]{1,250})\/(ecrire|statut|whatsapp)$/);
  if (!m) return new Response('Introuvable', { status: 404 });
  const [, id, action] = m as unknown as [string, string, string];
  const c = await reg.lireCible(id);
  if (!c) return new Response('Cible introuvable', { status: 404 });
  if (action === 'ecrire' && req.method === 'GET' && c.telephone) {
    if (c.statut === 'a_contacter') await reg.modifierCible(id, { statut: 'contacte' });
    return redirection(lienWhatsApp(c.telephone, messageApproche(c, nom)));
  }
  if (action === 'whatsapp' && req.method === 'POST') {
    // « Pas de WhatsApp » (non) ou annulation (oui) ; une cible sans WhatsApp redevient « à contacter » par téléphone.
    const oui = String((await req.formData()).get('compte') ?? '') === 'oui';
    await reg.modifierCible(id, oui ? { whatsapp: true } : { whatsapp: false, statut: 'a_contacter' });
    return redirection('/boite/prospection');
  }
  if (action === 'statut' && req.method === 'POST') {
    const statut = String((await req.formData()).get('statut') ?? '');
    if (statut in STATUTS) await reg.modifierCible(id, { statut: statut as StatutCible });
    return redirection('/boite/prospection');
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
