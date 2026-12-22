// Камера: облёт в меню, удобный вид на поле, вращение, сдвиг, масштаб, тряска.
import * as THREE from 'three';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const ease = k => k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
export class Rig {
  constructor() {
    this.cam = new THREE.PerspectiveCamera(35, 1, .5, 900); this.o = { x: 0, z: 0, dist: 20, pitch: .98, yaw: 0 }; this.c = { ...this.o }; this.home = { ...this.o };
    this.trauma = 0; this.mix = 0; this.from = null; this.mode = 'menu'; this.mouse = { x: 0, y: 0 }; this.ray = new THREE.Raycaster(); this.v = new THREE.Vector3();
  }
  view(w, h, inset) { this.w = w; this.h = h; this.inset = inset; this.cam.aspect = w / h; this.portrait = w < h * .85; }
  pose(o) { const cp = Math.cos(o.pitch), sp = Math.sin(o.pitch); return { p: new THREE.Vector3(o.x + Math.sin(o.yaw) * cp * o.dist, sp * o.dist, o.z + Math.cos(o.yaw) * cp * o.dist), l: new THREE.Vector3(o.x, 0, o.z), fov: 35 }; }
  apply(q) { const c = this.cam; c.position.copy(q.p); c.up.set(0, 1, 0); if (Math.abs(q.p.x - q.l.x) + Math.abs(q.p.z - q.l.z) < 1e-3) c.up.set(0, 0, -1); c.lookAt(q.l); if (c.fov !== q.fov) c.fov = q.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); }
  // Вписать поле в свободную часть экрана (между верхней и нижней панелями)
  fit(hw, hh) {
    const I = this.inset, o = { x: 0, z: 0, dist: 20, pitch: this.portrait ? 1.13 : .985, yaw: 0 }; const L = -1 + 2 * I.l / this.w, R = 1 - 2 * I.r / this.w, T = 1 - 2 * I.t / this.h, B = -1 + 2 * I.b / this.h;
    const box = () => { this.apply(this.pose(o)); let a = 9, b = -9, c = 9, d = -9; for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [-.1, .35]) { this.v.set(x * (hw + .45), y, z * (hh + .45)).project(this.cam); a = Math.min(a, this.v.x); b = Math.max(b, this.v.x); c = Math.min(c, this.v.y); d = Math.max(d, this.v.y); } return [a, b, c, d]; };
    for (let k = 0; k < 26; k++) { const [a, b, c, d] = box(); const s = Math.max((b - a) / (R - L), (d - c) / (T - B)); o.dist *= lerp(1, s, .8); const cx = (a + b) / 2 - (L + R) / 2, cy = (c + d) / 2 - (T + B) / 2; const u = o.dist * Math.tan(35 * Math.PI / 360); o.x += cx * u * this.cam.aspect * .8; o.z -= cy * u / Math.sin(o.pitch) * .8; }
    this.home = { ...o }; this.lim = { hw, hh }; return o;
  }
  menuPose(lz, t) { const a = this.w / this.h, fov = a < 1 ? 50 : 34, hf = Math.atan(Math.tan(fov * Math.PI / 360) * a), need = 5.7; const D = Math.max(need / Math.tan(hf) * (a < 1 ? 1.04 : 1.06), 10.5) + 1.2; const up = a < 1 ? D * .19 : D * .100, m = this.mouse; const s = Math.sin(t * .16);
    return { p: new THREE.Vector3(s * 1.6 + m.x * .8, 1.75 + D * .035 + Math.sin(t * .21) * .2 - m.y * .3, lz + D), l: new THREE.Vector3(m.x * .2, 1.0 - up, lz), fov }; }
  winPose(hw, hh, t) { const a = this.w / this.h, D = Math.max(hh + 9.5, (hw + 2.4) / (Math.tan(.35) * Math.min(a, 1.7)) * .92); const s = Math.sin(t * .12) * .16; return { p: new THREE.Vector3(Math.sin(s) * D, D * .34 + 1.4, Math.cos(s) * D), l: new THREE.Vector3(0, a < 1 ? 1.0 : 2.2, -hh * .5), fov: a < 1 ? 50 : 40 }; }
  go(mode, dur = 1.7) { this.from = { p: this.cam.position.clone(), l: this.look?.clone() || new THREE.Vector3(), fov: this.cam.fov }; this.mode = mode; this.k = 0; this.dur = dur; }
  reset() { Object.assign(this.o, this.home); }
  get moved() { const a = this.o, b = this.home; return Math.abs(a.dist - b.dist) > .6 || Math.abs(a.yaw - b.yaw) > .06 || Math.abs(a.pitch - b.pitch) > .06 || Math.hypot(a.x - b.x, a.z - b.z) > .6; }
  orbit(dx, dy) { this.o.yaw = clamp(this.o.yaw - dx * .0046, -1.25, 1.25); this.o.pitch = clamp(this.o.pitch + dy * .0040, .42, 1.50); }
  pan(dx, dy) { const o = this.o, k = 2 * o.dist * Math.tan(35 * Math.PI / 360) / this.h, c = Math.cos(o.yaw), s = Math.sin(o.yaw), y = dy / Math.max(.5, Math.sin(o.pitch)); o.x -= (dx * c + y * s) * k; o.z -= (-dx * s + y * c) * k; this.bound(); }
  bound() { const o = this.o, l = this.lim; if (!l) return; o.x = clamp(o.x, -l.hw - 1, l.hw + 1); o.z = clamp(o.z, -l.hh - 1, l.hh + 2.5); }
  zoom(f, px, py) { const o = this.o, g = this.ground(px, py), d = clamp(o.dist * f, 6, this.home.dist * 1.55), k = 1 - d / o.dist; if (g && d < this.home.dist * 1.02) { o.x += (g.x - o.x) * k; o.z += (g.z - o.z) * k; } o.dist = d; if (d >= this.home.dist * .995 && f > 1) { const q = clamp((d / this.home.dist - .9) * 3, 0, .5); o.x = lerp(o.x, this.home.x, q); o.z = lerp(o.z, this.home.z, q); } this.bound(); }
  setRay(px, py) { this.ray.setFromCamera({ x: px / this.w * 2 - 1, y: 1 - py / this.h * 2 }, this.cam); return this.ray.ray; }
  ground(px, py) { const r = this.setRay(px, py), t = -r.origin.y / r.direction.y; return t > 0 && t < 400 ? { x: r.origin.x + r.direction.x * t, z: r.origin.z + r.direction.z * t } : null; }
  shake(k) { this.trauma = Math.min(1.25, this.trauma + k); }
  update(dt, t, W) {
    const c = this.c, o = this.o, f = 1 - Math.exp(-dt * 11); for (const k in o) c[k] += (o[k] - c[k]) * f;
    let q = this.mode === 'menu' ? this.menuPose(W.lettersZ, t) : this.mode === 'win' ? this.winPose(W.hw, W.hh, t) : this.pose(c);
    if (this.from) { this.k = Math.min(1, this.k + dt / this.dur); const e = ease(this.k), F = this.from; const lift = Math.sin(e * Math.PI) * F.p.distanceTo(q.p) * .10; q = { p: F.p.clone().lerp(q.p, e), l: F.l.clone().lerp(q.l, e), fov: lerp(F.fov, q.fov, e) }; q.p.y += lift; if (this.k >= 1) this.from = null; }
    this.look = q.l.clone(); this.trauma = Math.max(0, this.trauma - dt * 1.25);
    if (this.trauma > 0) { const s = this.trauma ** 2 * q.p.distanceTo(q.l) * .035, n = (a) => Math.sin(t * 61 + a * 9) * .6 + Math.sin(t * 97 + a * 23) * .4; q.p.x += n(1) * s; q.p.y += n(2) * s; q.l = q.l.clone(); q.l.x += n(3) * s * .7; q.l.z += n(4) * s * .7; }
    this.apply(q); return this.from;
  }
}
