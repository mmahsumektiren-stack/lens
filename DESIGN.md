# Lens tasarım dili — "Vitrin"

Koyu, fotoğraf önde, her gün rahat kullanılan modern bir arayüz. Süs ve tema yok: içerik (fotoğraf, kelime, cümle) büyük,
düğmeler az ve büyük. Kutu yerine boşluk. MME'nin seçimi (Aralık 2026): Vitrin görünümü + Sade'nin Oku dizilişi +
renkli seviyeli liste + renkli kart.

## Değişmeyenler (tasarım bunlara dokunmaz)

- Oxford bilgileri listedeki gibi gösterilir ("Oxford 5000 · C1 · adj."); hangi kelimenin işaretlendiği tasarım konusu değil.
- Okuyucunun "Orijinale yakın" görünümünde metnin fontu ve satır yapısı tasarım için değiştirilmez.
- CLAUDE.md'deki kart kuralları.

## Renk (`styles.css` `:root`)

Varsayılan **koyu**. Ayarlar → Görünüm: Koyu / Açık / Telefona göre (`uiTheme`, `<html data-ui>`; ilk seçim `index.html` başında).

| Rol | Koyu | Açık | Kullanım |
|---|---|---|---|
| `--bg` | `#0F1113` | `#F6F5F2` | zemin |
| `--surface` / `--surface-2` | `#1B1E22` / `#2A2E34` | `#FFFFFF` / `#E9E6E0` | panel, giriş / düğme, çip |
| `--bar` / `--bar-on` | `#24282D` / `#3A3F46` | `#FFFFFF` / `#E9E6E0` | alt menü, kelime paneli / seçili sekme |
| `--text` / `--muted` | `#F4F2EF` / `#A3A8AE` | `#17191C` / `#5F636A` | metin / ikincil |
| `--btn` | `#F4F2EF` | `#17191C` | ikincil ana düğme, "Hepsi" çipi |
| `--accent` | `#FFB27A` | aynı | asıl eylem, tekrar kartı, sayaç, seçili kelime; üstünde hep koyu yazı |
| `--accent-text` | `#FFB27A` | `#9A4208` | turuncu yazı (anlam, işaretli kelime) |
| `--lv1…5` | A1 `#8FD6CF` · A2 `#A9D8A5` · B1 `#CDB8F2` · B2 `#9CC7F0` · C1 `#FFB27A` | aynı | seviye kutusu, açık kartın üstü; kalıp `--lvp` sarı; listede olmayan `--lv0` |

Okuyucunun kendi teması (açık/sepya/koyu) `--r-*` değişkenlerini kullanır; okuyucu içindeki kutu ve düğmeler de bunlardan beslenir.

## Yazı

- **Figtree** (yerel): arayüz ve başlıklar. **Newsreader**: yalnız kitap ve "Kitap" görünümü.
- Ekran başlığı 32/700; kart terimi 70 (uzun terimde 50/36/23); tekrar terimi 56; liste kelimesi 21/600; anlam 29/700. En küçük yazı 12.5.
- Büyük harfli küçük etiket kullanma.

## Biçim

- Köşe 14 / 20 / 26; düğme ve çip tam yuvarlak. Dokunma alanı en az 44–48.
- Liste öğeleri kutusuz ve çizgisiz; boşlukla ayrılır.
- Fotoğraf üstünde yazı ancak zemine doğru koyulaşan geçişle.

- Pasif düğme soluk değil, `--surface-2` + `--muted`. İşi biten ana düğme (Kartlarında, Türkçesini gizle) geri çekilir.
- Uzun kelime satıra sığacak kadar küçülür (`--n`), ortadan bölünmez.

## Hareket

Her hareket bir şeyin nereden gelip nereye gittiğini anlatır; 160–420 ms, tek eğri (`--ease`). Süs hareketi yok.

- Kart, listedeki renkli kutusundan büyüyerek açılır, oraya küçülerek kapanır (`cardFrom`, `--cx/--cy`).
- Menüde seçili zemin sekmeler arasında kayar. Paneller, bildirim ve seçim barı alttan gelir (`[hidden]` geçişi, CSS).
- Tekrar'da yeni kart yandan gelir; "Göster"de fotoğraf küçülür, cevap belirir. Yazı açılırken kapak ve başlık yerine oturur.
- Telefonda animasyonlar azaltılmışsa hepsi kapanır (bekleme çarkı hariç).

## Bileşenler

- **Alt menü:** yüzen tek bar (Oku, Tekrar, Ekle, Kartlar, Ayarlar), seçili sekme dolgulu, sayaç turuncu. Seçim modunda yerini "Vazgeç / Sil" barı alır. Silince 6 saniye "Geri al" çıkar; onay sorulmaz.
- **Oku:** kaldığın yer (fotoğraflı büyük kart) → bekleyen tekrar (turuncu) → Kütüphanem / Keşfet → liste. Yazılar da basılı tutunca silinir.
- **Okuyucu:** kapak fotoğrafı en üstte, çubuk üstünde saydam. Kelime paneli, "Aa" ve İçindekiler alttan yüzer; metin üstte görünür kalır. Geri tuşu önce açık paneli kapatır (`onBack`).
- **Kartlar:** seviye çipleri + renkli kutulu liste. **Açık kart:** tam ekran, üstü seviyenin rengi, altta "Türkçesini göster", dinle, sözlük. Kartın içindeki vurgu ve ana düğme de seviyenin renginde; telefonun üst çubuğu da.
- **Tekrar:** tam ekran, menüsüz; üstte ilerleme ve geri al, altta düğmeler. Fotoğraf yazının ya da tweet'in; yoksa metin ortada.
- **İkon:** icons.js tek çizgi seti; emoji yalnız içerikte.
