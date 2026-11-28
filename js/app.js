import { MODULES, COUNTERS, SELFTESTS, LADDER_IDEAS, SIMS, NAME_PEOPLE, PHRASES, SCENARIOS } from './content.js';
import { state, save, today, replaceState, resetState, exportJSON, onSave, tombstone } from './store.js';
import { renderTrainer, trainerDone, trainerActions, trainerForms } from './trainers.js';
import { ic } from './icons.js';
import * as sync from './sync.js';

const $app = document.getElementById('app');
export const ui = {}; // временное состояние экранов

// ───────────── Утилиты ─────────────
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function md(s) {
  const lines = esc(s).split('\n');
  let html = '', list = null;
  const inline = (t) => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+?)\*/g, '$1<i>$2</i>');
  for (const ln of lines) {
    const ul = ln.match(/^\s*[-•]\s+(.*)/);
    const ol = ln.match(/^\s*(\d+)[.)]\s+(.*)/);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
      html += `<li>${inline(ul ? ul[1] : ol[2])}</li>`;
    } else {
      if (list) { html += `</${list}>`; list = null; }
      html += ln.trim() ? `<p>${inline(ln)}</p>` : '';
    }
  }
  if (list) html += `</${list}>`;
  return html;
}
export const uid = () => Math.random().toString(36).slice(2, 10);
export function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
export function toast(t) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = t;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, Math.max(2200, t.length * 70));
}
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; };
const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

// ───────────── Модель прогресса ─────────────
export const allLessons = () => MODULES.flatMap((m) => m.lessons.map((l) => ({ ...l, module: m })));
export const findLesson = (id) => allLessons().find((l) => l.id === id);
export const lessonState = (id) => (state.lessons[id] ||= { trainers: {} });

export function lessonDone(id) {
  const s = state.lessons[id];
  return !!(s && s.done);
}
function lessonReady(l) {
  const s = state.lessons[l.id] || {};
  return s.theory && s.quizDone && (s.task || !l.task.counters.length && l.trainers.every((t, i) => trainerDone(l, i)));
}
export function moduleOpen(m) {
  if (m.soon) return false;
  return !!state.modules[m.id];
}
function inModule(r, mid) {
  if (!mid) return true;
  if (r.m) return r.m === mid;
  const op = state.modules[mid]?.opened;
  return !!op && r.d >= op;
}
function countFor(k, mid) {
  if (k === 'reviews') return state.reviews.filter((r) => inModule(r, mid)).length;
  if (k === 'checks') return state.checks.filter((r) => inModule(r, mid)).length;
  if (k === 'storybank') return state.stories.length;
  return state.log.filter((e) => e.k === k && (!mid || e.m === mid)).reduce((a, e) => a + e.n, 0);
}
export function moduleExit(m) {
  return (m.exit || []).map((x) => ({ ...x, label: x.label || COUNTERS[x.k]?.label, have: countFor(x.k, m.id) }));
}
function moduleComplete(m) {
  return m.lessons.every((l) => lessonDone(l.id)) && moduleExit(m).every((x) => x.have >= x.need);
}
export function currentModule() {
  const open = MODULES.filter((m) => moduleOpen(m));
  return open.find((m) => !moduleComplete(m)) || open[open.length - 1];
}
function unlockNext() {
  MODULES.forEach((m, i) => {
    const next = MODULES[i + 1];
    if (next && !next.soon && moduleOpen(m) && !moduleOpen(next) && moduleComplete(m)) {
      state.modules[next.id] = { opened: today() };
      toast(`Открыт модуль ${next.n}: ${next.title}`);
    }
  });
}
function nextLesson() {
  for (const m of MODULES) {
    if (!moduleOpen(m)) continue;
    const l = m.lessons.find((x) => !lessonDone(x.id));
    if (l) return { ...l, module: m };
  }
  return null;
}
export function addCount(k, n = 1, mid) {
  const m = mid || currentModule()?.id;
  if (n < 0) {
    const i = state.log.map((e) => e.k === k && e.d === today()).lastIndexOf(true);
    if (i < 0) return;
    const e = state.log[i];
    tombstone(e.id || `${e.d}|${e.k}|${e.n}|${e.m}|${e.ts || ''}`);
    state.log.splice(i, 1);
  } else state.log.push({ id: uid(), ts: Date.now(), d: today(), k, n, m });
  unlockNext();
  save();
}
const todayCount = (k) => state.log.filter((e) => e.k === k && e.d === today()).reduce((a, e) => a + e.n, 0);
const totalCount = (k) => countFor(k);
export function markDaily(key) {
  const d = (state.daily[today()] ||= {});
  d[key] = true; save();
}
const daily = () => state.daily[today()] || {};
const dayNum = () => Math.floor((new Date(today()) - new Date(state.started)) / 864e5) + 1;

// ───────────── Каркас ─────────────
const TABS = [
  ['today', 'Главная', 'home'],
  ['course', 'Курс', 'book'],
  null,
  ['talk', 'Диалоги', 'chat'],
  ['more', 'Профиль', 'user'],
];
const TAB_OF = { journal: 'more', review: 'more', phrases: 'more', progress: 'more', settings: 'more', install: 'more', sync: 'more', stories: 'more', repeat: 'more' };
function syncDot() {
  const st = window.__syncStatus || 'off';
  return `<a class="icon-btn" href="#/sync" aria-label="Синхронизация">${ic(st === 'ok' ? 'cloudOk' : 'cloud')}<span class="dot ${st === 'ok' ? 'ok' : st === 'off' ? 'off' : ''}"></span></a>`;
}
function navHTML(tab) {
  tab = TAB_OF[tab] || tab;
  return `<nav class="tabs">${TABS.map((t) => t
    ? `<a href="#/${t[0]}" class="${tab === t[0] ? 'on' : ''}"><span class="tw">${ic(t[2])}</span>${t[1]}</a>`
    : `<button class="fab" data-act="sheet" aria-label="Быстрые действия">${ic('plus')}</button>`).join('')}</nav>${ui.sheet ? sheetHTML() : ''}`;
}
function shell(tab, title, body, { back, hello } = {}) {
  return `
  ${hello || `<header class="top">${back ? `<a class="icon-btn" href="${back}" aria-label="Назад">${ic('back')}</a>` : ''}<h1>${title}</h1>${back ? '' : syncDot()}</header>`}
  <main class="view">${body}</main>
  ${navHTML(tab)}`;
}

// Шторка «+»: счётчики и быстрые действия
const SHEET_BASE = ['approaches', 'names', 'contacts', 'followups', 'rejections', 'events', 'videos'];
// Счётчики текущего модуля — первыми, затем базовые
function sheetCounters() {
  const m = currentModule();
  const mod = (m?.exit || []).map((x) => x.k).filter((k) => COUNTERS[k]);
  return [...new Set([...mod, ...SHEET_BASE])];
}
function sheetHTML() {
  const still = ui.sheetShown ? ' still' : '';
  ui.sheetShown = true;
  return `<div class="sheet-bg${still}" data-act="sheet-close"></div>
  <div class="sheet${still}" role="dialog" aria-label="Быстрые действия">
    <div class="grip"></div>
    <h3>Отметить сегодня</h3>
    <div class="cnt-list">${sheetCounters().map((k) => `
      <div class="cnt-row"><div>${COUNTERS[k].short}<small>всего ${totalCount(k)}</small></div>
        <button data-act="cnt" data-k="${k}" data-n="-1" aria-label="Минус">${ic('minus')}</button>
        <b>${todayCount(k)}</b>
        <button class="plus" data-act="cnt" data-k="${k}" data-n="1" aria-label="Плюс">${ic('plus')}</button></div>`).join('')}
    </div>
    <h3>Быстро</h3>
    <div class="sheet-grid">
      <a href="#/tool/warmup" data-act="sheet-go"><span class="ico">${ic('wind')}</span>60 секунд перед подходом</a>
      <a href="#/tool/reality" data-act="sheet-go"><span class="ico v">${ic('shield')}</span>Проверка реальности</a>
      <a href="#/tool/grounding" data-act="sheet-go"><span class="ico o">${ic('heart')}</span>Если шторм: 5-4-3-2-1</a>
      <a href="#/review" data-act="sheet-go"><span class="ico">${ic('moon')}</span>Вечерний разбор</a>
      <a href="#/talk" data-act="sheet-go"><span class="ico v">${ic('chat')}</span>Живой диалог</a>
      <a href="#/coach" data-act="sheet-go"><span class="ico g">${ic('compass')}</span>Тренер</a>
    </div>
  </div>`;
}

// Серия дней: подряд дни с любой активностью
function streak() {
  const days = new Set([
    ...state.log.map((e) => e.d), ...state.reviews.map((r) => r.d), ...state.checks.map((r) => r.d),
    ...Object.keys(state.daily).filter((d) => Object.values(state.daily[d]).some(Boolean)),
    ...Object.values(state.lessons).map((l) => l.done).filter(Boolean),
  ]);
  let n = 0; const d = new Date();
  if (!days.has(today(d))) d.setDate(d.getDate() - 1);
  while (days.has(today(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 17 ? 'Добрый день' : h < 23 ? 'Добрый вечер' : 'Доброй ночи';
}
export const avatarLetter = () => (state.settings.name || '').trim().charAt(0).toUpperCase() || '🙂';

// ───────────── Экраны ─────────────
function viewToday() {
  const l = nextLesson();
  const m = currentModule();
  const d = daily();
  const name = (state.settings.name || '').trim();
  const mdone = m ? m.lessons.filter((x) => lessonDone(x.id)).length : 0;
  const exit = m ? moduleExit(m) : [];
  const parts = m ? [mdone / m.lessons.length, ...exit.map((x) => Math.min(1, x.have / x.need))] : [0];
  const pct = Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
  const ls = l ? (state.lessons[l.id] || {}) : {};
  const tasks = [
    l && { href: `#/lesson/${l.id}`, on: !!(ls.theory && ls.quizDone), t: `Урок ${l.id}: ${l.title}`, s: `Теория и тренажёр · ~${Math.round(l.min / 2)} мин` },
    l && { href: `#/lesson/${l.id}/3`, on: !!ls.task, t: 'Задание с живыми людьми', s: `Минимум: ${l.task.min}` },
    { href: '#/tool/anchor', on: !!d.anchor, t: 'Якорь уверенности', s: state.anchor.word ? `«${state.anchor.word}» · утром` : 'Утром · 1 минута' },
    { href: '#/tool/warmup', on: !!d.warmup, t: '60 секунд перед подходом', s: 'Назвать страх · дыхание · цель' },
    { href: '#/review', on: !!d.review, t: 'Вечерний разбор и депозит', s: 'Вечером · 5 минут' },
    dueRepeats().length && { href: '#/repeat', on: false, t: `Повторение: ${dueRepeats().length} ${plural(dueRepeats().length, 'урок', 'урока', 'уроков')}`, s: 'Карточки по пройденному · 2–3 минуты' },
  ].filter(Boolean);
  const hello = `<div class="hello">
    <div><div class="greet">${greeting()}</div><h1>Привет${name ? ', ' + esc(name) : ''} 👋</h1></div>
    <div class="hello-actions">${syncDot()}<a class="icon-btn" href="#/settings" aria-label="Настройки">${ic('settings')}</a></div>
  </div>`;
  return shell('today', '', `
    <div class="hello-row">
      <div><p class="muted">День ${dayNum()} курса. Сегодня — один шаг к тому, чтобы общаться легко и на равных.</p>
      ${!name ? '<a class="link small" href="#/settings">Как тебя зовут? →</a>' : ''}</div>
      <a class="avatar" href="#/more">${esc(avatarLetter())}</a>
    </div>
    ${!state.settings.key ? `<a class="banner" href="#/settings">${ic('key')} Подключи ключ Claude для живых диалогов</a>` : ''}
    <div class="stats">
      <a class="stat-tile" href="#/progress"><span class="si v">${ic('wave')}</span><b>${totalCount('approaches')}</b><small>Подходов</small></a>
      <a class="stat-tile" href="#/progress"><span class="si b">${ic('id')}</span><b>${totalCount('names')}</b><small>Знакомств</small></a>
      <a class="stat-tile" href="#/progress"><span class="si o">${ic('flame')}</span><b>${streak()}</b><small>Дней подряд</small></a>
    </div>
    ${l ? `<a class="goal-card" href="#/lesson/${l.id}">
      <div class="g-top">${ic('target')} Модуль ${l.module.n} · ${esc(l.module.title)}</div>
      <div class="g-title">${esc(l.title)}</div>
      <div class="g-sub">${esc(l.theory.phrase)}</div>
      <span class="g-go">${ic('chevron')}</span>
      <div class="g-bar"><div><i style="width:${pct}%"></i></div>${pct}%</div>
    </a>` : `<div class="goal-card"><div class="g-title">Все уроки пройдены 🎉</div><div class="g-sub">Закрой критерии выхода модуля — и откроется следующий.</div></div>`}
    <div class="sec-head"><h2>План на сегодня</h2>${m ? `<a href="#/module/${m.id}">Модуль ${ic('chevron')}</a>` : ''}</div>
    <div class="tasks">${tasks.map((t) => `
      <a class="task ${t.on ? 'done' : ''}" href="${t.href}"><span class="circ ${t.on ? 'on' : ''}">${ic('check')}</span><div><b>${esc(t.t)}</b><small>${esc(t.s)}</small></div><span class="chev">${ic('chevron')}</span></a>`).join('')}
    </div>
    <div class="sec-head"><h2>Сегодня отмечено</h2><a href="#/today" data-act="sheet">Отметить ${ic('plus')}</a></div>
    <div class="card" data-act="sheet" style="cursor:pointer">${sheetCounters().slice(0, 5).map((k) => `<span class="badge" style="margin:3px 4px 3px 0;display:inline-block">${COUNTERS[k].short}: ${todayCount(k)}</span>`).join('')}
      ${m ? `<p class="muted small" style="margin:8px 0 0">До выхода из модуля ${m.n}: ${exit.map((x) => `${(COUNTERS[x.k]?.short || x.label || 'разборы').toLowerCase()} ${x.have}/${x.need}`).join(' · ')}</p>` : ''}</div>
    <div class="sec-head"><h2>Живая практика</h2></div>
    <div class="grid2">
      <a class="tile" href="#/talk"><span class="ico v">${ic('chat')}</span><b>Диалог с персонажем</b><small>${SCENARIOS.length - 1} ситуаций: знакомство, слушание, истории, просьбы</small></a>
      <a class="tile" href="#/coach"><span class="ico g">${ic('compass')}</span><b>Тренер</b><small>Подготовка и разбор реальных случаев</small></a>
    </div>
  `, { hello });
}

function viewCourse() {
  return shell('course', 'Курс', `
    <p class="muted">14 модулей · 26 недель. Следующий модуль открывается, когда пройдены уроки и выполнены задания с живыми людьми.</p>
    <div class="list">
      ${MODULES.map((m) => {
        const open = moduleOpen(m);
        const done = m.lessons.filter((l) => lessonDone(l.id)).length;
        return `<a class="row module ${open ? '' : 'locked'} ${currentModule()?.id === m.id ? 'cur' : ''}" href="#/module/${m.id}">
          <span class="mnum">${m.n}</span>
          <div><b>${esc(m.title)}</b><small>${m.weeks}${m.soon ? ' · скоро в приложении' : ` · ${done}/${m.lessons.length} уроков`}</small>
          ${open && m.lessons.length ? `<div class="bar"><i style="width:${(done / m.lessons.length) * 100}%"></i></div>` : ''}</div>
          <span class="chev">${ic(open ? 'chevron' : 'lock')}</span></a>`;
      }).join('')}
    </div>`);
}

function viewModule(id) {
  const m = MODULES.find((x) => x.id === id);
  if (!m) return viewCourse();
  const open = moduleOpen(m);
  if (m.soon) {
    return shell('course', `Модуль ${m.n}`, `<div class="card"><div class="big">${esc(m.title)}</div><p class="muted">${m.weeks}</p><p>Этот модуль появится в приложении следующим обновлением — план уроков уже есть в файле курса. Сначала пройди модули 0–2.</p></div>`, { back: '#/course' });
  }
  const exit = moduleExit(m);
  return shell('course', `Модуль ${m.n}`, `
    <div class="card"><div class="big">${esc(m.title)}</div><p class="muted">${m.weeks}</p><p>${esc(m.goal)}</p></div>
    ${!open ? `<div class="card warn"><p>Модуль откроется, когда закончишь предыдущий: все его уроки и критерии выхода.</p></div>` : ''}
    <h2>Уроки</h2>
    <div class="list">
      ${m.lessons.map((l) => `<a class="row ${open ? '' : 'locked'}" href="${open ? '#/lesson/' + l.id : '#/module/' + m.id}">
        <span class="tick ${lessonDone(l.id) ? 'on' : ''}"></span>
        <div><b>${l.id} ${esc(l.title)}</b><small>~${l.min} мин · ${esc(l.theory.phrase)}</small></div><span class="chev">${ic('chevron')}</span></a>`).join('')}
    </div>
    <h2>Критерии выхода</h2>
    <div class="list">
      ${exit.map((x) => `<div class="row"><span class="tick ${x.have >= x.need ? 'on' : ''}"></span><div><b>${esc(x.label)}</b><small>${x.have} из ${x.need}</small><div class="bar"><i style="width:${Math.min(100, (x.have / x.need) * 100)}%"></i></div></div></div>`).join('')}
      <div class="row"><span class="tick ${m.lessons.every((l) => lessonDone(l.id)) ? 'on' : ''}"></span><div><b>Все уроки модуля</b><small>${m.lessons.filter((l) => lessonDone(l.id)).length} из ${m.lessons.length}</small></div></div>
    </div>
    <p class="muted small">Счётчики пополняются на экране «Сегодня» и в заданиях уроков.</p>
  `, { back: '#/course' });
}

const STEPS = ['Теория', 'Проверка', 'Тренажёр', 'Задание'];
function viewLesson(id, stepArg) {
  const l = findLesson(id);
  if (!l) return viewCourse();
  if (!moduleOpen(l.module)) return viewModule(l.module.id);
  const s = lessonState(id);
  const step = stepArg != null ? +stepArg : (!s.theory ? 0 : !s.quizDone ? 1 : 2);
  const stepDone = [s.theory, s.quizDone, l.trainers.every((t, i) => trainerDone(l, i)), !!s.task];
  let body = '';
  if (step === 0) {
    const t = l.theory;
    body = `
      <div class="card theory">
        <ul>${t.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
        ${t.example ? `<div class="example">${esc(t.example).replace(/\n/g, '<br>')}</div>` : ''}
        <div class="src">Источник: ${esc(t.source)}</div>
      </div>
      <div class="phrase">«${esc(t.phrase)}»</div>
      <button class="btn primary" data-act="theory-done" data-id="${id}">Прочитал → к проверке</button>`;
  } else if (step === 1) {
    const qs = (ui.quiz && ui.quiz.id === id) ? ui.quiz : (ui.quiz = { id, a: {} });
    body = l.quiz.map((q, qi) => {
      const ans = qs.a[qi] ?? (s.quizDone ? q.correct : undefined);
      return `<div class="card quiz">
        <div class="q">${qi + 1}. ${esc(q.q)}</div>
        ${q.options.map((o, oi) => {
          let cls = '';
          if (ans !== undefined) cls = oi === q.correct ? 'right' : oi === ans ? 'wrong' : 'dim';
          return `<button class="opt ${cls}" data-act="quiz" data-q="${qi}" data-o="${oi}" ${ans !== undefined ? 'disabled' : ''}>${esc(o)}</button>`;
        }).join('')}
        ${ans !== undefined ? `<div class="why">${ans === q.correct ? '✓ Верно. ' : '✗ Не совсем. '}${esc(q.why)}</div>` : ''}
      </div>`;
    }).join('') + (Object.keys(qs.a).length === l.quiz.length || s.quizDone
      ? `<button class="btn primary" data-act="quiz-done" data-id="${id}">Дальше → к тренажёру</button>` : '');
  } else if (step === 2) {
    body = l.trainers.map((t, i) => `
      <div class="trainer ${trainerDone(l, i) ? 'done' : ''}">
        <div class="t-head"><span class="tick ${trainerDone(l, i) ? 'on' : ''}"></span><b>${esc(t.title)}</b></div>
        ${renderTrainer(l, i)}
      </div>`).join('') + `<button class="btn primary" data-act="step" data-id="${id}" data-step="3">Дальше → задание с людьми</button>`;
  } else {
    const t = l.task;
    body = `
      <div class="card lesson-task">
        <div class="kicker">Задание с живыми людьми</div>
        <p>${esc(t.text)}</p>
        <div class="minmax"><div><small>Минимум</small><b>${esc(t.min)}</b></div><div><small>Максимум</small><b>${esc(t.max)}</b></div></div>
        ${t.tips?.length ? `<ul class="tips">${t.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <a class="btn ghost" href="#/tool/warmup">Разминка 60 секунд перед выходом</a>
      </div>
      ${t.counters.length ? `<h2>Отмечай по ходу</h2><div class="counters">${t.counters.map((k) => `
        <div class="counter"><div class="c-label">${COUNTERS[k].icon} ${COUNTERS[k].short}</div>
        <div class="c-row"><button data-act="cnt" data-k="${k}" data-n="-1">−</button><b>${todayCount(k)}</b><button data-act="cnt" data-k="${k}" data-n="1">+</button></div></div>`).join('')}</div>` : ''}
      <h2>Как прошло?</h2>
      <div class="seg">
        <button class="${s.task === 'min' ? 'on' : ''}" data-act="task" data-id="${id}" data-v="min">Сделал минимум</button>
        <button class="${s.task === 'max' ? 'on' : ''}" data-act="task" data-id="${id}" data-v="max">Сделал максимум</button>
      </div>
      ${lessonDone(id) ? `<div class="card ok">✓ Урок пройден ${s.done ? fmtDate(s.done) : ''}</div>` : lessonReady(l)
        ? `<button class="btn primary" data-act="lesson-done" data-id="${id}">Завершить урок</button>`
        : `<p class="muted small">Чтобы завершить урок: прочитать теорию, пройти проверку и отметить задание.</p>`}
      <a class="btn ghost" href="#/review">Вечерний разбор</a>`;
  }
  return shell('course', `Урок ${l.id}`, `
    <div class="lesson-title">${esc(l.title)}</div>
    <div class="steps">${STEPS.map((n, i) => `<a href="#/lesson/${id}/${i}" class="${i === step ? 'on' : ''} ${stepDone[i] ? 'done' : ''}">${stepDone[i] ? '✓ ' : ''}${n}</a>`).join('')}</div>
    ${body}`, { back: `#/module/${l.module.id}` });
}

// ───────────── Дневник и вечерний разбор ─────────────
const REVIEW_FIELDS = [
  ['sit', 'Ситуация дня', 'Где, с кем, что делал'],
  ['fb', 'Страх до (0–100)', '', 'num'],
  ['fa', 'Страх после (0–100)', '', 'num'],
  ['fact', 'Факт', 'Что увидела бы камера'],
  ['cat', 'Моя катастрофизация', 'Что я себе придумал'],
  ['fore', 'Прогноз', 'Что я ждал'],
  ['real', 'Что было на самом деле', ''],
  ['good', 'Одно, что получилось', ''],
  ['better', 'Одно, что попробую иначе', ''],
  ['q', 'Депозит: качество, которое ценю в себе', 'И как оно проявилось сегодня'],
  ['hard', 'Депозит: трудность, которую преодолел', ''],
  ['comp', 'Депозит: комплимент, который принял', 'Или доброе слово себе'],
  ['story', 'Дневник историй: момент, когда что-то поменялось', 'Одна строка'],
];
function viewReview() {
  const draft = (ui.review ||= {});
  return shell('journal', 'Вечерний разбор', `
    <p class="muted">5–10 минут. Потом — стоп, без прокручивания.</p>
    <form class="form" data-form="review">
      ${REVIEW_FIELDS.map(([k, l, ph, type]) => `<label><span>${l}</span>${type === 'num'
        ? `<input type="number" inputmode="numeric" min="0" max="100" step="5" name="${k}" value="${esc(draft[k] || '')}">`
        : `<textarea name="${k}" rows="2" placeholder="${esc(ph)}">${esc(draft[k] || '')}</textarea>`}</label>`).join('')}
      <button class="btn primary" type="submit">Сохранить разбор</button>
    </form>`, { back: '#/journal' });
}
function viewJournal() {
  const items = [
    ...state.reviews.map((r) => ({ ...r, kind: 'review' })),
    ...state.checks.map((r) => ({ ...r, kind: 'check' })),
  ].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return shell('journal', 'Дневник', `
    <div class="grid2">
      <a class="tile" href="#/review">🌙<b>Вечерний разбор</b><small>${daily().review ? 'Сегодня уже есть ✓' : 'Ещё не заполнен'}</small></a>
      <a class="tile" href="#/tool/reality">🔍<b>Проверка реальности</b><small>После отказа или неловкости</small></a>
    </div>
    <h2>Записи</h2>
    ${items.length ? items.map((r) => r.kind === 'review' ? `
      <details class="card entry"><summary><b>${fmtDate(r.d)}</b> · разбор${r.fb ? ` · страх ${r.fb}→${r.fa || '?'}` : ''}<br><small>${esc((r.sit || r.story || '').slice(0, 90))}</small></summary>
        ${REVIEW_FIELDS.filter(([k]) => r[k]).map(([k, l]) => `<p><small>${l}</small><br>${esc(r[k])}</p>`).join('')}
        <button class="btn ghost small" data-act="del-entry" data-kind="reviews" data-ts="${r.ts}">Удалить</button>
      </details>` : `
      <details class="card entry"><summary><b>${fmtDate(r.d)}</b> · проверка реальности<br><small>${esc((r.sit || '').slice(0, 90))}</small></summary>
        <p><small>Ситуация</small><br>${esc(r.sit)}</p><p><small>Нейтральное объяснение</small><br>${esc(r.f1)}</p>
        <p><small>Факты против</small><br>${esc(r.f2)}</p><p><small>Даже если отвергли — значит ли это, что со мной что-то не так?</small><br>${esc(r.f3)}</p>
        <button class="btn ghost small" data-act="del-entry" data-kind="checks" data-ts="${r.ts}">Удалить</button>
      </details>`).join('') : '<p class="muted">Пока пусто. Первый разбор — сегодня вечером.</p>'}
  `);
}

// ───────────── Инструменты «работа с собой» ─────────────
function viewTool(name) {
  if (name === 'anchor') {
    const a = state.anchor;
    return shell('today', 'Якорь уверенности', `
      ${a.word ? `<div class="card anchor-card"><div class="kicker">Мой якорь</div><div class="big">«${esc(a.word)}»</div><p>${esc(a.gesture)}</p><p class="muted">${esc(a.memory)}</p></div>
      <ol class="steps-list"><li>Закрой глаза и вернись в это воспоминание: звуки, свет, ощущения в теле.</li><li>Когда почувствуешь пик — скажи слово и сделай жест.</li><li>Повтори 3 раза. Открой глаза.</li></ol>
      <button class="btn primary" data-act="daily" data-k="anchor" data-back="#/today">Сделал</button>
      ${state.cards.some(Boolean) ? `<h2>Мои карточки</h2>${state.cards.filter(Boolean).map((c) => `<div class="card small">${esc(c)}</div>`).join('')}` : ''}
      <h2>Изменить якорь</h2>` : '<p class="muted">Якоря ещё нет — создай его.</p>'}
      ${renderTrainer(findLesson('1.6'), 0, true)}`, { back: '#/today' });
  }
  if (name === 'warmup') {
    return shell('today', '60 секунд перед подходом', `
      <div class="card breathe-card">
        <div class="breath" id="breath"><span id="breath-t">Нажми «Старт»</span></div>
        <div id="warm-step" class="warm-step">Готов? Займёт минуту.</div>
        <button class="btn primary" data-act="warmup-start">Старт</button>
      </div>
      <div class="list small-list">
        <div class="row"><div><b>1. Назови страх</b><small>«Это просто волнение. Сильное чувство, но всего лишь чувство» (Сафин)</small></div></div>
        <div class="row"><div><b>2. Дыхание по квадрату</b><small>Вдох 4 · задержка 4 · выдох 4 · задержка 4</small></div></div>
        <div class="row"><div><b>3. Смени цель</b><small>Не «понравиться», а «узнать человека». Либо хорошо, либо интересная история (Роудз)</small></div></div>
        ${state.anchor.word ? `<div class="row"><div><b>4. Якорь</b><small>«${esc(state.anchor.word)}» + ${esc(state.anchor.gesture)}</small></div></div>` : ''}
      </div>`, { back: '#/today' });
  }
  if (name === 'reality') {
    const r = (ui.reality ||= {});
    return shell('today', 'Проверка реальности', `
      <p class="muted">Три фильтра Сафина — когда кажется, что тебя отвергли.</p>
      <form class="form" data-form="reality">
        <label><span>Что случилось? (только факты)</span><textarea name="sit" rows="2">${esc(r.sit || '')}</textarea></label>
        <label><span>1. Есть ли нейтральное объяснение?</span><textarea name="f1" rows="2" placeholder="Устал, спешил, стесняется, не услышал…">${esc(r.f1 || '')}</textarea></label>
        <label><span>2. Какие факты этому противоречат?</span><textarea name="f2" rows="2" placeholder="Он улыбнулся в начале, ответил на 2 вопроса…">${esc(r.f2 || '')}</textarea></label>
        <label><span>3. Даже если отвергли — значит ли это, что со мной что-то не так?</span><textarea name="f3" rows="2" placeholder="Нет: отвергли того, кто подошёл не вовремя…">${esc(r.f3 || '')}</textarea></label>
        <button class="btn primary" type="submit">Сохранить в дневник</button>
      </form>`, { back: '#/today' });
  }
  if (name === 'grounding') {
    const g = ui.ground ?? -1;
    const steps = ['Назови без осуждения: «Это моя реакция на триггер. Сильное чувство, но всего лишь чувство».', '👀 Найди 5 вещей, которые видишь.', '✋ 4 вещи, которых касаешься.', '👂 3 звука, которые слышишь.', '👃 2 запаха.', '👅 1 вкус. Попей воды.', '🤍 Положи руку на грудь: «Я с тобой. Ты справишься. Это пройдёт».'];
    return shell('today', 'Заземление 5-4-3-2-1', `
      <div class="card ground">
        ${g < 0 ? '<p>Если внутри «шторм» после отказа или перед подходом — пройди по шагам. Не спеши.</p><button class="btn primary" data-act="ground" data-v="0">Начать</button>'
          : g < steps.length ? `<div class="kicker">Шаг ${g + 1} из ${steps.length}</div><div class="big">${steps[g]}</div><button class="btn primary" data-act="ground" data-v="${g + 1}">Дальше</button>`
          : '<div class="big">Ты справился. Волна спадает.</div><p class="muted">Можно вернуться к делам — или сделать дыхание по квадрату.</p><button class="btn primary" data-act="ground-done">Готово</button>'}
      </div>`, { back: '#/today' });
  }
  return viewToday();
}

// ───────────── Ещё: банк фраз, прогресс, настройки ─────────────
function viewMore() {
  const name = (state.settings.name || '').trim();
  const m = currentModule();
  const sOn = sync.enabled();
  const row = (href, icon, cls, t, s, extra = '') => `<a class="row" href="${href}"><span class="ico ${cls}">${ic(icon)}</span><div><b>${t}</b><small>${s}</small></div>${extra}<span class="chev">${ic('chevron')}</span></a>`;
  return shell('more', 'Профиль', `
    <div class="profile-head"><span class="avatar sm">${esc(avatarLetter())}</span>
      <div><b>${name ? esc(name) : 'Без имени'}</b><span class="muted small">День ${dayNum()} · модуль ${m ? m.n : 0} · серия ${streak()} ${plural(streak(), 'день', 'дня', 'дней')}</span></div></div>
    <div class="stats">
      <div class="stat-tile"><span class="si v">${ic('book')}</span><b>${allLessons().filter((l) => lessonDone(l.id)).length}</b><small>Уроков</small></div>
      <div class="stat-tile"><span class="si b">${ic('chat')}</span><b>${state.chats.filter((c) => c.debrief).length}</b><small>Диалогов</small></div>
      <div class="stat-tile"><span class="si o">${ic('moon')}</span><b>${state.reviews.length}</b><small>Разборов</small></div>
    </div>
    <h2>Практика</h2>
    <div class="menu-group">
      ${row('#/journal', 'journal', '', 'Дневник', 'Вечерние разборы и проверки реальности')}
      ${row('#/progress', 'chart', 'v', 'Прогресс', 'Счётчики, самотесты, лестница страха')}
      ${row('#/phrases', 'bulb', 'o', 'Банк фраз', 'Открытия, вопросы, эмпатия, просьбы, истории + мои фразы')}
      ${row('#/stories', 'book', 'v', 'Банк историй', `${state.stories.length} ${plural(state.stories.length, 'история', 'истории', 'историй')} · рассказал вживую ${state.stories.reduce((a, s) => a + (s.told || 0), 0)}`)}
      ${row('#/repeat', 'refresh', 'g', 'Повторение', dueRepeats().length ? `Сегодня: ${dueRepeats().length} ${plural(dueRepeats().length, 'урок', 'урока', 'уроков')}` : 'Карточки возвращаются через 1, 3, 7 и 21 день')}
      ${row('#/coach', 'compass', 'g', 'Тренер', 'Чат с Claude о твоих ситуациях')}
    </div>
    <h2>Настройки</h2>
    <div class="menu-group">
      ${row('#/settings', 'user', '', 'Профиль и Claude', 'Имя, ключ API, модель', state.settings.key ? '<span class="badge ok">ключ есть</span>' : '<span class="badge">нет ключа</span>')}
      ${row('#/sync', 'cloud', 'v', 'Синхронизация', sync.available() ? (sOn ? 'Включена на этом устройстве' : 'Связать телефон, планшет и компьютер') : 'Сервер ещё не подключён', sOn ? '<span class="badge ok">вкл</span>' : '')}
      ${row('#/settings', 'download', 'g', 'Резервная копия', 'Скачать или восстановить данные')}
      ${row('#/install', 'phone', 'o', 'Установка на телефон', 'iPhone и Android')}
    </div>
  `);
}

function viewSync(a, b) {
  const ok = sync.available();
  const on = sync.enabled();
  const inf = sync.info();
  if (!ok) return shell('more', 'Синхронизация', `
    <div class="card"><div class="big">Сервер синхронизации не подключён</div>
    <p class="muted">Приложение готово к синхронизации, осталось подключить хранилище. Пока данные живут только на этом устройстве — используй резервную копию в настройках.</p></div>`, { back: '#/more' });
  if (a === 'join' && b) {
    return shell('more', 'Подключить устройство', `
      <div class="card"><div class="big">Связать это устройство?</div>
      <p class="muted">Данные с других твоих устройств объединятся с данными здесь. Ничего не потеряется.</p>
      <div class="code-box">${esc(sync.pretty(sync.normalize(b)))}</div></div>
      <button class="btn primary" data-act="sync-join" data-code="${esc(b)}">${ic('link')} Подключить</button>`, { back: '#/more' });
  }
  if (!on) return shell('more', 'Синхронизация', `
    <div class="card"><div class="big">Все устройства — один прогресс</div>
    <p class="muted">Уроки, счётчики, дневник, диалоги и ключ Claude будут одинаковыми на телефоне, планшете и компьютере.</p>
    <p class="muted small">Данные шифруются на устройстве кодом синхронизации. Сервер хранит только зашифрованный блок и прочитать его не может. Код не теряй — без него данные не восстановить.</p></div>
    <button class="btn primary" data-act="sync-create">${ic('cloud')} Включить на этом устройстве</button>
    <p class="muted small">Только на первом устройстве. На остальных не нажимай, а вставь его код ниже.</p>
    <h2>Уже включено на другом устройстве?</h2>
    <form class="form" data-form="sync-join"><input name="code" placeholder="Вставь код или ссылку" autocomplete="off" autocapitalize="characters">
    <button class="btn">${ic('link')} Подключить по коду</button></form>`, { back: '#/more' });
  const code = sync.pretty(inf.secret);
  const link = location.origin + location.pathname + '#/sync/join/' + inf.secret;
  const st = window.__syncStatus;
  return shell('more', 'Синхронизация', `
    <div class="card"><div class="kicker">${st === 'ok' ? 'Синхронизировано' : st === 'busy' ? 'Синхронизирую…' : st === 'err' ? 'Ошибка' : ''}</div>
      <div class="big">Синхронизация включена</div>
      <p class="muted small">${inf.last ? 'Последний обмен: ' + new Date(inf.last).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}${st === 'err' && inf.lastMsg ? ' · ' + esc(inf.lastMsg) : ''}</p>
      <button class="btn" data-act="sync-now">${ic('refresh')} Синхронизировать сейчас</button></div>
    <h2>Добавить устройство</h2>
    <div class="card">
      <p class="muted small">Открой эту ссылку на другом устройстве (отправь себе в «Избранное» или через AirDrop) — или введи код вручную.</p>
      <div class="code-box">${esc(code)}</div>
      <button class="btn" data-act="copy" data-t="${esc(link)}">${ic('copy')} Скопировать ссылку</button>
      <button class="btn ghost" data-act="copy" data-t="${esc(code)}">${ic('copy')} Скопировать код</button>
    </div>
    <button class="btn danger" data-act="sync-off">${ui.confirmOff ? 'Точно выключить на этом устройстве?' : 'Выключить на этом устройстве'}</button>
    <p class="muted small">Данные на других устройствах останутся.</p>`, { back: '#/more' });
}
function viewPhrases() {
  return shell('more', 'Банк фраз', `
    <h2>Мои фразы</h2>
    <form class="inline-form" data-form="phrase"><input name="t" placeholder="Фраза, которая сработала у тебя"><button class="btn primary small">+</button></form>
    ${state.myPhrases.length ? state.myPhrases.map((p, i) => `<div class="card phrase-item"><span>${esc(p.t)}</span><button class="x" data-act="del-phrase" data-i="${i}" aria-label="Удалить">×</button></div>`).join('') : '<p class="muted small">Добавляй сюда то, что сработало вживую, и лучшие ответы из тренажёров.</p>'}
    ${PHRASES.map((c) => `<details class="card"><summary><b>${esc(c.cat)}</b> <small class="muted">${esc(c.src)}</small></summary><ul>${c.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`).join('')}
  `, { back: '#/more' });
}
function viewProgress() {
  const tests = (id) => (state.tests[id] || []);
  const st = (id) => {
    const t = tests(id); if (!t.length) return '<p class="muted small">Ещё не пройден (урок 0.1).</p>';
    const items = SELFTESTS[id].items;
    return `<table class="tbl"><tr><th></th>${t.slice(-3).map((r) => `<th>${fmtDate(r.d)}</th>`).join('')}</tr>${items.map((it, i) => `<tr><td>${esc(it)}</td>${t.slice(-3).map((r) => `<td>${r.v[i]}</td>`).join('')}</tr>`).join('')}</table>`;
  };
  const ladder = [...state.ladder].filter((x) => x.t).sort((a, b) => a.f - b.f);
  return shell('more', 'Прогресс', `
    <div class="grid3">${Object.keys(COUNTERS).filter((k) => SHEET_BASE.includes(k) || totalCount(k) > 0).map((k) => `<div class="stat"><b>${totalCount(k)}</b><small>${COUNTERS[k].short}</small></div>`).join('')}
      <div class="stat"><b>${state.reviews.length}</b><small>Разборы</small></div><div class="stat"><b>${state.chats.filter((c) => c.debrief).length}</b><small>ИИ-диалоги</small></div></div>
    <h2>Уроки</h2>
    <p>${allLessons().filter((l) => lessonDone(l.id)).length} из ${allLessons().length} доступных уроков пройдено. День курса: ${dayNum()}.</p>
    <h2>5 секторов самооценки</h2>${st('sectors')}
    <h2>Стартовый замер страха</h2>${st('baseline')}
    ${tests('masks').length ? `<h2>Маски (урок 3.6)</h2>${st('masks')}` : ''}
    ${tests('chat').length ? `<h2>Стиль собеседника CHAT</h2>${st('chat')}` : ''}
    <h2>Лестница страха</h2>
    ${ladder.length ? `<div class="list">${ladder.map((x) => `<div class="row"><span class="fear" style="--f:${x.f}">${x.f}</span><div>${esc(x.t)}</div></div>`).join('')}</div>` : '<p class="muted small">Собери её в уроке 0.2.</p>'}
  `, { back: '#/more' });
}
// ───────────── Банк историй ─────────────
function viewStories() {
  const e = ui.editStory ? state.stories.find((s) => s.id === ui.editStory) : null;
  const list = [...state.stories].sort((a, b) => (b.told || 0) - (a.told || 0) || b.ts - a.ts);
  return shell('more', 'Банк историй', `
    <p class="muted">Твои истории для разговоров, свиданий, собеседований и блога. Цель модуля 8 — 10 историй, три из них рассказаны вживую минимум по 3 раза.</p>
    <form class="form" data-form="story">
      <label><span>${e ? 'Изменить историю' : 'Новая история'}</span><input name="title" placeholder="Коротко: о чём история" value="${esc(e?.title || '')}"></label>
      <label><textarea name="text" rows="${e ? 8 : 3}" placeholder="Место и действие → ставки и чувства → поворот → чем закончилось → «я рассказываю это, потому что…»">${esc(e?.text || '')}</textarea></label>
      <button class="btn primary small">${e ? 'Сохранить' : 'Добавить'}</button>
      ${e ? '<button class="btn ghost small" type="button" data-act="story-cancel">Отмена</button>' : ''}
    </form>
    ${list.length ? list.map((s) => `<details class="card entry"><summary><b>${esc(s.title)}</b><br><small>Рассказал вживую: ${s.told || 0}${s.text ? '' : ' · текста пока нет'}</small></summary>
      ${s.text ? `<p>${esc(s.text).replace(/\n/g, '<br>')}</p>` : '<p class="muted small">Допиши историю по шаблону урока 8.2 или 8.5.</p>'}
      <div class="rw-btns">
        <button class="btn primary small" data-act="story-told" data-id="${s.id}">Рассказал вживую +1</button>
        <button class="btn ghost small" data-act="story-edit" data-id="${s.id}">Изменить</button>
        <button class="btn ghost small" data-act="story-del" data-id="${s.id}">Удалить</button>
      </div></details>`).join('') : '<p class="muted">Пока пусто. Начни с инвентаризации в уроке 8.1 или добавь первую историю здесь.</p>'}
  `, { back: '#/more' });
}

// ───────────── Повторение: карточки через 1, 3, 7 и 21 день ─────────────
const REP_DAYS = [1, 3, 7, 21];
function dueRepeats() {
  const now = new Date(today() + 'T12:00:00');
  return allLessons().filter((l) => {
    const s = state.lessons[l.id]; if (!s?.done || !l.quiz?.length) return false;
    const stage = state.rep[l.id] || 0; if (stage >= REP_DAYS.length) return false;
    return (now - new Date(s.done + 'T12:00:00')) / 864e5 >= REP_DAYS[stage];
  });
}
function viewRepeat() {
  const due = dueRepeats();
  if (!due.length) {
    const done = allLessons().filter((l) => state.lessons[l.id]?.done);
    return shell('more', 'Повторение', `<div class="card"><div class="big">На сегодня всё повторено ✓</div>
      <p class="muted">Каждый пройденный урок возвращается карточками через 1, 3, 7 и 21 день, чтобы приёмы оседали в памяти.</p>
      <p class="muted small">Пройдено уроков: ${done.length}. Полностью закреплено: ${done.filter((l) => (state.rep[l.id] || 0) >= REP_DAYS.length).length}.</p></div>`, { back: '#/more' });
  }
  const l = due[0];
  const r = (ui.rep && ui.rep.id === l.id) ? ui.rep : (ui.rep = { id: l.id, a: {} });
  const stage = state.rep[l.id] || 0;
  return shell('more', 'Повторение', `
    <p class="muted">Осталось уроков: ${due.length}. Повтор ${stage + 1} из ${REP_DAYS.length}.</p>
    <div class="card"><div class="kicker">Урок ${l.id}</div><div class="big">${esc(l.title)}</div><div class="phrase">«${esc(l.theory.phrase)}»</div></div>
    ${l.quiz.map((q, qi) => {
      const a = r.a[qi];
      return `<div class="card quiz"><div class="q">${qi + 1}. ${esc(q.q)}</div>
        ${q.options.map((o, oi) => `<button class="opt ${a === undefined ? '' : oi === q.correct ? 'right' : oi === a ? 'wrong' : 'dim'}" data-act="rep-pick" data-q="${qi}" data-o="${oi}" ${a !== undefined ? 'disabled' : ''}>${esc(o)}</button>`).join('')}
        ${a !== undefined ? `<div class="why">${a === q.correct ? '✓ ' : '✗ '}${esc(q.why)}</div>` : ''}</div>`;
    }).join('')}
    ${Object.keys(r.a).length === l.quiz.length ? `<button class="btn primary" data-act="rep-done" data-id="${l.id}">Дальше</button>` : ''}
    <a class="btn ghost" href="#/lesson/${l.id}/0">Перечитать теорию урока</a>`, { back: '#/more' });
}

function viewSettings() {
  const s = state.settings;
  return shell('more', 'Настройки', `
    <form class="form" data-form="settings">
      <label><span>Ключ Claude API</span><input name="key" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(s.key)}"></label>
      <p class="muted small">Ключ хранится только на этом телефоне и отправляется только на api.anthropic.com. Получить: console.anthropic.com → API Keys. Пополни баланс на $5–10 — этого хватит на сотни диалогов.</p>
      <label><span>Твоё имя (подставится в примеры фраз)</span><input name="name" value="${esc(s.name || '')}" placeholder="Саша"></label>
      <label><span>Модель</span><select name="model">${(window.__MODELS || []).map((m) => `<option value="${m.id}" ${m.id === s.model ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
      <p class="muted small">Диалог на 15–20 реплик с разбором стоит примерно 5–15 центов на Opus и вдвое меньше на Sonnet.</p>
      <button class="btn primary" type="submit">Сохранить</button>
      <button class="btn ghost" type="button" data-act="test-key">Проверить подключение</button>
      <div id="test-out" class="muted small"></div>
    </form>
    <h2>Резервная копия</h2>
    <p class="muted small">Все данные живут в браузере телефона. Раз в неделю сохраняй копию — ключ в неё не попадает.</p>
    <button class="btn ghost" data-act="export">Скачать копию</button>
    <label class="btn ghost file-btn">Восстановить из копии<input type="file" accept="application/json" data-act="import" hidden></label>
    <h2>Очистка</h2>
    <button class="btn ghost" data-act="clear-chats">Удалить все ИИ-диалоги (${state.chats.length})</button>
    <button class="btn danger" data-act="reset">${ui.confirmReset ? 'Точно сбросить весь прогресс? Нажми ещё раз' : 'Сбросить весь прогресс'}</button>
  `, { back: '#/more' });
}
function viewInstall() {
  return shell('more', 'Установка', `
    <div class="card"><b>iPhone (Safari)</b><ol><li>Открой адрес приложения в Safari.</li><li>Нажми «Поделиться» (квадрат со стрелкой).</li><li>«На экран „Домой“» → «Добавить».</li></ol></div>
    <div class="card"><b>Android (Chrome)</b><ol><li>Открой адрес в Chrome.</li><li>Меню ⋮ → «Установить приложение» или «Добавить на главный экран».</li></ol></div>
    <p class="muted small">После установки приложение открывается как обычное, без адресной строки. Уроки и дневник работают и без интернета, живые диалоги — только с интернетом.</p>
  `, { back: '#/more' });
}

// ───────────── Роутер ─────────────
let chatMod = null;
async function loadChat() { return chatMod ||= await import('./chat.js'); }

export async function render() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const [r, a, b] = parts;
  let html;
  switch (r) {
    case '': case 'today': html = viewToday(); break;
    case 'course': html = viewCourse(); break;
    case 'module': html = viewModule(a); break;
    case 'lesson': html = viewLesson(a, b); break;
    case 'journal': html = viewJournal(); break;
    case 'review': html = viewReview(); break;
    case 'tool': html = viewTool(a); break;
    case 'more': html = viewMore(); break;
    case 'phrases': html = viewPhrases(); break;
    case 'progress': html = viewProgress(); break;
    case 'settings': html = viewSettings(); break;
    case 'install': html = viewInstall(); break;
    case 'sync': html = viewSync(a, b); break;
    case 'stories': html = viewStories(); break;
    case 'repeat': html = viewRepeat(); break;
    case 'talk': case 'chat': case 'coach': {
      const c = await loadChat();
      html = c.view(r, a, b, { shell });
      break;
    }
    default: html = viewToday();
  }
  const nm = (state.settings.name || '').trim();
  if (nm && nm !== 'Саша') html = html.replace(/Саша/g, esc(nm));
  $app.innerHTML = html;
  document.body.classList.toggle('chat-mode', r === 'chat' || r === 'coach');
  if (r === 'chat' || r === 'coach') (await loadChat()).afterRender(r, a);
}

// ───────────── Действия ─────────────
const actions = {
  cnt(el) { addCount(el.dataset.k, +el.dataset.n); render(); },
  'theory-done'(el) { lessonState(el.dataset.id).theory = true; save(); go(`#/lesson/${el.dataset.id}/1`); },
  quiz(el) { ui.quiz.a[+el.dataset.q] = +el.dataset.o; render(); },
  'quiz-done'(el) { lessonState(el.dataset.id).quizDone = true; save(); go(`#/lesson/${el.dataset.id}/2`); },
  step(el) { go(`#/lesson/${el.dataset.id}/${el.dataset.step}`); },
  task(el) { lessonState(el.dataset.id).task = el.dataset.v; save(); render(); },
  'lesson-done'(el) {
    const s = lessonState(el.dataset.id); s.done = today(); save(); unlockNext(); save();
    toast('Урок пройден 🎉');
    const n = nextLesson(); go(n ? `#/lesson/${n.id}` : '#/course');
  },
  daily(el) { markDaily(el.dataset.k); toast('Отмечено'); go(el.dataset.back || '#/today'); },
  'rep-pick'(el) { ui.rep.a[+el.dataset.q] = +el.dataset.o; render(); },
  'rep-done'(el) { state.rep[el.dataset.id] = (state.rep[el.dataset.id] || 0) + 1; ui.rep = null; save(); render(); window.scrollTo(0, 0); },
  'story-told'(el) {
    const s = state.stories.find((x) => x.id === el.dataset.id); if (!s) return;
    s.told = (s.told || 0) + 1; s.mt = Date.now(); addCount('stories', 1); toast(`«${s.title.slice(0, 40)}» — рассказано ${s.told} раз`); render();
  },
  'story-edit'(el) { ui.editStory = el.dataset.id; render(); window.scrollTo(0, 0); },
  'story-cancel'() { ui.editStory = null; render(); },
  'story-del'(el) {
    const i = state.stories.findIndex((x) => x.id === el.dataset.id);
    if (i >= 0 && confirmTwice(el, 'Точно удалить?')) { tombstone(state.stories[i].id); state.stories.splice(i, 1); save(); render(); }
  },
  ground(el) { ui.ground = +el.dataset.v; render(); },
  'ground-done'() { ui.ground = -1; markDaily('grounding'); go('#/today'); },
  'warmup-start'(el) { el.disabled = true; runWarmup(); },
  'del-entry'(el) {
    const arr = state[el.dataset.kind]; const i = arr.findIndex((x) => String(x.ts) === el.dataset.ts);
    if (i >= 0 && confirmTwice(el, 'Точно удалить?')) { tombstone(arr[i].ts); arr.splice(i, 1); save(); render(); }
  },
  'del-phrase'(el) { const p = state.myPhrases[+el.dataset.i]; if (p) tombstone('p:' + p.t); state.myPhrases.splice(+el.dataset.i, 1); save(); render(); },
  export() {
    const blob = new Blob([exportJSON()], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `master-kommunikacii-${today()}.json`; a.click();
  },
  'clear-chats'(el) { if (confirmTwice(el, 'Точно удалить все диалоги?')) { state.chats.forEach((c) => tombstone(c.id)); state.chats = []; save(); render(); } },
  reset() { if (!ui.confirmReset) { ui.confirmReset = true; render(); return; } ui.confirmReset = false; resetState(); sync.overwrite(); toast('Прогресс сброшен'); go('#/today'); },
  async 'test-key'() {
    const out = document.getElementById('test-out');
    const key = document.querySelector('[name=key]').value.trim();
    const model = document.querySelector('[name=model]').value;
    if (!key) { out.textContent = 'Сначала вставь ключ.'; return; }
    out.textContent = 'Проверяю…';
    const ai = await import('./ai.js');
    try {
      const t = await ai.ask({ key, model, system: 'Отвечай одним словом по-русски.', messages: [{ role: 'user', content: 'Скажи «работает».' }], maxTokens: 200 });
      out.textContent = '✓ Подключено. Ответ: ' + t.trim();
    } catch (e) { out.textContent = '✗ ' + ai.humanError(e); }
  },
};
Object.assign(actions, trainerActions, {
  sheet() { ui.sheet = true; ui.sheetShown = false; render(); },
  'sheet-close'() { ui.sheet = false; render(); },
  'sheet-go'(el) { ui.sheet = false; go(el.getAttribute('href')); },
  async copy(el) {
    try { await navigator.clipboard.writeText(el.dataset.t); toast('Скопировано'); }
    catch { prompt('Скопируй вручную:', el.dataset.t); }
  },
  async 'sync-create'() { await sync.enable(sync.newSecret()); toast('Синхронизация включена'); render(); },
  async 'sync-join'(el) { if (await joinSync(el.dataset.code)) go('#/sync'); },
  'sync-now'() { sync.pull(); },
  'sync-off'() { if (!ui.confirmOff) { ui.confirmOff = true; render(); return; } ui.confirmOff = false; sync.disable(); render(); },
});
async function joinSync(raw) {
  const code = sync.parseCode(raw);
  if (code.length !== 32) { toast(`Введено ${code.length} из 32 символов. Скопируй код на первом устройстве целиком`); return false; }
  try { await sync.enable(code, { join: true }); }
  catch (e) { toast(e.message); return false; }
  toast('Устройство подключено'); return true;
}
function confirmTwice(el, text) {
  if (el.dataset.armed) return true;
  el.dataset.armed = '1'; el.textContent = text; return false;
}

export function registerActions(more) { Object.assign(actions, more); }

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'INPUT') return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && el.tagName === 'INPUT' && actions[el.dataset.act]) actions[el.dataset.act](el, e);
});
actions.import = (el) => {
  const f = el.files?.[0]; if (!f) return;
  f.text().then((t) => {
    try {
      const obj = JSON.parse(t); if (!obj.lessons) throw new Error();
      const key = state.settings.key; replaceState(obj); state.settings.key = key || ''; save(); sync.overwrite();
      toast('Копия восстановлена'); go('#/today');
    } catch { toast('Файл не похож на копию приложения'); }
  });
};

// Формы
const forms = {
  review(data) {
    if (!Object.values(data).some((v) => v)) { toast('Заполни хотя бы пару полей'); return; }
    state.reviews.push({ ...data, d: today(), ts: Date.now(), m: currentModule()?.id });
    ui.review = {}; markDaily('review'); unlockNext(); save();
    toast('Разбор сохранён. На сегодня — стоп 🌙');
    go(ui.returnTo || '#/journal'); ui.returnTo = null;
  },
  reality(data) {
    if (!data.sit) { toast('Опиши ситуацию'); return; }
    state.checks.push({ ...data, d: today(), ts: Date.now(), m: currentModule()?.id });
    ui.reality = {}; markDaily('reality'); save(); toast('Сохранено в дневник'); go('#/journal');
  },
  settings(data) {
    state.settings.key = data.key.trim(); state.settings.model = data.model; state.settings.name = (data.name || '').trim(); save(); toast('Сохранено');
  },
  story(data) {
    const title = (data.title || '').trim(), text = (data.text || '').trim();
    if (!title && !text) { toast('Напиши хотя бы, о чём история'); return; }
    const e = ui.editStory && state.stories.find((s) => s.id === ui.editStory);
    if (e) Object.assign(e, { title: title || text.slice(0, 60), text, mt: Date.now() });
    else state.stories.push({ id: uid(), ts: Date.now(), mt: Date.now(), d: today(), told: 0, title: title || text.slice(0, 60), text });
    ui.editStory = null; save(); toast('Сохранено в банк историй'); render();
  },
  phrase(data) {
    if (!data.t.trim()) return;
    state.myPhrases.unshift({ t: data.t.trim(), d: today() }); save(); render();
  },
};
Object.assign(forms, trainerForms, {
  async 'sync-join'(data) { if (await joinSync(data.code)) render(); },
});
export function registerForms(more) { Object.assign(forms, more); }
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f).entries());
  forms[f.dataset.form]?.(data, f);
});
// Черновики форм (чтобы не терялись при переключении)
document.addEventListener('input', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f || !e.target.name) return;
  const bucket = { review: 'review', reality: 'reality' }[f.dataset.form];
  if (bucket) (ui[bucket] ||= {})[e.target.name] = e.target.value;
});

// Разминка 60 секунд
function runWarmup() {
  const t = document.getElementById('breath-t'), st = document.getElementById('warm-step'), b = document.getElementById('breath');
  if (!t) return;
  const seq = [];
  seq.push(['Назови про себя: «Это просто волнение. Сильное чувство, но всего лишь чувство».', 'Назови', 8, '']);
  for (let c = 0; c < 2; c++) {
    seq.push(['Дыхание по квадрату', 'Вдох', 4, 'in'], ['Дыхание по квадрату', 'Задержка', 4, 'hold'], ['Дыхание по квадрату', 'Выдох', 4, 'out'], ['Дыхание по квадрату', 'Задержка', 4, 'rest']);
  }
  seq.push(['Смени цель: не «понравиться», а «узнать человека». Либо хорошо, либо интересная история.', 'Цель', 10, '']);
  if (state.anchor.word) seq.push([`Якорь: «${state.anchor.word}» + ${state.anchor.gesture || 'жест'}`, 'Якорь', 5, '']);
  let i = 0;
  const next = () => {
    if (!document.getElementById('breath')) return;
    if (i >= seq.length) { t.textContent = 'Иди 🙂'; st.textContent = 'Готово. Подходи в ближайшие 10 секунд — пока не включились сомнения.'; b.className = 'breath'; markDaily('warmup'); return; }
    const [s, label, sec, cls] = seq[i++];
    st.textContent = s; b.className = 'breath ' + cls; b.style.setProperty('--d', sec + 's');
    let left = sec; t.textContent = `${label} ${left}`;
    const iv = setInterval(() => {
      left--; if (!document.getElementById('breath')) return clearInterval(iv);
      if (left <= 0) { clearInterval(iv); next(); } else t.textContent = `${label} ${left}`;
    }, 1000);
  };
  next();
}

// ───────────── Старт ─────────────
window.addEventListener('hashchange', () => { ui.sheet = false; window.scrollTo(0, 0); render(); });
onSave(() => sync.schedule());
sync.setListener((st, changed) => {
  document.querySelectorAll('.icon-btn .dot').forEach((d) => { d.className = 'dot ' + (st === 'ok' ? 'ok' : st === 'off' ? 'off' : ''); });
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
  if (st !== 'busy' && !typing && (changed || location.hash.startsWith('#/sync'))) render();
});
sync.start();
import('./ai.js').then((m) => { window.__MODELS = m.MODELS; if (location.hash.startsWith('#/settings')) render(); }).catch(() => {
  window.__MODELS = [{ id: 'claude-opus-5-5', label: 'Claude Opus 5.5' }];
});
render();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

export { plural, fmtDate, todayCount, nextLesson };
