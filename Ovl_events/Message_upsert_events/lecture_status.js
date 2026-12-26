const { WA_CONF } = require("../../DataBase/wa_conf");
const { statutAutorise, delaiLikeMs } = require("../../lib/automatisations");
const { estNouveauStatut, estSupprime } = require("../../lib/statuts");

// Lecture automatique des statuts (respecte le filtre de contacts et le même délai que le like).
// Un délai avant la vue évite la marque « vu » instantanée qui trahirait un bot.
let enAttente = 0;
const MAX_ATTENTE = 300; // garde-fou mémoire.

async function lecture_status(ovl, ms) {
  try {
    if (!estNouveauStatut(ms)) return; // ignore suppressions, modifications et réactions
    const conf = await WA_CONF.findOne({ where: { id: "1" } });
    if (conf?.lecture_status !== "oui" || !(await statutAutorise(ms))) return;

    const delai = await delaiLikeMs();
    if (delai <= 0) return ovl.readMessages([ms.key]);

    if (enAttente >= MAX_ATTENTE) return;
    enAttente++;
    const key = ms.key;
    const minuteur = setTimeout(async () => {
      enAttente--;
      try {
        if (estSupprime(key.id)) return; // statut supprimé pendant l'attente
        // On relit le réglage à l'échéance : si la vue auto a été coupée entre-temps, on n'ouvre plus.
        const c = await WA_CONF.findOne({ where: { id: "1" } });
        if (c?.lecture_status !== "oui") return;
        await ovl.readMessages([key]);
      } catch (err) {
        console.error("Erreur lecture_status (différé) :", err.message);
      }
    }, delai);
    minuteur.unref?.();
  } catch (e) {
    console.error("Erreur dans lecture_status :", e.message);
  }
}
module.exports = lecture_status;
