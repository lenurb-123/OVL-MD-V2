// Commandes d'audit web PASSIF : à utiliser uniquement sur vos sites ou avec autorisation.
const { ovlcmd } = require("../lib/ovlcmd");
const { recuperer, analyserEntetes, infosTLS, infosDNS } = require("../lib/audit");

const ICONES = { ok: "✅", warn: "⚠️", bad: "❌", info: "ℹ️" };
const AVERTISSEMENT = "\n\n_Analyse passive. N'auditez que des sites dont vous êtes propriétaire ou pour lesquels vous avez une autorisation._";

ovlcmd({
  nom_cmd: "audit",
  classe: "Sécurité",
  react: "🛡️",
  desc: "Audit passif des en-têtes de sécurité d'un site (CSP, HSTS, cookies, clickjacking...)",
  alias: ["headers", "secheaders"]
}, async (jid, ovl, { arg, repondre }) => {
  if (!arg[0]) return repondre("Usage : .audit exemple.com");
  try {
    const r = await recuperer(arg[0]);
    const a = analyserEntetes(r.headers, { https: r.url.protocol === "https:" });
    let txt = "🛡️ *Audit sécurité : " + r.url.host + "*\n";
    txt += "Note : *" + a.note + "* (" + a.score + "/100) | HTTP " + r.status + "\n";
    if (r.chaine.length > 1) txt += "Redirections : " + r.chaine.map(c => c.status).join(" ➜ ") + "\n";
    if (r.tlsInfo && !r.tlsInfo.autorise) txt += "❌ Certificat TLS invalide : " + r.tlsInfo.erreur + "\n";
    txt += "\n" + a.resultats.map(x => ICONES[x.niveau] + " *" + x.titre + "*" + (x.detail ? "\n   • " + x.detail : "")).join("\n");
    return repondre(txt + AVERTISSEMENT);
  } catch (e) {
    return repondre("❌ Audit impossible : " + e.message);
  }
});

ovlcmd({
  nom_cmd: "ssl",
  classe: "Sécurité",
  react: "🔐",
  desc: "Informations sur le certificat TLS d'un site",
  alias: ["tls", "cert"]
}, async (jid, ovl, { arg, repondre }) => {
  if (!arg[0]) return repondre("Usage : .ssl exemple.com");
  try {
    const t = await infosTLS(arg[0]);
    const etat = !t.valide ? "❌ invalide (" + t.erreur + ")" : t.joursRestants < 15 ? "⚠️ expire bientôt" : "✅ valide";
    const proto = ["TLSv1", "TLSv1.1"].includes(t.protocole) ? "❌ " + t.protocole + " (obsolète)" : "✅ " + t.protocole;
    return repondre("🔐 *TLS : " + t.hote + "*\n" +
      "État : " + etat + "\n" +
      "Protocole négocié : " + proto + "\n" +
      "Chiffrement : " + t.chiffrement + "\n" +
      "Sujet : " + t.sujet + "\nÉmetteur : " + t.emetteur + "\n" +
      "Validité : " + t.debut + " ➜ " + t.fin + " (" + t.joursRestants + " j restants)\n" +
      "Domaines couverts : " + t.san.slice(0, 10).join(", ") + (t.san.length > 10 ? "…" : ""));
  } catch (e) {
    return repondre("❌ Connexion TLS impossible : " + e.message);
  }
});

ovlcmd({
  nom_cmd: "dns",
  classe: "Sécurité",
  react: "🌐",
  desc: "Enregistrements DNS et sécurité e-mail (SPF, DMARC, CAA)",
  alias: ["dnsinfo"]
}, async (jid, ovl, { arg, repondre }) => {
  if (!arg[0]) return repondre("Usage : .dns exemple.com");
  try {
    const d = await infosDNS(arg[0]);
    const l = (t, v) => "*" + t + "* : " + (v && v.length ? [].concat(v).join(", ") : "—");
    return repondre("🌐 *DNS : " + d.domaine + "*\n" +
      [l("A", d.a), l("AAAA", d.aaaa), l("MX", d.mx), l("NS", d.ns), l("SPF", d.spf), l("DMARC", d.dmarc), l("CAA", d.caa)].join("\n") +
      (d.alertes.length ? "\n\n⚠️ *Points faibles :*\n• " + d.alertes.join("\n• ") : "\n\n✅ Aucun point faible détecté"));
  } catch (e) {
    return repondre("❌ Requête DNS impossible : " + e.message);
  }
});
