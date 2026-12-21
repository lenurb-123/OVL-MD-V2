// Automatismes réglés depuis l'application : validation, encodage des valeurs historiques,
// filtre de contacts des statuts et mots de remplacement temporaires (vues uniques).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

for (const k of ["log", "info", "warn"]) console[k] = () => {};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kairo-auto-"));
delete process.env.DATABASE;

const auto = require("../lib/automatisations");
const evt = require("../lib/ovlcmd");
const raccourcis = require("../lib/raccourcis");
const { pret } = require("../DataBase/automatisations");

test.before(async () => {
  await pret;
  for (const m of ["../DataBase/wa_conf", "../DataBase/chatbot"]) {
    const mod = require(m);
    for (const modele of Object.values(mod)) if (modele?.sync) await modele.sync();
  }
  if (!evt.cmd.some(c => c.nom_cmd === "vv")) evt.cmd.push({ nom_cmd: "vv", alias: [], fonction: async () => {} });
});

test("anti-suppression : conversion vers et depuis le format des commandes", () => {
  assert.deepStrictEqual(auto.lireAntidelete("pm/status-org"), { actif: true, types: ["pm", "status"], destination: "org" });
  assert.deepStrictEqual(auto.lireAntidelete("all-pv").types, ["pm", "gc", "status"]);
  assert.strictEqual(auto.lireAntidelete("non").actif, false);
  assert.strictEqual(auto.ecrireAntidelete({ actif: true, types: ["gc", "pm"], destination: "pv" }), "pm/gc-pv");
  assert.strictEqual(auto.ecrireAntidelete({ actif: true, types: ["pm", "gc", "status"], destination: "org" }), "all-org");
  assert.strictEqual(auto.ecrireAntidelete({ actif: false, types: ["pm"], destination: "pv" }), "non");
});

test("modifier : valeurs valides enregistrées, invalides refusées", async () => {
  const r = await auto.modifier({ statuts: { voir: true, liker: true, emojis: ["🔥", "💚"] }, messages: { presence: "ecrit", antiappel: true } });
  assert.strictEqual(r.statuts.voir, true);
  assert.strictEqual(r.statuts.liker, true);
  assert.deepStrictEqual(r.statuts.emojis, ["🔥", "💚"]);
  assert.strictEqual(r.messages.presence, "ecrit");
  for (const mauvais of [
    { statuts: { emojis: ["abc"] } },
    { statuts: { emojis: ["<img>"] } },
    { statuts: { voir: "oui" } },
    { messages: { presence: "invisible" } },
    { statuts: { filtre: { mode: "seulement", numeros: ["12"] } } },
    { antisuppression: { actif: true, types: [] } },
    { inconnu: {} }
  ]) await assert.rejects(auto.modifier(mauvais), auto.ErreurValidation, JSON.stringify(mauvais));
});

test("délai du like : défaut 5–15, bornes, fixe vs aléatoire, conversion ms", async () => {
  // défaut
  const d0 = await auto.lireDelaiLike();
  assert.deepStrictEqual(d0, { min: 5, max: 15 });
  // enregistrement d'un délai fixe
  let r = await auto.modifier({ statuts: { liker: true, emojis: ["💚"], delai: { min: 5, max: 5 } } });
  assert.deepStrictEqual(r.statuts.delai, { min: 5, max: 5 });
  assert.strictEqual(await auto.delaiLikeMs(), 5 * 60000); // fixe = exact
  // délai aléatoire : toujours dans [min, max]
  await auto.modifier({ statuts: { delai: { min: 5, max: 15 } } });
  for (let i = 0; i < 50; i++) {
    const ms = await auto.delaiLikeMs();
    assert.ok(ms >= 5 * 60000 && ms <= 15 * 60000, "délai hors bornes : " + ms);
  }
  // immédiat
  await auto.modifier({ statuts: { delai: { min: 0, max: 0 } } });
  assert.strictEqual(await auto.delaiLikeMs(), 0);
  // valeurs invalides refusées
  for (const mauvais of [
    { statuts: { delai: { min: -1, max: 5 } } },
    { statuts: { delai: { min: 10, max: 5 } } },
    { statuts: { delai: { min: 0, max: 5000 } } },
    { statuts: { delai: { min: "a", max: 5 } } },
    { statuts: { delai: "5" } }
  ]) await assert.rejects(auto.modifier(mauvais), auto.ErreurValidation, JSON.stringify(mauvais));
  // on remet le défaut pour ne pas perturber les autres tests
  await auto.modifier({ statuts: { delai: { min: 5, max: 15 } } });
});

test("filtre des statuts : seulement / sauf, numéro ou LID", async () => {
  const ms = (participant, alt) => ({ key: { remoteJid: "status@broadcast", participant, participantAlt: alt } });
  await auto.modifier({ statuts: { filtre: { mode: "seulement", numeros: ["+229 97 00 00 01"] } } });
  assert.strictEqual(await auto.statutAutorise(ms("22997000001@s.whatsapp.net")), true);
  assert.strictEqual(await auto.statutAutorise(ms("123456789@lid", "22997000001@s.whatsapp.net")), true);
  assert.strictEqual(await auto.statutAutorise(ms("22996000002@s.whatsapp.net")), false);
  await auto.modifier({ statuts: { filtre: { mode: "sauf", numeros: ["22997000001"] } } });
  assert.strictEqual(await auto.statutAutorise(ms("22997000001@s.whatsapp.net")), false);
  assert.strictEqual(await auto.statutAutorise(ms("22996000002@s.whatsapp.net")), true);
  await auto.modifier({ statuts: { filtre: { mode: "tous", numeros: [] } } });
  assert.strictEqual(await auto.statutAutorise(ms("22996000002@s.whatsapp.net")), true);
});

test("mot temporaire : remplace .vv, ignore les messages normaux, expire", async () => {
  await assert.rejects(raccourcis.ajouter({ cmd: "vv", mot: "deux mots", minutes: 60, sansPrefixe: true }), raccourcis.ErreurRaccourci);
  await assert.rejects(raccourcis.ajouter({ cmd: "vv", mot: "vv", minutes: 60, sansPrefixe: true }), raccourcis.ErreurRaccourci);
  await assert.rejects(raccourcis.ajouter({ cmd: "vv", mot: "ok", minutes: 0, sansPrefixe: true }), raccourcis.ErreurRaccourci);
  await raccourcis.ajouter({ cmd: "vv", mot: "OK", minutes: 60, sansPrefixe: true });
  const vue = { imageMessage: { viewOnce: true } };
  assert.strictEqual((await raccourcis.resoudre({ avecPrefixe: true, nom: "ok" })).commande?.nom_cmd, "vv");
  assert.strictEqual((await raccourcis.resoudre({ avecPrefixe: false, texte: "ok", cite: vue })).commande?.nom_cmd, "vv");
  assert.strictEqual((await raccourcis.resoudre({ avecPrefixe: false, texte: "ok", cite: { conversation: "salut" } })).commande, null);
  assert.strictEqual((await raccourcis.resoudre({ avecPrefixe: false, texte: "ok" })).commande, null);
  assert.strictEqual((await raccourcis.resoudre({ avecPrefixe: true, nom: "vv" })).bloquee, true);
  assert.strictEqual(await raccourcis.retirer("ok"), true);
  assert.strictEqual((await raccourcis.resoudre({ avecPrefixe: true, nom: "vv" })).bloquee, false);
});
