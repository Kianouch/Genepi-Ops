// Icônes au trait (24 px, style « outline »), dessinées pour l'appli. Couleur = currentColor.
const P = {
  radar: '<path d="M3 20l5.5-9 3.5 5 2.5-3.5L21 20z"/><path d="M8.5 11l1.6-2.6"/><circle cx="17" cy="6" r="2.2"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M16 14.5h2"/><path d="M6 6l9-3 1.2 3"/>',
  glass: '<path d="M7 3h10l-1.2 9.5a3.8 3.8 0 0 1-7.6 0z"/><path d="M12 16.3V21"/><path d="M8.5 21h7"/><path d="M7.6 7h8.8"/>',
  weather: '<path d="M7.5 18.5h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.7 1A3 3 0 0 0 7.5 18.5z"/><path d="M15 4.5v1.3M19.6 6.4l-.9.9M21.5 11h-1.3"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  auto: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M12 7v6a3 3 0 0 0 0-6z" fill="currentColor"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18c1.3 0 2-.9 2-2 0-1.4-1.2-1.6-1.2-2.8 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7" r="1.2"/>',
  sos: '<path d="M12 3l9.5 16.5h-19z"/><path d="M12 10v4.5"/><circle cx="12" cy="17" r=".9" fill="currentColor"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  locate: '<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8-4.3-4.1 5.9-.8z"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  chat: '<path d="M4 5.5h16v10H9l-4.5 3.5v-3.5H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  send: '<path d="M3.5 11.5L20.5 4l-5 16.5-3.5-7z"/><path d="M12 13.5l8.5-9.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20.5V16h-4.5"/>',
  bug: '<rect x="7" y="8" width="10" height="12" rx="5"/><path d="M9 8.5a3 3 0 0 1 6 0"/><path d="M3 13h4M17 13h4M4 8.5l3 2M20 8.5l-3 2M4 18.5l3-2M20 18.5l-3-2M12 12v8"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  phone: '<path d="M5 3.5h3.5l1.8 4.5-2.3 1.4a11 11 0 0 0 6.6 6.6l1.4-2.3 4.5 1.8V19a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>',
  check: '<path d="M4.5 12.5l5 5L20 7"/>',
  checklist: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 9l1.5 1.5L12.5 7.5M8 15l1.5 1.5 3-3M15 9.5h1.5M15 15.5h1.5"/>',
  server: '<rect x="3.5" y="4" width="17" height="7" rx="2"/><rect x="3.5" y="13" width="17" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  tools: '<path d="M14.5 5.5a4 4 0 0 0-5.3 5.3L3.5 16.5 7.5 20.5l5.7-5.7a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.8-.7-.7-2.8z"/>',
  bar: '<path d="M5 4h11v13a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M16 8h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8.5 8v8M12.5 8v8"/>',
  share: '<circle cx="12" cy="12" r="2"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14"/>',
  wifiOff: '<path d="M3 3l18 18"/><path d="M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4.5-2.4M19 12.5a10 10 0 0 0-3-2M2 9a15 15 0 0 1 4-2.4M22 9a15 15 0 0 0-9.5-3.9"/><circle cx="12" cy="20" r=".9" fill="currentColor"/>',
  mountain: '<path d="M2.5 20l7-12 4 6.5 2.5-3.5L21.5 20z"/><path d="M7.4 11.6l2.1 1.4 1.6-1.3"/>',
  ticket: '<path d="M3.5 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4V18a1.5 1.5 0 0 0 1.5 1.5h14A1.5 1.5 0 0 0 20.5 18v-2a2 2 0 0 1 0-4 2 2 0 0 0 0-4V6A1.5 1.5 0 0 0 19 4.5H5A1.5 1.5 0 0 0 3.5 6z"/><path d="M14.5 5v14" stroke-dasharray="2 2"/>',
  lift: '<path d="M2.5 6.5l19-3"/><path d="M12 5v4"/><rect x="6.5" y="9" width="11" height="10" rx="2.5"/><path d="M6.5 13.5h11"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.8" r="3.4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  car: '<path d="M4 16.5v-4l2-5.5A2 2 0 0 1 7.9 5.7h8.2A2 2 0 0 1 18 7l2 5.5v4z"/><path d="M4 12.5h16M5.5 16.5V19M18.5 16.5V19M7.5 14.5h1M15.5 14.5h1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};

export function icon(name, size = 22) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('ic');
  s.innerHTML = P[name] || '';
  return s;
}
