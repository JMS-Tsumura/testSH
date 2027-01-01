'use strict';
/* 旅の窓: 3人で見るための同期。iPhoneの中の保存が元で、つながったときだけ送り合う。
   ここに書くのは公開してよい鍵(sb_publishable_)とアドレスだけ。秘密の鍵とパスワードは絶対に書かない。
   だれが書けるかは Supabase の側の決まりで守っている。 */
const SB = { url: 'https://lzcxqtgijzmyvkwxfqex.supabase.co', key: 'sb_publishable_bejMna9UOIKgnaVjPz9VvQ_T4Mgdfhr' };
// 画面に出す呼び名。保存と同期の中身は、もとの「本人、娘、妻」のまま
const NICK = { 本人: 'ちちし', 娘: 'ぺもし', 妻: 'らこし' }, nick = w => NICK[w] || w || '';
const WHO = [['honnin', 'ちちし'], ['musume', 'ぺもし'], ['tsuma', 'らこし']];
const PID = /^[\w-]{1,60}$/;

/* ---------- 前と変わったものを見つける ---------- */
let Y = null, AU = null; // Y: 同期の控え { m: { 'rec/id': [直した時刻, 中身の印, 送り待ち] }, rev, up, delp, off, last }
const saveY = () => put('kv', Y, 'sync').catch(e => console.error(e));
const canon = v => Array.isArray(v) ? '[' + v.map(x => canon(x === undefined ? null : x)).join() + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join() + '}' : JSON.stringify(v ?? null);
const sig = v => { const s = canon(v); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length; };
// 送るもの。予約、予約番号、現在地から入れた位置、チェック、レートは入れない
function mine() {
  const o = new Map();
  for (const r of R) o.set('rec/' + r.id, r.deleted || r.priv ? null : r);
  for (const x of U.items) o.set('item/' + x.id, x);
  for (const x of U.places) o.set('place/' + x.id, x);
  for (const k in U.edits) o.set('edit/' + k, U.edits[k]);
  for (const k in U.pnotes) o.set('pnote/' + k, U.pnotes[k]);
  for (const k in U.days) o.set('day/' + k, U.days[k]);
  return o;
}
function mark() {
  if (!Y) return 0;
  const now = Date.now(), o = mine(); let n = 0;
  for (const [k, v] of o) {
    const s = v === null ? '' : sig(v), e = Y.m[k];
    if (e ? e[1] === s : v === null) continue;
    Y.m[k] = [Y.base ? (k.startsWith('rec/') && Date.parse(v && v.updated)) || 1 : Math.max(now, e ? e[0] + 1 : 0), s, 1]; n++;
  }
  // 消したメモ
  for (const k in Y.m) if (k.startsWith('pnote/') && !o.has(k) && Y.m[k][1] !== '') { Y.m[k] = [Math.max(now, Y.m[k][0] + 1), '', 1]; n++; }
  delete Y.base; if (n) saveY(); return n;
}
let later = 0;
const changed = () => { if (mark()) { clearTimeout(later); later = setTimeout(sync, 1500); } };

/* ---------- つなぐ ---------- */
const ready = () => !!(SB.url && SB.key);
const viewer = () => !!(AU && AU.role === 'view'); // 妻: 自分のひとことと写真(w_ で始まるもの)だけ送れる
const own = k => !viewer() || /^(rec\/)?w_/.test(k);
class Out extends Error {}
async function http(path, o = {}, ms = 20000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(SB.url + path, { cache: 'no-store', ...o, signal: c.signal, headers: { apikey: SB.key, ...o.headers } }); return { ok: r.ok, status: r.status, body: o.raw && r.ok ? await r.arrayBuffer() : await r.text() }; } finally { clearTimeout(t); }
}
const json = r => { try { return JSON.parse(r.body); } catch (e) { return null; } };
let ref = null;
function token(force) {
  if (!AU) throw new Out('ログインしていません');
  if (!force && AU.exp > Date.now() + 60000) return AU.at;
  return ref ||= (async () => {
    const r = await http('/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: AU.rt }) }), j = json(r);
    if (!r.ok || !j || !j.access_token) { if (r.status === 400 || r.status === 401 || r.status === 403) { AU.dead = true; await put('kv', AU, 'auth'); throw new Out('もう一度ログインしてください'); } throw new Error('auth ' + r.status); }
    Object.assign(AU, { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }); delete AU.dead; await put('kv', AU, 'auth'); return AU.at;
  })().finally(() => { ref = null; });
}
async function api(path, o = {}, ms) {
  const go = async f => http(path, { ...o, headers: { ...o.headers, authorization: 'Bearer ' + await token(f) } }, ms);
  let r = await go(); if (r.status === 401 || (r.status === 400 && typeof r.body === 'string' && /jwt|\bexp\b|Unauthorized/i.test(r.body) && !/row-level/i.test(r.body))) r = await go(true); // 写真の置き場所は、期限切れを400で返す
  return r;
}
async function login(who, pass) {
  const r = await http('/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: who + '@example.com', password: pass }) }), j = json(r);
  if (!r.ok || !j || !j.access_token) return r.status === 400 ? 'パスワードが違うか、まだ利用者が作られていません。' : r.status === 429 ? '続けて間違えたため、少し待つ必要があります。' : 'つながりませんでした（' + r.status + '）。';
  const old = AU; AU = { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user && j.user.id };
  const m = await api('/rest/v1/members?select=id,who,role&id=eq.' + enc(AU.uid)), l = json(m);
  if (!m.ok || !Array.isArray(l) || !l[0]) { AU = old; return '役割が見つかりません。Supabaseに貼る文の最後に、3行出ているか見てください。'; }
  if (old && old.uid !== AU.uid) { for (const k in Y.m) Y.m[k][2] = 1; }
  AU.who = l[0].who; AU.role = l[0].role === 'edit' ? 'edit' : 'view'; await put('kv', AU, 'auth');
  if (AU.role === 'edit') for (const x of R) if (!x.who) { x.who = AU.who; await put('records', x); }
  Y.rev = 0; Y.off = false; mark(); await saveY(); return '';
}

/* ---------- 送り合う ---------- */
function clean(kind, id, d) {
  if (kind === 'pnote') return typeof d === 'string' ? d : null;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  if (kind === 'rec') {
    if (d.id !== id || !/^\d{4}-\d\d-\d\d$/.test(d.date) || !Array.isArray(d.photos) || !isStr(d, ['title', 'place', 'memo', 'kind', 'cat', 'who', 'hm', 'pid', 'updated', 're', 'ph', 'to'])) return null;
    if (d.near && !(Array.isArray(d.near) && d.near.every(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1])))) delete d.near;
    if (d.lk && !(typeof d.lk === 'object' && isStr(d.lk, ['url', 'zh', 'addr']) && (!d.lk.at || (Array.isArray(d.lk.at) && d.lk.at.length === 2 && d.lk.at.every(Number.isFinite))))) delete d.lk;
    d.photos = d.photos.filter(p => PID.test(p)); if (d.pt && !(typeof d.pt === 'object' && Object.values(d.pt).every(x => typeof x === 'string'))) delete d.pt; d.at = String(d.at || ''); d.amount = num(d.amount ?? ''); return d;
  }
  if (kind === 'item') return d.id === id && dayOf(d.day) && isStr(d, ['title', 'zh', 'addr', 'time', 'note', 'place', 'tag', 'pos', 'go', 'gof']) ? d : null;
  if (kind === 'place') { if (d.id !== id || !isStr(d, ['ja', 'zh', 'addr', 'city', 'type', 'near', 'station', 'hours', 'booking', 'note', 'map'])) return null; if (d.ph && !PID.test(d.ph)) delete d.ph; if (d.at && !(Array.isArray(d.at) && d.at.length === 2 && d.at.every(Number.isFinite))) delete d.at; return d; }
  if (kind === 'edit') return isStr(d, ['day', 'time', 'pos']) ? d : null;
  return kind === 'day' && dayOf(id) && isStr(d, ['city', 'rain']) ? d : null;
}
async function apply(row) {
  const { kind, id } = row, k = kind + '/' + id, e = Y.m[k], at = +row.at;
  if (!PID.test(id) || !['rec', 'item', 'place', 'edit', 'pnote', 'day'].includes(kind)) return false;
  if (Y.first && kind === 'pnote' && !row.deleted && typeof row.data === 'string' && U.pnotes[id] && U.pnotes[id] !== row.data) { // はじめて合わせるときは両方のメモを残す
    const o = U.pnotes[id], d = row.data, t = d.includes(o) ? d : o.includes(d) ? o : d + '\n' + o; U.pnotes[id] = t; Y.m[k] = [t === d ? at : Math.max(Date.now(), at + 1), sig(t), t === d ? 0 : 1]; return true;
  }
  if (e && (e[0] > at || (e[0] === at && !e[2]))) return false;
  let d = row.deleted ? null : clean(kind, id, row.data); if (!row.deleted && d === null) return false;
  const setIn = (l, v) => { const i = l.findIndex(x => x.id === id); if (i < 0) l.push(v); else l[i] = v; };
  if (kind === 'rec') {
    const old = R.find(x => x.id === id);
    if (old && old.priv) return false;
    if (!d) { if (old) { R = R.filter(x => x !== old); for (const p of old.photos) if (!R.some(x => !x.deleted && x.photos.includes(p))) await del('photos', p); await del('records', id); } }
    else { if (!old && Y.nwon && d.who && AU && d.who !== AU.who) (Y.nw ||= {})[id] = 1; await put('records', d); setIn(R, d); for (const p of d.photos) if (!(await get('photos', p))) Y.up[p] = 1; }
  } else if (kind === 'pnote') {
    if (d) U.pnotes[id] = d; else delete U.pnotes[id];
  } else if (d) { if (kind === 'item') setIn(U.items, d); if (kind === 'place') { setIn(U.places, d); if (d.ph && !(await get('photos', d.ph))) Y.up[d.ph] = 1; } if (kind === 'edit') U.edits[id] = d; if (kind === 'day') U.days[id] = d; }
  const same = e && e[1] === (d === null ? '' : sig(d));
  Y.m[k] = [at, d === null ? '' : sig(d), 0]; return !same;
}
async function pull() {
  Y.nwon = !!Y.rev || R.some(r => r.who && r.who !== AU.who); // はじめて受け取る分は、新着にしない
  let n = 0, from = Math.max(0, (Y.rev || 0) - (Y.rev ? 100 : 0));
  for (;;) {
    const r = await api(`/rest/v1/entries?select=kind,id,data,deleted,at,rev&rev=gt.${from}&order=rev.asc&limit=500`), l = json(r);
    if (!r.ok || !Array.isArray(l)) throw new Error('pull ' + r.status);
    for (const x of l) { if (await apply(x)) n++; from = Math.max(from, +x.rev); }
    Y.rev = Math.max(Y.rev || 0, from); if (l.length < 500) break;
  }
  if (n) { setDays(); await put('kv', U, 'user'); }
  await saveY(); return n;
}
async function push() {
  const o = mine(), ks = Object.keys(Y.m).filter(k => Y.m[k][2] && own(k));
  for (let i = 0; i < ks.length; i += 100) {
    const part = ks.slice(i, i + 100).map(k => { const j = k.indexOf('/'), v = Y.m[k][1] === '' ? null : o.get(k) ?? null; return { kind: k.slice(0, j), id: k.slice(j + 1), data: v, deleted: v === null, at: Y.m[k][0] }; }), sent = new Map(part.map(x => [x.kind + '/' + x.id, x.at]));
    const r = await api('/rest/v1/entries?on_conflict=kind,id', { method: 'POST', headers: { 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(part) }), l = json(r);
    if (!r.ok || !Array.isArray(l)) throw new Error('push ' + r.status);
    const got = new Map(l.map(x => [x.kind + '/' + x.id, +x.at]));
    for (const [k, at] of sent) { const e = Y.m[k]; if (e[0] !== at) continue; e[2] = 0; e[0] = got.has(k) ? got.get(k) : 0; if (!got.has(k)) Y.rev = 0; } // 送る間にまた直した分は次に送る
    await saveY();
  }
  return ks.length;
}
const shared = () => R.filter(r => !r.deleted && !r.priv);
const pages = () => U.places.filter(p => p.ph && !p.deleted).map(p => p.ph); // 雑誌の写真
const waitUp = () => [...new Set([...shared().flatMap(r => r.photos), ...pages()])].filter(p => !Y.up[p] && own(p));
// 送っている間は、画面が自動で消えないようにする
let wlock = null; const awake = async on => { try { if (on && !wlock && !document.hidden) { wlock = await navigator.wakeLock?.request('screen') || null; wlock?.addEventListener('release', () => { wlock = null; }); } if (!on && wlock) { const l = wlock; wlock = null; await l.release(); } } catch (e) { wlock = null; } };
// 置き場所にある写真の一覧(ON)。送ったつもりで届いていない写真を見つけて、持っているiPhoneから送り直す
let ON = null, onAt = 0;
async function listed() {
  if (ON && Date.now() - onAt < 6e5) return; const s = new Set();
  for (let o = 0; ; o += 1000) {
    const r = await api('/storage/v1/object/list/photos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 1000, offset: o, sortBy: { column: 'name', order: 'asc' } }) }), l = json(r);
    if (!r.ok || !Array.isArray(l)) return; for (const x of l) if (x && x.name) s.add(x.name.replace(/\.jpg$/, '')); if (l.length < 1000) break;
  }
  ON = s; onAt = Date.now(); let n = 0; const off = new Set(Y.delp || []);
  for (const p of new Set([...shared().flatMap(r => r.photos), ...pages()])) if (Y.up[p] && own(p) && !off.has(p) && !s.has(p) && await tx('photos', 'readonly', o => o.count(p))) { delete Y.up[p]; n++; }
  if (n) await saveY();
}
async function photosOut() {
  const l0 = waitUp(); let bad = 0, row = 0, why = '';
  // 2枚ずつ送る。1枚が送れなくても、残りは先へ進める。続けて3枚だめなら、電波がないとみて次の機会にする
  if (l0.length) { awake(true); try { await Promise.all([0, 1].map(async () => {
    while (l0.length && row < 3) {
      const p = l0.shift();
      try {
        const x = await get('photos', p); if (!x) { Y.up[p] = 1; continue; }
        const r = await api('/storage/v1/object/photos/' + p + '.jpg', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: new Blob([x.data], { type: 'image/jpeg' }) }, 90000);
        if (!r.ok && r.status !== 409 && !/Duplicate|"409"/.test(r.body)) throw new Error('photo ' + r.status);
        Y.up[p] = 1; ON?.add(p); row = 0; await saveY(); showStat();
      } catch (e) { if (e instanceof Out) throw e; console.warn(e); bad++; row++; why = e.message; }
    }
  })); } finally { awake(false); } }
  if (bad) throw new Error(why);
  const l = (Y.delp || []).filter(own); if (l.length) { const r = await api('/storage/v1/object/photos', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: l.map(p => p + '.jpg') }) }); if (r.ok) { Y.delp = []; await saveY(); } }
}
const getting = new Map(), miss = new Map(), none = new Set(); // none: 置き場所にまだない写真
function fetchPhoto(p) { // 相手の写真を取って、このiPhoneにも残す
  if (!ready() || !AU || !Y || Y.off || (miss.get(p) || 0) > Date.now()) return null;
  if (!getting.has(p)) getting.set(p, (async () => {
    const r = await api('/storage/v1/object/authenticated/photos/' + p + '.jpg', { raw: true }, 90000);
    if (!r.ok) { if (/not_found|"404"/.test(r.body) || r.status === 404) { none.add(p); for (const x of R) if (!x.deleted && x.photos.includes(p) && x.who && x.who !== AU.who) (Y.late ||= {})[x.id] = 1; } miss.set(p, Date.now() + 20000); return null; } none.delete(p);
    const x = { id: p, data: r.body }; try { x.thumb = await small(new Blob([r.body], { type: 'image/jpeg' }), 400, .75); } catch (e) {}
    await put('photos', x).catch(e => { if (!JO) throw e; }); arSet(p, x.data); return x;
  })().catch(() => { miss.set(p, Date.now() + 20000); return null; }).finally(() => getting.delete(p)));
  return getting.get(p);
}
// 枠だけ先に届いていた記録(Y.late)は、写真が全部そろった時に、もう一度新着にする
async function lateIn() {
  const who = new Map(); let ch = false;
  for (const id of Object.keys(Y.late || {})) {
    const r = R.find(x => x.id === id && !x.deleted); let all = !!r;
    if (r) for (const p of r.photos) if (!(await tx('photos', 'readonly', o => o.count(p)))) { all = false; break; }
    if (r && !all) continue; delete Y.late[id]; ch = true;
    if (r && r.photos.length) { NEW.delete(id); (Y.nw ||= {})[id] = 1; who.set(r.who, (who.get(r.who) || 0) + r.photos.length); }
  }
  if (!ch) return; await saveY(); if (!who.size) return; refresh(); fillNew();
  toast([...who].map(([w, k]) => `${nick(w)}の写真${k}枚がそろいました。`).join(''));
}
// まだこのiPhoneにない写真を、入れた人ごとに数える
let LACK = [];
async function photosIn() {
  let n = 0; const lack = new Map();
  for (const p of new Set([...shared().slice().sort((a, b) => b.date.localeCompare(a.date)).flatMap(r => r.photos), ...pages()])) if (!(await tx('photos', 'readonly', o => o.count(p)))) { if (await fetchPhoto(p)) { n++; fillPhotos(); } else if (none.has(p)) { const w = (R.find(r => !r.deleted && r.photos.includes(p)) || {}).who || ''; if (!AU || w !== AU.who) lack.set(w, (lack.get(w) || 0) + 1); } }
  LACK = [...lack]; await lateIn(); showStat(); return n;
}
let going = null, again = false;
function sync() {
  if (!ready() || !Y || !AU || AU.dead || Y.off || !navigator.onLine) return Promise.resolve(false);
  if (going) { again = true; return going; }
  return going = (async () => {
    showStat('送り合っています');
    try {
      mark(); let n = await pull();
      let no = false; try { if (await push()) n += await pull(); } catch (e) { if (!viewer() || !/ 40[13]$/.test(e.message)) throw e; no = true; }
      delete Y.first; Y.last = Date.now(); Y.err = no ? 'ひとことと写真を送るには、Supabaseに貼る文をもう一度実行してください。' : ''; await saveY(); if (n) refresh(); fillNew();
      // 送るのと受け取るのは別々に進める。片方が止まっても、もう片方は続く
      if (!no) await listed().catch(() => {});
      const [a, b] = await Promise.allSettled([no ? null : photosOut(), photosIn()]); if (a.status === 'rejected') throw a.reason; if (b.status === 'rejected') throw b.reason; return true;
    } catch (e) { console.warn(e); Y.err = e instanceof Out ? e.message : 'いまは送れません。つながったら自動で送ります。'; await saveY(); return false; }
  })().finally(() => { going = null; showStat(); if (again) { again = false; setTimeout(sync, 300); } });
}
const typing = () => document.activeElement?.id !== 'qt' && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
const refresh = () => { if ($('#sheet').hidden && $('#full').hidden && $('#pv').hidden && !typing()) render(true); };
function syncText(now) {
  if (!AU) return 'まだログインしていません。';
  if (AU.dead) return 'もう一度ログインしてください。';
  if (Y.off) return '同期を止めています。';
  if (now) { const n = waitUp().length; return now + (n ? `（写真あと${n}枚）` : '') + '。'; }
  const lk = LACK.reduce((a, x) => a + x[1], 0), t = Y.last ? new Date(Y.last) : null, w = Object.keys(Y.m).filter(k => Y.m[k][2] && own(k)).length, p = waitUp().length;
  return `${t ? `最後に合わせた時刻は${t.getMonth() + 1}月${t.getDate()}日 ${t.getHours()}:${pad(t.getMinutes())}。` : 'まだ合わせていません。'}${w || p ? `送り待ち: ${[w && `記録など${w}件`, p && `写真${p}枚`].filter(Boolean).join('、')}。` : t && !Y.err ? 'すべて送りました。' : ''}${lk ? `まだ届いていない写真が${lk}枚あります。` : ''}${Y.err || ''}`;
}
let stat = '';
const showStat = s => { if (s !== undefined || !going) stat = s || ''; const e = $('#syn'); if (e) e.textContent = syncText(stat); shipBar(); };
// 「記録」の下の欄の上に、送り残しと、まだ届いていない写真の枚数を1行で出す
const shipText = () => { if (!ready() || !Y || !AU || AU.dead || Y.off) return ''; const n = waitUp().length, l = LACK.filter(x => x[1]); return [n ? `<b>写真をあと${n}枚送ります。</b>${navigator.onLine ? '画面を開いたままに' : '電波を待っています'}` : '', ...l.map(([w, k]) => `<b>${esc(nick(w) || 'ほかの人')}の写真${k}枚が未着。</b>${esc(nick(w) || '入れた人')}がアプリを開くと届きます`)].filter(Boolean).join('<br>'); };
const shipBar = () => { const e = $('#ship'); if (!e) return; const t = shipText(); if (e.dataset.t === t) return; e.dataset.t = t; e.innerHTML = t; e.hidden = !t; };
const syncBox = () => !ready() || !Y ? '' : `<div class="sec"><h2>3人で見る（同期）</h2><p>${AU ? `<b>${esc(nick(AU.who))}</b>でログイン中${viewer() ? '（見る、ひとこと、写真）' : ''}。` : ''}<span id="syn">${esc(syncText(stat))}</span></p><p class="sub">送るのは予定、行き先、メモ、記録と写真です。予約番号と保険の番号は送りません。</p><div class="row" style="margin-top:10px;flex-wrap:wrap">${!AU || AU.dead ? '<button class="btn small" data-a="login">ログインする</button>' : `${Y.off ? '' : '<button class="btn small" data-a="syncnow">いま合わせる</button>'}<button class="btn small" data-a="syncoff">${Y.off ? '同期を始める' : '同期を止める'}</button><button class="btn small" data-a="login">別の人でログイン</button>`}</div></div>`;
async function startSync() {
  Y = await get('kv', 'sync') || { m: {}, rev: 0, up: {}, delp: [], base: 1, first: 1 }; AU = await get('kv', 'auth') || null; mark();
}
