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
import { aDesTarifs, type Catalogue } from './catalogue.ts';
import type { EtatConnexion } from './connexion.ts';
import { JOURS, type Disponibilites, type RendezVous } from './rendezvous.ts';
import { SERVICES_OFFRE, strategieClient } from './strategie.ts';
import { lienWhatsApp, messageApproche, SECTEURS, SOURCES, STATUTS, telephoneLisible, typeLigne, whatsappPossible, type Cible, type Secteur } from './prospection.ts';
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
// Habillage commun — direction A « sobre et pro » (veille du 22/12/2026)
// Fond blanc, filets fins au lieu de cartes, une seule couleur de marque (pétrole)
// pour ce qui demande l'attention ; corail = à traiter, or = vous avez la main.
// ---------------------------------------------------------------------------

const STYLE = `
@font-face{font-family:Inter;src:url(/boite/polices/inter-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Inter;src:url(/boite/polices/inter-600.woff2) format("woff2");font-weight:500 700;font-display:swap}
@font-face{font-family:Montserrat;src:url(/boite/polices/montserrat-600.woff2) format("woff2");font-weight:600 800;font-display:swap}
:root{--petrole:#075560;--petrole-clair:#E8F1F2;--nuit:#04343C;--or:#D9B24A;--corail:#E0604A;--encre:#1D2326;--texte:#3A4246;--gris:#7A8286;--gris-clair:#9AA1A5;--filet:#ECEEEF;--fond-2:#F4F5F5}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{height:100%}
body{margin:0;font:15px/1.45 Inter,system-ui,-apple-system,sans-serif;background:#fff;color:var(--encre);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
button{font:inherit}
.haut{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.96);backdrop-filter:saturate(1.4) blur(8px);border-bottom:1px solid var(--filet);padding-top:env(safe-area-inset-top)}
.ligne-haut{display:flex;align-items:center;gap:10px;padding:12px 16px;max-width:820px;margin:0 auto}
.ligne-haut .logo{width:24px;height:24px;flex:none;display:block}
.ligne-haut .logo svg{display:block;width:24px;height:24px}
.ligne-haut h1{font:600 15px/1.2 Inter,system-ui,sans-serif;margin:0;letter-spacing:-.1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ligne-haut .titre{flex:1;min-width:0}
.ligne-haut .titre p{margin:1px 0 0;font-size:12.5px;color:var(--gris);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bouton-fin{display:inline-flex;align-items:center;gap:6px;border:1px solid #E4E6E7;background:#fff;color:var(--texte);border-radius:7px;padding:5px 9px;font:500 12.5px Inter,system-ui,sans-serif;cursor:pointer;flex:none}
.bouton-fin:hover{background:var(--fond-2)}
.bouton-fin svg{width:15px;height:15px}
.carre{width:32px;height:32px;padding:0;justify-content:center}
@media (max-width:420px){.bouton-fin .libelle{display:none}.bouton-fin.avec-libelle{width:32px;height:32px;padding:0;justify-content:center}}
.av{width:50px;height:50px;border-radius:50%;color:#fff;font:600 17px Montserrat,system-ui,sans-serif;display:inline-grid;place-items:center;flex:none;letter-spacing:.3px}
.av.anonyme{background:#C9D2D6}
main{max-width:820px;margin:0 auto}
.toast{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 112px);transform:translateX(-50%);background:var(--encre);color:#fff;font-size:13.5px;padding:9px 14px;border-radius:8px;z-index:20;max-width:92vw;animation:apparait .2s ease,disparait .3s ease 4s forwards}
@keyframes apparait{from{opacity:0;transform:translate(-50%,-6px)}}
@keyframes disparait{to{opacity:0;visibility:hidden}}
`;

function page(titre: string, styleDePage: string, corps: string, script = ''): Response {
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="theme-color" content="#ffffff">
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
  retour: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  sortir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
  prospects: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
  envoyer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.1.7a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3z"/></svg>',
};

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

const STYLE_CONNEXION = `
body{display:grid;place-items:center;min-height:100%;padding:24px;background:#fff}
.connexion{width:100%;max-width:340px}
.connexion .logo{width:40px;height:40px;display:block;margin-bottom:22px}
.connexion .logo svg{width:40px;height:40px;display:block}
.connexion h1{font:600 21px/1.25 Inter,system-ui,sans-serif;letter-spacing:-.3px;margin:0}
.connexion .sous{color:var(--gris);margin:6px 0 26px;font-size:14.5px}
.connexion label{display:block;font:500 13px Inter,system-ui,sans-serif;color:var(--texte);margin-bottom:6px}
.connexion input{width:100%;padding:11px 12px;border-radius:8px;border:1px solid #DADDDF;font:16px Inter,system-ui,sans-serif;outline:none;background:#fff}
.connexion input:focus{border-color:var(--petrole);box-shadow:0 0 0 3px rgba(7,85,96,.12)}
.connexion button{width:100%;margin-top:14px;padding:11px;border:0;border-radius:8px;background:var(--petrole);color:#fff;font:600 15px Inter,system-ui,sans-serif;cursor:pointer}
.connexion button:hover{background:var(--nuit)}
.erreur{color:#B23A26;font-size:13.5px;margin:-12px 0 14px}
.pied{margin-top:34px;font-size:12px;color:var(--gris-clair)}
`;

export function pageConnexion(erreur = false, nonConfigure = false, bloque = false): Response {
  const contenu = nonConfigure
    ? `<p class="sous">Aucun mot de passe n’est encore réglé. Ajoutez un secret <strong>ADMIN_TOKEN</strong> dans les réglages du Worker sur Cloudflare (Variables et secrets), puis revenez ici.</p>`
    : `<p class="sous">Les conversations WhatsApp et Messenger de l’agent IA.</p>
  ${bloque ? '<p class="erreur">Trop d’essais ratés : réessayez dans 15 minutes.</p>' : erreur ? '<p class="erreur">Mot de passe incorrect.</p>' : ''}
  <label for="cle">Mot de passe</label>
  <input id="cle" type="password" name="cle" autocomplete="current-password" required autofocus>
  <button type="submit">Ouvrir</button>`;
  return page(
    'Connexion · BIDOSS Boîte',
    STYLE_CONNEXION,
    `<form class="connexion" method="post" action="/boite/connexion">
  <span class="logo">${LOGO_SVG}</span>
  <h1>Boîte de réception</h1>
  ${contenu}
  <p class="pied">BIDOSS PARAISO</p>
</form>`,
  );
}

// ---------------------------------------------------------------------------
// Liste des conversations
// ---------------------------------------------------------------------------

const STYLE_LISTE = `
body{padding-bottom:calc(76px + env(safe-area-inset-bottom))}
.entete{padding:calc(env(safe-area-inset-top) + 18px) 16px 6px;max-width:820px;margin:0 auto;display:flex;align-items:center;gap:10px}
.entete .logo{width:28px;height:28px;flex:none}.entete .logo svg{width:28px;height:28px;display:block}
.entete h1{font:700 24px/1.1 Montserrat,system-ui,sans-serif;letter-spacing:-.4px;color:var(--nuit);margin:0;flex:1}
.entete p{margin:0;font-size:12.5px;color:var(--gris)}
.collant{position:sticky;top:0;z-index:4;background:#fff;padding:8px 0 6px;max-width:820px;margin:0 auto}
.recherche{display:block;width:calc(100% - 32px);margin:0 16px;padding:10px 14px 10px 40px;border-radius:22px;border:0;background:#F0F2F2 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238696A0' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M20 20l-3.5-3.5'/%3E%3C/svg%3E") no-repeat 14px center/17px;font:15px Inter,system-ui,sans-serif;outline:none;color:var(--encre)}
.recherche:focus{box-shadow:0 0 0 2px rgba(7,85,96,.25)}
.puces{display:flex;gap:8px;padding:10px 16px 2px;overflow-x:auto;scrollbar-width:none;white-space:nowrap}
.puces::-webkit-scrollbar{display:none}
.puces button{flex:none;border:0;background:#F0F2F2;color:#54656F;border-radius:16px;padding:6px 13px;font:500 13.5px Inter,system-ui,sans-serif;cursor:pointer}
.puces button.actif{background:#D9ECEC;color:var(--petrole)}
.puces b{font-weight:600;margin-left:4px}
.conv{display:flex;gap:13px;align-items:center;padding:10px 16px;max-width:820px;margin:0 auto}
.conv:active{background:#F5F6F6}
.conv .milieu{flex:1;min-width:0;border-bottom:1px solid #EEF0F1;padding:4px 0 14px;margin-bottom:-10px}
.conv:last-child .milieu{border-bottom:0}
.conv .l1,.conv .l2{display:flex;align-items:center;gap:8px}
.conv .nom{font:600 16px Inter,system-ui,sans-serif;color:#111B21;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.conv time{margin-left:auto;font-size:12px;color:#667781;flex:none}
.conv.nouveau time{color:var(--petrole);font-weight:600}
.conv .apercu{flex:1;margin:3px 0 0;font-size:14px;color:#667781;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.conv .qui{color:var(--petrole)}
.compteur{min-width:20px;height:20px;border-radius:10px;padding:0 6px;display:grid;place-items:center;background:var(--petrole);color:#fff;font:600 11.5px Inter,system-ui,sans-serif;flex:none}
.compteur.urgent{background:var(--corail)}
.etiquette{font:600 11px Inter,system-ui,sans-serif;border-radius:10px;padding:2px 8px;flex:none}
.etiquette.main{color:#8A6500;background:#F7EBC6}
.etiquette.messenger{color:#1F4FB2;background:#E3ECFF}
.vide{padding:72px 24px;text-align:center;color:var(--gris)}
.vide strong{display:block;color:var(--encre);font-weight:600;margin-bottom:4px}
.cache{display:none!important}
.navigation{position:fixed;left:0;right:0;bottom:0;z-index:6;background:#fff;border-top:1px solid #EEF0F1;padding:8px 0 calc(8px + env(safe-area-inset-bottom));display:flex;justify-content:space-around}
.navigation a,.navigation button{background:none;border:0;display:flex;flex-direction:column;align-items:center;gap:4px;color:#54656F;font:500 10px Inter,system-ui,sans-serif;cursor:pointer;min-width:52px}
.navigation .pilule{width:46px;height:30px;border-radius:15px;display:grid;place-items:center}
.navigation svg{width:22px;height:22px}
.navigation .actif{color:var(--petrole)}.navigation .actif .pilule{background:#D9ECEC}
.navigation form{margin:0}
`;

const COULEURS = ['#2F7F86', '#B98A2E', '#3F8F66', '#C2654F', '#4C6A9A', '#7C6A9E', '#5E7F3A'];

/** Avatar coloré (couleur stable pour un même client) ; silhouette grise sans nom de profil. */
function avatarCouleur(r: { nomProfil?: string; idClient: string }, taille = 50): string {
  const base = (r.nomProfil ?? '').trim();
  const dimensions = taille === 50 ? '' : `width:${taille}px;height:${taille}px;font-size:${Math.round(taille * 0.36)}px;`;
  if (!base) {
    const t = Math.round(taille * 0.44);
    return `<span class="av anonyme" style="${dimensions}"><svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="#fff"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0z"/></svg></span>`;
  }
  let h = 0;
  for (const c of r.idClient) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const initiales = base
    .split(/\s+/)
    .slice(0, 2)
    .map((m) => [...m][0]!.toUpperCase())
    .join('');
  return `<span class="av" style="${dimensions}background:${COULEURS[h % COULEURS.length]}">${echapper(initiales)}</span>`;
}

const NAV_ICONES = {
  agenda: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/></svg>',
  offres: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/></svg>',
  prospection: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
  discussions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  prospects: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/></svg>',
  quitter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
};

/** Barre du bas, commune aux pages de la boîte. */
function navigation(actif: 'discussions' | 'prospection' | 'prospects' | 'offres' | 'agenda'): string {
  const lien = (cle: typeof actif, href: string, libelle: string) =>
    `<a class="${actif === cle ? 'actif' : ''}" href="${href}"><span class="pilule">${NAV_ICONES[cle]}</span>${libelle}</a>`;
  return `<nav class="navigation">
  ${lien('discussions', '/boite', 'Discussions')}
  ${lien('prospection', '/boite/prospection', 'Prospection')}
  ${lien('prospects', '/boite/prospects', 'Prospects')}
  ${lien('offres', '/boite/offres', 'Offres')}
  ${lien('agenda', '/boite/rendez-vous', 'Agenda')}
  <form method="post" action="/boite/deconnexion"><button type="submit"><span class="pilule">${NAV_ICONES.quitter}</span>Quitter</button></form>
</nav>`;
}

export function pageListe(conversations: ResumeConversation[], maintenant: number, nomResponsable = '', debranche = false): Response {
  let aTraiter = 0;
  let enMain = 0;
  let nouveaux = 0;
  let messenger = 0;
  const lignes = conversations
    .map((c) => {
      const enPause = !!c.pauseJusqua && c.pauseJusqua > maintenant;
      const attend = enPause && c.dernier?.role === 'client';
      const n = c.dernier?.role === 'client' ? Math.max(1, c.nonRepondus ?? 1) : 0;
      if (attend) aTraiter++;
      if (enPause) enMain++;
      if (n) nouveaux++;
      if (c.canal === 'messenger') messenger++;
      const qui = c.dernier && c.dernier.role !== 'client' ? `<span class="qui">${c.dernier.role === 'agent' ? 'Agent' : 'Vous'} :</span> ` : '';
      const droite = n
        ? `<span class="compteur${attend ? ' urgent' : ''}" title="${attend ? 'Attend votre réponse' : 'Nouveaux messages'}">${n}</span>`
        : enPause
          ? '<span class="etiquette main">vous</span>'
          : c.canal === 'messenger'
            ? '<span class="etiquette messenger">Messenger</span>'
            : '';
      const etats = [attend ? 'attente' : '', enPause ? 'main' : 'agent', n ? 'nouveau' : '', c.canal].filter(Boolean).join(' ');
      const recherche = `${nom(c)} ${c.idClient} ${c.dernier?.texte ?? ''}`.toLowerCase();
      return `<a class="conv${n ? ' nouveau' : ''}" href="${cheminConversation(c.canal, c.idClient)}" data-etat="${etats}" data-recherche="${echapper(recherche)}">
  ${avatarCouleur(c)}
  <span class="milieu">
    <span class="l1"><span class="nom">${echapper(nom(c))}</span><time>${c.dernier ? quand(c.dernier.date, maintenant) : ''}</time></span>
    <span class="l2"><span class="apercu">${qui}${echapper(c.dernier?.texte ?? '')}</span>${droite}</span>
  </span>
</a>`;
    })
    .join('\n');

  const bonjour = nomResponsable ? `<p>Bonjour ${echapper(nomResponsable)}</p>` : '';
  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>Discussions</h1>${bonjour}</header>
${
  debranche
    ? '<a href="/boite/whatsapp" style="display:block;max-width:788px;margin:0 auto 10px;padding:12px 14px;border-radius:12px;background:#FDE7E4;color:#8C1D18;font:600 14px Inter,system-ui,sans-serif">Le 54 est débranché : l’agent ne reçoit plus les messages. Touchez ici pour le rebrancher →</a>'
    : '<a href="/boite/whatsapp" style="display:block;max-width:820px;margin:0 auto 8px;padding:0 16px;font:600 13.5px Inter,system-ui,sans-serif;color:var(--petrole)">L’agent ne répond plus ? Vérifier la connexion WhatsApp →</a>'
}
${
  conversations.length
    ? `<div class="collant">
  <input class="recherche" type="search" placeholder="Rechercher" aria-label="Rechercher un nom, un numéro, un message">
  <div class="puces" id="puces">
    <button class="actif" data-filtre="">Toutes</button>
    <button data-filtre="nouveau">Non lues${nouveaux ? `<b>${nouveaux}</b>` : ''}</button>
    <button data-filtre="attente">À traiter${aTraiter ? `<b>${aTraiter}</b>` : ''}</button>
    <button data-filtre="main">Ma main${enMain ? `<b>${enMain}</b>` : ''}</button>
    ${messenger ? '<button data-filtre="messenger">Messenger</button>' : ''}
  </div>
</div>
<main id="liste">${lignes}</main>`
    : `<div class="vide"><strong>Aucune conversation pour l’instant</strong>Elles apparaîtront ici dès le prochain message d’un client.</div>`
}
${navigation('discussions')}`;

  // Recherche, filtres, et mise à jour de la liste toutes les 20 s sans recharger la page.
  const script = `
var filtre='';var champ=document.querySelector('.recherche');
function appliquer(){var q=(champ&&champ.value||'').toLowerCase().trim();document.querySelectorAll('.conv').forEach(function(c){var ok=(!q||c.dataset.recherche.indexOf(q)>=0)&&(!filtre||c.dataset.etat.split(' ').indexOf(filtre)>=0);c.classList.toggle('cache',!ok);});}
if(champ)champ.addEventListener('input',appliquer);
document.querySelectorAll('.puces button').forEach(function(b){b.addEventListener('click',function(){document.querySelectorAll('.puces button').forEach(function(x){x.classList.remove('actif')});b.classList.add('actif');filtre=b.dataset.filtre;appliquer();});});
setInterval(function(){if(document.hidden)return;fetch(location.pathname,{credentials:'same-origin'}).then(function(r){return r.ok?r.text():null}).then(function(t){if(!t)return;var d=new DOMParser().parseFromString(t,'text/html');var n=d.getElementById('liste'),a=document.getElementById('liste');if(n&&a){a.innerHTML=n.innerHTML;appliquer();}var f=d.querySelectorAll('.puces button'),g=document.querySelectorAll('.puces button');g.forEach(function(b,i){if(f[i])b.innerHTML=f[i].innerHTML;});}).catch(function(){});},20000);`;
  return page('BIDOSS Boîte', STYLE_LISTE, corps, script);
}

// ---------------------------------------------------------------------------
// Une conversation
// ---------------------------------------------------------------------------

const STYLE_CONVERSATION = `
body{display:flex;flex-direction:column;min-height:100%;background:#F6F4EE}
.etat{display:flex;align-items:center;gap:12px;padding:8px 16px;max-width:820px;margin:0 auto;font-size:13px;color:var(--gris);border-top:1px solid var(--filet)}
.etat .infos{flex:1;min-width:0;display:flex;align-items:center;gap:7px;white-space:nowrap;overflow:hidden}
.etat .infos span:last-child{overflow:hidden;text-overflow:ellipsis}
.etat .qui{display:inline-flex;align-items:center;gap:7px;color:var(--texte);font-weight:500}
.etat .sep{color:#C5CACC}
.etat form{margin:0;flex:none}
.etat button{background:none;border:0;padding:4px 0;color:var(--petrole);font:600 13px Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.etat .ferme{color:#B23A26}
.point{width:7px;height:7px;border-radius:50%;flex:none;display:inline-block}
.point.agent{background:#2E9E6B}
.point.main{background:var(--or)}
#fil{flex:1;width:100%;max-width:820px;margin:0 auto;padding:8px 16px 20px;display:flex;flex-direction:column;gap:3px}
.jour{display:flex;align-items:center;gap:12px;color:var(--gris-clair);font-size:12px;font-weight:500;margin:18px 0 10px}
.jour::before,.jour::after{content:"";flex:1;height:1px;background:var(--filet)}
.bulle{max-width:min(80%,560px);padding:8px 11px 6px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word;font-size:15px;line-height:1.45}
.bulle .meta{font-size:11px;margin-top:3px;text-align:right;opacity:.7}
.bulle .qui{font-size:11.5px;font-weight:600;margin-bottom:2px;opacity:.8}
.client{background:#fff;box-shadow:0 1px 1px rgba(29,35,38,.06);align-self:flex-start;border-bottom-left-radius:4px}
.agent{background:#E3EEEF;color:#0E3A41;align-self:flex-end;border-bottom-right-radius:4px}
.humain{background:var(--petrole);color:#fff;align-self:flex-end;border-bottom-right-radius:4px}
.repondre{position:sticky;bottom:0;background:#fff;border-top:1px solid var(--filet);padding:10px 12px;padding-bottom:max(10px,env(safe-area-inset-bottom))}
.repondre .boite-saisie{max-width:820px;margin:0 auto;display:flex;gap:8px;align-items:flex-end}
.repondre textarea{flex:1;min-height:44px;max-height:160px;padding:11px 16px;border-radius:22px;border:1px solid #DADDDF;font:16px/1.35 Inter,system-ui,sans-serif;resize:none;outline:none}
.repondre textarea:focus{border-color:var(--petrole);box-shadow:0 0 0 3px rgba(7,85,96,.12)}
.repondre button{width:44px;height:44px;border-radius:50%;border:0;background:var(--petrole);color:#fff;display:grid;place-items:center;cursor:pointer;flex:none}
.repondre button svg{width:20px;height:20px}
.repondre :disabled{opacity:.4;cursor:not-allowed}
.vide{color:var(--gris);text-align:center;margin:48px 0}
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
      // Le nom n'apparaît que pour l'agent, au début d'une série : vos messages se reconnaissent à leur couleur.
      const qui = t.role === 'agent' && !suite ? `<div class="qui">${ROLES.agent}</div>` : '';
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
  const sousTitre = etat.canal === 'whatsapp' ? `+${etat.idClient}` : 'Messenger';

  const qui = enPause
    ? `<span class="qui" title="Jusqu’à ${echapper(dateHeure(etat.pauseJusqua!))}"><i class="point main"></i>Vous avez la main</span>`
    : '<span class="qui"><i class="point agent"></i>L’agent répond</span>';
  const fenetre =
    etat.canal !== 'whatsapp'
      ? ''
      : fenetreOuverte
        ? `<span class="sep">·</span><span>${reste < 3600_000 ? 'moins d’1 h' : `${Math.floor(reste / 3600_000)} h`} pour répondre</span>`
        : '<span class="sep">·</span><span class="ferme">plus de 24 h</span>';
  const bascule = enPause
    ? `<form method="post" action="${chemin}/reprendre"><button type="submit">Rendre à l’agent</button></form>`
    : `<form method="post" action="${chemin}/pause"><button type="submit">Prendre la main</button></form>`;

  const lienWa =
    etat.canal === 'whatsapp'
      ? `<a class="bouton-fin carre" href="https://wa.me/${echapper(etat.idClient)}" title="Ouvrir dans WhatsApp" aria-label="Ouvrir dans WhatsApp" rel="noopener">${ICONES.whatsapp}</a>`
      : '';

  const corps = `
<header class="haut">
  <div class="ligne-haut">
    <a class="bouton-fin carre" href="/boite" aria-label="Retour">${ICONES.retour}</a>
    ${avatarCouleur(etat, 38)}
    <span class="titre"><h1>${echapper(nom(etat))}</h1><p>${echapper(sousTitre)}</p></span>
    ${lienWa}
  </div>
  <div class="etat"><span class="infos">${qui}${fenetre}</span>${bascule}</div>
</header>
<div id="fil">${fil(etat.tours, maintenant) || '<p class="vide">Aucun message.</p>'}</div>
<form class="repondre" method="post" action="${chemin}/envoyer">
  <div class="boite-saisie">
    <textarea name="texte" rows="1" placeholder="${fenetreOuverte ? 'Écrire au client' : 'Réponse impossible : plus de 24 h sans message du client'}" maxlength="4000" required ${fenetreOuverte ? '' : 'disabled'} aria-label="Votre réponse"></textarea>
    <button type="submit" ${fenetreOuverte ? '' : 'disabled'} aria-label="Envoyer">${ICONES.envoyer}</button>
  </div>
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

// ---------------------------------------------------------------------------
// Prospection
// ---------------------------------------------------------------------------

const STYLE_PROSPECTION = `
.actions-haut{max-width:820px;margin:0 auto;padding:4px 16px 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.actions-haut p{margin:0;font-size:12.5px;color:var(--gris);flex:1;min-width:180px}
.chercher{border:0;border-radius:20px;background:var(--petrole);color:#fff;font:600 13.5px Inter,system-ui,sans-serif;padding:9px 16px;cursor:pointer}
.chercher:disabled{opacity:.6}
.selecteur{border:0;border-radius:16px;background:#F0F2F2;color:#54656F;font:500 13.5px Inter,system-ui,sans-serif;padding:6px 10px;flex:none}
.cible{display:flex;gap:13px;padding:12px 16px;max-width:820px;margin:0 auto;border-bottom:1px solid #EEF0F1}
.cible .milieu{flex:1;min-width:0}
.cible .nom{font:600 15.5px Inter,system-ui,sans-serif;color:#111B21}
.cible .detail{font-size:13px;color:#667781;margin-top:1px}
.cible .tel{font-size:13px;color:var(--texte);margin-top:2px}
.cible .boutons{display:flex;gap:8px;margin-top:9px;flex-wrap:wrap;align-items:center}
.btn{display:inline-flex;align-items:center;gap:6px;border-radius:18px;padding:6px 12px;font:600 13px Inter,system-ui,sans-serif;border:1px solid #DADDDF;background:#fff;color:var(--texte);cursor:pointer}
.btn.wa{background:#1FA855;border-color:#1FA855;color:#fff}
.btn svg{width:15px;height:15px}
.statut{border-radius:16px;border:1px solid #DADDDF;background:#fff;font:500 12.5px Inter,system-ui,sans-serif;padding:5px 8px;color:var(--texte)}
.statut.s-a_repondu{border-color:var(--corail);color:#B23A26}
.statut.s-client{border-color:#2E9E6B;color:#1F6B4B}
.statut.s-contacte{border-color:var(--petrole);color:var(--petrole)}
.statut.s-pas_interesse{color:var(--gris-clair)}
details{margin-top:8px}
details summary{font-size:12.5px;color:var(--petrole);cursor:pointer}
details pre{white-space:pre-wrap;font:13px/1.45 Inter,system-ui,sans-serif;background:#F6F4EE;border-radius:10px;padding:10px 12px;margin:6px 0 0;color:var(--texte)}
.sans-tel{font-size:12px;color:var(--gris-clair)}
.pas-wa{display:inline-block;font:600 10.5px Inter,system-ui,sans-serif;border-radius:4px;padding:1px 6px;margin-left:6px;background:#EEF1F1;color:#54656F;vertical-align:1px}
.source{display:inline-block;font:600 10.5px Inter,system-ui,sans-serif;letter-spacing:.2px;border-radius:4px;padding:1px 6px;margin-right:6px;vertical-align:1px;background:#EEF1F1;color:#54656F}
.source.s-google{background:#E8F0FE;color:#1A56C4}
.source.s-relance{background:#FDE3DD;color:#A3301E}
.source.s-partage,.source.s-manuel{background:#F7EBC6;color:#8A6500}
.maps{color:var(--petrole)}
.strategie{margin:6px 0 0;font-size:13px;background:#F6F4EE;border-radius:10px;padding:10px 12px;display:grid;grid-template-columns:auto 1fr;gap:4px 10px}
.strategie dt{color:var(--gris);font-weight:500}
.strategie dd{margin:0;color:var(--texte)}
.offre{font-size:12.5px;color:var(--petrole);font-weight:500;margin-top:4px}
.potentiel{color:var(--or);letter-spacing:1px;font-size:11px;margin-right:2px}
.cible .note{font-size:12.5px;color:var(--texte);background:#F6F4EE;border-radius:8px;padding:6px 9px;margin-top:6px}
.feu-vert{border-radius:20px;background:#1FA855;color:#fff;font:600 13.5px Inter,system-ui,sans-serif;padding:9px 16px}
.feu-vert::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#fff;margin-right:7px;vertical-align:1px}
.puces a{flex:none;border-radius:16px;padding:6px 13px;font:500 13.5px Inter,system-ui,sans-serif;background:#F0F2F2;color:#54656F}
.puces a.actif{background:#D9ECEC;color:var(--petrole)}
.puces a b{font-weight:600;margin-left:4px}
.resultat{max-width:820px;margin:6px auto 0;padding:0 16px;font-size:12.5px;color:var(--gris)}
.pagination{max-width:820px;margin:8px auto 18px;padding:0 16px;display:flex;justify-content:space-between;align-items:center;font-size:13.5px;color:var(--gris)}
.pagination a{color:var(--petrole);font-weight:600;padding:8px 4px}
.ajouter{border:1px solid var(--petrole);border-radius:20px;background:#fff;color:var(--petrole);font:600 13.5px Inter,system-ui,sans-serif;padding:8px 14px}
`;

const ICONE_WA =
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm4.5 12.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.1.7a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3z"/></svg>';
const ICONE_TEL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>';

/** Filtres de la page Prospection, lus dans l'adresse (?statut=…&secteur=…&page=2). */
export interface FiltresProspection {
  statut?: string;
  secteur?: string;
  source?: string;
  tel?: string;
  q?: string;
  page?: number;
}

export const CIBLES_PAR_PAGE = 40;

export function lireFiltres(url: URL): FiltresProspection {
  const g = (k: string) => (url.searchParams.get(k) ?? '').slice(0, 60);
  return { statut: g('statut'), secteur: g('secteur'), source: g('source'), tel: g('tel'), q: g('q'), page: Math.max(1, Number(g('page')) || 1) };
}

/** Une page de cibles déjà filtrée (calculée là où les cibles sont stockées). */
export interface PageCibles {
  cibles: Cible[];
  filtrees: number;
  pages: number;
  numero: number;
  comptes: Record<string, number>;
  total: number;
}

/** Filtre et découpe la liste : à appeler dans le registre, pour n'envoyer que la page affichée. */
export function filtrerCibles(toutes: Cible[], f: FiltresProspection = {}): PageCibles {
  const comptes: Record<string, number> = {};
  for (const c of toutes) comptes[c.statut] = (comptes[c.statut] ?? 0) + 1;
  const q = (f.q ?? '').toLowerCase().trim();
  const filtrees = toutes.filter(
    (c) =>
      (!f.statut || c.statut === f.statut) &&
      (!f.secteur || c.secteur === f.secteur) &&
      (!f.source || (c.source ?? 'carte') === f.source) &&
      (!f.tel || (f.tel === 'wa' ? whatsappPossible(c) : f.tel === 'non' ? !c.telephone : !!c.telephone && !whatsappPossible(c))) &&
      (!q || `${c.nom} ${c.categorie} ${c.lieu}`.toLowerCase().includes(q)),
  );
  const pages = Math.max(1, Math.ceil(filtrees.length / CIBLES_PAR_PAGE));
  const numero = Math.min(f.page ?? 1, pages);
  return { cibles: filtrees.slice((numero - 1) * CIBLES_PAR_PAGE, numero * CIBLES_PAR_PAGE), filtrees: filtrees.length, pages, numero, comptes, total: toutes.length };
}

export function pageProspection(
  donnees: Cible[] | PageCibles,
  maintenant: number,
  nomResponsable: string,
  derniere?: { date: number; trouvees: number; nouvelles: number },
  message = '',
  f: FiltresProspection = {},
): Response {
  const p = Array.isArray(donnees) ? filtrerCibles(donnees, f) : donnees;
  const { cibles, pages, numero } = p;
  const toutes = { length: p.total };
  const filtrees = { length: p.filtrees };
  const compte = (st: string) => p.comptes[st] ?? 0;
  const adresse = (changement: Partial<FiltresProspection>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, page: undefined, ...changement })) if (v && !(k === 'page' && v === 1)) u.set(k, String(v));
    const t = u.toString();
    return `/boite/prospection${t ? `?${t}` : ''}`;
  };
  const lignes = cibles
    .map((c) => {
      const texte = messageApproche(c, nomResponsable || 'Isidore');
      const st = strategieClient(c);
      const offre = c.source === 'relance' ? '' : [...st.offre.map((x) => SERVICES_OFFRE[x]), ...(st.agentIa ? [SERVICES_OFFRE.agent_ia] : [])].join(' · ');
      const etoiles = '●'.repeat(st.potentiel) + '○'.repeat(3 - st.potentiel);
      const fixe = typeLigne(c.telephone) === 'fixe';
      const ecrire = !c.telephone
        ? '<span class="sans-tel">Pas de numéro sur la carte</span>'
        : `${whatsappPossible(c) ? `<a class="btn wa" href="/boite/prospection/${encodeURIComponent(c.id)}/ecrire" target="_blank" rel="noopener">${ICONE_WA}Écrire</a>` : ''}<a class="btn" href="tel:+${c.telephone}">${ICONE_TEL}Appeler</a>`;
      const etiquetteWa = fixe
        ? '<span class="pas-wa">Ligne fixe : appeler</span>'
        : c.whatsapp === false
          ? '<span class="pas-wa">Pas de WhatsApp</span>'
          : '';
      const options = (Object.keys(STATUTS) as Array<keyof typeof STATUTS>)
        .map((st) => `<option value="${st}"${st === c.statut ? ' selected' : ''}>${STATUTS[st]}</option>`)
        .join('');
      const recherche = `${c.nom} ${c.categorie} ${c.lieu}`.toLowerCase();
      return `<div class="cible" data-statut="${c.statut}" data-secteur="${c.secteur}" data-source="${c.source ?? 'carte'}" data-tel="${whatsappPossible(c) ? 'wa' : c.telephone ? 'oui' : 'non'}" data-recherche="${echapper(recherche)}">
  ${avatarCouleur({ nomProfil: c.nom, idClient: c.id }, 44)}
  <div class="milieu">
    <div class="nom">${echapper(c.nom)}</div>
    <div class="detail"><span class="source s-${c.source ?? 'carte'}">${SOURCES[c.source ?? 'carte']}</span>${echapper(c.categorie || SECTEURS[c.secteur])} · ${echapper(c.lieu)}${c.lien ? ` · <a class="maps" href="${echapper(c.lien)}" target="_blank" rel="noopener">Voir sur la carte</a>` : ''}</div>
    ${offre ? `<div class="offre"><span class="potentiel" title="Potentiel commercial">${etoiles}</span> ${echapper(offre)}</div>` : ''}
    ${c.note ? `<div class="note">${echapper(c.note)}</div>` : ''}
    ${c.telephone ? `<div class="tel">${echapper(telephoneLisible(c.telephone))} ${etiquetteWa}</div>` : ''}
    <div class="boutons">
      ${ecrire}
      <form method="post" action="/boite/prospection/${encodeURIComponent(c.id)}/statut" style="margin:0"><select class="statut s-${c.statut}" name="statut" onchange="this.form.submit()" aria-label="Statut">${options}</select></form>
    </div>
    ${
      c.source === 'relance'
        ? ''
        : `<details><summary>Stratégie</summary><dl class="strategie">
      <dt>Objectif</dt><dd>${echapper(st.objectif)}</dd>
      <dt>Point fort</dt><dd>${echapper(st.pointFort)}</dd>
      <dt>À améliorer</dt><dd>${echapper(st.manque)}</dd>
      <dt>Argument clé</dt><dd>${echapper(st.argumentCle)}</dd>
    </dl></details>`
    }
    <details><summary>Voir le message</summary><pre>${echapper(texte)}</pre></details>
  </div>
</div>`;
    })
    .join('\n');

  const infos = derniere
    ? `Dernière recherche : ${echapper(quand(derniere.date, maintenant))} · ${derniere.nouvelles} nouvelle${derniere.nouvelles > 1 ? 's' : ''} cible${derniere.nouvelles > 1 ? 's' : ''}`
    : 'Aucune recherche pour l’instant.';
  const secteurs = (Object.keys(SECTEURS) as Array<keyof typeof SECTEURS>).map((k) => `<option value="${k}">${SECTEURS[k]}</option>`).join('');

  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>Prospection</h1><p>${p.total} cible${p.total > 1 ? 's' : ''}</p></header>
<div class="actions-haut">
  <p>Entreprises sans site web (carte, Google Maps, ajouts) et contacts à relancer. ${infos}</p>
  <form method="post" action="/boite/prospection/chercher" style="margin:0" onsubmit="this.querySelector('button').disabled=true;this.querySelector('button').textContent='Recherche…'"><button class="chercher" type="submit">Chercher de nouvelles cibles</button></form>
  <a class="ajouter" href="/boite/prospection/ajouter">+ Ajouter</a>
  <a class="feu-vert" href="/boite/prospection/tournee">Feu vert</a>
</div>
${
  toutes.length
    ? `<div class="collant">
  <form method="get" action="/boite/prospection" id="filtres">
  <input class="recherche" type="search" name="q" value="${echapper(f.q ?? '')}" placeholder="Rechercher" aria-label="Rechercher une entreprise">
  <div class="puces" id="puces">
    <a class="${!f.statut ? 'actif' : ''}" href="${adresse({ statut: '' })}">Toutes</a>
    <a class="${f.statut === 'a_contacter' ? 'actif' : ''}" href="${adresse({ statut: 'a_contacter' })}">À contacter<b>${compte('a_contacter')}</b></a>
    <a class="${f.statut === 'a_repondu' ? 'actif' : ''}" href="${adresse({ statut: 'a_repondu' })}">A répondu${compte('a_repondu') ? `<b>${compte('a_repondu')}</b>` : ''}</a>
    <a class="${f.statut === 'contacte' ? 'actif' : ''}" href="${adresse({ statut: 'contacte' })}">Contactés${compte('contacte') ? `<b>${compte('contacte')}</b>` : ''}</a>
    <a class="${f.statut === 'client' ? 'actif' : ''}" href="${adresse({ statut: 'client' })}">Clients${compte('client') ? `<b>${compte('client')}</b>` : ''}</a>
    <input type="hidden" name="statut" value="${echapper(f.statut ?? '')}">
    <select class="selecteur" name="secteur" aria-label="Secteur" onchange="this.form.submit()"><option value="">Tous les secteurs</option>${secteurs.replace(`value="${f.secteur}"`, `value="${f.secteur}" selected`)}</select>
    <select class="selecteur" name="source" aria-label="Source" onchange="this.form.submit()"><option value="">Toutes les sources</option>${(Object.keys(SOURCES) as Array<keyof typeof SOURCES>).map((k) => `<option value="${k}"${f.source === k ? ' selected' : ''}>${SOURCES[k]}</option>`).join('')}</select>
    <select class="selecteur" name="tel" aria-label="Numéro" onchange="this.form.submit()">${[['', 'Tous les numéros'], ['wa', 'WhatsApp possible'], ['oui', 'Fixe ou sans WhatsApp'], ['non', 'Sans numéro']].map(([v, l]) => `<option value="${v}"${(f.tel ?? '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
  </div>
  </form>
</div>
<p class="resultat">${filtrees.length} cible${filtrees.length > 1 ? 's' : ''}${pages > 1 ? ` · page ${numero} sur ${pages}` : ''}</p>
<main>${lignes || '<p class="vide">Aucune cible avec ces filtres.</p>'}</main>
${
  pages > 1
    ? `<nav class="pagination">${numero > 1 ? `<a href="${adresse({ page: numero - 1 })}">← Précédentes</a>` : '<span></span>'}<span>${numero} / ${pages}</span>${numero < pages ? `<a href="${adresse({ page: numero + 1 })}">Suivantes →</a>` : '<span></span>'}</nav>`
    : ''
}`
    : '<div class="vide"><strong>Aucune cible pour l’instant</strong>Touchez « Chercher de nouvelles cibles » pour lancer la première recherche.</div>'
}
${navigation('prospection')}
${toast(message)}`;

  const script = `
if(history.replaceState&&/[?&]m=/.test(location.search))history.replaceState(null,'',location.pathname+location.search.replace(/[?&]m=[^&]*/,'').replace(/^&/,'?'));`;
  return page('Prospection · BIDOSS Boîte', STYLE_LISTE + STYLE_PROSPECTION, corps, script);
}

// ---------------------------------------------------------------------------
// Ajouter une cible (formulaire, partage depuis Google Maps) ou importer une liste
// ---------------------------------------------------------------------------

const STYLE_AJOUT = `
.formulaire{max-width:620px;margin:0 auto;padding:8px 16px 24px}
.formulaire h2{font:600 15px Inter,system-ui,sans-serif;margin:22px 0 4px}
.formulaire .aide{font-size:13px;color:var(--gris);margin:0 0 12px}
.formulaire label{display:block;font:500 13px Inter,system-ui,sans-serif;color:var(--texte);margin:12px 0 5px}
.formulaire input,.formulaire select,.formulaire textarea{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #DADDDF;font:16px Inter,system-ui,sans-serif;background:#fff;outline:none}
.formulaire input:focus,.formulaire select:focus,.formulaire textarea:focus{border-color:var(--petrole);box-shadow:0 0 0 3px rgba(7,85,96,.12)}
.formulaire textarea{min-height:130px;resize:vertical}
.formulaire button{margin-top:14px;width:100%;padding:12px;border:0;border-radius:22px;background:var(--petrole);color:#fff;font:600 15px Inter,system-ui,sans-serif;cursor:pointer}
.formulaire .secondaire{background:#fff;color:var(--petrole);border:1px solid var(--petrole)}
.formulaire .erreur{color:#B23A26;font-size:13.5px;margin:10px 0 0}
.formulaire hr{border:0;border-top:1px solid var(--filet);margin:28px 0 4px}
`;

export function pageAjoutCible(
  pre: { nom?: string; telephone?: string; lieu?: string; lien?: string; secteur?: Secteur; source?: 'partage' | 'manuel'; erreur?: string } = {},
): Response {
  const v = (x?: string) => echapper(x ?? '');
  const options = (Object.keys(SECTEURS) as Secteur[])
    .map((k) => `<option value="${k}"${(pre.secteur ?? '') === k ? ' selected' : ''}>${SECTEURS[k]}</option>`)
    .join('');
  const partage = pre.source === 'partage';
  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>${partage ? 'Nouvelle cible' : 'Ajouter'}</h1></header>
<div class="formulaire">
  ${pre.erreur ? `<p class="erreur">${v(pre.erreur)}</p>` : ''}
  <form method="post" action="/boite/prospection/ajouter">
    <input type="hidden" name="source" value="${partage ? 'partage' : 'manuel'}">
    ${partage ? '<p class="aide">Reçue depuis Google Maps. Vérifiez le nom et ajoutez le numéro s’il manque (il figure sur la fiche Google Maps).</p>' : '<p class="aide">Une entreprise rencontrée, une carte de visite, un contact recommandé…</p>'}
    <label for="nom">Nom de l’entreprise</label><input id="nom" name="nom" value="${v(pre.nom)}" required maxlength="120">
    <label for="telephone">Téléphone ou WhatsApp</label><input id="telephone" name="telephone" value="${v(pre.telephone)}" inputmode="tel" placeholder="01 97 00 00 00">
    <label for="secteur">Secteur</label><select id="secteur" name="secteur">${options}</select>
    <label for="lieu">Quartier ou adresse</label><input id="lieu" name="lieu" value="${v(pre.lieu)}" maxlength="120" placeholder="Fidjrossè, Cadjèhoun…">
    <label for="note">Note (facultatif)</label><input id="note" name="note" maxlength="500" placeholder="Recommandé par…, vu au salon…">
    <input type="hidden" name="lien" value="${v(pre.lien)}">
    <button type="submit">Ajouter à la prospection</button>
  </form>
  ${
    partage
      ? ''
      : `<hr>
  <h2>Importer une liste</h2>
  <p class="aide">Une entreprise par ligne : <strong>Nom ; téléphone ; quartier</strong>. Le secteur est deviné d’après le nom. Pratique pour un annuaire ou un fichier Excel copié-collé.</p>
  <form method="post" action="/boite/prospection/importer">
    <textarea name="liste" placeholder="Maquis Chez Rose ; 97 11 22 33 ; Fidjrossè&#10;Pharmacie de l’Étoile ; 01 66 44 22 11 ; Cadjèhoun"></textarea>
    <button class="secondaire" type="submit">Importer la liste</button>
  </form>`
  }
</div>
${navigation('prospection')}`;
  return page('Ajouter une cible · BIDOSS Boîte', STYLE_LISTE + STYLE_AJOUT, corps);
}

// ---------------------------------------------------------------------------
// Feu vert : la tournée de prospection
// L'agent ouvre chaque conversation dans WhatsApp Business avec le message prêt ;
// le responsable appuie sur Envoyer ; au retour dans la boîte, la cible passe en
// « Contacté » et la suivante s'affiche toute seule.
// ---------------------------------------------------------------------------

const STYLE_TOURNEE = `
body{background:#F6F4EE;min-height:100%}
.tournee{max-width:560px;margin:0 auto;padding:12px 16px 24px}
.progression{height:6px;border-radius:3px;background:#E3E6E6;overflow:hidden;margin:6px 0 4px}
.progression i{display:block;height:100%;background:#1FA855;width:0;transition:width .3s}
.compte{font-size:13px;color:var(--gris);margin-bottom:14px}
.carte-cible{background:#fff;border-radius:16px;padding:18px;box-shadow:0 1px 2px rgba(29,35,38,.06)}
.carte-cible .tete{display:flex;gap:12px;align-items:center}
.carte-cible h2{font:600 18px Inter,system-ui,sans-serif;margin:0}
.carte-cible .det{font-size:13.5px;color:var(--gris);margin-top:2px}
.carte-cible .num{font-size:14px;color:var(--texte);margin-top:12px}
.carte-cible pre{white-space:pre-wrap;font:14px/1.5 Inter,system-ui,sans-serif;background:#F6F4EE;border-radius:10px;padding:12px;margin:14px 0 0;color:var(--texte);max-height:38vh;overflow:auto}
.envoyer-wa{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;margin-top:16px;padding:15px;border:0;border-radius:26px;background:#1FA855;color:#fff;font:600 16px Inter,system-ui,sans-serif;cursor:pointer;text-decoration:none}
.envoyer-wa svg{width:20px;height:20px}
.ligne-boutons{display:flex;gap:10px;margin-top:10px}
.ligne-boutons button{flex:1;padding:11px 6px;border-radius:22px;border:1px solid #DADDDF;background:#fff;color:var(--texte);font:600 13px Inter,system-ui,sans-serif;cursor:pointer}
.choix-app{display:flex;gap:8px;align-items:center;justify-content:center;margin-top:16px;font-size:12.5px;color:var(--gris)}
.choix-app select{border:1px solid #DADDDF;border-radius:14px;padding:4px 8px;font:500 12.5px Inter,system-ui,sans-serif;background:#fff}
.annuler{display:none;margin:12px auto 0;background:none;border:0;color:var(--petrole);font:600 13px Inter,system-ui,sans-serif;cursor:pointer}
.fini{text-align:center;padding:40px 10px}
.fini strong{display:block;font:600 18px Inter,system-ui,sans-serif;margin-bottom:6px}
.fini a{display:inline-block;margin-top:16px;color:var(--petrole);font-weight:600}
.astuce{font-size:12.5px;color:var(--gris);text-align:center;margin-top:14px;line-height:1.5}
`;

export function pageTournee(cibles: Cible[], nomResponsable: string): Response {
  const file = cibles
    .filter((c) => c.statut === 'a_contacter' && whatsappPossible(c))
    .map((c) => ({
      id: c.id,
      nom: c.nom,
      detail: `${c.categorie || SECTEURS[c.secteur]} · ${c.lieu}`,
      offre: c.source === 'relance' ? 'Relance' : strategieClient(c).offre.map((x) => SERVICES_OFFRE[x]).join(' · '),
      tel: c.telephone,
      telLisible: telephoneLisible(c.telephone),
      message: messageApproche(c, nomResponsable || 'Isidore', cibles),
    }));
  // JSON dans une balise <script> : on neutralise « < » pour qu'aucun nom ne puisse fermer la balise.
  const donnees = JSON.stringify(file).replace(/</g, '\\u003c');
  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>Feu vert</h1><p><a href="/boite/prospection">Quitter</a></p></header>
<div class="tournee" id="tournee">
  ${
    file.length
      ? `<div class="progression"><i id="barre"></i></div><div class="compte" id="compte"></div>
  <div class="carte-cible">
    <div class="tete"><span class="av" id="av" style="background:#075560"></span><div><h2 id="nom"></h2><div class="det" id="det"></div></div></div>
    <div class="num" id="num"></div>
    <pre id="message"></pre>
    <a class="envoyer-wa" id="ouvrir" href="#">${ICONE_WA}Ouvrir dans WhatsApp Business</a>
    <div class="ligne-boutons"><button type="button" id="passer">Passer</button><button type="button" id="sanswa">Pas de WhatsApp</button><button type="button" id="refus">Pas intéressé</button></div>
  </div>
  <button class="annuler" id="annuler" type="button">↶ Le message précédent n’a pas été envoyé</button>
  <div class="choix-app">Ouvrir avec <select id="app"><option value="w4b">WhatsApp Business</option><option value="wa">WhatsApp</option></select></div>
  <p class="astuce">Dans WhatsApp, appuyez sur Envoyer puis revenez ici : la cible suivante s’affiche toute seule. Si WhatsApp indique que le numéro n’a pas de compte, revenez et touchez « Pas de WhatsApp ».</p>`
      : '<div class="fini"><strong>Aucune cible à contacter</strong>Toutes les cibles avec un numéro ont été contactées, ou la liste est vide.<br><a href="/boite/prospection">Retour à la prospection</a></div>'
  }
</div>`;

  const script = file.length
    ? `
var file=${donnees};var i=0;var precedente=null;var ouvert=false;var app=localStorage.getItem('tournee-app')||'w4b';
var $=function(x){return document.getElementById(x)};$('app').value=app;
$('app').addEventListener('change',function(){app=this.value;localStorage.setItem('tournee-app',app);afficher();});
function lien(c){var t=encodeURIComponent(c.message);
  if(/Android/i.test(navigator.userAgent)){return 'intent://send/?phone='+c.tel+'&text='+t+'#Intent;scheme=whatsapp;package='+(app==='w4b'?'com.whatsapp.w4b':'com.whatsapp')+';S.browser_fallback_url='+encodeURIComponent('https://wa.me/'+c.tel+'?text='+t)+';end';}
  return 'https://wa.me/'+c.tel+'?text='+t;}
function statut(id,s){return fetch('/boite/prospection/'+encodeURIComponent(id)+'/statut',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/x-www-form-urlencoded'},body:'statut='+s});}
function afficher(){
  if(i>=file.length){$('tournee').innerHTML='<div class="fini"><strong>Tournée terminée</strong>'+file.length+' prospect(s) traité(s). Les réponses arrivent dans votre WhatsApp Business.<br><a href="/boite/prospection">Retour à la prospection</a></div>';return;}
  var c=file[i];$('nom').textContent=c.nom;$('det').textContent=c.detail;$('num').textContent=c.telLisible;$('message').textContent=c.message;
  $('av').textContent=c.nom.split(/\\s+/).slice(0,2).map(function(m){return m.charAt(0).toUpperCase()}).join('');
  $('ouvrir').href=lien(c);$('compte').textContent='Prospect '+(i+1)+' sur '+file.length;$('barre').style.width=(i/file.length*100)+'%';
  $('annuler').style.display=precedente?'block':'none';}
function suivant(){i++;afficher();}
$('ouvrir').addEventListener('click',function(){ouvert=true;precedente=file[i].id;statut(file[i].id,'contacte');});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&ouvert){ouvert=false;suivant();}});
$('passer').addEventListener('click',function(){precedente=null;suivant();});
$('refus').addEventListener('click',function(){statut(file[i].id,'pas_interesse');precedente=null;suivant();});
function sansWhatsapp(id){return fetch('/boite/prospection/'+encodeURIComponent(id)+'/whatsapp',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/x-www-form-urlencoded'},body:'compte=non'});}
$('sanswa').addEventListener('click',function(){
  // Revenu de WhatsApp sur « pas de compte » : la cible affichée est déjà la suivante, on marque la précédente.
  var id=precedente||file[i].id;sansWhatsapp(id);
  if(precedente){precedente=null;$('annuler').style.display='none';var t=document.createElement('p');t.className='astuce';t.textContent='Noté : ce numéro n’a pas WhatsApp.';$('tournee').appendChild(t);setTimeout(function(){t.remove()},2500);}
  else{suivant();}});
$('annuler').addEventListener('click',function(){if(!precedente)return;statut(precedente,'a_contacter');precedente=null;i=Math.max(0,i-1);afficher();});
afficher();`
    : '';
  return page('Feu vert · BIDOSS Boîte', STYLE_LISTE + STYLE_TOURNEE, corps, script);
}

// ---------------------------------------------------------------------------
// Offres et tarifs (lus par l'agent)
// ---------------------------------------------------------------------------

const STYLE_OFFRES = `
.offres{max-width:640px;margin:0 auto;padding:4px 16px 24px}
.offres .intro{font-size:13.5px;color:var(--gris);margin:0 0 14px;line-height:1.5}
.etat-catalogue{font-size:13px;border-radius:10px;padding:10px 12px;margin-bottom:14px}
.etat-catalogue.vide{background:#FDF3DC;color:#7A5A00}
.etat-catalogue.ok{background:#E1F1EC;color:#1F6B4B}
.service{background:#fff;border:1px solid var(--filet);border-radius:14px;padding:14px;margin-bottom:12px}
.service.inactif{opacity:.6}
.service .titre{display:flex;align-items:center;justify-content:space-between;gap:10px}
.service h2{font:600 15.5px Inter,system-ui,sans-serif;margin:0}
.interrupteur{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--gris);white-space:nowrap}
.service label,.global label{display:block;font:500 12.5px Inter,system-ui,sans-serif;color:var(--texte);margin:10px 0 4px}
.service input[type=text],.global textarea,.service textarea{width:100%;padding:9px 11px;border-radius:9px;border:1px solid #DADDDF;font:15px Inter,system-ui,sans-serif;background:#fff;outline:none}
.service textarea,.global textarea{min-height:58px;resize:vertical}
.service input:focus,.service textarea:focus,.global textarea:focus{border-color:var(--petrole);box-shadow:0 0 0 3px rgba(7,85,96,.12)}
.deux{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.global{background:#fff;border:1px solid var(--filet);border-radius:14px;padding:14px;margin-bottom:12px}
.global h2{font:600 15.5px Inter,system-ui,sans-serif;margin:0}
.enregistrer{position:sticky;bottom:calc(70px + env(safe-area-inset-bottom));width:100%;padding:13px;border:0;border-radius:24px;background:var(--petrole);color:#fff;font:600 15px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 16px rgba(7,85,96,.3)}
.aide-champ{font-size:12px;color:var(--gris-clair);margin-top:3px}
.offres ::placeholder{color:#B9C0C3;font-style:italic}
@media (max-width:480px){.deux{grid-template-columns:1fr;gap:0}}
`;

const EXEMPLES: Record<string, { prix: string; delai: string; inclus: string }> = {
  logo: { prix: 'à partir de 50 000 F', delai: '5 à 7 jours', inclus: '3 propositions, 2 retouches, fichiers pour impression et réseaux' },
  site_web: { prix: 'à partir de 250 000 F', delai: '2 à 3 semaines', inclus: 'site de 5 pages, version mobile, bouton WhatsApp, 1 an d’hébergement' },
  fiche_google: { prix: 'à partir de 25 000 F', delai: '3 à 5 jours', inclus: 'création ou reprise, photos, horaires, catégories' },
  reseaux_sociaux: { prix: 'à partir de 75 000 F par mois', delai: 'démarrage sous 1 semaine', inclus: '12 publications par mois, visuels, réponses aux commentaires' },
  video_motion_design: { prix: 'à partir de 60 000 F', delai: '1 à 2 semaines', inclus: 'vidéo de 30 secondes, musique, sous-titres' },
  agent_ia: { prix: 'à partir de 100 000 F + abonnement mensuel', delai: '1 à 2 semaines', inclus: 'agent WhatsApp, boîte de réception, alertes' },
};

export function pageOffres(c: Catalogue, message = ''): Response {
  const v = (x: string) => echapper(x);
  const services = c.offres
    .map((o) => {
      const ex = EXEMPLES[o.service] ?? { prix: '', delai: '', inclus: '' };
      return `<section class="service${o.actif ? '' : ' inactif'}">
  <div class="titre"><h2>${v(o.nom)}</h2><label class="interrupteur" style="margin:0"><input type="checkbox" name="${o.service}:actif" value="oui"${o.actif ? ' checked' : ''}> Proposé</label></div>
  <div class="deux">
    <div><label for="${o.service}-prix">Prix</label><input type="text" id="${o.service}-prix" name="${o.service}:prix" value="${v(o.prix)}" placeholder="ex. ${v(ex.prix)}" maxlength="120"></div>
    <div><label for="${o.service}-delai">Délai</label><input type="text" id="${o.service}-delai" name="${o.service}:delai" value="${v(o.delai)}" placeholder="ex. ${v(ex.delai)}" maxlength="80"></div>
  </div>
  <label for="${o.service}-inclus">Ce qui est inclus</label><textarea id="${o.service}-inclus" name="${o.service}:inclus" maxlength="400" placeholder="ex. ${v(ex.inclus)}">${v(o.inclus)}</textarea>
</section>`;
    })
    .join('\n');
  const etat = aDesTarifs(c)
    ? '<div class="etat-catalogue ok">L’agent annonce les prix et délais renseignés ci-dessous. Les champs vides restent « sur devis ».</div>'
    : '<div class="etat-catalogue vide">Aucun prix renseigné : l’agent répond « sur devis » pour tout. Les textes grisés ne sont que des exemples, ils ne sont pas enregistrés.</div>';
  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>Offres et tarifs</h1>${c.majLe ? `<p>Modifié ${echapper(quand(c.majLe, Date.now()))}</p>` : ''}</header>
<form class="offres" method="post" action="/boite/offres">
  <p class="intro">Ce que l’agent IA peut annoncer aux clients. Il reprend vos prix et délais <strong>mot pour mot</strong>, précise toujours que le devis gratuit fixe le prix exact, et ne propose jamais de remise. Laissez un champ vide pour qu’il réponde « sur devis ». Décochez « Proposé » pour un service que vous ne faites pas en ce moment.</p>
  ${etat}
  ${services}
  <section class="global">
    <h2>Paiement et conditions</h2>
    <label for="paiement">Modalités de paiement</label>
    <textarea id="paiement" name="paiement" maxlength="400" placeholder="ex. 50 % à la commande, le solde à la livraison. Mobile Money (MTN, Moov) ou virement.">${v(c.paiement)}</textarea>
    <label for="conditions">Autres conditions</label>
    <textarea id="conditions" name="conditions" maxlength="600" placeholder="ex. Devis gratuit sous 24 h. Retouches incluses. Hébergement et nom de domaine compris la première année.">${v(c.conditions)}</textarea>
    <p class="aide-champ">L’agent ne demande jamais de paiement lui-même : il explique seulement les modalités.</p>
  </section>
  <button class="enregistrer" type="submit">Enregistrer</button>
</form>
${navigation('offres')}
${toast(message)}`;
  return page('Offres et tarifs · BIDOSS Boîte', STYLE_LISTE + STYLE_OFFRES, corps, 'if(history.replaceState&&location.search)history.replaceState(null,"",location.pathname);');
}

// ---------------------------------------------------------------------------
// Agenda : rendez-vous pris par l'agent et disponibilités
// ---------------------------------------------------------------------------

const STYLE_AGENDA = `
.agenda{max-width:640px;margin:0 auto;padding:4px 16px 24px}
.agenda h2{font:600 15.5px Inter,system-ui,sans-serif;margin:18px 0 8px}
.rdv{background:#fff;border:1px solid var(--filet);border-radius:14px;padding:12px 14px;margin-bottom:10px;display:flex;gap:12px;align-items:flex-start}
.rdv .quand{min-width:58px;text-align:center;background:#E1F1EC;color:#1F6B4B;border-radius:10px;padding:6px 4px;font:600 12px Inter,system-ui,sans-serif;line-height:1.3}
.rdv .quand b{display:block;font-size:17px}
.rdv .corps{flex:1;min-width:0}
.rdv .qui{font-weight:600;font-size:15px}
.rdv .objet{font-size:13.5px;color:var(--gris);margin-top:2px}
.rdv .actions{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;font-size:13px}
.rdv .actions>*{white-space:nowrap}
.rdv .actions a,.rdv .actions button{color:var(--petrole);font-weight:600;background:none;border:0;padding:0;cursor:pointer;font-size:13px}
.rdv .actions button{color:#B3261E}
.vide-agenda{background:#fff;border:1px dashed #CFD5D8;border-radius:14px;padding:16px;font-size:13.5px;color:var(--gris)}
.jour{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:center;margin-bottom:8px;font-size:14px}
.jour input[type=time]{box-sizing:border-box;min-width:0;padding:7px 6px;border-radius:9px;border:1px solid #DADDDF;font:14px Inter,system-ui,sans-serif;width:100%}
.reglages{background:#fff;border:1px solid var(--filet);border-radius:14px;padding:14px}
.reglages label.ligne{display:flex;align-items:center;gap:8px;font-size:14px;margin:6px 0}
.reglages .trois{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
.reglages .trois label{font-size:12.5px;color:var(--gris)}
.reglages input[type=number],.reglages input[type=text]{box-sizing:border-box;width:100%;padding:8px 10px;border-radius:9px;border:1px solid #DADDDF;font:15px Inter,system-ui,sans-serif;margin-top:3px}
`;

export function pageRendezVous(d: Disponibilites, rdv: RendezVous[], maintenant: number, message = ''): Response {
  const v = (x: string) => echapper(x);
  const local = (t: number) => new Date(t + 3600_000);
  const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const cartes = rdv
    .map((r) => {
      const l = local(r.debut);
      const heure = `${String(l.getUTCHours()).padStart(2, '0')}:${String(l.getUTCMinutes()).padStart(2, '0')}`;
      const passe = r.fin < maintenant;
      const tel = r.telephone.replace(/[^0-9]/g, '');
      return `<article class="rdv"${passe ? ' style="opacity:.55"' : ''}>
  <div class="quand">${JOURS_COURTS[l.getUTCDay()]}<b>${l.getUTCDate()}</b>${MOIS_COURTS[l.getUTCMonth()]}<br>${heure}</div>
  <div class="corps">
    <div class="qui">${v(r.nom || 'Client')}${r.entreprise ? ` · ${v(r.entreprise)}` : ''}</div>
    <div class="objet">${v(r.objet || 'Objet non précisé')}</div>
    <div class="objet">${v(r.telephone || '')} · ${r.canal === 'whatsapp' ? 'WhatsApp' : 'Messenger'}</div>
    <div class="actions">
      ${tel ? `<a href="tel:+${tel}">Appeler</a>` : ''}
      <a href="/boite/c/${r.canal}/${encodeURIComponent(r.idClient)}">Conversation</a>
      <a href="/boite/rendez-vous/${r.id}/ics">Calendrier</a>
      ${passe ? '' : `<form method="post" action="/boite/rendez-vous/${r.id}/annuler" style="display:inline"><button type="submit">Annuler</button></form>`}
    </div>
  </div>
</article>`;
    })
    .join('\n');
  const jours = [1, 2, 3, 4, 5, 6, 0]
    .map((i) => {
      const p = d.jours[i];
      return `<div class="jour"><label class="ligne" style="margin:0"><input type="checkbox" name="j${i}:ouvert" value="oui"${p ? ' checked' : ''}> ${JOURS[i]![0]!.toUpperCase() + JOURS[i]!.slice(1)}</label>
  <input type="time" name="j${i}:debut" value="${v(p?.debut ?? '09:00')}" aria-label="Début ${JOURS[i]}">
  <input type="time" name="j${i}:fin" value="${v(p?.fin ?? '17:00')}" aria-label="Fin ${JOURS[i]}"></div>`;
    })
    .join('\n');
  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>Agenda</h1><p>${rdv.filter((r) => r.fin >= maintenant).length} à venir</p></header>
<div class="agenda">
  <h2>Rendez-vous pris par l’agent</h2>
  ${cartes || '<div class="vide-agenda">Aucun rendez-vous à venir. Quand un client choisit un créneau, il apparaît ici et vous recevez une alerte sur WhatsApp.</div>'}
  <h2>Vos disponibilités</h2>
  <form class="reglages" method="post" action="/boite/rendez-vous">
    <label class="ligne"><input type="checkbox" name="actif" value="oui"${d.actif ? ' checked' : ''}> L’agent propose des rendez-vous aux clients</label>
    <p class="aide-champ" style="margin:4px 0 12px">L’agent ne propose que ces horaires (heure du Bénin), sans jamais placer deux clients sur le même créneau.</p>
    ${jours}
    <div class="trois">
      <label>Durée (min)<input type="number" name="duree" min="15" max="180" step="15" value="${d.dureeMin}"></label>
      <label>Délai minimal (h)<input type="number" name="delai" min="0" max="72" value="${d.delaiMinHeures}"></label>
      <label>Jusqu’à (jours)<input type="number" name="horizon" min="1" max="30" value="${d.horizonJours}"></label>
    </div>
    <label style="display:block;font-size:12.5px;color:var(--gris);margin-top:10px">Forme du rendez-vous (dite au client)<input type="text" name="forme" maxlength="160" value="${v(d.forme)}"></label>
    <button class="enregistrer" type="submit" style="margin-top:14px">Enregistrer</button>
  </form>
</div>
${navigation('agenda')}
${toast(message)}`;
  return page('Agenda · BIDOSS Boîte', STYLE_LISTE + STYLE_OFFRES + STYLE_AGENDA, corps, 'if(history.replaceState&&location.search)history.replaceState(null,"",location.pathname);');
}

// ---------------------------------------------------------------------------
// Connexion du numéro WhatsApp à l'agent
// ---------------------------------------------------------------------------

export function pageConnexionWhatsApp(e: EtatConnexion, message = ''): Response {
  const v = (x?: string) => echapper(x ?? '');
  const etat = e.ok
    ? `<div class="etat-catalogue ok"><strong>Branché.</strong> Le ${v(e.numero)} est relié à l’agent : il reçoit les messages et y répond.</div>`
    : e.erreur
      ? `<div class="etat-catalogue vide"><strong>Impossible de lire l’état.</strong> ${v(e.erreur)}</div>`
      : `<div class="etat-catalogue vide"><strong>Débranché.</strong> Meta n’envoie plus les messages du ${v(e.numero)} à l’agent. C’est ce qui arrive quand l’application WhatsApp Business est ouverte sur ce numéro. Fermez-la, puis rebranchez ci-dessous.</div>`;
  const corps = `
<header class="entete"><span class="logo">${LOGO_SVG}</span><h1>Connexion WhatsApp</h1></header>
<div class="offres">
  ${etat}
  <section class="global">
    <h2>Rebrancher l’agent</h2>
    <p class="intro" style="margin:6px 0 0">À faire après avoir utilisé l’application WhatsApp Business sur le 54 : déconnectez-vous de l’application, puis entrez le code PIN à 6 chiffres de la validation en deux étapes du numéro (celui choisi lors de la mise en service).</p>
    <form method="post" action="/boite/whatsapp">
      <label for="pin">Code PIN</label>
      <input id="pin" name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required style="width:100%;padding:10px 12px;border-radius:9px;border:1px solid #DADDDF;font:18px Inter,system-ui,sans-serif;letter-spacing:4px;box-sizing:border-box">
      <button class="enregistrer" type="submit" style="position:static;margin-top:12px">Rebrancher l’agent</button>
    </form>
  </section>
  <p class="aide-champ">Détails Meta : statut ${v(e.statut || '?')} · plateforme ${v(e.plateforme || '?')} · abonnement ${e.abonne === undefined ? '?' : e.abonne ? 'oui' : 'non'} · qualité ${v(e.qualite || '?')}</p>
</div>
${navigation('discussions')}
${toast(message)}`;
  return page('Connexion WhatsApp · BIDOSS Boîte', STYLE_LISTE + STYLE_OFFRES, corps, 'if(history.replaceState&&location.search)history.replaceState(null,"",location.pathname);');
}

export { lienWhatsApp };
