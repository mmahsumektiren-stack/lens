# Lens tasarım dili — "Mürekkep"

Okumayı merkeze alan, sakin ve editoryal bir dil. Gazete sayfası gibi: serif başlıklar, soğuk kâğıt beyazı,
mürekkep laciverti. Tek canlı renk (kızıl) seyrek kullanılır. Kutular yerine ince çizgiler ve boşluk.
Örnek ekranlar: `tasarim/a.html`.

## Değişmeyenler (tasarım bunlara dokunmaz)

- Oxford bilgileri listedeki gibi gösterilir ("Oxford 5000", seviye, "n., v."); hangi kelimenin işaretlendiği tasarım konusu değil.
- Okuyucunun "Orijinale yakın" görünümü orijinal sayfanın satır düzenini taklit eder; fontu ve satır yapısı tasarım için değiştirilmez.
- CLAUDE.md'deki kart kuralları (kapalı kartta anlam yok, anlam yazısız ok düğmesiyle açılır vb.).

## Renk

| Rol | Açık | Koyu | Kullanım |
|---|---|---|---|
| `--bg` | `#F4F5F7` | `#11151E` | sayfa zemini (soğuk kâğıt; krem değil) |
| `--surface` | `#FFFFFF` | `#181E2A` | kart, panel, giriş alanı |
| `--surface-2` | `#E8EBF0` | `#212938` | yumuşak düğme, çip, segment zemini |
| `--line` | `#DDE1E8` | `#2A3243` | ayırıcı çizgiler |
| `--text` | `#16213B` | `#E6E9F0` | mürekkep: metin, başlık |
| `--text-2` | `#36405A` | `#C2C8D6` | ikincil metin (açıklama, örnek) |
| `--muted` | `#6B7387` | `#949CAE` | etiket, tarih, ipucu |
| `--btn` / `--btn-ink` | `#16213B` / `#FFFFFF` | `#E6E9F0` / `#11151E` | ana düğme (dolu mürekkep) |
| `--accent` | `#D9481F` | `#F06A42` | yalnız: ilerleme, sayaç rozeti, aktif sekme çizgisi, "Bilmedim" |
| `--accent-text` | `#B83A14` | `#FF8A63` | vurgulu küçük metin (Yeni, AI bekliyor, Tekrar dene) |
| `--ox` | `#2E6BD6` | `#7FA8F0` | Oxford: alt çizgi, liste rozeti çerçevesi |
| `--known-bg` / `--known-ink` | `#DCE7FA` / `#1F4FA8` | `#1E3050` / `#A9C6FA` | kartlarında olan kelime, seçili kelime |

Kural: kızıl bir ekranda en fazla 2–3 yerde görünür. Ana eylem kızıl değil mürekkeptir.

## Yazı

- **Başlık / okuma:** Newsreader (serif, yerel dosya `fonts/`). Ekran başlıkları, yazı başlıkları, kart terimi, alıntılar.
- **Arayüz:** Instrument Sans (yerel dosya). Düğmeler, etiketler, gövde metni, anlamlar.
- Ölçek: 12 / 14 / 16 / 18 / 22 / 30. Kalınlık: 400 / 600 / 700.
- Ekran başlığı 30px serif; kart terimi 34px serif; Türkçe anlam 21px sans 600.
- Okuyucu: "Orijinale yakın" kendi fontunda kalır; "Kitap" görünümü Newsreader.

## Biçim

- Köşe: 8 (küçük), 12 (giriş, düğme), 16 (panel). Etiket: tam yuvarlak.
- Liste öğeleri kutu değil, alt çizgiyle ayrılır. Kutu yalnız giriş alanlarında ve alt panelde.
- "Kaldığın yer" gibi öne çıkan öğe: üstte 3px mürekkep çizgi.
- Alıntı (tweet/cümle): solda 3px mürekkep çizgi, serif italik; kaynak altta küçük gri.
- Gölge yok; yalnız alt panel ve segment seçimi hafif gölge.
- Boşluk: 4'ün katları (4/8/12/16/24/32).

## Bileşenler

- **Alt sekme çubuğu:** zemin `--bg`, aktif sekme mürekkep + kalın; sayaç rozeti kızıl.
- **Segment (Kütüphanem/Keşfet):** metin sekmeleri, aktifin altında 2px kızıl çizgi.
- **Not düğmeleri (Tekrar):** tek parça segment çubuğu, ekranın altına yapışık, her zaman görünür.
  Bilmedim kızıl yazı, Kolay dolu mürekkep, diğerleri çerçeveli.
- **Oxford rozeti:** mavi çerçeveli liste adı + dolu mürekkep seviye + düz tür metni.
- **Silme:** soluk gri çöp kutusu/çarpı; kırmızı yalnız onay anında.
- **İkon:** icons.js tek çizgi seti; emoji yalnız içerikte.
