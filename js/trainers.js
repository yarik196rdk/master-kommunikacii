// Интерактивные тренажёры уроков.
import { SELFTESTS, LADDER_IDEAS, SIMS, NAME_PEOPLE, SCENARIOS } from './content.js';
import { state, save, today } from './store.js';
import { ui, esc, md, render, go, toast, lessonState, addCount, findLesson } from './app.js';

const key = (l, i) => `${l.id}:${i}`;
const ans = (l, i) => (state.answers[key(l, i)] ||= {});
const mark = (l, i) => { lessonState(l.id).trainers[i] = true; save(); };
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const itemsOf = (t) => t.multi || t.items || [{ s: t.template, sample: t.sample, blanks: t.blanks }];
const L = (el) => findLesson(el.dataset.l);
const I = (el) => +el.dataset.i;
const D = (l, i) => `data-l="${l.id}" data-i="${i}"`;

export function trainerDone(l, i) {
  const t = l.trainers[i];
  switch (t.type) {
    case 'ai': return state.chats.some((c) => c.lesson === l.id && c.debrief) || !!lessonState(l.id).trainers[i];
    case 'review': return state.reviews.length > 0;
    case 'anchor': return !!state.anchor.word;
    case 'cards': return state.cards.filter(Boolean).length >= 3;
    case 'selftest': return (state.tests[t.id] || []).length > 0;
    case 'ladder': return state.ladder.filter((x) => x.t).length >= 10;
    case 'cost': return state.cost.rows.some((r) => r.a && r.p);
    case 'thread': return threadDone(t, ans(l, i)) || !!lessonState(l.id).trainers?.[i];
    case 'link': return t.done === 'checks' ? state.checks.length > 0 : t.done === 'stories' ? state.stories.length > 0 : !!lessonState(l.id).trainers?.[i];
    default: return !!lessonState(l.id).trainers?.[i];
  }
}

export function renderTrainer(l, i, standalone) {
  const t = l.trainers[i];
  const A = ans(l, i);
  const intro = t.intro ? `<p class="muted">${esc(t.intro)}</p>` : '';
  switch (t.type) {
    case 'choose':
      return t.items.map((it, k) => {
        const a = A[k];
        return `<div class="card quiz"><div class="q">${esc(it.s)}</div>
          ${it.options.map((o, oi) => {
            const cls = a === undefined ? '' : o.ok ? 'right' : oi === a ? 'wrong' : 'dim';
            return `<button class="opt ${cls}" data-act="tr-choose" ${D(l, i)} data-k="${k}" data-o="${oi}" ${a !== undefined ? 'disabled' : ''}>${esc(o.t)}${a !== undefined ? `<small>${o.ok ? '✓ ' : '✗ '}${esc(o.why)}</small>` : ''}</button>`;
          }).join('')}</div>`;
      }).join('');

    case 'sort': {
      const done = Object.keys(A).length;
      const right = t.items.filter((it, k) => A[k] === it.c).length;
      const dlg = t.dialog ? `<div class="card dialog">${t.dialog.map(([who, x]) => `<p><b>${esc(who)}:</b> ${esc(x)}</p>`).join('')}</div>` : '';
      return `${intro}${dlg}${t.items.map((it, k) => {
        const a = A[k];
        return `<div class="sort-item ${a === undefined ? '' : a === it.c ? 'right' : 'wrong'}"><div>${esc(it.t)}</div>
          <div class="sort-btns">${t.columns.map((c, ci) => `<button class="${a === ci ? 'on' : ''}" data-act="tr-sort" ${D(l, i)} data-k="${k}" data-c="${ci}" ${a !== undefined ? 'disabled' : ''}>${esc(c)}</button>`).join('')}</div>
          ${a !== undefined && a !== it.c ? `<small>Правильно: ${esc(t.columns[it.c])}</small>` : ''}</div>`;
      }).join('')}${done === t.items.length ? `<div class="score">Верно ${right} из ${t.items.length}</div>` : ''}`;
    }

    case 'rewrite':
    case 'fill': {
      const items = itemsOf(t);
      const hasKey = !!state.settings.key;
      return `${intro}${items.map((it, k) => `
        <div class="card rw">
          ${it.from ? `<div class="from">«${esc(it.from)}»</div>` : `<div class="q">${esc(it.s)}</div>`}
          <textarea rows="3" data-ans="${key(l, i)}" data-k="${k}" placeholder="${it.from ? 'Твой вариант…' : 'Что скажешь?'}">${esc(A[k] || '')}</textarea>
          <div class="rw-btns">
            <button class="btn ghost small" data-act="tr-sample" ${D(l, i)} data-k="${k}">Пример</button>
            ${t.ai ? `<button class="btn ghost small" data-act="tr-check" ${D(l, i)} data-k="${k}" ${hasKey ? '' : 'disabled title="Нужен ключ API"'}>Проверить с Claude</button>` : ''}
            <button class="btn ghost small" data-act="tr-save-phrase" ${D(l, i)} data-k="${k}">В мои фразы</button>
          </div>
          ${A['s' + k] ? `<div class="sample">Пример: ${esc(it.sample)}</div>` : ''}
          <div class="ai-out" id="ai-${l.id.replace('.', '_')}-${i}-${k}">${A['ai' + k] ? md(A['ai' + k]) : ''}</div>
        </div>`).join('')}
        <button class="btn primary small" data-act="tr-mark" ${D(l, i)}>Готово</button>`;
    }

    case 'order': {
      const u = (ui['ord' + key(l, i)] ||= { p: 0, deck: shuffle(t.steps.map((s, k) => k)) });
      if (lessonState(l.id).trainers[i] && u.p === 0) u.p = t.steps.length;
      const placed = t.steps.slice(0, u.p);
      return `<p class="muted">Нажимай шаги по порядку.</p>
        <ol class="placed">${placed.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        ${u.p < t.steps.length ? `<div class="deck">${u.deck.filter((k) => k >= u.p).map((k) => `<button class="chip" data-act="tr-order" ${D(l, i)} data-k="${k}">${esc(t.steps[k])}</button>`).join('')}</div>`
          : `<div class="score">Собрано! <button class="link" data-act="tr-order-reset" ${D(l, i)}>Ещё раз</button></div>`}`;
    }

    case 'quick': {
      const u = (ui['q' + key(l, i)] ||= { k: -1 });
      if (u.k < 0) return `<p class="muted">${t.intro ? esc(t.intro) + ` ${t.prompts.length} вопросов, на каждый — ${t.seconds} секунд.` : `${t.prompts.length} шаблонных вопросов. На каждый — ${t.seconds} секунд, чтобы написать живой ответ: ответ + деталь + вопрос обратно.`}</p>
        <button class="btn primary small" data-act="tr-quick" ${D(l, i)} data-k="0">Начать</button>
        ${A.list ? `<p class="muted small">Прошлые ответы сохранены ниже.</p>${quickList(l, i, A)}` : ''}`;
      if (u.k >= t.prompts.length) return `<div class="score">Готово!</div>${quickList(l, i, A)}<button class="btn ghost small" data-act="tr-quick" ${D(l, i)} data-k="0">Пройти ещё раз</button>`;
      return `<div class="card quick"><div class="kicker">${u.k + 1} / ${t.prompts.length}</div><div class="big">«${esc(t.prompts[u.k])}»</div>
        <div class="timer" id="qtimer">${t.seconds}</div>
        <textarea rows="3" id="qans" placeholder="${esc(t.ph || 'Ответ + деталь + вопрос обратно')}">${esc((A.list || [])[u.k] || '')}</textarea>
        <button class="btn primary small" data-act="tr-quick" ${D(l, i)} data-k="${u.k + 1}">Дальше</button></div>`;
    }

    case 'timer':
      if (t.mode === 'eye') return `${intro}<div class="cam-wrap"><video id="cam" playsinline muted autoplay></video><div class="timer big-timer" id="ttimer">${fmt(t.seconds)}</div></div>
        <button class="btn primary small" data-act="tr-eye" ${D(l, i)}>Включить камеру и таймер</button>
        <button class="btn ghost small" data-act="tr-mark" ${D(l, i)}>Сделал со своей камерой</button>`;
      return `${intro}<div class="card presence"><div class="timer big-timer" id="ttimer">${fmt(t.seconds)}</div><div id="tfocus" class="muted">${t.steps ? 'Сядь удобно. Подсказки будут меняться сами — просто следуй им.' : 'Сядь удобно. Фокус будет меняться каждые 20 секунд: звуки → дыхание → пальцы ног.'}</div>
        <button class="btn primary small" data-act="tr-timer" ${D(l, i)}>Старт</button></div>`;

    case 'checklist':
      return `${intro}${t.items.map((it, k) => `<label class="check"><input type="checkbox" data-act="tr-check-item" ${D(l, i)} data-k="${k}" ${A[k] ? 'checked' : ''}><span>${esc(it)}</span></label>`).join('')}`;

    case 'selftest': {
      const T = SELFTESTS[t.id];
      const prev = state.tests[t.id] || [];
      const last = prev[prev.length - 1];
      return `${intro}<form class="form" data-form="selftest" ${D(l, i)}>
        ${T.items.map((it, k) => {
          const v = last ? last.v[k] : Math.round(T.max / 2);
          return `<label class="range"><span>${esc(it)} <b id="rv-${t.id}-${k}">${v}</b></span><input type="range" name="v${k}" min="0" max="${T.max}" step="${T.step || 1}" value="${v}" oninput="document.getElementById('rv-${t.id}-${k}').textContent=this.value"></label>`;
        }).join('')}
        <button class="btn primary small">${last ? 'Сохранить новый замер' : 'Сохранить'}</button>
        ${last ? `<p class="muted small">Последний замер: ${last.d}. Средний балл ${avg(last.v)}.</p>` : ''}
      </form>`;
    }

    case 'cost': {
      const c = state.cost;
      return `<p class="muted">Чего ты избегаешь из-за страха — и какую цену за это платишь?</p>
        <form class="form" data-form="cost">
        ${c.rows.map((r, k) => `<div class="pair"><input name="a${k}" placeholder="Избегаю: например, знакомиться на мероприятиях" value="${esc(r.a)}"><input name="p${k}" placeholder="Цена: например, круг общения не растёт" value="${esc(r.p)}"></div>`).join('')}
        <label><span>Что будет через 10 лет, если ничего не менять?</span><textarea name="future" rows="2">${esc(c.future)}</textarea></label>
        <button class="btn primary small">Сохранить</button></form>`;
    }

    case 'ladder': {
      const rows = state.ladder.length ? state.ladder : Array.from({ length: 20 }, () => ({ t: '', f: 50 }));
      while (rows.length < 20) rows.push({ t: '', f: 50 });
      return `<p class="muted">20 ситуаций от лёгких до самых страшных. Оцени страх 0–100. Начинаешь с тех, где 40–60.</p>
        <button class="btn ghost small" data-act="tr-ladder-ideas">Подставить идеи</button>
        <form class="form ladder" data-form="ladder">
        ${rows.map((r, k) => `<div class="lrow"><input name="t${k}" placeholder="Ступень ${k + 1}" value="${esc(r.t)}"><input type="range" name="f${k}" min="0" max="100" step="5" value="${r.f}" oninput="this.nextElementSibling.textContent=this.value"><b>${r.f}</b></div>`).join('')}
        <button class="btn primary small">Сохранить лестницу</button></form>`;
    }

    case 'review':
      return `<p class="muted">Ситуация → страх до/после → факт и катастрофизация → прогноз и реальность → депозит.</p>
        <button class="btn primary small" data-act="tr-review" data-l="${l.id}">Заполнить разбор</button>`;

    case 'anchor': {
      const a = state.anchor;
      return `<ol class="steps-list"><li>Вспомни момент, когда ты был на высоте в общении. Детали: где, кто, звуки, ощущения.</li><li>Выбери слово («Понеслась», «Я справлюсь») и жест (сжать кулак, щелчок пальцами).</li><li>На пике воспоминания — слово и жест. Повтори 5 раз.</li></ol>
        <form class="form" data-form="anchor" ${D(l, i)} data-back="${standalone ? '#/tool/anchor' : ''}">
          <label><span>Воспоминание</span><textarea name="memory" rows="3">${esc(a.memory)}</textarea></label>
          <label><span>Слово</span><input name="word" value="${esc(a.word)}" placeholder="Понеслась"></label>
          <label><span>Жест</span><input name="gesture" value="${esc(a.gesture)}" placeholder="Сжать кулак"></label>
          <button class="btn primary small">Сохранить якорь</button></form>`;
    }

    case 'cards':
      return `<p class="muted">5 лучших моментов лёгкого общения. Перечитывай перед выходом (П. Кинг).</p>
        <form class="form" data-form="cards">${state.cards.map((c, k) => `<label><span>Карточка ${k + 1}</span><textarea name="c${k}" rows="2" placeholder="Когда, где, что было хорошего">${esc(c)}</textarea></label>`).join('')}
        <button class="btn primary small">Сохранить карточки</button></form>`;

    case 'thread': return renderThread(l, i, A, intro);
    case 'builder': return renderBuilder(l, i, A, intro);
    case 'link': return `${intro}<a class="btn primary small" href="${t.href}">${esc(t.btn)}</a>`;
    case 'names': return renderNames(l, i);
    case 'sim': return renderSim(l, i);

    case 'ai': {
      const sc = SCENARIOS.find((s) => s.id === t.scenario);
      const chats = state.chats.filter((c) => c.lesson === l.id);
      return `<div class="card ai-card"><div class="big">${sc.emoji} ${esc(sc.title)}</div><p class="muted">${esc(sc.scene)}</p><p><b>Цель:</b> ${esc(t.goal)}</p>
        ${state.settings.key ? `<a class="btn primary small" href="#/talk/${sc.id}/${l.id}">Начать диалог</a>` : `<a class="btn ghost small" href="#/settings">Подключи ключ API в настройках</a>`}
        ${chats.length ? `<p class="muted small">Диалогов по уроку: ${chats.length}, с разбором: ${chats.filter((c) => c.debrief).length}. <a href="#/chat/${chats[chats.length - 1].id}">Открыть последний</a></p>` : ''}
        ${!state.settings.key ? `<button class="link small" data-act="tr-mark" ${D(l, i)}>Пропустить пока</button>` : ''}</div>`;
    }
  }
  return '';
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const avg = (v) => (v.reduce((a, b) => a + +b, 0) / v.length).toFixed(1);
function quickList(l, i, A) {
  const t = l.trainers[i];
  return `<div class="list">${t.prompts.map((p, k) => (A.list || [])[k] ? `<div class="row"><div><small>«${esc(p)}»</small><div>${esc(A.list[k])}</div></div><button class="x" data-act="tr-quick-save" ${D(l, i)} data-k="${k}" title="В мои фразы">＋</button></div>` : '').join('')}</div>`;
}

// ───── Нить разговора: найти зацепки и выбрать продолжение ─────
function renderThread(l, i, A, intro) {
  return `${intro || '<p class="muted">Отметь все зацепки во фразе собеседника, проверь, а потом выбери лучшее продолжение.</p>'}${l.trainers[i].items.map((it, k) => {
    const chips = [...it.hooks, ...(it.extra || [])].sort((a, b) => a.localeCompare(b, 'ru'));
    const sel = A['h' + k] || [];
    const checked = !!A['c' + k];
    const o = A['o' + k];
    return `<div class="card quiz thread"><div class="q">«${esc(it.s)}»</div>
      <div class="deck">${chips.map((c) => {
        const on = sel.includes(c), hook = it.hooks.includes(c);
        const cls = checked ? (hook ? (on ? 'right' : 'miss') : (on ? 'wrong' : 'dim')) : on ? 'on' : '';
        return `<button class="chip ${cls}" data-act="tr-hook" ${D(l, i)} data-k="${k}" data-v="${esc(c)}" ${checked ? 'disabled' : ''}>${esc(c)}</button>`;
      }).join('')}</div>
      ${!checked ? `<button class="btn ghost small" data-act="tr-hook-check" ${D(l, i)} data-k="${k}">Проверить зацепки</button>`
        : `<p class="why">Зацепки: ${it.hooks.map(esc).join(' · ')}.${it.note ? ' ' + esc(it.note) : ''}</p>
        ${(it.options || []).map((op, oi) => {
          const cls = o === undefined ? '' : op.ok ? 'right' : oi === o ? 'wrong' : 'dim';
          return `<button class="opt ${cls}" data-act="tr-thread-pick" ${D(l, i)} data-k="${k}" data-o="${oi}" ${o !== undefined ? 'disabled' : ''}>${esc(op.t)}${o !== undefined ? `<small>${op.ok ? '✓ ' : '✗ '}${esc(op.why)}</small>` : ''}</button>`;
        }).join('')}`}
    </div>`;
  }).join('')}`;
}
const threadDone = (t, A) => t.items.every((it, k) => A['c' + k] && (!it.options || A['o' + k] !== undefined));

// ───── Конструктор: поля → собранный текст ─────
function builderText(t, A) {
  const v = t.fields.map((_, k) => (A[k] || '').trim());
  return t.tpl ? t.tpl.replace(/\{(\d+)\}/g, (_, n) => v[+n] || '…') : v.filter(Boolean).join('\n');
}
function renderBuilder(l, i, A, intro) {
  const t = l.trainers[i];
  const hasKey = !!state.settings.key;
  const id = `ai-${l.id.replace('.', '_')}-${i}-b`;
  const save = t.bank === 'stories' ? (t.split ? 'Каждую строку — в банк историй' : 'В банк историй') : t.bank === 'phrases' ? 'В мои фразы' : '';
  return `${intro}<div class="card rw builder">
    ${t.fields.map((f, k) => `<label><span>${esc(f.l)}</span><textarea rows="${f.rows || 2}" data-ans="${key(l, i)}" data-k="${k}" placeholder="${esc(f.ph || '')}">${esc(A[k] || '')}</textarea>
      ${A.sample && f.s ? `<div class="sample">Пример: ${esc(f.s)}</div>` : ''}</label>`).join('')}
    <div class="rw-btns">
      ${t.fields.some((f) => f.s) ? `<button class="btn ghost small" data-act="tr-b-sample" ${D(l, i)}>Пример</button>` : ''}
      <button class="btn primary small" data-act="tr-b-build" ${D(l, i)}>${t.tpl ? 'Собрать' : 'Готово'}</button>
      ${t.ai ? `<button class="btn ghost small" data-act="tr-b-check" ${D(l, i)} ${hasKey ? '' : 'disabled title="Нужен ключ API"'}>Проверить с Claude</button>` : ''}
      ${save ? `<button class="btn ghost small" data-act="tr-b-save" ${D(l, i)}>${save}</button>` : ''}
    </div>
    ${A.built && t.tpl ? `<div class="example">${esc(builderText(t, A))}</div>` : ''}
    <div class="ai-out" id="${id}">${A.ai ? md(A.ai) : ''}</div>
  </div>`;
}

// ───── Запомни имена ─────
function renderNames(l, i) {
  const u = (ui['n' + key(l, i)] ||= { phase: 'intro' });
  if (u.phase === 'intro') return `<p class="muted">Покажу 5 человек с именами и деталями. 30 секунд, чтобы запомнить. Совет Гейбора: свяжи имя с яркой чертой.</p><button class="btn primary small" data-act="tr-names" ${D(l, i)} data-v="show">Начать</button>`;
  if (u.phase === 'show') return `<div class="people">${u.people.map((p) => `<div class="person"><span>${p.e}</span><b>${p.name}</b><small>${p.d}</small></div>`).join('')}</div>
    <div class="timer" id="ntimer">30</div><button class="btn primary small" data-act="tr-names" ${D(l, i)} data-v="quiz">Запомнил</button>`;
  if (u.phase === 'quiz') {
    const p = u.people[u.k];
    return `<div class="card quiz"><div class="kicker">${u.k + 1} / ${u.people.length} · верно ${u.score}</div><div class="person big-person"><span>${p.e}</span><small>${p.d}</small></div>
      ${u.opts.map((n) => `<button class="opt ${u.pick ? (n === p.name ? 'right' : n === u.pick ? 'wrong' : 'dim') : ''}" data-act="tr-names-pick" ${D(l, i)} data-v="${n}" ${u.pick ? 'disabled' : ''}>${n}</button>`).join('')}
      ${u.pick ? `<button class="btn primary small" data-act="tr-names" ${D(l, i)} data-v="next">Дальше</button>` : ''}</div>`;
  }
  return `<div class="score">Запомнил ${u.score} из ${u.people.length}</div><button class="btn ghost small" data-act="tr-names" ${D(l, i)} data-v="show">Ещё раз</button>`;
}

// ───── Симулятор ─────
function renderSim(l, i) {
  const S = SIMS[l.trainers[i].id];
  const u = (ui['s' + key(l, i)] ||= { node: null, int: 0, pos: 0, log: [] });
  if (!u.node) return `<p class="muted">${esc(S.intro)}</p><p class="muted small">Выбирай реплики. ${esc(S.hint || 'Шкалы: интерес собеседников и твоя позиция (снизу ↔ на равных).')}</p><button class="btn primary small" data-act="tr-sim" ${D(l, i)} data-go="${S.start}">Начать</button>`;
  const n = S.nodes[u.node];
  const [m1, m2] = S.meters || ['Интерес', 'Позиция'];
  const meters = `<div class="meters"><div><small>${m1}</small><div class="bar"><i style="width:${Math.max(5, Math.min(100, 50 + u.int * 10))}%"></i></div></div><div><small>${m2}</small><div class="bar"><i style="width:${Math.max(5, Math.min(100, 50 + u.pos * 10))}%"></i></div></div></div>`;
  const last = u.log[u.log.length - 1];
  if (n.end) return `${meters}<div class="card"><div class="big">Финал</div><p>${esc(n.t)}</p></div>
    <h3>Разбор ходов</h3><ol class="sim-log">${u.log.map((x) => `<li><b>${esc(x.t)}</b><br><small>${esc(x.why)}</small></li>`).join('')}</ol>
    <button class="btn ghost small" data-act="tr-sim" ${D(l, i)} data-go="${S.start}" data-reset="1">Пройти ещё раз</button>`;
  return `${meters}${last ? `<div class="sim-why">${esc(last.why)}</div>` : ''}<div class="card"><p>${esc(n.t)}</p>
    ${n.o.map((o, k) => `<button class="opt" data-act="tr-sim-pick" ${D(l, i)} data-k="${k}">${esc(o.t)}</button>`).join('')}</div>`;
}

// ───── Действия ─────
export const trainerActions = {
  'tr-choose'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i);
    A[+el.dataset.k] = +el.dataset.o;
    if (t.items.every((_, k) => A[k] !== undefined)) mark(l, i);
    save(); render();
  },
  'tr-sort'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i);
    A[+el.dataset.k] = +el.dataset.c;
    if (t.items.every((_, k) => A[k] !== undefined)) mark(l, i);
    save(); render();
  },
  'tr-sample'(el) { const l = L(el), i = I(el); ans(l, i)['s' + el.dataset.k] = true; save(); render(); },
  'tr-mark'(el) { mark(L(el), I(el)); toast('Отмечено'); render(); },
  'tr-save-phrase'(el) {
    const l = L(el), i = I(el), A = ans(l, i), k = el.dataset.k;
    const text = A[k] || itemsOf(l.trainers[i])[k].sample;
    if (!text) return;
    state.myPhrases.unshift({ t: text, d: today() }); save(); toast('Добавлено в «Мои фразы»');
  },
  async 'tr-check'(el) {
    const l = L(el), i = I(el), k = +el.dataset.k, A = ans(l, i), t = l.trainers[i];
    const it = itemsOf(t)[k];
    if (!(A[k] || '').trim()) { toast('Сначала напиши свой вариант'); return; }
    const out = document.getElementById(`ai-${l.id.replace('.', '_')}-${i}-${k}`);
    out.innerHTML = '<p class="muted">Claude думает…</p>'; el.disabled = true;
    const ai = await import('./ai.js');
    try {
      const task = it.from ? `Задание: переписать фразу «${it.from}» лучше (урок «${l.title}»).` : `Задание (урок «${l.title}»): ${it.s}`;
      const text = await ai.ask({
        key: state.settings.key, model: state.settings.model, system: ai.checkPrompt(), maxTokens: 1500,
        messages: [{ role: 'user', content: `${task}\nПример хорошего ответа из курса: ${it.sample}\nОтвет пользователя: ${A[k]}` }],
        onText: (x) => { out.innerHTML = md(x); },
      });
      A['ai' + k] = text; save();
    } catch (e) { out.innerHTML = `<p class="err">${esc(ai.humanError(e))}</p>`; }
    el.disabled = false;
  },
  'tr-order'(el) {
    const l = L(el), i = I(el), u = ui['ord' + key(l, i)], k = +el.dataset.k;
    if (k === u.p) { u.p++; if (u.p === l.trainers[i].steps.length) mark(l, i); render(); }
    else { el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400); }
  },
  'tr-order-reset'(el) { const l = L(el), i = I(el); ui['ord' + key(l, i)] = { p: 0, deck: shuffle(l.trainers[i].steps.map((s, k) => k)), reset: true }; lessonState(l.id).trainers[i] = false; render(); },
  'tr-quick'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i), u = ui['q' + key(l, i)];
    const ta = document.getElementById('qans');
    if (ta && u.k >= 0 && u.k < t.prompts.length) { (A.list ||= [])[u.k] = ta.value.trim(); save(); }
    clearInterval(ui.qiv);
    u.k = +el.dataset.k;
    if (u.k >= t.prompts.length) mark(l, i);
    render();
    if (u.k < t.prompts.length) {
      let left = t.seconds;
      ui.qiv = setInterval(() => {
        const tm = document.getElementById('qtimer'); if (!tm) return clearInterval(ui.qiv);
        left--; tm.textContent = left > 0 ? left : 'Время! Допиши мысль и жми «Дальше»';
        if (left <= 0) { tm.classList.add('over'); clearInterval(ui.qiv); }
      }, 1000);
      setTimeout(() => document.getElementById('qans')?.focus(), 50);
    }
  },
  'tr-quick-save'(el) { const A = ans(L(el), I(el)); state.myPhrases.unshift({ t: A.list[+el.dataset.k], d: today() }); save(); toast('Добавлено в «Мои фразы»'); },
  'tr-timer'(el) {
    const l = L(el), i = I(el), t = l.trainers[i];
    el.disabled = true;
    const focus = t.steps || ['🎧 Слушай звуки вокруг — близкие и далёкие.', '🌬 Следи за дыханием: вдох… выдох…', '🦶 Почувствуй пальцы ног. Мысль улетела — мягко вернись.'];
    const per = t.seconds / focus.length;
    let left = t.seconds;
    const f = document.getElementById('tfocus'); f.textContent = focus[0];
    const iv = setInterval(() => {
      const tm = document.getElementById('ttimer'); if (!tm) return clearInterval(iv);
      left--; tm.textContent = fmt(left);
      document.getElementById('tfocus').textContent = focus[Math.min(focus.length - 1, Math.floor((t.seconds - left) / per))];
      if (left <= 0) { clearInterval(iv); tm.textContent = '✓'; document.getElementById('tfocus').textContent = t.end || 'Отлично. Так же — «я здесь?» — в разговоре.'; mark(l, i); }
    }, 1000);
  },
  async 'tr-eye'(el) {
    const l = L(el), i = I(el), t = l.trainers[i];
    const v = document.getElementById('cam');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      v.srcObject = stream; v.classList.add('on');
    } catch (e) {
      toast('Камера недоступна — открой обычную камеру и смотри в объектив');
    }
    el.disabled = true;
    let left = t.seconds;
    const iv = setInterval(() => {
      const tm = document.getElementById('ttimer');
      if (!tm) { clearInterval(iv); stream?.getTracks().forEach((x) => x.stop()); return; }
      left--; tm.textContent = fmt(left);
      if (left <= 0) { clearInterval(iv); stream?.getTracks().forEach((x) => x.stop()); tm.textContent = '✓'; mark(l, i); toast('2 минуты выдержал 💪'); }
    }, 1000);
  },
  'tr-hook'(el) {
    const A = ans(L(el), I(el)), k = el.dataset.k, v = el.dataset.v;
    const s = (A['h' + k] ||= []);
    const j = s.indexOf(v); if (j >= 0) s.splice(j, 1); else s.push(v);
    save(); render();
  },
  'tr-hook-check'(el) {
    const l = L(el), i = I(el), A = ans(l, i);
    A['c' + el.dataset.k] = true;
    if (threadDone(l.trainers[i], A)) mark(l, i);
    save(); render();
  },
  'tr-thread-pick'(el) {
    const l = L(el), i = I(el), A = ans(l, i);
    A['o' + el.dataset.k] = +el.dataset.o;
    if (threadDone(l.trainers[i], A)) mark(l, i);
    save(); render();
  },
  'tr-b-sample'(el) { const A = ans(L(el), I(el)); A.sample = !A.sample; save(); render(); },
  'tr-b-build'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i);
    const need = t.need ?? t.fields.length;
    if (t.fields.filter((_, k) => (A[k] || '').trim()).length < need) { toast(need === t.fields.length ? 'Заполни все поля' : `Заполни хотя бы ${need} поля`); return; }
    A.built = true; mark(l, i); save(); render();
  },
  'tr-b-save'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i);
    const text = builderText(t, A).trim();
    if (!text) { toast('Сначала заполни поля'); return; }
    if (t.bank === 'phrases') { state.myPhrases.unshift({ t: text, d: today() }); toast('Добавлено в «Мои фразы»'); }
    else {
      const items = t.split ? t.fields.flatMap((_, k) => (A[k] || '').split('\n').map((x) => x.replace(/^[-•\d.)\s]+/, '').trim()).filter(Boolean).map((x) => ({ title: x, text: '' })))
        : [{ title: (t.tpl ? text : (A[0] || '').trim().split('\n')[0]).slice(0, 80) || t.title, text }];
      const have = new Set(state.stories.map((s) => s.title));
      let n = 0;
      for (const it of items) if (!have.has(it.title)) { state.stories.push({ id: Math.random().toString(36).slice(2, 10), ts: Date.now() + n, mt: Date.now(), d: today(), told: 0, ...it }); n++; }
      toast(n ? `В банке историй +${n}` : 'Это уже есть в банке историй');
    }
    mark(l, i); save(); render();
  },
  async 'tr-b-check'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i);
    if (!t.fields.some((_, k) => (A[k] || '').trim())) { toast('Сначала заполни поля'); return; }
    const out = document.getElementById(`ai-${l.id.replace('.', '_')}-${i}-b`);
    out.innerHTML = '<p class="muted">Claude думает…</p>'; el.disabled = true;
    const ai = await import('./ai.js');
    try {
      const filled = t.fields.map((f, k) => `${f.l}: ${(A[k] || '—').trim()}`).join('\n');
      const text = await ai.ask({
        key: state.settings.key, model: state.settings.model, system: ai.checkPrompt(), maxTokens: 2000,
        messages: [{ role: 'user', content: `Упражнение «${t.title}» (урок ${l.id} «${l.title}»). ${t.intro || ''}\n${t.check ? 'На что смотреть: ' + t.check + '\n' : ''}\nОтвет пользователя:\n${filled}${t.tpl ? '\n\nСобранный текст: ' + builderText(t, A) : ''}` }],
        onText: (x) => { out.innerHTML = md(x); },
      });
      A.ai = text; save();
    } catch (e) { out.innerHTML = `<p class="err">${esc(ai.humanError(e))}</p>`; }
    el.disabled = false;
  },
  'tr-check-item'(el) {
    const l = L(el), i = I(el), t = l.trainers[i], A = ans(l, i);
    A[+el.dataset.k] = el.checked;
    if (t.items.filter((_, k) => A[k]).length >= (t.need || t.items.length) && !lessonState(l.id).trainers[i]) {
      mark(l, i);
      if (t.counter && !A.counted) { A.counted = true; addCount(t.counter, 1); toast('+1 ' + (t.counter === 'videos' ? 'видео' : '')); }
      save(); render(); return;
    }
    save();
  },
  'tr-ladder-ideas'() {
    const ideas = [...LADDER_IDEAS];
    const rows = state.ladder.length ? state.ladder : Array.from({ length: 20 }, () => ({ t: '', f: 50 }));
    rows.forEach((r, k) => { if (!r.t && ideas.length) { r.t = ideas.shift(); r.f = Math.min(95, 10 + k * 5); } });
    state.ladder = rows; save(); render();
  },
  'tr-review'(el) { ui.returnTo = `#/lesson/${el.dataset.l}/2`; go('#/review'); },
  'tr-names'(el) {
    const l = L(el), i = I(el), u = ui['n' + key(l, i)], v = el.dataset.v;
    clearInterval(ui.niv);
    if (v === 'show') {
      Object.assign(u, { phase: 'show', people: shuffle(NAME_PEOPLE).slice(0, 5), k: 0, score: 0 });
      render();
      let left = 30;
      ui.niv = setInterval(() => {
        const tm = document.getElementById('ntimer'); if (!tm) return clearInterval(ui.niv);
        left--; tm.textContent = left;
        if (left <= 0) { clearInterval(ui.niv); trainerActions['tr-names']({ dataset: { l: l.id, i, v: 'quiz' } }); }
      }, 1000);
      return;
    }
    if (v === 'quiz') { u.phase = 'quiz'; u.k = 0; u.order = shuffle(u.people); u.people = u.order; }
    if (v === 'next') { u.k++; }
    u.pick = null;
    if (u.k >= u.people.length) { u.phase = 'result'; mark(l, i); }
    else u.opts = shuffle(u.people.map((p) => p.name));
    render();
  },
  'tr-names-pick'(el) {
    const l = L(el), i = I(el), u = ui['n' + key(l, i)];
    u.pick = el.dataset.v; if (u.pick === u.people[u.k].name) u.score++;
    render();
  },
  'tr-sim'(el) {
    const l = L(el), i = I(el);
    ui['s' + key(l, i)] = { node: el.dataset.go, int: 0, pos: 0, log: [] };
    render();
  },
  'tr-sim-pick'(el) {
    const l = L(el), i = I(el), S = SIMS[l.trainers[i].id], u = ui['s' + key(l, i)];
    const o = S.nodes[u.node].o[+el.dataset.k];
    u.int += o.i; u.pos += o.p; u.log.push({ t: o.t, why: o.why }); u.node = o.go;
    if (S.nodes[u.node].end) mark(l, i);
    render();
  },
};

// Сохранение текста в rewrite/fill без перерисовки
document.addEventListener('input', (e) => {
  const ta = e.target.closest('textarea[data-ans]');
  if (!ta) return;
  (state.answers[ta.dataset.ans] ||= {})[ta.dataset.k] = ta.value;
  clearTimeout(ui.saveT); ui.saveT = setTimeout(save, 400);
});

export const trainerForms = {
  selftest(data, f) {
    const l = findLesson(f.dataset.l), t = l.trainers[+f.dataset.i];
    const v = SELFTESTS[t.id].items.map((_, k) => +data['v' + k]);
    (state.tests[t.id] ||= []).push({ d: today(), v }); save(); toast('Замер сохранён'); render();
  },
  cost(data) {
    state.cost = { rows: [0, 1, 2].map((k) => ({ a: data['a' + k] || '', p: data['p' + k] || '' })), future: data.future || '' };
    save(); toast('Сохранено'); render();
  },
  ladder(data) {
    state.ladder = Array.from({ length: 20 }, (_, k) => ({ t: (data['t' + k] || '').trim(), f: +data['f' + k] }));
    save(); toast('Лестница сохранена'); render();
  },
  anchor(data, f) {
    state.anchor = { memory: data.memory || '', word: (data.word || '').trim(), gesture: (data.gesture || '').trim() };
    save(); toast('Якорь сохранён');
    if (f.dataset.back) go(f.dataset.back); else render();
  },
  cards(data) {
    state.cards = [0, 1, 2, 3, 4].map((k) => data['c' + k] || ''); save(); toast('Карточки сохранены'); render();
  },
};
