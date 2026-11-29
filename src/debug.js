import * as THREE from 'three';
// Debug panel: F3 (or `) to toggle. Stats, teleports, toggles for every system, a few sliders, fly mode.
export function createDebug(ctx) {
  const { world, ctl, cam, renderer, post, hero, flags, atm } = ctx;
  const el = document.createElement('div');
  el.id = 'debug';
  el.style.cssText = 'position:fixed;top:10px;right:10px;width:290px;max-height:92vh;overflow:auto;background:rgba(18,20,24,0.88);color:#ddd;font:11px/1.45 ui-monospace,Menlo,monospace;padding:10px 12px;border-radius:6px;z-index:50;display:none;user-select:none';
  document.body.appendChild(el);
  const state = { open: false, fly: false, timeScale: 1 };
  const meta = world.meta, fallEnd = (n) => world.fallInfo.find((f) => f.name === n)?.end;
  const P = (x, z, yaw = 0) => ({ x, z, yaw });
  const places = {
    'Beach (start)': P(meta.spawn[0], meta.spawn[2], Math.PI),
    'Water’s edge': P(-62, 352, Math.PI),
    'Dunes': P(-420, 230, 0.5),
    'Meadow': P(-380, 40, 0),
    'River': (() => { const p = meta.streams[1].pts[60]; return P(p[0] + 10, p[1] + 2, -Math.PI / 2); })(),
    'River mouth': (() => { const s = meta.streams[1].pts; const p = s[s.length - 14]; return P(p[0] + 14, p[1] - 6, -Math.PI / 2); })(),
    'Pool + falls': (() => { const p = meta.pool; return P(p.x + 20, p.z + 50, Math.PI); })(),
    'Plateau': P(-520, -500, 0),
    'Top of the falls': (() => { const f = meta.waterfalls[0].top; return P(f[0] + 6, f[2] - 14, 0); })(),
    'Bay falls (cliff top)': (() => { const f = meta.waterfalls[1].top; return P(f[0] + 25, f[2], -Math.PI / 2); })(),
    'Sandy islet': P(-150, 585, 0),
    'West rocky coast': P(-1060, 300, -Math.PI / 2),
    'Deep sea (swim)': P(-400, 1300, Math.PI),
  };
  // the mainland
  const M = world.D.main;
  if (M) {
    let best = null, star = null, mesa = null;
    for (let z = M.cz - M.half + 200; z < M.cz + M.half - 200; z += 60) for (let x = M.cx - M.half + 200; x < M.cx + M.half - 200; x += 60) {
      const h = M.h(x, z), sand = M.m(x, z, 0);
      if (!best || h > best[2]) best = [x, z, h];
      if (sand > 0.8 && (!star || h > star[2])) star = [x, z, h];
      if (sand < 0.5 && M.m(x, z, 1) < 0.5 && h > 60 && h < 160 && x < 600 && !mesa) mesa = [x, z, h];
    }
    const wg = world.meta2?.wormGrounds?.[0] || [M.cx - 1800, M.cz + 600];
    Object.assign(places, {
      'Wastes: the dunes': P(wg[0], wg[1], 0),
      'Wastes: star dune top': P(star[0], star[1], 0),
      'Mesa band': mesa ? P(mesa[0], mesa[1], 0) : P(400, -6000, 0),
      'Hollow Teeth: snowfield': P(best[0] + 60, best[1] + 60, Math.PI),
      'Strait (view north)': P(-300, -1550, Math.PI),
    });
  }
  const toggles = {
    Clouds: [() => flags.clouds, (v) => (flags.clouds = v)],
    'Ground cover': [() => world.flora.group.visible, (v) => (world.flora.group.visible = v)],
    Sea: [() => world.ocean.group.visible, (v) => (world.ocean.group.visible = v)],
    'Rivers + pool': [() => world.fresh.visible, (v) => (world.fresh.visible = v)],
    'Waterfalls + mist': [() => world.fx[0]?.visible ?? true, (v) => world.fx.forEach((o) => (o.visible = v))],
    'Far lands': [() => world.far.mesh.visible, (v) => (world.far.mesh.visible = v)],
    Terrain: [() => world.terrain.group.visible, (v) => (world.terrain.group.visible = v)],
    Reflections: [() => flags.reflections !== false, (v) => (flags.reflections = v)],
    Shadows: [() => renderer.shadowMap.enabled, (v) => { renderer.shadowMap.enabled = v; }],
    'Foot IK': [() => hero.ikEnabled !== false, (v) => (hero.ikEnabled = v)],
    'Head look': [() => hero.lookEnabled !== false, (v) => (hero.lookEnabled = v)],
    'Fly mode (no physics)': [() => state.fly, (v) => (state.fly = v)],
  };
  const dn = ctx.dayNight;
  const sliders = {
    'Time of day (h)': [0, 24, 0.1, () => dn?.hour ?? 16, (v) => { if (dn) dn.hour = v; }],
    'Day speed': [0, 30, 0.5, () => dn?.speed ?? 1, (v) => { if (dn) dn.speed = v; }],
    'Wave height': [0, 2.5, 0.05, () => world.waveScale, (v) => world.setWaveScale(v)],
    'Time scale': [0.1, 2, 0.05, () => state.timeScale, (v) => (state.timeScale = v)],
    'Fog': [0, 3, 0.05, () => atm.uFogDensity.value * 5200, (v) => (atm.uFogDensity.value = v / 5200)],
    'Render scale (0 = auto)': [0, 1, 0.05, () => flags.fixedScale ?? 0, (v) => { flags.fixedScale = v || undefined; if (v) { post.scale = v; post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); } }],
  };
  let html = '<div style="font-weight:bold;margin-bottom:6px">Fairway debug <span style="opacity:.5">(F3)</span></div><pre id="dbgStats" style="margin:0 0 8px;white-space:pre-wrap"></pre>';
  html += '<div style="opacity:.6;margin:6px 0 3px">Teleport</div><div id="dbgPlaces" style="display:flex;flex-wrap:wrap;gap:4px"></div>';
  html += '<div style="opacity:.6;margin:8px 0 3px">Systems</div><div id="dbgToggles"></div>';
  html += '<div style="opacity:.6;margin:8px 0 3px">Tune</div><div id="dbgSliders"></div>';
  html += '<div style="opacity:.6;margin:8px 0 3px">Actions</div><div id="dbgActs" style="display:flex;flex-wrap:wrap;gap:4px"></div>';
  el.innerHTML = html;
  const btn = (label, fn, parent) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'font:11px ui-monospace,Menlo,monospace;background:#2c3138;color:#ddd;border:1px solid #444;border-radius:3px;padding:2px 6px;cursor:pointer'; b.onclick = (e) => { e.stopPropagation(); fn(); }; parent.appendChild(b); return b; };
  const placesEl = el.querySelector('#dbgPlaces');
  for (const [name, p] of Object.entries(places)) btn(name, () => { ctl.spawn(p.x, p.z, world, p.yaw); ctl.grounded = true; cam.yaw = p.yaw + Math.PI; cam.focus.copy(ctl.pos); }, placesEl);
  const togEl = el.querySelector('#dbgToggles');
  for (const [name, [get, set]] of Object.entries(toggles)) {
    const l = document.createElement('label'); l.style.cssText = 'display:block;cursor:pointer';
    const c = document.createElement('input'); c.type = 'checkbox'; c.checked = get(); c.onchange = () => set(c.checked); c.onclick = (e) => e.stopPropagation();
    l.appendChild(c); l.appendChild(document.createTextNode(' ' + name)); togEl.appendChild(l);
  }
  const slEl = el.querySelector('#dbgSliders');
  for (const [name, [mn, mx, st, get, set]] of Object.entries(sliders)) {
    const row = document.createElement('div');
    const lab = document.createElement('div'); lab.textContent = `${name}: ${(+get()).toFixed(2)}`;
    const r = document.createElement('input'); r.type = 'range'; r.min = mn; r.max = mx; r.step = st; r.value = get(); r.style.width = '100%';
    r.oninput = () => { set(+r.value); lab.textContent = `${name}: ${(+r.value).toFixed(2)}`; };
    row.appendChild(lab); row.appendChild(r); slEl.appendChild(row);
  }
  const actEl = el.querySelector('#dbgActs');
  btn('Jump test (run + leap)', () => { ctl.vel.set(Math.sin(ctl.yaw) * 5, 6.6, Math.cos(ctl.yaw) * 5); ctl.grounded = false; ctl.events.push('jump'); }, actEl);
  btn('Airship: at the ladder', () => { const a = world.airship; if (!a) return; const o = a.toWorld(new THREE.Vector3(3.0, 0, -3.4)); ctl.spawn(o.x, o.z, world, a.faceToward(new THREE.Vector3(0, 0, 1))); cam.yaw = ctl.yaw + Math.PI; cam.focus.copy(ctl.pos); }, actEl);
  btn('Airship: on deck', () => { const a = world.airship; if (!a) return; const p = a.ladderTopDeck(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); }, actEl);
  btn('Airship: landing stage', () => { const a = world.airship; if (!a) return; const p = a.dockTopWorld(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); }, actEl);
  btn('Drop from 6 m', () => { ctl.pos.y += 6; ctl.grounded = false; ctl.vel.y = 0; }, actEl);
  btn('Release mouse', () => document.exitPointerLock?.(), actEl);
  const statsEl = el.querySelector('#dbgStats');
  addEventListener('keydown', (e) => {
    if (e.code === 'F3' || e.code === 'Backquote') { e.preventDefault(); state.open = !state.open; el.style.display = state.open ? 'block' : 'none'; if (state.open) document.exitPointerLock?.(); }
  });
  let t = 0;
  state.update = (dt, fps) => {
    if (!state.open) return;
    t += dt; if (t < 0.25) return; t = 0;
    const p = ctl.pos, info = renderer.info.render;
    const w = Object.entries(hero.w).filter(([, v]) => v > 0.03).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
    statsEl.textContent = `${fps} fps · scale ${Math.round(post.scale * 100)}% · ${info.calls} calls · ${(info.triangles / 1e6).toFixed(2)}M tris
${dn ? 'time ' + dn.label + ' · ' : ''}pos ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}  ground ${world.groundHeight(p.x, p.z).toFixed(2)}
surface ${world.surfaceAt(p.x, p.z)}  water ${isFinite(world.waterSurface(p.x, p.z)) ? world.waterSurface(p.x, p.z).toFixed(2) : '-'}
${ctl.swimming ? 'swimming' : ctl.wadeDepth > 0.05 ? 'wading ' + ctl.wadeDepth.toFixed(2) : ctl.grounded ? 'grounded' : 'airborne'} · speed ${ctl.speed.toFixed(2)}
anim: ${w}${hero.one ? ' + ' + hero.one.name : ''}
flora: ${JSON.stringify(world.flora.stats())}`;
  };
  return state;
}
