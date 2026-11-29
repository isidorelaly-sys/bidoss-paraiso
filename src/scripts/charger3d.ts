/** Charge la scène 3D globale (Three.js) dès que la page est affichée, si l'appareil le permet. */
import { peut3d, quandLibre } from './motion';

export function charger3d(): void {
  const toile = document.querySelector<HTMLCanvasElement>('[data-scene3d]');
  if (!toile || !peut3d()) return;
  let lance = false;
  const lancer = (): void => {
    if (lance) return;
    lance = true;
    import('./scene3d')
      .then((m) => {
        m.demarrerScene3d(toile, document.querySelector<HTMLElement>('[data-hero]'), document.getElementById('logo-intro'));
        document.querySelector('[data-hero]')?.classList.add('a-la-3d');
      })
      .catch(() => undefined);
  };
  (['pointermove', 'touchstart', 'scroll', 'keydown'] as const).forEach((e) =>
    window.addEventListener(e, lancer, { passive: true, once: true }),
  );
  if (document.readyState === 'complete') window.setTimeout(() => quandLibre(lancer, 600), 900);
  else window.addEventListener('load', () => window.setTimeout(() => quandLibre(lancer, 600), 900), { once: true });
}
