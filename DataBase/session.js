const fs = require("fs");
const path = require("path");
const axios = require("axios");
async function get_session(_0x520b34) {
  if (!_0x520b34) {
    throw new Error("ID requis");
  }
  const _0x5d81eb = "https://ovl-web.koyeb.app/getsession?id=" + _0x520b34;
  try {
    const _0x1af5fa = await axios.get(_0x5d81eb);
    if (!_0x1af5fa.data) {
      return null;
    }
    return {
      creds: _0x1af5fa.data.creds,
      keys: _0x1af5fa.data.keys
    };
  } catch (_0x2d559b) {
    if (_0x2d559b.response && _0x2d559b.response.status === 404) {
      return null;
    }
    throw new Error("Erreur API: " + _0x2d559b.message);
  }
}
async function restaureAuth(_0x410ad3, _0x7d2400, _0x4402dc) {
  const _0x3b1a7c = path.join(require("../lib/donnees").DOSSIER, "auth");
  if (!fs.existsSync(_0x3b1a7c)) {
    fs.mkdirSync(_0x3b1a7c, {
      recursive: true
    });
  }
  const _0x1cadea = path.join(_0x3b1a7c, _0x410ad3);
  if (!fs.existsSync(_0x1cadea)) {
    fs.mkdirSync(_0x1cadea, {
      recursive: true
    });
  }
  fs.writeFileSync(path.join(_0x1cadea, "creds.json"), JSON.stringify(_0x7d2400));
  if (_0x4402dc && Object.keys(_0x4402dc).length > 0) {
    for (const _0x2823f9 in _0x4402dc) {
      fs.writeFileSync(path.join(_0x1cadea, _0x2823f9 + ".json"), JSON.stringify(_0x4402dc[_0x2823f9]));
    }
  }
}
module.exports = {
  get_session: get_session,
  restaureAuth: restaureAuth
};