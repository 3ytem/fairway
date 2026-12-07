import * as THREE from 'three';
import { TOOLS, MATERIALS } from './world/editor.js';
import { downloadMap, unpackMap, saveMap, clearSavedMap } from './world/mapstore.js';
import { LORE } from './lore.js';

// The debug panel (F3 or `): a docked panel on the left; the mouse is free while it is open.
//   - a live strip at the top: fps (big, with a graph), frame time, draw calls and triangles against the budget
//     (green / amber / red), where you are and what you are doing;
//   - a search box: type and every control whose name matches is shown, from every tab;
//   - tabs: Player, World, Go to, Creatures, Colossi, Travel, Render, Perf, Tools.
// Late-bound systems (weapons, life, the whale, the glider) are reached through window.__fw at click time.
const BUDGET = { calls: 300, tris: 750e3 };          // (the threejs graphics skill's desktop budget)
const css = `
#dbg{position:fixed;top:12px;left:12px;bottom:12px;width:372px;display:none;flex-direction:column;z-index:60;
 background:rgba(20,18,16,0.92);color:#e9e1d0;border:1px solid rgba(232,217,176,0.16);border-radius:10px;
 font:12.5px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 10px 40px rgba(0,0,0,0.45);backdrop-filter:blur(6px)}
#dbg.open{display:flex}
#dbg .hd{padding:12px 14px 10px;border-bottom:1px solid rgba(232,217,176,0.12)}
#dbg .title{display:flex;align-items:baseline;gap:8px;font-weight:600;letter-spacing:.02em}
#dbg .title small{opacity:.45;font-weight:400}
#dbg .live{display:grid;grid-template-columns:74px 1fr;gap:10px;align-items:center;margin-top:8px}
#dbg .fps{font:600 30px/1 ui-monospace,Menlo,monospace;text-align:center}
#dbg .fps small{display:block;font-size:10px;opacity:.5;font-weight:400;margin-top:3px}
#dbg canvas{width:100%;height:42px;border-radius:5px;background:rgba(0,0,0,0.3)}
#dbg .chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
#dbg .chip{font:11px ui-monospace,Menlo,monospace;padding:2px 7px;border-radius:20px;background:rgba(255,255,255,0.06)}
#dbg .chip.ok{color:#a6d98c}#dbg .chip.warn{color:#f0c36a}#dbg .chip.bad{color:#f08a6a}
#dbg .where{margin-top:6px;font:11px/1.5 ui-monospace,Menlo,monospace;opacity:.75;white-space:pre-wrap}
#dbg .search{margin:10px 14px 0;padding:7px 10px;border-radius:7px;border:1px solid rgba(232,217,176,0.18);background:rgba(0,0,0,0.25);color:#e9e1d0;font:inherit;outline:none}
#dbg .search:focus{border-color:#c79a4a}
#dbg .tabs{display:flex;flex-wrap:wrap;gap:4px;padding:10px 14px 8px;border-bottom:1px solid rgba(232,217,176,0.12)}
#dbg .tab{padding:4px 9px;border-radius:6px;cursor:pointer;opacity:.65;background:none;border:none;color:inherit;font:inherit}
#dbg .tab:hover{opacity:1;background:rgba(255,255,255,0.05)}
#dbg .tab.on{opacity:1;background:#8a3324;color:#fff}
#dbg .body{flex:1;overflow:auto;padding:6px 14px 14px}
#dbg .grp{margin-top:12px}
#dbg .grp h4{margin:0 0 6px;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;opacity:.5;font-weight:600}
#dbg .row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:28px}
#dbg .row > label:not(.sw){flex:1;cursor:pointer}
#dbg .btns{display:flex;flex-wrap:wrap;gap:5px;margin:4px 0}
#dbg button.b{padding:5px 10px;border-radius:6px;border:1px solid rgba(232,217,176,0.16);background:rgba(255,255,255,0.05);color:inherit;font:inherit;cursor:pointer}
#dbg button.b:hover{background:rgba(199,154,74,0.25);border-color:#c79a4a}
#dbg button.b:active{transform:translateY(1px)}
#dbg button.b.sel{background:#5a6b3a;border-color:#8fa865}
#dbg .sw{position:relative;width:34px;height:19px;flex:none}
#dbg .sw input{opacity:0;width:0;height:0}
#dbg .sw span{position:absolute;inset:0;border-radius:20px;background:rgba(255,255,255,0.14);transition:.15s}
#dbg .sw span:before{content:'';position:absolute;width:15px;height:15px;left:2px;top:2px;border-radius:50%;background:#e9e1d0;transition:.15s}
#dbg .sw input:checked + span{background:#8a3324}
#dbg .sw input:checked + span:before{transform:translateX(15px)}
#dbg .sl{display:grid;grid-template-columns:1fr 120px 44px;gap:8px;align-items:center;min-height:28px}
#dbg .sl input{width:100%;accent-color:#c79a4a}
#dbg .sl output{font:11px ui-monospace,Menlo,monospace;text-align:right;opacity:.8}
#dbg .note{opacity:.55;font-size:11.5px;margin:2px 0 6px}
#dbg pre{font:11px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;margin:4px 0;opacity:.85}
#dbg .hidden{display:none !important}
`;

export function createDebug(ctx) {
  const { world, ctl, cam, renderer, post, hero, flags, atm, editor } = ctx;
  const F = () => window.__fw || {};
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'dbg'; document.body.appendChild(el);
  const state = { open: false, fly: false, timeScale: 1, holdCam: false, god: false };
  const mk = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; parent?.appendChild(e); return e; };

  // ---------------------------------------------------------------- header: live strip, search, tabs
  const hd = mk('div', 'hd', el);
  const title = mk('div', 'title', hd); mk('span', '', title, 'Fairway'); mk('small', '', title, 'debug · F3');
  const live = mk('div', 'live', hd);
  const fpsEl = mk('div', 'fps', live, '--');
  const graph = mk('canvas', '', live); graph.width = 260; graph.height = 42;
  const chips = mk('div', 'chips', hd);
  const chip = (k) => mk('span', 'chip', chips, k);
  const cMs = chip('ms'), cCalls = chip('calls'), cTris = chip('tris'), cScale = chip('scale'), cTime = chip('time');
  const cWarn = chip('problems'); cWarn.style.cursor = 'pointer'; cWarn.title = 'warnings and errors so far (click)';
  const warnOut = mk('pre', 'hidden', hd, ''); cWarn.onclick = () => warnOut.classList.toggle('hidden');
  const whereEl = mk('div', 'where', hd);
  const search = mk('input', 'search', el); search.placeholder = 'Search controls…  (worm, whale, glide, night, trees…)';
  const tabsEl = mk('div', 'tabs', el);
  const body = mk('div', 'body', el);
  const TABS = ['Player', 'World', 'Go to', 'Creatures', 'Colossi', 'Travel', 'Render', 'Perf', 'Tools'];
  const panes = {}, tabBtns = {};
  let cur = localStorage.getItem('fairway.dbg.tab') || 'Player';
  for (const t of TABS) {
    tabBtns[t] = mk('button', 'tab', tabsEl, t); tabBtns[t].onclick = () => show(t);
    panes[t] = mk('div', '', body);
  }
  const show = (t) => {
    cur = t; localStorage.setItem('fairway.dbg.tab', t); search.value = ''; filter('');
    for (const k of TABS) { panes[k].classList.toggle('hidden', k !== t); tabBtns[k].classList.toggle('on', k === t); }
  };

  // ---------------------------------------------------------------- control builders (every control is searchable)
  const items = [];                                  // { el, text, pane, grp }
  let pane = null, grp = null;
  const group = (name, note) => { grp = mk('div', 'grp', pane); mk('h4', '', grp, name); if (note) mk('div', 'note', grp, note); return grp; };
  const reg = (e, text) => { items.push({ el: e, text: (text + ' ' + (grp?.firstChild?.textContent || '')).toLowerCase(), pane, grp }); return e; };
  let btnRow = null;
  const btns = () => (btnRow = mk('div', 'btns', grp));
  const button = (label, fn, sel) => { const r = btnRow && btnRow.parentNode === grp ? btnRow : btns(); const b = mk('button', 'b', r, label); b.onclick = (e) => { e.stopPropagation(); fn(b); }; reg(b, label); if (sel) sel(b); return b; };
  const toggle = (label, get, set) => {
    btnRow = null;
    const r = mk('div', 'row', grp); const l = mk('label', '', r, label);
    const s = mk('label', 'sw', r); const i = mk('input', '', s); i.type = 'checkbox'; mk('span', '', s);
    i.checked = !!get(); i.onchange = () => set(i.checked); l.onclick = () => { i.checked = !i.checked; set(i.checked); };
    reg(r, label); refreshers.push(() => { i.checked = !!get(); });
    return i;
  };
  const slider = (label, mn, mx, step, get, set, fmt = (v) => (+v).toFixed(step < 1 ? 2 : 0)) => {
    btnRow = null;
    const r = mk('div', 'sl', grp); mk('span', '', r, label);
    const i = mk('input', '', r); i.type = 'range'; i.min = mn; i.max = mx; i.step = step; i.value = get();
    const o = mk('output', '', r, fmt(get()));
    i.oninput = () => { set(+i.value); o.textContent = fmt(i.value); };
    reg(r, label); refreshers.push(() => { if (document.activeElement !== i) { i.value = get(); o.textContent = fmt(get()); } });
    return i;
  };
  const choice = (label, opts, get, set) => {
    btns(); reg(btnRow, label + ' ' + opts.join(' '));
    const bs = opts.map((o) => { const b = mk('button', 'b', btnRow, o); b.onclick = (e) => { e.stopPropagation(); set(o); paint(); }; return [o, b]; });
    const paint = () => { for (const [o, b] of bs) b.classList.toggle('sel', o === get()); };
    paint(); refreshers.push(paint); btnRow = null;
  };
  const refreshers = [];
  const tp = (x, z, yaw = ctl.yaw, y) => {
    ctl.spawn(x, z, world, yaw); if (y !== undefined) ctl.pos.y = y;
    ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.yaw = yaw + Math.PI; cam.focus.copy(ctl.pos);
  };
  const ahead = (d) => new THREE.Vector3(ctl.pos.x + Math.sin(ctl.yaw) * d, 0, ctl.pos.z + Math.cos(ctl.yaw) * d);

  // ---------------------------------------------------------------- Player
  pane = panes.Player;
  group('Cheats');
  toggle('God mode (no damage)', () => state.god, (v) => (state.god = v));
  toggle('Fly (no physics · Space up, C down)', () => state.fly, (v) => (state.fly = v));
  button('Heal', () => { const L = window.__fw_life; if (L?.s) L.s.hp = 100; });
  button('+500 gold', () => window.__fw_life?.addGold?.(500));
  group('Runes & glide', 'The glider is the Wind rune: tap Space in the air to spread the cloak. Q dashes.');
  button('Sew the Wind rune', () => hero.runes?.sew(0, 'wind'));
  button('Sew all runes', () => { const r = hero.runes; if (!r) return; ['wind', 'swift', 'stone', 'deep', 'ember', 'still'].forEach((n, k) => r.sew(k, n)); });
  button('Launch: glide from 250 m', () => { hero.runes?.sew(0, 'wind'); ctl.pos.y += 250; ctl.grounded = false; ctl.vel.set(Math.sin(ctl.yaw) * 10, 0, Math.cos(ctl.yaw) * 10); ctl.airT = 1; ctl.gliding = true; ctl.glideV = 14; ctl.glidePitch = -0.1; ctl.glideBank = 0; });
  group('Weapons');
  { const W = () => F().weapons; const names = ['Sword_Wayfarer', 'Sword_Dune', 'Sword_Warden', 'Sword_Moon', 'Sword_Ember', 'Sword_Glass', 'Staff_Wanderer', 'Staff_Sun'];
    for (const n of names) button(n.replace(/^(Sword|Staff)_/, ''), () => { const w = W(); if (!w) return; if (w.held !== n) w.take(n); if (!w.drawn) w.toggleDraw(); });
    button('Put away', () => { const w = W(); if (w?.held) w.take(w.held); }); }
  group('Body');
  toggle('Foot IK', () => hero.ikEnabled !== false, (v) => (hero.ikEnabled = v));
  toggle('Head follows the camera', () => hero.lookEnabled !== false, (v) => (hero.lookEnabled = v));
  button('Running leap', () => { ctl.vel.set(Math.sin(ctl.yaw) * 5, 6.6, Math.cos(ctl.yaw) * 5); ctl.grounded = false; ctl.events.push('jump'); });
  button('Drop 6 m', () => { ctl.pos.y += 6; ctl.grounded = false; ctl.vel.y = 0; });
  button('Drop 20 m', () => { ctl.pos.y += 20; ctl.grounded = false; ctl.vel.y = 0; });
  if (hero.cloaks?.length) {
    group('Cloak');
    choice('Cloak', hero.cloaks, () => hero.cloak, (v) => hero.setCloak(v));
    choice('Dye', ['undyed', 'crimson', 'ember', 'ochre', 'forest', 'teal', 'indigo', 'plum', 'ash', 'midnight', 'snow'], () => hero.dyes?.[hero.cloak] || 'undyed', (v) => hero.setDye?.(v));
  }

  // ---------------------------------------------------------------- World
  pane = panes.World;
  const dn = ctx.dayNight;
  group('Time of day');
  for (const [n, h] of [['Dawn', 6.2], ['Morning', 9], ['Noon', 12.5], ['Afternoon', 15.5], ['Golden hour', 17.4], ['Sunset', 18.1], ['Night', 22], ['Midnight', 0.5]]) button(n, () => { if (dn) { dn.hour = h; dn.envT = 0; } });
  slider('Hour', 0, 24, 0.1, () => dn?.hour ?? 16, (v) => { if (dn) { dn.hour = v; dn.envT = 0; } }, (v) => { const h = Math.floor(v), m = Math.floor((v - h) * 60); return `${h}:${String(m).padStart(2, '0')}`; });
  slider('Day speed', 0, 30, 0.5, () => dn?.speed ?? 1, (v) => { if (dn) dn.speed = v; });
  group('Simulation');
  slider('Time scale', 0.05, 2, 0.05, () => state.timeScale, (v) => (state.timeScale = v));
  slider('Waves', 0, 2.5, 0.05, () => world.waveScale, (v) => world.setWaveScale(v));
  slider('Fog', 0, 3, 0.05, () => atm.uFogDensity.value * 5200, (v) => (atm.uFogDensity.value = v / 5200));
  group('Map');
  button('Uncover the whole map', () => world.explore?.revealAll());
  button('Cloud it again', () => world.explore?.reset());

  // ---------------------------------------------------------------- Go to
  pane = panes['Go to'];
  const Z = world.meta.zones || {};
  const place = (label, k, dx = 0, dz = 0) => { if (Z[k]) button(label, () => tp(Z[k][0] + dx, Z[k][1] + dz)); };
  group('Towns');
  place('Vaelhaven', 'village', 0, 8); place('Spawn', 'spawn'); place('Desert outpost', 'outpost'); place('Hoarfast (snow)', 'hoarfast');
  place('Mothcroft (forest)', 'mothcroft'); place('Dusk-of-Sails', 'dusk'); place('Redhollow (cliffs)', 'redhollow'); place('Frostholm', 'frostholm'); place('The Drift', 'drift');
  group('Regions');
  place('The woods', 'forest', 60, 40); place('Dunes (worms)', 'dunes'); place('Desert', 'desert'); place('The Maw (crater)', 'crater', 120, 0);
  place('Ochre plateau', 'plateau'); place('North range', 'north', 0, 200); place('Pond', 'pond'); place('Beach', 'beach');
  if (Z.mountain) button('Mount Vael summit', () => tp(Z.mountain[0], Z.mountain[1]));
  if (Z.nests || world.meta2?.nests) button('Scorpion nest', () => { const n = world.meta2?.nests?.[0] || Z.nests[0]; tp(n[0] + 25, n[1] + 25); });
  group('Sky & sea');
  button('Biggest sky island (on top)', () => { const fl = world.meta.floaters?.[0]; if (!fl) return; tp(fl[0], fl[2]); const h = world.floating?.heightAt(fl[0], fl[2], 1e4); if (h != null) ctl.pos.y = h; cam.focus.copy(ctl.pos); });
  button('Open sea (swim)', () => { let x = ctl.pos.x, z = ctl.pos.z; for (let k = 0; k < 300 && world.D.sd(x, z) < 80; k++) z += 15; tp(x, z); });
  group('Saved spot');
  { let saved = null; button('Remember here', () => { saved = { p: ctl.pos.clone(), yaw: ctl.yaw }; }); button('Go back there', () => { if (saved) tp(saved.p.x, saved.p.z, saved.yaw, saved.p.y); }); }

  // ---------------------------------------------------------------- Creatures
  pane = panes.Creatures;
  group('Sharrak (the sandworm)');
  button('Summon near me', () => world.worms?.summon(ctl.pos.x, ctl.pos.z));
  button('Breach beside me', () => world.worms?.breachAt(ctl.pos.x, ctl.pos.z, false));
  button('Breach ON me', () => world.worms?.breachAt(ctl.pos.x, ctl.pos.z, true));
  toggle('Worm paused', () => world.worms?.paused, (v) => { if (world.worms) world.worms.paused = v; });
  group('Scorpions');
  button('Bring one to me', () => world.scorpions?.bring(ctl.pos));
  button('Kill all near me', () => { for (const s of world.scorpions?.list || []) if (s.pos.distanceTo(ctl.pos) < 120 && s.mode !== 'dead') { s.mode = 'dead'; s.t = 0; s.hp = 0; world.scorpions.onKill?.(s); } });
  toggle('Scorpions paused', () => world.scorpions?.paused, (v) => { if (world.scorpions) world.scorpions.paused = v; });

  // ---------------------------------------------------------------- Colossi
  pane = panes.Colossi;
  group('Ommoth, the Wandering Isle');
  button('Onto its back', () => { const o = world.ommoth; if (!o) return; const p = new THREE.Vector3(0, 0, 10).applyMatrix4(o.root.matrixWorld); tp(p.x, p.z); ctl.pos.y = (o.heightAt(p.x, p.z) ?? ctl.pos.y) + 0.5; cam.focus.copy(ctl.pos); });
  button('Watch it from the water', () => { const o = world.ommoth; if (!o) return; const r = o.root.position; tp(r.x + 420, r.z, -Math.PI / 2); cam.yaw = Math.PI / 2; });
  toggle('Ommoth stops swimming', () => world.ommoth?.paused, (v) => { if (world.ommoth) world.ommoth.paused = v; });
  group('Ysolde, the Deep Whale', 'It swims deep and comes up to breathe; swim near its mouth while it is up and it swallows you.');
  button('Surface beside me', () => world.whale?.surfaceNear(ctl.pos));
  button('Swallow me now', () => window.__fwHooks?.toStomach());
  button('Out through the blowhole', () => window.__fwHooks?.fromStomach());
  button('Watch it (surfaced)', () => { const w = world.whale; if (!w) return; w.surfaceNear({ x: 1800, z: 1200 }); w.update(0.016, ctl.pos, false); const r = w.root.position; tp(r.x + 260, r.z + 60); });
  toggle('Whale stops swimming', () => world.whale?.paused, (v) => { if (world.whale) world.whale.paused = v; });

  // ---------------------------------------------------------------- Travel
  pane = panes.Travel;
  const A = () => world.airship;
  group('The airship');
  button('At the ladder', () => { const a = A(); if (!a) return; const o = a.toWorld(new THREE.Vector3(3.0, 0, -3.4)); tp(o.x, o.z, a.faceToward(new THREE.Vector3(0, 0, 1))); });
  button('On deck', () => { const a = A(); if (!a) return; const p = a.ladderTopDeck(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); });
  button('In the hold', () => { const a = A(); if (!a) return; const p = a.toWorld(new THREE.Vector3(-1.0, a.DECK_Y - 2.15, 0)); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); });
  button('At the wheel', () => { const a = A(); if (!a) return; const p = a.helmWorld(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); });
  button('Landing stage', () => { const a = A(); if (!a) return; const p = a.dockTopWorld(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); });
  toggle('Hold the camera still', () => state.holdCam, (v) => (state.holdCam = v));
  group('Horses', 'Reins: W trot, Shift gallop, C walk, S brake/back, A/D turn, Space jump. F to mount.');
  button('Bring a horse to me', () => { const M = world.mounts; const h = M?.horses?.[0]; if (!h) return; const p = ahead(3); h.pos.set(p.x, world.groundHeight(p.x, p.z), p.z); h.yaw = ctl.yaw; h.owned = true; });
  button('Bring a sled to me', () => { const s = world.mounts?.sleds?.[0]; if (!s) return; const p = ahead(2.5); s.pos.set(p.x, world.groundHeight(p.x, p.z), p.z); });

  // ---------------------------------------------------------------- Render
  pane = panes.Render;
  const vis = (o) => (o ? o.visible : false), setVis = (o, v) => { if (o) o.visible = v; };
  group('Layers');
  toggle('Clouds', () => flags.clouds, (v) => (flags.clouds = v));
  toggle('Terrain', () => vis(world.terrain.group), (v) => setVis(world.terrain.group, v));
  toggle('Sea', () => vis(world.ocean.group), (v) => setVis(world.ocean.group, v));
  toggle('Grass & flowers', () => vis(world.flora.group), (v) => setVis(world.flora.group, v));
  toggle('Trees, rocks, sea stacks', () => vis(world.scatter?.group), (v) => setVis(world.scatter?.group, v));
  toggle('Sky islands', () => vis(world.floating?.group), (v) => setVis(world.floating?.group, v));
  toggle('People', () => world.people?.people?.[0]?.mesh.visible ?? false, (v) => { for (const p of world.people?.people || []) p.mesh.visible = v; });
  toggle('Reflections', () => flags.reflections !== false, (v) => (flags.reflections = v));
  toggle('Shadows', () => renderer.shadowMap.enabled, (v) => { renderer.shadowMap.enabled = v; });
  group('Views');
  toggle('Terrain wireframe', () => world.terrain.group.children[0]?.material.wireframe, (v) => world.terrain.group.children.forEach((m) => (m.material.wireframe = v)));
  slider('Render scale (0 = auto)', 0, 1, 0.05, () => flags.fixedScale ?? 0, (v) => { flags.fixedScale = v || undefined; if (v) { post.scale = v; post.resize(innerWidth, innerHeight, renderer.getPixelRatio?.() ?? 1); } });
  group('Materials');
  const tu = world.terrain.uniforms;
  toggle('Stylized sand', () => tu.uSandLook.value > 0.5, (v) => (tu.uSandLook.value = v ? 1 : 0));
  toggle('Material grid lines', () => tu.uMatGrid.value > 0.5, (v) => (tu.uMatGrid.value = v ? 1 : 0));
  slider('Snow line (m)', 0, 400, 1, () => tu.uSnowLine.value, (v) => (tu.uSnowLine.value = v));
  slider('Rock from slope', 0.05, 0.9, 0.01, () => tu.uRockSlope.value, (v) => (tu.uRockSlope.value = v));

  // ---------------------------------------------------------------- Perf
  pane = panes.Perf;
  group('Where the frame goes', 'Visible meshes and triangles per thing in the scene (press to measure).');
  const perfOut = mk('pre', '', grp, '');
  button('Measure now', () => {
    const rows = [];
    for (const o of F().scene?.children || []) {
      if (!o.visible) continue;
      let n = 0, t = 0;
      o.traverseVisible((c) => { if (c.isMesh) { n++; const g = c.geometry, cnt = g.index ? g.index.count : g.attributes.position?.count || 0; t += (cnt / 3) * (c.isInstancedMesh ? c.count : g.instanceCount ?? 1); } });
      if (!n) continue;
      let name = o.name; if (!name) o.traverse((c) => { if (!name && c.name) name = c.name; });
      rows.push([name || o.type, n, t]);
    }
    const merged = {}; for (const [k, n, t] of rows) { merged[k] = merged[k] || [0, 0, 0]; merged[k][0]++; merged[k][1] += n; merged[k][2] += t; }
    perfOut.textContent = Object.entries(merged).sort((a, b) => b[1][2] - a[1][2]).slice(0, 18).map(([k, [c, n, t]]) => `${(t / 1e3).toFixed(0).padStart(6)}k tris  ${String(n).padStart(4)} meshes  ${k}${c > 1 ? ' ×' + c : ''}`).join('\n');
  });
  group('Systems');
  const sysOut = mk('pre', '', grp, '');

  // ---------------------------------------------------------------- Tools
  pane = panes.Tools;
  if (editor) {
    group('Terrain editor', 'Left drag: brush · right drag: turn · wheel: zoom · [ ]: size · Ctrl+Z: undo');
    toggle('Edit terrain', () => editor.on, (v) => editor.setOn(v));
    choice('Tool', TOOLS, () => editor.tool, (v) => (editor.tool = v));
    choice('Paint material', MATERIALS, () => editor.material, (v) => { editor.material = v; editor.tool = 'paint'; });
    slider('Brush radius (m)', 1, 80, 0.5, () => editor.radius, (v) => (editor.radius = v));
    slider('Strength', 0.05, 2, 0.05, () => editor.strength, (v) => (editor.strength = v));
    button('Undo', () => editor.undoLast());
    button('Export map (.fwmap)', () => downloadMap(world.D.map));
    const file = mk('input', 'hidden', grp); file.type = 'file'; file.accept = '.fwmap';
    file.onchange = async () => { const f = file.files[0]; if (!f) return; try { await saveMap(unpackMap(await f.arrayBuffer())); location.reload(); } catch (e) { alert('Could not read that map: ' + e.message); } };
    button('Import map…', () => file.click());
    button('Reset to the test ground', async () => { if (confirm('Throw away your edits and go back to the test ground?')) { await clearSavedMap(); location.reload(); } });
  }
  if (world.props) {
    group('Props');
    let pick = world.props.names[0];
    choice('Prop', world.props.names.map((n) => n.replace('Prop_', '')), () => pick.replace('Prop_', ''), (v) => (pick = 'Prop_' + v));
    button('Drop in front of me', () => { const p = ahead(2.2); world.props.place(pick, p.x, p.z, Math.random() * 6.28, 1); });
    button('Clear all props', () => world.props.clear());
  }
  group('Lore');
  for (const [t, text] of LORE) { const d = mk('details', '', grp); mk('summary', '', d, t).style.cursor = 'pointer'; mk('div', 'note', d, text.replace(/\n/g, ' ')); reg(d, 'lore ' + t); }
  group('Misc');
  button('Release the mouse', () => document.exitPointerLock?.());

  // ---------------------------------------------------------------- search: show every matching control from every tab
  const filter = (q) => {
    q = q.trim().toLowerCase();
    if (!q) { for (const it of items) it.el.classList.remove('hidden'); for (const g of body.querySelectorAll('.grp')) g.classList.remove('hidden'); for (const k of TABS) panes[k].classList.toggle('hidden', k !== cur); return; }
    for (const k of TABS) panes[k].classList.remove('hidden');
    const grpHit = new Map();
    for (const it of items) { const hit = it.text.includes(q); it.el.classList.toggle('hidden', !hit); if (hit) grpHit.set(it.grp, true); }
    for (const g of body.querySelectorAll('.grp')) g.classList.toggle('hidden', !grpHit.get(g));
  };
  search.oninput = () => filter(search.value);
  search.onkeydown = (e) => { e.stopPropagation(); if (e.code === 'Escape') { search.value = ''; filter(''); search.blur(); } };
  search.onkeyup = (e) => e.stopPropagation();
  show(cur);

  // ---------------------------------------------------------------- open / close, live update
  addEventListener('keydown', (e) => {
    if ((e.code === 'F3' || e.code === 'Backquote') && document.activeElement !== search) {
      e.preventDefault(); state.open = !state.open; el.classList.toggle('open', state.open);
      if (state.open) { document.exitPointerLock?.(); for (const r of refreshers) r(); }
    }
  });
  const fpsHist = [], msHist = [];
  let t = 0, lastT = performance.now();
  const grade = (e, v, b) => { e.classList.remove('ok', 'warn', 'bad'); e.classList.add(v <= b ? 'ok' : v <= b * 2 ? 'warn' : 'bad'); };
  state.update = (dt, fps) => {
    if (!state.open) return;
    const now = performance.now(); msHist.push(now - lastT); lastT = now; if (msHist.length > 30) msHist.shift();
    t += dt; if (t < 0.25) return; t = 0;
    fpsHist.push(fps); if (fpsHist.length > 104) fpsHist.shift();
    const g = graph.getContext('2d'), W = graph.width, H = graph.height; g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); for (const v of [30, 60]) { const y = H - v / 90 * H; g.moveTo(0, y); g.lineTo(W, y); } g.stroke();
    g.strokeStyle = fps >= 50 ? '#a6d98c' : fps >= 30 ? '#f0c36a' : '#f08a6a'; g.lineWidth = 1.5; g.beginPath();
    fpsHist.forEach((v, i) => { const x = i * (W / 103), y = H - Math.min(90, v) / 90 * H; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
    fpsEl.innerHTML = `${fps}<small>fps</small>`; fpsEl.style.color = fps >= 50 ? '#a6d98c' : fps >= 30 ? '#f0c36a' : '#f08a6a';
    const ms = msHist.reduce((a, b) => a + b, 0) / Math.max(1, msHist.length), info = renderer.info.render;
    cMs.textContent = `${ms.toFixed(1)} ms`; cCalls.textContent = `${info.calls} calls`; cTris.textContent = `${(info.triangles / 1e6).toFixed(2)}M tris`;
    grade(cCalls, info.calls, BUDGET.calls); grade(cTris, info.triangles, BUDGET.tris);
    cScale.textContent = `scale ${Math.round(post.scale * 100)}%`; cTime.textContent = dn ? dn.label : '';
    const wl = window.__fwWarn || []; cWarn.textContent = wl.length ? `${wl.length} problems` : 'no problems'; grade(cWarn, wl.length, 0);
    if (!warnOut.classList.contains('hidden')) warnOut.textContent = wl.slice(-12).join('\n');
    const p = ctl.pos, w = Object.entries(hero.w).filter(([, v]) => v > 0.05).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' ');
    const doing = ctl.gliding ? `gliding ${ctl.glideV?.toFixed(1)} m/s` : ctl.swimming ? 'swimming' : !ctl.grounded ? 'in the air' : ctl.speed > 0.2 ? `moving ${ctl.speed.toFixed(1)} m/s` : 'standing';
    whereEl.textContent = `${p.x.toFixed(0)}, ${p.y.toFixed(1)}, ${p.z.toFixed(0)} · ${world.surfaceAt(p.x, p.z)} · ${doing}${window.__fwHooks?.inStomach ? ' · in the whale' : ''}\nanim ${w}${hero.one ? ' + ' + hero.one.name : ''}`;
    if (cur === 'Perf' || search.value) {
      const mem = renderer.info.memory, pr = renderer.info.programs?.length;
      sysOut.textContent = `programs ${pr} · geometries ${mem.geometries} · textures ${mem.textures}\nscatter ${JSON.stringify(world.scatter?.stats?.() || {})}\nflora ${JSON.stringify(world.flora.stats())}\nworm ${world.worms?.W?.mode ?? '-'} · whale up ${(world.whale?.up ?? 0).toFixed(2)} · people ${world.people?.people?.length ?? 0}`;
    }
  };
  Object.defineProperty(state, 'el', { value: el });
  return state;
}
