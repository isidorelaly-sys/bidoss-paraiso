/**
 * Le cerveau de l'agent : envoie la conversation à Claude, exécute les outils
 * qu'il demande (enregistrer un prospect, prévenir le responsable) et renvoie
 * le texte à envoyer au client.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { Canal, Tour } from './types.ts';

export type ParamsClaude = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type ReponseClaude = Anthropic.Beta.Messages.BetaMessage;
/** Fonction qui appelle l'API (remplaçable dans les tests). */
export type AppelClaude = (params: ParamsClaude) => Promise<ReponseClaude>;

export const OUTILS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'enregistrer_prospect',
    description:
      "Enregistre la demande de la personne dans le fichier des prospects de BIDOSS PARAISO et prévient le responsable pour qu'il prépare le devis. À appeler dès que tu connais le besoin ET le nom de la personne ou de son entreprise. Appelle-le de nouveau si la personne ajoute une information importante : le nouvel enregistrement complète l'ancien. Mets une chaîne vide pour ce que tu ne sais pas.",
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['nom', 'entreprise', 'activite', 'ville', 'services', 'a_deja_un_logo', 'resume'],
      properties: {
        nom: { type: 'string', description: 'Nom ou prénom de la personne.' },
        entreprise: { type: 'string', description: "Nom de l'entreprise ou du projet." },
        activite: { type: 'string', description: 'Secteur ou activité (restaurant, boutique, école…).' },
        ville: { type: 'string', description: "Ville ou zone d'activité." },
        services: {
          type: 'array',
          description: 'Services souhaités.',
          items: {
            type: 'string',
            enum: ['logo', 'site_web', 'fiche_google', 'reseaux_sociaux', 'video_motion_design', 'agent_ia', 'autre'],
          },
        },
        a_deja_un_logo: { type: 'string', enum: ['oui', 'non', 'inconnu'] },
        resume: {
          type: 'string',
          description:
            "Le besoin en 1 à 3 phrases, avec les détails utiles au devis : objectif, ce qui existe déjà, budget ou date limite s'ils ont été donnés.",
        },
      },
    },
  },
  {
    name: 'prevenir_responsable',
    description:
      "Prévient immédiatement le responsable de BIDOSS PARAISO (par WhatsApp) qu'un humain doit reprendre cette conversation. L'agent continue de répondre en attendant.",
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['raison', 'resume'],
      properties: {
        raison: {
          type: 'string',
          enum: ['demande_humain', 'devis_ou_prix', 'rendez_vous', 'reclamation', 'projet_en_cours', 'partenariat', 'question_sans_reponse', 'autre'],
        },
        resume: { type: 'string', description: 'Ce que veut la personne, en une ou deux phrases, pour que le responsable comprenne sans tout relire.' },
      },
    },
  },
  {
    name: 'reserver_rendez_vous',
    description:
      "Réserve un rendez-vous sur un créneau libre du bloc <rendez_vous> du contexte, et prévient l'équipe. À appeler seulement quand la personne a choisi un créneau de cette liste. Mets une chaîne vide pour ce que tu ne sais pas.",
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['creneau', 'nom', 'entreprise', 'telephone', 'objet'],
      properties: {
        creneau: { type: 'string', description: 'Le code du créneau choisi, tel qu’il est écrit entre crochets dans le bloc <rendez_vous> (ex. 2026-12-23 10:00).' },
        nom: { type: 'string', description: 'Nom ou prénom de la personne.' },
        entreprise: { type: 'string', description: "Nom de l'entreprise ou du projet." },
        telephone: { type: 'string', description: 'Numéro où la joindre, si elle en a donné un autre que celui de cette conversation.' },
        objet: { type: 'string', description: 'Le sujet du rendez-vous en une phrase (services souhaités, besoin).' },
      },
    },
  },
  {
    name: 'annuler_rendez_vous',
    description: "Annule le ou les rendez-vous à venir de cette personne (pour annuler ou déplacer un rendez-vous) et prévient l'équipe.",
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['raison'],
      properties: { raison: { type: 'string', description: 'Pourquoi, en quelques mots (déplacement, empêchement…).' } },
    },
  },
];

/** Ce que l'agent reçoit pour ce tour : du texte, et éventuellement des images ou des PDF. */
export interface EntreeTour {
  texte: string;
  medias: Array<{ genre: 'image' | 'pdf'; mime: string; base64: string }>;
}

export interface ContexteTour {
  canal: Canal;
  nomProfil?: string;
  maintenant: Date;
  prospectLe?: number;
  responsablePrevenuLe?: number;
  premierMessage: boolean;
  /** Cette personne a été contactée en prospection : ce qu'on lui a proposé. */
  prospection?: InfosProspection;
  /** Offres et tarifs fixés par le responsable (bloc <catalogue>), s'il y en a. */
  catalogue?: string;
  /** Bloc <rendez_vous> : créneaux libres et rendez-vous déjà pris par cette personne. */
  agenda?: string;
}

/** Ce que l'agent doit savoir quand un prospect contacté répond. */
export interface InfosProspection {
  entreprise: string;
  metier: string;
  /** Offre proposée, ou « relance » pour un ancien contact relancé. */
  offre: string;
  objectif: string;
  argumentCle: string;
}

export interface OptionsAgent {
  appelClaude: AppelClaude;
  consignes: string;
  modele: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  nomResponsable: string;
  historique: Tour[];
  entree: EntreeTour;
  contexte: ContexteTour;
  /** Exécute un outil et renvoie le texte à donner à Claude comme résultat. */
  executerOutil: (nom: string, donnees: Record<string, unknown>) => Promise<string>;
}

export interface ResultatAgent {
  reponse: string;
  refus: boolean;
  outilsAppeles: string[];
}

const TOURS_MAX_HISTORIQUE = 40;
const ITERATIONS_MAX = 5;

/** Modèles qui acceptent les replis côté serveur (`fallbacks`). Haiku 5.5 n'en a pas. */
const MODELES_AVEC_REPLI = new Set([
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-6',
  'claude-sonnet-5-5',
]);

export function accepteRepli(modele: string): boolean {
  return MODELES_AVEC_REPLI.has(modele);
}

/** Sonnet 5.6 et Opus 5.6 : la sortie n'a pas respecté le schéma d'un outil. */
function echecSchema(r: ReponseClaude): boolean {
  return (r.stop_reason as string) === 'schema_enforcement_failed';
}

/** Fait répondre l'agent au dernier message du client. */
export async function faireRepondre(o: OptionsAgent): Promise<ResultatAgent> {
  const contenuClient: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const m of o.entree.medias) {
    if (m.genre === 'image') {
      contenuClient.push({
        type: 'image',
        source: { type: 'base64', media_type: m.mime as 'image/jpeg', data: m.base64 },
      });
    } else {
      contenuClient.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: m.base64 } });
    }
  }
  contenuClient.push({ type: 'text', text: o.entree.texte || '[Message vide]' });

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...versMessagesApi(o.historique, o.nomResponsable),
    { role: 'user', content: contenuClient },
    // Contexte du jour : placé APRÈS l'historique pour ne pas casser le cache.
    { role: 'system', content: decrireContexte(o.contexte, o.nomResponsable) },
  ];

  const outilsAppeles: string[] = [];
  let texteAvantOutils = '';
  // Si le modèle refuse pour une raison de sécurité, l'API réessaie sur un autre modèle.
  const repli: Partial<ParamsClaude> = accepteRepli(o.modele)
    ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
    : {};

  for (let i = 0; i < ITERATIONS_MAX; i++) {
    const params: ParamsClaude = {
      model: o.modele,
      max_tokens: 16000,
      ...repli,
      output_config: { effort: o.effort },
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: o.consignes, cache_control: { type: 'ephemeral' } }],
      tools: OUTILS,
      messages,
    };
    let reponse = await o.appelClaude(params);
    // Réponse hors schéma : on la jette sans exécuter ses outils, et on redemande une fois.
    if (echecSchema(reponse)) reponse = await o.appelClaude(params);
    if (echecSchema(reponse)) {
      if (texteAvantOutils) return { reponse: texteAvantOutils, refus: false, outilsAppeles };
      throw new Error("Deux réponses de Claude d'affilée ne respectaient pas le schéma des outils.");
    }

    if (reponse.stop_reason === 'refusal') return { reponse: '', refus: true, outilsAppeles };

    const texte = reponse.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();

    if (reponse.stop_reason !== 'tool_use') {
      return { reponse: texte || texteAvantOutils, refus: false, outilsAppeles };
    }

    if (texte) texteAvantOutils = texte;
    messages.push({ role: 'assistant', content: reponse.content as Anthropic.Beta.BetaContentBlockParam[] });

    const resultats: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const bloc of reponse.content) {
      if (bloc.type !== 'tool_use') continue;
      outilsAppeles.push(bloc.name);
      try {
        const contenu = await o.executerOutil(bloc.name, (bloc.input ?? {}) as Record<string, unknown>);
        resultats.push({ type: 'tool_result', tool_use_id: bloc.id, content: contenu });
      } catch (e) {
        resultats.push({ type: 'tool_result', tool_use_id: bloc.id, content: `Échec : ${(e as Error).message}`, is_error: true });
      }
    }
    messages.push({ role: 'user', content: resultats });
  }
  return { reponse: texteAvantOutils, refus: false, outilsAppeles };
}

/**
 * Transforme l'historique enregistré en messages pour l'API.
 * On ne garde que le texte des tours passés (pas les images ni le raisonnement) :
 * c'est léger, et l'API accepte qu'on ne renvoie pas les anciens blocs de réflexion.
 */
export function versMessagesApi(tours: Tour[], nomResponsable: string): Anthropic.Beta.BetaMessageParam[] {
  const recents = tours.slice(-TOURS_MAX_HISTORIQUE);
  const debut = recents.findIndex((t) => t.role === 'client');
  if (debut === -1) return [];
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const t of recents.slice(debut)) {
    const role = t.role === 'client' ? 'user' : 'assistant';
    const texte = t.role === 'humain' ? `(Message écrit par un membre de l'équipe) ${t.texte}` : t.texte;
    const dernier = messages.at(-1);
    if (dernier && dernier.role === role && typeof dernier.content === 'string') dernier.content += `\n\n${texte}`;
    else messages.push({ role, content: texte });
  }
  return messages;
}

export function decrireContexte(c: ContexteTour, nomResponsable: string): string {
  const date = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Porto-Novo',
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(c.maintenant);
  const depuis = (t?: number) => (t ? `oui, il y a ${duree(c.maintenant.getTime() - t)}` : 'non');
  return [
    'Contexte interne de ce tour (ne le cite pas tel quel) :',
    `- Canal : ${c.canal === 'whatsapp' ? 'WhatsApp (le gras s’écrit *ainsi*)' : 'Messenger (texte simple, sans mise en forme)'}.`,
    `- Nom affiché sur le profil : ${c.nomProfil || 'inconnu'} (ce n'est pas forcément son vrai nom).`,
    `- Date et heure au Bénin : ${date}.`,
    `- ${c.premierMessage ? 'Premier message de cette personne.' : 'Conversation déjà commencée.'}`,
    `- Prospect déjà enregistré : ${depuis(c.prospectLe)}.`,
    `- Équipe déjà prévenue : ${depuis(c.responsablePrevenuLe)}.`,
    ...(c.prospection ? decrireProspection(c.prospection, nomResponsable) : []),
    ...(c.catalogue ? [c.catalogue] : []),
    ...(c.agenda ? [c.agenda] : []),
  ].join('\n');
}

function decrireProspection(p: InfosProspection, nomResponsable: string): string[] {
  if (p.offre === 'relance') {
    return [
      `- Prospection : BIDOSS PARAISO a relancé cette personne (${p.entreprise}) qui nous avait déjà écrit. Elle répond à cette relance : reprends son projet là où il en était, sans redemander ce qu'elle a déjà dit.`,
    ];
  }
  return [
    `- Prospection : BIDOSS PARAISO a écrit à « ${p.entreprise} » (${p.metier}) pour lui proposer ${p.offre}, avec pour objectif ${p.objectif}. Argument utilisé : « ${p.argumentCle} »`,
    '- Cette personne répond à ce message de prospection : remercie-la, rebondis sur cette proposition (elle sait déjà qui nous sommes) en donnant tout de suite les prix du catalogue pour ces services, envoie-lui le lien des réalisations du site, puis pose une question à la fois pour comprendre son activité et son besoin. Si elle dit « oui » sans plus, demande-lui ce qui l’intéresse le plus dans la proposition. Si elle n’est pas intéressée, remercie poliment et n’insiste pas.',
  ];
}

function duree(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.round(minutes / 60);
  return heures < 48 ? `${heures} h` : `${Math.round(heures / 24)} jours`;
}

/** Adapte la mise en forme au canal : *gras* sur WhatsApp, texte simple sur Messenger. */
export function adapterFormat(texte: string, canal: Canal): string {
  let t = texte
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 : $2') // liens Markdown
    .replace(/^#{1,6}\s+/gm, '') // titres
    .replace(/\*\*(.+?)\*\*/g, '*$1*'); // **gras** → *gras*
  if (canal === 'messenger') t = t.replace(/\*(\S(?:.*?\S)?)\*/g, '$1').replace(/(^|\s)_(\S(?:.*?\S)?)_(?=\s|$)/g, '$1$2');
  return t.trim();
}
