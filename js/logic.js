// منطق التطبيق (من غير واجهة): الرحلات، الكراسي، الحجوزات، والمسافات.
// كل الدوال هنا pure عشان تتختبر لوحدها.
import { GEO, MAX_SEATS_PER_BOOKING, SEAT_LAYOUT } from './config.js';

export const ALL_SEATS = SEAT_LAYOUT.flatMap((r) => r.cells).filter((c) => typeof c === 'number');

// ---------------- الوقت والرحلات ----------------
const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const tripId = (date, dir) => `${date}_${dir}`;
export const parseTripId = (id) => {
  const [date, dir] = id.split('_');
  return { date, dir };
};
export const DIR_LABEL = { m: 'الصبح', e: 'الرجوع' };

export function departureTime(date, dir, settings) {
  const [h, m] = (settings.times[dir] || '00:00').split(':').map(Number);
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0);
}

// الرحلات الجاية اللي ينفع تتحجز (رحلة بتفضل ظاهرة لحد 3 ساعات بعد ميعادها)
export function upcomingTrips(now, settings, count = 3) {
  const out = [];
  for (let day = 0; day < 4 && out.length < count; day++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day);
    const date = dateKey(d);
    for (const dir of ['m', 'e']) {
      const dep = departureTime(date, dir, settings);
      if (dep.getTime() + 3 * 3600e3 > now.getTime() && out.length < count) {
        out.push({ id: tripId(date, dir), date, dir, dep });
      }
    }
  }
  return out;
}

export function tripLabel(t, now) {
  const today = dateKey(now);
  const tmr = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const day =
    t.date === today ? 'النهارده' : t.date === tmr ? 'بكرة' : t.dep.toLocaleDateString('ar-EG', { weekday: 'long' });
  return `${day} ${DIR_LABEL[t.dir]} ${fmtTime(t.dep)}`;
}

export function fmtTime(d) {
  let h = d.getHours();
  const m = pad(d.getMinutes());
  const suf = h < 12 ? 'ص' : 'م';
  h = h % 12 || 12;
  return `${h}:${m} ${suf}`;
}

// ---------------- النقط والترتيب ----------------
export const tripStops = (stops, dir) => (dir === 'e' ? [...stops].reverse() : [...stops]);

export const emptyTrip = (id) => {
  const { date, dir } = parseTripId(id);
  return { date, dir, status: 'scheduled', locks: {}, bookings: {}, pos: null, lastStop: null };
};

// ترتيب آخر نقطة العربية وصلتها في الرحلة (-1 = لسه مبدأتش)
export function passedIdx(trip, order) {
  if (!trip || !trip.lastStop) return -1;
  return order.findIndex((s) => s.id === trip.lastStop);
}

// حالة الحجز الفعلية دلوقتي (الطلب المستني بينتهي بالمهلة أو لما العربية تعدّي نقطة الركوب)
export function effStatus(b, trip, order, now) {
  const fi = order.findIndex((s) => s.id === b.from);
  const ti = order.findIndex((s) => s.id === b.to);
  const p = passedIdx(trip, order);
  if (b.status === 'pending') {
    if (now > b.expiresAt) return 'expired';
    if (p >= fi && fi >= 0) return 'expired';
    if (trip.status === 'done') return 'expired';
  }
  if (b.status === 'confirmed' && ((p >= ti && ti >= 0) || trip.status === 'done')) return 'done';
  return b.status;
}

const isActive = (st) => st === 'pending' || st === 'confirmed';

// الحجوزات الشغالة مع ترتيب نقطة الركوب والنزول
export function activeBookings(trip, order, now) {
  if (!trip) return [];
  return Object.entries(trip.bookings || {})
    .map(([id, b]) => ({
      ...b,
      id,
      st: effStatus(b, trip, order, now),
      fi: order.findIndex((s) => s.id === b.from),
      ti: order.findIndex((s) => s.id === b.to),
    }))
    .filter((b) => isActive(b.st) && b.fi >= 0 && b.ti > b.fi);
}

const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

// هل الكرسي فاضي في الجزء من fi لـ ti؟
export function seatFree(trip, order, seat, fi, ti, now, ignoreUid = null) {
  if (trip && trip.locks && trip.locks[seat]) return false;
  return !activeBookings(trip, order, now).some(
    (b) => b.seats.includes(seat) && overlaps(fi, ti, b.fi, b.ti) && b.uid !== ignoreUid
  );
}

// حالة كل كرسي من ناحية الراكب للجزء اللي اختاره
export function passengerSeatState(trip, order, seat, fi, ti, uid, now) {
  const act = activeBookings(trip, order, now).filter(
    (b) => b.seats.includes(seat) && overlaps(fi, ti, b.fi, b.ti)
  );
  const mine = act.find((b) => b.uid === uid);
  if (mine) return mine.st === 'pending' ? 'mine-pending' : 'mine';
  if ((trip && trip.locks && trip.locks[seat]) || act.length) return 'taken';
  return 'free';
}

// حالة كل كرسي من ناحية السواق: المقفول، أو الحجز الحالي/الجاي عليه
export function driverSeatState(trip, order, seat, now) {
  if (trip && trip.locks && trip.locks[seat]) return { state: 'locked', bookings: [] };
  const p = passedIdx(trip, order);
  const list = activeBookings(trip, order, now)
    .filter((b) => b.seats.includes(seat) && b.ti > p)
    .sort((a, b) => a.fi - b.fi);
  if (!list.length) return { state: 'free', bookings: [] };
  // الحجز اللي راكب دلوقتي، وإلا أقرب حجز جاي
  const cur = list.find((b) => b.fi <= p && p < b.ti) || list[0];
  return { state: cur.st === 'pending' ? 'pending' : 'online', current: cur, bookings: list };
}

// ---------------- إنشاء الحجز ----------------
export function makeBooking(trip, order, req, settings, now) {
  const t = trip || emptyTrip(req.tripId);
  if (t.status === 'done') throw new Error('الرحلة دي خلصت');
  const name = (req.name || '').trim();
  if (!name) throw new Error('اكتب اسمك الأول');
  const fi = order.findIndex((s) => s.id === req.from);
  const ti = order.findIndex((s) => s.id === req.to);
  if (fi < 0 || ti < 0) throw new Error('اختار نقطة الركوب والنزول');
  if (ti <= fi) throw new Error('نقطة النزول لازم تكون بعد نقطة الركوب');
  if (passedIdx(t, order) >= fi) throw new Error('العربية عدّت نقطة الركوب دي خلاص');
  const seats = [...new Set(req.seats)].sort((a, b) => a - b);
  if (!seats.length) throw new Error('اختار كرسي الأول');
  if (seats.length > MAX_SEATS_PER_BOOKING) throw new Error(`أقصى عدد ${MAX_SEATS_PER_BOOKING} كراسي في الحجز`);
  for (const s of seats) {
    if (!ALL_SEATS.includes(s)) throw new Error('كرسي غلط');
    if (!seatFree(t, order, s, fi, ti, now)) throw new Error(`كرسي ${s} اتحجز من شوية، اختار غيره`);
  }
  const id = 'b' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  const timeout = Math.min(1440, Math.max(1, Number(settings.timeoutMin) || 10));
  t.bookings = t.bookings || {};
  t.bookings[id] = {
    uid: req.uid,
    name,
    phone: (req.phone || '').trim(),
    seats,
    from: req.from,
    to: req.to,
    status: settings.requireApproval ? 'pending' : 'confirmed',
    createdAt: now,
    expiresAt: now + timeout * 60000,
  };
  return { trip: t, id };
}

// ---------------- المسافات والوقت المتوقع ----------------
export function haversine(a, b) {
  const R = 6371000;
  const toR = (x) => (x * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// المسافة التقريبية على الطريق من مكان العربية لحد نقطة معينة في الرحلة
export function distanceToStop(pos, order, p, target) {
  if (target <= p) return 0;
  let d = haversine(pos, order[p + 1]);
  for (let i = p + 1; i < target; i++) d += haversine(order[i], order[i + 1]);
  return d * GEO.roadFactor;
}

export function etaMinutes(distM, speedMs) {
  const v = speedMs && speedMs > 3 ? speedMs : GEO.fallbackSpeedKmh / 3.6;
  return distM / v / 60;
}

// مكان أنسب لإضافة نقطة جديدة على الخط (أقل زيادة في طول الطريق)
export function insertIndex(stops, p) {
  if (stops.length === 0) return 0;
  let best = 0;
  let bestCost = haversine(p, stops[0]);
  for (let i = 1; i < stops.length; i++) {
    const c = haversine(stops[i - 1], p) + haversine(p, stops[i]) - haversine(stops[i - 1], stops[i]);
    if (c < bestCost) {
      bestCost = c;
      best = i;
    }
  }
  const end = haversine(stops[stops.length - 1], p);
  if (end < bestCost) best = stops.length;
  return best;
}

export const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} كم` : `${Math.round(m / 10) * 10} متر`);
export const fmtMin = (min) =>
  min < 1 ? 'أقل من دقيقة' : min < 60 ? `${Math.round(min)} دقيقة` : `${Math.floor(min / 60)} ساعة و${Math.round(min % 60)} دقيقة`;
