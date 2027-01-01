'use strict';
/* 旅の記録: 下の欄にひとこと書くと、写真や買い物と一緒に時刻の順で並ぶ。訪問地の写真と説明は、その場所の最初にはさむ。 */

/* ---------- いまの日付と時刻。旅の間は、日本で見ている人も中国の時刻にそろえる ---------- */
const TRIP = [Date.UTC(2026, 11, 28, 3), Date.UTC(2027, 0, 1, 7)];
const onTrip = (t = Date.now()) => t >= TRIP[0] && t < TRIP[1];
function clock(d = new Date()) {
  if (!onTrip(+d)) return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hm: hmNow(d) };
  const c = new Date(+d + 288e5).toISOString(); return { date: c.slice(0, 10), hm: c.slice(11, 16) };
}
const mins = hm => /^\d\d?:\d\d/.test(hm || '') ? hm.split(':')[0] * 60 + +hm.split(':')[1] : null;
const mt = hm => mins(t24(hm)); // 深夜3時までは24時台から26時台として数える

/* ---------- 訪問地の候補: 近い場所、直前の記録、その時刻の前後の予定 ---------- */
// 予定に入っている場所(カードのないものも)を先に、近い順に6つ
const planKey = x => x.place && place(x.place) ? x.place : x.title ? '=' + x.title : '';
const nearby = (at, date = tnow()) => at ? [...new Map(plan(date).filter(x => x.at && planKey(x)[0] === '=').map(x => ['=' + x.title, Math.round(meters(at, x.at))])), ...nearest(at).map(([m, p]) => [p.id, Math.round(m)]), ...Object.entries(links()).filter(([, k]) => k.at).map(([n, k]) => ['=' + n, Math.round(meters(at, k.at))])].filter(x => x[1] <= 2000).sort((a, b) => a[1] - b[1]).slice(0, 6) : [];
const spotKey = r => r.pid && place(r.pid) ? r.pid : r.place ? '=' + r.place : '';
const keyName = v => { if (v[0] === '=') return v.slice(1); const p = v && place(v); return p ? (places().filter(q => short(q.ja) === short(p.ja)).length > 1 ? p.ja : short(p.ja)) : ''; };
const setKey = (r, v) => { delete r.lk; Object.assign(r, v[0] === '=' ? { pid: '', place: v.slice(1) } : { pid: v, place: '' }); const k = r.place && links()[r.place]; if (k) r.lk = k; return r; };
// 地図のリンクから入れた、行き先にない場所。名前 → { url, zh, addr, city, at }
let LK = {}; try { LK = JSON.parse(localStorage.getItem('tabimado-lk')) || {}; } catch (e) {}
const links = () => { const o = { ...LK }; for (const r of R) if (!r.deleted && r.lk && r.place && !place(r.pid)) o[r.place] = r.lk; for (const n in o) if (places().some(p => p.ja === n)) delete o[n]; return o; };
const fresh = () => S.me && Date.now() - S.me.t < 6e5;
const notHere = date => { const l = (U.days[date] || {}).no; return Array.isArray(l) ? l : []; };
async function setNot(date, v, on) { const l = notHere(date); if (!v || !dayOf(date) || l.includes(v) === on) return; U.days[date] = { ...U.days[date], no: on ? [...l, v] : l.filter(x => x !== v) }; await saveU(); }
// 住所から見積もった位置だけでは、訪問地を自動で決めない
const guessed = id => { const p = place(id); return !!(p && posOf(p)?.est); };
function cands(date, hm, near, skip) {
  const o = new Map(), now = mt(hm) ?? 720; date = tday(date, hm);
  const add = (v, why, s) => { if (!v || !keyName(v)) return; const e = o.get(v); if (!e) o.set(v, { v, why: [why], s }); else { if (e.why.length < 2 && !e.why.includes(why)) e.why.push(why); e.s = Math.min(e.s, s); } };
  for (const [id, m] of near || []) add(id, `約${Math.max(10, Math.round(m / 10) * 10)}m`, m <= 400 && !guessed(id) ? 1 + m / 1000 : 5 + m / 1e4);
  const before = line(R.filter(r => !r.deleted && !r.ph && !r.to && dayR(r) === date && !(skip || []).includes(r.id) && !r.id.startsWith('w_') && spotKey(r) && (mt(hmOf(r)) ?? 0) <= now)), l = before[before.length - 1];
  if (l) add(spotKey(l), 'さきほど', now - mt(hmOf(l)) <= 90 ? 2 : 6);
  const it = plan(date).filter(x => mins(x.time) !== null).map(x => [mt(x.time), x.place && place(x.place) ? x.place : '=' + (x.title || ''), x.time.padStart(5, '0')]).filter(x => x[1] !== '=').sort((a, b) => a[0] - b[0]);
  const i = it.filter(x => x[0] <= now + 15).length - 1;
  it.forEach(([t, v, s], n) => { const d = Math.abs(n - i); if (n <= i ? d <= 1 : d <= 2) add(v, `予定 ${s}`, n === i && now - t <= 240 ? 3 : n > i ? 4 + d / 10 : 4.5); });
  // 同じくらい近いなら、予定にある場所を先に。「違う」と直した場所と、予定から消した場所は、その日は自動で選ばない
  const here = new Set(plan(date).map(planKey)), no = new Set([...notHere(date), ...plan(date, true).map(planKey).filter(v => !here.has(v))]);
  for (const e of o.values()) { if (e.s < 1.5 && here.has(e.v)) e.s -= .5; if (no.has(e.v)) e.s += 10; }
  return [...o.values()].sort((a, b) => a.s - b.s).slice(0, 8);
}
// 並べて見せるときは時刻順。予定にない場所は、いまの時刻のところに置く
function byClock(l, date, hm) {
  const now = mt(hm) ?? 720, it = plan(tday(date, hm)).filter(x => mins(x.time) !== null);
  return l.map(c => {
    const near = it.filter(x => (x.place && place(x.place) ? x.place : '=' + (x.title || '')) === c.v).sort((a, b) => Math.abs(mt(a.time) - now) - Math.abs(mt(b.time) - now))[0], said = c.why.map(w => /^予定 (.+)/.exec(w)).find(Boolean);
    const tm = said ? said[1] : near ? near.time.padStart(5, '0') : ''; return { ...c, t: tm ? mt(tm) : now, why: tm && !said ? [...c.why.slice(0, 1), `予定 ${tm}`] : c.why };
  }).sort((a, b) => a.t - b.t);
}
const auto = l => l[0] && l[0].s <= 3 ? l[0].v : '';
// 下の欄で選んでいる訪問地。自分で選んだものは2時間か日付が変わるまで続く
function cur() {
  const n = clock(), l = cands(n.date, n.hm, fresh() ? nearby(S.me.at) : []);
  if (S.pick && (S.pick.date !== tday(n.date, n.hm) || Date.now() - S.pick.t > 72e5)) S.pick = null;
  const v = S.pick ? S.pick.v : auto(l); if (v && !l.some(x => x.v === v)) l.unshift({ v, why: ['選択中'], s: 0 });
  return { v, top: v || (l[0] ? l[0].v : ''), l: byClock(l, n.date, n.hm), ...n };
}
const cbtn = (c, act, on) => `<button class="cand" data-a="${act}" data-v="${esc(c.v)}" aria-pressed="${on}"><b>${esc(keyName(c.v))}</b><small>${esc(c.why.join('・'))}</small></button>`;

/* ---------- 書いた文から金額と種類を読む ---------- */
const KNUM = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }, KU = { 十: 10, 百: 100, 千: 1000 };
const kan = s => { let t = 0, n = 0, had = false; for (const c of s) if (c in KU) { t += (had ? n : 1) * KU[c]; n = 0; had = false; } else { n = n * 10 + KNUM[c]; had = true; } return t + n; };
const MONEY = /(?:[¥￥]\s*([\d０-９][\d０-９,，.．]*)|([\d０-９][\d０-９,，.．]*)\s*(?:人民元|元|块|塊|げん|ゲン)(?![気々化旦祖素日])|([〇零一二三四五六七八九十百千]+)\s*(?:人民元|元|块|塊)(?![気々化旦祖素日]))/;
function reading(t) {
  t = t.trim(); const m = MONEY.exec(t); if (!m) return { kind: 'ひとこと', cat: 'その他', title: '', memo: t, amount: '' };
  const amount = m[3] ? kan(m[3]) : num(m[1] || m[2]), rest = (t.slice(0, m.index) + t.slice(m.index + m[0].length)).trim().replace(/[\s、。,，]+$/, '');
  if (amount === '') return { kind: 'ひとこと', cat: 'その他', title: '', memo: t, amount: '' };
  const [kind, cat] = /タクシー|地下鉄|電車|バス|列車|滴滴|ディディ/.test(t) ? ['支出', '交通'] : /入場|チケット|切符/.test(t) ? ['支出', '入場'] : /食べ|飲|ランチ|ごはん|ご飯|昼食|夕食|朝食|麺|小籠包|生煎|餃子|ワンタン|饅頭|まんじゅう|コーヒー|カフェ|お茶|ミルクティー|ビール|ケーキ|パン|ガレット|スイーツ|火鍋|蟹|団子/.test(t) ? ['食べた', '食事'] : ['買った', '買い物'];
  const plain = rest && rest.length <= 20 && !/[\n。]/.test(rest) && /^[\s、。,，]*$/.test(t.slice(m.index + m[0].length)) && !/[をはがでにも]$/.test(rest);
  return { kind, cat, title: plain ? rest : '', memo: plain ? '' : t, amount };
}
const QK = [['買った', '買い物'], ['食べた', '食事'], ['支出', '交通'], ['支出', '入場'], ['ひとこと', '']];
function qread() { const x = reading(S.q || ''); if (x.amount !== '' && S.qk) { const [k, c] = S.qk; return c ? { ...x, kind: k, cat: c } : { kind: 'ひとこと', cat: 'その他', title: '', memo: S.q.trim(), amount: '' }; } return x; }

/* ---------- 下の欄 ---------- */
const myId = () => uid(viewer() ? 'w_' : 'r');
const canEdit = r => !viewer() || (r.id.startsWith('w_') && r.who === AU.who);
const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const qfoot = () => `<div class="qb"><p id="ship" role="status" hidden></p><div id="qtop"></div><div class="qi"><label class="qx" aria-label="撮った写真を選ぶ">${icon('<rect class="f" x="3.500" y="4.500" width="17" height="15" rx="2.500"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="M4 17l5-4 3.500 2.500L16 11l4.500 4.500"/>')}<input type="file" id="fpick" accept="image/*" multiple></label><label class="qx ed" aria-label="いま撮る">${icon(ICON.record)}<input type="file" id="fshoot" accept="image/*" capture="environment"></label><textarea id="qt" rows="1" aria-label="ひとこと" placeholder="${viewer() ? 'ふたりにひとこと' : 'ひとこと'}">${esc(S.q || '')}</textarea><button class="qgo" data-a="qsend">残す</button></div></div>`;
function qtop() {
  const e = $('#qtop'); if (!e) return; const to = S.to && liveRec(S.to); if (!to) S.to = null; const c = cur(), t = (S.q || '').trim(), x = qread(); let re = S.re && R.find(r => r.id === S.re && !r.deleted); if (S.re && (!re || Date.now() - S.ret > 6e5)) { S.re = null; re = null; }
  const was = e.querySelector('.cands'), left = was && S.cv === c.v ? was.scrollLeft : null, lk = e.querySelector('.qk')?.scrollLeft || 0;
  e.innerHTML = (to ? `<div class="qre"><span><b>${esc(nick(to.who))}</b>「${esc(gist(to, 20))}」に返信</span><button data-a="reply" data-v="">やめる</button></div>` : re ? `<div class="qre"><span><b>${reNow(re) ? '' : esc(hmOf(re)) + '　'}${esc(spotName(re) || '移動中など')}</b> に${reNow(re) ? 'いまの時刻でひとこと' : 'ひとこと差し込む'}</span><button data-a="qre" data-v="">やめる</button></div>`
    : viewer() ? '' : `<div class="cands"><button class="cand arr" data-a="arrive"${c.v ? '' : ' disabled'}><b>着いた</b></button>${c.l.map(o => cbtn(o, 'qpid', o.v === c.v)).join('')}<button class="cand" data-a="where" data-v=""><b>ほかの場所</b></button></div>`)
    + (MONEY.test(t) && !viewer() && !to ? `<div class="qk">${QK.map(([k, n], i) => `<button data-a="qk" data-v="${i}" aria-pressed="${n ? x.amount !== '' && x.cat === n : x.amount === ''}">${n || '金額にしない'}</button>`).join('')}${x.amount !== '' ? `<b>${cny(x.amount)}<small>約${yen(x.amount)}</small></b>` : ''}</div>` : '');
  const l = e.querySelector('.cands'); if (l) { const b = [...l.querySelectorAll('[data-a=qpid]')].find(x => x.dataset.v === c.top); l.scrollLeft = left ?? (b ? b.offsetLeft - l.querySelector('.arr').offsetWidth - 8 : 0); } const k = e.querySelector('.qk'); if (k) k.scrollLeft = lk;
  $('.qgo').disabled = !t; S.cv = c.v;
}
const qgrow = () => { const t = $('#qt'); if (t) { t.style.height = 'auto'; t.style.height = Math.min(120, t.scrollHeight + 4) + 'px'; } };
const qkeep = () => { try { S.q ? localStorage.setItem('tabimado-q', S.q) : localStorage.removeItem('tabimado-q'); } catch (e) {} };
const qclear = () => { S.q = ''; S.qk = null; qkeep(); if ($('#qt')) $('#qt').value = ''; qgrow(); };
// 「ここにひとこと」の相手がその日の最後の場所なら、いまの時刻で残す。あとで別の場所へ動いていれば、その場面に差し込む
const reNow = re => {
  const n = clock(), d = tday(n.date, n.hm); if (dayR(re) !== d) return false;
  const l = line(recMain().filter(r => dayR(r) === d)), at = l.findIndex(r => r.id === re.id), home = r => r.id.startsWith('w_'), k = r => spotKey(spot(r) ? { pid: spot(r).id } : r);
  const base = l.slice(0, at + 1).filter(r => !home(r)).pop(); return at >= 0 && l.slice(at + 1).every(r => home(r) || (base && k(r) === k(base)));
};
async function post(o, text) {
  const c = cur(), to = S.to && liveRec(S.to), at0 = !to && S.re && liveRec(S.re), now = at0 && reNow(at0), re = to || !now && at0, r = { id: myId(), kind: 'ひとこと', cat: 'その他', date: c.date, hm: c.hm, title: '', amount: '', place: '', pid: '', memo: '', photos: [], at: new Date().toISOString(), who: AU ? AU.who : '', ...o };
  if (re) { Object.assign(r, { date: re.date, hm: hmOf(re), ...(to ? { to: to.id, ...(to.priv ? { priv: true } : {}) } : { re: re.id }) }); setKey(r, spotKey(re)); }
  else if (!viewer()) { setKey(r, now && !at0.id.startsWith('w_') ? spotKey(at0) : c.v); if (fresh()) r.near = nearby(S.me.at); }
  await saveRec(r); if (!re) { S.end = true; if (S.rday) S.rday = dayR(r); } S.re = S.to = null; if (S.rec !== 'all') S.rec = 'all';
  render(true); if (re) $(`[data-r="${r.id}"]`)?.scrollIntoView({ block: 'center' });
  toast(text, async () => { r.deleted = Date.now(); await put('records', r); changed(); setTimeout(purge, 12000); }); return r;
}

/* ---------- 訪問地を選び直す ---------- */
// ph に写真の番号があるときは、その写真だけを直す
function where(ids, ph = []) {
  S.wids = ids; S.wph = ph; const all = inOrder(ids.map(liveRec).filter(Boolean).flatMap(x => x.photos.map(p => [p, x]))), one = ph.length && all.find(x => x[0] === ph[0]);
  const r = one ? one[1] : ids.length && R.find(x => x.id === ids[0]), n = r ? { date: r.date, hm: one ? shotAt(one).slice(11, 16) : hmOf(r) } : clock();
  const l = cands(n.date, n.hm, r ? r.near : fresh() ? nearby(S.me.at) : [], ids), v = r ? spotKey(r) : cur().v;
  sheet('どこの記録ですか', `${v && r ? `<p>いまは<b>「${esc(keyName(v))}」</b>になっています。</p>` : ''}${r ? `<p class="sub">${md(r.date)}　${esc(hmOf(r))}　写真とコメントはそのまま残ります。</p>` : ''}${all.length && (all.length > 1 || ids.length > 1) ? `<p class="lab">直す写真</p><div class="wph">${all.map(([p]) => `<button data-a="wph" data-v="${p}" aria-pressed="${ph.includes(p)}" aria-label="この写真を選ぶ"><img data-photo="${p}" data-thumb="1" alt=""></button>`).join('')}</div><p id="wpn" class="sub" role="status" aria-live="polite">${wphText()}</p>` : ''}${l.length ? '<p class="lab">近くと予定から選ぶ</p>' : ''}<div class="wl2" style="margin-top:6px">${byClock(l, n.date, n.hm).map(c => cbtn(c, 'wset', c.v === v)).join('')}</div><button class="btn go" data-a="lopen" style="margin-top:12px">地図のリンクから入れる</button><label class="f">すべての行き先から探す<input id="wq" autocomplete="off" placeholder="名前、街、種類"></label><div id="wr" class="wl2"></div><label class="f">行き先にない場所の名前<input id="wn" value="${esc(v[0] === '=' ? v.slice(1) : '')}"></label><div class="two" style="margin-top:12px"><button class="btn" data-a="wname">この名前にする</button><button class="btn" data-a="wset" data-v="">場所を付けない</button></div>`, '', 'where');
  wfind();
}
const wphText = () => { const n = (S.wph || []).length, all = (S.wids || []).length; return n ? `選んだ${n}枚だけを直します。ほかの写真とひとことは、いまの場所のままです。` : `${all > 1 ? `${all}件まとめて直します。` : '全部まとめて直します。'}一部だけ直すときは、その写真を押してください。`; };
function wph(p) {
  const l = S.wph || []; S.wph = l.includes(p) ? l.filter(x => x !== p) : [...l, p];
  document.querySelectorAll('.wph button').forEach(b => b.setAttribute('aria-pressed', S.wph.includes(b.dataset.v))); $('#wpn').textContent = wphText();
}
// 選んだ写真だけを、別の記録に分けて場所を付ける。コメントは写真に付いているので、一緒に動く
async function wsetPh(ids, ph, v) {
  const was = [], made = [];
  for (const r of ids.map(liveRec).filter(x => x && x.photos.some(p => ph.includes(p)))) {
    const go = r.photos.filter(p => ph.includes(p)), stay = r.photos.filter(p => !ph.includes(p)), said = r.title || r.memo || +r.amount || replies(r).length, pts = l => { const o = Object.fromEntries(l.filter(p => r.pt && r.pt[p]).map(p => [p, r.pt[p]])); return Object.keys(o).length ? { pt: o } : {}; };
    const first = l => { const t = l.map(p => r.pt && r.pt[p]).filter(t => t && t.slice(0, 10) === r.date).sort()[0]; return t ? { hm: t.slice(11, 16) } : { hm: hmOf(r) }; };
    was.push({ ...r }); if (!stay.length && !said) { await saveRec(setKey({ ...r }, v)); continue; }
    const { pt, re, to, ...b } = r, n = setKey({ ...b, id: myId(), kind: '写真', title: '', memo: '', amount: '', cat: 'その他', photos: go, ...pts(go), ...first(go) }, v);
    await saveRec(n); made.push(n.id); // 写真がどの記録にもない時を作らないよう、新しい方を先に残す
    await saveRec({ ...b, ...(re ? { re } : {}), ...(to ? { to } : {}), photos: stay, ...pts(stay), ...(said ? {} : first(stay)), kind: r.kind === '写真' && !stay.length ? 'ひとこと' : r.kind });
  }
  for (const r of was) { const k = spotKey(r); if (k && k !== v && !R.some(x => !x.deleted && !x.ph && dayR(x) === dayR(r) && spotKey(x) === k)) await setNot(dayR(r), k, true); await setNot(dayR(r), v, false); }
  close(); render(true); toast(`写真${ph.length}枚を${v ? `「${keyName(v)}」にしました。` : '、場所なしにしました。'}`, async () => {
    for (const r of was) { await saveRec(r); await setNot(dayR(r), spotKey(r), false); }
    for (const id of made) { const r = R.find(x => x.id === id); if (r) { r.photos = []; r.deleted = Date.now(); await put('records', r); changed(); } }
    setTimeout(purge, 12000);
  });
}

/* ---------- その日の記録を正として、「今日」の工程を直す ---------- */
const recKey = r => spotKey(spot(r) ? { pid: spot(r).id } : r);
// 記録を、動いた順の訪問地にまとめる。1時間以内に同じ場所の記録がまたあれば、続きとみなす
function visited(day) {
  const out = []; let none = 0;
  for (const r of line(recMain().filter(r => dayR(r) === day && !r.id.startsWith('w_') && !r.priv))) {
    const k = recKey(r); if (!k) { none++; continue; }
    const t = [hmOf(r), ...r.photos.map(p => r.pt && r.pt[p]).filter(t => t && tday(t.slice(0, 10), t.slice(11, 16)) === day).map(t => t.slice(11, 16))].map(t24).filter(t => mins(t) !== null).sort(); if (!t.length) continue;
    const a = t[0], z = t[t.length - 1], g = out.filter(x => x.k === k).pop();
    if (g && (g === out[out.length - 1] || mins(a) - mins(g.z) <= 60)) { if (a < g.a) g.a = a; if (z > g.z) g.z = z; g.lk ||= r.lk; } else out.push({ k, a, z, lk: r.lk });
  }
  return { l: out.sort((x, y) => x.a.localeCompare(y.a)), none };
}
let KO = null; // { day, rows: [{ t, name, id?, v?, on, why }] }
function koutei(day) {
  const { l, none } = visited(day); if (!l.length) return toast('場所の付いた記録が、この日はまだありません。');
  const now = plan(day), pool = [...now, ...plan(day, true)], used = new Set(), end = l.reduce((m, g) => g.z > m ? g.z : m, ''), rows = [];
  const same = (x, g) => { const i = info(x), p = g.k[0] !== '=' && place(g.k), t = x.place && place(x.place) ? x.place : '=' + (x.title || ''), zh = p ? p.zh : g.lk && g.lk.zh; return t === g.k || (p && !x.place && (x.title === p.ja || x.title === short(p.ja))) || (!!zh && zh === i.zh); };
  for (const g of l) {
    const x = pool.filter(x => !used.has(x.id) && same(x, g)).sort((a, b) => !!a.off - !!b.off || Math.abs((mt(a.time) ?? 9999) - mins(g.a)) - Math.abs((mt(b.time) ?? 9999) - mins(g.a)))[0];
    if (x) used.add(x.id); const o = x && hasTime(x) ? t24(x.time) : '';
    rows.push({ t: g.a, name: x ? info(x).ja : keyName(g.k), id: x && x.id, v: g, on: true, why: !x ? '工程に足す' : x.off ? '消した予定を戻す' : o === g.a ? '予定どおり' : o ? `${t12(o)}の予定だった` : '時刻を入れる' });
  }
  // 記録のない予定: きょうの、最後の記録よりあとの予定だけは残す
  const c = tnow(); for (const x of now) if (!used.has(x.id)) { const ahead = day === c && hasTime(x) && !x.done && t24(x.time) > end; rows.push({ t: x.tk || '', name: info(x).ja, id: x.id, on: ahead, ahead, why: ahead ? 'これからの予定' : '記録なし' }); }
  rows.sort((a, b) => a.t.localeCompare(b.t)); KO = { day, rows };
  sheet(`${md(day)}の工程を直す`, `<p>この日の記録をもとにした工程です。<b>印を付けたものだけ</b>が「今日」に残ります。</p><p class="sub">外したものは「消した予定」に移り、戻せます。写真と記録は変わりません。${none ? `場所の付いていない記録${none}件は入りません。` : ''}</p><div class="ko">${rows.map((x, i) => `<label class="chk${x.v ? '' : ' nr'}"><input type="checkbox" data-ko="${i}"${x.on ? ' checked' : ''}><b>${esc(t12(x.t))}</b><span>${esc(x.name)}<br><span class="sub">${esc(x.why)}</span></span></label>`).join('')}</div>`, '<button class="btn save" data-a="kogo">この内容で工程を直す</button>', 'koutei');
}
async function kogo() {
  if (!KO) return; const { day, rows } = KO, was = {}, add = []; KO = null;
  document.querySelectorAll('#sheet [data-ko]').forEach(e => { rows[+e.dataset.ko].on = e.checked; });
  const all = [...plan(day), ...plan(day, true)], set = (id, o) => { const x = all.find(x => x.id === id); if (!x) return; was[id] = { ...U.edits[id], time: x.time || '', done: !!x.done, off: !!x.off }; U.edits[id] = { ...U.edits[id], ...o }; };
  let pos = last(day);
  for (const x of rows) {
    if (x.id) { if (!x.on) { if (!all.find(y => y.id === x.id)?.off) set(x.id, { off: true }); } else if (x.v) set(x.id, { time: t12(x.t), done: true, off: false }); else if (!x.ahead) set(x.id, { done: true }); continue; }
    if (!x.on) continue;
    const k = x.v.k, lk = x.v.lk || {}; add.push({ id: uid('i'), day, pos, time: t12(x.t), note: '', done: true, ...(k[0] === '=' ? { title: k.slice(1), zh: lk.zh || '', addr: lk.addr || '', ...(lk.at ? { at: lk.at } : {}) } : { place: k }) }); pos += 1000;
  }
  U.items.push(...add); await saveU(); close(); S.tab = 'today'; S.day = day; S.ptidy = false; render();
  toast(`${md(day)}の工程を、記録に合わせました。`, async () => { Object.assign(U.edits, was); for (const x of U.items) if (add.some(a => a.id === x.id)) x.deleted = Date.now(); await saveU(); });
}

// 行き先にない場所として名前を入れたもの。3人の記録から集め、新しい順に並べる。記録の前に選んだだけの名前は、このiPhoneで覚えておく
let NM = {}; try { NM = JSON.parse(localStorage.getItem('tabimado-nm')) || {}; } catch (e) {}
function named() {
  const o = new Map(), put1 = (n, d, t) => { if (!n || places().some(p => p.ja === n || short(p.ja) === n)) return; const e = o.get(n); if (!e || d > e.d) o.set(n, { n, d, t }); };
  for (const n in NM) put1(n, NM[n], ''); for (const r of R) if (!r.deleted && !r.ph && !r.to && r.place && !place(r.pid)) put1(r.place, r.date + hmOf(r), dayR(r));
  return [...o.values()].sort((a, b) => b.d.localeCompare(a.d));
}
function wfind() {
  const q = ($('#wq')?.value || '').trim().toLowerCase(), hit = l => !q || l.join(' ').toLowerCase().includes(q), lk = links();
  const a = named().filter(x => hit([x.n, lk[x.n]?.zh || ''])).slice(0, q ? 30 : 8), l = places().filter(p => hit([p.ja, p.zh, p.city, p.type])).slice(0, q ? 30 : 8);
  if ($('#wr')) $('#wr').innerHTML = [...a.map(x => cbtn({ v: '=' + x.n, why: [x.t ? `前に入れた名前・${+x.t.slice(5, 7)}/${+x.t.slice(8)}` : '前に入れた名前'] }, 'wset', false)), ...l.map(p => cbtn({ v: p.id, why: [p.city + '・' + (p.type || '')] }, 'wset', false))].join('') || '<p class="sub">見つかりません。</p>';
}
async function wset(v) {
  if (v && v[0] === '=' && !(S.wids || []).length) { const n = clock(); NM[v.slice(1)] = n.date + n.hm; try { localStorage.setItem('tabimado-nm', JSON.stringify(NM)); } catch (e) {} }
  const ids = S.wids || [], was = []; if (!ids.length) { S.pick = { v, date: tnow(), t: Date.now() }; await setNot(tnow(), v, false); }
  if (ids.length && (S.wph || []).length) return wsetPh(ids, S.wph, v);
  const l = ids.map(liveRec).filter(Boolean); for (const r of [...l]) l.push(...replies(r).filter(x => !l.includes(x)));
  for (const r of l) { was.push({ ...r }); await saveRec(setKey({ ...r }, v)); }
  for (const r of was) { const k = spotKey(r); if (k && k !== v && !R.some(x => !x.deleted && !x.ph && dayR(x) === dayR(r) && spotKey(x) === k)) await setNot(dayR(r), k, true); await setNot(dayR(r), v, false); }
  close(); render(true); toast(v ? `「${keyName(v)}」にしました。` : '場所を外しました。写真とコメントは残っています。', was.length ? async () => { for (const r of was) { await saveRec(r); await setNot(dayR(r), spotKey(r), false); } } : undefined);
}

/* ---------- 地図のリンクから場所を入れる。百度地図とAppleマップの「共有」の文やリンクを読む ---------- */
const MAPURL = /https?:\/\/(?:j\.map\.baidu\.com|map\.baidu\.com|maps\.apple\.com|maps\.apple)\/[^\s<>"'，。、）)」】]*/i;
const lkAt = g => g.map(r => r.lk).find(Boolean);
// 中国の中の地図は位置がわざとずらしてあることがある。GPSの位置に直す
const gcjOff = (la, ln) => {
  const P = Math.PI, x = ln - 105, y = la - 35, q = Math.sqrt(Math.abs(x)), s = (20 * Math.sin(6 * x * P) + 20 * Math.sin(2 * x * P)) * 2 / 3, r = la / 180 * P, m = 1 - .00669342162296594323 * Math.sin(r) ** 2;
  const a = -100 + 2 * x + 3 * y + .2 * y * y + .1 * x * y + .2 * q + s + (20 * Math.sin(y * P) + 40 * Math.sin(y / 3 * P)) * 2 / 3 + (160 * Math.sin(y / 12 * P) + 320 * Math.sin(y * P / 30)) * 2 / 3;
  const b = 300 + x + 2 * y + .1 * x * x + .1 * x * y + .1 * q + s + (20 * Math.sin(x * P) + 40 * Math.sin(x / 3 * P)) * 2 / 3 + (150 * Math.sin(x / 12 * P) + 300 * Math.sin(x / 30 * P)) * 2 / 3;
  return [a * 180 / (6378245 * (1 - .00669342162296594323) / (m * Math.sqrt(m)) * P), b * 180 / (6378245 / Math.sqrt(m) * Math.cos(r) * P)];
};
const gcj2wgs = ([la, ln]) => { let a = la, b = ln; for (let i = 0; i < 3; i++) { const [x, y] = gcjOff(a, b); a = la - x; b = ln - y; } return [a, b]; };
const okAt = a => a && a[0] > 18 && a[0] < 54 && a[1] > 73 && a[1] < 136 ? a.map(n => Math.round(n * 1e5) / 1e5) : null;
const NONAME = /^(地图上的点|標記的地點|标记的位置|ドロップされたピン|マークされた場所|Dropped Pin|Marked Location|我的位置)$/i;
// 長いリンクは、つながっていなくても読める
function fromUrl(s) {
  let u; try { u = new URL(s); } catch (e) { return {}; }
  const q = u.searchParams, o = {}, pair = t => { const m = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(t || ''); return m && [+m[1], +m[2]]; };
  if (/baidu/.test(u.hostname)) {
    const seg = u.pathname.split('/'); if (/^(poi|search)$/.test(seg[1])) o.zh = decodeSafe(seg[2] || '').replace(/\+/g, ' ');
  } else {
    o.name = q.get('name') || (pair(q.get('q')) ? '' : q.get('q')) || ''; o.addr = q.get('address') || '';
    const p = ['coordinate', 'll', 'q', 'center', 'sll'].map(k => pair(q.get(k))).find(Boolean);
    if (p) { const a = [p, gcj2wgs(p)]; o.at = okAt(fresh() ? a.sort((x, y) => meters(S.me.at, x) - meters(S.me.at, y))[0] : a[0]); }
    if (/[ぁ-んァ-ヶ]/.test(o.name)) o.zh = ''; else o.zh = o.name;
  }
  if (NONAME.test(o.name || '')) o.name = ''; if (NONAME.test(o.zh || '')) o.zh = ''; return o;
}
const decodeSafe = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };
function fromText(t) {
  const url = (MAPURL.exec(t) || [''])[0], rest = t.replace(/https?:\/\/\S+/g, '\n').replace(/查看详情|点击查看|>>|#百度地图#|\[?百度地图\]?|来自百度地图|Appleマップ|Apple Maps/g, '\n'), m = /(?:这里是|我在)\s*([^：:\n]+)[：:]?\s*([^\n]*)/.exec(rest);
  /* iPhoneの百度の「更多」から渡される文: 分享地点: / 名前 / 住所（ないときは名前がもう一度） / リンク */
  const g = /分享地点\s*[：:]([\s\S]*)/.exec(rest), gl = g ? g[1].split('\n').map(x => x.trim()).filter(Boolean) : [];
  const p = gl.length ? { zh: gl[0], addr: gl.slice(1).find(x => x !== gl[0]) || '' } : m ? { zh: m[1].trim(), addr: m[2].trim() } : rest.trim() ? readPaste(rest) : { zh: '', addr: '' }, u = url ? fromUrl(url) : {};
  if (NONAME.test(p.zh)) p.zh = '';
  return { url, name: u.name || '', zh: p.zh || u.zh || '', addr: p.addr || u.addr || '', at: u.at || null };
}
let L = null; // 読み取ったもの
function lopen(t = '') {
  L = null;
  sheet('地図のリンクから入れる', `<p class="sub">百度地図かAppleマップで場所を開き、「共有」からコピーします。百度の「复制链接」はリンクだけなので、名前はご自分で入れます。共有の文ごと貼ると、名前も入ります。</p><button class="btn go" data-a="lpaste" style="margin-top:10px">コピーしたものを貼る</button>${area('lt', '貼る欄（指で長押しして貼ってもかまいません）', t)}<p id="ls" class="sub" style="margin-top:8px" role="status" aria-live="polite"></p>${field('ln', '記録に出す名前')}${field('la', '住所（分かれば）', '', 'lang="zh-Hans"')}<label class="chk"><input type="checkbox" id="lp"><span><b>行き先にも入れる</b><br><span class="sub">入れなければ、記録だけに残ります。</span></span></label>`, (S.wids || []).length ? '<button class="btn save" data-a="lset">この場所にする</button>' : '<button class="btn save" data-a="lgo">いまの時刻で記録に残す</button><button class="btn" data-a="lset">場所を選ぶだけ</button>', 'link');
  if (t) lread();
}
const lput = (id, v) => { const e = $('#' + id); if (e && (!e.value || e.value === e.dataset.auto)) e.value = e.dataset.auto = v || ''; };
async function lread() {
  const t = val('lt'), say = s => { if ($('#ls')) $('#ls').textContent = s; }; if (!t) { L = null; return say(''); }
  const me = L = fromText(t), show = () => { lput('ln', L.name || L.zh); lput('la', L.addr); };
  const done = () => say(!L.url && !val('ln') ? '' : !val('ln') ? `${/baidu/.test(L.url) ? '百度のリンクだけでは、名前が分かりません' : '名前は読み取れませんでした'}。名前を入れれば残せます。リンクも一緒に残るので、あとで地図を開けます。` : L.at ? '名前と位置を読み取りました。名前は書き直せます。' : '名前を読み取りました。位置は分かりません。');
  show(); if (!/^https?:\/\/maps\.apple\//i.test(L.url)) return done(); // 短いリンクの先だけ、つながっているときに調べる
  if (!ready() || !AU || AU.dead || !navigator.onLine) return done();
  say('リンクの先を調べています…');
  try {
    const r = await api('/rest/v1/rpc/tabi_link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ u: L.url }) }, 12000), j = json(r);
    if (L !== me || !$('#ln')) return; if (!r.ok || !j) throw new Error('link ' + r.status);
    const u = MAPURL.test(j) ? fromUrl(j) : {}; L.at ||= u.at || null; L.name ||= u.name || ''; L.zh ||= u.zh || ''; L.addr ||= u.addr || '';
    show(); done();
  } catch (e) { console.warn(e); if (L === me && $('#ln')) done(); }
}
const cityAt = k => /苏州|蘇州|Suzhou/i.test(k.addr + k.zh) || (k.at && k.at[1] < 120.95) ? '蘇州' : '上海';
const addLink = async (name, k) => { const id = uid('p'); U.places.push({ id, type: '見つけた', ja: name, zh: k.zh || '', addr: k.addr || '', city: cityAt(k), hours: '', note: '', ...(k.at ? { at: k.at, rough: 1 } : {}), ...(k.url ? { map: k.url } : {}) }); await saveU(); return id; };
async function lset() {
  const name = val('ln').slice(0, 60); if (!name) return toast('名前を入れてください。');
  const x = L || {}, k = { url: x.url || '', zh: x.zh || (/[ぁ-んァ-ヶ]/.test(name) ? '' : name), addr: val('la'), at: x.at || null }, same = places().find(p => p.ja === name || (k.zh && p.zh === k.zh));
  if (same) return wset(same.id);
  if ($('#lp').checked) return wset(await addLink(name, k));
  LK[name] = k; try { localStorage.setItem('tabimado-lk', JSON.stringify(LK)); } catch (e) {}
  return wset('=' + name);
}
function lshow(name) {
  const k = links()[name]; if (!k) return; const url = MAPURL.exec(k.url || '')?.[0], x = { zh: k.zh || name, addr: k.addr || '' };
  sheet(name, `${x.zh !== name ? `<p lang="zh-Hans" style="font-size:22px;font-weight:600">${esc(x.zh)}</p>` : ''}${x.addr ? `<p lang="zh-Hans">${esc(x.addr)}${cpy(x.addr)}</p>` : ''}${url ? `<div class="stack"><a class="btn go" href="${esc(url)}">もとの地図のリンクを開く</a></div>` : ''}${viewer() ? '' : `<div class="stack"><button class="btn" data-a="ladd" data-v="${esc(name)}">行き先にも入れる</button></div>`}${goBtns(x)}`);
}
async function ladd(name) {
  const k = links()[name]; if (!k) return; const id = await addLink(name, k);
  for (const r of R.filter(r => !r.deleted && r.place === name && r.lk)) await saveRec(setKey({ ...r }, id));
  close(); render(true); toast(`「${name}」を行き先に入れました。`);
}

/* ---------- 訪問地の写真。電波なしでも出るよう、アプリの中に持つ ---------- */
let PIC = {};
async function loadPics() {
  const j = await (await fetch('./shashin.json')).json();
  for (const [k, p] of Object.entries(j)) { const b = Uint8Array.from(atob(p.d), c => c.charCodeAt(0)); PIC[k] = { ...p, d: undefined, src: URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })) }; }
  if (['record', 'ready'].includes(S.tab)) refresh();
}
const pic = p => p && PIC[p.pic || p.id];
const credit = x => `<a class="cr" href="${esc(x.page)}">写真: ${esc(x.by)}（${esc(x.lic)}、縮小）</a>`;
const picks = () => { const l = Object.values(PIC); return l.length ? `<div class="sec"><h2>訪問地の写真の出どころ</h2></div><div class="card">${l.map(x => `<p class="sub"><a href="${esc(x.page)}">${esc(x.t)}</a>　${esc(x.by)}　${x.lu ? `<a href="${esc(x.lu)}">${esc(x.lic)}</a>` : esc(x.lic)}</p>`).join('')}<p class="sub">Wikimedia Commonsの写真を縮小しています。</p></div>` : ''; };

/* ---------- 写真へのコメント。写真とは別の記録（ph に写真の番号）にして、3人ともどの写真にも付けられるようにする ---------- */
const recMain = () => recs().filter(r => !r.ph && !rootOf(r)).flatMap(halves);
const talks = p => R.filter(r => r.ph === p && !r.deleted).sort((a, b) => String(a.at).localeCompare(String(b.at)));
const cutS = (t, n) => { const a = [...t.replace(/\s+/g, ' ')]; return a.length > n ? a.slice(0, n).join('') + '…' : t; };
// 写真の高さに収まる分だけ、古い順に上から並べる。入りきらないときは古いものをまとめる
const bub = p => { const l = talks(p); return l.length ? `<span class="bubs">${l.map(x => `<span class="bub ${WC[x.who] || 'wa'}${isNew(x.id) ? ' new' : ''}"><b>${x.to ? '↳ ' : ''}${esc(x.memo)}</b></span>`).join('')}</span>` : ''; };
const fitBub = e => {
  const l = [...e.querySelectorAll('.bub:not(.more)')], h = e.clientHeight; e.querySelector('.more')?.remove(); l.forEach(x => { x.hidden = false; }); if (!h) return;
  const over = () => { const z = l[l.length - 1]; return z.offsetTop + z.offsetHeight > h; }; if (!over()) return;
  const m = document.createElement('span'); m.className = 'bub more'; e.prepend(m);
  for (let i = 0; i < l.length - 1; i++) { l[i].hidden = true; m.textContent = `ほか${i + 1}件`; if (!over()) return; }
};
const bubEye = new ResizeObserver(l => l.forEach(x => fitBub(x.target)));
const fillBubs = () => { bubEye.disconnect(); document.querySelectorAll('.bubs').forEach(e => bubEye.observe(e)); };
const sayOne = (x, act) => `<div class="say ${WC[x.who] || 'wa'}${x.to ? ' re' : ''}${isNew(x.id) ? ' new' : ''}"><span>${x.to ? quote(x) : ''}<i>${esc(nick(x.who))}</i>${esc(x.memo)}</span>${act ? `<button data-a="creply" data-v="${x.id}">返信</button>${canEdit(x) ? `<button data-a="cdel" data-v="${x.id}">消す</button>` : ''}` : ''}</div>`;
const talkList = p => talks(p).map(x => sayOne(x, true)).join('');
const cq = () => { const x = S.cto && liveRec(S.cto), e = $('#cq'); if (!x) S.cto = null; if (e) e.innerHTML = x ? `<div class="qre"><span><b>${esc(nick(x.who))}</b>「${esc(gist(x, 20))}」に返信</span><button data-a="creply" data-v="">やめる</button></div>` : ''; };
function talk(p) {
  const r = R.find(x => x.photos.includes(p) && !x.deleted); if (!r) return; S.cto = null; const nw = talks(p).map(x => x.id);
  sheet('写真にコメント', `<img class="photo talkp" data-photo="${p}" alt=""><div id="cl">${talkList(p)}</div><div id="cq" style="margin-top:12px"></div><div class="qi"><textarea id="ct" rows="1" aria-label="コメント" placeholder="コメント"></textarea><button class="qgo" data-a="csend" data-v="${p}">残す</button></div>`, '', 'talk'); saw(nw);
}
// 長押し。指がずれたら、ただのスクロールとして扱う
let press = null, held = false;
const letgo = () => { if (press) clearTimeout(press.t); press = null; };
document.addEventListener('pointerdown', e => { held = false; letgo(); const b = e.target.closest('.tl,.pvs>div'); if (!b || e.button) return; const p = b.dataset.v || pvl[[...b.parentElement.children].indexOf(b)]?.[0]; press = { x: e.clientX, y: e.clientY, t: setTimeout(() => { press = null; held = true; if (!$('#pv').hidden) pvclose(); talk(p); }, 480) }; });
document.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) letgo(); });
document.addEventListener('pointerup', () => { letgo(); if (held) $('#ct')?.focus(); }); document.addEventListener('pointercancel', letgo); document.addEventListener('scroll', letgo, true);
document.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
document.addEventListener('contextmenu', e => { if (e.target.closest('.tl,.pvs')) e.preventDefault(); });

/* ---------- 新着。ほかの人の記録のうち、まだ見ていないもの(Y.nw)。画面に出たら見たことにするが、赤い枠は記録を離れるまで残す ---------- */
const NEW = new Set();
const isNew = id => !!(Y && Y.nw && Y.nw[id]) || NEW.has(id);
const holder = p => R.find(x => x.photos.includes(p) && !x.deleted);
const unseen = () => Object.keys(Y && Y.nw || {}).map(liveRec).filter(r => r && (!r.ph || holder(r.ph)));
const nwDay = r => { const h = r.ph ? holder(r.ph) : rootOf(r) || r; return dayR(r.ph ? halves(h).find(x => x.photos.includes(r.ph)) || h : h); };
function saw(ids) { let n = 0; for (const id of ids) if (Y && Y.nw && Y.nw[id]) { delete Y.nw[id]; NEW.add(id); n++; } if (n) { saveY(); nwMarks(); } }
const nwAttr = l => { const n = l.filter(isNew); return n.length ? ` data-nw="${n.join(' ')}"` : ''; };
const nwEye = new IntersectionObserver(l => l.forEach(({ target: e, isIntersecting: on, intersectionRatio: q, intersectionRect: b }) => {
  clearTimeout(e.nwt); if (on && (q >= .5 || b.height > 150)) e.nwt = setTimeout(() => { if (!document.hidden && e.isConnected && $('#sheet').hidden && $('#pv').hidden) { nwEye.unobserve(e); saw(e.dataset.nw.split(' ')); } }, 900);
}), { root: $('#main'), rootMargin: '-76px 0px 0px 0px', threshold: [0, .25, .5, 1] });
function nwMarks() {
  const l = unseen(), n = l.length, days = new Set(l.map(nwDay)), t = $('#nav [data-v=record]'); if (!t) return;
  t.querySelector('.nb')?.remove(); if (n) t.insertAdjacentHTML('beforeend', `<em class="nb" aria-label="新着${n}件">${n > 99 ? '99+' : n}</em>`);
  document.querySelectorAll('.chip[data-a=rday]').forEach(e => e.classList.toggle('dot', days.has(e.dataset.v)));
  const b = $('#nwp'); if (b) { b.hidden = !n; b.textContent = `新着 ${n}件を見る`; }
}
const fillNew = () => { nwEye.disconnect(); if (S.tab === 'record') document.querySelectorAll('#main [data-nw]').forEach(e => nwEye.observe(e)); nwMarks(); };
function nwGo() {
  const r = unseen().sort((a, b) => (nwDay(a) + a.at).localeCompare(nwDay(b) + b.at))[0]; if (!r) return nwMarks();
  const find = () => document.querySelector(`#main [data-nw~="${r.id}"]`); let e = S.rec === 'all' && find();
  if (!e) { S.rec = 'all'; if (S.rday) S.rday = nwDay(r); S.end = false; render(); e = find(); }
  if (e) return e.scrollIntoView({ block: 'center' });
  const p = r.ph || r.photos[0]; if (p) pvopen(p); else saw([r.id]); // 重ねた写真の10枚目からは、大きくして見せる
}

/* ---------- 流れ ---------- */
const WC = { 本人: 'wa', 娘: 'wb', 妻: 'wc' };
// 返信。to に相手の番号を持つ。日付と時刻は相手に合わせてあるので、画面には書いた時刻(at)を出す
const liveRec = id => R.find(x => x.id === id && !x.deleted);
const saidAt = r => { const c = clock(new Date(r.at)); return (c.date === r.date ? '' : `${+c.date.slice(5, 7)}/${+c.date.slice(8)} `) + c.hm; };
// 差し込んだひとことは、並ぶ所は元の場面のまま、書いた時刻を出す。時刻を自分で直したものは、直した時刻を出す
const inserted = r => { const x = r.re && !+r.amount && !r.photos.length && liveRec(r.re); return !!x && x.date === r.date && hmOf(x) === hmOf(r); };
const gist = (r, n) => cutS(r.title || r.memo || (+r.amount ? cny(r.amount) : '写真'), n);
const quote = r => { const x = liveRec(r.to); return `<span class="rq ${x ? WC[x.who] || 'wa' : ''}">${x ? `<i>${esc(nick(x.who))}</i>「${esc(gist(x, 14))}」への返信` : `消えた${r.ph ? 'コメント' : 'ひとこと'}への返信`}</span>`; };
// いちばん上のひとこと。相手が消えたときや、返信に写真や金額を足したときは、ふつうの記録として並べる
const rootOf = r => { let x = r; const seen = new Set(); while (x.to && !x.photos.length && !+x.amount && !seen.has(x.id)) { seen.add(x.id); const y = liveRec(x.to); if (!y || y.ph) break; x = y; } return x === r ? null : x; };
const replies = r => r.part ? [] : R.filter(x => x.to && !x.ph && !x.deleted && rootOf(x)?.id === r.id).sort((a, b) => String(a.at).localeCompare(String(b.at)));
const evOne = r => `<div class="ev ${WC[r.who] || 'wa'}${r.id.startsWith('w_') ? ' yo' : ''}${isNew(r.id) ? ' new' : ''}" data-r="${r.id}"${nwAttr([r.id])}><button data-a="recopen" data-v="${r.id}">${r.to ? quote(r) : ''}<span class="evh"><b>${esc(r.to || inserted(r) ? saidAt(r) : hmOf(r))}</b>${r.who ? `<i>${esc(nick(r.who))}</i>` : ''}${['ひとこと', '写真'].includes(r.kind) ? '' : `<span>${esc(r.kind)}</span>`}${r.priv ? '<span>自分だけ</span>' : ''}${isNew(r.id) ? '<em>新着</em>' : ''}</span>${r.title ? `<strong>${esc(r.title)}</strong>` : ''}${+r.amount ? `<span class="am">${cny(r.amount)}<small>約${yen(r.amount)}</small></span>` : ''}${r.memo ? `<span class="mm">${esc(r.memo)}</span>` : ''}</button><button class="rpb" data-a="reply" data-v="${r.id}">返信</button></div>`;
const ev = r => { const l = replies(r); return evOne(r) + (l.length ? `<div class="reps">${l.map(evOne).join('')}</div>` : ''); };
const nwTile = (p, r) => nwAttr([r.id, ...talks(p).map(x => x.id)]);
// 撮った順。近い時刻の写真は、紙の写真のように少しずつ傾けて重ねる
const shotAt = ([p, r]) => r.pt && r.pt[p] || `${r.date}T${hmOf(r)}:00`;
const inOrder = l => l.slice().sort((a, b) => shotAt(a).localeCompare(shotAt(b)));
// 番号から決める、いつ見ても変わらないばらつき（0〜1）
const luck = (id, k) => { let h = 2166136261 ^ k * 7919; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
// アルバムに貼ったように並べる。縦横はそのまま、大きさと傾きは写真ごとに変える。数はすべて幅に対する％
function pile(l) {
  if (!l.length) return '';
  const n = l.length, base = n < 5 ? 62 : n < 10 ? 52 : 40, G = n > 20 ? 9 : 7, OV = 5, all = [], q = l.map(([p, r]) => { const a = AR[p] || .75; return { p, r, a, f: .84 + .32 * luck(p, 1) }; });
  // ときどき1枚だけ、まっすぐ横幅いっぱいに。7〜9枚に1枚、横どりを選びやすくする
  if (n < 2) q[0].big = 1; else if (n > 3 || (n > 2 && luck(q[0].p, 7) < .4)) {
    const sc = x => luck(x.p, 8) + (x.a >= 1 ? .5 : 0); let last = -1; // 前後に1枚だけ残る所は選ばない
    for (let c = 0; c < n; c += G) { if (c && n - c < 4) break; let b = -1; for (let k = c; k < Math.min(n, c + G); k++) if (k - last !== 2 && k !== n - 2 && k - last > (c ? 1 : 0) && (b < 0 || sc(q[k]) > sc(q[b]))) b = k; if (b >= 0) { q[b].big = 1; last = b; } }
  }
  let y = 1.5, i = 0, end = 0;
  while (i < n) {
    if (q[i].big) { const x = q[i++], w = 95.7, h = w / x.a, t = end ? end + 1.5 : 1.5; all.push({ ...x, w, h, d: 0, l: 2.15, t }); end = t + h; y = end + 1.5; continue; }
    const H = base * (.86 + .34 * luck(q[i].p, 2)), row = []; let sum = 0;
    while (i < n && row.length < (n < 10 ? 3 : 4) && !q[i].big) { const x = q[i], w = Math.min(92, H * x.f * x.a), s2 = sum + w - (row.length ? OV : 0); if (row.length && Math.abs(s2 - 98) > Math.abs(sum - 98)) break; row.push({ ...x, w }); sum = s2; i++; }
    if (i < n && !q[i].big && (i + 1 === n || q[i + 1].big)) { if (row.length < 3) { const x = q[i++]; row.push({ ...x, w: H * x.f * x.a }); } else { row.pop(); i--; } } // 次の段が1枚だけになるのを防ぐ
    const only = row.length < 2, k = only ? Math.min(1.25, 92 / row[0].w, 66 * row[0].a / row[0].w) : Math.min(1.25, (98 + OV * (row.length - 1)) / row.reduce((a, x) => a + x.w, 0));
    row.forEach(x => { x.w *= k; x.h = x.w / x.a; }); const rh = Math.max(...row.map(x => x.h)), tot = row.reduce((a, x) => a + x.w, 0) - OV * (row.length - 1);
    let x0 = (100 - tot) * (only ? .2 + .6 * luck(row[0].p, 3) : .5);
    row.forEach(x => {
      const d = (luck(x.p, 4) < .5 ? -1 : 1) * (1 + (x.w > 55 ? 2.5 : 5.5) * luck(x.p, 5)), t = Math.abs(d) * Math.PI / 180, bw = x.w * Math.cos(t) + x.h * Math.sin(t), bh = x.h * Math.cos(t) + x.w * Math.sin(t);
      const cx = Math.max(bw / 2, Math.min(100 - bw / 2, x0 + x.w / 2)), cy = y + bh / 2 + Math.max(0, rh - x.h) * luck(x.p, 6);
      all.push({ ...x, d, l: cx - x.w / 2, t: cy - x.h / 2 }); end = Math.max(end, cy + bh / 2); x0 += x.w - OV;
    });
    y += rh * .95;
  }
  end += 1.5;
  return `<div class="pile" style="aspect-ratio:${(100 / end).toFixed(4)}">${all.map(x => { const nw = nwTile(x.p, x.r); return `<button class="tl${nw ? ' new' : ''}${isNew(x.r.id) ? ' neo' : ''}${x.big ? ' big' : ''}"${nw} style="width:${x.big ? x.w + '%' : `calc(${x.w.toFixed(1)}% - 8px)`};aspect-ratio:${x.a};left:${x.l.toFixed(1)}%;top:${(x.t / end * 100).toFixed(2)}%;transform:rotate(${x.d.toFixed(1)}deg)" data-a="pvopen" data-v="${x.p}" aria-label="${esc(hmOf(x.r) + ' ' + spotName(x.r))}の写真を大きく見る"><img data-photo="${x.p}"${!x.big ? ' data-thumb="1"' : ''} alt="">${bub(x.p)}</button>`; }).join('')}</div>`;
}
function flow(l) {
  let out = '', t = [];
  const ms = x => Date.parse(shotAt(x).slice(0, 16) + ':00Z'), cut = () => { const o = inOrder(t); t = []; pvl.push(...o.map(([p, r]) => [p, r.id])); let g = []; for (const x of o) { if (g.length && ms(x) - ms(g[g.length - 1]) > 18e5) { out += pile(g); g = []; } g.push(x); } if (g.length) out += pile(g); };
  for (const r of l) { const said = r.title || r.memo || +r.amount || !r.photos.length || replies(r).length, home = r.id.startsWith('w_'); if (!r.photos.length || said || home) cut(); t.push(...r.photos.map(p => [p, r])); if (said || home) cut(); if (said) out += ev(r); else if (home) out += `<p class="by">${esc(hmOf(r))}　らこしの写真</p>`; }
  cut(); return out;
}
function dayHead(day, l) {
  const d = dayOf(day), n = l.reduce((a, r) => a + r.photos.length, 0), m = l.reduce((a, r) => a + (+r.amount || 0), 0), s = new Set(l.map(spotKey).filter(Boolean)).size;
  return `<header class="sday"${d ? ` style="--c:${d.color};--ci:${d.ink}"` : ''}>${d ? win(d) : ''}<b>${md(day)}</b><p>${[n && `写真${n}枚`, m && `${cny(m)}（約${yen(m)}）`, s && `${s}か所`, d && d.city].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</p></header>`;
}
function story(l) {
  l = line(l); let out = '', day = '', i = 0; const seen = new Set(); pvl = [];
  while (i < l.length) {
    const r = l[i]; if (dayR(r) !== day) { day = dayR(r); out += dayHead(day, l.filter(x => dayR(x) === day)); }
    const key = x => spotKey(spot(x) ? { pid: spot(x).id } : x), home = x => x.id.startsWith('w_') && !key(x), k = key(r), p = spot(r); let j = i + 1; while (j < l.length && dayR(l[j]) === day && (home(l[j]) || (key(l[j]) === k && !home(r)))) j++;
    const g = l.slice(i, j), us = g.filter(x => !home(x)), a = hmOf(g[0]), z = hmOf((us.length ? us : g).slice(-1)[0]), first = p && !seen.has(day + k), x = first && pic(p); if (p) seen.add(day + k);
    const time = a === z ? a : `${a}〜${z}`, own = us.filter(canEdit).map(x => x.id).join(' ');
    const chg = own && !viewer() ? `<button class="wch" data-a="where" data-v="${own}">場所を変える</button>` : ''; out += `<section class="st">${x ? `<div class="sth"><button class="stp" data-a="place" data-v="${p.id}"><img src="${x.src}" alt="${esc(short(p.ja))}の写真"><span><small>${esc(time)}</small>${esc(short(p.ja))}${honBtn(p.id)}</span></button>${chg}</div>${credit(x)}` : `<div class="sth">${chg}<h3><small>${esc(time)}</small>${p ? `<button data-a="place" data-v="${p.id}">${esc(short(p.ja))}</button>${honBtn(p.id)}` : key(r)[0] === '=' && lkAt(g) ? `<button data-a="lshow" data-v="${esc(r.place)}">${esc(r.place)}</button>` : esc(r.place || (home(r) ? '日本から' : '移動中など')) + honBtn({ title: r.place })}</h3></div>`}${first && (p.about || p.rec) ? `<p class="abt">${esc(p.about || p.rec.text)}</p>` : ''}${!p && lkAt(g)?.addr ? `<p class="abt" lang="zh-Hans">${esc(lkAt(g).addr)}${cpy(lkAt(g).addr)}</p>` : ''}${flow(g)}<div class="stf"><button data-a="qre" data-v="${g[g.length - 1].id}">ここにひとこと</button>${own && !viewer() ? `<button data-a="where" data-v="${own}">${k ? '場所を直す' : '場所を選ぶ'}</button>` : ''}</div></section>`; i = j;
  }
  return out;
}
const visits = id => { const l = line(recMain().filter(r => spot(r)?.id === id)); if (!l.length) return ''; pvl = []; return `<div class="recbox"><b>ここでの記録</b>${flow(l)}</div>`; };
// 家で見ている人へ: 最後の記録と、次の予定
function nowBox() {
  const n = clock(), l = line(recMain().filter(r => !r.id.startsWith('w_'))).pop(), ahead = (d, m) => plan(d).find(x => !x.done && mins(x.time) !== null && mt(x.time) > m), next = onTrip() && (ahead(tday(n.date, n.hm), mt(n.hm)) || (dawn(n.hm) && ahead(n.date, 0)));
  if (!l && !next) return '';
  const t = l && Date.parse(`${l.date}T${hmOf(l) || '12:00'}:00${onTrip(Date.parse(l.at)) ? '+08:00' : '+09:00'}`), g = l && Math.max(0, Math.round((Date.now() - t) / 6e4)), ago = g < 60 ? `${g}分前` : g < 1440 ? `${Math.floor(g / 60)}時間前` : `${Math.floor(g / 1440)}日前`;
  return `<section class="nowb">${l ? `<small>最後の記録　${ago}</small><b>${esc(spotName(l) || '移動中など')}</b><span>${md(l.date)} ${esc(hmOf(l))}　${esc(nick(l.who))}</span>` : ''}${next ? `<p>次の予定　<b>${esc(next.time)}　${esc(info(next).ja)}</b></p>` : ''}${onTrip() ? '<small>時刻は中国の時刻です。日本はこれより1時間進んでいます。</small>' : ''}</section>`;
}
VIEW.record = () => {
  const list = recMain(), seg = `<div class="seg s3">${[['all', '流れ'], ['photo', '写真'], ['money', 'お金']].map(([v, t]) => `<button data-a="rec" data-v="${v}" aria-pressed="${v === S.rec}">${t}</button>`).join('')}</div>`;
  const nwp = '<button id="nwp" data-a="nwgo" hidden></button>';
  if (S.rec === 'money') return headRow(seg) + oddBar() + '<div class="pad ed" style="margin-top:12px"><button class="btn go2" data-a="payin">支払いの画面から足す</button><p class="sub">支付宝と微信支付の一覧の画像から、まだ登録していない支出だけを足します。</p></div>' + money(recs().filter(r => !r.ph)) + nwp;
  const l = list.filter(r => (S.rec !== 'photo' || r.photos.length) && (!S.rday || dayR(r) === S.rday));
  const days = chips('rday', [['', 'すべて'], ...[...new Set([...D.days.map(d => d.date), ...list.map(dayR)])].sort().map(d => [d, `${+d.slice(5, 7)}/${+d.slice(8)}`])], S.rday || '');
  const top = headRow(seg + days), roll = rollN() ? `<div class="pad rollb"><button class="btn go2 ed" data-a="roll">カメラロールへまとめて保存（${rollN()}枚）</button></div>` : '';
  const kd = S.rday || [...new Set(list.map(dayR))].filter(d => dayOf(d)).sort().pop() || '', kb = S.rec === 'all' && dayOf(kd) && visited(kd).l.length ? `<div class="pad ed kob"><button class="btn go2" data-a="koutei" data-v="${kd}">${+kd.slice(5, 7)}/${+kd.slice(8)}の工程を記録に合わせる</button><p class="sub">「今日」の予定を、実際に行った場所と時刻に直します。</p></div>` : '';
  const more = `<div class="pad ed"><button class="lnk" data-a="recnew">時刻や金額をくわしく入れる</button></div>${roll}${kb}${nwp}`;
  if (S.rec === 'photo') { const o = line(l), ph = g => inOrder(g.flatMap(r => r.photos.map(p => [p, r]))); pvl = ph(o).map(([p, r]) => [p, r.id]); return top + roll + ([...new Set(o.map(dayR))].map(d => { const g = o.filter(r => dayR(r) === d); return dayHead(d, g) + `<div class="pad">${pile(ph(g))}</div>`; }).join('') || '<p class="pad">まだ写真がありません。</p>') + nwp; }
  return top + (list.some(r => r.photos.length) ? '<div class="pad" style="margin-top:10px"><button class="btn go2" data-a="joei">大きな画面で見る（上映会）</button></div>' : '') + oddBar() + (viewer() ? nowBox() : '') + (l.some(r => r.photos.length) && !R.some(r => r.ph) ? '<p class="pad sub">写真を長押しすると、コメントを付けられます。</p>' : '') + (l.length ? story(l) : `<div class="pad"><p><b>${list.length ? 'この日の記録はまだありません。' : 'まだ記録がありません。'}</b></p><p>${viewer() ? '写真を長押しすると、コメントを付けられます。届くと、ここに時刻の順で並びます。下の欄から、ふたりにひとこと送れます。' : '下の欄に書いて「残す」を押すだけです。キーボードのマイクを押すと、話して書けます。「香水 88元」のように書くと、買い物の合計にも入ります。'}</p></div>`) + more;
};
function money(list) {
  const m = list.filter(r => +r.amount), sum = l => l.reduce((a, r) => a + +r.amount, 0), t = sum(m);
  const grp = (key, name) => { const g = {}; m.forEach(r => (g[(key === 'date' ? dayR(r) : r[key]) || 'その他'] ||= []).push(r)); const e = Object.entries(g).map(([k, l]) => [k, sum(l)]); key === 'date' ? e.sort((a, b) => a[0].localeCompare(b[0])) : e.sort((a, b) => b[1] - a[1]); const mx = Math.max(...e.map(x => x[1])); return `<div class="sec"><h2>${name}</h2></div><ul class="bars">${e.map(([k, v]) => `<li><span>${esc(key === 'date' ? +k.slice(5, 7) + '/' + +k.slice(8) : k)}</span><i style="width:${v / mx * 100}%"></i><span>${cny(v)}<br><span class="sub">${yen(v)}</span></span></li>`).join('')}</ul>`; };
  return m.length ? `<div class="pad"><div class="total">${cny(t)}</div><p>約${yen(t)}　<span class="sub">1元 = ${rate()}円（${esc(rateNow().date)}に確認）</span></p></div>${grp('date', '日ごと')}${grp('cat', '種類ごと')}<div class="sec"><h2>ひとつずつ</h2></div><div class="st">${line(m).map(evOne).join('')}</div>` : '<p class="pad">金額を入れた記録がまだありません。</p>';
}

/* ---------- 押したとき ---------- */
Object.assign(A, {
  qsend: async () => { const t = (S.q || '').trim(); if (!t) return; const x = S.to ? { memo: t, amount: '' } : qread(); qclear(); qtop(); await post(x, x.amount !== '' ? `${cny(x.amount)}を残しました。` : S.to ? '返信しました。' : '残しました。'); },
  arrive: async () => { S.to = S.re = null; const v = cur().v, l = line(recMain().filter(r => !r.id.startsWith('w_'))).pop(); if (!v) return; if (l && l.memo === '着きました' && spotKey(l) === v && Date.now() - Date.parse(l.at) < 6e5) return toast('もう残してあります。'); await post({ memo: '着きました' }, `「${keyName(v)}」に着いたと残しました。`); },
  qpid: v => { S.pick = { v: v === cur().v ? '' : v, date: tnow(), t: Date.now() }; qtop(); },
  qk: v => { S.qk = QK[+v]; qtop(); },
  talk: v => { pvclose(); talk(v); $('#ct')?.focus(); },
  csend: async v => { const t = val('ct'); if (!t) return; const r = R.find(x => x.photos.includes(v) && !x.deleted); if (!r) return close(); $('#ct').value = ''; await saveRec({ id: myId(), kind: 'コメント', cat: 'その他', ph: v, date: r.date, hm: hmOf(r), title: '', amount: '', place: '', pid: '', memo: t, photos: [], at: new Date().toISOString(), who: AU ? AU.who : '', ...(S.cto && liveRec(S.cto)?.ph === v ? { to: S.cto } : {}), ...(r.priv ? { priv: true } : {}) }); close(); render(true); toast('写真にコメントを付けました。'); },
  cdel: async v => { const r = R.find(x => x.id === v); if (!canEdit(r)) return; const p = r.ph; r.deleted = Date.now(); await put('records', r); changed(); setTimeout(purge, 12000); if ($('#cl')) { $('#cl').innerHTML = talkList(p); cq(); } render(true); toast('コメントを消しました。', async () => { delete r.deleted; await put('records', r); changed(); if ($('#cl')) $('#cl').innerHTML = talkList(p); }); },
  reply: v => { S.to = v || null; S.re = null; if (!v) return qtop(); close(); if (S.tab !== 'record') { S.tab = 'record'; const x = rootOf(liveRec(v)) || liveRec(v); if (S.rday) S.rday = dayR(x); S.rec = 'all'; render(); $(`[data-r="${v}"]`)?.scrollIntoView({ block: 'center' }); } else qtop(); $('#qt')?.focus(); },
  nwgo: nwGo,
  creply: v => { S.cto = v || null; cq(); $('#ct')?.focus(); },
  qre: v => { S.to = null; S.re = v || null; S.ret = Date.now(); qtop(); if (v) $('#qt')?.focus(); },
  where: v => where(v ? v.split(' ') : []), wph, koutei, kogo, pwhere: v => { const r = holder(v); if (!r || !canEdit(r)) return; pvclose(); where([r.id], [v]); }, wset, wname: () => { const t = val('wn'); return t ? wset('=' + t) : toast('名前を入れてください。'); },
  lopen: () => lopen(), lset, lgo: async () => { if (!val('ln')) return toast('名前を入れてください。'); await lset(); S.rday = ''; await A.arrive(); $('#main').scrollTop = 1e9; }, lshow, ladd,
  lpaste: async () => { try { const t = await navigator.clipboard.readText(); if (!t.trim()) return toast('コピーしたものがありません。'); if (!$('#lt')) return; $('#lt').value = t; for (const i of ['ln', 'la']) $('#' + i).value = ''; lread(); } catch (e) { $('#lt')?.focus(); toast('下の欄を長押しして貼ってください。'); } },
  fp: v => { $('#fpid').value = v[0] === '=' ? '' : v; $('#fplace').value = v[0] === '=' ? v.slice(1) : ''; readForm(); document.querySelectorAll('#sheet .cand').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); }
});
document.addEventListener('input', e => { if (e.target.id === 'qt' && !viewer() && !S.re && !S.to && MAPURL.test(e.target.value)) { const t = e.target.value; qclear(); qtop(); e.target.blur(); S.wids = []; return lopen(t); } if (e.target.id === 'qt') { S.q = e.target.value; if (Date.now() - S.ret > 6e5) S.re = null; S.ret = Date.now(); if (!MONEY.test(S.q)) S.qk = null; qkeep(); qgrow(); qtop(); } if (e.target.id === 'wq') wfind(); if (e.target.id === 'lt') { clearTimeout(lread.t); lread.t = setTimeout(() => $('#lt') && lread(), 300); } if (e.target.id === 'ct') { e.target.style.height = 'auto'; e.target.style.height = Math.min(132, e.target.scrollHeight + 4) + 'px'; } });
// 下のボタンを押してもキーボードを閉じない
document.addEventListener('mousedown', e => { if (e.target.closest('.qb') && e.target.id !== 'qt') e.preventDefault(); });
// 書いている間は下の並びをかくし、キーボードの上にぴったり収める
const vv = window.visualViewport, fit = () => { const all = Math.max(innerHeight, document.documentElement.clientHeight), on = document.activeElement?.id === 'qt' && !!vv && all - vv.height > 80; document.body.classList.toggle('qon', on); document.body.style.height = on ? vv.height + 'px' : ''; if (on) scrollTo(0, 0); };
document.addEventListener('focusin', e => { if (e.target.id === 'qt') { fit(); setTimeout(() => { if (!S.re && !S.to && S.rday === tnow()) $('#main').scrollTop = 1e9; }, 350); } });
document.addEventListener('focusout', e => { if (e.target.id === 'qt') setTimeout(() => { fit(); refresh(); }, 60); });
vv?.addEventListener('resize', fit);
// 許可してあるときだけ、記録を開いたら近い場所を調べる
let asking = 0;
async function here1() {
  if (viewer() || !navigator.geolocation || (S.me && Date.now() - S.me.t < 12e4) || Date.now() - asking < 3e4) return; asking = Date.now();
  try { const p = S.me ? null : await navigator.permissions.query({ name: 'geolocation' }); if (p && p.state !== 'granted') return; gotMe(await ask({ enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 })); qtop(); } catch (e) {}
}
try { S.q = localStorage.getItem('tabimado-q') || ''; } catch (e) {}
