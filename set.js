const dotenv = require("dotenv");
dotenv.config({ override: true });
// Réglages modifiés depuis l'application, conservés sur le disque persistant (ex. volume Railway).
const { FICHIER_ENV, persistant } = require("./lib/donnees");
if (persistant) dotenv.config({ path: FICHIER_ENV, override: true });

const bool = (v, def = false) => {
  if (v === undefined || v === "") return def;
  return ["1", "true", "oui", "yes", "on"].includes(String(v).toLowerCase());
};

// Numéro(s) au format international sans "+" ni espaces : 229XXXXXXXX
const cleanNum = (n) => String(n || "").replace(/[^0-9]/g, "");

const NUMERO_OWNER = cleanNum(process.env.NUMERO_OWNER);

module.exports = {
  PREFIXE: process.env.PREFIXE ?? ".",
  NOM_OWNER: process.env.NOM_OWNER || "Owner",
  NUMERO_OWNER,
  // Propriétaires supplémentaires (séparés par des virgules). Aucun numéro n'est codé en dur.
  OWNERS: [NUMERO_OWNER, ...String(process.env.OWNERS || "").split(",").map(cleanNum)].filter(Boolean),
  MODE: process.env.MODE || "private",
  // "local" (par défaut) = connexion par code d'appairage, session stockée chez vous.
  // "Ovl-MD_xxx_SESSION-ID" = ancienne méthode via le serveur tiers ovl-web.koyeb.app.
  SESSION_ID: process.env.SESSION_ID || "local",
  STICKER_PACK_NAME: process.env.STICKER_PACK_NAME || "KAIRO",
  STICKER_AUTHOR_NAME: process.env.STICKER_AUTHOR_NAME || "KAIRO",
  DATABASE: process.env.DATABASE,
  NOM_BOT: process.env.NOM_BOT || "KAIRO",
  // Liens des groupes de support (commande .support), séparés par des virgules
  SUPPORT_LINKS: String(process.env.SUPPORT_LINKS || "").split(",").map(s => s.trim()).filter(Boolean),
  // Dépôt utilisé par .update / .checkupdate
  REPO_URL: process.env.REPO_URL || "https://github.com/lenurb-123/KAIRO",

  // --- Sécurité ---
  // Active les préfixes "$" (shell) et ">" (eval JS) pour le propriétaire principal uniquement.
  ENABLE_EVAL: bool(process.env.ENABLE_EVAL, false),
  // Autorise .pginstall (télécharge et exécute du code distant).
  ENABLE_PLUGINS: bool(process.env.ENABLE_PLUGINS, false),
  // Journalise le contenu des messages dans la console (désactivé : vie privée).
  LOG_MESSAGES: bool(process.env.LOG_MESSAGES, false),
  // Ping HTTP de soi-même pour éviter la mise en veille (interdit par les CGU de certains hébergeurs).
  SELF_PING: bool(process.env.SELF_PING, false),
  // Accepte le certificat TLS de PostgreSQL sans vérification (nécessaire sur certains hébergeurs).
  DB_SSL_INSECURE: bool(process.env.DB_SSL_INSECURE, true),
  // Délai avant connexion (secondes), utile lors d'un redéploiement pour éviter 2 instances simultanées.
  START_DELAY: Number(process.env.START_DELAY ?? 10),
  // Rate-limit : nombre max de commandes par utilisateur et par minute (0 = illimité).
  CMD_RATE_LIMIT: Number(process.env.CMD_RATE_LIMIT ?? 15),

  // --- Assistant IA (.ia) — nécessite ANTHROPIC_API_KEY ---
  AI_MODEL: process.env.AI_MODEL || "claude-opus-5-5",
  AI_EFFORT: process.env.AI_EFFORT || "low", // low | medium | high : plus haut = plus réfléchi mais plus cher
  AI_ACCESS: process.env.AI_ACCESS || "premium", // "premium" (owner/sudo) ou "all"

  // --- Dashboard web ---
  DASHBOARD_PASSWORD: process.env.DASHBOARD_PASSWORD || "",

  // --- Modération / sauvegardes ---
  BACKUP_INTERVAL_H: Number(process.env.BACKUP_INTERVAL_H ?? 24), // 0 = désactivé
};
