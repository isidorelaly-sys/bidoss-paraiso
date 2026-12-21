/** Outils pour les tests : faux stockage, fausse API Meta, faux Claude. */
import type { ParamsClaude, ReponseClaude } from '../src/agent.ts';
import type { Dependances } from '../src/traitement.ts';
import type { Prospect } from '../src/types.ts';

export class StockageMemoire {
  donnees = new Map<string, unknown>();
  async get<T>(cle: string): Promise<T | undefined> {
    const v = this.donnees.get(cle);
    return v === undefined ? undefined : structuredClone(v as T);
  }
  async put(cle: string, valeur: unknown): Promise<void> {
    this.donnees.set(cle, structuredClone(valeur));
  }
  async delete(cle: string): Promise<boolean> {
    return this.donnees.delete(cle);
  }
  async list<T>(options: { prefix: string }): Promise<Map<string, T>> {
    const r = new Map<string, T>();
    for (const [k, v] of [...this.donnees].sort(([a], [b]) => a.localeCompare(b))) if (k.startsWith(options.prefix)) r.set(k, structuredClone(v as T));
    return r;
  }
}

export interface AppelHttp {
  url: string;
  methode: string;
  corps: any;
  entetes: Record<string, string>;
}

/** Remplace fetch : enregistre les appels et répond comme l'API Graph. */
export function fauxMeta(options: { echecEnvoi?: (corps: any) => boolean; medias?: Record<string, { mime: string; octets: Uint8Array }> } = {}) {
  const appels: AppelHttp[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entree);
    const corps = init?.body ? JSON.parse(String(init.body)) : undefined;
    const entetes = Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {}));
    appels.push({ url, methode: init?.method ?? 'GET', corps, entetes });

    const media = url.match(/\/v24\.0\/(MEDIA[\w-]*)$/);
    if (media && options.medias?.[media[1]!]) {
      const m = options.medias[media[1]!]!;
      return Response.json({ url: `https://cdn.exemple/${media[1]}`, mime_type: m.mime, file_size: m.octets.byteLength });
    }
    const cdn = url.match(/^https:\/\/cdn\.exemple\/(.+)$/);
    if (cdn && options.medias?.[cdn[1]!]) {
      const m = options.medias[cdn[1]!]!;
      return new Response(m.octets, { headers: { 'content-type': m.mime } });
    }
    if (options.echecEnvoi?.(corps)) {
      return Response.json({ error: { message: 'Re-engagement message', code: 131047 } }, { status: 400 });
    }
    return Response.json({ messages: [{ id: 'wamid.ENVOYE' }] });
  }) as typeof fetch;
  return {
    appels,
    /** Textes envoyés (WhatsApp ou Messenger), avec le destinataire. */
    envois: () =>
      appels
        .filter((a) => a.corps?.text?.body || a.corps?.message?.text)
        .map((a) => ({ a: a.corps.to ?? a.corps.recipient?.id, texte: a.corps.text?.body ?? a.corps.message.text })),
    modeles: () => appels.filter((a) => a.corps?.type === 'template'),
    restaurer: () => {
      globalThis.fetch = original;
    },
  };
}

type Bloc = ReponseClaude['content'][number];

export function reponseClaude(contenu: Array<Partial<Bloc> & { type: string }>, stop: ReponseClaude['stop_reason'] = 'end_turn'): ReponseClaude {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-6',
    content: contenu as Bloc[],
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  } as unknown as ReponseClaude;
}

/** Faux Claude : rejoue les réponses prévues, dans l'ordre, et garde les requêtes reçues. */
export function fauxClaude(reponses: Array<ReponseClaude | Error>) {
  const requetes: ParamsClaude[] = [];
  const appel = async (p: ParamsClaude) => {
    requetes.push(structuredClone(p));
    const r = reponses.shift();
    if (!r) throw new Error('Plus de réponse prévue');
    if (r instanceof Error) throw r;
    return r;
  };
  return { appel, requetes };
}

export function dependancesTest(sur: Partial<Dependances> & Pick<Dependances, 'appelClaude'>) {
  const stockage = new StockageMemoire();
  const prospects: Prospect[] = [];
  const alertes: string[] = [];
  const reveils: number[] = [];
  let horloge = Date.parse('2026-12-21T17:00:00Z');
  const d: Dependances = {
    stockage,
    planifierReveil: async (ms) => {
      reveils.push(ms);
    },
    acces: { graph: 'https://graph.facebook.com/v24.0', whatsappToken: 'JETON_WA', whatsappNumeroId: '1111', messengerToken: 'JETON_PAGE' },
    consignes: 'CONSIGNES',
    modele: 'claude-sonnet-5-6',
    effort: 'low',
    nomResponsable: 'Isidore',
    pauseHeures: 12,
    delaiRegroupementMs: 2500,
    actif: true,
    numeroResponsable: '22990000000',
    alerter: async (t) => {
      alertes.push(t);
      return true;
    },
    enregistrerProspect: async (p) => {
      prospects.push(p);
    },
    maintenant: () => horloge,
    ...sur,
  };
  return {
    d,
    stockage,
    prospects,
    alertes,
    reveils,
    avancer: (ms: number) => {
      horloge += ms;
    },
  };
}
