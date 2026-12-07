import { MODES, slots, activeSlot, loadSlot, newJourney, eraseSlot, readState } from '../core/save.js';

// The title: under the logo, three lanterns - your journeys. A lit lantern is a journey (its mode's glyph inside,
// gold and time on a line under it): click it to go on. A dark one is empty: click it and the four modes come up as
// glyphs, each with one line; choose one to begin. Hover a lit lantern and a small snuffer appears to end it.
const ICON = {
  lantern: '<path d="M20 6h8M24 6v4M16 14h16l-2 22H18zM15 14q9-6 18 0M18 36h12v4H18z"/><path class="flame" d="M24 20q4 5 0 10q-4-5 0-10z"/>',
  feather: '<path d="M34 8C22 10 14 22 14 38M34 8c-2 10-8 18-18 24M20 24l8-2M17 30l7-1"/>',
  mask: '<path d="M10 14q14-8 28 0q0 18-14 24Q10 32 10 14z"/><path d="M16 20q3-2 6 0M26 20q3-2 6 0M24 26v6"/>',
  candle: '<path d="M19 20h10v18H19zM16 38h16"/><path class="flame" d="M24 8q5 6 0 10q-5-4 0-10z"/>',
};
// (the lantern is drawn in the middle third of its box: its own tighter frame so it fills the space it is given)
const svg = (k, cls = '') => `<svg class="${cls}" viewBox="${k === 'lantern' ? '11 3 26 40' : '0 0 48 48'}" width="48" height="48">${ICON[k]}</svg>`;
const fmtTime = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; };

export function showTitle(overlay, onBegin) {
  const box = document.createElement('div'); box.id = 'title';
  overlay.appendChild(box);
  const status = overlay.querySelector('#status'); if (status) status.style.display = 'none';
  const render = () => {
    const S = slots(), act = activeSlot(), st = readState();
    box.innerHTML = `<div class="lanterns">${S.map((s, i) => `
      <div class="slot ${s ? 'lit' : 'dark'} ${i === act && st ? 'active' : ''}" data-i="${i}">
        ${svg('lantern', 'lantern')}
        ${s ? `<div class="mode">${svg(MODES[s.meta.mode]?.glyph || 'lantern', 'glyph')}</div><div class="line">${MODES[s.meta.mode]?.name || ''} · ${s.meta.gold} gold · ${fmtTime(s.meta.played)}${s.meta.deaths ? ` · ${s.meta.deaths} falls` : ''}</div><div class="snuff" title="end this journey">×</div>` : '<div class="line">a new journey</div>'}
      </div>`).join('')}</div><div class="modes hidden"></div><div class="hint"></div>`;
    box.querySelectorAll('.slot').forEach((el) => {
      const i = +el.dataset.i;
      el.onclick = (e) => {
        e.stopPropagation();
        if (e.target.classList.contains('snuff')) {
          if (el.dataset.sure) { eraseSlot(i); render(); } else { el.dataset.sure = '1'; e.target.textContent = 'end it?'; }
          return;
        }
        if (S[i]) {
          if (i === act && st) { onBegin(); overlay.classList.add('hidden'); }
          else { loadSlot(i); location.reload(); }
        } else pickMode(i);
      };
    });
  };
  const pickMode = (i) => {
    const m = box.querySelector('.modes'), hint = box.querySelector('.hint');
    m.classList.remove('hidden');
    m.innerHTML = Object.entries(MODES).map(([k, M]) => `<div class="m" data-k="${k}">${svg(M.glyph)}<div class="n">${M.name}</div></div>`).join('');
    m.querySelectorAll('.m').forEach((el) => {
      const M = MODES[el.dataset.k];
      el.onmouseenter = () => { hint.textContent = M.line; };
      el.onclick = (e) => { e.stopPropagation(); newJourney(i, el.dataset.k); location.reload(); };
    });
    hint.textContent = 'How hard is the world?';
  };
  render();
}
