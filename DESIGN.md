# Lens tasarım dili — "Liquid Glass"

İçerik (fotoğraf, kelime, cümle) önde; düğme ve menüler onun üstünde yüzen cam. Süs ve tema yok, her gün rahat
kullanılır. Yerleşim ve kart kuralları MME'nin seçimi (Aralık 2026: Vitrin + renkli seviyeli liste + renkli kart); malzeme Apple'ın
Liquid Glass ilkelerinden (HIG → Materials, WWDC25 219 ve 356).

## Değişmeyenler (tasarım bunlara dokunmaz)

- Oxford bilgileri listedeki gibi gösterilir ("Oxford 5000 · C1 · adj."); hangi kelimenin işaretlendiği tasarım konusu değil.
- Okuyucunun "Orijinale yakın" görünümünde metnin fontu ve satır yapısı tasarım için değiştirilmez.
- CLAUDE.md'deki kart kuralları.

## Cam (`.glass`, `glass.js`)

- Cam **yalnız yüzen denetimlerde**: üst düğmeler (sayfayla birlikte kayar), kart/tekrar düğmeleri, paneller, bildirim. Liste, kart gövdesi, ayar kutusu, metin asla cam değil.
- Alttaki düğmelerin camı %84-86 dolu: arkasından geçen yazı okunmaz; alt ve üst kenarda içerik erir, kesilmez.
- Cam üstüne cam koyma; camın içindeki öğe düz dolgudur (`--surface-2`, `--bar-on`).
- Renkli cam yalnız ekrandaki tek asıl eylemde (Göster, Türkçesini göster, İyi).
- Küçük cam (yükseklik ≤ 90) kenarında arkasını kırar (SVG yer değiştirme haritası + `backdrop-filter`, yalnız Chromium). Büyük panel kalın ve bulanık (`--thick`): üstünde yazı okunur.
- Kenar ışığı `::before` (telefon eğilince döner, `--tilt`), dokununca parmağın altından ışır (`.lit`).
- `--glass-b` arkadaki parlaklığı kısar; en kötü durumda (bembeyaz fotoğraf) yazı karşıtlığı 4.5'in altına inmesin.
- Ayarlar → "Saydamlığı azalt" (`solidGlass`) ya da telefonun aynı ayarı camı dolu zemine çevirir. Desteklemeyen tarayıcıda yalnız bulanık.

## Renk (`styles.css` `:root`)

Varsayılan **koyu**. Ayarlar → Görünüm: Koyu / Açık / Telefona göre (`uiTheme`, `<html data-ui>`; ilk seçim `index.html` başında).

| Rol | Koyu | Açık | Kullanım |
|---|---|---|---|
| `--bg` | `#000000` | `#ededf1` | zemin |
| `--surface` | `#1c1c1e` | `#ffffff` | kutu, giriş |
| `--surface-2` | `#2c2c2f` | `#dfdfe6` | düğme, çip |
| `--bar` | `#1e1e21` | `#ffffff` | saydamlık azaltılınca camın dolu hali |
| `--text` | `#ffffff` | `#0c0c0f` | metin |
| `--muted` | `#a6a6ad` | `#5d5d66` | ikincil |
| `--accent` | `#ff9f43` | aynı | asıl eylem, tekrar kartı, sayaç; üstünde hep koyu yazı |
| `--accent-text` | `#ffab5c` | `#9c4300` | turuncu yazı (anlam, işaretli kelime) |
| `--lv1…5`, `--lvp` | #5fe0d6 · #63dc7c · #c6a0ff · #74b9ff · #ff9f43 · #ffd84a | aynı | A1…C1, kalıp; seviye kutusu ve açık kartın üstü |

Okuyucunun kendi teması (açık/sepya/koyu) `--r-*` değişkenlerini kullanır; okuyucu içindeki kutu ve düğmeler de bunlardan beslenir.

## Yazı

- **Figtree** (yerel): arayüz ve başlıklar. **Newsreader**: yalnız kitap ve "Kitap" görünümü.
- Ekran başlığı 34/800, sola yaslı; kart terimi 70 (uzun terimde 50/36/23); tekrar terimi 56; liste kelimesi 21/600; anlam 29/700. En küçük yazı 12.5.
- Büyük harfli küçük etiket kullanma.

## Biçim

- Köşeler iç içe eş merkezli (panel 40, kutu 28–30, içi 18–20); düğme ve çip tam yuvarlak. Dokunma alanı en az 44–48.
- Liste öğeleri kutusuz ve çizgisiz; boşlukla ayrılır.
- Fotoğraf üstünde yazı ancak zemine doğru koyulaşan geçişle.

- Pasif düğme soluk değil, `--surface-2` + `--muted`. İşi biten ana düğme (Kartlarında, Türkçesini gizle) geri çekilir.
- Uzun kelime satıra sığacak kadar küçülür (`--n`), ortadan bölünmez.

## Hareket

Her hareket bir şeyin nereden gelip nereye gittiğini anlatır; 160–420 ms, `--ease`, yüzen camda yay (`--spring`). Süs hareketi yok.

- Kart, listedeki renkli kutusundan büyüyerek açılır, oraya küçülerek kapanır (`cardFrom`, `--cx/--cy`).
- Paneller, bildirim ve seçim barı alttan gelir (`[hidden]` geçişi, CSS).
- Tekrar'da yeni kart yandan gelir; "Göster"de fotoğraf küçülür, cevap belirir. Yazı açılırken kapak ve başlık yerine oturur.
- Telefonda animasyonlar azaltılmışsa hepsi kapanır (bekleme çarkı hariç).

## Bileşenler

- **Alt menü (MME'nin seçimi, Ocak 2027: "Sabit menü"):** cam değil; ekranın altına oturan, kenardan kenara düz zemin (`--bar`), üstünde ince çizgi. Sıra: Read, Review, turuncu yuvarlak artı, Cards, Settings. Turuncu yalnız bulunulan sekmede, sayaçta ve artıda; seçili sekmenin arkasında zemin yok. Artı siyah olmaz (MME). Kaydırınca küçülmez, hep görünür (MME'nin telefonunda tek simge anlaşılmadı). Seçim modunda yerini "Vazgeç / Sil" barı alır. Silince 6 saniye "Geri al" çıkar; onay sorulmaz.
- **Oku (MME'nin seçimi, Ocak 2027: "Dolan kutular"):** üstte "kaldığın yer", kenardan kenara ve keskin kenarlı (bulanık geçiş yok). Kitapta zemin kapağın koyu tonu (`bookTint`, düz renk), solda 126×188 kapak, sağda ad, yazar, ilerleme. Yazıda fotoğraf; yoksa sitenin koyu tonu. Altında beyaz "Devam et" (yarım yoksa sıradaki okunmamış, "Oku"). Sonra Kütüphanem / Keşfet → tek beyaz liste. Bekleyen tekrar burada yazmaz (MME kaldırttı; alt menüdeki sayaç yeter). Güne ya da duruma göre gruplama yok; bitenler sonda ve soluk. Basılı tutunca silinir. Link ve kitap ekleme üstte değil, + ekranında.
- **Yazı satırı:** Kütüphanem'de solda 52 px seviye kutusu: okundukça alttan seviyenin renginde dolar (`.lib-lv`, `--p`), kalanı soluk; biten yazıda gri. İngilizce olmayan yazıda (`foreignLang`) seviye yerine dil kodu ve "İngilizce değil". Başlık 17/600 en çok 2 satır, altında kaynak + süre ya da yüzde + kart sayısı; sağda bir şey yok. Keşfet'te kutusuz ve görselsiz. Özet, zor kelime ve baktığın kelime sayısı yazılmaz. Tweet'te başlık tweet'in kendisi, altında yazar.
- **Tekrar:** cevap, açık kartla aynı parçalardan kurulur (`meaningHTML`, `examplesHTML`, `sightingsHTML`; beyaz kutular). Açık temada fotoğrafın bulanık zemini soluk kalır.
- **Okuyucu:** kapak fotoğrafı en üstte, çubuk üstünde saydam. Kelime paneli, "Aa" ve İçindekiler alttan yüzer; metin üstte görünür kalır. Geri tuşu önce açık paneli kapatır (`onBack`).
- **Kartlar (MME'nin seçimi):** seviye çipleri (yedisi de ekrana sığar, sonuncusu "Phrases"; kaydırınca üstte sabit kalır), altında her kelime ayrı beyaz kart (84 px, köşe 24, ara 8; çizgi ve çerçeve yok): solda 50 px yuvarlak, seviyenin soluk tonu (`--lv-s`, yazısı `--lv-t`; kalıpta "Phrase", Oxford'da olmayanda "Aa"), kelime 22/700, yanında Oxford satırı 14, altında kaydedildiği cümle tek satır 16 gri; kelime cümlede `--lv-t` ve kalın. Uzaktan sakin durmalı: satırlar eşit boyda, canlı renk yok. Seçilince yuvarlak turuncu ✓ olur. Listede eklenme tarihi, kart sayısı ve "gördüğün yerler" sayısı yazmaz; tarih açık kartta. Denenip beğenilmeyenler: yan yana kutular, ortak tek beyaz zemin, renkli çerçeve, seviye renginde satır, dinleme düğmesi. **Açık kart:** tam ekran, üstü seviyenin rengi, altta "Türkçesini göster", dinle, sözlük. Oxford'da olmayan kelime pembe (`--lv0` #ff9fbe, MME'nin seçimi; gri, gümüş, pembe-mor ve mercan beğenilmedi). Kaydırınca kelime üst çubukta kalır (`.cv-mini`). Asıl cümle 25/600, "Başka yerlerde" ve "Örnekler" beyaz kutularda 16 px; tarih yalnız sağ üstte; "Kartı sil" kırmızı değil. Kartın içindeki vurgu ve ana düğme de seviyenin renginde; telefonun üst çubuğu da.
- **Tekrar (MME'nin seçimi):** açık kartla aynı kuruluş, ama hep **turuncu** (seviye renginde değil): üstte kelime ve Oxford satırı, yuvarlak gövdede cümle ve cevap (`.rv-top`, `.rv-main`). Cevap açılınca kelime yerinden oynamaz. Tam ekran, menüsüz; üstte ilerleme ve geri al, altta düğmeler. Yazının ya da tweet'in fotoğrafı varsa turuncu bölüm yerine fotoğraf.
- **Ayarlar:** eylemler gri düğme değil, oklu satır; yazı kutusu zemin renginde. Sıra: Uygulama (güncelleme), Görünüm, Kaydetme, Keşfet, Yapay zekâ, Yedek, Bağlantılar.
- **Ekle:** yazı yokken ana düğme "Yapıştır", yazı gelince "Kaydet".
- **Bildirim:** menü genişliğinde, ters renkte dolu zemin.
- **İkon:** icons.js tek çizgi seti; emoji yalnız içerikte.

## Dokunma ve hareket (Emil Kowalski skill'i)

- Basınca karşılık hemen gelir (`:active`, bekleme yok); satır koyulaşır, düğme hafif küçülür.
- Alt paneller ve açık kart aşağı çekilince parmağı birebir izler, hıza göre kapanır ya da yerine döner (`bindPull`). Yeni alt panel buna bağlanır, üstünde küçük tutamaç olur.
- Sekme değişimi günde onlarca kez olur: yalnız 0,14 sn belirme, kayma yok. Yay hareketi yalnız panelde ve kartta.
- "Animasyonları azalt" açıksa hareket kalkar, belirme kalır.
