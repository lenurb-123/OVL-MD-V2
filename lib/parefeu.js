// Pare-feu sortant de KAIRO : le bot ne peut joindre QUE les services listés ici.
//
// Pourquoi : l'original envoyait les messages, médias et liens des utilisateurs à des dizaines
// d'API inconnues (téléchargeurs, effets d'image, hébergeurs de fichiers…). Leurs exploitants
// pouvaient tout lire et tout garder. Ici, toute connexion HTTP(S) vers un autre hôte est refusée
// au niveau de Node (http, https, fetch), quelle que soit la bibliothèque qui la fait.
//
// Les commandes qui dépendent d'un service bloqué sont retirées du menu au démarrage
// (voir commandeAutorisee). Pour réactiver un service précis :
//   HOTES_AUTORISES=api.openweathermap.org,fr.wiktionary.org
// Pour revenir au comportement d'origine (déconseillé) : SERVICES_TIERS=autorises
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

// Indispensables au fonctionnement.
const HOTES_SYSTEME = [
  "whatsapp.net", // connexion WhatsApp, médias, photos de profil
  "whatsapp.com",
  "api.anthropic.com", // .ia et chatbot
  "github.com", // .update / .repo (votre dépôt)
  "api.github.com",
  "codeload.github.com",
  "raw.githubusercontent.com", // numéro de version WhatsApp à jour (Baileys), lecture seule
  // Lecture seule d'images fixes (menu, thèmes, bienvenue) : aucune donnée utilisateur n'est envoyée.
  // Les ENVOIS vers catbox (catbox.moe/user/api.php) restent bloqués.
  "files.catbox.moe"
];

const actif = () => String(process.env.SERVICES_TIERS || "").toLowerCase() !== "autorises";
const hotesSupp = () => String(process.env.HOTES_AUTORISES || "").split(",").map(h => h.trim().toLowerCase()).filter(Boolean);
const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function hoteAutorise(hote) {
  if (!actif()) return true;
  hote = String(hote || "").toLowerCase().replace(/\.$/, "");
  if (!hote || LOCAL.has(hote)) return true;
  return [...HOTES_SYSTEME, ...hotesSupp()].some(h => hote === h || hote.endsWith("." + h));
}

class ServiceTiersBloque extends Error {
  constructor(hote) {
    super("🔒 Service tiers bloqué : " + hote + " (ajoutez-le à HOTES_AUTORISES pour l'autoriser)");
    this.name = "ServiceTiersBloque";
    this.code = "KAIRO_TIERS_BLOQUE";
    this.hote = hote;
  }
}

function hoteDe(args) {
  const [a, b] = args;
  let opts = {};
  if (typeof a === "string") {
    try { return { hote: new URL(a).hostname, opts: typeof b === "object" && b ? b : {} }; } catch { return { hote: "", opts: {} }; }
  }
  if (a instanceof URL) return { hote: a.hostname, opts: typeof b === "object" && b ? b : {} };
  opts = a || {};
  return { hote: opts.hostname || String(opts.host || "").replace(/:\d+$/, ""), opts };
}

const journalises = new Set();
function verifier(args) {
  const { hote, opts } = hoteDe(args);
  // Requêtes de .audit/.ssl : demandées explicitement par le propriétaire et protégées contre le SSRF.
  if (opts.lookup && opts.lookup.kairoAudit === true) return;
  if (hoteAutorise(hote)) return;
  if (!journalises.has(hote)) {
    journalises.add(hote);
    console.warn("🔒 Connexion bloquée vers le service tiers " + hote);
  }
  throw new ServiceTiersBloque(hote);
}

let installe = false;
function installer() {
  if (installe) return;
  installe = true;
  for (const mod of [http, https]) {
    const request = mod.request, get = mod.get;
    mod.request = function (...args) { verifier(args); return request.apply(this, args); };
    mod.get = function (...args) { verifier(args); return get.apply(this, args); };
  }
  if (typeof globalThis.fetch === "function") {
    const fetchOrig = globalThis.fetch;
    globalThis.fetch = function (entree, init) {
      try {
        const url = typeof entree === "string" || entree instanceof URL ? new URL(entree) : new URL(entree.url);
        if (!hoteAutorise(url.hostname)) {
          if (!journalises.has(url.hostname)) { journalises.add(url.hostname); console.warn("🔒 Connexion bloquée vers le service tiers " + url.hostname); }
          return Promise.reject(new ServiceTiersBloque(url.hostname));
        }
      } catch (e) {
        if (e instanceof ServiceTiersBloque) return Promise.reject(e);
      }
      return fetchOrig.call(this, entree, init);
    };
  }
}

// --- Retrait des commandes qui dépendent d'un service bloqué -------------------------------
// On lit le fichier de la commande : URL écrites dans la commande elle-même, ou dans une
// fonction utilitaire du même fichier qu'elle appelle.
const RE_URL = /https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi;
const cacheFichiers = new Map();

function analyserFichier(fichier) {
  if (cacheFichiers.has(fichier)) return cacheFichiers.get(fichier);
  let src = "";
  try { src = fs.readFileSync(fichier, "utf8"); } catch {}
  // Fonctions/constantes de premier niveau qui contiennent des URL.
  const utilitaires = [];
  // Chaque définition de premier niveau s'arrête à la suivante, ou au prochain appel ovlcmd(.
  const re = /^(?:async\s+)?function\s+([\w$]+)|^(?:const|let|var)\s+([\w$]+)\s*=|^(?:ovlcmd|module\.exports)\b/gm;
  const debuts = [];
  let m;
  while ((m = re.exec(src))) debuts.push({ nom: m[1] || m[2] || null, i: m.index });
  debuts.forEach((d, k) => {
    if (!d.nom) return;
    const corps = src.slice(d.i, debuts[k + 1]?.i ?? src.length);
    if (/^(?:const|let|var)\s+[\w$]+\s*=\s*ovlcmd\s*\(/.test(corps)) return;
    const hotes = [...corps.matchAll(RE_URL)].map(x => x[1].toLowerCase());
    if (hotes.length) utilitaires.push({ nom: d.nom, hotes });
  });
  // Modules locaux importés (ex. lib/dl.js, lib/textmaker.js) : leurs URL sont attribuées
  // aux noms importés.
  const reReq = /(?:const|let|var)\s+(\{[^}]*\}|[\w$]+)\s*=\s*require\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
  while ((m = reReq.exec(src))) {
    let cible;
    try { cible = require.resolve(path.resolve(path.dirname(fichier), m[2])); } catch { continue; }
    let srcMod = "";
    try { srcMod = fs.readFileSync(cible, "utf8"); } catch { continue; }
    const hotes = [...new Set([...srcMod.matchAll(RE_URL)].map(x => x[1].toLowerCase()))];
    if (!hotes.length) continue;
    const noms = m[1].startsWith("{") ? m[1].slice(1, -1).split(",").map(x => x.split(":").pop().trim()).filter(Boolean) : [m[1]];
    noms.forEach(nom => utilitaires.push({ nom, hotes }));
  }
  const res = { utilitaires };
  cacheFichiers.set(fichier, res);
  return res;
}

// Commandes enregistrées en boucle à partir d'une table d'URL : impossible à déduire du code
// de la commande, on les déclare ici.
const FICHIERS_TIERS = { "Reaction.js": ["api.waifu.pics"], "Logo.js": ["en.ephoto360.com"] };

function hotesDeCommande(fonction, fichier) {
  const code = String(fonction);
  const hotes = new Set([...code.matchAll(RE_URL)].map(x => x[1].toLowerCase()));
  if (fichier) {
    for (const u of analyserFichier(fichier).utilitaires) {
      if (new RegExp("\\b" + u.nom.replace(/\$/g, "\\$") + "\\b").test(code)) u.hotes.forEach(h => hotes.add(h));
    }
  }
  return [...hotes];
}

// Hôtes qui figurent dans le code sans être contactés (exemples, motifs de détection de liens…).
const HOTES_TEXTE = ["exemple.com", "example.com", "chat.whatsapp.com", "youtube.com", "youtu.be", "www.youtube.com", "twitter.com", "x.com",
  "www.instagram.com", "instagram.com", "www.facebook.com", "facebook.com", "fb.watch", "tiktok.com", "vm.tiktok.com", "github.com"];

function commandeAutorisee(fonction, fichier) {
  if (!actif()) return { ok: true };
  const hotes = hotesDeCommande(fonction, fichier);
  if (fichier) hotes.push(...(FICHIERS_TIERS[path.basename(fichier)] || []));
  const bloques = [...new Set(hotes)].filter(h => !HOTES_TEXTE.includes(h) && !hoteAutorise(h));
  return bloques.length ? { ok: false, bloques } : { ok: true };
}

const retirees = [];
function fichierAppelant() {
  const lignes = String(new Error().stack).split("\n").slice(2);
  for (const l of lignes) {
    const m = l.match(/\(?((?:[A-Za-z]:)?[^():]+\.js):\d+:\d+\)?$/);
    if (m && !m[1].includes(path.join("lib", "ovlcmd.js")) && !m[1].includes("node:")) return m[1].replace(/^.*?\(/, "").trim();
  }
  return null;
}

module.exports = { installer, hoteAutorise, commandeAutorisee, fichierAppelant, retirees, ServiceTiersBloque, HOTES_SYSTEME };
