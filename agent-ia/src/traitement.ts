/**
 * Le déroulé d'une conversation avec UN client.
 *
 * Chaque client a sa propre « boîte » (un Durable Object Cloudflare) qui traite
 * ses messages un par un, dans l'ordre. Quand un client envoie plusieurs
 * messages d'affilée (« Bonjour » / « je veux un logo » / « pour mon resto »),
 * on attend quelques secondes et l'agent répond une seule fois à l'ensemble.
 *
 * Ce fichier ne dépend pas de Cloudflare : tout ce qu'il utilise lui est donné
 * (stockage, réveil, envoi…), ce qui permet de le tester sur un ordinateur.
 */
import { adapterFormat, faireRepondre, type AppelClaude, type ContexteTour, type EntreeTour, type InfosProspection } from './agent.ts';
import { envoyerTexte, enBase64, telechargerPiece, type AccesMeta, type Fichier } from './meta.ts';
import { codeCreneau, dateLisible, lireCodeCreneau, type RendezVous } from './rendezvous.ts';
import type { DemandeSecours } from './secours.ts';
import type { Canal, EchoHumain, EtatConversation, MessageEntrant, Prospect, ResumeConversation, Tour } from './types.ts';

export interface Stockage {
  get<T>(cle: string): Promise<T | undefined>;
  put(cle: string, valeur: unknown): Promise<void>;
  delete(cle: string): Promise<unknown>;
}

export interface Dependances {
  stockage: Stockage;
  /** Programme un appel à reveil() dans `ms` millisecondes (remplace le précédent). */
  planifierReveil(ms: number): Promise<void>;
  acces: AccesMeta;
  appelClaude: AppelClaude;
  consignes: string;
  modele: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  nomResponsable: string;
  pauseHeures: number;
  delaiRegroupementMs: number;
  actif: boolean;
  /** Numéro WhatsApp du responsable (chiffres seulement), ou '' s'il n'y en a pas. */
  numeroResponsable: string;
  /** Envoie une alerte au responsable. Ne lève jamais d'erreur. */
  alerter(texte: string): Promise<boolean>;
  enregistrerProspect(p: Prospect): Promise<void>;
  /** Exécute une commande du responsable (#dire, #pause…) et renvoie la réponse. */
  commande?(texte: string): Promise<string>;
  /** Rend (et vide) les alertes qui n'ont pas pu partir, faute de fenêtre de 24 h ouverte. */
  recupererAlertes?(): Promise<string[]>;
  /** Transcrit un message vocal (facultatif). */
  transcrire?(fichier: Fichier): Promise<string | null>;
  /**
   * Secours gratuit (Workers AI), appelé seulement quand le crédit de l'API Claude est épuisé.
   * Renvoie une chaîne vide si la réponse est écartée.
   */
  secours?(demande: DemandeSecours): Promise<string>;
  /**
   * Si ce numéro WhatsApp a été contacté en prospection : ce qu'on lui a proposé.
   * La cible passe en « A répondu » ; `nouvelle` vaut vrai la première fois.
   */
  reponseProspection?(idClient: string): Promise<{ infos: InfosProspection; nouvelle: boolean } | null>;
  /** Prise de rendez-vous (facultatif). */
  agenda?: {
    /** Bloc <rendez_vous> pour ce client, ou null si la prise de rendez-vous est coupée. */
    bloc(canal: Canal, idClient: string): Promise<string | null>;
    reserver(r: Omit<RendezVous, 'id' | 'fin' | 'creeLe'>): Promise<{ ok: true; rdv: RendezVous } | { ok: false; libres: number[] }>;
    annuler(canal: Canal, idClient: string): Promise<RendezVous[]>;
    /** Adresse de la page Rendez-vous de la boîte, pour l'alerte. */
    lienAgenda: string;
  };
  /** Offres et tarifs à donner à l'agent (bloc <catalogue>), ou null s'il n'y en a pas. */
  catalogue?(): Promise<string | null>;
  /**
   * Relance automatique : délai après la dernière réponse de l'agent, si le client se tait.
   * Absent ou 0 : pas de relance.
   */
  relanceApresMs?: number;
  /** Met à jour la liste des conversations de la boîte de réception (facultatif, ne doit pas échouer). */
  indexer?(resume: ResumeConversation): Promise<void>;
  maintenant(): number;
}

export type Issue = 'doublon' | 'commande' | 'inactif' | 'pause' | 'en_attente';

/** Une relance part entre 8 h et 20 h au Bénin (UTC+1), et au plus tard 23 h après le dernier message du client. */
const RELANCE_DEBUT_H = 8;
const RELANCE_FIN_H = 20;
const RELANCE_FENETRE_MS = 23 * 3600_000; // la fenêtre gratuite de WhatsApp et Messenger est de 24 h
const BENIN_MS = 3600_000;

/**
 * Heure de la relance : `apresMs` après la réponse de l'agent, décalée à 8 h 30 si elle tombe la nuit.
 * Null si elle sortirait de la fenêtre de 24 h ouverte par le dernier message du client.
 */
export function heureRelance(dernierClient: number, reponse: number, apresMs: number): number | null {
  let t = reponse + apresMs;
  const local = new Date(t + BENIN_MS);
  const h = local.getUTCHours();
  if (h < RELANCE_DEBUT_H || h >= RELANCE_FIN_H) {
    const jour = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + (h >= RELANCE_FIN_H ? 1 : 0), RELANCE_DEBUT_H, 30);
    t = jour - BENIN_MS;
  }
  return t <= dernierClient + RELANCE_FENETRE_MS ? t : null;
}

/** Le client a clos la discussion : pas de relance. */
export function finDeDiscussion(texte: string): boolean {
  return /\b(au revoir|bonne (nuit|journée|soirée)|pas intéress|non merci|ça ira|ca ira|plus tard|stop|laissez|ne m'écrivez|je vais réfléchir|je reviens vers vous|je vous recontacte|je vous rappelle)/i.test(texte) || /^\s*(merci|ok merci|d'accord merci|merci beaucoup|ok)[\s.!👍🙏]*$/i.test(texte);
}

function prenomPour(nom?: string): string {
  const p = (nom ?? '').trim().split(/\s+/)[0] ?? '';
  return /^[A-Za-zÀ-ÿ'-]{2,20}$/.test(p) ? ` ${p}` : '';
}

/** Relance écrite sans IA, quand Claude n'est pas disponible. */
export function relanceModele(e: EtatConversation): string {
  const bonjour = `Bonjour${prenomPour(e.nomProfil)} !`;
  return e.prospectLe
    ? `${bonjour} Votre demande est bien prise en compte. Avez-vous d'autres précisions à ajouter pour votre devis ? Je suis là si vous avez une question.`
    : `${bonjour} Je reviens vers vous au sujet de votre projet : avez-vous une question ? Je peux aussi vous préparer un devis gratuit, il suffit de me répondre ici.`;
}

const CONSIGNE_RELANCE =
  "[Relance automatique : la personne n'a pas répondu à ton dernier message depuis quelques heures. Écris UNE relance courte (2 phrases au plus, moins de 40 mots), chaleureuse et sans insistance, qui rappelle son projet et pose une question simple pour avancer. Ne répète pas ton message précédent. Si la discussion était terminée (elle a dit au revoir, n'est pas intéressée, a obtenu ce qu'elle voulait ou attend un retour de l'équipe), réponds exactement PAS_DE_RELANCE.]";

const ALERTE_REPETEE_APRES_MS = 2 * 60 * 60 * 1000; // pas plus d'une alerte « reprendre la main » toutes les 2 h
const MEDIAS_MAX = 4;
const TOURS_GARDES = 200;

export function refClient(canal: Canal, idClient: string): string {
  return canal === 'whatsapp' ? idClient : `m:${idClient}`;
}

export class Traitement {
  private readonly d: Dependances;
  constructor(dependances: Dependances) {
    this.d = dependances;
  }

  // -------------------------------------------------------------------------
  // Réception
  // -------------------------------------------------------------------------

  async recevoir(m: MessageEntrant): Promise<Issue> {
    const vus = (await this.d.stockage.get<string[]>('vus')) ?? [];
    if (vus.includes(m.idMessage)) return 'doublon'; // Meta renvoie parfois le même message
    vus.push(m.idMessage);
    await this.d.stockage.put('vus', vus.slice(-200));

    const texte = m.texte?.trim() ?? '';
    const parResponsable = m.canal === 'whatsapp' && !!this.d.numeroResponsable && m.idClient === this.d.numeroResponsable;

    // Le responsable vient d'écrire : la fenêtre de 24 h est ouverte, on lui livre les alertes gardées.
    if (parResponsable && this.d.recupererAlertes) {
      const enAttente = await this.d.recupererAlertes();
      if (enAttente.length) {
        await this.d.alerter(`Alertes reçues pendant votre absence (${enAttente.length}) :\n\n${enAttente.join('\n\n-----\n\n')}`);
      }
    }

    if (parResponsable && texte.startsWith('#') && this.d.commande) {
      const reponse = await this.d.commande(texte);
      await envoyerTexte(this.d.acces, m.canal, m.idClient, reponse).catch((e) => console.error('Réponse à la commande non envoyée :', e));
      return 'commande';
    }

    const etat = await this.modifier(m.canal, m.idClient, (e) => {
      if (m.nomProfil) e.nomProfil = m.nomProfil;
    });

    if (!this.d.actif || this.enPause(etat)) {
      const resume = resumerSansMedias(m);
      await this.modifier(m.canal, m.idClient, (e) => ajouterTour(e, 'client', resume, this.d.maintenant()));
      if (!this.d.actif || etat.pauseRaison !== 'echo') await this.transmettreAuResponsable(etat, resume);
      return this.d.actif ? 'pause' : 'inactif';
    }

    const attente = (await this.d.stockage.get<MessageEntrant[]>('attente')) ?? [];
    attente.push(m);
    await this.d.stockage.put('attente', attente);
    await this.d.planifierReveil(this.d.delaiRegroupementMs);
    return 'en_attente';
  }

  /** Un humain a répondu depuis l'application : l'agent se met en retrait. */
  async echoHumain(e: EchoHumain): Promise<void> {
    const vus = (await this.d.stockage.get<string[]>('vus')) ?? [];
    if (vus.includes(e.idMessage)) return;
    vus.push(e.idMessage);
    await this.d.stockage.put('vus', vus.slice(-200));
    await this.modifier(e.canal, e.idClient, (etat) => {
      if (e.texte) ajouterTour(etat, 'humain', e.texte, this.d.maintenant());
      etat.pauseJusqua = this.d.maintenant() + this.d.pauseHeures * 3600_000;
      etat.pauseRaison = 'echo';
    });
  }

  /** Commande #dire : le responsable écrit au client avec le numéro de l'agence. */
  async messageDuResponsable(canal: Canal, idClient: string, texte: string): Promise<string> {
    try {
      await envoyerTexte(this.d.acces, canal, idClient, texte);
    } catch (e) {
      return `Message non envoyé : ${(e as Error).message}. Si le client n'a pas écrit depuis plus de 24 h, Meta bloque les messages libres : contactez-le directement.`;
    }
    await this.modifier(canal, idClient, (etat) => {
      ajouterTour(etat, 'humain', texte, this.d.maintenant());
      etat.pauseJusqua = this.d.maintenant() + this.d.pauseHeures * 3600_000;
      etat.pauseRaison = 'relais';
    });
    return `Envoyé. L'agent est en pause ${this.d.pauseHeures} h pour ce client : ses messages vous seront transférés. Pour le relancer : #reprendre ${refClient(canal, idClient)}`;
  }

  async pause(canal: Canal, idClient: string): Promise<string> {
    await this.modifier(canal, idClient, (e) => {
      e.pauseJusqua = this.d.maintenant() + this.d.pauseHeures * 3600_000;
      e.pauseRaison = 'manuelle';
    });
    return `Agent en pause ${this.d.pauseHeures} h pour ${refClient(canal, idClient)}. Ses messages vous seront transférés.`;
  }

  async reprendre(canal: Canal, idClient: string): Promise<string> {
    await this.modifier(canal, idClient, (e) => {
      delete e.pauseJusqua;
      delete e.pauseRaison;
    });
    return `L'agent répond de nouveau à ${refClient(canal, idClient)}.`;
  }

  async lireEtat(): Promise<EtatConversation | undefined> {
    return this.d.stockage.get<EtatConversation>('etat');
  }

  // -------------------------------------------------------------------------
  // Réponse (appelée quelques secondes après le dernier message reçu)
  // -------------------------------------------------------------------------

  async reveil(): Promise<void> {
    const attente = (await this.d.stockage.get<MessageEntrant[]>('attente')) ?? [];
    if (!attente.length) return;
    await this.d.stockage.delete('attente');
    const { canal, idClient } = attente[0]!;

    const etat = (await this.d.stockage.get<EtatConversation>('etat')) ?? nouvelEtat(canal, idClient, this.d.maintenant());
    const entree = await this.preparerEntree(attente);

    if (!this.d.actif || this.enPause(etat)) {
      await this.modifier(canal, idClient, (e) => ajouterTour(e, 'client', entree.texte, this.d.maintenant()));
      return;
    }

    // Un prospect contacté qui répond : l'agent reprend la proposition, et le responsable est prévenu.
    let prospection: InfosProspection | undefined;
    if (canal === 'whatsapp' && this.d.reponseProspection) {
      const r = await this.d.reponseProspection(idClient).catch((e) => {
        console.warn('Prospection, recherche du numéro :', e);
        return null;
      });
      if (r) {
        prospection = r.infos;
        if (r.nouvelle) {
          await this.d.alerter(
            `Un prospect a répondu : ${r.infos.entreprise} (${nomAffiche(etat)}).\nMessage : ${couper(entree.texte, 600)}\nL'agent lui répond et reprend la proposition (${r.infos.offre}).\n${lienClient(canal, idClient)}`,
          );
        }
      }
    }

    const catalogue = this.d.catalogue ? await this.d.catalogue().catch(() => null) : null;
    const agenda = this.d.agenda
      ? await this.d.agenda.bloc(canal, idClient).catch((e) => {
          console.warn('Agenda illisible :', e);
          return null;
        })
      : null;

    const contexte: ContexteTour = {
      canal,
      ...(prospection ? { prospection } : {}),
      ...(catalogue ? { catalogue } : {}),
      ...(agenda ? { agenda } : {}),
      ...(etat.nomProfil ? { nomProfil: etat.nomProfil } : {}),
      maintenant: new Date(this.d.maintenant()),
      ...(etat.prospectLe ? { prospectLe: etat.prospectLe } : {}),
      ...(etat.responsablePrevenuLe ? { responsablePrevenuLe: etat.responsablePrevenuLe } : {}),
      premierMessage: etat.tours.length === 0,
    };

    let reponse = '';
    let echec = '';
    let parSecours = false;
    try {
      const resultat = await faireRepondre({
        appelClaude: this.d.appelClaude,
        consignes: this.d.consignes,
        modele: this.d.modele,
        effort: this.d.effort,
        nomResponsable: this.d.nomResponsable,
        historique: etat.tours,
        entree,
        contexte,
        executerOutil: (nom, donnees) => this.executerOutil(canal, idClient, nom, donnees),
      });
      reponse = resultat.reponse;
      if (resultat.refus) echec = 'le modèle a refusé de répondre';
      else if (!reponse) echec = 'réponse vide';
    } catch (e) {
      echec = raisonEchec(e);
      const { status, type } = (e ?? {}) as { status?: unknown; type?: unknown };
      console.error(`Erreur de l’agent (statut ${String(status)}, ${String(type)}) : ${echec}`, e);
      // Claude inutilisable (crédit épuisé, clé refusée) : le modèle gratuit de Workers AI répond à sa place.
      if (claudeInutilisable(e) && this.d.secours) {
        try {
          reponse = await this.d.secours({ historique: etat.tours, entree, contexte });
          if (reponse) parSecours = true;
          else echec += ' ; réponse de secours écartée (prix, délai ou texte vide)';
        } catch (err) {
          echec += ` ; secours gratuit indisponible (${(err as Error).message})`;
          console.error('Secours Workers AI :', err);
        }
      }
    }

    if (echec) {
      if (!parSecours) {
        reponse = 'Merci pour votre message ! Je regarde votre demande et je reviens vers vous ici même très vite.';
      }
      const deja = etat.responsablePrevenuLe && this.d.maintenant() - etat.responsablePrevenuLe < ALERTE_REPETEE_APRES_MS;
      if (!deja) {
        const tete = parSecours
          ? `L'agent de secours gratuit a répondu à ${nomAffiche(etat)} sur ${nomCanal(canal)} (${echec}). Il n'enregistre pas les prospects : reprenez cette conversation.`
          : `L'agent n'a pas pu répondre (${echec}) à ${nomAffiche(etat)} sur ${nomCanal(canal)}.`;
        const envoye = parSecours ? `\nRéponse envoyée : ${couper(reponse, 600)}` : '';
        const suite = parSecours
          ? `\nPour recevoir ses prochains messages : #pause ${refClient(canal, idClient)}`
          : '';
        await this.d.alerter(
          `${tete}\nMessage : ${couper(entree.texte, 600)}${envoye}\n${lienClient(canal, idClient)}${suite}`,
        );
        await this.modifier(canal, idClient, (e) => (e.responsablePrevenuLe = this.d.maintenant()));
      }
    }

    const texte = adapterFormat(reponse, canal);
    // Un humain a peut-être pris la main pendant que l'agent réfléchissait.
    const frais = await this.d.stockage.get<EtatConversation>('etat');
    const toursAjoutes: Array<[Tour['role'], string]> = [['client', entree.texte]];
    if (!frais || !this.enPause(frais)) {
      try {
        await envoyerTexte(this.d.acces, canal, idClient, texte);
        toursAjoutes.push(['agent', texte]);
      } catch (e) {
        console.error('Réponse non envoyée :', e);
        await this.d.alerter(`Réponse de l'agent non envoyée à ${nomAffiche(etat)} (${nomCanal(canal)}) : ${(e as Error).message}`);
      }
    }
    const apres = await this.modifier(canal, idClient, (e) => {
      for (const [role, t] of toursAjoutes) ajouterTour(e, role, t, this.d.maintenant());
    });
    await this.prevoirRelance(apres);
  }

  // -------------------------------------------------------------------------
  // Relance automatique (une seule, si le client se tait après une réponse de l'agent)
  // -------------------------------------------------------------------------

  private async prevoirRelance(e: EtatConversation): Promise<void> {
    await this.d.stockage.delete('relance');
    const apresMs = this.d.relanceApresMs ?? 0;
    const dernier = e.tours.at(-1);
    const client = e.tours.findLast((t) => t.role === 'client');
    if (!apresMs || dernier?.role !== 'agent' || !client || finDeDiscussion(client.texte)) return;
    const a = heureRelance(client.date, dernier.date, apresMs);
    if (a) await this.d.stockage.put('relance', { a, pour: client.date });
  }

  /** Heure de la relance prévue, s'il y en a une. */
  async relancePrevue(): Promise<number | null> {
    return (await this.d.stockage.get<{ a: number }>('relance'))?.a ?? null;
  }

  /** À appeler au réveil : envoie la relance si elle est due et toujours utile. Renvoie vrai si elle est partie. */
  async relancer(): Promise<boolean> {
    const r = await this.d.stockage.get<{ a: number; pour: number }>('relance');
    const maintenant = this.d.maintenant();
    if (!r || r.a > maintenant) return false;
    await this.d.stockage.delete('relance');
    const etat = await this.d.stockage.get<EtatConversation>('etat');
    if (!etat || !this.d.actif || this.enPause(etat)) return false;
    const client = etat.tours.findLast((t) => t.role === 'client');
    // Le client a répondu, un humain a écrit, ou la fenêtre de 24 h va se fermer : on ne relance pas.
    if (etat.tours.at(-1)?.role !== 'agent' || !client || client.date !== r.pour) return false;
    if (maintenant - client.date > RELANCE_FENETRE_MS) return false;
    // L'équipe a été prévenue après ce message : c'est elle qui reprend, pas de relance automatique.
    if (etat.responsablePrevenuLe && etat.responsablePrevenuLe >= client.date) return false;

    let texte = '';
    try {
      const catalogue = this.d.catalogue ? await this.d.catalogue().catch(() => null) : null;
      const resultat = await faireRepondre({
        appelClaude: this.d.appelClaude,
        consignes: this.d.consignes,
        modele: this.d.modele,
        effort: this.d.effort,
        nomResponsable: this.d.nomResponsable,
        historique: etat.tours,
        entree: { texte: CONSIGNE_RELANCE, medias: [] },
        contexte: {
          canal: etat.canal,
          ...(catalogue ? { catalogue } : {}),
          ...(etat.nomProfil ? { nomProfil: etat.nomProfil } : {}),
          maintenant: new Date(maintenant),
          ...(etat.prospectLe ? { prospectLe: etat.prospectLe } : {}),
          premierMessage: false,
        },
        executerOutil: async () => "Pas d'outil pendant une relance : écris seulement le message.",
      });
      texte = resultat.refus ? '' : resultat.reponse.trim();
      if (!texte || texte.includes('PAS_DE_RELANCE')) return false;
    } catch (e) {
      if (!claudeInutilisable(e)) {
        console.error('Relance non rédigée :', e);
        return false;
      }
      texte = relanceModele(etat); // sans crédit Claude : message type, sans prix ni promesse
    }

    const message = adapterFormat(texte, etat.canal);
    try {
      await envoyerTexte(this.d.acces, etat.canal, etat.idClient, message);
    } catch (e) {
      console.error('Relance non envoyée :', e);
      return false;
    }
    await this.modifier(etat.canal, etat.idClient, (e) => ajouterTour(e, 'agent', message, this.d.maintenant()));
    return true;
  }

  // -------------------------------------------------------------------------
  // Outils de l'agent
  // -------------------------------------------------------------------------

  private async executerOutil(canal: Canal, idClient: string, nom: string, donnees: Record<string, unknown>): Promise<string> {
    const etat = await this.modifier(canal, idClient, () => {});
    const maintenant = this.d.maintenant();

    if (nom === 'enregistrer_prospect') {
      const p: Prospect = {
        canal,
        idClient,
        ...(etat.nomProfil ? { nomProfil: etat.nomProfil } : {}),
        nom: texte(donnees.nom),
        entreprise: texte(donnees.entreprise),
        activite: texte(donnees.activite),
        ville: texte(donnees.ville),
        services: Array.isArray(donnees.services) ? donnees.services.map(String) : [],
        aDejaUnLogo: texte(donnees.a_deja_un_logo) || 'inconnu',
        resume: texte(donnees.resume),
        date: maintenant,
      };
      await this.d.enregistrerProspect(p);
      await this.d.alerter(alerteProspect(p, !!etat.prospectLe));
      await this.modifier(canal, idClient, (e) => (e.prospectLe = maintenant));
      return 'Prospect enregistré, l’équipe est prévenue. Dis au client que tu prépares son devis et que tu reviens vers lui ici même, sans citer de nom.';
    }

    if (nom === 'prevenir_responsable') {
      if (etat.responsablePrevenuLe && maintenant - etat.responsablePrevenuLe < ALERTE_REPETEE_APRES_MS) {
        return 'L’équipe a déjà été prévenue il y a moins de 2 h : inutile de la relancer, rassure la personne sans citer de nom.';
      }
      const raison = RAISONS[texte(donnees.raison)] ?? texte(donnees.raison);
      await this.d.alerter(
        [
          `Un client attend votre réponse (${nomCanal(canal)})`,
          `Client : ${nomAffiche(etat)}`,
          `Raison : ${raison}`,
          `Résumé : ${texte(donnees.resume)}`,
          lienClient(canal, idClient),
        ].join('\n'),
      );
      await this.modifier(canal, idClient, (e) => (e.responsablePrevenuLe = maintenant));
      return 'L’équipe est prévenue. Dis au client que tu t’en occupes et que tu reviens vers lui ici même, sans citer de nom.';
    }

    if (nom === 'reserver_rendez_vous') {
      if (!this.d.agenda) return 'La prise de rendez-vous n’est pas disponible : appelle prevenir_responsable (raison rendez_vous).';
      const debut = lireCodeCreneau(texte(donnees.creneau));
      if (debut === null) return 'Code de créneau illisible : reprends exactement un code entre crochets du bloc <rendez_vous>.';
      const r = await this.d.agenda.reserver({
        debut,
        canal,
        idClient,
        nom: texte(donnees.nom) || etat.nomProfil || '',
        entreprise: texte(donnees.entreprise),
        telephone: texte(donnees.telephone) || (canal === 'whatsapp' ? `+${idClient}` : ''),
        objet: texte(donnees.objet),
      });
      if (!r.ok) {
        const libres = r.libres.map((t) => `- ${dateLisible(t)} [${codeCreneau(t)}]`).join('\n');
        return `Ce créneau n’est pas (ou plus) libre. ${libres ? `Créneaux libres :\n${libres}\nPropose-en deux ou trois.` : 'Plus aucun créneau libre : appelle prevenir_responsable (raison rendez_vous).'}`;
      }
      const duree = Math.round((r.rdv.fin - r.rdv.debut) / 60_000);
      await this.d.alerter(
        [
          `Nouveau rendez-vous : ${dateLisible(r.rdv.debut)} (${duree} min)`,
          `Client : ${r.rdv.nom || nomAffiche(etat)}${r.rdv.entreprise ? ` · ${r.rdv.entreprise}` : ''}`,
          `Objet : ${r.rdv.objet || 'non précisé'}`,
          `Téléphone : ${r.rdv.telephone || 'non donné'}`,
          `Agenda : ${this.d.agenda.lienAgenda}`,
          lienClient(canal, idClient),
        ].join('\n'),
      );
      return `Rendez-vous réservé : ${dateLisible(r.rdv.debut)} (heure du Bénin), ${duree} minutes. Confirme-le au client en une ou deux phrases, en reprenant le jour et l'heure, et dis qu'un conseiller de l'équipe le contactera ${r.rdv.telephone ? `au ${r.rdv.telephone}` : 'ici'} à cette heure-là. Ne cite aucun nom.`;
    }

    if (nom === 'annuler_rendez_vous') {
      if (!this.d.agenda) return 'La prise de rendez-vous n’est pas disponible : appelle prevenir_responsable (raison rendez_vous).';
      const annules = await this.d.agenda.annuler(canal, idClient);
      if (!annules.length) return 'Cette personne n’a aucun rendez-vous à venir.';
      await this.d.alerter(
        [`Rendez-vous annulé (${texte(donnees.raison) || 'sans raison'}) :`, ...annules.map((r) => `- ${dateLisible(r.debut)} · ${r.nom || nomAffiche(etat)}`), lienClient(canal, idClient)].join('\n'),
      );
      return `Annulé : ${annules.map((r) => dateLisible(r.debut)).join(', ')}. Si la personne veut un autre moment, propose des créneaux du bloc <rendez_vous> puis réserve.`;
    }

    throw new Error(`Outil inconnu : ${nom}`);
  }

  // -------------------------------------------------------------------------
  // Petits utilitaires
  // -------------------------------------------------------------------------

  private enPause(e: EtatConversation): boolean {
    return !!e.pauseJusqua && e.pauseJusqua > this.d.maintenant();
  }

  /** Lit l'état, applique la modification et l'enregistre aussitôt. */
  private async modifier(canal: Canal, idClient: string, fn: (e: EtatConversation) => void): Promise<EtatConversation> {
    const e = (await this.d.stockage.get<EtatConversation>('etat')) ?? nouvelEtat(canal, idClient, this.d.maintenant());
    const pauseAvant = e.pauseJusqua;
    fn(e);
    // Un humain prend la main (pause, réponse depuis l'application ou la boîte) : plus de relance automatique.
    if (e.pauseJusqua && e.pauseJusqua !== pauseAvant) await this.d.stockage.delete('relance');
    e.majLe = this.d.maintenant();
    await this.d.stockage.put('etat', e);
    if (this.d.indexer) await this.d.indexer(resumer(e)).catch((err) => console.warn('Boîte de réception non mise à jour :', err));
    return e;
  }

  private async transmettreAuResponsable(etat: EtatConversation, texte: string): Promise<void> {
    if (!this.d.numeroResponsable) return;
    await this.d.alerter(
      `Message de ${nomAffiche(etat)} (${nomCanal(etat.canal)}, agent ${this.d.actif ? 'en pause' : 'désactivé'}) :\n${couper(texte, 1500)}\nRépondre : #dire ${refClient(etat.canal, etat.idClient)} votre message`,
    );
  }

  /** Rassemble les messages en attente : texte, images, PDF, vocaux transcrits. */
  private async preparerEntree(messages: MessageEntrant[]): Promise<EntreeTour> {
    const lignes: string[] = [];
    const medias: EntreeTour['medias'] = [];

    for (const m of messages) {
      const parties: string[] = [];
      let vocalTranscrit = false;
      for (const p of m.pieces ?? []) {
        try {
          if (p.genre === 'audio') {
            if (!this.d.transcrire) continue;
            const fichier = await telechargerPiece(this.d.acces, p, 20 * 1024 * 1024);
            const transcription = fichier ? await this.d.transcrire(fichier) : null;
            if (transcription) {
              parties.push(`[Message vocal, transcrit automatiquement (des mots peuvent être mal compris) : « ${transcription} »]`);
              vocalTranscrit = true;
            }
            continue;
          }
          const nomGenre = p.genre === 'image' ? 'une image' : `un document PDF${p.nomFichier ? ` (« ${p.nomFichier} »)` : ''}`;
          if (medias.length >= MEDIAS_MAX) {
            parties.push(`[La personne a envoyé ${nomGenre}, non affiché car il y en a trop d'un coup]`);
            continue;
          }
          const fichier = await telechargerPiece(this.d.acces, p, p.genre === 'image' ? 5 * 1024 * 1024 : 10 * 1024 * 1024);
          const mimeOk = p.genre === 'image' ? /^image\/(jpeg|png|gif|webp)$/.test(fichier?.mime ?? '') : true;
          if (fichier && mimeOk) {
            medias.push({ genre: p.genre, mime: p.genre === 'pdf' ? 'application/pdf' : fichier.mime, base64: enBase64(fichier.octets) });
            parties.push(`[La personne a envoyé ${nomGenre}, visible dans ce message]`);
          } else {
            parties.push(`[La personne a envoyé ${nomGenre}, mais il n'a pas pu être ouvert]`);
          }
        } catch (e) {
          console.warn('Pièce jointe illisible :', (e as Error).message);
          parties.push('[La personne a envoyé une pièce jointe qui n’a pas pu être ouverte]');
        }
      }
      if (m.nonLu && !vocalTranscrit) {
        parties.push(`[La personne a envoyé ${m.nonLu}. Tu ne peux pas l'ouvrir : si c'est utile, demande-lui gentiment de l'écrire en quelques mots.]`);
      }
      if (m.texte?.trim()) parties.push(m.texte.trim());
      if (parties.length) lignes.push(parties.join('\n'));
    }
    return { texte: lignes.join('\n'), medias };
  }
}

// ---------------------------------------------------------------------------

const RAISONS: Record<string, string> = {
  demande_humain: 'veut parler à une personne',
  devis_ou_prix: 'veut un devis chiffré, un prix ou un délai',
  rendez_vous: 'veut un rendez-vous',
  reclamation: 'réclamation ou mécontentement',
  projet_en_cours: 'projet déjà en cours',
  partenariat: 'partenariat ou autre sujet',
  question_sans_reponse: "question à laquelle l'agent ne sait pas répondre",
  autre: 'autre',
};

const SERVICES: Record<string, string> = {
  logo: 'logo',
  site_web: 'site web',
  fiche_google: 'fiche Google',
  reseaux_sociaux: 'réseaux sociaux',
  video_motion_design: 'vidéo motion design',
  agent_ia: 'agent IA WhatsApp',
  autre: 'autre',
};

export function resumer(e: EtatConversation): ResumeConversation {
  const dernier = e.tours.at(-1);
  const dernierClient = e.tours.findLast((t) => t.role === 'client');
  return {
    canal: e.canal,
    idClient: e.idClient,
    ...(e.nomProfil ? { nomProfil: e.nomProfil } : {}),
    ...(dernier ? { dernier } : {}),
    ...(dernierClient ? { dernierClientLe: dernierClient.date } : {}),
    ...(() => {
      let n = 0;
      for (let i = e.tours.length - 1; i >= 0 && e.tours[i]!.role === 'client'; i--) n++;
      return n ? { nonRepondus: n } : {};
    })(),
    ...(e.pauseJusqua ? { pauseJusqua: e.pauseJusqua } : {}),
    majLe: e.majLe,
  };
}

function nouvelEtat(canal: Canal, idClient: string, maintenant: number): EtatConversation {
  return { canal, idClient, tours: [], creeLe: maintenant, majLe: maintenant };
}

function ajouterTour(e: EtatConversation, role: Tour['role'], texte: string, date: number): void {
  if (!texte.trim()) return;
  e.tours.push({ role, texte, date });
  if (e.tours.length > TOURS_GARDES) e.tours = e.tours.slice(-TOURS_GARDES);
}

function resumerSansMedias(m: MessageEntrant): string {
  const parties: string[] = [];
  for (const p of m.pieces ?? []) {
    if (p.genre === 'image') parties.push('[Image]');
    if (p.genre === 'pdf') parties.push(`[Document PDF${p.nomFichier ? ` « ${p.nomFichier} »` : ''}]`);
  }
  if (m.nonLu) parties.push(`[${m.nonLu}]`);
  if (m.texte?.trim()) parties.push(m.texte.trim());
  return parties.join(' ');
}

function texte(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function couper(t: string, max: number): string {
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function nomCanal(c: Canal): string {
  return c === 'whatsapp' ? 'WhatsApp' : 'Messenger';
}

function nomAffiche(e: EtatConversation): string {
  const ident = e.canal === 'whatsapp' ? `+${e.idClient}` : 'page Facebook';
  return e.nomProfil ? `${e.nomProfil} (${ident})` : ident;
}

export function lienClient(canal: Canal, idClient: string): string {
  return canal === 'whatsapp'
    ? `Écrire depuis votre téléphone : https://wa.me/${idClient}\nOu avec le numéro de l'agence : #dire ${idClient} votre message`
    : `Répondre dans la boîte de réception de la page : https://business.facebook.com/latest/inbox\nOu par l'agent : #dire m:${idClient} votre message`;
}

function alerteProspect(p: Prospect, miseAJour: boolean): string {
  const ou = (v: string) => v || '?';
  return [
    `${miseAJour ? 'Prospect mis à jour' : 'Nouveau prospect'} (${nomCanal(p.canal)})`,
    `Nom : ${ou(p.nom)}${p.nomProfil && p.nomProfil !== p.nom ? ` (profil : ${p.nomProfil})` : ''}`,
    `Entreprise : ${ou(p.entreprise)} | Activité : ${ou(p.activite)} | Ville : ${ou(p.ville)}`,
    `Services : ${p.services.map((s) => SERVICES[s] ?? s).join(', ') || '?'} | Logo existant : ${p.aDejaUnLogo}`,
    `Besoin : ${ou(p.resume)}`,
    lienClient(p.canal, p.idClient),
  ].join('\n');
}

/** L'API Claude refuse l'appel faute de crédit (erreur 402, type billing_error). */
export function estCreditEpuise(e: unknown): boolean {
  const { status, type, message } = (e ?? {}) as { status?: unknown; type?: unknown; message?: unknown };
  // Sans crédit, l'API peut aussi répondre 400 « Your credit balance is too low… ».
  return status === 402 || type === 'billing_error' || (status === 400 && /credit balance/i.test(String(message)));
}

/** Claude ne répondra pas tant que le responsable n'agit pas : crédit épuisé, clé refusée ou sans droits. */
export function claudeInutilisable(e: unknown): boolean {
  const { status, type } = (e ?? {}) as { status?: unknown; type?: unknown };
  return (
    estCreditEpuise(e) ||
    status === 401 ||
    status === 403 ||
    type === 'authentication_error' ||
    type === 'permission_error'
  );
}

/** Explique en clair les pannes de l'API Claude qui demandent une action du responsable. */
export function raisonEchec(e: unknown): string {
  const { status, type } = (e ?? {}) as { status?: unknown; type?: unknown };
  if (estCreditEpuise(e)) {
    return 'crédit de l’API Claude épuisé : rechargez-le sur platform.claude.com, rubrique Billing';
  }
  if (status === 401 || type === 'authentication_error') {
    return 'clé API Claude refusée : vérifiez le secret ANTHROPIC_API_KEY';
  }
  return e instanceof Error ? e.message : String(e);
}
