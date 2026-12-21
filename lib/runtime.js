// État partagé à l'exécution : connexion WhatsApp principale et journal récent (pour l'application).
const runtime = {
  ovl: null, // socket Baileys de la session principale
  logs: [] // { t, niveau, texte } — 200 dernières lignes
};

function journaliser(niveau, args) {
  const texte = args.map(a => (a instanceof Error ? a.message : typeof a === "object" ? safeJson(a) : String(a))).join(" ").slice(0, 400);
  runtime.logs.push({ t: Date.now(), niveau, texte });
  if (runtime.logs.length > 200) runtime.logs.shift();
}

function safeJson(o) {
  try {
    return JSON.stringify(o);
  } catch {
    return String(o);
  }
}

module.exports = { runtime, journaliser };
