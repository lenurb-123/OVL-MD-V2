const {
  Sequelize,
  DataTypes
} = require("sequelize");
const config = require("../set");
const sequelize = require("./sequelize");
const Sudo = sequelize.define("Sudo", {
  id: {
    type: DataTypes.STRING,
    primaryKey: true
  }
}, {
  tableName: "sudo",
  timestamps: false
});
(async () => {
  await Sudo.sync();
})();
module.exports = {
  Sudo: Sudo
};