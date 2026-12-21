const test = require("node:test");
const assert = require("node:assert");
const { parserEcheance } = require("../lib/rappels");

const now = new Date(2026, 11, 21, 14, 0, 0);
const p = t => parserEcheance(t.split(" "), now);

test("Rappels : durées relatives", () => {
  assert.strictEqual(p("10m x").date - now, 10 * 60000);
  assert.strictEqual(p("1h30m x").date - now, 90 * 60000);
  assert.strictEqual(p("2j x").date - now, 2 * 86400000);
  assert.deepStrictEqual(p("2h faire les courses").reste, ["faire", "les", "courses"]);
});

test("Rappels : heures précises", () => {
  assert.strictEqual(p("18h30 x").date.getHours(), 18);
  assert.strictEqual(p("à 9h x").date.getDate(), 22); // 9h déjà passée -> demain
  assert.strictEqual(p("18:00 x").date.getDate(), 21);
});

test("Rappels : dates et entrées invalides", () => {
  const d = p("25/12 9h Noël");
  assert.strictEqual(d.date.getMonth(), 11);
  assert.strictEqual(d.date.getHours(), 9);
  assert.deepStrictEqual(d.reste, ["Noël"]);
  assert.strictEqual(p("31/02 x"), null);
  assert.strictEqual(p("bonjour"), null);
});
