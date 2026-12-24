/**
 * Tout le JavaScript de la page (aucune bibliothèque).
 * 1. l'essai : nom + activité + offres cochées → enseigne, aperçus et message WhatsApp ;
 * 2. la barre WhatsApp du mobile ; 3. le menu ; 4. le curseur avant/après ; 5. les vidéos.
 * Rien n'est enregistré ni envoyé : les choix restent dans la page.
 */
import { ajusterLettres, animerEnseigne } from './enseigne';

interface Metier { id: string; libelle: string; fond: string; bouton: string; rubriques: string[]; publication: string }
interface Donnees {
  metiers: Metier[];
  message: { salut: string; entreprise: string; demande: string; defaut: string };
  enseigne: { nom: string; metier: string };
}

const un = <T extends Element = HTMLElement>(s: string): T | null => document.querySelector<T>(s);
const tous = <T extends Element = HTMLElement>(s: string): T[] => Array.from(document.querySelectorAll<T>(s));
const ecrire = (s: string, texte: string): void => tous(s).forEach((e) => { e.textContent = texte; });

/* ---------- 1. L'essai ---------- */
const donnees = JSON.parse(un('#donnees')?.textContent ?? '{}') as Donnees;
const racineEnseigne = un('[data-enseigne]');
const mouvement = racineEnseigne ? animerEnseigne(racineEnseigne) : { pousser: () => undefined };
const champ = un<HTMLInputElement>('[data-champ-nom]');
const jetons = tous<HTMLInputElement>('input[name="metier"]');
const cases = tous<HTMLInputElement>('[data-offre]');
const liensWa = tous<HTMLAnchorElement>('[data-wa]');
const texteBarre = un('[data-barre-texte]');

const nomSaisi = (): string => (champ?.value ?? '').replace(/\s+/g, ' ').trim();
const metierChoisi = (): Metier | undefined =>
  donnees.metiers.find((m) => m.id === jetons.find((j) => j.checked)?.value);

const majMessage = (): void => {
  const m = donnees.message;
  const nom = nomSaisi();
  const metier = metierChoisi();
  const activite = metier && metier.id !== 'autre' ? metier.libelle.toLowerCase() : '';
  const choix = cases.filter((c) => c.checked).map((c) => c.value);
  const phrases: string[] = [m.salut];
  if (nom) phrases.push(`${m.entreprise} ${nom}${activite ? ` (${activite})` : ''}.`);
  else if (activite) phrases.push(`Mon activité : ${activite}.`);
  phrases.push(choix.length ? `${m.demande} ${choix.join(', ')}.` : m.defaut);
  const texte = phrases.join(' ').replace(/\u00a0/g, ' ');
  ecrire('[data-message]', texte);
  liensWa.forEach((a) => { a.href = `${a.href.split('?')[0]}?text=${encodeURIComponent(texte)}`; });
  if (texteBarre) {
    texteBarre.textContent = choix.length ? `${texteBarre.dataset.choix} (${choix.length})` : (texteBarre.dataset.defaut ?? '');
  }
};

const majNom = (): void => {
  const nom = nomSaisi() || donnees.enseigne.nom;
  ecrire('[data-nom]', nom);
  ecrire('[data-initiale]', Array.from(nom)[0] ?? '');
  if (racineEnseigne) ajusterLettres(racineEnseigne);
  majMessage();
};

const majMetier = (): void => {
  const m = metierChoisi();
  if (!m) return;
  ecrire('[data-metier]', m.id === 'autre' ? donnees.enseigne.metier : m.libelle);
  ecrire('[data-m-bouton]', m.bouton);
  ecrire('[data-m-publication]', m.publication);
  tous('[data-m-rubriques] li').forEach((li, i) => { li.textContent = m.rubriques[i] ?? ''; });
  un('[data-vues]')?.setAttribute('data-fond', m.fond);
  if (racineEnseigne) ajusterLettres(racineEnseigne);
  majMessage();
};

champ?.addEventListener('input', () => {
  majNom();
  mouvement.pousser((Math.random() - 0.5) * 12, 9);
});
jetons.forEach((j) => j.addEventListener('change', () => {
  majMetier();
  mouvement.pousser(16, 12);
}));
cases.forEach((c) => c.addEventListener('change', majMessage));
un('[data-essai]')?.addEventListener('submit', (e) => {
  e.preventDefault();
  champ?.blur();
});

// Le navigateur a pu garder une saisie (retour arrière) : on repart de l'état des champs
if (nomSaisi()) majNom();
else if (racineEnseigne) ajusterLettres(racineEnseigne);
majMetier();
majMessage();
void document.fonts?.ready.then(() => racineEnseigne && ajusterLettres(racineEnseigne));
let largeur = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === largeur) return;
  largeur = window.innerWidth;
  if (racineEnseigne) ajusterLettres(racineEnseigne);
}, { passive: true });

/* ---------- 2. Barre WhatsApp : une fois l'accueil dépassé, et jusqu'au dernier écran ----------
   Jamais avant : sur un petit téléphone, elle recouvrirait le champ de saisie. */
const barre = un('[data-barre]');
const actionsHero = un('[data-actions-hero]');
const fin = un('#contact');
if (barre && actionsHero && fin) {
  let heroPasse = false;
  let finVisible = false;
  const maj = (): void => { barre.classList.toggle('est-visible', heroPasse && !finVisible); };
  // Zone étendue vers le bas : « visible » veut dire « pas encore dépassé », même après un saut par le menu
  new IntersectionObserver(([e]) => { heroPasse = !e?.isIntersecting; maj(); }, { rootMargin: '0px 0px 1000000px 0px' }).observe(actionsHero);
  new IntersectionObserver(([e]) => { finVisible = !!e?.isIntersecting; maj(); }).observe(fin);
}

/* ---------- 3. Menu mobile : se ferme après un choix, un appui à côté ou Échap ---------- */
const menu = un<HTMLDetailsElement>('[data-menu]');
if (menu) {
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => { menu.open = false; }));
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target as Node)) menu.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') menu.open = false;
  });
}

/* ---------- 4. Avant / après : curseur natif (souris, tactile, clavier) ---------- */
tous('[data-comparateur]').forEach((c) => {
  const curseur = c.querySelector<HTMLInputElement>('[data-comparateur-curseur]');
  if (!curseur) return;
  const maj = (): void => {
    c.style.setProperty('--position', `${curseur.value}%`);
    curseur.setAttribute('aria-valuetext', `${curseur.value} % de l'ancien logo visible`);
  };
  curseur.addEventListener('input', maj);
  maj();
});

/* ---------- 5. Vidéos des réalisations : lecteur plein écran au clic ---------- */
const lecteur = un<HTMLDialogElement>('[data-lecteur]');
const lecteurVideo = lecteur?.querySelector<HTMLVideoElement>('[data-lecteur-video]');
if (lecteur && lecteurVideo && typeof lecteur.showModal === 'function') {
  tous<HTMLAnchorElement>('[data-video]').forEach((lien) => {
    lien.addEventListener('click', (e) => {
      e.preventDefault();
      lecteurVideo.src = lien.getAttribute('href') ?? '';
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
