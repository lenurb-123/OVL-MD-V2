// Protection anti-SSRF pour toute requête vers une URL fournie par un utilisateur.
//
// Pourquoi : sans ça, ".audit http://169.254.169.254/latest/meta-data/" lirait les identifiants
// cloud du serveur, et ".audit http://localhost:3000" sonderait les services internes.
// La vérification se fait dans le "lookup" DNS appelé à CHAQUE connexion (redirections
// comprises), ce qui bloque aussi le DNS rebinding (le domaine résout vers une IP publique
// lors du contrôle, puis vers 127.0.0.1 au moment de la connexion).
const dns = require("dns");
const net = require("net");

const bloquees = new net.BlockList();
for (const [ip, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]
]) bloquees.addSubnet(ip, prefix, "ipv4");
for (const [ip, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["64:ff9b::", 96]
]) bloquees.addSubnet(ip, prefix, "ipv6");

function ipInterdite(ip) {
  const famille = net.isIP(ip);
  if (!famille) return true;
  // IPv4 encapsulée dans IPv6 (::ffff:127.0.0.1)
  const m = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (m) return bloquees.check(m[1], "ipv4");
  return bloquees.check(ip, famille === 6 ? "ipv6" : "ipv4");
}

// Remplace dns.lookup : refuse si UNE des adresses résolues est interne.
function lookupSur(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  dns.lookup(hostname, { ...options, all: true }, (err, adresses) => {
    if (err) return callback(err);
    const interdite = adresses.find(a => ipInterdite(a.address));
    if (interdite) {
      const e = new Error("Adresse interne refusée (" + interdite.address + ")");
      e.code = "ESSRF";
      return callback(e);
    }
    if (options.all) return callback(null, adresses);
    callback(null, adresses[0].address, adresses[0].family);
  });
}

// Normalise et valide l'URL saisie (http/https uniquement, ports web uniquement).
function normaliserUrl(saisie) {
  let brut = String(saisie || "").trim();
  if (!brut) throw new Error("URL manquante");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(brut)) brut = "https://" + brut;
  const url = new URL(brut);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Seuls http:// et https:// sont acceptés");
  if (url.username || url.password) throw new Error("Identifiants dans l'URL refusés");
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) throw new Error("Port non autorisé");
  const hote = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(hote) && ipInterdite(hote)) throw new Error("Adresse interne refusée");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(hote)) throw new Error("Hôte interne refusé");
  return url;
}

// Marqueur reconnu par le pare-feu sortant (lib/parefeu.js) : requête d'audit protégée contre le SSRF.
lookupSur.kairoAudit = true;

module.exports = { ipInterdite, lookupSur, normaliserUrl };
