// تتبع موقع العربية: GPS حقيقي أو محاكاة بتمشي على النقط
import { haversine } from './logic.js';

export class Tracker {
  constructor({ onFix, onState, onError }) {
    Object.assign(this, { onFix, onState, onError });
    this.running = false;
    this.tripId = null;
    this.lastFix = null;
    this.sim = false;
    this.wake = null;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.running) this.keepAwake();
    });
  }

  start(tripId, stops, simCfg) {
    this.stop(false);
    this.running = true;
    this.tripId = tripId;
    this.stops = stops;
    this.sim = !!simCfg.on;
    this.keepAwake();
    if (this.sim) this.startSim(simCfg.x || 1);
    else this.startGps();
    this.onState();
  }

  stop(notify = true) {
    this.running = false;
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    clearInterval(this.simTimer);
    this.wake?.release?.().catch(() => {});
    this.wake = null;
    if (notify) this.onState();
  }

  setStops(stops) {
    this.stops = stops;
  }

  async keepAwake() {
    try {
      if ('wakeLock' in navigator && !this.wake) {
        this.wake = await navigator.wakeLock.request('screen');
        this.wake.addEventListener('release', () => (this.wake = null));
      }
    } catch {
      /* المتصفح ممكن يرفض لو الصفحة مش ظاهرة */
    }
  }

  startGps() {
    if (!navigator.geolocation) return this.onError('الموبايل ده مش بيدعم تحديد الموقع');
    this.watchId = navigator.geolocation.watchPosition(
      (p) => {
        const c = p.coords;
        const fix = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, speed: c.speed, ts: p.timestamp };
        // لو الموبايل مبيدّيش سرعة، نحسبها من آخر موقعين
        if ((fix.speed == null || isNaN(fix.speed)) && this.lastFix) {
          const dt = (fix.ts - this.lastFix.ts) / 1000;
          fix.speed = dt > 0 ? haversine(this.lastFix, fix) / dt : 0;
        }
        this.lastFix = fix;
        this.onFix(fix);
      },
      (err) => {
        const m = { 1: 'لازم تسمح للتطبيق يعرف موقعك عشان التتبع يشتغل', 2: 'مش قادر أحدد الموقع دلوقتي', 3: 'تحديد الموقع اتأخر، بحاول تاني' }[err.code];
        this.onError(m || 'مشكلة في تحديد الموقع');
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );
  }

  // المحاكاة: العربية بتمشي بسرعة 60 كم/س على الخط المستقيم بين النقط، وبتقف 10 ثواني في كل نقطة
  startSim(x) {
    const v = (60 / 3.6) * x;
    let seg = 0;
    let along = 0;
    let dwell = 10;
    const tick = () => {
      const st = this.stops;
      if (!st || st.length < 2) return;
      let a = st[seg];
      let b = st[seg + 1];
      let speed = v;
      if (dwell > 0) {
        dwell -= 1;
        speed = 0;
      } else if (b) {
        along += v;
        const len = haversine(a, b);
        if (along >= len) {
          seg += 1;
          along = 0;
          dwell = 10;
          a = st[seg];
          b = st[seg + 1];
        }
      }
      let lat = a.lat;
      let lng = a.lng;
      if (b && along > 0) {
        const f = along / haversine(a, b);
        lat = a.lat + (b.lat - a.lat) * f;
        lng = a.lng + (b.lng - a.lng) * f;
      }
      if (!b) speed = 0;
      const fix = { lat, lng, acc: 5, speed, ts: Date.now() };
      this.lastFix = fix;
      this.onFix(fix);
    };
    tick();
    this.simTimer = setInterval(tick, 1000);
  }
}
