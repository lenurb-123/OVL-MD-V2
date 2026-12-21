// Statistiques d'exécution (en mémoire) affichées dans l'application KAIRO Control.
const stats = {
  demarrage: Date.now(),
  messages: 0,
  commandes: 0,
  parCommande: {},
  historique: Array(60).fill(0), // messages par minute, 60 dernières minutes
  deconnexions: [], // { debut, fin, code }
  connecte: false,
  pairingCode: null,
  pairingCodeDate: null,
  pairingAttente: null
};

setInterval(() => {
  stats.historique.push(0);
  stats.historique.shift();
}, 60000).unref();

function compterMessage() {
  stats.messages++;
  stats.historique[stats.historique.length - 1]++;
}

function compterCommande(nom) {
  stats.commandes++;
  stats.parCommande[nom] = (stats.parCommande[nom] || 0) + 1;
}

module.exports = { stats, compterMessage, compterCommande };
