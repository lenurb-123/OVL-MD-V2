const { emojiLike, statutAutorise, delaiLikeMs } = require("../../lib/automatisations");
const { estNouveauStatut, estSupprime } = require("../../lib/statuts");

// Like automatique des statuts : emoji (ou tirage parmi plusieurs), filtre de contacts et
// délai avant le like, tous réglables depuis l'application KAIRO Control ou la commande .likestatus.
// Le délai (aléatoire entre deux bornes) évite un like instantané qui trahirait un bot.
let enAttente = 0;
const MAX_ATTENTE = 300; // garde-fou mémoire : au-delà, on ignore les nouveaux statuts en file.

function liker(ovl, key, auteur, moi, emoji) {
  return ovl.sendMessage(key.remoteJid, {
    react: { key, text: emoji }
  }, {
    statusJidList: [auteur, moi],
    broadcast: true
  });
}

async function like_status(ovl, ms, jid, moi, auteur) {
  try {
    if (!estNouveauStatut(ms)) return; // ignore suppressions, modifications et réactions
    const emoji = await emojiLike();
    if (!emoji || !(await statutAutorise(ms))) return;

    const delai = await delaiLikeMs();
    if (delai <= 0) return liker(ovl, ms.key, auteur, moi, emoji);

    if (enAttente >= MAX_ATTENTE) return;
    enAttente++;
    const key = ms.key;
    const minuteur = setTimeout(async () => {
      enAttente--;
      try {
        if (estSupprime(key.id)) return; // statut supprimé pendant l'attente
        // On relit le réglage à l'échéance : si le like a été désactivé entre-temps, on n'aime plus,
        // et on reprend un emoji frais (tirage au hasard si plusieurs sont choisis).
        const emojiActuel = await emojiLike();
        if (!emojiActuel) return;
        await liker(ovl, key, auteur, moi, emojiActuel);
      } catch (err) {
        console.error("Erreur like_status (différé) :", err.message);
      }
    }, delai);
    minuteur.unref?.(); // ne retient pas le process ouvert juste pour un like en attente.
  } catch (e) {
    console.error("Erreur dans like_status :", e.message);
  }
}
module.exports = like_status;
