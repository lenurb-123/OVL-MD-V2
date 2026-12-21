// Dashboard d'administration protégé par mot de passe (/admin).
//
// Mesures de sécurité :
//  - désactivé si DASHBOARD_PASSWORD est absent ou fait moins de 12 caractères ;
//  - comparaison en temps constant (pas d'attaque temporelle) ;
//  - anti-brute-force : 5 échecs par IP -> blocage 15 min ;
//  - session aléatoire 256 bits, cookie HttpOnly + SameSite=Strict (+ Secure en HTTPS), expiration 12 h ;
//  - jeton anti-CSRF sur chaque formulaire + vérification de l'en-tête Origin ;
//  - CSP stricte avec nonce, toutes les données affichées sont échappées (anti-XSS).
const crypto = require("crypto");
const express = require("express");
const config = require("../set");
const { stats } = require("./stats");

const DUREE_SESSION = 12 * 3600 * 1000;
const sessions = new Map(); // token -> { expire, csrf }
const echecs = new Map(); // ip -> { n, jusqua }

const sha = s => crypto.createHash("sha256").update(String(s)).digest();
const echapper = s => String(s ?? "").replace(/[&<>"'`]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
const lireCookie = (req, nom) => {
  const m = (req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + nom + "=([a-f0-9]{64})"));
  return m ? m[1] : null;
};
const duree = ms => {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 86400) + "j " + Math.floor((s % 86400) / 3600) + "h " + Math.floor((s % 3600) / 60) + "min";
};

function page(res, titre, corps) {
  const nonce = crypto.randomBytes(16).toString("base64");
  res.set({
    "Content-Security-Policy": "default-src 'none'; style-src 'nonce-" + nonce + "'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex"
  });
  res.type("html").send(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${echapper(titre)}</title>
<style nonce="${nonce}">
body{margin:0;background:#0f1115;color:#e6e6e6;font-family:system-ui,Arial,sans-serif}
main{max-width:960px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 16px} h2{font-size:15px;color:#9aa4b2;text-transform:uppercase;letter-spacing:.05em;margin:24px 0 8px}
.grille{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.carte{background:#181b22;border:1px solid #262b36;border-radius:10px;padding:14px}
.val{font-size:24px;font-weight:600;margin-top:4px} .lib{font-size:12px;color:#9aa4b2}
table{width:100%;border-collapse:collapse;background:#181b22;border-radius:10px;overflow:hidden}
td,th{padding:8px 12px;border-bottom:1px solid #262b36;text-align:left;font-size:14px}
.ok{color:#4ade80}.ko{color:#f87171}.code{font-size:32px;letter-spacing:.15em;font-family:monospace;color:#facc15}
input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #333a48;background:#11141a;color:#e6e6e6}
button{background:#2563eb;border-color:#2563eb;cursor:pointer} .barre{display:flex;justify-content:space-between;align-items:center}
.erreur{color:#f87171;margin:8px 0}
</style></head><body><main>${corps}</main></body></html>`);
}

function ipDe(req) {
  return req.ip || req.socket.remoteAddress || "inconnue";
}

function originValide(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // certains navigateurs ne l'envoient pas en same-origin ; le jeton CSRF reste requis
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function session(req) {
  const token = lireCookie(req, "ovl_sess");
  const s = token && sessions.get(token);
  if (!s || s.expire < Date.now()) {
    if (token) sessions.delete(token);
    return null;
  }
  return { token, ...s };
}

function pageConnexion(res, erreur = "") {
  page(res, "Connexion : OVL-MD-V2", `
<h1>🔐 OVL-MD-V2 : administration</h1>
${erreur ? `<p class="erreur">${echapper(erreur)}</p>` : ""}
<form method="post" action="/admin/login">
  <input type="password" name="password" placeholder="Mot de passe" autocomplete="current-password" required autofocus>
  <button type="submit">Se connecter</button>
</form>`);
}

function monterDashboard(app) {
  if (!config.DASHBOARD_PASSWORD || config.DASHBOARD_PASSWORD.length < 12) {
    app.all(/^\/admin(\/.*)?$/, (req, res) => res.status(404).send("Dashboard désactivé (définissez DASHBOARD_PASSWORD, 12 caractères minimum)."));
    return;
  }
  const hashAttendu = sha(config.DASHBOARD_PASSWORD);
  const formulaire = express.urlencoded({ extended: false, limit: "2kb" });

  app.get("/admin", (req, res) => {
    const s = session(req);
    if (!s) return pageConnexion(res);
    const mem = process.memoryUsage();
    const top = Object.entries(stats.parCommande).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const coupures = stats.deconnexions.slice(-10).reverse();
    page(res, "Dashboard : OVL-MD-V2", `
<div class="barre"><h1>🤖 ${echapper(config.NOM_BOT)}</h1>
<form method="post" action="/admin/logout"><input type="hidden" name="csrf" value="${s.csrf}"><button type="submit">Déconnexion</button></form></div>
${!stats.connecte && stats.pairingCode ? `<div class="carte"><div class="lib">Code d'appairage (WhatsApp ➜ Appareils connectés ➜ Connecter avec un numéro)</div><div class="code">${echapper(stats.pairingCode)}</div></div>` : ""}
<div class="grille">
  <div class="carte"><div class="lib">État WhatsApp</div><div class="val ${stats.connecte ? "ok" : "ko"}">${stats.connecte ? "Connecté" : "Déconnecté"}</div></div>
  <div class="carte"><div class="lib">En ligne depuis</div><div class="val">${duree(Date.now() - stats.demarrage)}</div></div>
  <div class="carte"><div class="lib">Messages reçus</div><div class="val">${stats.messages}</div></div>
  <div class="carte"><div class="lib">Commandes exécutées</div><div class="val">${stats.commandes}</div></div>
  <div class="carte"><div class="lib">Mémoire (RSS)</div><div class="val">${Math.round(mem.rss / 1048576)} Mo</div></div>
</div>
<h2>Configuration</h2>
<table>
  <tr><td>Mode</td><td>${echapper(config.MODE)}</td></tr><tr><td>Préfixe</td><td>${echapper(config.PREFIXE)}</td></tr>
  <tr><td>Base de données</td><td>${config.DATABASE ? "PostgreSQL" : "SQLite (local)"}</td></tr>
  <tr><td>Eval/shell</td><td>${config.ENABLE_EVAL ? "⚠️ activé" : "désactivé"}</td></tr>
  <tr><td>Plugins</td><td>${config.ENABLE_PLUGINS ? "⚠️ activés" : "désactivés"}</td></tr>
  <tr><td>Assistant IA</td><td>${process.env.ANTHROPIC_API_KEY ? echapper(config.AI_MODEL) + " (" + echapper(config.AI_ACCESS) + ")" : "non configuré"}</td></tr>
  <tr><td>Sauvegarde auto</td><td>${config.BACKUP_INTERVAL_H ? "toutes les " + config.BACKUP_INTERVAL_H + " h" : "désactivée"}</td></tr>
</table>
<h2>Commandes les plus utilisées</h2>
<table>${top.length ? top.map(([n, c]) => `<tr><td>${echapper(config.PREFIXE + n)}</td><td>${c}</td></tr>`).join("") : "<tr><td>Aucune commande pour l'instant</td></tr>"}</table>
<h2>Dernières coupures</h2>
<table>${coupures.length ? coupures.map(c => `<tr><td>${new Date(c.debut).toLocaleString("fr-FR")}</td><td>${c.fin ? duree(c.fin - c.debut) : "en cours"}</td><td>code ${echapper(c.code)}</td></tr>`).join("") : "<tr><td>Aucune coupure 🎉</td></tr>"}</table>`);
  });

  app.post("/admin/login", formulaire, (req, res) => {
    const ip = ipDe(req);
    const e = echecs.get(ip);
    if (e && e.jusqua > Date.now()) {
      return res.status(429), pageConnexion(res, "Trop de tentatives. Réessayez dans " + Math.ceil((e.jusqua - Date.now()) / 60000) + " min.");
    }
    if (!originValide(req)) return res.status(403).send("Origine refusée");
    const ok = crypto.timingSafeEqual(sha(req.body?.password || ""), hashAttendu);
    if (!ok) {
      const expire = e && e.jusqua && e.jusqua < Date.now(); // blocage précédent terminé -> on repart de zéro
      const n = (expire ? 0 : e?.n || 0) + 1;
      echecs.set(ip, { n, jusqua: n >= 5 ? Date.now() + 15 * 60000 : 0 });
      console.warn("⚠️ Échec de connexion au dashboard depuis " + ip);
      return res.status(401), pageConnexion(res, "Mot de passe incorrect.");
    }
    echecs.delete(ip);
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { expire: Date.now() + DUREE_SESSION, csrf: crypto.randomBytes(32).toString("hex") });
    const secure = req.secure ? "; Secure" : "";
    res.set("Set-Cookie", "ovl_sess=" + token + "; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=" + DUREE_SESSION / 1000 + secure);
    res.redirect(303, "/admin");
  });

  app.post("/admin/logout", formulaire, (req, res) => {
    const s = session(req);
    if (s && originValide(req) && req.body?.csrf && crypto.timingSafeEqual(sha(req.body.csrf), sha(s.csrf))) {
      sessions.delete(s.token);
    }
    res.set("Set-Cookie", "ovl_sess=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0");
    res.redirect(303, "/admin");
  });

  // Nettoyage périodique des sessions et compteurs expirés
  setInterval(() => {
    const t = Date.now();
    for (const [k, v] of sessions) if (v.expire < t) sessions.delete(k);
    for (const [k, v] of echecs) if (v.jusqua && v.jusqua < t) echecs.delete(k);
  }, 600000).unref();
}

module.exports = { monterDashboard, echapper };
