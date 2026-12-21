const { WA_CONF } = require("../../DataBase/wa_conf");
const { statutAutorise } = require("../../lib/automatisations");

// Lecture automatique des statuts (respecte le filtre de contacts de l'application).
async function lecture_status(ovl, ms) {
  try {
    if (ms.key.remoteJid !== "status@broadcast" || ms.key.fromMe) return;
    const conf = await WA_CONF.findOne({ where: { id: "1" } });
    if (conf?.lecture_status !== "oui" || !(await statutAutorise(ms))) return;
    await ovl.readMessages([ms.key]);
  } catch (e) {
    console.error("Erreur dans lecture_status :", e.message);
  }
}
module.exports = lecture_status;
