const { ovlcmd } = require("../lib/ovlcmd");
const { parserEcheance, ajouterRappel, listerRappels, supprimerRappel } = require("../lib/rappels");

const fmt = d => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

ovlcmd({
  nom_cmd: "rappel",
  classe: "Outils",
  react: "⏰",
  desc: "Programme un rappel. Ex : .rappel 10m sortir le gâteau | .rappel à 18h réunion | .rappel 25/12 9h Noël",
  alias: ["remind", "reminder"]
}, async (jid, ovl, { arg, repondre, auteur_Message }) => {
  const e = parserEcheance(arg);
  if (!e || !e.reste.length) {
    return repondre("Usage : .rappel <quand> <message>\nQuand : 10m, 2h (dans 2 h), 1j, 1h30m, à 18h, 18h30, 25/12, 25/12 9h");
  }
  try {
    const r = await ajouterRappel({ jid, auteur: auteur_Message, texte: e.reste.join(" "), date: e.date });
    return repondre("✅ Rappel #" + r.id + " programmé pour le *" + fmt(e.date) + "*.");
  } catch (err) {
    return repondre("❌ " + err.message);
  }
});

ovlcmd({
  nom_cmd: "rappels",
  classe: "Outils",
  react: "📋",
  desc: "Liste vos rappels en attente",
  alias: ["reminders"]
}, async (jid, ovl, { repondre, auteur_Message }) => {
  const liste = await listerRappels(auteur_Message);
  if (!liste.length) return repondre("Aucun rappel en attente.");
  return repondre("📋 *Vos rappels :*\n\n" + liste.map(r => "#" + r.id + " • " + fmt(r.echeance) + "\n   " + r.texte.slice(0, 80)).join("\n"));
});

ovlcmd({
  nom_cmd: "delrappel",
  classe: "Outils",
  react: "🗑️",
  desc: "Supprime un de vos rappels : .delrappel <id>"
}, async (jid, ovl, { arg, repondre, auteur_Message }) => {
  const id = parseInt(arg[0], 10);
  if (!id) return repondre("Usage : .delrappel <id>  (voir .rappels)");
  const n = await supprimerRappel(id, auteur_Message);
  return repondre(n ? "🗑️ Rappel #" + id + " supprimé." : "❌ Rappel introuvable.");
});
