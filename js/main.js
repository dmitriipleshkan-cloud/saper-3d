// Сборка игры: загрузка, цикл кадров, управление, ход партии.
import * as THREE from 'three';
import { MODES, Game, findSeed, rng, encodeChallenge, decodeChallenge } from './logic.js';
import { Gfx, decodeModels, QUALITY } from './gfx.js';
import { World, U } from './world.js';
import { BoardView } from './board.js';
import { Fx } from './fx.js';
import { Rig } from './camera.js';
import { Audio3 } from './audio.js';
import { $, ICON, fmt, fmtF, plural, store, tip, buildMenu, rules } from './ui.js';

const SHARE_URL = 'https://dmitriipleshkan-cloud.github.io/saper-3d/'; // адрес опубликованной игры, подставляется после публикации
const params = new URLSearchParams(location.search); // только для проверки на своём компьютере
const touch = matchMedia('(pointer:coarse)').matches || params.has('touch');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
document.body.classList.toggle('touch', touch);

const S = { screen: 'load', mode: MODES.m, game: null, shell: null, dig: true, started: 0, time: 0, clean: true, hints: 0, dare: null, daily: false, cursor: -1, busy: 0, sky: 'day', speed: 1, slow: 0 };
let gfx, world, board, fx, rig, audio, t = 0, last = 0;

/* ---------- загрузка ---------- */
const bar = (k, s) => { $('bar').style.width = Math.round(k * 100) + '%'; if (s) $('loadtext').textContent = s; };
async function load() {
  bar(.05); const parts = { models: 0, sky: 0, boom: 0, snd: 0 }, show = s => bar(.05 + .8 * (parts.models * .35 + parts.sky * .3 + parts.boom * .15 + parts.snd * .2), s);
  const pic = (u, srgb = false) => new Promise((ok, no) => new THREE.TextureLoader().load(u, x => { x.colorSpace = THREE.NoColorSpace; x.generateMipmaps = false; x.minFilter = x.magFilter = THREE.LinearFilter; ok(x); }, undefined, () => no(new Error('Не загрузилась картинка ' + u))));
  const models = fetch('assets/models.json').then(r => { if (!r.ok) throw new Error('Не загрузились модели'); return r.json(); }).then(j => { parts.models = 1; show('Сажаем пальмы'); return decodeModels(j); });
  const skies = Promise.all(['day', 'eve', 'night'].map(n => pic(`assets/sky-${n}.webp`).then(x => { x.wrapS = THREE.RepeatWrapping; parts.sky += 1 / 3; show(); return [n, x]; }))).then(Object.fromEntries);
  const boom = pic('assets/boom.webp').then(x => { parts.boom = 1; show('Закапываем мины'); return x; });
  audio = new Audio3(); const snd = audio.load(k => { parts.snd = k; show(); }).catch(() => { });
  await Promise.all([document.fonts.load('900 40px Rubik', 'МИНЫ!'), document.fonts.load('700 16px Onest', 'Сапёр')]).catch(() => { });
  const [m, s, b] = await Promise.all([models, skies, boom, Promise.race([snd, new Promise(r => setTimeout(r, 6000))])]);
  return { m, s, b };
}
function pickQuality() {
  const want = params.get('q') || store.get('gfx', 'auto'); if (QUALITY[want]) return want;
  let name = ''; try { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); name = g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) || ''; g.getExtension('WEBGL_lose_context')?.loseContext(); } catch { return 'low'; }
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  const saved = store.get('tier', null); if (saved && QUALITY[saved]) return saved;
  if (touch) return (navigator.hardwareConcurrency || 4) >= 6 ? 'mid' : 'low';
  return /intel|uhd|iris|radeon\(tm\) graphics|vega \d|mali|adreno/i.test(name) && !/arc/i.test(name) ? 'mid' : 'high';
}
async function boot() {
  try {
    if (!document.createElement('canvas').getContext('webgl2')) throw new Error('Этому браузеру не хватает WebGL 2. Откройте игру в свежем Chrome, Edge, Firefox или Safari.');
    const A = await load(); bar(.88, 'Наливаем море'); await new Promise(r => setTimeout(r, 30));
    gfx = new Gfx($('c'), pickQuality()); gfx.buildTextures(); world = new World(gfx, A.m, A.s); board = new BoardView(gfx, world, A.m); fx = new Fx(gfx, world, A.b); rig = new Rig();
    fx.onBurst = (x, z, h) => audio.play('burst', { x, far: h });
    size(); S.dare = decodeChallenge(location.hash); setSky(store.get('sky', 'day'), true); build(S.dare ? S.dare.mode : MODES.m);
    await gfx.r.compileAsync?.(world.scene, rig.cam).catch(() => { });
    bar(1, 'Готово'); bind(); toMenu(true); last = performance.now(); frame(last); frame(last + 16);
    requestAnimationFrame(loop); setTimeout(() => { $('load').classList.add('off'); setTimeout(() => $('load').remove(), 800); document.body.classList.remove('loading'); }, 120);
  } catch (e) { console.error(e); $('loadtext').textContent = e.message?.startsWith('Э') || e.message?.startsWith('Н') ? e.message : 'Игра не запустилась. Обновите страницу.'; }
}

/* ---------- кадры ---------- */
const perf = { n: 0, sum: 0, bad: 0, good: 0 };
function loop(now) { requestAnimationFrame(loop); if (document.hidden || gfx.lost) { last = now; return; } frame(now); }
function frame(now) {
  const raw = Math.min(100, now - last); S.wall = Math.min(3000, now - last) / 1000; last = now; if (S.manual) return; step(raw / 1000); watch(raw);
}
function step(real) {
  const dt = Math.min(.05, real) * S.speed; if (S.slow > 0) { S.slow -= real; S.speed = S.slow > 0 ? .32 : 1; }
  t += dt; U.time.value = t;
  if (S.screen === 'play' && S.started && S.game?.state === 'play') { S.time += S.wall || real; const s = fmt(S.time); if (s !== S.shown) $('n-time').textContent = S.shown = s; }
  fx.update(t); board.update(dt, t); world.update(dt, t);
  const lz = world.lettersZ; world.letters.position.set(0, S.letters > 0 ? 0 : -9, lz); S.letters = Math.min(1, Math.max(0, S.letters + (S.screen === 'menu' ? 9 : -real / 1.2))); if (S.screen !== 'menu') world.letters.position.y = -4 * (1 - Math.min(1, S.letters)) ** 2; world.letters.visible = S.letters > 0;
  rig.update(real, t, world); const c = gfx.r.shadowMap; c.autoUpdate = false; S.fr = (S.fr || 0) + 1; c.needsUpdate = S.fr % gfx.q.shadowEvery === 0;
  // резкость: в игре мягко размыт только дальний план, в меню и финале сильнее
  const F = gfx.out.focus.value, L = rig.look, d = rig.cam.position.distanceTo(L); if (rig.mode === 'play' && !rig.from) F.set(d, Math.hypot(world.hw, world.hh) * .85 + 1.5, .85); else if (rig.mode === 'menu') F.set(d, 7, .34); else F.set(d, world.hh + 5, .5); if (rig.from) F.z = 0;
  gfx.out.flash.value *= Math.exp(-real * 9);
  world.preRender(rig.cam); gfx.render(world.scene, world.fx, rig.cam, t);
  audio.tick?.(rig.cam, t);
}
// Плавность важнее красоты: если кадры дольше 22 мс, уменьшаем нагрузку сами
function watch(ms) {
  if (params.has('q') || S.screen === 'load') return; perf.n++; perf.sum += ms; if (perf.n < 50) return; const a = perf.sum / perf.n; perf.n = perf.sum = 0; if (++perf.warm < 2 || !perf.warm) { perf.warm ||= 1; return; }
  if (a > 23) { perf.good = 0; if (++perf.bad >= 2) { perf.bad = 0; if (gfx.scale > .72) { gfx.scale *= .84; gfx.resize(innerWidth, innerHeight); } else if (store.get('gfx', 'auto') === 'auto' && gfx.q.id !== 'low' && S.screen === 'menu') quality(gfx.q.id === 'high' ? 'mid' : 'low', true); } } else perf.bad = 0;
}
function quality(id, auto) { gfx.setQuality(id); if (auto) store.set('tier', id); size(); const g = S.game; if (S.screen === 'menu' || !g) build(S.mode, true); }

function size() {
  const w = innerWidth, h = innerHeight; gfx.resize(w, h); const small = w <= 700; rig.view(w, h, { l: 12, r: 12, t: small ? 116 : 80, b: touch ? 92 : small ? 20 : 22 });
  if (board.G) { const flip = wantFlip(S.mode); if (flip !== board.flip && !(S.game && S.game.opened)) build(S.mode, true); const m = !rig.moved; rig.fit(world.hw, world.hh); if (m) rig.reset(); }
}
const wantFlip = m => m.W > m.H && innerWidth < innerHeight * .85;
function build(mode, force) {
  const flip = wantFlip(mode); S.mode = mode; if (!force && board.G && board.G.W === mode.W && board.G.H === mode.H && board.flip === flip) { board.renew(); return; }
  fx.reset(); const W = flip ? mode.H : mode.W, H = flip ? mode.W : mode.H; world.build(W / 2, H / 2, rng(mode.W * 31 + mode.H)); board.now = t; board.build(mode, flip); rig.fit(W / 2, H / 2); rig.reset();
}

/* ---------- экраны ---------- */
function show(id) { for (const k of ['hud', 'menu', 'end', 'tool', 'b-cam', 'target']) $(k).hidden = !id.includes(k); }
function toMenu(first) {
  S.screen = 'menu'; S.game = null; S.started = 0; S.letters = 1; document.body.classList.remove('ended'); tip(''); buildMenu(m => start(m)); const d = new Date(); const done = store.get('daily', {}), key = dayKey(d);
  $('b-day').textContent = `Поле дня, ${d.toLocaleDateString('ru', { day: 'numeric', month: 'long' })}` + (done.key === key ? `: ${fmtF(done.time)}` : ''); $('b-gfx').textContent = 'Графика: ' + { auto: 'авто', low: 'низкая', mid: 'средняя', high: 'высокая' }[store.get('gfx', 'auto')];
  $('dare').hidden = !S.dare; if (S.dare) $('dare-t').textContent = `Вас вызвали! ${S.dare.mode.name} уровень` + (S.dare.target ? `, время соперника ${fmt(S.dare.target)}` : '');
  show(['menu']); fx.reset(); board.renew(); board.setFrame(-1, 0); setSky(store.get('sky', 'day')); audio.scene?.('menu'); if (first) { rig.mode = 'menu'; } else rig.go('menu', 2.0);
}
async function start(mode, preset = null) {
  if (S.busy) return; S.busy = 1; audio.unlock(); audio.play('start'); $('menu').hidden = true; $('end').hidden = true; document.body.classList.remove('ended'); tip('');
  const same = board.G.W === mode.W && board.G.H === mode.H && board.flip === wantFlip(mode);
  S.preset = preset; S.daily = !!preset?.daily; S.clean = true; S.hints = 0; S.time = 0; S.started = 0; S.game = null; S.shown = ''; S.dig = true; tool(); fx.clearFlowers(); fx.reset();
  if (!same) { await fade(1, 260); build(mode); S.letters = 0; await fade(0, 10); setTimeout(() => fade(0, 420), 20); rig.o.dist *= 1.35; rig.c.dist = rig.o.dist; rig.reset(); rig.go('play', .01); rig.c.dist *= 1.5; rig.c.pitch = .6; }
  else { build(mode); rig.reset(); if (rig.mode !== 'play') rig.go('play', calm ? .3 : 1.75); }
  S.screen = 'play'; S.busy = 0; $('n-time').textContent = '0:00'; mines(); show(['hud', ...(touch ? ['tool'] : []), ...(preset?.target ? ['target'] : [])]); if (preset?.target) $('target').textContent = 'Время соперника ' + fmt(preset.target); audio.scene?.('play'); setSky(store.get('sky', 'day'));
  if (preset) { const id = S.token = Math.random(); setTimeout(() => { if (S.token !== id || S.screen !== 'play') return; begin(preset.start, preset.seed); }, same ? 1500 : 1100); }
  else { S.token = 0; if (!store.get('seen', 0)) { store.set('seen', 1); setTimeout(() => S.screen === 'play' && !S.game && tip(touch ? 'Коснитесь любой клетки. Первый ход всегда безопасный' : 'Щёлкните по любой клетке. Первый ход всегда безопасный', 6000), 1600); } }
}
let fk = 0; function fade(to, ms) { const a = fk; return new Promise(r => { const s = performance.now(); (function f() { const k = Math.min(1, (performance.now() - s) / ms); fk = gfx.out.fade.value = a + (to - a) * k; k < 1 ? setTimeout(f, 12) : r(); })(); }); }
const dayKey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
function daily() { const m = MODES.m, key = dayKey(new Date()), r = rng(key), st = (4 + Math.floor(r() * 8)) * 16 + 4 + Math.floor(r() * 8); start(m, { start: st, seed: findSeed(m.W, m.H, m.M, st, key * 2654435).seed, daily: key }); }

/* ---------- партия ---------- */
function begin(cell, seed) {
  const m = S.mode; if (seed == null) seed = findSeed(m.W, m.H, m.M, cell, (Math.random() * 4294967296) >>> 0).seed;
  S.game = new Game(m, { seed, start: cell }); board.arm(S.game); S.started = 1; S.time = 0; act(S.game.reveal(cell), cell);
}
const mines = () => { const n = S.mode.M - (S.game?.flags || 0); $('n-mines').textContent = n; $('score').classList.toggle('warn', n < 0); };
function open(i) {
  if (S.screen !== 'play' || rig.from && rig.k < .8) return; unhint(); if (S.token && !S.game) return;
  if (!S.game) return begin(i);
  const g = S.game; if (g.state !== 'play') return; if (g.flag[i]) { audio.play('no'); wiggle(i); return; }
  if (g.open[i]) return chord(i); act(g.reveal(i), i);
}
function chord(i) { const g = S.game, q = g.chordTargets(i); if (!q) return; if (q.ready) act(g.chord(i), i); else if (q.rest.length) { board.setMarks(q.rest.map(c => [c, .8])); setTimeout(() => hover(S.cursor), 260); audio.play('no'); } }
function flag(i) {
  if (S.screen !== 'play') return; unhint(); if (!S.game) { if (S.token) return; tip('Сначала вскопайте первую клетку'); return; }
  const g = S.game; if (g.open[i]) return chord(i); const r = g.toggleFlag(i); if (!r) return; const [x, z] = board.pos(i); board.flag(i, r.on); if (r.on) { audio.play('flag', { x }); fx.at(.18, () => { fx.poke(x, z); world.shock(x, z, .10); }); } else { audio.play('unflag', { x }); fx.poke(x, z, .02); } if (touch) navigator.vibrate?.(18); mines();
}
const wiggle = i => { const [x, z] = board.pos(i); board.anim(0, .3, k => { for (const m of [board.poles, board.cloths]) board.put(m, i, x - .17, 0, z + .05, 0, -.18, Math.sin(k * 19) * .16 * (1 - k), 1); }); };
function act(r, from) {
  if (!r) return; const g = S.game, [fx0, fz0] = board.pos(from); const many = r.cells.length;
  r.cells.forEach((c, k) => { const [x, z] = board.pos(c), d = r.dist[k] * .042; board.dig(c, d); fx.dig(x, z, d, many > 60 ? .55 : many > 12 ? .72 : 1); });
  if (many) { const depth = Math.max(...r.dist); audio.play('dig', { n: many, depth, x: fx0, num: g.nums[from] }); if (many > 1) world.shock(fx0, fz0, Math.min(.5, .1 + many * .006)); else world.shock(fx0, fz0, .07); }
  if (r.hit >= 0) lose(r.hit); else if (g.state === 'won') win(from, r.dist.length ? Math.max(...r.dist) * .042 : 0);
}
function lose(hit) {
  const g = S.game, [x, z] = board.pos(hit); S.screen = 'over'; tip(''); board.setMarks([]); board.setFrame(-1, 0); const id = S.run = Math.random(); if (touch) navigator.vibrate?.([30, 160, 220]);
  // щелчок взрывателя, мина выскакивает, миг тишины, взрыв
  board.setS(hit, 0, 1); board.showMine(hit, 0, .30, .36); fx.dig(x, z); audio.play('fuse', { x });
  const rest = []; for (let i = 0; i < g.N; i++) if (g.mines[i] && i !== hit && !g.flag[i]) rest.push(i); const bad = []; for (let i = 0; i < g.N; i++) if (g.flag[i] && !g.mines[i]) bad.push(i);
  const dist = i => { const [a, b] = board.pos(i); return Math.hypot(a - x, b - z); }; rest.sort((a, b) => dist(a) - dist(b)); S.boomed = [hit]; S.bad = bad;
  fx.at(.42, () => { if (S.run !== id) return; board.hideMine(hit); board.crater(hit, 0, 1.25); fx.boom(x, z, 1, true); audio.play('boom', { x }); rig.shake(calm ? .25 : 1.05); gfx.out.flash.value = calm ? .1 : .55; S.slow = calm ? 0 : .30;
    const span = Math.min(3.6, .5 + rest.length * .05); let when = .55; rest.forEach((c, k) => { const [cx, cz] = board.pos(c); when = .5 + (k + 1) / rest.length * span + Math.random() * .1; board.anim(Math.max(0, when - .5), .02, () => { }, () => board.showMine(c, 0, .16, .32)); board.anim(Math.max(0, when - .5), .3, q => board.setS(c, 0, q)); fx.at(when, () => { if (S.run !== id) return; board.hideMine(c); board.crater(c, 0, .85); fx.boom(cx, cz, .8 + Math.random() * .35); audio.play('pop', { x: cx, k }); rig.shake(.16); S.boomed.push(c); }); });
    bad.forEach(c => { board.dropFlag(c, .7 + dist(c) * .05); }); setTimeout(() => S.run === id && S.screen === 'over' && ended(false), 1500 + Math.min(1500, span * 500)); });
}
function win(from, wait) {
  const g = S.game, [x, z] = board.pos(from), id = S.run = Math.random(); S.screen = 'over'; board.setMarks([]); board.setFrame(-1, 0); const sec = S.time; S.final = sec;
  setTimeout(() => { if (S.run !== id) return; audio.play('win'); for (let i = 0; i < g.N; i++) if (g.mines[i] && !g.flag[i]) { g.flag[i] = 1; g.flags++; board.flag(i, true, .15 + Math.random() * .5); } mines(); board.hopDigits(x, z); world.shock(x, z, .7);
    fx.at(.9, () => { const cells = board.mineList.map(i => board.pos(i)); fx.bloomFlowers(cells, (a, b) => Math.hypot(a - x, b - z) * .06); });
    setTimeout(() => { if (S.run !== id) return; setSky(U.night.value > .6 ? 'night' : 'eve', false, true); rig.go('win', calm ? .6 : 2.6); show_();
      const cols = [[11, 1.4, 2], [12, 6, .9], [1.4, 8, 3], [2, 5.5, 13], [10, 2, 10], [12, 9.5, 3], [1, 9, 11]]; for (let k = 0; k < (calm ? 3 : 20); k++) fx.at(1.3 + k * .62 + Math.random() * .4 + (k > 15 ? -(k - 15) * .42 : 0), () => S.run === id && (audio.play('rocket'), fx.rocket((Math.random() * 2 - 1) * (world.hw + 7), -world.hh - 9 - Math.random() * 9, 8.5 + Math.random() * 5.5, cols[(Math.random() * 7) | 0])));
      fx.at(2.0, () => S.run === id && setSky('night', false, true)); }, 1150); setTimeout(() => S.run === id && S.screen === 'over' && ended(true), 2600); }, wait * 1000 + 260);
}
const show_ = () => show(['hud']);
function ended(won) {
  const g = S.game, m = S.mode, T = S.final = won ? S.final : S.time; document.body.classList.add('ended'); const acc = Math.min(100, Math.round(g.best / Math.max(1, g.clicks) * 100)); const pct = Math.floor(g.opened / (g.N - g.M) * 100); let title, sub;
  if (won) {
    const best = store.get('best', {}), prev = best[m.id]; const rec = S.clean && (!prev || T < prev); if (rec) { best[m.id] = Math.round(T * 10) / 10; store.set('best', best); } store.set('wins', store.get('wins', 0) + 1); if (S.daily && S.clean) { const d = store.get('daily', {}); if (d.key !== S.daily || T < d.time) store.set('daily', { key: S.daily, time: T }); }
    title = S.preset?.target ? (T <= S.preset.target ? 'Вызов побит!' : 'Поле чистое!') : rec && prev ? 'Новый рекорд!' : 'Поле чистое!'; sub = S.preset?.target ? (T <= S.preset.target ? `Быстрее соперника на ${fmtF(S.preset.target - T)}.` : `Соперник был быстрее на ${fmtF(T - S.preset.target)}.`) : !S.clean ? `Все ${m.M} мин найдены. С подсказками и продолжением рекорд не пишется.` : rec && prev ? `Прошлый рекорд был ${fmtF(prev)}.` : prev && !rec ? `Все ${m.M} мин найдены. Рекорд остаётся ${fmtF(prev)}.` : `Все ${m.M} мин найдены, остров спасён.`;
  } else { title = 'Бабах!'; const left = g.N - g.M - g.opened; sub = `Оставалось ${left} ${plural(left, 'клетка', 'клетки', 'клеток')}. Поле можно рассмотреть.` + (S.bad.length ? ` Ошибочных флажков: ${S.bad.length}.` : ''); }
  $('e-title').textContent = title; $('e-sub').textContent = sub; $('e-stats').innerHTML = [['Время', fmtF(T)], won ? ['Точность', acc + '%'] : ['Открыто', pct + '%']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  $('e-cont').hidden = won; $('e-share').hidden = !won; $('e-again').textContent = won ? 'Ещё раз' : 'Заново'; show(['hud', 'end']);
}
function revive() {
  const g = S.game; if (!g || g.state !== 'lost') return; S.run = 0; fx.queue.length = 0; board.anims = board.anims.filter(a => a.keep); const hit = g.revive(); S.clean = false; for (let i = 0; i < g.N; i++) { const s = board.sid(i) * 4; if (g.mines[i]) { board.hideMine(i); board.heal(i); if (g.flag[i]) board.flag(i, true, i === hit ? .5 : 0); } else if (!g.open[i]) { if (board.state[s] > 0 || board.state[s + 1] > 0) board.heal(i); if (g.flag[i]) { g.flag[i] = 0; g.flags--; board.hideFlag(i); } } else { board.setS(i, 0, 1); board.setS(i, 1, 0); board.digit(i, 1); } }
  S.screen = 'play'; document.body.classList.remove('ended'); show(['hud', ...(touch ? ['tool'] : [])]); mines(); audio.play('renew'); tip('Мина под флажком, ошибочные флажки сняты. Время идёт дальше, рекорд не запишется', 4200);
}
function hint() {
  if (S.screen !== 'play') return; if (!S.game) { tip('Начните с любой клетки, первый ход всегда безопасный'); return; } if (S.game.state !== 'play') return; const h = S.game.hint(); if (!h) return; S.clean = false; S.hints++; audio.play('hint');
  const n = S.game.nums, src = h.src, one = src.length === 1 ? n[src[0]] : 0; let s;
  if (h.kind === 'badflag') s = 'Этот флажок стоит зря: мины здесь нет.'; else s = h.why === 'all-found' ? `Вокруг цифры ${one} все мины уже найдены, поэтому здесь безопасно.` : h.why === 'pair' ? `Сравните две подсвеченные цифры, ${n[src[0]]} и ${n[src[1]]}: их мины помещаются в общих клетках, поэтому здесь безопасно.` : h.why === 'count' ? 'Посчитайте оставшиеся мины: на эту клетку их уже не хватает.' : 'Если перебрать все варианты для подсвеченных цифр, мины здесь не бывает ни разу.';
  board.setHint(h.cell); board.setMarks(src.map(c => [c, 1])); S.hinted = 1; tip(s, 9000);
}
function unhint() { if (S.hinted) { S.hinted = 0; board.setHint(-1); board.setMarks([]); tip(''); } }

/* ---------- небо, звук, кнопки ---------- */
function setSky(n, now, temp) { if (!World.MOODS[n]) n = 'day'; if (!temp) { $('b-sky').innerHTML = $('m-sky').innerHTML = ICON[n]; } if (world.time !== n || now) { world.setTime(n, now); audio.mood(n); } S.sky = n; }
const nextSky = () => { const o = ['day', 'eve', 'night'], n = o[(o.indexOf(store.get('sky', 'day')) + 1) % 3]; store.set('sky', n); setSky(n); audio.play('ui'); };
function sound(m) { audio.setMode(m); store.set('snd', m); const i = { on: 'on', fx: 'fxonly', off: 'off' }[m]; $('b-snd').innerHTML = $('m-snd').innerHTML = ICON[i]; const s = { on: 'Звук и музыка', fx: 'Звуки без музыки', off: 'Без звука' }[m]; $('b-snd').title = $('m-snd').title = s + ' (M)'; return s; }
const nextSnd = () => { const o = ['on', 'fx', 'off']; audio.unlock(); tip(sound(o[(o.indexOf(audio.mode) + 1) % 3]), 1500); audio.play('ui'); };
const tool = () => { $('t-dig').setAttribute('aria-pressed', S.dig); $('t-flag').setAttribute('aria-pressed', !S.dig); };
const again = () => { if (S.screen === 'menu' || S.busy) return; S.run = 0; start(S.mode, S.preset?.target ? S.preset : null); };
function shareUrl() { const g = S.game, code = encodeChallenge(g, S.final); return (SHARE_URL || location.href.split('#')[0]) + '#' + code; }

function hover(i) {
  if (i < 0 || S.screen !== 'play' || S.hinted) { if (!S.hinted) { board.setMarks([]); } board.setFrame(-1, 0); return; } const g = S.game;
  if (g?.open[i]) { const q = g.nums[i] ? g.nb[i].filter(c => !g.open[c] && !g.flag[c]) : []; board.setMarks(q.map(c => [c, S.down ? -1 : .42])); board.setFrame(g.nums[i] ? i : -1, .55); } else { board.setMarks([[i, S.down && !g?.flag[i] ? -1 : .55]]); board.setFrame(i, .9); }
}
function bind() {
  const c = $('c'), P = new Map(); let g = null; const at = e => { const r = rig.setRay(e.clientX, e.clientY); return board.pick(r); };
  const cur = i => { if (i !== S.cursor) { S.cursor = i; hover(i); if (i >= 0 && !touch && S.screen === 'play') audio.play('hover'); } };
  const wave = e => { const p = rig.ground(e.clientX, e.clientY); if (p) U.cursor.value.set(p.x, 1, p.z); };
  c.addEventListener('contextmenu', e => e.preventDefault()); addEventListener('contextmenu', e => { if (e.target.closest?.('#hud,#tool,canvas')) e.preventDefault(); });
  c.addEventListener('pointerdown', e => { audio.unlock(); if (S.screen === 'menu' || S.screen === 'load') return; try { c.setPointerCapture(e.pointerId); } catch { } P.set(e.pointerId, { x: e.clientX, y: e.clientY }); const mouse = e.pointerType === 'mouse';
    if (P.size === 1) { g = { x: e.clientX, y: e.clientY, b: e.button, moved: false, mouse, cell: at(e), t: performance.now(), both: false }; S.down = e.button === 0; if (!mouse) { wave(e); S.cursor = g.cell; } hover(S.cursor); if (!mouse && g.cell >= 0) g.hold = setTimeout(() => { if (g && !g.moved && P.size === 1) { g.held = true; S.down = false; S.dig ? flag(g.cell) : open(g.cell); } }, 330); }
    else if (g) { clearTimeout(g.hold); g.moved = true; const [a, b] = [...P.values()]; g.d = Math.hypot(a.x - b.x, a.y - b.y); g.a = Math.atan2(a.y - b.y, a.x - b.x); g.mx = (a.x + b.x) / 2; g.my = (a.y + b.y) / 2; } });
  c.addEventListener('pointermove', e => {
    const m = rig.mouse; m.x = e.clientX / innerWidth * 2 - 1; m.y = e.clientY / innerHeight * 2 - 1; if (S.screen === 'menu' || S.screen === 'load') return; const p = P.get(e.pointerId);
    if (p && g) { const dx = e.clientX - p.x, dy = e.clientY - p.y; if (P.size === 2) { p.x = e.clientX; p.y = e.clientY; const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y), an = Math.atan2(a.y - b.y, a.x - b.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; let da = an - g.a; if (da > 3.14) da -= 6.283; if (da < -3.14) da += 6.283; rig.pan(mx - g.mx, my - g.my); rig.zoom(g.d / Math.max(20, d), mx, my); rig.o.yaw = Math.min(1.25, Math.max(-1.25, rig.o.yaw + da)); Object.assign(g, { d, a: an, mx, my }); }
      else { if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > (g.mouse ? 7 : 12)) { g.moved = true; clearTimeout(g.hold); S.down = false; board.setMarks([]); board.setFrame(-1, 0); } if (g.moved && !g.held) { if (g.mouse && g.b === 0 && !e.shiftKey) rig.orbit(dx, dy); else rig.pan(dx, dy); } p.x = e.clientX; p.y = e.clientY; } }
    else if (e.pointerType === 'mouse') { wave(e); cur(at(e)); } });
  const up = e => { if (!P.delete(e.pointerId) || !g) return; if (P.size) { return; } clearTimeout(g.hold); const q = g; g = null; S.down = false; if (e.type === 'pointercancel') return hover(-1); if (!q.moved && !q.held && q.cell >= 0 && at(e) === q.cell) { if (q.mouse) { if (q.b === 0) open(q.cell); else if (q.b === 2) flag(q.cell); else if (q.b === 1) S.game?.open[q.cell] && chord(q.cell); } else S.dig ? open(q.cell) : flag(q.cell); }
    if (q.mouse) { S.cursor = -2; cur(at(e)); } else { S.cursor = -1; if (!S.hinted) hover(-1); U.cursor.value.y = 0; } };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !g) { cur(-1); U.cursor.value.y = 0; } });
  c.addEventListener('wheel', e => { e.preventDefault(); if (S.screen !== 'play' && S.screen !== 'over' || rig.mode !== 'play') return; rig.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * .0016), e.clientX, e.clientY); }, { passive: false });
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return; const k = e.code; if (k === 'KeyM') return nextSnd(); if (k === 'KeyT') return nextSky(); if (S.screen === 'menu') return; if (e.target.closest?.('button') && (k === 'Space' || k === 'Enter')) return;
    if (k === 'KeyN' || k === 'KeyR') return again(); if (k === 'Escape') return toMenu(); if (k === 'KeyH') return hint(); if (k === 'KeyC') return rig.reset(); if (S.screen !== 'play') return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] }[k];
    if (d) { e.preventDefault(); let [a, b] = S.cursor >= 0 ? board.xy(S.cursor) : [board.W >> 1, board.H >> 1]; a = Math.min(board.W - 1, Math.max(0, a + d[0])); b = Math.min(board.H - 1, Math.max(0, b + d[1])); unhint(); cur(board.cellAt(a, b)); } else if ((k === 'Space' || k === 'Enter') && S.cursor >= 0) { e.preventDefault(); open(S.cursor); hover(S.cursor); } else if (k === 'KeyF' && S.cursor >= 0) { flag(S.cursor); hover(S.cursor); } });
  let rs = 0; addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(size, 60); }); addEventListener('hashchange', () => { const d = decodeChallenge(location.hash); if (d) { S.dare = d; if (S.screen === 'menu') toMenu(true); } });
  $('c').addEventListener('webglcontextlost', e => { e.preventDefault(); gfx.lost = true; tip('Видеокарта прервала игру. Обновите страницу', 0); });
  const on = (id, f) => { $(id).onclick = e => { audio.unlock(); f(e); if (e.detail) $(id).blur(); }; };
  $('b-menu').innerHTML = ICON.menu; $('b-new').innerHTML = ICON.fresh; $('b-hint').innerHTML = ICON.hint; $('t-dig').firstChild.innerHTML = ICON.dig; $('t-flag').firstChild.innerHTML = ICON.flag; sound(store.get('snd', 'on')); rules(touch);
  on('b-menu', () => { S.run = 0; audio.play('ui'); toMenu(); }); on('b-new', () => again()); on('b-hint', hint); on('b-sky', nextSky); on('m-sky', nextSky); on('b-snd', nextSnd); on('m-snd', nextSnd); on('b-cam', () => { rig.reset(); audio.play('ui'); });
  on('t-dig', () => { S.dig = true; tool(); audio.play('ui'); }); on('t-flag', () => { S.dig = false; tool(); audio.play('ui'); }); on('b-day', daily); on('b-help', () => { audio.play('ui'); $('help').showModal(); }); on('h-ok', () => $('help').close());
  on('b-gfx', () => { const o = ['auto', 'low', 'mid', 'high'], n = o[(o.indexOf(store.get('gfx', 'auto')) + 1) % 4]; store.set('gfx', n); store.set('tier', null); quality(n === 'auto' ? pickQuality() : n); $('b-gfx').textContent = 'Графика: ' + { auto: 'авто', low: 'низкая', mid: 'средняя', high: 'высокая' }[n]; audio.play('ui'); });
  on('b-dare', () => { const d = S.dare; S.dare = null; start(d.mode, d); }); on('e-again', again); on('e-menu', () => { S.run = 0; toMenu(); }); on('e-cont', revive);
  on('e-share', () => { const u = shareUrl(); $('s-url').value = u; $('share').showModal(); $('s-url').select(); }); on('s-close', () => $('share').close()); on('s-copy', async () => { const f = $('s-url'); let ok = false; try { await navigator.clipboard.writeText(f.value); ok = true; } catch { f.select(); try { ok = document.execCommand('copy'); } catch { } } $('s-copy').textContent = ok ? 'Скопировано' : 'Выделено, нажмите Ctrl+C'; setTimeout(() => { $('s-copy').textContent = 'Скопировать'; }, 2200); });
  setInterval(() => { $('b-cam').hidden = !(S.screen === 'play' && rig.moved && !rig.from); }, 250);
}
if (params.has('dev')) window.G = { S, step, start, open, flag, win, lose, hint, toMenu, daily, revive, begin, setSky, U, MODES, get gfx() { return gfx; }, get world() { return world; }, get board() { return board; }, get fx() { return fx; }, get rig() { return rig; }, get audio() { return audio; }, chord, again };
boot();
