const test = require("node:test");
const assert = require("node:assert");
const { normaliserUrl, ipInterdite } = require("../lib/netsafe");
const { analyserEntetes, analyserCSP, analyserCookies } = require("../lib/audit");
const fs = require("fs");
const path = require("path");

test("SSRF : adresses internes et contournements bloqués", () => {
  for (const u of ["http://169.254.169.254/", "http://127.1/", "http://2130706433/", "http://[::1]/", "http://[::ffff:127.0.0.1]/",
    "http://10.0.0.1/", "http://192.168.1.1/", "localhost", "http://0x7f000001/", "file:///etc/passwd", "gopher://x", "http://a:b@site.com", "http://site.com:22/"]) {
    assert.throws(() => normaliserUrl(u), undefined, u);
  }
  assert.strictEqual(normaliserUrl("exemple.com").href, "https://exemple.com/");
  assert.ok(!ipInterdite("8.8.8.8"));
  assert.ok(ipInterdite("::ffff:10.1.2.3"));
});

test("Audit : site sans protections = mauvaise note", () => {
  const a = analyserEntetes({ server: "Apache/2.4.29", "set-cookie": ["sid=1; path=/"] });
  assert.ok(["E", "F"].includes(a.note), a.note);
  assert.ok(a.resultats.some(r => r.titre === "Divulgation de version"));
});

test("Audit : site bien configuré = A", () => {
  const a = analyserEntetes({
    "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
    "content-security-policy": "default-src 'self'; script-src 'self' 'nonce-abc'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "permissions-policy": "camera=()",
    "cross-origin-opener-policy": "same-origin", "set-cookie": ["sid=1; Secure; HttpOnly; SameSite=Lax"]
  });
  assert.strictEqual(a.note, "A");
});

test("CSP : unsafe-inline et wildcard signalés", () => {
  const p = analyserCSP("script-src * 'unsafe-inline' 'unsafe-eval'").problemes.join(" ");
  assert.match(p, /unsafe-inline/);
  assert.match(p, /unsafe-eval/);
  assert.match(p, /trop large/);
  // unsafe-inline toléré si un nonce est présent (ignoré par les navigateurs CSP2+)
  assert.doesNotMatch(analyserCSP("default-src 'self'; script-src 'nonce-x' 'unsafe-inline'").problemes.join(" "), /unsafe-inline/);
});

test("Cookies : attributs manquants détectés", () => {
  assert.deepStrictEqual(analyserCookies(["a=1; Secure; HttpOnly; SameSite=Strict"])[0].manque, []);
  assert.deepStrictEqual(analyserCookies(["a=1"])[0].manque, ["Secure", "HttpOnly", "SameSite"]);
});

test("Application : aucun innerHTML / eval / script inline (anti-XSS, compatible CSP stricte)", () => {
  const js = fs.readFileSync(path.join(__dirname, "../public/app/app.js"), "utf8");
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
  const html = fs.readFileSync(path.join(__dirname, "../public/app/index.html"), "utf8");
  assert.doesNotMatch(html, /<script>(?!<\/script>)|\son[a-z]+=|style=/i);
});
