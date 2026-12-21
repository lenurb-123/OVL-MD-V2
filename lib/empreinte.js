// Déverrouillage de KAIRO Control par empreinte digitale (WebAuthn / passkeys).
//
// L'empreinte ne quitte jamais le téléphone : à l'inscription, le téléphone crée une paire de clés
// et n'envoie que la clé publique ; à chaque connexion il signe un défi aléatoire après avoir vérifié
// l'empreinte (userVerification = "required"). Le serveur vérifie la signature, le domaine (rpID),
// l'origine et le compteur anti-clonage, puis ouvre la même session qu'avec le mot de passe.
// Le mot de passe reste le moyen de secours et le seul moyen d'enregistrer un nouvel appareil.
const crypto = require("crypto");
const express = require("express");
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} = require("@simplewebauthn/server");
const { lireOption, ecrireOption } = require("../DataBase/automatisations");
const { exigerSession, ouvrirSession, memeOrigine, bloquee, noterEchec, actif, ralentir } = require("./auth");

const CLE = "passkeys";
const MAX_APPAREILS = 10;
const MAX_DEFIS = 500; // borne mémoire : empêche un flot de /options de faire grossir la Map sans fin
const defis = new Map(); // id -> { challenge, type, expire, rpID, origine }

const b64 = buf => Buffer.from(buf).toString("base64url");
const deB64 = s => new Uint8Array(Buffer.from(s, "base64url"));

async function appareils() {
  const l = await lireOption(CLE, []);
  return Array.isArray(l) ? l : [];
}

// Domaine et origine attendus, d'après la requête (derrière Railway : TRUST_PROXY=true -> https).
function contexte(req) {
  const hote = req.get("host") || "";
  return { rpID: hote.split(":")[0], origine: req.protocol + "://" + hote };
}

function nouveauDefi(type, challenge, ctx) {
  // Anti-DoS : si la Map est pleine, on retire d'abord les défis expirés, puis le plus ancien.
  if (defis.size >= MAX_DEFIS) {
    const t = Date.now();
    for (const [k, v] of defis) if (v.expire < t) defis.delete(k);
    while (defis.size >= MAX_DEFIS) defis.delete(defis.keys().next().value);
  }
  const id = crypto.randomBytes(16).toString("hex");
  defis.set(id, { challenge, type, expire: Date.now() + 120000, ...ctx });
  return id;
}
function prendreDefi(id, type) {
  const d = typeof id === "string" && defis.get(id);
  if (d) defis.delete(id);
  return d && d.type === type && d.expire > Date.now() ? d : null;
}

const nomAppareil = ua => {
  const s = String(ua || "");
  const m = s.match(/\(([^)]+)\)/);
  const base = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? (m?.[1].split(";").map(x => x.trim()).find(x => x && !/Android|Linux|^U$|^K$|wv/.test(x)) || "Android") : /Mac/.test(s) ? "Mac" : /Windows/.test(s) ? "Windows" : "Appareil";
  return base.slice(0, 40);
};

function monterEmpreinte(api) {
  const r = express.Router();

  // --- Inscription d'un appareil (session obligatoire : il faut s'être connecté par mot de passe)
  r.post("/inscription/options", exigerSession, async (req, res) => {
    const ctx = contexte(req);
    const liste = await appareils();
    if (liste.length >= MAX_APPAREILS) return res.status(400).json({ erreur: MAX_APPAREILS + " appareils maximum : retirez-en un d'abord" });
    const options = await generateRegistrationOptions({
      rpName: "KAIRO Control",
      rpID: ctx.rpID,
      userName: "proprietaire",
      userDisplayName: "Propriétaire KAIRO",
      userID: new TextEncoder().encode("kairo-proprietaire"),
      attestationType: "none",
      excludeCredentials: liste.filter(a => a.rpID === ctx.rpID).map(a => ({ id: a.id, transports: a.transports })),
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }
    });
    res.json({ id: nouveauDefi("inscription", options.challenge, ctx), options });
  });

  r.post("/inscription", exigerSession, async (req, res) => {
    const d = prendreDefi(req.body?.id, "inscription");
    if (!d) return res.status(400).json({ erreur: "Demande expirée, recommencez" });
    try {
      const v = await verifyRegistrationResponse({
        response: req.body?.reponse,
        expectedChallenge: d.challenge,
        expectedOrigin: d.origine,
        expectedRPID: d.rpID,
        requireUserVerification: true
      });
      if (!v.verified || !v.registrationInfo) return res.status(400).json({ erreur: "Empreinte non vérifiée" });
      const c = v.registrationInfo.credential;
      const liste = (await appareils()).filter(a => a.id !== c.id);
      const nom = nomAppareil(req.get("user-agent"));
      liste.push({ id: c.id, cle: b64(c.publicKey), compteur: c.counter, transports: c.transports || [], rpID: d.rpID, nom, cree: Date.now(), utilise: null });
      await ecrireOption(CLE, liste);
      console.log("🔐 Empreinte enregistrée pour KAIRO Control (" + nom + ")");
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ erreur: "Inscription refusée : " + e.message });
    }
  });

  r.get("/appareils", exigerSession, async (req, res) => {
    res.json((await appareils()).map(a => ({ id: a.id, nom: a.nom, cree: a.cree, utilise: a.utilise })));
  });

  r.delete("/appareils/:id", exigerSession, async (req, res) => {
    const avant = await appareils();
    const apres = avant.filter(a => a.id !== req.params.id);
    await ecrireOption(CLE, apres);
    if (apres.length !== avant.length) console.log("🔐 Empreinte retirée de KAIRO Control");
    res.json({ ok: apres.length !== avant.length });
  });

  // --- Connexion par empreinte (publique, mais même anti-brute-force que le mot de passe)
  r.post("/options", async (req, res) => {
    if (!actif()) return res.status(503).json({ erreur: "Application désactivée" });
    const msg = bloquee(req);
    if (msg) return res.status(429).json({ erreur: msg });
    if (!memeOrigine(req)) return res.status(403).json({ erreur: "Origine refusée" });
    const ctx = contexte(req);
    const liste = (await appareils()).filter(a => a.rpID === ctx.rpID);
    if (!liste.length) return res.status(404).json({ erreur: "Aucune empreinte enregistrée sur ce domaine" });
    const options = await generateAuthenticationOptions({
      rpID: ctx.rpID,
      userVerification: "required",
      allowCredentials: liste.map(a => ({ id: a.id, transports: a.transports }))
    });
    res.json({ id: nouveauDefi("connexion", options.challenge, ctx), options });
  });

  r.post("/connexion", async (req, res) => {
    if (!actif()) return res.status(503).json({ erreur: "Application désactivée" });
    const msg = bloquee(req);
    if (msg) return res.status(429).json({ erreur: msg });
    if (!memeOrigine(req)) return res.status(403).json({ erreur: "Origine refusée" });
    await ralentir();
    const d = prendreDefi(req.body?.id, "connexion");
    if (!d) return res.status(400).json({ erreur: "Demande expirée, recommencez" });
    const reponse = req.body?.reponse;
    const liste = await appareils();
    const a = liste.find(x => x.id === reponse?.id && x.rpID === d.rpID);
    if (!a) { noterEchec(req); return res.status(401).json({ erreur: "Appareil inconnu : reconnectez-vous avec le mot de passe" }); }
    try {
      const v = await verifyAuthenticationResponse({
        response: reponse,
        expectedChallenge: d.challenge,
        expectedOrigin: d.origine,
        expectedRPID: d.rpID,
        credential: { id: a.id, publicKey: deB64(a.cle), counter: a.compteur, transports: a.transports },
        requireUserVerification: true
      });
      if (!v.verified) throw new Error("signature invalide");
      a.compteur = v.authenticationInfo.newCounter;
      a.utilise = Date.now();
      await ecrireOption(CLE, liste);
      ouvrirSession(req, res, "empreinte · " + a.nom);
    } catch (e) {
      noterEchec(req);
      console.warn("⚠️ Échec de connexion par empreinte : " + e.message);
      res.status(401).json({ erreur: "Empreinte refusée" });
    }
  });

  api.use("/empreinte", r);
}

// Nombre d'appareils enregistrés pour ce domaine (affiché sur l'écran de connexion).
async function disponible(req) {
  const { rpID } = contexte(req);
  return (await appareils()).some(a => a.rpID === rpID);
}

setInterval(() => { const t = Date.now(); for (const [k, v] of defis) if (v.expire < t) defis.delete(k); }, 60000).unref();

module.exports = { monterEmpreinte, disponible };
