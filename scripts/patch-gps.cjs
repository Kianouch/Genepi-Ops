// Le plugin GPS d'arrière-plan demande une position par seconde en haute précision, en continu : c'est ce qui
// vide la batterie. L'appli n'envoie de toute façon qu'une position toutes les 2 min au plus. On espace donc les
// mesures (15 s, regroupées jusqu'à 60 s pour laisser dormir la puce GPS). Lancé à chaque npm install / npm ci.
const fs = require('fs');
const path = require('path');
const f = path.join(__dirname, '..', 'node_modules/@capacitor-community/background-geolocation/android/src/main/java/com/equimaps/capacitor_background_geolocation/BackgroundGeolocationService.java');
if (!fs.existsSync(f)) { console.log('patch-gps : plugin absent, rien à faire'); process.exit(0); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('/* genepi-ops: economie */')) { console.log('patch-gps : déjà appliqué'); process.exit(0); }
const before = s;
s = s.replace('locationRequest.setMaxWaitTime(1000);', '/* genepi-ops: economie */ locationRequest.setMaxWaitTime(60000);')
  .replace('locationRequest.setInterval(1000);', 'locationRequest.setInterval(15000); locationRequest.setFastestInterval(10000);');
if (s === before || !s.includes('setInterval(15000)')) { console.error('patch-gps : format du plugin inattendu, patch NON appliqué'); process.exit(1); }
fs.writeFileSync(f, s);
console.log('patch-gps : GPS espacé (15 s, regroupé 60 s)');
