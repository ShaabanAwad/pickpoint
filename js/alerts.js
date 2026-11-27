// التنبيهات: صوت للسواق، وإشعارات للراكب
import { APP_NAME } from './config.js';

let voice = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices();
  voice = vs.find((v) => v.lang === 'ar-EG') || vs.find((v) => v.lang.startsWith('ar')) || null;
  return voice;
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = pickVoice;

// تنبيه صوتي (السواق مش محتاج يبص على الموبايل)
export function speak(text) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text || ' ');
  u.lang = 'ar-EG';
  if (voice || pickVoice()) u.voice = voice;
  u.rate = 0.95;
  if (!text) u.volume = 0; // أول مرة بضغطة من المستخدم عشان المتصفح يسمح بالصوت بعد كده
  speechSynthesis.speak(u);
}

export async function askNotifyPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

// إشعار: جوه التطبيق دايمًا، وإشعار نظام لو مسموح
export async function notify(title, body = '') {
  const { toast } = await import('./app.js');
  toast(body ? `${title} — ${body}` : title);
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'ar', dir: 'rtl', tag: APP_NAME + title });
    else new Notification(title, { body });
  } catch (e) {
    console.warn('notify', e);
  }
}
