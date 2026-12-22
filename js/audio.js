// Звук: эффекты в объёме, прибой, ночные сверчки и тихая мелодия на калимбе.
const FILES = ['dig0', 'dig1', 'dig2', 'boom', 'pop0', 'pop1', 'pop2', 'fuse', 'flag', 'unflag', 'ui', 'start', 'rocket', 'burst0', 'burst1', 'sea', 'night', 'kal', 'mar'];
const semi = n => 2 ** (n / 12), rnd = (a, b) => a + Math.random() * (b - a);
const NOTES = [0, 0, 2, 4, 7, 9, 12, 14, 16];               // цифра в клетке звучит своей нотой
const CHORDS = [[0, 4, 7, 11, 14], [-3, 0, 4, 7, 12], [-7, -3, 0, 4, 9], [-5, -1, 2, 7, 14]]; // До, Ля минор, Фа, Соль
const LINES = [[0, null, 2, 4, null, 3, null, 1], [2, null, null, 3, 4, null, 2, null], [1, 3, null, 4, null, 2, null, null], [4, null, 3, null, 2, null, 1, null]];
export class Audio3 {
  constructor() { this.mode = 'on'; this.raw = {}; this.buf = {}; this.sky = 'day'; this.last = {}; this.step = 0; }
  // Скачиваем заранее, а распаковываем после первого щелчка: раньше браузер звук не разрешает
  async load(cb) { let n = 0; await Promise.all(FILES.map(f => fetch(`assets/snd-${f}.mp3`).then(r => r.ok ? r.arrayBuffer() : null).then(b => { if (b) this.raw[f] = b; }).catch(() => { }).finally(() => cb?.(++n / FILES.length)))); }
  unlock() {
    if (this.c) { if (this.c.state !== 'running' && !document.hidden) this.c.resume().catch(() => { }); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const c = this.c = new A({ latencyHint: 'interactive' });
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -9; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .18; this.out = c.createGain(); this.out.gain.value = this.mode === 'off' ? 0 : .9; this.out.connect(comp).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.out); this.mus = c.createGain(); this.mus.gain.value = this.mode === 'on' ? .5 : 0; this.mus.connect(this.out); this.amb = c.createGain(); this.amb.gain.value = 0; this.amb.connect(this.out);
    const L = c.sampleRate * 1.9 | 0, ir = c.createBuffer(2, L, c.sampleRate); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let y = 0; for (let i = 0; i < L; i++) { y += ((Math.random() * 2 - 1) - y) * .32; d[i] = y * Math.exp(-i / c.sampleRate * 3.4); } }
    this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = .55; this.rev.connect(rg).connect(this.out);
    document.addEventListener('visibilitychange', () => document.hidden ? c.suspend() : c.resume());
    Promise.all(Object.entries(this.raw).map(([k, b]) => c.decodeAudioData(b).then(x => { this.buf[k] = x; }).catch(() => { }))).then(() => { this.raw = {}; this.loops(); this.next = c.currentTime + .8; this.pump(); setInterval(() => this.pump(), 180); });
  }
  loops() { this.lp = {}; for (const k of ['sea', 'night']) { if (!this.buf[k]) continue; const s = this.c.createBufferSource(), g = this.c.createGain(); s.buffer = this.buf[k]; s.loop = true; s.loopStart = 1; s.loopEnd = 15; g.gain.value = 0; s.connect(g).connect(this.amb); s.start(0, 1); this.lp[k] = g; } this.amb.gain.setTargetAtTime(1, this.c.currentTime, 1.2); this.mood(this.sky); }
  mood(n) { this.sky = n; if (!this.lp) return; const t = this.c.currentTime; this.lp.sea?.gain.setTargetAtTime({ day: .17, eve: .14, night: .10 }[n], t, .9); this.lp.night?.gain.setTargetAtTime({ day: 0, eve: .018, night: .075 }[n], t, 1.2); }
  scene(s) { this.where = s; }
  setMode(m) { this.mode = m; if (!this.c) return; const t = this.c.currentTime; this.out.gain.setTargetAtTime(m === 'off' ? 0 : .9, t, .05); this.mus.gain.setTargetAtTime(m === 'on' ? .5 : 0, t, .15); }
  tick() { }
  hit(name, { g = 1, r = 1, x = 0, at = 0, rev = 0, lp = 0, bus = this.sfx } = {}) {
    const b = this.buf[name], c = this.c; if (!b || !c || c.state !== 'running') return; const s = c.createBufferSource(), v = c.createGain(), p = c.createStereoPanner(); s.buffer = b; s.playbackRate.value = r; v.gain.value = g; p.pan.value = Math.max(-.8, Math.min(.8, x / 16));
    let n = s; if (lp) { const f = c.createBiquadFilter(); f.frequency.value = lp; n = n.connect(f); } n.connect(v).connect(p).connect(bus); if (rev) { const e = c.createGain(); e.gain.value = rev; p.connect(e).connect(this.rev); } s.start(at || c.currentTime);
  }
  // звук одного вида не чаще, чем раз в gap секунд
  gate(k, gap) { const t = this.c.currentTime; if (t - (this.last[k] || -9) < gap) return false; this.last[k] = t; return true; }
  play(name, o = {}) {
    const c = this.c; if (!c || this.mode === 'off' || c.state !== 'running') return; const t = c.currentTime, x = o.x || 0, dig = () => 'dig' + (Math.random() * 3 | 0);
    switch (name) {
      case 'ui': return this.hit('ui', { g: .5, r: 1.1 });
      case 'hover': return this.gate('hover', .045) && this.hit('ui', { g: .045, r: rnd(1.7, 2) });
      case 'no': return [0, .09].forEach(d => this.hit('mar', { g: .4, r: semi(d ? -14 : -11), at: t + d }));
      case 'start': this.hit('start', { g: .32, r: 1.05 }); return [0, 4, 7, 12].forEach((n, i) => this.hit('kal', { g: .34, r: semi(n), at: t + i * .075, rev: .3 }));
      case 'dig': { this.hit(dig(), { g: .75, r: rnd(.92, 1.08), x }); if (o.n === 1) return o.num && this.hit('mar', { g: .34, r: semi(NOTES[o.num]), x, at: t + .09, rev: .25 });
        const w = Math.min(o.depth, 34), m = Math.min(16, 2 + w); for (let i = 1; i <= m; i++) { const k = i / m, at = t + k * w * .042; this.hit(dig(), { g: .42 * (1 - k * .5), r: rnd(.95, 1.2), x: x + rnd(-5, 5), at }); if (i % 2) this.hit('kal', { g: .15 + .08 * k, r: semi([0, 2, 4, 7, 9, 12, 14, 16, 19][(i >> 1) % 9]), at, x: x + rnd(-5, 5), rev: .3 }); } return; }
      case 'flag': this.hit('flag', { g: .8, r: rnd(.96, 1.05), x }); return this.hit('mar', { g: .2, r: semi(12), x, at: t + .2, rev: .2 });
      case 'unflag': return this.hit('unflag', { g: .6, r: rnd(.96, 1.06), x });
      case 'fuse': this.duck(4); return this.hit('fuse', { g: .95, x });
      case 'boom': return this.hit('boom', { g: 1.0, x: x * .4, rev: .22 });
      case 'pop': return this.gate('pop', .035) && this.hit('pop' + (Math.random() * 3 | 0), { g: rnd(.5, .75), r: rnd(.82, 1.18), x, rev: .15 });
      case 'rocket': return this.hit('rocket', { g: .17, r: rnd(.85, 1.2), x: rnd(-10, 10), rev: .1 });
      case 'burst': return this.hit('burst' + (Math.random() * 2 | 0), { g: rnd(.34, .52), r: rnd(.85, 1.15), x, lp: 7000, rev: .28 });
      case 'renew': return [7, 4, 0, 12].forEach((n, i) => this.hit('kal', { g: .3, r: semi(n), at: t + i * .08, rev: .3 }));
      case 'hint': return [0, 7, 12].forEach((n, i) => this.hit('kal', { g: .32, r: semi(n), at: t + i * .1, rev: .4 }));
      case 'win': this.duck(3); [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => { this.hit('kal', { g: .42, r: semi(n), at: t + i * .095, rev: .45 }); this.hit('mar', { g: .3, r: semi(n - 12), at: t + i * .095, rev: .2 }); }); return [0, 4, 7, 12, 16].forEach(n => this.hit('kal', { g: .26, r: semi(n), at: t + .86, rev: .6 }));
    }
  }
  duck(s) { const g = this.mus.gain, t = this.c.currentTime; if (this.mode !== 'on') return; g.setTargetAtTime(.04, t, .06); g.setTargetAtTime(.5, t + s, .8); }
  // Мелодия сочиняется на ходу и не повторяется точь-в-точь; ночью медленнее и ниже
  pump() {
    const c = this.c; if (!c || c.state !== 'running' || this.mode !== 'on') { if (c) this.next = Math.max(this.next || 0, c.currentTime + .3); return; } if (this.next < c.currentTime) this.next = c.currentTime + .1;
    while (this.next < c.currentTime + .5) {
      const e = this.sky === 'night' ? .40 : this.sky === 'eve' ? .34 : .29, i = this.step++, beat = i % 8, bar = i >> 3, ch = CHORDS[bar % 4], sec = (bar >> 2) % 4, at = this.next + rnd(0, .012), low = this.sky === 'night' ? -12 : 0, play = this.where === 'play'; if (!beat) this.line = LINES[Math.random() * 4 | 0];
      if (beat === 0 || beat === 5) this.hit('mar', { g: beat ? .20 : .34, r: semi(ch[0] - 12), at, bus: this.mus, rev: .08 });
      if ((beat === 3 || beat === 6) && sec !== 3) this.hit('mar', { g: .13, r: semi(ch[beat === 3 ? 2 : 1]), at, bus: this.mus, x: 5, rev: .08 });
      const n = this.line[beat]; if (n !== null && Math.random() < (play ? .55 : .85) && !(play && sec === 3)) this.hit('kal', { g: rnd(.24, .36), r: semi(ch[n] + low + (Math.random() < .12 ? 12 : 0)), at, bus: this.mus, x: -4, rev: .16 });
      this.next += e * (beat % 2 ? .94 : 1.06);
    }
  }
}
