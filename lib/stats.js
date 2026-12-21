// Statistiques d'exécution (en mémoire) affichées dans le dashboard.
const stats = {
  demarrage: Date.now(),
  messages: 0,
  commandes: 0,
  parCommande: {},
  deconnexions: [], // { debut, fin, code }
  connecte: false,
  pairingCode: null
};

function compterCommande(nom) {
  stats.commandes++;
  stats.parCommande[nom] = (stats.parCommande[nom] || 0) + 1;
}

module.exports = { stats, compterCommande };
