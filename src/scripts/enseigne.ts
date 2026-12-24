/**
 * L'enseigne bouge comme un vrai panneau suspendu : deux pendules amortis reliés entre eux.
 * Ce qui la pousse : une légère brise, le défilement, la frappe au clavier, le doigt ou la souris.
 * Tout s'arrête hors écran, onglet caché, ou si le téléphone demande moins de mouvement.
 */
const reduit = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plus grande taille de lettres qui tient dans le panneau, sans couper un mot. */
export function ajusterLettres(zone: ParentNode): void {
  zone.querySelectorAll<HTMLElement>('[data-lettres]').forEach((l) => {
    const face = l.parentElement;
    if (!face) return;
    const style = getComputedStyle(face);
    const largeur = face.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const petit = face.clientHeight < 100;
    const hauteur = face.clientHeight * (petit ? 0.6 : 0.72);
    let bas = 12;
    let haut = petit ? hauteur * 0.66 : Math.min(hauteur * 0.6, 150);
    for (let i = 0; i < 8; i++) {
      const t = (bas + haut) / 2;
      l.style.fontSize = `${t}px`;
      if (l.scrollWidth <= largeur + 1 && l.offsetHeight <= hauteur) bas = t;
      else haut = t;
    }
    l.style.fontSize = `${bas}px`;
  });
}

export interface Mouvement {
  /** Donne un coup à l'enseigne (force en degrés par seconde). */
  pousser: (cote: number, profondeur: number) => void;
}

export function animerEnseigne(racine: HTMLElement): Mouvement {
  const grand = racine.querySelector<HTMLElement>('[data-balancier]');
  const petit = racine.querySelector<HTMLElement>('[data-balancier-2]');
  if (!grand || !petit || reduit()) return { pousser: () => undefined };

  const large = window.matchMedia('(min-width: 960px)');
  // Angles en degrés, vitesses en degrés par seconde
  const a = { x: 0, vx: 26, z: 0, vz: 9 }; // grand panneau : profondeur (x), côté (z)
  const b = { x: 0, vx: 0, z: 0, vz: 0 }; // petit panneau, relatif au grand
  const lacet = { v: 0, cible: 0 };
  let avant = 0;
  let raf = 0;
  let visible = true;

  const pas = (dt: number, t: number): void => {
    const brise = Math.sin(t * 0.9) * 3 + Math.sin(t * 0.37 + 1) * 4;
    const ax = -22 * a.x - 1.15 * a.vx + brise;
    const az = -26 * a.z - 1.3 * a.vz + brise * 0.7;
    // Le petit panneau est plus léger : il suit avec retard et s'agite davantage
    const bx = -60 * b.x - 1.8 * b.vx - ax * 0.75;
    const bz = -70 * b.z - 2 * b.vz - az * 0.75;
    a.vx += ax * dt; a.x += a.vx * dt;
    a.vz += az * dt; a.z += a.vz * dt;
    b.vx += bx * dt; b.x += b.vx * dt;
    b.vz += bz * dt; b.z += b.vz * dt;
    lacet.v += (lacet.cible - lacet.v) * Math.min(1, dt * 4);
  };

  const image = (ms: number): void => {
    const dt = Math.min(0.05, avant ? (ms - avant) / 1000 : 0.016);
    avant = ms;
    // Pas fixes : le mouvement est le même à 30 ou 120 images par seconde
    const n = Math.max(1, Math.ceil(dt / 0.008));
    for (let i = 0; i < n; i++) pas(dt / n, ms / 1000);
    const base = large.matches ? -15 : -10;
    grand.style.transform = `rotateY(${(base + lacet.v).toFixed(2)}deg) rotateX(${(2 + a.x).toFixed(2)}deg) rotateZ(${a.z.toFixed(2)}deg)`;
    petit.style.transform = `rotateX(${b.x.toFixed(2)}deg) rotateZ(${b.z.toFixed(2)}deg)`;
    raf = requestAnimationFrame(image);
  };
  const reprendre = (): void => {
    cancelAnimationFrame(raf);
    if (!visible || document.hidden) return;
    avant = 0;
    raf = requestAnimationFrame(image);
  };

  const borne = (v: number, max: number): number => Math.max(-max, Math.min(max, v));
  const pousser = (cote: number, profondeur: number): void => {
    a.vz = borne(a.vz + cote, 45);
    a.vx = borne(a.vx + profondeur, 80);
  };

  new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    reprendre();
  }).observe(racine);
  document.addEventListener('visibilitychange', reprendre);

  let y = window.scrollY;
  window.addEventListener('scroll', () => {
    const d = window.scrollY - y;
    y = window.scrollY;
    if (visible) pousser(0, borne(d * 0.35, 14));
  }, { passive: true });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') lacet.cible = (e.clientX / window.innerWidth - 0.5) * 26;
  }, { passive: true });

  racine.addEventListener('pointerdown', (e) => {
    const r = racine.getBoundingClientRect();
    pousser(((e.clientX - r.left) / r.width - 0.5) * -50, 60);
  }, { passive: true });

  reprendre();
  return { pousser };
}
