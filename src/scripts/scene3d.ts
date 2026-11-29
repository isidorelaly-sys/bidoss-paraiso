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

export function demarrerScene3d(canvas: HTMLCanvasElement, hero: HTMLElement, logo: Element | null): void {
  const mobile = estMobile();
  const renderer = new WebGLRenderer({ canvas, antialias: !mobile, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new Scene();
  scene.fog = new Fog(new Color(PETROLE), 10, 42);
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
      it.zMax = mobile ? -12 : -4;
      if (it.p.z > it.zMax) it.p.z = MathUtils.randFloat(-30, it.zMax);
    }
  });

  const m = new Matrix4();
  const q = new Quaternion();
  const o = new Object3D();
  const echelle = new Vector3();

  /* Position de l'anneau : derrière le logo, calculée depuis l'écran */
  const ancre = new Vector3();
  let echelleAnneau = 1;
  const placerAnneau = (): void => {
    const rc = hero.getBoundingClientRect();
    const rl = logo?.getBoundingClientRect();
    if (!rl || !rl.width) {
      ancre.set(0, 1.5, 0);
      return;
    }
    const nx = ((rl.left + rl.width / 2 - rc.left) / rc.width) * 2 - 1;
    const ny = -(((rl.top + rl.height * 0.25 - rc.top) / rc.height) * 2 - 1);
    const v = new Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
    const d = -camera.position.z / v.z;
    ancre.copy(camera.position).addScaledVector(v, d);
    const hauteurMonde = 2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    echelleAnneau = (Math.max(0.35, ((rl.height * 0.6) / rc.height) * hauteurMonde / 6.8));
    anneau.scale.setScalar(echelleAnneau);
  };

  const redimensionner = (): void => {
    const l = hero.clientWidth;
    const h = hero.clientHeight;
    renderer.setSize(l, h, false);
    camera.aspect = l / h;
    camera.updateProjectionMatrix();
    camera.position.set(0, 0, 14);
    camera.updateMatrixWorld();
    placerAnneau();
  };
  redimensionner();
  window.addEventListener('resize', redimensionner, { passive: true });
  // L'intro du logo bouge encore : on recale l'anneau une fois qu'elle est finie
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

  let visible = true;
  new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting)).observe(hero);
  document.addEventListener('visibilitychange', () => (visible = !document.hidden && visible));

  let t0 = performance.now();
  let temps = 0;
  const boucle = (now: number): void => {
    requestAnimationFrame(boucle);
    const dt = Math.min((now - t0) / 1000, 0.05);
    t0 = now;
    if (!visible || document.hidden) return;
    temps += dt;
    const p = etat.progression; // 0 → 1 pendant la traversée

    // Caméra : avance dans le champ + suit le pointeur
    camera.position.x += (cible.x * 1.4 - camera.position.x) * 0.04;
    camera.position.y += (-cible.y * 0.9 - camera.position.y) * 0.04;
    camera.position.z = 14 - p * 30;
    camera.lookAt(camera.position.x * 0.3, camera.position.y * 0.3, camera.position.z - 14);

    // Anneau : rotation lente, s'ouvre et accélère pendant la traversée
    // Pendant la traversée, l'anneau vient se placer face à la caméra : on passe à travers
    const k = MathUtils.smoothstep(p, 0, 0.45);
    anneau.position.set(ancre.x * (1 - k), ancre.y * (1 - k), ancre.z - k * 2);
    anneau.rotation.y = temps * 0.9 * (1 - k);
    anneau.rotation.x = Math.sin(temps * 0.5) * 0.25 * (1 - k);
    anneau.scale.setScalar(echelleAnneau * (1 + k * 1.6));
    anneau.rotation.z = temps * 0.05;

    items.forEach((it, i) => {
      it.r.addScaledVector(it.v, dt);
      // Le champ coule doucement vers nous : on sent la profondeur en continu
      it.p.z += dt * 1.6;
      if (it.p.z > it.zMax) it.p.z = -34;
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
  requestAnimationFrame(boucle);
  canvas.classList.add('est-pret');
}
