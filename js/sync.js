// Синхронизация между устройствами со сквозным шифрованием.
// Код синхронизации живёт только на устройствах. Сервер хранит зашифрованный блок
// под хэшем кода и не может его прочитать.
import { SYNC_URL, SYNC_KEY } from './config.js';
import { state, replaceState } from './store.js';

const LS = 'mk_sync_v1';
let cfg = load();
let onChange = () => {};
let pushTimer = null;
let busy = false;

function load() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } }
function persist() { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch {} }

export const available = () => !!(SYNC_URL && SYNC_KEY);
export const enabled = () => available() && !!cfg.secret;
export const info = () => ({ ...cfg });
export function setListener(fn) { onChange = fn; }
let merged = false;
function status(s, msg) { window.__syncStatus = s; cfg.lastMsg = msg || ''; persist(); const m = merged; if (s !== 'busy') merged = false; onChange(s, m); }

// ── Код: 32 символа base32 (160 бит) ──
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newSecret() {
  const b = crypto.getRandomValues(new Uint8Array(20));
  let bits = '', out = '';
  b.forEach((x) => (bits += x.toString(2).padStart(8, '0')));
  for (let i = 0; i + 5 <= bits.length; i += 5) out += ALPH[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
export const pretty = (s) => s.match(/.{1,4}/g).join('-');
export const normalize = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Принимает и сам код, и целую ссылку подключения
export const parseCode = (s) => normalize(String(s || '').split('/sync/join/').pop());

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function boxId(secret) { return hex(await crypto.subtle.digest('SHA-256', enc.encode('mk-id:' + secret))); }
async function aesKey(secret) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('mk-sync-v1'), info: enc.encode('enc') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(secret, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct) });
}
async function open(secret, text) {
  const { iv, ct } = JSON.parse(text);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(secret), unb64(ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

async function rpc(fn, body) {
  const r = await fetch(`${SYNC_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SYNC_KEY, Authorization: `Bearer ${SYNC_KEY}` },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('Сервер синхронизации ответил ' + r.status);
  return r.json();
}

// ── Слияние состояний ──
const byKey = (arr, key) => new Map((arr || []).map((x) => [key(x), x]));
function unionBy(a, b, key, pick = (x, y) => ((y.ts || 0) > (x.ts || 0) ? y : x)) {
  const m = byKey(a, key);
  for (const y of b || []) { const k = key(y); m.set(k, m.has(k) ? pick(m.get(k), y) : y); }
  return [...m.values()];
}
const logKey = (e) => e.id || `${e.d}|${e.k}|${e.n}|${e.m}|${e.ts || ''}`;
export function merge(L, R) {
  const out = { ...L };
  const dead = new Set([...(L.deleted || []), ...(R.deleted || [])]);
  out.deleted = [...dead].slice(-2000);
  const alive = (x) => !dead.has(x.id || x.ts);
  out.started = [L.started, R.started].filter(Boolean).sort()[0];
  out.log = unionBy(L.log, R.log, logKey).filter((e) => !dead.has(logKey(e)));
  out.reviews = unionBy(L.reviews, R.reviews, (x) => x.ts).filter(alive);
  out.checks = unionBy(L.checks, R.checks, (x) => x.ts).filter(alive);
  out.chats = unionBy(L.chats, R.chats, (x) => x.id).filter(alive).sort((a, b) => a.ts - b.ts).slice(-60);
  out.myPhrases = unionBy(L.myPhrases, R.myPhrases, (x) => x.t).filter((x) => !dead.has('p:' + x.t));
  out.stories = unionBy(L.stories, R.stories, (x) => x.id, (x, y) => ((y.mt || 0) > (x.mt || 0) ? y : x)).filter(alive).sort((a, b) => a.ts - b.ts);
  out.modules = { ...R.modules, ...L.modules };
  for (const k of Object.keys(R.modules || {})) if (L.modules?.[k] && R.modules[k].opened < L.modules[k].opened) out.modules[k] = R.modules[k];
  out.lessons = { ...(R.lessons || {}) };
  for (const [id, l] of Object.entries(L.lessons || {})) {
    const r = out.lessons[id];
    if (!r) { out.lessons[id] = l; continue; }
    out.lessons[id] = {
      theory: l.theory || r.theory, quizDone: l.quizDone || r.quizDone,
      task: l.task === 'max' || r.task === 'max' ? 'max' : l.task || r.task,
      done: [l.done, r.done].filter(Boolean).sort()[0],
      trainers: Object.fromEntries([...new Set([...Object.keys(l.trainers || {}), ...Object.keys(r.trainers || {})])].map((k) => [k, !!(l.trainers?.[k] || r.trainers?.[k])])),
    };
  }
  out.daily = { ...(R.daily || {}) };
  for (const [d, v] of Object.entries(L.daily || {})) out.daily[d] = { ...(out.daily[d] || {}), ...Object.fromEntries(Object.entries(v).filter(([, x]) => x)) };
  out.tests = {};
  for (const k of new Set([...Object.keys(L.tests || {}), ...Object.keys(R.tests || {})])) {
    out.tests[k] = unionBy(L.tests?.[k], R.tests?.[k], (x) => x.d + JSON.stringify(x.v)).sort((a, b) => (a.d < b.d ? -1 : 1));
  }
  // Остальные разделы: побеждает более свежая правка
  const mod = { ...(R._mod || {}) };
  for (const [k, t] of Object.entries(L._mod || {})) if (!mod[k] || t >= mod[k]) mod[k] = t;
  for (const k of ['settings', 'anchor', 'cards', 'ladder', 'cost', 'answers', 'coach', 'rep']) {
    const lt = L._mod?.[k] || 0, rt = R._mod?.[k] || 0;
    out[k] = rt > lt ? R[k] : L[k];
  }
  out._mod = mod;
  return out;
}

// ── Основные операции ──
export async function pull() {
  if (!enabled() || busy) return;
  busy = true; status('busy');
  try {
    const id = await boxId(cfg.secret);
    const res = await rpc('mk_sync_get', { p_id: id });
    const row = Array.isArray(res) ? res[0] : res;
    if (row && row.data && row.rev > (cfg.rev || 0)) {
      const remote = await open(cfg.secret, row.data);
      replaceState(merge(state, remote));
      merged = true;
      cfg.rev = row.rev;
    }
    cfg.last = Date.now(); persist();
    busy = false;
    if (cfg.dirty || !row) { await push(true); return; }
    status('ok');
  } catch (e) {
    busy = false; status('err', e.message);
  }
}

export async function push(force) {
  if (!enabled()) return;
  if (busy && !force) { schedule(); return; }
  busy = true; status('busy');
  try {
    const id = await boxId(cfg.secret);
    const data = await seal(cfg.secret, state);
    const res = await rpc('mk_sync_put', { p_id: id, p_data: data, p_expected: cfg.rev || 0 });
    const r = Array.isArray(res) ? res[0] : res;
    if (r && r.ok) {
      cfg.rev = r.rev; cfg.dirty = false; cfg.last = Date.now(); persist();
      busy = false; status('ok');
    } else {
      // Кто-то успел записать раньше: подтягиваем, сливаем и пробуем снова
      busy = false; cfg.rev = Math.min(cfg.rev || 0, (r?.rev || 1) - 1); persist();
      await pull();
    }
  } catch (e) {
    busy = false; cfg.dirty = true; persist(); status('err', e.message);
  }
}

export function schedule() {
  if (!enabled()) return;
  cfg.dirty = true; persist();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => push(), 2500);
}

export async function enable(secret, { join } = {}) {
  const code = normalize(secret);
  if (join) {
    // При подключении данные на сервере уже должны быть: иначе в коде опечатка
    let res;
    try { res = await rpc('mk_sync_get', { p_id: await boxId(code) }); }
    catch { throw new Error('Нет связи с сервером синхронизации. Проверь интернет и попробуй ещё раз'); }
    if (!(Array.isArray(res) ? res[0] : res)) throw new Error('По этому коду нет данных. Проверь код на первом устройстве');
  }
  cfg = { secret: code, rev: 0, dirty: true };
  persist();
  await pull();
}
// Перезаписать данные на сервере текущими (после сброса или восстановления из копии)
export async function overwrite() {
  if (!enabled()) return;
  try {
    const id = await boxId(cfg.secret);
    const res = await rpc('mk_sync_get', { p_id: id });
    const row = Array.isArray(res) ? res[0] : res;
    cfg.rev = row ? row.rev : 0; persist();
    await push(true);
  } catch (e) { status('err', e.message); }
}
export function disable() { cfg = {}; persist(); status('off'); }

// Автосинхронизация при открытии и возвращении в приложение
export function start() {
  if (!available()) { window.__syncStatus = 'off'; return; }
  window.__syncStatus = enabled() ? (cfg.lastMsg ? 'err' : 'ok') : 'off';
  if (enabled()) pull();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); else if (cfg.dirty) push(); });
  window.addEventListener('online', () => pull());
}
