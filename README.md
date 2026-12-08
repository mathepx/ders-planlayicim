# DersPlan – Ders Dağıtım Programı

Ücretsiz, kurulum gerektirmeyen, **her işletim sisteminde tarayıcıda çalışan** okul ders programı hazırlama aracı.
Windows, macOS, Linux, Pardus, Chromebook'ta aynı şekilde çalışır. İnternet gerekmez; veriler yalnızca bu bilgisayarda saklanır.

## Çalıştırma
`index.html` dosyasına çift tıklayın (Chrome, Edge veya Firefox). Hepsi bu.
Başka bilgisayara taşımak için klasörü kopyalayın; verileri **Yedekle** ile `.json` olarak alıp diğer bilgisayarda **Aç…** ile açın.

## Kullanım sırası
0. **Dosyadan Aktar** *(isteğe bağlı)* – elinizdeki programı (PDF, Excel, fotoğraf) okutun; öğretmen, ders, sınıf, atama ve mevcut yerleşim tek seferde gelir
1. **Okul & Kısıtlar** – gün sayısı, günlük ders saati, ders saatleri, tercihlerin önem derecesi
2. **Dersler / Öğretmenler / Sınıflar / Derslikler** – uygunluk tablosunda kapalı saatleri işaretleyin (sürükleyerek boyanır).
   **Toplu ekle** ile liste yapıştırın (öğretmen: `Ad Soyad ; Branş ; günlük en fazla`, sınıf aralığı: `9-A..F`).
   Bir sınıfın atamaları **"Atamaları başka sınıflara kopyala"** ile aynı seviyedeki şubelere tek tıkla çoğaltılır.
3. **Ders Atamaları** – tek tek ya da Excel'den kopyala-yapıştır (`Sınıf | Ders | Öğretmen | Saat | Dağılım | Grup | Derslik`)
4. **Programı Oluştur** – ön kontrol hataları gösterir, sonra 10 sn – 5 dk arası çözüm
5. **Program** – sürükle-bırak ile düzeltin, önemli dersleri kilitleyin, "Mevcut programı iyileştir" ile yeniden çözün
6. **Yazdır / Aktar** – sınıf ve öğretmen programları (tebliğ-tebellüğ imzalı), çarşaf liste, Excel, PDF

## Dosyadan içe aktarma
"Dosyadan Aktar" sekmesine dosyaları sürükleyin (birden çok dosya olabilir). Hepsi bilgisayarda okunur, internete gönderilmez.

| Dosya | Nasıl okunur |
|---|---|
| Excel (.xlsx .xls .ods .csv) | Her sayfa ayrı okunur; birleştirilmiş hücreler açılır |
| PDF | Metin konumlarından tablo kurulur; taranmış sayfada otomatik OCR |
| Fotoğraf / tarama (.jpg .png) | Türkçe OCR (Tesseract) + tablo çizgisi tespiti; yazım hataları benzer adlarla düzeltilir |

Tanınan düzenler: **sınıf programı** (günler üstte veya solda, hücrede "Ders↵Öğretmen"; alttaki "Ders–Saat–Öğretmen" dağılım tablosu
da kullanılır), **öğretmen programı** (hücrede 9-A / 9/A / 9A ve ders), **çarşaf liste**, **"Sınıf | Ders | Öğretmen | Saat" listesi**.
Sınıf ve öğretmen programları birlikte verilirse kısa adlar ("Ayşe") tam adlarla eşleştirilir; aynı saatte aynı öğretmenle derste
olan sınıflar birleştirilmiş ders, aynı hücrede iki ders grup dersi olur; ardışık saatlerden blok dağılımı (2+2+1) çıkar.
Gözden geçirme ekranında adlar düzeltilebilir (iki yazımı aynı yapınca birleşir), öğretmeni yazmayan dersler tamamlanabilir,
dosyadaki öğretmen çakışmaları listelenir. Ardından "Mevcut verilere ekle" veya "yerine koy" ile uygulanır; yerleşimler isteğe göre kilitlenir.

## aSc ve FET ile karşılaştırma
(Genel bilgilere dayanır; sürümden sürüme değişebilir.)

| | aSc Timetables | FET (ücretsiz) | **DersPlan** |
|---|---|---|---|
| Ücret | Lisans ücretli | Ücretsiz | **Ücretsiz** |
| Platform | Windows | Win/Mac/Linux (kurulum) | **Her tarayıcı, kurulumsuz, internetsiz** |
| Otomatik dağıtım | Var | Var (ayarı zor) | **Var – iki aşamalı çözücü** |
| Çözmeden önce hata analizi | Zayıf | Kısmen | **Ayrıntılı ön kontrol** (hangi öğretmen/sınıf neden sığmıyor) |
| Sürükle-bırak düzenleme | Var | Yok | **Var – uygun/çakışmalı hücreler renkli** |
| Kilitleyip yeniden çözme | Var | Var | **Var** |
| Excel'den toplu giriş | Kısmen | Yok (CSV) | **Kopyala-yapıştır, eksik kayıtları kendisi açar** |
| Eski programı PDF / fotoğraftan alma | Yok | Yok | **Var (Excel, PDF, OCR; çevrimdışı)** |
| Öğretmen tebliğ çıktısı | Şablonla | Yok | **Hazır (müdür/öğretmen imza alanlı)** |
| Arayüz | Karmaşık | Çok karmaşık | **Adım adım, Türkçe** |

## Desteklenen kurallar
**Zorunlu (her zaman sağlanır):** öğretmen/sınıf/derslik çakışmaz; kapalı saatlere ders konmaz; blok dersler aynı gün art arda;
bir dersin blokları farklı günlere dağılır; kilitli dersler sabit kalır; birleştirilmiş sınıflar ve çok öğretmenli dersler;
sınıfın gruplara bölünmesi (ör. Almanca/Fransızca grupları aynı saatte).

**Tercihler (önem derecesi ayarlanabilir):** sınıfta boş saat olmaması, sınıfların ilk saatte başlaması, günlük yük dengesi,
öğretmen boş saatinin (pencere) azaltılması, öğretmen günlük ders sınırı, öğretmen boş günü, zor derslerin sabaha konması.

## Çözücü nasıl çalışır?
1. **Yerleştirme (IFS – Iterative Forward Search):** en kısıtlı ders blokları önce yerleştirilir. Yer yoksa en az zararlı
   konum seçilir, oradaki blok yerinden çıkarılıp tekrar sıraya alınır; tabu listesi döngüye girmeyi önler.
2. **İyileştirme (benzetimli tavlama):** blok taşıma ve iki bloğu takas etme hamleleriyle tercih cezası düşürülür.
   Zorunlu kısıtlar bu aşamada asla bozulmaz.

Çözücü arka planda (Web Worker) çalışır, sayfa donmaz; "Durdur" o ana kadarki en iyi sonucu alır.
Kararlılık ve verim için: işlemci çekirdeği sayısına göre **en fazla 4 paralel arama** farklı tohumlarla yürür ve en iyisi alınır;
sık yerinden çıkarılan dersler öne alınır (çakışma istatistiği); ilerleme durunca en iyi duruma dönülüp sarsılır; tavlama yakınsayınca
erken biter; sonda boşta kalan bloklar için onarım yapılır ve sonuç **zorunlu kısıtlara karşı bağımsız doğrulanır** (bozuk yerleşim asla kaydedilmez).
Deneme: 10 şube / 22 öğretmen / 186 blok → tümü 0,2 sn'de yerleşir, sınıf ve öğretmen boş saati 0.
30 şube / 66 öğretmen / 558 blok → tümü yerleşir.

## Dosyalar
- `index.html` – giriş sayfası
- `js/solver.js` – çözücü (tarayıcıdan bağımsız)
- `js/model.js` – veri modeli, ön kontrol, Excel içe aktarma, örnek okul
- `js/app.js` – arayüz
- `js/output.js` – yazdırma, Excel, CSV, yedek
- `js/importer.js` – dosyadan içe aktarma (tablo tanıma, hücre çözümleme, eşleştirme)
- `lib/` – çevrimdışı kütüphaneler: SheetJS, PDF.js, Tesseract OCR + Türkçe dil verisi (yalnız gerektiğinde yüklenir; lisanslar `lib/LISANSLAR.txt`)
- `css/style.css` – görünüm ve yazdırma düzeni
- `test/test.js` – `node test/test.js`: çözücü (zorunlu kısıt doğrulaması, 30 şube) ve içe aktarma gidiş-dönüş testleri

## Sonraki adımlar için fikirler
Öğretmen "tercih edilmeyen saat" (yumuşak uygunluk), nöbet çizelgesi, aSc/FET dosyalarından içe aktarma,
ders/öğretmen bazında "art arda en fazla N saat" kuralı, ikili öğretim için hazır şablon.
