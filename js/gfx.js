// Рендер: качество, буферы, запечённые текстуры, постобработка.
import * as THREE from 'three';

export const QUALITY = {
  low:  { id: 'low',  dpr: 1,    msaa: 0, shadow: 1024, blades: 26000,  seg: 3, px: 14, bladeSeg: 2, dof: false, ssr: false, grassShadow: false, lamps: 2, shadowEvery: 2 },
  mid:  { id: 'mid',  dpr: 1.5,  msaa: 4, shadow: 2048, blades: 70000,  seg: 6, px: 20, bladeSeg: 3, dof: true,  ssr: true,  grassShadow: true,  lamps: 4, shadowEvery: 2 },
  high: { id: 'high', dpr: 2,    msaa: 4, shadow: 4096, blades: 150000, seg: 10, px: 28, bladeSeg: 4, dof: true, ssr: true,  grassShadow: true,  lamps: 4, shadowEvery: 1 },
};

export const NOISE = /* glsl */`
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float pnoise(vec2 p,float per){ vec2 i=floor(p),f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(normalize(h22(mod(i+o,per))*2.-1.+1e-4), f-o)
  return mix(mix(G(vec2(0,0)),G(vec2(1,0)),u.x),mix(G(vec2(0,1)),G(vec2(1,1)),u.x),u.y); }
float pfbm(vec2 p,float per,int oct){ float a=.5,s=0.; for(int i=0;i<oct;i++){ s+=a*pnoise(p,per); p*=2.; per*=2.; a*=.5; } return s; }
vec3 worley(vec2 p,float per){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.,id=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); vec2 c=mod(i+o,per); vec2 r=o+h22(c)-f; float d=dot(r,r); if(d<a){b=a;a=d;id=h21(c+7.);} else if(d<b) b=d; } return vec3(sqrt(a),sqrt(b),id); }
`;

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

export class Gfx {
  constructor(canvas, quality) {
    this.canvas = canvas;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // в sRGB переводит финальный проход
    r.toneMapping = THREE.NoToneMapping;
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.info.autoReset = false;
    this.aniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scale = 1;
    this.setQuality(quality);
    this.buildPost();
  }
  setQuality(q) { this.q = QUALITY[q]; this.scale = 1; }
  pass(mat, target, clear = false) {
    this.quad.material = mat; this.r.setRenderTarget(target);
    if (clear) this.r.clear();
    this.r.render(this.qScene, this.qCam);
  }
  mat(fs, uniforms = {}, extra = {}) {
    return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fs, uniforms, depthTest: false, depthWrite: false, ...extra });
  }
  // Запечь бесшовную текстуру шейдером
  bake(size, fs, { srgb = false, float = false, mips = true, w = size, h = size, uniforms = {} } = {}) {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: float ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: mips,
      minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: this.aniso,
    });
    const m = this.mat(NOISE + fs, uniforms);
    this.pass(m, rt); this.r.setRenderTarget(null); m.dispose();
    return rt.texture;
  }
  buildTextures() {
    const big = this.q.id === 'low' ? 512 : 1024;
    this.tex = {
      // R fbm, G ячейки, B крупный шум, A мелкое зерно
      noise: this.bake(512, `void main(){ vec2 p=vUv; vec3 w=worley(p*16.,16.); gl_FragColor=vec4(pfbm(p*8.,8.,6)*.9+.5, w.x, pfbm(p*4.+3.7,4.,3)*1.1+.5, pfbm(p*64.,64.,3)+.5); }`),
      // Песок: RG нормаль, B яркость, A камешки
      sand: this.bake(big, `
        float H(vec2 p){ float rip=pfbm(p*vec2(5.,5.)+pfbm(p*3.,3.,2)*.0,5.,3)*.55; float g=pnoise(p*150.,150.)*.05+pnoise(p*70.,70.)*.07;
          vec3 w=worley(p*26.,26.); float peb=step(.78,w.z)*smoothstep(.30,.05,w.x)*.34; vec3 w2=worley(p*62.+.5,62.); peb=max(peb,step(.70,w2.z)*smoothstep(.36,.06,w2.x)*.13);
          return rip*.5+g+peb; }
        void main(){ vec2 e=vec2(1./${big}.,0.); float h=H(vUv); vec2 n=vec2(H(vUv+e.xy)-H(vUv-e.xy),H(vUv+e.yx)-H(vUv-e.yx))*${(big / 2).toFixed(1)}*.05;
          vec3 w=worley(vUv*26.,26.); float peb=step(.78,w.z)*smoothstep(.26,.14,w.x); vec3 w2=worley(vUv*62.+.5,62.); float p2=step(.70,w2.z)*smoothstep(.32,.18,w2.x);
          float tone=.5+.22*pfbm(vUv*7.,7.,4)+.30*(h21(floor(vUv*${big}.))-.5)*.55; tone=mix(tone,.18+.7*fract(w.z*37.),peb*.75); tone=mix(tone,.22+.6*fract(w2.z*53.),p2*.6);
          gl_FragColor=vec4(clamp(n*.5+.5,0.,1.),clamp(tone,0.,1.),max(peb,p2)); }`),
      // Рябь: RG нормаль, B высота
      waves: this.bake(512, `
        float H(vec2 p){ return pfbm(p*5.,5.,4)*.9+.35*abs(pnoise(p*9.+2.,9.))+.12*pnoise(p*26.,26.); }
        void main(){ vec2 e=vec2(1./512.,0.); vec2 n=vec2(H(vUv+e.xy)-H(vUv-e.xy),H(vUv+e.yx)-H(vUv-e.yx))*256.*.075; gl_FragColor=vec4(clamp(n*.5+.5,0.,1.),H(vUv)*.5+.5,1.); }`, { float: true }),
      // Сетка солнечных бликов на дне
      caustic: this.bake(512, `void main(){ vec2 p=vUv; vec2 q=p+.035*vec2(pfbm(p*4.,4.,3),pfbm(p*4.+5.3,4.,3)); vec3 a=worley(q*7.,7.); float l=1.-smoothstep(0.,.34,a.y-a.x); vec3 b=worley(q*11.+.37,11.); float m=1.-smoothstep(0.,.36,b.y-b.x);
          gl_FragColor=vec4(pow(l,2.2),pow(m,2.2),0.,1.); }`),
      // Мягкий клуб пыли: RGB свет, A плотность
      puff: this.bake(256, `void main(){ vec2 p=vUv*2.-1.; float r=length(p); float n=pfbm(vUv*5.,5.,5); float d=smoothstep(1.,.15,r+n*.75); float l=.62+.38*clamp(dot(normalize(vec3(p+vec2(n)*.8,.75)),normalize(vec3(-.4,.7,.6))),0.,1.); gl_FragColor=vec4(vec3(l),d*d*(3.-2.*d)); }`),
    };
  }
  buildPost() {
    const T = null;
    this.mCopy = this.mat(`uniform sampler2D t; void main(){ gl_FragColor=texture2D(t,vUv); }`, { t: { value: T } });
    this.mPre = this.mat(`uniform sampler2D t; uniform vec2 px; uniform float th;
      vec3 S(vec2 o){ vec3 c=min(texture2D(t,vUv+o*px).rgb,vec3(24.)); return c/(1.+max(c.r,max(c.g,c.b))*.25); }
      void main(){ vec3 c=(S(vec2(-1,-1))+S(vec2(1,-1))+S(vec2(-1,1))+S(vec2(1,1)))*.25; c=c/max(1.-max(c.r,max(c.g,c.b))*.25,.05); float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*smoothstep(th,th*2.2,l),1.); }`, { t: { value: T }, px: { value: new THREE.Vector2() }, th: { value: 1.25 } });
    this.mDown = this.mat(`uniform sampler2D t; uniform vec2 px; void main(){ vec3 c=texture2D(t,vUv).rgb*.25; vec2 o=px;
      c+=(texture2D(t,vUv+vec2(o.x,o.y)).rgb+texture2D(t,vUv+vec2(-o.x,o.y)).rgb+texture2D(t,vUv+vec2(o.x,-o.y)).rgb+texture2D(t,vUv-o).rgb)*.125;
      c+=(texture2D(t,vUv+vec2(2.*o.x,0)).rgb+texture2D(t,vUv-vec2(2.*o.x,0)).rgb+texture2D(t,vUv+vec2(0,2.*o.y)).rgb+texture2D(t,vUv-vec2(0,2.*o.y)).rgb)*.0625; gl_FragColor=vec4(c,1.); }`, { t: { value: T }, px: { value: new THREE.Vector2() } });
    this.mUp = this.mat(`uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c=texture2D(t,vUv).rgb*.25; for(int i=0;i<8;i++){ float a=float(i)*.7853982; c+=texture2D(t,vUv+vec2(cos(a),sin(a))*px*1.4).rgb*.09375; } gl_FragColor=vec4(c*k,1.); }`,
      { t: { value: T }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    // Глубина резкости: сбор по золотой спирали
    this.mDof = this.mat(`uniform sampler2D t,tD; uniform vec2 px; uniform vec2 cam; uniform vec3 focus;
      float Z(vec2 u){ float d=texture2D(tD,u).x; return cam.x*cam.y/(cam.y-d*(cam.y-cam.x)); }
      float coc(float z){ return clamp((abs(z-focus.x)-focus.y)/max(z,.1)*focus.z,0.,1.); }
      void main(){ float c0=coc(Z(vUv)); vec4 s=vec4(texture2D(t,vUv).rgb,1.); float R=11.; for(int i=1;i<30;i++){ float f=float(i); float r=sqrt(f/30.)*R; vec2 o=vec2(cos(f*2.39996),sin(f*2.39996))*r; vec2 u=vUv+o*px; float c=coc(Z(u)); float w=smoothstep(r-1.5,r+.5,max(c,0.)*R)+.0001; vec3 q=min(texture2D(t,u).rgb,vec3(9.)); s+=vec4(q*w,w); } gl_FragColor=vec4(s.rgb/s.a,c0); }`,
      { t: { value: T }, tD: { value: T }, px: { value: new THREE.Vector2() }, cam: { value: new THREE.Vector2(.5, 500) }, focus: { value: new THREE.Vector3(20, 6, 1) } });
    this.mOut = this.mat(`uniform sampler2D t,tB,tF,tD; uniform vec2 res; uniform vec2 cam; uniform vec3 focus; uniform float time,bloom,expo,vig,useDof,fade; uniform vec3 fadeCol,tint; uniform float sat,flash;
      vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537; vec3 b=v*(.983729*v+.4329510)+.238081; v=a/b; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
      float hh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec3 c=texture2D(t,vUv).rgb;
        if(useDof>.5){ float d=texture2D(tD,vUv).x; float z=cam.x*cam.y/(cam.y-d*(cam.y-cam.x)); vec4 f=texture2D(tF,vUv); float k=clamp((abs(z-focus.x)-focus.y)/max(z,.1)*focus.z,0.,1.); c=mix(c,f.rgb,smoothstep(.04,.30,max(k,f.a*.9))); }
        vec3 b=texture2D(tB,vUv).rgb; c+=b*bloom; vec2 q=vUv-.5; float v=1.-vig*smoothstep(.25,.95,length(q*vec2(1.05,1.15)));
        c*=v*expo; c+=flash*vec3(1.,.86,.62); c=aces(c*1.32); float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,sat),0.)*tint;
        c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c)); c+=(hh(gl_FragCoord.xy+fract(time)*61.)-.5)*.014; c=mix(c,fadeCol,fade); gl_FragColor=vec4(c,1.); }`,
      { t: { value: T }, tB: { value: T }, tF: { value: T }, tD: { value: T }, res: { value: new THREE.Vector2() }, cam: { value: new THREE.Vector2(.5, 500) }, focus: this.mDof.uniforms.focus, time: { value: 0 }, bloom: { value: .5 }, expo: { value: 1 }, vig: { value: .32 }, useDof: { value: 0 }, fade: { value: 0 }, fadeCol: { value: new THREE.Color(.05, .45, .55) }, tint: { value: new THREE.Color(1, 1, 1) }, sat: { value: 1.12 }, flash: { value: 0 } });
    this.out = this.mOut.uniforms;
  }
  resize(w, h) {
    this.w = w; this.h = h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.dpr) * this.scale;
    const W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    if (W === this.W && H === this.H && this.rtMain && this.rtMain.samples === this.q.msaa) return;
    this.W = W; this.H = H;
    this.r.setPixelRatio(1); this.r.setSize(W, H, false);
    for (const k of ['rtMain', 'rtComp', 'rtDof']) this[k]?.dispose();
    this.rtMain?.depthTexture?.dispose();
    (this.chain || []).forEach(t => t.dispose());
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    const depth = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); depth.format = THREE.DepthFormat;
    this.rtMain = new THREE.WebGLRenderTarget(W, H, { ...o, samples: this.q.msaa, depthTexture: depth, depthBuffer: true });
    this.rtComp = new THREE.WebGLRenderTarget(W, H, { ...o, depthBuffer: false });
    this.rtDof = new THREE.WebGLRenderTarget(W >> 1, H >> 1, { ...o, depthBuffer: false });
    this.chain = []; let cw = W >> 1, ch = H >> 1;
    for (let i = 0; i < 6 && cw > 8 && ch > 8; i++) { this.chain.push(new THREE.WebGLRenderTarget(cw, ch, { ...o, depthBuffer: false })); cw >>= 1; ch >>= 1; }
    this.out.res.value.set(W, H);
  }
  render(scene, fxScene, camera, time) {
    const r = this.r, u = this.out;
    r.info.reset();
    r.setRenderTarget(this.rtMain); r.clear(true, true, false); r.render(scene, camera);
    this.mCopy.uniforms.t.value = this.rtMain.texture; this.pass(this.mCopy, this.rtComp);
    r.setRenderTarget(this.rtComp); r.render(fxScene, camera);
    // свечение
    const c = this.chain; let src = this.rtComp;
    this.mPre.uniforms.t.value = src.texture; this.mPre.uniforms.px.value.set(1 / this.W, 1 / this.H); this.pass(this.mPre, c[0]);
    for (let i = 1; i < c.length; i++) { this.mDown.uniforms.t.value = c[i - 1].texture; this.mDown.uniforms.px.value.set(1 / c[i - 1].width, 1 / c[i - 1].height); this.pass(this.mDown, c[i]); }
    for (let i = c.length - 1; i > 0; i--) { this.mUp.uniforms.t.value = c[i].texture; this.mUp.uniforms.px.value.set(1 / c[i].width, 1 / c[i].height); this.pass(this.mUp, c[i - 1]); }
    const dof = this.q.dof && u.focus.value.z > .001;
    u.cam.value.set(camera.near, camera.far); this.mDof.uniforms.cam.value.copy(u.cam.value);
    if (dof) { const m = this.mDof.uniforms; m.t.value = this.rtComp.texture; m.tD.value = this.rtMain.depthTexture; m.px.value.set(1 / this.rtDof.width, 1 / this.rtDof.height); this.pass(this.mDof, this.rtDof); }
    u.t.value = this.rtComp.texture; u.tB.value = c[0].texture; u.tF.value = this.rtDof.texture; u.tD.value = this.rtMain.depthTexture; u.useDof.value = dof ? 1 : 0; u.time.value = time;
    this.pass(this.mOut, null);
  }
}

// Модели из Blender: числа в base64 -> геометрия
export function decodeModels(json) {
  const out = {};
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const lin = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }
  for (const [k, m] of Object.entries(json)) {
    const q = new Uint16Array(bytes(m.p).buffer), P = new Float32Array(m.n * 3);
    for (let i = 0; i < P.length; i++) P[i] = m.lo[i % 3] + q[i] / 65535 * m.ext[i % 3];
    const o = new Int8Array(bytes(m.o).buffer), N = new Float32Array(m.n * 3); for (let i = 0; i < N.length; i++) N[i] = o[i] / 127;
    const c = bytes(m.c), C = new Float32Array(m.n * 4); for (let i = 0; i < C.length; i++) C[i] = i % 4 === 3 ? c[i] / 255 : lin[c[i]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 4));
    const ib = bytes(m.i).buffer; g.setIndex(new THREE.BufferAttribute(m.wide ? new Uint32Array(ib) : new Uint16Array(ib), 1));
    g.computeBoundingSphere(); out[k] = g;
  }
  return out;
}
