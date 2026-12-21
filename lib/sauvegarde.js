// Sauvegarde de la base (SQLite ou PostgreSQL) en JSON compressé, envoyée en privé au propriétaire.
// La table auth_backup (clés de session WhatsApp) est volontairement EXCLUE : la divulguer
// permettrait de prendre le contrôle du compte.
const zlib = require("zlib");
const sequelize = require("../DataBase/sequelize");
const config = require("../set");

const EXCLUES = new Set(["AuthBackup"]);

async function exporterBase() {
  const donnees = { version: 1, date: new Date().toISOString(), tables: {} };
  for (const [nom, modele] of Object.entries(sequelize.models)) {
    if (EXCLUES.has(nom)) continue;
    try {
      donnees.tables[nom] = (await modele.findAll({ raw: true })).map(r => r);
    } catch (e) {
      donnees.tables[nom] = { erreur: e.message };
    }
  }
  const json = JSON.stringify(donnees);
  return { buffer: zlib.gzipSync(json), lignes: Object.values(donnees.tables).reduce((n, t) => n + (Array.isArray(t) ? t.length : 0), 0) };
}

async function envoyerSauvegarde(ovl, destinataire = config.NUMERO_OWNER + "@s.whatsapp.net") {
  const { buffer, lignes } = await exporterBase();
  const nom = "ovl-backup-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".json.gz";
  await ovl.sendMessage(destinataire, {
    document: buffer,
    mimetype: "application/gzip",
    fileName: nom,
    caption: "💾 Sauvegarde de la base : " + lignes + " lignes, " + Math.round(buffer.length / 1024) + " Ko.\n_(Les clés de session ne sont pas incluses.)_"
  });
  return { nom, lignes };
}

let minuteur = null;
let socket = null;
function demarrerSauvegardeAuto(ovl) {
  socket = ovl;
  if (minuteur || !config.BACKUP_INTERVAL_H || !config.NUMERO_OWNER) return;
  minuteur = setInterval(() => {
    if (socket?.user) envoyerSauvegarde(socket).catch(e => console.error("Sauvegarde auto :", e.message));
  }, config.BACKUP_INTERVAL_H * 3600 * 1000);
}

module.exports = { exporterBase, envoyerSauvegarde, demarrerSauvegardeAuto };
