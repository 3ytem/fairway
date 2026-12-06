// Saving the edited map in the browser (IndexedDB), and exporting / importing it as a file.
// File format (.fwmap): 4-byte magic 'FWM1', uint32 JSON length, JSON meta, then Float32 heights,
// then RGBA mask, then RGBA mask2 (all N*N).
const DB = 'fairway', STORE = 'maps', KEY = 'current';

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
export async function saveMap(map) {
  const d = await db();
  await new Promise((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(packMap(map), KEY); t.oncomplete = res; t.onerror = () => rej(t.error); });
}
export async function loadSavedMap(accept = () => true) {
  try {
    const d = await db();
    const buf = await new Promise((res, rej) => { const t = d.transaction(STORE, 'readonly'); const r = t.objectStore(STORE).get(KEY); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const m = buf ? unpackMap(buf) : null;
    return m && accept(m) ? m : null;
  } catch (e) { console.warn('saved map', e); return null; }
}
export async function clearSavedMap() {
  const d = await db();
  await new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(KEY); t.oncomplete = res; });
}
export function packMap({ meta, H, mask, mask2, scar }) {
  if (scar) { const h = new Float32Array(H.length); for (let k = 0; k < H.length; k++) h[k] = H[k] - scar[k]; H = h; }   // without the worms' scars
  const js = new TextEncoder().encode(JSON.stringify(meta));
  const pad = (4 - ((8 + js.length) % 4)) % 4;
  const out = new Uint8Array(8 + js.length + pad + H.byteLength + mask.byteLength + mask2.byteLength);
  out.set([70, 87, 77, 49]); new DataView(out.buffer).setUint32(4, js.length + pad, true);
  out.set(js, 8); out.fill(32, 8 + js.length, 8 + js.length + pad);
  let o = 8 + js.length + pad;
  out.set(new Uint8Array(H.buffer, H.byteOffset, H.byteLength), o); o += H.byteLength;
  out.set(mask, o); o += mask.byteLength; out.set(mask2, o);
  return out.buffer;
}
export function unpackMap(buf) {
  const u = new Uint8Array(buf);
  if (u[0] !== 70 || u[1] !== 87 || u[2] !== 77 || u[3] !== 49) throw new Error('not a Fairway map');
  const jl = new DataView(buf).getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + jl)));
  const N = meta.n; let o = 8 + jl;
  const H = new Float32Array(buf.slice(o, o + N * N * 4)); o += N * N * 4;
  const mask = new Uint8Array(buf.slice(o, o + N * N * 4)); o += N * N * 4;
  const mask2 = new Uint8Array(buf.slice(o, o + N * N * 4));
  return { meta, H, mask, mask2 };
}
export function downloadMap(map, name = 'fairway.fwmap') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([packMap(map)], { type: 'application/octet-stream' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
