import { FORMS, ELEMENTS, MODS, spellName, spellCost, drawSpellIcon } from '../magic/spells.js';

// The spellbook (B): four pages, one per slot. On a page you choose the form, the element and up to two
// modifiers, and the spell is written there; its name and its cost follow from what you chose. 1-4 picks the
// slot to cast from; the right mouse button casts. B, Escape or "Close" puts it away.
// Also the slot bar: four sigils and the mana under the middle of the screen, shown while you are casting.
const CSS = `
.sb{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(14,10,24,.6),rgba(6,4,12,.88));font-family:Georgia,serif;color:#efe6d4}
.sb.on{display:flex}
.sb-box{width:min(1020px,95vw);background:linear-gradient(#2b2236,#1b1524);border:1px solid #7e6a9e;border-radius:12px;box-shadow:0 10px 50px rgba(0,0,0,.7),0 0 60px rgba(150,110,255,.12) inset;padding:22px 26px;display:grid;grid-template-columns:250px 1fr;gap:26px}
.sb h2{margin:0 0 4px;font-weight:normal;letter-spacing:.07em;color:#d9c4ff}
.sb h3{margin:14px 0 8px;font-weight:normal;font-size:14px;letter-spacing:.12em;text-transform:uppercase;color:#bfa8e8;opacity:.85}
.sb .sub{font-size:13px;opacity:.72;margin-bottom:10px}
.sb-pages{display:flex;flex-direction:column;gap:10px}
.sb-page{display:flex;gap:10px;align-items:center;padding:8px 10px;border:1px solid rgba(180,150,255,.25);border-radius:9px;cursor:pointer;background:rgba(0,0,0,.2);transition:background .15s,box-shadow .15s}
.sb-page:hover{background:rgba(200,170,255,.07)}
.sb-page.on{border-color:#c9a8ff;box-shadow:0 0 16px rgba(170,130,255,.35);background:rgba(200,170,255,.1)}
.sb-page b{display:block;font-weight:normal;color:#f2e6ff;font-size:14px}
.sb-page small{opacity:.7;font-size:12px}
.sb-page .k{font-size:12px;opacity:.6;width:14px}
.sb-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.sb-opt{padding:8px 10px;border:1px solid rgba(180,150,255,.22);border-radius:8px;cursor:pointer;background:rgba(0,0,0,.18);transition:all .15s;display:flex;gap:9px;align-items:center}
.sb-opt:hover{background:rgba(200,170,255,.08)}
.sb-opt.on{border-color:var(--c,#c9a8ff);box-shadow:0 0 14px color-mix(in srgb,var(--c,#c9a8ff) 45%,transparent);background:color-mix(in srgb,var(--c,#c9a8ff) 12%,transparent)}
.sb-opt b{display:block;font-weight:normal;font-size:14px;color:#f4ecff}
.sb-opt small{font-size:11.5px;opacity:.72;line-height:1.3;display:block}
.sb-opt i{width:12px;height:12px;border-radius:50%;flex:0 0 12px;background:var(--c);box-shadow:0 0 10px var(--c)}
.sb-name{display:flex;align-items:center;gap:16px;margin-top:16px;padding-top:14px;border-top:1px solid rgba(180,150,255,.2)}
.sb-name .n{font-size:22px;color:#fff;letter-spacing:.03em}
.sb-name .c{font-size:13px;opacity:.75}
.sb-foot{grid-column:1/3;display:flex;justify-content:space-between;align-items:center;font-size:13px;opacity:.9}
.sb button{font-family:inherit;font-size:15px;background:#6b55a0;color:#fff;border:0;border-radius:6px;padding:8px 18px;cursor:pointer}
.sbar{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:7px;z-index:30;pointer-events:none;opacity:0;transition:opacity .5s}
.sbar.on{opacity:1}
.aimdot{position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 6px rgba(200,170,255,.9),0 0 0 1px rgba(0,0,0,.35);z-index:30;pointer-events:none;opacity:0;transition:opacity .3s}
.aimdot.on{opacity:1}
.sbar .slots{display:flex;gap:10px}
.sbar .sl{position:relative;width:52px;height:52px;border-radius:50%;background:rgba(10,8,18,.45);border:1px solid rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;transition:transform .2s,border-color .2s}
.sbar .sl.on{transform:scale(1.14);border-color:rgba(255,255,255,.75);box-shadow:0 0 18px rgba(200,170,255,.45)}
.sbar .sl canvas{width:44px;height:44px}
.sbar .sl .cd{position:absolute;inset:0;border-radius:50%;background:conic-gradient(rgba(0,0,0,.6) var(--p,0%),transparent 0)}
.sbar .sl .k{position:absolute;bottom:-14px;font:11px Georgia,serif;color:rgba(255,255,255,.7)}
.sbar .nm{font:13px Georgia,serif;color:#f4ecff;text-shadow:0 1px 6px #000;letter-spacing:.04em;margin-top:8px}
.sbar .mana{width:230px;height:4px;border-radius:2px;background:rgba(0,0,0,.35);overflow:hidden}
.sbar .mana div{height:100%;background:linear-gradient(90deg,#7a5cff,#c9a8ff,#8fd8ff);box-shadow:0 0 8px #a98bff}
`;
export class Spellbook {
  constructor(magic) {
    this.M = magic; this.open = false; this.page = 0;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'sb';
    this.el.innerHTML = `<div class="sb-box"><div><h2>Spellbook</h2><div class="sub">Four pages. 1-4 picks one; the right mouse button casts it.</div><div class="sb-pages"></div></div>
      <div><h2 class="pt"></h2><div class="sub">Write the spell: a form, an element, and up to two ways to bend it.</div>
        <h3>Form</h3><div class="sb-grid f"></div><h3>Element</h3><div class="sb-grid e"></div><h3>Modifiers <span style="opacity:.6;text-transform:none;letter-spacing:0">(up to two)</span></h3><div class="sb-grid m"></div>
        <div class="sb-name"><canvas width="64" height="64"></canvas><div><div class="n"></div><div class="c"></div></div></div></div>
      <div class="sb-foot"><span class="msg">Every combination works. Try a Seeking Storm Bolt, a Split Fire Call, a Greater Void Nova...</span><button>Close</button></div></div>`;
    document.body.appendChild(this.el);
    this.el.querySelector('button').onclick = () => this.close();
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    const opt = (box, key, id, def, color) => {
      const d = document.createElement('div'); d.className = 'sb-opt'; d.dataset.k = key; d.dataset.id = id;
      if (color) d.style.setProperty('--c', color);
      d.innerHTML = `${color ? '<i></i>' : ''}<div><b>${def.name}</b><small>${def.desc || ''}</small></div>`;
      d.onclick = () => this.pick(key, id);
      box.appendChild(d);
    };
    for (const [id, f] of Object.entries(FORMS)) opt(this.el.querySelector('.f'), 'form', id, f);
    for (const [id, e] of Object.entries(ELEMENTS)) opt(this.el.querySelector('.e'), 'element', id, { name: e.name, desc: { fire: 'Bursts in flame, embers and smoke.', frost: 'Shatters into shards; ice spikes burst from the ground.', storm: 'Lightning out of the sky, arcs over the ground.', sand: 'Tears the ground open: craters and geysers of sand.', void: 'Drags everything in, then bursts.', light: 'Pillars of sunlight; rays and sparks.' }[id] }, e.ui);
    for (const [id, m] of Object.entries(MODS)) opt(this.el.querySelector('.m'), 'mod', id, m);
    // the slot bar
    this.bar = document.createElement('div'); this.bar.className = 'sbar';
    this.bar.innerHTML = '<div class="slots"></div><div class="nm"></div><div class="mana"><div></div></div>';
    document.body.appendChild(this.bar);
    this.dot = document.createElement('div'); this.dot.className = 'aimdot'; document.body.appendChild(this.dot);
    this.renderBar();
  }
  show() { this.open = true; this.page = this.M.slot; this.el.classList.add('on'); this.render(); this.onOpen?.(); }
  close() { if (!this.open) return; this.open = false; this.el.classList.remove('on'); this.M.save(); this.renderBar(); this.onClose?.(); }
  toggle() { if (this.open) this.close(); else this.show(); }
  pick(key, id) {
    const s = this.M.book[this.page];
    if (key === 'form') s.form = id;
    else if (key === 'element') s.element = id;
    else { const m = s.mods || (s.mods = []); const i = m.indexOf(id); if (i >= 0) m.splice(i, 1); else { m.push(id); if (m.length > 2) m.shift(); } }
    this.M.save(); this.render(); this.renderBar(); this.onPick?.();
  }
  render() {
    const pages = this.el.querySelector('.sb-pages'); pages.innerHTML = '';
    this.M.book.forEach((s, i) => {
      const d = document.createElement('div'); d.className = 'sb-page' + (i === this.page ? ' on' : '');
      const c = drawSpellIcon(s, 44); c.style.flex = '0 0 44px';
      const t = document.createElement('div'); t.innerHTML = `<b>${spellName(s)}</b><small>${spellCost(s)} mana</small>`;
      const k = document.createElement('span'); k.className = 'k'; k.textContent = i + 1;
      d.append(k, c, t); d.onclick = () => { this.page = i; this.M.slot = i; this.render(); this.renderBar(); };
      pages.appendChild(d);
    });
    const s = this.M.book[this.page];
    this.el.querySelector('.pt').textContent = `Page ${this.page + 1}`;
    for (const o of this.el.querySelectorAll('.sb-opt')) {
      const k = o.dataset.k, id = o.dataset.id;
      o.classList.toggle('on', k === 'form' ? s.form === id : k === 'element' ? s.element === id : (s.mods || []).includes(id));
    }
    const nc = this.el.querySelector('.sb-name canvas'), g = nc.getContext('2d'); g.clearRect(0, 0, 64, 64); g.drawImage(drawSpellIcon(s, 64), 0, 0);
    this.el.querySelector('.sb-name .n').textContent = spellName(s);
    this.el.querySelector('.sb-name .c').textContent = `${spellCost(s)} mana · ${FORMS[s.form].desc}`;
  }
  renderBar() {
    const box = this.bar.querySelector('.slots'); box.innerHTML = '';
    this.M.book.forEach((s, i) => {
      const d = document.createElement('div'); d.className = 'sl';
      d.appendChild(drawSpellIcon(s, 88)); const cd = document.createElement('div'); cd.className = 'cd'; d.appendChild(cd);
      const k = document.createElement('span'); k.className = 'k'; k.textContent = i + 1; d.appendChild(k);
      box.appendChild(d);
    });
    this.lastSlot = -1;
  }
  // each frame: which slot is up, the cooldowns, the mana; shown while casting or just after
  update() {
    const M = this.M, show = M.showT > 0 || M.charging || M.channel || M.mana < M.maxMana - 0.5;
    this.bar.classList.toggle('on', !!show && !this.open); this.dot.classList.toggle('on', !!show && !this.open);
    if (!show) return;
    const sl = this.bar.querySelectorAll('.sl');
    sl.forEach((d, i) => { d.classList.toggle('on', i === M.slot); const cdMax = FORMS[M.book[i].form].cd || 1; d.querySelector('.cd').style.setProperty('--p', `${Math.round(100 * Math.min(1, M.cd[i] / cdMax))}%`); });
    const nm = M.hintT > 0 ? M.hint : spellName(M.book[M.slot]);
    if (this.lastName !== nm) { this.lastName = nm; this.bar.querySelector('.nm').textContent = nm; }
    this.bar.querySelector('.mana div').style.width = `${(100 * M.mana / M.maxMana).toFixed(1)}%`;
  }
}
