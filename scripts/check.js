// Vérification rapide : charge tous les modules et commandes sans se connecter à WhatsApp.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
let erreurs = 0;
for (const dir of ["DataBase", "lib", "Ovl_events", "cmd"]) {
  for (const f of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(".js"))) {
    try {
      require(path.join(root, dir, f));
    } catch (e) {
      erreurs++;
      console.error("✗ " + dir + "/" + f + " : " + e.message);
    }
  }
}
const { cmd, func } = require("../lib/ovlcmd");
const { retirees } = require("../lib/parefeu");
if (process.argv.includes("--tiers")) {
  for (const r of retirees) console.log("🔒 " + r.nom.padEnd(16) + " " + (r.classe || "").padEnd(16) + " " + r.hotes.join(", "));
}
console.log(retirees.length + " commande(s) retirée(s) par le pare-feu (services tiers bloqués).");
console.log((erreurs ? "❌ " + erreurs + " erreur(s)" : "✅ Tous les modules se chargent") + " — " + cmd.length + " commandes, " + func.length + " fonctions.");
setTimeout(() => process.exit(erreurs ? 1 : 0), 1500);
