/**
 * Mouvement riche (chargé après l'affichage) : GSAP + ScrollTrigger + Lenis.
 * Fil conducteur « le réseau de confiance » : des points isolés se connectent.
 * Courbes : expo.out / power3.out en entrée, power2.inOut en transition.
 * Seuls transform, opacity (et stroke-dashoffset des SVG) sont animés.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { DUREE, EASE, STAGGER, estMobile, pointeurFin, scene3d } from './motion';

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

const tous = <T extends Element = HTMLElement>(sel: string, ctx: ParentNode = document): T[] =>
  Array.from(ctx.querySelectorAll<T>(sel));

/* Polygone hexagonal (pointe en haut) centré, de taille relative t (0 → 1,6 couvre la boîte). */
const hex = (t: number): string => {
  const p = (x: number, y: number) => `${50 + x * t}% ${50 + y * t}%`;
  return `polygon(${p(0, -50)}, ${p(50, -25)}, ${p(50, 25)}, ${p(0, 50)}, ${p(-50, 25)}, ${p(-50, -25)})`;
};

function scrollFluide(): void {
  if (!pointeurFin()) return; // tactile : défilement natif, plus fiable sur Android modeste
  const lenis = new Lenis({ lerp: 0.12, anchors: { offset: -72 } });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

/* Titres de section : chaque mot monte derrière un masque, en cascade (« waterfall »). */
function titresCascade(): void {
  tous('.titre-2').forEach((titre) => {
    const mots = (titre.textContent ?? '').trim().split(/\s+/);
    titre.setAttribute('aria-label', mots.join(' '));
    // Construction par le DOM (pas d'innerHTML) : aucun texte n'est interprété comme du code.
    titre.replaceChildren();
    mots.forEach((m, i) => {
      const ext = document.createElement('span');
      ext.className = 'cascade';
      ext.setAttribute('aria-hidden', 'true');
      const int = document.createElement('span');
      int.className = 'cascade__in';
      int.textContent = m;
      ext.append(int);
      if (i) titre.append(' ');
      titre.append(ext);
    });
    gsap.from(tous('.cascade__in', titre), {
      yPercent: 115,
      rotate: 5,
      transformOrigin: '0% 100%',
      duration: 1.1,
      ease: EASE.entree,
      stagger: 0.07,
      scrollTrigger: { trigger: titre, start: 'top 86%', once: true },
    });
  });
}

/* Hero : épinglé, la caméra 3D traverse le champ d'hexagones, le texte part en « zoom-through ». */
function heroSortie(): void {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!hero) return;
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      end: () => `+=${window.innerHeight * 0.9}`,
      pin: true,
      scrub: 0.6,
      anticipatePin: 1,
      onUpdate: (st) => {
        scene3d.progression = st.progress;
      },
    },
  });
  tl.to(hero.querySelector('.hero__marque'), { scale: 1.35, opacity: 0, ease: 'power2.in', duration: 0.55 }, 0)
    .to(hero.querySelector('.hero__texte'), { scale: 1.12, yPercent: -10, opacity: 0, ease: 'power2.in', duration: 0.6 }, 0.1)
    .to(hero.querySelector('[data-reseau]'), { scale: 1.3, opacity: 0, duration: 0.8 }, 0)
    .to({}, { duration: 0.2 });
}

/* Bandeau de services : défile en continu, accélère et change de sens avec le scroll. */
function bandeau(): void {
  const zone = document.querySelector<HTMLElement>('[data-bandeau]');
  const piste = zone?.querySelector<HTMLElement>('[data-bandeau-piste]');
  if (!zone || !piste) return;
  zone.classList.add('est-pilote');
  const boucle = gsap.to(piste, { xPercent: -50, duration: estMobile() ? 26 : 38, ease: 'none', repeat: -1 });
  let sens = 1;
  ScrollTrigger.create({
    trigger: zone,
    start: 'top bottom',
    end: 'bottom top',
    onUpdate: (st) => {
      const v = st.getVelocity();
      if (Math.abs(v) < 20) return;
      sens = v > 0 ? 1 : -1;
      gsap.to(boucle, { timeScale: sens * Math.min(1 + Math.abs(v) / 250, 6), duration: 0.2, overwrite: true });
      gsap.to(boucle, { timeScale: sens, duration: 1.2, delay: 0.2, ease: EASE.entreeDouce });
    },
  });
}

/* Réalisations : l'image glisse dans son cadre (parallaxe douce) et se pose à sa taille. */
function realisationsParallaxe(): void {
  // Entrée 3D des cartes : elles basculent depuis le fond, comme des cartes posées sur une table
  tous('.client').forEach((carte, i) => {
    gsap.from(carte, {
      rotationX: 38,
      rotationY: i % 2 ? -14 : 14,
      z: -320,
      yPercent: 18,
      transformPerspective: 1100,
      transformOrigin: '50% 100%',
      opacity: 0,
      duration: 1.4,
      delay: (i % 3) * 0.12,
      ease: EASE.entree,
      scrollTrigger: { trigger: carte, start: 'top 92%', once: true },
    });
  });
  tous('.client__visuel').forEach((cadre) => {
    const img = cadre.querySelector('img');
    if (!img) return;
    gsap.fromTo(
      img,
      { scale: 1.22, yPercent: -6 },
      { scale: 1.04, yPercent: 6, ease: 'none', scrollTrigger: { trigger: cadre, start: 'top bottom', end: 'bottom top', scrub: 0.5 } },
    );
  });
}

/* Hexagones des services : légère inclinaison 3D qui suit la souris. */
function servicesRelief(): void {
  if (!pointeurFin()) return;
  tous('.service__hex').forEach((h) => {
    gsap.set(h, { transformPerspective: 700 });
    const rx = gsap.quickTo(h, 'rotationX', { duration: 0.5, ease: EASE.entreeDouce });
    const ry = gsap.quickTo(h, 'rotationY', { duration: 0.5, ease: EASE.entreeDouce });
    h.addEventListener('pointermove', (e) => {
      const r = h.getBoundingClientRect();
      ry(((e.clientX - r.left) / r.width - 0.5) * 16);
      rx(-((e.clientY - r.top) / r.height - 0.5) * 16);
    });
    h.addEventListener('pointerleave', () => {
      rx(0);
      ry(0);
    });
  });
}

/* Entrées 3D partout : questions, valeurs, étapes, contacts basculent depuis la profondeur. */
function entrees3d(): void {
  const groupes: [string, gsap.TweenVars][] = [
    ['.question', { rotationX: -75, transformOrigin: '50% 0%', z: -120 }],
    ['[data-valeur]', { rotationY: 80, transformOrigin: '0% 50%', z: -200 }],
    ['.etape', { rotationY: -90, transformOrigin: '50% 50%', z: -160 }],
    ['.contact-carte', { rotationX: 70, rotationZ: -6, transformOrigin: '50% 100%', z: -220 }],
    ['.faq__autre', { rotationX: 60, transformOrigin: '50% 100%', z: -150 }],
  ];
  groupes.forEach(([sel, depart]) => {
    tous(sel).forEach((el, i) => {
      gsap.from(el, {
        ...depart,
        transformPerspective: 900,
        opacity: 0,
        duration: 1.2,
        delay: (i % 4) * 0.1,
        ease: EASE.entree,
        scrollTrigger: { trigger: el, start: 'top 92%', once: true },
      });
    });
  });
  // Relief au doigt et à la souris sur les cartes de contact
  if (pointeurFin()) {
    tous('.contact-carte, .client__lien').forEach((c) => {
      gsap.set(c, { transformPerspective: 800 });
      const rx = gsap.quickTo(c, 'rotationX', { duration: 0.5, ease: EASE.entreeDouce });
      const ry = gsap.quickTo(c, 'rotationY', { duration: 0.5, ease: EASE.entreeDouce });
      c.addEventListener('pointermove', (e) => {
        const r = c.getBoundingClientRect();
        ry(((e.clientX - r.left) / r.width - 0.5) * 12);
        rx(-((e.clientY - r.top) / r.height - 0.5) * 12);
      });
      c.addEventListener('pointerleave', () => {
        rx(0);
        ry(0);
      });
    });
  }
}

function revelations(): void {
  // Blocs d'en-tête : montée + fondu des éléments (le titre a sa propre cascade)
  tous('[data-revele]').forEach((bloc) => {
    gsap.from(Array.from(bloc.children).filter((c) => !c.classList.contains('titre-2')), {
      y: 32,
      opacity: 0,
      duration: DUREE.moyenne,
      ease: EASE.entree,
      stagger: STAGGER.normal,
      scrollTrigger: { trigger: bloc, start: 'top 82%', once: true },
    });
  });
  // Masques géométriques en hexagone
  tous('[data-hex-revele]').forEach((el) => {
    gsap.fromTo(
      el,
      { clipPath: hex(0.08) },
      {
        clipPath: hex(1.6),
        duration: DUREE.longue,
        ease: EASE.transition,
        delay: Number(getComputedStyle(el).getPropertyValue('--i') || 0) * STAGGER.large,
        scrollTrigger: { trigger: el, start: 'top 85%', once: true },
        clearProps: 'clipPath',
      },
    );
  });
}

function constat(): void {
  const zone = document.querySelector('[data-recherche]');
  const saisie = zone?.querySelector<HTMLElement>('[data-saisie]');
  if (!zone || !saisie) return;
  const texte = saisie.dataset.texte ?? '';
  const etat = { n: 0 };
  saisie.textContent = '';
  const resultats = tous('[data-resultat]', zone);
  gsap.set(resultats, { y: 24, opacity: 0 });
  const tl = gsap.timeline({ scrollTrigger: { trigger: zone, start: 'top 75%', once: true } });
  tl.to(etat, {
    n: texte.length,
    duration: texte.length / 18,
    ease: 'none',
    onUpdate: () => {
      saisie.textContent = texte.slice(0, Math.round(etat.n));
    },
  }).to(resultats, { y: 0, opacity: 1, duration: DUREE.moyenne, ease: EASE.entree, stagger: STAGGER.large }, '+=0.15');
}

function services(): void {
  const cartes = tous('[data-service]');
  if (!cartes.length) return;
  const tl = gsap.timeline({
    scrollTrigger: { trigger: '[data-services]', start: 'top 78%', once: true },
  });
  cartes.forEach((c, i) => {
    const t = i * 0.1;
    // Chaque hexagone pivote en 3D et vient se poser face à nous
    tl.from(c, { rotationY: -110, rotationX: 18, z: -260, transformPerspective: 900, transformOrigin: '50% 50% -60px', opacity: 0, duration: 1.3, ease: EASE.entree }, t);
    tl.from(c.querySelector('.service__fond'), { scale: 0.4, opacity: 0, transformOrigin: '50% 50%', duration: 0.9, ease: EASE.entree }, t)
      .fromTo(c.querySelector('.service__contour'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1, ease: EASE.transition }, t + 0.1)
      .fromTo(tous('.service__icone *', c), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.8, ease: EASE.entreeDouce }, t + 0.35)
      .from(c.querySelector('.service__titre'), { y: 14, opacity: 0, duration: 0.6, ease: EASE.entreeDouce }, t + 0.45);
  });
}

function demo(): void {
  const section = document.querySelector<HTMLElement>('[data-demo]');
  if (!section) return;
  const q = <T extends Element = HTMLElement>(s: string) => section.querySelector<T>(s);
  const etapes = tous('[data-demo-etape]', section);
  const logo = q('[data-ecran="logo"]');
  const site = q('[data-ecran="site"]');
  const pubs = tous('[data-publication]', section);

  gsap.set(logo, { opacity: 1 });
  gsap.set(tous('.mf-cercle, .mf-feuille', section), { strokeDashoffset: 1 });
  gsap.set(q('[data-mf-nom]'), { opacity: 0, y: 12 });
  gsap.set(site, { opacity: 0, y: 24 });
  gsap.set(site ? Array.from(site.children) : [], { opacity: 0, y: 16 });
  gsap.set(pubs, { yPercent: 140, opacity: 0 });

  const allumer = (i: number) => etapes.forEach((e, k) => e.classList.toggle('est-actif', k === i));
  allumer(0);

  const tl = gsap.timeline({
    defaults: { ease: EASE.transition },
    scrollTrigger: {
      trigger: section,
      start: 'top top',
      end: () => `+=${window.innerHeight * 1.6}`,
      pin: q('[data-demo-epingle]'),
      scrub: 0.6,
      anticipatePin: 1,
      onUpdate: (st) => allumer(st.progress < 0.36 ? 0 : st.progress < 0.68 ? 1 : 2),
    },
  });
  tl.to('.mf-cercle', { strokeDashoffset: 0, duration: 1 })
    .to('.mf-feuille', { strokeDashoffset: 0, duration: 0.8 }, '-=0.3')
    .to(q('[data-mf-nom]'), { opacity: 1, y: 0, duration: 0.5 }, '-=0.2')
    .to(logo, { opacity: 0, scale: 0.85, duration: 0.5 }, '+=0.4')
    .to(site, { opacity: 1, y: 0, duration: 0.5 }, '<0.1')
    .to(site ? Array.from(site.children) : [], { opacity: 1, y: 0, duration: 0.6, stagger: 0.15 }, '<')
    .to(pubs, { yPercent: 0, opacity: 1, duration: 0.7, stagger: 0.3 }, '+=0.4')
    .to({}, { duration: 0.3 });
}

function methode(): void {
  const section = document.querySelector<HTMLElement>('[data-methode]');
  if (!section) return;
  const ligne = section.querySelector<HTMLElement>('[data-ligne]');
  const rail = section.querySelector<HTMLElement>('.etapes__rail');
  const etapes = tous('[data-etape]', section);
  const vertical = (): boolean => window.matchMedia('(max-width: 959px)').matches;

  // Mobile : le rail s'arrête au centre du dernier nœud
  const ajusterRail = (): void => {
    const der = etapes[etapes.length - 1];
    if (!rail || !der) return;
    rail.style.bottom = vertical() ? `${der.offsetHeight - 26}px` : '';
  };
  ajusterRail();
  window.addEventListener('resize', ajusterRail, { passive: true });

  const allumer = (p: number): void =>
    etapes.forEach((e, i) => e.classList.toggle('est-allumee', p >= i / (etapes.length - 1) - 0.001));

  const mm = gsap.matchMedia();
  mm.add({ v: '(max-width: 959px)', h: '(min-width: 960px)' }, (ctx) => {
    const axe = ctx.conditions?.['v'] ? 'scaleY' : 'scaleX';
    gsap.set(ligne, { [axe]: 0 });
    gsap.to(ligne, {
      [axe]: 1,
      ease: 'none',
      scrollTrigger: {
        trigger: section,
        start: 'top top',
        end: () => `+=${window.innerHeight * 1.2}`,
        pin: section.querySelector('[data-methode-epingle]'),
        scrub: 0.5,
        anticipatePin: 1,
        onUpdate: (st) => allumer(st.progress),
      },
    });
  });
  allumer(0);
}

function pourquoi(): void {
  const valeurs = tous('[data-valeur]');
  if (!valeurs.length) return;
  const tl = gsap.timeline({ scrollTrigger: { trigger: '[data-valeurs]', start: 'top 80%', once: true } });
  tl.fromTo(tous('.valeur__icone *'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.7, ease: EASE.entreeDouce, stagger: 0.04 }, 0.15);
}

function ctaFinal(): void {
  const cta = document.querySelector<HTMLElement>('[data-cta]');
  if (!cta) return;
  const tl = gsap.timeline({ scrollTrigger: { trigger: cta, start: 'top 70%', once: true } });
  tl.from(tous('.cta__noeuds circle', cta), { scale: 0, transformOrigin: '50% 50%', duration: 0.6, ease: EASE.entree, stagger: 0.05 })
    .fromTo(tous('.cta__liens path', cta), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.1, ease: EASE.transition }, 0.2)
    .from(tous('.cta__contenu > *', cta), { y: 28, opacity: 0, duration: DUREE.moyenne, ease: EASE.entree, stagger: STAGGER.normal }, 0.6);
}

function microInteractions(): void {
  if (!pointeurFin()) return;
  // Boutons magnétiques
  tous('[data-magnetique]').forEach((b) => {
    const x = gsap.quickTo(b, 'x', { duration: 0.4, ease: EASE.entreeDouce });
    const y = gsap.quickTo(b, 'y', { duration: 0.4, ease: EASE.entreeDouce });
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      x((e.clientX - r.left - r.width / 2) * 0.25);
      y((e.clientY - r.top - r.height / 2) * 0.35);
    });
    b.addEventListener('pointerleave', () => {
      x(0);
      y(0);
    });
  });
  // Curseur personnalisé discret
  const curseur = document.querySelector<HTMLElement>('[data-curseur]');
  if (!curseur) return;
  document.documentElement.classList.add('curseur-actif');
  const cx = gsap.quickTo(curseur, 'x', { duration: 0.35, ease: EASE.entreeDouce });
  const cy = gsap.quickTo(curseur, 'y', { duration: 0.35, ease: EASE.entreeDouce });
  window.addEventListener('pointermove', (e) => {
    cx(e.clientX);
    cy(e.clientY);
    curseur.classList.add('est-visible');
  }, { passive: true });
  document.addEventListener('pointerleave', () => curseur.classList.remove('est-visible'));
  document.addEventListener('pointerover', (e) => {
    const cible = (e.target as Element).closest('a, button, summary, input');
    curseur.classList.toggle('est-sur-lien', !!cible);
  });
}

export function initialiser(): void {
  scrollFluide();
  titresCascade();
  heroSortie();
  bandeau();
  revelations();
  realisationsParallaxe();
  servicesRelief();
  entrees3d();
  constat();
  services();
  demo();
  methode();
  pourquoi();
  ctaFinal();
  microInteractions();
  if (!estMobile()) ScrollTrigger.refresh();
}
