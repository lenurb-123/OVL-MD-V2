// Tests d'intrusion de l'API KAIRO Control : authentification, CSRF, origine, liste blanche, brute force.
const test = require("node:test");
const assert = require("node:assert");
const express = require("express");
const config = require("../set");

// Les journaux du serveur perturbent le canal du lanceur de tests : on les coupe ici.
for (const k of ["log", "info", "warn"]) console[k] = () => {};

config.DASHBOARD_PASSWORD = "mot-de-passe-de-test-123";
const { monterApi } = require("../lib/api");

let base, serveur;
test.before(async () => {
  const app = express();
  monterApi(app);
  await new Promise(ok => { serveur = app.listen(0, "127.0.0.1", ok); });
  base = "http://127.0.0.1:" + serveur.address().port;
});
test.after(() => serveur.close());

const appel = (chemin, { methode = "GET", corps, cookie, csrf, origine } = {}) => fetch(base + "/api" + chemin, {
  method: methode,
  headers: {
    ...(corps ? { "Content-Type": "application/json" } : {}),
    ...(cookie ? { Cookie: cookie } : {}),
    ...(csrf ? { "X-Kairo-CSRF": csrf } : {}),
    ...(origine !== null ? { Origin: origine || base } : {})
  },
  body: corps ? JSON.stringify(corps) : undefined
});

async function seConnecter() {
  const r = await appel("/login", { methode: "POST", corps: { password: config.DASHBOARD_PASSWORD } });
  assert.strictEqual(r.status, 200);
  const cookie = r.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  return { cookie: cookie.split(";")[0], csrf: (await r.json()).csrf };
}

test("API : routes protégées sans session = 401", async () => {
  for (const c of ["/etat", "/reglages", "/groupes", "/journal", "/rappels", "/commandes"]) {
    assert.strictEqual((await appel(c)).status, 401, c);
  }
  assert.strictEqual((await appel("/actions/redemarrer", { methode: "POST" })).status, 401);
});

test("API : login depuis une autre origine refusé", async () => {
  const r = await appel("/login", { methode: "POST", corps: { password: config.DASHBOARD_PASSWORD }, origine: "https://evil.example" });
  assert.strictEqual(r.status, 403);
});

test("API : CSRF — écriture sans jeton ou depuis une origine tierce refusée", async () => {
  const { cookie, csrf } = await seConnecter();
  assert.strictEqual((await appel("/etat", { cookie })).status, 200);
  assert.strictEqual((await appel("/reglages", { methode: "PATCH", corps: { MODE: "private" }, cookie })).status, 403);
  assert.strictEqual((await appel("/reglages", { methode: "PATCH", corps: { MODE: "private" }, cookie, csrf: "0".repeat(64) })).status, 403);
  assert.strictEqual((await appel("/reglages", { methode: "PATCH", corps: { MODE: "private" }, cookie, csrf, origine: "https://evil.example" })).status, 403);
});

test("API : liste blanche — eval/plugins non activables, valeurs validées", async () => {
  const { cookie, csrf } = await seConnecter();
  const patch = corps => appel("/reglages", { methode: "PATCH", corps, cookie, csrf });
  for (const corps of [{ ENABLE_EVAL: true }, { ENABLE_PLUGINS: true }, { NUMERO_OWNER: "1" }, { PREFIXE: "<script>" }, { CMD_RATE_LIMIT: -1 }, { MODE: "root" }]) {
    assert.strictEqual((await patch(corps)).status, 400, JSON.stringify(corps));
  }
  assert.strictEqual(config.ENABLE_EVAL === true, false);
  assert.strictEqual((await appel("/groupes/..%2F..%2Fetc", { methode: "PATCH", corps: {}, cookie, csrf })).status, 400);
});

test("API : brute force bloqué après 5 échecs", async () => {
  const statuts = [];
  for (let i = 0; i < 6; i++) statuts.push((await appel("/login", { methode: "POST", corps: { password: "mauvais-mdp-" + i } })).status);
  assert.deepStrictEqual(statuts, [401, 401, 401, 401, 401, 429]);
  // même avec le bon mot de passe, l'IP reste bloquée
  assert.strictEqual((await appel("/login", { methode: "POST", corps: { password: config.DASHBOARD_PASSWORD } })).status, 429);
});
