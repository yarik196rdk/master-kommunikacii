// Состояние приложения: localStorage на устройстве.
const KEY = 'mk_state_v1';

const DEFAULT = () => ({
  started: today(),
  settings: { key: '', model: 'claude-opus-5-5' },
  lessons: {},
  modules: { m0: { opened: today() } },
  log: [],
  reviews: [],
  checks: [],
  daily: {},
  tests: {},
  ladder: [],
  cost: { rows: [{ a: '', p: '' }, { a: '', p: '' }, { a: '', p: '' }], future: '' },
  anchor: { memory: '', word: '', gesture: '' },
  cards: ['', '', '', '', ''],
  myPhrases: [],
  stories: [],
  rep: {},
  answers: {},
  chats: [],
  coach: [],
  deleted: [],
  _mod: {},
});

export function today(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT();
    const s = JSON.parse(raw);
    return Object.assign(DEFAULT(), s);
  } catch (e) {
    return DEFAULT();
  }
}

// Разделы, где при синхронизации побеждает последняя правка
const LWW = ['settings', 'anchor', 'cards', 'ladder', 'cost', 'answers', 'coach', 'rep'];
let snaps = {};
const snap = () => { snaps = Object.fromEntries(LWW.map((k) => [k, JSON.stringify(state[k])])); };
snap();
let hook = null;
export function onSave(fn) { hook = fn; }

export function save(silent) {
  if (!silent) {
    const now = Date.now();
    for (const k of LWW) {
      const j = JSON.stringify(state[k]);
      if (j !== snaps[k]) { (state._mod ||= {})[k] = now; snaps[k] = j; }
    }
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    alert('Не удалось сохранить: память устройства переполнена. Удали старые диалоги в настройках.');
  }
  if (!silent && hook) hook();
}

export function replaceState(obj, silent = true) {
  state = Object.assign(DEFAULT(), obj);
  snap();
  save(silent);
}
export function tombstone(id) { (state.deleted ||= []).push(id); }

export function resetState() {
  const key = state.settings.key;
  const model = state.settings.model;
  state = DEFAULT();
  state.settings.key = key;
  state.settings.model = model;
  snap();
  save(true);
}

export function exportJSON() {
  const copy = JSON.parse(JSON.stringify(state));
  copy.settings.key = ''; // ключ не попадает в резервную копию
  return JSON.stringify(copy, null, 1);
}
