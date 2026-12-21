// Authentification de l'application KAIRO Control (/app) et de son API (/api).
//
//  - mot de passe DASHBOARD_PASSWORD (12 caractères min.), comparé en temps constant ;
//  - anti-brute-force : 5 échecs par IP -> blocage 15 min ;
//  - session aléatoire 256 bits, cookie HttpOnly + SameSite=Strict (+ Secure en HTTPS), 12 h ;
//  - toute requête qui modifie quelque chose exige l'en-tête X-Kairo-CSRF (jeton de session)
//    et une origine identique : une page tierce ne peut ni lire ni forger ces requêtes.
const crypto = require("crypto");
const config = require("../set");

const DUREE_SESSION = 12 * 3600 * 1000;
const sessions = new Map(); // token -> { expire, csrf }
const echecs = new Map(); // ip -> { n, jusqua }

const sha = s => crypto.createHash("sha256").update(String(s)).digest();
const egal = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const actif = () => Boolean(config.DASHBOARD_PASSWORD && config.DASHBOARD_PASSWORD.length >= 12);

function lireCookie(req) {
  const m = (req.headers.cookie || "").match(/(?:^|;\s*)kairo_sess=([a-f0-9]{64})/);
  return m ? m[1] : null;
}

function session(req) {
  const token = lireCookie(req);
  const s = token && sessions.get(token);
  if (!s || s.expire < Date.now()) {
    if (token) sessions.delete(token);
    return null;
  }
  return { token, ...s };
}

function memeOrigine(req) {
  const origin = req.headers.origin;
  if (!origin) return req.method === "GET";
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

const ipDe = req => req.ip || req.socket.remoteAddress || "inconnue";

function connexion(req, res) {
  if (!actif()) return res.status(503).json({ erreur: "Application désactivée : définissez DASHBOARD_PASSWORD (12 caractères minimum)." });
  const ip = ipDe(req);
  const e = echecs.get(ip);
  if (e && e.jusqua > Date.now()) {
    return res.status(429).json({ erreur: "Trop de tentatives. Réessayez dans " + Math.ceil((e.jusqua - Date.now()) / 60000) + " min." });
  }
  if (!memeOrigine(req)) return res.status(403).json({ erreur: "Origine refusée" });
  if (!egal(req.body?.password || "", config.DASHBOARD_PASSWORD)) {
    const expire = e && e.jusqua && e.jusqua < Date.now();
    const n = (expire ? 0 : e?.n || 0) + 1;
    echecs.set(ip, { n, jusqua: n >= 5 ? Date.now() + 15 * 60000 : 0 });
    console.warn("⚠️ Échec de connexion à KAIRO Control depuis " + ip);
    return res.status(401).json({ erreur: "Mot de passe incorrect.", restants: Math.max(0, 5 - n) });
  }
  echecs.delete(ip);
  ouvrirSession(req, res, "mot de passe");
}

// Crée la session (cookie HttpOnly) après une authentification réussie (mot de passe ou empreinte).
function ouvrirSession(req, res, methode) {
  const token = crypto.randomBytes(32).toString("hex");
  const csrf = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { expire: Date.now() + DUREE_SESSION, csrf });
  res.set("Set-Cookie", "kairo_sess=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + DUREE_SESSION / 1000 + (req.secure ? "; Secure" : ""));
  console.log("🔓 Connexion à KAIRO Control (" + methode + ") depuis " + ipDe(req));
  res.json({ ok: true, csrf });
}

// Anti-brute-force partagé : renvoie un message si l'IP est bloquée, sinon null.
function bloquee(req) {
  const e = echecs.get(ipDe(req));
  return e && e.jusqua > Date.now() ? "Trop de tentatives. Réessayez dans " + Math.ceil((e.jusqua - Date.now()) / 60000) + " min." : null;
}
function noterEchec(req) {
  const ip = ipDe(req), e = echecs.get(ip);
  const n = (e && e.jusqua && e.jusqua < Date.now() ? 0 : e?.n || 0) + 1;
  echecs.set(ip, { n, jusqua: n >= 5 ? Date.now() + 15 * 60000 : 0 });
}

function deconnexion(req, res) {
  const s = session(req);
  if (s) sessions.delete(s.token);
  res.set("Set-Cookie", "kairo_sess=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
  res.json({ ok: true });
}

// Middleware : session obligatoire, + jeton CSRF et même origine pour toute méthode non-GET.
function exigerSession(req, res, next) {
  const s = session(req);
  if (!s) return res.status(401).json({ erreur: "Non connecté" });
  if (req.method !== "GET") {
    const jeton = req.get("X-Kairo-CSRF") || "";
    if (!memeOrigine(req) || !jeton || !egal(jeton, s.csrf)) return res.status(403).json({ erreur: "Jeton CSRF invalide" });
  }
  req.session = s;
  next();
}

setInterval(() => {
  const t = Date.now();
  for (const [k, v] of sessions) if (v.expire < t) sessions.delete(k);
  for (const [k, v] of echecs) if (v.jusqua && v.jusqua < t) echecs.delete(k);
}, 600000).unref();

module.exports = { actif, session, connexion, deconnexion, exigerSession, ouvrirSession, memeOrigine, bloquee, noterEchec };
