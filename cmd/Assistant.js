const { ovlcmd } = require("../lib/ovlcmd");
const { demander, oublier, messageErreur } = require("../lib/assistant");
const config = require("../set");

ovlcmd({
  nom_cmd: "ia",
  classe: "IA",
  react: "🧠",
  desc: "Assistant IA avec mémoire de la conversation. `.ia reset` pour effacer la mémoire.",
  alias: ["ask", "assistant", "ai", "claude"]
}, async (jid, ovl, { arg, repondre, auteur_Message, prenium_id, texte, msg_Repondu }) => {
  // Par défaut réservé aux propriétaires/sudo : chaque question coûte des crédits API.
  if (config.AI_ACCESS !== "all" && !prenium_id) {
    return repondre("🔒 L'assistant IA est réservé au propriétaire du bot.");
  }
  const cle = jid + ":" + auteur_Message;
  if (arg[0]?.toLowerCase() === "reset") {
    oublier(cle);
    return repondre("🧹 Mémoire de la conversation effacée.");
  }
  let question = arg.join(" ").trim();
  const cite = msg_Repondu?.conversation || msg_Repondu?.extendedTextMessage?.text;
  if (cite) question = "Message cité : « " + cite + " »\n\n" + (question || "Explique ce message.");
  if (!question) return repondre("Usage : .ia <question>   |   .ia reset");
  if (question.length > 4000) return repondre("❌ Question trop longue (4000 caractères max).");
  try {
    await ovl.sendPresenceUpdate("composing", jid).catch(() => {});
    return repondre(await demander(cle, question));
  } catch (e) {
    console.error("Erreur IA :", e);
    return repondre("❌ " + messageErreur(e));
  }
});
