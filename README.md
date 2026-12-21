<p align="center"><img src="public/app/icons/icon-192.png" width="96" alt="KAIRO"></p>
<h1 align="center">KAIRO</h1>

<p align="center">Bot WhatsApp multi-appareil basé sur <a href="https://github.com/WhiskeySockets/Baileys">Baileys</a>.<br>
Bot WhatsApp sécurisé + application mobile <b>KAIRO Control</b>.<br>Fork désobfusqué, sécurisé et renommé de <a href="https://github.com/Ainz-devs/OVL-MD-V2">Ainz-devs/OVL-MD-V2</a> (licence MIT).</p>

---

## 🔐 Correctifs de sécurité appliqués

L'ensemble du code d'origine était **obfusqué**. Il a été désobfusqué puis audité. Problèmes trouvés et corrigés :

| # | Gravité | Problème dans l'original | Correctif |
|---|---------|--------------------------|-----------|
| 1 | 🔴 Critique | **Backdoor** : les numéros `22651463203` et `22605463559` étaient codés en dur comme propriétaires de *toutes* les instances, avec accès à `$` (shell) et `>` (eval JS), donc contrôle total du serveur et de votre WhatsApp. | Supprimés. Seuls `NUMERO_OWNER` + `OWNERS` + sudo sont propriétaires. |
| 2 | 🔴 Critique | `NUMERO_OWNER` valait par défaut le numéro du développeur si la variable était oubliée. | Plus de valeur par défaut. |
| 3 | 🟠 Élevée | **Télémétrie** : toutes les 30 s, le numéro du bot, son nom, son préfixe et son URL étaient envoyés à `dsh-u1dn.onrender.com`. | Supprimée. |
| 4 | 🟠 Élevée | Les clés de session WhatsApp étaient téléchargées depuis un serveur tiers (`ovl-web.koyeb.app`) : son exploitant peut lire vos messages. | Nouveau mode `SESSION_ID=local` : **code d'appairage** affiché dans les logs, les clés restent chez vous. |
| 5 | 🟠 Élevée | `$` / `>` (exécution de commandes / eval) toujours actifs. | Désactivés par défaut (`ENABLE_EVAL=true` pour les activer), réservés au seul `NUMERO_OWNER`. |
| 6 | 🟠 Élevée | Injection de commande shell dans l'installation des dépendances des plugins (`exec("npm install " + …)`). | `execFile` + validation des noms + `--ignore-scripts`. Plugins désactivés par défaut (`ENABLE_PLUGINS`). |
| 7 | 🟡 Moyenne | Tous les messages reçus (texte compris) étaient affichés dans les logs de l'hébergeur. | Désactivé par défaut (`LOG_MESSAGES`). |
| 8 | 🟡 Moyenne | 18 connexions PostgreSQL distinctes (une par fichier) → saturation des bases gratuites. | Une seule instance partagée (`DataBase/sequelize.js`). |
| 9 | 🟡 Moyenne | Après 3 coupures réseau, le bot arrêtait de se reconnecter, sans le signaler. | Backoff exponentiel illimité (5 s → 5 min). |
| 10 | 🟡 Moyenne | Auto-ping toutes les 30 s pour empêcher la mise en veille : contraire aux conditions de plusieurs hébergeurs gratuits, et cause probable de suspension. | Désactivé par défaut (`SELF_PING`). |
| 11 | 🟢 Faible | Le Dockerfile clonait le dépôt d'origine au lieu de votre code. | `COPY . .` + healthcheck. |
| 13 | 🔴 Critique | `.update` réinstallait le dépôt d'origine (`git reset --hard` sur Ainz-devs), donc **la backdoor revenait** à chaque mise à jour. | `.update` tire désormais `REPO_URL` (votre dépôt), réservé au propriétaire. |
| 12 | 🟢 Faible | Bug `ms_org is not defined` dans `ban`, `deban`, `bangroup`, `debangroup`. | Corrigé. |
| — | ➕ | Pas de limite anti-flood. | Limite de commandes par utilisateur (`CMD_RATE_LIMIT`, 15/min par défaut). |
| — | ➕ | Session perdue à chaque redéploiement sur un hébergeur sans disque. | Sauvegarde automatique de la session dans PostgreSQL (`DATABASE`). |

> ℹ️ Les noms de variables internes (`_0x1a2b…`) sont restés tels quels dans les fichiers de commandes : la logique est lisible, mais un renommage complet reste à faire. `Ovl.js`, `set.js` et les modules de sécurité ont été réécrits proprement.

---

## 🧱 Pare-feu sortant : zéro service tiers

L'original envoyait vos messages, médias et liens à une trentaine d'API inconnues : téléchargeurs, effets d'image, hébergeurs de fichiers, chatbots. Leurs exploitants pouvaient tout lire et tout garder.
KAIRO bloque désormais **toute connexion HTTP(S) sortante** sauf vers :

| Service | Pourquoi |
|---------|----------|
| `*.whatsapp.net`, `*.whatsapp.com` | Connexion WhatsApp et médias |
| `api.anthropic.com` | `.ia` et chatbot |
| `github.com`, `api.github.com`, `codeload.github.com`, `raw.githubusercontent.com` | `.update`, `.repo`, version de WhatsApp |
| `files.catbox.moe` | Lecture seule des images fixes du menu (aucune donnée envoyée) |

Le blocage se fait au niveau de Node (`http`, `https`, `fetch`) : aucune bibliothèque ne peut le contourner.
Les **136 commandes** qui dépendaient d'un service bloqué sont retirées du menu au démarrage. Il en reste **204**.

| Catégorie | Commandes retirées | Services |
|---|---|---|
| Téléchargement | `song`, `video`, `yta`, `ytv`, `tiktok`, `igdl`, `fbdl`, `twitterdl`, `app`, `shazam`… | you-tube-dl (vercel), ssstik, getmyfb, downloadgram, twitsave, aptoide |
| Logos | 50 effets de texte | ephoto360 |
| Images | `wasted`, `wanted`, `blur`, `jail`… | api-ovl.koyeb.app (développeur d'origine) |
| Réactions | `gifler`, `enlacer`, `danser`… | waifu.pics |
| Conversion | `url`, `remini`, `attp`, `ttp`, `emix`, `quotely`, `stickertovideo` | catbox (envoi de vos médias), vyro.ai, tenor, ezgif, lyo.su |
| Recherche | `google`, `img`, `meteo`, `imdb`, `anime`, `lyrics`, `stickersearch` | Google, DuckDuckGo, OpenWeather, OMDb, Jikan, delirius |
| Divers | `qr`, `pair` (serveur de session du développeur d'origine), `capture`, `tgs`, `wcg`, `blague`, `citation`, `myecon`, `pglist`, `pginstall` | ovl-web.koyeb.app, eliteprotech, Telegram, Wiktionary, jokeapi, pastebin… |

Pour réactiver un service de confiance précis : `HOTES_AUTORISES=api.openweathermap.org` (la commande `.meteo` revient). Liste complète : `node scripts/check.js --tiers`.
Les commandes `.audit` et `.ssl` restent possibles : vous les lancez vous-même, et elles sont protégées contre le SSRF.

---

## ✨ Nouvelles fonctionnalités

| Commande | Description |
|----------|-------------|
| `.audit <site>` | Audit **passif** des en-têtes de sécurité : CSP (unsafe-inline, wildcards, base-uri…), HSTS, clickjacking, nosniff, Referrer-Policy, CORS, cookies (Secure/HttpOnly/SameSite), divulgation de versions. Note de A à F. |
| `.ssl <site>` | Certificat TLS : validité, émetteur, jours restants, protocole négocié, domaines couverts |
| `.dns <domaine>` | A/AAAA/MX/NS + sécurité e-mail : SPF, DMARC, CAA |
| `.checklien <lien>` | Analyse heuristique d'un lien suspect **sans l'ouvrir** |
| `.ia <question>` | Assistant IA (API Anthropic) avec mémoire par conversation ; `.ia reset` pour effacer |
| `.rappel <quand> <texte>` | Rappels persistants : `10m`, `2h`, `1j`, `à 18h`, `18h30`, `25/12 9h` ; `.rappels`, `.delrappel <id>` |
| `.filtre add/del/list/clear` | Mots interdits, résiste au leet speak (`c0nn4rd`), aux accents et aux séparateurs |
| `.antiphishing on/off` | Supprime les liens d'arnaque : faux domaines MTN/WhatsApp/PayPal, punycode, IP, demandes de code… |
| `.slowmode <sec>/off` | Mode lent par membre (admins exemptés) |
| `.backup` | Sauvegarde de la base envoyée en privé (sans les clés de session) ; automatique toutes les 24 h |
| `/app` | **KAIRO Control** : application mobile installable (PWA) pour tout piloter, voir plus bas |
| — | Alerte au propriétaire après une coupure de plus de 2 min |

Les commandes de sécurité sont protégées contre le **SSRF** : IP internes, métadonnées cloud (`169.254.169.254`), IP décimales/hexadécimales, IPv6 encapsulée, DNS rebinding.
Elles ne servent qu'à des audits **autorisés** (vos sites ou avec permission écrite).

## 📱 KAIRO Control : l'application de gestion

Servie par le bot lui-même sur **`https://votre-bot/app`** : rien à installer côté serveur, et elle s'installe sur l'écran d'accueil du téléphone (Android : « Installer l'application » ; iPhone : Partager ➜ « Sur l'écran d'accueil »).

| Onglet | Ce que vous contrôlez |
|--------|-----------------------|
| **Accueil** | État en direct (flux temps réel), code d'appairage copiable, messages/commandes, courbe d'activité sur 60 min, top commandes, historique des coupures |
| **Groupes** | Liste des groupes ; pour chacun : anti-phishing, mode lent, mots interdits (bottom sheet) |
| **Commandes** | Les 204 commandes, recherche, filtres par catégorie, nombre d'utilisations |
| **Activité** | Journal du serveur en direct, rappels programmés (suppression) |
| **Réglages** | Mode privé/public, préfixe, anti-flood, accès à l'IA, journalisation ; état de sécurité ; sauvegarde, redémarrage |

**Activation** : définissez `DASHBOARD_PASSWORD` (12 caractères minimum). Sans lui, l'application est désactivée.

**Design** : direction « tech sombre » (graphite `#0B0D10`, un seul accent vert acide `#D4FF3A`, Space Grotesk + Inter + JetBrains Mono auto-hébergées), noyau animé qui reflète l'état du bot, animations à ressort physique (`linear()`), transitions d'onglets par View Transitions API, glisser entre onglets, bottom sheet qu'on ferme en glissant, retours haptiques. `prefers-reduced-motion` respecté.

**Sécurité** :
- l'application **ne peut pas** activer eval/shell ni les plugins, ni envoyer de messages : une session volée ne donne ni exécution de code ni spam ;
- anti-brute-force (5 essais puis 15 min), comparaison en temps constant, session aléatoire de 256 bits ;
- cookie `HttpOnly` + `SameSite=Strict` (+ `Secure` en HTTPS), jeton CSRF dans l'en-tête `X-Kairo-CSRF` et vérification de `Origin` ;
- CSP stricte sans `unsafe-inline`, aucune donnée injectée en HTML (`textContent` uniquement), service worker qui ne met jamais l'API en cache ;
- réglages validés par liste blanche côté serveur.

Ne mettez `TRUST_PROXY=true` que derrière un reverse-proxy : sinon `X-Forwarded-For` devient falsifiable et l'anti-brute-force contournable.

### Tests
```bash
npm test          # pare-feu sortant, SSRF, audit, CSP, phishing, filtre, rappels + tests d'intrusion de l'API (auth, CSRF, brute force)
npm run check     # vérifie que les 204 commandes se chargent (`--tiers` liste celles retirées)
```
La CI GitHub Actions lance les deux à chaque push.

---

## ⚙️ Configuration

Copiez `.env.example` vers `.env` (ou définissez ces variables chez votre hébergeur) :

| Variable | Défaut | Rôle |
|----------|--------|------|
| `NUMERO_OWNER` | *(obligatoire)* | Votre numéro, format international sans `+` (ex. `22990000000`) |
| `SESSION_ID` | `local` | `local` = code d'appairage, ou un ancien `Ovl-MD_…_SESSION-ID` |
| `DATABASE` | *(vide = SQLite)* | URL PostgreSQL (Neon, Supabase…), **recommandée** sur un hébergeur sans disque persistant |
| `PREFIXE` | `.` | Préfixe des commandes |
| `MODE` | `private` | `public` ou `private` |
| `OWNERS` | | Propriétaires supplémentaires, séparés par des virgules |
| `ENABLE_EVAL` | `false` | Active `$cmd` et `>code` (propriétaire principal uniquement) |
| `ENABLE_PLUGINS` | `false` | Active `.pginstall` |
| `LOG_MESSAGES` | `false` | Affiche le contenu des messages dans les logs |
| `SELF_PING` | `false` | Ping périodique pour éviter la mise en veille |
| `CMD_RATE_LIMIT` | `15` | Nombre max de commandes par minute et par utilisateur (0 = illimité) |
| `ANTHROPIC_API_KEY` | | Clé API pour `.ia` (console.anthropic.com) |
| `AI_MODEL` / `AI_EFFORT` | `claude-opus-5-5` / `low` | Modèle et niveau de réflexion de l'assistant |
| `AI_ACCESS` | `premium` | `premium` (owner/sudo) ou `all` : chaque question est facturée |
| `DASHBOARD_PASSWORD` | *(vide = désactivé)* | Mot de passe de l'application KAIRO Control `/app` (12 caractères min.) |
| `TRUST_PROXY` | `false` | `true` uniquement derrière un reverse-proxy |
| `REPO_URL` | ce dépôt | Dépôt utilisé par `.update` et `.repo` |
| `DATA_DIR` | dossier du bot | Disque persistant (session, base, réglages). Sur Railway, le volume est détecté automatiquement. |
| `SUPPORT_LINKS` | *(vide)* | Liens affichés par `.support`, séparés par des virgules |
| `BACKUP_INTERVAL_H` | `24` | Sauvegarde automatique (0 = désactivée) |
| `TZ` | | Fuseau horaire des rappels, ex. `Africa/Porto-Novo` |

### Première connexion
1. Démarrez le bot, puis ouvrez les logs.
2. Repérez `🔑 CODE D'APPAIRAGE : XXXX-XXXX`.
3. Sur votre téléphone : **WhatsApp ➜ Appareils connectés ➜ Connecter un appareil ➜ Connecter avec un numéro de téléphone**, puis saisissez le code.

---

## 🚀 Hébergement

```bash
git clone https://github.com/lenurb-123/OVL-MD-V2 && cd OVL-MD-V2
cp .env.example .env && nano .env      # renseignez NUMERO_OWNER
npm install
npm run check                          # vérifie que tous les modules se chargent
npm start
```

### 🚄 Sur Railway, gratuit et sans carte bancaire (depuis un téléphone)
Le forfait gratuit de Railway ne demande aucune carte et offre 5 $ d'utilisation par mois, ce qui suffit pour le bot. Le fichier `railway.json` est déjà prêt.
1. Sur [railway.com](https://railway.com), connectez-vous avec GitHub.
2. Allez dans **New Project → Deploy from GitHub repo → OVL-MD-V2**.
3. Dans **Variables**, ajoutez :
   - `NUMERO_OWNER` (ex. `22990000000`) ;
   - `DASHBOARD_PASSWORD` (16 caractères ou plus) ;
   - `TRUST_PROXY=true` ;
   - facultatif : `NOM_OWNER`, `ANTHROPIC_API_KEY`.
4. Clic droit sur le service → **Attach Volume**, chemin `/data`. La session WhatsApp, la base et les réglages y sont conservés.
5. Allez dans **Settings → Networking → Generate Domain**.
6. Ouvrez `https://<votre-domaine>.up.railway.app/app` et récupérez le code d'appairage.

Ne cliquez jamais sur « Upgrade » : c'est l'offre payante. Si le crédit gratuit du mois est épuisé, le bot s'arrête jusqu'au mois suivant, sans aucun prélèvement.

### ⭐ Sur un VPS en une commande (recommandé)
Sur un serveur Ubuntu/Debian tout neuf :
```bash
curl -fsSL https://raw.githubusercontent.com/lenurb-123/OVL-MD-V2/main/scripts/installer-vps.sh | sudo bash
```
Le script installe Node 20, ffmpeg et Caddy, et lance le bot comme service systemd durci, sous un utilisateur dédié, non root.
- Il crée le `.env`, avec un mot de passe fort généré pour l'application.
- Il publie **KAIRO Control en HTTPS** sur votre domaine, ou gratuitement sur `<votre-ip>.sslip.io`.
- Ouvrez `https://…/app` : le code d'appairage WhatsApp s'y affiche.
- Relancer le script met le bot à jour.

| Hébergeur | Prix | Remarque |
|-----------|------|----------|
| Oracle Cloud *Always Free* (Ampere ARM) | gratuit | Le plus généreux. Carte bancaire demandée pour la vérification. Ouvrir les ports 80/443 dans la *Security List*. |
| Google Cloud e2-micro (régions US) | gratuit | 1 Go de RAM : suffisant, ffmpeg un peu lent |
| Hetzner, Contabo, OVH VPS | environ 4–5 €/mois | Le plus simple et stable |

Ces offres sont de vrais serveurs : un bot qui tourne 24 h/24 y est autorisé, contrairement aux PaaS gratuits (Render, Railway…) qui suspendent les comptes.

### Sur un VPS, à la main
```bash
sudo apt update && sudo apt install -y git ffmpeg curl
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm i -g pm2
git clone https://github.com/lenurb-123/OVL-MD-V2 && cd OVL-MD-V2 && cp .env.example .env && nano .env
npm install && pm2 start Ovl.js --name ovl && pm2 save && pm2 startup
pm2 logs ovl        # récupérer le code d'appairage
```

### Avec Docker
```bash
docker build -t ovl-md .
docker run -d --name ovl --restart unless-stopped --env-file .env -v $(pwd)/auth:/ovl_bot/auth ovl-md
```

### Sur un téléphone Android (Termux)
```bash
pkg update && pkg install -y nodejs-lts git ffmpeg
git clone https://github.com/lenurb-123/OVL-MD-V2 && cd OVL-MD-V2 && cp .env.example .env && nano .env
npm install && npm start
```

---

## ⚠️ Avertissement
Baileys est un client WhatsApp **non officiel**. WhatsApp peut bannir un numéro qui l'utilise, surtout en cas de spam, d'envois massifs ou d'ajouts en masse dans des groupes. Utilisez de préférence un **numéro secondaire**.

## Licence
MIT : © Ainz-devs (code d'origine), modifications © contributeurs de ce fork.
