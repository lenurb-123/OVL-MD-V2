const fs = require("fs");
const path = require("path");
const {
  delay,
  DisconnectReason,
  jidDecode
} = require("@whiskeysockets/baileys");
const {
  execSync
} = require("child_process");
let evt = require("../lib/ovlcmd");
const pkg = require("../package");
const config = require("../set");
const {
  manage_env
} = require("../lib/manage_env");
const {
  installpg,
  reloadCommands
} = require("../lib/plugin");
let restartCount = 0;
let wasOpen = false;
const decodeJid = _0x10055a => {
  if (!_0x10055a) {
    return _0x10055a;
  }
  if (/:\d+@/gi.test(_0x10055a)) {
    const _0x4aa1f1 = jidDecode(_0x10055a) || {};
    return _0x4aa1f1.user && _0x4aa1f1.server && _0x4aa1f1.user + "@" + _0x4aa1f1.server || _0x10055a;
  }
  return _0x10055a;
};
async function installMissingDependencies() {
  const _0x2bc793 = require("../package.json");
  const _0x2719a3 = {
    ..._0x2bc793.dependencies,
    ..._0x2bc793.devDependencies
  };
  const _0x1edcbd = [];
  for (const _0x58a365 of Object.keys(_0x2719a3 || {})) {
    try {
      require.resolve(_0x58a365);
    } catch {
      _0x1edcbd.push(_0x58a365 + "@" + _0x2719a3[_0x58a365]);
    }
  }
  if (!_0x1edcbd.length) {
    return;
  }
  console.log("⚙️ Installation des dépendances manquantes : " + _0x1edcbd.join(", "));
  try {
    execSync("npm install " + _0x1edcbd.join(" "), {
      stdio: "inherit"
    });
    console.log("✅ Dépendances installées.");
  } catch (_0x11bee2) {
    console.error("❌ Erreur installation npm :", _0x11bee2.message);
  }
}
async function connection_update(_0x31a4e4, _0x1ff32d, _0x2cc3de, _0x364c05 = null, authDir = null) {
  const {
    connection: _0x31b176,
    lastDisconnect: _0x34855c
  } = _0x31a4e4;
  switch (_0x31b176) {
    case "connecting":
      console.log("🌍 Connexion en cours...");
      break;
    case "open":
      console.log("\n╭─────────────────╮\n│                  \n│   🎉 OVL BOT ONLINE 🎉  \n│                  \n╰─────────────────╯\n");
      console.log("🔄 Synchronisation des variables d'environnement...");
      await manage_env();
      console.log("✅ Variables synchronisées.");
      await installpg();
      await installMissingDependencies();
      await reloadCommands();
      await delay(1000);
      if (!wasOpen) {
        const _0x268cf9 = "╭───〔 🤖 𝙊𝙑𝙇 𝘽𝙊𝙏 〕───⬣\n│ ߷ *Etat*       ➜ Connecté ✅\n│ ߷ *Préfixe*    ➜ " + config.PREFIXE + "\n│ ߷ *Mode*       ➜ " + config.MODE + "\n│ ߷ *Commandes*  ➜ " + evt.cmd.length + "\n│ ߷ *Version*    ➜ " + pkg.version + "\n│ ߷ *Développeur*➜ Ainz\n╰──────────────⬣";
        console.log(_0x268cf9);
        await _0x1ff32d.sendMessage(decodeJid(_0x1ff32d.user.id), {
          text: _0x268cf9,
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedNewsletterMessageInfo: {
              newsletterJid: "120363371282577847@newsletter",
              newsletterName: "OVL-MD"
            }
          }
        });
      }
      wasOpen = true;
      restartCount = 0;
      await delay(10000);
      if (_0x364c05) {
        await _0x364c05();
      }
      break;
    case "close":
      const _0x13e39d = _0x34855c?.error?.output?.statusCode;
      if (_0x13e39d === DisconnectReason.loggedOut) {
        // Session révoquée depuis le téléphone : on efface les clés pour permettre un nouvel appairage.
        console.log("⛔ Déconnecté : session révoquée. Redémarrez le bot pour obtenir un nouveau code d'appairage.");
        if (authDir) {
          fs.rmSync(authDir, { recursive: true, force: true });
        }
        try {
          await require("../DataBase/auth_backup").deleteAuthBackup(path.basename(authDir || ""));
        } catch {}
      } else {
        // Backoff exponentiel (5 s → 5 min max), sans limite de tentatives.
        restartCount++;
        const attente = Math.min(5000 * 2 ** (restartCount - 1), 300000);
        console.log("⚠️ Connexion perdue (code " + _0x13e39d + "), nouvelle tentative dans " + Math.round(attente / 1000) + " s...");
        await delay(attente);
        _0x2cc3de();
      }
      break;
  }
}
module.exports = connection_update;