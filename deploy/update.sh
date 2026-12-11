#!/usr/bin/env bash
# Met à jour le serveur et la web app depuis GitHub. À lancer sur SuperNAS.
set -euo pipefail
cd /opt/genepi-ops
git pull --ff-only
npm ci --no-audit --no-fund
npm run build
(cd server && npm ci --omit=dev --no-audit --no-fund)
sudo systemctl restart genepi-ops
echo "OK : $(node -p "require('./package.json').version")"
