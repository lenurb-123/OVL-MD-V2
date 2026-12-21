const {
  Sequelize,
  DataTypes
} = require("sequelize");
const config = require("../set");
const sequelize = require("./sequelize");
const Plugin = sequelize.define("Plugin", {
  name: {
    type: DataTypes.STRING,
    primaryKey: true
  },
  url: {
    type: DataTypes.STRING,
    allowNull: false
  }
}, {
  tableName: "plugin",
  timestamps: false
});
(async () => {
  await Plugin.sync();
})();
module.exports = {
  Plugin: Plugin
};