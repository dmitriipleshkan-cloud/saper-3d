// Чистая логика сапёра: поле, решатель, генератор без угадывания, подсказки.
// Никакой графики: этот файл одинаково работает в игре, в воркере и в тестах Node.

export const MODES = {
  e: { id: 'e', name: 'Лёгкий', W: 9, H: 9, M: 10 },
  m: { id: 'm', name: 'Средний', W: 16, H: 16, M: 40 },
  h: { id: 'h', name: 'Сложный', W: 30, H: 16, M: 99 },
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const nbCache = new Map();
export function neighbours(W, H) {
  const key = W * 1000 + H;
  if (nbCache.has(key)) return nbCache.get(key);
  const out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const l = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H) l.push(ny * W + nx);
    }
    out.push(l);
  }
  nbCache.set(key, out);
  return out;
}

// Раскладка мин по зерну: старт и его соседи всегда пустые.
export function layMines(W, H, M, seed, start) {
  const nb = neighbours(W, H), rnd = rng(seed), N = W * H;
  const ban = new Uint8Array(N);
  ban[start] = 1;
  for (const n of nb[start]) ban[n] = 1;
  const pool = [];
  for (let i = 0; i < N; i++) if (!ban[i]) pool.push(i);
  const mines = new Uint8Array(N);
  for (let k = 0; k < M; k++) {
    const j = k + Math.floor(rnd() * (pool.length - k));
    const t = pool[k]; pool[k] = pool[j]; pool[j] = t;
    mines[pool[k]] = 1;
  }
  return mines;
}

export function countNums(W, H, mines) {
  const nb = neighbours(W, H), nums = new Uint8Array(W * H);
  for (let i = 0; i < nums.length; i++) { let c = 0; for (const n of nb[i]) c += mines[n]; nums[i] = c; }
  return nums;
}

/* ---------- Решатель ----------
   open[i] = 1, если клетка открыта; nums читаются только у открытых клеток.
   Возвращает список ходов { safe:[], mines:[], why, src:[] } или null. */

function constraints(nb, open, nums, known) {
  const cons = [];
  for (let i = 0; i < open.length; i++) {
    if (!open[i] || nums[i] === 0) continue;
    let need = nums[i]; const cells = [];
    for (const n of nb[i]) { if (open[n]) continue; if (known[n] === 1) need--; else if (known[n] !== 2) cells.push(n); }
    if (cells.length) cons.push({ src: i, need, cells });
  }
  return cons;
}

function stepBasic(cons) {
  for (const c of cons) {
    if (c.need === 0) return { safe: c.cells.slice(), mines: [], why: 'all-found', src: [c.src] };
    if (c.need === c.cells.length) return { safe: [], mines: c.cells.slice(), why: 'all-mines', src: [c.src] };
  }
  return null;
}

function stepSubset(cons, W) {
  const byCell = new Map();
  cons.forEach((c, k) => { for (const n of c.cells) { let l = byCell.get(n); if (!l) byCell.set(n, l = []); l.push(k); } });
  for (let a = 0; a < cons.length; a++) {
    const A = cons[a], seen = new Set([a]);
    for (const cell of A.cells) for (const b of byCell.get(cell)) {
      if (seen.has(b)) continue; seen.add(b);
      const B = cons[b];
      const onlyA = A.cells.filter(n => !B.cells.includes(n));
      const onlyB = B.cells.filter(n => !A.cells.includes(n));
      const d = B.need - A.need;
      // В «только B» помещается максимум |onlyB| мин: разница равна максимуму, значит всё решено.
      if (onlyB.length && d === onlyB.length) return { safe: onlyA, mines: onlyB, why: 'pair', src: [A.src, B.src] };
      if (!onlyA.length && onlyB.length && d === 0) return { safe: onlyB, mines: [], why: 'pair', src: [A.src, B.src] };
    }
  }
  return null;
}

// Полный перебор пограничных клеток по независимым участкам с учётом общего числа мин.
function stepSearch(cons, open, known, nb, minesLeft, cap) {
  const cellCons = new Map();
  cons.forEach((c, k) => { for (const n of c.cells) { let l = cellCons.get(n); if (!l) cellCons.set(n, l = []); l.push(k); } });
  // одинаковые клетки собираем в группы
  const groups = new Map();
  for (const [cell, l] of cellCons) { const key = l.join(','); let g = groups.get(key); if (!g) groups.set(key, g = { cells: [], cons: l }); g.cells.push(cell); }
  const G = [...groups.values()];
  const conG = cons.map(() => []);
  G.forEach((g, i) => { for (const c of g.cons) conG[c].push(i); });
  const comp = new Int32Array(G.length).fill(-1), comps = [];
  for (let i = 0; i < G.length; i++) {
    if (comp[i] >= 0) continue;
    const list = [], q = [i]; comp[i] = comps.length;
    while (q.length) { const g = q.pop(); list.push(g); for (const c of G[g].cons) for (const h of conG[c]) if (comp[h] < 0) { comp[h] = comps.length; q.push(h); } }
    comps.push(list);
  }
  let nodes = 0;
  const results = [];
  for (const list of comps) {
    // порядок обхода: соседние группы подряд, чтобы противоречия всплывали рано
    const order = [], used = new Set(), q = [list[0]]; used.add(list[0]);
    while (q.length) { const g = q.shift(); order.push(g); for (const c of G[g].cons) for (const h of conG[c]) if (!used.has(h)) { used.add(h); q.push(h); } }
    const need = cons.map(c => c.need), room = cons.map(c => c.cells.length);
    const val = new Int32Array(G.length);
    const byCount = new Map(); // мин всего -> {min[], max[]} по группам
    let over = false;
    const rec = (k, total) => {
      if (over) return;
      if (++nodes > cap) { over = true; return; }
      if (k === order.length) {
        let r = byCount.get(total);
        if (!r) byCount.set(total, r = { lo: new Int32Array(order.length).fill(99), hi: new Int32Array(order.length).fill(-1) });
        for (let j = 0; j < order.length; j++) { const v = val[order[j]]; if (v < r.lo[j]) r.lo[j] = v; if (v > r.hi[j]) r.hi[j] = v; }
        return;
      }
      const g = G[order[k]], n = g.cells.length;
      let lo = 0, hi = n;
      for (const c of g.cons) { if (need[c] < hi) hi = need[c]; const l = need[c] - (room[c] - n); if (l > lo) lo = l; }
      for (let v = lo; v <= hi; v++) {
        if (total + v > minesLeft) break;
        for (const c of g.cons) { need[c] -= v; room[c] -= n; }
        val[order[k]] = v;
        rec(k + 1, total + v);
        for (const c of g.cons) { need[c] += v; room[c] += n; }
      }
    };
    rec(0, 0);
    if (over) return null;
    results.push({ order, byCount });
  }
  // клетки вдали от чисел
  let sea = 0; const seaCells = [];
  for (let i = 0; i < open.length; i++) if (!open[i] && !known[i] && !cellCons.has(i)) { sea++; seaCells.push(i); }
  // какие суммы возможны у остальных участков
  const R = results.length;
  const pre = [new Set([0])], suf = new Array(R + 1);
  for (let i = 0; i < R; i++) { const s = new Set(); for (const a of pre[i]) for (const t of results[i].byCount.keys()) if (a + t <= minesLeft) s.add(a + t); pre.push(s); }
  suf[R] = new Set([0]);
  for (let i = R - 1; i >= 0; i--) { const s = new Set(); for (const a of suf[i + 1]) for (const t of results[i].byCount.keys()) if (a + t <= minesLeft) s.add(a + t); suf[i] = s; }
  const safe = [], mines = [];
  for (let i = 0; i < R; i++) {
    const { order, byCount } = results[i];
    const lo = new Int32Array(order.length).fill(99), hi = new Int32Array(order.length).fill(-1);
    for (const [t, r] of byCount) {
      let ok = false;
      for (const a of pre[i]) { for (const b of suf[i + 1]) { const rest = minesLeft - t - a - b; if (rest >= 0 && rest <= sea) { ok = true; break; } } if (ok) break; }
      if (!ok) continue;
      for (let j = 0; j < order.length; j++) { if (r.lo[j] < lo[j]) lo[j] = r.lo[j]; if (r.hi[j] > hi[j]) hi[j] = r.hi[j]; }
    }
    for (let j = 0; j < order.length; j++) {
      const g = G[order[j]];
      if (hi[j] === 0) safe.push(...g.cells);
      else if (lo[j] === g.cells.length) mines.push(...g.cells);
    }
  }
  if (sea) {
    let lo = Infinity, hi = -1;
    for (const a of pre[R]) { const rest = minesLeft - a; if (rest >= 0 && rest <= sea) { lo = Math.min(lo, rest); hi = Math.max(hi, rest); } }
    if (hi === 0) safe.push(...seaCells); else if (lo === sea) mines.push(...seaCells);
  }
  if (!safe.length && !mines.length) return null;
  const near = new Set();
  for (const c of [...safe, ...mines]) for (const k of cellCons.get(c) || []) near.add(cons[k].src);
  return { safe, mines, why: near.size ? 'search' : 'count', src: [...near].slice(0, 6) };
}

export function deduce(W, H, M, open, nums, known, cap = 60000) {
  const nb = neighbours(W, H);
  const cons = constraints(nb, open, nums, known);
  let left = M; for (let i = 0; i < known.length; i++) if (known[i] === 1) left--;
  return stepBasic(cons) || stepSubset(cons, W) || stepSearch(cons, open, known, nb, left, cap);
}

export function flood(W, H, mines, nums, open, start) {
  const nb = neighbours(W, H), out = [], dist = [], q = [start], d = [0];
  if (open[start]) return { cells: out, dist };
  open[start] = 1;
  for (let k = 0; k < q.length; k++) {
    const i = q[k]; out.push(i); dist.push(d[k]);
    if (nums[i] === 0 && !mines[i]) for (const n of nb[i]) if (!open[n]) { open[n] = 1; q.push(n); d.push(d[k] + 1); }
  }
  return { cells: out, dist };
}

// Решается ли поле чистой логикой от старта?
export function solvable(W, H, M, mines, nums, start, cap = 6000) {
  const N = W * H, open = new Uint8Array(N), known = new Uint8Array(N); // known: 1 мина, 2 безопасно
  let opened = flood(W, H, mines, nums, open, start).cells.length;
  while (opened < N - M) {
    const s = deduce(W, H, M, open, nums, known, cap);
    if (!s) return false;
    for (const m of s.mines) known[m] = 1;
    for (const c of s.safe) if (!open[c]) opened += flood(W, H, mines, nums, open, c).cells.length;
  }
  return true;
}

// Зерно, при котором поле решается без угадывания. В код вызова попадает уже готовое зерно.
export function findSeed(W, H, M, start, first, maxTries = 20000) {
  let seed = first >>> 0;
  for (let t = 0; t < maxTries; t++) {
    const mines = layMines(W, H, M, seed, start);
    if (solvable(W, H, M, mines, countNums(W, H, mines), start)) return { seed, tries: t + 1, fair: true };
    seed = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + 0x6a09e667) >>> 0;
  }
  return { seed, tries: maxTries, fair: false };
}

// Минимум кликов для прохождения (3BV): по нему считаем точность игрока.
export function minClicks(W, H, mines, nums) {
  const nb = neighbours(W, H), mark = new Uint8Array(W * H); let c = 0;
  for (let i = 0; i < mark.length; i++) if (!mines[i] && nums[i] === 0 && !mark[i]) {
    c++; const q = [i]; mark[i] = 1;
    while (q.length) { const k = q.pop(); if (nums[k] === 0) for (const n of nb[k]) if (!mark[n]) { mark[n] = 1; q.push(n); } }
  }
  for (let i = 0; i < mark.length; i++) if (!mines[i] && !mark[i]) c++;
  return c;
}

/* ---------- Партия ---------- */
export class Game {
  constructor(mode, { seed, start }) {
    Object.assign(this, { mode, W: mode.W, H: mode.H, M: mode.M, seed: seed >>> 0, start });
    this.N = this.W * this.H;
    this.nb = neighbours(this.W, this.H);
    this.mines = layMines(this.W, this.H, this.M, this.seed, start);
    this.nums = countNums(this.W, this.H, this.mines);
    this.open = new Uint8Array(this.N);
    this.flag = new Uint8Array(this.N);
    this.opened = 0; this.flags = 0; this.clicks = 0; this.state = 'play'; this.boom = -1;
    this.best = minClicks(this.W, this.H, this.mines, this.nums);
  }
  // Каждое действие возвращает, что именно изменилось: по этому рисуем анимации.
  reveal(i) {
    if (this.state !== 'play' || this.open[i] || this.flag[i]) return null;
    this.clicks++;
    return this._open([i]);
  }
  _open(list) {
    const cells = [], dist = []; let hit = -1;
    for (const i of list) {
      if (this.open[i] || this.flag[i]) continue;
      if (this.mines[i]) { if (hit < 0) hit = i; continue; }
      const r = this._flood(i);
      cells.push(...r.cells); dist.push(...r.dist);
    }
    this.opened += cells.length;
    if (hit >= 0) { this.state = 'lost'; this.boom = hit; }
    else if (this.opened === this.N - this.M) this.state = 'won';
    return { cells, dist, hit };
  }
  _flood(s) { // флажки игрока волна не трогает
    const out = [s], dist = [0]; this.open[s] = 1;
    for (let k = 0; k < out.length; k++) if (this.nums[out[k]] === 0)
      for (const n of this.nb[out[k]]) if (!this.open[n] && !this.flag[n]) { this.open[n] = 1; out.push(n); dist.push(dist[k] + 1); }
    return { cells: out, dist };
  }
  toggleFlag(i) {
    if (this.state !== 'play' || this.open[i]) return null;
    this.flag[i] ^= 1; this.flags += this.flag[i] ? 1 : -1; this.clicks++;
    return { on: !!this.flag[i] };
  }
  chordTargets(i) {
    if (!this.open[i] || !this.nums[i]) return null;
    let f = 0; const rest = [];
    for (const n of this.nb[i]) if (this.flag[n]) f++; else if (!this.open[n]) rest.push(n);
    return { ready: f === this.nums[i] && rest.length > 0, rest, flags: f };
  }
  chord(i) {
    if (this.state !== 'play') return null;
    const t = this.chordTargets(i);
    if (!t || !t.ready) return null;
    this.clicks++;
    return this._open(t.rest);
  }
  // Продолжить после взрыва: мина обезврежена флажком.
  revive() {
    if (this.state !== 'lost') return;
    this.state = 'play';
    if (!this.flag[this.boom]) { this.flag[this.boom] = 1; this.flags++; }
    const i = this.boom; this.boom = -1; return i;
  }
  // Подсказка опирается только на открытые цифры, не на флажки игрока.
  hint() {
    const known = new Uint8Array(this.N);
    for (let guard = 0; guard < 400; guard++) {
      const s = deduce(this.W, this.H, this.M, this.open, this.nums, known, 200000);
      if (!s) break;

      const safe = s.safe.filter(c => !this.open[c]);
      const wrong = safe.find(c => this.flag[c]);
      if (wrong !== undefined) return { kind: 'badflag', cell: wrong, why: s.why, src: s.src };
      if (safe.length) return { kind: 'safe', cell: safe[0], all: safe, why: s.why, src: s.src };
      let fresh = 0; for (const m of s.mines) if (!known[m]) { known[m] = 1; fresh++; }
      if (!fresh) break;
    }
    return null;
  }
}

/* ---------- Код вызова: m-<зерно>-<старт>[-t<секунды>] ---------- */
export function encodeChallenge(g, seconds) {
  let s = `${g.mode.id}-${g.seed.toString(36)}-${g.start.toString(36)}`;
  if (seconds != null) s += `-t${Math.max(1, Math.round(seconds))}`;
  return s;
}
export function decodeChallenge(text) {
  const m = /^#?([emh])-([0-9a-z]{1,7})-([0-9a-z]{1,2})(?:-t(\d{1,5}))?$/.exec(String(text || '').trim().toLowerCase());
  if (!m) return null;
  const mode = MODES[m[1]], seed = parseInt(m[2], 36), start = parseInt(m[3], 36);
  if (seed > 0xffffffff || start >= mode.W * mode.H) return null;
  return { mode, seed, start, target: m[4] ? +m[4] : null };
}
