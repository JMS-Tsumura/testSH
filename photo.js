'use strict';
/* 写真: その場で撮り、位置と日時を書き足した元の写真をカメラロールへ渡す。アプリと同期には縮めた写真だけを使う。 */
/* ---------- 写真の中の情報(EXIF) ---------- */
function exifAt(b) { // JPEGの中のEXIFの場所
  const v = new DataView(b); if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
  let p = 2;
  while (p + 4 < v.byteLength) {
    const m = v.getUint16(p); if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break;
    const n = v.getUint16(p + 2);
    if (m === 0xFFE1 && n > 14 && v.getUint32(p + 4) === 0x45786966 && v.getUint16(p + 8) === 0) return { p, n, t: p + 10, len: n - 8 };
    p += 2 + n;
  }
  return { p: 0 };
}
function ifd(v, off, le) { // 入れ物を1つ読む
  const o = []; if (!off || off + 2 > v.byteLength) return o;
  const n = v.getUint16(off, le); if (off + 2 + n * 12 > v.byteLength) return o;
  for (let i = 0; i < n; i++) { const e = off + 2 + i * 12; o.push({ tag: v.getUint16(e, le), type: v.getUint16(e + 2, le), n: v.getUint32(e + 4, le), raw: new Uint8Array(v.buffer.slice(v.byteOffset + e + 8, v.byteOffset + e + 12)) }); }
  return o;
}
const val32 = (e, le) => new DataView(e.raw.buffer).getUint32(0, le);
function readExif(b) {
  try {
    const a = exifAt(b); if (!a || !a.p) return {};
    const v = new DataView(b, a.t, a.len), le = v.getUint16(0) === 0x4949, i0 = ifd(v, v.getUint32(4, le), le), get = (l, t) => l.find(e => e.tag === t), out = {};
    const str = e => { let s = ''; const o = e.n > 4 ? val32(e, le) : -1; for (let i = 0; i < e.n - 1; i++) s += String.fromCharCode(o < 0 ? e.raw[i] : v.getUint8(o + i)); return s; };
    const x = get(i0, 0x8769), g = get(i0, 0x8825);
    if (x) { const d = get(ifd(v, val32(x, le), le), 0x9003); if (d) { const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(str(d)); if (m) { out.date = `${m[1]}-${m[2]}-${m[3]}`; out.hm = `${m[4]}:${m[5]}`; } } }
    if (g) { const l = ifd(v, val32(g, le), le), deg = t => { const e = get(l, t); if (!e || e.n !== 3) return NaN; const o = val32(e, le); return [0, 1, 2].reduce((s, i) => s + v.getUint32(o + i * 8, le) / v.getUint32(o + i * 8 + 4, le) / 60 ** i, 0); }, la = deg(2), lo = deg(4); if (isFinite(la) && isFinite(lo)) out.at = [la * (get(l, 1)?.raw[0] === 83 ? -1 : 1), lo * (get(l, 3)?.raw[0] === 87 ? -1 : 1)]; }
    return out;
  } catch (e) { return {}; }
}
function writeExif(b, when, pos) { // 元の情報は残し、足りない日時と位置だけを後ろに足す。画像そのものは変えない
  const a = exifAt(b); if (!a) return b;
  const src = new Uint8Array(b);
  const make = old => {
    const le = old ? old[0] === 0x49 : false, had = old ? new DataView(old.buffer, old.byteOffset, old.byteLength) : null, buf = [];
    if (old) for (const x of old) buf.push(x); else buf.push(0x4D, 0x4D, 0, 42, 0, 0, 0, 0);
    const u16 = n => le ? [n & 255, n >> 8] : [n >> 8, n & 255], u32 = n => le ? [n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24] : [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
    const data = l => { if (buf.length & 1) buf.push(0); const o = buf.length; buf.push(...l); return o; };
    const asc = (tag, s) => { const l = [...s].map(c => c.charCodeAt(0)).concat(0); return { tag, type: 2, n: l.length, raw: l.length > 4 ? u32(data(l)) : [...l, 0, 0, 0].slice(0, 4) }; };
    const rat = (tag, l) => ({ tag, type: 5, n: l.length, raw: u32(data(l.flatMap(([x, y]) => [...u32(x), ...u32(y)]))) });
    const ptr = (tag, o) => ({ tag, type: 4, n: 1, raw: u32(o) });
    const dir = (l, next) => { l.sort((x, y) => x.tag - y.tag); return data([...u16(l.length), ...l.flatMap(e => [...u16(e.tag), ...u16(e.type), ...u32(e.n), ...e.raw]), ...u32(next)]); };
    const o0 = had ? had.getUint32(4, le) : 0, i0 = had ? ifd(had, o0, le) : [], next = had && i0.length ? had.getUint32(o0 + 2 + i0.length * 12, le) : 0;
    const ex = i0.find(e => e.tag === 0x8769), x = ex ? ifd(had, val32(ex, le), le) : [], has = (l, t) => l.some(e => e.tag === t);
    const d = `${when.getFullYear()}:${pad(when.getMonth() + 1)}:${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`, z = -when.getTimezoneOffset(), off = (z < 0 ? '-' : '+') + pad(Math.abs(z) / 60 | 0) + ':' + pad(Math.abs(z) % 60);
    if (!has(x, 0x9003)) { x.push(asc(0x9003, d)); if (!has(x, 0x9011)) x.push(asc(0x9011, off)); if (!has(x, 0x9004)) x.push(asc(0x9004, d)); }
    if (!has(i0, 0x0132)) i0.push(asc(0x0132, d));
    const l0 = i0.filter(e => e.tag !== 0x8769); l0.push(ptr(0x8769, dir(x, 0)));
    const g0 = i0.find(e => e.tag === 0x8825), gl = g0 && had ? ifd(had, val32(g0, le), le) : [];
    if (pos && !(has(gl, 2) && has(gl, 4))) {
      const dms = n => { n = Math.abs(n); const D = Math.floor(n), M = Math.floor((n - D) * 60), S = Math.round(((n - D) * 60 - M) * 6000); return [[D, 1], [M, 1], [S, 100]]; }, u = new Date(when);
      const g = [{ tag: 0, type: 1, n: 4, raw: [2, 3, 0, 0] }, asc(1, pos.at[0] < 0 ? 'S' : 'N'), rat(2, dms(pos.at[0])), asc(3, pos.at[1] < 0 ? 'W' : 'E'), rat(4, dms(pos.at[1])), rat(7, [[u.getUTCHours(), 1], [u.getUTCMinutes(), 1], [u.getUTCSeconds(), 1]]), asc(18, 'WGS-84'), asc(29, `${u.getUTCFullYear()}:${pad(u.getUTCMonth() + 1)}:${pad(u.getUTCDate())}`)];
      if (pos.acc > 0) g.push(rat(31, [[Math.round(pos.acc * 10), 10]]));
      const i = l0.findIndex(e => e.tag === 0x8825); if (i >= 0) l0.splice(i, 1); l0.push(ptr(0x8825, dir(g, 0)));
    }
    const at = dir(l0, next), h = u32(at); for (let i = 0; i < 4; i++) buf[4 + i] = h[i];
    return buf;
  };
  let t = make(a.p ? src.slice(a.t, a.t + a.len) : null);
  if (t.length > 65000) return b;
  const n = t.length + 8, app = [0xFF, 0xE1, n >> 8, n & 255, 0x45, 0x78, 0x69, 0x66, 0, 0, ...t], from = a.p || 2, to = a.p ? a.p + 2 + a.n : 2, out = new Uint8Array(from + app.length + src.length - to);
  out.set(src.subarray(0, from)); out.set(app, from); out.set(src.subarray(to), from + app.length); return out.buffer;
}

/* ---------- 縮める ---------- */
async function small(file, max, q) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error('写真を読めませんでした')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q)); c.width = c.height = 0;
    if (!b) throw new Error('写真を縮められませんでした');
    return b.arrayBuffer();
  } finally { URL.revokeObjectURL(url); }
}
async function addPhoto(file) {
  const id = uid('ph'), data = await small(file, 1600, .82), thumb = await small(new Blob([data], { type: 'image/jpeg' }), 400, .75);
  await put('photos', { id, data, thumb }); return id;
}

/* ---------- 訪問地の候補 ---------- */
const hmNow = (d = new Date()) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const short = s => String(s || '').replace(/（.*$/, '');
const nearest = at => places().map(p => [posOf(p) ? meters(at, posOf(p).at) : Infinity, p]).sort((a, b) => a[0] - b[0]);
function guess(at, date, hm) {
  if (at) { const [m, p] = nearest(at)[0] || []; if (m <= 400) return p.id; return ''; }
  const l = plan(date).filter(x => x.place && place(x.place) && /^\d/.test(x.time || '') && x.time.padStart(5, '0') <= hm); return l.length ? l[l.length - 1].place : '';
}

const gone = p => { if (!Y) return; if (Y.up[p]) Y.delp = [...(Y.delp || []), p]; Y.roll = (Y.roll || []).filter(x => x !== p); saveY(); };
/* ---------- 普通のカメラで撮った写真をまとめて足す。撮った時刻と場所で分ける ---------- */
async function pickMany(files) {
  toast(`${files.length}枚を入れています。`); const l = []; let bad = 0;
  for (const f of files) try { const m = readExif(await f.arrayBuffer()), id = await addPhoto(f), date = m.date || today(), hm = m.hm || hmNow(); l.push({ id, date, hm, pid: guess(m.at, date, hm), known: !!m.date, at: !!m.at }); } catch (e) { console.error(e); bad++; }
  l.sort((a, b) => (a.date + a.hm).localeCompare(b.date + b.hm)); const out = [], mins = x => +x.hm.slice(0, 2) * 60 + +x.hm.slice(3);
  for (const x of l) { const g = out[out.length - 1], z = g && g[g.length - 1]; if (z && z.date === x.date && z.pid === x.pid && mins(x) - mins(z) <= 30) g.push(x); else out.push([x]); }
  for (const g of out) await saveRec({ id: uid('r'), kind: '写真', cat: 'その他', date: g[0].date, hm: g[0].hm, title: '', amount: '', place: '', pid: g[0].pid, memo: '', photos: g.map(x => x.id), at: new Date().toISOString(), who: AU ? AU.who : '' });
  S.tab = 'record'; S.rec = 'all'; if (l.length) S.rday = l.every(x => x.date === l[0].date) ? l[0].date : ''; render();
  toast(`${l.length}枚を入れました。${l.some(x => !x.known) ? '撮った時刻が分からない写真は、いまの時刻にしました。' : ''}${l.some(x => !x.at) ? `${l.filter(x => !x.at).length}枚は場所の情報がなく、訪問地は予定から推測しました。` : ''}${bad ? `${bad}枚は読めませんでした。` : ''}`);
}

/* ---------- その場で撮る ---------- */
let denied = false;
const locate1 = async () => { if (navigator.geolocation) try { const q = await ask({ enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }); denied = false; return q; } catch (e) { denied = e.code === 1; } return null; };
async function shoot(file, into) {
  const when = new Date(), date = today(), hm = hmNow(when), buf = await file.arrayBuffer(), jpg = !!exifAt(buf);
  toast('写真を残しています。');
  const id = await addPhoto(file);
  // 位置を待たずに先に残す
  const keep = (b, pos) => put('photos', { id: 'o_' + id, data: b, pos: !!pos, when: when.getTime(), type: jpg ? 'image/jpeg' : file.type || 'image/jpeg' });
  await keep(jpg ? writeExif(buf, when, null) : buf); Y.roll = [...(Y.roll || []), id]; await saveY();
  let r = into && R.find(x => x.id === into && !x.deleted);
  if (r) { if (F && F.id === r.id) readForm(); r = { ...r, ...(F && F.id === r.id ? F : {}) }; r.photos = [...r.photos, id]; }
  else r = { id: uid('r'), kind: '写真', cat: 'その他', date, hm, title: '', amount: '', place: '', pid: '', memo: '', photos: [id], at: when.toISOString(), who: AU ? AU.who : '' };
  r.pid ||= guess(null, date, hm); await saveRec(r); quick(r); toast('写真を残しました。');
  prepared = null; gen++;
  const wait = locating = locate1(); const q = await wait; if (!q) { if (locating === wait) locating = null; return; }
  const pos = { at: [q.coords.latitude, q.coords.longitude], acc: q.coords.accuracy };
  if (jpg && (Y.roll || []).includes(id)) await keep(writeExif(buf, when, pos), pos); prepared = null; gen++;
  if (locating === wait) locating = null;
  if (into) return;
  const now = R.find(x => x.id === r.id); if (!now || now.deleted || (F && F.id === r.id && F.touched)) return;
  const pid = guess(pos.at, date, hm); near = nearest(pos.at).filter(x => x[0] <= 2000).slice(0, 8).map(x => x[1].id);
  if (F && F.id === r.id && sheetName === 'form') { readForm(); F.pid = pid; $('#fpid').innerHTML = spots().map(([k, t]) => `<option value="${esc(k)}"${k === pid ? ' selected' : ''}>${esc(t)}</option>`).join(''); await saveRec({ ...now, ...strip(F) }); } // 書いている途中の欄には触らない
  else if (now.pid !== pid) { await saveRec({ ...now, pid }); refresh(); }
}
let near = [];
const strip = f => { const { isNew, quick, touched, ...r } = f; return r; };
async function saveRec(r) { r.updated = new Date().toISOString(); await put('records', r); const i = R.findIndex(x => x.id === r.id); if (i < 0) R.push(r); else R[i] = r; changed(); }
function quick(r) { F = { ...JSON.parse(JSON.stringify(r)), quick: true }; form(); }

/* ---------- カメラロールへまとめて渡す ---------- */
let prepared = null, given = null, locating = null, gen = 0;
const rollN = () => (Y && Y.roll || []).length;
async function prepare() {
  const ids = (Y.roll || []).slice(0, 20), files = [], real = [], my = gen; let withPos = 0;
  for (const id of ids) { const o = await get('photos', 'o_' + id); if (!o) { Y.roll = Y.roll.filter(x => x !== id); continue; } const d = new Date(o.when); files.push(new File([o.data], `TABI_${today().slice(0, 4)}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${id.slice(-3)}.jpg`, { type: o.type, lastModified: o.when })); real.push(id); if (o.pos) withPos++; }
  const p = { ids: real, files, withPos, key: (Y.roll || []).length }; if (my === gen) prepared = p; return p;
}
async function roll() {
  if (!rollN()) return toast('カメラロールに入れていない写真はありません。');
  if (locating) { toast('撮った場所を調べています。'); await locating; await new Promise(ok => setTimeout(ok, 150)); }
  const p = prepared && prepared.key === rollN() ? prepared : await prepare(); if (!p.files.length) { await saveY(); return render(true); }
  if (!navigator.canShare || !navigator.canShare({ files: p.files })) return toast('このiPhoneでは、まとめて渡せませんでした。');
  try { await navigator.share({ files: p.files }); } catch (e) { if (e.name === 'AbortError') return; return toast(e.name === 'NotAllowedError' ? '用意ができました。もう一度押してください。' : '共有の画面を開けませんでした。'); }
  given = p; if (F && sheetName === 'form') await flush();
  sheet('カメラロールに入りましたか', `<p>${p.files.length}枚を渡しました。写真アプリに入っていれば「入った」を押してください。アプリの中の写真は、どちらでも残ります。</p><p class="sub">撮った場所を書き足して渡した写真: ${p.withPos}枚（${p.files.length}枚のうち）${p.withPos < p.files.length ? `<br>${denied ? '現在地が許可されていません。iPhoneの「設定」→「プライバシーとセキュリティ」→「位置情報サービス」→「SafariのWebサイト」で許可してください。' : '残りは、現在地が分からなかった写真です。'}` : ''}</p>`, `<div class="two"><button class="btn" data-a="close">まだ</button><button class="btn save" data-a="rolled">入った</button></div>`);
}
async function rolled() { const p = given; if (p) { for (const id of p.ids) await del('photos', 'o_' + id); Y.roll = (Y.roll || []).filter(x => !p.ids.includes(x)); await saveY(); } prepared = given = null; gen++; close(); render(true); toast(rollN() ? `残り${rollN()}枚です。もう一度まとめて保存してください。` : 'カメラロールへの保存が終わりました。'); }
async function flush() { if (F && F.quick) { readForm(); const now = R.find(x => x.id === F.id); if (now && !now.deleted) await saveRec({ ...now, ...strip(F) }); F = null; noDraft(); } }

/* ---------- 旅の記録: 日付、訪問地、時刻の順 ---------- */
const hmOf = r => { if (r.hm) return r.hm; const d = new Date(r.at); return isNaN(d) ? '' : d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: r.date >= '2026-12-28' && r.date <= '2027-01-01' ? 'Asia/Shanghai' : 'Asia/Tokyo' }); };
const spot = r => (r.pid && place(r.pid)) || (r.place && places().find(p => p.ja === r.place)) || null;
const spotName = r => { const p = spot(r); return p ? short(p.ja) : r.place || ''; };
const line = l => l.slice().sort((a, b) => (a.date + hmOf(a) + a.at).localeCompare(b.date + hmOf(b) + b.at));
const tile = (p, r) => `<button class="tl" data-a="pvopen" data-v="${p}" aria-label="${esc(hmOf(r) + ' ' + spotName(r))}の写真を大きく見る"><img data-photo="${p}" data-thumb="1" alt=""></button>`;
function flow(l) {
  let out = '', tiles = ''; const cut = () => { if (tiles) out += `<div class="tls">${tiles}</div>`; tiles = ''; };
  for (const r of l) {
    if (r.title || r.memo || +r.amount || !r.photos.length) { cut(); out += `<button class="ev" data-a="recopen" data-v="${r.id}"><span class="sub">${esc(hmOf(r))}　${esc(r.kind)}${r.who ? '　' + esc(r.who) : ''}${r.priv ? '　自分だけ' : ''}</span>${r.title ? `<b>${esc(r.title)}</b>` : ''}${+r.amount ? `<span>${cny(r.amount)}　約${yen(r.amount)}</span>` : ''}${r.memo ? `<span class="mm">${esc(r.memo)}</span>` : ''}</button>`; }
    tiles += r.photos.map(p => tile(p, r)).join(''); if (r.title || r.memo) cut();
  }
  cut(); return out;
}
let pvl = [];
function story(l) {
  l = line(l); let out = '', day = '', i = 0; pvl = l.flatMap(r => r.photos.map(p => [p, r.id]));
  while (i < l.length) {
    const r = l[i]; if (r.date !== day) { day = r.date; const d = dayOf(day); out += `<div class="sday"${d ? ` style="--c:${d.color}"` : ''}><b>${md(day)}</b>${d ? `<span>${esc(d.city)}</span>` : ''}</div>`; }
    const n = spotName(r), p = spot(r); let j = i; while (j < l.length && l[j].date === day && spotName(l[j]) === n) j++;
    out += `<section class="sp"><h3>${esc(hmOf(r))}　${p ? `<button data-a="place" data-v="${p.id}">${esc(n)}</button>` : esc(n || '移動中など')}</h3>${flow(l.slice(i, j))}</section>`; i = j;
  }
  return out;
}
const visits = id => { const l = line(recs().filter(r => spot(r)?.id === id)); if (!l.length) return ''; pvl = l.flatMap(r => r.photos.map(p => [p, r.id])); return `<div class="recbox"><b>ここでの記録</b>${flow(l)}</div>`; };

/* ---------- 画面いっぱいで見る。横に送れる ---------- */
function pvopen(id) {
  if (!pvl.some(x => x[0] === id)) { const r = R.find(x => x.photos.includes(id)); pvl = r ? r.photos.map(p => [p, r.id]) : []; }
  const v = $('#pv'), i = pvl.findIndex(x => x[0] === id); if (i < 0) return;
  v.innerHTML = `<div class="pvs">${pvl.map(() => '<div><img alt=""><p hidden>写真はまだ届いていません。</p></div>').join('')}</div><div class="pvc"></div><button class="pvx" data-a="pvclose">閉じる</button>`;
  v.hidden = false; const s = v.firstChild; s.scrollLeft = i * s.clientWidth;
  let cur = -1; const see = () => {
    const k = Math.max(0, Math.min(pvl.length - 1, Math.round(s.scrollLeft / s.clientWidth))); if (k === cur) return; cur = k;
    [...s.children].forEach((c, n) => { const g = c.firstChild, id = pvl[n][0]; if (Math.abs(n - k) <= 1) { if (!g.src) photoURL(id).then(u => { if (u) { g.src = u; c.lastChild.hidden = true; } else c.lastChild.hidden = false; }).catch(() => {}); } else if (Math.abs(n - k) > 3 && g.src) { g.removeAttribute('src'); drop(id); } });
    const r = R.find(x => x.id === pvl[k][1]); v.querySelector('.pvc').innerHTML = r ? `<b>${esc(hmOf(r))}　${esc(spotName(r))}</b><span>${md(r.date)}${r.who ? '　' + esc(r.who) : ''}　${k + 1}/${pvl.length}</span>${r.title ? `<span>${esc(r.title)}</span>` : ''}${r.memo ? `<span class="mm">${esc(r.memo)}</span>` : ''}` : '';
  };
  s.addEventListener('scroll', see, { passive: true }); see();
}
const pvclose = () => { const v = $('#pv'); v.hidden = true; v.innerHTML = ''; for (const [p] of pvl) drop(p); fillPhotos(); };
