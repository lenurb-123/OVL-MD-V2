// Modération avancée des groupes : filtre de mots, anti-phishing, mode lent.
const { ovlcmd } = require("../lib/ovlcmd");
const { getConfig, setConfig } = require("../DataBase/moderation");
const { analyserMessage } = require("../lib/phishing");
const { motInterdit } = require("../lib/filtre");

const derniersMessages = new Map(); // "groupe:auteur" -> timestamp (mode lent)
const avertis = new Map(); // anti-spam des avertissements du mode lent

function verifierAdmin({ verif_Groupe, verif_Admin, repondre }) {
  if (!verif_Groupe) return repondre("❌ Commande utilisable uniquement dans un groupe."), false;
  if (!verif_Admin) return repondre("❌ Réservé aux administrateurs du groupe."), false;
  return true;
}

// ---------- Surveillance de chaque message (isfunc = exécuté sur tous les messages) ----------
ovlcmd({ nom_cmd: "moderation_auto", isfunc: true }, async (jid, ovl, ctx) => {
  const { verif_Groupe, verif_Admin, verif_Ovl_Admin, texte, ms, auteur_Message, prenium_id } = ctx;
  if (!verif_Groupe || ms.key.fromMe || verif_Admin || prenium_id) return;
  const conf = await getConfig(jid);
  if (!conf) return;
  const supprimer = () => verif_Ovl_Admin && ovl.sendMessage(jid, { delete: ms.key }).catch(() => {});
  const tag = "@" + auteur_Message.split("@")[0];

  // Mode lent
  if (conf.slowmode > 0) {
    const cle = jid + ":" + auteur_Message;
    const maintenant = Date.now();
    const dernier = derniersMessages.get(cle) || 0;
    if (maintenant - dernier < conf.slowmode * 1000) {
      await supprimer();
      if (maintenant - (avertis.get(cle) || 0) > 60000) {
        avertis.set(cle, maintenant);
        await ovl.sendMessage(jid, { text: "🐢 " + tag + ", mode lent actif : 1 message toutes les " + conf.slowmode + " s.", mentions: [auteur_Message] });
      }
      return;
    }
    derniersMessages.set(cle, maintenant);
    if (derniersMessages.size > 10000) derniersMessages.clear();
  }

  if (!texte) return;

  // Filtre de mots
  const mot = motInterdit(texte, conf.mots);
  if (mot) {
    await supprimer();
    return ovl.sendMessage(jid, { text: "🚫 " + tag + ", ce langage n'est pas autorisé ici.", mentions: [auteur_Message] });
  }

  // Anti-phishing
  if (conf.antiphishing) {
    const a = analyserMessage(texte);
    if (a.suspect) {
      await supprimer();
      return ovl.sendMessage(jid, {
        text: "🎣 *Arnaque probable détectée* (message de " + tag + ")\n" +
          a.details.slice(0, 4).map(d => "• " + d).join("\n") +
          "\n\n⚠️ Ne cliquez pas et ne partagez jamais un code reçu par SMS." +
          (verif_Ovl_Admin ? "" : "\n_(Le bot doit être admin pour supprimer le message.)_"),
        mentions: [auteur_Message]
      });
    }
  }
});

// ---------- Commandes de configuration ----------
ovlcmd({
  nom_cmd: "filtre",
  classe: "Groupe",
  react: "🚫",
  desc: "Mots interdits : .filtre add <mot> | del <mot> | list | clear",
  alias: ["badword"]
}, async (jid, ovl, ctx) => {
  if (!verifierAdmin(ctx)) return;
  const { arg, repondre } = ctx;
  const action = (arg[0] || "").toLowerCase();
  const mot = arg.slice(1).join(" ").trim().toLowerCase();
  const conf = (await getConfig(jid)) || { mots: [] };
  if (action === "add" && mot) {
    if (conf.mots.length >= 200) return repondre("❌ Limite de 200 mots atteinte.");
    await setConfig(jid, { mots: [...new Set([...conf.mots, mot.slice(0, 50)])] });
    return repondre("✅ « " + mot + " » ajouté au filtre.");
  }
  if (action === "del" && mot) {
    await setConfig(jid, { mots: conf.mots.filter(m => m !== mot) });
    return repondre("🗑️ « " + mot + " » retiré du filtre.");
  }
  if (action === "clear") {
    await setConfig(jid, { mots: [] });
    return repondre("🧹 Filtre vidé.");
  }
  if (action === "list") {
    return repondre(conf.mots.length ? "🚫 *Mots filtrés (" + conf.mots.length + ") :*\n" + conf.mots.join(", ") : "Aucun mot filtré.");
  }
  return repondre("Usage : .filtre add <mot> | del <mot> | list | clear");
});

ovlcmd({
  nom_cmd: "antiphishing",
  classe: "Groupe",
  react: "🎣",
  desc: "Détecte et supprime les liens d'arnaque : .antiphishing on | off",
  alias: ["antiscam"]
}, async (jid, ovl, ctx) => {
  if (!verifierAdmin(ctx)) return;
  const v = (ctx.arg[0] || "").toLowerCase();
  if (!["on", "off"].includes(v)) {
    const conf = await getConfig(jid);
    return ctx.repondre("Anti-phishing : " + (conf?.antiphishing ? "✅ activé" : "❌ désactivé") + "\nUsage : .antiphishing on | off");
  }
  await setConfig(jid, { antiphishing: v === "on" });
  return ctx.repondre(v === "on" ? "🎣 Anti-phishing activé." + (ctx.verif_Ovl_Admin ? "" : "\n⚠️ Nommez le bot admin pour qu'il puisse supprimer les messages.") : "Anti-phishing désactivé.");
});

ovlcmd({
  nom_cmd: "slowmode",
  classe: "Groupe",
  react: "🐢",
  desc: "Mode lent : .slowmode <secondes> | off",
  alias: ["modelent"]
}, async (jid, ovl, ctx) => {
  if (!verifierAdmin(ctx)) return;
  const v = (ctx.arg[0] || "").toLowerCase();
  const sec = v === "off" ? 0 : parseInt(v, 10);
  if (Number.isNaN(sec) || sec < 0 || sec > 3600) return ctx.repondre("Usage : .slowmode <1-3600 secondes> | off");
  await setConfig(jid, { slowmode: sec });
  return ctx.repondre(sec ? "🐢 Mode lent : 1 message toutes les " + sec + " s (admins exemptés)." : "Mode lent désactivé.");
});

ovlcmd({
  nom_cmd: "checklien",
  classe: "Sécurité",
  react: "🔎",
  desc: "Analyse un lien ou un message suspect sans l'ouvrir",
  alias: ["scanlink"]
}, async (jid, ovl, { arg, repondre, msg_Repondu }) => {
  const texte = arg.join(" ") || msg_Repondu?.conversation || msg_Repondu?.extendedTextMessage?.text || "";
  if (!texte) return repondre("Usage : .checklien <lien ou message>  (ou en réponse à un message)");
  const a = analyserMessage(texte);
  return repondre((a.suspect ? "🚨 *Suspect*" : a.score > 0 ? "⚠️ *Prudence*" : "✅ *Rien de suspect détecté*") +
    " (score " + a.score + ")\n" + a.details.map(d => "• " + d).join("\n") +
    "\n\n_Analyse heuristique : un lien « propre » n'est pas une garantie._");
});
