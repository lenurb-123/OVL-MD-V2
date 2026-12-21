const {
  Sequelize,
  DataTypes
} = require("sequelize");
const config = require("../set");
const sequelize = require("./sequelize");
const Bans = sequelize.define("Bans", {
  id: {
    type: DataTypes.STRING,
    primaryKey: true
  },
  type: {
    type: DataTypes.ENUM("user", "group"),
    allowNull: false
  }
}, {
  tableName: "bans",
  timestamps: false
});
const OnlyAdmins = sequelize.define("OnlyAdmins", {
  id: {
    type: DataTypes.STRING,
    primaryKey: true
  }
}, {
  tableName: "onlyadmins",
  timestamps: false
});
(async () => {
  await Bans.sync();
  await OnlyAdmins.sync();
})();
module.exports = {
  Bans: Bans,
  OnlyAdmins: OnlyAdmins
};