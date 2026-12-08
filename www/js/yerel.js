// Android uygulaması (Capacitor) köprüsü. Tarayıcıda hiçbir şey yapmaz.
// - İndir (Yedekle, Excel, CSV): dosya önbelleğe yazılır, Android paylaş menüsü açılır (Drive, WhatsApp, Dosyalar'a kaydet …)
// - Yazdır: Android yazdırma servisi (yazıcı ya da "PDF olarak kaydet"); A4 yatay
// - Geri tuşu: açık pencereyi kapatır, yoksa uygulamadan çıkar
(() => {
'use strict';
const C = window.Capacitor;
if (!C?.isNativePlatform?.()) return;
const P = C.Plugins;
document.documentElement.classList.add('yerel');
const bildir = m => App.toast(m);

// ---------- Dosya yazma ve paylaşma ----------
const base64 = blob => new Promise((ok, hata) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = hata; r.readAsDataURL(blob); });
Output.download = async (name, data, type) => {
  try {
    const { uri } = await P.Filesystem.writeFile({ path: `paylas/${name}`, data: await base64(new Blob([data], { type })), directory: 'CACHE', recursive: true });
    await P.Share.share({ title: name, files: [uri], dialogTitle: 'Kaydet ya da paylaş' });
  } catch (e) { if (!/cancel/i.test(e?.message || '')) bildir('Dosya kaydedilemedi.'); }
};

// ---------- Yazdırma ----------
window.print = () => {
  const ad = 'Ders Programı ' + (Model.state?.school?.name || '');
  P.Yazdir.yazdir({ ad: ad.trim(), yatay: true }).catch(() => bildir('Yazdırma başlatılamadı.'));
};

// ---------- Geri tuşu ----------
P.App.addListener('backButton', () => {
  const pencere = [...document.querySelectorAll('.modal-bg')].pop();
  if (pencere) return pencere.remove();
  P.App.exitApp();
});
})();
