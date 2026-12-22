/**
 * Page privée des prospects : /boite/prospects (même connexion que la boîte de réception),
 * et /boite/prospects.csv pour l'ouvrir dans Excel ou Google Sheets.
 */
import type { FicheProspect } from './registre.ts';

const SERVICES: Record<string, string> = {
  logo: 'Logo',
  site_web: 'Site web',
  fiche_google: 'Fiche Google',
  reseaux_sociaux: 'Réseaux sociaux',
  video_motion_design: 'Vidéo',
  agent_ia: 'Agent IA WhatsApp',
  autre: 'Autre',
};

const echapper = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const date = (ms: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Porto-Novo', dateStyle: 'short', timeStyle: 'short' }).format(ms);

const contact = (p: FicheProspect) => (p.canal === 'whatsapp' ? `+${p.idClient}` : `Messenger m:${p.idClient}`);

export function pageProspects(liste: FicheProspect[]): Response {
  const lignes = liste
    .map((p) => {
      const lien = p.canal === 'whatsapp' ? `<a href="https://wa.me/${echapper(p.idClient)}">${echapper(contact(p))}</a>` : echapper(contact(p));
      return `<tr>
  <td>${date(p.date)}</td>
  <td><strong>${echapper(p.nom || p.nomProfil || '?')}</strong><br><span>${echapper(p.entreprise)}</span></td>
  <td>${echapper(p.activite)}<br><span>${echapper(p.ville)}</span></td>
  <td>${p.services.map((s) => `<em>${echapper(SERVICES[s] ?? s)}</em>`).join(' ')}</td>
  <td>${echapper(p.resume)}</td>
  <td>${lien}</td>
</tr>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="theme-color" content="#ffffff"><link rel="icon" href="/boite/logo.svg" type="image/svg+xml"><title>Prospects · BIDOSS Boîte</title>
<style>
  @font-face{font-family:Inter;src:url(/boite/polices/inter-400.woff2) format("woff2");font-weight:400}
  @font-face{font-family:Inter;src:url(/boite/polices/inter-600.woff2) format("woff2");font-weight:600 700}
  @font-face{font-family:Montserrat;src:url(/boite/polices/montserrat-600.woff2) format("woff2");font-weight:600 800}
  body{margin:0;font:15px/1.5 Inter,system-ui,sans-serif;background:#fff;color:#1D2326}
  header{background:#fff;color:#1D2326;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid #ECEEEF;position:sticky;top:0}
  h1{font:600 15px Inter,system-ui,sans-serif;margin:0}
  header a{margin-left:8px;color:#3A4246;border:1px solid #E4E6E7;padding:5px 10px;border-radius:7px;text-decoration:none;font:500 12.5px Inter,system-ui,sans-serif}
  main{padding:16px;overflow-x:auto}
  table{border-collapse:collapse;width:100%;min-width:860px;background:#fff;border-radius:10px;overflow:hidden}
  th{background:#F4F5F5;color:#3A4246;font-size:13px;text-align:left;padding:10px;font-weight:600}
  td{padding:10px;border-top:1px solid #e3ded2;vertical-align:top}
  td span{color:#5b6a70;font-size:13px}
  em{font-style:normal;background:#e6f1f2;color:#04343C;border-radius:6px;padding:2px 6px;margin:0 4px 4px 0;display:inline-block;font-size:13px}
  a{color:#075560}
  p{padding:0 8px}
</style></head><body>
<header><h1>Prospects de l'agent IA (${liste.length})</h1><a href="/boite">← Conversations</a><a href="/boite/prospects.csv">Télécharger pour Excel</a></header>
<main>${
    liste.length
      ? `<table><thead><tr><th>Date</th><th>Client</th><th>Activité · ville</th><th>Services</th><th>Besoin</th><th>Contact</th></tr></thead><tbody>${lignes}</tbody></table>`
      : '<p>Aucun prospect pour l’instant.</p>'
  }</main></body></html>`;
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

export function csvProspects(liste: FicheProspect[]): Response {
  const cellule = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const entete = ['Date', 'Canal', 'Contact', 'Nom', 'Profil', 'Entreprise', 'Activité', 'Ville', 'Services', 'Logo existant', 'Besoin'];
  const lignes = liste.map((p) =>
    [
      date(p.date),
      p.canal,
      contact(p),
      p.nom,
      p.nomProfil ?? '',
      p.entreprise,
      p.activite,
      p.ville,
      p.services.map((s) => SERVICES[s] ?? s).join(', '),
      p.aDejaUnLogo,
      p.resume,
    ]
      .map(cellule)
      .join(';'),
  );
  // BOM + point-virgule : Excel en français ouvre le fichier correctement.
  return new Response(`\uFEFF${[entete.map(cellule).join(';'), ...lignes].join('\r\n')}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="prospects-bidoss.csv"',
      'cache-control': 'no-store',
    },
  });
}
