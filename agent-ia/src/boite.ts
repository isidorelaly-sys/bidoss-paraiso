/**
 * Boîte de réception privée du responsable : /boite
 *
 * Elle montre les conversations de l'agent, l'historique de chacune, et permet
 * de répondre au client avec le numéro de l'agence (l'agent se met alors en pause
 * pour ce client), de prendre la main ou de la rendre à l'agent.
 *
 * Accès : le mot de passe ADMIN_TOKEN, saisi une fois ; le navigateur garde
 * ensuite un cookie (HttpOnly, Secure, SameSite=Strict) valable 30 jours.
 */
import type { Canal, EtatConversation, ResumeConversation, Tour } from './types.ts';

export const FENETRE_MS = 24 * 3600_000;
const COOKIE = 'boite';
const DUREE_COOKIE_S = 30 * 24 * 3600;

const echapper = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const heure = (ms: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Porto-Novo', dateStyle: 'short', timeStyle: 'short' }).format(ms);

const nom = (r: { nomProfil?: string; canal: Canal; idClient: string }) =>
  r.nomProfil || (r.canal === 'whatsapp' ? `+${r.idClient}` : `Messenger ${r.idClient}`);

export const cheminConversation = (canal: Canal, idClient: string) =>
  `/boite/c/${canal}/${encodeURIComponent(idClient)}`;

/** Lit /boite/c/{canal}/{id}[/{action}] ; null si l'adresse ne correspond pas. */
export function lireChemin(pathname: string): { canal: Canal; idClient: string; action: string } | null {
  const m = pathname.match(/^\/boite\/c\/(whatsapp|messenger)\/([^/]+)(?:\/(envoyer|pause|reprendre))?$/);
  if (!m) return null;
  const idClient = decodeURIComponent(m[2]!);
  if (!/^[\w.-]{1,64}$/.test(idClient)) return null;
  return { canal: m[1] as Canal, idClient, action: m[3] ?? '' };
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

/** Le cookie contient une empreinte du mot de passe, jamais le mot de passe lui-même. */
export async function empreinte(motDePasse: string): Promise<string> {
  const octets = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`boite-bidoss:${motDePasse}`));
  return [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');
}

export function lireCookie(req: Request): string {
  const brut = req.headers.get('cookie') ?? '';
  for (const morceau of brut.split(';')) {
    const [cle, ...reste] = morceau.trim().split('=');
    if (cle === COOKIE) return reste.join('=');
  }
  return '';
}

export function cookieConnexion(valeur: string): string {
  return `${COOKIE}=${valeur}; Path=/boite; HttpOnly; Secure; SameSite=Strict; Max-Age=${DUREE_COOKIE_S}`;
}

export const cookieDeconnexion = () => `${COOKIE}=; Path=/boite; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function redirection(vers: string, cookie?: string): Response {
  const entetes: Record<string, string> = { location: vers, 'cache-control': 'no-store' };
  if (cookie) entetes['set-cookie'] = cookie;
  return new Response(null, { status: 303, headers: entetes });
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

const STYLE = `
  *{box-sizing:border-box}
  body{margin:0;font:15px/1.45 Inter,system-ui,sans-serif;background:#F6F3EC;color:#243238}
  header{background:#04343C;color:#F6F3EC;padding:14px 16px;display:flex;align-items:center;gap:12px;position:sticky;top:0;z-index:1}
  header h1{font:800 17px Montserrat,system-ui,sans-serif;margin:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  header a,header button{color:#F6F3EC;background:#075560;border:0;padding:7px 12px;border-radius:8px;text-decoration:none;font:600 14px inherit;cursor:pointer}
  main{max-width:760px;margin:0 auto;padding:12px}
  .liste a{display:block;background:#fff;border-radius:10px;padding:12px 14px;margin-bottom:8px;color:inherit;text-decoration:none}
  .liste strong{display:flex;justify-content:space-between;gap:8px}
  .liste small{color:#5b6a70;font-weight:400}
  .liste p{margin:4px 0 0;color:#5b6a70;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .badge{display:inline-block;font-size:12px;border-radius:6px;padding:1px 6px;margin-left:6px;background:#fde7c7;color:#7a4b00}
  .fil{display:flex;flex-direction:column;gap:8px;padding-bottom:12px}
  .bulle{max-width:85%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word}
  .bulle small{display:block;font-size:11px;color:#5b6a70;margin-top:4px}
  .client{background:#fff;align-self:flex-start}
  .agent{background:#e6f1f2;align-self:flex-end}
  .humain{background:#dcf5d3;align-self:flex-end}
  form.repondre{position:sticky;bottom:0;background:#F6F3EC;padding:8px 0;display:flex;gap:8px}
  textarea{flex:1;min-height:52px;padding:10px;border-radius:10px;border:1px solid #c9c2b2;font:inherit;resize:vertical}
  .bouton{background:#075560;color:#fff;border:0;border-radius:10px;padding:0 18px;font:700 15px inherit;cursor:pointer}
  .outils{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
  .outils form{margin:0}
  .outils button{background:#fff;border:1px solid #075560;color:#075560;border-radius:8px;padding:6px 12px;font:600 14px inherit;cursor:pointer}
  .info{background:#fff;border-left:4px solid #075560;border-radius:8px;padding:10px 12px;margin:8px 0}
  .alerte{border-left-color:#c0392b}
  .connexion{max-width:360px;margin:15vh auto;background:#fff;border-radius:12px;padding:24px}
  .connexion input{width:100%;padding:10px;border-radius:8px;border:1px solid #c9c2b2;font:inherit;margin:10px 0}
  .connexion .bouton{width:100%;padding:10px}
`;

function page(titre: string, entete: string, corps: string, rafraichir = 0): Response {
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">${rafraichir ? `<meta http-equiv="refresh" content="${rafraichir}">` : ''}
<title>${echapper(titre)}</title><style>${STYLE}</style></head><body>
${entete}<main>${corps}</main></body></html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    },
  });
}

export function pageConnexion(erreur = false, nonConfigure = false, bloque = false): Response {
  const corps = nonConfigure
    ? `<div class="connexion"><h2>Boîte de réception</h2><p>Aucun mot de passe n'est réglé. Ajoutez un secret <strong>ADMIN_TOKEN</strong> dans les réglages du Worker sur Cloudflare (Variables et secrets), puis revenez ici.</p></div>`
    : `<form class="connexion" method="post" action="/boite/connexion">
  <h2>Boîte de réception</h2>
  <p>BIDOSS PARAISO · agent IA</p>
  ${bloque ? '<p class="info alerte">Trop d’essais ratés : réessayez dans 15 minutes.</p>' : erreur ? '<p class="info alerte">Mot de passe incorrect.</p>' : ''}
  <input type="password" name="cle" placeholder="Mot de passe" autocomplete="current-password" required autofocus>
  <button class="bouton" type="submit">Ouvrir</button>
</form>`;
  return page('Connexion · Boîte BIDOSS', '', corps);
}

export function pageListe(conversations: ResumeConversation[], maintenant: number): Response {
  const lignes = conversations
    .map((c) => {
      const enPause = !!c.pauseJusqua && c.pauseJusqua > maintenant;
      const qui = c.dernier ? (c.dernier.role === 'client' ? '' : c.dernier.role === 'agent' ? 'Agent : ' : 'Vous : ') : '';
      return `<a href="${cheminConversation(c.canal, c.idClient)}">
  <strong><span>${echapper(nom(c))}${c.canal === 'messenger' ? '<span class="badge">Messenger</span>' : ''}${enPause ? '<span class="badge">vous avez la main</span>' : ''}</span><small>${c.dernier ? heure(c.dernier.date) : ''}</small></strong>
  <p>${echapper(qui + (c.dernier?.texte ?? ''))}</p>
</a>`;
    })
    .join('\n');
  const entete = `<header><h1>Conversations (${conversations.length})</h1><a href="/boite/prospects">Prospects</a><a href="/boite">Actualiser</a><form method="post" action="/boite/deconnexion" style="margin:0"><button type="submit">Quitter</button></form></header>`;
  const corps = conversations.length
    ? `<div class="liste">${lignes}</div>`
    : '<p class="info">Aucune conversation pour l’instant. Elles apparaîtront ici dès le prochain message reçu.</p>';
  return page('Boîte de réception BIDOSS', entete, corps, 30);
}

const ROLES: Record<Tour['role'], string> = { client: 'Client', agent: 'Agent IA', humain: 'Vous' };

export function pageConversation(etat: EtatConversation, maintenant: number, message = ''): Response {
  const enPause = !!etat.pauseJusqua && etat.pauseJusqua > maintenant;
  const dernierClient = etat.tours.findLast((t) => t.role === 'client');
  const fenetreOuverte = etat.canal !== 'whatsapp' || (!!dernierClient && maintenant - dernierClient.date < FENETRE_MS);
  const chemin = cheminConversation(etat.canal, etat.idClient);

  const fil = etat.tours
    .map((t) => `<div class="bulle ${t.role}">${echapper(t.texte)}<small>${ROLES[t.role]} · ${heure(t.date)}</small></div>`)
    .join('\n');

  const etatAgent = enPause
    ? `<div class="info">Vous avez la main jusqu’au ${heure(etat.pauseJusqua!)} : l’agent ne répond pas à ce client.</div>`
    : '<div class="info">L’agent IA répond à ce client. Si vous écrivez, il se met en pause pour lui.</div>';
  const avertissement = fenetreOuverte
    ? ''
    : '<div class="info alerte">Ce client n’a pas écrit depuis plus de 24 h : WhatsApp bloque les messages libres. Appelez-le, ou attendez qu’il réécrive.</div>';
  const lienWa = etat.canal === 'whatsapp' ? `<a href="https://wa.me/${echapper(etat.idClient)}">WhatsApp</a>` : '';

  const entete = `<header><a href="/boite">←</a><h1>${echapper(nom(etat))}</h1>${lienWa}</header>`;
  const corps = `
${message ? `<div class="info">${echapper(message)}</div>` : ''}
${etatAgent}${avertissement}
<div class="outils">
  ${
    enPause
      ? `<form method="post" action="${chemin}/reprendre"><button type="submit">Rendre la main à l’agent</button></form>`
      : `<form method="post" action="${chemin}/pause"><button type="submit">Prendre la main (l’agent se tait)</button></form>`
  }
  <form method="get" action="${chemin}"><button type="submit">Actualiser</button></form>
</div>
<div class="fil">${fil || '<p>Aucun message.</p>'}</div>
<form class="repondre" method="post" action="${chemin}/envoyer">
  <textarea name="texte" placeholder="Votre réponse au client…" maxlength="4000" required ${fenetreOuverte ? '' : 'disabled'}></textarea>
  <button class="bouton" type="submit" ${fenetreOuverte ? '' : 'disabled'}>Envoyer</button>
</form>
<script>window.scrollTo(0, document.body.scrollHeight);</script>`;
  return page(`${nom(etat)} · Boîte BIDOSS`, entete, corps);
}
