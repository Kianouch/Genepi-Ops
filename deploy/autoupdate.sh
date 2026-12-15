#!/usr/bin/env bash
# Mise à jour automatique (lancée par genepi-autoupdate.path quand le webhook GitHub dépose une demande).
#   1. genepi-update (dernière version de main) ;
#   2. si ça échoue ou si le serveur ne répond pas ensuite : genepi-rollback (version d'avant), puis re-vérification.
# Journal : journalctl -u genepi-autoupdate   (et /var/log/genepi-autoupdate.log)
set -uo pipefail
TRIGGER=/var/lib/genepi-ops/trigger/update
LOG=/var/log/genepi-autoupdate.log
PORT="${PORT:-8787}"
exec > >(tee -a "$LOG") 2>&1

REQ=$(cat "$TRIGGER" 2>/dev/null || echo '{}')
rm -f "$TRIGGER" # sinon systemd relancerait en boucle
exec 9>/run/genepi-autoupdate.lock
flock -n 9 || { echo "$(date -Is) une mise à jour tourne déjà, demande ignorée : $REQ"; exit 0; }

healthy() {
  for _ in $(seq 1 30); do curl -fs "http://127.0.0.1:$PORT/api/version" && return 0; sleep 2; done
  return 1
}

echo "=== $(date -Is) mise à jour automatique demandée : $REQ"
BEFORE=$(curl -fs "http://127.0.0.1:$PORT/api/version" || echo '?')
HEAD_BEFORE=$(git -C "${DIR:-/opt/genepi-ops}" rev-parse HEAD 2>/dev/null || true)
if /usr/local/bin/genepi-update && healthy; then
  echo; echo "=== $(date -Is) OK : $BEFORE -> $(curl -fs "http://127.0.0.1:$PORT/api/version")"
  exit 0
fi
echo; echo "=== $(date -Is) ÉCHEC de la mise à jour : retour à la version d'avant ($BEFORE)"
# Retour au commit exact d'avant (et pas « le déploiement précédent » : si l'échec arrive avant le changement de code,
# ce serait revenir trop loin).
if [ -n "$HEAD_BEFORE" ] && /usr/local/bin/genepi-rollback "$HEAD_BEFORE" && healthy; then
  echo; echo "=== $(date -Is) retour arrière OK : $(curl -fs "http://127.0.0.1:$PORT/api/version")"
else
  echo "=== $(date -Is) ⚠️ retour arrière en échec aussi : à regarder à la main (journalctl -u genepi-ops -n 50)"
fi
exit 1
