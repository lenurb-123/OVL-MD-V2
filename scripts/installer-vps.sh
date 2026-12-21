#!/usr/bin/env bash
# Installation de KAIRO sur un VPS Ubuntu/Debian en une commande :
#
#   curl -fsSL https://raw.githubusercontent.com/lenurb-123/OVL-MD-V2/main/scripts/installer-vps.sh | sudo bash
#
# Ce que fait le script :
#   - installe Node.js 20, ffmpeg, git et Caddy (HTTPS automatique Let's Encrypt) ;
#   - installe le bot dans /opt/kairo, sous un utilisateur système dédié « kairo » (pas root) ;
#   - crée le .env (droits 600) et génère un mot de passe fort pour l'application KAIRO Control ;
#   - lance le bot avec systemd (redémarrage automatique, service durci) ;
#   - publie l'application en HTTPS : votre domaine, ou à défaut <ip>.sslip.io (gratuit, sans achat de domaine).
# Relancer le script met le bot à jour sans toucher au .env ni à la session WhatsApp.
set -euo pipefail

DEPOT="${DEPOT:-https://github.com/lenurb-123/OVL-MD-V2.git}"
DOSSIER=/opt/kairo
UTILISATEUR=kairo
PORT_INTERNE=3000

vert() { printf '\033[1;32m%s\033[0m\n' "$*"; }
jaune() { printf '\033[1;33m%s\033[0m\n' "$*"; }
erreur() { printf '\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }
# Lit une réponse au clavier même quand le script arrive par « curl | bash ».
demander() { local reponse; read -r -p "$1" reponse </dev/tty || true; printf '%s' "$reponse"; }

[ "$(id -u)" -eq 0 ] || erreur "Lancez ce script avec sudo."
command -v apt-get >/dev/null || erreur "Ce script gère Ubuntu/Debian uniquement."

vert "1/6 Paquets système"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git ffmpeg curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https openssl >/dev/null

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi

if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi

vert "2/6 Code du bot"
id "$UTILISATEUR" >/dev/null 2>&1 || useradd --system --home "$DOSSIER" --shell /usr/sbin/nologin "$UTILISATEUR"
if [ -d "$DOSSIER/.git" ]; then
  sudo -u "$UTILISATEUR" git -C "$DOSSIER" pull --ff-only
else
  git clone --depth 1 "$DEPOT" "$DOSSIER"
  chown -R "$UTILISATEUR:$UTILISATEUR" "$DOSSIER"
fi
cd "$DOSSIER"
sudo -u "$UTILISATEUR" HOME="$DOSSIER" npm ci --omit=dev --no-audit --no-fund --loglevel=error

vert "3/6 Configuration"
IP_PUBLIQUE="$(curl -fsS4 https://api.ipify.org || hostname -I | awk '{print $1}')"
if [ ! -f .env ]; then
  NUMERO=""
  while ! [[ "$NUMERO" =~ ^[0-9]{8,15}$ ]]; do
    NUMERO="$(demander 'Votre numéro WhatsApp, format international sans + ni espaces (ex : 22990000000) : ')"
  done
  NOM="$(demander 'Votre nom (affiché par le bot) [Owner] : ' | tr -cd '[:alnum:] _.-')"
  CLE_IA="$(demander 'Clé API Anthropic pour .ia (Entrée pour plus tard) : ' | tr -cd '[:alnum:]_-')"
  DOMAINE="$(demander "Votre domaine (Entrée = ${IP_PUBLIQUE//./-}.sslip.io gratuit) : " | tr -cd '[:alnum:].-')"
  MDP="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)"
  umask 077
  sed -e "s/^NUMERO_OWNER=.*/NUMERO_OWNER=$NUMERO/" \
      -e "s/^NOM_OWNER=.*/NOM_OWNER=${NOM:-Owner}/" \
      -e "s/^SESSION_ID=.*/SESSION_ID=local/" \
      -e "s/^DASHBOARD_PASSWORD=.*/DASHBOARD_PASSWORD=$MDP/" \
      -e "s/^TRUST_PROXY=.*/TRUST_PROXY=true/" \
      -e "s|^ANTHROPIC_API_KEY=.*|ANTHROPIC_API_KEY=$CLE_IA|" \
      .env.example > .env
  {
    echo "HOST=127.0.0.1"
    echo "PORT=$PORT_INTERNE"
    echo "DOMAINE=${DOMAINE:-${IP_PUBLIQUE//./-}.sslip.io}"
  } >> .env
  chown "$UTILISATEUR:$UTILISATEUR" .env
  chmod 600 .env
  NOUVEAU_MDP="$MDP"
fi
DOMAINE="$(grep -E '^DOMAINE=' .env | cut -d= -f2-)"

vert "4/6 Service systemd"
cat > /etc/systemd/system/kairo.service <<EOF
[Unit]
Description=KAIRO bot WhatsApp
After=network-online.target
Wants=network-online.target

[Service]
User=$UTILISATEUR
WorkingDirectory=$DOSSIER
ExecStart=/usr/bin/node Ovl.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production
# Durcissement : le bot ne peut écrire que dans son dossier et ne peut pas devenir root.
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DOSSIER
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now kairo >/dev/null 2>&1
systemctl restart kairo

vert "5/6 HTTPS (Caddy)"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAINE {
	encode zstd gzip
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:$PORT_INTERNE
}
EOF
systemctl enable caddy >/dev/null 2>&1
systemctl reload caddy 2>/dev/null || systemctl restart caddy

vert "6/6 Pare-feu"
# Les images Ubuntu d'Oracle Cloud bloquent 80/443 par défaut dans iptables.
for p in 80 443; do
  if command -v iptables >/dev/null && ! iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null; then
    iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT
  fi
done
command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
if command -v ufw >/dev/null && grep -q "Status: active" <<<"$(ufw status)"; then ufw allow 80,443/tcp >/dev/null; fi

echo
vert "✅ KAIRO est installé."
echo "   Application : https://$DOMAINE/app"
if [ -n "${NOUVEAU_MDP:-}" ]; then
  jaune "   Mot de passe de l'application : $NOUVEAU_MDP   (notez-le, il est aussi dans $DOSSIER/.env)"
fi
echo
echo "   Ouvrez l'application : le code d'appairage WhatsApp s'y affiche."
echo "   WhatsApp ➜ Appareils connectés ➜ Connecter un appareil ➜ Connecter avec un numéro de téléphone"
echo
echo "   Journal en direct : journalctl -u kairo -f"
echo "   Mise à jour       : relancez ce script"
jaune "   Oracle Cloud : ouvrez aussi les ports 80 et 443 dans la « Security List » du VCN (console web)."
