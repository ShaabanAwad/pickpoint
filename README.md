# PickPoint — حجز كراسي الميكروباص من نقط على الطريق

نسخة تجربة (beta) على خط **الشروق ← PhotonX (بنها)**. ويب أبلكيشن (PWA) واحد بيشتغل للسواق والراكب.

## فيه إيه

**الراكب**
- يختار الرحلة (الصبح / الرجوع)، ونقطة الركوب والنزول.
- يختار لحد 3 كراسي من المتاحة على شكل العربية، ويكتب اسمه ورقم موبايله (اختياري).
- يشوف العربية على الخريطة، والوقت المتوقع لحد نقطته.
- توصله إشعارات لما العربية تبقى على بعد 10 و5 و3 دقايق، ولما توصل. وكمان لما السواق يوافق أو يرفض أو يلغي.

**السواق**
- يبدأ الرحلة، والتتبع بالـ GPS بيشتغل لوحده. الشاشة بتفضل منورة.
- الوصول للنقط بيتسجّل أوتوماتيك، والكراسي بتفضى بعد نقطة نزول أصحابها.
- تنبيه **صوتي** قبل كل نقطة بحوالي 400 متر بعدد الركاب وأرقام كراسيهم.
- يفرّق بين الكراسي المحجوزة أونلاين والكراسي اللي قفلها بنفسه.
- **دبل كليك** على كرسي متاح يقفله، وعلى كرسي مقفول يفتحه.
- يوافق أو يرفض الطلبات (لو مفعّل الموافقة)، ويلغي حجز بتأكيد. ومهلة الموافقة من دقيقة لحد 24 ساعة.
- يضيف أو يعدّل أو يمسح نقط الخط. النقطة الجديدة بتترتب لوحدها في مكانها.
- يغيّر مواعيد الرحلات.
- **وضع محاكاة** يحرّك العربية على الخط من غير GPS، عشان تجرب من البيت.

## 1) جرّبه على اللاب الأول (من غير Firebase)

لو بيانات Firebase في `js/config.js` فاضية، التطبيق بيشتغل في **الوضع المحلي**.

```bash
cd pickpoint
python3 -m http.server 8000
```

افتح `http://localhost:8000` في **تابين**: واحد اختار فيه "سواق"، والتاني "راكب". احجز من الراكب وهتلاقي الحجز ظهر عند السواق.
من إعدادات السواق شغّل **محاكاة حركة العربية**، ودوس "ابدأ الرحلة"، وتابع الراكب.

> لازم تفتحه من سيرفر زي اللي فوق، مش بدبل كليك على `index.html`.

## 2) إعداد Firebase (مجاني)

1. ادخل [console.firebase.google.com](https://console.firebase.google.com) واعمل مشروع جديد. Google Analytics مش لازم.
2. **Build ← Authentication ← Get started ← Sign-in method**، وفعّل **Anonymous**.
3. **Build ← Firestore Database ← Create database**. اختار مكان قريب، زي `europe-west1`، وابدأ بـ **production mode**.
4. في Firestore افتح تبويب **Rules**، والصق محتوى ملف `firestore.rules`، ودوس **Publish**.
5. **Project settings (⚙) ← General ← Your apps**، ودوس على أيقونة الويب `</>`، وسجّل التطبيق. هيظهرلك `firebaseConfig`.
6. انسخ القيم دي في `FIREBASE_CONFIG` جوه `js/config.js`.
7. لو عايز رقم سري لوضع السواق، اكتبه في `DRIVER_PIN`.

## 3) الرفع على GitHub Pages

1. اعمل repo جديد على GitHub، زي `pickpoint`.
2. ارفع **محتوى** فولدر `pickpoint` كله على الـ repo. يعني `index.html` يبقى في أول الـ repo مش جوه فولدر.
   - من الموقع: **Add file ← Upload files**، واسحب الملفات والفولدرات.
   - أو من الترمينال:
     ```bash
     cd pickpoint
     git init && git add . && git commit -m "PickPoint beta"
     git branch -M main
     git remote add origin https://github.com/USERNAME/pickpoint.git
     git push -u origin main
     ```
3. في الـ repo: **Settings ← Pages ← Source: Deploy from a branch ← main / (root) ← Save**.
4. بعد دقيقة أو اتنين اللينك هيبقى `https://USERNAME.github.io/pickpoint/`.
5. في Firebase: **Authentication ← Settings ← Authorized domains ← Add domain** وضيف `USERNAME.github.io`.

## 4) على الموبايل

- افتح اللينك من **Chrome على Android**، ومن القائمة اختار **Add to Home screen / تثبيت التطبيق**.
- على الآيفون: من Safari دوس **Share ← Add to Home Screen**. الإشعارات على الآيفون بتشتغل بس بعد الخطوة دي.
- اسمح للتطبيق بـ **الموقع** (للسواق) و**الإشعارات** (للاتنين).
- **السواق**: الموبايل على حامل ومتوصل بالشاحن، والتطبيق مفتوح طول الرحلة. صفحة الويب مبتقدرش تبعت الموقع والشاشة مقفولة.

## حدود النسخة دي (معروفة)

- الإشعارات والتنبيهات بتشتغل والتطبيق **مفتوح**. عشان توصل والتطبيق مقفول، محتاجين Firebase Cloud Functions (خطة Blaze).
- الوقت المتوقع محسوب بالخط المستقيم بين النقط × 1.3، فهو تقريبي.
- القواعد في `firestore.rules` بسيطة للتجربة مع زمايلك. قبل أي إطلاق حقيقي لازم تتشدّد.
- الرقم السري للسواق حماية بسيطة جوه التطبيق، مش حماية حقيقية.

## تعديلات سريعة

كلها في `js/config.js`:

| عايز تغيّر | الإعداد |
|---|---|
| اسم التطبيق | `APP_NAME` (وكمان `manifest.webmanifest` و`<title>` في `index.html`) |
| شكل الكراسي | `SEAT_LAYOUT` |
| أقصى كراسي في الحجز | `MAX_SEATS_PER_BOOKING` |
| النقط الافتراضية | `DEFAULT_STOPS` (بتتستخدم أول مرة بس. بعد كده النقط بتتعدل من التطبيق) |
| مسافة التنبيه الصوتي / دايرة الوصول | `GEO.driverAlertM` / `GEO.arriveRadiusM` |
| توقيتات إشعارات الراكب | `GEO.passengerAlertsMin` |

## الملفات

```
index.html            الصفحة
css/style.css         الشكل
js/config.js          الإعدادات
js/app.js             الواجهة (راكب + سواق)
js/logic.js           منطق الحجز والكراسي والمسافات (من غير واجهة)
js/store.js           البيانات: Firebase أو تخزين محلي
js/tracker.js         GPS + المحاكاة
js/map.js             الخريطة (Leaflet + OpenStreetMap)
js/alerts.js          الصوت والإشعارات
sw.js                 Service worker (التثبيت + الإشعارات)
firestore.rules       قواعد Firestore
tests/logic.test.mjs  اختبارات المنطق: node tests/logic.test.mjs
```
