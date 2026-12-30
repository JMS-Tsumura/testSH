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
    if (x) { const l = ifd(v, val32(x, le), le), d = get(l, 0x9003), u = get(l, 0x9291); if (d) { const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)(?::(\d\d))?/.exec(str(d)); if (m) { out.date = `${m[1]}-${m[2]}-${m[3]}`; out.hm = `${m[4]}:${m[5]}`; out.s = (m[6] || '00') + '.' + (u ? str(u).replace(/\D/g, '') : '').padEnd(3, '0').slice(0, 3); } } }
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
// 写真の縦横の比。並べる前に要るので、一度調べたら覚えておく（消えても調べ直せる）
const AR = (() => { try { return JSON.parse(localStorage.getItem('tabimado-ar')) || {}; } catch (e) { return {}; } })();
function jpgR(buf) {
  const v = new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength); let i = 2; if (v.byteLength < 12 || v.getUint16(0) !== 0xFFD8) return 0;
  while (i + 9 < v.byteLength) { if (v.getUint8(i) !== 0xFF) return 0; const m = v.getUint8(i + 1); if (m === 0xFF) { i++; continue; } if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { const h = v.getUint16(i + 5), w = v.getUint16(i + 7); return h && w ? +(w / h).toFixed(3) : 0; } i += 2 + v.getUint16(i + 2); }
  return 0;
}
let art = null, arn = 0;
const arSet = (id, data) => { let r = 0; try { r = jpgR(data); } catch (e) {} if (!r || AR[id] === r) return; AR[id] = r; if (Math.abs(r - .75) > .02) arn++; clearTimeout(art); art = setTimeout(arShow, 250); };
// 比が分かって並びが変わるときは、いま見ている所の高さを保って描き直す
function arShow() {
  try { localStorage.setItem('tabimado-ar', JSON.stringify(AR)); } catch (e) {} if (!arn || S.tab !== 'record') { arn = 0; return; }
  if (press || !$('#pv').hidden || !$('#sheet').hidden || !$('#full').hidden || typing()) { art = setTimeout(arShow, 700); return; } arn = 0; const m = $('#main'), t = m.getBoundingClientRect().top + 76, key = e => e.dataset.v ? `.tl[data-v="${e.dataset.v}"]` : `[data-r="${e.dataset.r}"]`;
  const e = [...m.querySelectorAll('.tl,.ev[data-r]')].find(e => e.getBoundingClientRect().bottom > t), y = e && e.getBoundingClientRect().top, live = new Set(urls.values()), had = new Map([...m.querySelectorAll('.pile img[src]')].filter(i => live.has(i.src)).map(i => [i.dataset.photo + (i.dataset.thumb || ''), i.src]));
  render(true); m.querySelectorAll('.pile img').forEach(i => { const u = had.get(i.dataset.photo + (i.dataset.thumb || '')); if (u && !i.src) i.src = u; }); // 出ていた写真は消さずに引き継ぐ
  const f = e && m.querySelector(key(e)); if (f) m.scrollTop += f.getBoundingClientRect().top - y;
}
async function arFill() { for (const p of new Set(recs().flatMap(r => r.photos))) if (!AR[p]) { const x = await get('photos', p).catch(() => null); if (x) arSet(p, x.data); } }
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
  const id = uid(viewer() ? 'w_ph' : 'ph'), data = await small(file, 1600, .82), thumb = await small(new Blob([data], { type: 'image/jpeg' }), 400, .75);
  await put('photos', { id, data, thumb }); arSet(id, data); return id;
}

/* ---------- 訪問地の候補 ---------- */
const hmNow = (d = new Date()) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const short = s => String(s || '').replace(/（.*$/, '');
const nearest = at => places().map(p => [posOf(p) ? meters(at, posOf(p).at) : Infinity, p]).sort((a, b) => a[0] - b[0]);
function guess(at, date, hm) { return auto(cands(date, hm, nearby(at, tday(date, hm)))); }

const gone = p => { if (!Y) return; if (Y.up[p]) Y.delp = [...(Y.delp || []), p]; Y.roll = (Y.roll || []).filter(x => x !== p); saveY(); };
/* ---------- 普通のカメラで撮った写真をまとめて足す。撮った時刻と場所で分ける ---------- */
async function pickMany(files) {
  toast(`${files.length}枚を入れています。`); const l = []; let bad = 0;
  for (const f of files) try { const m = readExif(await f.arrayBuffer()), id = await addPhoto(f), w = viewer() && m.date ? clock(new Date(`${m.date}T${m.hm}:00`)) : m.date ? m : clock(), { date, hm } = w; l.push({ id, date, hm, pid: viewer() ? '' : S.pick && !m.at ? cur().v : guess(m.at, date, hm), near: viewer() ? [] : nearby(m.at, tday(date, hm)), known: !!m.date, at: viewer() || !!m.at, pt: `${date}T${hm}:${m.s || '00.000'}`, name: f.name || '' }); } catch (e) { console.error(e); bad++; }
  l.sort((a, b) => a.pt.localeCompare(b.pt) || a.name.localeCompare(b.name, 'en', { numeric: true })); /* 選んだ順ではなく、撮った順 */ const out = [], mins = x => +x.hm.slice(0, 2) * 60 + +x.hm.slice(3);
  for (const x of l) { const g = out[out.length - 1], z = g && g[g.length - 1]; if (z && z.date === x.date && dawn(z.hm) === dawn(x.hm) && z.pid === x.pid && mins(x) - mins(z) <= 30) g.push(x); else out.push([x]); }
  for (const g of out) await saveRec({ ...setKey({ id: myId(), kind: '写真', cat: 'その他', date: g[0].date, hm: g[0].hm, title: '', amount: '', memo: '', near: g[0].near, pt: Object.fromEntries(g.map(x => [x.id, x.pt])) }, g[0].pid), photos: g.map(x => x.id), at: new Date().toISOString(), who: AU ? AU.who : '' });
  S.tab = 'record'; S.rec = 'all'; if (l.length) S.rday = l.every(x => dayR(x) === dayR(l[0])) ? dayR(l[0]) : ''; S.end = true; render();
  toast(`${l.length}枚を入れました。${l.some(x => !x.known) ? '撮った時刻が分からない写真は、いまの時刻にしました。' : ''}${l.some(x => !x.at) ? `${l.filter(x => !x.at).length}枚は場所の情報がなく、訪問地は予定から推測しました。違うときは「場所を直す」で選べます。` : ''}${bad ? `${bad}枚は読めませんでした。` : ''}`);
}

/* ---------- その場で撮る ---------- */
let denied = false;
const locate1 = async () => { if (navigator.geolocation) try { const q = await ask({ enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }); denied = false; return q; } catch (e) { denied = e.code === 1; } return null; };
async function shoot(file) {
  const when = new Date(), { date, hm } = clock(when), text = (S.q || '').trim() ? qread() : {}, chosen = S.pick && cur().v, first = cur().v, buf = await file.arrayBuffer(), jpg = !!exifAt(buf);
  if (text.memo || text.title) qclear();
  toast('写真を残しています。');
  const id = await addPhoto(file);
  // 位置を待たずに先に残す
  const keep = (b, pos) => put('photos', { id: 'o_' + id, data: b, pos: !!pos, when: when.getTime(), type: jpg ? 'image/jpeg' : file.type || 'image/jpeg' });
  await keep(jpg ? writeExif(buf, when, null) : buf); Y.roll = [...(Y.roll || []), id]; await saveY();
  const r = setKey({ id: uid('r'), kind: '写真', cat: 'その他', date, hm, title: '', amount: '', memo: '', ...text, photos: [id], pt: { [id]: `${date}T${hm}:${pad(when.getSeconds())}.${String(when.getMilliseconds()).padStart(3, '0')}` }, at: when.toISOString(), who: AU ? AU.who : '' }, first);
  await saveRec(r); S.tab = 'record'; S.rec = 'all'; if (S.rday) S.rday = tday(date, hm); S.end = true; render();
  const say = v => toast(v ? `写真を「${keyName(v)}」に残しました。` : '写真を残しました。', () => where([r.id]), '場所を直す'); say(first);
  prepared = null; gen++;
  const wait = locating = locate1(); const q = await wait; if (!q) { if (locating === wait) locating = null; return; }
  gotMe(q); const pos = { at: S.me.at, acc: S.me.acc };
  if (jpg && (Y.roll || []).includes(id)) await keep(writeExif(buf, when, pos), pos); prepared = null; gen++;
  if (locating === wait) locating = null;
  const now = R.find(x => x.id === r.id); if (!now || now.deleted) return;
  const n = { ...now, near: nearby(pos.at, date) }, v = chosen || spotKey(now) !== first ? spotKey(now) : auto(cands(date, hm, n.near, [r.id])) || first;
  await saveRec(setKey(n, v)); if (v !== first) say(v); refresh();
}
async function saveRec(r) { r.updated = new Date().toISOString(); await put('records', r); const i = R.findIndex(x => x.id === r.id); if (i < 0) R.push(r); else R[i] = r; changed(); }
const strip = f => { const { isNew, ...r } = f; return r; };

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
  given = p;
  sheet('カメラロールに入りましたか', `<p>${p.files.length}枚を渡しました。写真アプリに入っていれば「入った」を押してください。アプリの中の写真は、どちらでも残ります。</p><p class="sub">撮った場所を書き足して渡した写真: ${p.withPos}枚（${p.files.length}枚のうち）${p.withPos < p.files.length ? `<br>${denied ? '現在地が許可されていません。iPhoneの「設定」→「プライバシーとセキュリティ」→「位置情報サービス」→「SafariのWebサイト」で許可してください。' : '残りは、現在地が分からなかった写真です。'}` : ''}</p>`, `<div class="two"><button class="btn" data-a="close">まだ</button><button class="btn save" data-a="rolled">入った</button></div>`);
}
async function rolled() { const p = given; if (p) { for (const id of p.ids) await del('photos', 'o_' + id); Y.roll = (Y.roll || []).filter(x => !p.ids.includes(x)); await saveY(); } prepared = given = null; gen++; close(); render(true); toast(rollN() ? `残り${rollN()}枚です。もう一度まとめて保存してください。` : 'カメラロールへの保存が終わりました。'); }

/* ---------- 旅の記録: 日付、訪問地、時刻の順 ---------- */
const hmOf = r => { if (r.hm) return r.hm; const d = new Date(r.at); return isNaN(d) ? '' : d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: r.date >= '2026-12-28' && r.date <= '2027-01-01' ? 'Asia/Shanghai' : 'Asia/Tokyo' }); };
// 深夜3時より前は、前の日の続きとして扱う。日付と時刻そのものは変えず、並べる日だけを変える
const dawn = hm => /^0?[0-2]:/.test(hm || ''), prevDay = d => new Date(Date.parse(d + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
const tday = (date, hm) => dawn(hm) ? prevDay(date) : date, dayR = r => tday(r.date, hmOf(r)), tnow = () => { const c = clock(); return tday(c.date, c.hm); };
// 0:05 を 24:05 と数えて、その日の最後に並べる。t12 は画面と保存に使う元の形
const t24 = hm => { const s = String(hm || '').padStart(5, '0'); return dawn(s) ? 24 + +s.slice(0, 2) + s.slice(2) : s; }, t12 = s => /^2[4-6]:/.test(s) ? pad(s.slice(0, 2) - 24) + s.slice(2) : s;
// 3時をまたいで1つになっている記録は、写真の時刻で前の日と当日に分けて見せる。ひとことと金額は、記録の時刻の側に置く。保存している記録は変えない
function halves(r) {
  const own = dawn(hmOf(r)), at = p => r.pt && r.pt[p] && r.pt[p].slice(0, 10) === r.date ? r.pt[p].slice(11, 16) : '', side = p => at(p) ? dawn(at(p)) : own;
  const far = r.photos.filter(p => side(p) !== own); if (!far.length || far.length === r.photos.length) return [r];
  return [{ ...r, photos: r.photos.filter(p => side(p) === own) }, { ...r, photos: far, hm: far.map(at).sort()[0], title: '', memo: '', amount: '', part: true }];
}
const spot = r => (r.pid && place(r.pid)) || (r.place && places().find(p => p.ja === r.place)) || null;
const spotName = r => { const p = spot(r); return p ? short(p.ja) : r.place || ''; };
const line = l => l.slice().sort((a, b) => (a.date + hmOf(a) + a.at).localeCompare(b.date + hmOf(b) + b.at));
let pvl = [];

/* ---------- 画面いっぱいで見る。横に送れる ---------- */
function pvopen(id) {
  if (!pvl.some(x => x[0] === id)) { const r = R.find(x => x.photos.includes(id)); pvl = r ? r.photos.map(p => [p, r.id]) : []; }
  const v = $('#pv'), i = pvl.findIndex(x => x[0] === id); if (i < 0) return;
  v.innerHTML = `<div class="pvs">${pvl.map(() => '<div><img alt=""><p hidden>写真はまだ届いていません。</p></div>').join('')}</div><div class="pvc"></div><div class="pva"></div>`;
  v.hidden = false; const s = v.firstChild; s.scrollLeft = i * s.clientWidth;
  let cur = -1; const see = () => {
    const k = Math.max(0, Math.min(pvl.length - 1, Math.round(s.scrollLeft / s.clientWidth))); if (k === cur || v.hidden || !pvl[k] || !s.isConnected) return; cur = k;
    [...s.children].forEach((c, n) => { const g = c.firstChild, id = pvl[n][0]; if (Math.abs(n - k) <= 1) { if (!g.src) photoURL(id).then(u => { if (u) { g.src = u; c.lastChild.hidden = true; } else c.lastChild.hidden = false; }).catch(() => {}); } else if (Math.abs(n - k) > 3 && g.src) { g.removeAttribute('src'); drop(id); } });
    const r = R.find(x => x.id === pvl[k][1]), my = r && canEdit(r); v.querySelector('.pva').innerHTML = `<button data-a="pvclose">閉じる</button><button data-a="talk" data-v="${pvl[k][0]}">コメント</button>${my ? `${viewer() ? '' : `<button data-a="pwhere" data-v="${pvl[k][0]}">場所を直す</button>`}<button data-a="pvedit" data-v="${r.id}">書き直す</button><button data-a="phrm" data-v="${pvl[k][0]}">消す</button>` : ''}`; v.querySelector('.pvc').innerHTML = r ? `<b>${esc(hmOf(r))}　${esc(spotName(r))}</b><span>${md(r.date)}${r.who ? '　' + esc(nick(r.who)) : ''}　${k + 1}/${pvl.length}</span>${r.title ? `<span>${esc(r.title)}</span>` : ''}${r.memo ? `<span class="mm">${esc(r.memo)}</span>` : ''}${talks(pvl[k][0]).map(x => sayOne(x)).join('')}` : ''; saw([pvl[k][1], ...talks(pvl[k][0]).map(x => x.id)]);
  };
  s.addEventListener('scroll', see, { passive: true }); see();
}
const pvclose = () => { const v = $('#pv'); v.hidden = true; v.innerHTML = ''; for (const [p] of pvl) drop(p); fillPhotos(); };
async function rmPhoto(id) {
  const r = R.find(x => x.photos.includes(id) && !x.deleted); if (!r || !canEdit(r)) return; const old = JSON.parse(JSON.stringify(r)), n = { ...r, photos: r.photos.filter(p => p !== id) };
  const none = !n.photos.length && !n.title && !n.memo && !+n.amount;
  if (none) { r.deleted = Date.now(); await put('records', r); changed(); setTimeout(purge, 12000); } else { if (n.kind === '写真' && !n.photos.length) n.kind = 'ひとこと'; gone(id); await saveRec(n); }
  pvclose(); render(true);
  toast('写真を消しました。', async () => { if (none) { delete r.deleted; await put('records', r); changed(); } else { Y.delp = (Y.delp || []).filter(p => p !== id); delete Y.up[id]; await saveRec(old); } });
}
// 消した記録は、「元に戻す」が消えたあとで写真ごと片づける
async function purge(wait = 10000) {
  const l = R.filter(x => x.deleted && Date.now() - x.deleted >= wait); if (!l.length) return;
  for (const r of l) { for (const p of r.photos) { if (R.some(x => !x.deleted && x.photos.includes(p))) continue; await del('photos', p); await del('photos', 'o_' + p); gone(p); } await del('records', r.id); }
  R = R.filter(x => !l.includes(x)); if (wait) sync();
}
