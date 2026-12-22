/**
 * Fichiers publics de la boîte de réception : logo, icônes d'application, polices de la charte,
 * manifeste (pour l'installer sur l'écran d'accueil du téléphone comme une application).
 * Servis sans connexion : ils ne contiennent aucune donnée.
 */
import interNormal from '../ressources/inter-latin-400-normal.woff2';
import interGras from '../ressources/inter-latin-600-normal.woff2';
import montserrat from '../ressources/montserrat-latin-600-normal.woff2';
import icone192 from '../ressources/icon-192.png';
import icone512 from '../ressources/icon-512.png';
import iconeMasque from '../ressources/icon-maskable-512.png';
import iconeApple from '../ressources/apple-touch-icon.png';
import { LOGO_SVG } from './boite.ts';

const UN_AN = 'public, max-age=31536000, immutable';

const FICHIERS: Record<string, { corps: ArrayBuffer | string; type: string; cache?: string }> = {
  '/boite/polices/inter-400.woff2': { corps: interNormal, type: 'font/woff2', cache: UN_AN },
  '/boite/polices/inter-600.woff2': { corps: interGras, type: 'font/woff2', cache: UN_AN },
  '/boite/polices/montserrat-600.woff2': { corps: montserrat, type: 'font/woff2', cache: UN_AN },
  '/boite/icones/192.png': { corps: icone192, type: 'image/png' },
  '/boite/icones/512.png': { corps: icone512, type: 'image/png' },
  '/boite/icones/masque-512.png': { corps: iconeMasque, type: 'image/png' },
  '/boite/icones/apple.png': { corps: iconeApple, type: 'image/png' },
  '/boite/logo.svg': { corps: LOGO_SVG, type: 'image/svg+xml' },
  '/boite/manifest.webmanifest': {
    type: 'application/manifest+json',
    corps: JSON.stringify({
      name: 'BIDOSS · Boîte de réception',
      short_name: 'BIDOSS Boîte',
      description: 'Les conversations WhatsApp et Messenger de l’agent IA BIDOSS PARAISO.',
      lang: 'fr',
      id: '/boite',
      start_url: '/boite',
      scope: '/boite',
      display: 'standalone',
      // « Partager » un lieu depuis Google Maps vers l'application : il devient une cible de prospection.
      share_target: { action: '/boite/partage', method: 'GET', params: { title: 'titre', text: 'texte', url: 'lien' } },
      background_color: '#FFFFFF',
      theme_color: '#FFFFFF',
      icons: [
        { src: '/boite/icones/192.png', sizes: '192x192', type: 'image/png' },
        { src: '/boite/icones/512.png', sizes: '512x512', type: 'image/png' },
        { src: '/boite/icones/masque-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    }),
  },
};

/** Le fichier demandé, ou null si l'adresse n'en est pas un. */
export function ressourceBoite(pathname: string): Response | null {
  const f = FICHIERS[pathname];
  if (!f) return null;
  return new Response(f.corps, {
    headers: { 'content-type': f.type, 'cache-control': f.cache ?? 'public, max-age=86400', 'x-content-type-options': 'nosniff' },
  });
}
