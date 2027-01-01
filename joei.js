'use strict';
/* 上映会: 大きな画面で、旅の記録をはじめから順にめくる。見るだけで、記録は変えない。
   支出は出す（本人の希望）。予約と「自分だけ」の記録は出さない。 */
let JO = null; // { i, base, deck, play, say, on, url, sig }
const joDays = () => new Set(D.days.map(d => d.date));
// 予約の番号や合言葉の話は、その文ごと出さない
const joHide = /予約番号|確認番号|証券番号|暗証|パスワード|https?:/i;
const joText = s => String(s || '').split(/(?<=[。！？!?\n])/).filter(x => !joHide.test(x)).join('').trim();
const joSaid = r => r.memo === '着きました' ? '' : [joText(r.title), joText(r.memo)].filter((x, i, l) => x && l.indexOf(x) === i).join('\n');
const joLine = (r, t, re) => ({ id: r.id, who: r.who, t, re, a: +r.amount || 0, hm: re || inserted(r) ? saidAt(r) : hmOf(r) });
function joWords(r) { const o = [], t = joSaid(r); if (t || +r.amount) o.push(joLine(r, t || r.cat || '支出', false)); for (const x of replies(r)) { const y = !x.priv && joSaid(x); if (y) o.push(joLine(x, y, true)); } return o; }
const joPaid = r => +r.amount && !r.memo && !r.photos.length && !replies(r).length; // 店の名前と金額だけの記録
const joSum = day => recs().filter(r => !r.ph && !r.priv && +r.amount && (day ? dayR(r) === day : joDays().has(dayR(r)))).reduce((a, r) => a + +r.amount, 0);
const joYen = a => `${cny(a)}（約${yen(a)}）`;
const joTalk = p => talks(p).filter(x => !x.priv).map(x => joLine(x, joText(x.memo), !!x.to)).filter(x => x.t);
// 日ごと、場所ごとに、写真と言葉を時刻の順に並べる。写真は1枚ずつ。組にするのはめくるとき
function joBase() {
  const days = joDays(), l = line(recMain().filter(r => !r.priv && days.has(dayR(r)) && (r.photos.length || joWords(r).length))), out = []; let day = '', k = null, from = 0;
  const home = r => r.id.startsWith('w_') && !recKey(r); let n = 0, seen = new Set(), t = [], w = [];
  const g = () => ({ day, key: k, name: k ? keyName(k) : '' });
  const cutP = () => { for (const [p, r] of inOrder(t)) { const at = shotAt([p, r]), yo = home(r); out.push({ k: 'ph', ...g(), ...(yo ? { key: 'home', name: '日本から' } : {}), p, rid: r.id, hm: at.slice(11, 16), talk: joTalk(p), n: ++n }); } t = []; };
  const cutW = () => { let a = [], c = 0; const put1 = () => { if (a.length) out.push({ k: 'say', ...g(), l: a, hm: a[0].hm }); a = []; c = 0; }; for (const x of w) { const z = x.t.length + 25; if (a.length && (a.length >= 5 || c + z > 190)) put1(); a.push(x); c += z; } put1(); w = []; };
  for (const r of l) {
    const d = dayR(r), q = home(r) || (joPaid(r) && !spot(r) && d === day) ? k : recKey(r);
    if (d !== day || q !== k) { cutP(); cutW(); } if (d !== day) { day = d; k = home(r) ? null : q; out.push({ k: 'day', day }); } else k = q;
    const said = joWords(r);
    // 金額だけの記録は、すぐ前の写真に添える
    if (joPaid(r)) { if (!w.length) { cutP(); const z = out[out.length - 1]; if (z?.k === 'ph' && z.key !== 'home' && z.talk.length < 4) { z.talk.push(...said); continue; } } }
    if (r.photos.length) { cutW(); if (said.length) cutP(); t.push(...r.photos.map(p => [p, r])); if (said.length) { cutP(); out[out.length - 1].talk.unshift(...said); } } else if (said.length) { cutP(); w.push(...said); }
  }
  cutP(); cutW();
  for (const x of out) { if (x.k === 'day') { const m = out.filter(y => y.day === x.day && y.k !== 'day'); x.names = [...new Set(m.filter(y => y.key !== 'home').map(y => y.name).filter(Boolean))]; x.sum = joSum(x.day); x.p = (m.find(y => y.k === 'ph') || {}).p; seen = new Set(); } else if (x.key && x.key !== 'home' && !seen.has(x.key)) { seen.add(x.key); x.first = true; } }
  const ph = out.filter(x => x.k === 'ph'); return { l: [{ k: 'top', p: ph[0]?.p }, ...out, { k: 'end', p: ph[ph.length - 1]?.p, ph: ph.length, sum: joSum(), places: new Set(out.map(x => x.key).filter(x => x && x !== 'home')).size }], ph };
}
const joWide = () => innerWidth / innerHeight > 1.15;
const joTall = x => AR[x.p] && AR[x.p] < .9;
// 横長の画面では、続く縦の写真を2枚並べる。縦横は写真が届くまで分からないので、めくるたびに組み直す
function joPair() {
  const l = JO.base.l.filter(x => (x.k !== 'say' || JO.say) && !(x.k === 'ph' && none.has(x.p))), o = [];
  for (let i = 0; i < l.length; i++) { const x = l[i], y = l[i + 1]; if (joWide() && x.k === 'ph' && y?.k === 'ph' && x.key === y.key && x.day === y.day && joTall(x) && joTall(y) && !(JO.say && x.talk.length + y.talk.length > 6)) { o.push({ ...x, two: y }); i++; } else o.push(x); }
  return o;
}
const joId = x => x.k === 'ph' ? 'p' + x.p : x.k === 'say' ? 's' + x.l[0].id : x.k + (x.day || '');
const joHas = (x, id) => joId(x) === id || (x.two && joId(x.two) === id);

/* ---------- 写真を受け取る。いま見ている所から先を優先し、4枚ずつ進める ---------- */
const joGot = new Set();
async function joLoad(me) {
  if (me.busy) return; me.busy = true;
  const todo = () => { const l = me.base.ph, c = Math.max(0, l.findIndex(x => x.p === me.at)); return [...l.slice(c), ...l.slice(0, c)].find(x => !joGot.has(x.p) && !none.has(x.p) && !me.run.has(x.p) && (miss.get(x.p) || 0) < Date.now()); };
  const one = async () => { for (let x; JO === me && (x = todo());) { me.run.add(x.p); try { let q = await get('photos', x.p).catch(() => null); if (!q) q = await fetchPhoto(x.p); if (q) { if (!AR[x.p]) arSet(x.p, q.data); joGot.add(x.p); joCame(x.p); } else if (!miss.has(x.p)) miss.set(x.p, Date.now() + 5000); } catch (e) { console.warn(e); miss.set(x.p, Date.now() + 5000); } me.run.delete(x.p); } };
  await Promise.all([1, 2, 3, 4].map(one)); me.busy = false;
  if (JO === me && me.base.ph.some(x => !joGot.has(x.p) && !none.has(x.p))) setTimeout(() => JO === me && joLoad(me), 3000);
}
function joCame(p) { if (!JO) return; if (!JO.on) return joLand(); const x = JO.deck[JO.i]; if (x && [x.p, x.two?.p].includes(p)) joShow(JO.i); joBar(); }

/* ---------- はじめの画面 ---------- */
const joEl = () => { let e = $('#jo'); if (!e) { e = document.createElement('div'); e.id = 'jo'; $('#sheet').before(e); } return e; };
function joOpen() {
  if (!D) return; if (JO) return; JO = { i: 0, base: { l: [], ph: [] }, deck: [], play: false, say: true, on: false, run: new Set(), at: '' }; joRebase(); joLand(); JO.tick = setInterval(() => { if (!JO) return; if (!JO.on) { joRebase(); joLand(); } }, 1000);
}
function joRebase() { const s = R.length + '|' + R.reduce((a, r) => (r.updated || '') > a ? r.updated : a, '') + (AU ? AU.who : ''); if (JO.sig === s) return; JO.sig = s; JO.base = joBase(); joLoad(JO); }
function joLand() {
  const e = joEl(), n = JO.base.ph.length, lost = JO.base.ph.filter(x => none.has(x.p)).length, all = n - lost, got = JO.base.ph.filter(x => joGot.has(x.p)).length, out = !AU || AU.dead, wait = !out && !Y?.last && !n, a = D.days[0].date, z = D.days[D.days.length - 1].date;
  const h = `<div class="jland"><div class="jwins">${D.days.map(d => `<span style="--c:${d.color};--ci:${d.ink}">${win(d)}</span>`).join('')}</div><h1>上海・蘇州の旅</h1><p class="jd">${+a.slice(0, 4)}年 ${md(a)}から ${md(z)}まで</p>${out && !n ? '<p>旅の記録を見るには、ログインしてください。</p><button class="jb go" data-a="login">ログインする</button>' : wait ? `<p>旅の記録を受け取っています…</p>${Y?.err ? `<p class="jn">${esc(Y.err)}</p>` : ''}` : !n ? '<p>写真のある記録が、まだありません。</p>' : `<button class="jb go" data-a="jostart">はじめる</button><p>${got < all ? `写真を受け取っています（${got} / ${all}枚）。そろう前でも始められます。` : `写真${all}枚がそろっています。`}</p>${lost ? `<p class="jn">${lost}枚は、まだ送られていないので出ません。</p>` : ''}`}<p class="jn">めくる: → キーかクリック　もどる: ← キー<br>自動でめくる: スペースキー　画面いっぱい: F キー　終わる: Esc キー</p><p class="jn">予約と「自分だけ」の記録は出ません。</p><button class="jb" data-a="joend">アプリに戻る</button></div>`;
  if (JO.land !== h) { JO.land = h; const f = e.contains(document.activeElement) && document.activeElement.dataset.a; e.className = 'land'; e.innerHTML = h; if (f) e.querySelector(`[data-a="${f}"]`)?.focus({ preventScroll: true }); }
}
function joStart() {
  if (!JO) return; joRebase(); JO.on = true; JO.land = ''; const e = joEl(); e.className = ''; e.innerHTML = `<div class="jbg"></div><div class="jst" aria-live="polite"></div><div class="jbar"></div>`; JO.deck = joPair(); joFull(true); joShow(0); joWake(); joMove();
}
const joFull = on => { const e = joEl(); try { on ? (document.fullscreenElement || e.requestFullscreen?.()?.catch?.(() => {})) : document.fullscreenElement && document.exitFullscreen(); } catch (x) {} };
let joLock = null; const joWake = async () => { try { joLock = await navigator.wakeLock?.request('screen') || null; } catch (e) { joLock = null; } };
function joEnd() {
  if (!JO) return; clearInterval(JO.tick); clearTimeout(JO.t); clearTimeout(JO.hide); const was = JO.on; joFull(false); joLock?.release?.().catch(() => {}); joLock = null; for (const u of JO.url?.values() || []) URL.revokeObjectURL(u);
  if (was) { const me = { ...JO, on: false, land: '', url: null, play: false }; JO = me; JO.tick = setInterval(() => { if (JO && !JO.on) { joRebase(); joLand(); } }, 1000); return joLand(); }
  JO = null; $('#jo')?.remove(); if (location.hash === '#joei') history.replaceState(null, '', location.pathname + location.search); render(true);
}

/* ---------- 1画面ずつ ---------- */
// 写真は大きいまま使う。近くの分だけを開き、離れた分は手放す
async function joURL(p) { JO.url ||= new Map(); if (JO.url.has(p)) return JO.url.get(p); const me = JO, x = await get('photos', p).catch(() => null) || (joGot.has(p) ? await fetchPhoto(p) : null); if (!x || JO !== me || !me.on) return ''; if (!AR[p]) arSet(p, x.data); if (!me.url.has(p)) me.url.set(p, URL.createObjectURL(new Blob([x.data], { type: 'image/jpeg' }))); return me.url.get(p); }
const joTidy = () => { const near = new Set(JO.deck.slice(Math.max(0, JO.i - 3), JO.i + 5).flatMap(x => [x.p, x.two?.p])); for (const [p, u] of JO.url || []) if (!near.has(p)) { JO.url.delete(p); setTimeout(() => URL.revokeObjectURL(u), 2000); } };
const joBub = x => `<li class="${WC[x.who] || 'wa'}${x.re ? ' re' : ''}"><i>${esc(nick(x.who))}</i>${esc(x.t).replace(/\n/g, '<br>')}${x.a ? `<b>${cny(x.a)}<small>約${yen(x.a)}</small></b>` : ''}</li>`;
function joSide(x) {
  const d = D.days.findIndex(q => q.date === x.day), p = x.key && x.key !== 'home' && place(x.key), talk = x.k === 'ph' && JO.say ? [...x.talk, ...(x.two ? x.two.talk : [])] : [];
  return `<aside class="jside"><p class="jday" style="--c:${D.days[d].color};--ci:${D.days[d].ink}">${md(x.day)}<small>${d + 1}日目</small></p><p class="jhm">${esc(x.hm)}</p>${x.name ? `<h2>${esc(x.name)}</h2>` : ''}${x.first && p && p.about ? `<p class="jab">${esc(p.about)}</p>` : ''}${talk.length ? `<ul class="jl">${talk.map(joBub).join('')}</ul>` : ''}</aside>`;
}
async function joShow(i) {
  const me = JO; if (!me?.on) return; i = Math.max(0, Math.min(me.deck.length - 1, i)); me.i = i; const x = me.deck[i], no = me.no = (me.no || 0) + 1, st = $('#jo .jst'), ps = x.k === 'ph' ? [x.p, x.two?.p].filter(Boolean) : []; clearTimeout(me.t);
  me.at = x.p || me.deck.slice(i).find(y => y.p)?.p || me.at; joLoad(me);
  const bgp = x.p || [...me.deck.slice(0, i)].reverse().find(y => y.k === 'ph')?.p, got = ps.every(p => joGot.has(p)), us = got ? await Promise.all(ps.map(p => joURL(p))) : [], bg = bgp && joGot.has(bgp) ? await joURL(bgp) : '';
  await Promise.all(us.filter(Boolean).map(u => { const im = new Image(); im.src = u; return im.decode().catch(() => {}); })); if (JO !== me || me.no !== no || !me.on) return;
  const b = D.days.find(d => d.date === x.day); let h = '';
  if (x.k === 'top') h = `<div class="jc"><h1>上海・蘇州の旅</h1><p>${+D.days[0].date.slice(0, 4)}年 ${md(D.days[0].date)}〜${md(D.days[D.days.length - 1].date)}</p></div>`;
  else if (x.k === 'end') h = `<div class="jc"><h1>おしまい</h1><p>写真${x.ph}枚　${x.places}か所</p>${x.sum ? `<p>旅の支出 ${joYen(x.sum)}</p>` : ''}</div>`;
  else if (x.k === 'day') h = `<div class="jc jdy" style="--c:${b.color};--ci:${b.ink}"><span class="jw">${win(b)}</span><p>${D.days.indexOf(b) + 1}日目</p><h1>${md(x.day)}</h1><p>${esc(b.city || '')}</p>${x.names.length ? `<p class="jnm">${x.names.slice(0, 14).map(esc).join('<s>／</s>')}${x.names.length > 14 ? ' ほか' : ''}</p>` : ''}${x.sum ? `<p class="jnm">この日の支出 ${joYen(x.sum)}</p>` : ''}</div>`;
  else if (x.k === 'say') h = `<ul class="jl jbig">${x.l.map(joBub).join('')}</ul>${joSide(x)}`;
  else h = `<div class="jph">${got && us.every(Boolean) ? us.map((u, n) => `<img src="${u}" data-p="${ps[n]}" alt="">`).join('') : '<p class="jwt">写真を受け取っています…</p>'}</div>${joSide(x)}`;
  st.className = 'jst j-' + x.k; st.innerHTML = h; st.querySelectorAll(':scope>*').forEach(e => e.animate?.([{ opacity: 0 }, { opacity: 1 }], 350)); $('#jo .jbg').style.backgroundImage = bg ? `url("${bg}")` : ''; joFit(); joBar(); joTidy();
  for (const y of me.deck.slice(i + 1, i + 4)) for (const p of [y.p, y.two?.p]) if (p && joGot.has(p)) joURL(p).catch(() => {});
  if (me.play) { const ready = !ps.length || us.some(Boolean), len = x.k === 'say' ? x.l.reduce((a, y) => a + y.t.length, 0) : ps.length ? [...x.talk, ...(x.two?.talk || [])].reduce((a, y) => a + y.t.length, 0) + (x.first ? 30 : 0) : 0; if (ready) me.t = setTimeout(() => i >= me.deck.length - 1 ? joPlay(false) : joGo(1), Math.min(20000, (x.k === 'say' ? 4000 : 6000) + len * 90)); }
}
// 写真は切り取らず、場所いっぱいの大きさにする。言葉が入りきらないときは字を少しずつ小さくする
function joFit() {
  const b = $('#jo .jph'); if (b) { const l = [...b.querySelectorAll('img')], gap = l.length > 1 ? 14 : 0, a = l.map(i => i.naturalWidth / i.naturalHeight || .75), h = Math.min(b.clientHeight, (b.clientWidth - gap) / a.reduce((x, y) => x + y, 0)); l.forEach((i, n) => { i.style.height = Math.floor(h) + 'px'; i.style.width = Math.floor(h * a[n]) + 'px'; }); }
  for (const e of document.querySelectorAll('#jo .jside,#jo .jbig,#jo .jc')) { let s = 1; e.style.fontSize = ''; while (e.scrollHeight > e.clientHeight + 2 && s > .5) { s -= .06; e.style.fontSize = s + 'em'; } }
}
function joGo(n) { if (!JO?.on) return; const id = joId(JO.deck[JO.i]); JO.deck = joPair(); const c = JO.deck.findIndex(x => joHas(x, id)); joShow((c < 0 ? JO.i : c) + n); }
const joPlay = on => { JO.play = on; joShow(JO.i); };
function joJump(day) { JO.deck = joPair(); const i = JO.deck.findIndex(x => x.k === 'day' && x.day === day); if (i >= 0) joShow(i); }
function joSayToggle() { const x = JO.deck[JO.i]; JO.say = !JO.say; const n = x.k === 'say' ? JO.deck.slice(JO.i).find(y => y.k !== 'say') : x; JO.deck = joPair(); joShow(Math.max(0, JO.deck.findIndex(y => joHas(y, joId(n))))); }
function joBar() {
  const e = $('#jo .jbar'); if (!e || !JO.on) return; const x = JO.deck[JO.i], all = JO.base.ph.filter(y => !none.has(y.p)), before = JO.deck.slice(0, JO.i + 1).reduce((a, y) => a + (y.k === 'ph' ? (y.two ? 2 : 1) : 0), 0), got = all.filter(y => joGot.has(y.p)).length, days = JO.deck.filter(y => y.k === 'day');
  const h = `<button data-a="jogo" data-v="-1" aria-label="前へ">◀</button><button data-a="jogo" data-v="1" aria-label="次へ">▶</button><button data-a="joplay" aria-pressed="${JO.play}">${JO.play ? '止める' : '自動でめくる'}</button><button data-a="josay" aria-pressed="${JO.say}">ひとことと支出</button><span class="jdd">${days.map(y => `<button data-a="jojump" data-v="${y.day}" aria-pressed="${x.day === y.day}">${+y.day.slice(5, 7)}/${+y.day.slice(8)}</button>`).join('')}</span><small>写真 ${before} / ${all.length}${got < all.length ? `（受け取り ${got}）` : ''}</small><button data-a="jofull">全画面</button><button data-a="joend">終わる</button>`;
  if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; }
}
const joMove = () => { const e = $('#jo'); if (!JO?.on || !e) return; e.classList.add('mv'); clearTimeout(JO.hide); JO.hide = setTimeout(() => $('#jo')?.classList.remove('mv'), 3000); };

Object.assign(A, { joei: joOpen, jostart: joStart, joend: joEnd, jogo: v => joGo(+v), joplay: () => joPlay(!JO.play), josay: joSayToggle, jojump: joJump, jofull: () => joFull(!document.fullscreenElement) });
document.addEventListener('mousemove', e => { if (JO?.on && (Math.abs(e.movementX) + Math.abs(e.movementY) > 1)) joMove(); });
document.addEventListener('click', e => { if (!JO?.on || !e.target.closest('#jo') || e.target.closest('.jbar')) return; if (JO.swiped) { JO.swiped = false; return; } if (e.pointerType === 'touch') joMove(); joGo(e.clientX < innerWidth * .3 ? -1 : 1); });
document.addEventListener('keydown', e => {
  if (!JO || e.ctrlKey || e.metaKey || e.altKey || !$('#sheet').hidden) return; const k = e.key;
  if (!JO.on) { if (k === 'Escape') { e.stopImmediatePropagation(); joEnd(); } return; }
  const f = { ArrowRight: () => joGo(1), ArrowDown: () => joGo(1), PageDown: () => joGo(1), Enter: () => joGo(1), ArrowLeft: () => joGo(-1), ArrowUp: () => joGo(-1), PageUp: () => joGo(-1), Home: () => joShow(0), End: () => joShow(1e9), ' ': () => joPlay(!JO.play), f: () => joFull(!document.fullscreenElement), F: () => joFull(!document.fullscreenElement), Escape: () => document.fullscreenElement ? joFull(false) : joEnd() }[k];
  if (f) { e.preventDefault(); e.stopImmediatePropagation(); f(); }
}, true);
{ let s = null; document.addEventListener('touchstart', e => { s = JO?.on && e.touches.length === 1 && !e.target.closest('.jbar') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true }); document.addEventListener('touchend', e => { if (!s || !JO?.on) return; const t = e.changedTouches[0], x = t.clientX - s[0], y = t.clientY - s[1]; s = null; if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.5) { JO.swiped = true; setTimeout(() => { if (JO) JO.swiped = false; }, 400); joGo(x < 0 ? 1 : -1); } }, { passive: true }); }
addEventListener('resize', () => { if (!JO?.on) return; clearTimeout(JO.rs); JO.rs = setTimeout(() => { if (JO?.on) joGo(0); }, 150); });
document.addEventListener('visibilitychange', () => { if (JO?.on && !document.hidden) joWake(); });
addEventListener('hashchange', () => { if (location.hash === '#joei') joOpen(); });
