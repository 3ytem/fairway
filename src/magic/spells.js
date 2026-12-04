// Spells are made, not found. A spell is a FORM (what it does), an ELEMENT (what it is made of) and up to two
// MODIFIERS (how it is bent). The spellbook (B) writes them into four slots; 1-4 picks one, the right mouse
// button casts it (hold it for a beam). Every combination works; the element decides how it looks and what it
// does when it lands, the form how it travels, the modifiers multiply it.
export const FORMS = {
  bolt:   { name: 'Bolt',   verb: 'Bolt',    desc: 'A missile flung from the hand. Bursts where it lands.', cost: 12, cd: 0.35 },
  nova:   { name: 'Nova',   verb: 'Nova',    desc: 'A blast outward from where you stand, along the ground.', cost: 26, cd: 1.2 },
  beam:   { name: 'Beam',   verb: 'Beam',    desc: 'Hold to pour a stream of power at what you aim at.', cost: 22, cd: 0.2, channel: true },
  call:   { name: 'Call',   verb: 'Fall',    desc: 'Call it down out of the sky onto the place you aim at.', cost: 38, cd: 2.2 },
  ward:   { name: 'Ward',   verb: 'Ward',    desc: 'A shell about you. Claws and stings break on it; it bursts when it ends.', cost: 30, cd: 6 },
  blink:  { name: 'Blink',  verb: 'Step',    desc: 'Step through the air to where you aim (up to 16 m).', cost: 16, cd: 0.9 },
};
// colours are linear HDR (above 1 blooms)
export const ELEMENTS = {
  fire:  { name: 'Fire',  adj: 'Burning',   core: [6, 2.6, 0.6], glow: [3.2, 0.9, 0.15], spark: [5, 2.2, 0.5], smoke: [0.16, 0.12, 0.1], ui: '#ff8a3a', light: [1, 0.55, 0.2] },
  frost: { name: 'Frost', adj: 'Frozen',    core: [3.4, 5, 6.5], glow: [0.6, 1.8, 3.6], spark: [2.4, 4, 6], smoke: [0.75, 0.86, 0.95], ui: '#8fd8ff', light: [0.5, 0.8, 1] },
  storm: { name: 'Storm', adj: 'Thundering', core: [4.5, 4.5, 7], glow: [1.6, 1.4, 4.4], spark: [3.5, 3.5, 7], smoke: [0.25, 0.25, 0.35], ui: '#b9a6ff', light: [0.6, 0.6, 1] },
  sand:  { name: 'Sand',  adj: 'Shifting',  core: [3.2, 2.2, 1.1], glow: [1.5, 0.95, 0.4], spark: [2.6, 1.8, 0.8], smoke: [0.62, 0.46, 0.28], ui: '#e3b26a', light: [1, 0.75, 0.45] },
  void:  { name: 'Void',  adj: 'Hollow',    core: [1.4, 0.3, 3.2], glow: [1.8, 0.35, 3.6], spark: [3, 0.8, 5], smoke: [0.03, 0.0, 0.06], ui: '#b45cff', light: [0.6, 0.2, 1] },
  light: { name: 'Light', adj: 'Radiant',   core: [7, 6, 3.6], glow: [3.2, 2.5, 1.0], spark: [6, 5, 2.6], smoke: [0.9, 0.82, 0.6], ui: '#ffe58a', light: [1, 0.9, 0.6] },
};
export const MODS = {
  split:   { name: 'Split',   adj: 'Split',     desc: 'Three at once, fanned out (or three strikes, or three blasts).', cost: 1.6 },
  greater: { name: 'Greater', adj: 'Greater',   desc: 'Bigger, stronger, slower to gather.', cost: 1.7 },
  swift:   { name: 'Swift',   adj: 'Swift',     desc: 'Faster, and gathered in half the time.', cost: 1.15 },
  seeking: { name: 'Seeking', adj: 'Seeking',   desc: 'Bends toward the nearest creature.', cost: 1.25 },
  echo:    { name: 'Echo',    adj: 'Echoing',   desc: 'Happens again a moment later, by itself.', cost: 1.5 },
  chain:   { name: 'Chain',   adj: 'Chained',   desc: 'Where it lands, arcs leap on to up to three more.', cost: 1.35 },
};
export const DEFAULT_BOOK = [
  { form: 'bolt', element: 'fire', mods: ['split'] },
  { form: 'call', element: 'storm', mods: ['chain'] },
  { form: 'nova', element: 'frost', mods: ['greater'] },
  { form: 'call', element: 'void', mods: [] },
];
export const spellName = (s) => {
  const E = ELEMENTS[s.element], F = FORMS[s.form];
  const m = (s.mods || []).map((k) => MODS[k].adj);
  return [...m, E.adj, F.name].join(' ').replace('Burning Bolt', 'Firebolt').replace('Frozen Bolt', 'Frostbolt');
};
export const spellCost = (s) => Math.round((s.mods || []).reduce((c, k) => c * MODS[k].cost, FORMS[s.form].cost));
export const loadBook = () => { try { const b = JSON.parse(localStorage.getItem('fairway.spellbook')); if (Array.isArray(b) && b.length === 4) return b; } catch { /* fall through */ } return DEFAULT_BOOK.map((x) => ({ ...x, mods: [...x.mods] })); };
export const saveBook = (b) => localStorage.setItem('fairway.spellbook', JSON.stringify(b));

// a sigil for a spell (the slot bar, the book): the form's shape drawn in the element's colour
export function drawSpellIcon(s, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), col = ELEMENTS[s.element].ui, S = size;
  g.translate(S / 2, S / 2); g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
  g.shadowColor = col; g.shadowBlur = S * 0.18; g.lineWidth = S * 0.06;
  const circ = (r) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); };
  const line = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S))); g.stroke(); };
  switch (s.form) {
    case 'bolt': line([[-0.3, 0.3], [0.25, -0.25]]); line([[0.05, -0.27], [0.27, -0.27], [0.27, -0.05]]); break;
    case 'nova': circ(S * 0.12); circ(S * 0.3); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; line([[Math.cos(a) * 0.17, Math.sin(a) * 0.17], [Math.cos(a) * 0.25, Math.sin(a) * 0.25]]); } break;
    case 'beam': line([[-0.34, 0], [0.34, 0]]); line([[-0.34, -0.1], [-0.34, 0.1]]); g.lineWidth = S * 0.02; line([[-0.3, -0.08], [0.3, -0.08]]); line([[-0.3, 0.08], [0.3, 0.08]]); break;
    case 'call': line([[0.05, -0.36], [-0.1, -0.05], [0.08, -0.05], [-0.06, 0.3]]); line([[-0.3, 0.33], [0.3, 0.33]]); break;
    case 'ward': g.beginPath(); for (let k = 0; k <= 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; const x = Math.cos(a) * S * 0.32, y = Math.sin(a) * S * 0.32; k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); circ(S * 0.12); break;
    case 'blink': line([[-0.3, 0.2], [-0.1, 0.2]]); line([[-0.02, 0.2], [0.1, 0.2]]); line([[0.18, 0.2], [0.3, -0.25]]); circ(S * 0.06); break;
  }
  // the modifiers: small marks round the rim
  (s.mods || []).forEach((m, i) => { const a = -Math.PI / 2 + (i ? 0.5 : -0.5); g.beginPath(); g.arc(Math.cos(a) * S * 0.43, Math.sin(a) * S * 0.43, S * 0.045, 0, 7); g.fill(); });
  return c;
}

// small glyphs for the modifiers (the spellbook shows marks, not words)
export function drawModIcon(id, size = 48, col = '#efe6d4') {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), S = size; g.translate(S / 2, S / 2);
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = S * 0.06; g.lineCap = 'round'; g.lineJoin = 'round'; g.shadowColor = col; g.shadowBlur = S * 0.12;
  const L = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S))); g.stroke(); };
  switch (id) {
    case 'split': L([[0, 0.3], [0, -0.3]]); L([[0, 0.3], [-0.25, -0.22]]); L([[0, 0.3], [0.25, -0.22]]); break;
    case 'greater': g.beginPath(); g.arc(0, 0, S * 0.3, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, S * 0.1, 0, 7); g.fill(); break;
    case 'swift': L([[-0.28, -0.22], [-0.06, 0], [-0.28, 0.22]]); L([[0.0, -0.22], [0.22, 0], [0.0, 0.22]]); break;
    case 'seeking': g.beginPath(); for (let a = 0; a < 9; a += 0.2) { const r = 0.03 + a * 0.032; const x = Math.cos(a) * r * S, y = Math.sin(a) * r * S; a ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); break;
    case 'echo': for (const r of [0.1, 0.2, 0.3]) { g.beginPath(); g.arc(-S * 0.12, 0, S * r, -0.9, 0.9); g.stroke(); } break;
    case 'chain': L([[-0.3, 0.1], [-0.12, -0.18], [0.0, 0.12], [0.14, -0.16], [0.3, 0.06]]); break;
  }
  return c;
}
