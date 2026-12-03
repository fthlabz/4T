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
- Translation version recorded for this integration: `1.0.4` (QuranEnc source page).
- Browse page: https://quranenc.com/en/browse/turkish_rwwad
- API documentation: https://quranenc.com/tr/home/api/index.html.md
- Single-ayah endpoint: `/api/v1/translation/aya/turkish_rwwad/{surah}/{ayah}`.
- Full-surah endpoint: `/api/v1/translation/sura/turkish_rwwad/{surah}`.
- QuranEnc permits downloading and republishing translation contents subject to its stated conditions: do not modify, add to, or delete content; clearly credit the publisher and QuranEnc.com; include the version; preserve transcript information; notify QuranEnc of translation notes; keep the translation updated to the latest source version; and do not place inappropriate advertisements alongside the translation.
- The AI model never generates or rewrites the displayed meal. The API response is validated against the requested surah and ayah before being displayed.

## Turkish meal archive — Elmalılı original

- Translation: Elmalılı Muhammed Hamdi Yazır, *Hak Dini Kur'an Dili* (1935–1938), original, non-simplified text.
- Rights status: public domain in Türkiye since 1 January 2013 under the life-plus-70-year term; author died in 1942. This applies to the original text only, not later simplified editions or publisher-added commentary.
- License/provenance record: QuranLab Quran Dataset, configuration `tr-elmalili`, which records the edition terms as `public-domain`.
- Digital source file: fawazahmed0/quran-api, `editions/tur-elmalilihamdiya.min.json` (source repository packaging is Unlicense; underlying original text is public domain).
- 4T local archive: `data/quran/elmalili_original_tr.json`.
- Archive format: `verses` array of `[surah_number, ayah_number, text]` records. The text field is preserved verbatim; only the JSON structure is compacted for local storage.
- Integrity check at import: 6,236 unique verse keys, first record 1:1, last record 114:6; sample surah counts checked (Fatiha 7, Baqara 286, Nas 6).
- Attribution: Elmalılı Muhammed Hamdi Yazır, *Hak Dini Kur'an Dili*; digital dataset attribution to QuranLab and fawazahmed0/quran-api.
- License evidence: https://huggingface.co/datasets/quranlab/quran/blob/main/LICENSES.md (see `tr-elmalili`); https://github.com/fawazahmed0/quran-api/blob/1/LICENSE; source JSON: https://github.com/fawazahmed0/quran-api/blob/1/editions/tur-elmalilihamdiya.min.json.
