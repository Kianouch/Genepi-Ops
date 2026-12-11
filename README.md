# Génépi Ops

L'appli de la bande pour le ski : radar des potes, RDV, comptes au prorata, compteur de Génépi, tournée de shots photographiée à trois, bulletin du matin, moments épiques et SOS.

- **Android** : APK compilé et signé par GitHub Actions, publié dans les [Releases](../../releases). L'appli vérifie les mises à jour à chaque démarrage.
- **iPhone** : web app servie par le serveur (Safari, puis « Sur l'écran d'accueil »).
- **Serveur** : Node.js natif (sans Docker), `server/`. Données dans `data/` (hors dépôt).

## Développement

```bash
npm install
(cd server && npm install && node gen-config.js)   # crée server/config.json (secrets, hors dépôt)
npm run server &                                    # API sur :8787
npm run dev                                         # web app sur :5173
```

## Déploiement serveur

```bash
curl -fsSL https://raw.githubusercontent.com/Kianouch/Genepi-Ops/main/deploy/install.sh -o genepi.sh
sudo bash genepi.sh          # installation ou mise à jour (ensuite : sudo genepi-update)
```

Le script installe Node, le service systemd, le vhost Apache ou nginx et le certificat Let's Encrypt. Détails : `deploy/README-proxy.md`.

## Secrets GitHub (signature de l'APK)

`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
Sans eux, l'APK est signé avec une clé de debug jetable.

Aucune clé ni donnée personnelle dans ce dépôt : il est public.
