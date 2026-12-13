#!/usr/bin/env bash
# Génépi Ops : passage du stockage sur MariaDB (déjà installée sur la machine).
#
#   sudo genepi-db-setup
#
# Ce que fait le script, et rien d'autre :
#   - crée la base `genepi_ops` et l'utilisateur 'genepi_ops'@'localhost' (mot de passe aléatoire),
#     avec des droits sur cette base seulement : les autres bases et utilisateurs ne sont pas touchés ;
#   - ajoute le bloc "db" (et le séjour) dans server/config.json, après une copie de sauvegarde ;
#   - reprend les données de data/state.json et data/audit.log dans la base (le fichier reste en place) ;
#   - redémarre Génépi Ops. En cas d'échec, la config d'avant est remise et le serveur repart sur le fichier.
#
# Variables : SEJOUR_SLUG (défaut valfrejus-2027), SEJOUR_NAME (défaut « Valfréjus 2027 »), DB_NAME, DB_USER.
set -euo pipefail

DIR="${DIR:-/opt/genepi-ops}"
APP_USER="${APP_USER:-genepi}"
PORT="${PORT:-8787}"
DB_NAME="${DB_NAME:-genepi_ops}"
DB_USER="${DB_USER:-genepi_ops}"
SEJOUR_SLUG="${SEJOUR_SLUG:-valfrejus-2027}"
SEJOUR_NAME="${SEJOUR_NAME:-Valfréjus 2027}"
CONF="$DIR/server/config.json"

say() { printf '\n\033[1;32m🥃 %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "Lance-moi avec sudo."
[ -f "$CONF" ] || die "Pas de $CONF : installe d'abord Génépi Ops."
[[ "$DB_NAME" =~ ^[a-z0-9_]+$ && "$DB_USER" =~ ^[a-z0-9_]+$ ]] || die "DB_NAME / DB_USER : lettres minuscules, chiffres et _ seulement."

if sudo -u "$APP_USER" node -e 'process.exit(require(process.argv[1]).db ? 0 : 1)' "$CONF"; then
  say "Déjà sur MariaDB (bloc \"db\" présent dans la config) : rien à faire."
  exit 0
fi

say "Connexion à MariaDB en root"
CLIENT=$(command -v mariadb || command -v mysql || true)
[ -n "$CLIENT" ] || die "Client mariadb/mysql introuvable : MariaDB est-elle bien installée sur cette machine (et pas dans un conteneur) ?"
MY=("$CLIENT" -u root)
if ! "${MY[@]}" -Nse 'SELECT 1' >/dev/null 2>&1; then
  read -r -s -p "Mot de passe root de MariaDB : " ROOTPW; echo
  export MYSQL_PWD="$ROOTPW"
  "${MY[@]}" -Nse 'SELECT 1' >/dev/null 2>&1 || die "Connexion root refusée."
fi
"${MY[@]}" -Nse 'SELECT VERSION()'
SOCK=$("${MY[@]}" -Nse 'SELECT @@socket')
[ -S "$SOCK" ] || die "Socket MariaDB introuvable ($SOCK)."
echo "socket : $SOCK"

say "Base $DB_NAME et utilisateur $DB_USER (droits sur cette base uniquement)"
PW=$(openssl rand -hex 24)
EXISTS=$("${MY[@]}" -Nse "SELECT COUNT(*) FROM mysql.user WHERE user = '$DB_USER' AND host = 'localhost'")
"${MY[@]}" <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$PW';
ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$PW';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
FLUSH PRIVILEGES;
SQL
[ "$EXISTS" = "1" ] && echo "utilisateur $DB_USER déjà là : nouveau mot de passe" || echo "utilisateur $DB_USER créé"
unset MYSQL_PWD

say "Arrêt de Génépi Ops et sauvegardes"
systemctl stop genepi-ops
STAMP=$(date +%Y%m%d-%H%M%S)
cp -p "$CONF" "$CONF.avant-mariadb-$STAMP"
DATA=$(sudo -u "$APP_USER" node -e 'const p=require("path");const c=require(process.argv[1]);console.log(p.resolve(p.dirname(process.argv[1]),c.dataDir||"../data"))' "$CONF")
[ -f "$DATA/state.json" ] && cp -p "$DATA/state.json" "$DATA/state.json.avant-mariadb-$STAMP"
echo "config : $CONF.avant-mariadb-$STAMP"
[ -f "$DATA/state.json" ] && echo "données : $DATA/state.json.avant-mariadb-$STAMP"

restore() {
  warn "$1 : je remets la config d'avant et le serveur repart sur le fichier."
  cp -p "$CONF.avant-mariadb-$STAMP" "$CONF"
  systemctl start genepi-ops
  exit 1
}

say "Config"
sudo -u "$APP_USER" DB_SOCK="$SOCK" DB_USER="$DB_USER" DB_PW="$PW" DB_NAME="$DB_NAME" SLUG="$SEJOUR_SLUG" SNAME="$SEJOUR_NAME" node -e '
  const fs = require("fs"); const f = process.argv[1];
  const c = JSON.parse(fs.readFileSync(f, "utf8"));
  c.db = { socketPath: process.env.DB_SOCK, user: process.env.DB_USER, password: process.env.DB_PW, database: process.env.DB_NAME };
  c.sejour = c.sejour || { slug: process.env.SLUG, name: process.env.SNAME };
  fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");
' "$CONF" || restore "Écriture de la config impossible"
chmod 600 "$CONF"; chown "$APP_USER:$APP_USER" "$CONF"
echo "bloc \"db\" ajouté (mot de passe dans la config seulement)"

say "Reprise des données dans la base"
(cd "$DIR/server" && sudo -u "$APP_USER" node migrate-to-mariadb.js) || restore "Reprise échouée"

say "Redémarrage"
systemctl start genepi-ops
for _ in $(seq 1 30); do curl -fs "http://127.0.0.1:$PORT/api/version" >/dev/null && break; sleep 0.5; done
curl -fs "http://127.0.0.1:$PORT/api/version" >/dev/null || { journalctl -u genepi-ops -n 30 --no-pager; restore "Le serveur ne répond pas"; }
journalctl -u genepi-ops -n 20 --no-pager | grep -o 'stockage : .*' | tail -1
say "C'est fait : Génépi Ops tourne sur MariaDB 🎉"
echo "Le fichier $DATA/state.json n'est plus utilisé (gardé tel quel, avec sa copie datée)."
echo "Revenir au fichier : sudo cp $CONF.avant-mariadb-$STAMP $CONF && sudo systemctl restart genepi-ops"
echo "(les changements faits depuis la bascule ne seraient alors pas dans le fichier)"
