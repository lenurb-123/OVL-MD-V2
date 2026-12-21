// Rappels programmés : stockés en base (survivent aux redémarrages), vérifiés toutes les 30 s.
// L'heure utilise le fuseau défini par la variable TZ (ex. TZ=Africa/Porto-Novo).
const { Op } = require("sequelize");
const { Rappel } = require("../DataBase/rappels");

const MAX_PAR_UTILISATEUR = 20;
const MAX_DELAI_JOURS = 365;

/**
 * Interprète une échéance. Formats acceptés :
 *   10m, 2h, 1j, 1h30m      -> durée relative
 *   18h30, 18:30, à 18h     -> aujourd'hui (ou demain si l'heure est passée) — "18h" seul = dans 18 heures
 *   25/12, 25/12 09:00, 25/12/2027 9h -> date précise
 * Retourne { date, reste } (reste = mots non consommés) ou null.
 */
function parserEcheance(mots, maintenant = new Date()) {
  // "à 9h" / "a 9h" : force l'interprétation comme heure précise.
  if (/^(à|a)$/i.test(mots[0] || "") && mots[1]) {
    const m = String(mots[1]).match(/^(\d{1,2})h$/i);
    if (m) mots = [m[1] + ":00", ...mots.slice(2)];
    else mots = mots.slice(1);
  }
  const [m0 = "", m1 = ""] = mots;
  const rel = m0.toLowerCase().match(/^(?:(\d+)j)?(?:(\d+)h)?(?:(\d+)m(?:in)?)?$/);
  if (rel && m0 && (rel[1] || rel[2] || rel[3]) && !/^\d+h\d+$/.test(m0)) {
    const ms = ((+rel[1] || 0) * 1440 + (+rel[2] || 0) * 60 + (+rel[3] || 0)) * 60000;
    if (ms > 0) return { date: new Date(maintenant.getTime() + ms), reste: mots.slice(1) };
  }
  const heure = s => {
    const h = String(s).toLowerCase().match(/^(\d{1,2})(?:[h:](\d{2})?)$/);
    if (!h || +h[1] > 23 || +(h[2] || 0) > 59) return null;
    return [+h[1], +(h[2] || 0)];
  };
  const hm = heure(m0);
  if (hm) {
    const d = new Date(maintenant);
    d.setHours(hm[0], hm[1], 0, 0);
    if (d <= maintenant) d.setDate(d.getDate() + 1);
    return { date: d, reste: mots.slice(1) };
  }
  const jm = m0.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (jm) {
    const h2 = heure(m1);
    const d = new Date(jm[3] ? +jm[3] : maintenant.getFullYear(), +jm[2] - 1, +jm[1], h2 ? h2[0] : 9, h2 ? h2[1] : 0, 0, 0);
    if (d.getDate() !== +jm[1]) return null; // date invalide (31/02...)
    if (!jm[3] && d <= maintenant) d.setFullYear(d.getFullYear() + 1);
    return { date: d, reste: mots.slice(h2 ? 2 : 1) };
  }
  return null;
}

async function ajouterRappel({ jid, auteur, texte, date }) {
  if (date - Date.now() > MAX_DELAI_JOURS * 86400000) throw new Error("Échéance trop lointaine (1 an max).");
  const n = await Rappel.count({ where: { auteur } });
  if (n >= MAX_PAR_UTILISATEUR) throw new Error("Limite de " + MAX_PAR_UTILISATEUR + " rappels atteinte.");
  return Rappel.create({ jid, auteur, texte: texte.slice(0, 1000), echeance: date });
}

const listerRappels = auteur => Rappel.findAll({ where: { auteur }, order: [["echeance", "ASC"]] });
const supprimerRappel = (id, auteur) => Rappel.destroy({ where: { id, auteur } });

let minuteur = null;
let socket = null;
function demarrerPlanificateur(ovl) {
  socket = ovl; // toujours utiliser la connexion la plus récente
  if (minuteur) return;
  minuteur = setInterval(async () => {
    if (!socket?.user) return;
    try {
      const dus = await Rappel.findAll({ where: { echeance: { [Op.lte]: new Date() } }, limit: 50 });
      for (const r of dus) {
        await socket.sendMessage(r.jid, {
          text: "⏰ *Rappel* pour @" + r.auteur.split("@")[0] + "\n\n" + r.texte,
          mentions: [r.auteur]
        }).catch(e => console.error("Rappel non envoyé :", e.message));
        await r.destroy();
      }
    } catch (e) {
      console.error("Planificateur de rappels :", e.message);
    }
  }, 30000);
}

module.exports = { parserEcheance, ajouterRappel, listerRappels, supprimerRappel, demarrerPlanificateur };
