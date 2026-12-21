const {
  Sequelize,
  DataTypes
} = require("sequelize");
const config = require("../set");
const {
  get_session
} = require("./session");
const sequelize = require("./sequelize");
const Connect = sequelize.define("Connect", {
  numero: {
    type: DataTypes.STRING,
    primaryKey: true
  },
  session_id: {
    type: DataTypes.STRING,
    allowNull: false
  }
}, {
  tableName: "connect",
  timestamps: false
});
(async () => {
  await Connect.sync();
})();
async function saveSecondSession(_0x279fe4) {
  let _0x55a30b = await get_session(_0x279fe4);
  let _0x4cf276 = _0x55a30b.creds;
  if (!_0x4cf276) {
    console.error("❌ Session invalide pour l’ID : " + _0x279fe4);
    return false;
  }
  let _0x3dc990;
  try {
    _0x3dc990 = typeof _0x4cf276 === "string" ? JSON.parse(_0x4cf276) : _0x4cf276;
  } catch (_0x2c943f) {
    console.error("❌ Erreur de parsing JSON :", _0x2c943f.message);
    return false;
  }
  if (!_0x3dc990?.me?.id) {
    console.error("❌ Numéro introuvable dans les creds");
    return false;
  }
  const _0x433da6 = _0x3dc990.me.id.split(":")[0];
  try {
    await Connect.upsert({
      numero: _0x433da6,
      session_id: _0x279fe4
    });
    console.log("✅ Session enregistrée : " + _0x433da6 + " ➜ " + _0x279fe4);
    return true;
  } catch (_0x3b00f2) {
    console.error("❌ Erreur lors de l'enregistrement :", _0x3b00f2.message);
    return false;
  }
}
async function getSecondSession(_0x215df1) {
  const _0xcb9131 = await Connect.findByPk(_0x215df1);
  if (!_0xcb9131) {
    return null;
  }
  const _0x5b013d = await get_session(_0xcb9131.session_id);
  return _0x5b013d || null;
}
async function getSecondAllSessions() {
  const _0x41aec8 = await Connect.findAll({
    attributes: ["numero", "session_id"]
  });
  return _0x41aec8.map(_0x1dc2b0 => ({
    numero: _0x1dc2b0.numero,
    session_id: _0x1dc2b0.session_id
  }));
}
async function deleteSecondSession(_0x556835) {
  return await Connect.destroy({
    where: {
      numero: _0x556835
    }
  });
}
module.exports = {
  saveSecondSession: saveSecondSession,
  getSecondSession: getSecondSession,
  getSecondAllSessions: getSecondAllSessions,
  deleteSecondSession: deleteSecondSession
};