import { APP_NAME, DRIVER_PIN, SEAT_LAYOUT, DEFAULT_STOPS, DEFAULT_SETTINGS, GEO, MAX_SEATS_PER_BOOKING } from './config.js';
import { store, isFirebase } from './store.js';
import * as L from './logic.js';
import * as M from './map.js';
import { speak, notify, askNotifyPermission } from './alerts.js';
import { Tracker } from './tracker.js';

// ================= الحالة =================
const ROUTE = 'app/route';
const S = {
  uid: null,
  role: null,
  route: null,
  tripId: null,
  trip: null,
  unsubTrip: null,
  pick: new Set(), // كراسي الراكب المختارة
  from: null,
  to: null,
  selSeat: null, // الكرسي المختار عند السواق
  lastTap: { seat: null, t: 0 },
  myStatus: {}, // آخر حالة معروفة لحجوزاتي (عشان الإشعارات)
  seenPending: null, // طلبات الحجز اللي السواق شافها
  views: {}, // عناصر الواجهة الثابتة
  map: null,
};
const $ = (s, el = document) => el.querySelector(s);
// في الوضع المحلي الدور بيتحفظ لكل تاب لوحده، عشان تقدر تفتح تاب سواق وتاب راكب في نفس المتصفح
const roleStore = isFirebase ? localStorage : sessionStorage;
S.role = roleStore.getItem('pp:role');
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Date.now();
const order = () => (S.route && S.tripId ? L.tripStops(S.route.stops, L.parseTripId(S.tripId).dir) : []);
const tripPath = (id = S.tripId) => `trips/${id}`;
const lsGet = (k, d = null) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; }
};
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

// ================= أدوات الواجهة =================
export function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), err ? 5000 : 3500);
}
function openSheet(html) {
  $('#sheetBody').innerHTML = html;
  $('#sheet').classList.remove('hidden');
  return $('#sheetBody');
}
function closeSheet() {
  $('#sheet').classList.add('hidden');
  $('#sheetBody').innerHTML = '';
}
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
function confirmSheet(msg, okLabel = 'تأكيد', danger = true) {
  return new Promise((res) => {
    const b = openSheet(`<h2>${esc(msg)}</h2><div class="row" style="margin-top:16px">
      <button class="btn grow ${danger ? 'danger' : 'primary'}" data-a="ok">${esc(okLabel)}</button>
      <button class="btn grow" data-a="no">رجوع</button></div>`);
    b.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      closeSheet();
      res(a === 'ok');
    });
  });
}
async function act(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
  } catch (e) {
    console.error(e);
    toast(e.message || 'حصلت مشكلة، جرّب تاني', true);
  }
}
const updateTrip = (fn) =>
  store.update(tripPath(), (t) => fn(t || L.emptyTrip(S.tripId)));

// ================= الكراسي =================
function busHtml(stateOf) {
  const rows = SEAT_LAYOUT.map((r) => {
    const cells = r.cells
      .map((c) => {
        if (c === 'D') return '<div class="seat drv" aria-label="السواق">🛞</div>';
        if (c === 'G') return '<div class="gap" aria-hidden="true"></div>';
        const { cls, sub } = stateOf(c);
        return `<button class="seat ${cls}" data-seat="${c}" aria-label="كرسي ${c}${sub ? ' ' + sub : ''}">${c}${sub ? `<small>${sub}</small>` : ''}</button>`;
      })
      .join('');
    return `<div class="srow ${r.kind || ''} ${r.gapBefore ? 'gapb' : ''}">${cells}</div>`;
  }).join('');
  return `<div class="bus"><span class="front">قدّام العربية</span><span class="door" aria-hidden="true"></span>${rows}</div>`;
}
const legend = (items) =>
  `<div class="legend">${items.map(([cls, t]) => `<span><i class="sw seat ${cls}" style="height:14px"></i>${t}</span>`).join('')}</div>`;

// ================= الرحلات =================
function tripsList() {
  const list = L.upcomingTrips(new Date(), S.route);
  if (S.tripId && !list.some((t) => t.id === S.tripId)) {
    const { date, dir } = L.parseTripId(S.tripId);
    list.unshift({ id: S.tripId, date, dir, dep: L.departureTime(date, dir, S.route) });
  }
  return list;
}
function selectTrip(id) {
  if (S.tripId === id && S.unsubTrip) return;
  S.unsubTrip?.();
  S.tripId = id;
  S.trip = null;
  S.pick.clear();
  S.selSeat = null;
  S.seenPending = null;
  S.myStatus = {};
  const dir = L.parseTripId(id).dir;
  const ord = order();
  S.from = lsGet('pp:from:' + dir) || ord[0]?.id;
  S.to = lsGet('pp:to:' + dir) || ord[ord.length - 1]?.id;
  S.unsubTrip = store.watch(tripPath(id), (t) => {
    S.trip = t;
    onTripChange();
  });
  renderAll();
}
function tabsHtml() {
  const n = new Date();
  return tripsList()
    .map((t) => `<button class="tab ${t.id === S.tripId ? 'on' : ''}" data-trip="${t.id}">${esc(L.tripLabel(t, n))}</button>`)
    .join('');
}

// ================= شاشة اختيار الدور =================
function renderRolePick() {
  S.map = null;
  $('#roleChip').textContent = '';
  $('#app').innerHTML = `<div class="card"><h2>أهلًا بيك في ${esc(APP_NAME)}</h2>
    <p class="muted">هتستخدم التطبيق كراكب ولا كسواق؟ تقدر تغيّر ده بعدين من الإعدادات.</p>
    <div class="role-pick"><button class="btn primary" data-role="p">🧍 أنا راكب</button>
    <button class="btn" data-role="d">🚐 أنا السواق</button></div></div>`;
}
async function setRole(r) {
  if (r === 'd' && DRIVER_PIN) {
    const b = openSheet(`<h2>الرقم السري للسواق</h2><input type="tel" id="pin" inputmode="numeric" autocomplete="off">
      <div class="row" style="margin-top:12px"><button class="btn primary grow" id="pinOk">دخول</button><button class="btn grow" id="pinNo">رجوع</button></div>`);
    $('#pin', b).focus();
    const ok = await new Promise((res) => {
      $('#pinOk', b).onclick = () => res($('#pin', b).value === DRIVER_PIN);
      $('#pinNo', b).onclick = () => res(null);
    });
    closeSheet();
    if (ok === null) return;
    if (!ok) return toast('الرقم السري غلط', true);
  }
  if (S.role === 'd' && r !== 'd') tracker.stop();
  S.role = r;
  roleStore.setItem('pp:role', r);
  S.map = null;
  renderAll(true);
}

// ================= شاشة الراكب =================
function renderPassengerShell() {
  $('#app').innerHTML = `
    <nav class="tabs" id="tabs"></nav>
    <div class="status" id="pStatus"></div>
    <div id="map" class="map"></div>
    <section class="card" id="bookCard">
      <h2>احجز كرسي</h2>
      <div class="row"><div class="grow"><label class="f" for="from">هتركب منين</label><select id="from"></select></div>
      <div class="grow"><label class="f" for="to">هتنزل فين</label><select id="to"></select></div></div>
      <div id="pSeats"></div>
      <p class="muted" id="pSummary" style="text-align:center"></p>
      <label class="f" for="pname">اسمك</label><input type="text" id="pname" autocomplete="name" placeholder="محمد أحمد">
      <label class="f" for="pphone">رقم موبايلك (اختياري)</label><input type="tel" id="pphone" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx">
      <button class="btn primary block" id="btnBook" style="margin-top:14px">احجز</button>
    </section>
    <section class="card"><h2>حجوزاتي في الرحلة دي</h2><ul class="list" id="myList"></ul></section>`;
  $('#pname').value = lsGet('pp:name', '');
  $('#pphone').value = lsGet('pp:phone', '');
  S.map = M.createMap($('#map'));
}
function renderPassenger() {
  if (!$('#bookCard')) renderPassengerShell();
  $('#tabs').innerHTML = tabsHtml();
  const ord = order();
  if (!ord.some((s) => s.id === S.from)) S.from = ord[0]?.id;
  let fi = ord.findIndex((s) => s.id === S.from);
  if (ord.findIndex((s) => s.id === S.to) <= fi) S.to = ord[fi + 1]?.id;
  const ti = ord.findIndex((s) => s.id === S.to);
  const p = L.passedIdx(S.trip, ord);
  $('#from').innerHTML = ord
    .slice(0, -1)
    .map((s, i) => `<option value="${s.id}" ${i <= p ? 'disabled' : ''} ${s.id === S.from ? 'selected' : ''}>${esc(s.name)}${i <= p ? ' (العربية عدّت)' : ''}</option>`)
    .join('');
  $('#to').innerHTML = ord
    .slice(fi + 1)
    .map((s) => `<option value="${s.id}" ${s.id === S.to ? 'selected' : ''}>${esc(s.name)}</option>`)
    .join('');

  const t = now();
  for (const s of [...S.pick]) if (L.passengerSeatState(S.trip, ord, s, fi, ti, S.uid, t) !== 'free') S.pick.delete(s);
  const sub = { taken: 'محجوز', mine: 'حجزك', 'mine-pending': 'مستني' };
  $('#pSeats').innerHTML =
    busHtml((n) => {
      const st = L.passengerSeatState(S.trip, ord, n, fi, ti, S.uid, t);
      return { cls: st === 'free' && S.pick.has(n) ? 'pick' : st === 'free' ? '' : st, sub: sub[st] || '' };
    }) + legend([['', 'متاح'], ['pick', 'اخترته'], ['taken', 'محجوز'], ['mine', 'حجزك']]);
  const pk = [...S.pick].sort((a, b) => a - b);
  $('#pSummary').textContent = pk.length
    ? `اخترت ${pk.length === 1 ? 'كرسي' : pk.length + ' كراسي'}: ${pk.join('، ')}`
    : `اختار لحد ${MAX_SEATS_PER_BOOKING} كراسي من المتاحين`;
  $('#btnBook').textContent = S.route.requireApproval ? 'ابعت طلب الحجز' : 'احجز';

  // حجوزاتي
  const mine = Object.entries(S.trip?.bookings || {}).filter(([, b]) => b.uid === S.uid);
  const lab = { confirmed: ['ok', 'مؤكد'], pending: ['wait', 'مستني موافقة السواق'], rejected: ['no', 'السواق رفض'], cancelled: ['no', 'اتلغى'], expired: ['no', 'انتهت المهلة'], done: ['', 'خلص'] };
  $('#myList').innerHTML = mine.length
    ? mine
        .sort((a, b) => b[1].createdAt - a[1].createdAt)
        .map(([id, b]) => {
          const st = L.effStatus(b, S.trip, ord, t);
          const [c, l] = lab[st] || ['', st];
          const nm = (sid) => esc(ord.find((s) => s.id === sid)?.name || '—');
          const until = st === 'pending' ? ` لحد ${L.fmtTime(new Date(b.expiresAt))}` : '';
          return `<li><div class="row"><b class="grow">كرسي ${b.seats.join('، ')}</b><span class="badge ${c}">${l}${until}</span></div>
            <div class="muted">${nm(b.from)} ← ${nm(b.to)}</div>
            ${st === 'pending' || st === 'confirmed' ? `<button class="btn danger" data-cancel="${id}" style="margin-top:6px">الغي الحجز</button>` : ''}</li>`;
        })
        .join('')
    : '<li class="muted">لسه محجزتش في الرحلة دي.</li>';
  renderPassengerStatus();
  M.drawRoute(S.map, ord, S.trip, fi);
}
function renderPassengerStatus() {
  const el = $('#pStatus');
  if (!el) return;
  const ord = order();
  const tr = S.trip;
  const { date, dir } = L.parseTripId(S.tripId);
  const dep = L.departureTime(date, dir, S.route);
  if (!tr || tr.status !== 'active') {
    el.innerHTML = tr?.status === 'done'
      ? '<span class="dot"></span><span>الرحلة دي خلصت.</span>'
      : `<span class="dot"></span><span>الرحلة لسه مبدأتش. الميعاد <b>${L.fmtTime(dep)}</b></span>`;
    return;
  }
  const fi = ord.findIndex((s) => s.id === S.from);
  const p = L.passedIdx(tr, ord);
  const pos = tr.pos;
  const stale = pos && now() - pos.ts > GEO.staleMin * 60000;
  if (!pos) return (el.innerHTML = '<span class="dot live"></span><span>الرحلة بدأت، ومستنيين موقع العربية…</span>');
  const last = p >= 0 ? `آخر نقطة: ${esc(ord[p].name)}` : 'لسه مطلعتش من أول نقطة';
  if (p >= fi) {
    el.innerHTML = `<span class="dot live"></span><span>العربية عدّت ${esc(ord[fi]?.name || '')}. ${last}</span>`;
    return;
  }
  const d = L.distanceToStop(pos, ord, p, fi);
  const eta = L.etaMinutes(d, pos.speed);
  el.innerHTML = `<span class="dot ${stale ? '' : 'live'}"></span><span class="grow">العربية على بعد <b>${L.fmtMin(eta)}</b> تقريبًا من ${esc(ord[fi].name)}
    <br><span class="muted">${L.fmtDist(d)} · ${last}${stale ? ` · آخر تحديث من ${Math.round((now() - pos.ts) / 60000)} دقيقة` : ''}</span></span>`;
}

// إشعارات الراكب: حالة الحجز + قرب العربية
function passengerAlerts() {
  if (S.role !== 'p' || !S.trip) return;
  const ord = order();
  const t = now();
  const sent = lsGet('pp:sent', {});
  let dirty = false;
  for (const [id, b] of Object.entries(S.trip.bookings || {})) {
    if (b.uid !== S.uid) continue;
    const st = L.effStatus(b, S.trip, ord, t);
    const prev = S.myStatus[id];
    if (prev && prev !== st) {
      const m = {
        confirmed: prev === 'pending' ? 'السواق وافق على حجزك ✅' : null,
        rejected: 'السواق رفض طلب الحجز',
        cancelled: b.by === 'driver' ? 'السواق لغى حجزك' : null,
        expired: prev === 'pending' ? 'طلب الحجز انتهت مهلته من غير رد' : null,
      }[st];
      if (m) notify(m, `كرسي ${b.seats.join('، ')}`);
    }
    S.myStatus[id] = st;
    if (st !== 'confirmed' && st !== 'pending') continue;
    if (S.trip.status !== 'active' || !S.trip.pos) continue;
    const fi = ord.findIndex((s) => s.id === b.from);
    const p = L.passedIdx(S.trip, ord);
    const name = ord[fi]?.name || '';
    const key = (k) => `${S.tripId}:${id}:${k}`;
    const dist = p >= fi ? 0 : L.distanceToStop(S.trip.pos, ord, p, fi);
    if ((p >= fi || dist / GEO.roadFactor < GEO.arriveRadiusM) && !sent[key('arr')]) {
      sent[key('arr')] = 1; dirty = true;
      GEO.passengerAlertsMin.forEach((m) => (sent[key(m)] = 1));
      notify('العربية وصلت 🚐', `${name} — كرسي ${b.seats.join('، ')}`);
      continue;
    }
    if (p >= fi) continue;
    const eta = L.etaMinutes(dist, S.trip.pos.speed);
    const ths = [...GEO.passengerAlertsMin].sort((a, b2) => a - b2); // 3,5,10
    const th = ths.find((m) => eta <= m);
    if (th && !sent[key(th)]) {
      ths.filter((m) => m >= th).forEach((m) => (sent[key(m)] = 1));
      dirty = true;
      notify(`العربية على بعد حوالي ${th} دقايق`, `من ${name}. اتحرك على النقطة.`);
    }
  }
  if (dirty) lsSet('pp:sent', sent);
}

async function book() {
  const name = $('#pname').value.trim();
  const phone = $('#pphone').value.trim();
  lsSet('pp:name', name);
  lsSet('pp:phone', phone);
  askNotifyPermission();
  const ord = order();
  const req = { tripId: S.tripId, uid: S.uid, name, phone, seats: [...S.pick], from: S.from, to: S.to };
  await act(async () => {
    await updateTrip((t) => L.makeBooking(t, ord, req, S.route, now()).trip);
    S.pick.clear();
    renderPassenger();
  }, S.route.requireApproval ? 'طلبك اتبعت للسواق' : 'اتحجزلك ✅');
}

// ================= شاشة السواق =================
const tracker = new Tracker({
  onFix: (fix) => onDriverFix(fix),
  onState: () => renderDriverTrip(),
  onError: (m) => toast(m, true),
});

function renderDriverShell() {
  $('#app').innerHTML = `
    <nav class="tabs" id="tabs"></nav>
    <section class="card" id="dTrip"></section>
    <div id="map" class="map"></div>
    <section class="card"><h2>الكراسي</h2>
      <p class="muted" style="margin-top:-6px">دبل كليك على كرسي متاح يقفله، وعلى كرسي مقفول يفتحه. ضغطة واحدة تعرض التفاصيل.</p>
      <div id="dSeats"></div><div id="dCard" class="card" style="margin:12px 0 0"></div></section>
    <section class="card" id="dPendingCard"><h2>طلبات مستنية موافقتك</h2><ul class="list" id="dPending"></ul></section>
    <section class="card"><h2>النقط والركاب</h2><ul class="stops" id="dStops"></ul>
      <div class="row" style="margin-top:10px"><button class="btn grow" id="btnStops">تعديل نقط الخط</button><button class="btn grow" id="btnBookSet">إعدادات الحجز</button></div></section>`;
  S.map = M.createMap($('#map'));
}
function renderDriver() {
  if (!$('#dTrip')) renderDriverShell();
  $('#tabs').innerHTML = tabsHtml();
  renderDriverTrip();
  const ord = order();
  const t = now();
  const p = L.passedIdx(S.trip, ord);
  $('#dSeats').innerHTML =
    busHtml((n) => {
      const d = L.driverSeatState(S.trip, ord, n, t);
      const cls = { free: '', online: 'online', pending: 'pending', locked: 'locked' }[d.state] + (S.selSeat === n ? ' sel' : '');
      const sub = { online: 'أونلاين', pending: 'طلب', locked: '🔒' }[d.state] || '';
      return { cls, sub };
    }) + legend([['', 'متاح'], ['online', 'محجوز أونلاين'], ['pending', 'مستني موافقتك'], ['locked', 'قفلته انت']]);
  renderSeatCard();

  // الطلبات
  const act0 = L.activeBookings(S.trip, ord, t);
  const pend = act0.filter((b) => b.st === 'pending');
  $('#dPendingCard').classList.toggle('hidden', !S.route.requireApproval && !pend.length);
  $('#dPending').innerHTML = pend.length
    ? pend.map((b) => `<li><div class="row"><b class="grow">${esc(b.name)} · كرسي ${b.seats.join('، ')}</b>
        <span class="badge wait">لحد ${L.fmtTime(new Date(b.expiresAt))}</span></div>
        <div class="muted">${esc(ord[b.fi].name)} ← ${esc(ord[b.ti].name)}${b.phone ? ` · <a href="tel:${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a>` : ''}</div>
        <div class="row" style="margin-top:6px"><button class="btn primary grow" data-approve="${b.id}">وافق</button><button class="btn danger grow" data-reject="${b.id}">ارفض</button></div></li>`).join('')
    : '<li class="muted">مفيش طلبات دلوقتي.</li>';

  // النقط
  $('#dStops').innerHTML = ord
    .map((s, i) => {
      const up = act0.filter((b) => b.fi === i);
      const down = act0.filter((b) => b.ti === i);
      const seats = (arr) => arr.flatMap((b) => b.seats).sort((a, b) => a - b).join('، ');
      return `<li class="${i <= p ? 'passed' : ''} ${i === p + 1 ? 'next' : ''}"><b>${esc(s.name)}</b>
        <div class="muted">${up.length ? `ركوب: ${up.map((b) => esc(b.name)).join('، ')} (كرسي ${seats(up)})` : 'مفيش ركوب'}${down.length ? ` · نزول: كرسي ${seats(down)}` : ''}</div></li>`;
    })
    .join('');
  M.drawRoute(S.map, ord, S.trip, -1, true);
}
function renderDriverTrip() {
  const el = $('#dTrip');
  if (!el) return;
  const tr = S.trip;
  const ord = order();
  const { date, dir } = L.parseTripId(S.tripId);
  const dep = L.departureTime(date, dir, S.route);
  const running = tracker.running && tracker.tripId === S.tripId;
  const p = L.passedIdx(tr, ord);
  const fix = tracker.lastFix;
  let info = '';
  if (tr?.status === 'active') {
    const nx = ord[p + 1];
    info = `<p class="muted" style="margin:6px 0 0">${p >= 0 ? `آخر نقطة: ${esc(ord[p].name)}` : 'لسه في أول الخط'}${nx ? ` · الجاية: ${esc(nx.name)}${fix ? ` (${L.fmtDist(L.haversine(fix, nx))})` : ''}` : ''}</p>
      <p class="muted" style="margin:2px 0 0">${running ? `${tracker.sim ? 'محاكاة' : 'GPS'} شغال${fix ? ` · ${Math.round((fix.speed || 0) * 3.6)} كم/س · دقة ${Math.round(fix.acc || 0)} م` : ' · مستني الموقع…'}` : '⚠️ تتبع الموقع مش شغال على الموبايل ده'}</p>`;
  }
  const status = !tr || tr.status === 'scheduled' ? `الرحلة لسه مبدأتش · الميعاد ${L.fmtTime(dep)}` : tr.status === 'active' ? 'الرحلة شغالة' : 'الرحلة خلصت';
  el.innerHTML = `<div class="row"><span class="dot ${tr?.status === 'active' && running ? 'live' : ''}"></span><b class="grow">${status}</b></div>${info}
    <div class="row" style="margin-top:10px">
    ${!tr || tr.status === 'scheduled' ? '<button class="btn primary grow" id="btnStart">ابدأ الرحلة</button>' : ''}
    ${tr?.status === 'active' && !running ? '<button class="btn primary grow" id="btnResume">شغّل التتبع</button>' : ''}
    ${tr?.status === 'active' ? '<button class="btn danger grow" id="btnEnd">إنهاء الرحلة</button>' : ''}
    ${tr?.status === 'done' ? '<button class="btn grow" id="btnReopen">إعادة فتح الرحلة</button>' : ''}</div>`;
}
function renderSeatCard() {
  const el = $('#dCard');
  const n = S.selSeat;
  if (!n) return (el.innerHTML = '<p class="muted" style="margin:0">دوس على أي كرسي تشوف تفاصيله.</p>');
  const ord = order();
  const d = L.driverSeatState(S.trip, ord, n, now());
  const nm = (i) => esc(ord[i]?.name || '');
  if (d.state === 'free')
    return (el.innerHTML = `<b>كرسي ${n} متاح</b><p class="muted" style="margin:4px 0 8px">لو حد ركب من الموقف، اقفله (أو دبل كليك على الكرسي).</p><button class="btn" data-lock="${n}">اقفل الكرسي 🔒</button>`);
  if (d.state === 'locked')
    return (el.innerHTML = `<b>كرسي ${n} مقفول من عندك</b><p class="muted" style="margin:4px 0 8px">بيظهر للركاب محجوز.</p><button class="btn" data-unlock="${n}">افتح الكرسي</button>`);
  el.innerHTML = `<b>كرسي ${n}</b><ul class="list">${d.bookings
    .map((b) => `<li><div class="row"><b class="grow">${esc(b.name)}</b><span class="badge ${b.st === 'pending' ? 'wait' : 'ok'}">${b.st === 'pending' ? 'مستني موافقتك' : 'أونلاين'}</span></div>
      <div class="muted">${nm(b.fi)} ← ${nm(b.ti)} · كرسي ${b.seats.join('، ')}${b.phone ? ` · <a href="tel:${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a>` : ''}</div>
      <div class="row" style="margin-top:6px">${b.st === 'pending'
        ? `<button class="btn primary grow" data-approve="${b.id}">وافق</button><button class="btn danger grow" data-reject="${b.id}">ارفض</button>`
        : `<button class="btn danger" data-dcancel="${b.id}">الغي الحجز</button>`}</div></li>`)
    .join('')}</ul>`;
}

// أفعال السواق
function guardStopped() {
  const v = tracker.running ? tracker.lastFix?.speed || 0 : 0;
  if (v > 3) {
    toast('وقّف العربية الأول، وبعدين عدّل', true);
    return false;
  }
  return true;
}
function hasBookingsOnSeat(n) {
  return L.activeBookings(S.trip, order(), now()).some((b) => b.seats.includes(n) && b.ti > L.passedIdx(S.trip, order()));
}
async function setLock(n, on) {
  if (!guardStopped()) return;
  if (on && hasBookingsOnSeat(n)) return toast('الكرسي ده عليه حجز أونلاين، الغيه الأول', true);
  await act(() => updateTrip((t) => {
    t.locks = t.locks || {};
    if (on) t.locks[n] = true; else delete t.locks[n];
    return t;
  }), on ? `اتقفل كرسي ${n}` : `اتفتح كرسي ${n}`);
}
async function setBookingStatus(id, status, msg) {
  if (!guardStopped()) return;
  await act(() => updateTrip((t) => {
    const b = t.bookings?.[id];
    if (!b) throw new Error('الحجز ده مش موجود');
    const st = L.effStatus(b, t, order(), now());
    if (status === 'confirmed' && st !== 'pending') throw new Error('الطلب ده مبقاش مستني');
    b.status = status;
    b.by = 'driver';
    b.updatedAt = now();
    return t;
  }), msg);
}
async function startTrip() {
  askNotifyPermission();
  speak(''); // تفعيل الصوت بضغطة من السواق
  await act(() => updateTrip((t) => {
    if (t.status === 'active') return t;
    t.status = 'active';
    t.lastStop = null;
    t.startedAt = now();
    t.driverUid = S.uid;
    return t;
  }));
  startTracking();
}
function startTracking() {
  tracker.start(S.tripId, order(), lsGet('pp:sim', { on: false, x: 5 }));
  lsSet('pp:tracking', S.tripId);
  renderDriverTrip();
}
async function endTrip() {
  if (!(await confirmSheet('تنهي الرحلة؟ الحجوزات اللي لسه مستنية هتتلغي.', 'إنهاء الرحلة'))) return;
  tracker.stop();
  localStorage.removeItem('pp:tracking');
  await act(() => updateTrip((t) => ({ ...t, status: 'done', endedAt: now() })), 'الرحلة خلصت');
}

// موقع جديد من الـ GPS (أو المحاكاة): نبعته، ونشوف وصلنا نقطة، ونطلّع التنبيهات الصوتية
let lastWrite = 0;
async function onDriverFix(fix) {
  if (tracker.tripId !== S.tripId || !S.trip) return renderDriverTrip();
  const ord = order();
  const p = L.passedIdx(S.trip, ord);
  if (now() - lastWrite > GEO.posWriteMs) {
    lastWrite = now();
    store.merge(tripPath(), { pos: { lat: fix.lat, lng: fix.lng, speed: fix.speed || 0, acc: fix.acc || 0, ts: now() } }).catch(console.error);
  }
  const al = lsGet('pp:alerted:' + S.tripId, {});
  const act0 = L.activeBookings(S.trip, ord, now());
  const say = (i) => {
    const up = act0.filter((b) => b.fi === i);
    const down = act0.filter((b) => b.ti === i);
    const seats = (arr) => arr.flatMap((b) => b.seats).sort((a, b) => a - b).join(' و ');
    let s = '';
    if (up.length) s += `ركوب ${up.reduce((a, b) => a + b.seats.length, 0)}، كرسي ${seats(up)}. `;
    if (down.length) s += `نزول كرسي ${seats(down)}.`;
    return s;
  };
  // تنبيه قبل النقطة
  const nx = p + 1;
  if (ord[nx] && !al['near' + ord[nx].id] && L.haversine(fix, ord[nx]) < GEO.driverAlertM) {
    al['near' + ord[nx].id] = 1;
    const s = say(nx);
    if (s) speak(`${ord[nx].name}: ${s}`);
  }
  // الوصول لنقطة
  for (let i = p + 1; i < ord.length; i++) {
    if (L.haversine(fix, ord[i]) < GEO.arriveRadiusM) {
      al['near' + ord[i].id] = 1;
      if (!al['arr' + ord[i].id]) {
        al['arr' + ord[i].id] = 1;
        const s = say(i);
        speak(`وصلت ${ord[i].name}. ${s}`);
      }
      const id = ord[i].id;
      updateTrip((t) => {
        const cur = L.passedIdx(t, ord);
        if (cur < i) t.lastStop = id;
        return t;
      }).catch(console.error);
      break;
    }
  }
  lsSet('pp:alerted:' + S.tripId, al);
  renderDriverTrip();
}

// تنبيه السواق بطلبات الحجز الجديدة + تنضيف الطلبات اللي انتهت
function driverAlerts() {
  if (S.role !== 'd' || !S.trip) return;
  const ord = order();
  const pend = L.activeBookings(S.trip, ord, now()).filter((b) => b.st === 'pending');
  const ids = new Set(pend.map((b) => b.id));
  if (S.seenPending) {
    const fresh = pend.filter((b) => !S.seenPending.has(b.id));
    for (const b of fresh) {
      const m = `${b.name}، من ${ord[b.fi].name}، ${b.seats.length === 1 ? 'كرسي' : 'كراسي'} ${b.seats.join(' و ')}`;
      speak('طلب حجز جديد من ' + m);
      notify('طلب حجز جديد', m);
    }
  }
  S.seenPending = ids;
  // الطلبات المستنية اللي انتهت مهلتها: نسجّلها expired (السواق بس اللي بيعمل كده)
  const t = now();
  const exp = Object.entries(S.trip.bookings || {}).filter(([, b]) => b.status === 'pending' && L.effStatus(b, S.trip, ord, t) === 'expired');
  if (exp.length)
    updateTrip((tr) => {
      for (const [id] of exp) if (tr.bookings[id]?.status === 'pending') tr.bookings[id].status = 'expired';
      return tr;
    }).catch(console.error);
}

// ================= نقط الخط =================
function stopsSheet() {
  const st = S.route.stops;
  const b = openSheet(`<h2>نقط الخط</h2><p class="muted">بترتيب رحلة الصبح. الرجوع بيمشي بالعكس.</p>
    <ul class="list">${st.map((s, i) => `<li><div class="row"><span class="grow">${i + 1}. <b>${esc(s.name)}</b></span>
      <button class="btn" data-ren="${s.id}">تعديل الاسم</button><button class="btn danger" data-del="${s.id}">مسح</button></div></li>`).join('')}</ul>
    <h2 style="margin-top:14px">ضيف نقطة</h2>
    <label class="f" for="nsName">اسم النقطة</label><input type="text" id="nsName" placeholder="محطة مترو عدلي منصور">
    <div id="pickMap" class="pickmap"></div><p class="muted" id="nsHint">دوس على الخريطة تحدد مكان النقطة، أو استخدم مكانك دلوقتي.</p>
    <div class="row"><button class="btn grow" id="nsHere">📍 مكاني دلوقتي</button><button class="btn primary grow" id="nsSave">ضيف النقطة</button></div>
    <button class="btn block" style="margin-top:10px" id="sheetClose">قفل</button>`);
  let pt = null;
  const pm = M.createPickMap($('#pickMap', b), st, (ll) => { pt = ll; $('#nsHint', b).textContent = `المكان: ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`; });
  $('#nsHere', b).onclick = () => {
    const f = tracker.lastFix;
    const use = (ll) => { pt = ll; pm.setPoint(ll); $('#nsHint', b).textContent = `مكانك: ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`; };
    if (f) return use({ lat: f.lat, lng: f.lng });
    if (!navigator.geolocation) return toast('الموبايل مش بيدعم تحديد الموقع', true);
    navigator.geolocation.getCurrentPosition((p) => use({ lat: p.coords.latitude, lng: p.coords.longitude }), () => toast('مقدرتش أجيب موقعك. اسمح للتطبيق بالموقع.', true), { enableHighAccuracy: true, timeout: 15000 });
  };
  $('#nsSave', b).onclick = () => {
    const name = $('#nsName', b).value.trim();
    if (!name) return toast('اكتب اسم النقطة', true);
    if (!pt) return toast('حدد مكان النقطة على الخريطة', true);
    act(() => store.update(ROUTE, (r) => {
      const i = L.insertIndex(r.stops, pt);
      r.stops.splice(i, 0, { id: 's' + now().toString(36), name, lat: +pt.lat.toFixed(6), lng: +pt.lng.toFixed(6) });
      return r;
    }), 'النقطة اتضافت').then(() => stopsSheet());
  };
  $('#sheetClose', b).onclick = closeSheet;
  b.querySelectorAll('[data-ren]').forEach((x) => (x.onclick = () => {
    const s = st.find((q) => q.id === x.dataset.ren);
    const bb = openSheet(`<h2>اسم النقطة</h2><input type="text" id="rn" value="${esc(s.name)}"><div class="row" style="margin-top:12px"><button class="btn primary grow" id="rnOk">حفظ</button><button class="btn grow" id="rnNo">رجوع</button></div>`);
    $('#rnNo', bb).onclick = stopsSheet;
    $('#rnOk', bb).onclick = () => {
      const v = $('#rn', bb).value.trim();
      if (!v) return toast('اكتب الاسم', true);
      act(() => store.update(ROUTE, (r) => { r.stops.find((q) => q.id === s.id).name = v; return r; }), 'اتحفظ').then(stopsSheet);
    };
  }));
  b.querySelectorAll('[data-del]').forEach((x) => (x.onclick = async () => {
    const id = x.dataset.del;
    if (st.length <= 2) return toast('لازم الخط يفضل فيه نقطتين على الأقل', true);
    const trips = L.upcomingTrips(new Date(), S.route, 4).map((t) => t.id);
    if (!trips.includes(S.tripId)) trips.push(S.tripId);
    for (const tid of trips) {
      const t = await store.get('trips/' + tid);
      const ord = L.tripStops(S.route.stops, L.parseTripId(tid).dir);
      if (L.activeBookings(t, ord, now()).some((bk) => bk.from === id || bk.to === id))
        return toast('فيه حجوزات على النقطة دي. الغيها أو استنى لما تخلص، وبعدين امسح.', true);
    }
    if (!(await confirmSheet(`تمسح "${st.find((q) => q.id === id).name}"؟`, 'مسح'))) return stopsSheet();
    await act(() => store.update(ROUTE, (r) => ({ ...r, stops: r.stops.filter((q) => q.id !== id) })), 'النقطة اتمسحت');
    stopsSheet();
  }));
}

// ================= الإعدادات =================
function settingsSheet() {
  const r = S.route;
  const sim = lsGet('pp:sim', { on: false, x: 5 });
  const tm = r.timeoutMin;
  const unitH = tm >= 60 && tm % 60 === 0;
  const driver = S.role === 'd'
    ? `<h2 style="margin-top:16px">إعدادات الحجز</h2>
      <label class="switch"><input type="checkbox" id="stAppr" ${r.requireApproval ? 'checked' : ''}> لازم أوافق على كل حجز</label>
      <label class="f">مهلة الموافقة (من دقيقة لحد 24 ساعة)</label>
      <div class="row"><input type="number" id="stTo" min="1" max="${unitH ? 24 : 1440}" value="${unitH ? tm / 60 : tm}" class="grow" style="width:auto">
      <select id="stUnit" style="width:auto"><option value="1" ${unitH ? '' : 'selected'}>دقيقة</option><option value="60" ${unitH ? 'selected' : ''}>ساعة</option></select></div>
      <div class="row"><div class="grow"><label class="f" for="stM">ميعاد الصبح</label><input type="time" id="stM" value="${r.times.m}"></div>
      <div class="grow"><label class="f" for="stE">ميعاد الرجوع</label><input type="time" id="stE" value="${r.times.e}"></div></div>
      <h2 style="margin-top:16px">التجربة</h2>
      <label class="switch"><input type="checkbox" id="stSim" ${sim.on ? 'checked' : ''}> محاكاة حركة العربية (من غير GPS)</label>
      <label class="f" for="stX">سرعة المحاكاة</label>
      <select id="stX"><option value="1" ${sim.x == 1 ? 'selected' : ''}>عادية (60 كم/س)</option><option value="5" ${sim.x == 5 ? 'selected' : ''}>أسرع 5 مرات</option><option value="20" ${sim.x == 20 ? 'selected' : ''}>أسرع 20 مرة</option></select>
      <button class="btn block" style="margin-top:8px" id="stVoice">🔊 جرّب التنبيه الصوتي</button>`
    : `<label class="f" for="stName">اسمك</label><input type="text" id="stName" value="${esc(lsGet('pp:name', ''))}">`;
  const b = openSheet(`<h2>الإعدادات</h2>
    <p class="muted">انت دلوقتي: <b>${S.role === 'd' ? 'السواق' : 'راكب'}</b></p>
    <button class="btn block" id="stSwitch">التبديل لـ${S.role === 'd' ? 'راكب' : 'سواق'}</button>
    <button class="btn block" style="margin-top:8px" id="stNotif">🔔 تفعيل الإشعارات</button>
    ${driver}
    <div class="row" style="margin-top:16px"><button class="btn primary grow" id="stSave">حفظ</button><button class="btn grow" id="stClose">قفل</button></div>
    <p class="muted" style="margin-top:12px">${isFirebase ? 'متصل بـ Firebase' : 'الوضع المحلي: البيانات على الجهاز ده بس'}</p>`);
  $('#stClose', b).onclick = closeSheet;
  $('#stSwitch', b).onclick = () => { closeSheet(); setRole(S.role === 'd' ? 'p' : 'd'); };
  $('#stNotif', b).onclick = async () => toast((await askNotifyPermission()) ? 'الإشعارات شغالة' : 'الإشعارات مقفولة من المتصفح', false);
  $('#stVoice', b) && ($('#stVoice', b).onclick = () => speak('صنية هليوبوليس: ركوب 2، كرسي 4 و 5.'));
  $('#stSave', b).onclick = () => {
    if (S.role !== 'd') {
      lsSet('pp:name', $('#stName', b).value.trim());
      if ($('#pname')) $('#pname').value = lsGet('pp:name', '');
      closeSheet();
      return toast('اتحفظ');
    }
    const to = Math.round(Number($('#stTo', b).value) * Number($('#stUnit', b).value));
    if (!(to >= 1 && to <= 1440)) return toast('المهلة لازم تكون من دقيقة لحد 24 ساعة', true);
    const m = $('#stM', b).value, e = $('#stE', b).value;
    if (!m || !e) return toast('اكتب مواعيد الرحلات', true);
    const simN = { on: $('#stSim', b).checked, x: Number($('#stX', b).value) };
    const simChanged = simN.on !== sim.on || simN.x !== sim.x;
    lsSet('pp:sim', simN);
    act(() => store.update(ROUTE, (rr) => ({ ...rr, requireApproval: $('#stAppr', b).checked, timeoutMin: to, times: { m, e } })), 'اتحفظ').then(() => {
      closeSheet();
      if (simChanged && tracker.running) startTracking();
    });
  };
}

// ================= الأحداث =================
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, [data-trip]');
  if (!el) return;
  const d = el.dataset;
  if (el.id === 'btnSettings') return S.route && S.role && settingsSheet();
  if (d.role) return setRole(d.role);
  if (d.trip) return selectTrip(d.trip);
  if (S.role === 'p') {
    if (d.seat) {
      const n = +d.seat;
      if (el.classList.contains('taken')) return toast('الكرسي ده مش متاح');
      if (el.classList.contains('mine') || el.classList.contains('mine-pending')) return toast('ده كرسيك');
      if (S.pick.has(n)) S.pick.delete(n);
      else if (S.pick.size >= MAX_SEATS_PER_BOOKING) return toast(`أقصى عدد ${MAX_SEATS_PER_BOOKING} كراسي`, true);
      else S.pick.add(n);
      return renderPassenger();
    }
    if (el.id === 'btnBook') return book();
    if (d.cancel) return (async () => {
      if (!(await confirmSheet('تلغي الحجز ده؟', 'الغي الحجز'))) return;
      act(() => updateTrip((t) => { const b = t.bookings[d.cancel]; if (b) { b.status = 'cancelled'; b.by = 'passenger'; } return t; }), 'الحجز اتلغى');
    })();
  }
  if (S.role === 'd') {
    if (d.seat) {
      const n = +d.seat;
      const t = now();
      const dbl = S.lastTap.seat === n && t - S.lastTap.t < 450;
      S.lastTap = { seat: dbl ? null : n, t };
      S.selSeat = n;
      if (dbl) {
        const st = L.driverSeatState(S.trip, order(), n, t).state;
        if (st === 'free') setLock(n, true);
        else if (st === 'locked') setLock(n, false);
        else toast('الحجز الأونلاين بيتلغي من زرار "الغي الحجز" تحت');
      }
      return renderDriver();
    }
    if (d.lock) return setLock(+d.lock, true);
    if (d.unlock) return setLock(+d.unlock, false);
    if (d.approve) return setBookingStatus(d.approve, 'confirmed', 'اتوافق على الحجز');
    if (d.reject) return (async () => { if (await confirmSheet('ترفض طلب الحجز ده؟', 'ارفض')) setBookingStatus(d.reject, 'rejected', 'الطلب اترفض'); })();
    if (d.dcancel) return (async () => { if (await confirmSheet('تلغي الحجز ده؟ الراكب هيوصله إشعار.', 'الغي الحجز')) setBookingStatus(d.dcancel, 'cancelled', 'الحجز اتلغى'); })();
    if (el.id === 'btnStart') return startTrip();
    if (el.id === 'btnResume') return startTracking();
    if (el.id === 'btnEnd') return endTrip();
    if (el.id === 'btnReopen') return act(() => updateTrip((t) => ({ ...t, status: 'active' })), 'الرحلة اتفتحت تاني').then(startTracking);
    if (el.id === 'btnStops') return stopsSheet();
    if (el.id === 'btnBookSet') return settingsSheet();
  }
});
document.addEventListener('change', (e) => {
  const dir = S.tripId && L.parseTripId(S.tripId).dir;
  if (e.target.id === 'from') { S.from = e.target.value; lsSet('pp:from:' + dir, S.from); renderPassenger(); }
  if (e.target.id === 'to') { S.to = e.target.value; lsSet('pp:to:' + dir, S.to); renderPassenger(); }
});

// ================= التشغيل =================
function renderAll(rebuild = false) {
  if (rebuild) $('#app').innerHTML = '';
  if (!S.route) return;
  if (!S.role) return renderRolePick();
  $('#roleChip').textContent = S.role === 'd' ? 'سواق' : 'راكب';
  if (!S.tripId) return selectTrip(tripsList()[0].id);
  if (S.role === 'p') renderPassenger();
  else renderDriver();
}
function onTripChange() {
  passengerAlerts();
  driverAlerts();
  renderAll();
}

async function main() {
  document.title = APP_NAME;
  $('#appName').textContent = APP_NAME;
  if (!isFirebase) {
    $('#modeBanner').textContent = 'الوضع المحلي للتجربة: افتح تابين في نفس المتصفح، واحد سواق وواحد راكب.';
    $('#modeBanner').classList.remove('hidden');
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  try {
    S.uid = await store.init();
  } catch (e) {
    console.error(e);
    $('#app').innerHTML = `<div class="card"><h2>مقدرتش أتصل بالسيرفر</h2><p class="muted">اتأكد من الإنترنت ومن إعدادات Firebase في ملف config.js، وإن Anonymous sign-in متفعّل.</p><p class="muted" dir="ltr">${esc(e.message)}</p></div>`;
    return;
  }
  let first = true;
  store.watch(ROUTE, (r) => {
    if (!r) {
      store.update(ROUTE, (old) => old || { stops: DEFAULT_STOPS, ...DEFAULT_SETTINGS }).catch(console.error);
      return;
    }
    S.route = { ...DEFAULT_SETTINGS, ...r, times: { ...DEFAULT_SETTINGS.times, ...(r.times || {}) } };
    if (first) {
      first = false;
      const tracking = localStorage.getItem('pp:tracking');
      if (S.role === 'd' && tracking) selectTrip(tracking);
    }
    renderAll();
    if (tracker.running) tracker.setStops(order());
  });
  // تحديث دوري: المهلة، الوقت المتوقع، والإشعارات
  setInterval(() => {
    if (!S.trip) return;
    passengerAlerts();
    driverAlerts();
    if (S.role === 'p') { renderPassengerStatus(); if (!document.activeElement?.matches('input')) renderPassenger(); }
    else renderDriver();
  }, 15000);
  // كمّل التتبع لو الصفحة اتقفلت واتفتحت تاني والرحلة لسه شغالة
  setTimeout(() => {
    const id = localStorage.getItem('pp:tracking');
    if (S.role === 'd' && id && S.trip?.status === 'active' && S.tripId === id && !tracker.running) startTracking();
  }, 1500);
}
main();
