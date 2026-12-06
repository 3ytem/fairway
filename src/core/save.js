// Journeys (save slots) and how hard the world is.
//
// The game keeps its state in localStorage under fairway.* keys (the cloak, the weapon, the runes, the map's pins and
// clouds, the deliveries, threads ...) plus fairway.state (mode, health, gold, gems, where you are, your dropped
// bundle, your last hearth). A journey is a snapshot of all of them in one of three slots; loading one writes them
// back and starts the game on it. The settings and the chosen hero are not part of a journey.

export const MODES = {
  feather: { name: 'Feather', line: 'Fall, and wake where you fell, with everything.', dmg: 0.5, regen: 8, lose: 'nothing', glyph: 'feather' },
  wayfarer: { name: 'Wayfarer', line: 'Fall, and wake at your last hearth. Gold and gems stay with you; walk back for the rest.', dmg: 1.0, regen: 2.5, lose: 'bundle', glyph: 'lantern' },
  ironveil: { name: 'Ironveil', line: 'Wounds close only at a hearth. Half your gold falls with the rest. Everything hits harder.', dmg: 1.6, regen: 0, lose: 'bundle+gold', glyph: 'mask' },
  lastlight: { name: 'Last Light', line: 'One life. When it goes out, the journey is over.', dmg: 2.0, regen: 0, lose: 'everything', glyph: 'candle' },
};
const NOT_JOURNEY = new Set(['fairway.slot', 'fairway.hero', 'fairway.settings.v1']);
const isJourneyKey = (k) => k.startsWith('fairway.') && !NOT_JOURNEY.has(k) && !k.startsWith('fairway.slots.');
const SK = (i) => `fairway.slots.${i}`;

export function journeyKeys() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (isJourneyKey(k)) out.push(k); }
  return out;
}
export function readState() { try { return JSON.parse(localStorage.getItem('fairway.state') || 'null'); } catch { return null; } }
export function writeState(s) { localStorage.setItem('fairway.state', JSON.stringify(s)); }
export function activeSlot() { const v = localStorage.getItem('fairway.slot'); return v === null ? null : +v; }

export function slots() {
  return [0, 1, 2].map((i) => { try { return JSON.parse(localStorage.getItem(SK(i)) || 'null'); } catch { return null; } });
}
// keep the running journey in its slot
export function saveSlot(i = activeSlot()) {
  if (i === null) return;
  const st = readState(); if (!st) return;
  const keys = {}; for (const k of journeyKeys()) keys[k] = localStorage.getItem(k);
  const meta = { mode: st.mode, gold: st.gold | 0, gems: st.gems | 0, deaths: st.deaths | 0, played: Math.round(st.played || 0), region: st.region || '', at: Date.now() };
  try { localStorage.setItem(SK(i), JSON.stringify({ meta, keys })); } catch (e) { console.warn('save', e); }
}
function clearJourney() { for (const k of journeyKeys()) localStorage.removeItem(k); }
export function loadSlot(i) {
  const s = slots()[i]; if (!s) return false;
  clearJourney();
  for (const [k, v] of Object.entries(s.keys)) localStorage.setItem(k, v);
  localStorage.setItem('fairway.slot', String(i));
  return true;
}
export function newJourney(i, mode) {
  clearJourney();
  writeState({ mode, hp: 100, gold: 12, gems: 0, deaths: 0, played: 0, pos: null, hearth: null, bundle: null });
  localStorage.setItem('fairway.slot', String(i));
  saveSlot(i);
}
export function eraseSlot(i) { localStorage.removeItem(SK(i)); if (activeSlot() === i) localStorage.removeItem('fairway.slot'); }
