# 4T — Kur'an Metin Kaynağı

## Arapça metin ve yazı tipi

- Kaynak ailesi: King Fahd Glorious Quran Printing Complex (KFGQPC), Hafs Smart v8.
- İlk kaynak deposu: https://github.com/ibnhazm/KFGQPC
- İlk kaynak dosyası: `hafs-smart/data/hafs_smart_v8.json`
- 4T içindeki kalıcı arşiv: `data/quran/hafs_smart_v8.json` (6.236 ayet, 114 sure)
- Arşiv, sabitlenmiş kaynak sürümünden alınmış; ayet metinleri değiştirilmeden ve JSON biçiminde saklanmıştır.
- Yazı tipi: `hafs-smart/font/hafssmart.8.woff2`
- Kullanılan kaynak sürümü sabitlenmiştir: `25f2f8886d6ad0b47190f252d9d7fb1e296f3231`.
- Resmî kurum: https://qurancomplex.gov.sa/en/techquran/dev/

KFGQPC `aya_text` alanı Hafs Smart yazı tipiyle birlikte gösterilir. Font-özel karakter dizisi değiştirilmeden korunur. `aya_text_emlaey` alanı araştırma motoruna dilsel inceleme için ayrı yardımcı metin olarak verilir; ekranda gösterilen asıl metnin yerine geçmez.

## Veri bütünlüğü

- Sure ve ayet numarası KFGQPC kaynağından alınır.
- Yapay zekâdan Arapça ayet yazması, düzeltmesi veya yeniden harekelemesi istenmez.
- Arşiv JSON dosyalarında orijinal `aya_text` aynen saklanır.
- Mevcut bir ayet arşivi otomatik olarak güncellenmez veya üzerine yazılmaz.
- Nüzul sebebi, kronoloji, etimoloji ve tasavvufi yorum gibi araştırma alanlarında kaynak desteği ve belirsizlik ayrıca belirtilir.

Resmî KFGQPC dijital mushaf kullanım sayfası, dijital nüshanın yazılım ve internet sitelerinde kullanımına ücretsiz izin verildiğini bildirir: https://qurancomplex.gov.sa/mushaf-printing. Arşivdeki veri dosyası ayrıca kaynak deposunun sabitlenmiş sürümüne bağlanır; metin alanları değiştirilmemiştir.


## Turkish meal data

- Translation: Turkish Translation - Rowwad Translation Center.
- Translation key: `turkish_rwwad`.
- Publisher/source platform: QuranEnc.com (Encyclopedia of the Noble Quran).
- Translation version recorded for this integration: `1.0.8` (QuranEnc dashboard, updated 2026-12-01).
- Browse page: https://quranenc.com/en/browse/turkish_rwwad
- API documentation: https://quranenc.com/tr/home/api/index.html.md
- Single-ayah endpoint: `/api/v1/translation/aya/turkish_rwwad/{surah}/{ayah}`.
- Full-surah endpoint: `/api/v1/translation/sura/turkish_rwwad/{surah}`.
- QuranEnc permits downloading and republishing translation contents subject to its stated conditions: do not modify, add to, or delete content; clearly credit the publisher and QuranEnc.com; include the version; preserve transcript information; notify QuranEnc of translation notes; keep the translation updated to the latest source version; and do not place inappropriate advertisements alongside the translation.
- The AI model never generates or rewrites the displayed meal. The API response is validated against the requested surah and ayah before being displayed.
