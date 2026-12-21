<h1 align="center">OVL-MD-V2 (édition corrigée)</h1>

<p align="center">Bot WhatsApp multi-appareil basé sur <a href="https://github.com/WhiskeySockets/Baileys">Baileys</a>.<br>
Fork désobfusqué et sécurisé de <a href="https://github.com/Ainz-devs/OVL-MD-V2">Ainz-devs/OVL-MD-V2</a> (licence MIT).</p>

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
| 12 | 🟢 Faible | Bug `ms_org is not defined` dans `ban`, `deban`, `bangroup`, `debangroup`. | Corrigé. |
| — | ➕ | Pas de limite anti-flood. | Limite de commandes par utilisateur (`CMD_RATE_LIMIT`, 15/min par défaut). |
| — | ➕ | Session perdue à chaque redéploiement sur un hébergeur sans disque. | Sauvegarde automatique de la session dans PostgreSQL (`DATABASE`). |

> ℹ️ Les noms de variables internes (`_0x1a2b…`) sont restés tels quels dans les fichiers de commandes : la logique est lisible, mais un renommage complet reste à faire. `Ovl.js`, `set.js` et les modules de sécurité ont été réécrits proprement.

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
| `/admin` | Dashboard web protégé : état, code d'appairage, statistiques, coupures |
| — | Alerte au propriétaire après une coupure de plus de 2 min |

Les commandes de sécurité sont protégées contre le **SSRF** : IP internes, métadonnées cloud (`169.254.169.254`), IP décimales/hexadécimales, IPv6 encapsulée, DNS rebinding.
Elles ne servent qu'à des audits **autorisés** (vos sites ou avec permission écrite).

### Sécurité du dashboard
Anti-brute-force (5 essais puis blocage de 15 min), comparaison en temps constant, cookie `HttpOnly`/`SameSite=Strict`/`Secure`, jeton CSRF, vérification de `Origin`, CSP avec nonce, sorties échappées.
Ne mettez `TRUST_PROXY=true` que derrière un reverse-proxy : sinon `X-Forwarded-For` devient falsifiable et l'anti-brute-force contournable.

### Tests
```bash
npm test          # tests unitaires (SSRF, audit, CSP, phishing, filtre, rappels, XSS)
npm run check     # vérifie que les 347 commandes se chargent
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
| `DASHBOARD_PASSWORD` | *(vide = désactivé)* | Mot de passe de `/admin` (12 caractères min.) |
| `TRUST_PROXY` | `false` | `true` uniquement derrière un reverse-proxy |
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

### Sur un VPS (Oracle Cloud Free, Google Cloud e2-micro, Hetzner…)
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
