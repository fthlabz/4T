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
- The application uses the Diyanet İşleri Başkanlığı Meali (Yeni) edition, identified by the `diyanetisleriyeni` translation slug.
- Delivery source: `https://kuran-meali.com.tr/api/v1`; API documentation: https://kuran-meali.com.tr/gelistiriciler
- Single-ayah requests use `/verses/{surah}/{ayah}?translations=diyanetisleriyeni`, so the returned text is tied to the requested verse.
- Full-surah requests use `/surahs/{surah}?translations=diyanetisleriyeni&all=1` and map each translation by its verse number.
- The previous AlQuran Cloud `tr.diyanet` edition was removed: it exposed the Diyanet Vakfı text with a combined paragraph repeated across verses 4:117–119, not the separate Diyanet İşleri Başkanlığı Meali (Yeni).
- The AI model never generates or rewrites the displayed meal. If the upstream API returns missing or invalid data, the app reports the meal as unavailable.
- The translation is attributed to Diyanet İşleri Başkanlığı; the delivery API is a third-party structured API, not a direct Diyanet endpoint.
