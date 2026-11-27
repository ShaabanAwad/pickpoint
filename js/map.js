// الخريطة (Leaflet + OpenStreetMap)
const LL = () => window.L;

function base(el) {
  if (!LL()) {
    el.innerHTML = '<p style="padding:12px;text-align:center">الخريطة مش متاحة دلوقتي (اتأكد من الإنترنت)</p>';
    return null;
  }
  const map = LL().map(el, { zoomControl: false, attributionControl: true });
  LL()
    .tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    })
    .addTo(map);
  map.setView([30.2, 31.45], 10);
  return map;
}

const busIcon = () =>
  LL().divIcon({
    className: '',
    html: '<div style="font-size:26px;line-height:1;filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))">🚐</div>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });

export function createMap(el) {
  const map = base(el);
  if (!map) return null;
  const st = { map, stopsLayer: LL().layerGroup().addTo(map), bus: null, fitted: false, key: '', userMoved: false };
  map.on('dragstart', () => (st.userMoved = true));
  // زرار يرجّع الخريطة على العربية
  const C = LL().Control.extend({
    onAdd() {
      const b = LL().DomUtil.create('button', 'btn');
      b.textContent = 'العربية فين؟';
      b.style.minHeight = '36px';
      LL().DomEvent.on(b, 'click', (e) => {
        LL().DomEvent.stop(e);
        st.userMoved = false;
        if (st.bus) map.setView(st.bus.getLatLng(), 14);
      });
      return b;
    },
  });
  new C({ position: 'topleft' }).addTo(map);
  return st;
}

export function drawRoute(st, order, trip, highlightIdx = -1, follow = false) {
  if (!st) return;
  const key = order.map((s) => s.id + s.lat + s.lng).join('|') + ':' + highlightIdx;
  if (key !== st.key) {
    st.key = key;
    st.stopsLayer.clearLayers();
    const pts = order.map((s) => [s.lat, s.lng]);
    LL().polyline(pts, { color: '#0f5c4d', weight: 3, opacity: 0.6, dashArray: '6 6' }).addTo(st.stopsLayer);
    order.forEach((s, i) => {
      const hi = i === highlightIdx;
      LL()
        .circleMarker([s.lat, s.lng], {
          radius: hi ? 9 : 6,
          color: hi ? '#3a7fd0' : '#0f5c4d',
          fillColor: hi ? '#3a7fd0' : '#fff',
          fillOpacity: 1,
          weight: 3,
        })
        .bindTooltip(s.name, { direction: 'top', permanent: hi })
        .addTo(st.stopsLayer);
    });
    if (!st.fitted && pts.length) {
      st.map.fitBounds(pts, { padding: [24, 24] });
      st.fitted = true;
    }
  }
  const pos = trip && trip.status === 'active' && trip.pos;
  if (pos) {
    if (!st.bus) st.bus = LL().marker([pos.lat, pos.lng], { icon: busIcon(), zIndexOffset: 1000 }).addTo(st.map);
    else st.bus.setLatLng([pos.lat, pos.lng]);
    if (follow && !st.userMoved) st.map.panTo([pos.lat, pos.lng]);
  } else if (st.bus) {
    st.bus.remove();
    st.bus = null;
  }
  setTimeout(() => st.map.invalidateSize(), 0);
}

// خريطة لاختيار مكان نقطة جديدة
export function createPickMap(el, stops, onPick) {
  const map = base(el);
  if (!map) return { setPoint() {} };
  const pts = stops.map((s) => [s.lat, s.lng]);
  stops.forEach((s) => LL().circleMarker([s.lat, s.lng], { radius: 5, color: '#0f5c4d' }).bindTooltip(s.name).addTo(map));
  if (pts.length) map.fitBounds(pts, { padding: [20, 20] });
  let m = null;
  const setPoint = (ll) => {
    if (!m) m = LL().marker([ll.lat, ll.lng]).addTo(map);
    else m.setLatLng([ll.lat, ll.lng]);
    map.setView([ll.lat, ll.lng], Math.max(map.getZoom(), 15));
  };
  map.on('click', (e) => {
    setPoint(e.latlng);
    onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
  });
  setTimeout(() => map.invalidateSize(), 50);
  return { setPoint };
}
