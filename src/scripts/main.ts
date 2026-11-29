/**
 * Point d'entrée JS (îlot client). Ce qui est essentiel est léger et immédiat ;
 * GSAP, ScrollTrigger et Lenis sont chargés ensuite, quand le navigateur est libre.
 */
import { demarrerReseau } from './reseau';
import { peut3d } from './motion';
import { quandLibre, reduit } from './motion';

const racine = document.documentElement;

/* ---------- 1. Intro du hero : passable au clic, au scroll ou au clavier ---------- */
const hero = document.querySelector<HTMLElement>('[data-hero]');
if (hero) {
  let finie = false;
  const passer = (): void => {
    if (finie) return;
    finie = true;
    hero.classList.add('intro-passee');
    retirer();
  };
  const evenements: [EventTarget, string][] = [
    [hero, 'pointerdown'],
    [window, 'wheel'],
    [window, 'touchmove'],
    [window, 'keydown'],
  ];
  const retirer = (): void => evenements.forEach(([c, e]) => c.removeEventListener(e, passer));
  evenements.forEach(([c, e]) => c.addEventListener(e, passer, { passive: true, once: true }));
  hero.querySelector('[data-passer-intro]')?.addEventListener('click', passer);
  window.setTimeout(() => {
    finie = true;
    retirer();
  }, 2500);
}

/* ---------- 2. Fond réseau (canvas 2D) ---------- */
const canvas = document.querySelector<HTMLCanvasElement>('[data-reseau]');
if (canvas) requestAnimationFrame(() => demarrerReseau(canvas));

/* ---------- 2 bis. Scène 3D (Three.js) : chargée au premier geste ou après 2,5 s ---------- */
const toile3d = document.querySelector<HTMLCanvasElement>('[data-scene3d]');
const heroEl = document.querySelector<HTMLElement>('[data-hero]');
if (toile3d && heroEl && peut3d()) {
  let lance = false;
  const lancer = (): void => {
    if (lance) return;
    lance = true;
    import('./scene3d')
      .then((m) => {
        m.demarrerScene3d(toile3d, heroEl, document.getElementById('logo-intro'));
        heroEl.classList.add('a-la-3d');
      })
      .catch(() => undefined);
  };
  (['pointermove', 'touchstart', 'scroll', 'keydown'] as const).forEach((e) =>
    window.addEventListener(e, lancer, { passive: true, once: true }),
  );
  // Dès que la page est affichée : la 3D doit se voir à l'arrivée
  if (document.readyState === 'complete') window.setTimeout(() => quandLibre(lancer, 600), 900);
  else window.addEventListener('load', () => window.setTimeout(() => quandLibre(lancer, 600), 900), { once: true });
}

/* ---------- 3. En-tête et compteur de progression (un seul écouteur, rAF) ---------- */
const entete = document.querySelector<HTMLElement>('[data-entete]');
const progression = document.querySelector<HTMLElement>('[data-progression]');
const chiffre = document.querySelector<HTMLElement>('[data-progression-chiffre]');
let tic = false;
const surScroll = (): void => {
  if (tic) return;
  tic = true;
  requestAnimationFrame(() => {
    const y = window.scrollY;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, y / max) : 0;
    entete?.classList.toggle('est-defile', y > 40);
    progression?.style.setProperty('--progression', p.toFixed(3));
    if (chiffre) chiffre.textContent = String(Math.round(p * 100));
    tic = false;
  });
};
window.addEventListener('scroll', surScroll, { passive: true });
surScroll();

// Ferme le menu mobile après un clic sur un lien
document.querySelectorAll<HTMLAnchorElement>('.menu-mobile a').forEach((a) =>
  a.addEventListener('click', () => a.closest('details')?.removeAttribute('open')),
);

/* ---------- 4. Services : le toucher révèle le bénéfice ---------- */
document.querySelectorAll<HTMLButtonElement>('[data-service-bouton]').forEach((b) => {
  b.addEventListener('click', () => {
    const carte = b.closest('[data-service]');
    const actif = !carte?.classList.contains('est-actif');
    carte?.classList.toggle('est-actif', actif);
    b.setAttribute('aria-expanded', String(actif));
  });
});

/* ---------- 5. Avant / après : curseur natif (souris, tactile, clavier) ---------- */
document.querySelectorAll<HTMLElement>('[data-comparateur]').forEach((c) => {
  const curseur = c.querySelector<HTMLInputElement>('[data-comparateur-curseur]');
  if (!curseur) return;
  const maj = (): void => {
    c.style.setProperty('--position', `${curseur.value}%`);
    curseur.setAttribute('aria-valuetext', `${curseur.value} % de l'ancien logo visible`);
  };
  curseur.addEventListener('input', maj);
  maj();
});

/* ---------- 5 bis. Vidéos des réalisations : lecteur plein écran au clic ---------- */
const lecteur = document.querySelector<HTMLDialogElement>('[data-lecteur]');
const lecteurVideo = lecteur?.querySelector<HTMLVideoElement>('[data-lecteur-video]');
if (lecteur && lecteurVideo && typeof lecteur.showModal === 'function') {
  document.querySelectorAll<HTMLAnchorElement>('[data-video]').forEach((lien) => {
    lien.addEventListener('click', (e) => {
      e.preventDefault();
      lecteurVideo.src = lien.dataset.video ?? '';
      lecteur.setAttribute('aria-label', lien.dataset.titre ?? '');
      lecteur.showModal();
      void lecteurVideo.play().catch(() => undefined);
    });
  });
  lecteur.querySelector('[data-lecteur-fermer]')?.addEventListener('click', () => lecteur.close());
  lecteur.addEventListener('click', (e) => {
    if (e.target === lecteur) lecteur.close();
  });
  lecteur.addEventListener('close', () => {
    lecteurVideo.pause();
    lecteurVideo.removeAttribute('src');
    lecteurVideo.load();
  });
}

/* ---------- 6. Mouvement riche, chargé à la demande ---------- */
if (reduit()) {
  racine.classList.add('mouvement-reduit');
  document.querySelectorAll('[data-methode]').forEach((m) => m.classList.add('est-statique'));
} else {
  quandLibre(() => {
    import('./animations')
      .then((m) => m.initialiser())
      .catch(() => {
        document.querySelectorAll('[data-methode]').forEach((m) => m.classList.add('est-statique'));
      });
  });
}
