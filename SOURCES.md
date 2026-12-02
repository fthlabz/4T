# 4T — Kur'an Metin Kaynağı

## Arapça metin ve yazı tipi

- Kaynak ailesi: King Fahd Glorious Quran Printing Complex (KFGQPC), Hafs Smart v8.
- Veri deposu: https://github.com/ibnhazm/KFGQPC
- Veri dosyası: `hafs-smart/data/hafs_smart_v8.json`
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

Bu dosya, uygulamada kullanılan kaynak sürümünü ve veri işleme sınırlarını kaydeder. Dağıtımdan önce kaynak deposunun güncel lisans/atıf koşulları ayrıca doğrulanmalıdır.


## Turkish meal data
- The current application requests the Türkiye Diyanet Vakfı meal through the third-party KuranApp data service endpoint: `https://kuranapp.com/veri/translations/vakfi/surah-{number}.json`.
- The service documents separate `vakfi`, `diyanet`, and `elmali` translation datasets. It is not an official Diyanet API.
- The application labels the meal as Türkiye Diyanet Vakfı and preserves the provider attribution. Before public release, verify the returned verse text against the official Türkiye Diyanet Vakfı publication and confirm the applicable reuse terms. If the endpoint is unavailable or its response shape changes, the Arabic source reader remains usable and the meal area reports the issue rather than inventing a translation.
