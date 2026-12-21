// Sauvegarde de la session WhatsApp (dossier auth/) dans la base de données.
// Utile sur les hébergeurs dont le disque est effacé à chaque redéploiement :
// avec DATABASE (PostgreSQL), plus besoin de ré-appairer le bot après un redémarrage.
// Sans DATABASE (SQLite local), le disque fait déjà office de stockage : rien n'est fait.
const fs = require("fs");
const path = require("path");
const { DataTypes } = require("sequelize");
const sequelize = require("./sequelize");
const config = require("../set");

const AuthBackup = sequelize.define("AuthBackup", {
  id: { type: DataTypes.STRING, primaryKey: true },
  data: { type: DataTypes.TEXT("long"), allowNull: false }
}, { tableName: "auth_backup", timestamps: true });

const pret = config.DATABASE ? AuthBackup.sync() : Promise.resolve();
const timers = new Map();

function lireDossier(dir) {
  const out = {};
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith(".json")) out[f] = fs.readFileSync(path.join(dir, f), "utf8");
  }
  return out;
}

// Regroupe les écritures (les clés changent très souvent) : une sauvegarde max toutes les 30 s.
function backupAuth(id, dir) {
  if (!config.DATABASE || timers.has(id)) return;
  timers.set(id, setTimeout(async () => {
    timers.delete(id);
    try {
      await pret;
      await AuthBackup.upsert({ id, data: JSON.stringify(lireDossier(dir)) });
    } catch (e) {
      console.error("⚠️ Sauvegarde session échouée :", e.message);
    }
  }, 30000));
}

async function restoreAuthFromDb(id, dir) {
  if (!config.DATABASE || fs.existsSync(path.join(dir, "creds.json"))) return false;
  try {
    await pret;
    const row = await AuthBackup.findByPk(id);
    if (!row) return false;
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, contenu] of Object.entries(JSON.parse(row.data))) {
      fs.writeFileSync(path.join(dir, path.basename(f)), contenu);
    }
    console.log("♻️ Session \"" + id + "\" restaurée depuis la base de données.");
    return true;
  } catch (e) {
    console.error("⚠️ Restauration session échouée :", e.message);
    return false;
  }
}

async function deleteAuthBackup(id) {
  if (!config.DATABASE) return;
  await pret;
  await AuthBackup.destroy({ where: { id } });
}

module.exports = { backupAuth, restoreAuthFromDb, deleteAuthBackup };
