// Живые диалоги с Claude: ролевые сценарии и тренер.
import { SCENARIOS, MODULES, COUNTERS } from './content.js';
import { state, save, today } from './store.js';
import { ui, esc, md, go, toast, uid, render, registerActions, registerForms, findLesson, currentModule, nextLesson } from './app.js';
import * as ai from './ai.js';
import { ic } from './icons.js';

const scOf = (id) => SCENARIOS.find((s) => s.id === id);
const chatOf = (id) => state.chats.find((c) => c.id === id);
const MOOD_LABEL = { open: 'Открытый', neutral: 'Нейтральный', cold: 'Закрытый' };

export function view(r, a, b, { shell }) {
  if (r === 'coach') return viewCoach(shell);
  if (r === 'chat') return viewChat(shell, a);
  if (a) return viewSetup(shell, a, b);
  return viewList(shell);
}

function noKey() {
  return state.settings.key ? '' : `<a class="banner" href="#/settings">🔑 Для живых диалогов нужен ключ Claude API — добавь его в настройках →</a>`;
}

function viewList(shell) {
  const past = [...state.chats].sort((x, y) => y.ts - x.ts).slice(0, 15);
  const cur = currentModule()?.n ?? 0;
  return shell('talk', 'Живые диалоги', `
    ${noKey()}
    <p class="muted">Claude играет живого человека: может заскучать, отказать или раскрыться — в зависимости от того, как ты общаешься. После разговора — разбор.</p>
    <a class="row" href="#/coach"><span class="ico g">${ic('compass')}</span><div><b>Тренер</b><small>Подготовиться к реальной ситуации или разобрать то, что было</small></div><span class="chev">${ic('chevron')}</span></a>
    <h2>Сценарии</h2>
    <div class="grid2">
      ${SCENARIOS.map((s) => `<a class="tile ${s.module > cur && s.module > 2 ? 'later' : ''}" href="#/talk/${s.id}">${s.emoji}<b>${esc(s.title)}</b>${s.module > 2 ? `<small>Тема модуля ${s.module}</small>` : ''}</a>`).join('')}
    </div>
    ${past.length ? `<h2>Прошлые диалоги</h2><div class="list">${past.map((c) => {
      const sc = scOf(c.scenario);
      return `<a class="row" href="#/chat/${c.id}"><span class="ico">${sc?.emoji || '💬'}</span><div><b>${esc(sc?.title || 'Диалог')}</b><small>${c.d} · ${c.messages.length} реплик${c.score ? ' · ' + c.score + '/10' : c.debrief ? ' · разбор есть' : ''}</small></div><span class="chev">${ic('chevron')}</span></a>`;
    }).join('')}</div>` : ''}
  `);
}

function viewSetup(shell, id, lessonId) {
  const sc = scOf(id);
  if (!sc) return viewList(shell);
  const s = (ui.setup && ui.setup.id === id) ? ui.setup : (ui.setup = { id, gender: 'f', mood: sc.mood || 'neutral', custom: '' });
  const lesson = lessonId ? findLesson(lessonId) : null;
  const goal = lesson?.trainers.find((t) => t.type === 'ai' && t.scenario === id)?.goal;
  return shell('talk', `${sc.emoji} ${esc(sc.title)}`, `
    ${noKey()}
    ${sc.custom ? `<label class="form"><span>Опиши ситуацию и собеседника</span><textarea id="custom" rows="4" placeholder="Например: коворкинг, рядом сидит дизайнер, который явно не любит, когда его отвлекают. Хочу познакомиться и предложить кофе.">${esc(s.custom)}</textarea></label>`
      : `<div class="card"><p>${esc(sc.scene)}</p></div>`}
    ${goal ? `<div class="card goal"><b>Цель из урока ${lesson.id}:</b> ${esc(goal)}</div>` : ''}
    ${sc.group ? '' : `<h2>Собеседник</h2><div class="seg">
      <button class="${s.gender === 'f' ? 'on' : ''}" data-act="setup" data-k="gender" data-v="f">Девушка</button>
      <button class="${s.gender === 'm' ? 'on' : ''}" data-act="setup" data-k="gender" data-v="m">Парень</button></div>`}
    ${sc.mood ? '' : `<h2>Настрой</h2><div class="seg">
      ${['open', 'neutral', 'cold'].map((m) => `<button class="${s.mood === m ? 'on' : ''}" data-act="setup" data-k="mood" data-v="${m}">${MOOD_LABEL[m]}</button>`).join('')}</div>
      <p class="muted small">Начни с нейтрального. Закрытый — тренировка устойчивости к отказу.</p>`}
    <div class="card tipcard"><b>Как играть</b><ul><li>Пиши так, как сказал бы вслух.</li><li>Застрял — нажми 💡, получишь 3 варианта.</li><li>Закончил — «Разбор»: оценка, ошибки, как сказать лучше.</li></ul></div>
    <button class="btn primary" data-act="chat-start" data-sc="${sc.id}" data-lesson="${lessonId || ''}" ${state.settings.key ? '' : 'disabled'}>Начать разговор</button>
  `, { back: lessonId ? `#/lesson/${lessonId}/2` : '#/talk' });
}

function bubbles(msgs, group) {
  return msgs.map((m) => `<div class="msg ${m.role === 'user' ? 'me' : 'them'}">${m.role === 'user' ? esc(m.content).replace(/\n/g, '<br>') : md(m.content)}</div>`).join('');
}

function viewChat(shell, id) {
  const c = chatOf(id);
  if (!c) return viewList(shell);
  const sc = scOf(c.scenario);
  const lesson = c.lesson ? findLesson(c.lesson) : null;
  return shell('talk', `${sc?.emoji || ''} ${esc(sc?.title || 'Диалог')}`, `
    <div class="chat">
      <div class="scene">${esc(c.custom || sc.scene)}${c.goal ? `<div class="goal-line">🎯 ${esc(c.goal)}</div>` : ''}<div class="muted small">${sc.group ? '' : (c.gender === 'm' ? 'Парень' : 'Девушка') + ' · '}${MOOD_LABEL[c.mood] || ''} · ${sc.opening ? 'начинает собеседник' : 'начинаешь ты'}</div></div>
      <div id="msgs">${bubbles(sc.opening ? [{ role: 'assistant', content: sc.opening }, ...c.messages] : c.messages, sc.group)}</div>
      <div id="hint-box">${c.hint ? hintHTML(c.hint) : ''}</div>
      <div id="debrief-box">${c.debrief ? `<div class="card debrief">${md(c.debrief)}</div>` : ''}</div>
    </div>
    <div class="composer">
      <div class="tools">
        <button data-act="chat-hint" data-id="${c.id}">${ic('bulb')} Подсказка</button>
        <button data-act="chat-debrief" data-id="${c.id}">${ic('chart')} Разбор</button>
        <button data-act="chat-restart" data-id="${c.id}">${ic('refresh')} Заново</button>
      </div>
      <form data-form="chat" data-id="${c.id}" class="send-row">
        <textarea name="text" id="composer" rows="1" placeholder="${c.messages.length ? 'Твоя реплика…' : 'Твоя первая фраза…'}"></textarea>
        <button class="send" aria-label="Отправить">${ic('send')}</button>
      </form>
    </div>`, { back: lesson ? `#/lesson/${lesson.id}/2` : '#/talk' });
}

function hintHTML(text) {
  const chips = [...text.matchAll(/«([^»]{2,200})»/g)].map((m) => m[1]);
  return `<div class="card hint">${md(text)}${chips.length ? `<div class="chips">${chips.map((ch) => `<button class="chip" data-act="use-hint" data-t="${esc(ch)}">Вставить: ${esc(ch.length > 40 ? ch.slice(0, 40) + '…' : ch)}</button>`).join('')}</div>` : ''}</div>`;
}

function viewCoach(shell) {
  const starters = ['Помоги подготовиться к знакомству на мероприятии в эту субботу', 'Разбери мой реальный разговор — сейчас опишу', 'Мне страшно подходить прямо сейчас. Что сделать?', 'Придумай 5 открытий для кофейни', 'Меня проигнорировали — помоги пройти проверку реальности'];
  return shell('talk', 'Тренер', `
    <div class="chat">
      ${!state.settings.key ? noKey() : ''}
      ${state.coach.length ? '' : `<div class="scene">Я знаю твой курс и прогресс. Спрашивай о реальных ситуациях: подготовиться, разобрать, придумать фразы.</div>
        <div class="chips">${starters.map((s) => `<button class="chip" data-act="use-hint" data-t="${esc(s)}">${esc(s)}</button>`).join('')}</div>`}
      <div id="msgs">${bubbles(state.coach)}</div>
    </div>
    <div class="composer">
      ${state.coach.length ? `<div class="tools"><button data-act="coach-clear">${ic('x')} Очистить чат</button></div>` : ''}
      <form data-form="coach" class="send-row">
        <textarea name="text" id="composer" rows="1" placeholder="Напиши тренеру…"></textarea>
        <button class="send" aria-label="Отправить">${ic('send')}</button>
      </form>
    </div>`, { back: '#/talk' });
}

export function afterRender() {
  const m = document.getElementById('msgs');
  if (m) window.scrollTo(0, document.body.scrollHeight);
  const ta = document.getElementById('composer');
  if (ta) {
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
    ta.addEventListener('input', fit);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); ta.form.requestSubmit(); } });
  }
}

// ───── Вызовы Claude ─────
function transcript(c) {
  const sc = scOf(c.scenario);
  return `Сцена: ${c.custom || sc.scene}\n\n` + (sc.opening ? 'Собеседник: ' + sc.opening + '\n' : '') + c.messages.map((m) => (m.role === 'user' ? 'Пользователь: ' : 'Собеседник: ') + m.content).join('\n');
}
function addBubble(role, html) {
  const d = document.createElement('div');
  d.className = 'msg ' + (role === 'user' ? 'me' : 'them');
  d.innerHTML = html;
  document.getElementById('msgs').appendChild(d);
  window.scrollTo(0, document.body.scrollHeight);
  return d;
}
let busy = false;
function lock(on) {
  busy = on;
  document.querySelectorAll('.composer button, .composer textarea').forEach((x) => { x.disabled = on; });
}

async function sendRole(c, text) {
  c.messages.push({ role: 'user', content: text });
  addBubble('user', esc(text).replace(/\n/g, '<br>'));
  const out = addBubble('assistant', '<span class="typing">···</span>');
  lock(true);
  try {
    const sc = scOf(c.scenario);
    const reply = await ai.ask({
      key: state.settings.key, model: state.settings.model,
      system: ai.rolePrompt(sc, { gender: c.gender, mood: c.mood, custom: c.custom }),
      messages: sc.opening ? [{ role: 'user', content: '(Сцена начинается.)' }, { role: 'assistant', content: sc.opening }, ...c.messages] : c.messages, effort: 'low', maxTokens: 2000,
      onText: (t) => { out.innerHTML = md(t); window.scrollTo(0, document.body.scrollHeight); },
    });
    c.messages.push({ role: 'assistant', content: reply });
    c.ts = Date.now(); save();
    out.innerHTML = md(reply);
  } catch (e) {
    c.messages.pop();
    out.remove();
    document.querySelector('#msgs .msg.me:last-child')?.remove();
    const ta = document.getElementById('composer'); if (ta) ta.value = text;
    toast(ai.humanError(e));
  }
  lock(false);
  document.getElementById('composer')?.focus();
}

async function sendCoach(text) {
  state.coach.push({ role: 'user', content: text });
  document.querySelector('.chips')?.remove();
  document.querySelector('.scene')?.remove();
  addBubble('user', esc(text).replace(/\n/g, '<br>'));
  const out = addBubble('assistant', '<span class="typing">···</span>');
  lock(true);
  try {
    const reply = await ai.ask({
      key: state.settings.key, model: state.settings.model, system: ai.coachPrompt(coachContext()),
      messages: state.coach.slice(-30), effort: 'medium', maxTokens: 4000,
      onText: (t) => { out.innerHTML = md(t); window.scrollTo(0, document.body.scrollHeight); },
    });
    state.coach.push({ role: 'assistant', content: reply }); save();
  } catch (e) {
    state.coach.pop(); out.remove();
    document.querySelector('#msgs .msg.me:last-child')?.remove();
    const ta = document.getElementById('composer'); if (ta) ta.value = text;
    toast(ai.humanError(e));
  }
  lock(false);
}

function coachContext() {
  const m = currentModule(), l = nextLesson();
  const tot = Object.keys(COUNTERS).map((k) => `${COUNTERS[k].short}: ${state.log.filter((e) => e.k === k).reduce((a, e) => a + e.n, 0)}`).join(', ');
  const last = state.reviews[state.reviews.length - 1];
  return `Курс идёт ${Math.floor((new Date(today()) - new Date(state.started)) / 864e5) + 1}-й день. Текущий модуль: ${m ? m.n + ' «' + m.title + '»' : '—'}. Следующий урок: ${l ? l.id + ' «' + l.title + '»' : 'все доступные пройдены'}. Счётчики всего: ${tot}. ${last ? 'Последний вечерний разбор: ситуация — ' + (last.sit || '—') + '; страх ' + (last.fb || '?') + '→' + (last.fa || '?') + '; получилось — ' + (last.good || '—') + '.' : ''} Сферы: бизнес и партнёрства, дружба, свидания, публичность. Главные трудности: знакомиться и продолжать знакомство, держаться на равных, страх отказа.`;
}

registerActions({
  setup(el) { ui.setup[el.dataset.k] = el.dataset.v; render(); },
  'chat-start'(el) {
    const sc = scOf(el.dataset.sc), s = ui.setup || {};
    let custom = '';
    if (sc.custom) {
      custom = document.getElementById('custom')?.value.trim() || '';
      if (!custom) { toast('Опиши ситуацию'); return; }
    }
    const lesson = el.dataset.lesson ? findLesson(el.dataset.lesson) : null;
    const goal = lesson?.trainers.find((t) => t.type === 'ai' && t.scenario === sc.id)?.goal || '';
    const c = { id: uid(), scenario: sc.id, lesson: lesson?.id || '', goal, gender: s.gender || 'f', mood: sc.mood || s.mood || 'neutral', custom, messages: [], d: today(), ts: Date.now() };
    state.chats.push(c);
    if (state.chats.length > 60) state.chats.splice(0, state.chats.length - 60);
    save(); go('#/chat/' + c.id);
  },
  async 'chat-hint'(el) {
    if (busy) return;
    const c = chatOf(el.dataset.id); if (!c) return;
    const box = document.getElementById('hint-box');
    box.innerHTML = '<div class="card hint"><span class="typing">Подбираю варианты…</span></div>';
    window.scrollTo(0, document.body.scrollHeight);
    lock(true);
    try {
      const text = await ai.ask({
        key: state.settings.key, model: state.settings.model, system: ai.hintPrompt(scOf(c.scenario)?.focus), effort: 'low', maxTokens: 1500,
        messages: [{ role: 'user', content: transcript(c) + (c.messages.length ? '\n\nЧто сказать дальше?' : '\n\nРазговор ещё не начался. Как лучше начать?') }],
        onText: (t) => { box.innerHTML = `<div class="card hint">${md(t)}</div>`; },
      });
      c.hint = text; save();
      box.innerHTML = hintHTML(text);
    } catch (e) { box.innerHTML = ''; toast(ai.humanError(e)); }
    lock(false);
  },
  'use-hint'(el) {
    const ta = document.getElementById('composer'); if (!ta) return;
    ta.value = el.dataset.t; ta.focus(); ta.dispatchEvent(new Event('input'));
  },
  async 'chat-debrief'(el) {
    if (busy) return;
    const c = chatOf(el.dataset.id); if (!c) return;
    if (c.messages.filter((m) => m.role === 'user').length < 2) { toast('Сначала поговори хотя бы пару реплик'); return; }
    const box = document.getElementById('debrief-box');
    box.innerHTML = '<div class="card debrief"><span class="typing">Готовлю разбор…</span></div>';
    window.scrollTo(0, document.body.scrollHeight);
    lock(true);
    try {
      const text = await ai.ask({
        key: state.settings.key, model: state.settings.model, system: ai.debriefPrompt(c.goal, scOf(c.scenario)?.check), effort: 'medium', maxTokens: 4000,
        messages: [{ role: 'user', content: transcript(c) + '\n\nСделай разбор.' }],
        onText: (t) => { box.innerHTML = `<div class="card debrief">${md(t)}</div>`; },
      });
      c.debrief = text;
      const sc = text.match(/Оценка:\s*(\d+)/); if (sc) c.score = +sc[1];
      save();
      toast('Разбор готов');
    } catch (e) { box.innerHTML = ''; toast(ai.humanError(e)); }
    lock(false);
  },
  'chat-restart'(el) {
    const c = chatOf(el.dataset.id); if (!c) return;
    const n = { ...c, id: uid(), messages: [], hint: '', debrief: '', score: undefined, d: today(), ts: Date.now() };
    state.chats.push(n); save(); go('#/chat/' + n.id);
  },
  'coach-clear'(el) {
    if (!el.dataset.armed) { el.dataset.armed = 1; el.textContent = 'Точно очистить?'; return; }
    state.coach = []; save(); render();
  },
});

registerForms({
  chat(data, f) {
    const text = (data.text || '').trim();
    if (!text || busy) return;
    if (!state.settings.key) { toast('Добавь ключ API в настройках'); return; }
    const c = chatOf(f.dataset.id);
    f.reset(); document.getElementById('composer').style.height = '';
    document.getElementById('hint-box').innerHTML = '';
    if (c) { c.hint = ''; sendRole(c, text); }
  },
  coach(data, f) {
    const text = (data.text || '').trim();
    if (!text || busy) return;
    if (!state.settings.key) { toast('Добавь ключ API в настройках'); return; }
    f.reset(); document.getElementById('composer').style.height = '';
    sendCoach(text);
  },
});
