'use strict';
/* 旅の窓: 電波がなくても動く。外へ読みに行くのは天気と為替、同期だけ。記録はこのiPhoneの中（IndexedDB）に残り、ログインすると3人で送り合う（sync.js）。 */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const md = s => { const [y, m, d] = s.split('-').map(Number); return `${m}月${d}日（${'日月火水木金土'[new Date(y, m - 1, d).getDay()]}）`; };
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const cny = n => '¥' + (+n).toLocaleString('ja-JP', { maximumFractionDigits: 2 });
const yen = n => Math.round(n * rate()).toLocaleString('ja-JP') + '円';
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/* ---------- 保存 ---------- */
let db;
const openDB = () => new Promise((ok, ng) => {
  const r = indexedDB.open('tabimado', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('records', { keyPath: 'id' }); d.createObjectStore('photos', { keyPath: 'id' }); d.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
});
// iPhoneはアプリを裏に回すと保存場所とのつながりを切ることがある。切れていたら1回だけつなぎ直す
let dbre = null;
const reopen = () => dbre ||= openDB().then(d => { db = d; }).finally(() => { dbre = null; });
const tx = (store, mode, fn) => tx1(store, mode, fn).catch(e => { if (!e || !['InvalidStateError', 'UnknownError', 'AbortError'].includes(e.name) || !/connection|clos|lost|server/i.test(e.message || '')) throw e; return reopen().then(() => tx1(store, mode, fn)); });
const tx1 = (store, mode, fn) => new Promise((ok, ng) => {
  const t = db.transaction(store, mode); const q = fn(t.objectStore(store));
  t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ng(t.error || new Error('保存できませんでした'));
});
const put = (s, v, k) => tx(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k));
const get = (s, k) => tx(s, 'readonly', o => o.get(k));
const all = s => tx(s, 'readonly', o => o.getAll());
const del = (s, k) => tx(s, 'readwrite', o => o.delete(k));

/* ---------- 状態。本人が入れたもの(U)は data.json と別に持ち、更新しても消さない ---------- */
let D, R = [];
let U = { edits: {}, items: [], places: [], bookings: [], notes: {}, checks: {}, days: {}, rate: null, pnotes: {}, net: {}, ats: {} };
const S = { tab: 'today', day: null, city: '', type: '', pday: '', show: '', view: 'list', me: null, wcat: '食べる', word: null, rec: 'all', rday: null };
const saveU = () => { changed(); return put('kv', U, 'user').catch(fail); };
const fail = e => { console.error(e); toast('保存できませんでした。iPhoneの空き容量を確かめてください。'); };
// 為替: 自分で入れた値 → 自動で取った値 → 最初から入っている値
const rateNow = () => U.rate && +U.rate.jpy ? { ...U.rate, src: '自分で入れた値' } : U.net && U.net.fx && +U.net.fx.jpy ? { ...U.net.fx, src: '自動で取った市場の値。カードの請求はこれより少し高くなる' } : D.rate;
const rate = () => +rateNow().jpy;
const setDays = () => { D.days = D.days.map(d => ({ ...d, ...U.days[d.date] })); };
const live = l => l.filter(x => !x.deleted);
const byId = (base, mine) => { const m = new Map(base.map(x => [x.id, x])); mine.forEach(x => m.set(x.id, x)); return live([...m.values()]); };
// はじめから入っている行き先を消したときは { id, hid, deleted } だけを残す。記録と予定に出ている名前は消さない
const places = () => byId(D.places, U.places.filter(x => !x.hid || x.deleted));
// 地図にいつも出す目印。宿は公開するファイルに書かず、受け取った予定ファイルの中の mark: 'hotel' から出す
const marks = () => [...places().filter(p => p.mark === 'hotel'), ...D.marks];
const place = id => places().find(p => p.id === id) || D.marks.find(p => p.id === id) || D.places.find(p => p.id === id) || U.places.find(p => p.id === id && p.ja);
const gonePlaces = () => U.places.filter(x => x.deleted && place(x.id));
const bookings = () => byId(D.bookings, U.bookings);
const recs = () => live(R).sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at));
// 先に渡した予定ファイルの「番地 未確認」は、住所が分かったので出さない
const fixAura = x => x.place === 'aura' && x.tag === '番地 未確認' ? { ...x, tag: '', note: x.note === '番地を確かめてから行く。同じ富民路に气剧もある' ? '富民路271-2号。同じ271号に气剧もある' : x.note } : x;
function plan(day, gone) {
  let l = byId(D.plan, U.items).map((x, i) => ({ pos: (i + 1) * 1000, ...x, ...U.edits[x.id] })).map(fixAura)
    .filter(x => (gone || !x.off) && (!day || x.day === day)).sort((a, b) => a.pos - b.pos);
  // 組み直した工程(kt は作った時刻)がある日は、それより前にカードから足した予定と、前の工程の残りを出さない。同期の順番やアプリの版に左右されない
  const kt = {}; l.forEach(x => { if (+x.kt && !x.off) kt[x.day] = Math.max(kt[x.day] || 0, +x.kt); });
  l = l.filter(x => { const t = kt[x.day]; if (!t || +x.kt === t) return true; if (/^s\d\w$/.test(x.id)) return false; return !(x.place && madeAt(x.id) < t); });
  // 時刻の順。時刻のない予定は、それより前に置いた予定のあとに残す
  const at = {}; l.forEach(x => { const m = at[x.day] || ''; x.tk = hasTime(x) ? t24(x.time) : m; if (x.tk > m) at[x.day] = x.tk; });
  if (gone) l = l.filter(x => x.off);
  return l.sort((a, b) => a.day.localeCompare(b.day) || a.tk.localeCompare(b.tk));
}
const madeAt = id => parseInt(String(id).slice(1, 9), 36) || 0;
const hasTime = x => /^\d\d?:\d\d$/.test(x.time || '');
const edit = (id, o) => { U.edits[id] = { ...U.edits[id], ...o }; return saveU(); };
const info = it => { const p = it.place && place(it.place); return { ja: it.title || (p && p.ja) || '', zh: it.zh || (p && p.zh) || '', addr: it.addr || (p && p.addr) || '', p }; };

/* ---------- 窓の柄 ---------- */
const ICE = 'M-2.9 -3.5L11.7 2.3L12.3 9.1L-2.2 14.1L-6.9 0.3ZM57.1 -3.5L71.7 2.3L72.3 9.1L57.8 14.1L53.1 0.3ZM-2.2 14.1L12.3 9.1L16.1 14.3L9.3 26.6L0.8 29.4L-3 27.4L-3.9 18.1ZM57.8 14.1L72.3 9.1L76.1 14.3L69.3 26.6L60.8 29.4L57 27.4L56.1 18.1ZM0.8 29.4L9.3 26.6L14.7 30.2L15.5 45.7L3.3 42.7ZM60.8 29.4L69.3 26.6L74.7 30.2L75.5 45.7L63.3 42.7ZM11.7 62.3L-2.9 56.5L-2.6 49.7L3.3 42.7L15.5 45.7L17.4 47.1L14.3 59.3ZM71.7 62.3L57.1 56.5L57.4 49.7L63.3 42.7L75.5 45.7L77.4 47.1L74.3 59.3ZM11.7 2.3L-2.9 -3.5L-2.6 -10.3L3.3 -17.3L15.5 -14.3L17.4 -12.9L14.3 -0.7ZM12.3 9.1L11.7 2.3L14.3 -0.7L28.8 1.5L30.7 13.6L26.9 15.9L16.1 14.3ZM12.3 69.1L11.7 62.3L14.3 59.3L28.8 61.5L30.7 73.6L26.9 75.9L16.1 74.3ZM9.3 26.6L16.1 14.3L26.9 15.9L26.7 31.2L14.7 30.2ZM15.5 45.7L14.7 30.2L26.7 31.2L28.8 34.2L27.9 42.7L26.4 44.8L17.4 47.1ZM14.3 59.3L17.4 47.1L26.4 44.8L31.8 55.7L28.8 61.5ZM14.3 -0.7L17.4 -12.9L26.4 -15.2L31.8 -4.3L28.8 1.5ZM36.7 14.1L30.7 13.6L28.8 1.5L31.8 -4.3L41 -3.5L46.3 1.4L40.5 11.6ZM36.7 74.1L30.7 73.6L28.8 61.5L31.8 55.7L41 56.5L46.3 61.4L40.5 71.6ZM26.9 15.9L30.7 13.6L36.7 14.1L44 29.1L28.8 34.2L26.7 31.2ZM43.1 44.4L27.9 42.7L28.8 34.2L44 29.1L47 30.4L45.5 42.9ZM41 56.5L31.8 55.7L26.4 44.8L27.9 42.7L43.1 44.4ZM53.1 0.3L57.8 14.1L56.1 18.1L40.5 11.6L46.3 1.4ZM53.1 60.3L57.8 74.1L56.1 78.1L40.5 71.6L46.3 61.4ZM56.1 18.1L57 27.4L47 30.4L44 29.1L36.7 14.1L40.5 11.6ZM57 27.4L60.8 29.4L63.3 42.7L57.4 49.7L45.5 42.9L47 30.4ZM-3 27.4L0.8 29.4L3.3 42.7L-2.6 49.7L-14.5 42.9L-13 30.4ZM57.4 49.7L57.1 56.5L53.1 60.3L46.3 61.4L41 56.5L43.1 44.4L45.5 42.9ZM57.4 -10.3L57.1 -3.5L53.1 0.3L46.3 1.4L41 -3.5L43.1 -15.6L45.5 -17.1Z';
const TILE = {
  ice: [60, `<path d="${ICE}"/>`],
  begonia: [40, '<path d="M20 4a8 8 0 0 1 8 8a8 8 0 0 1 0 16a8 8 0 0 1-16 0a8 8 0 0 1 0-16a8 8 0 0 1 8-8Z"/><circle cx="20" cy="20" r="3.5"/><path d="M20 0v4M20 36v4M0 20h4M36 20h4M0 0l12 12M40 0L28 12M0 40l12-12M40 40L28 28"/>'],
  brick: [36, '<path d="M0 0h36M0 12h36M0 24h36M9 0v12M27 12v12M9 24v12M0 36h36"/>'],
  deco: [40, [0, 40].map(x => [18, 12, 6].map(r => `<path d="M${x - r} 20a${r} ${r} 0 0 1 ${2 * r} 0"/>`).join('')).join('') + [18, 12, 6].map(r => `<path d="M${20 - r} 40a${r} ${r} 0 0 1 ${2 * r} 0"/>`).join('') + '<path d="M0 20h40M0 40h40"/>'],
  moon: [44, '<circle cx="22" cy="22" r="17"/><circle cx="22" cy="22" r="8"/><path d="M22 5v9M22 30v9M5 22h9M30 22h9M10 10l6.300 6.300M34 10l-6.300 6.300M10 34l6.300-6.300M34 34l-6.300-6.300"/>']
};
const FRAME = {
  ice: 'M30 4H70L96 30V70L70 96H30L4 70V30Z',
  begonia: 'M50 4a23 23 0 0 1 23 23a23 23 0 0 1 0 46a23 23 0 0 1-46 0a23 23 0 0 1 0-46a23 23 0 0 1 23-23Z',
  brick: 'M14 96V44a36 36 0 0 1 72 0V96Z',
  deco: 'M10 96V40H22V24H34V10H66V24H78V40H90V96Z',
  moon: 'M50 4a46 46 0 1 1 0 92a46 46 0 1 1 0-92Z'
};
let wn = 0;
function win(d, cls = '') {
  const id = 'w' + ++wn, [n, art] = TILE[d.win], line = d.ink === '#ffffff' ? '#ffffff' : '#10231f';
  return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true"><defs><pattern id="${id}" width="${n}" height="${n}" patternUnits="userSpaceOnUse"><g fill="none" stroke="${line}" stroke-width="2.200" stroke-linecap="round">${art}</g></pattern></defs><path d="${FRAME[d.win]}" fill="${d.color}"/><path d="${FRAME[d.win]}" fill="url(#${id})" stroke="${line}" stroke-width="6" stroke-linejoin="round"/></svg>`;
}

/* ---------- 地図。中国ではAppleマップを主に使う ---------- */
const dest = x => [x.zh, x.addr].filter(Boolean).join(' ');
const mapGo = (x, mode) => `https://maps.apple.com/directions?destination=${enc(dest(x))}&mode=${mode}`;
const mapFind = x => `https://maps.apple.com/search?query=${enc([x.zh || x.addr, x.p ? { 蘇州: '苏州', 上海: '上海' }[x.p.city] || '' : ''].join(' ').trim())}`;
const cityOf = x => /苏州/.test(dest(x)) ? '苏州' : '上海';
// 百度地図（アプリが入っているときだけ開く）。番地まで分かるときは住所、なければ店の名前で探す
const baiduGo = x => `baidumap://map/direction?origin=${enc('我的位置')}&destination=${enc(x.addr || x.zh)}&region=${enc(cityOf(x))}&mode=transit&src=ios.tabimado.web`;
// 歩く道順。番地があれば住所、なければ位置、位置もなければ名前で渡す
const baiduWalk = (x, at) => { const to = at && !/\d/.test(x.addr || '') ? enc(`name:${x.zh || x.ja}|latlng:${at[0]},${at[1]}`) + '&coord_type=wgs84' : enc(x.addr || x.zh || ''); return to && `baidumap://map/direction?origin=${enc('我的位置')}&destination=${to}&region=${enc(cityOf(x))}&mode=walking&src=ios.tabimado.web`; };
const baiduFind = x => `baidumap://map/place/search?query=${enc(x.zh || x.addr)}&region=${enc(cityOf(x))}&src=ios.tabimado.web`;
const amap = p => p && p.lng ? `https://uri.amap.com/marker?position=${p.lng},${p.lat}&name=${enc(p.zh)}&coordinate=wgs84&callnative=1` : '';
const goBtns = x => `<div class="stack"><b>Appleマップ</b><div class="two"><a class="btn go" href="${esc(mapGo(x, 'transit'))}">電車で行く</a><a class="btn go" href="${esc(mapGo(x, 'walking'))}">歩いて行く</a></div><div class="two"><a class="btn go2" href="${esc(mapGo(x, 'driving'))}">車で行く</a><a class="btn go2" href="${esc(mapFind(x))}">地図で見る</a></div><b>百度地図</b><div class="two"><a class="btn go2" href="${esc(baiduWalk(x, x.p && posOf(x.p)?.at))}">歩いて行く</a><a class="btn go2" href="${esc(baiduGo(x))}">電車で行く</a></div><a class="btn go2" href="${esc(baiduFind(x))}">名前で探す</a>${amap(x.p) ? `<a class="btn go2" href="${esc(amap(x.p))}">高徳地図で開く（予備）</a>` : ''}<button class="btn" data-a="copy" data-v="${esc(x.zh || x.addr)}">中国語の名前をコピー</button></div>`;

/* ---------- 画面 ---------- */
const ICON = {
  today: '<rect class="f" x="3.500" y="5" width="17" height="15" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  places: '<path class="f" d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21Z"/><circle cx="12" cy="9.500" r="2.600"/>',
  words: '<path class="f" d="M4 5h16v11h-8l-5 4v-4H4Z"/><path d="M8 9h8M8 12h5"/>',
  record: '<path class="f" d="M3.500 8h4l1.500-2.500h6L16.500 8h4v11h-17Z"/><circle cx="12" cy="13" r="3.500"/>',
  ready: '<path d="M4 7l1.500 1.500L8 6M4 13l1.500 1.500L8 12M4 19l1.500 1.500L8 18M12 7.500h8M12 13.500h8M12 19.500h8"/>'
};
const TABS = [['today', '今日'], ['places', '行き先'], ['words', 'ことば'], ['record', '記録'], ['ready', '準備']];
const chips = (act, list, cur) => `<div class="chips">${list.map(([v, l]) => `<button class="chip" data-a="${act}" data-v="${esc(v)}" aria-pressed="${v === cur}">${esc(l)}</button>`).join('')}</div>`;
// 画面の上に固定する1段
const headRow = h => `<div class="hrow">${h}</div>`;
const dayOf = s => D.days.find(d => d.date === s);

// 横に並ぶボタンは、押して描き直しても横の位置を保つ。はじめて出すときは、選んでいるものが見える所まで寄せる
const SX = {}, SV = {};
const rowKey = e => e.querySelector('[data-a]')?.dataset.a;
const keepX = root => root.querySelectorAll('.chips').forEach(e => { SX[rowKey(e)] = e.scrollLeft; });
const backX = root => root.querySelectorAll('.chips').forEach(e => { const k = rowKey(e), on = e.querySelector('[aria-pressed=true]'); if (k in SX) e.scrollLeft = SX[k]; const v = on?.dataset.v, moved = !(k in SX) || SV[k] !== v; SV[k] = v; if (on && moved && (on.offsetLeft < e.scrollLeft || on.offsetLeft + on.offsetWidth > e.scrollLeft + e.clientWidth)) e.scrollLeft = on.offsetLeft - 60; });
// ひとつ前の画面。タブ、日、一覧と地図、記録の見せ方が変わったときに覚える
const HIS = []; let shown0 = null, backing = false;
const viewKey = () => [S.tab, S.tab === 'today' ? S.day : S.tab === 'places' ? S.view : S.tab === 'record' ? S.rec + S.rday : ''].join('|');
const snapS = () => Object.fromEntries(['tab', 'day', 'view', 'city', 'type', 'pday', 'show', 'wcat', 'word', 'rec', 'rday'].map(k => [k, S[k]]));
function render(keep) {
  const k0 = viewKey(); if (shown0 && shown0.k !== k0 && !backing) { HIS.push({ ...shown0, y: $('#main').scrollTop }); if (HIS.length > 40) HIS.shift(); }
  shown0 = { k: k0, s: snapS() };
  const m = $('#main'), y = m.scrollTop, low = keep && S.tab === 'record' && m.scrollHeight - m.clientHeight - y < 60 && y > 0;
  const d = dayOf(S.day) || D.days[0], st = document.documentElement.style;
  st.setProperty('--day', d.color); st.setProperty('--dayink', d.ink); st.setProperty('--tint', d.tint);
  $('#bar').innerHTML = `${S.update ? '<div class="up"><b>新しい版があります</b><button class="btn small" data-a="update">入れ替える</button></div>' : ''}${standalone || viewer() ? '' : '<div class="warn"><span><b>記録はホーム画面のアプリで入れてください。</b>共有ボタンから「ホーム画面に追加」を選び、そのアイコンから開きます。ここで入れた記録は、そちらに移りません。</span></div>'}<div class="top"></div>`;
  keepX(m); m.innerHTML = VIEW[S.tab](d); backX(m);
  // 書きかけの欄は作り直さない。音声入力の途中でも切れない
  const qw = 'record' + viewer(); if (S.tab === 'record' && $('#qt') && S.qw === qw) qtop(); else { $('#foot').innerHTML = (FOOT[S.tab] || (() => ''))(d); if (S.tab === 'record') { S.qw = qw; qtop(); qgrow(); } }
  $('#nav').innerHTML = TABS.map(([k, l]) => `<button data-a="tab" data-v="${k}"${k === S.tab ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>${l}</button>`).join('');
  m.scrollTop = S.end || low ? 1e9 : keep ? y : 0; S.end = false; m.classList.toggle('fix', S.tab === 'places' && S.view === 'map'); fillPhotos(); mapInit(); shipBar(); document.body.classList.toggle('viewer', viewer()); if (S.tab === 'record' && rollN() && !prepared) prepare().catch(() => {});
}

const VIEW = {
  today(d) {
    const l = plan(d.date), isToday = d.date === today(), next = l.find(x => !x.done);
    const left = Math.round((new Date(D.days[0].date) - new Date(today())) / 864e5);
    let when = '';
    if (next && isToday && /^\d/.test(next.time || '')) {
      const [h, mi] = next.time.split(':'), n = new Date(), diff = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, mi) - n) / 6e4);
      when = diff < 0 ? '時刻を過ぎています' : diff < 60 ? `${diff}分後` : `${Math.floor(diff / 60)}時間${diff % 60 ? diff % 60 + '分' : ''}後`;
    }
    const ni = next && info(next);
    return `<div class="hero">${win(d, 'big')}<div class="c">${esc(d.city)}${isToday ? '　今日' : left > 0 && d === D.days[0] ? `　あと${left}日` : ''}</div><h1>${md(d.date)}</h1><div class="towns">${townsOf(d)}</div><div class="days">${D.days.map(x => `<button data-a="day" data-v="${x.date}" aria-label="${md(x.date)}"${x === d ? ' aria-current="date"' : ''}>${win(x)}<span>${+x.date.slice(8)}日</span></button>`).join('')}</div></div>${wxLine(d)}
${next ? `<section class="next"><div class="row"><span class="tag now">つぎ</span><b>${when}</b></div><div class="t">${next.time ? `<b>${esc(next.time)}</b>` : ''}<h2>${esc(ni.ja)}${honBtn(next)}</h2></div>${next.note ? `<p class="sub">${esc(next.note)}</p>` : ''}${ni.addr || ni.zh ? `<div class="two"><button class="btn go" data-a="go" data-v="${next.id}">ここへ行く</button><button class="btn" data-a="addr" data-v="${next.id}">住所を見せる</button></div>` : ''}</section>` : `<section class="next"><h2>${l.length ? 'この日の予定はすべて済みました' : 'この日の予定はまだありません'}</h2><p>${l.length ? 'おつかれさまでした。' : '下の「＋」か、「行き先」のカードから足せます。'}</p></section>`}
${l.length ? `<div class="pad row" style="justify-content:space-between"><h2>この日の順番</h2><span class="row" style="gap:8px"><button class="btn small ed" data-a="ptidy" aria-pressed="${!!S.ptidy}">${S.ptidy ? '終わる' : '整理'}</button>${l.some(itemAt) ? '<button class="btn small go2" data-a="dmap">地図</button>' : ''}</span></div>${S.ptidy ? '<p class="pad sub ed" style="padding-top:0">行かなかった予定を消せます。写真と記録は消えません。</p>' : ''}<ol>${l.map((x, i) => `<li>${legLine(l, i)}<div class="${S.ptidy ? 'tidy' : ''}">${S.ptidy && !viewer() ? `<button data-a="itemdel" data-v="${x.id}" aria-label="${esc(info(x).ja)}を予定から消す">消す</button>` : ''}<button class="item${x.done ? ' done' : ''}" data-a="item" data-v="${x.id}"><span class="n">${x.done ? '✓' : i + 1}</span><span>${esc(x.time || '')}</span><strong>${esc(info(x).ja)}</strong>${x.done ? '<span class="sub">済み</span>' : x === next ? '<span class="tag now">つぎ</span>' : x.tag ? `<span class="tag un">${esc(x.tag)}</span>` : '<span></span>'}${honBtn(x)}</button></div></li>`).join('')}</ol>` : ''}
${plan(d.date, true).length ? `<div class="pad ed"><button class="lnk" data-a="itemgone">消した予定（${plan(d.date, true).length}）</button></div>` : ''}
${d.rain ? `<div class="pad"><h2>雨の日、疲れた日は</h2><p>${esc(d.rain)}</p><button class="btn small" data-a="rainy" style="margin-top:10px">屋内の行き先を見る</button></div>` : ''}`;
  },
  places() {
    const l = shown(), uniq = k => [...new Set(places().map(p => p[k]).filter(Boolean))].map(v => [v, v]);
    const seg = `<div class="seg">${[['list', '一覧'], ['map', '地図']].map(([v, t]) => `<button data-a="view" data-v="${v}" aria-pressed="${v === S.view}">${t}</button>`).join('')}</div>`;
    const cities = chips('city', [['', 'すべての街'], ...uniq('city')], S.city), top = headRow(seg + cities), types = chips('type', [['', 'すべての種類'], ...uniq('type')], S.type);
    const rest = `${chips('pday', [['', 'いつでも'], ...D.days.map(d => [d.date, +d.date.slice(8) + '日'])], S.pday)}${chips('show', [['', 'すべて'], ...Object.entries(SHOW)], S.show)}`;
    if (S.view === 'map') return `<div class="mapv">${top}${types}${S.pday || S.show ? `<div class="fl">絞り込み中: ${[S.pday && md(S.pday), S.show && SHOW[S.show]].filter(Boolean).join('、')}<button data-a="unfilter">やめる</button></div>` : ''}<div class="mapbox"><canvas id="map" role="img" aria-label="行き先の地図"></canvas><div class="mapb"><button data-a="mzoom" data-v="1.6" aria-label="大きくする">＋</button><button data-a="mzoom" data-v="0.625" aria-label="小さくする">－</button><button data-a="mall">全部</button>${S.me ? '<button data-a="mnear">近く</button>' : ''}</div><div id="mapcard"></div><small class="osm">© OpenStreetMap contributors, Overture Maps</small></div></div>`;
    return `${top}${Object.keys(HON).length ? `<div class="honl"><span>町を知る</span>${honTown('city-shanghai')}${honTown('city-suzhou')}</div>` : ''}${later2().length ? `<div class="pad ed" style="padding-bottom:0"><button class="btn small chkb" data-a="chk">あとで確認する行き先（${later2().length}）</button></div>` : ''}${types}${rest}${S.me ? `<div class="near">${legend()}<p class="sub">${!far() ? '現在地から近い順。まっすぐの距離なので、歩く道のりはもっと長くなります。' : 'いまは旅先から離れているので、色は付きません。'}</p></div>` : '<p class="pad sub near0">下の「現在地と比べる」を押すと、近い順に並び、色で近さが分かります。</p>'}
<div class="pad row ed" style="flex-wrap:wrap;padding-top:0"><button class="btn small" data-a="tidy" aria-pressed="${!!S.tidy}">${S.tidy ? '整理を終わる' : 'いらない行き先を消す'}</button>${gonePlaces().length ? `<button class="btn small" data-a="placegone">消した行き先（${gonePlaces().length}）</button>` : ''}</div>${l.map(p => { const m = distTo(p), t = tier(m); return (S.tidy && !p.mark ? `<div class="tidy"><button data-a="placedel" data-v="${p.id}" aria-label="${esc(p.ja)}を消す">消す</button>` : '<div>') + `<button class="place${t ? ' t' + t : ''}" data-a="place" data-v="${p.id}"><span class="row"><h3>${esc(p.ja)}${honBtn(p.id)}</h3><span class="tag${p.chk ? ' un' : ''}">${p.chk ? '要確認' : `${esc(p.city || '')} ${esc(p.type || '')}`}</span></span>${m === null ? (S.me ? '<span class="dist">位置が分からない場所</span>' : '') : `<span class="dist">${dtext(m)}${posOf(p).rough ? '（おおよそ）' : ''}</span>`}<span lang="zh-Hans">${esc(p.zh)}</span><br><span class="sub">${esc(p.hours || p.note || '')}</span>${p.near ? `<br><b>${esc(p.near)}</b>` : ''}${p.rec ? '<br><span class="recby">在住の日本人のおすすめ</span>' : ''}${U.pnotes[p.id] ? `<br><span class="mine">${esc(U.pnotes[p.id])}</span>` : ''}</button></div>`; }).join('') || '<p class="pad">この条件の行き先はありません。上のボタンで条件を戻してください。</p>'}`;
  },
  words() {
    const l = D.phrases.filter(p => p.cat === S.wcat), w = l.find(p => p.id === S.word) || l[0];
    return `${headRow(chips('wcat', [...new Set(D.phrases.map(p => p.cat))].map(c => [c, c]), S.wcat))}<section class="word"><b>${esc(w.ja)}</b><div class="z" lang="zh-Hans">${esc(w.zh)}</div><div>${esc(w.py)}</div><div class="two">${voice() ? `<button class="btn snd" data-a="say" data-v="${w.id}">音を出す</button>` : ''}<button class="btn" data-a="big" data-v="${w.id}">画面いっぱいに</button></div></section>${l.filter(p => p !== w).map(p => `<button class="wl" data-a="word" data-v="${p.id}"><span class="z" lang="zh-Hans">${esc(p.zh)}</span><span class="sub">${esc(p.ja)}</span></button>`).join('')}`;
  },
  ready() {
    const bk = b => { const n = U.notes[b.id] || {}; return `<div class="card"><h3>${esc(b.title)}</h3>${(b.lines || []).map(t => `<p>${esc(t)}</p>`).join('')}${b.zh || b.addr ? `<p lang="zh-Hans">${esc(b.zh || '')}<br>${esc(b.addr || '')}</p>` : ''}${n.no ? `<p><span class="sub">予約番号</span> <b>${esc(n.no)}</b></p>` : ''}${n.memo ? `<p>${esc(n.memo)}</p>` : ''}<div class="row" style="margin-top:10px;flex-wrap:wrap"><button class="btn small" data-a="bkedit" data-v="${b.id}">${n.no ? '書き直す' : '予約番号を入れる'}</button>${b.addr ? `<button class="btn small" data-a="bkaddr" data-v="${b.id}">住所を見せる</button>` : ''}</div></div>`; };
    return `<div class="sec"><h2>円への換算</h2><p>1元 = ${rate()}円　<span class="sub">${esc(rateNow().date)}に確認。${esc(rateNow().src)}</span></p><div class="row" style="align-items:end"><label class="f" style="flex:1">人民元<input id="cc" inputmode="decimal" placeholder="例 100"></label><label class="f" style="flex:1">日本円<input id="cj" inputmode="decimal" placeholder="例 3000"></label></div><div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="btn small" data-a="rate">レートを書き換える</button>${U.rate ? '<button class="btn small" data-a="rateauto">自動の値に戻す</button>' : ''}</div>${U.net.fx ? '<p class="sub" style="margin-top:8px"><a href="https://www.exchangerate-api.com">Rates By Exchange Rate API</a></p>' : ''}</div>
<div class="sec"><h2>天気と為替</h2><p>${esc(netText())}</p><p class="sub">電波があるとき、アプリを開くと自動で取ります。送るのは街の位置だけで、予定や記録は送りません。</p><button class="btn small" data-a="net" style="margin-top:8px">いま取り直す</button></div>${syncBox()}
${D.notices.map(n => `<div class="next"><h2>${esc(n.title)}</h2><p>${esc(n.text)}</p><p class="sub">${n.src.map(srcLink).join('　')}</p></div>`).join('')}
<div class="sec"><h2>困ったときの連絡先</h2></div>${D.emergency.map(([n, t, s, main]) => `<div class="card row${main ? ' main' : ''}" style="justify-content:space-between"><span><b>${esc(n)}</b><br><span class="sub">${esc(s)}</span></span><a class="btn small" href="tel:${esc(t.replace(/[^+\d]/g, ''))}">${esc(t)}</a></div>`).join('')}
<div class="sec"><h2>予約</h2></div>${bookings().map(bk).join('')}<div class="card"><button class="btn small" data-a="bknew">予約を足す</button></div>
${D.lists.map(l => `<div class="sec"><h2>${esc(l.title)}</h2></div>${l.items.map(([id, t]) => `<label class="chk"><input type="checkbox" data-c="${id}"${U.checks[id] ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}`).join('')}
${(D.tips || []).map(g => `<div class="sec"><h2>${esc(g.title)}</h2></div>${g.items.map(t => `<div class="card"><h3>${esc(t.t)}</h3><p>${esc(t.x)}</p><p class="sub" style="margin-top:6px"><span class="tag ${t.src.official ? 'ok' : 'un'}">${t.src.official ? '公式' : '非公式'}</span> ${srcLink(t.src)}</p></div>`).join('')}`).join('')}
<div class="sec"><h2>書き出しと受け取り</h2><p class="sub">記録と写真を1つのファイルにします。帰国後、2人分を1つにまとめるときに使います。予約番号は入りません。</p><div class="stack"><button class="btn save" data-a="exp">記録を書き出す</button><button class="btn" data-a="exp2">予定と予約をもう1台へ渡す</button><label class="btn pick">ファイルを受け取る<input type="file" id="imp"></label></div></div>
<div class="sec"><h2>このアプリ</h2><p id="offl">${esc(S.offline || '')}</p><p id="yst">${esc(S.yomi || '')}</p><p class="sub">版 ${esc(D.version)}</p></div>${picks()}`;
  }
};
const cam = (cls, text) => `<label class="btn save ed ${cls}"${text ? '' : ' aria-label="写真を撮る"'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON.record}</svg>${text}<input type="file" id="fshoot" accept="image/*" capture="environment"></label>`;
const FOOT = {
  today: d => { const l = plan(d.date).filter(x => !x.done).map(info).filter(x => x.addr || x.zh); return `${l.length > 1 ? `<a class="btn go2" href="${esc(route(l))}">この順でAppleマップを開く</a>` : '<button class="btn save ed" data-a="tab" data-v="record">ひとこと残す</button>'}${cam('plus', '')}<button class="btn save plus" data-a="itemnew" aria-label="予定を足す">＋</button>`; },
  places: () => `<button class="btn go" data-a="locate">${S.me ? '現在地を取り直す' : '現在地と比べる'}</button>${cam('plus', '')}<button class="btn save plus" data-a="placenew" aria-label="見つけた場所を足す">＋</button>`,
  record: () => qfoot()
};
const route = l => `https://maps.apple.com/directions?source=${enc(dest(l[0]))}${l.slice(1, -1).map(x => '&waypoint=' + enc(dest(x))).join('')}&destination=${enc(dest(l[l.length - 1]))}&mode=driving`;
const srcLink = s => `<a href="${esc(s.url)}">${esc(s.label)}</a>`;

/* ---------- 現在地と距離。現在地はこの画面で使うだけで、保存も送信もしない ---------- */
// 住所の通りの名前と番地から、おおよその位置を出す（michi.json。通信はしない）。見込みのずれが500mを超えるときは出さない
let MI = null; const GEO = new Map();
const mkm = (a, b) => Math.hypot((a[0] - b[0]) * 1.112, (a[1] - b[1]) * .951);
function geoFind(addr, city) {
  const t = String(addr || '').replace(/\s/g, ''), has = n => Object.prototype.hasOwnProperty.call(MI.r, n); let road = '', no = 0;
  for (const m of t.matchAll(/(\d{1,5})(?:[-－~、,/]\d+)?(?:号|弄)/g)) { const h = t.slice(0, m.index); for (let l = Math.min(12, h.length); l > 1 && !road; l--) if (has(h.slice(-l))) { road = h.slice(-l); no = +m[1]; } if (road) break; }
  if (!road) for (let l = 12; l > 1 && !road; l--) for (let i = 0; i + l <= t.length; i++) if (has(t.slice(i, i + l))) { road = t.slice(i, i + l); break; }
  if (!road) return null;
  const di = MI.d.findIndex(n => t.includes(n)), sz = di >= 0 ? null : /苏州|蘇州/.test(t) || city === '蘇州', dOf = c => { for (let i = 0; i < c[2].length; i += 4) if (c[2][i] === di) return c[2].slice(i + 1, i + 4); };
  let l = di >= 0 ? MI.r[road].filter(dOf) : MI.r[road].filter(c => (c[1][1] < 90000) === sz); const sure = di >= 0 && l.length; if (!l.length) l = MI.r[road].filter(c => (c[1][1] < 90000) === (/苏州|蘇州/.test(t) || city === '蘇州'));
  let best = null;
  for (const c of l) {
    const a = c[3], mid = dOf(c) || c[1]; let e = null, lo = -1, hi = -1;
    if (no) for (let i = 0; i < a.length; i += 3) { if (a[i] <= no) lo = i; if (a[i] >= no && hi < 0) hi = i; }
    const at = i => [a[i + 1], a[i + 2]];
    if (lo >= 0 && lo === hi) e = [60, ...at(lo)];
    else if (lo >= 0 && hi >= 0) { const p = at(lo), q = at(hi), k = (no - a[lo]) / (a[hi] - a[lo]); e = [80 + mkm(p, q) * .35, p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; }
    else if (lo >= 0 || hi >= 0) { const i = lo >= 0 ? lo : hi; e = [100 + 4 * Math.abs(no - a[i]), ...at(i)]; }
    if (!e || e[0] > mid[2]) e = [mid[2], mid[0], mid[1]];
    if (l.length > 1 && (!sure || l.some(x => x !== c && x[0] > c[0] * .25 && mkm(x[1], c[1]) > 800))) e[0] += 400;
    if (!best || e[0] < best[0]) best = e;
  }
  return best && best[0] <= 500 ? [+(31 + best[1] / 1e5).toFixed(5), +(120 + best[2] / 1e5).toFixed(5)] : null;
}
function geoOf(addr, city) { if (!MI || !addr) return null; const k = city + addr; if (!GEO.has(k)) { if (GEO.size > 500) GEO.clear(); GEO.set(k, geoFind(addr, city)); } return GEO.get(k); }
const posOf = p => { if (U.ats[p.id]) return { at: U.ats[p.id] }; if (p.at) return { at: p.at, rough: p.rough }; const g = p.addr && U.places.includes(p) && geoOf(p.addr, p.city); return g ? { at: g, rough: 1, est: 1 } : null; };
function meters(a, b) {
  const k = Math.PI / 180, x = Math.sin((b[0] - a[0]) * k / 2), y = Math.sin((b[1] - a[1]) * k / 2);
  return 12742e3 * Math.asin(Math.sqrt(x * x + Math.cos(a[0] * k) * Math.cos(b[0] * k) * y * y));
}
const distTo = p => { const q = posOf(p); return S.me && q ? meters(S.me.at, q.at) : null; };
const tier = m => m === null ? 0 : m <= 500 ? 1 : m <= 1000 ? 2 : m <= 2000 ? 3 : 0;
const dtext = m => m < 1000 ? `ここから約${Math.max(10, Math.round(m / 10) * 10)}m` : `ここから約${m < 1e5 ? (m / 1000).toFixed(1) : Math.round(m / 1000).toLocaleString('ja-JP')}km`;
const TIER = [[1, '500mまで'], [2, '1kmまで'], [3, '2kmまで']];
const legend = () => `<div class="leg">${TIER.map(([n, t]) => `<span class="t${n}">${t}</span>`).join('')}</div>`;
const far = () => S.me && !places().some(p => { const m = distTo(p); return m !== null && m < 4e4; });
function shown() {
  const inDay = S.pday && new Set(plan(S.pday).map(x => x.place));
  const l = places().filter(p => (!S.city || p.city === S.city) && (!S.type || p.type === S.type) && (!inDay || inDay.has(p.id)) && (!S.show || p[S.show]));
  if (!S.me) return l;
  const d = new Map(l.map(p => [p, distTo(p) ?? Infinity])); return l.sort((a, b) => d.get(a) === d.get(b) ? 0 : d.get(a) - d.get(b));
}
const SHOW = { near: '駅や宿の近く', rec: '在住の日本人のおすすめ', indoor: '屋内' };
let watching = null;
function gotMe(p) {
  const at = [p.coords.latitude, p.coords.longitude], old = S.me; S.me = { at, acc: p.coords.accuracy || 0, t: Date.now() };
  return !old || meters(old.at, at) > 25;
}
const ask = o => new Promise((ok, ng) => navigator.geolocation.getCurrentPosition(ok, ng, o));
async function locate() {
  if (!navigator.geolocation) return toast('このiPhoneでは現在地を使えません。');
  toast('現在地を調べています。');
  let p; try { p = await ask({ enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 }); } catch (e) {
    if (e.code !== 1) try { p = await ask({ enableHighAccuracy: false, timeout: 15000, maximumAge: 3e5 }); } catch (x) { e = x; }
    if (!p) return toast(e.code === 1 ? '現在地が許可されていません。iPhoneの「設定」→「プライバシーとセキュリティ」→「位置情報サービス」→「SafariのWebサイト」で許可してください。' : '現在地が分かりませんでした。空の見える所で、もう一度押してください。');
  }
  gotMe(p); if (S.tab !== 'places') return;
  // 動いたら追いかける。行き先の画面を離れたら止める
  startWatch();
  M = null; render(); toast(far() ? 'いまは旅先から離れています。現地で押すと、近い順の色が付きます。' : `現在地が分かりました。誤差は約${Math.round(S.me.acc)}mです。`);
}
const startWatch = () => {
  if (watching === null) watching = navigator.geolocation.watchPosition(q => { if (S.tab !== 'places') return stopWatch(); if (gotMe(q) && $('#sheet').hidden && $('#full').hidden) S.view === 'map' ? mapDraw() : render(true); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
};
const stopWatch = () => { if (watching !== null) { navigator.geolocation.clearWatch(watching); watching = null; } };

/* ---------- 地図。川、通り、駅はアプリの中に持ち、電波がなくても描ける ---------- */
let M = null, mapPins = [], mapMarks = [];
const MARK = {
  hotel: ['#c2185b', '宿', 'M-9 -6V7M-9 3H9M9 7V0A3 3 0 0 0 6 -3H-2V3M-5.500 -1.500h.1'],
  air: ['#1c4fa0', '虹橋空港', 'M0 -10V9M0 -3L-10 3M0 -3L10 3M0 6L-4 9M0 6L4 9'],
  hq: ['#d1450a', '虹橋駅', 'M-6 -8H6A2 2 0 0 1 8 -6V4H-8V-6A2 2 0 0 1 -6 -8ZM-8 -1H8M-4 1.500h.1M4 1.500h.1M-5 5L-8 9M5 5L8 9'],
  sz: ['#5b2a9d', '蘇州駅', 'M0 -10V-7M-5 -4L0 -7L5 -4M-3.500 -4V0M3.500 -4V0M-8 1L-5 0H5L8 1M-5 1V8M5 1V8M-9 8H9M0 8V4']
};
const mx = lo => lo / 360, my = la => (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2;
const TC = ['#10231f', '#0b6b57', '#1c6fd0', '#b05a00'];
function mapFit(pts, c) {
  const xs = pts.map(p => mx(p[1])), ys = pts.map(p => my(p[0])), a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), u = Math.max(...ys);
  M = { x: (a + b) / 2, y: (t + u) / 2, k: Math.min((c.clientWidth - 150) / Math.max(b - a, 2e-5), (c.clientHeight - 90) / Math.max(u - t, 2e-5)) };
  M.x += 32 / M.k; // 右のボタンに隠れないよう、少し左へ寄せる
}
function mapNear(c) { const s = 2300 / 40075016 / Math.cos(S.me.at[0] * Math.PI / 180); M = { x: mx(S.me.at[1]), y: my(S.me.at[0]), k: Math.min(c.clientWidth - 64, c.clientHeight) / 2 / s }; M.x += 32 / M.k; }
function mapAll(c) {
  let l = shown().map(posOf).filter(Boolean).map(q => q.at);
  // 上海と蘇州を一緒に入れると小さくなりすぎるので、街を選んでいないときは片方にする
  if (!S.city) { const near = S.me && !far() ? S.me.at : l[0]; if (near) { const w = l.filter(a => meters(a, l.slice().sort((x, y) => meters(near, x) - meters(near, y))[0]) < 4e4); l = w; } }
  if (S.me && l.some(a => meters(a, S.me.at) < 4e4)) l.push(S.me.at);
  mapFit(l.length ? l : [[31.23, 121.47]], c);
}
function mapInit() {
  const c = $('#map'); if (!c) return;
  if (!M) S.me && !far() && (!S.city || shown().some(p => distTo(p) < 4e4)) ? mapNear(c) : mapAll(c);
  mapDraw();
  const P = new Map(); let moved = 0, last = null;
  const mid = () => { const v = [...P.values()]; return v.length > 1 ? [(v[0][0] + v[1][0]) / 2, (v[0][1] + v[1][1]) / 2, Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1])] : [v[0][0], v[0][1], 0]; };
  const pt = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = e => { try { c.setPointerCapture(e.pointerId); } catch (x) {} if (!P.size) moved = 0; P.set(e.pointerId, pt(e)); last = mid(); };
  c.onpointermove = e => {
    if (!P.has(e.pointerId)) return; P.set(e.pointerId, pt(e)); const n = mid(); moved += Math.hypot(n[0] - last[0], n[1] - last[1]) + (P.size > 1 ? 9 : 0);
    if (P.size > 1 && last[2]) mapZoom(n[2] / last[2], n[0], n[1]);
    M.x -= (n[0] - last[0]) / M.k; M.y -= (n[1] - last[1]) / M.k; last = n; requestAnimationFrame(mapDraw);
  };
  c.onpointerup = c.onpointercancel = e => { const q = pt(e); P.delete(e.pointerId); if (P.size) last = mid(); else if (moved < 8 && e.type === 'pointerup') mapTap(q); };
}
function mapZoom(f, x, y) {
  const c = $('#map'); x ??= c.clientWidth / 2; y ??= c.clientHeight / 2;
  const k = Math.min(4e8, Math.max(3e4, M.k * f)), gx = M.x + (x - c.clientWidth / 2) / M.k, gy = M.y + (y - c.clientHeight / 2) / M.k;
  M = { k, x: gx - (x - c.clientWidth / 2) / k, y: gy - (y - c.clientHeight / 2) / k };
}
function mapTap([x, y]) {
  const hit = [...mapMarks, ...mapPins].map(p => [Math.hypot(p.x - x, p.y - y), p]).filter(a => a[0] < (a[1].mark ? 30 : 26)).sort((a, b) => a[0] - b[0]).slice(0, 4);
  $('#mapcard').innerHTML = hit.map(([, { p }]) => { const m = distTo(p); return `<button data-a="place" data-v="${p.id}"><b>${esc(p.ja)}</b><span>${m === null ? esc(p.type || '') : dtext(m)}${posOf(p).rough ? '（位置はおおよそ）' : ''}</span></button>`; }).join('');
}
function mapDraw() {
  const c = $('#map'); if (!c || !M) return;
  const w = c.clientWidth, h = c.clientHeight, r = Math.min(3, devicePixelRatio || 1), g = c.getContext('2d');
  if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#f4f6f1'; g.fillRect(0, 0, w, h);
  const X = lo => (mx(lo) - M.x) * M.k + w / 2, Y = la => (my(la) - M.y) * M.k + h / 2, ppm = M.k / 40075016 / Math.cos(31.25 * Math.PI / 180);
  const line = l => { g.beginPath(); for (let i = 0; i < l.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(l[i + 1]), Y(l[i])); g.stroke(); };
  const box = [], free = (x, y, a, b) => { if (x < 2 || y < 2 || x + a > w - 2 || y + b > h - 2 || box.some(q => x < q[0] + q[2] && x + a > q[0] && y < q[1] + q[3] && y + b > q[1])) return false; box.push([x, y, a, b]); return true; };
  const text = (t, x, y, col, font, force) => { g.font = font; const a = g.measureText(t).width; if (!force && !free(x, y - 11, a + 2, 15)) return false; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); return true; };
  const F = '"Hiragino Sans","Noto Sans JP","PingFang SC",sans-serif';
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#b9dcea';
  for (const v of D.map.water) { g.lineWidth = Math.max(2, v.w * ppm); v.l.forEach(line); }
  for (const pass of [0, 1]) for (const v of D.map.roads) { g.strokeStyle = pass ? '#ffffff' : '#c9d2cc'; g.lineWidth = Math.max(pass ? 1 : 2, Math.min(9, 14 * ppm) + (pass ? 0 : 2)); v.l.forEach(line); }
  if (S.me) {
    const x = X(S.me.at[1]), y = Y(S.me.at[0]);
    g.setLineDash([6, 6]); g.lineWidth = 1.5; [500, 1000, 2000].forEach((m, i) => { g.strokeStyle = TC[i + 1]; g.beginPath(); g.arc(x, y, m * ppm, 0, 7); g.stroke(); }); g.setLineDash([]);
    if (S.me.acc) { g.fillStyle = 'rgba(28,111,208,.14)'; g.beginPath(); g.arc(x, y, Math.max(10, S.me.acc * ppm), 0, 7); g.fill(); }
  }
  mapPins = shown().filter(p => !p.mark).map(p => ({ p, q: posOf(p) })).filter(o => o.q).map(o => ({ p: o.p, x: X(o.q.at[1]), y: Y(o.q.at[0]), t: tier(distTo(o.p)) })).filter(o => o.x > -20 && o.y > -20 && o.x < w + 20 && o.y < h + 20);
  // 目印は絞り込みと拡大に関係なくいつも出す。画面の外にあるときは、端に寄せて向きを矢印で示す
  const R = 17, x0 = R + 7, y0 = R + 7, x1 = w - 90, y1 = h - 72, put = [];
  mapMarks = marks().filter(posOf).map(p => { const a = posOf(p).at; return { p, mark: MARK[p.mark], rx: X(a[1]), ry: Y(a[0]) }; }).map(o => ({ ...o, x: Math.min(x1, Math.max(x0, o.rx)), y: Math.min(y1, Math.max(y0, o.ry)) })).map(o => ({ ...o, out: o.rx < 4 || o.ry < 4 || o.rx > w - 4 || o.ry > h - 4 }));
  for (const o of mapMarks) {
    if (!o.out) { o.x = o.rx; o.y = o.ry; }
  }
  // 重なるときは、画面の中の目印を先に置き、あとの目印をずらす
  mapMarks.sort((a, b) => a.out - b.out);
  for (const o of mapMarks) { let i = 0; const ox = o.x, oy = o.y; while (put.some(q => Math.hypot(q.x - o.x, q.y - o.y) < 2 * R + 5) && i++ < 24) { const s = Math.ceil(i / 2) * (2 * R + 6) * (i % 2 ? 1 : -1), side = ox <= x0 || ox >= x1; o.x = side ? ox : Math.min(x1, Math.max(x0, ox + s)); o.y = side ? Math.min(y1, Math.max(y0, oy + s)) : oy; } put.push(o); box.push([o.x - R - 2, o.y - R - 2, 2 * R + 4, 2 * R + 4]); }
  mapPins.forEach(o => box.push([o.x - 9, o.y - 9, 18, 18]));
  for (const o of mapMarks) { const t = o.mark[1]; g.font = '700 13px ' + F; const a = g.measureText(t).width, side = [[o.x + R + 5, o.y + 5], [o.x - R - 7 - a, o.y + 5]], at = [...(o.out && o.rx > o.x ? side.reverse() : side), [o.x - a / 2, o.y + R + 15], [o.x - a / 2, o.y - R - 6]].find(q => free(q[0], q[1] - 12, a + 2, 16)); o.label = at || side[0]; box.push([o.label[0], o.label[1] - 12, a, 16]); }
  const chain = mapPins.slice().sort((a, b) => (a.t || 9) - (b.t || 9));
  for (const o of chain) { const n = o.p.ja.replace(/（.*?）/g, ''); g.font = '700 12px ' + F; const a = g.measureText(n).width; text(n, o.x + 12, o.y + 4, TC[o.t], '700 12px ' + F) || text(n, o.x - 14 - a, o.y + 4, TC[o.t], '700 12px ' + F) || text(n, o.x - a / 2, o.y + 23, TC[o.t], '700 12px ' + F) || text(n, o.x - a / 2, o.y - 13, TC[o.t], '700 12px ' + F); }
  for (const s of D.map.st) { const x = X(s.at[1]), y = Y(s.at[0]); if (x < 0 || y < 0 || x > w || y > h) continue; g.fillStyle = '#6b5b95'; g.fillRect(x - 3.5, y - 3.5, 7, 7); if (ppm > .02) text(s.n + (s.n.endsWith('站') ? '' : '駅'), x + 7, y + 4, '#5a4a86', '500 11px ' + F); }
  if (ppm > .035) for (const v of D.map.roads) for (const l of v.l) { const i = Math.floor(l.length / 4) * 2; if (text(v.n, X(l[i + 1]) - 18, Y(l[i]) + 4, '#6a756f', '500 11px ' + F)) break; }
  for (const o of mapPins.slice().sort((a, b) => (b.t || 9) - (a.t || 9))) { g.beginPath(); g.arc(o.x, o.y, 8, 0, 7); g.fillStyle = TC[o.t]; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); }
  for (const o of mapMarks) {
    const [col, name, art] = o.mark;
    if (o.out || Math.hypot(o.rx - o.x, o.ry - o.y) > 3) { const a = Math.atan2(o.ry - o.y, o.rx - o.x), t = R + 8; g.fillStyle = col; g.beginPath(); g.moveTo(o.x + Math.cos(a) * t, o.y + Math.sin(a) * t); g.lineTo(o.x + Math.cos(a + .5) * R, o.y + Math.sin(a + .5) * R); g.lineTo(o.x + Math.cos(a - .5) * R, o.y + Math.sin(a - .5) * R); g.fill(); }
    g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath();
    g.roundRect ? g.roundRect(o.x - R, o.y - R, 2 * R, 2 * R, 9) : g.rect(o.x - R, o.y - R, 2 * R, 2 * R); g.stroke(); g.fill();
    g.save(); g.translate(o.x, o.y); g.lineWidth = 2.2; g.stroke(new Path2D(art)); g.restore();
    text(name, ...o.label, col, '700 13px ' + F, true);
  }
  if (S.me) { const x = X(S.me.at[1]), y = Y(S.me.at[0]); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#e0245e'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); text('現在地', x - 18, y - 15, '#b3123f', '700 13px ' + F, true); }
  const len = [100, 200, 500, 1000, 2000, 5000, 10000, 20000].find(m => m * ppm > 50) || 20000, sx = 12, sy = h - 26;
  g.lineWidth = 2; g.strokeStyle = '#10231f'; g.beginPath(); g.moveTo(sx, sy - 5); g.lineTo(sx, sy); g.lineTo(sx + len * ppm, sy); g.lineTo(sx + len * ppm, sy - 5); g.stroke(); text(len < 1000 ? len + 'm' : len / 1000 + 'km', sx + 4, sy - 6, '#10231f', '700 12px ' + F, true);
}
addEventListener('resize', () => { mapDraw(); dmapDraw(); });

/* ---------- 日ごとの移動と地図 ---------- */
const okLatLng = a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite);
const hotel = () => marks().find(p => p.mark === 'hotel');
function itemAt(x) {
  const o = info(x), q = o.p && posOf(o.p); if (q) return q.at; if (okLatLng(x.at)) return x.at;
  const m = (o.addr || o.zh) && marks().find(p => (o.addr && p.addr === o.addr) || (o.zh && p.zh === o.zh)); return m && posOf(m) ? posOf(m).at : null;
}
// 移動のめやす。予定に書いてあればそれを、なければまっすぐの距離から出す
function legOf(a, b) {
  const m = meters(a, b), km = m / 1000, five = n => Math.max(5, Math.round(n / 5) * 5); if (m < 60 || m > 4e4) return '';
  if (m < 700) return `歩く 約${five(m * 1.35 / 75)}分`;
  if (m < 4000) return `DiDi 約${five(km * 1.4 / 18 * 60 + 5)}分（まっすぐ${km.toFixed(1)}km）`;
  const st = p => D.map.st.map(s => [meters(p, s.at), s.n]).sort((x, y) => x[0] - y[0])[0], s = st(a), t = st(b);
  return s[0] < 1500 && t[0] < 1500 && s[1] !== t[1] ? `地下鉄 ${s[1]}駅から${t[1]}駅へ` : `DiDi 約${five(km * 1.4 / 25 * 60 + 5)}分（まっすぐ${km.toFixed(1)}km）`;
}
function leg(l, i) {
  const x = l[i], b = itemAt(x); let k = i - 1; while (k >= 0 && !itemAt(l[k])) k--;
  const h = hotel(), a = k >= 0 ? itemAt(l[k]) : x.day !== D.days[0].date && h && posOf(h) ? posOf(h).at : null, from = k >= 0 ? l[k].id : 'yado';
  if (typeof x.go === 'string' && x.go && (!x.gof || x.gof === from)) return x.go;
  if (!a || !b) return ''; const t = legOf(a, b); return t && (k < 0 ? '宿から　' : '') + t;
}
const legLine = (l, i) => { const t = leg(l, i); return t ? `<p class="leg">${esc(t)}</p>` : ''; };
let DM = null;
function dmap() {
  const d = dayOf(S.day), l = plan(d.date); DM = l;
  sheet(`${md(d.date)}の地図`, `<canvas id="dmap" role="img" aria-label="この日の順番の地図"></canvas><p class="sub">線は順番を示すもので、実際の道ではありません。近い場所は、矢印が見えるように少し離して描いています。地図の端の印は、その向きの離れた場所です。</p><p><b>行き先を押すと、百度地図で歩く道順が開きます。</b></p><ol class="dl">${l.map((x, i) => { const n = info(x), u = baiduWalk(n, itemAt(x)), c = `<span class="n">${i + 1}</span><span>${esc(x.time || '')}</span><b>${esc(n.ja)}</b>`; return `<li>${legLine(l, i)}${u ? `<a class="dli" href="${esc(u)}" aria-label="${esc(n.ja)}まで、百度地図で歩く道順を開く">${c}<em>百度で歩く</em></a>` : `<div class="dli">${c}</div>`}</li>`; }).join('')}</ol><p class="sub">移動の時間は、めやすです。© OpenStreetMap contributors</p>`, '', 'dmap');
  dmapDraw();
}
function dmapDraw() {
  const c = $('#dmap'); if (!c || !DM) return; const w = c.clientWidth, h = c.clientHeight, r = Math.min(3, devicePixelRatio || 1), g = c.getContext('2d'), d = dayOf(S.day);
  c.width = Math.round(w * r); c.height = Math.round(h * r); g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#f4f6f1'; g.fillRect(0, 0, w, h);
  // 同じ場所の予定は1つの印にまとめる
  const pins = [], ord = []; DM.forEach((x, i) => { const at = itemAt(x); if (!at) return; let p = pins.find(p => meters(p.at, at) < 60); if (!p) pins.push(p = { at, no: [], name: (marks().find(m => posOf(m) && meters(posOf(m).at, at) < 150)?.ja || info(x).ja).replace(/（.*?）/g, '') }); p.no.push(i + 1); if (ord[ord.length - 1] !== p) ord.push(p); });
  // 同じ場所に何度か寄るときは、丸を横に伸ばして番号が全部入るようにする
  const R = 13, NF = '700 14px "Hiragino Sans","Noto Sans JP",sans-serif'; g.font = NF; for (const p of pins) { p.t = p.no.join('・'); p.h = p.no.length > 1 ? g.measureText(p.t).width / 2 + 7 : R; }
  if (!pins.length) return;
  // 離れた場所は外して、まとまっている所を大きく出す
  const span = l => Math.max(...l.map(a => Math.max(...l.map(b => meters(a.at, b.at))))); let core = pins.slice();
  while (core.length > 2) { const m = core.map(p => [core.filter(q => q !== p), p]).map(([l, p]) => [span(l), l]).sort((a, b) => a[0] - b[0])[0], m2 = core.length > 3 ? core.flatMap((p, i) => core.slice(i + 1).map(q => core.filter(z => z !== p && z !== q))).map(l => [span(l), l]).sort((a, b) => a[0] - b[0])[0] : null; if (m[0] * 2 < span(core)) core = m[1]; else if (m2 && m2[0] * 3 < span(core)) core = m2[1]; else break; }
  const xs = core.map(p => mx(p.at[1])), ys = core.map(p => my(p.at[0])), a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), u = Math.max(...ys), k = Math.min((w - 130) / Math.max(b - a, 3e-5), (h - 120) / Math.max(u - t, 3e-5));
  const X = lo => (mx(lo) - (a + b) / 2) * k + w / 2, Y = la => (my(la) - (t + u) / 2) * k + h / 2, ppm = k / 40075016 / Math.cos(31.25 * Math.PI / 180), F = '"Hiragino Sans","Noto Sans JP","PingFang SC",sans-serif';
  const line = l => { g.beginPath(); for (let i = 0; i < l.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(l[i + 1]), Y(l[i])); g.stroke(); };
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#b9dcea'; for (const v of D.map.water) { g.lineWidth = Math.max(2, v.w * ppm); v.l.forEach(line); }
  for (const pass of [0, 1]) for (const v of D.map.roads) { g.strokeStyle = pass ? '#ffffff' : '#c9d2cc'; g.lineWidth = Math.max(pass ? 1 : 2, Math.min(9, 14 * ppm) + (pass ? 0 : 2)); v.l.forEach(line); }
  const lim = (v, z, q = 36) => Math.min(z - q, Math.max(q, v));
  for (const p of pins) { p.rx = X(p.at[1]); p.ry = Y(p.at[0]); p.x = lim(p.rx, w, p.h + 9); p.y = lim(p.ry, h); p.out = Math.hypot(p.x - p.rx, p.y - p.ry) > 4; }
  // 続けて行く2か所は、間に矢印が入るだけ離す
  const legs = ord.slice(1).map((q, i) => [ord[i], q]).filter(([p, q]) => meters(p.at, q.at) <= 4e4), near2 = (p, q) => legs.some(l => l.includes(p) && l.includes(q));
  // 本当の向きのまま少しずつ離すので、上下や左右は入れ替わらない
  for (let n = 0; n < 400; n++) {
    let hit = false;
    for (const p of pins) for (const q of pins) {
      if (pins.indexOf(p) >= pins.indexOf(q)) continue; const gap = near2(p, q) ? 22 : 9;
      if (p.h + q.h + gap - Math.abs(q.x - p.x) <= 0 || 2 * R + gap - Math.abs(q.y - p.y) <= 0) continue; hit = true;
      let ux = q.rx - p.rx, uy = q.ry - p.ry; const L = Math.hypot(ux, uy); if (L < 1) { ux = 0; uy = 1; } else { ux /= L; uy /= L; }
      p.x = lim(p.x - ux, w, p.h + 9); p.y = lim(p.y - uy, h); q.x = lim(q.x + ux, w, q.h + 9); q.y = lim(q.y + uy, h);
    }
    if (!hit) break;
  }
  const box = pins.map(p => [p.x - p.h - 3, p.y - R - 3, 2 * p.h + 6, 2 * R + 6]), free = (x, y, a, b) => !(x < 3 || y < 3 || x + a > w - 3 || y + b > h - 3 || box.some(q => x < q[0] + q[2] && x + a > q[0] && y < q[1] + q[3] && y + b > q[1]));
  const text = (s, x, y, col, font) => { g.font = font; g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); };
  // 線は丸のふちから次の丸のふちまで。ほかの丸や前の線と重なるときは、少し曲げてよける
  const inPin = (p, x, y, e) => Math.hypot(Math.max(0, Math.abs(x - p.x) - (p.h - R)), y - p.y) < R + e, ways = [];
  for (const [p, q] of legs) {
    const L = Math.hypot(q.x - p.x, q.y - p.y) || 1, nx = -(q.y - p.y) / L, ny = (q.x - p.x) / L; let best = null;
    for (const b of [0, 14, -14, 28, -28, 44, -44, 64, -64, 90, -90, 120, -120]) {
      if (Math.abs(b) > L) continue; const cx = (p.x + q.x) / 2 + nx * b, cy = (p.y + q.y) / 2 + ny * b, n = Math.ceil(L / 2) + 8; let l = [];
      for (let i = 0; i <= n; i++) { const t = i / n, o = 1 - t; l.push([o * o * p.x + 2 * o * t * cx + t * t * q.x, o * o * p.y + 2 * o * t * cy + t * t * q.y]); }
      l = l.filter(([x, y]) => !inPin(p, x, y, 3) && !inPin(q, x, y, 3)); if (l.length < 2) continue;
      let cost = Math.abs(b) * .25; for (const [x, y] of l) { if (x < 4 || y < 4 || x > w - 4 || y > h - 4) cost += 5; if (pins.some(o => o !== p && o !== q && inPin(o, x, y, 5))) cost += 6; if (ways.some(v => v.some(z => Math.hypot(z[0] - x, z[1] - y) < 6))) cost += 1; }
      if (!best || cost < best[0]) best = [cost, l];
    }
    if (best) ways.push(best[1]);
  }
  const path = (l, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); l.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); };
  for (const l of ways) { path(l, 'rgba(255,255,255,.9)', 6); path(l.slice(0, -2), '#1c4fa0', 2.5); }
  // 矢じりは丸の上に最後に描く。次の丸のふちに1つ、長い線には途中にも1つ
  const head = (l, i, z) => { const [x, y] = l[i], [u, v] = l[Math.max(0, i - 5)], a = Math.atan2(y - v, x - u), at = (k, t) => [x + Math.cos(a + t) * k, y + Math.sin(a + t) * k]; g.beginPath(); g.moveTo(x, y); g.lineTo(...at(z, 2.68)); g.lineTo(...at(z, -2.68)); g.closePath(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#1c4fa0'; g.fill(); };
  for (const l of ways) {
    // 途中の矢じりは、ほかの線や丸からいちばん離れた所に置く
    if (l.length > 60) { const far = i => Math.min(40, ...ways.filter(v => v !== l).flatMap(v => v.map(z => Math.hypot(z[0] - l[i][0], z[1] - l[i][1]))), ...pins.map(p => Math.hypot(p.x - l[i][0], p.y - l[i][1]) - p.h)); let b = -99; for (let i = Math.round(l.length * .3); i < l.length * .7; i += 3) { const f = far(i) - Math.abs(i / l.length - .5) * 20; if (f > b) { b = f; l.mid = i; } } }
    for (const i of [l.length - 1, l.mid]) if (i) box.push([l[i][0] - 8, l[i][1] - 8, 16, 16]);
  }
  g.textBaseline = 'middle';
  // 端の丸は名前を置ける所が少ないので先に置く。端の三角にも重ねない
  for (const p of pins) if (p.out) { const x = p.rx - p.x, y = p.ry - p.y; box.push(Math.abs(x) > Math.abs(y) ? [p.x + Math.sign(x) * (p.h + 4) - 5, p.y - 6, 10, 12] : [p.x - 6, p.y + Math.sign(y) * (R + 4) - 5, 12, 10]); }
  for (const p of pins.slice().sort((p, q) => !!q.out - !!p.out || (p.out ? Math.min(p.x, w - p.x) - Math.min(q.x, w - q.x) : 0))) { g.font = '700 13px ' + F; const s = p.name.length > 12 ? p.name.slice(0, 11) + '…' : p.name, m = g.measureText(s).width, at = [[p.x - m / 2, p.y + R + 11], [p.x - m / 2, p.y - R - 11], [p.x + p.h + 6, p.y], [p.x - p.h - 6 - m, p.y], [Math.max(4, Math.min(w - m - 4, p.x - m / 2)), p.y + R + 11], [Math.max(4, Math.min(w - m - 4, p.x - m / 2)), p.y - R - 11], [p.x - p.h, p.y + R + 11], [p.x + p.h - m, p.y + R + 11], [p.x - p.h, p.y - R - 11], [p.x + p.h - m, p.y - R - 11]].filter(q => free(q[0], q[1] - 8, m, 16)).map((q, i) => [ways.reduce((a, l) => a + l.filter(([x, y]) => x > q[0] - 2 && x < q[0] + m + 2 && Math.abs(y - q[1]) < 9).length, 0) + i, q]).sort((a, b) => a[0] - b[0])[0]?.[1]; if (at) { box.push([at[0], at[1] - 8, m, 16]); text(s, at[0], at[1], '#10231f', '700 13px ' + F); } }
  for (const s of D.map.st) { const x = X(s.at[1]), y = Y(s.at[0]); if (x < 0 || y < 0 || x > w || y > h) continue; g.fillStyle = '#6b5b95'; if (free(x - 4, y - 4, 8, 8)) g.fillRect(x - 3, y - 3, 6, 6); const n = s.n + '駅'; g.font = '500 11px ' + F; const m = g.measureText(n).width; if (free(x + 6, y - 7, m, 14)) { box.push([x + 6, y - 7, m, 14]); text(n, x + 6, y, '#5a4a86', '500 11px ' + F); } }
  for (const p of pins) {
    if (p.out) { const z = Math.atan2(p.ry - p.y, p.rx - p.x), ux = Math.abs(Math.cos(z)) > .7 ? Math.sign(Math.cos(z)) : 0, uy = ux ? 0 : Math.sign(Math.sin(z)), ax = p.x + ux * (p.h + 7), ay = p.y + uy * (R + 7); g.fillStyle = d.color; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax - ux * 9 + uy * 8, ay - uy * 9 + ux * 8); g.lineTo(ax - ux * 9 - uy * 8, ay - uy * 9 - ux * 8); g.fill(); }
    g.beginPath(); g.arc(p.x - p.h + R, p.y, R, Math.PI / 2, Math.PI * 1.5); g.arc(p.x + p.h - R, p.y, R, -Math.PI / 2, Math.PI / 2); g.closePath(); g.globalAlpha = .8; g.fillStyle = d.color; g.fill(); g.globalAlpha = 1; g.lineWidth = 1.5; g.strokeStyle = d.color; g.stroke(); g.font = NF; g.textAlign = 'center'; g.lineWidth = 3; g.strokeText(p.t, p.x, p.y + .5); g.fillStyle = d.ink; g.fillText(p.t, p.x, p.y + .5); g.textAlign = 'left';
  }
  for (const l of ways) { if (l.mid) head(l, l.mid, 10); head(l, l.length - 1, 11); }
}

/* ---------- 天気と為替。電波があるときだけ取り、最後に取れた値を残す ---------- */
const CITY = { 上海: [31.23, 121.47], 蘇州: [31.3, 120.62] };
const WX = c => c === 0 ? '晴れ' : c <= 2 ? '晴れ時々くもり' : c === 3 ? 'くもり' : c <= 48 ? '霧' : c <= 57 ? '霧雨' : c <= 67 ? '雨' : c <= 77 ? '雪' : c <= 82 ? 'にわか雨' : c <= 86 ? 'にわか雪' : '雷雨';
const hm = t => { const d = new Date(t); return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${pad(d.getMinutes())}`; };
const netText = () => U.net.wxAt ? `天気は${hm(U.net.wxAt)}に取りました。` : '天気はまだ取れていません。';
// 天気を出す街。地図に使う街の名前とは別に持つ
const wxCity = d => /蘇州/.test(d.city) ? '蘇州' : '上海';
function wxLine(d) {
  const w = U.net.wx && U.net.wx[wxCity(d)] && U.net.wx[wxCity(d)][d.date]; if (!w) return '';
  return `<div class="wx"><b>${wxCity(d)}　${WX(w.c)}　${w.hi}° / ${w.lo}°</b><span>${w.p === null ? '' : `雨の見込み ${w.p}%　`}<small>${hm(U.net.wxAt)}の予報　Open-Meteo</small></span></div>`;
}
async function getJSON(u) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  try { const r = await fetch(u, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); }
}
let busy = false;
async function net(force) {
  if (busy || (!force && !navigator.onLine)) return false;
  const old = t => force || !t || Date.now() - t > 3 * 36e5; busy = true; let good = true, got = false;
  try {
    if (old(U.net.wxAt)) try {
      const wx = {};
      await Promise.all(Object.entries(CITY).map(async ([k, [la, lo]]) => {
        const d = (await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=8`)).daily;
        wx[k] = {}; d.time.forEach((t, i) => { const c = d.weather_code[i], hi = d.temperature_2m_max[i], lo = d.temperature_2m_min[i], p = d.precipitation_probability_max[i]; if ([c, hi, lo].every(Number.isFinite)) wx[k][t] = { c, hi: Math.round(hi), lo: Math.round(lo), p: Number.isFinite(p) ? p : null }; });
      }));
      U.net.wx = wx; U.net.wxAt = Date.now(); got = true;
    } catch (e) { good = false; }
    // 為替は1日1回しか変わらない
    if (force || !U.net.fxAt || Date.now() - U.net.fxAt > 12 * 36e5) try {
      const j = await getJSON('https://open.er-api.com/v6/latest/CNY'), v = j.rates && j.rates.JPY;
      if (!(v > 5 && v < 100)) throw new Error('rate');
      const t = new Date((j.time_last_update_unix || Date.now() / 1000) * 1000);
      U.net.fx = { jpy: Math.round(v * 100) / 100, date: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}` }; U.net.fxAt = Date.now(); got = true;
    } catch (e) { good = false; }
    if (got) { await saveU(); const a = document.activeElement; if ($('#sheet').hidden && $('#full').hidden && !(a && a.tagName === 'INPUT')) render(true); }
  } finally { busy = false; }
  return good;
}

/* ---------- 貼りつけた文章から場所を読み取る ---------- */
function readPaste(t) {
  const lines = t.replace(/https?:\/\/\S+/g, '\n').replace(/[】」]/g, '\n').replace(/(地址|住所|电话|電話|营业时间)\s*[：:]/g, '\n$1：').split(/[\n\r]+/).map(s => s.replace(/^[\s【\[「]+|[\s】\]」]+$/g, '').replace(/^(地址|住所|店名|名称|位置)\s*[：:]\s*/, '').trim()).filter(x => x && !/^(电话|電話|营业时间|Tel)/i.test(x));
  const isAddr = s => /[\u4e00-\u9fff]/.test(s) && /(路|街|道|弄|巷|里).{0,12}\d+|\d+(号|號|弄)|(省|市).{0,8}(区|區|县)/.test(s);
  const hit = lines.find(isAddr) || '', m = hit.match(/^(.*?)((?:上海市?|江苏省?|苏州市?).*)$/);
  const addr = m && m[1] && /\d/.test(m[2]) ? m[2].trim() : hit;
  const zh = (m && m[1] && addr !== hit ? m[1].replace(/[\s,，:：|]+$/, '') : '') || lines.find(s => s !== hit && /[\u4e00-\u9fffA-Za-z]/.test(s) && s.length <= 40) || '';
  return { zh, addr, city: /苏州|蘇州/.test(t) ? '蘇州' : '上海', url: (t.match(/https?:\/\/[^\s，。]+/) || [''])[0] };
}
const place1 = p => `${area('ppaste', '貼りつけ（店の名前や住所をコピーした文章）')}<div class="stack"><button class="btn go2" data-a="pread">下の欄に入れる</button></div>${field('pja', '名前', p.ja)}${pick('pcity', '街', [['上海', '上海'], ['蘇州', '蘇州']], p.city || S.city || '上海')}${field('pzh', '中国語の名前（分かれば）', p.zh, 'lang="zh-Hans"')}${field('paddr', '中国語の住所（分かれば）', p.addr, 'lang="zh-Hans"')}${field('phours', '営業時間（分かれば）', p.hours)}${area('pnote', 'メモ', p.note)}`;

/* ---------- 開くもの ---------- */
let lock;
// 読みもの（hon.json）。町と訪問地の名前の横に本の印を出し、押すと読める
let HON = {};
const BOOK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.500C10 4.800 7 4.300 3.500 4.500v13.500c3.500-.2 6.500.3 8.500 2 2-1.700 5-2.200 8.500-2V4.500C17 4.300 14 4.800 12 6.500ZM12 6.500V20" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/></svg>';
const honOf = x => { if (!x) return ''; if (typeof x === 'string') return HON[x] ? x : ''; if (x.place && HON[x.place]) return x.place; const t = x.title || ''; return t ? Object.keys(HON).find(k => (HON[k].m || []).some(m => t.includes(m))) || '' : ''; };
// 予定や行き先のボタンの中に置く印。外側のボタンより先に効く
const honBtn = x => { const k = honOf(x); return k ? `<span class="hon" role="button" data-a="hon" data-v="${k}" aria-label="${esc(HON[k].ja)}の読みもの">${BOOK}</span>` : ''; };
const honTown = k => HON[k] ? `<button class="hont" data-a="hon" data-v="${k}">${BOOK}${esc(HON[k].ja.replace(/の町$/, ''))}</button>` : '';
const TOWN = { 上海: 'city-shanghai', 蘇州: 'city-suzhou' };
const townsOf = d => { const c = [...new Set(plan(d.date).map(x => info(x).p?.city).filter(c => TOWN[c]))]; return (c.length ? c : ['上海']).map(c => honTown(TOWN[c])).join(''); };
const honWide = k => k ? `<button class="btn honw" data-a="hon" data-v="${k}">${BOOK}読みもの</button>` : '';
function openHon(k) {
  const h = HON[k]; if (!h) return;
  const [y, m, dd] = h.date.split('-');
  sheet(h.ja, `<div class="honb"><p class="lead">${esc(h.lead)}</p>${h.secs.map(s => `<h3>${esc(s.h)}</h3><ul>${s.l.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')}<h3>情報の元</h3><ul class="hons">${h.src.map(x => `<li><a href="${esc(x.u)}">${esc(x.t)}</a><span class="tag${x.o ? ' ok' : ''}">${x.o ? '公式' : '非公式'}</span></li>`).join('')}</ul><p class="sub">${+y}年${+m}月${+dd}日に調べました。言い伝えや、のちに変わったことも含みます。</p></div>`,
    !$('#sheet').hidden && $('#sheet').dataset.of || SHB.length ? '<button class="btn" data-a="honback">前の画面へ戻る</button>' : '', 'hon', 'hon|' + k);
}
const cpy = a => a ? ` <button class="cpy" data-a="copy" data-v="${esc(a)}" aria-label="住所をコピー">コピー</button>` : '';
function full(zh, sub) {
  const n = zh.join('').length, size = n > 34 ? 38 : n > 20 ? 46 : 56;
  $('#full').innerHTML = `<p class="sub">${esc(sub)}</p><div class="z" lang="zh-Hans" style="font-size:${size}px">${zh.map((t, i) => t ? `<div${i ? ' class="addr"' : ''}>${i ? esc(t).replace(/([省市区镇路道街弄])(?=.)/g, '$1<wbr>') : esc(t)}</div>` : '').join('')}</div>${zh.length > 2 && zh[2] ? `<button class="btn go2" data-a="copy" data-v="${esc(zh[2])}" style="margin-bottom:10px">住所をコピー</button>` : ''}<button class="btn" data-a="unfull">閉じる</button>`;
  $('#toast').innerHTML = ''; $('#full').hidden = false; $('#full [data-a=unfull]').focus();
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { $('#full').hidden ? l.release() : lock = l; }).catch(() => {});
}
let sheetName = '';
// 重ねて開いた画面の、ひとつ前。of は開き直せる画面の印（item|番号 など）
let SHB = [];
function sheet(title, body, act = '', name = '', of = '') {
  const e = $('#sheet'), was = e.hidden ? '' : e.dataset.of || ''; if (was && was !== of) SHB.push([was, $('#sheet .body').scrollTop]);
  const i = of ? SHB.findIndex(x => x[0] === of) : -1; if (i >= 0) SHB.length = i; e.dataset.of = of;
  sheetName = name; keepX($('#sheet'));
  $('#sheet').innerHTML = `<header><h2>${esc(title)}</h2><button class="x" data-a="close">閉じる</button></header><div class="body">${body}</div>${act ? `<div class="act">${act}</div>` : ''}`;
  $('#sheet').hidden = false; backX($('#sheet')); $('#sheet .x').focus({ preventScroll: true }); fillPhotos();
}
const close = () => { SHB = []; $('#sheet').hidden = true; $('#sheet').innerHTML = ''; sheetName = ''; };
let tt;
function toast(text, undo, label = '元に戻す') {
  clearTimeout(tt);
  $('#toast').innerHTML = `<div><span>${esc(text)}</span>${undo ? `<button>${label}</button>` : ''}</div>`;
  if (undo) $('#toast button').onclick = async () => { $('#toast').innerHTML = ''; await undo(); render(true); };
  tt = setTimeout(() => $('#toast').innerHTML = '', !undo ? 4000 : label === '順番を見る' ? 6000 : 9000);
}
const field = (id, label, v = '', attr = '') => `<label class="f">${label}<input id="${id}" value="${esc(v)}" ${attr}></label>`;
const area = (id, label, v = '') => `<label class="f">${label}<textarea id="${id}">${esc(v)}</textarea></label>`;
const pick = (id, label, opts, v) => `<label class="f">${label}<select id="${id}">${opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
const val = id => $('#' + id).value.trim();
const dayOpts = () => D.days.map(d => [d.date, md(d.date)]);

// 書いた途中のものがあれば、うっかり戻らない
const unsaved = () => {
  if (sheetName === 'form') { if (F.isNew) return false; readForm(); return JSON.stringify(F) !== fwas; }
  if (sheetName === 'gazo' && G?.items.length || sheetName === 'pay' && PY?.items.length || sheetName === 'tori' && (T?.items.length || T?.file)) return true;
  return [...$('#sheet').querySelectorAll('input,textarea,select')].some(e => e.type === 'file' ? false : e.type === 'checkbox' || e.type === 'radio' ? e.checked !== e.defaultChecked : e.tagName === 'SELECT' ? e.selectedIndex !== Math.max(0, [...e.options].findIndex(o => o.defaultSelected)) : e.value !== e.defaultValue);
};
async function goBack() {
  const slide = e => matchMedia('(prefers-reduced-motion:reduce)').matches || e.animate([{ transform: 'translateX(-28px)', opacity: .5 }, { transform: 'none', opacity: 1 }], 180);
  if (!$('#pv').hidden) { pvclose(); return true; }
  if (!$('#full').hidden) { A.unfull(); return true; }
  if (!$('#sheet').hidden) {
    if (unsaved()) { toast('書いた途中のものがあります。やめるときは「閉じる」を押してください。'); return false; }
    const st = SHB.slice(), p = st.pop(); await A.close(); if (!p) { slide($('#main')); return true; }
    const [k, id] = p[0].split('|'); ({ item: openItem, place: openPlace, rec: openRec, hon: openHon })[k](id); if ($('#sheet').hidden) return true;
    SHB = st; $('#sheet .body').scrollTop = p[1]; if (k === 'hon' && !st.length) $('#sheet .act')?.remove(); slide($('#sheet .body')); return true;
  }
  const h = HIS.pop(); if (!h) return false;
  if (S.tab === 'record' && h.s.tab !== 'record') NEW.clear();
  Object.assign(S, h.s); S.end = false; M = null; S.tab !== 'places' ? stopWatch() : S.me && startWatch();
  backing = true; try { render(); } finally { backing = false; } $('#main').scrollTop = h.y; slide($('#main')); return true;
}
// 左から右へのフリック。横に動く列、地図、書く欄から始めたときは何もしない
let fl = null;
const slides = e => { for (; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX) && !(e.classList.contains('pvs') && e.scrollLeft < 2)) return true; return false; };
const flEnd = e => {
  const f = fl, t = e.changedTouches[0]; fl = null; if (!f || held || e.touches.length) return;
  const x = t.clientX - f.x, y = Math.abs(t.clientY - f.y); if (x < 70 || y > x * .5 || e.timeStamp - f.t > 700 || String(getSelection())) return;
  if (e.cancelable) e.preventDefault(); goBack().catch(fail);
};
document.addEventListener('touchstart', e => {
  const t = e.touches[0], el = e.target.nodeType === 1 ? e.target : e.target.parentElement;
  fl = !D || e.touches.length > 1 || el.closest('input,textarea,select,canvas,audio,video,#jo') || slides(el) ? null : { x: t.clientX, y: t.clientY, t: e.timeStamp };
  // 同期で画面が描き直されると、押した部品が消えて document まで届かない。部品そのもので受ける
  if (fl) e.target.addEventListener('touchend', flEnd, { passive: false, once: true });
}, { passive: true });
document.addEventListener('touchcancel', () => { fl = null; });
function openItem(id) {
  const x = plan().find(i => i.id === id); if (!x) return close();
  const n = info(x);
  sheet(n.ja, `${honWide(honOf(x))}<p>${md(x.day)}　${esc(x.time || '時刻なし')}</p>${x.note ? `<p>${esc(x.note)}</p>` : ''}${n.zh || n.addr ? `<p lang="zh-Hans" style="font-size:19px;margin-top:8px">${esc(n.zh)}<br>${esc(n.addr)}${cpy(n.addr)}</p><div class="stack"><button class="btn" data-a="addr" data-v="${id}">住所を見せる</button></div>${goBtns(n)}` : ''}${n.p ? `<div class="stack"><button class="btn" data-a="place" data-v="${n.p.id}">行き先のカードを見る</button></div>` : ''}
<div class="sec" style="padding-inline:0"><h2>予定を変える</h2></div><div class="stack ed" style="margin:0 0 14px"><button class="btn" data-a="itemdel" data-v="${id}">行かなかった（予定から消す）</button><p class="sub">写真と記録は消えません。</p></div>${hasTime(x) ? '<p class="sub">時刻の順に並びます。順番を変えるときは、時刻を変えてください。</p>' : `<div id="ord" class="ed">${ordBox(id)}</div>`}${pick('iday', '日', dayOpts(), x.day)}${field('itime', '時刻', /^\d\d?:\d\d$/.test(x.time || '') ? x.time.padStart(5, '0') : '', 'type="time"')}<div class="stack"><button class="btn" data-a="itemsave" data-v="${id}">日と時刻を変える</button></div>`,
    `<button class="btn save" data-a="done" data-v="${id}">${x.done ? '済みを取り消す' : '済みにする'}</button>`, '', 'item|' + id);
}
function openPlace(id) {
  const p = place(id); if (!p) return; const x = { zh: p.zh, addr: p.addr, p }, own = U.places.some(q => q.id === id && !q.hid), off = U.places.some(q => q.id === id && q.deleted);
  const src = p.src;
  sheet(p.ja, `${honWide(honOf(id))}${pic(p) ? `<img class="photo" style="margin:0 0 4px" src="${pic(p).src}" alt="">${credit(pic(p))}` : ''}<p lang="zh-Hans" style="font-size:24px;font-weight:600">${esc(p.zh)}</p><p lang="zh-Hans">${esc(p.addr || '')}${cpy(p.addr)}</p>${p.near ? `<p style="margin-top:8px"><b>${esc(p.near)}</b></p>` : ''}${p.about ? `<p style="margin-top:8px">${esc(p.about)}</p>` : ''}${p.note ? `<p style="margin-top:8px;white-space:pre-wrap;overflow-wrap:anywhere">${esc(p.note)}</p>` : ''}${U.pnotes[id] ? `<p class="mine" style="margin-top:8px">${esc(U.pnotes[id])}</p>` : ''}${distTo(p) === null ? '' : `<p class="dist" style="margin-top:8px">${dtext(distTo(p))}${posOf(p).rough ? '（位置はおおよそ）' : ''}</p>`}${p.map && /^https:\/\//.test(p.map) ? `<div class="stack"><a class="btn go2" href="${esc(p.map)}">もとの地図のリンクを開く</a></div>` : ''}${visits(id)}${p.ph ? `<img class="photo" data-photo="${esc(p.ph)}" alt="雑誌の写真">` : ''}${p.rec ? `<div class="recbox"><b>${esc(p.rec.by)}のおすすめ</b><p>${esc(p.rec.text)}</p><a href="${esc(p.rec.url)}">もとの記事</a></div>` : ''}<dl class="kv">${[['最寄り駅', p.station], ['営業時間', p.hours], ['予約', p.booking]].map(([k, v]) => own && !v ? '' : `<dt>${k}</dt><dd>${v ? esc(v) : '<span class="tag un">未確認</span>'}</dd>`).join('')}${src ? `<dt>情報の元</dt><dd><span class="tag ${src.official ? 'ok' : 'un'}">${src.official ? '公式' : '非公式'}</span> ${srcLink(src)}</dd><dt>確認日</dt><dd>${esc(p.checked)}</dd>` : ''}</dl>${p.zh || p.addr ? `<button class="btn" data-a="paddr" data-v="${id}">住所を見せる</button>${goBtns(x)}` : ''}<div class="stack"><button class="btn" data-a="pmemo" data-v="${id}">${U.pnotes[id] ? 'メモを書き直す' : 'メモを書く'}</button><button class="btn" data-a="here" data-v="${id}">いまいる所をこの場所の位置にする</button></div>${own ? `<div class="stack"><button class="btn" data-a="placeedit" data-v="${id}">この場所を書き直す</button></div>` : ''}${D.marks.some(m => m.id === id) ? '' : `<div class="stack"><button class="btn" data-a="${off ? 'placeback' : 'placedel'}" data-v="${id}">${off ? 'この行き先を戻す' : 'この行き先を消す'}</button></div>`}${pick('pday', '予定に入れる日', dayOpts(), S.day)}`,
    `<button class="btn save" data-a="padd" data-v="${id}">この日の予定に足す</button>`, '', 'place|' + id);
}

/* ---------- 記録 ---------- */
const KINDS = ['写真', '買った', '食べた', 'ひとこと', '支出'];
const CATS = ['食事', '買い物', '交通', '入場', '宿', 'その他'];
let F = null; // 書きかけ
const draft = () => { try { localStorage.setItem('tabimado-draft', JSON.stringify(F)); } catch (e) {} };
const noDraft = () => { try { localStorage.removeItem('tabimado-draft'); } catch (e) {} };
function openForm(r) {
  F = r || { id: uid('r'), isNew: true, kind: '買った', cat: '買い物', date: today(), title: '', amount: '', place: '', memo: '', photos: [] };
  form();
  readForm(); fwas = JSON.stringify(F);
}
let fwas = ''; // 書き直しを始めたときの中身
function spots() {
  const ids = places().map(p => p.id); if (F.pid && !ids.includes(F.pid) && place(F.pid)) ids.unshift(F.pid);
  return [['', '選ばない'], ...ids.map(i => [i, short(place(i).ja) + (place(i).city === '蘇州' ? '（蘇州）' : '')])];
}
function form() {
  const ph = F.kind === '写真', sp = spot(F); if (sp && !F.pid) { F.pid = sp.id; if (F.place === sp.ja) F.place = ''; }
  sheet(F.isNew ? '残す' : '書き直す', `<div class="chips ed" style="padding:0">${KINDS.map(k => `<button class="chip" data-a="kind" data-v="${k}" aria-pressed="${k === F.kind}">${k}</button>`).join('')}</div>
<div class="thumbs">${F.photos.map(p => `<div><img data-photo="${p}" data-thumb="1" alt="写真"><button data-a="phdel" data-v="${p}" aria-label="この写真を外す"><span>×</span></button></div>`).join('')}</div>
<div class="stack"><label class="btn save pick">写真を選ぶ<input type="file" id="fphoto" accept="image/*" multiple></label></div>
<div class="ed"><p class="lab">訪問地の候補</p><div class="wl2">${byClock(cands(F.date, F.hm || hmOf(F), F.near || (F.isNew && fresh() ? nearby(S.me.at) : []), [F.id]).slice(0, 6), F.date, F.hm || hmOf(F)).map(c => cbtn(c, 'fp', c.v === spotKey(F))).join('')}</div></div>${pick('fpid', '訪問地（すべてから選ぶ）', spots(), F.pid || '')}${ph ? '' : field('ftitle', '名前', F.title)}${ph ? '' : `<label class="f">金額（人民元） <span id="fyen" class="sub">${+F.amount ? '約' + yen(F.amount) : ''}</span><input id="famount" inputmode="decimal" value="${esc(F.amount)}"></label>${pick('fcat', '支出の種類', CATS.map(c => [c, c]), F.cat)}`}${area('fmemo', 'メモ', F.memo)}${field('fplace', '行き先にない場所の名前', F.place)}<div class="two">${field('fdate', '日付', F.date, 'type="date"')}${field('fhm', '時刻', F.hm || (F.isNew ? hmNow() : hmOf(F)), 'type="time"')}</div><label class="chk priv"><input type="checkbox" id="fpriv"${F.priv ? ' checked' : ''}><span>自分だけにする（ほかの2人に送らない）</span></label>`,
    `<button class="btn save" data-a="recsave">保存する</button>`, 'form');
}
function readForm() {
  if (sheetName !== 'form') return;
  const g = (id, k) => { if ($('#' + id)) F[k] = val(id); };
  g('ftitle', 'title'); g('fcat', 'cat'); g('fplace', 'place'); g('fmemo', 'memo'); g('fpid', 'pid'); g('fhm', 'hm'); if ($('#famount')) F.amount = num(val('famount'));
  F.date = val('fdate') || today(); if ($('#fpriv').checked) F.priv = true; else delete F.priv; draft();
}
const num = s => { const n = String(s).replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[,，¥元\s]/g, ''); return n !== '' && isFinite(n) && +n >= 0 ? +n : ''; };
const urls = new Map();
async function photoURL(id, thumb) {
  const k = thumb ? id + '/t' : id;
  if (!urls.has(k)) { const p = await get('photos', id) || await fetchPhoto(id); if (!p) return ''; if (!AR[id]) arSet(id, p.data); if (!urls.has(k)) urls.set(k, URL.createObjectURL(new Blob([thumb && p.thumb || p.data], { type: 'image/jpeg' }))); }
  return urls.get(k);
}
const drop = id => { const u = urls.get(id); if (u) { urls.delete(id); setTimeout(() => URL.revokeObjectURL(u), 1000); } };
// 見えてきた写真だけを開く。枚数が増えても重くしない
const eye = new IntersectionObserver(l => l.forEach(async e => { const i = e.target; if (!e.isIntersecting || i.src) return; eye.unobserve(i); const u = await photoURL(i.dataset.photo, i.dataset.thumb).catch(() => ''); if (u) { i.src = u; i.parentElement.classList.remove('wait'); } else i.parentElement.classList.add('wait'); }), { rootMargin: '300px' });
const fillPhotos = () => document.querySelectorAll('img[data-photo]:not([src])').forEach(i => { eye.unobserve(i); eye.observe(i); }) || fillBubs() || fillNew();

function openRec(id) {
  const r = R.find(x => x.id === id); if (!r) return;
  sheet(r.title || r.kind, `<p><span class="tag">${esc(r.kind)}</span>　${md(r.date)}　${esc(hmOf(r))}${spotName(r) ? '　' + esc(spotName(r)) : ''}${r.who ? '　' + esc(nick(r.who)) : ''}${r.priv ? '　自分だけ' : ''}</p>${+r.amount ? `<p style="margin-top:8px"><b style="font-size:24px">${cny(r.amount)}</b>　約${yen(r.amount)}　<span class="sub">${esc(r.cat)}</span></p>` : ''}${r.to ? `<p style="margin-top:10px">${quote(r)}</p>` : ''}${r.memo ? `<p style="white-space:pre-wrap;margin-top:10px">${esc(r.memo)}</p>` : ''}${r.photos.map(p => `<img class="photo" data-photo="${p}" alt="写真">`).join('')}`,
    canEdit(r) ? `<div class="two"><button class="btn" data-a="recedit" data-v="${id}">書き直す</button><button class="btn" data-a="recdel" data-v="${id}">消す</button></div>` : '', '', 'rec|' + id);
}

/* ---------- 書き出しと受け取り ---------- */
const b64 = buf => new Promise((ok, ng) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = () => ng(f.error); f.readAsDataURL(new Blob([buf])); });
let outFile;
async function makeExport(day) {
  const list = recs().filter(r => !day || dayR(r) === day), parts = [JSON.stringify({ app: 'tabimado', v: 1, kind: 'records', made: new Date().toISOString(), rate: rateNow(), records: list }).slice(0, -1), ',"photos":['];
  let n = 0;
  for (const r of list) for (const id of r.photos) { const p = await get('photos', id); if (p) parts.push((n++ ? ',' : '') + JSON.stringify({ id, data: await b64(p.data) })); }
  parts.push(']}');
  return { file: new File(parts, `tabi-${day || 'all'}-${today()}.json`, { type: 'application/json' }), text: `記録${list.length}件、写真${n}枚` };
}
function offer(o) {
  outFile = o.file;
  sheet('ファイルができました', `<p>${esc(o.text)}（${(o.file.size / 1048576).toFixed(1)}MB）</p><p class="sub">「“ファイル”に保存」を選ぶか、AirDropで渡します。</p>`, '<button class="btn save" data-a="share">共有する</button>');
}
function download() {
  const u = URL.createObjectURL(outFile), a = document.createElement('a'); a.href = u; a.download = outFile.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4);
}
async function share() {
  if (navigator.canShare && navigator.canShare({ files: [outFile] })) {
    try { await navigator.share({ files: [outFile] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  download();
}
const isStr = (o, ks) => ks.every(k => o[k] === undefined || o[k] === null || typeof o[k] === 'string' || typeof o[k] === 'number');
const okId = x => x && typeof x === 'object' && /^[\w-]{1,60}$/.test(x.id);
async function receive(file) {
  let j; try { j = JSON.parse(await file.text()); } catch (e) { return toast('このファイルは読めませんでした。'); }
  if (!j || j.app !== 'tabimado') return toast('このアプリのファイルではありません。');
  const arr = v => Array.isArray(v) ? v.filter(okId) : [];
  if (j.kind === 'plan') {
    const good = (l, ks) => arr(l).filter(x => isStr(x, ks));
    const merge = (cur, add) => { const m = new Map(cur.map(x => [x.id, x])); add.forEach(x => m.set(x.id, x)); return [...m.values()]; };
    U.items = merge(U.items, good(j.items, ['title', 'zh', 'addr', 'time', 'note', 'place', 'tag', 'pos']).filter(x => dayOf(x.day)));
    // 組み直した工程: 書いてある日の、カードから足した予定を外し、時刻と順番を新しいものにそろえる。名前を書いて足した予定は残す
    if (Array.isArray(j.redo)) {
      const ids = new Set(arr(j.items).map(x => x.id));
      for (const x of U.items) if (!ids.has(x.id) && x.place && j.redo.includes((U.edits[x.id] || {}).day || x.day)) U.edits[x.id] = { ...U.edits[x.id], off: true };
      for (const k of ids) if (U.edits[k]) { const { day, time, pos, off, ...rest } = U.edits[k]; U.edits[k] = rest; }
    }
    const okAt = a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) && Math.abs(a[0]) <= 85 && Math.abs(a[1]) <= 180;
    arr(j.places).forEach(p => { if (!okAt(p.at)) delete p.at; });
    U.places = merge(U.places, good(j.places, ['ja', 'zh', 'addr', 'city', 'type', 'near', 'station', 'hours', 'booking', 'note']));
    U.bookings = merge(U.bookings, good(j.bookings, ['title', 'zh', 'addr']).filter(b => !b.lines || Array.isArray(b.lines)));
    if (j.edits && typeof j.edits === 'object') for (const k in j.edits) if (/^[\w-]{1,60}$/.test(k)) U.edits[k] = { ...U.edits[k], ...j.edits[k] };
    if (j.notes && typeof j.notes === 'object') for (const k in j.notes) if (/^[\w-]{1,60}$/.test(k) && !U.notes[k]) U.notes[k] = j.notes[k];
    if (j.days && typeof j.days === 'object') for (const k in j.days) if (dayOf(k) && isStr(j.days[k] || {}, ['city', 'rain'])) U.days[k] = { city: j.days[k].city, rain: j.days[k].rain, ...((U.days[k] || {}).no ? { no: U.days[k].no } : {}) };
    if (j.pnotes && typeof j.pnotes === 'object') for (const k in j.pnotes) if (/^[\w-]{1,60}$/.test(k) && typeof j.pnotes[k] === 'string' && !U.pnotes[k]) U.pnotes[k] = j.pnotes[k];
    if (j.ats && typeof j.ats === 'object') for (const k in j.ats) { const a = j.ats[k]; if (/^[\w-]{1,60}$/.test(k) && okAt(a) && !U.ats[k]) U.ats[k] = a; }
    setDays(); await saveU(); S.tab = 'today'; render(); return toast('予定と予約を受け取りました。');
  }
  if (j.kind !== 'records') return toast('このファイルは読めませんでした。');
  let n = 0;
  for (const p of arr(j.photos)) if (typeof p.data === 'string') await put('photos', { id: p.id, data: Uint8Array.from(atob(p.data), c => c.charCodeAt(0)).buffer });
  for (const r of arr(j.records)) {
    const old = R.find(x => x.id === r.id); if (old && (old.updated || '') >= (r.updated || '')) continue;
    if (!/^\d{4}-\d\d-\d\d$/.test(r.date) || !Array.isArray(r.photos)) continue;
    r.photos = r.photos.filter(p => /^[\w-]{1,60}$/.test(p)); r.at = String(r.at || ''); r.amount = num(r.amount ?? ''); await put('records', r); R = R.filter(x => x.id !== r.id); R.push(r); n++; changed();
  }
  render(); toast(`記録を${n}件受け取りました。`);
}

/* ---------- 音 ---------- */
const voice = () => { try { return speechSynthesis.getVoices().find(v => /^zh[-_](CN|Hans)/i.test(v.lang)); } catch (e) { return null; } };
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => { if (D && S.tab === 'words') render(true); });

/* ---------- 操作 ---------- */
// その日のどこに入っているかを、前後の予定の名前で言う
function spotIn(id) {
  const x = plan().find(i => i.id === id); if (!x) return '';
  const l = plan(x.day), i = l.findIndex(y => y.id === id), n = y => `「${short(info(y).ja)}」`, a = l[i - 1], b = l[i + 1];
  return a ? `${n(a)}の次` : b ? `いちばん上、${n(b)}の前` : 'この日のはじめの予定';
}
function ordBox(id) {
  const x = plan().find(i => i.id === id), l = plan(x.day), i = l.findIndex(y => y.id === id), b = l[i + 1];
  return `<p class="ordt" role="status" aria-live="polite">いまは <b>${esc(spotIn(id))}</b>${i && b ? `、「${esc(short(info(b).ja))}」の前` : i ? '（いちばん下）' : ''}</p><div class="two"><button class="btn" data-a="up" data-v="${id}"${i ? '' : ' disabled'}>↑ 上へ</button><button class="btn" data-a="down" data-v="${id}"${b ? '' : ' disabled'}>↓ 下へ</button></div><ol class="ord">${l.map((y, k) => `<li${y.id === id ? ' class="me" aria-current="true"' : ''}><span>${k + 1}</span><time>${esc(hasTime(y) ? y.time : '')}</time><b>${esc(short(info(y).ja))}</b>${y.id === id ? '<em>これ</em>' : y.done ? '<small>済み</small>' : ''}</li>`).join('')}</ol>`;
}
async function move(id, dir) {
  const x = plan().find(i => i.id === id); if (hasTime(x)) return toast('時刻の順に並びます。順番は時刻で変えてください。');
  const l = plan(x.day), i = l.findIndex(y => y.id === id), j = i + dir;
  if (j < 0 || j >= l.length) return toast(dir < 0 ? 'いちばん上です。' : 'いちばん下です。');
  [l[i], l[j]] = [l[j], l[i]];
  l.forEach((y, k) => U.edits[y.id] = { ...U.edits[y.id], pos: (k + 1) * 1000 });
  await saveU(); render(true); const o = $('#ord'); if (o) o.innerHTML = ordBox(id); else toast(`${spotIn(id)}にしました。`);
}
const last = day => Math.max(0, ...plan(day).map(x => x.pos)) + 1000;
const A = {
  view: v => { S.view = v; M = null; render(); },
  unfilter: () => { S.pday = S.show = ''; M = null; render(); },
  locate, mall: () => { mapAll($('#map')); mapDraw(); }, mnear: () => { mapNear($('#map')); mapDraw(); }, mzoom: v => { mapZoom(+v); mapDraw(); },
  here: async v => { if (!navigator.geolocation) return toast('このiPhoneでは現在地を使えません。'); toast('現在地を調べています。'); let q; try { q = await ask({ enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }); } catch (e) { return toast('現在地が分かりませんでした。位置情報の許可を確かめてください。'); } const old = U.ats[v]; U.ats[v] = [+q.coords.latitude.toFixed(5), +q.coords.longitude.toFixed(5)]; await saveU(); toast(`いまいる所を位置にしました。誤差は約${Math.round(q.coords.accuracy)}mです。`, () => { if (old) U.ats[v] = old; else delete U.ats[v]; return saveU(); }); },
  tab: v => { if (S.tab === 'record' && v !== 'record') NEW.clear(); S.tab = v; if (v !== 'places') stopWatch(); else if (S.me) startWatch(); if (v === 'record') { const t = tnow(); if (S.rday === null || S.rseen !== t) { S.rday = dayOf(t) || recs().some(r => dayR(r) === t) ? t : ''; S.rseen = t; } if (S.rday === t) S.end = true; here1(); } if (v === 'today' && dayOf(today())) S.day = today(); render(); },
  day: v => { S.day = v; render(); },
  city: v => { S.city = v; M = null; render(true); }, type: v => { S.type = v; M = null; render(true); }, pday: v => { S.pday = v; render(true); },
  wcat: v => { S.wcat = v; S.word = null; render(); }, word: v => { S.word = v; render(); }, rec: v => { S.rec = v; render(); }, rday: v => { S.rday = v; S.end = v === tnow(); render(); },
  hon: v => openHon(v), honback: () => goBack(),
  close: async () => { if (sheetName === 'form' && !F.isNew) noDraft(); else if (sheetName === 'form') { readForm(); if (F.title || F.memo || F.photos.length || F.amount !== '') toast('書きかけは残してあります。もう一度開くと続きから書けます。'); else noDraft(); } close(); render(true); },
  item: openItem, place: openPlace,
  go: v => { const x = info(plan().find(i => i.id === v)); sheet('ここへ行く', `<h3>${esc(x.ja)}</h3><p lang="zh-Hans">${esc(dest(x))}</p>${goBtns(x)}<p class="sub" style="margin-top:14px">地図が開かないときや、違う場所が出たときは、住所を運転手や駅員に見せてください。</p>`, `<button class="btn" data-a="addr" data-v="${v}">住所を見せる</button>`); },
  addr: v => { const x = info(plan().find(i => i.id === v)); full(['请送我们到这里。', x.zh, x.addr], `${x.ja}（ここまで行ってください）`); },
  paddr: v => { const p = place(v); full(['请送我们到这里。', p.zh, p.addr], `${p.ja}（ここまで行ってください）`); },
  bkaddr: v => { const b = bookings().find(x => x.id === v); full(['请送我们到这里。', b.zh, b.addr], `${b.title}（ここまで行ってください）`); },
  big: v => { const w = D.phrases.find(p => p.id === v); full([w.zh], w.ja); },
  unfull: () => { $('#full').hidden = true; if (lock) { lock.release().catch(() => {}); lock = null; } },
  say: v => { const u = new SpeechSynthesisUtterance(D.phrases.find(p => p.id === v).zh); u.lang = 'zh-CN'; u.voice = voice(); u.rate = .85; speechSynthesis.cancel(); speechSynthesis.speak(u); },
  dmap, up: v => move(v, -1), down: v => move(v, 1),
  done: async v => { const x = plan().find(i => i.id === v); await edit(v, { done: !x.done }); close(); render(true); },
  itemsave: async v => { const x = plan().find(i => i.id === v), day = val('iday'); await edit(v, { day, time: val('itime') || x.time || '', ...(day !== x.day ? { pos: last(day) } : {}) }); close(); render(true); toast(`${md(day)}の、${spotIn(v)}に入れました。`); },
  itemdel: async v => { await edit(v, { off: true }); close(); render(true); toast('予定から消しました。写真と記録は残っています。', () => edit(v, { off: false })); },
  ptidy: () => { S.ptidy = !S.ptidy; render(true); },
  itemgone: () => sheet('消した予定', plan(S.day || D.days[0].date, true).map(x => `<div class="card row" style="margin-inline:0"><span><b>${esc(x.time || '')}　${esc(info(x).ja)}</b></span><button class="btn small" data-a="itemback" data-v="${x.id}">戻す</button></div>`).join('') || '<p>ありません。</p>', '', 'itemgone'),
  itemback: async v => { await edit(v, { off: false }); close(); render(true); toast('予定に戻しました。'); },
  itemnew: () => sheet('予定を足す', `${field('ntitle', '名前')}${field('ntime', '時刻', '', 'type="time"')}${field('nzh', '中国語の名前（分かれば）', '', 'lang="zh-Hans"')}${field('naddr', '中国語の住所（分かれば）', '', 'lang="zh-Hans"')}${area('nnote', 'メモ')}`, '<button class="btn save" data-a="itemadd">この日に足す</button>'),
  itemadd: async () => { if (!val('ntitle')) return toast('名前を入れてください。'); U.items.push({ id: uid('i'), day: S.day, pos: last(S.day), title: val('ntitle'), time: val('ntime'), zh: val('nzh'), addr: val('naddr'), note: val('nnote') }); await saveU(); close(); render(true); },
  padd: async v => { const day = val('pday'); const id = uid('i'); U.items.push({ id, day, pos: last(day), place: v }); await saveU(); close(); render(true); toast(`${md(day)}の、${spotIn(id)}に足しました。`, () => { openItem(id); setTimeout(() => $('#ord')?.scrollIntoView(), 60); }, '順番を見る'); },
  show: v => { S.show = v; render(true); },
  rainy: () => { const c = wxCity(dayOf(S.day)); S.tab = 'places'; S.view = 'list'; S.city = c; S.type = ''; S.pday = ''; S.show = 'indoor'; render(); },
  placenew: () => sheet('行き先を足す', `<div class="stack" style="margin-top:0"><button class="btn go" data-a="gazou">百度の店の画像から足す</button><button class="btn go2" data-a="zasshi">雑誌の写真から足す</button><button class="btn go2" data-a="google">Googleマップから足す</button></div><h3 style="margin-top:20px">自分で1か所ずつ足す</h3>` + place1({}), '<button class="btn save" data-a="placeadd">足す</button>'),
  placeedit: v => sheet('場所を書き直す', place1(U.places.find(x => x.id === v)), `<button class="btn save" data-a="placeadd" data-v="${v}">保存する</button>`),
  pread: () => { const t = val('ppaste'); if (!t) return toast('コピーした文章を上の欄に貼りつけてください。'); const p = readPaste(t); if (p.zh) { $('#pzh').value = p.zh; if (!val('pja')) $('#pja').value = p.zh; } if (p.addr) $('#paddr').value = p.addr; $('#pcity').value = p.city; if (!val('pnote') && p.url) $('#pnote').value = p.url; toast(p.addr ? '名前と住所を入れました。合っているか見てください。' : p.zh ? '名前だけ入れました。住所は見つかりませんでした。' : '読み取れませんでした。下の欄に直接入れてください。'); },
  placeadd: async v => { if (!val('pja')) return toast('名前を入れてください。'); const o = { ja: val('pja'), zh: val('pzh'), addr: val('paddr'), city: val('pcity'), hours: val('phours'), note: val('pnote') }, old = v && U.places.find(x => x.id === v), id = old ? v : uid('p'); old ? Object.assign(old, o) : U.places.push({ id, type: '見つけた', ...o }); await saveU(); close(); render(true); openPlace(id); toast(old ? '保存しました。' : '足しました。下で予定に入れる日を選べます。'); },
  pmemo: v => sheet('メモ（3人で見られます）', area('pmtext', esc(place(v).ja), U.pnotes[v]), `<button class="btn save" data-a="pmemosave" data-v="${v}">保存する</button>`),
  pmemosave: async v => { const t = val('pmtext'); if (t) U.pnotes[v] = t; else delete U.pnotes[v]; await saveU(); render(true); openPlace(v); toast('保存しました。'); },
  copy: async v => { try { await navigator.clipboard.writeText(v); toast('コピーしました。DiDiや百度地図の検索に貼りつけられます。'); } catch (e) { toast('コピーできませんでした。文字を長押しして選んでください。'); } },
  net: async (v, b) => { b.disabled = true; b.textContent = '取っています'; const g = await net(true); render(true); toast(g ? '新しい天気と為替を取りました。' : '取れないものがありました。前に取った値を使います。'); },
  rateauto: async () => { U.rate = null; await saveU(); render(true); },
  placedel: async v => { const n = place(v).ja; let p = U.places.find(x => x.id === v); if (!p) U.places.push(p = { id: v, hid: true }); p.deleted = true; await saveU(); close(); render(true); toast(`「${n}」を消しました。`, () => { delete p.deleted; return saveU(); }); },
  placeback: async v => { delete U.places.find(x => x.id === v).deleted; await saveU(); render(true); if (gonePlaces().length && sheetName === 'gone') A.placegone(); else close(); toast('行き先を戻しました。'); },
  placegone: () => sheet('消した行き先', gonePlaces().map(x => `<div class="card row" style="margin-inline:0"><span><b>${esc(place(x.id).ja)}</b></span><button class="btn small" data-a="placeback" data-v="${x.id}">戻す</button></div>`).join(''), '', 'gone'),
  tidy: () => { S.tidy = !S.tidy; render(true); },
  recnew: () => { let d; try { d = JSON.parse(localStorage.getItem('tabimado-draft')); } catch (e) {} openForm(d && d.isNew ? d : null); },
  kind: v => { readForm(); F.kind = v; if (v === '買った') F.cat = '買い物'; if (v === '食べた') F.cat = '食事'; draft(); form(); },
  roll, rolled, pvopen, pvclose, syncnow: () => { ON = null; return sync().then(ok => toast(ok ? '合わせました。' : syncText())); },
  syncoff: async () => { Y.off = !Y.off; await saveY(); render(true); if (!Y.off) sync(); },
  login: () => sheet('ログイン', `<p>はじめの1回だけです。自分の名前を選び、Supabaseで決めたパスワードを入れます。</p>${pick('lwho', 'だれが使うiPhoneですか', WHO, AU && WHO.find(w => w[1] === nick(AU.who))?.[0] || 'honnin')}${field('lpass', 'パスワード', '', 'type="password" autocomplete="current-password"')}<p id="lerr" class="lerr" role="alert"></p>`, '<button class="btn save" data-a="logingo">ログインする</button>', 'login'),
  logingo: async (v, b) => { b.disabled = true; b.textContent = '確かめています'; let e; try { e = await login(val('lwho'), $('#lpass').value); } catch (x) { console.warn(x); e = 'つながりませんでした。電波のある所でもう一度押してください。'; } if (e) { if ($('#lerr')) $('#lerr').textContent = e; b.disabled = false; b.textContent = 'ログインする'; return; } close(); if (viewer()) A.tab('record'); else render(); toast('ログインしました。送り合っています。'); await sync(); render(true); },
  phdel: v => { readForm(); F.photos = F.photos.filter(p => p !== v); draft(); form(); },
  recsave: async () => {
    const raw = $('#famount') ? val('famount') : ''; readForm();
    if (raw && F.amount === '') return toast('金額は数字だけで入れてください。');
    if (!F.title && !F.memo && !F.photos.length && F.amount === '') return toast('写真、名前、金額、メモのどれかを入れてください。');
    const r = strip(F), old = R.find(x => x.id === r.id); r.at ||= new Date().toISOString(); r.who ||= AU ? AU.who : '';
    if (r.priv) for (const p of r.photos) if (Y.up[p]) { delete Y.up[p]; Y.delp = [...(Y.delp || []), p]; } if (!r.priv) Y.delp = (Y.delp || []).filter(p => !r.photos.includes(p));
    if (old) for (const p of old.photos) if (!r.photos.includes(p)) gone(p);
    try { await saveRec(r); } catch (e) { return fail(e); }
    // 直した記録が、画面の同じ高さに見えるまま戻す。見えない所にあるときだけ、そこまで動かす
    const spotEl = () => r.photos.map(p => document.querySelector(`#main .tl[data-v="${p}"]`)).find(Boolean) || document.querySelector(`#main [data-r="${r.id}"]`), stay = S.tab === 'record', was = stay && old && old.date === r.date && old.hm === r.hm ? spotEl()?.getBoundingClientRect().top : undefined;
    F = null; noDraft(); close(); S.tab = 'record'; if (S.rday) S.rday = dayR(r); if (S.rec === 'photo' && !r.photos.length) S.rec = 'all'; render(stay);
    const e = spotEl(), m = $('#main'); if (e) { if (was !== undefined) m.scrollTop += e.getBoundingClientRect().top - was; const b = e.getBoundingClientRect(), v = m.getBoundingClientRect(); if (b.bottom < v.top + 60 || b.top > v.bottom - 60) e.scrollIntoView({ block: 'center' }); }
    toast('保存しました。');
  },
  recopen: openRec,
  recedit: v => canEdit(R.find(r => r.id === v)) && openForm(JSON.parse(JSON.stringify(R.find(r => r.id === v)))),
  phrm: v => rmPhoto(v), pvedit: v => { pvclose(); A.recedit(v); },
  recdel: async v => { const r = R.find(x => x.id === v); if (!canEdit(r)) return; r.deleted = Date.now(); await put('records', r).catch(fail); changed(); setTimeout(purge, 12000); close(); render(true); toast('記録を消しました。', () => { delete r.deleted; changed(); return put('records', r).catch(fail); }); },
  bkedit: v => { const n = U.notes[v] || {}; sheet(bookings().find(b => b.id === v).title, `${field('bno', '予約番号', n.no, 'autocomplete="off"')}${area('bmemo', 'メモ', n.memo)}<p class="sub" style="margin-top:12px">このiPhoneの中だけに残ります。パスポート番号とカード番号は入れないでください。</p>${U.bookings.some(b => b.id === v) ? `<div class="stack"><button class="btn" data-a="bkdel" data-v="${v}">この予約を消す</button></div>` : ''}`, `<button class="btn save" data-a="bksave" data-v="${v}">保存する</button>`); },
  bksave: async v => { U.notes[v] = { no: val('bno'), memo: val('bmemo') }; await saveU(); close(); render(true); toast('保存しました。'); },
  bknew: () => sheet('予約を足す', `${field('btitle', '名前（宿、列車、入場など）')}${field('bline', '日付と時刻')}${field('bzh', '中国語の名前（分かれば）', '', 'lang="zh-Hans"')}${field('baddr', '中国語の住所（分かれば）', '', 'lang="zh-Hans"')}${field('bno', '予約番号', '', 'autocomplete="off"')}`, '<button class="btn save" data-a="bkadd">足す</button>'),
  bkadd: async () => { if (!val('btitle')) return toast('名前を入れてください。'); const id = uid('b'); U.bookings.push({ id, title: val('btitle'), lines: [val('bline')].filter(Boolean), zh: val('bzh'), addr: val('baddr') }); U.notes[id] = { no: val('bno'), memo: '' }; await saveU(); close(); render(true); },
  bkdel: async v => { const b = U.bookings.find(x => x.id === v); b.deleted = true; await saveU(); close(); render(true); toast('予約を消しました。', () => { delete b.deleted; return saveU(); }); },
  rate: () => sheet('レートを書き換える', field('rjpy', '1元は何円ですか', rate(), 'inputmode="decimal"'), '<button class="btn save" data-a="ratesave">保存する</button>'),
  ratesave: async () => { const n = num(val('rjpy')); if (!n) return toast('数字を入れてください。'); U.rate = { jpy: n, date: today() }; await saveU(); close(); render(true); },
  exp: () => { const ds = [...new Set(recs().map(dayR))].sort(); if (!ds.length) return toast('書き出す記録がまだありません。'); sheet('記録を書き出す', `<p>写真が多いときは、1日ずつ書き出すとファイルが小さくなります。</p>${pick('eday', '書き出す日', [['', 'すべての日'], ...ds.map(d => [d, md(d)])], '')}`, '<button class="btn save" data-a="expmake">ファイルを作る</button>'); },
  expmake: async (v, b) => { b.disabled = true; b.textContent = '作っています'; try { offer(await makeExport(val('eday'))); } catch (e) { console.error(e); close(); toast('作れませんでした。1日ずつ書き出してください。'); } },
  exp2: () => offer({ file: new File([JSON.stringify({ app: 'tabimado', v: 1, kind: 'plan', items: U.items, places: U.places, bookings: U.bookings, edits: U.edits, notes: U.notes, days: U.days, pnotes: U.pnotes, ats: U.ats })], 'tabi-yotei.json', { type: 'application/json' }), text: '予定と予約（予約番号とメモを含みます。もう1台のiPhoneにだけ渡してください）' }),
  share, update: () => { S.updating = true; S.reg.waiting?.postMessage('update'); }
};
// 見るだけの人には、書く操作を出さない。本当の守りは Supabase の側にある
const WRITE = ['wph', 'pwhere', 'koutei', 'kogo', 'recnew', 'kind', 'arrive', 'where', 'wset', 'wname', 'lopen', 'lpaste', 'lset', 'lgo', 'ladd', 'qpid', 'roll', 'rolled', 'up', 'down', 'done', 'itemsave', 'itemdel', 'itemback', 'itemgone', 'ptidy', 'itemnew', 'itemadd', 'padd', 'placenew', 'zasshi', 'google', 'gazou', 'gsave', 'payin', 'pysave', 'odd', 'oddfix', 'odddel', 'chk', 'chkok', 'chkdel', 'tsave', 'placeedit', 'placeadd', 'placedel', 'placeback', 'placegone', 'tidy', 'pmemo', 'pmemosave', 'here', 'bkedit', 'bksave', 'bknew', 'bkadd', 'bkdel', 'exp2'];
document.head.insertAdjacentHTML('beforeend', `<style>${WRITE.map(a => `.viewer [data-a="${a}"]`).join()},.viewer .ed,.viewer label:has(#imp),.viewer #sheet .f:not(:has(#lwho,#lpass,#rjpy,#eday,#fmemo,#fdate,#fhm)){display:none!important}</style>`);
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && viewer() && WRITE.includes(b.dataset.a)) return; if (b) Promise.resolve(A[b.dataset.a](b.dataset.v, b)).catch(fail); });
document.addEventListener('input', e => { if (e.target.id === 'cc') { const n = num(e.target.value); $('#cj').value = n === '' ? '' : Math.round(n * rate()); } if (e.target.id === 'cj') { const n = num(e.target.value); $('#cc').value = n === '' ? '' : Math.round(n / rate() * 100) / 100; } if (e.target.id === 'famount') { const n = num(e.target.value); $('#fyen').textContent = n ? '約' + yen(n) : ''; } if (sheetName === 'form' && e.target.id !== 'fphoto') readForm(); });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.c) { U.checks[t.dataset.c] = t.checked; saveU(); }
  if (t.id === 'imp' && t.files[0]) { const f = t.files[0]; await receive(f).catch(fail); t.value = ''; }
  if (t.id === 'fpid' && F) F.touched = true;
  if (t.id === 'fshoot' && t.files[0] && !viewer()) { const f = t.files[0]; t.value = ''; await shoot(f).catch(err => { console.error(err); toast('この写真は残せませんでした。もう一度撮ってください。'); }); }
  if (t.id === 'fpick' && t.files.length) { const files = [...t.files]; t.value = ''; await pickMany(files); }
  if (t.id === 'fphoto' && t.files.length) {
    readForm(); const f = F, files = [...t.files]; toast('写真を入れています。');
    for (const x of files) try { const m = readExif(await x.arrayBuffer()), id = await addPhoto(x); if (f.isNew && !f.photos.length && m.date) { f.date = m.date; f.hm = m.hm; if (!f.pid) f.pid = guess(m.at, m.date, m.hm); } f.photos.push(id); if (m.date) f.pt = { ...f.pt, [id]: `${m.date}T${m.hm}:${m.s}` }; } catch (err) { console.error(err); toast('入れられない写真がありました。'); }
    const at = p => f.pt && f.pt[p] || `${f.date}T${f.hm || '99'}`; f.photos.sort((a, b) => at(a).localeCompare(at(b)));
    if (F === f && sheetName === 'form') { const k = { date: f.date, hm: f.hm, pid: f.pid }; readForm(); Object.assign(F, k); form(); toast('写真を入れました。'); }
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#pv').hidden) pvclose(); else if (!$('#full').hidden) A.unfull(); else if (!$('#sheet').hidden) A.close(); } });
// 画面に戻ったとき、日付が変わっていれば今日へ進める
let seen = today();
document.addEventListener('visibilitychange', () => { if (document.hidden) { NEW.clear(); return stopWatch(); } if (!D) return; if (today() !== seen) { seen = today(); if (dayOf(seen)) S.day = seen; } if (S.tab === 'places' && S.me) startWatch(); if (S.tab === 'today' && $('#sheet').hidden) render(true); S.reg?.update().catch(() => {}); net(); sync(); });
addEventListener('online', () => { if (D && db) { net(); sync(); } });
setInterval(() => { if (D && !document.hidden) sync(); }, 45000);
setInterval(() => { if (D && S.tab === 'today' && !document.hidden && $('#sheet').hidden && $('#full').hidden) render(true); }, 60000);

/* ---------- はじまり ---------- */
async function worker() {
  if (!('serviceWorker' in navigator)) { S.offline = 'このブラウザでは、電波なしで開けません。'; return; }
  S.offline = '電波なしで開く用意をしています。';
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (S.updating) location.reload(); });
  const reg = S.reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  const waiting = () => { if (reg.waiting && navigator.serviceWorker.controller) { S.update = true; if ($('#sheet').hidden) render(true); } };
  waiting();
  reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') waiting(); }); });
  await navigator.serviceWorker.ready;
  setTimeout(yomiGet, 1500); S.offline = '電波がなくても開けます。'; if (S.tab === 'ready' && $('#sheet').hidden) render(true); else if (!had) toast('電波なしで開く用意ができました。');
}
(async () => {
  if (document.readyState === 'loading') await new Promise(ok => document.addEventListener('DOMContentLoaded', ok)); // kiroku.js まで読んでから始める
  try {
    D = await (await fetch('./data.json')).json();
    MI = await fetch('./michi.json').then(r => r.ok ? r.json() : null).catch(() => null);
    HON = await fetch('./hon.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    db = await openDB();
    U = { ...U, ...await get('kv', 'user') };
    setDays(); R = await all('records');
    await startSync();
    await purge(0); arFill().catch(() => {});
  } catch (e) { console.error(e); $('#main').innerHTML = `<div class="pad"><h2>開けませんでした</h2><p>一度アプリを閉じて、もう一度開いてください。だめなときは、しおりの画像を使ってください。</p></div>`; return; }
  S.day = dayOf(today()) ? today() : today() > D.days[D.days.length - 1].date ? D.days[D.days.length - 1].date : D.days[0].date;
  if (viewer()) A.tab('record'); else render();
  loadPics().catch(e => console.warn(e));
  net(); sync(); if (location.hash === '#joei') joOpen();
  navigator.storage?.persist?.().catch(() => {});
  worker().catch(e => { console.error(e); S.offline = '電波なしで開く用意ができていません。電波のある所で開き直してください。'; if (S.tab === 'ready') render(true); });
})();
