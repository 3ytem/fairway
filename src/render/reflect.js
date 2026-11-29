import * as THREE from 'three';

// Planar reflection of the world in the sea (y = 0), rendered at reduced resolution from a mirrored
// camera with an oblique near plane so nothing under the water leaks in. The sea samples it through
// its own wave normals, so calm water mirrors the cliffs and choppy water breaks them up.
export class Reflection {
  constructor(renderer, scale = 0.35) {
    this.r = renderer; this.scale = scale;
    this.cam = new THREE.PerspectiveCamera();
    this.texMatrix = new THREE.Matrix4();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.uniforms = { uRefl: { value: null }, uReflMatrix: { value: this.texMatrix }, uReflOn: { value: 1 } };
    this.layers = []; // objects to draw in the reflection
  }
  resize(W, H) {
    const w = Math.max(64, W * this.scale | 0), h = Math.max(64, H * this.scale | 0);
    if (this.rt && this.rt.width === w && this.rt.height === h) return;
    this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true });
    this.uniforms.uRefl.value = this.rt.texture;
  }
  render(scene, camera, W, H, hidden) {
    this.resize(W, H);
    const cam = this.cam;
    // mirror the camera about the water plane (three.js Reflector maths)
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    if (camPos.y < 0.05) { this.uniforms.uReflOn.value = 0; return; }
    this.uniforms.uReflOn.value = 1;
    const normal = new THREE.Vector3(0, 1, 0), refPos = new THREE.Vector3(camPos.x, 0, camPos.z);
    const view = refPos.clone().sub(camPos).reflect(normal).negate().add(refPos);
    const rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(camPos);
    const target = refPos.clone().sub(look).reflect(normal).negate().add(refPos);
    cam.position.copy(view);
    cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
    cam.lookAt(target);
    cam.far = camera.far; cam.near = camera.near;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // texture matrix: world -> reflection texture uv
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMatrix.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // oblique near plane = the water plane (Lengyel)
    const pl = this.plane.clone().applyMatrix4(cam.matrixWorldInverse);
    const cp = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const pm = cam.projectionMatrix, q = new THREE.Vector4();
    q.x = (Math.sign(cp.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(cp.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0; q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    cp.multiplyScalar(2.0 / cp.dot(q));
    pm.elements[2] = cp.x; pm.elements[6] = cp.y; pm.elements[10] = cp.z + 1.0 - 0.0; pm.elements[14] = cp.w;
    // draw only what matters in a reflection
    const vis = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    const r = this.r, prev = r.getRenderTarget();
    const sm = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, cam);
    r.shadowMap.autoUpdate = sm;
    r.setRenderTarget(prev);
    hidden.forEach((o, i) => (o.visible = vis[i]));
  }
}
