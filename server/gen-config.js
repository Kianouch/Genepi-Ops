// Génère server/config.json avec des secrets frais (code d'invitation, clé HMAC, clés VAPID).
// Usage : node gen-config.js            (refuse d'écraser un config.json existant)
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as webpush from 'web-push';
const out = new URL('./config.json', import.meta.url);
if (fs.existsSync(out)) { console.error('config.json existe déjà, je n\'y touche pas.'); process.exit(1); }
const base = JSON.parse(fs.readFileSync(new URL('../deploy/config.example.json', import.meta.url)));
const vapid = webpush.generateVAPIDKeys();
base.secret = crypto.randomBytes(32).toString('base64url');
base.inviteCode = process.env.INVITE_CODE || ('genepi-' + crypto.randomInt(1000, 9999));
for (const u of base.users) u.code ||= u.id + '-' + crypto.randomInt(1000, 9999);
base.vapid = { ...base.vapid, publicKey: vapid.publicKey, privateKey: vapid.privateKey };
fs.writeFileSync(out, JSON.stringify(base, null, 2));
fs.chmodSync(out, 0o600);
console.log('config.json créé. Code d\'invitation :', base.inviteCode);
console.log('Reste à remplir : githubToken (logs), users, appart, phones.');
