// Filtre de mots interdits résistant aux contournements simples
// (accents, majuscules, leet speak "c0nn4rd", lettres répétées "connnnard", séparateurs "c.o.n").
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", $: "s", "€": "e", "!": "i" };

function normaliser(texte) {
  return String(texte || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[0134578@$€!]/g, c => LEET[c] ?? c)
    .replace(/(.)\1{2,}/g, "$1$1");
}

/** Retourne le premier mot interdit trouvé, ou null. */
function motInterdit(texte, mots) {
  if (!mots?.length) return null;
  const norm = normaliser(texte);
  const compact = norm.replace(/[^a-z0-9]/g, ""); // attrape "c.o.n.n.a.r.d"
  for (const mot of mots) {
    const m = normaliser(mot).replace(/[^a-z0-9 ]/g, "");
    if (!m) continue;
    const re = new RegExp("(^|[^a-z0-9])" + m.replace(/ /g, "[^a-z0-9]*") + "($|[^a-z0-9])");
    if (re.test(norm) || (m.length >= 5 && compact.includes(m.replace(/ /g, "")))) return mot;
  }
  return null;
}

module.exports = { normaliser, motInterdit };
