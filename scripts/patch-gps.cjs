// Réglages du plugin GPS d'arrière-plan (Android), appliqués à chaque npm install / npm ci.
// D'origine, il demande une position par seconde en haute précision, en continu : c'est ce qui vidait la batterie.
//  - Mode ski (distanceFilter < 1000) : haute précision, une mesure toutes les 15 s, regroupées jusqu'à 60 s.
//  - Mode veille (distanceFilter >= 1000, hors heures de ski) : pas de GPS, juste la position réseau (antennes/wifi)
//    toutes les 10 min. Ça ne coûte quasi rien, mais garde le service au premier plan, donc l'appli vivante en
//    arrière-plan : sans lui, Android gèle l'appli et les notifs de la bande (RDV, SOS, tournées) n'arrivent plus.
const fs = require('fs');
const path = require('path');
const f = path.join(__dirname, '..', 'node_modules/@capacitor-community/background-geolocation/android/src/main/java/com/equimaps/capacitor_background_geolocation/BackgroundGeolocationService.java');
if (!fs.existsSync(f)) { console.log('patch-gps : plugin absent, rien à faire'); process.exit(0); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('/* genepi-ops v2 */')) { console.log('patch-gps : déjà appliqué'); process.exit(0); }
const NEW = `/* genepi-ops v2 */
            boolean veille = distanceFilter >= 1000;
            locationRequest.setPriority(veille ? LocationRequest.PRIORITY_LOW_POWER : LocationRequest.PRIORITY_HIGH_ACCURACY);
            locationRequest.setInterval(veille ? 600000 : 15000);
            locationRequest.setFastestInterval(veille ? 300000 : 10000);
            locationRequest.setMaxWaitTime(veille ? 600000 : 60000);
            locationRequest.setSmallestDisplacement(veille ? 0 : distanceFilter);`;
const re = /(LocationRequest locationRequest = new LocationRequest\(\);)[\s\S]*?locationRequest\.setSmallestDisplacement\(distanceFilter\);/;
if (!re.test(s)) { console.error('patch-gps : format du plugin inattendu, patch NON appliqué'); process.exit(1); }
s = s.replace(re, `$1\n            ${NEW}`);
fs.writeFileSync(f, s);
console.log('patch-gps : GPS 15 s au ski, position réseau 10 min en veille');
