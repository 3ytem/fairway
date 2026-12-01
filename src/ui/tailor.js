import { RUNES, drawGlyph, slotsFor } from '../player/runes.js';

// The tailor's table: a page over the game (the mouse is free) with the worn cloak drawn on the left and its
// slots on it, and the runes on the right. Pick a rune, then a slot, and it is sewn in; click a sewn slot to
// unpick it. F, Escape or "Done" puts it away.
const CSS = `
.tl{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(20,14,8,.55),rgba(10,7,4,.85));font-family:Georgia,serif;color:#f1e6cf}
.tl.on{display:flex}
.tl-box{width:min(980px,94vw);background:linear-gradient(#3a2a1b,#2a1d12);border:1px solid #8a6a3e;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.6);padding:22px 26px;display:grid;grid-template-columns:330px 1fr;gap:26px}
.tl h2{margin:0 0 4px;font-weight:normal;letter-spacing:.06em;color:#e8c98a}
.tl .sub{font-size:13px;opacity:.75;margin-bottom:14px}
.tl-cloak{position:relative;width:330px;height:380px}
.tl-slot{position:absolute;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;border:2px dashed #c9a463;background:rgba(0,0,0,.25);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform .15s,box-shadow .15s}
.tl-slot:hover{transform:scale(1.08);box-shadow:0 0 14px rgba(255,210,140,.45)}
.tl-slot.full{border-style:solid}
.tl-slot span{position:absolute;top:68px;font-size:11px;white-space:nowrap;opacity:.8}
.tl-runes{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;align-content:start}
.tl-rune{display:flex;gap:10px;align-items:center;padding:8px 10px;border:1px solid rgba(201,164,99,.35);border-radius:8px;cursor:pointer;background:rgba(0,0,0,.18)}
.tl-rune:hover{background:rgba(255,220,160,.08)}
.tl-rune.held{border-color:#ffd38a;box-shadow:0 0 12px rgba(255,200,120,.35);background:rgba(255,220,160,.12)}
.tl-rune b{display:block;font-weight:normal;color:#ffe2a8}
.tl-rune small{font-size:12px;opacity:.8;line-height:1.3}
.tl-foot{grid-column:1/3;display:flex;justify-content:space-between;align-items:center;font-size:13px;opacity:.9}
.tl button{font-family:inherit;font-size:15px;background:#8a6a3e;color:#fff6e4;border:0;border-radius:6px;padding:8px 18px;cursor:pointer}
`;
export class Tailor {
  constructor(hero, runes) {
    this.hero = hero; this.runes = runes; this.open = false; this.held = null;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'tl';
    this.el.innerHTML = `<div class="tl-box"><div><h2>The Tailor</h2><div class="sub"></div><div class="tl-cloak"><canvas width="330" height="380"></canvas></div></div>
      <div><h2>Runes</h2><div class="sub">Pick a rune, then a place on the cloak. Click a sewn rune to unpick it.</div><div class="tl-runes"></div></div>
      <div class="tl-foot"><span class="msg"></span><button>Done</button></div></div>`;
    document.body.appendChild(this.el);
    this.el.querySelector('button').onclick = () => this.close();
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
    const list = this.el.querySelector('.tl-runes');
    for (const [id, r] of Object.entries(RUNES)) {
      const d = document.createElement('div'); d.className = 'tl-rune'; d.dataset.id = id;
      const c = drawGlyph(id, 44, r.color); c.style.flex = '0 0 44px';
      const t = document.createElement('div'); t.innerHTML = `<b>${r.name}</b><small>${r.desc}</small>`;
      d.append(c, t); d.onclick = () => { this.held = this.held === id ? null : id; this.render(); };
      list.appendChild(d);
    }
  }
  show() { this.open = true; this.held = null; this.el.classList.add('on'); this.render(); this.onOpen?.(); }
  close() { if (!this.open) return; this.open = false; this.el.classList.remove('on'); this.onClose?.(); }
  render() {
    const cloak = this.hero.cloak, slots = slotsFor(cloak), on = this.runes.on(cloak);
    this.el.querySelector('.sub').textContent = cloak === 'none' ? 'Wear a cloak (the stands nearby) and I will sew runes into it.' : `Your ${({ capelet: 'capelet', cloak: 'long cloak', mantle: 'mantle', grand: 'grand cloak' })[cloak] || cloak}: ${slots.length} places for runes.`;
    for (const d of this.el.querySelectorAll('.tl-rune')) d.classList.toggle('held', d.dataset.id === this.held);
    // the cloak, drawn plainly, and its slots
    const box = this.el.querySelector('.tl-cloak'), cv = box.querySelector('canvas'), g = cv.getContext('2d');
    g.clearRect(0, 0, 330, 380);
    if (cloak !== 'none') {
      const long = cloak === 'cloak' || cloak === 'grand', hem = long ? 360 : cloak === 'mantle' ? 250 : 170;
      g.fillStyle = getComputedStyle(document.body).getPropertyValue('--x') || '#7d3a2a';
      g.fillStyle = { capelet: '#3b5a63', cloak: '#8a2a1e', mantle: '#b78a42', grand: '#c9c3b6' }[cloak] || '#777';
      g.beginPath(); g.moveTo(130, 40); g.quadraticCurveTo(165, 25, 200, 40); g.quadraticCurveTo(275, 70, 285, 130);
      g.lineTo(300, hem); g.quadraticCurveTo(165, hem + 18, 30, hem); g.lineTo(45, 130); g.quadraticCurveTo(55, 70, 130, 40); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; for (const x of [110, 165, 220]) { g.beginPath(); g.moveTo(x, 90); g.lineTo(x + (x - 165) * 0.3, hem - 5); g.stroke(); }
    }
    for (const el of box.querySelectorAll('.tl-slot')) el.remove();
    const pos = { back: [165, 270], left: [262, 175], right: [68, 175] };
    for (const s of slots) {
      const [x, y] = s.id === 'back' ? pos.back : cloak === 'cloak' || cloak === 'grand' ? pos[s.id] : [s.id === 'left' ? 250 : 80, 95];
      const el = document.createElement('div'); el.className = 'tl-slot' + (on[s.id] ? ' full' : ''); el.style.left = x + 'px'; el.style.top = y + 'px';
      if (on[s.id]) el.appendChild(drawGlyph(on[s.id], 52, RUNES[on[s.id]].color));
      const lab = document.createElement('span'); lab.textContent = s.label + (on[s.id] ? ' - ' + RUNES[on[s.id]].name : ''); el.appendChild(lab);
      el.onclick = () => {
        if (this.held) { this.runes.sew(s.id, this.held); this.onSew?.(this.held); this.msg(`${RUNES[this.held].name} sewn into the ${s.label.toLowerCase()}.`); this.held = null; }
        else if (on[s.id]) { this.msg(`${RUNES[on[s.id]].name} unpicked.`); this.runes.sew(s.id, null); this.onSew?.(null); }
        this.render();
      };
      box.appendChild(el);
    }
  }
  msg(t) { this.el.querySelector('.msg').textContent = t; }
}
