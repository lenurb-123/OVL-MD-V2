/**
 * KAIRO — point d'entrée (version désobfusquée et corrigée).
 *
 * Changements de sécurité par rapport à l'original :
 *  - suppression de la télémétrie (envoi du numéro du bot à dsh-u1dn.onrender.com toutes les 30 s) ;
 *  - mode de connexion "local" par code d'appairage : vos clés WhatsApp ne transitent plus
 *    par un serveur tiers (ovl-web.koyeb.app) ;
 *  - sauvegarde/restauration de la session dans la base (DATABASE) pour les hébergeurs sans disque persistant ;
 *  - auto-ping désactivé par défaut (cause fréquente de suspension sur les offres gratuites).
 */
require("dotenv").config({ override: true });
// Pare-feu sortant : à installer avant tout le reste (bloque les services tiers non autorisés).
require("./lib/parefeu").installer();
const fs = require("fs");
const path = require("path");
const pino = require("pino");
const axios = require("axios");
const {
  default: makeWASocket,
  makeCacheableSignalKeyStore,
  Browsers,
  delay,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} = require("@whiskeysockets/baileys");
const { getMessage } = require("./lib/store");
const { groupCache } = require("./lib/groupeCache");
const { get_session, restaureAuth } = require("./DataBase/session");
const { backupAuth, restoreAuthFromDb } = require("./DataBase/auth_backup");
const config = require("./set");
const {
  message_upsert,
  group_participants_update,
  group_update,
  connection_update,
  call,
  dl_save_media_ms,
  recup_msg
} = require("./Ovl_events");
const { getSecondAllSessions } = require("./DataBase/connect");
const { demarrerPlanificateur } = require("./lib/rappels");
const { demarrerSauvegardeAuto } = require("./lib/sauvegarde");
const { stats } = require("./lib/stats");
const { monterApi } = require("./lib/api");
const { runtime, journaliser } = require("./lib/runtime");

const MAX_SESSIONS = 30;
const AUTH_ROOT = path.join(require("./lib/donnees").DOSSIER, "auth");
const sessionsActives = new Set();
const instancesSessions = new Map();
const sessionsSupprimees = new Set();
const etat = stats; // état partagé avec le dashboard
// Anti-blocage WhatsApp : trop de demandes de code d'appairage d'affilée -> WhatsApp les ignore.
// Après un échec, on attend (15 min, puis 30, puis 60) avant de redemander un code.
let echecsCode = 0;
const PAUSES_CODE = [15, 30, 60];

// Filtre le bruit de libsignal/baileys dans la console.
const bruit = ["Closing", "Removing old", "Decrypted", "Session error", "Failed to decrypt"];
for (const niveau of ["log", "info", "warn", "error"]) {
  const orig = console[niveau].bind(console);
  console[niveau] = (...args) => {
    const t = args.map(String).join(" ");
    if (bruit.some(b => t.startsWith(b)) || t.includes("`punycode`")) return;
    journaliser(niveau === "log" || niveau === "info" ? "info" : niveau, args); // visible dans l'application
    orig(...args);
  };
}

const estSessionDistante = id => typeof id === "string" && id.startsWith("Ovl-MD_") && id.endsWith("_SESSION-ID");

async function startGenericSession({ numero, isPrincipale = false, sessionId = null }) {
  if (sessionsSupprimees.has(numero)) {
    console.log("⛔ Session " + numero + " bloquée (supprimée)");
    return null;
  }
  const dossier = isPrincipale ? "principale" : numero;
  const authDir = path.join(AUTH_ROOT, dossier);
  try {
    if (estSessionDistante(sessionId)) {
      // Ancienne méthode : récupère les clés depuis le générateur de session tiers.
      if (!fs.existsSync(path.join(authDir, "creds.json"))) {
        // Le serveur de session tiers est bloqué par le pare-feu : ses exploitants voyaient vos clés.
        const s = await get_session(sessionId).catch(e => {
          if (/Service tiers bloqué/.test(e.message)) throw new Error("SESSION_ID distant désactivé pour votre sécurité : mettez SESSION_ID=local et utilisez le code d'appairage.");
          throw e;
        });
        if (!s) throw new Error("SESSION_ID introuvable sur le serveur de session");
        await restaureAuth(dossier, s.creds, s.keys);
      }
    } else {
      // Méthode locale : restaure depuis la base si le disque a été effacé (redéploiement).
      await restoreAuthFromDb(dossier, authDir);
    }

    // Session dont l'appairage n'a jamais abouti : on la jette pour obtenir un code neuf.
    try {
      const creds = JSON.parse(fs.readFileSync(path.join(authDir, "creds.json"), "utf8"));
      if (!creds.registered && !estSessionDistante(sessionId)) {
        fs.rmSync(authDir, { recursive: true, force: true });
        await require("./DataBase/auth_backup").deleteAuthBackup(dossier).catch(() => {});
      }
    } catch {}
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    if (isPrincipale) console.log("🔎 Session : " + (state.creds.registered ? "appairée" : "non appairée") + (state.creds.me?.id ? " · compte " + state.creds.me.id.split(":")[0].split("@")[0].replace(/\d(?=\d{4})/g, "•") : ""));
    const { version } = await fetchLatestBaileysVersion();
    const logger = pino({ level: "silent" });
    const ovl = makeWASocket({
      version,
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      logger,
      browser: Browsers.ubuntu("Chrome"),
      printQRInTerminal: false,
      keepAliveIntervalMs: 10000,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: true,
      shouldSyncHistoryMessage: () => false,
      syncFullHistory: false,
      cachedGroupMetadata: async jid => groupCache.get(jid),
      getMessage: async key => getMessage(key.id)?.message || undefined
    });

    ovl.ev.on("messages.upsert", m => message_upsert(m, ovl));
    ovl.ev.on("group-participants.update", u => group_participants_update(u, ovl));
    ovl.ev.on("groups.update", u => group_update(u, ovl));
    // Appairage par code (pas de QR, pas de serveur tiers) : demandé quand Baileys est prêt (événement "qr").
    let codeDemande = false;
    // Chien de garde : session non appairée qui ne reçoit ni code ni connexion en 60 s -> on recommence.
    let garde = null;
    if (isPrincipale && !state.creds.registered) {
      garde = setTimeout(() => {
        console.log("⏱️ Aucune réponse de WhatsApp en 60 s : nouvelle tentative d'appairage.");
        try { ovl.end(new Error("délai d'appairage dépassé")); } catch {}
      }, 60000);
    }
    ovl.ev.on("connection.update", async u => {
      if (isPrincipale && (u.connection || u.qr || u.isNewLogin)) {
        console.log("🔎 WhatsApp : " + [u.connection && "état=" + u.connection, u.qr && "demande d'appairage reçue", u.isNewLogin && "nouvel appareil lié",
          u.lastDisconnect?.error && "erreur=" + (u.lastDisconnect.error.output?.statusCode || "") + " " + u.lastDisconnect.error.message].filter(Boolean).join(" · "));
      }
      if (garde && (u.qr || u.connection === "open" || u.connection === "close")) { clearTimeout(garde); garde = null; }
      if (isPrincipale && u.qr && state.creds.registered && !codeDemande) {
        // Session marquée appairée mais WhatsApp redemande un appairage : elle est invalide.
        codeDemande = true;
        console.log("⚠️ Session enregistrée refusée par WhatsApp : effacement et nouvel appairage.");
        state.creds.registered = false;
        try { ovl.end(new Error("session invalide")); } catch {}
        return;
      }
      if (isPrincipale && u.qr && !codeDemande && !state.creds.registered) {
        codeDemande = true;
        if (!config.NUMERO_OWNER) {
          console.error("❌ NUMERO_OWNER manquant : impossible de générer le code d'appairage.");
        } else {
          try {
            const code = await Promise.race([
              ovl.requestPairingCode(config.NUMERO_OWNER),
              new Promise((_, rej) => setTimeout(() => rej(new Error("WhatsApp ne répond pas à la demande de code")), 30000))
            ]);
            echecsCode = 0;
            etat.pairingAttente = null;
            etat.pairingCode = code?.match(/.{1,4}/g)?.join("-") || code;
            etat.pairingCodeDate = Date.now();
            console.log("\n🔑 CODE D'APPAIRAGE : " + etat.pairingCode);
            console.log("   WhatsApp ➜ Appareils connectés ➜ Connecter un appareil ➜ Connecter avec un numéro de téléphone\n");
          } catch (e) {
            const minutes = PAUSES_CODE[Math.min(echecsCode, PAUSES_CODE.length - 1)];
            echecsCode++;
            etat.pairingCode = null;
            etat.pairingAttente = Date.now() + minutes * 60000;
            console.error("❌ Code d'appairage impossible (" + e.message + "). WhatsApp limite probablement les demandes : nouvelle tentative dans " + minutes + " min.");
            try { ovl.end(new Error("pause appairage")); } catch {}
          }
        }
      }
      if (isPrincipale && u.connection === "open") {
        etat.connecte = true;
        etat.pairingCode = null;
        demarrerPlanificateur(ovl);
        demarrerSauvegardeAuto(ovl);
        runtime.ovl = ovl;
        // Alerte au propriétaire si la coupure a duré plus de 2 minutes.
        const coupure = etat.deconnexions[etat.deconnexions.length - 1];
        if (coupure && !coupure.fin) {
          coupure.fin = Date.now();
          const minutes = Math.round((coupure.fin - coupure.debut) / 60000);
          if (minutes >= 2 && config.NUMERO_OWNER) {
            ovl.sendMessage(config.NUMERO_OWNER + "@s.whatsapp.net", {
              text: "⚠️ *Alerte* : le bot a été déconnecté pendant " + minutes + " min (code " + coupure.code + "). Il est de nouveau en ligne ✅"
            }).catch(() => {});
          }
        }
      }
      if (isPrincipale && u.connection === "close") {
        etat.connecte = false;
        const derniere = etat.deconnexions[etat.deconnexions.length - 1];
        if (!derniere || derniere.fin) {
          etat.deconnexions.push({ debut: Date.now(), fin: null, code: u.lastDisconnect?.error?.output?.statusCode });
          if (etat.deconnexions.length > 50) etat.deconnexions.shift();
        }
      }
      // Appairage pas terminé (code expiré ou jamais saisi) : on repart d'une session vierge.
      // Sinon Baileys garde un identifiant à moitié créé, tente une « reconnexion » et ne
      // redonne jamais de nouveau code. L'application affiche le nouveau code quelques secondes après.
      if (u.connection === "close" && !state.creds.registered && u.lastDisconnect?.error?.output?.statusCode !== 401) {
        if (isPrincipale) etat.pairingCode = null;
        try { fs.rmSync(authDir, { recursive: true, force: true }); } catch {}
        try { await require("./DataBase/auth_backup").deleteAuthBackup(dossier); } catch {}
        if (isPrincipale && !(etat.pairingAttente > Date.now())) console.log("⌛ Code d'appairage expiré : génération d'un nouveau code…");
        const attente = isPrincipale && etat.pairingAttente > Date.now() ? etat.pairingAttente - Date.now() : 3000;
        setTimeout(() => {
          if (!sessionsSupprimees.has(numero)) startGenericSession({ numero, isPrincipale, sessionId });
        }, attente);
        return;
      }
      return connection_update(
        u,
        ovl,
        () => {
          if (!sessionsSupprimees.has(numero)) return startGenericSession({ numero, isPrincipale, sessionId });
        },
        isPrincipale ? async () => await startSecondarySessions() : undefined,
        authDir
      );
    });
    ovl.ev.on("creds.update", async () => {
      await saveCreds();
      backupAuth(dossier, authDir);
    });
    ovl.ev.on("call", c => call(ovl, c));
    ovl.dl_save_media_ms = (msg, filename = "", attachExt = true, dir = "./downloads") =>
      dl_save_media_ms(ovl, msg, filename, attachExt, dir);
    ovl.recup_msg = opts => recup_msg({ ovl, ...opts });

    instancesSessions.set(numero, ovl);
    sessionsActives.add(numero);
    console.log("✅ Session " + (isPrincipale ? "principale" : "secondaire " + numero) + " démarrée");
    return ovl;
  } catch (e) {
    console.error("❌ Erreur session " + (isPrincipale ? "principale" : numero) + " :", e.message);
    return null;
  }
}

async function stopSession(numero) {
  if (!instancesSessions.has(numero)) return;
  sessionsSupprimees.add(numero);
  const ovl = instancesSessions.get(numero);
  try {
    await ovl.end();
    await fs.promises.rm(path.join(AUTH_ROOT, path.basename(numero)), { recursive: true, force: true });
    console.log("🛑 Session " + numero + " arrêtée");
  } catch (e) {
    console.error("❌ Erreur arrêt session " + numero + " :", e.message);
  }
  instancesSessions.delete(numero);
  sessionsActives.delete(numero);
}

async function startSecondarySessions() {
  const sessions = await getSecondAllSessions();
  const numeros = new Set(sessions.map(s => s.numero));
  for (const n of sessionsActives) {
    if (n !== "principale" && !numeros.has(n)) {
      console.log("⚠️ Session supprimée détectée : " + n);
      await stopSession(n);
    }
  }
  for (const { numero, session_id } of sessions) {
    if (sessionsActives.size >= MAX_SESSIONS) break;
    sessionsSupprimees.delete(numero);
    if (!sessionsActives.has(numero)) {
      await startGenericSession({ numero, isPrincipale: false, sessionId: session_id });
    }
  }
}

function surveillerNouvellesSessions() {
  setInterval(() => startSecondarySessions().catch(e => console.error("❌ Sessions secondaires :", e.message)), 60000);
}

async function startPrincipalSession() {
  await delay(config.START_DELAY * 1000);
  if (!config.NUMERO_OWNER) {
    console.warn("⚠️ NUMERO_OWNER n'est pas défini : aucune commande propriétaire ne sera disponible.");
  }
  await startGenericSession({ numero: "principale", isPrincipale: true, sessionId: config.SESSION_ID });
  surveillerNouvellesSessions();
}
startPrincipalSession();

// --- Serveur HTTP (healthcheck exigé par la plupart des hébergeurs) ---
const express = require("express");
const app = express();
const port = process.env.PORT || 3000;
app.disable("x-powered-by");
// À n'activer que derrière un reverse-proxy (Render, Koyeb, Nginx...) : sinon X-Forwarded-For est falsifiable.
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.set({
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer"
  });
  // HSTS : une fois le site vu en HTTPS, le navigateur refuse tout accès en HTTP (anti-SSL-strip).
  // Uniquement quand la connexion est déjà sécurisée (évite de "verrouiller" un accès local en http).
  if (req.secure || process.env.NODE_ENV === "production") res.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  next();
});
monterApi(app);

// Application mobile KAIRO Control (PWA) : fichiers statiques avec une CSP stricte, sans aucun script inline.
const CSP_APP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; " +
  "connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
app.use("/app", (req, res, next) => {
  res.set({ "Content-Security-Policy": CSP_APP, "Permissions-Policy": "camera=(), microphone=(), geolocation=()", "Cross-Origin-Opener-Policy": "same-origin" });
  next();
}, express.static(path.join(__dirname, "public", "app"), {
  index: "index.html",
  setHeaders: (res, fichier) => {
    // Code de l'application (page, scripts, styles) : toujours revalidé, pour que chaque mise à jour
    // arrive tout de suite sur le téléphone. Polices et icônes : cache long (elles ne changent pas).
    if (/\.(html|js|css|webmanifest)$/.test(fichier)) res.set("Cache-Control", "no-cache");
    else res.set("Cache-Control", "public, max-age=604800");
  }
}));
app.get("/admin", (req, res) => res.redirect(301, "/app/"));
app.get("/health", (req, res) => res.json({ ok: true, connecte: etat.connecte, uptime: Math.round(process.uptime()) }));
app.get("/", (req, res) => res.redirect(302, "/app/"));
// HOST=127.0.0.1 derrière un reverse-proxy (Caddy) : le port n'est alors pas joignable depuis Internet.
const surEcoute = () => {
  console.log("🌐 Serveur HTTP sur " + (process.env.HOST || "*") + ":" + port);
  if (config.SELF_PING) {
    const url = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:" + port;
    setInterval(() => axios.get(url + "/health").catch(() => {}), 5 * 60 * 1000);
  }
};
if (process.env.HOST) app.listen(port, process.env.HOST, surEcoute);
else app.listen(port, surEcoute);

process.on("uncaughtException", e => console.error("Erreur inattendue :", e));
process.on("unhandledRejection", e => console.error("Rejection non gérée :", e));
