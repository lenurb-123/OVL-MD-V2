// KAIRO Control — logique de la PWA.
// Sécurité : aucune donnée n'est insérée sous forme de HTML (textContent + <template> uniquement),
// aucun script ni style inline (compatible CSP 'self'), jeton CSRF envoyé sur chaque écriture.
"use strict";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const moinsDeMouvement = matchMedia("(prefers-reduced-motion: reduce)").matches;
const vibrer = ms => { try { navigator.vibrate?.(ms); } catch {} };

let csrf = null;
let flux = null;
let dernierEtat = null;
let reglages = null;
const ORDRE = ["accueil", "auto", "groupes", "commandes", "activite", "reglages"];
const PALIERS_LENT = [0, 5, 10, 30, 60, 300, 900, 3600];

// ---------------------------------------------------------------- API
async function api(chemin, { methode = "GET", corps } = {}) {
  const opts = { method: methode, credentials: "same-origin", headers: {} };
  if (corps !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(corps);
  }
  if (methode !== "GET" && csrf) opts.headers["X-Kairo-CSRF"] = csrf;
  const r = await fetch("/api" + chemin, opts);
  let data = {};
  try { data = await r.json(); } catch {}
  if (r.status === 401 && chemin !== "/login") { afficherLogin(); throw new Error("Session expirée"); }
  if (!r.ok) throw new Error(data.erreur || "Erreur " + r.status);
  return data;
}

// ---------------------------------------------------------------- Toasts
function toast(texte, type = "ok") {
  const t = document.createElement("div");
  t.className = "toast";
  t.dataset.type = type;
  t.textContent = texte;
  $("#toasts").append(t);
  vibrer(type === "erreur" ? [30, 40, 30] : 12);
  setTimeout(() => {
    t.classList.add("sort");
    t.addEventListener("animationend", () => t.remove(), { once: true });
  }, 2600);
}

async function avecChargement(bouton, fn) {
  bouton.classList.add("charge");
  bouton.disabled = true;
  try { return await fn(); } finally { bouton.classList.remove("charge"); bouton.disabled = false; }
}

// ---------------------------------------------------------------- Formatage
const nf = new Intl.NumberFormat("fr-FR");
function duree(ms) {
  const s = Math.floor(ms / 1000), j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  if (j) return j + " j " + h + " h";
  if (h) return h + " h " + m + " min";
  return m + " min";
}
const heure = t => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const dateCourte = t => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const lent = s => s === 0 ? "Désactivé" : s < 60 ? s + " s" : s < 3600 ? s / 60 + " min" : "1 h";

// Compteur animé (ease-out) vers la nouvelle valeur.
function animerNombre(el, cible) {
  const depart = Number(el.dataset.v || 0);
  el.dataset.v = cible;
  if (moinsDeMouvement || depart === cible) { el.textContent = nf.format(cible); return; }
  const t0 = performance.now(), d = 900;
  const pas = t => {
    const p = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - p, 4);
    el.textContent = nf.format(Math.round(depart + (cible - depart) * e));
    if (p < 1) requestAnimationFrame(pas);
  };
  requestAnimationFrame(pas);
}

// ---------------------------------------------------------------- Connexion
function afficherLogin() {
  fermerFlux();
  $("#ecran-app").hidden = true;
  $("#ecran-login").hidden = false;
  setTimeout(() => { if ($("#btn-empreinte").hidden) $("#mdp").focus(); }, 300);
  fetch("/api/session", { credentials: "same-origin" }).then(r => r.json()).then(s => { $("#btn-empreinte").hidden = !(s.empreinte && webauthnDispo()); }).catch(() => {});
}

async function afficherApp() {
  $("#ecran-login").hidden = true;
  $("#ecran-app").hidden = false;
  requestAnimationFrame(() => placerIndicateur());
  document.fonts?.ready.then(() => placerIndicateur());
  ouvrirFlux();
  chargerReglages();
}

$("#form-login").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget, btn = $("button", form), err = $("#login-erreur");
  err.textContent = "";
  try {
    const r = await avecChargement(btn, () => api("/login", { methode: "POST", corps: { password: $("#mdp").value } }));
    csrf = r.csrf;
    $("#mdp").value = "";
    vibrer(20);
    transition(() => afficherApp());
  } catch (ex) {
    err.textContent = ex.message;
    form.classList.remove("secousse");
    void form.offsetWidth;
    form.classList.add("secousse");
    vibrer([40, 50, 40]);
  }
});

// ---------------------------------------------------------------- Temps réel
function ouvrirFlux() {
  fermerFlux();
  if ("EventSource" in window) {
    flux = new EventSource("/api/flux");
    flux.onmessage = e => { try { majEtat(JSON.parse(e.data)); } catch {} };
    flux.onerror = () => {
      majPill("hors-ligne", "Hors ligne");
      // EventSource se reconnecte seul ; on vérifie si la session est encore valide.
      api("/session").then(s => { if (!s.connecte) afficherLogin(); }).catch(() => {});
    };
  } else {
    const tick = () => api("/etat").then(majEtat).catch(() => {});
    tick();
    flux = { close: clearInterval.bind(null, setInterval(tick, 4000)) };
  }
}
function fermerFlux() { flux?.close(); flux = null; }

function majPill(etat, texte) {
  const p = $("#pill-etat");
  p.dataset.etat = etat;
  $("b", p).textContent = texte;
  document.body.dataset.etat = etat;
}

function majEtat(e) {
  const premier = !dernierEtat;
  dernierEtat = e;
  const etat = e.connecte ? "en-ligne" : e.pairingCode ? "attente" : "hors-ligne";
  majPill(etat, e.connecte ? "En ligne" : e.pairingCode ? "Appairage" : "Déconnecté");
  $("#noyau").dataset.etat = etat;
  $("#hero-titre").textContent = e.connecte ? (e.nom || "KAIRO") + " est actif" : e.pairingCode ? "En attente d'appairage" : "Bot déconnecté";
  $("#hero-sous").textContent = e.connecte ? "Opérationnel depuis " + duree(e.uptime)
    : e.pairingCode ? "Saisissez le code ci-dessous dans WhatsApp"
    : e.pairingAttente ? "WhatsApp limite les demandes de code : prochain code vers " + heure(e.pairingAttente)
    : "Reconnexion automatique en cours…";
  $("#hero-numero").textContent = e.numero ? "+" + e.numero : "Bot WhatsApp";

  const carte = $("#carte-code");
  carte.hidden = !e.pairingCode;
  if (e.pairingCode) $("#code-appairage").textContent = e.pairingCode.replace(/-/g, "").replace(/(.{4})(?=.)/, "$1-");
  if (e.pairingCode && e.pairingCodeAge != null) {
    const s = Math.round(e.pairingCodeAge / 1000);
    $("#code-age").textContent = "Généré il y a " + (s < 60 ? s + " s" : Math.floor(s / 60) + " min " + (s % 60) + " s") + " · valable environ 2 min, un nouveau code arrive tout seul";
  }

  animerNombre($('[data-kpi="messages"]'), e.messages);
  animerNombre($('[data-kpi="commandes"]'), e.commandes);
  animerNombre($('[data-kpi="memoire"]'), e.memoire);
  animerNombre($('[data-kpi="nbCommandes"]'), e.nbCommandes);
  $('[data-kpi="uptime"]').textContent = duree(e.uptime);

  dessinerSpark(e.historique || [], premier);
  remplirTop(e.top || []);
  remplirCoupures(e.deconnexions || []);
}

function dessinerSpark(h, animer) {
  if (!h.length) return;
  const W = 300, H = 70, max = Math.max(1, ...h);
  const pts = h.map((v, i) => [i * W / Math.max(1, h.length - 1), H - 6 - (v / max) * (H - 14)]);
  // Courbe lissée (Catmull-Rom → Bézier)
  let d = "M" + pts[0].join(",");
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  $("#spark-ligne").setAttribute("d", d);
  $("#spark-aire").setAttribute("d", d + ` L${W},${H} L0,${H} Z`);
  if (animer) $("#spark").classList.add("dessine");
  else $("#spark-ligne").style.setProperty("stroke-dashoffset", "0");
}

function vider(el) { while (el.firstChild) el.firstChild.remove(); }

// Icônes 3D (Fluent Emoji 3D, licence MIT) : un emoji -> une image WebP auto-hébergée.
// Si l'icône n'existe pas (nouvelle commande…), on affiche l'emoji d'origine.
const code3d = e => [...e].map(c => c.codePointAt(0).toString(16)).filter(h => h !== "fe0f").join("-");
function icone3d(emoji, taille = 28) {
  if (!emoji) { const s = document.createElement("span"); s.textContent = "•"; return s; }
  const img = new Image(taille, taille);
  img.className = "ico3d";
  img.alt = "";
  img.decoding = "async";
  img.loading = "lazy";
  img.src = "icons/3d/" + code3d(emoji) + ".webp";
  img.addEventListener("error", () => { const s = document.createElement("span"); s.textContent = emoji; img.replaceWith(s); }, { once: true });
  return img;
}

function ligneVide(el, texte, emoji) {
  const li = document.createElement("li");
  li.className = "vide" + (emoji ? " vide-illustre" : "");
  if (emoji) li.append(icone3d(emoji, 56));
  const t = document.createElement("span");
  t.textContent = texte;
  li.append(t);
  el.append(li);
}

let signatureTop = "";
function remplirTop(top) {
  const sig = JSON.stringify(top);
  if (sig === signatureTop) return;
  signatureTop = sig;
  const ol = $("#top");
  vider(ol);
  if (!top.length) return ligneVide(ol, "Aucune commande utilisée pour l'instant", "🏆");
  const max = top[0][1];
  top.forEach(([nom, n], i) => {
    const li = document.createElement("li");
    li.className = "ligne-simple";
    li.style.setProperty("--i", i);
    const barre = document.createElement("span");
    barre.className = "barre";
    barre.style.setProperty("width", Math.max(6, n / max * 100) + "%");
    const a = document.createElement("span"); a.textContent = nom; a.style.setProperty("position", "relative");
    const b = document.createElement("span"); b.className = "meta"; b.textContent = nf.format(n); b.style.setProperty("position", "relative");
    li.append(barre, a, b);
    ol.append(li);
  });
}

let signatureCoupures = "";
function remplirCoupures(liste) {
  const sig = JSON.stringify(liste);
  if (sig === signatureCoupures) return;
  signatureCoupures = sig;
  const ul = $("#coupures");
  vider(ul);
  if (!liste.length) return ligneVide(ul, "Aucune coupure depuis le démarrage", "🎉");
  liste.forEach((c, i) => {
    const li = document.createElement("li");
    li.className = "ligne-simple";
    li.style.setProperty("--i", i);
    const a = document.createElement("span"); a.textContent = dateCourte(c.debut);
    const b = document.createElement("span"); b.className = "meta";
    b.textContent = (c.fin ? duree(c.fin - c.debut) : "en cours") + (c.code ? " · code " + c.code : "");
    li.append(a, b);
    ul.append(li);
  });
}

$("#btn-copier").addEventListener("click", async () => {
  const code = dernierEtat?.pairingCode;
  if (!code) return;
  try { await navigator.clipboard.writeText(code.replace(/-/g, "")); toast("Code copié"); } catch { toast("Copie impossible", "erreur"); }
});

// ---------------------------------------------------------------- Navigation (View Transitions)
function transition(maj, sens) {
  document.documentElement.dataset.sens = sens || "avant";
  if (!document.startViewTransition || moinsDeMouvement) return maj();
  return document.startViewTransition(maj);
}

let vueActive = "accueil";
const chargeurs = { auto: chargerAuto, groupes: chargerGroupes, commandes: chargerCommandes, activite: chargerActivite, reglages: chargerReglages };

function allerVers(cible) {
  if (cible === vueActive) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  const sens = ORDRE.indexOf(cible) > ORDRE.indexOf(vueActive) ? "avant" : "arriere";
  vibrer(8);
  $$(".tab").forEach(t => { if (t.dataset.cible === cible) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current"); });
  placerIndicateur(cible, true);
  const vt = Boolean(document.startViewTransition) && !moinsDeMouvement;
  transition(() => {
    $$(".vue").forEach(v => {
      v.hidden = v.dataset.vue !== cible;
      v.classList.toggle("entre-avant", false);
      v.classList.toggle("entre-arriere", false);
      v.classList.toggle("cascade", false);
      if (!v.hidden && !moinsDeMouvement) {
        [...v.children].forEach((el, i) => el.style.setProperty("--n", Math.min(i, 10)));
        void v.offsetWidth;
        v.classList.add("cascade");
        if (!vt) v.classList.add(sens === "arriere" ? "entre-arriere" : "entre-avant");
      }
    });
    window.scrollTo(0, 0);
  }, sens);
  vueActive = cible;
  history.replaceState(null, "", "#" + cible);
  chargeurs[cible]?.();
}
$$(".tab").forEach(t => t.addEventListener("click", () => allerVers(t.dataset.cible)));

// Pastille de l'onglet actif : placée d'après la position réelle du bouton (alignement exact).
function placerIndicateur(cible = vueActive, saut = false) {
  const tab = $('.tab[data-cible="' + cible + '"]'), ind = $(".tab-indicateur");
  if (!tab || !ind) return;
  ind.style.setProperty("--x", (tab.offsetLeft + 3) + "px");
  ind.style.setProperty("--w", (tab.offsetWidth - 6) + "px");
  if (saut && !moinsDeMouvement) { ind.classList.toggle("saute", false); void ind.offsetWidth; ind.classList.add("saute"); }
}
addEventListener("resize", () => placerIndicateur());
addEventListener("orientationchange", () => setTimeout(placerIndicateur, 250));

// Glissement horizontal entre onglets
(() => {
  let x0 = null, y0 = 0;
  $("#vues").addEventListener("touchstart", e => {
    if (e.target.closest("input, .chips, .segment, .emojis-choix")) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  $("#vues").addEventListener("touchend", e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * .6) return;
    const i = ORDRE.indexOf(vueActive) + (dx < 0 ? 1 : -1);
    if (ORDRE[i]) allerVers(ORDRE[i]);
  }, { passive: true });
})();

// ---------------------------------------------------------------- Segments (pastille à ressort)
function placerPastille(seg) {
  const actif = $$("button", seg).find(b => b.getAttribute("aria-selected") === "true" || b.classList.contains("actif"));
  const p = $(".segment-pastille", seg);
  if (!actif || !p) return;
  p.style.setProperty("--w", actif.offsetWidth + "px");
  p.style.setProperty("--x", (actif.offsetLeft - 4) + "px");
}
function choisirSegment(seg, valeur, attr = "valeur") {
  $$("button", seg).forEach(b => {
    const ok = b.dataset[attr] === valeur;
    b.setAttribute("aria-selected", String(ok));
    b.classList.toggle("actif", ok);
  });
  placerPastille(seg);
}
addEventListener("resize", () => $$(".segment").forEach(placerPastille));

// ---------------------------------------------------------------- Bottom sheet
const sheet = $("#sheet");
let elementAvantSheet = null;
function ouvrirSheet(titre, contenu) {
  elementAvantSheet = document.activeElement;
  $("#sheet-titre").textContent = titre;
  const c = $("#sheet-contenu");
  vider(c);
  c.append(contenu);
  sheet.hidden = false;
  sheet.style.setProperty("--glisse", "0px");
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add("ouvert")));
  vibrer(10);
  setTimeout(() => $(".sheet-panneau").focus?.(), 50);
}
function fermerSheet() {
  sheet.classList.remove("ouvert");
  sheet.style.setProperty("--glisse", "0px");
  setTimeout(() => { sheet.hidden = true; elementAvantSheet?.focus?.(); }, moinsDeMouvement ? 0 : 420);
}
sheet.addEventListener("click", e => { if (e.target.closest("[data-fermer]")) fermerSheet(); });
addEventListener("keydown", e => { if (e.key === "Escape" && !sheet.hidden) fermerSheet(); });
$(".sheet-panneau").tabIndex = -1;

// Glisser vers le bas pour fermer
(() => {
  const panneau = $(".sheet-panneau");
  let y0 = null, dy = 0, t0 = 0;
  panneau.addEventListener("touchstart", e => {
    if (panneau.scrollTop > 0 || e.target.closest("input, .chips-mots, .liste-contacts")) return;
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now();
    sheet.classList.add("glisse");
  }, { passive: true });
  panneau.addEventListener("touchmove", e => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    sheet.style.setProperty("--glisse", (dy < 0 ? 0 : dy) + "px");
  }, { passive: true });
  panneau.addEventListener("touchend", () => {
    if (y0 === null) return;
    sheet.classList.remove("glisse");
    const vitesse = dy / Math.max(1, Date.now() - t0);
    y0 = null;
    if (dy > 120 || vitesse > .6) fermerSheet();
    else sheet.style.setProperty("--glisse", "0px");
  });
})();

function confirmer(titre, texte, libelle) {
  return new Promise(ok => {
    const box = document.createElement("div");
    box.className = "confirmer";
    const p = document.createElement("p"); p.textContent = texte;
    const oui = document.createElement("button"); oui.className = "btn btn-danger"; oui.type = "button"; oui.textContent = libelle;
    const non = document.createElement("button"); non.className = "btn btn-secondaire"; non.type = "button"; non.textContent = "Annuler";
    oui.onclick = () => { fermerSheet(); ok(true); };
    non.onclick = () => { fermerSheet(); ok(false); };
    box.append(p, oui, non);
    ouvrirSheet(titre, box);
  });
}

// ---------------------------------------------------------------- Groupes
let groupes = [];
function squelettes(el, n) {
  vider(el);
  for (let i = 0; i < n; i++) { const li = document.createElement("li"); li.className = "squelette"; el.append(li); }
}
const COULEURS_AV = ["#D4FF3A", "#FFB547", "#FF6B4A", "#7CE7FF", "#C9A7FF", "#7CFFB2"];
function couleur(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COULEURS_AV[h % COULEURS_AV.length]; }

async function chargerGroupes() {
  const ul = $("#liste-groupes");
  if (!groupes.length) squelettes(ul, 5);
  try {
    groupes = await api("/groupes");
    afficherGroupes();
  } catch (e) {
    vider(ul); ligneVide(ul, e.message);
  }
}
function afficherGroupes() {
  const ul = $("#liste-groupes"), q = $("#recherche-groupes").value.trim().toLowerCase();
  vider(ul);
  const liste = groupes.filter(g => g.nom.toLowerCase().includes(q));
  if (!liste.length) return ligneVide(ul, groupes.length ? "Aucun groupe ne correspond" : "Le bot n'est dans aucun groupe", "👥");
  const tpl = $("#tpl-groupe");
  liste.forEach((g, i) => {
    const n = tpl.content.cloneNode(true), li = n.firstElementChild;
    li.style.setProperty("--i", i);
    const av = $(".avatar", n);
    av.textContent = [...g.nom.trim()][0]?.toUpperCase() || "#";
    av.style.setProperty("--av", couleur(g.jid));
    $(".lg-nom", n).textContent = g.nom;
    $(".lg-meta", n).textContent = g.membres + " membres" + (g.botAdmin ? " · bot admin" : "");
    const badges = $(".lg-badges", n), m = g.moderation || {};
    const badge = (txt, on) => { const s = document.createElement("span"); s.className = "badge" + (on ? " badge-on" : ""); s.textContent = txt; badges.append(s); };
    if (m.antiphishing) badge("ANTI-PHISH", true);
    if (m.slowmode) badge(lent(m.slowmode), true);
    if (m.mots?.length) badge(m.mots.length + " MOTS", false);
    $("button", n).addEventListener("click", () => ouvrirModeration(g));
    ul.append(n);
  });
}
$("#recherche-groupes").addEventListener("input", afficherGroupes);

function ouvrirModeration(g) {
  const n = $("#tpl-moderation").content.cloneNode(true), racine = n.firstElementChild;
  const m = { antiphishing: false, slowmode: 0, mots: [], ...(g.moderation || {}) };
  const etat = { antiphishing: Boolean(m.antiphishing), slowmode: m.slowmode || 0, mots: [...(m.mots || [])] };

  const sw = $('[data-champ="antiphishing"]', racine);
  sw.setAttribute("aria-checked", String(etat.antiphishing));
  sw.addEventListener("click", () => { etat.antiphishing = !etat.antiphishing; sw.setAttribute("aria-checked", String(etat.antiphishing)); vibrer(8); });

  const range = $('[data-champ="slowmode"]', racine), sortie = $('[data-sortie="slowmode"]', racine);
  let idx = PALIERS_LENT.findIndex(p => p >= etat.slowmode);
  if (idx < 0) idx = PALIERS_LENT.length - 1;
  range.value = idx;
  const majRange = () => {
    etat.slowmode = PALIERS_LENT[range.value];
    sortie.textContent = lent(etat.slowmode);
    range.style.setProperty("--p", range.value / range.max * 100 + "%");
  };
  range.addEventListener("input", () => { majRange(); vibrer(4); });
  majRange();

  const chips = $('[data-champ="mots"]', racine);
  const dessinerMots = () => {
    vider(chips);
    etat.mots.forEach(mot => {
      const c = document.createElement("span"); c.className = "chip-mot";
      const t = document.createElement("span"); t.textContent = mot;
      const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Retirer " + mot);
      x.onclick = () => { etat.mots = etat.mots.filter(v => v !== mot); dessinerMots(); };
      c.append(t, x); chips.append(c);
    });
  };
  dessinerMots();
  $(".ajout-mot", racine).addEventListener("submit", e => {
    e.preventDefault();
    const inp = $("input", e.currentTarget), v = inp.value.trim().toLowerCase();
    if (v && !etat.mots.includes(v) && etat.mots.length < 200) { etat.mots.push(v); dessinerMots(); }
    inp.value = "";
  });

  $(".avertissement-admin", racine).hidden = g.botAdmin;
  const btn = $('[data-action="enregistrer"]', racine);
  btn.addEventListener("click", () => avecChargement(btn, async () => {
    try {
      const r = await api("/groupes/" + encodeURIComponent(g.jid), { methode: "PATCH", corps: etat });
      g.moderation = r.moderation;
      afficherGroupes();
      fermerSheet();
      toast("Modération enregistrée");
    } catch (e) { toast(e.message, "erreur"); }
  }));

  ouvrirSheet(g.nom, racine);
}

// ---------------------------------------------------------------- Commandes
let commandes = [], classeActive = "Toutes";
async function chargerCommandes() {
  api("/raccourcis").then(v => { vues = v; if (commandes.length) afficherCommandes(); }).catch(() => {});
  if (commandes.length) return;
  squelettes($("#liste-cmd"), 8);
  try {
    commandes = await api("/commandes");
    $("#nb-cmd").textContent = commandes.length;
    const classes = ["Toutes", ...[...new Set(commandes.map(c => c.classe || "Autre"))].sort()];
    const box = $("#chips-classes");
    vider(box);
    classes.forEach(cl => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.setAttribute("role", "tab"); b.textContent = cl;
      b.setAttribute("aria-selected", String(cl === classeActive));
      b.onclick = () => {
        classeActive = cl;
        $$(".chip", box).forEach(x => x.setAttribute("aria-selected", String(x === b)));
        vibrer(6);
        transition(afficherCommandes);
      };
      box.append(b);
    });
    afficherCommandes();
  } catch (e) { vider($("#liste-cmd")); ligneVide($("#liste-cmd"), e.message); }
}
function afficherCommandes() {
  const ul = $("#liste-cmd"), q = $("#recherche-cmd").value.trim().toLowerCase();
  vider(ul);
  const liste = commandes
    .filter(c => classeActive === "Toutes" || (c.classe || "Autre") === classeActive)
    .filter(c => !q || c.nom.toLowerCase().includes(q) || (c.desc || "").toLowerCase().includes(q) || (c.alias || []).some(a => a.toLowerCase().includes(q)))
    .sort((a, b) => b.usage - a.usage || a.nom.localeCompare(b.nom));
  if (!liste.length) return ligneVide(ul, "Aucune commande", "🔍");
  const tpl = $("#tpl-cmd"), frag = document.createDocumentFragment();
  liste.slice(0, 250).forEach((c, i) => {
    const n = tpl.content.cloneNode(true);
    n.firstElementChild.style.setProperty("--i", i);
    $(".lc-emoji", n).append(icone3d(c.react, 26));
    $(".lc-nom", n).textContent = (reglages?.modifiables?.PREFIXE ?? ".") + c.nom;
    const pre = reglages?.modifiables?.PREFIXE ?? ".";
    const alias = (c.alias || []).filter(a => a && a !== c.nom);
    $(".lc-desc", n).textContent = (c.desc || c.classe || "") + (alias.length ? "  ·  aussi : " + alias.map(a => pre + a).join(", ") : "");
    $(".lc-usage", n).textContent = c.usage ? "×" + nf.format(c.usage) : "";
    const remp = vues?.actifs?.find(r => r.cmd === c.nom && r.fin > Date.now());
    const li = n.firstElementChild;
    if (remp) {
      li.classList.add("remplacee");
      const badge = document.createElement("span"); badge.className = "lc-remp";
      badge.textContent = "remplacée par " + pre + remp.mot + " · " + restant(remp.fin);
      $(".lc-texte", n).append(badge);
    }
    li.addEventListener("click", () => ouvrirCommande(c));
    li.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrirCommande(c); } });
    frag.append(n);
  });
  ul.append(frag);
}
$("#recherche-cmd").addEventListener("input", afficherCommandes);

// Fiche d'une commande : description complète + remplacement temporaire de son nom.
function ouvrirCommande(c) {
  const pre = reglages?.modifiables?.PREFIXE ?? ".";
  const n = $("#tpl-cmd-detail").content.cloneNode(true), racine = n.firstElementChild;
  const alias = (c.alias || []).filter(a => a && a !== c.nom);
  $('[data-role="desc"]', racine).textContent = c.desc || "Pas de description.";
  $('[data-role="meta"]', racine).textContent = [c.classe, alias.length ? "aussi : " + alias.map(a => pre + a).join(", ") : "", c.usage ? "utilisée " + nf.format(c.usage) + " fois" : ""].filter(Boolean).join(" · ");
  $('[data-role="explication"]', racine).textContent = "Pendant la durée choisie, " + pre + c.nom + " est en pause et seul le nouveau nom fonctionne (sans réaction visible). Ensuite, " + pre + c.nom + " revient tout seul.";
  let minutes = 60;
  $$('[data-role="durees"] .chip', racine).forEach(ch => ch.addEventListener("click", () => {
    minutes = Number(ch.dataset.minutes);
    $$('[data-role="durees"] .chip', racine).forEach(x => x.setAttribute("aria-selected", String(x === ch)));
    vibrer(6);
  }));
  const dessinerActif = () => {
    const r = vues?.actifs?.find(x => x.cmd === c.nom && x.fin > Date.now());
    const bloc = $('[data-role="actif"]', racine), ul = $('[data-role="liste-actif"]', racine);
    bloc.hidden = !r; vider(ul);
    if (!r) return;
    const stop = document.createElement("button");
    stop.type = "button"; stop.className = "btn btn-secondaire btn-petit"; stop.textContent = "Arrêter";
    stop.onclick = () => avecChargement(stop, async () => {
      try {
        vues.actifs = (await api("/raccourcis/" + encodeURIComponent(r.mot), { methode: "DELETE" })).actifs;
        dessinerActif(); afficherCommandes(); remplirVues();
        toast(pre + c.nom + " est de retour");
      } catch (e) { toast(e.message, "erreur"); }
    });
    ul.append(lignePastille(pre + r.mot, "remplace " + pre + c.nom + " · " + restant(r.fin), stop));
  };
  dessinerActif();
  $('[data-role="form"]', racine).addEventListener("submit", e => {
    e.preventDefault();
    const btn = $('button[type="submit"]', e.currentTarget), mot = $('[data-role="mot"]', racine).value.trim().toLowerCase().replace(/^[.!#/]+/, "");
    if (!mot || /\s/.test(mot)) return toast("Un seul mot, sans espace", "erreur");
    avecChargement(btn, async () => {
      try {
        const r = await api("/raccourcis", { methode: "POST", corps: { cmd: c.nom, mot, minutes, sansPrefixe: false } });
        vues = vues || { prefixe: pre, commandes: [], actifs: [] };
        vues.actifs = r.actifs;
        $('[data-role="mot"]', racine).value = "";
        dessinerActif(); afficherCommandes(); remplirVues();
        toast(pre + r.raccourci.mot + " remplace " + pre + c.nom + " jusqu'à " + heure(r.raccourci.fin));
      } catch (ex) { toast(ex.message, "erreur"); }
    });
  });
  ouvrirSheet(pre + c.nom, racine);
}

// ---------------------------------------------------------------- Activité
let ongletActivite = "journal";
const segActivite = $("#seg-activite");
$$("button", segActivite).forEach(b => b.addEventListener("click", () => {
  ongletActivite = b.dataset.onglet;
  choisirSegment(segActivite, ongletActivite, "onglet");
  vibrer(6);
  transition(() => { $("#journal").hidden = ongletActivite !== "journal"; $("#rappels").hidden = ongletActivite !== "rappels"; });
  chargerActivite();
}));

async function chargerActivite() {
  requestAnimationFrame(() => placerPastille(segActivite));
  if (ongletActivite === "journal") {
    const ul = $("#journal");
    try {
      const logs = await api("/journal");
      vider(ul);
      if (!logs.length) return ligneVide(ul, "Journal vide", "📝");
      logs.forEach((l, i) => {
        const li = document.createElement("li");
        li.dataset.niveau = l.niveau;
        li.style.setProperty("--i", i);
        const h = document.createElement("span"); h.className = "heure"; h.textContent = heure(l.t);
        const m = document.createElement("span"); m.className = "msg"; m.textContent = l.texte;
        li.append(h, m); ul.append(li);
      });
    } catch (e) { vider(ul); ligneVide(ul, e.message); }
  } else {
    const ul = $("#rappels");
    try {
      const liste = await api("/rappels");
      vider(ul);
      if (!liste.length) return ligneVide(ul, "Aucun rappel programmé", "⏰");
      liste.forEach((r, i) => {
        const li = document.createElement("li");
        li.className = "ligne-simple";
        li.style.setProperty("--i", i);
        const g = document.createElement("span"); g.className = "lg-texte";
        const t = document.createElement("b"); t.textContent = r.texte;
        const m = document.createElement("small"); m.className = "lg-meta"; m.textContent = dateCourte(r.echeance) + " · " + (r.groupe ? "groupe" : "privé") + " · " + r.auteur;
        g.append(t, m);
        const x = document.createElement("button");
        x.className = "btn-icone"; x.type = "button"; x.setAttribute("aria-label", "Supprimer le rappel");
        x.append(icone("i-poubelle"));
        x.onclick = async () => {
          try { await api("/rappels/" + r.id, { methode: "DELETE" }); toast("Rappel supprimé"); transition(() => li.remove()); }
          catch (e) { toast(e.message, "erreur"); }
        };
        li.append(g, x); ul.append(li);
      });
    } catch (e) { vider(ul); ligneVide(ul, e.message); }
  }
}
function icone(id) {
  const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), u = document.createElementNS(ns, "use");
  u.setAttribute("href", "#" + id); s.append(u); return s;
}

// ---------------------------------------------------------------- Automatismes
let auto = null;
const PALETTE_LIKE = ["💚", "❤️", "🔥", "😍", "🥰", "😂", "🤣", "👍", "👏", "🙏", "💯", "✨", "😎", "🤩", "😮", "💙", "💜", "🧡", "💛", "🫶", "💪", "🌹"];
const formatNumero = n => "+" + n;

async function chargerAuto() {
  try {
    auto = await api("/automatisations");
    remplirAuto();
  } catch (e) { toast(e.message, "erreur"); }
  chargerVues();
}

// ---- Vues uniques : commandes + mot de remplacement temporaire
let vues = null, cmdVue = "vv", dureeVue = 60, tVues;
async function chargerVues() {
  try { vues = await api("/raccourcis"); remplirVues(); } catch (e) { toast(e.message, "erreur"); }
}
function lignePastille(texte, desc, action) {
  const li = document.createElement("li");
  const code = document.createElement("code"); code.className = "cmd-code"; code.textContent = texte;
  const d = document.createElement("span"); d.className = "r-desc"; d.textContent = desc;
  const t = document.createElement("span"); t.className = "cmd-texte"; t.append(code, d);
  li.append(t);
  if (action) li.append(action);
  return li;
}
function remplirVues() {
  if (!vues) return;
  const p = vues.prefixe, actifs = vues.actifs;
  const ul = $("#cmd-vues");
  vider(ul);
  vues.commandes.forEach(c => {
    const remplace = actifs.find(r => r.cmd === c.nom);
    const copier = document.createElement("button");
    copier.type = "button"; copier.className = "btn-icone"; copier.setAttribute("aria-label", "Copier " + p + c.nom);
    copier.append(icone("i-copier"));
    copier.onclick = async () => { try { await navigator.clipboard.writeText(p + c.nom); toast("Copié : " + p + c.nom); } catch { toast("Copie impossible", "erreur"); } };
    const desc = (c.nom === "vv" ? "La renvoie dans la discussion" : "Vous l'envoie en privé") + (remplace ? " · en pause, remplacée par « " + remplace.mot + " »" : "");
    const li = lignePastille(p + c.nom, desc, copier);
    if (remplace) li.classList.add("en-pause");
    ul.append(li);
  });
  const ula = $("#liste-raccourcis");
  vider(ula);
  $("#vues-actifs").hidden = !actifs.length;
  actifs.forEach(r => {
    const stop = document.createElement("button");
    stop.type = "button"; stop.className = "btn btn-secondaire btn-petit"; stop.textContent = "Arrêter";
    stop.onclick = () => avecChargement(stop, async () => {
      try { vues.actifs = (await api("/raccourcis/" + encodeURIComponent(r.mot), { methode: "DELETE" })).actifs; remplirVues(); toast(p + r.cmd + " est de retour"); }
      catch (e) { toast(e.message, "erreur"); }
    });
    const mot = r.sansPrefixe ? r.mot + "  ou  " + p + r.mot : p + r.mot;
    const li = lignePastille(mot, "remplace " + p + r.cmd + " · " + restant(r.fin), stop);
    li.dataset.fin = r.fin;
    ula.append(li);
  });
  choisirSegment($("#seg-vv"), cmdVue);
  clearInterval(tVues);
  if (actifs.length) tVues = setInterval(() => {
    if (vues.actifs.some(r => r.fin <= Date.now())) return chargerVues();
    $$("#liste-raccourcis li").forEach((li, i) => { const r = vues.actifs[i]; if (r) $(".r-desc", li).textContent = "remplace " + vues.prefixe + r.cmd + " · " + restant(r.fin); });
  }, 15000);
}
function restant(fin) {
  const ms = fin - Date.now();
  if (ms <= 0) return "terminé";
  return "encore " + duree(Math.max(60000, ms)) + " (jusqu'à " + (ms > 86400000 ? dateCourte(fin) : heure(fin)) + ")";
}
$$("#seg-vv button").forEach(b => b.addEventListener("click", () => { cmdVue = b.dataset.valeur; choisirSegment($("#seg-vv"), cmdVue); vibrer(6); }));
$$("#chips-duree .chip").forEach(c => c.addEventListener("click", () => {
  dureeVue = Number(c.dataset.minutes);
  $$("#chips-duree .chip").forEach(x => x.setAttribute("aria-selected", String(x === c)));
  vibrer(6);
}));
$("#sw-sans-prefixe").addEventListener("click", e => {
  const sw = e.currentTarget; sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true")); vibrer(8);
});
$("#form-raccourci").addEventListener("submit", e => {
  e.preventDefault();
  const btn = $('button[type="submit"]', e.currentTarget), mot = $("#in-mot").value.trim().toLowerCase();
  if (!mot || /\s/.test(mot)) return toast("Un seul mot, sans espace", "erreur");
  avecChargement(btn, async () => {
    try {
      const r = await api("/raccourcis", { methode: "POST", corps: { cmd: cmdVue, mot, minutes: dureeVue, sansPrefixe: $("#sw-sans-prefixe").getAttribute("aria-checked") === "true" } });
      vues.actifs = r.actifs;
      $("#in-mot").value = "";
      remplirVues();
      toast("« " + r.raccourci.mot + " » remplace " + vues.prefixe + r.raccourci.cmd + " jusqu'à " + heure(r.raccourci.fin));
    } catch (ex) { toast(ex.message, "erreur"); }
  });
});

async function patchAuto(corps, message) {
  try {
    const r = await api("/automatisations", { methode: "PATCH", corps });
    auto = r.automatisations;
    remplirAuto();
    if (message) toast(message);
    return true;
  } catch (e) { toast(e.message, "erreur"); remplirAuto(); return false; }
}

const valeurAuto = chemin => chemin.split(".").reduce((o, k) => o?.[k], auto);

function remplirAuto() {
  if (!auto) return;
  $$("[data-auto]").forEach(sw => sw.setAttribute("aria-checked", String(Boolean(valeurAuto(sw.dataset.auto)))));
  choisirSegment($("#seg-presence"), auto.messages.presence);
  choisirSegment($("#seg-filtre"), auto.statuts.filtre.mode);
  choisirSegment($("#seg-suppr-dest"), auto.antisuppression.destination);
  $$("#chips-suppr .chip").forEach(c => c.setAttribute("aria-selected", String(auto.antisuppression.types.includes(c.dataset.type))));
  $("#chips-suppr").classList.toggle("inactif", !auto.antisuppression.actif);
  $("#seg-suppr-dest").classList.toggle("inactif", !auto.antisuppression.actif);
  $("#bloc-emojis").classList.toggle("inactif", !auto.statuts.liker);
  $("#bloc-delai").classList.toggle("inactif", !auto.statuts.liker && !auto.statuts.voir);
  $("#chatbot-aide").hidden = auto.chatbot.iaConfiguree;
  dessinerEmojis();
  rendreDelai();
  const f = auto.statuts.filtre, n = f.numeros.length;
  $("#filtre-desc").textContent = f.mode === "tous" ? "Vue, like et téléchargement s'appliquent aux statuts de tout le monde."
    : f.mode === "seulement" ? (n ? "Uniquement les statuts de " + n + " contact" + (n > 1 ? "s" : "") + " choisi" + (n > 1 ? "s" : "") + "." : "⚠️ Aucun contact choisi : aucun statut ne sera vu ni liké.")
    : (n ? "Tout le monde sauf " + n + " contact" + (n > 1 ? "s" : "") + " exclu" + (n > 1 ? "s" : "") + "." : "Aucun contact exclu pour l'instant.");
  $("#btn-contacts").textContent = n ? "Choisir les contacts · " + n + " sélectionné" + (n > 1 ? "s" : "") : "Choisir les contacts";
  requestAnimationFrame(() => $$("[data-vue=auto] .segment").forEach(placerPastille));
}

function dessinerEmojis() {
  const box = $("#emojis-like"), choisis = auto.statuts.emojis;
  vider(box);
  [...new Set([...PALETTE_LIKE, ...choisis])].forEach(e => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "emoji-choix";
    b.setAttribute("aria-pressed", String(choisis.includes(e)));
    b.setAttribute("aria-label", e);
    b.append(icone3d(e, 30));
    b.addEventListener("click", () => basculerEmoji(e));
    box.append(b);
  });
  $("#out-emojis").textContent = choisis.length > 1 ? choisis.length + " au hasard" : choisis[0] || "";
}

let tEmojis;
function basculerEmoji(e) {
  let liste = [...auto.statuts.emojis];
  if (liste.includes(e)) {
    if (liste.length === 1) return toast("Gardez au moins un emoji", "erreur");
    liste = liste.filter(x => x !== e);
  } else {
    if (liste.length >= 12) return toast("12 emoji maximum", "erreur");
    liste.push(e);
  }
  vibrer(6);
  auto.statuts.emojis = liste;
  dessinerEmojis();
  clearTimeout(tEmojis);
  tEmojis = setTimeout(() => patchAuto({ statuts: { emojis: liste } }, "Emoji du like : " + liste.join(" ")), 700);
}

$("#form-emoji").addEventListener("submit", e => {
  e.preventDefault();
  const inp = $("input", e.currentTarget);
  const graphemes = "Segmenter" in Intl ? [...new Intl.Segmenter("fr", { granularity: "grapheme" }).segment(inp.value.trim())].map(x => x.segment) : [...inp.value.trim()];
  const nouveaux = graphemes.filter(g => /\p{Extended_Pictographic}/u.test(g) && !/[\x00-\x7f]/.test(g));
  inp.value = "";
  if (!nouveaux.length) return toast("Entrez un emoji", "erreur");
  const liste = [...new Set([...auto.statuts.emojis, ...nouveaux])].slice(0, 12);
  auto.statuts.emojis = liste;
  dessinerEmojis();
  patchAuto({ statuts: { emojis: liste } }, "Emoji ajouté");
});

$$("[data-auto]").forEach(sw => sw.addEventListener("click", () => {
  if (!auto) return;
  const [section, cle] = sw.dataset.auto.split(".");
  const v = sw.getAttribute("aria-checked") !== "true";
  sw.setAttribute("aria-checked", String(v)); vibrer(8);
  patchAuto({ [section]: { [cle]: v } }, sw.dataset.nom + (v ? " activé" : " désactivé"));
}));

const NOMS_PRESENCE = { rien: "normale", enligne: "en ligne", ecrit: "en train d'écrire", enregistre: "en train d'enregistrer" };
$$("#seg-presence button").forEach(b => b.addEventListener("click", () => {
  const v = b.dataset.valeur;
  if (!auto || v === auto.messages.presence) return;
  choisirSegment($("#seg-presence"), v); vibrer(8);
  patchAuto({ messages: { presence: v } }, "Présence : " + NOMS_PRESENCE[v]);
}));
$$("#seg-filtre button").forEach(b => b.addEventListener("click", () => {
  const v = b.dataset.valeur;
  if (!auto || v === auto.statuts.filtre.mode) return;
  choisirSegment($("#seg-filtre"), v); vibrer(8);
  patchAuto({ statuts: { filtre: { mode: v, numeros: auto.statuts.filtre.numeros } } }, v === "tous" ? "Statuts : tout le monde" : v === "seulement" ? "Statuts : contacts choisis seulement" : "Statuts : tous sauf les contacts exclus");
}));

// Délai avant le like des statuts (préréglages + mode perso)
function formatDelai(min, max) {
  if (min === 0 && max === 0) return "immédiat";
  if (min === max) return min + " min";
  return min + "–" + max + " min";
}
function rendreDelai() {
  if (!auto) return;
  const { min, max } = auto.statuts.delai;
  const seg = $("#seg-delai");
  const boutons = $$("button", seg);
  const exact = boutons.find(b => !b.dataset.perso && +b.dataset.min === min && +b.dataset.max === max);
  boutons.forEach(b => {
    const ok = exact ? b === exact : Boolean(b.dataset.perso);
    b.setAttribute("aria-selected", String(ok));
    b.classList.toggle("actif", ok);
  });
  const perso = !exact;
  $("#delai-perso").hidden = !perso;
  if (perso) { $("#delai-min").value = min; $("#delai-max").value = max; }
  $("#out-delai").textContent = formatDelai(min, max);
  placerPastille(seg);
}
$$("#seg-delai button").forEach(b => b.addEventListener("click", () => {
  if (!auto) return;
  vibrer(8);
  if (b.dataset.perso) {
    // Révèle les champs sans recalculer depuis l'état (sinon une valeur = préréglage les re-cacherait).
    $("#delai-min").value = auto.statuts.delai.min;
    $("#delai-max").value = auto.statuts.delai.max;
    $("#delai-perso").hidden = false;
    $$("#seg-delai button").forEach(x => { const on = x === b; x.classList.toggle("actif", on); x.setAttribute("aria-selected", String(on)); });
    placerPastille($("#seg-delai"));
    $("#delai-min").focus();
    return;
  }
  const min = +b.dataset.min, max = +b.dataset.max;
  if (min === auto.statuts.delai.min && max === auto.statuts.delai.max) return;
  patchAuto({ statuts: { delai: { min, max } } }, "Délai du like : " + formatDelai(min, max));
}));
$("#delai-appliquer").addEventListener("click", () => {
  const min = parseInt($("#delai-min").value, 10);
  const max = parseInt($("#delai-max").value, 10);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return toast("Entrez deux valeurs en minutes", "erreur");
  if (min < 0 || max < min || max > 1440) return toast("Le maximum doit être ≥ au minimum (0 à 1440)", "erreur");
  patchAuto({ statuts: { delai: { min, max } } }, "Délai du like : " + formatDelai(min, max));
});
$$("#seg-suppr-dest button").forEach(b => b.addEventListener("click", () => {
  const v = b.dataset.valeur;
  if (!auto || v === auto.antisuppression.destination) return;
  choisirSegment($("#seg-suppr-dest"), v); vibrer(8);
  patchAuto({ antisuppression: { destination: v } }, v === "pv" ? "Messages supprimés renvoyés en privé" : "Messages supprimés renvoyés dans la discussion");
}));
$$("#chips-suppr .chip").forEach(c => c.addEventListener("click", () => {
  if (!auto) return;
  const t = c.dataset.type, types = new Set(auto.antisuppression.types);
  if (types.has(t)) { if (types.size === 1) return toast("Gardez au moins un type", "erreur"); types.delete(t); } else types.add(t);
  vibrer(6);
  patchAuto({ antisuppression: { types: [...types] } }, "Anti-suppression mise à jour");
}));

// Feuille « Choisir les contacts »
$("#btn-contacts").addEventListener("click", async () => {
  if (!auto) return;
  const n = $("#tpl-contacts").content.cloneNode(true), racine = n.firstElementChild;
  const choisis = new Set(auto.statuts.filtre.numeros);
  let contacts = [];
  const ul = $('[data-role="liste"]', racine), recherche = $('[data-role="recherche"]', racine);
  const majCompte = () => { $('[data-role="compte"]', racine).textContent = choisis.size + " sélectionné" + (choisis.size > 1 ? "s" : ""); };

  const dessiner = () => {
    vider(ul);
    const q = recherche.value.trim().toLowerCase(), qn = q.replace(/[^0-9]/g, "");
    const connus = new Set(contacts.map(c => c.numero));
    const manuels = [...choisis].filter(x => !connus.has(x)).map(numero => ({ numero, nom: null, statuts: 0, messages: 0, manuel: true }));
    const liste = [...manuels, ...contacts].filter(c => !q || (c.nom || "").toLowerCase().includes(q) || (qn && c.numero.includes(qn)));
    if (!liste.length) return ligneVide(ul, contacts.length ? "Aucun contact ne correspond" : "Aucun contact pour l'instant : ajoutez un numéro ci-dessus", "👥");
    const frag = document.createDocumentFragment();
    liste.slice(0, 300).forEach((c, i) => {
      const li = document.createElement("li");
      li.style.setProperty("--i", Math.min(i, 12));
      const b = document.createElement("button");
      b.type = "button"; b.className = "ligne-contact";
      b.setAttribute("role", "checkbox");
      b.setAttribute("aria-checked", String(choisis.has(c.numero)));
      const av = document.createElement("span"); av.className = "avatar";
      av.textContent = [...(c.nom || "").trim()][0]?.toUpperCase() || "#";
      av.style.setProperty("--av", couleur(c.numero));
      const t = document.createElement("span"); t.className = "lg-texte";
      const nom = document.createElement("b"); nom.className = "lg-nom"; nom.textContent = c.nom || formatNumero(c.numero);
      const meta = document.createElement("small"); meta.className = "lg-meta";
      meta.textContent = (c.nom ? formatNumero(c.numero) + " · " : "") + (c.manuel ? "ajouté à la main" : [c.statuts ? c.statuts + " statut" + (c.statuts > 1 ? "s" : "") : "", c.messages ? c.messages + " message" + (c.messages > 1 ? "s" : "") : ""].filter(Boolean).join(" · "));
      t.append(nom, meta);
      const coche = document.createElement("span"); coche.className = "coche"; coche.setAttribute("aria-hidden", "true");
      b.append(av, t, coche);
      b.addEventListener("click", () => {
        if (choisis.has(c.numero)) choisis.delete(c.numero); else choisis.add(c.numero);
        b.setAttribute("aria-checked", String(choisis.has(c.numero)));
        vibrer(5); majCompte();
      });
      li.append(b); frag.append(li);
    });
    ul.append(frag);
  };

  recherche.addEventListener("input", dessiner);
  $('[data-role="ajout"]', racine).addEventListener("submit", e => {
    e.preventDefault();
    const inp = $("input", e.currentTarget), num = inp.value.replace(/[^0-9]/g, "");
    if (!/^[0-9]{6,20}$/.test(num)) return toast("Numéro invalide : indicatif + numéro, ex. 22990000000", "erreur");
    choisis.add(num); inp.value = ""; recherche.value = "";
    majCompte(); dessiner(); toast(formatNumero(num) + " ajouté");
  });
  $('[data-role="aucun"]', racine).addEventListener("click", () => { choisis.clear(); majCompte(); dessiner(); });
  const btn = $('[data-role="enregistrer"]', racine);
  btn.addEventListener("click", () => avecChargement(btn, async () => {
    const mode = auto.statuts.filtre.mode === "tous" && choisis.size ? "seulement" : auto.statuts.filtre.mode;
    const ok = await patchAuto({ statuts: { filtre: { mode, numeros: [...choisis] } } },
      choisis.size + " contact" + (choisis.size > 1 ? "s" : "") + " enregistré" + (choisis.size > 1 ? "s" : "") + (mode !== auto.statuts.filtre.mode ? " · mode « Seulement »" : ""));
    if (ok) fermerSheet();
  }));

  majCompte();
  squelettes(ul, 6);
  ouvrirSheet("Contacts des statuts", racine);
  try { contacts = await api("/contacts"); } catch (e) { toast(e.message, "erreur"); }
  dessiner();
});

// ---------------------------------------------------------------- Réglages
async function patch(corps, message) {
  try {
    await api("/reglages", { methode: "PATCH", corps });
    Object.assign(reglages.modifiables, corps);
    toast(message);
    return true;
  } catch (e) { toast(e.message, "erreur"); remplirReglages(); return false; }
}

async function chargerReglages() {
  chargerAppareils();
  try {
    reglages = await api("/reglages");
    remplirReglages();
  } catch {}
}

function remplirReglages() {
  if (!reglages) return;
  const m = reglages.modifiables, l = reglages.lectureSeule;
  choisirSegment($("#seg-mode"), m.MODE);
  choisirSegment($("#seg-ia"), m.AI_ACCESS);
  $("#in-prefixe").value = m.PREFIXE ?? "";
  const r = $("#in-rate");
  r.value = Math.min(60, m.CMD_RATE_LIMIT || 0);
  majRate();
  $("#sw-logs").setAttribute("aria-checked", String(Boolean(m.LOG_MESSAGES)));

  const ul = $("#securite");
  vider(ul);
  const lignes = [
    ["Exécution de code (eval)", l.ENABLE_EVAL ? "Activée" : "Désactivée", !l.ENABLE_EVAL, "⚙️"],
    ["Plugins externes", l.ENABLE_PLUGINS ? "Activés" : "Désactivés", !l.ENABLE_PLUGINS, "🔌"],
    ["Base de données", l.BASE, true, "🗄️"],
    ["Assistant IA", l.IA || "Non configuré", true, "🤖"],
    ["Sauvegarde auto", l.BACKUP_INTERVAL_H ? "Toutes les " + l.BACKUP_INTERVAL_H + " h" : "Désactivée", Boolean(l.BACKUP_INTERVAL_H), "💾"],
    ["Derrière un proxy", l.TRUST_PROXY ? "Oui" : "Non", true, "🌐"]
  ];
  lignes.forEach(([k, v, ok, emoji]) => {
    const li = document.createElement("li");
    const a = document.createElement("span"); a.className = "sec-nom"; a.append(icone3d(emoji, 24), document.createTextNode(k));
    const b = document.createElement("span"); b.className = ok ? "etat-ok" : "etat-risque"; b.textContent = v;
    li.append(a, b); ul.append(li);
  });
}
function majRate() {
  const r = $("#in-rate"), v = Number(r.value);
  $("#out-rate").textContent = v === 0 ? "Illimité" : v + " / min";
  r.style.setProperty("--p", v / r.max * 100 + "%");
}

$$("#seg-mode button").forEach(b => b.addEventListener("click", async () => {
  const v = b.dataset.valeur;
  if (v === reglages?.modifiables.MODE) return;
  choisirSegment($("#seg-mode"), v); vibrer(8);
  await patch({ MODE: v }, v === "public" ? "Mode public : tout le monde peut utiliser le bot" : "Mode privé activé");
}));
$$("#seg-ia button").forEach(b => b.addEventListener("click", async () => {
  const v = b.dataset.valeur;
  if (v === reglages?.modifiables.AI_ACCESS) return;
  choisirSegment($("#seg-ia"), v); vibrer(8);
  await patch({ AI_ACCESS: v }, v === "all" ? "IA ouverte à tous" : "IA réservée à l'owner");
}));
$("#in-prefixe").addEventListener("change", e => {
  const v = e.target.value.trim();
  if (!/^[^\s]{0,3}$/.test(v)) { toast("Préfixe invalide (3 caractères max, sans espace)", "erreur"); return remplirReglages(); }
  patch({ PREFIXE: v }, v ? "Préfixe : " + v : "Commandes sans préfixe");
});
let tRate;
$("#in-rate").addEventListener("input", () => { majRate(); vibrer(3); clearTimeout(tRate); tRate = setTimeout(() => patch({ CMD_RATE_LIMIT: Number($("#in-rate").value) }, "Anti-flood mis à jour"), 500); });
$("#sw-logs").addEventListener("click", e => {
  const sw = e.currentTarget, v = sw.getAttribute("aria-checked") !== "true";
  sw.setAttribute("aria-checked", String(v)); vibrer(8);
  patch({ LOG_MESSAGES: v }, v ? "Journalisation activée" : "Journalisation désactivée");
});

$("#btn-sauvegarde").addEventListener("click", e => avecChargement(e.currentTarget, async () => {
  try { await api("/actions/sauvegarde", { methode: "POST" }); toast("Sauvegarde envoyée sur votre WhatsApp"); }
  catch (ex) { toast(ex.message, "erreur"); }
}));
$("#btn-redemarrer").addEventListener("click", async () => {
  if (!await confirmer("Redémarrer ?", "Le bot sera indisponible quelques secondes, puis se reconnectera automatiquement.", "Redémarrer")) return;
  try { await api("/actions/redemarrer", { methode: "POST" }); toast("Redémarrage en cours…"); majPill("attente", "Redémarrage"); }
  catch (e) { toast(e.message, "erreur"); }
});
$("#btn-reinit-wa").addEventListener("click", async () => {
  if (!await confirmer("Réinitialiser WhatsApp ?", "La session WhatsApp du bot est effacée. Un nouveau code d'appairage s'affichera sur l'accueil d'ici 30 secondes.", "Réinitialiser")) return;
  try { await api("/actions/reinitialiser-whatsapp", { methode: "POST" }); toast("Session effacée, redémarrage…"); majPill("attente", "Redémarrage"); setTimeout(() => allerVers("accueil"), 600); }
  catch (e) { toast(e.message, "erreur"); }
});
$("#btn-deconnexion").addEventListener("click", async () => {
  try { await api("/logout", { methode: "POST" }); } catch {}
  csrf = null; dernierEtat = null;
  transition(afficherLogin);
});

// ---------------------------------------------------------------- Empreinte digitale (WebAuthn)
const versBuf = s => { const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")); return Uint8Array.from(b, c => c.charCodeAt(0)).buffer; };
const versB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const webauthnDispo = () => Boolean(window.PublicKeyCredential && navigator.credentials);

async function empreintePossible() {
  if (!webauthnDispo()) return false;
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

function messageWebauthn(e) {
  if (e?.name === "NotAllowedError") return "Empreinte annulée ou délai dépassé";
  if (e?.name === "InvalidStateError") return "Ce téléphone est déjà enregistré";
  if (e?.name === "SecurityError") return "Empreinte impossible ici : ouvrez l'application depuis son adresse https";
  return e?.message || "Empreinte indisponible";
}

async function connexionEmpreinte(auto = false) {
  const btn = $("#btn-empreinte"), err = $("#login-erreur");
  err.textContent = "";
  btn.classList.add("scan");
  try {
    const { id, options: o } = await api("/empreinte/options", { methode: "POST", corps: {} });
    const cred = await navigator.credentials.get({ publicKey: {
      challenge: versBuf(o.challenge), rpId: o.rpId, timeout: o.timeout, userVerification: o.userVerification,
      allowCredentials: (o.allowCredentials || []).map(c => ({ type: "public-key", id: versBuf(c.id), transports: c.transports }))
    } });
    const r = cred.response;
    const res = await api("/empreinte/connexion", { methode: "POST", corps: { id, reponse: {
      id: cred.id, rawId: versB64(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults?.() || {},
      authenticatorAttachment: cred.authenticatorAttachment || undefined,
      response: { clientDataJSON: versB64(r.clientDataJSON), authenticatorData: versB64(r.authenticatorData), signature: versB64(r.signature), userHandle: r.userHandle ? versB64(r.userHandle) : undefined }
    } } });
    csrf = res.csrf;
    vibrer([12, 40, 18]);
    btn.classList.add("ok");
    setTimeout(() => transition(() => afficherApp()), moinsDeMouvement ? 0 : 380);
  } catch (e) {
    if (!(auto && e?.name === "NotAllowedError")) err.textContent = messageWebauthn(e);
    vibrer([40, 50, 40]);
  } finally {
    setTimeout(() => btn.classList.remove("scan", "ok"), 600);
  }
}
$("#btn-empreinte").addEventListener("click", () => connexionEmpreinte());

async function chargerAppareils() {
  const ul = $("#liste-appareils"), btn = $("#btn-activer-empreinte");
  const possible = await empreintePossible();
  btn.disabled = !possible;
  if (!possible) $("#empreinte-desc").textContent = "Ce navigateur ou ce téléphone ne propose pas le déverrouillage biométrique (ou aucune empreinte n'est enregistrée dans les réglages du téléphone).";
  try {
    const liste = await api("/empreinte/appareils");
    vider(ul);
    liste.forEach(a => {
      const x = document.createElement("button");
      x.type = "button"; x.className = "btn btn-secondaire btn-petit"; x.textContent = "Retirer";
      x.onclick = async () => {
        if (!await confirmer("Retirer cet appareil ?", "« " + a.nom + " » ne pourra plus ouvrir l'application par empreinte. Le mot de passe restera nécessaire.", "Retirer")) return;
        try { await api("/empreinte/appareils/" + encodeURIComponent(a.id), { methode: "DELETE" }); toast("Appareil retiré"); chargerAppareils(); }
        catch (e) { toast(e.message, "erreur"); }
      };
      ul.append(lignePastille("🔐 " + a.nom, "ajouté le " + dateCourte(a.cree) + (a.utilise ? " · dernière ouverture " + dateCourte(a.utilise) : " · jamais utilisé"), x));
    });
    if (possible) btn.textContent = liste.length ? "Ajouter ce téléphone" : "Activer l'empreinte sur ce téléphone";
  } catch {}
}

$("#btn-activer-empreinte").addEventListener("click", e => avecChargement(e.currentTarget, async () => {
  try {
    const { id, options: o } = await api("/empreinte/inscription/options", { methode: "POST", corps: {} });
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: versBuf(o.challenge), rp: o.rp, timeout: o.timeout, attestation: o.attestation,
      user: { id: versBuf(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: o.pubKeyCredParams, authenticatorSelection: o.authenticatorSelection,
      excludeCredentials: (o.excludeCredentials || []).map(c => ({ type: "public-key", id: versBuf(c.id), transports: c.transports }))
    } });
    const r = cred.response;
    await api("/empreinte/inscription", { methode: "POST", corps: { id, reponse: {
      id: cred.id, rawId: versB64(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults?.() || {},
      authenticatorAttachment: cred.authenticatorAttachment || undefined,
      response: { clientDataJSON: versB64(r.clientDataJSON), attestationObject: versB64(r.attestationObject), transports: r.getTransports?.() || [] }
    } } });
    vibrer([12, 40, 18]);
    toast("Empreinte activée : la prochaine fois, posez simplement votre doigt");
    chargerAppareils();
  } catch (ex) { toast(messageWebauthn(ex), "erreur"); }
}));

// ---------------------------------------------------------------- Démarrage
(async () => {
  if ("serviceWorker" in navigator) {
    // Nouvelle version installée -> rechargement automatique (une seule fois) pour l'appliquer.
    const avait = Boolean(navigator.serviceWorker.controller);
    let recharge = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (avait && !recharge) { recharge = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" }).then(r => r.update()).catch(() => {});
    document.addEventListener("visibilitychange", () => { if (!document.hidden) navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {}); });
  }
  try {
    const s = await api("/session");
    if (!s.actif) {
      afficherLogin();
      $("#login-erreur").textContent = "Application désactivée : définissez DASHBOARD_PASSWORD (12 caractères min.) sur le serveur.";
      $("#form-login button").disabled = true;
      return;
    }
    if (s.connecte) { csrf = s.csrf; afficherApp(); }
    else {
      afficherLogin();
      if (s.empreinte && webauthnDispo()) {
        $("#btn-empreinte").hidden = false;
        connexionEmpreinte(true); // propose l'empreinte tout de suite ; le bouton reste là si on annule
      }
    }
  } catch { afficherLogin(); }
  const h = location.hash.slice(1);
  if (ORDRE.includes(h) && h !== "accueil") allerVers(h);
})();
