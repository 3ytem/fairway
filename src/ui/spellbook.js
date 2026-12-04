import { FORMS, ELEMENTS, MODS, spellName, spellCost, drawSpellIcon, drawModIcon } from '../magic/spells.js';

// The spellbook (B), drawn like the rest of the game: almost nothing. The world dims; four page marks at the
// top; the spell on this page large in the middle with its name; under it three rows of marks - the forms, the
// elements, the ways to bend it - and a single line telling what a mark is while the pointer is on it.
// 1-4 picks the page to cast from, the right mouse button casts. B or Escape puts it away.
// Also the slot bar: four small sigils and a thread of mana low on the screen, only while casting.
const CSS = `
.sb{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;flex-direction:column;gap:22px;background:radial-gradient(ellipse at center,rgba(8,6,14,.35),rgba(4,3,8,.82) 75%);font-family:Georgia,serif;color:#efe6d4;user-select:none}
.sb.on{display:flex;animation:sbIn .5s ease}
@keyframes sbIn{from{opacity:0}to{opacity:1}}
.sb-pages{display:flex;gap:26px;margin-bottom:6px}
.sb-pg{opacity:.35;cursor:pointer;transition:opacity .3s,transform .3s}
.sb-pg:hover{opacity:.7}.sb-pg.on{opacity:1;transform:scale(1.15)}
.sb-main{display:flex;flex-direction:column;align-items:center;gap:6px;margin-bottom:10px}
.sb-main .n{font-size:24px;letter-spacing:.08em;font-weight:normal;text-shadow:0 0 18px rgba(200,170,255,.35)}
.sb-main .c{font-size:12px;letter-spacing:.3em;opacity:.45;text-transform:lowercase}
.sb-row{display:flex;gap:18px;align-items:center}
.sb-opt{position:relative;width:46px;height:46px;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:.38;transition:opacity .25s,transform .25s}
.sb-opt:hover{opacity:.8;transform:translateY(-2px)}
.sb-opt.on{opacity:1}
.sb-opt.on::after{content:'';position:absolute;bottom:-7px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%;background:#efe6d4;box-shadow:0 0 6px #efe6d4}
.sb-dot{width:16px;height:16px;border-radius:50%;background:var(--c);box-shadow:0 0 14px var(--c),0 0 4px var(--c)}
.sb-tip{height:18px;font-size:13px;letter-spacing:.06em;opacity:.65;margin-top:8px;font-style:italic}
.sbar{position:fixed;left:50%;bottom:30px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:9px;z-index:30;pointer-events:none;opacity:0;transition:opacity .8s}
.sbar.on{opacity:1}
.sbar .slots{display:flex;gap:16px;align-items:center}
.sbar .sl{position:relative;opacity:.4;transition:opacity .3s,transform .3s}
.sbar .sl.on{opacity:1;transform:scale(1.25)}
.sbar .sl canvas{width:30px;height:30px;display:block}
.sbar .sl .cd{position:absolute;left:0;right:0;bottom:-6px;height:2px;background:rgba(255,255,255,.7);transform-origin:left;transform:scaleX(var(--p,0))}
.sbar .nm{font:12px Georgia,serif;color:#f4ecff;letter-spacing:.12em;text-shadow:0 1px 6px #000;opacity:.8}
.sbar .mana{width:140px;height:2px;background:rgba(255,255,255,.12)}
.sbar .mana div{height:100%;background:#d9c8ff;box-shadow:0 0 6px #b79bff}
.aimdot{position:fixed;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:rgba(255,255,255,.9);box-shadow:0 0 6px rgba(220,200,255,.9);z-index:30;pointer-events:none;opacity:0;transition:opacity .3s}
.aimdot.on{opacity:1}
`;
export class Spellbook {
  constructor(magic) {
    this.M = magic; this.open = false; this.page = 0;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'sb';
    this.el.innerHTML = `<div class="sb-pages"></div><div class="sb-main"><canvas width="96" height="96" style="width:84px;height:84px"></canvas><div class="n"></div><div class="c"></div></div>
      <div class="sb-row f"></div><div class="sb-row e"></div><div class="sb-row m"></div><div class="sb-tip"></div>`;
    document.body.appendChild(this.el);
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.tip = this.el.querySelector('.sb-tip');
    const opt = (box, key, id, title, desc, content) => {
      const d = document.createElement('div'); d.className = 'sb-opt'; d.dataset.k = key; d.dataset.id = id;
      d.appendChild(content);
      d.onmouseenter = () => { this.tip.textContent = `${title} — ${desc}`; };
      d.onmouseleave = () => { this.tip.textContent = ''; };
      d.onclick = () => this.pick(key, id);
      box.appendChild(d);
    };
    for (const [id, f] of Object.entries(FORMS)) opt(this.el.querySelector('.f'), 'form', id, f.name, f.desc, document.createElement('canvas'));
    const ED = { fire: 'flame, embers and smoke', frost: 'shards, and ice bursting from the ground', storm: 'lightning out of the sky', sand: 'the ground torn open', void: 'drags everything in, then bursts', light: 'pillars of sunlight' };
    for (const [id, e] of Object.entries(ELEMENTS)) { const dot = document.createElement('div'); dot.className = 'sb-dot'; dot.style.setProperty('--c', e.ui); opt(this.el.querySelector('.e'), 'element', id, e.name, ED[id], dot); }
    for (const [id, m] of Object.entries(MODS)) { const c = drawModIcon(id, 64); c.style.cssText = 'width:34px;height:34px'; opt(this.el.querySelector('.m'), 'mod', id, m.name, m.desc.toLowerCase(), c); }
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
      const c = drawSpellIcon(s, 64); c.className = 'sb-pg' + (i === this.page ? ' on' : ''); c.style.cssText = 'width:34px;height:34px';
      c.onclick = () => { this.page = i; this.M.slot = i; this.render(); this.renderBar(); };
      c.onmouseenter = () => { this.tip.textContent = `${i + 1} — ${spellName(s)}`; }; c.onmouseleave = () => { this.tip.textContent = ''; };
      pages.appendChild(c);
    });
    const s = this.M.book[this.page];
    for (const o of this.el.querySelectorAll('.sb-opt')) {
      const k = o.dataset.k, id = o.dataset.id;
      o.classList.toggle('on', k === 'form' ? s.form === id : k === 'element' ? s.element === id : (s.mods || []).includes(id));
      if (k === 'form') { const c = o.querySelector('canvas'), n = drawSpellIcon({ form: id, element: s.element, mods: [] }, 64); c.width = c.height = 64; c.style.cssText = 'width:40px;height:40px'; c.getContext('2d').drawImage(n, 0, 0); }
    }
    const nc = this.el.querySelector('.sb-main canvas'), g = nc.getContext('2d'); g.clearRect(0, 0, 96, 96); g.drawImage(drawSpellIcon(s, 96), 0, 0);
    this.el.querySelector('.sb-main .n').textContent = spellName(s);
    this.el.querySelector('.sb-main .c').textContent = `${spellCost(s)} mana`;
  }
  renderBar() {
    const box = this.bar.querySelector('.slots'); box.innerHTML = '';
    this.M.book.forEach((s) => { const d = document.createElement('div'); d.className = 'sl'; d.appendChild(drawSpellIcon(s, 64)); const cd = document.createElement('div'); cd.className = 'cd'; d.appendChild(cd); box.appendChild(d); });
    this.lastName = null;
  }
  // each frame: shown while casting and a little after; which slot is up, cooldowns, mana
  update() {
    const M = this.M, show = M.showT > 0 || M.charging || M.channel;
    this.bar.classList.toggle('on', !!show && !this.open); this.dot.classList.toggle('on', !!show && !this.open);
    if (!show) return;
    this.bar.querySelectorAll('.sl').forEach((d, i) => { d.classList.toggle('on', i === M.slot); const cdMax = FORMS[M.book[i].form].cd || 1; d.querySelector('.cd').style.setProperty('--p', (Math.min(1, M.cd[i] / cdMax)).toFixed(3)); });
    const nm = M.hintT > 0 ? M.hint : spellName(M.book[M.slot]);
    if (this.lastName !== nm) { this.lastName = nm; this.bar.querySelector('.nm').textContent = nm; }
    this.bar.querySelector('.mana div').style.width = `${(100 * M.mana / M.maxMana).toFixed(1)}%`;
  }
}
