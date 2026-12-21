// Assistant IA avec mémoire par conversation, via l'API officielle Anthropic (Claude).
// Nécessite ANTHROPIC_API_KEY dans les variables d'environnement.
const Anthropic = require("@anthropic-ai/sdk");
const config = require("../set");

const MAX_TOURS = 20; // messages conservés par conversation
const EXPIRATION = 60 * 60 * 1000; // mémoire effacée après 1 h d'inactivité
const memoires = new Map(); // clé -> { messages: MessageParam[], maj: timestamp }

const SYSTEME = [
  "Tu es l'assistant d'un bot WhatsApp nommé " + config.NOM_BOT + ".",
  "Réponds dans la langue de l'utilisateur (français par défaut), de façon claire et concise : c'est une messagerie mobile.",
  "Utilise la mise en forme WhatsApp (*gras*, _italique_, ```code```), pas de Markdown avec # ou des tableaux.",
  "Tu peux aider sur la sécurité web de façon défensive et pédagogique (OWASP, CSP, XSS, SQLi, durcissement)."
].join("\n");

let client = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) client = new Anthropic();
  return client;
}

function nettoyer() {
  const maintenant = Date.now();
  for (const [cle, m] of memoires) if (maintenant - m.maj > EXPIRATION) memoires.delete(cle);
}

function oublier(cle) {
  memoires.delete(cle);
}

async function demander(cle, question) {
  const c = getClient();
  if (!c) throw new Error("ANTHROPIC_API_KEY n'est pas configurée sur l'hébergeur.");
  nettoyer();
  const mem = memoires.get(cle) || { messages: [], maj: Date.now() };
  const messages = [...mem.messages, { role: "user", content: question }];

  const reponse = await c.beta.messages.create({
    model: config.AI_MODEL,
    max_tokens: 4000,
    system: SYSTEME,
    cache_control: { type: "ephemeral" },
    output_config: { effort: config.AI_EFFORT },
    // Si le modèle principal refuse une demande, l'API la relance automatiquement sur un modèle de repli
    // (uniquement pour les modèles qui gèrent ce mécanisme).
    ...(/^claude-(opus-5|fable-5|sonnet-5-5)/.test(config.AI_MODEL)
      ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }
      : {}),
    messages
  });

  if (reponse.stop_reason === "refusal") {
    return "🚫 Je ne peux pas répondre à cette demande.";
  }
  const texte = reponse.content.filter(b => b.type === "text").map(b => b.text).join("\n").trim() || "(réponse vide)";

  // On ne garde que le texte : la mémoire reste compacte, et on ne la tronque que par paires question/réponse.
  messages.push({ role: "assistant", content: texte });
  mem.messages = messages.slice(-MAX_TOURS);
  if (mem.messages[0]?.role !== "user") mem.messages.shift();
  mem.maj = Date.now();
  memoires.set(cle, mem);
  return texte + (reponse.stop_reason === "max_tokens" ? "\n\n_(réponse tronquée)_" : "");
}

function messageErreur(e) {
  if (e instanceof Anthropic.AuthenticationError) return "Clé API Anthropic invalide.";
  if (e instanceof Anthropic.RateLimitError) return "Trop de requêtes, réessaie dans un instant.";
  if (e instanceof Anthropic.BadRequestError) return "Requête refusée par l'API : " + e.message;
  if (e instanceof Anthropic.APIError) return "Erreur API (" + e.status + ").";
  return e.message;
}

module.exports = { demander, oublier, messageErreur, memoires };
