/**
 * Scène 3D du site (Three.js, chargée à la demande), placée DERRIÈRE tout le contenu.
 * Les couleurs des sections sont peintes par la scène elle-même (zones découpées),
 * les sections deviennent transparentes : le texte reste toujours au premier plan.
 *
 * Principe : peu de pièces, bien placées. Un grand cadre hexagonal doré tourne
 * autour du symbole du logo (accueil) ; quelques cadres et hexagones pleins
 * glissent sur les bords pendant le défilement, à des vitesses différentes (profondeur).
 * Le logo officiel n'est jamais redessiné : seules des formes hexagonales de la charte.
 */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Path,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Shape,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { estMobile, scene3d as etat } from './motion';

const OR = new Color(0xe2bd57);

/* Hexagone (pointe en haut) de rayon r, éventuellement percé. */
const formeHex = (r: number, trou = 0): Shape => {
  const pts = (rr: number) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = Math.PI / 2 + (i * Math.PI) / 3;
      return [Math.cos(a) * rr, Math.sin(a) * rr] as const;
    });
  const s = new Shape();
  pts(r).forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  if (trou) {
    const p = new Path();
    pts(trou).reverse().forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    p.closePath();
    s.holes.push(p);
  }
  return s;
};

interface Zone { el: HTMLElement; couleur: Color; }

export function demarrerScene3d(canvas: HTMLCanvasElement, hero: HTMLElement | null, logo: Element | null): void {
  const mobile = estMobile();
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 1.5);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.autoClear = false;

  const scene = new Scene();
  scene.add(new HemisphereLight(0xfff6de, 0x0a3a40, 2.0));
  const soleil = new DirectionalLight(0xfff1cc, 3.0);
  soleil.position.set(5, 9, 10);
  scene.add(soleil);
  const contre = new DirectionalLight(0xbfeff2, 1.2);
  contre.position.set(-8, -4, -6);
  scene.add(contre);

  const CAM_Z = 14;
  const camera = new PerspectiveCamera(mobile ? 58 : 46, 1, 0.1, 80);
  camera.position.set(0, 0, CAM_Z);

  const matCadre = new MeshStandardMaterial({ color: OR, metalness: 0.6, roughness: 0.28, emissive: 0x2a1d00 });
  const geoCadre = new ExtrudeGeometry(formeHex(3.4, 3.02), { depth: 0.3, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 3, curveSegments: 1 });
  geoCadre.center();

  /* 1. Le grand cadre autour du symbole du logo (accueil seulement) */
  const anneau = new Mesh(geoCadre, matCadre);
  anneau.visible = !!hero;
  scene.add(anneau);

  /* 2. Cadres sur les côtés : peu nombreux, ils accompagnent la lecture */
  const nbCotes = mobile ? 2 : 4;
  const cotes = Array.from({ length: nbCotes }, (_, i) => {
    const mat = matCadre.clone();
    const mesh = new Mesh(geoCadre, mat);
    scene.add(mesh);
    return {
      mesh,
      mat,
      x: (i % 2 ? 1 : -1) * (mobile ? 3.6 : 9),
      y: -7 - i * (mobile ? 11 : 7),
      z: mobile ? -3 - i : -2 - (i % 2) * 3,
      s: mobile ? 0.3 : 0.34 + (i % 2) * 0.08,
      vr: (i % 2 ? -1 : 1) * 0.35,
    };
  });

  /* 3. Quelques hexagones pleins, sur les bords, à différentes profondeurs */
  const N = mobile ? 6 : 16;
  const geoPlein = new ExtrudeGeometry(formeHex(0.5), { depth: 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2, curveSegments: 1 });
  geoPlein.center();
  const matPlein = new MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.32, emissive: 0x1e1500 });
  const champ = new InstancedMesh(geoPlein, matPlein, N);
  scene.add(champ);
  const items = Array.from({ length: N }, (_, i) => {
    const cote = i % 2 ? 1 : -1;
    return {
      p: new Vector3(cote * MathUtils.randFloat(mobile ? 2.6 : 6, mobile ? 4.2 : 11), MathUtils.randFloatSpread(20), MathUtils.randFloat(mobile ? -10 : -14, mobile ? -2 : 2)),
      r: new Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      v: new Vector3(MathUtils.randFloatSpread(0.35), MathUtils.randFloatSpread(0.35), MathUtils.randFloatSpread(0.15)),
      s: MathUtils.randFloat(mobile ? 0.55 : 0.5, mobile ? 0.9 : 1.1),
      flotte: Math.random() * Math.PI * 2,
    };
  });

  const m = new Matrix4();
  const q = new Quaternion();
  const o = new Object3D();
  const echelle = new Vector3();
  const proj = new Vector3();
  const teinte = new Color();

  /* Les zones colorées du site (fonds des sections), peintes par la scène */
  const zones: Zone[] = Array.from(document.querySelectorAll<HTMLElement>('.fond-ivoire, .fond-nuit, .fond-petrole')).map((el) => ({
    el,
    couleur: new Color().setStyle(getComputedStyle(el).backgroundColor),
  }));
  const fondPage = new Color().setStyle(getComputedStyle(document.body).backgroundColor || '#F8F5EC');
  let rects: { haut: number; bas: number; gauche: number; droite: number; c: Color }[] = [];
  const couleurA = (yEcran: number): Color => {
    for (let i = rects.length - 1; i >= 0; i--) {
      const r = rects[i]!;
      if (yEcran >= r.haut && yEcran < r.bas) return r.c;
    }
    return fondPage;
  };

  /* Cadre principal : derrière le symbole du logo */
  const ancre = new Vector3();
  let echelleAnneau = 1;
  const placerAnneau = (): void => {
    if (!hero) return;
    const rl = logo?.getBoundingClientRect();
    if (!rl || !rl.width) return void ancre.set(0, 1.5, 0);
    const nx = ((rl.left + rl.width / 2) / window.innerWidth) * 2 - 1;
    const ny = -(((rl.top + window.scrollY + rl.height * 0.25) / window.innerHeight) * 2 - 1);
    const v = new Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
    ancre.copy(camera.position).addScaledVector(v, -camera.position.z / v.z);
    const hauteurMonde = 2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * CAM_Z;
    echelleAnneau = Math.max(0.3, (((rl.height * 0.62) / window.innerHeight) * hauteurMonde) / 6.8);
  };

  const demiHauteur = (z: number): number => Math.tan(MathUtils.degToRad(camera.fov / 2)) * (CAM_Z - z);

  const redimensionner = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    camera.position.set(0, 0, CAM_Z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    placerAnneau();
  };
  /* Les pièces restent sur les bords de l'écran, quelle que soit leur profondeur */
  const demiLargeur = (z: number): number => demiHauteur(z) * camera.aspect;
  const placerBords = (): void => {
    items.forEach((it, i) => {
      const cote = i % 2 ? 1 : -1;
      it.p.x = cote * demiLargeur(it.p.z) * MathUtils.randFloat(mobile ? 0.78 : 0.62, mobile ? 0.98 : 0.95);
    });
    cotes.forEach((c, i) => {
      c.x = (i % 2 ? 1 : -1) * demiLargeur(c.z) * (mobile ? 0.98 : 0.82);
    });
  };
  redimensionner();
  placerBords();
  window.addEventListener('resize', () => {
    redimensionner();
    placerBords();
  }, { passive: true });
  [1200, 2800].forEach((d) => window.setTimeout(() => window.scrollY < 10 && placerAnneau(), d));

  /* Souris (ordinateur) ou inclinaison du téléphone : la caméra suit doucement */
  const cible = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    cible.x = (e.clientX / window.innerWidth) * 2 - 1;
    cible.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma == null || e.beta == null) return;
    cible.x = MathUtils.clamp(e.gamma / 35, -1, 1);
    cible.y = MathUtils.clamp((e.beta - 45) / 35, -1, 1);
  }, { passive: true });

  /* Fondu d'une couleur vers le fond de sa zone selon la profondeur (remplace le brouillard) */
  const fondre = (cible3d: Color, pos: Vector3, base: Color): void => {
    proj.copy(pos).project(camera);
    const yEcran = (1 - (proj.y + 1) / 2) * window.innerHeight;
    const f = MathUtils.clamp((2 - pos.z) / 22, 0, 0.72);
    cible3d.copy(base).lerp(couleurA(yEcran), f);
  };

  let t0 = performance.now();
  let temps = 0;
  let scrollPrec = window.scrollY;
  let premier = true;
  const boucle = (now: number): void => {
    requestAnimationFrame(boucle);
    const dt = Math.min((now - t0) / 1000, 0.05);
    t0 = now;
    if (document.hidden) return;
    temps += dt;
    const p = hero ? etat.progression : 1;
    const sy = window.scrollY;
    const dy = sy - scrollPrec;
    scrollPrec = sy;

    // Zones visibles (fonds des sections)
    rects = [];
    zones.forEach((z) => {
      const r = z.el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight && r.width > 0) rects.push({ haut: r.top, bas: r.bottom, gauche: r.left, droite: r.right, c: z.couleur });
    });

    camera.position.x += (cible.x * 1.1 - camera.position.x) * 0.035;
    camera.position.y += (-cible.y * 0.7 - camera.position.y) * 0.035;
    camera.lookAt(camera.position.x * 0.3, camera.position.y * 0.3, 0);

    // Cadre principal : tourne lentement autour du symbole, puis vient vers nous et on passe à travers
    if (hero) {
      const k = MathUtils.smoothstep(p, 0, 0.6);
      anneau.visible = p < 0.98;
      anneau.position.set(ancre.x * (1 - k), ancre.y * (1 - k), ancre.z + k * 15);
      anneau.rotation.set(Math.sin(temps * 0.45) * 0.22 * (1 - k), temps * 0.6 * (1 - k), temps * 0.04);
      anneau.scale.setScalar(echelleAnneau * (1 + k * 0.6));
    }

    // Cadres des côtés : montent avec la page (parallaxe), tournent doucement
    cotes.forEach((c) => {
      const h = demiHauteur(c.z);
      c.y += dy * ((2 * h) / window.innerHeight) * 0.7;
      const boucleH = 2 * h + 10;
      if (c.y > h + 5) c.y -= boucleH;
      if (c.y < -h - 5) c.y += boucleH;
      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.rotation.set(Math.sin(temps * 0.3 + c.x) * 0.35, temps * c.vr + sy * 0.0025, 0.08 * Math.sin(temps * 0.2));
      c.mesh.scale.setScalar(c.s);
      c.mesh.visible = !hero || p > 0.35;
      fondre(c.mat.color, c.mesh.position, OR);
    });

    items.forEach((it, i) => {
      it.r.addScaledVector(it.v, dt * (1 + Math.min(Math.abs(dy) * 0.05, 3)));
      const h = demiHauteur(it.p.z);
      it.p.y += dy * ((2 * h) / window.innerHeight) * 0.5;
      if (it.p.y > h + 1.5) it.p.y -= 2 * h + 3;
      if (it.p.y < -h - 1.5) it.p.y += 2 * h + 3;
      o.position.set(it.p.x, it.p.y + Math.sin(temps * 0.5 + it.flotte) * 0.2, it.p.z);
      o.rotation.set(it.r.x, it.r.y, it.r.z);
      o.updateMatrix();
      o.matrix.decompose(o.position, q, echelle);
      m.compose(o.position, q, echelle.setScalar(it.s));
      champ.setMatrixAt(i, m);
      fondre(teinte, o.position, OR);
      champ.setColorAt(i, teinte);
    });
    champ.instanceMatrix.needsUpdate = true;
    if (champ.instanceColor) champ.instanceColor.needsUpdate = true;

    // Peindre les fonds des sections, puis la scène par-dessus
    const H = window.innerHeight;
    renderer.setScissorTest(false);
    renderer.setClearColor(fondPage, 1);
    renderer.clear();
    renderer.setScissorTest(true);
    rects.forEach((r) => {
      const haut = Math.max(0, r.haut);
      const bas = Math.min(H, r.bas);
      renderer.setScissor(r.gauche, H - bas, r.droite - r.gauche, bas - haut);
      renderer.setClearColor(r.c, 1);
      renderer.clear(true, false, false);
    });
    renderer.setScissorTest(false);
    renderer.clearDepth();
    renderer.render(scene, camera);

    if (premier) {
      premier = false;
      canvas.classList.add('est-pret');
      document.documentElement.classList.add('scene-3d');
    }
  };
  requestAnimationFrame(boucle);
}
