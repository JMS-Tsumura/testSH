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
// 日ごと、場所ごとに、写真を2、3枚ずつ1画面にする。ひとことと支出は、すぐ前の写真の画面に添える
const joSize = n => { const o = []; while (n > 0) { const k = n < 4 ? n : n === 4 ? 2 : n === 5 ? 3 : luck('jo' + n, 1) < .5 ? 2 : 3; o.push(k); n -= k; } return o; };
const joRows = x => 1.6 + String(x.t).split('\n').reduce((a, t) => a + Math.max(1, Math.ceil(t.length / 13)), 0) + (x.a ? 1.3 : 0);
function joBase() {
  const days = joDays(), l = line(recMain().filter(r => !r.priv && days.has(dayR(r)) && (r.photos.length || joWords(r).length))), home = r => r.id.startsWith('w_') && !recKey(r), runs = []; let run = null;
  for (const r of l) { // 続けて同じ場所にいる間をひとまとまりにする
    const d = dayR(r), h = home(r) && r.photos.length, same = run && run.day === d, q = h ? 'home' : (home(r) || (joPaid(r) && !spot(r))) && same ? run.key : recKey(r);
    if (!same || q !== run.key) runs.push(run = { day: d, key: q, ph: [], w: [] });
    const name = h ? '日本から' : q === 'home' ? '' : keyName(q || ''), said = joWords(r), ps = r.photos.map(p => ({ p, at: shotAt([p, r]), day: d, key: q, name, talk: joTalk(p) })); run.ph.push(...ps);
    const own = ps.slice().sort((a, b) => a.at.localeCompare(b.at)).pop(); for (const x of said) own ? own.talk.push({ ...x, name }) : run.w.push({ ...x, name, at: r.date + 'T' + hmOf(r) });
  }
  const out = [], ph = [];
  for (const day of [...new Set(runs.map(x => x.day))]) {
    const g = runs.filter(x => x.day === day), all = [], wait = [];
    for (const x of g) { x.ph.sort((a, b) => a.at.localeCompare(b.at)); for (const w of x.w) { const q = x.ph.filter(p => p.at.slice(0, 16) <= w.at).pop() || x.ph[0] || all[all.length - 1]; q ? q.talk.push(w) : wait.push(w); } all.push(...x.ph); }
    if (all.length) all[0].talk.unshift(...wait);
    out.push({ k: 'day', day, names: [...new Set(g.filter(x => x.key && x.key !== 'home').map(x => keyName(x.key)))], sum: joSum(day), p: all[0]?.p }); const seen = new Set();
    const pages = (o, l) => { let c = [], n = 0, i = 0; const room = 15 - (o.first ? Math.ceil((place(o.key)?.about || '').length / 15) : 0), put1 = () => { out.push({ ...o, talk: c, cont: i++, first: o.first && i === 1 }); c = []; n = 0; }; for (const x of l) { const z = joRows(x); if (c.length && n + z > room) put1(); c.push(x); n += z; } if (c.length || !i) put1(); };
    if (!all.length) { for (let a = wait, i = 0; a.length; a = a.slice(4)) out.push({ k: 'say', day, key: '', name: '', hm: a[0].hm, talk: a.slice(0, 4), cont: i++ }); continue; }
    for (let i = 0; i < all.length;) { // 同じ場所の続く写真
      let j = i; while (j < all.length && all[j].key === all[i].key) j++; const t = all.slice(i, j); i = j;
      for (const n of joSize(t.length)) { const q = t.splice(0, n), a = q[0], z = q[q.length - 1], h = x => x.at.slice(11, 16), first = !!a.key && a.key !== 'home' && !seen.has(a.key); if (first) seen.add(a.key); ph.push(...q); pages({ k: 'ph', day, key: a.key, name: a.name, ps: q.map(x => x.p), p: a.p, first, hm: h(a) === h(z) ? h(a) : `${h(a)}〜${h(z)}` }, q.flatMap(x => x.talk)); }
    }
  }
  return { l: [{ k: 'top', p: ph[0]?.p }, ...out, { k: 'end', p: ph[ph.length - 1]?.p, ph: ph.length, sum: joSum(), places: new Set(runs.map(x => x.key).filter(x => x && x !== 'home')).size }], ph };
}
// 届いていない写真を外し、ひとことを消しているときは、続きの画面も外す
const joDeck = () => JO.base.l.map(x => x.k === 'ph' ? { ...x, ps: x.ps.filter(p => !none.has(p)) } : x).filter(x => x.k === 'ph' ? x.ps.length && (JO.say || !x.cont) : x.k !== 'say' || JO.say);
const joId = x => x.k === 'ph' ? x.p + '/' + x.cont : x.k + (x.day || '') + (x.cont || '');

/* ---------- 写真を受け取る。いま見ている所から先を優先し、4枚ずつ進める ---------- */
const joGot = new Set();
async function joLoad(me) {
  if (me.busy) return; me.busy = true;
  const todo = () => { const l = me.base.ph, c = Math.max(0, l.findIndex(x => x.p === me.at)); return [...l.slice(c), ...l.slice(0, c)].find(x => !joGot.has(x.p) && !none.has(x.p) && !me.run.has(x.p) && (miss.get(x.p) || 0) < Date.now()); };
  const one = async () => { for (let x; JO === me && (x = todo());) { me.run.add(x.p); try { let q = await get('photos', x.p).catch(() => null); if (!q) q = await fetchPhoto(x.p); if (q) { if (!AR[x.p]) arSet(x.p, q.data); joGot.add(x.p); joCame(x.p); } else if (!miss.has(x.p)) miss.set(x.p, Date.now() + 5000); } catch (e) { console.warn(e); miss.set(x.p, Date.now() + 5000); } me.run.delete(x.p); } };
  await Promise.all([1, 2, 3, 4].map(one)); me.busy = false;
  if (JO === me && me.base.ph.some(x => !joGot.has(x.p) && !none.has(x.p))) setTimeout(() => JO === me && joLoad(me), 3000);
}
function joCame(p) { if (!JO) return; if (!JO.on) return joLand(); const x = JO.deck[JO.i]; if (JO.z === p) joZoom(p); else if (x?.ps?.includes(p)) joShow(JO.i); joBar(); }

/* ---------- はじめの画面 ---------- */
const joEl = () => { let e = $('#jo'); if (!e) { e = document.createElement('div'); e.id = 'jo'; $('#sheet').before(e); } return e; };
function joOpen() {
  if (!D) return; if (JO) return; JO = { i: 0, base: { l: [], ph: [] }, deck: [], play: false, say: true, on: false, run: new Set(), at: '' }; joRebase(); joLand(); JO.tick = setInterval(() => { if (!JO) return; if (!JO.on) { joRebase(); joLand(); } }, 1000);
}
function joRebase() { const s = R.length + '|' + R.reduce((a, r) => (r.updated || '') > a ? r.updated : a, '') + (AU ? AU.who : ''); if (JO.sig === s) return; JO.sig = s; JO.base = joBase(); joLoad(JO); }
function joLand() {
  const e = joEl(), n = JO.base.ph.length, lost = JO.base.ph.filter(x => none.has(x.p)).length, all = n - lost, got = JO.base.ph.filter(x => joGot.has(x.p)).length, out = !AU || AU.dead, wait = !out && !Y?.last && !n, a = D.days[0].date, z = D.days[D.days.length - 1].date;
  const h = `<div class="jland"><div class="jwins">${D.days.map(d => `<span style="--c:${d.color};--ci:${d.ink}">${win(d)}</span>`).join('')}</div><h1>上海・蘇州の旅</h1><p class="jd">${+a.slice(0, 4)}年 ${md(a)}から ${md(z)}まで</p>${out && !n ? '<p>旅の記録を見るには、ログインしてください。</p><button class="jb go" data-a="login">ログインする</button>' : wait ? `<p>旅の記録を受け取っています…</p>${Y?.err ? `<p class="jn">${esc(Y.err)}</p>` : ''}` : !n ? '<p>写真のある記録が、まだありません。</p>' : `<button class="jb go" data-a="jostart">はじめる</button><p>${got < all ? `写真を受け取っています（${got} / ${all}枚）。そろう前でも始められます。` : `写真${all}枚がそろっています。`}</p>${lost ? `<p class="jn">${lost}枚は、まだ送られていないので出ません。</p>` : ''}`}<p class="jn">めくる: → キー　もどる: ← キー　写真を大きく: 写真をクリック<br>自動でめくる: スペースキー　画面いっぱい: F キー　終わる: Esc キー</p><p class="jn">予約と「自分だけ」の記録は出ません。</p><button class="jb" data-a="joend">アプリに戻る</button></div>`;
  if (JO.land !== h) { JO.land = h; const f = e.contains(document.activeElement) && document.activeElement.dataset.a; e.className = 'land'; e.innerHTML = h; if (f) e.querySelector(`[data-a="${f}"]`)?.focus({ preventScroll: true }); }
}
function joStart() {
  if (!JO) return; joRebase(); JO.on = true; JO.land = ''; const e = joEl(); e.className = ''; e.innerHTML = `<div class="jbg"></div><div class="jst" aria-live="polite"></div><div class="jbar"></div><div class="jz" hidden></div>`; JO.z = ''; JO.deck = joDeck(); joFull(true); joShow(0); joWake(); joMove();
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
const joTidy = () => { const near = new Set(JO.deck.slice(Math.max(0, JO.i - 3), JO.i + 5).flatMap(x => x.ps || [x.p])); for (const [p, u] of JO.url || []) if (!near.has(p) && p !== JO.z) { JO.url.delete(p); setTimeout(() => URL.revokeObjectURL(u), 2000); } };
const joBub = (x, at) => `<li class="${WC[x.who] || 'wa'}${x.re ? ' re' : ''}"><i>${esc(nick(x.who))}${x.name !== undefined || x.re ? `<small>${esc(x.hm)}${x.name && x.name !== at ? '　' + esc(x.name) : ''}</small>` : ''}</i>${esc(x.t).replace(/\n/g, '<br>')}${x.a ? `<b>${cny(x.a)}<small>約${yen(x.a)}</small></b>` : ''}</li>`;
function joSide(x) {
  const d = D.days.findIndex(q => q.date === x.day), p = x.key && x.key !== 'home' && place(x.key), talk = x.k === 'ph' && JO.say ? x.talk : [];
  return `<aside class="jside"><p class="jday" style="--c:${D.days[d].color};--ci:${D.days[d].ink}">${md(x.day)}<small>${d + 1}日目</small></p><p class="jhm">${esc(x.hm)}</p>${x.name ? `<h2>${esc(x.name)}</h2>` : ''}${x.first && p && p.about ? `<p class="jab">${esc(p.about)}</p>` : ''}${talk.length ? `<ul class="jl">${talk.map(y => joBub(y, x.name)).join('')}</ul>` : ''}</aside>`;
}
async function joShow(i) {
  const me = JO; if (!me?.on) return; i = Math.max(0, Math.min(me.deck.length - 1, i)); me.i = i; const x = me.deck[i], no = me.no = (me.no || 0) + 1, st = $('#jo .jst'), ps = x.ps || []; clearTimeout(me.t);
  me.at = x.p || me.deck.slice(i).find(y => y.p)?.p || me.at; joLoad(me);
  const bgp = x.p || [...me.deck.slice(0, i)].reverse().find(y => y.k === 'ph')?.p, us = await Promise.all(ps.map(p => joGot.has(p) ? joURL(p) : '')), bg = bgp && joGot.has(bgp) ? await joURL(bgp) : '';
  await Promise.all(us.filter(Boolean).map(u => { const im = new Image(); im.src = u; return im.decode().catch(() => {}); })); if (JO !== me || me.no !== no || !me.on) return;
  const b = D.days.find(d => d.date === x.day); let h = '';
  if (x.k === 'top') h = `<div class="jc"><h1>上海・蘇州の旅</h1><p>${+D.days[0].date.slice(0, 4)}年 ${md(D.days[0].date)}〜${md(D.days[D.days.length - 1].date)}</p></div>`;
  else if (x.k === 'end') h = `<div class="jc"><h1>おしまい</h1><p>写真${x.ph}枚　${x.places}か所</p>${x.sum ? `<p>旅の支出 ${joYen(x.sum)}</p>` : ''}</div>`;
  else if (x.k === 'day') h = `<div class="jc jdy" style="--c:${b.color};--ci:${b.ink}"><span class="jw">${win(b)}</span><p>${D.days.indexOf(b) + 1}日目</p><h1>${md(x.day)}</h1><p>${esc(b.city || '')}</p>${x.names.length ? `<p class="jnm">${x.names.slice(0, 14).map(esc).join('<s>／</s>')}${x.names.length > 14 ? ' ほか' : ''}</p>` : ''}${x.sum ? `<p class="jnm">この日の支出 ${joYen(x.sum)}</p>` : ''}</div>`;
  else if (x.k === 'say') h = `<ul class="jl jbig">${x.talk.map(y => joBub(y, '')).join('')}</ul>${joSide(x)}`;
  else h = `<div class="jph">${us.map((u, n) => u ? `<img src="${u}" data-p="${ps[n]}" alt="押すと大きく見る">` : '<p class="jwt">写真を受け取っています…</p>').join('')}</div>${joSide(x)}`;
  st.className = 'jst j-' + x.k; st.innerHTML = h; st.querySelectorAll(':scope>*').forEach(e => e.animate?.([{ opacity: 0 }, { opacity: 1 }], 350)); $('#jo .jbg').style.backgroundImage = bg ? `url("${bg}")` : ''; joFit(); joBar(); joTidy();
  for (const y of me.deck.slice(i + 1, i + 4)) for (const p of y.ps || [y.p]) if (p && joGot.has(p)) joURL(p).catch(() => {});
  if (me.play) { const ready = !ps.length || us.some(Boolean), len = (x.talk || []).reduce((a, y) => a + y.t.length, 0) * (JO.say ? 1 : 0) + (x.first ? 30 : 0); if (ready) me.t = setTimeout(() => i >= me.deck.length - 1 ? joPlay(false) : joGo(1), Math.min(20000, 5000 + ps.length * 1000 + len * 90)); }
}
// 写真は切り取らず、横並び、縦並び、大きい1枚と小さい2枚のうち、いちばん大きく見える並べ方を選ぶ。[x, y, 幅, 高さ]
function joPlace(a, W, H, G) {
  const one = (x, i) => ({ a: x, i }), I = a.map(one);
  // 幅を w にしたときの高さ。すき間の分も入れる
  const ht = (n, w) => n.l ? n.d === 'r' ? (w - G * (n.l.length - 1) - n.l.reduce((s, c) => s + inv(c).b, 0)) / n.l.reduce((s, c) => s + inv(c).m, 0) : n.l.reduce((s, c) => s + ht(c, w), 0) + G * (n.l.length - 1) : w / n.a;
  const inv = n => { const h1 = ht(n, 1000), h2 = ht(n, 2000), m = 1000 / (h2 - h1); return { m, b: 1000 - h1 * m }; }; // 幅 = m×高さ + b
  const c = (d, ...l) => ({ d, l }), T = a.length < 2 ? [I[0]] : a.length < 3 ? [c('r', ...I), c('c', ...I)] : [c('r', ...I), c('c', ...I), c('r', I[0], c('c', I[1], I[2])), c('r', c('c', I[0], I[1]), I[2]), c('c', I[0], c('r', I[1], I[2])), c('c', c('r', I[0], I[1]), I[2])];
  const lay = (n, x, y, w, o) => { const h = ht(n, w); if (!n.l) o[n.i] = [x, y, w, h]; else if (n.d === 'c') for (const k of n.l) { lay(k, x, y, w, o); y += ht(k, w) + G; } else for (const k of n.l) { const q = inv(k), kw = q.m * h + q.b; lay(k, x, y, kw, o); x += kw + G; } return o; };
  let best = null, bs = -1; for (const n of T) { let w = W, h = ht(n, w); if (h > H) { const q = inv(n); w = q.m * H + q.b; h = H; } if (w <= 0) continue; const o = lay(n, (W - w) / 2, (H - h) / 2, w, []); if (o.some(q => q[2] <= 0 || q[3] <= 0)) continue; const s = o.reduce((t, q) => t + q[2] * q[3], 0) + 2 * Math.min(...o.map(q => q[2] * q[3])); if (s > bs) { bs = s; best = o; } } return best || [];
}
// 言葉が入りきらないときは字を少しずつ小さくする。小さくした割合を返す
function joSmall(e, s = 1) { const min = .5; e.style.fontSize = s === 1 ? '' : s + 'em'; while ((e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) && s > min) { s -= .06; e.style.fontSize = s + 'em'; } return s; }
// 画面の形に合わせる。言葉を右に置くか下に置くか、どのくらいの幅にするかを比べ、写真がいちばん大きく、字も小さくならない形を選ぶ
function joFit() {
  const st = $('#jo .jst'), b = $('#jo .jph'), e = $('#jo .jside'); if (!st) return;
  if (b && e) {
    const W = innerWidth, H = innerHeight, G = 6, l = [...b.children], a = l.map(i => i.naturalWidth / i.naturalHeight || .75), put = (w, h) => { const o = joPlace(a, w, h, G); l.forEach((i, n) => { const q = o[n]; if (q) i.style.cssText = `left:${q[0]}px;top:${q[1]}px;width:${q[2]}px;height:${q[3]}px`; }); };
    st.style.cssText = ''; st.classList.remove('j-b');
    if (W / H <= 1.15) { joSmall(e); put(b.clientWidth, b.clientHeight); return; }
    const set = (d, n) => { st.classList.toggle('j-b', d === 'b'); st.style.cssText = d === 'b' ? `grid-template-columns:none;grid-template-rows:minmax(0,1fr) ${n}px` : `grid-template-columns:minmax(0,1fr) ${n}px`; };
    let best = null;
    for (const [d, f] of [['r', .17], ['r', .2], ['r', .24], ['r', .28], ['r', .33], ['r', .38], ['r', .43], ['b', .17], ['b', .22], ['b', .27], ['b', .32], ['b', .37]]) {
      const w = d === 'r' ? W * (1 - f) : W, h = d === 'r' ? H : H * (1 - f), o = joPlace(a, w, h, G); if (!o.length) continue;
      const x1 = Math.max(...o.map(q => q[0] + q[2])) - Math.min(...o.map(q => q[0])), y1 = Math.max(...o.map(q => q[1] + q[3])) - Math.min(...o.map(q => q[1]));
      const n = Math.round(d === 'r' ? Math.min(W * .45, W - x1) : Math.min(H * .45, H - y1)); set(d, n); const s = joSmall(e), v = (o.reduce((t, q) => t + q[2] * q[3], 0) + Math.min(...o.map(q => q[2] * q[3]))) * Math.min(1, s / .88) ** 2;
      if (!best || v > best.v * 1.01) best = { v, d, n };
    }
    set(best.d, best.n); put(b.clientWidth, b.clientHeight); let s = 1.36; joSmall(e, s);
  } else if (e) joSmall(e);
  for (const x of document.querySelectorAll('#jo .jbig,#jo .jc')) joSmall(x);
}
function joGo(n) { if (!JO?.on) return; const id = joId(JO.deck[JO.i]); JO.deck = joDeck(); const c = JO.deck.findIndex(x => joId(x) === id); joShow((c < 0 ? JO.i : c) + n); }
const joPlay = on => { JO.play = on; joShow(JO.i); };
function joJump(day) { JO.deck = joDeck(); const i = JO.deck.findIndex(x => x.k === 'day' && x.day === day); if (i >= 0) joShow(i); }
function joSayToggle() { const x = JO.deck[JO.i], id = x.k === 'ph' ? x.p + '/0' : joId(x); JO.say = !JO.say; JO.deck = joDeck(); const i = JO.deck.findIndex(y => joId(y) === id); joShow(i < 0 ? JO.i : i); }
/* 写真1枚を画面いっぱいに。矢印で前後の写真へ。閉じると、その写真のある画面に戻る */
async function joZoom(p) {
  const me = JO, e = $('#jo .jz'); if (!me?.on || !e) return; me.z = p; me.at = p; clearTimeout(me.t); if (me.play) { me.play = false; joBar(); } joLoad(me); const u = joGot.has(p) ? await joURL(p) : ''; if (JO !== me || me.z !== p) return;
  e.hidden = false; e.innerHTML = u ? `<img src="${u}" alt="">` : '<p class="jwt">写真を受け取っています…</p>'; const l = me.base.ph, i = l.findIndex(x => x.p === p); for (const q of [l[i + 1], l[i - 1]]) if (q && joGot.has(q.p)) joURL(q.p).catch(() => {});
}
function joStep(n) { const l = JO.base.ph.filter(x => !none.has(x.p)), i = l.findIndex(x => x.p === JO.z) + n; if (l[i]) joZoom(l[i].p); }
function joShut() { const p = JO.z, x = JO.deck[JO.i]; JO.z = ''; const e = $('#jo .jz'); e.hidden = true; e.innerHTML = ''; if (!x.ps?.includes(p)) { const i = JO.deck.findIndex(y => y.ps?.includes(p)); if (i >= 0) joShow(i); } }
function joBar() {
  const e = $('#jo .jbar'); if (!e || !JO.on) return; const x = JO.deck[JO.i], all = JO.base.ph.filter(y => !none.has(y.p)), before = JO.deck.slice(0, JO.i + 1).reduce((a, y) => a + (y.k === 'ph' && !y.cont ? y.ps.length : 0), 0), got = all.filter(y => joGot.has(y.p)).length, days = JO.deck.filter(y => y.k === 'day');
  const h = `<button data-a="jogo" data-v="-1" aria-label="前へ">◀</button><button data-a="jogo" data-v="1" aria-label="次へ">▶</button><button data-a="joplay" aria-pressed="${JO.play}">${JO.play ? '止める' : '自動でめくる'}</button><button data-a="josay" aria-pressed="${JO.say}">ひとことと支出</button><span class="jdd">${days.map(y => `<button data-a="jojump" data-v="${y.day}" aria-pressed="${x.day === y.day}">${+y.day.slice(5, 7)}/${+y.day.slice(8)}</button>`).join('')}</span><small>写真 ${before} / ${all.length}${got < all.length ? `（受け取り ${got}）` : ''}</small><button data-a="jofull">全画面</button><button data-a="joend">終わる</button>`;
  if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; }
}
const joMove = () => { const e = $('#jo'); if (!JO?.on || !e) return; e.classList.add('mv'); clearTimeout(JO.hide); JO.hide = setTimeout(() => $('#jo')?.classList.remove('mv'), 3000); };

Object.assign(A, { joei: joOpen, jostart: joStart, joend: joEnd, jogo: v => joGo(+v), joplay: () => joPlay(!JO.play), josay: joSayToggle, jojump: joJump, jofull: () => joFull(!document.fullscreenElement) });
document.addEventListener('mousemove', e => { if (JO?.on && (Math.abs(e.movementX) + Math.abs(e.movementY) > 1)) joMove(); });
document.addEventListener('click', e => { if (!JO?.on || !e.target.closest('#jo') || e.target.closest('.jbar')) return; if (JO.swiped) { JO.swiped = false; return; } if (JO.z) return joShut(); const im = e.target.closest('.jph img'); if (im) return joZoom(im.dataset.p); if (e.pointerType === 'touch') joMove(); joGo(e.clientX < innerWidth * .3 ? -1 : 1); });
document.addEventListener('keydown', e => {
  if (!JO || e.ctrlKey || e.metaKey || e.altKey || !$('#sheet').hidden) return; const k = e.key;
  if (!JO.on) { if (k === 'Escape') { e.stopImmediatePropagation(); joEnd(); } return; }
  if (JO.z) { const z = { ArrowRight: () => joStep(1), ArrowDown: () => joStep(1), PageDown: () => joStep(1), ArrowLeft: () => joStep(-1), ArrowUp: () => joStep(-1), PageUp: () => joStep(-1), Escape: joShut, Enter: joShut, ' ': joShut }[k]; if (z) { e.preventDefault(); e.stopImmediatePropagation(); z(); } return; }
  const f = { ArrowRight: () => joGo(1), ArrowDown: () => joGo(1), PageDown: () => joGo(1), Enter: () => joGo(1), ArrowLeft: () => joGo(-1), ArrowUp: () => joGo(-1), PageUp: () => joGo(-1), Home: () => joShow(0), End: () => joShow(1e9), ' ': () => joPlay(!JO.play), f: () => joFull(!document.fullscreenElement), F: () => joFull(!document.fullscreenElement), Escape: () => document.fullscreenElement ? joFull(false) : joEnd() }[k];
  if (f) { e.preventDefault(); e.stopImmediatePropagation(); f(); }
}, true);
{ let s = null; document.addEventListener('touchstart', e => { s = JO?.on && e.touches.length === 1 && !e.target.closest('.jbar') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true }); document.addEventListener('touchend', e => { if (!s || !JO?.on) return; const t = e.changedTouches[0], x = t.clientX - s[0], y = t.clientY - s[1]; s = null; if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.5) { JO.swiped = true; setTimeout(() => { if (JO) JO.swiped = false; }, 400); JO.z ? joStep(x < 0 ? 1 : -1) : joGo(x < 0 ? 1 : -1); } }, { passive: true }); }
addEventListener('resize', () => { if (!JO?.on) return; clearTimeout(JO.rs); JO.rs = setTimeout(() => { if (JO?.on) joGo(0); }, 150); });
document.addEventListener('visibilitychange', () => { if (JO?.on && !document.hidden) joWake(); });
addEventListener('hashchange', () => { if (location.hash === '#joei') joOpen(); });
