// Mots de remplacement temporaires : pendant une durée choisie, un mot (ex. « ok ») déclenche une
// commande (ex. .vv) à sa place, et la commande d'origine est mise en pause. À l'échéance, tout
// revient à la normale automatiquement (les entrées expirées sont simplement ignorées puis purgées).
const evt = require("./ovlcmd");
const { lireOption, ecrireOption } = require("../DataBase/automatisations");

const CLE = "raccourcis";
const RE_MOT = /^[\p{L}\p{N}\p{Extended_Pictographic}\u200d\ufe0f_-]{1,20}$/u;
const MAX_MINUTES = 7 * 24 * 60;

class ErreurRaccourci extends Error {}

async function actifs() {
  const liste = await lireOption(CLE, []);
  const maintenant = Date.now();
  return (Array.isArray(liste) ? liste : []).filter(r => r && r.fin > maintenant);
}

const trouverCommande = nom => evt.cmd.find(c => c.nom_cmd === nom || c.alias?.includes(nom));

async function ajouter({ cmd, mot, minutes, sansPrefixe }) {
  const commande = typeof cmd === "string" ? evt.cmd.find(c => c.nom_cmd === cmd) : null;
  if (!commande) throw new ErreurRaccourci("Commande inconnue");
  const m = typeof mot === "string" ? mot.trim().toLowerCase() : "";
  if (!RE_MOT.test(m)) throw new ErreurRaccourci("Mot invalide : 1 à 20 caractères, sans espace");
  if (trouverCommande(m)) throw new ErreurRaccourci("« " + m + " » est déjà une commande du bot");
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) throw new ErreurRaccourci("Durée invalide (1 min à 7 jours)");
  if (typeof sansPrefixe !== "boolean") throw new ErreurRaccourci("Option « sans préfixe » invalide");
  // Un seul remplacement par commande : le nouveau remplace l'ancien.
  const liste = (await actifs()).filter(r => r.mot !== m && r.cmd !== commande.nom_cmd);
  const r = { cmd: commande.nom_cmd, mot: m, sansPrefixe, debut: Date.now(), fin: Date.now() + minutes * 60000 };
  liste.push(r);
  await ecrireOption(CLE, liste);
  return r;
}

async function retirer(mot) {
  const avant = await actifs();
  const apres = avant.filter(r => r.mot !== mot);
  await ecrireOption(CLE, apres);
  return avant.length !== apres.length;
}

// Le message cité est-il une vue unique (image, vidéo ou audio) ?
function estVueUnique(cite) {
  if (!cite || typeof cite !== "object") return false;
  if (Object.keys(cite).some(k => k.startsWith("viewOnceMessage"))) return true;
  return ["imageMessage", "videoMessage", "audioMessage"].some(t => cite[t]?.viewOnce === true);
}

// Résolution d'un message entrant.
//  - avecPrefixe : le texte commence par le préfixe ; nom = premier mot après le préfixe
//  - cite : message cité (le mode « sans préfixe » n'agit que sur une vue unique citée)
// Renvoie { commande, bloquee } : commande = commande à lancer via un mot temporaire,
// bloquee = true si la commande tapée est en pause (remplacée par un mot).
async function resoudre({ avecPrefixe, nom, texte, cite }) {
  const liste = await actifs();
  if (!liste.length) return { commande: null, bloquee: false };
  if (avecPrefixe) {
    const r = liste.find(x => x.mot === nom);
    if (r) return { commande: trouverCommande(r.cmd) || null, bloquee: false };
    const tapee = trouverCommande(nom);
    if (tapee && liste.some(x => x.cmd === tapee.nom_cmd)) return { commande: null, bloquee: true };
    return { commande: null, bloquee: false };
  }
  if (!estVueUnique(cite)) return { commande: null, bloquee: false };
  const mot = String(texte || "").trim().toLowerCase();
  const r = liste.find(x => x.sansPrefixe && x.mot === mot);
  return { commande: r ? trouverCommande(r.cmd) || null : null, bloquee: false };
}

module.exports = { estVueUnique, actifs, ajouter, retirer, resoudre, ErreurRaccourci, MAX_MINUTES };
