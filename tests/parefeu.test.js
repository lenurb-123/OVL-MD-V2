// Pare-feu sortant : les services tiers sont bloqués quelle que soit la bibliothèque utilisée.
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const parefeu = require("../lib/parefeu");
parefeu.installer();
const axios = require("axios");
const { lookupSur } = require("../lib/netsafe");

test("Pare-feu : hôtes autorisés et bloqués", () => {
  for (const h of ["web.whatsapp.com", "mmg.whatsapp.net", "api.anthropic.com", "api.github.com", "files.catbox.moe", "localhost", "127.0.0.1"]) {
    assert.ok(parefeu.hoteAutorise(h), h);
  }
  for (const h of ["catbox.moe", "api-ovl.koyeb.app", "ovl-web.koyeb.app", "en.ephoto360.com", "uta-f1kg.onrender.com", "whatsapp.net.evil.com", "evilwhatsapp.net", "api.anthropic.com.attaquant.io"]) {
    assert.ok(!parefeu.hoteAutorise(h), h);
  }
});

test("Pare-feu : axios, fetch et http bloqués vers un service tiers", async () => {
  await assert.rejects(axios.get("https://api-ovl.koyeb.app/attp?text=x"), /Service tiers bloqué/);
  await assert.rejects(axios.post("https://catbox.moe/user/api.php", "x"), /Service tiers bloqué/);
  await assert.rejects(fetch("https://uta-f1kg.onrender.com/chatbot?text=secret"), /Service tiers bloqué/);
  assert.throws(() => http.get("http://en.ephoto360.com/"), /Service tiers bloqué/);
  assert.throws(() => http.request({ host: "pastebin.com", port: 80 }), /Service tiers bloqué/);
});

test("Pare-feu : HOTES_AUTORISES réactive un service précis, l'audit reste possible", () => {
  process.env.HOTES_AUTORISES = "api.openweathermap.org";
  assert.ok(parefeu.hoteAutorise("api.openweathermap.org"));
  assert.ok(!parefeu.hoteAutorise("api.jikan.moe"));
  delete process.env.HOTES_AUTORISES;
  // Requête d'audit (lookup anti-SSRF) : autorisée vers n'importe quel site public.
  const req = http.request({ host: "exemple-audit.invalid", port: 80, lookup: lookupSur });
  req.on("error", () => {});
  req.destroy();
});

test("Pare-feu : commandes dépendant d'un service tiers retirées du menu", () => {
  require("../cmd/Conversion");
  require("../cmd/Logo");
  const { cmd } = require("../lib/ovlcmd");
  const noms = cmd.map(c => c.nom_cmd);
  assert.ok(!noms.includes("attp") && !noms.includes("url") && !noms.includes("dragonball"));
  assert.ok(parefeu.retirees.some(r => r.nom === "attp"));
  assert.ok(noms.includes("sticker"));
});
