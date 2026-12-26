// Automatismes du bot (statuts, présence, lecture, réactions, anti-appel, anti-suppression, chatbot)
// réunis en un seul objet pour l'application KAIRO Control. Les valeurs restent stockées là où les
// commandes WhatsApp (.likestatus, .presence, .antidelete…) les lisent déjà : les deux restent synchrones.
const { WA_CONF, WA_CONF2 } = require("../DataBase/wa_conf");
const { ChatbotConf } = require("../DataBase/chatbot");
const { ContactVu, lireOption, ecrireOption, noterContact } = require("../DataBase/automatisations");
const { estNouveauStatut } = require("./statuts");

const PRESENCES = ["rien", "enligne", "ecrit", "enregistre"];
const MODES_FILTRE = ["tous", "seulement", "sauf"];
const TYPES_SUPPR = ["pm", "gc", "status"];
const EMOJI_DEFAUT = "💚";
const RE_EMOJI = /^(?=.*\p{Extended_Pictographic})[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]{1,16}$/u;

const chiffres = j => String(j || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");

// Lignes de réglages (créées au besoin). Lectures séquentielles : SQLite verrouille les
// transactions concurrentes de findOrCreate.
async function ligne(modele, defauts) {
  return (await modele.findOne({ where: { id: "1" } })) || (await modele.findOrCreate({ where: { id: "1" }, defaults: { id: "1", ...defauts } }))[0];
}
async function lignes() {
  const c1 = await ligne(WA_CONF);
  const c2 = await ligne(WA_CONF2);
  const cb = await ligne(ChatbotConf, { chatbot_pm: "non", chatbot_gc: "non", enabled_ids: "[]" });
  return { c1, c2, cb };
}

function lireAntidelete(v) {
  const s = String(v || "non");
  if (s === "non" || !/^(pm|gc|status|all)/.test(s)) return { actif: false, types: ["pm"], destination: "pv" };
  const [base, dest] = s.split("-");
  const types = base === "all" ? [...TYPES_SUPPR] : base.split("/").filter(t => TYPES_SUPPR.includes(t));
  return { actif: types.length > 0, types, destination: dest === "org" ? "org" : "pv" };
}
function ecrireAntidelete({ actif, types, destination }) {
  if (!actif || !types.length) return "non";
  const base = types.length === 3 ? "all" : TYPES_SUPPR.filter(t => types.includes(t)).join("/");
  return base + "-" + (destination === "org" ? "org" : "pv");
}

async function filtreStatuts() {
  const f = await lireOption("statuts_filtre", { mode: "tous", numeros: [] });
  return { mode: MODES_FILTRE.includes(f?.mode) ? f.mode : "tous", numeros: Array.isArray(f?.numeros) ? f.numeros : [] };
}

// Délai avant le like d'un statut, en minutes. Tirage aléatoire entre min et max (min == max = fixe,
// 0 = immédiat). Un délai variable rend le comportement plus humain et moins repérable comme bot.
const DELAI_LIKE_DEFAUT = { min: 5, max: 15 };
const bornerMin = n => Math.min(Math.max(Math.round(n), 0), 1440);
async function lireDelaiLike() {
  const d = await lireOption("like_delai", DELAI_LIKE_DEFAUT);
  let min = Number(d?.min), max = Number(d?.max);
  if (!Number.isFinite(min)) min = DELAI_LIKE_DEFAUT.min;
  if (!Number.isFinite(max)) max = DELAI_LIKE_DEFAUT.max;
  min = bornerMin(min);
  max = bornerMin(max);
  if (max < min) max = min;
  return { min, max };
}
// Délai concret (ms) pour un statut donné : tiré au hasard dans [min, max] minutes.
async function delaiLikeMs() {
  const { min, max } = await lireDelaiLike();
  const minutes = min === max ? min : min + Math.random() * (max - min);
  return Math.round(minutes * 60000);
}

async function lireTout() {
  const { c1, c2, cb } = await lignes();
  const like = c1.like_status && c1.like_status !== "non" ? c1.like_status : null;
  let emojis = await lireOption("like_emojis", null);
  if (!Array.isArray(emojis) || !emojis.length) emojis = [like || EMOJI_DEFAUT];
  if (like && !emojis.includes(like)) emojis = [like]; // modifié par la commande .likestatus
  return {
    statuts: {
      voir: c1.lecture_status === "oui",
      liker: Boolean(like),
      emojis,
      telecharger: c1.dl_status === "oui",
      filtre: await filtreStatuts(),
      delai: await lireDelaiLike()
    },
    messages: {
      presence: PRESENCES.includes(c1.presence) ? c1.presence : "rien",
      lecture: c2.autoread_msg === "oui",
      reaction: c2.autoreact_msg === "oui",
      antiappel: c2.anticall === "oui"
    },
    antisuppression: lireAntidelete(c1.antidelete),
    chatbot: {
      prive: cb.chatbot_pm === "oui",
      groupes: cb.chatbot_gc === "oui",
      iaConfiguree: Boolean(process.env.ANTHROPIC_API_KEY)
    }
  };
}

class ErreurValidation extends Error {}
const exiger = (cond, msg) => { if (!cond) throw new ErreurValidation(msg); };
const estBool = v => typeof v === "boolean";
const ouiNon = b => (b ? "oui" : "non");

// Applique une modification partielle, après validation stricte de chaque champ.
async function modifier(corps) {
  exiger(corps && typeof corps === "object" && !Array.isArray(corps), "Corps invalide");
  const connus = ["statuts", "messages", "antisuppression", "chatbot"];
  for (const k of Object.keys(corps)) exiger(connus.includes(k), "Section inconnue : " + k);
  const { c1, c2, cb } = await lignes();
  const actuel = await lireTout();

  const s = corps.statuts;
  if (s !== undefined) {
    exiger(s && typeof s === "object", "statuts invalide");
    if ("voir" in s) { exiger(estBool(s.voir), "statuts.voir invalide"); c1.lecture_status = ouiNon(s.voir); }
    if ("telecharger" in s) { exiger(estBool(s.telecharger), "statuts.telecharger invalide"); c1.dl_status = ouiNon(s.telecharger); }
    let emojis = actuel.statuts.emojis;
    if ("emojis" in s) {
      exiger(Array.isArray(s.emojis) && s.emojis.length >= 1 && s.emojis.length <= 12, "Choisissez de 1 à 12 emoji");
      exiger(s.emojis.every(e => typeof e === "string" && RE_EMOJI.test(e) && !/[\x00-\x7f]/.test(e)), "Emoji invalide");
      emojis = [...new Set(s.emojis)];
      await ecrireOption("like_emojis", emojis);
    }
    const liker = "liker" in s ? s.liker : actuel.statuts.liker;
    exiger(estBool(liker), "statuts.liker invalide");
    c1.like_status = liker ? emojis[0] : "non";
    if ("filtre" in s) {
      const f = s.filtre;
      exiger(f && MODES_FILTRE.includes(f.mode), "Mode de filtre invalide");
      exiger(Array.isArray(f.numeros) && f.numeros.length <= 1000, "Liste de contacts invalide (1000 max)");
      const numeros = [...new Set(f.numeros.map(chiffres))];
      exiger(numeros.every(n => /^[0-9]{6,20}$/.test(n)), "Numéro invalide dans la liste");
      await ecrireOption("statuts_filtre", { mode: f.mode, numeros });
    }
    if ("delai" in s) {
      const d = s.delai;
      exiger(d && typeof d === "object", "statuts.delai invalide");
      const min = Number(d.min), max = Number(d.max);
      exiger(Number.isFinite(min) && Number.isFinite(max), "Délai invalide");
      exiger(min >= 0 && min <= 1440, "Délai minimum entre 0 et 1440 minutes");
      exiger(max >= min && max <= 1440, "Le délai maximum doit être ≥ au minimum et ≤ 1440 minutes");
      await ecrireOption("like_delai", { min: Math.round(min), max: Math.round(max) });
    }
  }

  const m = corps.messages;
  if (m !== undefined) {
    exiger(m && typeof m === "object", "messages invalide");
    if ("presence" in m) { exiger(PRESENCES.includes(m.presence), "Présence invalide"); c1.presence = m.presence; }
    if ("lecture" in m) { exiger(estBool(m.lecture), "messages.lecture invalide"); c2.autoread_msg = ouiNon(m.lecture); }
    if ("reaction" in m) { exiger(estBool(m.reaction), "messages.reaction invalide"); c2.autoreact_msg = ouiNon(m.reaction); }
    if ("antiappel" in m) { exiger(estBool(m.antiappel), "messages.antiappel invalide"); c2.anticall = ouiNon(m.antiappel); }
  }

  const a = corps.antisuppression;
  if (a !== undefined) {
    exiger(a && typeof a === "object", "antisuppression invalide");
    const n = { ...actuel.antisuppression, ...a };
    exiger(estBool(n.actif), "antisuppression.actif invalide");
    exiger(Array.isArray(n.types) && n.types.every(t => TYPES_SUPPR.includes(t)), "Types invalides");
    exiger(["pv", "org"].includes(n.destination), "Destination invalide");
    exiger(!n.actif || n.types.length > 0, "Choisissez au moins un type de discussion");
    c1.antidelete = ecrireAntidelete(n);
  }

  const c = corps.chatbot;
  if (c !== undefined) {
    exiger(c && typeof c === "object", "chatbot invalide");
    if ("prive" in c) { exiger(estBool(c.prive), "chatbot.prive invalide"); cb.chatbot_pm = ouiNon(c.prive); }
    if ("groupes" in c) { exiger(estBool(c.groupes), "chatbot.groupes invalide"); cb.chatbot_gc = ouiNon(c.groupes); }
  }

  await c1.save();
  await c2.save();
  await cb.save();
  return lireTout();
}

// Identifiants (numéro et LID) de l'auteur d'un statut, d'après la clé du message.
function auteurStatut(ms) {
  const k = ms?.key || {};
  const jids = [k.participantAlt, k.participantPn, k.senderPn, k.participant, ms?.participant].filter(Boolean);
  const numero = chiffres(jids.find(j => j.endsWith("@s.whatsapp.net")) || "");
  const lid = chiffres(jids.find(j => j.endsWith("@lid")) || "");
  return { numero: numero || null, lid: lid || null };
}

// Le statut de cet auteur est-il concerné par les automatismes (voir / liker / télécharger) ?
async function statutAutorise(ms) {
  const f = await filtreStatuts();
  if (f.mode === "tous") return true;
  let { numero, lid } = auteurStatut(ms);
  if (!numero && lid) {
    const c = await ContactVu.findOne({ where: { lid }, attributes: ["numero"], raw: true }).catch(() => null);
    numero = c?.numero || null;
  }
  const dedans = Boolean(numero) && f.numeros.includes(numero);
  return f.mode === "seulement" ? dedans : !dedans;
}

// Mémorise les contacts croisés (auteurs de statuts et discussions privées) pour l'application.
function memoriser(ms, auteur) {
  try {
    const k = ms?.key || {};
    if (k.fromMe) return;
    if (k.remoteJid === "status@broadcast") {
      if (!estNouveauStatut(ms)) return;
      const { numero, lid } = auteurStatut(ms);
      if (numero) noterContact({ numero, lid, nom: ms.pushName, type: "statut" }).catch(() => {});
      return;
    }
    if (String(k.remoteJid).endsWith("@g.us") || String(k.remoteJid).endsWith("@newsletter")) return;
    const pn = [k.remoteJidAlt, k.senderPn, auteur, k.remoteJid].find(j => String(j || "").endsWith("@s.whatsapp.net"));
    const lid = [k.remoteJid, k.remoteJidAlt].find(j => String(j || "").endsWith("@lid"));
    if (pn) noterContact({ numero: chiffres(pn), lid: lid ? chiffres(lid) : null, nom: ms.pushName, type: "message" }).catch(() => {});
  } catch {}
}

async function listerContacts() {
  const liste = await ContactVu.findAll({ order: [["dernier", "DESC"]], limit: 3000, raw: true });
  return liste.map(c => ({ numero: c.numero, nom: c.nom, statuts: c.statuts, messages: c.messages, dernier: Number(c.dernier) }));
}

async function emojiLike() {
  const c1 = await WA_CONF.findOne({ where: { id: "1" } });
  if (!c1?.like_status || c1.like_status === "non") return null;
  const emojis = await lireOption("like_emojis", null);
  if (Array.isArray(emojis) && emojis.includes(c1.like_status) && emojis.length > 1) return emojis[Math.floor(Math.random() * emojis.length)];
  return c1.like_status;
}

module.exports = { lireTout, modifier, ErreurValidation, statutAutorise, auteurStatut, memoriser, listerContacts, emojiLike, lireDelaiLike, delaiLikeMs, lireAntidelete, ecrireAntidelete };
