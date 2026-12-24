// Fabrique public/og-image.png (aperçu WhatsApp et Facebook, 1200 × 630) à partir de l'accueil.
// Usage : npm run preview, puis node outils/og-image.mjs [url]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const url = process.argv[2] ?? 'http://localhost:4321/';
const nav = await chromium.launch();
const page = await nav.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
await page.goto(url, { waitUntil: 'networkidle' });
await page.addStyleTag({ content: `
  :root { --entete: 92px !important }
  .entete__nav, .entete__wa, .essai, .hero__prix { display: none !important }
  .entete__logo svg { width: 212px !important }
  .hero__grille { min-height: 538px !important; padding-bottom: 0 !important }
  .hero__sous-titre { margin: 0 !important }
  .hero__suite { padding-top: 1.25rem !important }
  .hero__titre { font-size: 64px !important }
  .hero__actions { margin-top: 2.5rem !important }
  .enseigne { padding-bottom: 8.5rem !important; --h1: 250px !important; --h2: 72px !important }
  .panneau--nom .lettres { font-size: 92px !important }
` });
await page.waitForTimeout(400);
await page.screenshot({ path: 'public/og-image.png' });
await nav.close();
