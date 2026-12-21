const { DataTypes } = require("sequelize");
const sequelize = require("./sequelize");

// Une ligne par groupe : filtre de mots, anti-phishing, mode lent.
const Moderation = sequelize.define("Moderation", {
  id: { type: DataTypes.STRING, primaryKey: true }, // jid du groupe
  mots: { type: DataTypes.TEXT, defaultValue: "[]" },
  antiphishing: { type: DataTypes.BOOLEAN, defaultValue: false },
  slowmode: { type: DataTypes.INTEGER, defaultValue: 0 } // secondes, 0 = désactivé
}, { tableName: "moderation", timestamps: false });

Moderation.sync();

// Cache mémoire : la config est lue à chaque message, inutile d'interroger la base à chaque fois.
const cache = new Map();

async function getConfig(jid) {
  if (cache.has(jid)) return cache.get(jid);
  const row = await Moderation.findByPk(jid);
  const conf = row ? { mots: JSON.parse(row.mots || "[]"), antiphishing: row.antiphishing, slowmode: row.slowmode } : null;
  cache.set(jid, conf);
  return conf;
}

async function setConfig(jid, changements) {
  const actuel = (await getConfig(jid)) || { mots: [], antiphishing: false, slowmode: 0 };
  const conf = { ...actuel, ...changements };
  await Moderation.upsert({ id: jid, mots: JSON.stringify(conf.mots), antiphishing: conf.antiphishing, slowmode: conf.slowmode });
  cache.set(jid, conf);
  return conf;
}

module.exports = { getConfig, setConfig };
