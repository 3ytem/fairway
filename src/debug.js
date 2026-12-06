import * as THREE from 'three';
import { TOOLS, MATERIALS } from './world/editor.js';
import { downloadMap, unpackMap, saveMap, clearSavedMap } from './world/mapstore.js';
import { LORE } from './lore.js';

// Debug panel: F3 (or `) to toggle; the mouse is free while it is open. Collapsible sections:
// stats + fps graph, teleports, the terrain editor, the look of the materials, creatures, the airship,
// the character, world / time, rendering, props.
export function createDebug(ctx) {
  const { world, ctl, cam, renderer, post, hero, flags, atm, editor } = ctx;
  const el = document.createElement('div');
  el.id = 'debug';
  el.style.cssText = 'position:fixed;top:10px;right:10px;width:310px;max-height:94vh;overflow:auto;background:rgba(18,20,24,0.9);color:#ddd;font:11px/1.45 ui-monospace,Menlo,monospace;padding:10px 12px;border-radius:6px;z-index:50;display:none;user-select:none';
  document.body.appendChild(el);
  const state = { open: false, fly: false, timeScale: 1, holdCam: false };
  const S = 'font:11px ui-monospace,Menlo,monospace;background:#2c3138;color:#ddd;border:1px solid #444;border-radius:3px;padding:2px 6px;cursor:pointer';
  const mk = (tag, css, parent, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; parent?.appendChild(e); return e; };
  const btn = (label, fn, parent) => { const b = mk('button', S, parent, label); b.onclick = (e) => { e.stopPropagation(); fn(b); }; return b; };
  const row = (parent) => mk('div', 'display:flex;flex-wrap:wrap;gap:4px;margin:3px 0', parent);
  const section = (title, open = false) => {
    const d = mk('details', 'margin:6px 0;border-top:1px solid #333;padding-top:4px', el); d.open = open;
    mk('summary', 'cursor:pointer;opacity:.8;font-weight:bold', d, title);
    return d;
  };
  const check = (parent, name, get, set) => {
    const l = mk('label', 'display:block;cursor:pointer', parent);
    const c = mk('input', '', l); c.type = 'checkbox'; c.checked = !!get(); c.onchange = () => set(c.checked); c.onclick = (e) => e.stopPropagation();
    l.appendChild(document.createTextNode(' ' + name));
    return c;
  };
  const slider = (parent, name, mn, mx, st, get, set) => {
    const r0 = mk('div', '', parent), lab = mk('div', '', r0, `${name}: ${(+get()).toFixed(2)}`);
    const r = mk('input', 'width:100%', r0); r.type = 'range'; r.min = mn; r.max = mx; r.step = st; r.value = get();
    r.oninput = () => { set(+r.value); lab.textContent = `${name}: ${(+r.value).toFixed(2)}`; };
    return { refresh: () => { r.value = get(); lab.textContent = `${name}: ${(+get()).toFixed(2)}`; } };
  };
  const radio = (parent, items, get, set) => {
    const r = row(parent), bs = {};
    const paint = () => { for (const [k, b] of Object.entries(bs)) b.style.background = k === get() ? '#5a6b3a' : '#2c3138'; };
    for (const k of items) bs[k] = btn(k, () => { set(k); paint(); }, r);
    paint(); return paint;
  };
  const tp = (x, z, yaw = 0) => { ctl.spawn(x, z, world, yaw); ctl.grounded = true; cam.yaw = yaw + Math.PI; cam.focus.copy(ctl.pos); };

  // ---------------------------------------------------------------- stats
  mk('div', 'font-weight:bold;margin-bottom:4px', el, 'Fairway debug (F3)');
  const statsEl = mk('pre', 'margin:0 0 4px;white-space:pre-wrap', el);
  const graph = mk('canvas', 'width:100%;height:40px;background:#111;border-radius:3px', el); graph.width = 300; graph.height = 40;
  const fpsHist = [];

  // ---------------------------------------------------------------- teleports
  const sTp = section('Teleport', true);
  const Z = world.meta.zones || {};
  const names = { spawn: 'Spawn', plaza: 'Plaza', swatches: 'Material swatches', ramps: 'Slope ramps', mountain: 'Mountain (rock + snow)', dunes: 'Dunes (worm)', beach: 'Beach + sea', pond: 'Pond', forest: 'Forest floor', props: 'Props yard', cloaks: 'Cloak stands', berth: 'Airship berth', village: 'Village', outpost: 'Desert outpost' };
  const rTp = row(sTp);
  for (const [k, p] of Object.entries(Z)) btn(names[k] || k, () => tp(p[0], p[1] + (k === 'mountain' ? 160 : 0), Math.PI), rTp);
  btn('Deep water (swim)', () => tp(0, 500, Math.PI), rTp);
  btn('Top of the mountain', () => { const p = Z.mountain; tp(p[0], p[1], 0); }, rTp);

  // ---------------------------------------------------------------- terrain editor
  const sEd = section('Terrain editor', false);
  if (editor) {
    const on = check(sEd, 'Edit terrain (left drag: brush · right drag: turn · wheel: zoom · [ ]: size · Ctrl+Z: undo)', () => editor.on, (v) => editor.setOn(v));
    editor.onChange = () => { on.checked = editor.on; };
    mk('div', 'opacity:.6;margin-top:4px', sEd, 'Tool');
    const paintTools = radio(sEd, TOOLS, () => editor.tool, (v) => (editor.tool = v));
    mk('div', 'opacity:.6', sEd, 'Paint material');
    radio(sEd, MATERIALS, () => editor.material, (v) => { editor.material = v; editor.tool = 'paint'; paintTools(); });
    const rs = slider(sEd, 'Brush radius (m)', 1, 80, 0.5, () => editor.radius, (v) => (editor.radius = v));
    slider(sEd, 'Strength', 0.05, 2, 0.05, () => editor.strength, (v) => (editor.strength = v));
    addEventListener('keydown', (e) => { if (e.code === 'BracketLeft' || e.code === 'BracketRight') setTimeout(rs.refresh, 0); });
    const r1 = row(sEd);
    btn('Undo', () => editor.undoLast(), r1);
    const saved = mk('span', 'opacity:.6;align-self:center', r1, '');
    editor.onSaved = () => { saved.textContent = 'saved ' + new Date().toLocaleTimeString(); };
    const r2 = row(sEd);
    btn('Export map (.fwmap)', () => downloadMap(world.D.map), r2);
    const file = mk('input', 'display:none', sEd); file.type = 'file'; file.accept = '.fwmap';
    file.onchange = async () => { const f = file.files[0]; if (!f) return; try { await saveMap(unpackMap(await f.arrayBuffer())); location.reload(); } catch (e) { alert('Could not read that map: ' + e.message); } };
    btn('Import map…', () => file.click(), r2);
    btn('Reset to the test ground', async () => { if (confirm('Throw away your edits and go back to the test ground?')) { await clearSavedMap(); location.reload(); } }, r2);
  }

  // ---------------------------------------------------------------- materials
  const sMat = section('Materials (placeholder look)');
  const tu = world.terrain.uniforms;
  check(sMat, 'Grid lines', () => tu.uMatGrid.value > 0.5, (v) => (tu.uMatGrid.value = v ? 1 : 0));
  check(sMat, 'Stylized sand (off: placeholder grid)', () => tu.uSandLook.value > 0.5, (v) => (tu.uSandLook.value = v ? 1 : 0));
  slider(sMat, 'Blend width', 0.02, 0.8, 0.01, () => tu.uMatBlend.value, (v) => (tu.uMatBlend.value = v));
  slider(sMat, 'Snow line (m)', 0, 120, 1, () => tu.uSnowLine.value, (v) => (tu.uSnowLine.value = v));
  slider(sMat, 'Rock from slope', 0.05, 0.9, 0.01, () => tu.uRockSlope.value, (v) => (tu.uRockSlope.value = v));

  // ---------------------------------------------------------------- creatures
  const sCr = section('Creatures');
  const rW = row(sCr);
  btn('Worm: summon near me', () => world.worms?.summon(ctl.pos.x, ctl.pos.z), rW);
  btn('Worm: breach beside me', () => world.worms?.breachAt(ctl.pos.x, ctl.pos.z, false), rW);
  btn('Worm: breach ON me', () => world.worms?.breachAt(ctl.pos.x, ctl.pos.z, true), rW);
  check(sCr, 'Worm paused', () => world.worms?.paused, (v) => { if (world.worms) world.worms.paused = v; });
  const rS = row(sCr);
  btn('Scorpion: bring one to me', () => world.scorpions?.bring(ctl.pos), rS);
  check(sCr, 'Scorpions paused', () => world.scorpions?.paused, (v) => { if (world.scorpions) world.scorpions.paused = v; });

  // ---------------------------------------------------------------- airship
  const sAir = section('Airship');
  const rA = row(sAir);
  const A = () => world.airship;
  btn('At the ladder', () => { const a = A(); if (!a) return; const o = a.toWorld(new THREE.Vector3(3.0, 0, -3.4)); ctl.spawn(o.x, o.z, world, a.faceToward(new THREE.Vector3(0, 0, 1))); cam.yaw = ctl.yaw + Math.PI; cam.focus.copy(ctl.pos); }, rA);
  btn('On deck', () => { const a = A(); if (!a) return; const p = a.ladderTopDeck(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); }, rA);
  btn('In the hold', () => { const a = A(); if (!a) return; const p = a.toWorld(new THREE.Vector3(-1.0, a.DECK_Y - 2.15, 0)); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); }, rA);
  btn('At the wheel', () => { const a = A(); if (!a) return; const p = a.helmWorld(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); }, rA);
  btn('Landing stage', () => { const a = A(); if (!a) return; const p = a.dockTopWorld(); ctl.pos.copy(p); ctl.vel.set(0, 0, 0); ctl.grounded = true; cam.focus.copy(p); }, rA);
  check(sAir, 'Hold the camera still', () => state.holdCam, (v) => (state.holdCam = v));

  // ---------------------------------------------------------------- character
  const sCh = section('Character');
  check(sCh, 'Foot IK', () => hero.ikEnabled !== false, (v) => (hero.ikEnabled = v));
  check(sCh, 'Head look', () => hero.lookEnabled !== false, (v) => (hero.lookEnabled = v));
  check(sCh, 'Fly mode (no physics; Space up, C down)', () => state.fly, (v) => (state.fly = v));
  // the world's lore, and the map's clouds
  {
    const sL = section('Lore & map');
    const r = row(sL);
    btn('Map: uncover all', () => world.explore?.revealAll(), r);
    btn('To Ommoth', () => { const o = world.ommoth; if (!o) return; const p = new THREE.Vector3(0, 0, 10).applyMatrix4(o.root.matrixWorld); ctl.spawn(p.x, p.z, world, ctl.yaw); ctl.pos.y = (o.heightAt(p.x, p.z) ?? ctl.pos.y) + 0.5; cam.focus.copy(ctl.pos); }, r);
    btn('Map: cloud it again', () => world.explore?.reset(), r);
    for (const [t, body] of LORE) {
      const d = mk('details', 'margin:3px 0', sL); mk('summary', 'cursor:pointer;color:#e8d9b0', d, t);
      mk('div', 'white-space:pre-wrap;opacity:.85;margin:2px 0 6px 8px;font:11px/1.5 Georgia,serif', d, body.replace(/\n/g, ' '));
    }
  }
  if (hero.cloaks?.length) {
    mk('div', 'opacity:.6', sCh, 'Cloak'); radio(sCh, hero.cloaks, () => hero.cloak, (v) => hero.setCloak(v));
    mk('div', 'opacity:.6', sCh, 'Dye (the cloak you wear)'); radio(sCh, ['undyed', 'crimson', 'ember', 'ochre', 'forest', 'teal', 'indigo', 'plum', 'ash', 'midnight', 'snow'], () => hero.dyes?.[hero.cloak] || 'undyed', (v) => hero.setDye(v));
  }
  const rC = row(sCh);
  btn('Jump test (run + leap)', () => { ctl.vel.set(Math.sin(ctl.yaw) * 5, 6.6, Math.cos(ctl.yaw) * 5); ctl.grounded = false; ctl.events.push('jump'); }, rC);
  btn('Drop from 6 m', () => { ctl.pos.y += 6; ctl.grounded = false; ctl.vel.y = 0; }, rC);
  btn('Drop from 20 m', () => { ctl.pos.y += 20; ctl.grounded = false; ctl.vel.y = 0; }, rC);

  // ---------------------------------------------------------------- world
  const sW = section('World + time');
  const dn = ctx.dayNight;
  slider(sW, 'Time of day (h)', 0, 24, 0.1, () => dn?.hour ?? 16, (v) => { if (dn) dn.hour = v; });
  slider(sW, 'Day speed', 0, 30, 0.5, () => dn?.speed ?? 1, (v) => { if (dn) dn.speed = v; });
  slider(sW, 'Wave height', 0, 2.5, 0.05, () => world.waveScale, (v) => world.setWaveScale(v));
  slider(sW, 'Time scale', 0.1, 2, 0.05, () => state.timeScale, (v) => (state.timeScale = v));
  slider(sW, 'Fog', 0, 3, 0.05, () => atm.uFogDensity.value * 5200, (v) => (atm.uFogDensity.value = v / 5200));

  // ---------------------------------------------------------------- render
  const sR = section('Render');
  check(sR, 'Clouds', () => flags.clouds, (v) => (flags.clouds = v));
  check(sR, 'Terrain', () => world.terrain.group.visible, (v) => (world.terrain.group.visible = v));
  check(sR, 'Sea', () => world.ocean.group.visible, (v) => (world.ocean.group.visible = v));
  check(sR, 'Ground cover', () => world.flora.group.visible, (v) => (world.flora.group.visible = v));
  check(sR, 'Reflections', () => flags.reflections !== false, (v) => (flags.reflections = v));
  check(sR, 'Shadows', () => renderer.shadowMap.enabled, (v) => { renderer.shadowMap.enabled = v; });
  check(sR, 'Terrain wireframe', () => world.terrain.group.children[0]?.material.wireframe, (v) => world.terrain.group.children.forEach((m) => (m.material.wireframe = v)));
  slider(sR, 'Render scale (0 = auto)', 0, 1, 0.05, () => flags.fixedScale ?? 0, (v) => { flags.fixedScale = v || undefined; if (v) { post.scale = v; post.resize(innerWidth, innerHeight, renderer.getPixelRatio()); } });

  // ---------------------------------------------------------------- props
  const sP = section('Props');
  if (world.props) {
    let pick = world.props.names[0];
    radio(sP, world.props.names.map((n) => n.replace('Prop_', '')), () => pick.replace('Prop_', ''), (v) => (pick = 'Prop_' + v));
    const rP = row(sP);
    btn('Drop in front of me', () => { const x = ctl.pos.x + Math.sin(ctl.yaw) * 2.2, z = ctl.pos.z + Math.cos(ctl.yaw) * 2.2; world.props.place(pick, x, z, Math.random() * 6.28, 1); }, rP);
    btn('Clear all props', () => world.props.clear(), rP);
  }
  const rM = row(el);
  btn('Release mouse', () => document.exitPointerLock?.(), rM);

  addEventListener('keydown', (e) => {
    if (e.code === 'F3' || e.code === 'Backquote') { e.preventDefault(); state.open = !state.open; el.style.display = state.open ? 'block' : 'none'; if (state.open) document.exitPointerLock?.(); }
  });
  let t = 0;
  state.update = (dt, fps) => {
    if (!state.open) return;
    t += dt; if (t < 0.25) return; t = 0;
    fpsHist.push(fps); if (fpsHist.length > 120) fpsHist.shift();
    const g = graph.getContext('2d'); g.clearRect(0, 0, 300, 40);
    g.strokeStyle = '#333'; g.beginPath(); for (const v of [30, 60]) { const y = 40 - v / 90 * 40; g.moveTo(0, y); g.lineTo(300, y); } g.stroke();
    g.strokeStyle = '#8fd16a'; g.beginPath(); fpsHist.forEach((v, i) => { const x = i * 2.5, y = 40 - Math.min(90, v) / 90 * 40; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
    const p = ctl.pos, info = renderer.info.render;
    const w = Object.entries(hero.w).filter(([, v]) => v > 0.03).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
    const D = world.D;
    const mats = ['sand', 'grass', 'dirt', 'forest'].map((n, i) => `${n} ${D.m(p.x, p.z, i).toFixed(1)}`).join(' ');
    statsEl.textContent = `${fps} fps · scale ${Math.round(post.scale * 100)}% · ${info.calls} calls · ${(info.triangles / 1e6).toFixed(2)}M tris
${dn ? 'time ' + dn.label + ' · ' : ''}pos ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}  ground ${world.groundHeight(p.x, p.z).toFixed(2)}
surface ${world.surfaceAt(p.x, p.z)} · ${mats}
water ${isFinite(world.waterSurface(p.x, p.z)) ? world.waterSurface(p.x, p.z).toFixed(2) : '-'} · ${ctl.swimming ? 'swimming' : ctl.wadeDepth > 0.05 ? 'wading ' + ctl.wadeDepth.toFixed(2) : ctl.grounded ? 'grounded' : 'airborne'} · speed ${ctl.speed.toFixed(2)}
anim: ${w}${hero.one ? ' + ' + hero.one.name : ''}
flora: ${JSON.stringify(world.flora.stats())}${editor?.on && editor.hit ? `\nbrush ${editor.hit.x.toFixed(1)}, ${editor.hit.z.toFixed(1)} h ${editor.hit.y.toFixed(2)}` : ''}`;
  };
  return state;
}
