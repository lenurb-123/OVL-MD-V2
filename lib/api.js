// API JSON de l'application KAIRO Control. Toutes les routes (sauf login) exigent une session ;
// les routes qui modifient quelque chose exigent en plus le jeton CSRF (voir lib/auth.js).
//
// Choix de sécurité : l'application ne peut PAS activer eval/shell ni les plugins, ni envoyer de
// messages arbitraires. Une session volée ne permet donc ni d'exécuter du code sur le serveur,
// ni de spammer depuis votre numéro.
const express = require("express");
const path = require("path");
const config = require("../set");
const evt = require("./ovlcmd");
const { stats } = require("./stats");
const { runtime } = require("./runtime");
const { connexion, deconnexion, exigerSession, session, actif } = require("./auth");
const { getConfig, setConfig } = require("../DataBase/moderation");
const { Rappel } = require("../DataBase/rappels");
const { envoyerSauvegarde } = require("./sauvegarde");
const { updateEnvFile } = require("./manage_env");
const { FICHIER_ENV } = require("./donnees");
const auto = require("./automatisations");
const { monterEmpreinte, disponible } = require("./empreinte");

const RE_GROUPE = /^[0-9]{5,25}(-[0-9]{5,15})?@g\.us$/;

// Réglages modifiables depuis l'application, avec validation stricte.
const REGLAGES = {
  MODE: v => (["public", "private"].includes(v) ? v : null),
  PREFIXE: v => (typeof v === "string" && /^[^\s]{0,3}$/.test(v) ? v : null),
  CMD_RATE_LIMIT: v => (Number.isInteger(v) && v >= 0 && v <= 120 ? v : null),
  AI_ACCESS: v => (["premium", "all"].includes(v) ? v : null),
  LOG_MESSAGES: v => (typeof v === "boolean" ? v : null)
};

function etat() {
  const mem = process.memoryUsage();
  return {
    nom: config.NOM_BOT,
    numero: runtime.ovl?.user?.id?.split(":")[0] || null,
    connecte: stats.connecte,
    pairingCode: stats.connecte ? null : stats.pairingCode,
    pairingAttente: stats.connecte || !(stats.pairingAttente > Date.now()) ? null : stats.pairingAttente,
    pairingCodeAge: stats.connecte || !stats.pairingCode ? null : Date.now() - (stats.pairingCodeDate || Date.now()),
    demarrage: stats.demarrage,
    uptime: Date.now() - stats.demarrage,
    messages: stats.messages,
    commandes: stats.commandes,
    nbCommandes: evt.cmd.length,
    historique: stats.historique,
    memoire: Math.round(mem.rss / 1048576),
    deconnexions: stats.deconnexions.slice(-10).reverse(),
    top: Object.entries(stats.parCommande).sort((a, b) => b[1] - a[1]).slice(0, 8)
  };
}

let cacheGroupes = { t: 0, liste: [] };
async function listerGroupes() {
  if (!runtime.ovl?.user) return [];
  if (Date.now() - cacheGroupes.t < 30000) return cacheGroupes.liste;
  const brut = await runtime.ovl.groupFetchAllParticipating();
  const moi = [runtime.ovl.user.id, runtime.ovl.user.lid].filter(Boolean).map(j => j.split(":")[0].split("@")[0]);
  const liste = await Promise.all(Object.values(brut).map(async g => {
    const p = (g.participants || []).find(x => [x.id, x.phoneNumber, x.lid].filter(Boolean).some(j => moi.includes(j.split(":")[0].split("@")[0])));
    const mod = (await getConfig(g.id)) || { mots: [], antiphishing: false, slowmode: 0 };
    return { jid: g.id, nom: g.subject || "Sans nom", membres: g.participants?.length || 0, botAdmin: Boolean(p?.admin), moderation: mod };
  }));
  liste.sort((a, b) => a.nom.localeCompare(b.nom));
  cacheGroupes = { t: Date.now(), liste };
  return liste;
}

function monterApi(app) {
  const api = express.Router();
  api.use(express.json({ limit: "32kb" }));
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  api.post("/login", connexion);
  api.post("/logout", deconnexion);
  api.get("/session", async (req, res) => {
    const s = session(req);
    const empreinte = await disponible(req).catch(() => false);
    res.json({ actif: actif(), connecte: Boolean(s), csrf: s?.csrf || null, nom: config.NOM_BOT, empreinte });
  });

  // Déverrouillage par empreinte digitale (WebAuthn). Gère lui-même ses exigences de session.
  monterEmpreinte(api);

  api.use(exigerSession);

  api.get("/etat", (req, res) => res.json(etat()));

  // Flux temps réel (Server-Sent Events) : l'application se met à jour toute seule.
  api.get("/flux", (req, res) => {
    res.set({ "Content-Type": "text/event-stream", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    const envoyer = () => res.write("data: " + JSON.stringify(etat()) + "\n\n");
    envoyer();
    const t = setInterval(envoyer, 3000);
    req.on("close", () => clearInterval(t));
  });

  api.get("/reglages", (req, res) => res.json({
    modifiables: Object.fromEntries(Object.keys(REGLAGES).map(k => [k, config[k]])),
    lectureSeule: {
      ENABLE_EVAL: config.ENABLE_EVAL,
      ENABLE_PLUGINS: config.ENABLE_PLUGINS,
      SELF_PING: config.SELF_PING,
      BACKUP_INTERVAL_H: config.BACKUP_INTERVAL_H,
      BASE: config.DATABASE ? "PostgreSQL" : "SQLite",
      IA: process.env.ANTHROPIC_API_KEY ? config.AI_MODEL : null,
      TRUST_PROXY: process.env.TRUST_PROXY === "true"
    }
  }));

  api.patch("/reglages", (req, res) => {
    const appliques = {};
    for (const [cle, valeur] of Object.entries(req.body || {})) {
      if (!REGLAGES[cle]) return res.status(400).json({ erreur: "Réglage non modifiable : " + cle });
      const v = REGLAGES[cle](valeur);
      if (v === null) return res.status(400).json({ erreur: "Valeur invalide pour " + cle });
      appliques[cle] = v;
    }
    for (const [cle, v] of Object.entries(appliques)) {
      config[cle] = v; // effet immédiat : le bot relit config à chaque message
      process.env[cle] = String(v);
      try {
        updateEnvFile(FICHIER_ENV, cle, String(v));
      } catch {}
    }
    console.log("⚙️ Réglages modifiés depuis l'application : " + Object.keys(appliques).join(", "));
    res.json({ ok: true, appliques });
  });

  api.get("/groupes", async (req, res) => {
    try {
      res.json(await listerGroupes());
    } catch (e) {
      res.status(503).json({ erreur: "Groupes indisponibles : " + e.message });
    }
  });

  api.patch("/groupes/:jid", async (req, res) => {
    const { jid } = req.params;
    if (!RE_GROUPE.test(jid)) return res.status(400).json({ erreur: "Identifiant de groupe invalide" });
    const groupes = await listerGroupes().catch(() => []);
    if (!groupes.some(g => g.jid === jid)) return res.status(404).json({ erreur: "Le bot n'est pas dans ce groupe" });
    const b = req.body || {};
    const ch = {};
    if ("antiphishing" in b) {
      if (typeof b.antiphishing !== "boolean") return res.status(400).json({ erreur: "antiphishing invalide" });
      ch.antiphishing = b.antiphishing;
    }
    if ("slowmode" in b) {
      if (!Number.isInteger(b.slowmode) || b.slowmode < 0 || b.slowmode > 3600) return res.status(400).json({ erreur: "slowmode invalide (0-3600)" });
      ch.slowmode = b.slowmode;
    }
    if ("mots" in b) {
      if (!Array.isArray(b.mots) || b.mots.length > 200 || !b.mots.every(m => typeof m === "string" && m.trim() && m.length <= 50)) {
        return res.status(400).json({ erreur: "Liste de mots invalide (200 max, 50 caractères max)" });
      }
      ch.mots = [...new Set(b.mots.map(m => m.trim().toLowerCase()))];
    }
    const conf = await setConfig(jid, ch);
    cacheGroupes.t = 0;
    console.log("🛡️ Modération modifiée depuis l'application pour " + jid);
    res.json({ ok: true, moderation: conf });
  });

  // Automatismes (statuts, présence, lecture, réactions, anti-appel, anti-suppression, chatbot).
  api.get("/automatisations", async (req, res) => {
    try { res.json(await auto.lireTout()); }
    catch (e) { res.status(500).json({ erreur: "Lecture impossible : " + e.message }); }
  });

  api.patch("/automatisations", async (req, res) => {
    try {
      const r = await auto.modifier(req.body);
      console.log("🤖 Automatismes modifiés depuis l'application : " + Object.keys(req.body || {}).join(", "));
      res.json({ ok: true, automatisations: r });
    } catch (e) {
      if (e instanceof auto.ErreurValidation) return res.status(400).json({ erreur: e.message });
      res.status(500).json({ erreur: "Enregistrement impossible : " + e.message });
    }
  });

  // Contacts croisés par le bot (statuts publiés, discussions privées) pour le filtre des statuts.
  api.get("/contacts", async (req, res) => {
    try { res.json(await auto.listerContacts()); }
    catch (e) { res.status(500).json({ erreur: e.message }); }
  });

  // Mots de remplacement temporaires pour n'importe quelle commande (le mode « sans préfixe »
  // est réservé aux vues uniques : il n'agit qu'en réponse à une vue unique).
  const raccourcis = require("./raccourcis");
  const CMD_VUES = ["vv", "vv2"];
  api.get("/raccourcis", async (req, res) => {
    try {
      res.json({
        prefixe: config.PREFIXE,
        commandes: evt.cmd.filter(c => CMD_VUES.includes(c.nom_cmd)).map(c => ({ nom: c.nom_cmd, desc: c.desc, alias: c.alias || [] })),
        actifs: await raccourcis.actifs()
      });
    } catch (e) { res.status(500).json({ erreur: e.message }); }
  });

  api.post("/raccourcis", async (req, res) => {
    const b = req.body || {};
    if (typeof b.cmd !== "string" || !evt.cmd.some(c => c.nom_cmd === b.cmd)) return res.status(400).json({ erreur: "Commande inconnue" });
    if (b.sansPrefixe === true && !CMD_VUES.includes(b.cmd)) return res.status(400).json({ erreur: "« Sans préfixe » est réservé aux vues uniques" });
    try {
      const r = await raccourcis.ajouter({ ...b, sansPrefixe: b.sansPrefixe === true });
      console.log("⏱️ Mot temporaire « " + r.mot + " » pour ." + r.cmd + " jusqu'à " + new Date(r.fin).toLocaleTimeString("fr-FR"));
      res.json({ ok: true, raccourci: r, actifs: await raccourcis.actifs() });
    } catch (e) {
      if (e instanceof raccourcis.ErreurRaccourci) return res.status(400).json({ erreur: e.message });
      res.status(500).json({ erreur: e.message });
    }
  });

  api.delete("/raccourcis/:mot", async (req, res) => {
    const ok = await raccourcis.retirer(String(req.params.mot).toLowerCase());
    res.json({ ok, actifs: await raccourcis.actifs() });
  });

  api.get("/commandes", (req, res) => {
    res.json(evt.cmd.map(c => ({ nom: c.nom_cmd, classe: c.classe, desc: c.desc, alias: c.alias, react: c.react, usage: stats.parCommande[c.nom_cmd] || 0 })));
  });

  api.get("/rappels", async (req, res) => {
    const liste = await Rappel.findAll({ order: [["echeance", "ASC"]], limit: 100, raw: true });
    res.json(liste.map(r => ({ id: r.id, texte: r.texte, echeance: r.echeance, auteur: r.auteur.split("@")[0], groupe: r.jid.endsWith("@g.us") })));
  });

  api.delete("/rappels/:id", async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ erreur: "id invalide" });
    res.json({ ok: (await Rappel.destroy({ where: { id } })) > 0 });
  });

  api.get("/journal", (req, res) => res.json(runtime.logs.slice(-100).reverse()));

  api.post("/actions/sauvegarde", async (req, res) => {
    if (!runtime.ovl?.user) return res.status(503).json({ erreur: "Bot non connecté" });
    if (!config.NUMERO_OWNER) return res.status(400).json({ erreur: "NUMERO_OWNER non défini" });
    try {
      const r = await envoyerSauvegarde(runtime.ovl);
      res.json({ ok: true, ...r });
    } catch (e) {
      res.status(500).json({ erreur: e.message });
    }
  });

  // Efface la session WhatsApp (clés + sauvegarde) puis redémarre : un nouveau code d'appairage sera généré.
  api.post("/actions/reinitialiser-whatsapp", async (req, res) => {
    const { DOSSIER } = require("./donnees");
    const fs = require("fs");
    try { fs.rmSync(path.join(DOSSIER, "auth", "principale"), { recursive: true, force: true }); } catch {}
    try { await require("../DataBase/auth_backup").deleteAuthBackup("principale"); } catch {}
    console.log("🧹 Session WhatsApp réinitialisée depuis l'application");
    res.json({ ok: true });
    setTimeout(() => process.exit(0), 800);
  });

  api.post("/actions/redemarrer", (req, res) => {
    console.log("♻️ Redémarrage demandé depuis l'application");
    res.json({ ok: true });
    setTimeout(() => process.exit(0), 800); // relancé par pm2 / Docker / l'hébergeur
  });

  api.use((req, res) => res.status(404).json({ erreur: "Route inconnue" }));
  app.use("/api", api);
}

module.exports = { monterApi, REGLAGES };
