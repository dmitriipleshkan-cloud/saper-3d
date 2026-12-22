// Эффекты: комья дёрна, крошка, пыль, взрывы, искры, салют, цветы.
import * as THREE from 'three';
import { U, patchCommon, SEA } from './world.js';

const R = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);

// Кольцевой буфер частиц: параметры пишутся один раз при рождении, дальше всё считает видеокарта.
class Pool {
  constructor(geo, mat, n, attrs, scene, opt = {}) {
    const g = this.g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    this.n = n; this.i = 0; this.a = attrs.map(k => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; });
    this.a[0].array.fill(-999); g.instanceCount = n; this.lo = n; this.hi = -1; this.until = 0;
    this.m = new THREE.Mesh(g, mat); this.m.frustumCulled = false; this.m.visible = false; Object.assign(this.m, opt); scene.add(this.m);
  }
  add(life, ...v) { const i = this.i; this.i = (i + 1) % this.n; v.forEach((q, k) => this.a[k].array.set(q, i * 4)); this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); this.until = Math.max(this.until, v[0][3] + life); }
  flush(t) { this.m.visible = t < this.until; if (this.hi < 0) return; for (const b of this.a) { b.clearUpdateRanges(); b.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); b.needsUpdate = true; } this.lo = this.n; this.hi = -1; }
  clear() { this.a[0].array.fill(-999); this.lo = 0; this.hi = this.n - 1; this.until = 0; }
}

const BALL = /* glsl */`attribute vec4 aP,aV,aC; uniform float uTime;
mat3 rotA(vec3 a,float t){ float c=cos(t),s=sin(t); vec3 q=a*(1.-c); return mat3(c+a.x*q.x,a.x*q.y+a.z*s,a.x*q.z-a.y*s, a.y*q.x-a.z*s,c+a.y*q.y,a.y*q.z+a.x*s, a.z*q.x+a.y*s,a.z*q.y-a.x*s,c+a.z*q.z); }
void fly(vec3 q,vec3 n,out vec3 P,out vec3 N){ float a=uTime-aP.w, L=aV.w; if(a<0.||a>L||aP.w<-900.){ P=vec3(0.,-99.,0.); N=vec3(0.,1.,0.); return; }
  float G=13.; float fl=-.10; float tl=(aV.y+sqrt(max(aV.y*aV.y+2.*G*(aP.y-fl),0.)))/G; float b=min(a,tl); vec3 ax=normalize(vec3(sin(aP.w*91.+aV.x*7.),cos(aV.z*13.+aP.x),sin(aP.z*5.))); mat3 m=rotA(ax,b*(5.+fract(aP.x*7.)*9.));
  float s=aC.w*smoothstep(0.,.06,a)*(1.-smoothstep(L*.55,L,a)); P=aP.xyz+vec3(aV.x*b,aV.y*b-.5*G*b*b,aV.z*b)+m*q*s; N=m*n; }`;

export class Fx {
  constructor(gfx, world, boomTex) {
    this.g = gfx; this.w = world; const low = gfx.q.id === 'low';
    const lit = (key, dbl, vc) => { const m = patchCommon(new THREE.MeshLambertMaterial({ side: dbl ? THREE.DoubleSide : THREE.FrontSide, vertexColors: vc }), key, { parsV: BALL.replace('uniform float uTime;', '') + ' varying vec3 vC;', parsF: 'varying vec3 vC,vWPos;', vs: s => { s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 bP_,objectNormal; fly(position,normal,bP_,objectNormal); vC=aC.rgb;').replace('#include <begin_vertex>', 'vec3 transformed=bP_; vWPos=bP_;'); }, fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=vC;'); } }); return m; };
    const dep = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); dep.onBeforeCompile = s => { s.uniforms.uTime = U.time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + BALL).replace('#include <begin_vertex>', 'vec3 transformed,n_; fly(position,vec3(0.,1.,0.),transformed,n_);'); }; dep.customProgramCacheKey = () => 'dball';
    const crumb = new THREE.IcosahedronGeometry(1, 0); { const p = crumb.attributes.position; for (let i = 0; i < p.count; i++) { const k = .75 + .5 * Math.abs(Math.sin(p.getX(i) * 9.1 + p.getY(i) * 4.7 + p.getZ(i) * 6.3)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .8, p.getZ(i) * k); } crumb.computeVertexNormals(); }
    this.crumbs = new Pool(crumb, lit('crumb', false, false), low ? 900 : 3600, ['aP', 'aV', 'aC'], world.scene, { castShadow: !low, receiveShadow: true, customDepthMaterial: dep });
    this.clods = new Pool(this.clodGeo(), lit('clod', true, true), low ? 160 : 520, ['aP', 'aV', 'aC'], world.scene, { castShadow: !low, receiveShadow: true, customDepthMaterial: dep });
    const quad = new THREE.PlaneGeometry(1, 1);
    const W = world.water, soft = { uTime: U.time, tDepth: W.tDepth, res: W.res, inv: W.inv, cam: W.cam, sunCol: U.sunCol, amb: W.amb };
    const SOFT = `uniform sampler2D tDepth; uniform vec2 res; uniform mat4 inv; uniform vec3 cam; float softK(vec3 w,float r){ vec2 u=gl_FragCoord.xy/res; float d=textureLod(tDepth,u,0.).x; vec4 p=inv*vec4(u*2.-1.,d*2.-1.,1.); return clamp((length(p.xyz/p.w-cam)-length(w-cam))/r,0.,1.); }`;
    const pre = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
    // пыль и дым
    this.puffs = new Pool(quad, new THREE.ShaderMaterial({ ...pre, uniforms: { ...soft, t: U.tPuff }, vertexShader: `attribute vec4 aP,aV,aC,aS; uniform float uTime; varying vec2 vUv; varying vec4 vC; varying vec3 vW; varying float vR;
      void main(){ float a=uTime-aP.w,L=aV.w; float k=a/L; if(k<0.||k>1.||aP.w<-900.){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 p=aP.xyz+aV.xyz*(1.-exp(-aS.w*a))/aS.w; float s=mix(aS.x,aS.y,1.-pow(1.-k,2.5)); float r=aS.z+a*.35*sign(aS.z-3.); vec2 q=mat2(cos(r),sin(r),-sin(r),cos(r))*position.xy*s; vec4 v=viewMatrix*vec4(p,1.); v.xy+=q; vW=(vec4(v.xyz-viewMatrix[3].xyz,0.)*viewMatrix).xyz; vR=s*.4; vUv=uv; vC=vec4(aC.rgb,aC.a*smoothstep(0.,.06,k)*pow(1.-k,1.6)); gl_Position=projectionMatrix*v; }`,
      fragmentShader: SOFT + `uniform sampler2D t; uniform vec3 sunCol; uniform float amb; varying vec2 vUv; varying vec4 vC; varying vec3 vW; varying float vR; void main(){ vec4 c=texture2D(t,vUv); float a=c.a*vC.a*softK(vW,vR); if(a<.003)discard; vec3 l=vC.rgb*(sunCol*.24*c.r+vec3(.30,.36,.42)*amb*.8); gl_FragColor=vec4(l*a,a); }` }), low ? 160 : 500, ['aP', 'aV', 'aC', 'aS'], world.fx, { renderOrder: 2 });
    // огненный шар из симуляции
    this.booms = new Pool(quad, new THREE.ShaderMaterial({ ...pre, uniforms: { ...soft, t: { value: boomTex } }, vertexShader: `attribute vec4 aP,aV; uniform float uTime; varying vec2 vUv; varying float vK,vH; varying vec3 vW; 
      void main(){ float a=uTime-aP.w,L=aV.w; vK=a/L; if(vK<0.||vK>1.||aP.w<-900.){ gl_Position=vec4(2.,2.,2.,1.); return; } float s=aV.x*(1.+.12*vK); vec4 v=viewMatrix*vec4(aP.xyz,1.); float r=aV.y; vec2 q=position.xy*vec2(sign(aV.z),1.); q.y+=.235; q=mat2(cos(r),sin(r),-sin(r),cos(r))*q; v.xy+=q*s; vW=(vec4(v.xyz-viewMatrix[3].xyz,0.)*viewMatrix).xyz; vH=s; vUv=uv; gl_Position=projectionMatrix*v; }`,
      fragmentShader: SOFT + `uniform sampler2D t; uniform vec3 sunCol; uniform float amb; varying vec2 vUv; varying float vK,vH; varying vec3 vW;
      vec3 fr(float i){ i=clamp(i,0.,63.); float r=floor(i/8.),c=i-r*8.; vec2 u=clamp(vUv,.004,.996); return textureLod(t,vec2((c+u.x)/8.,1.-(r+1.-u.y)/8.),0.).rgb; }
      void main(){ float f=vK*63.; vec3 a=mix(fr(floor(f)),fr(floor(f)+1.),fract(f)); vec2 e2=min(vUv,1.-vUv); float edge=smoothstep(0.,.24,e2.x)*smoothstep(0.,.20,e2.y); float d=a.b*edge*(1.-smoothstep(.45,1.,vK)); d*=mix(1.,softK(vW,.5),.75); if(d<.003&&a.g<.01)discard; float h=a.g*edge; float L=a.r*a.r*1.35;
        vec3 sm=mix(vec3(.34,.27,.20),vec3(.42,.40,.38),smoothstep(.15,.6,vK))*(sunCol*.34*L+vec3(.30,.36,.42)*amb*.55); float q=pow(h,2.6); vec3 fi=vec3(1.,.30,.045)*h*h*3.2+vec3(1.,.56,.14)*q*7.5+vec3(1.,.86,.6)*pow(h,9.)*13.; fi*=1.-smoothstep(.22,.42,vK)*.7;
        gl_FragColor=vec4(sm*d*(1.-h*.85)+fi*min(1.,d*1.6+.0),d*(1.-.15*h)); }` }), 160, ['aP', 'aV'], world.fx, { renderOrder: 3 });
    // искры и салют
    this.sparks = new Pool(quad, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: soft, vertexShader: `attribute vec4 aP,aV,aC,aS; uniform float uTime; varying vec2 vUv; varying vec3 vC,vW;
      void main(){ float a=uTime-aP.w,L=aV.w,k=a/L; if(k<0.||k>1.||aP.w<-900.){ gl_Position=vec4(2.,2.,2.,1.); return; } float D=aS.y,G=aS.z; float e=exp(-D*a); vec3 p=aP.xyz+aV.xyz*(1.-e)/D; p.y-=G*(a/D-(1.-e)/(D*D)); vec3 vel=aV.xyz*e; vel.y-=G*(1.-e)/D; vec4 v=viewMatrix*vec4(p,1.); vec3 vv=mat3(viewMatrix)*vel; float sp=length(vv.xy); vec2 d=sp>.001?vv.xy/sp:vec2(0.,1.); float s=aS.x*(1.-.55*k); vec2 q=position.xy*s; v.xy+=vec2(-d.y,d.x)*q.x+d*q.y*(1.+min(sp*aS.w,14.)); vW=(vec4(v.xyz-viewMatrix[3].xyz,0.)*viewMatrix).xyz; vUv=uv; float tw=.75+.25*sin(uTime*38.+aP.w*70.+aV.x*30.); vC=aC.rgb*pow(1.-k,1.35)*mix(1.,tw,smoothstep(.3,.7,k)); gl_Position=projectionMatrix*v; }`,
      fragmentShader: SOFT + `varying vec2 vUv; varying vec3 vC,vW; void main(){ vec2 p=vUv*2.-1.; float d=exp(-dot(p,p)*3.2)-.04; if(d<=0.)discard; gl_FragColor=vec4(vC*d*step(.0001,softK(vW,.05)),1.); }` }), low ? 1600 : 5200, ['aP', 'aV', 'aC', 'aS'], world.fx, { renderOrder: 4 });
    // цветы на месте мин после победы
    this.flowerMat = patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, side: THREE.DoubleSide }), 'flower', { parsV: 'attribute vec4 aT; attribute vec3 aCol; varying vec3 vC; ', parsF: 'varying vec3 vC,vWPos; uniform float uNight;', vs: s => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n { float k_=clamp((uTime-aT.x)/.8,0.,1.); float e_=k_<=0.?0.:1.+2.7*pow(k_-1.,3.)+1.7*pow(k_-1.,2.); transformed*=e_; transformed.xz+=vec2(sin(uTime*1.7+aT.y),cos(uTime*1.4+aT.y))*.02*uWind; vC=mix(vec3(1.,.72,.10),aCol,color.a); }`); }, fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=vC;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*(.10+uNight*.55);'); } });
    this.pools = [this.crumbs, this.clods, this.puffs, this.booms, this.sparks]; this.queue = [];
  }
  clodGeo() {
    const box = new THREE.BoxGeometry(.62, .2, .62, 4, 2, 4).toNonIndexed(), p = box.attributes.position, P = [], N = [], C = []; const w = (x, y, z) => { const a = Math.sin(x * 17 + z * 9 + y * 5) * .5 + Math.sin(x * 7 - z * 21) * .5; const c = 1 - .22 * Math.max(0, Math.hypot(x, z) - .28); return [x * c + a * .025, (y - .04) * (1 + a * .25) - (.31 - Math.max(Math.abs(x), Math.abs(z)) < .01 ? .03 * a : 0), z * c + a * .025]; };
    for (let i = 0; i < p.count; i++) { const v = w(p.getX(i), p.getY(i), p.getZ(i)); P.push(...v); const top = p.getY(i) > .09; const k = .75 + .4 * Math.random(); C.push(...(top ? [.09 * k, .20 * k, .03 * k] : [.24 * k, .13 * k, .058 * k])); }
    const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g0.computeVertexNormals(); N.push(...g0.attributes.normal.array);
    for (let i = 0; i < 90; i++) { const x = R(-.29, .29), z = R(-.29, .29), a = R(6.28), h = R(.12, .24), l = R(.02, .1), s = .016; const cx = Math.cos(a), cz = Math.sin(a); P.push(x - cz * s, .05, z + cx * s, x + cz * s, .05, z - cx * s, x + cx * l, .05 + h, z + cz * l); for (let k = 0; k < 3; k++) N.push(cx * .3, .9, cz * .3); const c = R(.75, 1.15); C.push(.05, .13, .02, .05, .13, .02, .30 * c, .58 * c, .07); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return g;
  }
  at(delay, fn) { this.queue.push([this.t + delay, fn]); }

  /* вскопать клетку */
  dig(x, z, delay = 0, k = 1) {
    const t = this.t + delay, a = R(6.28), s = R(.7, 1.5) * k;
    this.clods.add(k < 1 ? .8 : 1.1, [x, .05, z, t], [Math.cos(a) * s, R(4.0, 5.6) * Math.sqrt(k), Math.sin(a) * s, R(.85, 1.05)], [1, 1, 1, (k < 1 ? .55 : .85) * R(.8, 1.1)]);
    const n = Math.round((k > .7 ? 11 : 4) * (this.g.q.id === 'low' ? .5 : 1)); for (let i = 0; i < n; i++) { const b = R(6.28), v = R(.4, 1.9), soil = Math.random() < .55, c = R(.7, 1.2); this.crumbs.add(1.6, [x + R(-.3, .3), .02, z + R(-.3, .3), t], [Math.cos(b) * v, R(1.8, 4.6), Math.sin(b) * v, R(.8, 1.5)], soil ? [.26 * c, .14 * c, .06 * c, R(.018, .05)] : [.86 * c, .66 * c, .40 * c, R(.012, .034)]); }
    if (k > .7 || Math.random() < .4) this.puffs.add(.9, [x, .1, z, t], [R(-.3, .3), .5, R(-.3, .3), R(.5, .85)], [.86, .70, .48, .34], [.35, 1.25, R(6.28), 3]);
  }
  poke(x, z, delay = 0) { const t = this.t + delay; for (let i = 0; i < 9; i++) { const b = R(6.28), v = R(.4, 1.3), c = R(.7, 1.2); this.crumbs.add(1.2, [x, .1, z, t], [Math.cos(b) * v, R(1.2, 2.8), Math.sin(b) * v, R(.6, 1.1)], Math.random() < .5 ? [.24 * c, .13 * c, .055 * c, R(.014, .034)] : [.20 * c, .42 * c, .05 * c, R(.012, .026)]); } this.puffs.add(.6, [x, .12, z, t], [0, .3, 0, .5], [.72, .66, .45, .22], [.25, .8, R(6.28), 3]); }

  /* взрыв */
  boom(x, z, k = 1, first = false) {
    const t = this.t, low = this.g.q.id === 'low'; this.booms.add(3, [x, .05, z, t], [first ? 5.4 : 3.1 * k, R(-.18, .18), R(-1, 1), first ? 2.6 : R(1.7, 2.2)]);
    if (first) this.booms.add(3, [x + R(-.4, .4), .0, z + R(-.4, .4), t + .05], [3.6, R(-.5, .5), R(-1, 1), 2.1]);
    const n = (first ? 95 : 26) * (low ? .4 : 1); for (let i = 0; i < n; i++) { const b = R(6.28), e = R(.35, 1.35), v = R(3, first ? 13 : 8), c = R(.5, 1.15), h = Math.cos(e); this.crumbs.add(2.4, [x + R(-.2, .2), .1, z + R(-.2, .2), t], [Math.cos(b) * h * v, Math.sin(e) * v, Math.sin(b) * h * v, R(1.1, 2.3)], Math.random() < .6 ? [.20 * c, .11 * c, .05 * c, R(.025, first ? .095 : .065)] : [.80 * c, .60 * c, .36 * c, R(.02, .05)]); }
    for (let i = 0; i < (first ? 9 : 3); i++) { const b = R(6.28), v = R(2, first ? 6 : 3.6); this.clods.add(1.8, [x, .2, z, t], [Math.cos(b) * v, R(5, first ? 11 : 8), Math.sin(b) * v, R(1.2, 1.8)], [.8, .75, .7, R(.35, .8)]); }
    const sp = (first ? 150 : 38) * (low ? .4 : 1); for (let i = 0; i < sp; i++) { const b = R(6.28), e = R(-.1, 1.4), v = R(4, first ? 24 : 14), h = Math.cos(e), c = R(3, 16); this.sparks.add(1.6, [x, .3, z, t], [Math.cos(b) * h * v, Math.sin(e) * v + 1, Math.sin(b) * h * v, R(.35, first ? 1.5 : .9)], [c, c * R(.30, .52), c * .07, 1], [R(.03, .065), 2.6, 9, .20]); }
    const ring = first ? 26 : 8; for (let i = 0; i < ring; i++) { const b = i / ring * 6.283 + R(.2), v = first ? R(7, 10) : R(3, 5); this.puffs.add(1.8, [x, .16, z, t], [Math.cos(b) * v, R(.1, .7), Math.sin(b) * v, R(.8, 1.6)], [.80, .66, .47, first ? .42 : .3], [.4, R(1.5, 2.6), R(6.28), 3.2]); }
    const f = this.w.flash; if (first || f.intensity < 60) { f.position.set(x, 1.5, z); f.intensity = first ? 520 : 170; f.color.setRGB(1, .56, .24); } this.w.shock(x, z, first ? 1.35 : .55);
  }
  splash(x, z) { const t = this.t; for (let i = 0; i < 26; i++) { const b = R(6.28), v = R(.3, 1.6); this.sparks.add(1, [x, SEA, z, t], [Math.cos(b) * v, R(2, 5.2), Math.sin(b) * v, R(.5, .95)], [.5, .75, .8, 1], [R(.05, .1), .8, 10, .06]); } this.puffs.add(.8, [x, SEA + .1, z, t], [0, 1.2, 0, .7], [1, 1, 1, .5], [.3, 1.3, R(6), 3]); this.w.shock(x, z, .4); }

  /* салют */
  rocket(x, z, h, col, delay = 0) {
    const t0 = this.t + delay, up = .85; for (let i = 0; i < 26; i++) { const k = i / 26; this.sparks.add(1, [x + Math.sin(k * 9) * .06, SEA + h * (1 - (1 - k) ** 2), z, t0 + k * up], [R(-.3, .3), R(-1.4, -.2), R(-.3, .3), R(.25, .6)], [5, 3, 1.1, 1], [.055, 1.5, 2, .12]); }
    this.at(delay + up, () => { const kind = Math.random(), n = this.g.q.id === 'low' ? 90 : 210, V = R(7.5, 10.5), y = SEA + h, c2 = Math.random() < .45 ? [9, 9, 8] : col;
      for (let i = 0; i < n; i++) { const u = 1 - 2 * (i + .5) / n, a = i * 2.39996, r = Math.sqrt(1 - u * u); let v = V * (kind < .3 ? (i % 2 ? .55 : 1) : R(.9, 1.05)); if (kind > .82) v *= .75 + .35 * Math.abs(Math.sin(a * 2.5)); const c = kind < .3 && i % 2 ? c2 : col, g = R(.7, 1.25); this.sparks.add(2.6, [x, y, z, this.t], [Math.cos(a) * r * v, u * v + .8, Math.sin(a) * r * v, R(1.35, 2.3)], [c[0] * g, c[1] * g, c[2] * g, 1], [R(.09, .13), 1.55, 3.1, .30]); }
      for (let i = 0; i < 22; i++) this.sparks.add(.3, [x, y, z, this.t], [R(-1, 1), R(-1, 1), R(-1, 1), .22], [14, 13, 11, 1], [1.1, 1, 0, 0]);
      const f = this.w.flash; f.position.set(x * .7, h * .62, z * .7); f.color.setRGB(...col.map(v => v / 10)); f.intensity = 330; this.onBurst?.(x, z, h); });
  }
  bloomFlowers(cells, delayOf) {
    this.clearFlowers(); const T = [], C = [], M = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); const cols = [[1, .12, .30], [1, .36, .62], [1, .97, .93], [1, .55, .05], [.72, .30, 1], [1, .82, .12]];
    for (const [x, z] of cells) { const d = delayOf(x, z), base = Math.floor(R(6)), n = this.g.q.id === 'low' ? 2 : 4; for (let i = 0; i < n; i++) { const a = i / n * 6.283 + R(.8), r = i ? R(.18, .30) : 0; e.set(R(-.35, .35) + .25, R(6.28), R(-.35, .35)); q.setFromEuler(e); const s = i ? R(.62, .95) : R(1.15, 1.5); m.compose(new THREE.Vector3(x + Math.cos(a) * r, .20 + R(.09), z + Math.sin(a) * r), q, new THREE.Vector3(s, s, s)); M.push(m.clone()); T.push(this.t + d + i * .07, R(6), 0, 0); C.push(...cols[(base + (i ? 1 : 0)) % 6]); } }
    const g = this.w.models.flower.clone(); g.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(T), 4)); g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(C), 3)); const f = this.flowers = new THREE.InstancedMesh(g, this.flowerMat, M.length); M.forEach((x, i) => f.setMatrixAt(i, x)); f.castShadow = f.receiveShadow = true; f.frustumCulled = false; this.w.scene.add(f);
  }
  clearFlowers() { if (this.flowers) { this.w.scene.remove(this.flowers); this.flowers.geometry.dispose(); this.flowers.dispose(); this.flowers = null; } }
  reset() { this.queue.length = 0; this.pools.forEach(p => p.clear()); this.clearFlowers(); }
  update(t) { this.t = t; if (this.queue.length) { const q = this.queue; this.queue = []; for (const e of q) if (e[0] <= t) e[1](); else this.queue.push(e); } for (const p of this.pools) p.flush(t); }
}
