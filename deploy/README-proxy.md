# Reverse proxy et HTTPS

`deploy/install.sh` détecte qui tient les ports 80/443 (Apache, nginx, ou rien → installe nginx), pose le vhost puis demande un certificat Let's Encrypt avec certbot.

Avec Cloudflare en proxy (nuage orange) :

- **Erreur 526** : Cloudflare est en SSL « Full (strict) » et le certificat d'origine n'est pas valide pour le domaine. Le certificat Let's Encrypt règle ça.
- **Si certbot échoue** (ex. HTTP bloqué) : Cloudflare > SSL/TLS > Origin Server > Create certificate pour le domaine, pose les fichiers sur le serveur, puis dans le vhost HTTPS :
  - Apache : `SSLCertificateFile /etc/ssl/cloudflare/genepi.pem` et `SSLCertificateKeyFile /etc/ssl/cloudflare/genepi.key` dans un `<VirtualHost *:443>` qui reprend les `ProxyPass` de `apache-genepi.conf`, avec `SSLEngine on`.
  - nginx : `listen 443 ssl;` + `ssl_certificate` / `ssl_certificate_key` dans le bloc `server`.
- Les WebSockets passent par Cloudflare sans réglage.
