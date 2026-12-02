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
- The application uses the Diyanet İşleri Başkanlığı Turkish translation edition exposed as `tr.diyanet` by AlQuran Cloud: `https://api.alquran.cloud/v1/ayah/{surah}:{ayah}/tr.diyanet`.
- The API choice is also used by the open-source [Kuran Kaşifi](https://github.com/sedatkacar56/Kuran-kasifi) project, which identifies `api.alquran.cloud/v1/quran/tr.diyanet` as its Diyanet meal source.
- Single-ayah requests verify that the returned `surah.number` and `numberInSurah` exactly match the requested reference. Full-surah requests use the corresponding surah endpoint and index each returned translation by `numberInSurah`.
- The AI model never generates or rewrites the displayed meal. If the upstream API returns a different ayah, an empty translation, or an error, the app reports the meal as unavailable.
- The translation edition remains attributed to Diyanet İşleri Başkanlığı; the delivery API is AlQuran Cloud, not a direct Diyanet endpoint.
