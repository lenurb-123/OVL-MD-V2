// WhatsApp fait passer par le même canal (status@broadcast) les nouveaux statuts ET des événements
// techniques : suppression, modification, réaction… Seuls les vrais statuts doivent être vus ou likés.
const EVENEMENTS = ["protocolMessage", "reactionMessage", "encReactionMessage", "editedMessage", "pollUpdateMessage", "secretEncryptedMessage", "keepInChatMessage", "pinInChatMessage"];
const ENVELOPPES = ["senderKeyDistributionMessage", "messageContextInfo"];
const REVOKE = 0; // ProtocolMessage.Type.REVOKE

// Le message est-il un événement technique (et non un contenu publié par quelqu'un) ?
const estEvenement = ms => {
  const cles = Object.keys(ms?.message || {}).filter(k => ms.message[k] != null && !ENVELOPPES.includes(k));
  return !cles.length || cles.some(k => EVENEMENTS.includes(k));
};
const estNouveauStatut = ms => ms?.key?.remoteJid === "status@broadcast" && !ms.key.fromMe && !estEvenement(ms);

// Identifiant du message supprimé si ms est une suppression, sinon null.
function idSupprime(ms) {
  const p = ms?.message?.protocolMessage;
  return p?.key?.id && (p.type ?? REVOKE) === REVOKE ? p.key.id : null;
}

// Statuts supprimés récemment : annule les vues et likes encore en attente de leur délai.
const supprimes = new Set();
const MAX_SUPPRIMES = 2000;
function noterSuppression(ms) {
  const id = ms?.key?.remoteJid === "status@broadcast" ? idSupprime(ms) : null;
  if (!id) return;
  supprimes.add(id);
  if (supprimes.size > MAX_SUPPRIMES) supprimes.delete(supprimes.values().next().value);
}
const estSupprime = id => supprimes.has(id);

module.exports = { estEvenement, estNouveauStatut, idSupprime, noterSuppression, estSupprime };
