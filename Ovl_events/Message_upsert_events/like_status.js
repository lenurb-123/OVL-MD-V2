const { emojiLike, statutAutorise } = require("../../lib/automatisations");

// Like automatique des statuts : emoji (ou tirage parmi plusieurs) et filtre de contacts
// réglables depuis l'application KAIRO Control ou la commande .likestatus.
async function like_status(ovl, ms, jid, moi, auteur) {
  try {
    if (ms.key.remoteJid !== "status@broadcast" || ms.key.fromMe) return;
    const emoji = await emojiLike();
    if (!emoji || !(await statutAutorise(ms))) return;
    await ovl.sendMessage(ms.key.remoteJid, {
      react: { key: ms.key, text: emoji }
    }, {
      statusJidList: [auteur, moi],
      broadcast: true
    });
  } catch (e) {
    console.error("Erreur dans like_status :", e.message);
  }
}
module.exports = like_status;
