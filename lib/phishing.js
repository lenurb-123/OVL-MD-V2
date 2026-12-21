// Détection heuristique de liens de phishing / arnaques dans les messages.
// Analyse uniquement le texte : aucun lien n'est ouvert (pas de risque SSRF).
const net = require("net");

const MARQUES = {
  whatsapp: ["whatsapp.com", "whatsapp.net", "wa.me"],
  facebook: ["facebook.com", "fb.com", "fb.me", "meta.com"],
  instagram: ["instagram.com"],
  paypal: ["paypal.com", "paypal.me"],
  google: ["google.com", "youtube.com", "youtu.be", "goo.gl", "google.fr"],
  apple: ["apple.com", "icloud.com"],
  microsoft: ["microsoft.com", "live.com", "outlook.com", "office.com"],
  netflix: ["netflix.com"],
  tiktok: ["tiktok.com"],
  orange: ["orange.com", "orange.fr", "orange.ci", "orange.sn", "orange.cm"],
  mtn: ["mtn.com", "mtn.bj", "mtn.ci", "mtn.cm", "mtnonline.com"],
  moov: ["moov-africa.bj", "moov-africa.ci", "moov-africa.tg"],
  wave: ["wave.com"],
  binance: ["binance.com"]
};
const RACCOURCISSEURS = ["bit.ly", "tinyurl.com", "t.co", "cutt.ly", "is.gd", "rb.gy", "shorturl.at", "ow.ly", "rebrand.ly", "s.id", "t.ly", "tiny.cc", "v.gd"];
const TLD_RISQUE = ["zip", "mov", "xyz", "top", "click", "country", "gq", "tk", "ml", "cf", "ga", "buzz", "rest", "icu", "cam", "work", "sbs", "cfd", "lol"];
const MOTS_APPAT = [
  /gagn(é|e|er|ez)\b/i, /gratuit/i, /cadeau/i, /f[ée]licitations/i, /airtime/i, /cr[ée]dit offert/i,
  /v[ée]rifi(ez|er) (votre|ton) compte/i, /compte (sera )?(suspendu|bloqu)/i, /cliquez? (vite|ici|maintenant)/i,
  /offre limit[ée]e/i, /\b(1|un) ?(million|milliard)/i, /investiss.*(doubl|gain)/i, /free (data|internet|gift)/i,
  /(send|envoie|donne)[- ]?(moi|me)? (le|ton|the|your)? ?code/i
];

const RE_URL = /\b((?:https?:\/\/|www\.)[^\s<>"']+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}\/[^\s<>"']*)/gi;

function extraireUrls(texte) {
  return [...String(texte || "").matchAll(RE_URL)].map(m => m[1].replace(/[),.;!?]+$/, ""));
}

const domaineOfficiel = (hote, domaines) => domaines.some(d => hote === d || hote.endsWith("." + d));

function analyserUrl(brut) {
  const raisons = [];
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(brut) ? brut : "http://" + brut);
  } catch {
    return { url: brut, score: 0, raisons };
  }
  const hote = url.hostname.toLowerCase();
  let score = 0;
  if (url.username || brut.includes("@")) { score += 3; raisons.push("« @ » dans l'URL (masque la vraie destination)"); }
  if (net.isIP(hote.replace(/^\[|\]$/g, ""))) { score += 3; raisons.push("adresse IP au lieu d'un nom de domaine"); }
  if (hote.split(".").some(p => p.startsWith("xn--"))) { score += 3; raisons.push("domaine punycode (homoglyphes possibles)"); }
  if (/[^\x00-\x7f]/.test(brut.split("/")[2] || brut)) { score += 3; raisons.push("caractères non latins dans le domaine"); }
  if (RACCOURCISSEURS.includes(hote)) { score += 2; raisons.push("lien raccourci (destination cachée)"); }
  const tld = hote.split(".").pop();
  if (TLD_RISQUE.includes(tld)) { score += 2; raisons.push("extension ." + tld + " très utilisée pour les arnaques"); }
  if (hote.split(".").length > 4) { score += 1; raisons.push("trop de sous-domaines"); }
  if ((hote.match(/-/g) || []).length >= 3) { score += 1; raisons.push("nombreux tirets dans le domaine"); }
  for (const [marque, officiels] of Object.entries(MARQUES)) {
    if (hote.replace(/[^a-z]/g, "").includes(marque) && !domaineOfficiel(hote, officiels)) {
      score += 4;
      raisons.push("imite « " + marque + " » sans être un domaine officiel");
      break;
    }
  }
  if (/(login|signin|verify|verification|secure|account|update|wallet|bonus|gift)/i.test(url.pathname + hote) && score > 0) {
    score += 1;
    raisons.push("mots-clés de connexion/vérification");
  }
  return { url: brut, hote, score, raisons };
}

/** Retourne { suspect, score, details } pour un message. Seuil par défaut : 4. */
function analyserMessage(texte, seuil = 4) {
  const urls = extraireUrls(texte).map(analyserUrl);
  const appats = MOTS_APPAT.filter(r => r.test(texte)).length;
  const scoreUrls = urls.reduce((m, u) => Math.max(m, u.score), 0);
  // Les mots d'appât n'aggravent le score que s'il y a un lien (ou une demande de code).
  const demandeCode = /(send|envoie|donne)[- ]?(moi|me)? (le|ton|the|your)? ?code/i.test(texte);
  const score = scoreUrls + (urls.length || demandeCode ? Math.min(appats, 3) * 1.5 : 0) + (demandeCode ? 3 : 0);
  return {
    suspect: score >= seuil,
    score,
    details: [...urls.filter(u => u.score > 0).flatMap(u => u.raisons.map(r => u.hote + " : " + r)), ...(appats ? [appats + " formule(s) d'appât"] : [])]
  };
}

module.exports = { extraireUrls, analyserUrl, analyserMessage };
