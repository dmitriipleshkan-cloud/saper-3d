// Интерфейс: меню, счётчики, итоги, подсказки. Про 3D ничего не знает.
import { MODES } from './logic.js';
export const $ = id => document.getElementById(id);
const S = (p, x = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${x}>${p}</svg>`;
export const ICON = {
  menu: S('<path d="M3.500 11.500 12 4l8.500 7.500M6 10v9.500h12V10"/>'), fresh: S('<path d="M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.800 3v4.300h-4.300"/>'),
  hint: S('<path d="M9 17.500h6M10 21h4M12 3a6.300 6.300 0 0 0-3.700 11.400c.5.4.7.8.7 1.300h6c0-.5.2-.9.7-1.300A6.300 6.300 0 0 0 12 3z"/>'),
  day: S('<circle cx="12" cy="12" r="4.300"/><path d="M12 2.500v2.200M12 19.300v2.200M2.500 12h2.200M19.300 12h2.200M5.300 5.300l1.500 1.500M17.200 17.200l1.500 1.500M18.700 5.300l-1.500 1.500M6.800 17.200l-1.500 1.500"/>'),
  eve: S('<path d="M7.500 16a4.500 4.500 0 0 1 9 0M2.500 16h2M19.500 16h2M12 5.500v3M5.400 9.400l1.500 1.500M18.600 9.400l-1.500 1.500M4 20h16"/>'), night: S('<path d="M20 14.200A8.300 8.300 0 0 1 9.800 4a8.300 8.300 0 1 0 10.200 10.200z"/>'),
  on: S('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18.300 6.500a8 8 0 0 1 0 11"/>'), fxonly: S('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6"/>'), off: S('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>'),
  dig: S('<path d="M12 3v9M8.500 3h7M8 12h8v3.500c0 3-2 5-4 6-2-1-4-3-4-6z"/>'), flag: S('<path d="M6.500 3v18.500"/><path d="M7 4c4-2 6.500 2 11 0v8.500c-4.500 2-7-2-11 0z" fill="#f5331f" stroke="#f5331f"/>'),
  mine: `<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke="#1d2a36" stroke-width="2.600" stroke-linecap="round"><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/></g><circle cx="12" cy="12" r="6.600" fill="#1d2a36"/><circle cx="9.800" cy="9.600" r="1.900" fill="#fff"/></svg>`,
};
export const fmt = s => { s = Math.floor(s); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
export const fmtF = s => { const m = Math.floor(s / 60), r = (s - m * 60).toFixed(1).replace('.', ','); return m ? `${m}:${r.padStart(4, '0')}` : `${r} с`; };
export const plural = (n, a, b, c) => { const d = n % 10, e = n % 100; return d === 1 && e !== 11 ? a : d > 1 && d < 5 && (e < 12 || e > 14) ? b : c; };

export const store = { get(k, d) { try { const v = localStorage.getItem('saper.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('saper.' + k, JSON.stringify(v)); } catch { /* без памяти тоже играем */ } } };

let tipT = 0;
export function tip(text, ms = 3200) { const e = $('tip'); clearTimeout(tipT); if (!text) { e.hidden = true; return; } e.hidden = true; e.textContent = text; void e.offsetWidth; e.hidden = false; if (ms) tipT = setTimeout(() => { e.hidden = true; }, ms); }

export function buildMenu(onMode) {
  const pic = { e: 1, m: 2, h: 3 }, best = store.get('best', {});
  $('modes').innerHTML = Object.values(MODES).map(m => `<button class="mode" data-m="${m.id}"><strong>${m.name}</strong><i>${ICON.mine.repeat(pic[m.id])}</i><span>${m.W}×${m.H}, ${m.M} мин</span><small>${best[m.id] ? 'Рекорд ' + fmtF(best[m.id]) : 'Рекорда пока нет'}</small></button>`).join('');
  $('modes').querySelectorAll('button').forEach(b => b.onclick = () => onMode(MODES[b.dataset.m]));
}
export function rules(touch) {
  const L = touch ? [['dig', 'Коснитесь травы, чтобы вскопать клетку. Первый ход всегда безопасный.'], ['flag', 'Долгое касание ставит флажок туда, где мина. Или переключите режим кнопкой внизу.'], ['n3', 'Цифра показывает, сколько мин вокруг неё, считая по диагонали.'], ['n1', 'Все мины вокруг цифры отмечены? Коснитесь её, и остальное вокруг откроется само.'], ['day', 'Двигайте поле одним пальцем, приближайте двумя.']]
    : [['dig', 'Левая кнопка мыши вскапывает клетку. Первый ход всегда безопасный.'], ['flag', 'Правая кнопка ставит флажок туда, где мина.'], ['n3', 'Цифра показывает, сколько мин вокруг неё, считая по диагонали.'], ['n1', 'Все мины вокруг цифры отмечены? Щёлкните по ней, и остальное вокруг откроется само.'], ['day', 'Тяните мышью, чтобы повернуть остров. Колесо приближает, правая кнопка двигает.'], ['hint', 'Угадывать не придётся: каждое поле решается логикой. Застряли? Нажмите H.']];
  $('rules').innerHTML = L.map(([i, t]) => `<li><span class="n" ${i[0] === 'n' && i[1] ? `style="color:${i[1] === '3' ? '#f5221b' : '#1467ff'}"` : ''}>${i.length === 2 && i[0] === 'n' ? i[1] : ICON[i]}</span><span>${t}</span></li>`).join('');
}
