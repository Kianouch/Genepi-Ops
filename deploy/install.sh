#!/usr/bin/env bash
# Génépi Ops : installation / mise à jour tout-en-un (Debian/Ubuntu, natif, sans Docker).
#
#   curl -fsSL https://raw.githubusercontent.com/Kianouch/Genepi-Ops/main/deploy/install.sh -o genepi.sh
#   bash genepi.sh   (en root)
#
# Relançable sans risque : met à jour le code, garde la config et les données.
# Aucun secret ici : la config (server/config.json) vit seulement sur le serveur.
#   - si elle existe déjà, elle est gardée ;
#   - sinon, CONFIG_SRC=/chemin/config.json la copie, ou à défaut une config neuve est générée.
# Reverse proxy : Apache ou nginx déjà présents sont utilisés, sinon nginx est installé.
# Certificat : Let's Encrypt via certbot (compatible Cloudflare SSL « Full (strict) »).
set -euo pipefail

DOMAIN="${DOMAIN:-genepi.kianouch.com}"
REPO="${REPO:-https://github.com/Kianouch/Genepi-Ops.git}"
DIR="${DIR:-/opt/genepi-ops}"
APP_USER="${APP_USER:-genepi}"
PORT="${PORT:-8787}"
BRANCH="${BRANCH:-main}"
DEV_BRANCH="claude/project-thread-hti3bq"

say() { printf '\n\033[1;32m🥃 %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "Lance-moi en root."
command -v apt-get >/dev/null || die "Ce script attend Debian/Ubuntu (apt-get)."
export DEBIAN_FRONTEND=noninteractive
as_app() { sudo -u "$APP_USER" HOME="$DIR" "$@"; }

say "Paquets de base"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates openssl sudo iproute2 >/dev/null

say "Node.js"
NODE_MAJOR=$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || true)
if [ "${NODE_MAJOR:-0}" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
node -v

# Le dossier appartient à genepi alors que le script tourne en root : dépôt déclaré sûr pour tout le monde.
git config --system --get-all safe.directory 2>/dev/null | grep -qx "$DIR" || git config --system --add safe.directory "$DIR"

say "Utilisateur $APP_USER"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DIR" --shell /usr/sbin/nologin "$APP_USER"

say "Code"
if [ ! -d "$DIR/.git" ]; then
  mkdir -p "$DIR"; chown "$APP_USER:$APP_USER" "$DIR"
  as_app git clone -q "$REPO" "$DIR"
fi
as_app git -C "$DIR" fetch -q --tags --force origin
PREV=$(git -C "$DIR" rev-parse -q --verify HEAD 2>/dev/null || true)
if [ -n "${REF:-}" ]; then
  # Retour arrière (genepi-rollback) : une version précise (tag v1.0) ou un commit.
  git -C "$DIR" rev-parse -q --verify "$REF^{commit}" >/dev/null || die "Version inconnue : $REF (voir genepi-rollback --list)"
  as_app git -C "$DIR" checkout -q --detach "$REF"
else
  if ! as_app git -C "$DIR" cat-file -e "origin/$BRANCH:package.json" 2>/dev/null; then
    warn "Pas de code sur $BRANCH : je prends $DEV_BRANCH"
    BRANCH="$DEV_BRANCH"
  fi
  as_app git -C "$DIR" checkout -q -B "$BRANCH" "origin/$BRANCH"
fi
git -C "$DIR" log --oneline -1
# Historique des déploiements (pour genepi-rollback sans argument).
mkdir -p /var/lib/genepi-ops
NEW=$(git -C "$DIR" rev-parse HEAD)
if [ "$NEW" != "${PREV:-}" ] && [ -n "${PREV:-}" ]; then
  echo "$(date -Is) $PREV -> $NEW" >> /var/lib/genepi-ops/deploys.log
fi

say "Dépendances + web app"
cd "$DIR"
as_app npm ci --no-audit --no-fund --loglevel=error
as_app npm run build --silent
(cd server && as_app npm ci --omit=dev --no-audit --no-fund --loglevel=error)

say "Config"
CONF="$DIR/server/config.json"
if [ -f "$CONF" ]; then
  echo "config.json existant conservé"
elif [ -n "${CONFIG_SRC:-}" ]; then
  install -o "$APP_USER" -g "$APP_USER" -m 600 "$CONFIG_SRC" "$CONF"; echo "config.json copié depuis $CONFIG_SRC"
else
  (cd server && as_app node gen-config.js)
  warn "Config neuve générée : édite $CONF (prénoms, dates, appart) puis relance."
fi
chmod 600 "$CONF"; chown "$APP_USER:$APP_USER" "$CONF"
grep -q '"githubToken": ""' "$CONF" && warn "githubToken vide : l'envoi des logs vers GitHub ne marchera pas tant qu'il n'est pas rempli."

say "Service systemd"
cp "$DIR/deploy/genepi-ops.service" /etc/systemd/system/genepi-ops.service
systemctl daemon-reload
systemctl enable -q genepi-ops
systemctl restart genepi-ops
for _ in $(seq 1 20); do curl -fs "http://127.0.0.1:$PORT/api/version" >/dev/null && break; sleep 0.5; done
curl -fs "http://127.0.0.1:$PORT/api/version" || { journalctl -u genepi-ops -n 30 --no-pager; die "Le serveur ne répond pas."; }
echo

say "Reverse proxy pour $DOMAIN"
owner=$(ss -ltnpH 'sport = :443' 2>/dev/null | grep -o 'users:(("[^"]*' | head -1 | cut -d'"' -f2 || true)
[ -z "$owner" ] && owner=$(ss -ltnpH 'sport = :80' 2>/dev/null | grep -o 'users:(("[^"]*' | head -1 | cut -d'"' -f2 || true)
case "${owner:-none}" in
  apache2|httpd) PROXY=apache ;;
  nginx) PROXY=nginx ;;
  none) PROXY=nginx; apt-get install -y -qq nginx >/dev/null ;;
  *) PROXY=other ;;
esac
echo "Ports 80/443 : ${owner:-libres} → $PROXY"

if [ "$PROXY" = apache ]; then
  # On n'ajoute qu'un vhost (genepi.conf) : les autres sites et la config globale ne sont pas touchés.
  # Seuls les modules manquants sont activés (ils ne changent rien aux sites existants).
  apache2ctl configtest >/dev/null 2>&1 || die "La config Apache est déjà en erreur AVANT mon passage : je ne touche à rien (apache2ctl configtest)."
  for m in proxy proxy_http proxy_wstunnel headers ssl; do
    [ -e "/etc/apache2/mods-enabled/$m.load" ] || { a2enmod -q "$m" >/dev/null; echo "module $m activé"; }
  done
  sed "s/__DOMAIN__/$DOMAIN/g; s/__PORT__/$PORT/g" "$DIR/deploy/apache-genepi.conf" > /etc/apache2/sites-available/genepi.conf
  a2ensite -q genepi >/dev/null
  if ! apache2ctl configtest; then
    a2dissite -q genepi >/dev/null
    die "configtest KO avec le vhost genepi : vhost désactivé, Apache laissé comme avant (pas rechargé)."
  fi
  systemctl reload apache2
elif [ "$PROXY" = nginx ]; then
  sed "s/__DOMAIN__/$DOMAIN/g; s/__PORT__/$PORT/g" "$DIR/deploy/nginx-genepi.conf" > /etc/nginx/sites-available/genepi
  ln -sf /etc/nginx/sites-available/genepi /etc/nginx/sites-enabled/genepi
  nginx -t -q && systemctl reload nginx
else
  warn "Les ports 80/443 sont tenus par « $owner » : ajoute-y $DOMAIN → http://127.0.0.1:$PORT (WebSocket sur /ws)."
fi

if [ "$PROXY" = apache ] || [ "$PROXY" = nginx ]; then
  say "Certificat HTTPS (Let's Encrypt)"
  if [ -d "/etc/letsencrypt/live/$DOMAIN" ]; then
    echo "Certificat déjà présent"
    certbot renew -q --cert-name "$DOMAIN" || true
  else
    command -v certbot >/dev/null || apt-get install -y -qq certbot >/dev/null
    certbot plugins 2>/dev/null | grep -q "^\* $PROXY" || apt-get install -y -qq "python3-certbot-$PROXY" >/dev/null || true
    certbot "--$PROXY" -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
      || warn "certbot a échoué. Plan B : certificat d'origine Cloudflare (SSL/TLS > Origin Server), voir deploy/README-proxy.md."
  fi
  [ "$PROXY" = apache ] && apache2ctl configtest >/dev/null 2>&1 && systemctl reload apache2 || true
  [ "$PROXY" = nginx ] && systemctl reload nginx || true
fi

say "Commande de mise à jour : genepi-update"
cat > /usr/local/bin/genepi-update <<UPD
#!/usr/bin/env bash
# Met à jour Génépi Ops : récupère d'abord le dépôt, puis lance le script d'installation le plus RÉCENT
# (avant, c'était celui de la version installée : les nouveautés du script n'arrivaient qu'à la mise à jour suivante).
sudo -u "$APP_USER" HOME="$DIR" git -C "$DIR" fetch -q origin "$BRANCH" \\
  && git -C "$DIR" show "origin/$BRANCH:deploy/install.sh" > /tmp/genepi-install.sh \\
  || cp "$DIR/deploy/install.sh" /tmp/genepi-install.sh
exec bash /tmp/genepi-install.sh "\$@"
UPD
chmod +x /usr/local/bin/genepi-update

cat > /usr/local/bin/genepi-rollback <<'RB'
#!/usr/bin/env bash
# Revient à une version précédente de Génépi Ops. Les données et la config ne bougent pas.
#   genepi-rollback            -> la version déployée juste avant
#   genepi-rollback v1.0       -> une version précise
#   genepi-rollback --list     -> les versions disponibles
# Pour revenir à la dernière version : genepi-update
set -euo pipefail
DIR="${DIR:-/opt/genepi-ops}"
[ "$(id -u)" -eq 0 ] || { echo "Lance-moi en root." >&2; exit 1; }
sudo -u "${APP_USER:-genepi}" HOME="$DIR" git -C "$DIR" fetch -q --tags --force origin || true
if [ "${1:-}" = "--list" ]; then
  echo "Actuelle : $(git -C "$DIR" describe --tags --always 2>/dev/null)"
  git -C "$DIR" tag --sort=-creatordate | head -15
  exit 0
fi
TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  TARGET=$(tail -1 /var/lib/genepi-ops/deploys.log 2>/dev/null | awk '{print $2}')
  [ -n "$TARGET" ] || { echo "Pas d'historique de déploiement : précise une version (genepi-rollback --list)." >&2; exit 1; }
fi
echo "Retour à $(git -C "$DIR" describe --tags --always "$TARGET" 2>/dev/null || echo "$TARGET")…"
cp "$DIR/deploy/install.sh" /tmp/genepi-install.sh
REF="$TARGET" exec bash /tmp/genepi-install.sh
RB
chmod +x /usr/local/bin/genepi-rollback
# Mise à jour automatique par webhook GitHub (voir deploy/autoupdate.sh) : le serveur (genepi) dépose une demande
# dans /var/lib/genepi-ops/trigger, systemd (root) la voit et lance genepi-autoupdate.
say "Mise à jour automatique (webhook GitHub)"
install -m 755 "$DIR/deploy/autoupdate.sh" /usr/local/bin/genepi-autoupdate
install -d -o "$APP_USER" -g "$APP_USER" -m 700 /var/lib/genepi-ops/trigger
cp "$DIR/deploy/genepi-autoupdate.path" "$DIR/deploy/genepi-autoupdate.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q genepi-autoupdate.path
systemctl start genepi-autoupdate.path
if ! grep -q '"webhookSecret"' "$CONF"; then
  WH=$(openssl rand -hex 32)
  as_app node -e 'const fs=require("fs"),f=process.argv[1],c=JSON.parse(fs.readFileSync(f));c.webhookSecret=process.argv[2];fs.writeFileSync(f,JSON.stringify(c,null,2))' "$CONF" "$WH"
  systemctl restart genepi-ops
  for _ in $(seq 1 20); do curl -fs "http://127.0.0.1:$PORT/api/version" >/dev/null && break; sleep 0.5; done
  echo "Secret du webhook créé : voir genepi-webhook-info"
fi
cat > /usr/local/bin/genepi-webhook-info <<WHI
#!/usr/bin/env bash
# Ce qu'il faut coller dans GitHub > Settings > Webhooks > Add webhook.
echo "Payload URL  : https://$DOMAIN/api/hooks/github"
echo "Content type : application/json"
echo "Secret       : \$(node -p 'require(process.argv[1]).webhookSecret || "(aucun : relance genepi-update)"' "$CONF")"
echo "Événements   : Let me select individual events > Releases (décocher Pushes)"
WHI
chmod 700 /usr/local/bin/genepi-webhook-info

# Passage du stockage sur MariaDB (une seule fois) : voir deploy/mariadb-setup.sh.
cat > /usr/local/bin/genepi-db-setup <<DBS
#!/usr/bin/env bash
exec bash "$DIR/deploy/mariadb-setup.sh" "\$@"
DBS
chmod +x /usr/local/bin/genepi-db-setup

say "Test public"
sleep 1
if curl -fsS "https://$DOMAIN/api/version"; then echo; else
  warn "https://$DOMAIN ne répond pas encore (erreur 526 = certificat d'origine refusé par Cloudflare)."
fi

say "C'est prêt. Code d'invitation : $(grep -o '"inviteCode": *"[^"]*"' "$CONF" | cut -d'"' -f4)"
echo "Web app (iPhone) : https://$DOMAIN  →  Safari > Partager > Sur l'écran d'accueil"
echo "Logs serveur : journalctl -u genepi-ops -f   ·   Mise à jour : genepi-update   ·   Retour arrière : genepi-rollback   ·   Base MariaDB : genepi-db-setup"
