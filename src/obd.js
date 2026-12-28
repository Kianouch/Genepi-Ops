// Session OBD du mode voiture : connexion à l'adaptateur ELM327, lecture en boucle, cumuls du trajet.
// Lecture seule : le plugin natif (ObdPlugin.java) refuse toute commande qui ne lit pas.
import { registerPlugin } from '@capacitor/core';
import { PLATFORM, LS } from './api.js';
import { log } from './log.js';
import { decode, supportedFrom, fuelSource, litersPerHour, addSample, emptyTrip } from '../shared/elm.js';

const Obd = registerPlugin('Obd');
export const obdAvailable = PLATFORM === 'android';
export const DEMO = { name: 'Démo', demo: true };

// status : off | connecting | waiting (voiture muette : contact coupé ?) | on | lost
export const obd = { status: 'off', error: '', device: LS.get('car.device', null), live: {}, source: null, trip: LS.get('car.trip', null) || emptyTrip() };
let onChange = () => {};
export const onObd = (fn) => { onChange = fn; };
const set = (patch) => { Object.assign(obd, patch); onChange(); };

export async function listDevices() {
  const { devices } = await Obd.list();
  const likely = (d) => /obd|elm|v-?link|vgate|i-?car|veepeak|viecar|konnwei|carista/i.test(d.name) ? 0 : 1;
  return devices.sort((a, b) => likely(a) - likely(b) || b.paired - a.paired);
}
export function chooseDevice(d) {
  stopObd();
  endDemo();
  if (d.demo) { set({ device: d, trip: emptyTrip() }); return startObd(); } // la démo n'est jamais enregistrée
  LS.set('car.device', d);
  set({ device: d });
  startObd();
}
// Retour au vrai adaptateur et au vrai trajet.
export function endDemo() {
  if (obd.device?.demo) set({ device: LS.get('car.device', null), trip: LS.get('car.trip', null) || emptyTrip() });
}
export function resetTrip() {
  set({ trip: emptyTrip() });
  saveTrip();
}
function saveTrip() { if (!obd.device?.demo) LS.set('car.trip', obd.trip); }

export const keepAwake = (on) => { if (obdAvailable) Obd.keepAwake({ on }).catch((e) => log('warn', 'écran allumé', e.message)); };

// ---------- Boucle ----------
let run = 0; // numéro de la session en cours : l'ancienne boucle s'arrête d'elle-même quand il change
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function stopObd() {
  run++;
  saveTrip();
  if (obd.device && !obd.device.demo && obdAvailable) Obd.disconnect().catch(() => {});
  set({ status: 'off', error: '', live: {}, source: null });
}

export async function startObd() {
  const dev = obd.device;
  if (!dev || (!dev.demo && !obdAvailable)) return;
  const me = ++run;
  const alive = () => me === run;
  const send = dev.demo ? demoSend() : async (cmd, opt = {}) => (await Obd.send({ cmd, ...opt })).data;
  let pause = 3000;
  while (alive()) {
    set({ status: 'connecting' });
    try {
      if (!dev.demo) await Obd.connect({ address: dev.address, ble: dev.ble });
      if (!alive()) return;
      await session(send, alive, () => { pause = 3000; });
    } catch (e) {
      if (!alive()) return;
      if (e.code === 'PERMISSION') { run++; set({ status: 'off', error: e.message }); return; } // pas de demande en boucle
      if (e.message !== obd.error) log('warn', 'OBD', e.message);
      set({ status: 'lost', error: e.message, live: {} });
      saveTrip();
    }
    if (!alive()) return;
    await sleep(pause);
    pause = Math.min(pause * 1.5, 30000);
  }
}

async function session(send, alive, onData) {
  for (const cmd of ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await send(cmd, { timeout: 5000 });
  // PID annoncés par la voiture. La première demande cherche le protocole : ça peut prendre plusieurs secondes.
  let sup = new Set();
  while (alive()) {
    sup = supportedFrom(await send('0100', { timeout: 15000 }), '00');
    if (sup.size) break;
    set({ status: 'waiting', error: '' });
    await send('ATRV', { wait: 5000, timeout: 8000 });
  }
  for (const base of ['20', '40', '60', '80', 'A0']) {
    if (!alive()) return;
    if (!sup.has(base)) break;
    for (const p of supportedFrom(await send('01' + base), base)) sup.add(p);
  }
  const source = fuelSource(sup);
  log('info', 'OBD connecté, PID', [...sup].join(' '), '· conso :', source ? source.id : 'aucune');
  set({ status: 'on', error: '', source });
  onData();

  const fast = ['0D', '0C', ...(source ? source.pids : [])].filter((p) => sup.has(p));
  const slow = ['5B', '2F'].filter((p) => sup.has(p));
  const v = {};
  let prev = null, lastSlow = 0, lastSave = Date.now(), mute = 0;
  while (alive()) {
    let got = 0;
    for (const [i, p] of fast.entries()) {
      v[p] = decode(await send('01' + p, { wait: i ? 0 : 400 }), p);
      if (v[p] != null) got++;
    }
    // Voiture muette (contact coupé) : on repart de zéro, avec la recherche de protocole.
    mute = got ? 0 : mute + 1;
    if (mute >= 5) { saveTrip(); throw new Error('la voiture ne répond plus (contact coupé ?)'); }
    if (Date.now() - lastSlow > 30e3) {
      lastSlow = Date.now();
      for (const p of slow) v[p] = decode(await send('01' + p), p);
    }
    if (!alive()) return;
    const cur = { ts: Date.now(), speed: v['0D'] ?? null, rpm: v['0C'] ?? null, lph: litersPerHour(source, v) };
    const trip = addSample(obd.trip, prev, cur);
    prev = cur;
    set({ trip, live: { speed: cur.speed, rpm: cur.rpm, lph: cur.lph, battery: v['5B'] ?? null, fuel: v['2F'] ?? null } });
    if (Date.now() - lastSave > 15e3) { lastSave = Date.now(); saveTrip(); }
  }
}

// Relevé brut de tout ce que la voiture sait dire, dans les logs de l'appli : sert à voir ce que donne la partie
// hybride. Les 0916 à 091B sont les compteurs réglementaires de conso réelle. Jamais le numéro de série (0902).
export async function diagnose(onStep) {
  const send = async (cmd) => (await Obd.send({ cmd, timeout: 5000 })).data.replace(/[\r\n]+/g, ' ').trim();
  const lines = [];
  let sup = new Set();
  for (const base of ['00', '20', '40', '60', '80', 'A0', 'C0']) {
    if (base !== '00' && !sup.has(base)) break;
    for (const p of supportedFrom((await Obd.send({ cmd: '01' + base, timeout: 8000 })).data, base)) sup.add(p);
  }
  const cmds = [...[...sup].filter((p) => parseInt(p, 16) % 32).map((p) => '01' + p), '0900', '0916', '0917', '0918', '0919', '091A', '091B'];
  for (const [i, cmd] of cmds.entries()) {
    onStep?.(i + 1, cmds.length);
    lines.push(`${cmd}: ${await send(cmd)}`);
  }
  log('info', `relevé OBD (${lines.length} mesures)\n` + lines.join('\n'));
  return lines.length;
}

// ---------- Démo : un faux adaptateur qui répond comme un ELM327, pour voir l'écran sans la voiture ----------
function demoSend() {
  const t0 = Date.now();
  const hex = (n, len = 2) => Math.round(n).toString(16).toUpperCase().padStart(len, '0');
  return async (cmd, { wait = 0 } = {}) => {
    await sleep(wait + 15);
    const t = (Date.now() - t0) / 1000;
    const electric = t % 20 < 8;
    const speed = 95 + 15 * Math.sin(t / 6);
    switch (cmd) {
      case '0100': return '410000180001\r'; // 0C, 0D, 20
      case '0120': return '412000020001\r'; // 2F, 40
      case '0140': return '414000000024\r'; // 5B, 5E
      case '010D': return `410D${hex(speed)}\r`;
      case '010C': return `410C${hex(electric ? 0 : 2100 * 4, 4)}\r`;
      case '015E': return `415E${hex((5.5 + Math.sin(t)) * 20, 4)}\r`;
      case '015B': return `415B${hex(63 * 2.55)}\r`;
      case '012F': return `412F${hex(78 * 2.55)}\r`;
      default: return 'OK\r';
    }
  };
}
