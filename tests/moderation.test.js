const test = require("node:test");
const assert = require("node:assert");
const { analyserMessage, extraireUrls } = require("../lib/phishing");
const { motInterdit } = require("../lib/filtre");

test("Phishing : arnaques détectées", () => {
  for (const t of [
    "Félicitations vous avez gagné du crédit MTN, cliquez ici http://mtn-bonus.xyz/claim",
    "https://whatsapp-verify-account.com/login",
    "https://xn--pypal-4ve.com",
    "http://192.168.1.10/paypal/login",
    "envoie moi le code que tu as reçu"
  ]) assert.ok(analyserMessage(t).suspect, t);
});

test("Phishing : liens légitimes non signalés", () => {
  for (const t of ["https://www.whatsapp.com/download", "https://github.com/lenurb-123", "Salut, on se voit à 18h ?", "https://youtu.be/abc"]) {
    assert.ok(!analyserMessage(t).suspect, t);
  }
  assert.deepStrictEqual(extraireUrls("voir https://a.com/x, et www.b.org."), ["https://a.com/x", "www.b.org"]);
});

test("Filtre : contournements attrapés, faux positifs évités", () => {
  const mots = ["connard", "arnaque"];
  for (const t of ["Espèce de C0NN4RD", "c.o.n.n.a.r.d", "connnnnard", "c'est une ARNAQUE"]) assert.ok(motInterdit(t, mots), t);
  for (const t of ["il est connu", "personne", "Arnaud est là"]) assert.strictEqual(motInterdit(t, mots), null, t);
});
