const { DataTypes } = require("sequelize");
const sequelize = require("./sequelize");

const Rappel = sequelize.define("Rappel", {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  jid: { type: DataTypes.STRING, allowNull: false },
  auteur: { type: DataTypes.STRING, allowNull: false },
  texte: { type: DataTypes.TEXT, allowNull: false },
  echeance: { type: DataTypes.DATE, allowNull: false }
}, { tableName: "rappels", timestamps: true, indexes: [{ fields: ["echeance"] }, { fields: ["auteur"] }] });

Rappel.sync();

module.exports = { Rappel };
