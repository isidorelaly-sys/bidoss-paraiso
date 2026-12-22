# Agent IA WhatsApp + Messenger — BIDOSS PARAISO

Un assistant qui répond aux clients jour et nuit sur **WhatsApp** (01 54 88 88 81) et sur la
**page Facebook** (Messenger), au nom de BIDOSS PARAISO. Il présente les services, recueille
la demande, enregistre le prospect et prévient Isidore sur son WhatsApp personnel.

## Ce que fait l'agent

- Répond en français simple et chaleureux (ou dans la langue du client), en messages courts.
- Connaît les services, la méthode, la FAQ et les réalisations : il les lit dans
  `src/content/textes.ts` du site. **Modifier le site met l'agent à jour** au prochain déploiement.
- **Ne donne jamais de prix ni de délai.** Il explique que le devis est gratuit.
- Pose une question à la fois pour connaître le nom, l'entreprise, l'activité, la ville et les besoins.
  Il enregistre ensuite la **fiche prospect** et vous envoie une **alerte WhatsApp**.
- Vous prévient quand un humain doit reprendre la main : demande de prix, rendez-vous,
  réclamation, projet en cours, question sans réponse.
- Attend 2,5 secondes pour **regrouper les messages envoyés d'affilée** et répondre une seule fois.
- **Regarde les images** (par exemple le logo actuel du client) et lit les PDF.
- **Transcrit les messages vocaux** avec Whisper (Workers AI de Cloudflare).
- **Continue de répondre si le crédit Claude est épuisé**, avec un modèle gratuit de Cloudflare
  (voir l'étape 6).
- **Se met en pause** pour un client dès que vous lui répondez vous-même.
- Dit honnêtement qu'il est un assistant virtuel si on le lui demande.

## Parcours retenu : budget 0 F

| Choix | Pourquoi |
|---|---|
| Le 01 54 88 88 81 passe **entièrement sur l'API WhatsApp** (option B, voir [plus bas](#le-numéro-est-déjà-actif-sur-whatsapp)) | La coexistence avec l'application WhatsApp Business passe par un partenaire payant |
| **Aucun modèle d'alerte** (l'étape 10 est sautée) | Meta facture chaque modèle envoyé |
| Plan **gratuit** de Cloudflare | Il suffit pour démarrer |
| Votre **WhatsApp personnel** (un autre numéro) reçoit les alertes et envoie les commandes | Le numéro de l'agence n'est plus dans une application |

Deux habitudes rendent ce parcours fiable :

1. **Écrivez au numéro de l'agence au moins une fois par jour** depuis votre WhatsApp personnel,
   par exemple `#prospects`. Sans modèle, WhatsApp ne laisse passer les alertes que dans les
   24 h qui suivent votre dernier message.
2. Si une alerte est bloquée, l'agent la **garde** (jusqu'à 50) et vous la livre **dès votre
   message suivant**, sous le titre « Alertes reçues pendant votre absence ». La page
   `/prospects` reste aussi consultable à tout moment.

Un seul poste ne peut pas être gratuit : **l'API Claude**, payée à l'usage (voir [Coûts](#coûts-estimation)).
Elle est indépendante de votre abonnement claude.ai. Si son crédit est épuisé, un modèle gratuit
de Cloudflare répond en attendant (voir l'étape 6).
Le modèle réglé, **Sonnet 5.6**, coûte environ 5 à 15 $ pour 1 000 réponses ; Haiku 5.5 descend
sous 1 $.

## Comment ça marche

```
Client (WhatsApp / Messenger)
        │
        ▼
Meta ──► Worker Cloudflare  /webhook   (vérifie la signature de Meta)
            │
            ▼
   « Boîte » du client (Durable Object)   historique, ordre des messages, pause
            │  2,5 s après le dernier message
            ▼
   Claude (API Anthropic) ──► outils : enregistrer_prospect, prevenir_responsable
            │                                   │
            ▼                                   ▼
   Réponse au client                    Alerte sur votre WhatsApp + fichier des prospects
```

## Votre boîte de réception (/boite)

Le 01 54 88 88 81 n'est plus dans l'application WhatsApp Business : pour lire les
conversations et répondre vous-même, ouvrez sur votre téléphone ou votre PC
**https://bidoss-agent-ia.bidoss-paraiso.workers.dev/boite**.

- Le mot de passe est le secret `ADMIN_TOKEN` du Worker (tableau de bord Cloudflare,
  Variables et secrets). Le navigateur s'en souvient 30 jours ; « Quitter » le déconnecte.
- La liste montre chaque conversation, la plus récente en haut. Ouvrez-en une pour voir
  tout l'historique : le client, l'agent et vos propres messages.
- **Envoyer** : le client reçoit votre message depuis le numéro de l'agence, et l'agent
  se met en pause pour lui (comme `#dire`).
- **Prendre la main / Rendre la main à l'agent** : comme `#pause` et `#reprendre`.
- Limite de WhatsApp : vous ne pouvez répondre librement que dans les 24 h qui suivent
  le dernier message du client. Après, le champ de réponse est grisé.
- Texte seulement pour l'instant (pas de photos ni d'appels).
- Une conversation apparaît dans la liste dès son prochain message (celles d'avant la
  mise en service de la boîte n'y figurent qu'après un nouvel échange).
- Après 5 mots de passe faux, la connexion est bloquée 15 minutes pour cet appareil.
- Le bouton **Prospects** ouvre la liste des prospects (et son export pour Excel).

## Prospection (onglet de la boîte)

L'onglet **Prospection** rassemble des entreprises **sans site web** à contacter, et les contacts
à relancer. L'agent n'envoie **rien** tout seul depuis le numéro de l'agence : le bouton **Écrire**
ouvre votre WhatsApp personnel avec un message déjà rédigé, que vous relisez et envoyez.

Sources :

| Source | Coût | Comment |
|---|---|---|
| **Carte** (OpenStreetMap) | 0 F | Bouton « Chercher de nouvelles cibles », et chaque lundi à 7 h |
| **Google** (Google Maps, API Places) | 0 F dans la limite gratuite | Seulement si le secret `GOOGLE_PLACES_KEY` est réglé ; l'agent s'arrête à 800 requêtes par mois (limite gratuite : 1 000) |
| **Partagé** | 0 F | Dans Google Maps sur le téléphone : Partager un lieu → BIDOSS Boîte (application installée) |
| **Ajouté** | 0 F | « + Ajouter » : une entreprise, ou une liste collée « Nom ; téléphone ; quartier » |
| **Relance** | 0 F | Les personnes qui ont écrit au 54 et se sont tues depuis 3 à 45 jours |

Une même entreprise trouvée par deux sources n'apparaît qu'une fois (même téléphone).

**Activer Google Maps** (facultatif) : sur console.cloud.google.com, créez un projet, activez
« Places API (New) », créez une clé d'API limitée à cette API, et ajoutez une carte bancaire (Google
l'exige même dans la limite gratuite). Pour plus de sûreté, fixez un quota quotidien dans la console.
Puis ajoutez la clé dans Cloudflare : Secret `GOOGLE_PLACES_KEY`.

## Vos commandes WhatsApp

Depuis **votre WhatsApp personnel** (le numéro mis dans `ALERTE_WHATSAPP`), écrivez au numéro
de l'agence :

| Commande | Effet |
|---|---|
| `#aide` | Liste des commandes |
| `#dire 22901XXXXXXXX Bonjour, ici Isidore…` | Écrit au client avec le numéro de l'agence. L'agent se met en pause pour ce client et vous transfère ses réponses. |
| `#pause 22901XXXXXXXX` | L'agent ne répond plus à ce client. Ses messages vous sont transférés. |
| `#reprendre 22901XXXXXXXX` | L'agent répond de nouveau à ce client. |
| `#prospects` (ou `#prospects 10`) | Les derniers prospects |
| `#secours Bonjour, c'est combien un logo ?` | Montre ce que répondrait le secours gratuit. Rien n'est envoyé au client. |

Chaque message que vous envoyez ainsi rouvre pour 24 h la fenêtre des alertes, et vous livre
celles qui ont été bloquées entre-temps.

Pour un client Messenger, la référence ressemble à `m:1234567890`. Elle figure dans l'alerte.
Quand vous répondez depuis la boîte de réception de la page Facebook, l'agent le voit et
se met en pause tout seul (12 h par défaut).

**Liste des prospects** : `https://<votre-worker>.workers.dev/boite/prospects` (même mot de passe que la boîte de réception).
Le bouton « Télécharger pour Excel » donne un fichier CSV.

## Mise en ligne, étape par étape

Ce qu'il faut avant de commencer : le compte Cloudflare du site, un compte
[Meta Business](https://business.facebook.com), une clé API Claude et Node.js 22.

### 1. Installer

```bash
cd agent-ia
npm install
npm test          # 31 tests, tout doit être « ok »
```

### 2. Tester l'agent dans le terminal (facultatif, conseillé)

```bash
ant auth login    # ou : export ANTHROPIC_API_KEY=sk-ant-...
npm run discuter
```

Discutez comme un client pour vérifier le ton et les réponses. Si Claude Code vous signale que
sa propre connexion (`/login`) expire, refaites `/login` avant de continuer.

### 3. Créer l'application Meta

1. [developers.facebook.com](https://developers.facebook.com) → **Créer une app** → type
   **Entreprise**, rattachée au portefeuille Business de BIDOSS PARAISO.
2. Ajoutez les produits **WhatsApp** et **Messenger**.
3. **Paramètres > Général** : notez l'**ID de l'app** (`META_APP_ID`) et la
   **clé secrète** (`META_APP_SECRET`).

### 4. WhatsApp

1. **WhatsApp > Configuration de l'API** : ajoutez le numéro **+229 01 54 88 88 81**.
   Ce numéro est déjà actif dans WhatsApp Business : suivez d'abord l'**option B** de
   [« Le numéro est déjà actif sur WhatsApp »](#le-numéro-est-déjà-actif-sur-whatsapp) plus bas
   (sauvegarde, puis suppression du compte dans l'application).
2. Notez l'**ID du numéro de téléphone** : c'est `WHATSAPP_PHONE_NUMBER_ID` (étape 7).
3. Créez un **jeton permanent** : Paramètres Business → **Utilisateurs système** → ajoutez-en un
   (rôle administrateur) → assignez-lui l'app et le compte WhatsApp → **Générer un jeton**
   (expiration : jamais) avec les autorisations `whatsapp_business_messaging` et
   `whatsapp_business_management` → c'est `WHATSAPP_TOKEN`.
4. **Paiement Meta** : les réponses envoyées dans les 24 h qui suivent le message d'un client
   sont gratuites, et l'agent n'envoie rien d'autre sans modèle d'alerte. Si Meta réclame un
   moyen de paiement pour finaliser le compte, l'enregistrer ne coûte rien tant qu'aucun
   **modèle** n'est envoyé.

### 5. Messenger

1. **Messenger > Paramètres de l'API** : connectez la page **BIDOSS PARAISO** et générez un
   **jeton de page** (de préférence avec l'utilisateur système, pour qu'il n'expire pas) →
   `MESSENGER_PAGE_TOKEN`.
2. Pour répondre au public, Meta exige l'**accès avancé** à l'autorisation `pages_messaging`
   (examen de l'app, après vérification de l'entreprise). En attendant, l'agent ne répond
   qu'aux administrateurs et testeurs de l'app, ce qui suffit pour les essais.

### 6. Clé Claude

[platform.claude.com](https://platform.claude.com) → **API keys** → créez une clé →
`ANTHROPIC_API_KEY`. Ajoutez un petit crédit : c'est la seule dépense obligatoire. Pour la
réduire encore, mettez `MODELE = "claude-haiku-5-5"` dans `wrangler.toml` (voir [Coûts](#coûts-estimation)).

**Abonnement claude.ai et API sont deux choses séparées.** L'agent n'utilise pas votre compte
claude.ai (gratuit, Pro ou Max) : il fonctionne avec la clé API et le crédit de
platform.claude.com, facturés à part. Si votre abonnement claude.ai expire, l'agent continue
normalement. En revanche, l'API n'a pas de formule gratuite, Sonnet compris.

**Quand le crédit API est épuisé**, le **secours gratuit** prend le relais : un modèle ouvert de
Cloudflare Workers AI (`MODELE_SECOURS`, Mistral Small 3.1 par défaut) répond à la place de
Claude, dans la limite du quota gratuit quotidien de Workers AI. Il répond plus simplement, sans
images ni PDF, et n'enregistre pas les prospects. Ses réponses passent par un filtre : si elles
contiennent un montant ou un délai, le client reçoit à la place « Merci pour votre message. Je le
transmets à Isidore, qui vous répond ici dès que possible ». Même chose quand le quota gratuit
est atteint. Pour chaque client, vous recevez l'alerte « crédit de l'API Claude épuisé » avec son
message et la réponse envoyée. Rechargez le crédit sur platform.claude.com, rubrique Billing :
Claude reprend la main dès le message suivant.

Pour voir ce que répondrait le secours, envoyez depuis votre WhatsApp personnel
`#secours Bonjour, je veux un logo pour ma boutique. C'est combien ?`. Le client ne reçoit rien.

### 7. Déployer sur Cloudflare

Le Worker se déploie avec `npx wrangler login` puis `npm run deploy`. Claude Code peut aussi le
déployer pour vous dans une session de ce dépôt, avec un jeton API Cloudflare créé avec le modèle
« Edit Cloudflare Workers ». L'adresse du Worker ressemble à
`https://bidoss-agent-ia.<sous-domaine>.workers.dev`.

Ensuite, saisissez vos valeurs dans le tableau de bord Cloudflare, sans terminal :
**Workers & Pages** → **bidoss-agent-ia** → **Settings** → **Variables and Secrets** → **Add**.

| Nom | Type | Valeur |
|---|---|---|
| `ANTHROPIC_API_KEY` | Secret | Clé de l'étape 6 |
| `META_APP_SECRET` | Secret | Clé secrète de l'app (étape 3) |
| `META_VERIFY_TOKEN` | Secret | Une longue phrase de votre choix ; elle resservira à l'étape 8 |
| `WHATSAPP_TOKEN` | Secret | Jeton permanent (étape 4) |
| `MESSENGER_PAGE_TOKEN` | Secret | Jeton de la page (étape 5) |
| `ADMIN_TOKEN` | Secret | Mot de passe de la boîte de réception `/boite` (et des prospects) |
| `WHATSAPP_PHONE_NUMBER_ID` | Text | ID du numéro (étape 4) |
| `META_APP_ID` | Text | ID de l'app (étape 3) |
| `ALERTE_WHATSAPP` | Text | Votre WhatsApp personnel, au format `229XXXXXXXXXX` |

Enregistrez : le Worker redémarre avec ces valeurs. Grâce à `keep_vars = true` dans
`wrangler.toml`, les déploiements suivants les gardent. Ne les écrivez pas dans `wrangler.toml` :
ce dépôt est public.

Avec un terminal, les secrets peuvent aussi se mettre avec `npx wrangler secret put NOM`.

### 8. Brancher les webhooks Meta

- **WhatsApp > Configuration > Webhook** : URL `https://…workers.dev/webhook`, jeton de
  vérification = `META_VERIFY_TOKEN` → **Vérifier et enregistrer**. Abonnez-vous au champ
  **messages** (et **smb_message_echoes** en coexistence).
- **Messenger > Paramètres > Webhooks** : même URL, même jeton. Abonnez la page aux champs
  **messages**, **messaging_postbacks** et **message_echoes**.

### 9. Essayer

Écrivez au numéro de l'agence depuis un autre téléphone. Puis, depuis votre WhatsApp personnel,
envoyez `#aide` : cela ouvre aussi la fenêtre de 24 h pour recevoir les alertes en texte libre.

### 10. Modèle d'alerte (facultatif, payant)

**Avec un budget de 0 F, sautez cette étape** : les alertes bloquées vous attendent et arrivent
dès votre prochain message à l'agence (voir [Parcours retenu](#parcours-retenu--budget-0-f)).

Le modèle sert à recevoir les alertes même sans avoir écrit depuis 24 h, mais Meta facture chaque
envoi. Si vous le voulez plus tard : **WhatsApp Manager > Modèles > Créer** : catégorie **Utilité**, nom
`alerte_agent`, langue **Français**, corps « Alerte de l'agent IA : {{1}} ». Une fois le modèle
approuvé, mettez `ALERTE_MODELE = "alerte_agent"` dans `wrangler.toml`, puis `npm run deploy`.

## Le numéro est déjà actif sur WhatsApp

Le 01 54 88 88 81 fonctionne aujourd'hui dans une application WhatsApp sur un téléphone. Avec une
app Meta à vous (le parcours de ce guide), Meta **n'accepte pas** un numéro encore installé dans
une application : son parcours « Ajouter un numéro » ne permet pas la coexistence. Trois options :

| | Option A : coexistence via un partenaire | **Option B : tout passer sur l'API (retenue)** | Option C : un autre numéro pour l'agent |
|---|---|---|---|
| Le 01 54 88 88 81 sur votre téléphone | Reste dans WhatsApp Business | Disparaît du téléphone | Reste sur le téléphone, sans agent |
| Qui répond aux clients | L'agent, et vous depuis le téléphone quand vous voulez | L'agent ; vous via les alertes et `#dire` | L'agent sur le nouveau numéro ; vous sur l'ancien |
| Pause automatique quand vous répondez | Oui | Oui (avec `#dire`) | Sans objet |
| Code de l'agent | À adapter selon le partenaire | Prêt tel quel | Prêt tel quel |
| Coût en plus | Abonnement du partenaire | Aucun | Une deuxième ligne ; affiches et site à mettre à jour |

**Option A : coexistence.** Elle passe par l'inscription intégrée (« Embedded Signup ») d'un
partenaire officiel de Meta (Solution Partner ou Tech Provider) qui propose la coexistence.
Conditions connues :
- le numéro doit être dans **WhatsApp Business** (pas WhatsApp classique), version 2.24.17 ou plus
  récente ; ne le désinscrivez pas de l'application avant l'inscription ;
- vous confirmez la connexion depuis l'application, et vos discussions récentes peuvent être
  synchronisées ;
- les messages envoyés depuis l'application restent gratuits ; le débit est plafonné à 20 messages par seconde ;
- selon certains partenaires, il faut ouvrir l'application au moins tous les 13 jours ;
- la disponibilité pour le Bénin est à vérifier auprès du partenaire choisi.

Si le compte WhatsApp créé reste dans votre portefeuille Business et que votre app peut s'y abonner
avec un jeton d'utilisateur système, le code fonctionne sans changement. Si le partenaire impose sa
propre API, il faudra adapter `src/meta.ts` (adresse et en-tête d'authentification). Pensez à abonner
le champ **smb_message_echoes** : c'est lui qui met l'agent en pause quand vous répondez depuis le
téléphone. Désactivez aussi le **message d'accueil** et le **message d'absence** de WhatsApp
Business : sinon le client reçoit deux réponses et l'agent se met en pause tout seul. Au premier
essai, vérifiez que l'agent répond encore après sa première réponse.

**Option B : tout passer sur l'API (option retenue, budget 0 F).**

Ce que vous perdez pour ce numéro : l'application WhatsApp Business sur le téléphone, les
anciennes discussions dans l'application, les statuts, le catalogue, les étiquettes, les réponses
rapides et le message d'absence. L'agent remplace ces deux derniers.

1. **Avant tout, gardez une trace des discussions** : sauvegarde (Paramètres > Discussions >
   Sauvegarde) et, pour les clients importants, « Exporter la discussion ». Notez aussi les
   contacts des clients en cours.
2. Vérifiez que votre **WhatsApp personnel** est sur un **autre numéro**. C'est lui qui recevra
   les alertes et enverra les commandes (`ALERTE_WHATSAPP`).
3. Dans WhatsApp Business : **Paramètres > Compte > Supprimer mon compte**. Attendez quelques
   minutes, puis ajoutez le numéro à l'étape 4 (code reçu par SMS ou appel).
4. Ensuite, vous suivez les clients depuis votre WhatsApp personnel : alertes, messages transférés
   pendant une pause, et réponses avec `#dire`.

Ce choix est **réversible** : en retirant plus tard le numéro du compte WhatsApp de l'API, vous
pourrez le réinstaller dans l'application, ou passer à la coexistence (option A) si le budget le
permet.

**Option C : un autre numéro.** Prenez une nouvelle ligne pour l'agent et gardez le 01 54 88 88 81
sur le téléphone. Il faudra changer le numéro sur le site (`src/content/textes.ts`) et sur les
affiches. Vous pouvez aussi commencer par **Messenger seulement** et brancher WhatsApp plus tard.

## Coûts (estimation)

| Poste | Coût |
|---|---|
| Cloudflare | Le plan **gratuit** suffit pour démarrer : Workers, Durable Objects et Workers AI (quota quotidien gratuit, partagé entre la transcription des vocaux et le secours gratuit). Avec beaucoup d'images ou de vocaux, la limite de calcul du plan gratuit peut être atteinte ; le plan payant coûte 5 $/mois. |
| Claude Sonnet 5.6 (**réglage par défaut**) | 2 $ par million de tokens en entrée, 10 $ en sortie. Les consignes (environ 3 000 tokens) sont mises en cache et coûtent alors beaucoup moins cher. Comptez **0,005 à 0,015 $ par réponse** (3 à 9 FCFA environ), soit **5 à 15 $ pour 1 000 réponses**. |
| Claude Haiku 5.5 | 0,10 $ par million de tokens en entrée, 0,50 $ en sortie. Comptez **0,0005 à 0,001 $ par réponse**, soit **moins de 1 $ pour 1 000 réponses** (300 à 600 FCFA environ). |
| Claude Opus 5.5 | 4 $ par million de tokens en entrée, 20 $ en sortie, soit le double de Sonnet : **10 à 30 $ pour 1 000 réponses**. |
| Meta | Réponses dans les 24 h gratuites. Les modèles (alertes hors 24 h) sont payants à l'unité : le parcours à 0 F n'en utilise pas. |

**Budget 0 F** : Cloudflare et Meta ne coûtent rien dans ce parcours. Seule l'API Claude est payante.
Le modèle se change avec une seule ligne, `MODELE`, dans `wrangler.toml` :

- `claude-sonnet-5-6` (par défaut) : bon équilibre entre qualité de conversation et prix ;
- `claude-haiku-5-5` : facture divisée par 20 environ par rapport à Sonnet, plus rapide, mais
  moins fin. Il n'a pas de repli automatique en cas de refus : le client reçoit alors le message
  d'excuse et vous êtes prévenu ;
- `claude-opus-5-5` : le plus fin, deux fois plus cher que Sonnet.

Comparez-les avant de choisir : `MODELE=claude-haiku-5-5 npm run discuter`.

`EFFORT = "low"` règle la profondeur de réflexion : c'est le bon réglage pour une discussion.
Essayez `"medium"` si les réponses vous semblent trop rapides.

## Tous les réglages

| Nom | Où | Rôle |
|---|---|---|
| `ANTHROPIC_API_KEY` | tableau de bord (secret) | Clé API Claude |
| `META_APP_SECRET` | tableau de bord (secret) | Vérifie que les messages viennent bien de Meta |
| `META_VERIFY_TOKEN` | tableau de bord (secret) | Phrase choisie pour valider l'adresse du webhook |
| `WHATSAPP_TOKEN` | tableau de bord (secret) | Jeton permanent de l'utilisateur système |
| `MESSENGER_PAGE_TOKEN` | tableau de bord (secret) | Jeton de la page Facebook |
| `GOOGLE_PLACES_KEY` | tableau de bord (secret, facultatif) | Clé Google Maps (Places) pour la prospection |
| `ADMIN_TOKEN` | tableau de bord (secret) | Mot de passe de la boîte de réception `/boite` (et des prospects) |
| `WHATSAPP_PHONE_NUMBER_ID` | tableau de bord (texte) | ID du numéro WhatsApp de l'agence |
| `META_APP_ID` | tableau de bord (texte) | Reconnaît les messages Messenger envoyés par l'agent |
| `ALERTE_WHATSAPP` | tableau de bord (texte) | Votre WhatsApp personnel (alertes et commandes) |
| `ALERTE_MODELE`, `ALERTE_MODELE_LANGUE` | wrangler.toml | Modèle d’alerte approuvé, facultatif et payant (voir étape 10) |
| `NOM_RESPONSABLE` | wrangler.toml | Prénom utilisé par l'agent (« Isidore ») |
| `MODELE`, `EFFORT` | wrangler.toml | Modèle Claude et profondeur de réflexion |
| `PAUSE_HEURES` | wrangler.toml | Durée de la pause quand un humain reprend (12 h) |
| `DELAI_REGROUPEMENT_MS` | wrangler.toml | Attente avant de répondre (2 500 ms) |
| `AGENT_ACTIF` | wrangler.toml | `"non"` coupe l'agent ; les messages vous sont alors transférés |
| `MODELE_SECOURS` | wrangler.toml | Modèle Workers AI du secours gratuit ; vide pour le désactiver |
| `GRAPH_VERSION` | wrangler.toml | Version de l'API Meta (`v24.0`) |

## Données personnelles

L'historique de chaque client (ses 200 derniers messages) et les fiches prospects sont supprimés
automatiquement après 3 ans sans nouveau message, comme l'annonce la politique de confidentialité. Ils sont stockés
chez Cloudflare. Les messages sont envoyés à Anthropic pour rédiger les réponses. Pensez à le
mentionner dans la phrase « données personnelles » des mentions légales du site (point 16 de
`CONTENU_A_FOURNIR.md`).

## Limites connues

- Les vidéos et les autocollants ne sont pas regardés : l'agent demande au client de décrire
  en quelques mots.
- Le secours gratuit est moins fin que Claude : il ne voit ni images ni PDF, n'enregistre pas
  les prospects et peut se tromper. Le filtre n'écarte que les montants et les délais : relisez
  ses réponses dans les alertes, et rechargez le crédit Claude sans tarder.
- La transcription des vocaux peut se tromper sur les noms propres et les langues locales.
  Elle est signalée à l'agent comme « transcrite automatiquement ».
- Hors de la fenêtre de 24 h, Meta bloque les messages libres : `#dire` échoue alors, et
  l'agent vous le dit.
- Sans modèle d'alerte, une alerte peut attendre votre prochain message à l'agence. L'agent en
  garde 50 au plus ; au-delà, les plus anciennes sont perdues (les prospects, eux, restent sur
  la page `/prospects`).
- L'historique n'est pas effacé automatiquement. Il faudra ajouter une purge si vous voulez
  une durée de conservation limitée.

## Pour les développeurs

```bash
npm test             # tests (Node 22, sans compilation)
npm run verifier     # contrôle des types TypeScript
cp .dev.vars.example .dev.vars && npm run dev   # Worker en local sur http://localhost:8787
```

| Fichier | Rôle |
|---|---|
| `src/index.ts` | Entrée du Worker, routes, Durable Objects (`ConversationClient`, `Registre`) |
| `src/traitement.ts` | Déroulé d'une conversation : regroupement, pause, médias, outils, alertes |
| `src/agent.ts` | Appel à Claude, boucle d'outils, mise en forme selon le canal |
| `src/consignes.ts` | Consignes de l'agent, construites depuis les textes du site |
| `src/meta.ts` | Signature des webhooks, lecture WhatsApp / Messenger, envoi, médias |
| `src/commandes.ts` | Commandes `#dire`, `#pause`, `#reprendre`, `#prospects` |
| `src/registre.ts`, `src/admin.ts` | Fichier des prospects, alertes en attente, page `/prospects` |
| `src/alertes.ts` | Alertes WhatsApp, avec le modèle en secours |
| `src/secours.ts` | Secours gratuit Workers AI quand le crédit Claude est épuisé, avec le filtre des montants et délais |
| `outils/discuter.ts` | Discussion avec l'agent dans le terminal |

Choix techniques :

- L'agent utilise l'API Messages de Claude avec une boucle d'outils écrite à la main. Il n'a
  besoin ni de serveur ni de bac à sable.
- Le modèle demandé peut refuser une réponse pour une raison de sécurité. Dans ce cas, les
  replis côté serveur (`fallbacks: "default"`) relancent la même demande sur un autre modèle.
  Ils ne sont envoyés qu'aux modèles qui les acceptent (pas à Haiku 5.5).
- Avec Sonnet 5.6, une réponse peut s'arrêter sur `schema_enforcement_failed` si l'appel d'outil
  ne respecte pas le schéma. Elle est alors jetée sans exécuter ses outils, et la demande est
  renvoyée une fois.
- Le secours gratuit n'est appelé que sur l'erreur 402 (`billing_error`) de l'API Claude, celle du
  crédit épuisé. Les autres pannes (surcharge, clé refusée) donnent le message d'attente et une alerte.
- L'historique est renvoyé en texte seulement, sans les anciens blocs de réflexion : l'API
  accepte ce format, et il reste léger.
- Le contexte du tour (date, canal, prospect déjà enregistré…) est envoyé dans un message
  `system` placé après l'historique. Les consignes restent ainsi identiques d'un appel à
  l'autre, et donc en cache.
