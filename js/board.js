// Игровое поле: живая трава, песчаные ямки, глянцевые цифры, флажки и мины.
import * as THREE from 'three';
import { U, patchCommon, SAND_GLSL, boardDist } from './world.js';
import { rng } from './logic.js';

const PIT = .17, MG = 2;
export const DIGIT_COLORS = ['', '#0650ff', '#008a20', '#e80a06', '#5a0cc8', '#ff5e00', '#008fa6', '#14171f', '#f51a7c'];
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
const easeOutBack = x => { const c = 1.9; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
const easeOut = x => 1 - (1 - x) ** 3;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

const FIELD_FS = /* glsl */`
uniform sampler2D tState,tNoise; uniform vec2 size,half_; uniform ivec2 dim;
float rb(vec2 p,float h,float r){ vec2 q=abs(p)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float smn(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
void main(){ vec2 w=(vUv-.5)*size; w.y=-w.y; vec4 n=texture2D(tNoise,w*.19), n2=texture2D(tNoise,w*.71+.3); vec2 c=w+half_; vec2 c0=c; c+=(vec2(n.r,n2.r)-.5)*.13; ivec2 id=ivec2(floor(c));
  float sd=3.,cr=0.,sc=0.; 
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 q=id+ivec2(x,y); if(q.x<0||q.y<0||q.x>=dim.x||q.y>=dim.y)continue; vec4 s=texelFetch(tState,q,0); vec2 d=c-(vec2(q)+.5);
    if(s.r>.002){ float k=s.r; sd=smn(sd,rb(d,.56*(.25+.75*k),.14)+(1.-k)*.22,.12); }
    if(s.g>.002){ float r=length(d)+(n2.r-.5)*.30; cr+=s.g*(-.34*exp(-r*r*6.5)+.13*exp(-pow((r-.66)*4.6,2.))); sc=max(sc,s.g*smoothstep(1.12,.35,r+(n.g-.4)*.35)); } }
  float k=1.-smoothstep(-.06,.05,sd); vec2 f=abs(fract(c0)-.5); float ed=max(f.x,f.y); bool inB=all(greaterThanEqual(c0,vec2(0.)))&&all(lessThan(c0,vec2(dim)));
  float ridge=smoothstep(.455,.495,ed)*k; float cush=inB?(1.-pow(min(ed*2.,1.),7.))*.045:.0;
  float h=-${PIT}*k+ridge*.020+cush*(1.-k)+cr; float g=smoothstep(.0,.06,sd)*(1.-smoothstep(.12,.5,sc)); 
  float at=max(abs(w.x)-half_.x,abs(w.y)-half_.y); h*=1.-smoothstep(.55,.95,at);
  gl_FragColor=vec4(h,g,sc,sd); }`;

const FIELD_PARS = /* glsl */`uniform sampler2D tField,tState; uniform vec2 uSize,uHalf; uniform ivec2 uDim;
vec4 fieldAt(vec2 w){ return textureLod(tField,vec2(w.x,-w.y)/uSize+.5,0.); }
float markAt(vec2 w){ ivec2 c=ivec2(floor(w+uHalf)); return (c.x<0||c.y<0||c.x>=uDim.x||c.y>=uDim.y)?0.:texelFetch(tState,c,0).a; }
`;

const GRASS_VS = /* glsl */`
attribute vec4 iPos,iB; uniform vec4 uShock[4]; uniform vec3 uCursor; uniform sampler2D tNoise; uniform float uBladeW; varying vec3 vCol; varying float vT;
void blade(out vec3 P,out vec3 N){
  vec2 r=iPos.xy; vec4 F=fieldAt(r); float mk=markAt(r); vec2 cc=floor(r+uHalf); vec2 fc=abs(fract(r+uHalf)-.5); float ed=max(fc.x,fc.y); bool inB=boardIn(cc);
  float chk=mod(cc.x+cc.y,2.); float out_=inB?0.:1.; float H=iB.y*F.g*(inB?mix(1.,.50,smoothstep(.36,.5,ed)):1.15)*(1.+.30*max(mk,0.)-.55*max(-mk,0.));
  float t=position.y; vec2 d=vec2(cos(iB.x),sin(iB.x)); vec2 ln=d*iB.z; ln+=(inB?(chk>.5?vec2(.30,.30):vec2(-.30,-.34)):vec2(0.)); 
  vec4 wn=textureLod(tNoise,r*.030-uTime*vec2(.022,.013),0.); float gust=smoothstep(.42,.80,wn.b); ln+=vec2(.42,.20)*(gust*.95+.10)*uWind; ln+=vec2(sin(uTime*2.7+r.x*2.1+iB.w*6.),cos(uTime*2.3+r.y*1.9+iB.w*5.))*(.05+.09*gust)*uWind;
  vec2 cd=r-uCursor.xz; ln+=cd*exp(-dot(cd,cd)*5.)*1.7*uCursor.y;
  for(int i=0;i<4;i++){ vec4 q=uShock[i]; float a=uTime-q.z; if(a>0.&&a<3.){ vec2 v=r-q.xy; float L=length(v); float w=L-a*11.; ln+=v/max(L,.1)*(exp(-w*w*.35)*1.7+sin(L*2.-a*16.)*.22*exp(-abs(w)*.15)*step(w,0.))*exp(-a*1.5)*q.w; } }
  float L2=min(length(ln),1.5); ln*=L2/max(length(ln),.001); 
  vec2 sd=vec2(-d.y,d.x); float w=uBladeW*(1.-pow(t,1.7))*(.7+.6*iB.w)*step(.012,H); vec2 off=ln*t*t*H; float y=F.r*(1.-out_)+iPos.w*out_+H*t*(1.-.26*L2*L2*t)-.012;
  P=vec3(r.x+sd.x*position.x*w+off.x,y,r.y+sd.y*position.x*w+off.y); vec3 tan_=normalize(vec3(2.*ln.x*t,1.,2.*ln.y*t)); vec3 bn=normalize(cross(vec3(sd.x,0.,sd.y),tan_)); if(bn.y<0.)bn=-bn; bn+=vec3(sd.x,0.,sd.y)*position.x*.55; N=normalize(mix(bn,vec3(0.,1.,0.),.42));
  float hv=iB.w; vec3 tip=mix(vec3(.31,.74,.055),vec3(.55,.95,.11),hv); tip=mix(tip,vec3(.62,.60,.20),step(.965,fract(hv*37.))*.8); vec3 rootc=vec3(.060,.20,.022);
  tip*=inB?(chk>.5?1.34:.72):.95; rootc*=chk>.5&&inB?1.7:1.; tip=mix(tip,tip*vec3(.72,.92,.85),wn.r*.5); vCol=mix(rootc,tip,smoothstep(-.05,.85,t)); vCol*=mix(.52,1.,smoothstep(0.,.65,t))*(1.-.5*smoothstep(.0,.9,F.b));
  vCol+=(vec3(.34,.36,.10)*max(mk,0.)+vec3(.0))*smoothstep(.1,1.,t); vCol*=1.-.32*max(-mk,0.); vT=t; }
`;

export class BoardView {
  constructor(gfx, world, models) {
    this.g = gfx; this.w = world; this.models = models; this.root = new THREE.Group(); world.scene.add(this.root);
    this.F = { tField: { value: null }, tState: { value: null }, uSize: { value: new THREE.Vector2() }, uHalf: U.half, uDim: { value: new THREE.Vector2() }, uBladeW: { value: .02 } };
    this.fieldMat = gfx.mat(FIELD_FS, { tState: this.F.tState, tNoise: U.tNoise, size: this.F.uSize, half_: U.half, dim: this.F.uDim });
    this.makeMaterials(); this.anims = []; this.frame = this.makeFrame();
  }
  makeMaterials() {
    const disp = s => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=vec3(position.x,fieldAt(position.xz).r,position.z); vWPos=transformed;'); };
    this.mGround = patchCommon(new THREE.MeshStandardMaterial({ roughness: 1 }), 'ground', { pars: FIELD_PARS, parsF: SAND_GLSL, extra: this.F, vs: disp, fs: s => {
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `
        vec4 F_=fieldAt(vWPos.xz); float rg_; vec2 dn_; vec3 sc_=sandColor(vWPos,rg_,dn_); vec4 nn_=texture2D(tNoise,vWPos.xz*.27); float mk_=markAt(vWPos.xz);
        float wall_=smoothstep(-.075,-.005,F_.a); vec3 soil_=mix(vec3(.20,.105,.045),vec3(.34,.20,.09),nn_.g); sc_=mix(sc_,soil_,wall_*.92); vec2 cc_=floor(vWPos.xz+uHalf); bool ib_=all(greaterThanEqual(cc_,vec2(0.)))&&cc_.x<float(uDim.x)&&cc_.y<float(uDim.y); vec3 turf_=ib_?(mod(cc_.x+cc_.y,2.)>.5?vec3(.21,.43,.045):vec3(.075,.20,.024)):vec3(.11,.25,.03); sc_=mix(sc_,turf_*(.6+.8*nn_.b),smoothstep(-.005,.05,F_.a));
        float ao_=mix(.60,1.,smoothstep(-.02,-.40,F_.a)); ao_=mix(ao_,.62,smoothstep(.0,.05,F_.a)); 
        vec2 f_=abs(fract(vWPos.xz+uHalf)-.5); float ed_=max(f_.x,f_.y); float in_=smoothstep(-.06,-.10,F_.a); sc_*=1.-.13*smoothstep(.45,.485,ed_)*(1.-smoothstep(.485,.5,ed_))*in_;
        vec3 char_=mix(vec3(.018,.015,.013),vec3(.10,.075,.055),smoothstep(.35,.75,nn_.r+.2*(nn_.a-.5))); sc_=mix(sc_,char_,smoothstep(.10,.62,F_.b)); sc_+=vec3(.10,.08,.02)*max(mk_,0.)*in_;
        diffuseColor.rgb=sc_*ao_;`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rg_;')
        .replace('#include <normal_fragment_maps>', `{ vec2 e_=vec2(.030,0.); float hx_=fieldAt(vWPos.xz+e_.xy).r-fieldAt(vWPos.xz-e_.xy).r, hz_=fieldAt(vWPos.xz+e_.yx).r-fieldAt(vWPos.xz-e_.yx).r; vec3 nw_=normalize(vec3(-hx_/.06-dn_.x*.9,1.,-hz_/.06-dn_.y*.9)); normal=normalize((viewMatrix*vec4(nw_,0.)).xyz); }`); } });
    const dep = (pre, body, key, side = THREE.DoubleSide) => { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side }); m.onBeforeCompile = s => { Object.assign(s.uniforms, { uTime: U.time, uWind: U.wind, uShock: U.shock, uCursor: U.cursor, tNoise: U.tNoise, ...this.F }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime,uWind;\n' + pre).replace('#include <begin_vertex>', body); }; m.customProgramCacheKey = () => key; return m; };
    this.dGround = dep(FIELD_PARS, 'vec3 transformed=vec3(position.x,fieldAt(position.xz).r,position.z);', 'dground', THREE.FrontSide);
    const G = FIELD_PARS + 'bool boardIn(vec2 c){ return c.x>=0.&&c.y>=0.&&c.x<float(uDim.x)&&c.y<float(uDim.y); }\n' + GRASS_VS;
    this.mGrass = patchCommon(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'grass', { extra: this.F, parsV: G.replace(/uniform vec4 uShock\[4\];|/g, m => m), parsF: 'uniform float uNight; varying vec3 vCol; varying float vT; varying vec3 vWPos;', vs: s => {
      s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 bP_,objectNormal; blade(bP_,objectNormal);').replace('#include <begin_vertex>', 'vec3 transformed=bP_; vWPos=bP_;'); },
      fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', 'float vT_=clamp(vT,0.,1.); diffuseColor.rgb=clamp(vCol,vec3(0.),vec3(1.3));').replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; float faceDirection=1.;').replace('#include <lights_lambert_pars_fragment>', /* glsl */`
        varying vec3 vViewPosition; struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
        void RE_Direct_Lambert(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in LambertMaterial material,inout ReflectedLight reflectedLight){
          float nl=dot(geometryNormal,directLight.direction); float w=saturate(nl*.72+.28); vec3 b=BRDF_Lambert(material.diffuseColor); reflectedLight.directDiffuse+=w*directLight.color*b;
          float back=pow(saturate(dot(geometryViewDir,-directLight.direction)*.5+.5),2.); reflectedLight.directDiffuse+=directLight.color*b*vec3(1.2,1.25,.35)*back*clamp(vT*vT,0.,1.)*1.05; 
          vec3 h=normalize(directLight.direction+geometryViewDir); reflectedLight.directDiffuse+=directLight.color*pow(saturate(dot(geometryNormal,h)),38.)*.055*clamp(vT,0.,1.); }
        void RE_IndirectDiffuse_Lambert(const in vec3 irradiance,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in LambertMaterial material,inout ReflectedLight reflectedLight){ reflectedLight.indirectDiffuse+=irradiance*BRDF_Lambert(material.diffuseColor)*(1.7+1.9*uNight); }
        #define RE_Direct RE_Direct_Lambert
        #define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
        `); } });
    this.dGrass = dep(G, 'vec3 transformed,n_; blade(transformed,n_);', 'dgrass');
    // глянцевые цифры
    this.mDigit = DIGIT_COLORS.map((c, i) => i ? patchCommon(new THREE.MeshPhysicalMaterial({ color: c, roughness: .24, clearcoat: this.g.q.id === 'low' ? 0 : 1, clearcoatRoughness: .07, envMapIntensity: .75, specularIntensity: .7 }), 'digit', { parsF: 'uniform float uNight; varying vec3 vWPos;', vs: s => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWPos=(instanceMatrix*vec4(transformed,1.)).xyz;'); },
      fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=(diffuseColor.rgb+vec3(.02))*(.10+uNight*.65);'); } }) : null);
    // флажок
    const WAVE = `{ float k_=clamp((position.x-.0)/.56,0.,1.); float ph_=float(gl_InstanceID)*1.7; float w_=sin(position.x*9.-uTime*6.5+ph_)*.055*k_+sin(position.x*15.-uTime*9.3+ph_*2.+position.y*5.)*.018*k_; transformed.z+=w_*(.7+.5*uWind); transformed.y+=-.05*k_*k_+sin(uTime*2.1+ph_)*.012*k_; transformed.x*=1.-.05*k_*(1.+sin(uTime*3.+ph_)*.5); }`;
    this.mCloth = patchCommon(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .72, side: THREE.DoubleSide }), 'flag', { parsF: 'uniform float uNight; uniform vec3 uSunCol,uSun; varying vec3 vWPos; varying vec2 vP;', pars: '', parsV: 'varying vec2 vP;', vs: s => { s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `vec3 objectNormal; { float k_=clamp(position.x/.56,0.,1.); float ph_=float(gl_InstanceID)*1.7; float d_=cos(position.x*9.-uTime*6.5+ph_)*.055*9.*k_+cos(position.x*15.-uTime*9.3+ph_*2.+position.y*5.)*.018*15.*k_; objectNormal=normalize(vec3(-d_,0.,1.)); }`).replace('#include <begin_vertex>', '#include <begin_vertex>\n vP=position.xy;' + WAVE).replace('#include <project_vertex>', '#include <project_vertex>\n vWPos=(instanceMatrix*vec4(transformed,1.)).xyz;'); },
      fs: s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `vec2 u_=vec2(vP.x/.56,(vP.y-.60)/.38); float hem_=smoothstep(.055,.035,min(min(u_.y,1.-u_.y),1.-u_.x)); vec3 rd_=vec3(.86,.028,.022); diffuseColor.rgb=mix(rd_,rd_*.62,hem_*.7); float wv_=sin(vP.x*900.)*sin(vP.y*900.); diffuseColor.rgb*=1.+wv_*.04;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n { vec3 sv=normalize((viewMatrix*vec4(uSun,0.)).xyz); reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.,.55,.4)*uSunCol*max(dot(-normal,sv),0.)*.20; } totalEmissiveRadiance+=diffuseColor.rgb*(.05+uNight*.5);`); } });
    this.dCloth = dep('', '#include <begin_vertex>\n' + WAVE, 'dflag');
    this.mPole = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .15 });
  }
  makeFrame() {
    const s = new THREE.Shape(), r = .13, h = .47; s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h); s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
    const hole = new THREE.Path(), k = .43, q = .10; hole.moveTo(-k + q, -k); hole.lineTo(k - q, -k); hole.quadraticCurveTo(k, -k, k, -k + q); hole.lineTo(k, k - q); hole.quadraticCurveTo(k, k, k - q, k); hole.lineTo(-k + q, k); hole.quadraticCurveTo(-k, k, -k, k - q); hole.lineTo(-k, -k + q); hole.quadraticCurveTo(-k, -k, -k + q, -k); s.holes.push(hole);
    const g = new THREE.ShapeGeometry(s, 6); g.rotateX(-Math.PI / 2); const mk = c => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false, depthWrite: false, opacity: 0 })); m.renderOrder = 5; m.visible = false; this.w.fx.add(m); return m; };
    this.hintFrame = mk(new THREE.Color(2.4, 1.7, .25)); return mk(new THREE.Color(1.3, 1.3, 1.25));
  }

  // Поле строится один раз под размер; цифры и мины появляются, когда известна раскладка (arm).
  build(mode, flip) {
    this.dispose(); this.G = { W: mode.W, H: mode.H, N: mode.W * mode.H }; this.flip = flip; const W = this.W = flip ? mode.H : mode.W, H = this.H = flip ? mode.W : mode.H; this.hw = W / 2; this.hh = H / 2;
    this.anims.length = 0; const q = this.g.q, F = this.F;
    this.state = new Float32Array(W * H * 4); this.mark = new Float32Array(W * H); this.markT = new Float32Array(W * H);
    this.stateTex = new THREE.DataTexture(this.state, W, H, THREE.RGBAFormat, THREE.FloatType); this.stateTex.minFilter = this.stateTex.magFilter = THREE.NearestFilter; F.tState.value = this.stateTex; F.uDim.value.set(W, H); F.uSize.value.set(W + 2 * MG, H + 2 * MG);
    const px = Math.min(q.px, Math.floor(2048 / (Math.max(W, H) + 2 * MG)));
    this.rt = new THREE.WebGLRenderTarget((W + 2 * MG) * px, (H + 2 * MG) * px, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); F.tField.value = this.rt.texture;
    // земля под полем
    const g = new THREE.PlaneGeometry(W + 2, H + 2, (W + 2) * q.seg, (H + 2) * q.seg); g.rotateX(-Math.PI / 2); const m = this.ground = new THREE.Mesh(g, this.mGround); m.customDepthMaterial = this.dGround; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.root.add(m);
    this.buildGrass(); this.buildFlags(); this.dirty = true;
  }
  arm(game) { this.disarm(); this.game = game; this.buildDigits(); this.buildMines(); }
  disarm() { for (const m of [...(this.digits || []), this.mines]) if (m) { this.root.remove(m); m.dispose(); } this.digits = null; this.mines = null; this.game = null; }
  // Трава отрастает заново волной от центра
  renew() {
    const G = this.G, st = this.state, old = this.game, keep = []; this.anims.length = 0; this.setHint(-1);
    if (old) { const ds = this.digits, sl = this.slot; for (let i = 0; i < G.N; i++) if (old.open[i] && old.nums[i]) { const [x, z] = this.pos(i), n = old.nums[i]; keep.push([ds[n], sl[i], x, z]); } const mines = this.mines; mines.visible = false; this.digits = null; this.mines = null; this.game = null;
      this.anim(0, .3, k => { for (const [m, j, x, z] of keep) this.put(m, j, x, -PIT + .13 - k * .3, z, .24, 0, 0, (1 - k) * 1.06); }, () => { for (const m of new Set(keep.map(q => q[0]))) { this.root.remove(m); m.dispose(); } this.root.remove(mines); mines.dispose(); }); }
    for (let i = 0; i < G.N; i++) { const s = this.sid(i) * 4, a = st[s], b = st[s + 1]; if (a > 0 || b > 0) { const [x, z] = this.pos(i), d = .12 + Math.hypot(x, z) * .028; this.anim(d, .5, k => { const e = 1 - easeOut(k); st[s] = a * e; st[s + 1] = b * e; this.dirty = true; }); } this.hideFlag(i); }
  }
  buildGrass() {
    const { W, H, hw, hh } = this, q = this.g.q, r = rng(991), world = this.w; const cells = W * H; const per = Math.min(q.id === 'low' ? 110 : 420, Math.floor(q.blades * .74 / cells)); const P = [], B = [];
    const push = (x, z, y, hK) => { P.push(x, z, r(), y); B.push(r() * 6.283, (.150 + .095 * r()) * hK, .10 + r() * .36, r()); };
    const side = Math.ceil(Math.sqrt(per));
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) for (let k = 0; k < per; k++) { const a = (k % side + r()) / side, b = (Math.floor(k / side) + r()) / Math.ceil(per / side); push(i - hw + a, j - hh + Math.min(b, .999), 0, 1); }
    const mn = Math.min(Math.floor(q.blades * .5), Math.floor(per * ((W + 4) * (H + 4) - cells) * 1.1)); let c = 0;
    for (let k = 0; k < mn * 3 && c < mn; k++) { const x = (r() * 2 - 1) * (hw + 2.6), z = (r() * 2 - 1) * (hh + 2.6), d = boardDist(x, z, hw, hh); if (d < .02) continue; const n = Math.sin(x * 1.3 + z * .7) * .22 + Math.sin(x * .5 - z * 1.9 + 2) * .25 + Math.sin(x * 3.1 + 1) * Math.sin(z * 2.7) * .2; const t = 1 - (d + n * .9) / 1.55; if (r() > t * 1.6) continue; push(x, z, world.H(x, z), .62 + Math.min(1, t) * .75 + r() * .3); c++; }
    const S = q.bladeSeg, pos = [], idx = []; for (let s = 0; s < S; s++) { const t = s / S; pos.push(-1, t, 0, 1, t, 0); } pos.push(0, 1, 0); for (let s = 0; s < S - 1; s++) { const a = s * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } idx.push(S * 2 - 2, S * 2 - 1, S * 2);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map(() => 0), 3)); g.setIndex(idx); g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(P), 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4)); g.instanceCount = P.length / 4;
    this.F.uBladeW.value = .0135 * Math.sqrt(Math.max(.6, Math.min(7, 300 / per))); const m = this.grass = new THREE.Mesh(g, this.mGrass); m.frustumCulled = false; m.receiveShadow = true; m.castShadow = q.grassShadow; m.customDepthMaterial = this.dGrass; this.root.add(m); this.bladeCount = P.length / 4;
  }
  inst(geo, mat, n, cast = true) { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; _m.makeScale(0, 0, 0); for (let i = 0; i < n; i++) m.setMatrixAt(i, _m); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.root.add(m); return m; }
  buildDigits() {
    const g = this.game; this.slot = new Int16Array(g.N).fill(-1); const cnt = new Array(9).fill(0); for (let i = 0; i < g.N; i++) if (!g.mines[i] && g.nums[i]) this.slot[i] = cnt[g.nums[i]]++;
    this.digits = cnt.map((c, k) => k && c ? this.inst(this.models['d' + k], this.mDigit[k], c) : null);
  }
  buildFlags() {
    if (!this.gPole) {
      const parts = [], col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
      const p = col(new THREE.CylinderGeometry(.021, .026, 1.18, 10), [.86, .82, .74]); p.translate(0, .43, 0); const b = col(new THREE.SphereGeometry(.05, 14, 10), [1, .62, .09]); b.translate(0, 1.04, 0); parts.push(p, b);
      const M = { position: [], normal: [], color: [], index: [] }; let o = 0; for (const q of parts) { for (const k of ['position', 'normal', 'color']) M[k].push(...q.attributes[k].array); M.index.push(...Array.from(q.index.array, v => v + o)); o += q.attributes.position.count; }
      this.gPole = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) this.gPole.setAttribute(k, new THREE.Float32BufferAttribute(M[k], 3)); this.gPole.setIndex(M.index);
      this.gCloth = new THREE.PlaneGeometry(.56, .38, 14, 5); this.gCloth.translate(.28, .79, 0);
    }
    this.poles = this.inst(this.gPole, this.mPole, this.G.N); this.cloths = this.inst(this.gCloth, this.mCloth, this.G.N); this.cloths.customDepthMaterial = this.dCloth;
  }
  buildMines() { this.mineList = []; this.game.mines.forEach((v, i) => v && this.mineList.push(i)); this.mines = this.inst(this.models.mine, this.w.mineMaterial(), this.mineList.length); this.mines.visible = false; }

  /* координаты */
  xy(i) { const g = this.G, x = i % g.W, y = (i / g.W) | 0; return this.flip ? [y, g.W - 1 - x] : [x, y]; }
  pos(i) { const [a, b] = this.xy(i); return [a - this.hw + .5, b - this.hh + .5]; }
  sid(i) { const [a, b] = this.xy(i); return b * this.W + a; }
  cellAt(a, b) { if (a < 0 || b < 0 || a >= this.W || b >= this.H) return -1; const g = this.G; return this.flip ? a * g.W + (g.W - 1 - b) : b * g.W + a; }
  pick(ray) {
    const o = ray.origin, d = ray.direction, at = y => { const t = (y - o.y) / d.y; return t > 0 ? this.cellAt(Math.floor(o.x + d.x * t + this.hw), Math.floor(o.z + d.z * t + this.hh)) : -1; };
    const top = at(.13); if (top >= 0 && !this.game?.open[top]) return top; const low = at(-.06); return low >= 0 ? low : top;
  }

  /* анимации: запись { t0, dur, fn(k), end() } */
  anim(delay, dur, fn, end) { this.anims.push({ t0: this.now + delay, dur, fn, end }); }
  put(mesh, i, x, y, z, rx, ry, rz, s) { _e.set(rx, ry, rz); _q.setFromEuler(_e); _m.compose(_p.set(x, y, z), _q, typeof s === 'number' ? _s.set(s, s, s) : _s.set(...s)); mesh.setMatrixAt(i, _m); mesh.instanceMatrix.needsUpdate = true; }
  setS(i, ch, v) { this.state[this.sid(i) * 4 + ch] = v; this.dirty = true; }
  digit(i, k, hop = 0, spin = 0) { const n = this.game.nums[i]; if (!n || this.game.mines[i]) return; const [x, z] = this.pos(i); const s = Math.max(0, k) * 1.06; this.put(this.digits[n], this.slot[i], x, -PIT + .13 + hop, z, .24, spin, 0, s); }
  dig(i, delay = 0) {
    this.setS(i, 0, Math.max(this.state[this.sid(i) * 4], .001));
    this.anim(delay, .26, k => this.setS(i, 0, easeOut(k)));
    if (this.game.nums[i]) { const sp = (Math.random() - .5) * 1.2; this.anim(delay + .07, .42, k => this.digit(i, easeOutBack(k), Math.sin(Math.PI * Math.min(1, k * 1.25)) * .34, (1 - easeOut(k)) * sp)); }
  }
  undig(i) { this.anim(0, .3, k => this.setS(i, 0, 1 - k)); }
  flag(i, on, delay = 0) {
    const [x, z] = this.pos(i), tilt = ((i * 37) % 11 - 5) * .012, yaw = -.18 + ((i * 53) % 13 - 6) * .03, set = (y, s, rz = tilt, rx = -.05) => { this.put(this.poles, i, x - .17, y, z + .05, rx, yaw, rz, s); this.put(this.cloths, i, x - .17, y, z + .05, rx, yaw, rz, s); };
    if (on) this.anim(delay, .46, k => { const d = k < .42 ? (k / .42) ** 2 : 1, b = k < .42 ? 0 : Math.sin((k - .42) / .58 * Math.PI * 3) * (1 - (k - .42) / .58) ** 2; set((1 - d) * 2.3, k < .42 ? [1, 1.12, 1] : [1 + b * .05, 1 - b * .08, 1 + b * .05], tilt + b * .16); });
    else this.anim(delay, .34, k => { set(easeOut(k) * 1.5, Math.max(0, 1 - k * k), tilt + k * 1.4, -.05 - k * .8); if (k >= 1) set(0, 0); });
  }
  dropFlag(i, delay) { const [x, z] = this.pos(i), s = i % 2 ? 1 : -1; this.anim(delay, .7, k => { const a = Math.min(1.42, k * k * 2.4) * s; const b = k > .75 ? Math.sin((k - .75) * 25) * .06 * (1 - k) : 0; for (const m of [this.poles, this.cloths]) this.put(m, i, x - .17, 0, z + .05, 0, 0, a + b, 1); }); }
  hideFlag(i) { for (const m of [this.poles, this.cloths]) this.put(m, i, 0, -9, 0, 0, 0, 0, 0); }
  showMine(i, delay = 0, y = .06, s = .31) { this.mines.visible = true; const j = this.mineList.indexOf(i), [x, z] = this.pos(i), ry = (i * 1.7) % 6.28; this.anim(delay, .36, k => this.put(this.mines, j, x, -.45 + (y + .45) * easeOutBack(k), z, .25, ry, .15, s * Math.min(1, k * 3))); }
  hideMine(i) { const j = this.mineList.indexOf(i); this.put(this.mines, j, 0, -9, 0, 0, 0, 0, 0); }
  crater(i, delay = 0, k0 = 1) { this.anim(delay, .22, k => { this.setS(i, 1, easeOut(k) * k0); this.setS(i, 0, Math.max(this.state[this.sid(i) * 4], easeOut(k) * .9)); }); }
  heal(i) { const a = this.state[this.sid(i) * 4 + 1], d = this.state[this.sid(i) * 4]; this.anim(0, .6, k => { this.setS(i, 1, a * (1 - k)); this.setS(i, 0, d * (1 - k)); }); }
  hopDigits(cx, cz, speed = 9, h = .5) { const g = this.game; for (let i = 0; i < g.N; i++) if (g.open[i] && g.nums[i]) { const [x, z] = this.pos(i), d = Math.hypot(x - cx, z - cz) / speed; this.anim(d, .55, k => this.digit(i, 1 + Math.sin(k * Math.PI) * .18, Math.sin(k * Math.PI) * h, k * Math.PI * 2)); } }

  setMarks(map) { this.markT.fill(0); for (const [i, v] of map) if (i >= 0) this.markT[this.sid(i)] = v; }
  setFrame(i, a, mesh = this.frame) { mesh.userData.a = i < 0 ? 0 : a; if (i >= 0) { const [x, z] = this.pos(i); mesh.userData.x = x; mesh.userData.z = z; if (!mesh.visible) { mesh.position.set(x, 0, z); mesh.visible = true; } mesh.userData.y = this.game?.open[i] ? -.02 : .19; } }
  setHint(i) { this.hintCell = i; this.setFrame(i, 1, this.hintFrame); }

  update(dt, t) {
    this.now = t; const A = this.anims;
    for (let j = 0, n = A.length; j < n; j++) { const a = A[j]; if (t < a.t0) continue; const k = Math.min(1, (t - a.t0) / a.dur); a.fn(k); if (k >= 1) { a.done = 1; a.end?.(); } }
    if (A.length) { let w = 0; for (let j = 0; j < A.length; j++) if (!A[j].done) A[w++] = A[j]; A.length = w; }
    if (!this.G) return;
    const f = 1 - Math.exp(-dt * 16); let ch = false; for (let i = 0; i < this.mark.length; i++) { let T = this.markT[i]; const d = T - this.mark[i]; if (Math.abs(d) > .002) { this.mark[i] += d * f; this.state[i * 4 + 3] = this.mark[i]; ch = true; } }
    if (this.hintCell >= 0 && this.game) { const s = this.sid(this.hintCell); this.state[s * 4 + 3] = .55 + .45 * Math.sin(t * 5); ch = true; this.hintFrame.scale.setScalar(1 + .06 * Math.sin(t * 5)); }
    if (ch || this.dirty) this.stateTex.needsUpdate = true;
    for (const m of [this.frame, this.hintFrame]) { const u = m.userData; if (!m.visible) continue; m.material.opacity += ((u.a || 0) - m.material.opacity) * f; m.position.x += (u.x - m.position.x) * Math.min(1, dt * 26); m.position.z += (u.z - m.position.z) * Math.min(1, dt * 26); m.position.y += (u.y - m.position.y) * f; if (!u.a && m.material.opacity < .01) m.visible = false; }
    if (this.dirty) { this.dirty = false; const r = this.g.r, prev = r.getRenderTarget(); this.stateTex.needsUpdate = true; this.g.pass(this.fieldMat, this.rt); r.setRenderTarget(prev); }
  }
  dispose() { if (!this.G) return; this.root.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); this.ground.geometry.dispose(); this.grass.geometry.dispose(); this.root.clear(); this.rt.dispose(); this.stateTex.dispose(); this.hintCell = -1; this.frame.visible = this.hintFrame.visible = false; this.game = this.G = this.digits = this.mines = null; this.anims.length = 0; }
}
