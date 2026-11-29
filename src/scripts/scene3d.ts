/**
 * Scène 3D de l'accueil (Three.js, chargée à la demande).
 * Des hexagones dorés en métal flottent en profondeur ; un grand anneau
 * hexagonal tourne derrière le logo. Au défilement, la caméra traverse le champ.
 * Le logo officiel n'est jamais redessiné : seules des formes hexagonales
 * abstraites (motif de la charte) sont en 3D.
 */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Fog,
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

const PETROLE = 0x075560;
const OR = 0xd9b24a;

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

export function demarrerScene3d(canvas: HTMLCanvasElement, hero: HTMLElement | null, logo: Element | null): void {
  const mobile = estMobile();
  const renderer = new WebGLRenderer({ canvas, antialias: !mobile, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new Scene();
  scene.fog = new Fog(new Color(PETROLE), 8, 40);
  // Éclairage léger (sans carte d'environnement, coûteuse sur mobile) : ciel chaud + soleil + contre-jour
  scene.add(new HemisphereLight(0xfff4d6, 0x04343c, 1.6));
  const soleil = new DirectionalLight(0xfff1cc, 3.2);
  soleil.position.set(6, 8, 10);
  scene.add(soleil);
  const contre = new DirectionalLight(0x9fe3e8, 1.4);
  contre.position.set(-8, -4, -6);
  scene.add(contre);

  const camera = new PerspectiveCamera(mobile ? 62 : 48, 1, 0.1, 80);
  camera.position.set(0, 0, 14);

  const or = new MeshStandardMaterial({ color: OR, metalness: 0.55, roughness: 0.3 });
  const orMat = new MeshStandardMaterial({ color: OR, metalness: 0.45, roughness: 0.45 });

  /* Le grand anneau hexagonal (cadre lumineux derrière le logo) */
  const anneau = new Mesh(
    new ExtrudeGeometry(formeHex(3.4, 3.0), { depth: 0.35, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 }),
    or,
  );
  anneau.geometry.center();
  scene.add(anneau);

  /* Le champ d'hexagones pleins (instanciés : un seul appel de dessin) */
  const N = mobile ? 42 : 70;
  const prisme = new ExtrudeGeometry(formeHex(0.5), { depth: 0.22, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1 });
  prisme.center();
  const champ = new InstancedMesh(prisme, orMat, N);
  scene.add(champ);
  const items = Array.from({ length: N }, () => ({
    p: new Vector3(MathUtils.randFloatSpread(mobile ? 13 : 26), MathUtils.randFloatSpread(mobile ? 22 : 15), MathUtils.randFloat(-34, 6)),
    zMax: 7,
    r: new Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
    v: new Vector3(MathUtils.randFloatSpread(0.6), MathUtils.randFloatSpread(0.6), MathUtils.randFloatSpread(0.3)),
    s: MathUtils.randFloat(mobile ? 0.6 : 0.45, mobile ? 1.5 : 1.25),
    flotte: Math.random() * Math.PI * 2,
  }));
  // Devant le texte : seulement sur les bords, jamais par-dessus les mots
  items.forEach((it) => {
    const bord = mobile ? 5.5 : 10;
    if (Math.abs(it.p.x) < bord) {
      it.zMax = mobile ? -12 : -8;
      if (it.p.z > it.zMax) it.p.z = MathUtils.randFloat(-30, it.zMax);
    }
  });

  /* Anneaux secondaires : ils traversent tout le site au fil du défilement, sur les côtés */
  const nbCotes = mobile ? 2 : 3;
  const cotes = Array.from({ length: nbCotes }, (_, i) => {
    const mesh = new Mesh(anneau.geometry, or);
    scene.add(mesh);
    return {
      mesh,
      x: (i % 2 ? 1 : -1) * (mobile ? 4.2 : 9.5),
      y: -9 - i * 9,
      z: MathUtils.randFloat(-6, -1),
      s: MathUtils.randFloat(mobile ? 0.28 : 0.32, mobile ? 0.4 : 0.5),
      vr: MathUtils.randFloat(0.4, 0.8) * (i % 2 ? -1 : 1),
    };
  });

  const m = new Matrix4();
  const q = new Quaternion();
  const o = new Object3D();
  const echelle = new Vector3();
  const CAM_Z = 14;

  /* Position de l'anneau principal : derrière le symbole du logo (accueil seulement) */
  const ancre = new Vector3();
  let echelleAnneau = 1;
  anneau.visible = !!hero;
  const placerAnneau = (): void => {
    if (!hero) return;
    const rl = logo?.getBoundingClientRect();
    if (!rl || !rl.width) {
      ancre.set(0, 1.5, 0);
      return;
    }
    const sy = window.scrollY;
    const nx = ((rl.left + rl.width / 2) / window.innerWidth) * 2 - 1;
    const ny = -(((rl.top + sy + rl.height * 0.25) / window.innerHeight) * 2 - 1);
    const v = new Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
    ancre.copy(camera.position).addScaledVector(v, -camera.position.z / v.z);
    const hauteurMonde = 2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * CAM_Z;
    echelleAnneau = Math.max(0.35, ((rl.height * 0.6) / window.innerHeight) * hauteurMonde / 6.8);
  };

  /* Demi-hauteur visible (en unités 3D) à une profondeur z */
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
  redimensionner();
  window.addEventListener('resize', redimensionner, { passive: true });
  [1200, 2800].forEach((d) => window.setTimeout(() => window.scrollY < 10 && placerAnneau(), d));

  /* Souris (ordinateur) ou inclinaison du téléphone : la caméra suit doucement */
  const cible = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    cible.x = (e.clientX / window.innerWidth) * 2 - 1;
    cible.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma == null || e.beta == null) return;
    cible.x = MathUtils.clamp(e.gamma / 30, -1, 1);
    cible.y = MathUtils.clamp((e.beta - 45) / 30, -1, 1);
  }, { passive: true });

  /* Le brouillard prend la couleur de la section affichée : les formes lointaines s'y fondent */
  const couleurFond = new Color(PETROLE);
  const lireFond = (): void => {
    let el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) as HTMLElement | null;
    while (el && el !== document.body) {
      const c = getComputedStyle(el).backgroundColor;
      if (c && c !== 'transparent' && !c.startsWith('rgba(0, 0, 0, 0)')) {
        couleurFond.setStyle(c);
        return;
      }
      el = el.parentElement;
    }
  };
  const brouillard = scene.fog as Fog;

  let t0 = performance.now();
  let temps = 0;
  let image = 0;
  let pPrec = 0;
  let scrollPrec = window.scrollY;
  const boucle = (now: number): void => {
    requestAnimationFrame(boucle);
    const dt = Math.min((now - t0) / 1000, 0.05);
    t0 = now;
    if (document.hidden) return;
    temps += dt;
    image++;
    const p = hero ? etat.progression : 1; // 0 → 1 pendant la traversée de l'accueil
    const dp = p - pPrec;
    pPrec = p;
    const sy = window.scrollY;
    const dy = sy - scrollPrec;
    scrollPrec = sy;
    if (image % 12 === 0) lireFond();
    brouillard.color.lerp(couleurFond, 0.08);

    // Caméra : suit le pointeur ou l'inclinaison
    camera.position.x += (cible.x * 1.4 - camera.position.x) * 0.04;
    camera.position.y += (-cible.y * 0.9 - camera.position.y) * 0.04;
    camera.lookAt(camera.position.x * 0.3, camera.position.y * 0.3, 0);

    // Anneau principal : tourne autour du logo, puis vient vers nous et on passe à travers
    if (hero) {
      const k = MathUtils.smoothstep(p, 0, 0.6);
      anneau.visible = p < 0.98;
      anneau.position.set(ancre.x * (1 - k), ancre.y * (1 - k), ancre.z + k * 15);
      anneau.rotation.y = temps * 0.9 * (1 - k);
      anneau.rotation.x = Math.sin(temps * 0.5) * 0.25 * (1 - k);
      anneau.rotation.z = temps * 0.05;
      anneau.scale.setScalar(echelleAnneau * (1 + k * 0.6));
    }

    // Anneaux des côtés : montent avec la page (parallaxe) et tournent selon la vitesse du défilement
    cotes.forEach((c) => {
      const h = demiHauteur(c.z);
      c.y += dy * ((2 * h) / window.innerHeight) * 0.75;
      if (c.y > h + 4) c.y -= 2 * h + 8 + nbCotes * 3;
      if (c.y < -h - 4 - nbCotes * 3) c.y += 2 * h + 8;
      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.rotation.set(Math.sin(temps * 0.4 + c.x) * 0.5, temps * c.vr + sy * 0.004, temps * 0.1);
      c.mesh.scale.setScalar(c.s);
      c.mesh.visible = p > 0.3 || c.y < 0;
    });

    items.forEach((it, i) => {
      it.r.addScaledVector(it.v, dt * (1 + Math.min(Math.abs(dy) * 0.08, 4)));
      // Avance vers nous (et plus vite pendant la traversée de l'accueil)
      it.p.z += dt * 1.2 + dp * 30;
      if (it.p.z > it.zMax) it.p.z -= it.zMax + 34;
      if (it.p.z < -34) it.p.z += it.zMax + 34;
      // Parallaxe : les formes proches bougent plus vite que les lointaines
      const h = demiHauteur(it.p.z);
      it.p.y += dy * ((2 * h) / window.innerHeight) * 0.55;
      if (it.p.y > h + 1.5) it.p.y -= 2 * h + 3;
      if (it.p.y < -h - 1.5) it.p.y += 2 * h + 3;
      o.position.set(it.p.x, it.p.y + Math.sin(temps * 0.6 + it.flotte) * 0.25, it.p.z);
      o.rotation.set(it.r.x, it.r.y, it.r.z);
      o.updateMatrix();
      o.matrix.decompose(o.position, q, echelle);
      m.compose(o.position, q, echelle.setScalar(it.s));
      champ.setMatrixAt(i, m);
    });
    champ.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
  };
  lireFond();
  brouillard.color.copy(couleurFond);
  requestAnimationFrame(boucle);
  canvas.classList.add('est-pret');
}
