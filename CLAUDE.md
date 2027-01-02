# Lens — proje notu (Claude için)

MME'nin telefonunda (Xiaomi 14, HyperOS, Chrome) kullandığı İngilizce öğrenme PWA'sı. X/Chrome/Reddit'te gördüğü kelime ve
kalıpları yakalar, Gemini ile Türkçe kart yapar, web yazılarını sade okuyucuda okutur. Yanında küçük bir Android yardımcı
uygulaması var: **Lens Seçim** (paylaş menüsü, sayfa getirme).

- Canlı: https://mmahsumektiren-stack.github.io/lens/ (GitHub Pages, `main` dalının kökü)
- Test kopyası: …/lens/dev/ (`dev` dalı, workflow `main/dev/` klasörüne yazar)

## Çalışma kuralları (MME'nin istekleri — uy)

- **Dil:** Türkçe konuş. Kısa, pratik cevap; adım adım anlatma, sonucu söyle.
- **Yükleme:** Varsayılan, değişikliği **doğrudan canlıya** almak: `dev`'de commit → `dev` push → `main`'e `--no-ff` merge → `main` push →
  `dev`'i `origin/main` ile hizala ve push. "teste yükle" derse yalnız `dev`'e push (Lens Test'e gider).
- **"Önce göster / onaylayınca yükle" derse:** değişikliği yap, test et, Playwright ekran görüntüsünü gönder, **push etme**
  (dev'e de etme — dev de Lens Test'i günceller). "Yükle/ok" deyince canlıya al.
- Her yayından önce: `python3 tools/bump.py` (sürüm numarası; yoksa telefon eski dosyaları kullanır) ve testler.
- **Testler (token tasarrufu — MME'nin isteği):** küçük işte (yazı, renk, tek ekrandaki düzeltme) yalnız ilgili testler:
  `python3 tests/run_all.py <ad> …` (dokunduğun ekranın/dosyanın testleri + yeni eklediğin test). Ortak koda (`app.js` depolama/
  açılış, `reader.js` Oxford/eşleştirme, `cardIndex`, script sırası, `sw.js`, `index.html`) dokunan büyük değişiklikte hepsi:
  `python3 tests/run_all.py`. Yalnız not/doküman değiştiyse test gerekmez. Kullanıcıya test sonucunu yazma; yalnız bir şey bozulursa söyle.
- **Derleme kontrolü (sade):** yayından sonra tek kez bak: `gh api repos/mmahsumektiren-stack/lens/commits/main/check-runs` →
  `deploy: success`. Bitmemişse bekleme/döngü kurma; "birkaç dakika içinde gelir" de. Yalnız `failure` görürsen ilgilen
  ("cancelled" genelde sonraki commit'in (dev-preview) onu geçtiği anlamına gelir).
- Kullanıcıya her yayından sonra: "Lens'i iki kez kapatıp aç" (service worker güncellemesi). Yalnız Android tarafı değiştiyse yeni APK gerekir.
- **APK imza şifresini (`KS_PASS`) asla yazma/tekrarlama.** Repo secret'ında duruyor.
- Commit/PR mesajları Türkçe; sonda Claude atıf satırları.

## Android uygulaması (`android-uygulama` dalı)

Lens'in kendisi artık normal bir Android uygulaması da: ekranlar aynı HTML/JS (APK'nın içinde), telefona özgü işler Java'da (`app-android/`, Gradle yok).
Web sürümünün v57 hali `yedek/lens-web-v57` dalında durur; elleme. Eski `android/` (Lens Seçim) yalnız web sürümü içindir.

- **Geliştirme ve yayın:** değişiklik `android-uygulama` dalına push edilir → `lens-app.yml` derler, Android 14 ve 15 emülatöründe
  `app-android/tests/test_app.py` senaryolarını çalıştırır, **hepsi geçerse** `lens-app` yayınına `lens.apk` + `version.json` koyar.
  `claude/**` dalına push yalnız dener, yayımlamaz. Kullanıcı uygulamada Ayarlar → Güncelle der. `bump.py` ve "iki kez kapatıp aç" burada gerekmez.
- **`native.js`** (ilk script): `window.LensNative` (Bridge.java) varsa WebView'de olmayan ses/pano/dosya kaydetme/kapatma özelliklerini aynı
  adlarla tamamlar, `window.lensNative`'i kurar; tarayıcıda etkisizdir. Diğer dosyalarda uygulamaya özel dal: `if (window.lensNative)`.
- **Kenardan kenara:** sayfa saat ve gezinme çubuğunun arkasına da çizilir; boşluğu CSS bırakır (`--safe-t`, `--safe-b`; ölçüyü Java verir). `env(safe-area-…)` doğrudan kullanılmaz.
  Saatin rengi `drawBars` (native.js) ile arkasındaki renge uyar. Titreşim: `haptic('tick' | 'hold')`. Geri tuşu: `lensNative.back()` (yeni açılan katman buraya da eklenir).
- MME yalnız uygulamayı kullanıyor (web'i değil): görünüm işleri buraya çıkmadan bitmiş sayılmaz.
- Sayfa kökeni `https://appassets.androidplatform.net/lens/` (Assets.java). Değiştirme: kullanıcının verisi bu kökene bağlı.
- Paylaşım sayfayı yeniden yüklemez (`lensNative.launch()` → `handleLaunchParams(p)`); eski durum kalmamasına dikkat.
- Reddit `RedditFetch`, sayfa `PageFetcher` (Lens'in arkasındaki ikinci WebView). Paylaşımda önce telefon sonra Jina; diğerlerinde tersi.
- Tarayıcıda deneme: `tests/test_native.py` (köprü taklidi). Emülatör ekran görüntüleri: `lens-app-test` ön yayını (`ekran-34.zip`, `ekran-35.zip`).

## Tasarım

Görünüm kuralları `DESIGN.md`'de ("Liquid Glass": yalnız yüzen düğme/menü cam; Figtree; kitapta Newsreader; yerel `fonts/`). Yeni ekran/öğe ona uyar.
`tasarim/` klasörü yalnız seçim için yapılmış örnek sayfalardır; canlıya (main) alınmaz.

## Kesin ürün kararları

- **Arayüz tamamen İngilizce** (MME, 1 Ocak 2027): ekranlarda, mesajlarda, hata nedenlerinde ve Android tarafında Türkçe yazı olmaz; sayı + isim `plural(n, 'card')`,
  tarih `en-GB`. Türkçe kalan yalnız öğrenme içeriği: kartın anlamı, açıklaması, cümle ve paragraf çevirisi. Kelime türü de İngilizce (`posEn`). Eskiden Türkçe
  kaydedilmiş kayıtları `oldCardTexts` / `oldArticleTexts` çevirir. `tests/test_eng.py` bütün ekranlarda Türkçe yazı arar. Aşağıdaki ekran adları Türkçe anlatılır:
  Oku = Read, Tekrar = Review, Kartlar = Cards, Ayarlar = Settings, Ekle = Add, Keşfet = Discover, Kütüphanem = Library, Kalıp = Phrase, Güncelle = Check for updates.
- **Oxford 3000/5000:** Kaynak yalnız resmi Oxford PDF'leri (`tools/3000r.txt`, `tools/5000r.txt` → `tools/oxford_parse.py` → `oxford.json`).
  Text Checker'ın kullandığı eski site listesine **geçme** (MME istemedi; PDF daha yeni: brake, AI, podcast… var).
  Gösterilen bilgi kaynağa **birebir sadık**: tür listedeki gibi İngilizce ("adj., n."), seviye listedeki satırdan; tahmin/AI yok.
  Eşleştirme: kelimenin kendisi başlıksa ya da başlığın kelime türüne uygun **dilbilgisel çekimi**yse (structures→structure,
  bigger→big, children→child). Türetmeler (-ly, -ness, "yapan" -er) asla köke indirilmez (stably≠stab, killer≠kill).
- **Kartlar ekranı:** liste; üstte seviye düğmeleri (Hepsi, C1…A1, Kalıp), her kelime ayrı beyaz kart: solda yuvarlak soluk seviye, kelime, yanında Oxford listesi + tür (listede yoksa hiçbir şey),
  altında kaydedildiği cümle (tek satır, kelime seviyenin renginde; `rowSentence`). Kapalı kartta Türkçe anlam yok. Eklenme tarihi listede değil, açık kartta. Satırda çöp kutusu **yok**: basılı tutunca seçilir, alttaki "Sil" siler.
  Dokununca kart tam ekran açılır (üstü seviyenin renginde): önce özgün metin (tweet/cümle); anlam "Türkçesini göster" ile açılır, kart kapanınca yine gizlenir.
  Kartta tekrar zamanıyla ilgili bilgi gösterme. "Sözlük" düğmesi var.
- **Kalıplar (Gemini):** yalnız **phrasal verb** ve **deyim**. Collocation, kibar kalıp ("thank you for your patience"),
  şeffaf öbek ("security issue") listelenmez. Talimat değişirse `PH_V`'yi artır (eski sonuçlar yenilenir).
- Uygulama **Oku** ekranında (Kütüphanem sekmesi) açılır. Tweet'ler Kütüphanem'e kaydedilir. Sitenin "Paylaş"ı ve tweet linki okuyucuda açılır.

## Ertelenenler ("sonra konuşalım" — kendiliğinden başlama)

Tekrar ekranı + ilerleme görünümü (cevap uzunsa not düğmeleri ekran altında kalıyor) · otomatik yedek (Drive/dosya) ·
ev Wi-Fi'ında *.workers.dev engeli · ücretli Gemini anahtarı ·
Keşfet akışını saatlik yapmak · pano/seçim kartlarına kaynak bağlantısı.

## Mimari

Build yok: düz HTML/CSS/JS. Script sırası `index.html`'de: native.js, icons.js, readability.js, page-extract.js, reader.js, sources.js,
reader-extras.js, book.js, discover.js, backup.js, glass.js, app.js (hepsi global fonksiyonlar; aynı adla iki `const` tanımlama → sayfa çöker, test bunu yakalar).

| Dosya | Görev |
|---|---|
| `app.js` | Durum, depolama (`store` localStorage `lens.`/`lensdev.`), IndexedDB `DB` (`cards`, `articles`), Ekle, Kartlar, Tekrar (SRS), Ayarlar, Gemini (`geminiJSON`, model sırası + kota bloğu, temel kart yedeği), paylaşım girişi `handleLaunchParams`, servis günlüğü `logSvc` |
| `reader.js` | Oxford (`loadOxford`, `oxLookup`, `lemmaCandidates`, rozetler), yazı içe aktarma (Jina/Readability/telefon/Reddit), kütüphane, okuyucu, kelime paneli |
| `reader-extras.js` | Sözlükler, sürükleyerek kalıp seçme, yazı sonu özeti, zorluk etiketi, "başka yerlerde gördün" (sightings), Gemini kalıp bulma, panelde "gördüğün yerler" |
| `book.js` | E-kitap: EPUB açma (kendi zip okuyucusu, `DecompressionStream`; nav/ncx içindekiler, DRM reddi, resimler veri adresi) → `articles`'a `kind: 'book'` (`chapters: [{title,b0,b1,w,w0}]`, `pos`). Okuyucuda bölüm bölüm **sayfalı** görünüm (CSS sütunları, kaydır/kenara dokun/ok tuşları), içindekiler, bölüm sonu özeti; kalıplar (`phCh`) ve "baktığın kelimeler" (`looked[].ch`) bölüm bazında. Blok numaraları kitap boyunca tek |
| `glass.js` | Cam malzemesi (`.glass`: kırılma haritası, kenar ışığı, dokunma ışığı, `html[data-glass]` lens/blur/solid), aşağı çekerek kapatma (`bindPull`) |
| `sources.js` | Engel sayfası tespiti, Reddit yardımcıları, Lens Seçim intent bağlantıları |
| `discover.js` | Keşfet akışı (`feed` dalındaki `feed.json`, `tools/feeds.py` 3 saatte bir) |
| `backup.js` | Tam yedek (Ayarlar → Yedek), sürüm 2: `{cards, articles, store}` parça parça Blob; geçici anahtarlar hariç (`BACKUP_SKIP`). İçe aktarma birleştirir, silmez: kartta son tekrarı yeni olan, yazıda son açılan kazanır; tek IndexedDB işlemi, sonra sayfa yenilenir. v1 ve düz kart dizisi de okunur. Android `window.nativeSaveBlob(ad, blob)` verirse dosyayı o kaydeder |
| `page-extract.js` | Readability → blok listesi (PWA ve Android FetchActivity ortak) |
| `sw.js` | Önbellek; `/dev/` ile ayrı önek |
| `oxford.json` | `{h: başlık→seviye, f: çekim→başlık, x: yalnız-5000 başlıklar, e: başlık→"liste\|seviye\|tür;…"}` |
| `android/` | Lens Seçim (Gradle yok: aapt2/javac/d8, `build.sh`; `LENS_DEV=1` test paketi). Workflow `android.yml` → release `secim` / `secim-test` |

Android → PWA veri aktarımı URL parçasıyla: `#page=<json>`, `#reddit=<json>`, `#perr=<mesaj>`.
(Yalnız web sürümü + Lens Seçim için.) Tarayıcıdan Reddit/çoğu site CORS/bot engeline takılır; bu yüzden Android tarafı (ResolveActivity, FetchActivity) getirir.

## Test

`python3 tests/run_all.py` (ya da `python3 tests/run_all.py read ph`). Playwright + yerel `http.server`; Gemini, Jina, fxtwitter
vb. `route` ile taklit edilir, internet gerekmez. Ekran görüntüleri ve günlükler `tests/out/` (git dışı).
Gemini taklitleri isteği talimat metnine göre ayırır (kalıp isteği: `'ONLY these two kinds'`); `phrasePrompt` metnini değiştirirsen testlerdeki bu anahtarı da güncelle.
Yeni özellikte yeni bir `tests/test_<ad>.py` ekle (mevcutları örnek al: kendi portu, `ROOT`/`OUT`/`FIX` sabitleri, sonda `print('errs', errs)`).
Ortam notu: `pkill -f` ile kendi komut satırında geçen bir deseni öldürme (komutun kendisini de öldürür).
