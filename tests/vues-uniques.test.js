// Vues uniques : le média est retrouvé grâce à l'identifiant du message cité, même quand
// WhatsApp a retiré directPath du message cité.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
for (const k of ["log", "info", "warn"]) console[k] = () => {};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kairo-vu-"));
const vues = require("../lib/vuesUniques");

test("vue unique mémorisée puis retrouvée par stanzaId (clés reconstruites)", () => {
  vues.memoriser({ key: { id: "ID1" }, message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: "image/jpeg", directPath: "/v/t62/x", mediaKey: { 0: 1, 1: 2 }, viewOnce: true, caption: "c" } } } } });
  const r = vues.retrouver({ stanzaId: "ID1" }, { imageMessage: { viewOnce: true } });
  assert.strictEqual(r.type, "image");
  assert.strictEqual(r.noeud.directPath, "/v/t62/x");
  assert.deepStrictEqual([...r.noeud.mediaKey], [1, 2]);
});

test("messages d'erreur clairs", () => {
  assert.match(vues.retrouver({ stanzaId: "INCONNU" }, { imageMessage: { viewOnce: true } }).erreur, /Impossible de récupérer/);
  assert.match(vues.retrouver({}, { imageMessage: { mimetype: "image/jpeg" } }).erreur, /pas en vue unique/);
  assert.match(vues.retrouver({}, { conversation: "salut" }).erreur, /Répondez/);
});

test("un message normal n'est pas mémorisé", () => {
  vues.memoriser({ key: { id: "ID2" }, message: { imageMessage: { mimetype: "image/jpeg", directPath: "/x", mediaKey: "AQI=" } } });
  assert.ok(vues.retrouver({ stanzaId: "ID2" }, null).erreur);
});
