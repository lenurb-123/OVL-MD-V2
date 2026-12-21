// Vues uniques : quand on répond à une vue unique, WhatsApp retire du message CITÉ les
// informations de téléchargement (directPath / url). On mémorise donc chaque vue unique dès sa
// réception (clés de déchiffrement + chemin du média, quelques centaines d'octets), puis
// .vv / .vv2 la retrouvent grâce à l'identifiant du message cité (contextInfo.stanzaId).
const fs = require("fs");
const path = require("path");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const { DOSSIER } = require("./donnees");
const { getMessage } = require("./store");

const FICHIER = path.join(DOSSIER, "vues_uniques.json");
const MAX = 300;
const DUREE = 14 * 24 * 3600 * 1000; // WhatsApp garde les médias environ 2 semaines
const TYPES = { imageMessage: "image", videoMessage: "video", audioMessage: "audio" };
const CHAMPS_OCTETS = ["mediaKey", "fileEncSha256", "fileSha256", "jpegThumbnail"];

let cache = {};
try { cache = JSON.parse(fs.readFileSync(FICHIER, "utf8")) || {}; } catch {}
let tEcriture = null;
function sauver() {
  clearTimeout(tEcriture);
  tEcriture = setTimeout(() => {
    const cles = Object.keys(cache).sort((a, b) => cache[b].t - cache[a].t);
    for (const k of cles.slice(MAX)) delete cache[k];
    for (const k of cles) if (Date.now() - cache[k].t > DUREE) delete cache[k];
    try { fs.writeFileSync(FICHIER, JSON.stringify(cache)); } catch (e) { console.error("Vues uniques (sauvegarde) :", e.message); }
  }, 1500);
}

// Octets sérialisés de façons diverses (Buffer JSON, objet {0:..}, base64) -> Buffer
function versOctets(v) {
  if (!v) return v;
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v);
  if (typeof v === "string") return Buffer.from(v, "base64");
  if (v.type === "Buffer" && Array.isArray(v.data)) return Buffer.from(v.data);
  if (typeof v === "object") return Buffer.from(Object.keys(v).sort((a, b) => a - b).map(k => v[k]));
  return v;
}

// Déballe les enveloppes (éphémère, vue unique v1/v2/extension) et renvoie le média.
function extraire(message) {
  let m = message, vueUnique = false;
  for (let i = 0; i < 6 && m; i++) {
    if (m.ephemeralMessage) { m = m.ephemeralMessage.message; continue; }
    const env = ["viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension"].find(k => m[k]);
    if (env) { vueUnique = true; m = m[env].message; continue; }
    break;
  }
  if (!m) return null;
  const cle = Object.keys(TYPES).find(k => m[k]);
  if (!cle) return null;
  const noeud = m[cle];
  return { type: TYPES[cle], noeud, vueUnique: vueUnique || noeud.viewOnce === true };
}

const telechargeable = n => Boolean(n && n.mediaKey && (n.directPath || n.url));

function serialiser(noeud) {
  const copie = { ...noeud };
  for (const k of CHAMPS_OCTETS) if (copie[k]) copie[k] = versOctets(copie[k]).toString("base64");
  delete copie.jpegThumbnail;
  delete copie.contextInfo;
  return copie;
}
function deserialiser(noeud) {
  const copie = { ...noeud };
  for (const k of CHAMPS_OCTETS) if (copie[k]) copie[k] = versOctets(copie[k]);
  return copie;
}

// Appelé pour chaque message reçu.
function memoriser(ms) {
  try {
    const x = extraire(ms?.message);
    if (!x || !x.vueUnique || !ms.key?.id) return;
    const ok = telechargeable(x.noeud);
    console.log("👁️ Vue unique reçue (" + x.type + ") · média " + (ok ? "récupérable" : "non transmis par WhatsApp"));
    if (!ok) return;
    cache[ms.key.id] = { t: Date.now(), type: x.type, noeud: serialiser(x.noeud) };
    sauver();
  } catch (e) {
    console.error("Vues uniques (mémorisation) :", e.message);
  }
}

// Retrouve la vue unique à laquelle on répond. Renvoie { type, noeud } ou { erreur }.
function retrouver(contextInfo, cite) {
  const id = contextInfo?.stanzaId;
  if (id && cache[id]) return { type: cache[id].type, noeud: deserialiser(cache[id].noeud) };
  if (id) {
    const brut = getMessage(id);
    const x = brut && extraire(brut.message);
    if (x && telechargeable(x.noeud)) return { type: x.type, noeud: deserialiser(x.noeud) };
  }
  const q = extraire(cite);
  if (!q) return { erreur: "Répondez à une photo, une vidéo ou un audio en vue unique." };
  if (!q.vueUnique) return { erreur: "Ce message n'est pas en vue unique." };
  if (telechargeable(q.noeud)) return { type: q.type, noeud: deserialiser(q.noeud) };
  return { erreur: "👁️ Impossible de récupérer cette vue unique : WhatsApp n'envoie pas le contenu des vues uniques aux appareils connectés (le bot en est un, comme WhatsApp Web). C'est une protection de WhatsApp, aucun bot ne peut la contourner. Seul un ancien message reçu avec son média reste récupérable." };
}

async function telecharger({ type, noeud }) {
  const flux = await downloadContentFromMessage(noeud, type);
  const morceaux = [];
  for await (const m of flux) morceaux.push(m);
  return Buffer.concat(morceaux);
}

// Envoie le média récupéré vers `destination` (la discussion pour .vv, vous-même pour .vv2).
async function renvoyer(ovl, destination, media, quoted) {
  const tampon = await telecharger(media);
  const legende = media.noeud.caption || "";
  if (media.type === "image") return ovl.sendMessage(destination, { image: tampon, caption: legende }, { quoted });
  if (media.type === "video") return ovl.sendMessage(destination, { video: tampon, caption: legende }, { quoted });
  return ovl.sendMessage(destination, { audio: tampon, mimetype: media.noeud.mimetype || "audio/mp4", ptt: Boolean(media.noeud.ptt) }, { quoted });
}

module.exports = { memoriser, retrouver, renvoyer, extraire, versOctets };
