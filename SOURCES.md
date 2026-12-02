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
- The application retrieves the Diyanet İşleri Başkanlığı Meali directly from the official Diyanet Quran portal: https://kuran.diyanet.gov.tr.
- The request URL selects the relevant surah and verse; the server extracts only the requested ayah's own meal from the official page. For full-surah reading, pages are grouped by mushaf page to avoid one upstream request per verse.
- The UI labels the source as “Diyanet İşleri Başkanlığı Meali” and never asks the AI model to generate or paraphrase this displayed translation.
- If the official page cannot be reached or the requested verse cannot be extracted unambiguously, the app reports the meal as unavailable instead of substituting a neighbouring ayah or generating a translation.
- The official portal currently presents some Kur'an Yolu meal entries in combined ranges (for example 118–119); the app uses the separately numbered Diyanet İşleri Başkanlığı Meali page so the selected verse's text is isolated.
