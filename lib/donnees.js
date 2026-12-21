// Dossier des données persistantes : session WhatsApp, base SQLite, réglages modifiés depuis l'application.
// - Railway : RAILWAY_VOLUME_MOUNT_PATH est défini automatiquement quand un volume est attaché ;
// - ailleurs : DATA_DIR si défini, sinon le dossier du bot (comportement habituel).
const fs = require("fs");
const path = require("path");

const RACINE = path.join(__dirname, "..");
const DOSSIER = path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || RACINE);
try { fs.mkdirSync(DOSSIER, { recursive: true }); } catch {}

// Fichier .env persistant (les réglages changés dans l'application y sont écrits).
const FICHIER_ENV = DOSSIER === RACINE ? path.join(process.cwd(), ".env") : path.join(DOSSIER, ".env");

module.exports = { DOSSIER, FICHIER_ENV, persistant: DOSSIER !== RACINE };
