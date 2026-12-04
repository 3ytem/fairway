import { strokeGlyph } from '../world/glyphs.js';
import { KINDS } from '../world/delivery.js';

// The Parcel House counter: three parcels laid out on the boards. Each shows only its tag (the glyph of the
// waystone it is for - find it on your map), what kind it is, and the threads it pays. Click one to take it.
// F or Escape: leave them.
const CSS = `
.ct{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;flex-direction:column;gap:26px;background:radial-gradient(ellipse at center,rgba(14,10,6,.3),rgba(6,4,2,.8) 75%);font-family:Georgia,serif;color:#f1e6cf;user-select:none}
.ct.on{display:flex;animation:ctIn .5s ease}
@keyframes ctIn{from{opacity:0}to{opacity:1}}
.ct-row{display:flex;gap:56px}
.ct-c{display:flex;flex-direction:column;align-items:center;gap:8px;cursor:pointer;opacity:.6;transition:opacity .25s,transform .25s}
.ct-c:hover{opacity:1;transform:translateY(-3px)}
.ct-c .k{font-size:13px;letter-spacing:.25em;text-transform:lowercase}
.ct-c .p{font-size:12px;opacity:.6;letter-spacing:.1em}
.ct .tip{font-size:12px;font-style:italic;opacity:.5;letter-spacing:.06em}
`;
const KDESC = { letters: 'light: run and jump with them', parcel: 'an ordinary parcel', fragile: 'falls, drops and blows crack it', heavy: 'slow: no running, no jumping', urgent: 'a sand-glass runs: be quick' };
export class Counter {
  constructor(delivery) {
    this.D = delivery; this.open = false;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'ct';
    this.el.innerHTML = '<div class="ct-row"></div><div class="tip">the glyph on a tag is the waystone it is for — find it on your map</div>';
    document.body.appendChild(this.el);
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
  }
  show() {
    this.open = true; this.el.classList.add('on');
    const row = this.el.querySelector('.ct-row'); row.innerHTML = '';
    this.D.contracts().forEach((o, i) => {
      const c = document.createElement('div'); c.className = 'ct-c';
      const cv = document.createElement('canvas'); cv.width = cv.height = 160; cv.style.cssText = 'width:96px;height:96px';
      const g = cv.getContext('2d');
      // the tag: a paper square with the glyph in red ink
      g.fillStyle = '#e8d7b4'; g.translate(80, 80); g.rotate((i - 1) * 0.08); g.fillRect(-56, -56, 112, 112); g.strokeStyle = '#6e1f16'; g.lineWidth = 2; g.strokeRect(-50, -50, 100, 100);
      strokeGlyph(g, this.D.posts[o.dest].glyph, 0, 0, 76, 0.08);
      const k = document.createElement('div'); k.className = 'k'; k.textContent = KINDS[o.kind].name;
      const p = document.createElement('div'); p.className = 'p'; p.textContent = `${o.pay} threads${o.limit ? ` · ${Math.round(o.limit)} s` : ''}`;
      c.append(cv, k, p);
      c.onmouseenter = () => { this.el.querySelector('.tip').textContent = KDESC[o.kind]; };
      c.onclick = () => { this.D.accept(i); this.close(); };
      row.appendChild(c);
    });
    this.onOpen?.();
  }
  close() { if (!this.open) return; this.open = false; this.el.classList.remove('on'); this.onClose?.(); }
}
