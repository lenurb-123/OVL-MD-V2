// Données des automatismes gérés depuis l'application KAIRO Control :
//  - AutoOption : petites options clé/valeur (JSON) qui n'existent pas dans WA_CONF ;
//  - ContactVu  : carnet des contacts croisés par le bot (statuts publiés, messages privés),
//                 pour pouvoir les choisir dans l'application (filtre des likes de statut, etc.).
const { DataTypes } = require("sequelize");
const sequelize = require("./sequelize");

const AutoOption = sequelize.define("AutoOption", {
  cle: { type: DataTypes.STRING(64), primaryKey: true },
  valeur: { type: DataTypes.TEXT, allowNull: false, defaultValue: "null" }
}, { tableName: "auto_options", timestamps: false });

const ContactVu = sequelize.define("ContactVu", {
  numero: { type: DataTypes.STRING(32), primaryKey: true },
  lid: { type: DataTypes.STRING(40), allowNull: true },
  nom: { type: DataTypes.STRING(80), allowNull: true },
  statuts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  messages: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  dernier: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }
}, { tableName: "contacts_vus", timestamps: false });

const pret = Promise.all([AutoOption.sync(), ContactVu.sync()]).catch(e => console.error("Automatisations (base) :", e.message));

// Petit cache : les options sont lues à chaque statut/message reçu.
const cache = new Map();
const DUREE_CACHE = 5000;

async function lireOption(cle, defaut) {
  const c = cache.get(cle);
  if (c && Date.now() - c.t < DUREE_CACHE) return c.v;
  await pret;
  let v = defaut;
  try {
    const ligne = await AutoOption.findByPk(cle, { raw: true });
    if (ligne) v = JSON.parse(ligne.valeur);
  } catch {}
  cache.set(cle, { t: Date.now(), v });
  return v;
}

async function ecrireOption(cle, valeur) {
  await pret;
  await AutoOption.upsert({ cle, valeur: JSON.stringify(valeur) });
  cache.set(cle, { t: Date.now(), v: valeur });
  return valeur;
}

const MAX_CONTACTS = 3000;
let ecritures = 0;

// Enregistre (ou met à jour) un contact croisé. type = "statut" | "message".
// Les écritures passent par une file (une à la fois) pour ménager SQLite.
let file = Promise.resolve();
function noterContact(c) {
  if (!c?.numero || !/^[0-9]{6,20}$/.test(c.numero)) return Promise.resolve();
  file = file.then(() => ecrireContact(c)).catch(() => {});
  return file;
}
async function ecrireContact({ numero, lid, nom, type }) {
  await pret;
  const nomPropre = typeof nom === "string" ? nom.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80) : null;
  const existant = await ContactVu.findByPk(numero);
  if (existant) {
    if (nomPropre) existant.nom = nomPropre;
    if (lid) existant.lid = lid;
    if (type === "statut") existant.statuts += 1;
    else existant.messages += 1;
    existant.dernier = Date.now();
    await existant.save();
  } else {
    await ContactVu.create({ numero, lid: lid || null, nom: nomPropre || null, statuts: type === "statut" ? 1 : 0, messages: type === "statut" ? 0 : 1, dernier: Date.now() });
  }
  // Ménage occasionnel : on garde les contacts les plus récents.
  if (++ecritures % 200 === 0) {
    const n = await ContactVu.count();
    if (n > MAX_CONTACTS) {
      const vieux = await ContactVu.findAll({ order: [["dernier", "ASC"]], limit: n - MAX_CONTACTS, attributes: ["numero"], raw: true });
      await ContactVu.destroy({ where: { numero: vieux.map(v => v.numero) } });
    }
  }
}

module.exports = { AutoOption, ContactVu, lireOption, ecrireOption, noterContact, pret };
