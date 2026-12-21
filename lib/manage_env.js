const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const ENV_FILE = path.join(process.cwd(), ".env");
const CONFIG_ENV_FILE = path.join(process.cwd(), "config_env.json");
const keysToSync = ["PREFIXE", "NOM_OWNER", "NUMERO_OWNER", "MODE", "SESSION_ID", "STICKER_PACK_NAME", "STICKER_AUTHOR_NAME", "DATABASE", "NOM_BOT"];
function manage_env() {
  const _0xec6686 = {};
  keysToSync.forEach(_0xa66dc4 => {
    _0xec6686[_0xa66dc4] = process.env[_0xa66dc4] || "";
  });
  dotenv.config({
    override: true
  });
  if (!fs.existsSync(CONFIG_ENV_FILE)) {
    fs.writeFileSync(CONFIG_ENV_FILE, JSON.stringify(_0xec6686, null, 2), "utf8");
  }
  if (!fs.existsSync(ENV_FILE)) {
    let _0x4cc7c2 = "";
    keysToSync.forEach(_0x2b69a0 => {
      _0x4cc7c2 += _0x2b69a0 + "=" + (_0xec6686[_0x2b69a0] || "") + "\n";
    });
    fs.writeFileSync(ENV_FILE, _0x4cc7c2, "utf8");
  }
  let _0x458c1f = JSON.parse(fs.readFileSync(CONFIG_ENV_FILE, "utf8"));
  let _0x110045 = false;
  keysToSync.forEach(_0x5430aa => {
    if (_0x458c1f[_0x5430aa] !== _0xec6686[_0x5430aa]) {
      _0x110045 = true;
      _0x458c1f[_0x5430aa] = _0xec6686[_0x5430aa];
      updateEnvFile(ENV_FILE, _0x5430aa, _0xec6686[_0x5430aa]);
    }
  });
  if (_0x110045) {
    fs.writeFileSync(CONFIG_ENV_FILE, JSON.stringify(_0x458c1f, null, 2), "utf8");
  }
}
function updateEnvFile(_0x2b21a7, _0x5d0f89, _0x4b0891) {
  let _0x3882bd = fs.existsSync(_0x2b21a7) ? fs.readFileSync(_0x2b21a7, "utf8") : "";
  const _0x2baba8 = new RegExp("^" + _0x5d0f89 + "=.*$", "m");
  if (_0x4b0891 === null) {
    if (_0x2baba8.test(_0x3882bd)) {
      _0x3882bd = _0x3882bd.replace(_0x2baba8, "").replace(/\n{2,}/g, "\n").trim() + "\n";
    }
  } else if (_0x2baba8.test(_0x3882bd)) {
    _0x3882bd = _0x3882bd.replace(_0x2baba8, _0x5d0f89 + "=" + (_0x4b0891 || ""));
  } else {
    if (_0x3882bd.length > 0 && !_0x3882bd.endsWith("\n")) {
      _0x3882bd += "\n";
    }
    _0x3882bd += _0x5d0f89 + "=" + (_0x4b0891 || "") + "\n";
  }
  fs.writeFileSync(_0x2b21a7, _0x3882bd, "utf8");
}
module.exports = {
  manage_env: manage_env,
  updateEnvFile: updateEnvFile
};