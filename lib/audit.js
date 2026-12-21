// Audit PASSIF d'un site web : en-têtes de sécurité, CSP, cookies, fuites d'information, TLS, DNS.
// Aucune charge offensive n'est envoyée : une seule requête GET, comme un navigateur.
// À n'utiliser que sur des sites que vous possédez ou que vous êtes autorisé à tester.
const http = require("http");
const https = require("https");
const tls = require("tls");
const dns = require("dns").promises;
const { lookupSur, normaliserUrl } = require("./netsafe");

const UA = "Mozilla/5.0 (compatible; OVL-Audit/1.0; passive security headers check)";
const TIMEOUT = 10000;

// ---------- Récupération HTTP (redirections suivies et revalidées une par une) ----------
function requete(url) {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, {
      method: "GET",
      lookup: lookupSur,
      timeout: TIMEOUT,
      headers: { "User-Agent": UA, Accept: "text/html,*/*" },
      rejectUnauthorized: false // on veut analyser même un certificat invalide (signalé à part)
    }, res => {
      const tlsInfo = res.socket?.getPeerCertificate ? {
        autorise: res.socket.authorized,
        erreur: res.socket.authorizationError || null,
        protocole: res.socket.getProtocol?.()
      } : null;
      res.destroy(); // le corps n'est pas nécessaire
      resolve({ status: res.statusCode, headers: res.headers, tlsInfo });
    });
    req.on("timeout", () => req.destroy(new Error("Délai dépassé")));
    req.on("error", reject);
    req.end();
  });
}

async function recuperer(saisie, maxRedirections = 5) {
  let url = normaliserUrl(saisie);
  const chaine = [];
  for (let i = 0; i <= maxRedirections; i++) {
    const r = await requete(url);
    chaine.push({ url: url.href, status: r.status });
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      url = normaliserUrl(new URL(r.headers.location, url).href);
      continue;
    }
    return { url, ...r, chaine };
  }
  throw new Error("Trop de redirections");
}

// ---------- Analyse de la CSP ----------
function analyserCSP(csp) {
  const problemes = [];
  const directives = {};
  for (const partie of csp.split(";")) {
    const [nom, ...valeurs] = partie.trim().split(/\s+/);
    if (nom) directives[nom.toLowerCase()] = valeurs;
  }
  const scripts = directives["script-src"] || directives["default-src"];
  if (!directives["default-src"]) problemes.push("pas de `default-src` (aucune valeur de repli)");
  if (!scripts) problemes.push("ni `script-src` ni `default-src` : les scripts ne sont pas restreints");
  else {
    const aNonce = scripts.some(v => /^'(nonce-|sha(256|384|512)-)/.test(v));
    const strictDynamic = scripts.includes("'strict-dynamic'");
    if (scripts.includes("'unsafe-inline'") && !aNonce) problemes.push("`'unsafe-inline'` dans les scripts : la CSP n'arrête pas les XSS");
    if (scripts.includes("'unsafe-eval'")) problemes.push("`'unsafe-eval'` : eval() autorisé");
    if (scripts.some(v => v === "*" || v === "https:" || v === "http:" || v === "data:") && !strictDynamic) {
      problemes.push("source de scripts trop large (`*`, `https:` ou `data:`)");
    }
  }
  if (!directives["object-src"] && !(directives["default-src"] || []).includes("'none'")) problemes.push("`object-src` absent (conseillé : `'none'`)");
  if (!directives["base-uri"]) problemes.push("`base-uri` absent : injection de <base> possible");
  if (!directives["frame-ancestors"]) problemes.push("`frame-ancestors` absent (protection anti-clickjacking)");
  return { directives, problemes };
}

// ---------- Analyse des cookies ----------
function analyserCookies(setCookie = []) {
  const liste = Array.isArray(setCookie) ? setCookie : [setCookie];
  return liste.map(c => {
    const [paire, ...attrs] = c.split(";").map(s => s.trim());
    const nom = paire.split("=")[0];
    const a = attrs.map(x => x.toLowerCase());
    const manque = [];
    if (!a.includes("secure")) manque.push("Secure");
    if (!a.includes("httponly")) manque.push("HttpOnly");
    if (!a.some(x => x.startsWith("samesite"))) manque.push("SameSite");
    if (a.includes("samesite=none") && !a.includes("secure")) manque.push("SameSite=None sans Secure");
    return { nom, manque };
  });
}

// ---------- Analyse globale (fonction pure, testable) ----------
function analyserEntetes(headers, { https: estHttps = true } = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const resultats = []; // { niveau: ok|warn|bad|info, titre, detail, poids }
  const ajouter = (niveau, titre, detail = "", poids = 0) => resultats.push({ niveau, titre, detail, poids });

  // HTTPS / HSTS
  if (!estHttps) ajouter("bad", "HTTPS", "le site final est servi en HTTP clair", 25);
  const hsts = h["strict-transport-security"];
  if (!estHttps) { /* HSTS sans objet */ } else if (!hsts) ajouter("bad", "Strict-Transport-Security", "absent : attaque SSL-strip possible", 15);
  else {
    const maxAge = Number((hsts.match(/max-age=(\d+)/i) || [])[1] || 0);
    if (maxAge < 15552000) ajouter("warn", "Strict-Transport-Security", "max-age trop court (" + maxAge + " s, conseillé ≥ 6 mois)", 5);
    else ajouter("ok", "Strict-Transport-Security", hsts + (/includesubdomains/i.test(hsts) ? "" : " (ajouter includeSubDomains)"));
  }

  // CSP
  const csp = h["content-security-policy"];
  const cspRO = h["content-security-policy-report-only"];
  let csPInfo = null;
  if (!csp) ajouter("bad", "Content-Security-Policy", cspRO ? "présente uniquement en mode report-only (non bloquante)" : "absente : aucune défense en profondeur contre les XSS", 20);
  else {
    csPInfo = analyserCSP(csp);
    if (csPInfo.problemes.length) ajouter("warn", "Content-Security-Policy", csPInfo.problemes.join("\n   • "), Math.min(15, csPInfo.problemes.length * 4));
    else ajouter("ok", "Content-Security-Policy", "solide");
  }

  // Clickjacking
  const xfo = h["x-frame-options"];
  const fa = csPInfo?.directives["frame-ancestors"];
  if (!xfo && !fa) ajouter("bad", "Anti-clickjacking", "ni X-Frame-Options ni CSP frame-ancestors", 10);
  else ajouter("ok", "Anti-clickjacking", xfo ? "X-Frame-Options: " + xfo : "frame-ancestors " + fa.join(" "));

  // Divers en-têtes
  if (String(h["x-content-type-options"]).toLowerCase() !== "nosniff") ajouter("warn", "X-Content-Type-Options", "absent (conseillé : nosniff)", 5);
  else ajouter("ok", "X-Content-Type-Options", "nosniff");
  if (!h["referrer-policy"]) ajouter("warn", "Referrer-Policy", "absent : l'URL complète peut fuiter vers les sites tiers", 4);
  else ajouter("ok", "Referrer-Policy", h["referrer-policy"]);
  if (!h["permissions-policy"]) ajouter("info", "Permissions-Policy", "absent (caméra, micro, géoloc non restreints)", 2);
  else ajouter("ok", "Permissions-Policy", "présent");
  if (!h["cross-origin-opener-policy"]) ajouter("info", "Cross-Origin-Opener-Policy", "absent", 1);

  // CORS
  const acao = h["access-control-allow-origin"];
  if (acao === "*" && String(h["access-control-allow-credentials"]).toLowerCase() === "true") {
    ajouter("bad", "CORS", "`*` + credentials : configuration dangereuse", 15);
  } else if (acao === "*") ajouter("info", "CORS", "Access-Control-Allow-Origin: * (normal pour une API publique)", 0);

  // Fuites d'information
  const fuites = ["server", "x-powered-by", "x-aspnet-version", "x-aspnetmvc-version", "x-generator"]
    .filter(k => h[k] && (k !== "server" || /\d/.test(h[k])))
    .map(k => k + ": " + h[k]);
  if (fuites.length) ajouter("warn", "Divulgation de version", fuites.join("\n   • "), 4);

  // Cookies
  const cookies = analyserCookies(h["set-cookie"] || []);
  const faibles = cookies.filter(c => c.manque.length);
  if (faibles.length) ajouter("warn", "Cookies", faibles.map(c => c.nom + " : manque " + c.manque.join(", ")).join("\n   • "), Math.min(10, faibles.length * 3));
  else if (cookies.length) ajouter("ok", "Cookies", cookies.length + " cookie(s) correctement protégé(s)");

  const penalite = resultats.reduce((s, r) => s + r.poids, 0);
  const score = Math.max(0, 100 - penalite);
  const note = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 45 ? "D" : score >= 30 ? "E" : "F";
  return { score, note, resultats, cookies };
}

// ---------- TLS ----------
function infosTLS(saisie) {
  const url = normaliserUrl(saisie);
  const port = Number(url.port) || 443;
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: url.hostname, port, servername: url.hostname, lookup: lookupSur, rejectUnauthorized: false, timeout: TIMEOUT
    }, () => {
      const cert = socket.getPeerCertificate();
      const fin = new Date(cert.valid_to);
      const res = {
        hote: url.hostname,
        protocole: socket.getProtocol(),
        chiffrement: socket.getCipher()?.name,
        valide: socket.authorized,
        erreur: socket.authorizationError || null,
        sujet: cert.subject?.CN,
        emetteur: cert.issuer?.O || cert.issuer?.CN,
        debut: cert.valid_from,
        fin: cert.valid_to,
        joursRestants: Math.floor((fin - Date.now()) / 86400000),
        san: (cert.subjectaltname || "").replace(/DNS:/g, "").split(", ").filter(Boolean)
      };
      socket.end();
      resolve(res);
    });
    socket.on("timeout", () => socket.destroy(new Error("Délai dépassé")));
    socket.on("error", reject);
  });
}

// ---------- DNS (SPF, DMARC, CAA...) ----------
async function infosDNS(domaine) {
  const d = normaliserUrl(domaine).hostname;
  const essai = p => p.catch(() => []);
  const [a, aaaa, mx, ns, txt, caa, dmarc] = await Promise.all([
    essai(dns.resolve4(d)), essai(dns.resolve6(d)), essai(dns.resolveMx(d)), essai(dns.resolveNs(d)),
    essai(dns.resolveTxt(d)), essai(dns.resolveCaa(d)), essai(dns.resolveTxt("_dmarc." + d))
  ]);
  const txtPlats = txt.map(t => t.join(""));
  const spf = txtPlats.find(t => t.startsWith("v=spf1")) || null;
  const dmarcRec = dmarc.map(t => t.join("")).find(t => t.startsWith("v=DMARC1")) || null;
  const alertes = [];
  if (mx.length && !spf) alertes.push("Aucun SPF : n'importe qui peut usurper des e-mails @" + d);
  if (spf && /[+?]all\b/.test(spf)) alertes.push("SPF permissif (" + spf.match(/[+?]all/)[0] + ")");
  if (mx.length && !dmarcRec) alertes.push("Aucun DMARC");
  if (dmarcRec && /p=none/i.test(dmarcRec)) alertes.push("DMARC en p=none (surveillance seulement)");
  if (!caa.length) alertes.push("Aucun enregistrement CAA (toute autorité peut émettre un certificat)");
  return { domaine: d, a, aaaa, mx: mx.map(m => m.exchange), ns, spf, dmarc: dmarcRec, caa: caa.map(c => c.issue || c.issuewild).filter(Boolean), alertes };
}

module.exports = { recuperer, analyserEntetes, analyserCSP, analyserCookies, infosTLS, infosDNS };
