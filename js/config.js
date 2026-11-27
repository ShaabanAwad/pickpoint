// =============================================================
//  إعدادات التطبيق — ده الملف الوحيد اللي محتاج تعدّله
// =============================================================

// اسم التطبيق اللي بيظهر فوق (غيّره زي ما تحب)
export const APP_NAME = 'PickPoint';

// بيانات مشروع Firebase (من Firebase Console > Project settings > Your apps > Web app)
// لو سبتها فاضية، التطبيق هيشتغل في "الوضع المحلي": البيانات بتتحفظ في المتصفح بس،
// وينفع تجرّب بيه على اللاب بتابين (واحد سواق وواحد راكب) من غير إنترنت.
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCE4ugtemwxMDT6I2AT2XkSXYBNMUNCdlo",
  authDomain: "pickpoint-1c66c.firebaseapp.com",
  projectId: "pickpoint-1c66c",
  storageBucket: "pickpoint-1c66c.firebasestorage.app",
  messagingSenderId: "757868898698",
  appId: "1:757868898698:web:018cdd6bd56be3b2014073",
  measurementId: "G-HF013PSPR3"
};

// رقم سري بسيط لوضع السواق (اتركه '' لو مش عايز رقم سري)
// ملاحظة: ده حماية بسيطة للتجربة بس، مش حماية حقيقية.
export const DRIVER_PIN = '';

// تخطيط الكراسي: ميكروباص سقف عالي 15 راكب
// D = السواق، G = طرقة، والأرقام = الكراسي
export const SEAT_LAYOUT = [
  { cells: ['D', 1, 2] },
  { cells: [3, 4, 5], gapBefore: true },
  { cells: [6, 7, 'G', 8], kind: 'aisle' },
  { cells: [9, 10, 'G', 11], kind: 'aisle' },
  { cells: [12, 13, 14, 15], kind: 'back' },
];

// أقصى عدد كراسي في الحجز الواحد
export const MAX_SEATS_PER_BOOKING = 3;

// النقط الثابتة الافتراضية بترتيب رحلة الصبح (الشروق ← PhotonX)
// رحلة الرجوع بتمشي بنفس النقط بالعكس.
export const DEFAULT_STOPS = [
  { id: 's100', name: 'الشروق – ميدان الـ 100', lat: 30.167195, lng: 31.652792 },
  { id: 'helio', name: 'صنية هليوبوليس – طريق جنيفة', lat: 30.181767, lng: 31.650145 },
  { id: 'awsati', name: 'تقاطع الأوسطي', lat: 30.178913, lng: 31.588444 },
  { id: 'obour', name: 'محطة القطار الكهربائي – العبور', lat: 30.17342, lng: 31.554495 },
  { id: 'photonx', name: 'PhotonX – بنها', lat: 30.452362, lng: 31.195242 },
];

export const DEFAULT_SETTINGS = {
  times: { m: '06:30', e: '15:30' }, // ميعاد التحرك: الصبح والرجوع
  requireApproval: false, // لازم السواق يوافق على الحجز؟
  timeoutMin: 10, // مهلة موافقة السواق بالدقايق (1 لحد 1440)
};

// ضبط الـ GPS والتنبيهات
export const GEO = {
  arriveRadiusM: 120, // العربية تعتبر وصلت النقطة لو دخلت في الدايرة دي
  driverAlertM: 400, // تنبيه السواق الصوتي قبل النقطة بالمسافة دي
  passengerAlertsMin: [10, 5, 3], // إشعارات الراكب: العربية على بعد كام دقيقة
  roadFactor: 1.3, // الطريق الفعلي أطول من الخط المستقيم بالنسبة دي تقريبًا
  fallbackSpeedKmh: 45, // سرعة افتراضية لحساب الوقت لما العربية واقفة
  posWriteMs: 4000, // كل قد إيه موقع العربية يتبعت للسيرفر
  staleMin: 2, // بعد كام دقيقة نعتبر موقع العربية قديم
};
