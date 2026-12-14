'use strict';
/* ---------- Данные ---------- */
const API = 'https://open.er-api.com/v6/latest/USD';
const STALE_MS = 7 * 24 * 3600 * 1000;
const CUR = {
  USD:['US','Доллар США'],EUR:['EU','Евро'],GBP:['GB','Британский фунт'],INR:['IN','Индийская рупия'],
  JPY:['JP','Японская иена'],CHF:['CH','Швейцарский франк'],AUD:['AU','Австралийский доллар'],
  CAD:['CA','Канадский доллар'],CNY:['CN','Китайский юань'],RUB:['RU','Российский рубль'],
  KGS:['KG','Киргизский сом'],KZT:['KZ','Казахстанский тенге'],UZS:['UZ','Узбекский сум'],
  TRY:['TR','Турецкая лира'],AED:['AE','Дирхам ОАЭ'],PLN:['PL','Польский злотый'],
  CZK:['CZ','Чешская крона'],SEK:['SE','Шведская крона'],NOK:['NO','Норвежская крона'],
  KRW:['KR','Южнокорейская вона'],BRL:['BR','Бразильский реал'],MXN:['MX','Мексиканское песо'],
  SGD:['SG','Сингапурский доллар'],HKD:['HK','Гонконгский доллар'],NZD:['NZ','Новозеландский доллар'],
  UAH:['UA','Украинская гривна'],GEL:['GE','Грузинский лари'],AMD:['AM','Армянский драм'],
  THB:['TH','Тайский бат'],ZAR:['ZA','Южноафриканский рэнд']
};
const POPULAR = ['USD','RUB','INR'];
const INTERVALS = {1:'Каждый час',6:'Каждые 6 часов',24:'Раз в сутки'};
const $ = s => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const state = {
  tab: 'convert',
  settings: Object.assign({ theme:'system', base:'USD', target:'INR', auto:true, interval:1, bg:true }, load('cc.settings', {})),
  cache: load('cc.cache', null),   // {rates, ts, prev}
  watch: load('cc.watch', [{from:'EUR',to:'USD'},{from:'GBP',to:'INR'},{from:'JPY',to:'KGS'}]),
  amount: 1000, from: null, to: null,
  status: 'loading', loading: false, ignoreStale: false
};
state.from = state.settings.base; state.to = state.settings.target;

/* ---------- Утилиты ---------- */
const fmt = (n, d = 2) => new Intl.NumberFormat('ru-RU', {minimumFractionDigits:d, maximumFractionDigits:d}).format(n);
const fmtRate = n => fmt(n, n < 1 ? 4 : 2);
const rate = (f, t, rates = state.cache?.rates) => rates && rates[f] && rates[t] ? rates[t] / rates[f] : null;
const change = (f, t) => {
  const now = rate(f, t), old = rate(f, t, state.cache?.prev);
  return now && old ? (now / old - 1) * 100 : null;
};
const ago = ts => {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  const h = Math.round(m / 60); if (h < 48) return `${h} ч назад`;
  return `${Math.round(h / 24)} дн. назад`;
};
const plural = (n, a) => a[n % 100 > 10 && n % 100 < 15 ? 2 : [2,0,1,1,1,2][Math.min(n % 10, 5)]];
const badge = c => `<span class="badge">${CUR[c]?.[0] || c.slice(0,2)}</span>`;
const toast = msg => { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2200); };
const ico = {
  chev:'<svg class="chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  swap:'<svg viewBox="0 0 24 24"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/></svg>',
  refresh:'<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  x:'<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

/* ---------- Тема ---------- */
function applyTheme() {
  const t = state.settings.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0b1220' : '#f3f6f9';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* ---------- API ---------- */
async function fetchRates(manual = false) {
  if (state.loading) return;
  state.loading = true; render();
  try {
    const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch(API, { signal: ctrl.signal }); clearTimeout(to);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.result !== 'success') throw new Error('API error');
    const prev = state.cache && state.cache.src !== data.time_last_update_unix ? state.cache.rates : state.cache?.prev;
    state.cache = { rates: data.rates, ts: Date.now(), src: data.time_last_update_unix, prev };
    save('cc.cache', state.cache);
    state.status = 'online'; state.ignoreStale = false;
    if (manual) toast('Курсы обновлены');
  } catch {
    state.status = state.cache ? 'offline' : 'error';
  } finally { state.loading = false; render(); }
}

/* ---------- Экраны ---------- */
function banner() {
  const c = state.cache;
  if (state.status === 'online' && c) return `<div class="banner ok"><i></i>Онлайн · Цены обновлены ${ago(c.ts)}</div>`;
  if (state.status === 'offline' && c) return `<div class="banner warn"><i></i>Офлайн · Отображаются сохранённые данные от ${ago(c.ts).replace(' назад','')}</div>`;
  return '';
}

function convertView() {
  const r = rate(state.from, state.to);
  const out = r == null ? '—' : fmt(state.amount * r);
  const ch = change(state.from, state.to);
  const cls = ch == null ? 'flat' : ch > 0.005 ? 'up' : ch < -0.005 ? 'down' : 'flat';
  const chTxt = ch == null ? '—' : `${ch > 0 ? '▲ +' : ch < 0 ? '▼ ' : ''}${fmt(ch)}%`;
  const rr = r == null ? '' : `1 ${state.from} = <b>${fmtRate(r)}</b> ${state.to}`;
  const inv = r ? fmtRate(1 / r) : '';
  const dn = CUR[state.from]?.[1] || state.from, tn = CUR[state.to]?.[1] || state.to;
  return `
  <div class="head"><h1>Конвертировать</h1>
    <button class="icon-btn ${state.loading ? 'spin' : ''}" id="refresh" aria-label="Обновить курсы">${ico.refresh}</button></div>
  ${banner()}
  <div style="height:16px"></div>
  <div class="label">Вы отправляете</div>
  <div class="box row">
    <button class="cur-btn" data-pick="from">${badge(state.from)}<span><b>${state.from}</b><small>${dn}</small></span>${ico.chev}</button>
    <div class="amount-wrap" style="flex:1"><input class="amount" id="amount" inputmode="decimal" aria-label="Сумма" value="${state.amountText ?? fmt(state.amount, 0).replace(/\s/g,'')}"></div>
  </div>
  <button class="swap" id="swap" aria-label="Поменять валюты">${ico.swap}</button>
  <div class="label" style="margin-top:20px">Получатель получает</div>
  <div class="box row">
    <button class="cur-btn" data-pick="to">${badge(state.to)}<span><b>${state.to}</b><small>${tn}</small></span>${ico.chev}</button>
    <output class="amount out" aria-label="Результат">${out}</output>
  </div>
  <div class="rate"><span>${rr}</span><small>${inv ? `1 ${state.to} = ${inv} ${state.from}` : ''}<br>${state.cache ? 'Обновлено ' + ago(state.cache.ts) : ''}</small></div>
  <div class="chips"><span class="chip ${cls}">${chTxt}</span><span class="chip flat">за последнее обновление</span></div>
  <div class="hint">Показан средний рыночный курс. Банки и обменники применяют собственную маржу.</div>`;
}

function watchView() {
  const n = state.watch.length;
  const head = `<div class="head"><h1>Список наблюдения</h1><button class="fab" id="addPair" aria-label="Добавить пару">${ico.plus}</button></div>`;
  if (!n) return head + `<div class="empty"><div class="ic"><svg viewBox="0 0 24 24"><path d="M3 17l5-5 4 4 8-9"/><path d="M3 21h18"/></svg></div>
    <h2>Пока нет пар</h2><p>Закрепляйте валютные пары, чтобы быстро отслеживать курсы. Ваш список сохраняется на устройстве.</p>
    <button class="btn primary" id="addPair2">${ico.plus.replace('<svg','<svg style="width:16px;height:16px;stroke:#fff;fill:none;stroke-width:2.4"')} Добавить свою первую пару</button></div>`;
  const rows = state.watch.map((p, i) => {
    const r = rate(p.from, p.to), ch = change(p.from, p.to);
    const cls = ch == null || Math.abs(ch) < .005 ? 'flat' : ch > 0 ? 'up' : 'down';
    return `<div class="pair">${badge(p.from)}<div class="t"><b>${p.from} → ${p.to}</b><small>${CUR[p.from]?.[1] || ''} · ${CUR[p.to]?.[1] || ''}</small></div>
      <div class="v"><strong>${r ? fmtRate(r) : '—'}</strong><span class="chip ${cls}">${ch == null ? '—' : (ch > 0 ? '+' : '') + fmt(ch) + '%'}</span></div>
      <button class="del" data-del="${i}" aria-label="Удалить пару">${ico.x.replace('<svg','<svg style="width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2"')}</button></div>`;
  }).join('');
  return head + `<p class="sub">${n} ${plural(n, ['пара','пары','пар'])} · Базовая сумма: 1 ед.</p>` + rows;
}

function settingsView() {
  const s = state.settings, c = state.cache;
  const sw = (k) => `<span class="switch ${s[k] ? 'on' : ''}"></span>`;
  return `
  <div class="head"><h1>Настройки</h1></div>
  <div class="group"><div class="label">Внешний вид</div><div class="card">
    <div class="item"><span>🎨</span>Тема</div>
    <div class="seg" role="group" aria-label="Тема">
      ${[['system','Системная'],['light','Светлая'],['dark','Тёмная']].map(([k,l]) => `<button data-theme="${k}" class="${s.theme === k ? 'on' : ''}">${l}</button>`).join('')}
    </div></div></div>
  <div class="group"><div class="label">Валюты</div><div class="card">
    <button class="item" data-pick="base">${badge(s.base)}<span>Базовая валюта по умолчанию</span><span class="val">${s.base}</span></button>
    <button class="item" data-pick="target">${badge(s.target)}<span>Цель по умолчанию</span><span class="val">${s.target}</span></button>
  </div></div>
  <div class="group"><div class="label">Данные и обновления</div><div class="card">
    <button class="item" data-toggle="auto"><span>🔄</span><span>Автоматическое обновление</span>${sw('auto')}</button>
    <button class="item" id="interval"><span>⏱</span><span>Интервал<small>${INTERVALS[s.interval]}</small></span><span class="val">Изменить</span></button>
    <button class="item" data-toggle="bg"><span>☁️</span><span>Фоновая синхронизация</span>${sw('bg')}</button>
    <div class="item"><span>🕒</span><span>Последнее обновление<small>${c ? new Date(c.ts).toLocaleString('ru-RU') : 'Нет данных'}</small></span></div>
    <button class="item" id="clear" style="color:var(--err)"><span>🗑</span><span>Очистить кэш<small>${c ? 'Сохранённые курсы будут удалены' : 'Кэш пуст'}</small></span></button>
  </div></div>`;
}

function errorView() {
  return `<div class="head"><h1>Конвертер валют</h1></div>
  <div class="banner err"><i></i>Нет подключения к интернету</div>
  <div class="center"><div class="ic">☁️</div><h2>Тарифы недоступны</h2>
  <p>Для загрузки курсов валют подключитесь к интернету. Кэшированных данных пока нет.</p>
  <button class="btn block" id="retry">Попробуйте ещё раз</button>
  <p style="font-size:11px">Для загрузки тарифов требуется Wi-Fi или мобильный интернет.</p></div>`;
}

function staleView() {
  const days = Math.floor((Date.now() - state.cache.ts) / 86400000);
  return `<div class="head"><h1>Конвертер валют</h1></div>
  <div class="banner warn" style="border-radius:var(--r-m)"><i></i>Показаны сохранённые курсы, которым ${days} ${plural(days, ['день','дня','дней'])}</div>
  <div class="center"><div class="ic">⚠️</div><h2>Тарифы могут быть устаревшими</h2>
  <p>Последнее обновление: ${new Date(state.cache.ts).toLocaleDateString('ru-RU')} — ${days} ${plural(days, ['день','дня','дней'])} назад. Курсы могли значительно измениться.</p>
  <div class="row" style="width:100%"><button class="btn block" id="useAnyway">Использовать в любом случае</button><button class="btn primary block" id="retry">Начать обновление</button></div></div>`;
}

/* ---------- Рендер ---------- */
function render() {
  const v = $('#view');
  const active = document.activeElement?.id, pos = document.activeElement?.selectionStart;
  const stale = state.status === 'offline' && state.cache && Date.now() - state.cache.ts > STALE_MS && !state.ignoreStale;
  let html;
  if (state.status === 'loading' && !state.cache) html = `<div class="center"><div class="ic">⏳</div><p>Загружаем курсы…</p></div>`;
  else if (state.status === 'error') html = errorView();
  else if (stale) html = staleView();
  else html = { convert: convertView, watch: watchView, settings: settingsView }[state.tab]();
  v.innerHTML = html;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  if (active === 'amount') { const a = $('#amount'); a.focus(); a.setSelectionRange(pos, pos); }
  bind();
}

function bind() {
  const on = (s, e, f) => document.querySelectorAll(s).forEach(el => el.addEventListener(e, f));
  on('#refresh,#retry', 'click', () => fetchRates(true));
  on('#useAnyway', 'click', () => { state.ignoreStale = true; render(); });
  on('#swap', 'click', () => { [state.from, state.to] = [state.to, state.from]; render(); });
  on('#amount', 'input', e => {
    const raw = e.target.value.replace(',', '.').replace(/[^\d.]/g, '');
    state.amountText = raw; state.amount = parseFloat(raw) || 0;
    document.querySelector('.amount.out').textContent = rate(state.from, state.to) == null ? '—' : fmt(state.amount * rate(state.from, state.to));
    e.target.value = raw;
  });
  on('[data-pick]', 'click', e => openPicker(e.currentTarget.dataset.pick));
  on('#addPair,#addPair2', 'click', addPair);
  on('[data-del]', 'click', e => { state.watch.splice(+e.currentTarget.dataset.del, 1); save('cc.watch', state.watch); render(); });
  on('[data-theme]', 'click', e => { state.settings.theme = e.currentTarget.dataset.theme; persist(); applyTheme(); render(); });
  on('[data-toggle]', 'click', e => { const k = e.currentTarget.dataset.toggle; state.settings[k] = !state.settings[k]; persist(); schedule(); render(); });
  on('#interval', 'click', () => {
    const keys = Object.keys(INTERVALS).map(Number); const i = keys.indexOf(state.settings.interval);
    state.settings.interval = keys[(i + 1) % keys.length]; persist(); schedule(); render();
  });
  on('#clear', 'click', () => { localStorage.removeItem('cc.cache'); state.cache = null; state.status = 'loading'; toast('Кэш очищен'); fetchRates(); });
}
const persist = () => save('cc.settings', state.settings);

/* ---------- Выбор валюты ---------- */
function openPicker(target, cb) {
  const sheet = $('#sheet');
  const current = target === 'from' ? state.from : target === 'to' ? state.to : target === 'base' ? state.settings.base : target === 'target' ? state.settings.target : null;
  sheet.hidden = false;
  sheet.innerHTML = `<div class="panel" role="dialog" aria-label="Выберите валюту">
    <div class="top"><h3>Выберите валюту</h3><button class="icon-btn" id="close" aria-label="Закрыть">${ico.x}</button></div>
    <input class="search" id="q" placeholder="Поиск валюты или страны" autocomplete="off">
    <div class="label" style="margin-top:14px">Недавно использованные</div>
    <div class="chips" style="margin:0 0 4px">${POPULAR.map(c => `<button class="chip up" data-c="${c}">${c}</button>`).join('')}</div>
    <div class="label" style="margin:12px 0 0">Все валюты</div>
    <div class="list" id="list"></div></div>`;
  const close = () => { sheet.hidden = true; sheet.innerHTML = ''; };
  const choose = c => {
    close();
    if (cb) return cb(c);
    if (target === 'from') state.from = c;
    else if (target === 'to') state.to = c;
    else if (target === 'base') { state.settings.base = c; state.from = c; persist(); }
    else if (target === 'target') { state.settings.target = c; state.to = c; persist(); }
    render();
  };
  const list = (q = '') => {
    q = q.trim().toLowerCase();
    const keys = Object.keys(CUR).filter(c => !q || c.toLowerCase().includes(q) || CUR[c][1].toLowerCase().includes(q));
    $('#list').innerHTML = keys.map(c => `<button class="opt" data-c="${c}">${badge(c)}<span><b>${c}</b><small>${CUR[c][1]}</small></span>${c === current ? '<span class="tick">✓</span>' : ''}</button>`).join('') || '<p class="sub" style="margin:20px 0">Ничего не найдено</p>';
    sheet.querySelectorAll('[data-c]').forEach(b => b.onclick = () => choose(b.dataset.c));
  };
  list();
  $('#q').oninput = e => list(e.target.value);
  $('#close').onclick = close;
  sheet.onclick = e => { if (e.target === sheet) close(); };
  sheet.querySelectorAll('.chip[data-c]').forEach(b => b.onclick = () => choose(b.dataset.c));
  $('#q').focus();
}

function addPair() {
  openPicker('', from => setTimeout(() => openPicker('', to => {
    if (from === to) return toast('Выберите разные валюты');
    if (state.watch.some(p => p.from === from && p.to === to)) return toast('Такая пара уже есть');
    state.watch.push({ from, to }); save('cc.watch', state.watch); render();
  }), 0));
}

/* ---------- Автообновление ---------- */
let timer;
function schedule() {
  clearInterval(timer);
  if (state.settings.auto) timer = setInterval(() => { if (!document.hidden || state.settings.bg) fetchRates(); }, state.settings.interval * 3600000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.settings.auto && state.cache && Date.now() - state.cache.ts > state.settings.interval * 3600000) fetchRates();
});
addEventListener('online', () => fetchRates());
addEventListener('offline', () => { if (state.cache) { state.status = 'offline'; render(); } });

/* ---------- Старт ---------- */
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { state.tab = b.dataset.tab; render(); $('#view').scrollTop = 0; }));
applyTheme();
if (state.cache) state.status = 'offline';
render(); schedule();
if (!state.cache || Date.now() - state.cache.ts > 5 * 60000 || navigator.onLine) fetchRates();
