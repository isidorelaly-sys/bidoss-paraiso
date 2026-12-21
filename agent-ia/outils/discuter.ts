/**
 * Discuter avec l'agent dans le terminal, sans WhatsApp ni Messenger,
 * pour tester ses réponses avant de le brancher.
 *
 *   ant auth login            (ou : export ANTHROPIC_API_KEY=...)
 *   npm run discuter
 *
 * Les outils ne font rien de réel ici : ils affichent ce qu'ils auraient enregistré.
 */
import Anthropic from '@anthropic-ai/sdk';
import { stdin, stdout } from 'node:process';
import readline from 'node:readline/promises';
import { adapterFormat, faireRepondre } from '../src/agent.ts';
import { construireConsignes } from '../src/consignes.ts';
import type { Canal, Tour } from '../src/types.ts';

const nomResponsable = process.env.NOM_RESPONSABLE || 'Isidore';
const modele = process.env.MODELE || 'claude-sonnet-5-6';
const effort = (process.env.EFFORT || 'low') as 'low' | 'medium' | 'high';
const canal: Canal = process.env.CANAL === 'messenger' ? 'messenger' : 'whatsapp';

const client = new Anthropic();
const consignes = construireConsignes(nomResponsable);
const tours: Tour[] = [];
let prospectLe: number | undefined;
let responsablePrevenuLe: number | undefined;

const rl = readline.createInterface({ input: stdin, output: stdout });
console.log(`Discussion avec l'agent (${canal}, ${modele}, effort ${effort}). Tapez « quitter » pour sortir.\n`);

while (true) {
  const texte = (await rl.question('Vous : ')).trim();
  if (!texte) continue;
  if (/^(quitter|exit|q)$/i.test(texte)) break;

  try {
    const r = await faireRepondre({
      appelClaude: (p) => client.beta.messages.create(p),
      consignes,
      modele,
      effort,
      nomResponsable,
      historique: tours,
      entree: { texte, medias: [] },
      contexte: {
        canal,
        nomProfil: 'Client test',
        maintenant: new Date(),
        ...(prospectLe ? { prospectLe } : {}),
        ...(responsablePrevenuLe ? { responsablePrevenuLe } : {}),
        premierMessage: tours.length === 0,
      },
      executerOutil: async (nom, donnees) => {
        console.log(`\n  [outil ${nom}] ${JSON.stringify(donnees)}`);
        if (nom === 'enregistrer_prospect') {
          prospectLe = Date.now();
          return `Prospect enregistré. ${nomResponsable} est prévenu et prépare le devis.`;
        }
        responsablePrevenuLe = Date.now();
        return `${nomResponsable} est prévenu.`;
      },
    });
    const reponse = r.refus ? '(le modèle a refusé de répondre)' : adapterFormat(r.reponse, canal);
    console.log(`\nAgent : ${reponse}\n`);
    tours.push({ role: 'client', texte, date: Date.now() }, { role: 'agent', texte: reponse, date: Date.now() });
  } catch (e) {
    console.error(`\nErreur : ${(e as Error).message}\n`);
  }
}
rl.close();
