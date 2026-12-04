import { RUNES, drawGlyph, slotsFor } from '../player/runes.js';
import { PALETTE, PATTERNS, patternSwatch } from '../player/wardrobe.js';

// The tailor's table: a page over the game (the mouse is free) with the worn cloak drawn on the left and its
// slots on it, and the runes on the right. Pick a rune, then a slot, and it is sewn in; click a sewn slot to
// unpick it. F, Escape or "Done" puts it away.
const CSS = `
.tl{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(14,10,6,.35),rgba(6,4,2,.82) 75%);font-family:Georgia,serif;color:#f1e6cf;user-select:none}
.tl.on{display:flex;animation:tlIn .5s ease}
@keyframes tlIn{from{opacity:0}to{opacity:1}}
.tl-box{display:grid;grid-template-columns:330px 300px;gap:40px;align-items:center}
.tl h2{display:none}
.tl .sub{font-size:12px;letter-spacing:.25em;opacity:.45;text-align:center;margin-bottom:6px;text-transform:lowercase}
.tl-cloak{position:relative;width:330px;height:380px;opacity:.95}
.tl-slot{position:absolute;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;border:1px solid rgba(241,230,207,.35);background:rgba(0,0,0,.18);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform .2s,box-shadow .2s,border-color .2s}
.tl-slot:hover{transform:scale(1.1);box-shadow:0 0 16px rgba(255,220,160,.35);border-color:rgba(241,230,207,.8)}
.tl-slot.full{border-color:rgba(241,230,207,.7)}
.tl-slot span{display:none}
.tl-runes{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;align-content:center;justify-items:center}
.tl-rune{opacity:.45;cursor:pointer;transition:opacity .25s,transform .25s}
.tl-rune:hover{opacity:.85;transform:translateY(-2px)}
.tl-rune.held{opacity:1;filter:drop-shadow(0 0 8px rgba(255,220,160,.6))}
.tl-rune div{display:none}
.tl-foot{grid-column:1/3;display:flex;justify-content:center;align-items:center;font-size:13px;font-style:italic;letter-spacing:.05em;opacity:.7;min-height:18px}
.tl button{display:none}
.tl-tabs{grid-column:1/3;display:flex;justify-content:center;gap:28px;font-size:13px;letter-spacing:.3em;text-transform:lowercase;margin-bottom:4px}
.tl-tabs span{cursor:pointer;opacity:.4;transition:opacity .25s}.tl-tabs span:hover{opacity:.75}.tl-tabs span.on{opacity:1}
.tl-tabs .th{cursor:default;opacity:.55;letter-spacing:.1em;font-style:italic}
.tl-ward{grid-column:1/3;display:none;flex-direction:column;align-items:center;gap:14px}
.tl.ward .tl-ward{display:flex}.tl.ward .tl-cloak,.tl.ward .tl-runes,.tl.ward .sub{display:none}
.tl-wrow{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:760px}
.tl-wrow .lab{font-size:11px;letter-spacing:.3em;opacity:.45;width:70px;text-align:right;margin-right:10px}
.tl-dot{width:18px;height:18px;border-radius:50%;cursor:pointer;opacity:.55;transition:transform .2s,opacity .2s;box-shadow:0 0 0 1px rgba(0,0,0,.35)}
.tl-dot:hover{opacity:.9;transform:scale(1.15)}.tl-dot.on{opacity:1;box-shadow:0 0 0 2px #f1e6cf,0 0 10px rgba(255,230,180,.5)}
.tl-pat{position:relative;cursor:pointer;opacity:.55;transition:opacity .2s,transform .2s}.tl-pat:hover{opacity:.9;transform:translateY(-2px)}
.tl-pat.on{opacity:1;filter:drop-shadow(0 0 6px rgba(255,230,180,.6))}.tl-pat.locked{opacity:.3}
.tl-pat canvas{width:42px;height:42px;border-radius:4px;display:block}
.tl-pat i{position:absolute;bottom:-14px;left:0;right:0;text-align:center;font-size:10px;font-style:normal;opacity:.8}
.tl-who span{cursor:pointer;font-size:13px;letter-spacing:.2em;opacity:.4;margin:0 10px}.tl-who span.on{opacity:1}
`;
export class Tailor {
  constructor(hero, runes) {
    this.hero = hero; this.runes = runes; this.open = false; this.held = null;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'tl';
    this.el.innerHTML = `<div class="tl-box"><div class="tl-tabs"><span data-m="runes" class="on">runes</span><span data-m="colours">colours</span><span class="th"></span></div><div class="tl-ward"></div><div><h2>The Tailor</h2><div class="sub"></div><div class="tl-cloak"><canvas width="330" height="380"></canvas></div></div>
      <div><h2>Runes</h2><div class="sub">Pick a rune, then a place on the cloak. Click a sewn rune to unpick it.</div><div class="tl-runes"></div></div>
      <div class="tl-foot"><span class="msg"></span><button>Done</button></div></div>`;
    document.body.appendChild(this.el);
    this.el.querySelector('button').onclick = () => this.close();
    this.mode = 'runes'; this.who = null;
    for (const t of this.el.querySelectorAll('.tl-tabs span[data-m]')) t.onclick = () => { this.mode = t.dataset.m; this.render(); };
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
    const list = this.el.querySelector('.tl-runes');
    for (const [id, r] of Object.entries(RUNES)) {
      const d = document.createElement('div'); d.className = 'tl-rune'; d.dataset.id = id;
      const c = drawGlyph(id, 44, r.color); c.style.flex = '0 0 44px';
      const t = document.createElement('div'); t.innerHTML = `<b>${r.name}</b><small>${r.desc}</small>`;
      d.append(c, t); d.onclick = () => { this.held = this.held === id ? null : id; this.render(); };
      d.onmouseenter = () => this.msg(`${r.name} — ${r.desc}`);
      list.appendChild(d);
    }
  }
  show() { this.open = true; this.held = null; this.el.classList.add('on'); this.render(); this.onOpen?.(); }
  close() { if (!this.open) return; this.open = false; this.el.classList.remove('on'); this.onClose?.(); }
  render() {
    this.el.classList.toggle('ward', this.mode === 'colours');
    for (const t of this.el.querySelectorAll('.tl-tabs span[data-m]')) t.classList.toggle('on', t.dataset.m === this.mode);
    const W = this.hero.wardrobe;
    this.el.querySelector('.th').textContent = W ? `${W.threads()} threads` : '';
    if (this.mode === 'colours' && W) { this.renderWard(W); return; }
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
      el.onmouseenter = () => this.msg(s.label.toLowerCase() + (on[s.id] ? ' — ' + RUNES[on[s.id]].name + ' (click to unpick)' : this.held ? ' — sew ' + RUNES[this.held].name + ' here' : ''));
      el.onclick = () => {
        if (this.held) { this.runes.sew(s.id, this.held); this.onSew?.(this.held); this.msg(`${RUNES[this.held].name} sewn into the ${s.label.toLowerCase()}.`); this.held = null; }
        else if (on[s.id]) { this.msg(`${RUNES[on[s.id]].name} unpicked.`); this.runes.sew(s.id, null); this.onSew?.(null); }
        this.render();
      };
      box.appendChild(el);
    }
  }
  msg(t) { this.el.querySelector('.msg').textContent = t; }
  // the colours side: the cloak you wear or the robe; its colour, trim, a pattern woven over it, the pattern's thread, its size
  renderWard(W) {
    const box = this.el.querySelector('.tl-ward'); box.innerHTML = '';
    const cloak = this.hero.cloak, hasCloak = cloak !== 'none' && W.style[cloak];
    if (!this.who || (this.who !== 'robe' && !hasCloak)) this.who = hasCloak ? cloak : 'robe';
    const who = this.who, S = W.style[who];
    const row = (label) => { const r = document.createElement('div'); r.className = 'tl-wrow'; const l = document.createElement('span'); l.className = 'lab'; l.textContent = label; r.appendChild(l); box.appendChild(r); return r; };
    const whoRow = document.createElement('div'); whoRow.className = 'tl-who';
    for (const k of [hasCloak ? cloak : null, 'robe'].filter(Boolean)) { const sp = document.createElement('span'); sp.textContent = k === 'robe' ? 'the coat' : `the ${({ capelet: 'capelet', cloak: 'long cloak', mantle: 'mantle', grand: 'grand cloak' })[k]}`; sp.className = k === who ? 'on' : ''; sp.onclick = () => { this.who = k; this.render(); }; whoRow.appendChild(sp); }
    box.appendChild(whoRow);
    const dots = (r, key) => { for (const [name, hex] of Object.entries(PALETTE)) { const d = document.createElement('div'); d.className = 'tl-dot' + (S[key] === name ? ' on' : ''); d.style.background = hex; d.onmouseenter = () => this.msg(name); d.onclick = () => { W.set(who, key, name); this.onSew?.(); this.render(); }; r.appendChild(d); } };
    dots(row('colour'), 'color');
    dots(row('trim'), 'trim');
    if (who !== 'robe') {
      const pr = row('pattern');
      for (const P of PATTERNS) {
        const d = document.createElement('div'); const locked = !W.unlocked.has(P.id);
        d.className = 'tl-pat' + (S.pattern === P.id ? ' on' : '') + (locked ? ' locked' : '');
        d.appendChild(patternSwatch(P.id, PALETTE[S.patCol], PALETTE[S.color], 56));
        if (locked) { const i = document.createElement('i'); i.textContent = P.cost; d.appendChild(i); }
        d.onmouseenter = () => this.msg(locked ? `${P.name} — ${P.cost} threads to learn (you have ${W.threads()})` : P.name);
        d.onclick = () => { if (locked && !W.unlock(P.id)) { this.msg(`${P.name} needs ${P.cost} threads — deliver more parcels`); return; } W.set(who, 'pattern', P.id); this.onSew?.(); this.render(); };
        pr.appendChild(d);
      }
      dots(row('thread'), 'patCol');
      const sz = row('size');
      for (const [lab, v] of [['fine', 0.08], ['middling', 0.12], ['bold', 0.2]]) { const sp = document.createElement('span'); sp.textContent = lab; sp.style.cssText = `cursor:pointer;font-size:12px;letter-spacing:.15em;margin:0 8px;opacity:${Math.abs((S.scale || 0.12) - v) < 1e-3 ? 1 : 0.4}`; sp.onclick = () => { W.set(who, 'scale', v); this.render(); }; sz.appendChild(sp); }
    }
  }
}
