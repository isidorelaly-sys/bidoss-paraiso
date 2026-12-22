/**
 * Boîte de réception privée du responsable : /boite
 *
 * Elle montre les conversations de l'agent, l'historique de chacune, et permet
 * de répondre au client avec le numéro de l'agence (l'agent se met alors en pause
 * pour ce client), de prendre la main ou de la rendre à l'agent.
 * Elle s'installe sur l'écran d'accueil du téléphone comme une application (manifeste).
 *
 * Accès : le mot de passe ADMIN_TOKEN, saisi une fois ; le navigateur garde
 * ensuite un cookie (HttpOnly, Secure, SameSite=Strict) valable 30 jours.
 */
import type { Canal, EtatConversation, ResumeConversation, Tour } from './types.ts';

export const FENETRE_MS = 24 * 3600_000;
const COOKIE = 'boite';
const DUREE_COOKIE_S = 30 * 24 * 3600;
const FUSEAU = 'Africa/Porto-Novo';

/** Le logo BIDOSS PARAISO (hexagone or sur pétrole), le même que celui du site. */
export const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#075560"/><g transform="translate(64 64) scale(0.7987)" fill="none" stroke="#D9B24A" stroke-linejoin="round" stroke-linecap="round"><polygon points="0,-56 48.5,-28 48.5,28 0,56 -48.5,28 -48.5,-28" stroke-width="13"/><path d="M0 0V-26M0 0L-22.5 13M0 0L22.5 13" stroke-width="9"/><circle r="12" fill="#D9B24A" stroke="none"/><circle cy="-26" r="10.5" fill="#D9B24A" stroke="none"/><circle cx="-22.5" cy="13" r="10.5" fill="#D9B24A" stroke="none"/><circle cx="22.5" cy="13" r="10.5" fill="#D9B24A" stroke="none"/></g></svg>';

const echapper = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, ...options });
const jourDe = (ms: number) => format({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const heureDe = (ms: number) => format({ hour: '2-digit', minute: '2-digit' }).format(ms);
const dateHeure = (ms: number) => format({ dateStyle: 'short', timeStyle: 'short' }).format(ms);

/** « à l'instant », « il y a 5 min », « 14:32 », « hier », « 12/12 ». */
export function quand(ms: number, maintenant: number): string {
  const ecart = maintenant - ms;
  if (ecart < 60_000) return 'à l’instant';
  if (ecart < 3600_000) return `il y a ${Math.floor(ecart / 60_000)} min`;
  if (jourDe(ms) === jourDe(maintenant)) return heureDe(ms);
  if (jourDe(ms) === jourDe(maintenant - 86_400_000)) return 'hier';
  return format({ day: '2-digit', month: '2-digit' }).format(ms);
}

/** « Aujourd'hui », « Hier » ou « lundi 21 décembre » : séparateurs du fil. */
function libelleJour(ms: number, maintenant: number): string {
  if (jourDe(ms) === jourDe(maintenant)) return 'Aujourd’hui';
  if (jourDe(ms) === jourDe(maintenant - 86_400_000)) return 'Hier';
  return format({ weekday: 'long', day: 'numeric', month: 'long' }).format(ms);
}

const nom = (r: { nomProfil?: string; canal: Canal; idClient: string }) =>
  r.nomProfil || (r.canal === 'whatsapp' ? `+${r.idClient}` : `Messenger ${r.idClient}`);

const COULEURS = ['#075560', '#2E9E6B', '#B8860B', '#E0604A', '#04343C', '#6B5B95', '#3D7EA6'];

function avatar(r: { nomProfil?: string; idClient: string }, taille = 46): string {
  const base = (r.nomProfil ?? '').trim();
  const initiales = base
    ? base
        .split(/\s+/)
        .slice(0, 2)
        .map((m) => [...m][0]!.toUpperCase())
        .join('')
    : '#';
  let h = 0;
  for (const c of r.idClient) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="avatar" style="width:${taille}px;height:${taille}px;background:${COULEURS[h % COULEURS.length]}">${echapper(initiales)}</span>`;
}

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
// Habillage commun (charte BIDOSS : pétrole, nuit, or, ivoire ; Montserrat et Inter)
// ---------------------------------------------------------------------------

const STYLE = `
@font-face{font-family:Inter;src:url(/boite/polices/inter-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Inter;src:url(/boite/polices/inter-600.woff2) format("woff2");font-weight:600 700;font-display:swap}
@font-face{font-family:Montserrat;src:url(/boite/polices/montserrat-600.woff2) format("woff2");font-weight:600 800;font-display:swap}
:root{--nuit:#04343C;--petrole:#075560;--or:#D9B24A;--or-pale:#F0DC9C;--ivoire:#F8F5EC;--ardoise:#243238;--gris:#6A787D;--ligne:#E6E0D2}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{height:100%}
body{margin:0;font:15px/1.45 Inter,system-ui,-apple-system,sans-serif;background:var(--ivoire);color:var(--ardoise)}
a{color:inherit}
.barre{background:linear-gradient(135deg,var(--nuit),var(--petrole));color:var(--ivoire);padding:12px 14px;padding-top:max(12px,env(safe-area-inset-top));display:flex;align-items:center;gap:12px;position:sticky;top:0;z-index:5;box-shadow:0 2px 12px rgba(4,52,60,.25)}
.barre .logo{width:38px;height:38px;flex:none;border-radius:10px;overflow:hidden;box-shadow:0 0 0 2px rgba(217,178,74,.35)}
.barre .titre{flex:1;min-width:0}
.barre h1{font:700 17px/1.2 Montserrat,system-ui,sans-serif;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.barre p{margin:2px 0 0;font-size:12.5px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.icone{background:rgba(248,245,236,.12);border:0;color:var(--ivoire);width:38px;height:38px;border-radius:12px;display:grid;place-items:center;text-decoration:none;cursor:pointer;flex:none}
.icone:hover{background:rgba(248,245,236,.22)}
.icone svg{width:20px;height:20px}
.avatar{display:inline-grid;place-items:center;border-radius:50%;color:#fff;font:700 16px Montserrat,system-ui,sans-serif;flex:none;letter-spacing:.5px}
main{max-width:820px;margin:0 auto}
.toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:var(--nuit);color:var(--ivoire);padding:10px 16px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.2);z-index:20;max-width:90vw;animation:apparait .25s ease,disparait .4s ease 4.5s forwards}
@keyframes apparait{from{opacity:0;transform:translate(-50%,10px)}}
@keyframes disparait{to{opacity:0;visibility:hidden}}
`;

function page(titre: string, styleDePage: string, corps: string, script = ''): Response {
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="theme-color" content="#04343C">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="BIDOSS Boîte">
<link rel="manifest" href="/boite/manifest.webmanifest"><link rel="icon" href="/boite/logo.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/boite/icones/apple.png">
<title>${echapper(titre)}</title><style>${STYLE}${styleDePage}</style></head>
<body>${corps}${script ? `<script>${script}</script>` : ''}</body></html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
    },
  });
}

const toast = (message: string) => (message ? `<div class="toast" role="status">${echapper(message)}</div>` : '');

const ICONES = {
  retour: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  sortir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
  prospects: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
  envoyer: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3.4 20.4l17.4-7.5a1 1 0 0 0 0-1.8L3.4 3.6a1 1 0 0 0-1.4 1.2L4.6 12 2 19.2a1 1 0 0 0 1.4 1.2z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.1.7a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3z"/></svg>',
  robot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="12" cy="3" r="1"/><path d="M9 14h.01M15 14h.01"/></svg>',
  main: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/></svg>',
};

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

const STYLE_CONNEXION = `
body{background:radial-gradient(circle at 20% 10%,#0a6b78 0,transparent 45%),linear-gradient(160deg,var(--nuit),var(--petrole));min-height:100%;display:grid;place-items:center;padding:20px}
.connexion{width:100%;max-width:380px;background:var(--ivoire);border-radius:22px;padding:32px 26px;box-shadow:0 24px 60px rgba(0,0,0,.35);text-align:center}
.connexion .logo{width:76px;height:76px;margin:0 auto 14px;border-radius:20px;overflow:hidden;box-shadow:0 8px 24px rgba(4,52,60,.35)}
.connexion h1{font:800 22px Montserrat,system-ui,sans-serif;color:var(--nuit);margin:0}
.connexion .sous{color:var(--gris);margin:6px 0 22px}
.connexion input{width:100%;padding:14px 16px;border-radius:14px;border:1.5px solid var(--ligne);font:16px Inter,system-ui,sans-serif;background:#fff;outline:none;transition:border-color .2s}
.connexion input:focus{border-color:var(--petrole)}
.connexion button{width:100%;margin-top:12px;padding:14px;border:0;border-radius:14px;background:var(--petrole);color:#fff;font:700 16px Montserrat,system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 16px rgba(7,85,96,.35)}
.connexion button:active{transform:translateY(1px)}
.erreur{background:#fdecea;color:#a3301e;border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:14px}
.pied{margin-top:18px;font-size:12px;color:var(--gris)}
`;

export function pageConnexion(erreur = false, nonConfigure = false, bloque = false): Response {
  const contenu = nonConfigure
    ? `<p class="sous">Aucun mot de passe n’est encore réglé.</p><p>Ajoutez un secret <strong>ADMIN_TOKEN</strong> dans les réglages du Worker sur Cloudflare (Variables et secrets), puis revenez ici.</p>`
    : `<p class="sous">Agent IA · WhatsApp &amp; Messenger</p>
  ${bloque ? '<div class="erreur">Trop d’essais ratés : réessayez dans 15 minutes.</div>' : erreur ? '<div class="erreur">Mot de passe incorrect.</div>' : ''}
  <input type="password" name="cle" placeholder="Mot de passe" autocomplete="current-password" required autofocus aria-label="Mot de passe">
  <button type="submit">Ouvrir la boîte</button>`;
  return page(
    'Connexion · BIDOSS Boîte',
    STYLE_CONNEXION,
    `<form class="connexion" method="post" action="/boite/connexion">
  <div class="logo">${LOGO_SVG}</div>
  <h1>Boîte de réception</h1>
  ${contenu}
  <p class="pied">BIDOSS PARAISO · Votre paradis digital</p>
</form>`,
  );
}

// ---------------------------------------------------------------------------
// Liste des conversations
// ---------------------------------------------------------------------------

const STYLE_LISTE = `
.outils{position:sticky;top:62px;z-index:4;background:var(--ivoire);padding:12px 12px 8px}
.recherche{width:100%;padding:11px 14px 11px 40px;border-radius:14px;border:1.5px solid var(--ligne);background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236A787D' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M20 20l-3.5-3.5'/%3E%3C/svg%3E") no-repeat 13px center/18px;font:15px Inter,system-ui,sans-serif;outline:none}
.recherche:focus{border-color:var(--petrole)}
.filtres{display:flex;gap:8px;margin-top:10px;overflow-x:auto;scrollbar-width:none}
.filtres button{flex:none;border:1.5px solid var(--ligne);background:#fff;color:var(--ardoise);border-radius:999px;padding:6px 14px;font:600 13.5px Inter,system-ui,sans-serif;cursor:pointer}
.filtres button.actif{background:var(--petrole);border-color:var(--petrole);color:#fff}
.filtres .compte{display:inline-block;min-width:20px;margin-left:6px;padding:0 6px;border-radius:999px;background:var(--or);color:var(--nuit);font-size:12px}
.liste{padding:0 8px 24px}
.conv{display:flex;gap:12px;align-items:center;padding:12px;margin:6px 0;border-radius:16px;text-decoration:none;background:#fff;box-shadow:0 1px 0 var(--ligne);transition:transform .1s}
.conv:active{transform:scale(.99)}
.conv .milieu{flex:1;min-width:0}
.conv .ligne1{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.conv strong{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.conv time{font-size:12px;color:var(--gris);flex:none}
.conv .apercu{margin:3px 0 0;color:var(--gris);font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.conv .apercu b{font-weight:600;color:var(--petrole)}
.pastilles{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}
.pastille{font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 9px}
.p-main{background:var(--or-pale);color:#6b4e00}
.p-attente{background:#fde3dd;color:#a3301e}
.p-messenger{background:#e3ecff;color:#1f4fb2}
.p-agent{background:#e1f1ec;color:#1f6b4b}
.vide{text-align:center;color:var(--gris);padding:60px 20px}
.vide .logo{width:64px;height:64px;margin:0 auto 12px;border-radius:16px;overflow:hidden}
.cache{display:none!important}
`;

export function pageListe(conversations: ResumeConversation[], maintenant: number, nomResponsable = ''): Response {
  let aTraiter = 0;
  let enMain = 0;
  const lignes = conversations
    .map((c) => {
      const enPause = !!c.pauseJusqua && c.pauseJusqua > maintenant;
      const attend = enPause && c.dernier?.role === 'client';
      if (attend) aTraiter++;
      if (enPause) enMain++;
      const qui = c.dernier ? (c.dernier.role === 'client' ? '' : c.dernier.role === 'agent' ? '<b>Agent :</b> ' : '<b>Vous :</b> ') : '';
      const pastilles = [
        attend ? '<span class="pastille p-attente">Attend votre réponse</span>' : '',
        enPause ? '<span class="pastille p-main">Vous avez la main</span>' : '<span class="pastille p-agent">Agent actif</span>',
        c.canal === 'messenger' ? '<span class="pastille p-messenger">Messenger</span>' : '',
      ].join('');
      const recherche = `${nom(c)} ${c.idClient} ${c.dernier?.texte ?? ''}`.toLowerCase();
      return `<a class="conv" href="${cheminConversation(c.canal, c.idClient)}" data-etat="${attend ? 'attente ' : ''}${enPause ? 'main' : 'agent'}" data-recherche="${echapper(recherche)}">
  ${avatar(c)}
  <span class="milieu">
    <span class="ligne1"><strong>${echapper(nom(c))}</strong><time>${c.dernier ? quand(c.dernier.date, maintenant) : ''}</time></span>
    <p class="apercu">${qui}${echapper(c.dernier?.texte ?? '')}</p>
    <span class="pastilles">${pastilles}</span>
  </span>
</a>`;
    })
    .join('\n');

  const salut = nomResponsable ? `Bonjour ${echapper(nomResponsable)} · ` : '';
  const corps = `
<header class="barre">
  <span class="logo">${LOGO_SVG}</span>
  <span class="titre"><h1>Boîte de réception</h1><p>${salut}${conversations.length} conversation${conversations.length > 1 ? 's' : ''}</p></span>
  <a class="icone" href="/boite/prospects" title="Prospects" aria-label="Prospects">${ICONES.prospects}</a>
  <form method="post" action="/boite/deconnexion" style="margin:0"><button class="icone" type="submit" title="Quitter" aria-label="Quitter">${ICONES.sortir}</button></form>
</header>
<main>
${
  conversations.length
    ? `<div class="outils">
  <input class="recherche" type="search" placeholder="Rechercher un nom, un numéro, un message…" aria-label="Rechercher">
  <div class="filtres">
    <button class="actif" data-filtre="">Toutes</button>
    <button data-filtre="attente">À traiter${aTraiter ? `<span class="compte">${aTraiter}</span>` : ''}</button>
    <button data-filtre="main">Vous avez la main${enMain ? `<span class="compte">${enMain}</span>` : ''}</button>
    <button data-filtre="agent">Agent actif</button>
  </div>
</div>
<div class="liste" id="liste">${lignes}</div>`
    : `<div class="vide"><div class="logo">${LOGO_SVG}</div><p><strong>Aucune conversation pour l’instant.</strong></p><p>Elles apparaîtront ici dès le prochain message d’un client.</p></div>`
}
</main>`;

  // Recherche, filtres, et mise à jour de la liste toutes les 20 s sans recharger la page.
  const script = `
var filtre='';var champ=document.querySelector('.recherche');
function appliquer(){var q=(champ&&champ.value||'').toLowerCase().trim();document.querySelectorAll('.conv').forEach(function(c){var ok=(!q||c.dataset.recherche.indexOf(q)>=0)&&(!filtre||c.dataset.etat.split(' ').indexOf(filtre)>=0);c.classList.toggle('cache',!ok);});}
if(champ)champ.addEventListener('input',appliquer);
document.querySelectorAll('.filtres button').forEach(function(b){b.addEventListener('click',function(){document.querySelectorAll('.filtres button').forEach(function(x){x.classList.remove('actif')});b.classList.add('actif');filtre=b.dataset.filtre;appliquer();});});
setInterval(function(){if(document.hidden)return;fetch(location.pathname,{credentials:'same-origin'}).then(function(r){return r.ok?r.text():null}).then(function(t){if(!t)return;var d=new DOMParser().parseFromString(t,'text/html');var n=d.getElementById('liste'),a=document.getElementById('liste');if(n&&a){a.innerHTML=n.innerHTML;appliquer();}var f=d.querySelectorAll('.filtres button'),g=document.querySelectorAll('.filtres button');g.forEach(function(b,i){if(f[i])b.innerHTML=f[i].innerHTML;});}).catch(function(){});},20000);`;
  return page('BIDOSS Boîte', STYLE_LISTE, corps, script);
}

// ---------------------------------------------------------------------------
// Une conversation
// ---------------------------------------------------------------------------

const STYLE_CONVERSATION = `
body{display:flex;flex-direction:column;min-height:100%}
.barre .avatar{box-shadow:0 0 0 2px rgba(248,245,236,.5)}
.etat{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;margin:0;background:#fff;border-bottom:1px solid var(--ligne);position:sticky;top:62px;z-index:4}
.etat .libelle{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;min-width:0}
.etat .libelle svg{width:18px;height:18px;flex:none}
.etat.agent .libelle{color:#1f6b4b}
.etat.main .libelle{color:#6b4e00}
.etat button{border:0;border-radius:999px;padding:8px 14px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer;flex:none}
.etat.agent button{background:var(--or);color:var(--nuit)}
.etat.main button{background:var(--petrole);color:#fff}
.fenetre{margin:10px 14px 0;padding:10px 12px;border-radius:12px;font-size:13.5px}
.fenetre.ouverte{background:#e1f1ec;color:#1f6b4b}
.fenetre.fermee{background:#fde3dd;color:#a3301e}
#fil{flex:1;padding:12px 12px 16px;display:flex;flex-direction:column;gap:4px;background-color:var(--ivoire);background-image:radial-gradient(rgba(7,85,96,.07) 1px,transparent 1px);background-size:18px 18px}
.jour{align-self:center;background:#fff;color:var(--gris);font-size:12px;font-weight:600;padding:4px 12px;border-radius:999px;margin:12px 0 6px;box-shadow:0 1px 2px rgba(0,0,0,.06)}
.bulle{max-width:min(82%,560px);padding:8px 12px 6px;border-radius:16px;white-space:pre-wrap;word-wrap:break-word;box-shadow:0 1px 1.5px rgba(0,0,0,.08);font-size:15px}
.bulle .meta{text-align:right;font-size:11px;color:var(--gris);margin-top:3px}
.bulle .qui{font-size:11.5px;font-weight:700;margin-bottom:2px;display:flex;align-items:center;gap:5px}
.bulle .qui svg{width:13px;height:13px}
.client{background:#fff;align-self:flex-start;border-bottom-left-radius:5px}
.agent{background:#dff0f1;align-self:flex-end;border-bottom-right-radius:5px}
.agent .qui{color:var(--petrole)}
.humain{background:#fbefc9;align-self:flex-end;border-bottom-right-radius:5px}
.humain .qui{color:#8a6500}
.repondre{position:sticky;bottom:0;background:var(--ivoire);padding:8px 10px;padding-bottom:max(8px,env(safe-area-inset-bottom));display:flex;gap:8px;align-items:flex-end;border-top:1px solid var(--ligne)}
.repondre textarea{flex:1;min-height:46px;max-height:160px;padding:12px 16px;border-radius:24px;border:1.5px solid var(--ligne);font:16px/1.35 Inter,system-ui,sans-serif;resize:none;outline:none;background:#fff}
.repondre textarea:focus{border-color:var(--petrole)}
.repondre button{width:48px;height:48px;border-radius:50%;border:0;background:var(--petrole);color:#fff;display:grid;place-items:center;cursor:pointer;flex:none;box-shadow:0 4px 12px rgba(7,85,96,.35)}
.repondre button svg{width:22px;height:22px;margin-left:2px}
.repondre :disabled{opacity:.45;cursor:not-allowed;box-shadow:none}
.vide{color:var(--gris);text-align:center;margin:40px 0}
`;

const ROLES: Record<Tour['role'], string> = { client: 'Client', agent: 'Agent IA', humain: 'Vous' };

function fil(tours: Tour[], maintenant: number): string {
  let jour = '';
  let precedent: Tour['role'] | '' = '';
  return tours
    .map((t) => {
      const j = jourDe(t.date);
      const separateur = j !== jour ? `<div class="jour">${echapper(libelleJour(t.date, maintenant))}</div>` : '';
      if (separateur) precedent = '';
      jour = j;
      const suite = precedent === t.role;
      precedent = t.role;
      const qui = t.role === 'client' || suite ? '' : `<div class="qui">${t.role === 'agent' ? ICONES.robot : ICONES.main}${ROLES[t.role]}</div>`;
      return `${separateur}<div class="bulle ${t.role}">${qui}${echapper(t.texte)}<div class="meta">${heureDe(t.date)}</div></div>`;
    })
    .join('\n');
}

export function pageConversation(etat: EtatConversation, maintenant: number, message = ''): Response {
  const enPause = !!etat.pauseJusqua && etat.pauseJusqua > maintenant;
  const dernierClient = etat.tours.findLast((t) => t.role === 'client');
  const reste = dernierClient ? FENETRE_MS - (maintenant - dernierClient.date) : 0;
  const fenetreOuverte = etat.canal !== 'whatsapp' || reste > 0;
  const chemin = cheminConversation(etat.canal, etat.idClient);
  const sousTitre = etat.canal === 'whatsapp' ? `+${etat.idClient} · WhatsApp` : 'Messenger';

  const bandeauEtat = enPause
    ? `<form class="etat main" method="post" action="${chemin}/reprendre"><span class="libelle">${ICONES.main}Vous avez la main jusqu’au ${echapper(dateHeure(etat.pauseJusqua!))}</span><button type="submit">Rendre à l’agent</button></form>`
    : `<form class="etat agent" method="post" action="${chemin}/pause"><span class="libelle">${ICONES.robot}L’agent IA répond à ce client</span><button type="submit">Prendre la main</button></form>`;

  const heuresRestantes = Math.max(1, Math.floor(reste / 3600_000));
  const fenetre =
    etat.canal !== 'whatsapp'
      ? ''
      : fenetreOuverte
        ? `<div class="fenetre ouverte">Vous pouvez répondre librement encore ${reste < 3600_000 ? 'moins d’une heure' : `${heuresRestantes} h`}.</div>`
        : '<div class="fenetre fermee">Ce client n’a pas écrit depuis plus de 24 h : WhatsApp bloque les messages libres. Appelez-le, ou attendez qu’il réécrive.</div>';

  const lienWa =
    etat.canal === 'whatsapp'
      ? `<a class="icone" href="https://wa.me/${echapper(etat.idClient)}" title="Ouvrir dans WhatsApp" aria-label="Ouvrir dans WhatsApp" rel="noopener">${ICONES.whatsapp}</a>`
      : '';

  const corps = `
<header class="barre">
  <a class="icone" href="/boite" aria-label="Retour">${ICONES.retour}</a>
  ${avatar(etat, 40)}
  <span class="titre"><h1>${echapper(nom(etat))}</h1><p>${echapper(sousTitre)}</p></span>
  ${lienWa}
</header>
${bandeauEtat}
${fenetre}
<div id="fil">${fil(etat.tours, maintenant) || '<p class="vide">Aucun message.</p>'}</div>
<form class="repondre" method="post" action="${chemin}/envoyer">
  <textarea name="texte" rows="1" placeholder="${fenetreOuverte ? 'Écrire au client…' : 'Réponse impossible (plus de 24 h)'}" maxlength="4000" required ${fenetreOuverte ? '' : 'disabled'} aria-label="Votre réponse"></textarea>
  <button type="submit" ${fenetreOuverte ? '' : 'disabled'} aria-label="Envoyer">${ICONES.envoyer}</button>
</form>
${toast(message)}`;

  // Champ qui grandit, défilement en bas, et nouveaux messages toutes les 10 s (sauf pendant la saisie).
  const script = `
var z=document.querySelector('.repondre textarea');
function bas(){window.scrollTo(0,document.body.scrollHeight);}
bas();
if(z){z.addEventListener('input',function(){z.style.height='auto';z.style.height=Math.min(z.scrollHeight,160)+'px';});}
if(history.replaceState&&location.search)history.replaceState(null,'',location.pathname);
setInterval(function(){if(document.hidden||(z&&z.value))return;var auBas=window.innerHeight+window.scrollY>=document.body.scrollHeight-80;fetch(location.pathname,{credentials:'same-origin'}).then(function(r){return r.ok?r.text():null}).then(function(t){if(!t)return;var d=new DOMParser().parseFromString(t,'text/html');var n=d.getElementById('fil'),a=document.getElementById('fil');if(n&&a&&n.innerHTML!==a.innerHTML){a.innerHTML=n.innerHTML;if(auBas)bas();}}).catch(function(){});},10000);`;
  return page(`${nom(etat)} · BIDOSS Boîte`, STYLE_CONVERSATION, corps, script);
}
