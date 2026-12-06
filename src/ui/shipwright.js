import { HULLS } from '../world/airship.js';

// The shipwright at the landing stage: three hulls drawn in ink (the one you sail, the ones you could), a name, a
// line and a price under each. Click one you can afford to have it built: your ship is rebuilt overnight.
const glyph = (k) => `<svg viewBox="0 0 120 70" width="${110 * k}" height="${64 * k}">
  <ellipse cx="60" cy="22" rx="48" ry="16"/><path d="M24 24q36 10 72 0M60 6v32"/><path d="M30 38h60l-6 14H36z"/>
  <path d="M40 38l-6-12M80 38l6-12M60 38v-16"/><path d="M90 46l12-4M18 44l8 2"/></svg>`;
export class Shipwright {
  constructor(life, onBuilt) {
    this.life = life; this.onBuilt = onBuilt; this.open = false;
    const el = document.createElement('div'); el.id = 'shipwright'; el.className = 'hidden'; document.body.appendChild(el); this.el = el;
  }
  show() {
    const cur = localStorage.getItem('fairway.hull') || 'wren';
    const owned = new Set(JSON.parse(localStorage.getItem('fairway.hulls') || '["wren"]'));
    this.el.innerHTML = `<div class="ships">${Object.entries(HULLS).map(([k, H]) => `
      <div class="ship ${k === cur ? 'cur' : ''} ${owned.has(k) ? 'own' : ''}" data-k="${k}">${glyph(0.7 + H.scale * 0.35)}
        <div class="n">${H.name}</div><div class="l">${H.line}</div>
        <div class="p">${k === cur ? 'your ship' : owned.has(k) ? 'yours: sail her' : `${H.price} gold`}</div></div>`).join('')}</div>
      <div class="purse">${this.life?.gold ?? 0} gold</div>`;
    this.el.querySelectorAll('.ship').forEach((d) => d.onclick = () => {
      const k = d.dataset.k, H = HULLS[k];
      if (k === cur) return this.close();
      if (!owned.has(k)) {
        if ((this.life?.gold ?? 0) < H.price) { d.querySelector('.p').textContent = `${H.price} gold - not enough`; return; }
        this.life.addGold(-H.price); owned.add(k); localStorage.setItem('fairway.hulls', JSON.stringify([...owned]));
      }
      localStorage.setItem('fairway.hull', k);
      this.close(); this.onBuilt?.(H);
    });
    this.el.classList.remove('hidden'); this.open = true; this.onOpen?.();
  }
  close() { this.el.classList.add('hidden'); this.open = false; this.onClose?.(); }
}
