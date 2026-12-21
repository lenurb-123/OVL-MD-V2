const fs = require("fs");
const axios = require("axios");
const path = require("path");
const {
  execFile
} = require("child_process");
const config = require("../set");
// Nom de paquet npm valide (avec scope optionnel). Empêche l'injection de commandes shell.
const NPM_NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;
let evt = require("../lib/ovlcmd");
const {
  Plugin
} = require("../DataBase/plugin");
const {
  delay,
  jidDecode
} = require("@whiskeysockets/baileys");
function extractNpmModules(_0x47579e) {
  const _0xeb47f4 = /require\s*\(\s*['"]([^\.\/][^'"]*)['"]\s*\)/g;
  const _0x5c83ba = new Set();
  let _0x6ba148;
  while ((_0x6ba148 = _0xeb47f4.exec(_0x47579e)) !== null) {
    _0x5c83ba.add(_0x6ba148[1]);
  }
  let _0x44e87a = {};
  try {
    _0x44e87a = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf-8"));
  } catch {}
  const _0x53882f = _0x44e87a.dependencies || {};
  const _0x4afa73 = _0x44e87a.devDependencies || {};
  return [..._0x5c83ba].filter(_0x58abe2 => !_0x53882f[_0x58abe2] && !_0x4afa73[_0x58abe2]);
}
function installModules(_0x314aa4) {
  const mods = _0x314aa4.map(m => m.split("/").slice(0, m.startsWith("@") ? 2 : 1).join("/")).filter(m => NPM_NAME.test(m));
  if (!mods.length) {
    return Promise.resolve();
  }
  return new Promise((_0x126332, _0x3d5fe8) => {
    execFile("npm", ["install", "--no-save", "--ignore-scripts", ...mods], {
      cwd: path.resolve(__dirname, "../")
    }, _0x356bc0 => _0x356bc0 ? _0x3d5fe8(_0x356bc0) : _0x126332());
  });
}
async function installpg() {
  if (!config.ENABLE_PLUGINS) {
    return;
  }
  const _0x32f71c = path.join(__dirname, "../plugins");
  if (!fs.existsSync(_0x32f71c)) {
    fs.mkdirSync(_0x32f71c, {
      recursive: true
    });
  }
  const _0x56ebd7 = await Plugin.findAll();
  for (const {
    name: _0x34b311,
    url: _0x1ca9e5
  } of _0x56ebd7) {
    const _0x46652e = path.join(_0x32f71c, _0x34b311 + ".js");
    if (fs.existsSync(_0x46652e)) {
      continue;
    }
    try {
      const _0x51bc54 = (await axios.get(_0x1ca9e5)).data;
      fs.writeFileSync(_0x46652e, _0x51bc54);
      const _0x57031e = extractNpmModules(_0x51bc54);
      if (_0x57031e.length) {
        await installModules(_0x57031e);
      }
    } catch {}
  }
}
let isReloading = false;
async function reloadCommands() {
  if (isReloading) {
    return;
  }
  if (!Array.isArray(evt.cmd)) {
    return;
  }
  isReloading = true;
  try {
    evt.cmd.length = 0;
    if (Array.isArray(evt.func)) evt.func.length = 0;
    const _0x4986b8 = async (_0x4dfb0b, _0x3c3615) => {
      if (!fs.existsSync(_0x4dfb0b)) {
        return;
      }
      const _0x3d5e43 = fs.readdirSync(_0x4dfb0b).filter(_0x402346 => path.extname(_0x402346).toLowerCase() === ".js");
      console.log("📂 Chargement des " + _0x3c3615 + " :");
      for (const _0x5cfd3d of _0x3d5e43) {
        const _0xa70488 = path.join(_0x4dfb0b, _0x5cfd3d);
        await delay(50);
        try {
          delete require.cache[require.resolve(_0xa70488)];
          require(_0xa70488);
          console.log("  ✓ " + _0x5cfd3d);
        } catch (_0x7326fa) {
          console.log("  ✗ " + _0x5cfd3d + " — erreur : " + _0x7326fa.message);
        }
      }
    };
    await _0x4986b8(path.join(__dirname, "../cmd"), "commandes");
    await _0x4986b8(path.join(__dirname, "../plugins"), "plugins");
  } finally {
    isReloading = false;
  }
}
module.exports = {
  extractNpmModules: extractNpmModules,
  installModules: installModules,
  installpg: installpg,
  reloadCommands: reloadCommands
};