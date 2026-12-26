// Suppression d'un statut : ni nouveau like, ni nouvelle vue, et l'avis reste chez soi.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
for (const k of ["log", "info", "warn"]) console[k] = () => {};
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kairo-st-"));
delete process.env.DATABASE;

const auto = require("../lib/automatisations");
const statuts = require("../lib/statuts");
const like = require("../Ovl_events/Message_upsert_events/like_status");
const vue = require("../Ovl_events/Message_upsert_events/lecture_status");
const antidelete = require("../Ovl_events/Message_upsert_events/antidelete");
const { pret } = require("../DataBase/automatisations");

const AUTEUR = "22997000001@s.whatsapp.net", MOI = "22990000000@s.whatsapp.net";
const cle = id => ({ remoteJid: "status@broadcast", fromMe: false, id, participant: AUTEUR });
const photo = id => ({ key: cle(id), message: { imageMessage: { caption: "x" } } });
const suppression = (id, cible) => ({ key: cle(id), message: { senderKeyDistributionMessage: {}, protocolMessage: { type: 0, key: cle(cible) } } });
const faux = () => { const envois = [], lus = []; return { envois, lus, sendMessage: async (jid, c) => { envois.push({ jid, c }); }, readMessages: async k => { lus.push(...k); } }; };

test.before(async () => {
  await pret;
  for (const m of ["../DataBase/wa_conf", "../DataBase/chatbot"]) for (const x of Object.values(require(m))) if (x?.sync) await x.sync();
  await auto.modifier({ statuts: { voir: true, liker: true, emojis: ["💚"], delai: { min: 0, max: 0 } } });
});

test("un vrai statut est liké et vu ; suppression, réaction et modification ne le sont pas", async () => {
  const o = faux();
  await like(o, photo("A"), null, MOI, AUTEUR); await vue(o, photo("A"));
  assert.strictEqual(o.envois.length, 1); assert.strictEqual(o.lus.length, 1);
  for (const ms of [suppression("B", "A"), { key: cle("C"), message: { reactionMessage: { text: "🔥" } } }, { key: cle("D"), message: { editedMessage: {} } }]) {
    await like(o, ms, null, MOI, AUTEUR); await vue(o, ms);
  }
  assert.strictEqual(o.envois.length, 1); assert.strictEqual(o.lus.length, 1);
});

test("statut supprimé pendant le délai : like et vue en attente annulés", async t => {
  await auto.modifier({ statuts: { delai: { min: 5, max: 5 } } });
  const o = faux(), echeances = [];
  const st = t.mock.method(global, "setTimeout", fn => { echeances.push(fn); return { unref() {} }; });
  const reel = st.mock.restore.bind(st.mock);
  const programmer = async id => { const avant = echeances.length; await like(o, photo(id), null, MOI, AUTEUR); await vue(o, photo(id)); return echeances.slice(avant).filter(f => /estSupprime/.test(String(f))); };
  const e1 = await programmer("E"), e2 = await programmer("F");
  reel();
  assert.strictEqual(e1.length, 2); assert.strictEqual(e2.length, 2);
  statuts.noterSuppression(suppression("G", "E"));
  for (const f of [...e1, ...e2]) await f();
  assert.deepStrictEqual(o.envois.map(e => e.c.react.key.id), ["F"]);
  assert.deepStrictEqual(o.lus.map(k => k.id), ["F"]);
});

test("anti-suppression : avis de statut envoyé chez soi uniquement, même en « Dans la discussion »", async () => {
  await auto.modifier({ antisuppression: { actif: true, types: ["status"], destination: "org" } });
  const o = faux();
  await antidelete(o, suppression("H", "A"), AUTEUR, "protocolMessage", () => photo("A"), "status@broadcast", MOI);
  assert.strictEqual(o.envois.length, 2);
  assert.ok(o.envois.every(e => e.jid === MOI));
  assert.match(o.envois[0].c.text, /Envoyé par : @22997000001/);
  const edition = { key: cle("I"), message: { protocolMessage: { type: 14, key: cle("A") } } };
  await antidelete(o, edition, AUTEUR, "protocolMessage", () => photo("A"), "status@broadcast", MOI);
  assert.strictEqual(o.envois.length, 2);
});
