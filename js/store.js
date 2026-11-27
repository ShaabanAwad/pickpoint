// طبقة البيانات: Firebase (Firestore) أو تخزين محلي للتجربة على جهاز واحد.
// الواجهة واحدة في الحالتين:
//   init() -> uid
//   watch(path, cb) -> unsubscribe     (cb بياخد الداتا أو null)
//   get(path) -> data | null
//   update(path, fn)                    (transaction: fn(old) ترجع الداتا الجديدة أو ترمي Error)
//   merge(path, fields)                 (تحديث سريع لحقول من غير transaction، زي موقع العربية)
import { FIREBASE_CONFIG } from './config.js';

export const isFirebase = !!(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);

const clone = (o) => (o == null ? null : JSON.parse(JSON.stringify(o)));

// ---------------- Local store ----------------
function localStore() {
  const P = 'pp:doc:';
  const subs = new Map(); // path -> Set(cb)
  const read = (path) => {
    try {
      const v = localStorage.getItem(P + path);
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  };
  const emit = (path) => {
    const d = read(path);
    (subs.get(path) || []).forEach((cb) => cb(clone(d)));
  };
  const write = (path, data) => {
    localStorage.setItem(P + path, JSON.stringify(data));
    emit(path);
  };
  window.addEventListener('storage', (e) => {
    if (e.key && e.key.startsWith(P)) emit(e.key.slice(P.length));
  });
  // كل تاب ليه مستخدم مختلف، عشان تجربة السواق والراكب على نفس المتصفح
  let uid = sessionStorage.getItem('pp:uid');
  if (!uid) {
    uid = 'u' + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('pp:uid', uid);
  }
  return {
    kind: 'local',
    async init() {
      return uid;
    },
    watch(path, cb) {
      if (!subs.has(path)) subs.set(path, new Set());
      subs.get(path).add(cb);
      cb(clone(read(path)));
      return () => subs.get(path).delete(cb);
    },
    async get(path) {
      return clone(read(path));
    },
    async update(path, fn) {
      const next = fn(clone(read(path)));
      write(path, next);
      return clone(next);
    },
    async merge(path, fields) {
      write(path, { ...(read(path) || {}), ...fields });
    },
  };
}

// ---------------- Firebase store ----------------
function firebaseStore() {
  const V = '10.12.2';
  let fs, db, uid;
  const ref = (path) => fs.doc(db, ...path.split('/'));
  return {
    kind: 'firebase',
    async init() {
      const appM = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
      const authM = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
      fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
      const app = appM.initializeApp(FIREBASE_CONFIG);
      db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
      });
      const auth = authM.getAuth(app);
      const cred = await authM.signInAnonymously(auth);
      uid = cred.user.uid;
      return uid;
    },
    watch(path, cb) {
      return fs.onSnapshot(
        ref(path),
        (s) => cb(s.exists() ? s.data() : null),
        (err) => console.error('watch', path, err)
      );
    },
    async get(path) {
      const s = await fs.getDoc(ref(path));
      return s.exists() ? s.data() : null;
    },
    async update(path, fn) {
      const r = ref(path);
      return fs.runTransaction(db, async (tx) => {
        const s = await tx.get(r);
        const next = clone(fn(s.exists() ? clone(s.data()) : null));
        tx.set(r, next);
        return next;
      });
    },
    async merge(path, fields) {
      await fs.setDoc(ref(path), fields, { merge: true });
    },
  };
}

export const store = isFirebase ? firebaseStore() : localStore();
