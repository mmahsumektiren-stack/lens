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
| `--btn` | `#F4F2EF` | `#17191C` | sıradan ana düğme, seçili çip |
| `--accent` | `#FFB27A` | aynı | asıl eylem, tekrar kartı, sayaç, seçili kelime; üstünde hep koyu yazı |
| `--accent-text` | `#FFB27A` | `#9A4208` | turuncu yazı (anlam, işaretli kelime) |
| `--lv1…5` | A1 `#8FD6CF` · A2 `#A9D8A5` · B1 `#CDB8F2` · B2 `#9CC7F0` · C1 `#FFB27A` | aynı | seviye kutusu, açık kartın üstü; listede olmayan `--lv0` |

Okuyucunun kendi teması (açık/sepya/koyu) `--r-*` değişkenlerini kullanır; okuyucu içindeki kutu ve düğmeler de bunlardan beslenir.

## Yazı

- **Figtree** (yerel): arayüz ve başlıklar. **Newsreader**: yalnız kitap ve "Kitap" görünümü.
- Ekran başlığı 32/700; kart terimi 70 (uzun terimde 50/36/23); tekrar terimi 56; liste kelimesi 21/600; anlam 29/700. En küçük yazı 12.5.
- Büyük harfli küçük etiket kullanma.

## Biçim

- Köşe 14 / 20 / 26; düğme ve çip tam yuvarlak. Dokunma alanı en az 44–48.
- Liste öğeleri kutusuz ve çizgisiz; boşlukla ayrılır.
- Fotoğraf üstünde yazı ancak zemine doğru koyulaşan geçişle.

## Bileşenler

- **Alt menü:** yüzen tek bar (Oku, Tekrar, Ekle, Kartlar, Ayarlar), seçili sekme dolgulu, sayaç turuncu. Seçim modunda yerini "Vazgeç / Sil" barı alır.
- **Oku:** kaldığın yer (fotoğraflı büyük kart) → bekleyen tekrar (turuncu) → Kütüphanem / Keşfet → liste. Yazılar da basılı tutunca silinir.
- **Okuyucu:** kapak fotoğrafı en üstte, çubuk üstünde saydam. Kelime paneli yüzer.
- **Kartlar:** seviye çipleri + renkli kutulu liste. **Açık kart:** tam ekran, üstü seviyenin rengi, altta "Türkçesini göster", dinle, sözlük.
- **Tekrar:** tam ekran, menüsüz; üstte ilerleme ve geri al, altta düğmeler. Fotoğraf yazının ya da tweet'in; yoksa metin ortada.
- **İkon:** icons.js tek çizgi seti; emoji yalnız içerikte.
