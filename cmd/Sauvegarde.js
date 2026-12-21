const { ovlcmd } = require("../lib/ovlcmd");
const { envoyerSauvegarde } = require("../lib/sauvegarde");
const config = require("../set");

ovlcmd({
  nom_cmd: "backup",
  classe: "Owner",
  react: "💾",
  desc: "Envoie une sauvegarde de la base en message privé au propriétaire",
  alias: ["sauvegarde"]
}, async (jid, ovl, { repondre, dev_id }) => {
  if (!dev_id) return repondre("❌ Réservé au propriétaire du bot.");
  try {
    const { nom, lignes } = await envoyerSauvegarde(ovl);
    if (jid !== config.NUMERO_OWNER + "@s.whatsapp.net") repondre("✅ Sauvegarde envoyée en privé (" + lignes + " lignes).");
    console.log("💾 Sauvegarde envoyée : " + nom);
  } catch (e) {
    return repondre("❌ Sauvegarde impossible : " + e.message);
  }
});
