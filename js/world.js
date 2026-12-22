// Мир вокруг поля: остров, лагуна, небо, пальмы и прочая жизнь.
import * as THREE from 'three';
import { NOISE } from './gfx.js';

export const SEA = -0.62;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Общие параметры всех шейдеров: меняем один раз, видят все материалы.
export const U = {
  time: { value: 0 }, wind: { value: 1 }, sun: { value: V3(-.55, .72, -.45).normalize() }, sunCol: { value: new THREE.Color() },
  shock: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -99, 0)) }, // x, z, время старта, сила
  tNoise: { value: null }, tSand: { value: null }, tWaves: { value: null }, tCaustic: { value: null }, tPuff: { value: null },
  half: { value: new THREE.Vector2(8, 8) }, cursor: { value: V3(999, 0, 999) }, night: { value: 0 },
};

/* ---------- шум на процессоре (форма острова) ---------- */
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
function vnoise(x, y) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rbox = (x, z, hx, hz, r) => { const qx = Math.abs(x) - hx + r, qz = Math.abs(z) - hz + r; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r; };

export function boardDist(x, z, hw, hh) { return rbox(x, z, hw, hh, .2); }
export function islandHeight(x, z, hw, hh) {
  const n = vnoise(x * .13 + 40, z * .13 + 11) * 2.6 + vnoise(x * .37 + 7, z * .37) * .9 - 1.75;
  let d = rbox(x - .3, z + 1.5, hw + 2.1, hh + 2.5, 3.2) - n;
  const b = rbox(x, z, hw + 1.05, hh + 1.05, .8);
  d = Math.min(d, b - .6);
  // пляж: плато, пологий спуск, мелководье, глубина
  let h = -1.18 * smooth(-1.2, 4.6, d) - 2.0 * smooth(3.6, 15, d) - 4.6 * smooth(11, 34, d);
  const dune = vnoise(x * .3 + 90, z * .3 + 5) * .55 + vnoise(x * .9, z * .9 + 33) * .12;
  h += dune * smooth(.4, 2.4, b) * smooth(3.2, -.6, d);
  return h * smooth(0, .5, b);
}

/* ---------- песок и земля: общий кусок шейдера ---------- */
export const SAND_GLSL = /* glsl */`
uniform sampler2D tSand,tNoise; uniform vec3 uSun; varying vec3 vWPos;
vec3 gSandN; float gSandA;
vec3 sandColor(vec3 p,out float rough,out vec2 dn){
  vec4 a=texture2D(tSand,p.xz*.19), b=texture2D(tSand,p.zx*.061+.37); vec4 n=texture2D(tNoise,p.xz*.021);
  float tone=a.b*.62+b.b*.38+(n.r-.5)*.35; dn=(a.xy-.5)*1.5+(b.xy-.5)*.9;
  vec3 c=mix(vec3(.60,.39,.17),vec3(.93,.70,.38),smoothstep(.12,.88,tone)); c=mix(c,vec3(.86,.72,.50)*(.45+.8*a.b),a.a*.42); rough=.93;
  return c; }
`;
export function patchCommon(m, key, { vs = '', fs = '', pars = '', parsV = '', parsF = '', extra = {} } = {}) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uTime: U.time, uWind: U.wind, uSun: U.sun, uSunCol: U.sunCol, tNoise: U.tNoise, tSand: U.tSand, uShock: U.shock, uNight: U.night, uCursor: U.cursor, ...extra });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime,uWind; varying vec3 vWPos;\n' + pars + parsV);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + pars + parsF);
    if (vs) vs(s); if (fs) fs(s);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
const WPOS = `#include <project_vertex>
  { vec4 wp_=vec4(transformed,1.);
  #ifdef USE_INSTANCING
    wp_=instanceMatrix*wp_;
  #endif
  vWPos=(modelMatrix*wp_).xyz; }`;

/* ---------- мир ---------- */
export class World {
  constructor(gfx, models, skies) {
    this.g = gfx; this.models = models; this.skies = skies;
    this.scene = new THREE.Scene(); this.fx = new THREE.Scene();
    this.root = new THREE.Group(); this.scene.add(this.root);
    for (const [k, v] of Object.entries({ tNoise: 'noise', tSand: 'sand', tWaves: 'waves', tCaustic: 'caustic', tPuff: 'puff' })) U[k].value = gfx.tex[v];
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.scene.add(this.sun, this.sun.target);
    this.sun.castShadow = true; this.sun.shadow.bias = -.0006; this.sun.shadow.normalBias = .035;
    this.hemi = new THREE.HemisphereLight(0xbfe3ff, 0xd9b67a, .6); this.scene.add(this.hemi);
    this.flash = new THREE.PointLight(0xffa04a, 0, 26, 1.8); this.scene.add(this.flash);
    this.lamps = Array.from({ length: gfx.q.lamps }, () => { const l = new THREE.PointLight(0xffb45e, 0, 17, 1.55); this.scene.add(l); return l; });
    this.pm = new THREE.PMREMGenerator(gfx.r); this.envs = {};
    this.buildSky(); this.buildWater(); this.mats(); this.buildFar(); this.buildLetters(); this.buildLife();
    this.setTime('day', true);
  }

  /* небо */
  buildSky() {
    this.sky = { tA: { value: this.skies.day }, tB: { value: this.skies.day }, k: { value: 0 }, sun: U.sun, disc: { value: 1 }, gain: { value: 1 }, uTime: U.time };
    this.SKY = /* glsl */`uniform sampler2D tA,tB; uniform float k,disc,gain; uniform vec3 sun;
      vec3 one(sampler2D t,vec3 d){ float el=asin(clamp(d.y,0.,1.))/1.5707963; return pow(textureLod(t,vec2(atan(d.z,d.x)*.15915494+.5,sqrt(el)),0.).rgb,vec3(2.2))*2.5; }
      vec3 skyCol(vec3 d){ return mix(one(tA,d),one(tB,d),k)*gain; }
      vec3 sunDisc(vec3 d){ float m=max(dot(d,sun),0.); return vec3(1.,.93,.8)*(smoothstep(.99965,.99985,m)*60.+pow(m,900.)*3.+pow(m,40.)*.22)*disc; }`;
    const m = new THREE.ShaderMaterial({ uniforms: this.sky, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }`,
      fragmentShader: this.SKY + `varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 c=skyCol(vec3(d.x,max(d.y,.002),d.z)); c+=sunDisc(d); if(d.y<0.) c*=mix(1.,.55,smoothstep(0.,-.25,d.y)); gl_FragColor=vec4(c,1.); }` });
    const s = this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m); s.frustumCulled = false; s.renderOrder = 10; this.scene.add(s);
  }
  envFor(name) {
    if (this.envs[name]) return this.envs[name];
    const sc = new THREE.Scene(), night = name === 'night';
    const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { tA: { value: this.skies[name] }, tB: { value: this.skies[name] }, k: { value: 0 }, disc: { value: 0 }, gain: { value: 1 }, sun: { value: V3(0, 1, 0) }, gnd: { value: new THREE.Color(...(night ? [.02, .06, .09] : name === 'eve' ? [.36, .30, .26] : [.40, .46, .38])) } },
      vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: this.SKY + `uniform vec3 gnd; varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 c=skyCol(vec3(d.x,max(d.y,.01),d.z)); c=mix(c,gnd,smoothstep(.02,-.12,d.y)); gl_FragColor=vec4(c,1.); }` });
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), mat));
    const rt = this.pm.fromScene(sc, .015, .1, 20); mat.dispose();
    return this.envs[name] = rt.texture;
  }

  /* вода: преломление, глубина, пена, блики, отражения */
  buildWater() {
    const u = this.water = { ...this.sky, tCol: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2() }, inv: { value: new THREE.Matrix4() }, vp: { value: new THREE.Matrix4() }, cam: { value: V3(0, 0, 0) }, tWaves: U.tWaves, tCaustic: U.tCaustic, tNoise: U.tNoise, sunCol: U.sunCol,
      shallow: { value: new THREE.Color() }, deep: { value: new THREE.Color() }, amb: { value: 1 }, ssr: { value: this.g.q.ssr ? 1 : 0 }, uShock: U.shock, uNight: U.night };
    const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: this.SKY + /* glsl */`
      uniform sampler2D tCol,tDepth,tWaves,tCaustic,tNoise; uniform vec2 res; uniform mat4 inv,vp; uniform vec3 cam,sunCol,shallow,deep; uniform float uTime,amb,ssr,uNight; uniform vec4 uShock[4]; varying vec3 vW;
      vec3 rec(vec2 uv,float d){ vec4 p=inv*vec4(uv*2.-1.,d*2.-1.,1.); return p.xyz/p.w; }
      void main(){ vec2 uv=gl_FragCoord.xy/res; float d0=textureLod(tDepth,uv,0.).x; vec3 P0=rec(uv,d0); vec3 toC=cam-vW; float dist=length(toC); vec3 V=toC/dist; if(d0<1.&&length(cam-P0)<dist-.004) discard;
        float t=uTime; vec2 p=vW.xz; float fl=1./(1.+dist*.018);
        vec3 a=texture2D(tWaves,p*.043+t*vec2(.0065,.0092)).xyz, b=texture2D(tWaves,p.yx*.097-t*vec2(.013,.0065)).xyz, c3=texture2D(tWaves,p*.27+t*vec2(-.021,.017)).xyz;
        float v0=max(SEA_-P0.y,0.); float calm=mix(.35,1.,smoothstep(.0,.8,v0));
        vec2 s=((a.xy-.5)*1.15+(b.xy-.5)*.95+(c3.xy-.5)*.55*fl)*calm*mix(.55,1.,fl);
        float ring=0.; for(int i=0;i<4;i++){ vec4 q=uShock[i]; float age=t-q.z; if(age>0.&&age<4.){ vec2 r=p-q.xy; float L=length(r); float w=L-age*7.5; float e=exp(-w*w*1.4)*q.w*exp(-age*.9); s+=r/max(L,.1)*sin(w*5.)*e*.8; ring+=e; } }
        vec3 N=normalize(vec3(-s.x*.62,1.,-s.y*.62));
        vec2 ruv=uv+N.xz*vec2(1.,-1.)*clamp(v0,0.,1.4)*.55/max(dist*.12,1.); ruv=clamp(ruv,.001,.999); float d1=textureLod(tDepth,ruv,0.).x; vec3 P=rec(ruv,d1); if(P.y>SEA_||length(cam-P)<dist){ ruv=uv; P=P0; d1=d0; }
        if(d1>=1.){ P=vW-V*60.; }
        float vd=max(SEA_-P.y,0.), path=min(length(P-vW),60.); vec3 bed=d1>=1.?vec3(0.):textureLod(tCol,ruv,0.).rgb;
        vec2 cp=P.xz+sun.xz/max(sun.y,.3)*vd; vec2 cw=(a.xy-.5)*.10; float ca=min(texture2D(tCaustic,cp*.135+cw+t*vec2(.011,.007)).r,texture2D(tCaustic,cp*.117-cw.yx-t*vec2(.009,.012)+.4).r)*2.4+.55*min(texture2D(tCaustic,cp*.29+cw*2.).g,texture2D(tCaustic,cp*.25-cw*2.+.3).g);
        bed*=1.+(ca*2.1-.36)*smoothstep(.02,.45,vd)*exp(-vd*.42)*(1.-uNight*.65);
        vec3 T=exp(-path*vec3(.92,.215,.170)); vec3 scat=mix(shallow,deep,1.-exp(-vd*.30))*(.86+.28*a.z)*amb; vec3 col=bed*T+scat*(1.-T);
        // отражение неба и предметов
        float nv=max(dot(N,V),0.); float fr=.02+.98*pow(1.-nv,5.); vec3 R=reflect(-V,normalize(vec3(N.x*.42,N.y,N.z*.42))); R.y=abs(R.y); vec3 rf=skyCol(normalize(vec3(R.x,max(R.y,.02),R.z)));
        if(ssr>.5&&V.y<.62){ vec3 q=vW+vec3(0.,.02,0.); vec3 rr=normalize(vec3(R.x,max(R.y,.015),R.z)); float st=.16+dist*.004; vec2 hu=vec2(0.); float hit=0.; for(int i=0;i<34;i++){ q+=rr*st; st*=1.115; vec4 h=vp*vec4(q,1.); if(h.w<=0.)break; vec3 n=h.xyz/h.w; if(abs(n.x)>1.||abs(n.y)>1.)break; vec2 su=n.xy*.5+.5; float sd=textureLod(tDepth,su,0.).x; if(sd<1.){ vec3 sp=rec(su,sd); float dz=length(cam-q)-length(cam-sp); if(dz>0.&&dz<st*2.6+.25&&sp.y>SEA_-.02){ vec3 lo=q-rr*st,hi=q; for(int j=0;j<5;j++){ vec3 m=(lo+hi)*.5; vec4 g=vp*vec4(m,1.); vec2 gu=g.xy/g.w*.5+.5; float gd=textureLod(tDepth,gu,0.).x; if(gd<1.&&length(cam-m)>length(cam-rec(gu,gd))) hi=m; else lo=m; su=gu; } hu=su; hit=1.; break; } } }
          if(hit>.5){ vec2 e=smoothstep(vec2(0.),vec2(.08),hu)*smoothstep(vec2(0.),vec2(.08),1.-hu); rf=mix(rf,min(textureLod(tCol,hu,0.).rgb,vec3(6.)),e.x*e.y); } }
        col=mix(col,rf,fr);
        // солнце: широкая дорожка и искры
        vec3 H=normalize(V+sun); vec2 mi=(texture2D(tWaves,p*.63+t*.031).xy-.5)+(texture2D(tWaves,p.yx*1.37-t*.043).xy-.5); vec3 N2=normalize(N+vec3(-mi.x,0.,-mi.y)*.34*fl); float sp=pow(max(dot(N2,H),0.),1400.)*9.+pow(max(dot(N,H),0.),220.)*.10; col+=min(sunCol*sp,vec3(9.))*(1.-uNight*.4);
        // пена у берега
        float ns=texture2D(tNoise,p*.11+t*.006).r, nf=texture2D(tNoise,p*.52+vec2(t*.021,-t*.013)).g; float sw=.055*sin(t*.85+ns*9.+p.x*.12)+.035*sin(t*.47+p.y*.2); float e=vd+sw+(ns-.5)*.16;
        float lace=smoothstep(.30,.62,nf+.18*(1.-smoothstep(0.,.18,e))); float f1=(1.-smoothstep(.0,.085,e)); float ph=fract(e*2.3-t*.16+ns*.7); float f2=smoothstep(.80,.97,ph)*(1.-smoothstep(.12,.75,e))*lace*.75; float foam=clamp(f1*(.55+.45*lace)+f2+ring*.35*lace,0.,1.)*(d1<1.?1.:0.);
        // пена вокруг предметов в воде
        col=mix(col,vec3(1.0,1.02,1.0)*(sunCol*.27+vec3(.10,.14,.18)*amb*2.6),foam*.92);
        col=mix(col,skyCol(normalize(vec3(-V.x,.012,-V.z))),smoothstep(90.,420.,dist)*.85);
        gl_FragColor=vec4(col,mix(1.,smoothstep(-.012,.03,vd+foam*.05),step(d0,.99999))); }`.replaceAll('SEA_', SEA.toFixed(3)) });
    m.toneMapped = false;
    const w = this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), m); w.rotation.x = -Math.PI / 2; w.position.y = SEA; w.renderOrder = -10; w.frustumCulled = false; this.fx.add(w);
  }

  mats() {
    const std = (o, key, p) => patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, ...o }), key, p);
    const wp = s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', WPOS); };
    // качание листвы: вес лежит в альфа-канале цвета
    const SWAY = `#include <begin_vertex>
      { float w_=color.a; vec4 o_=modelMatrix*vec4(0.,0.,0.,1.); float ph_=o_.x*.7+o_.z*.9; float g_=.6+.4*sin(uTime*.6+ph_);
        transformed.x+=w_*w_*(.16*sin(uTime*1.25+ph_+position.z*.8)*g_+.05*sin(uTime*3.7+position.x*3.+ph_))*uWind; transformed.y+=w_*w_*(.10*sin(uTime*1.6+ph_*1.7+position.x*1.4))*uWind; transformed.z+=w_*(.05*sin(uTime*2.2+position.x*2.+ph_))*uWind; }`;
    this.M = {
      matte: std({ roughness: .86 }, 'matte', { vs: wp }), gloss: std({ roughness: .30 }, 'gloss', { vs: wp }),
      wood: std({ roughness: .78 }, 'wood', { vs: wp }),
      cloth: std({ roughness: .8, side: THREE.DoubleSide }, 'cloth', { vs: wp, fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n reflectedLight.directDiffuse+=diffuseColor.rgb*uSunCol*.07;`).replace('#include <common>', '#include <common>\nuniform vec3 uSunCol;'); } }),
      leaf: std({ roughness: .52, side: THREE.DoubleSide }, 'leaf', { vs: s => { wp(s); s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', SWAY); },
        fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunCol,uSun;').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          if(vColor.a>.015){ vec3 sv=normalize((viewMatrix*vec4(uSun,0.)).xyz); float tr=pow(max(dot(-normal,sv),0.),1.)*.55+.35*pow(max(dot(normalize(vViewPosition),-sv),0.),3.); reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.25,1.35,.55)*uSunCol*tr*.34; }`); } }),
    };
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, vertexColors: true, side: THREE.DoubleSide });
    depth.onBeforeCompile = s => { s.uniforms.uTime = U.time; s.uniforms.uWind = U.wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color; uniform float uTime,uWind;').replace('#include <begin_vertex>', SWAY); };
    depth.customProgramCacheKey = () => 'leafdepth'; depth.vertexColors = false; this.leafDepth = depth;
    this.M.sand = patchCommon(new THREE.MeshStandardMaterial({ roughness: 1 }), 'terrain', { parsF: SAND_GLSL, extra: { uHalf: U.half }, vs: wp, fs: s => {
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 uHalf;').replace('#include <color_fragment>', `
        float rg_; vec2 dn_; vec3 sc_=sandColor(vWPos,rg_,dn_); vec4 nn_=texture2D(tNoise,vWPos.xz*.09);
        vec2 q_=abs(vWPos.xz)-uHalf-.55; float bd_=length(max(q_,0.))+min(max(q_.x,q_.y),0.); float gr_=1.-smoothstep(.15,1.15,bd_+(nn_.r-.5)*1.7+(nn_.a-.5)*.5);
        sc_=mix(sc_,vec3(.115,.085,.035)*(.5+nn_.b),gr_*.94);
        float wet_=smoothstep(${(SEA + .27).toFixed(3)},${(SEA + .02).toFixed(3)},vWPos.y+(nn_.r-.5)*.16); sc_*=mix(vec3(1.),vec3(.50,.45,.40),wet_); rg_=mix(rg_,.22,wet_*smoothstep(${(SEA - .2).toFixed(3)},${(SEA + .05).toFixed(3)},vWPos.y));
        diffuseColor.rgb=sc_;`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rg_;')
        .replace('#include <normal_fragment_maps>', `{ vec3 nw_=normalize((vec4(normal,0.)*viewMatrix).xyz); nw_=normalize(nw_+vec3(-dn_.x,0.,-dn_.y)*mix(1.,.25,wet_)); normal=normalize((viewMatrix*vec4(nw_,0.)).xyz); }`); } });
    this.M.lampGlass = new THREE.MeshBasicMaterial({ color: 0xffffff });
  }

  mesh(name, mat, pos, rot = [0, 0, 0], s = 1, cast = true) {
    const m = new THREE.Mesh(this.models[name], this.M[mat]); m.position.set(...pos); m.rotation.set(...rot); m.scale.setScalar(s);
    m.castShadow = cast; m.receiveShadow = true; if (mat === 'leaf') m.customDepthMaterial = this.leafDepth; return m;
  }

  /* дальние островки на горизонте */
  buildFar() {
    const mk = (x, z, s, seed) => {
      const g = new THREE.IcosahedronGeometry(1, 24), p = g.attributes.position, c = new Float32Array(p.count * 3);
      const f = (x, y, z) => vnoise(x * 2.1 + seed, z * 2.1) * .5 + vnoise(x * 5 + seed, z * 5 + y * 3) * .24 + vnoise(x * 13, z * 13 + seed + y * 9) * .10;
      for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), n = f(X, Y, Z); const y = Math.max(-.15, Y) * (.22 + n * .62) ; p.setXYZ(i, X * (1.5 + n * .5), y, Z * (.8 + n * .4));
        const k = smooth(.015, .10, y), v = vnoise(X * 24 + seed, Z * 24 + Y * 20); const a = [.80, .68, .44], b = [.055 + v * .10, .17 + v * .17, .045 + v * .05]; for (let j = 0; j < 3; j++) c[i * 3 + j] = a[j] + (b[j] - a[j]) * k; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.farMat || (this.farMat = patchCommon(new THREE.MeshLambertMaterial({ vertexColors: true }), 'far', { vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', WPOS); }, parsF: 'varying vec3 vWPos; uniform vec3 uHaze;', extra: { uHaze: this.haze = { value: new THREE.Color(.5, .7, .9) } }, fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb=mix(gl_FragColor.rgb,uHaze,1.-exp(-max(length(vWPos-cameraPosition)-30.,0.)*.0052));'); } })));
      m.position.set(x, SEA - .3, z); m.scale.set(s, s * 1.15, s); this.scene.add(m);
    };
    mk(-74, -128, 23, 3); mk(46, -165, 34, 17); mk(128, -120, 20, 41); mk(-150, -90, 30, 58); mk(8, -240, 26, 77);
  }

  /* надувные буквы САПЁР на воде */
  buildLetters() {
    const L = this.letters = new THREE.Group(); this.scene.add(L); L.items = [];
    const cols = [['#ee1408', '#f4f1ea'], ['#ffae00', '#f4f1ea'], ['#00a0bd', '#f4f1ea'], ['#ff4a00', '#f4f1ea'], ['#0a4dff', '#f4f1ea']];
    const mat = (a, b) => patchCommon(new THREE.MeshPhysicalMaterial({ roughness: .19, clearcoat: 1, clearcoatRoughness: .08, envMapIntensity: 1.15 }), 'letter', {
      extra: { cA: { value: new THREE.Color(a) }, cB: { value: new THREE.Color(b) } }, pars: 'varying vec3 vL;', parsF: 'uniform vec3 cA,cB,uSunCol,uSun; varying vec3 vWPos;',
      vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'vL=position;\n' + WPOS); },
      fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `
        float seam_=smoothstep(.030,.012,abs(vL.y)); float bd_=smoothstep(-.02,.02,sin(vL.z*5.2+.55)); vec3 al_=mix(cA,cB,(1.-bd_)*step(.0,1.)); al_=mix(al_,al_*.72+.12,seam_); diffuseColor.rgb=al_;`)
        .replace('#include <normal_fragment_maps>', `{ vec3 nl_=normal; float w_=sin(vL.x*21.+sin(vL.z*9.)*2.)*smoothstep(.20,.0,abs(vL.y))*.10; normal=normalize(normal+vec3(w_,w_*.5,0.)); }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n { vec3 sv=normalize((viewMatrix*vec4(uSun,0.)).xyz); reflectedLight.directDiffuse+=diffuseColor.rgb*uSunCol*(.02+.10*max(dot(-normal,sv),0.)); }`); } });
    const w = [1.87, 2.14, 1.89, 1.64, 1.8], gap = .17, tot = w.reduce((a, b) => a + b) + gap * 4; let x = -tot / 2;
    w.forEach((v, i) => {
      const o = new THREE.Group(), m = new THREE.Mesh(this.models['l' + i], mat(...cols[i])); m.rotation.x = Math.PI / 2; m.castShadow = m.receiveShadow = true; o.add(m);
      o.position.x = o.userData.x = x + v / 2; x += v + gap; o.userData.i = i;
      if (i === 3) for (const s of [-1, 1]) { const d = new THREE.Mesh(this.models.mine, this.mineMaterial()); d.scale.setScalar(.215); d.position.set(s * .43, 1.36, 0); d.castShadow = true; o.add(d); }
      L.add(o); L.items.push(o);
    });
  }
  mineMaterial() {
    return this._mine ||= patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .55, roughness: .42, envMapIntensity: 1.1 }), 'mine', {
      pars: 'varying vec3 vL;', parsF: 'uniform sampler2D tNoise; varying vec3 vWPos;', vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'vL=position;\n' + WPOS); },
      fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 an_=abs(normalize(vL)); vec4 r1_=texture2D(tNoise,vL.xy*.42), r2_=texture2D(tNoise,vL.zy*.42+.3), r3_=texture2D(tNoise,vL.xz*.42+.7); vec4 rr_=an_.z>an_.x&&an_.z>an_.y?r1_:(an_.x>an_.y?r2_:r3_); float ru_=smoothstep(.60,.80,rr_.r+rr_.b*.32-.12+.10*(1.-an_.y)); diffuseColor.rgb*=.75+rr_.a*.5; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.30,.10,.028)*(.5+rr_.g),ru_*.72);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness+(rr_.a-.5)*.25,.92,ru_*.8);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*(1.-ru_*.85);'); } });
  }

  /* чайки, краб, буйки */
  buildLife() {
    this.gulls = []; const gm = patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }), 'gull', { extra: {}, vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', WPOS).replace('#include <begin_vertex>', `#include <begin_vertex>\n { vec4 o_=modelMatrix*vec4(0.,0.,0.,1.); float a_=color.a; float glide_=smoothstep(-.2,.5,sin(uTime*.55+modelMatrix[0].y*0.+float(int(o_.y*3.)))); transformed.y+=a_*(sin(uTime*8.+o_.y*2.)*.26*glide_+.07)+a_*a_*sin(uTime*8.+o_.y*2.-1.)*.13*glide_; }`); } });
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(this.models.gull, gm); m.castShadow = true; m.scale.setScalar(1.05); m.userData = { r: 3.2 + i * .5, h: 4.2 + i * .8, v: (.26 + .02 * i) * (i % 2 ? -1 : 1), p: i * 1.7, i }; this.scene.add(m); this.gulls.push(m); }
  }

  /* построить остров под размер поля */
  build(hw, hh, rnd) {
    U.half.value.set(hw, hh); this.hw = hw; this.hh = hh;
    this.root.traverse(o => { if (o.userData.own) o.geometry.dispose(); }); this.root.clear();
    const add = o => (this.root.add(o), o), H = (x, z) => islandHeight(x, z, hw, hh);
    this.H = H;
    // рельеф
    const R = 30, nx = this.g.q.id === 'low' ? 120 : 210, sx = 2 * (hw + R), sz = 2 * (hh + R), nz = Math.round(nx * Math.min(1.4, Math.max(.7, sz / sx)));
    const g = new THREE.PlaneGeometry(1, 1, nx, nz), p = g.attributes.position;
    const warp = (t, h) => { const s = Math.sign(t), a = Math.abs(t); const k = (h + 8) / (h + R); return s * (a < .72 ? a / .72 * k : k + (a - .72) / .28 * (1 - k)); };
    for (let i = 0; i < p.count; i++) { const x = warp(p.getX(i) * 2, hw) * (hw + R), z = -warp(p.getY(i) * 2, hh) * (hh + R); let y = H(x, z); if (Math.abs(x) < hw + .72 && Math.abs(z) < hh + .72) y = -.8; p.setXYZ(i, x, y, z); }
    g.computeVertexNormals();
    const t = add(new THREE.Mesh(g, this.M.sand)); t.receiveShadow = true; t.castShadow = false; t.userData.own = 1;
    // точка на берегу: идём от поля наружу, пока высота не станет нужной
    const shore = (dx, dz, y) => { const l = Math.hypot(dx, dz); dx /= l; dz /= l; let s = 0; for (; s < 60; s += .1) { const x = dx * s, z = dz * s; if (H(x, z) < y && boardDist(x, z, hw, hh) > 1.4) break; } return [dx * s, dz * s]; };
    const put = (name, mat, x, z, ry = 0, s = 1, dy = 0, rx = 0, rz = 0, cast = true) => add(this.mesh(name, mat, [x, H(x, z) + dy, z], [rx, ry, rz], s, cast));
    // пальмы: сзади и по бокам, чтобы не закрывать поле
    const back = -hh - 1; put('palm0', 'leaf', -hw - 1.7, back - 1.0, 2.6, 1.0, -.1); put('palm1', 'leaf', -hw - 3.1, back + 1.6, .6, .92, -.1); put('palm1', 'leaf', hw + 1.5, back - 1.7, 3.6, 1.12, -.1); put('palm0', 'leaf', hw + 3.2, back + .7, .35, .84, -.1);
    if (hw > 6) { put('palm0', 'leaf', -hw * .35, back - 2.5, 1.7, .95, -.1); put('palm1', 'leaf', hw * .4, back - 2.7, 4.4, 1.0, -.1); }
    if (hw > 12) { put('palm1', 'leaf', -hw * .72, back - 2.2, .4, 1.05, -.1); put('palm0', 'leaf', hw * .74, back - 2.3, 5.2, .9, -.1); }
    // кусты и камни
    for (let i = 0; i < 16 + hw; i++) { const x = (rnd() * 2 - 1) * (hw + 3.4), z = back - 1.0 - rnd() * 2.6; if (H(x, z) > -.22) put('bush' + (i % 2), 'leaf', x, z, rnd() * 6, .8 + rnd() * .75, -.03); }
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const z = -hh + rnd() * hh * .9, x = s * (hw + 1.9 + rnd() * 1.2); if (H(x, z) > -.2) put('bush' + (i % 2), 'leaf', x, z, rnd() * 6, .55 + rnd() * .5, -.03); }
    const rock = (x, z, s) => put('rock' + Math.floor(rnd() * 3), 'matte', x, z, rnd() * 6, s, .05 * s);
    for (const [a, b, n] of [[-1, -.55, 4], [1.2, -.7, 4], [-1, .75, 3], [.75, 1, 3], [-.2, -1, 4]]) for (let i = 0; i < n; i++) { const [x, z] = shore(a * (hw + 2) + rnd() * 2 - 1, b * (hh + 2) + rnd() * 2 - 1, SEA - .1 + rnd() * .35); rock(x + rnd() * 1.4 - .7, z + rnd() * 1.4 - .7, .22 + rnd() * rnd() * .85); }
    // пляжный угол справа спереди: зонт, мяч, ведёрко
    { const [x, z] = shore(hw + 2.2, hh * .35, -.30); put('umbrella', 'cloth', x, z, .4, 1.02, 0, .10, -.16); const q = add(new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.9, 8, 14), this.towelMat())); q.rotation.set(-Math.PI / 2 + .10, 0, .5); q.position.set(x - .05, H(x, z + .5) + .06, z + .75); q.receiveShadow = true; q.userData.own = 1;
      put('ball', 'gloss', x + .7, z + 1.75, .5, 1, .27, .4); put('bucket', 'gloss', x - 1.0, z + 1.9, 1, .95, -.02, .06); put('shovel', 'gloss', x - .55, z + 2.25, 2.2, 1, .03, 0, .1); }
    // причал с фонарями и лодка слева спереди
    const [px, pz] = shore(-hw - 2.2, hh * .42, -.30); this.pier = add(this.mesh('pier', 'wood', [px + .9, -.16, pz], [0, Math.PI, 0], .95)); this.lampPos = [];
    const lan = (x, y, z) => { add(this.mesh('lantern', 'lamp', [x, y, z], [0, .4, 0], 1.25)); this.lampPos.push(V3(x, y + .2, z)); };
    this.M.lamp ||= this.lampMaterial();
    for (const [a, b] of [[1.6, 1], [4.0, -1]]) lan(px + .9 - a * .95, -.16 + .57 * .95, pz - b * .68 * .95);
    this.boat = add(this.mesh('boat', 'gloss', [px - 1.9, SEA + .10, pz + 2.15], [0, .5, 0], .95)); this.boat.material = this.M.boat ||= patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45 }), 'gloss', { vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', WPOS); } });
    // фонари по дальним углам поля
    for (const s of [-1, 1]) { const x = s * (hw + 1.0), z = -hh - .95; const post = add(new THREE.Mesh(this.postGeo ||= new THREE.CylinderGeometry(.045, .06, 1.25, 10), this.postMat ||= new THREE.MeshStandardMaterial({ color: 0x8b6b48, roughness: .8 }))); post.position.set(x, .6, z); post.castShadow = true; lan(x, 1.23, z); }
    this.lampPos = [this.lampPos[2], this.lampPos[3], this.lampPos[0], this.lampPos[1]]; this.lamps.forEach((l, i) => l.position.copy(this.lampPos[i]));
    // табличка
    { const x = -hw - 1.75, z = hh * .25; const s = add(new THREE.Group()); s.position.set(x, H(x, z), z); s.rotation.y = .42; const post = new THREE.Mesh(this.postGeo, this.postMat); post.scale.y = .8; post.position.y = .42; post.castShadow = true; const b = new THREE.Mesh(this.signGeo ||= new THREE.BoxGeometry(1.02, .74, .045), this.signMats()); b.position.set(0, .95, .06); b.rotation.set(-.12, 0, .045); b.castShadow = true; s.add(post, b); }
    // ракушки и звёзды
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.283, [x, z] = shore(Math.cos(a) * hw * 1.2, Math.sin(a) * hh * 1.2 + hh * .5, SEA + .06 + rnd() * .4); const st = rnd() < .45; put(st ? 'star' : 'shell', st ? 'matte' : 'gloss', x, z, rnd() * 6, st ? .6 + rnd() * .5 : .45 + rnd() * .45, .01); }
    // буйки
    this.buoys = [[hw * .55 + 3, hh + 8.6], [-hw * .4, hh + 10.4], [hw + 9.5, -hh * .1], [-hw - 11, -hh * .7]].map(([x, z]) => { const b = add(this.mesh('buoy', 'gloss', [x, SEA + .06, z], [0, 0, 0], 1)); b.userData = { x, z }; return b; });
    // краб гуляет по пляжу
    this.crab = add(this.mesh('crab', 'crabby', [0, 0, 0], [0, 0, 0], .62)); this.crab.material = this.crabMat ||= patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .38 }), 'crab', { extra: { uWalk: this.crabWalk = { value: 0 } }, vs: s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWalk;').replace('#include <project_vertex>', WPOS).replace('#include <begin_vertex>', `#include <begin_vertex>\n if(color.a>.02){ float k_=smoothstep(.16,.45,abs(position.x)); float f_=uTime*17.+color.a*27.; transformed.y+=max(sin(f_),0.)*.07*k_*uWalk; transformed.x+=cos(f_)*.05*k_*uWalk; }`); } });
    this.crabS = { t: 0, a: 1.05, v: 0, next: 2 };
    this.lettersZ = hh + 7.6;
    // дневная тень накрывает всё игровое пространство
    const sh = this.sun.shadow, q = this.g.q.shadow, ext = Math.max(hw + 6.5, hh + 7.5); if (sh.mapSize.x !== q) { sh.mapSize.set(q, q); sh.map?.dispose(); sh.map = null; }
    Object.assign(sh.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 90 }); sh.camera.updateProjectionMatrix(); sh.radius = 2.2;
    this.placeSun();
  }
  lampMaterial() { return patchCommon(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .3 }), 'lamp', { parsF: 'uniform float uNight; varying vec3 vWPos;', vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', WPOS); }, fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'if(vColor.a<.5) totalEmissiveRadiance+=vec3(1.,.62,.24)*(.25+uNight*11.);'); } }); }
  towelMat() {
    if (this._towel) return this._towel;
    const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d'); const k = ['#12a4b8', '#fff8ea', '#ffbf2b', '#fff8ea', '#ff5a3c', '#fff8ea', '#12a4b8', '#fff8ea', '#ffbf2b', '#fff8ea', '#ff5a3c', '#fff8ea', '#12a4b8'];
    k.forEach((s, i) => { x.fillStyle = s; x.fillRect(0, i * 256 / k.length, 128, 256 / k.length + 1); }); for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,255,255'},.07)`; x.fillRect(Math.random() * 128, Math.random() * 256, 1, 2); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return this._towel = new THREE.MeshStandardMaterial({ map: t, roughness: 1, side: THREE.DoubleSide });
  }
  signMats() {
    if (this._sign) return this._sign;
    const c = document.createElement('canvas'); c.width = 512; c.height = 372; const x = c.getContext('2d');
    x.fillStyle = '#d92b1f'; x.fillRect(0, 0, 512, 372); x.strokeStyle = '#fff'; x.lineWidth = 9; x.strokeRect(17, 17, 478, 338);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '900 104px Rubik, sans-serif'; x.fillText('МИНЫ!', 256, 318);
    // череп
    x.beginPath(); x.ellipse(256, 118, 72, 64, 0, 0, 7); x.fill(); x.fillRect(222, 160, 68, 44); x.fillStyle = '#d92b1f'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(256 + s * 28, 122, 19, 21, 0, 0, 7); x.fill(); x.fillRect(256 + s * 13 - 3, 178, 6, 26); } x.beginPath(); x.moveTo(256, 142); x.lineTo(246, 162); x.lineTo(266, 162); x.fill();
    x.globalAlpha = .13; for (let i = 0; i < 260; i++) { x.fillStyle = Math.random() < .6 ? '#5a1a10' : '#fff'; const s = Math.random() * 5; x.fillRect(Math.random() * 512, Math.random() * 372, s * 3, s); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const f = new THREE.MeshStandardMaterial({ map: t, roughness: .5 }), w = new THREE.MeshStandardMaterial({ color: 0x9a7650, roughness: .85 });
    return this._sign = [w, w, w, w, f, w];
  }

  /* время суток */
  static MOODS = {
    day:   { sun: [-.60, .70, .38], col: [1, .95, .86], I: 3.7, env: .78, hemi: .28, shallow: [.055, .56, .56], deep: [.006, .155, .30], amb: 1, expo: .98, bloom: .24, disc: 1, night: 0, haze: [.50, .74, .95], sat: 1.24, tint: [1, 1, 1] },
    eve:   { sun: [-.42, .27, -.86], col: [1, .62, .34], I: 4.0, env: 1.0, hemi: .36, shallow: [.09, .36, .44], deep: [.05, .07, .24], amb: .72, expo: 1.08, bloom: .46, disc: 1.2, night: .45, haze: [.86, .36, .38], sat: 1.2, tint: [1, .985, .965] },
    night: { sun: [.42, .62, -.62], col: [.50, .66, 1], I: 1.05, env: 1.5, hemi: .42, shallow: [.02, .24, .32], deep: [.004, .035, .095], amb: .42, expo: 1.32, bloom: .62, disc: 0, night: 1, haze: [.05, .09, .19], sat: 1.10, tint: [.97, .99, 1] },
  };
  setTime(name, now = false) {
    const m = World.MOODS[name], cur = this.cur || m;
    this.time = name; this.from = JSON.parse(JSON.stringify(cur)); this.to = m; this.tk = now ? 1 : 0; this.envNext = name;
    this.sky.tA.value = this.sky.k.value > .5 ? this.sky.tB.value : this.sky.tA.value; this.sky.k.value = 0; this.sky.tB.value = this.skies[name];
    if (now) { this.sky.tA.value = this.skies[name]; this.scene.environment = this.envFor(name); this.applyMood(1); }
  }
  applyMood(k) {
    const a = this.from, b = this.to, c = this.cur = {}, L = (x, y) => Array.isArray(x) ? x.map((v, i) => v + (y[i] - v) * k) : x + (y - x) * k;
    for (const n in b) c[n] = L(a[n], b[n]);
    U.sun.value.set(...c.sun).normalize(); U.sunCol.value.setRGB(...c.col).multiplyScalar(c.I); this.sun.color.setRGB(...c.col); this.sun.intensity = c.I; this.hemi.intensity = c.hemi * 1.4;
    this.hemi.color.setRGB(...c.haze.map(v => .55 * v + .40)); this.sun.shadow.intensity = 1 - .5 * Math.min(1, c.night * 2); this.scene.environmentIntensity = c.env; this.water.shallow.value.setRGB(...c.shallow); this.water.deep.value.setRGB(...c.deep); this.water.amb.value = c.amb;
    const o = this.g.out; o.bloom.value = c.bloom; o.sat.value = c.sat; o.tint.value.setRGB(...c.tint); this.expo = c.expo; this.sky.disc.value = c.disc; U.night.value = c.night; this.haze?.value.setRGB(...c.haze);
    this.sky.k.value = k; this.lamps.forEach(l => { l.intensity = c.night * 9; }); if (this.hw) this.placeSun();
  }
  placeSun() { const d = U.sun.value; this.sun.position.copy(d).multiplyScalar(42); this.sun.target.position.set(0, 0, 0); this.sun.target.updateMatrixWorld(); }

  shock(x, z, k = 1) { const a = U.shock.value; this.si = ((this.si || 0) + 1) % 4; a[this.si].set(x, z, U.time.value, k); }

  update(dt, t) {
    if (this.tk < 1) { this.tk = Math.min(1, this.tk + dt / 2.6); const k = smooth(0, 1, this.tk); this.applyMood(k); if (this.tk > .45 && this.envNext) { this.scene.environment = this.envFor(this.envNext); this.envNext = null; } }
    else if (this.envNext) { this.scene.environment = this.envFor(this.envNext); this.envNext = null; }
    const bob = (x, z) => Math.sin(t * 1.1 + x * .5) * .045 + Math.sin(t * .73 + z * .6) * .035;
    if (this.boat) { const b = this.boat, y = bob(b.position.x, b.position.z); b.position.y = SEA + .13 + y; b.rotation.z = Math.sin(t * .9) * .035; b.rotation.x = Math.sin(t * .71 + 1) * .045; }
    this.buoys?.forEach((b, i) => { b.position.y = SEA + .05 + bob(b.userData.x, b.userData.z) * 1.6; b.rotation.set(Math.sin(t * .9 + i) * .16, 0, Math.cos(t * .77 + i * 2) * .16); });
    for (const o of this.letters.items) { const i = o.userData.i, y = bob(i * 1.3, i * 2.1); o.position.y = SEA + .50 + y * 1.5; o.rotation.set(-.10 + Math.sin(t * .8 + i) * .035, Math.sin(t * .5 + i * 1.9) * .07 , Math.sin(t * .67 + i * 1.3) * .045); }
    for (const m of this.gulls) { const u = m.userData, a = u.p + t * u.v; const cx = [-1, 1, -.55, .5, -1, 1][u.i] * (this.hw + 9.5), cz = u.i < 2 ? 2 : -this.hh - 9; m.position.set(cx + Math.cos(a) * u.r * 1.4, u.h + Math.sin(t * .4 + u.p) * .5, cz + Math.sin(a) * u.r); m.rotation.set(0, -a - (u.v > 0 ? Math.PI / 2 : -Math.PI / 2), 0); m.rotateX(u.v > 0 ? .3 : -.3); }
    if (this.crab) { const c = this.crabS; c.next -= dt; if (c.next < 0) { c.v = Math.abs(c.v) > .01 ? 0 : (Math.random() < .5 ? -1 : 1) * (.05 + Math.random() * .05); c.next = c.v ? 1 + Math.random() * 2.2 : 1.5 + Math.random() * 3.5; }
      c.w = (c.w || 0) + ((c.v ? 1 : 0) - (c.w || 0)) * Math.min(1, dt * 8); c.a = Math.min(2.0, Math.max(.75, c.a + c.v * dt)); if (c.a <= .75 || c.a >= 2.0) c.v *= -1; this.crabWalk.value = c.w;
      if (!c.path || c.hw !== this.hw) { c.hw = this.hw; c.path = []; for (let i = 0; i <= 40; i++) { const a = .7 + 1.4 * i / 40, dx = Math.cos(a), dz = Math.sin(a); let s = 1; while (s < 60 && (this.H(dx * s, dz * s) > SEA + .24 || boardDist(dx * s, dz * s, this.hw, this.hh) < 1.5)) s += .1; c.path.push([dx * s, dz * s]); } }
      const f = (c.a - .7) / 1.4 * 40, i = Math.min(39, Math.floor(f)), k = f - i, A = c.path[i], B = c.path[i + 1], x = A[0] + (B[0] - A[0]) * k, z = A[1] + (B[1] - A[1]) * k; this.crab.position.set(x, this.H(x, z) + .01, z); this.crab.rotation.y = Math.atan2(-(B[1] - A[1]), B[0] - A[0]) + Math.PI; }
    if (U.night.value > .02) this.lamps.forEach((l, i) => { l.intensity = U.night.value * (8.4 + Math.sin(t * 9 + i * 2) * .5 + Math.sin(t * 23 + i) * .3); });
    this.flash.intensity *= Math.exp(-dt * 7);
  }
  preRender(cam) {
    const w = this.water; w.tCol.value = this.g.rtMain.texture; w.tDepth.value = this.g.rtMain.depthTexture; w.res.value.set(this.g.W, this.g.H); cam.updateMatrixWorld(); w.vp.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); w.inv.value.copy(w.vp.value).invert(); w.cam.value.copy(cam.position); w.ssr.value = this.g.q.ssr ? 1 : 0;
    this.g.out.expo.value = this.expo;
  }
}
