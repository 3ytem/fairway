// Almost no UI. A title (the logo over the living world), a small wordless pause card, and faint
// "whispers" that only appear if the player seems not to know what to do.
const KEY = 'fairway.settings.v1';
const ICONS = {
  music: '<path d="M16 32V10l18-4v20"/><circle cx="12" cy="32" r="4"/><circle cx="30" cy="27" r="4"/>',
  world: '<path d="M4 26c5-6 9-6 14 0s9 6 14 0 7-5 8-4"/><path d="M4 34c5-6 9-6 14 0s9 6 14 0 7-5 8-4"/><path d="M14 12l4-6 4 6"/><path d="M24 14l3-4 3 4"/>',
  detail: '<circle cx="21" cy="21" r="7"/><path d="M21 4v5M21 33v5M4 21h5M33 21h5M9 9l3.5 3.5M29.5 29.5L33 33M9 33l3.5-3.5M29.5 12.5L33 9"/>',
};
const PROMPT_WORDS = { enter: 'Go in', exit: 'Go out', mount: 'Ride', dismount: 'Get down', weapon: 'Take', cloak: 'Try on', dye: 'Dye',
  tailor: 'Tailor', shipwright: 'Shipwright', helm: 'Steer', leaveHelm: 'Let go', climbUp: 'Climb', climbDown: 'Climb down',
  parcel_take: 'Take parcel', parcel_give: 'Deliver', parcel_pickup: 'Pick up', parcel_counter: 'Counter' };
export function loadSettings() {
  try { return { music: 3, world: 4, detail: 3, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { music: 3, world: 4, detail: 3 }; }
}
export class UI {
  constructor(onChange) {
    this.s = loadSettings();
    this.onChange = onChange;
    this.pause = document.getElementById('pause');
    const card = document.createElement('div'); card.className = 'card';
    for (const k of ['music', 'world', 'detail']) {
      const c = document.createElement('div'); c.className = 'ctl';
      c.innerHTML = `<svg class="icon" viewBox="0 0 42 42">${ICONS[k]}</svg><div class="dots"></div>`;
      const dots = c.querySelector('.dots');
      for (let i = 1; i <= 5; i++) {
        const d = document.createElement('div'); d.className = 'dot';
        d.addEventListener('click', (e) => { e.stopPropagation(); this.s[k] = this.s[k] === i && i === 1 ? 0 : i; this.save(); this.render(); this.onChange(this.s); });
        dots.appendChild(d);
      }
      card.appendChild(c);
    }
    card.addEventListener('click', (e) => e.stopPropagation());
    this.pause.appendChild(card);
    this.render();
    this.whisperEl = document.getElementById('whisper');
    this.promptEl = document.createElement('div');
    this.promptEl.style.cssText = 'position:fixed;left:50%;top:62%;transform:translateX(-50%);opacity:0;transition:opacity .5s;pointer-events:none';
    this.promptEl.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40" style="stroke:#f3ead6;fill:rgba(20,20,20,0.15);stroke-width:2;filter:drop-shadow(0 1px 5px rgba(0,0,0,.5))"><rect x="5" y="5" width="30" height="30" rx="6"/><path d="M16 27V13h9M16 20h7" fill="none"/></svg><span class="pw" style="display:block;text-align:center;margin-top:4px;font:500 13px/1 Georgia,serif;letter-spacing:.12em;text-transform:uppercase;color:#f3ead6;text-shadow:0 1px 5px rgba(0,0,0,.7);white-space:nowrap"></span>';
    this.promptWord = this.promptEl.querySelector('.pw');
    document.body.appendChild(this.promptEl);
  }
  render() {
    [...this.pause.querySelectorAll('.ctl')].forEach((c, i) => {
      const k = ['music', 'world', 'detail'][i];
      [...c.querySelectorAll('.dot')].forEach((d, j) => d.classList.toggle('on', j < this.s[k]));
    });
  }
  save() { localStorage.setItem(KEY, JSON.stringify(this.s)); }
  showPause(on) { this.pause.classList.toggle('hidden', !on); }
  // what F would do, as one quiet word under the key (on: an action name from main.js, or false)
  prompt(on) {
    if (on === this._pr) return; this._pr = on;
    this.promptEl.style.opacity = on ? '0.85' : '0';
    if (on) this.promptWord.textContent = PROMPT_WORDS[on] ?? '';
  }
  // whisper: 'move' (WASD keys) or 'look' (mouse)
  whisper(kind) {
    const svg = kind === 'move'
      ? '<svg viewBox="0 0 120 60"><rect x="46" y="4" width="26" height="24" rx="4"/><rect x="16" y="32" width="26" height="24" rx="4"/><rect x="46" y="32" width="26" height="24" rx="4"/><rect x="76" y="32" width="26" height="24" rx="4"/><path d="M59 11v10M55 15l4-4 4 4"/></svg>'
      : '<svg viewBox="0 0 120 60"><rect x="44" y="6" width="32" height="48" rx="16"/><path d="M60 6v16"/><path d="M28 30h-12M20 26l-4 4 4 4M92 30h12M100 26l4 4-4 4"/></svg>';
    if (!kind) { this.whisperEl.classList.remove('on'); return; }
    this.whisperEl.innerHTML = svg; this.whisperEl.classList.add('on');
  }
}
