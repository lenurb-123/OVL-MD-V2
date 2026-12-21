// Tests d'intrusion du déverrouillage par empreinte (WebAuthn).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

for (const k of ["log", "info", "warn"]) console[k] = () => {};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kairo-empreinte-"));
delete process.env.DATABASE;
const express = require("express");
const config = require("../set");
config.DASHBOARD_PASSWORD = "mot-de-passe-de-test-123";
const { monterApi } = require("../lib/api");
const { ecrireOption } = require("../DataBase/automatisations");

let base, serveur;
test.before(async () => {
  const app = express();
  monterApi(app);
  await new Promise(ok => { serveur = app.listen(0, "127.0.0.1", ok); });
  base = "http://127.0.0.1:" + serveur.address().port;
});
test.after(() => serveur.close());

const post = (chemin, corps, entetes = {}) => fetch(base + "/api" + chemin, {
  method: "POST", headers: { "Content-Type": "application/json", Origin: base, ...entetes }, body: JSON.stringify(corps || {})
});

test("inscription impossible sans session (mot de passe obligatoire)", async () => {
  assert.strictEqual((await post("/empreinte/inscription/options")).status, 401);
  assert.strictEqual((await post("/empreinte/inscription", { id: "x", reponse: {} })).status, 401);
  assert.strictEqual((await fetch(base + "/api/empreinte/appareils")).status, 401);
});

test("aucune empreinte enregistrée : connexion refusée, session indique empreinte=false", async () => {
  assert.strictEqual((await post("/empreinte/options")).status, 404);
  const s = await (await fetch(base + "/api/session")).json();
  assert.strictEqual(s.empreinte, false);
});

test("origine étrangère refusée", async () => {
  assert.strictEqual((await post("/empreinte/options", {}, { Origin: "https://pirate.example" })).status, 403);
});

test("réponse falsifiée refusée, défi à usage unique, blocage après 5 échecs", async () => {
  await ecrireOption("passkeys", [{ id: "Y3JlZA", cle: "AAAA", compteur: 0, transports: [], rpID: "127.0.0.1", nom: "Test", cree: Date.now() }]);
  const s = await (await fetch(base + "/api/session")).json();
  assert.strictEqual(s.empreinte, true);
  const o = await (await post("/empreinte/options")).json();
  assert.ok(o.id && o.options.challenge);
  assert.strictEqual(o.options.userVerification, "required");
  const faux = { id: "Y3JlZA", rawId: "Y3JlZA", type: "public-key", response: { clientDataJSON: "e30", authenticatorData: "AAAA", signature: "AAAA" }, clientExtensionResults: {} };
  assert.strictEqual((await post("/empreinte/connexion", { id: o.id, reponse: faux })).status, 401);
  assert.strictEqual((await post("/empreinte/connexion", { id: o.id, reponse: faux })).status, 400, "le défi ne doit servir qu'une fois");
  for (let i = 0; i < 4; i++) {
    const d = await (await post("/empreinte/options")).json();
    await post("/empreinte/connexion", { id: d.id, reponse: faux });
  }
  assert.strictEqual((await post("/empreinte/options")).status, 429);
  assert.strictEqual((await post("/login", { password: config.DASHBOARD_PASSWORD })).status, 429, "blocage partagé avec le mot de passe");
});
