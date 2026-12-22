# 4T — Kaynaklar ve Veri Bütünlüğü

## Arapça metin ve yazı tipi
- Kaynak ailesi: King Fahd Glorious Quran Printing Complex (KFGQPC), Hafs Smart v8.
- İlk kaynak deposu: https://github.com/ibnhazm/KFGQPC
- İlk kaynak dosyası: `hafs-smart/data/hafs_smart_v8.json`.
- 4T arşivi: `data/quran/hafs_smart_v8.json` — 6.236 ayet, 114 sure.
- Sabitlenmiş kaynak sürümü: `25f2f8886d6ad0b47190f252d9d7fb1e296f3231`.
- Yazı tipi: `hafs-smart/font/hafssmart.8.woff2`.
- Resmî kurum: https://qurancomplex.gov.sa/en/techquran/dev/

KFGQPC `aya_text` alanı Hafs Smart yazı tipiyle birlikte gösterilir. Font-özel karakter dizisi değiştirilmeden korunur. `aya_text_emlaey` araştırma için yardımcı metindir; ekranda gösterilen asıl metnin yerine geçmez.

## Türkçe meal — Elmalılı özgün metin
- Müellif: Elmalılı Muhammed Hamdi Yazır.
- Eser: *Hak Dini Kur'an Dili* (1935–1938), özgün ve sadeleştirilmemiş metin.
- 4T arşivi: `data/quran/elmalili_original_tr.json`.
- Arşiv biçimi: `verses` dizisinde `[sure_no, ayet_no, metin]` kayıtları.
- İçerik kontrolü: 6.236 benzersiz ayet referansı; ilk kayıt 1:1, son kayıt 114:6; Fatiha 7, Bakara 286, Nas 6 ayet.
- Dijital veri kaynağı: https://github.com/fawazahmed0/quran-api/blob/1/editions/tur-elmalilihamdiya.min.json
- Veri kümesi kaynak kaydı: https://huggingface.co/datasets/quranlab/quran/blob/main/LICENSES.md (`tr-elmalili` kaydı).
- Atıf: Elmalılı Muhammed Hamdi Yazır, *Hak Dini Kur'an Dili*; dijital veri aktarımı için QuranLab ve fawazahmed0/quran-api.
- Kamu malı değerlendirmesi özgün metin içindir; sonraki sadeleştirmeler, editör ekleri ve yayınevi açıklamaları bu kapsama otomatik olarak girmez.

## Araştırma arşivi ve revizyonlar
- v24 AI araştırmaları ayet başına `research/v24/{sure}-{ayet}.json` dosyasında tutulur.
- Araştırma arşivi `research-archive` dalında yalnızca `research/v24/{sure}-{ayet}.json` yoluna yazılır; v24 yalnızca bu klasörden okur. v23 ve önceki sürüm klasörlerine geri dönüş yapılmaz; eski kayıtlar değiştirilmeden korunur. Uygulama kodunun `main` dalından ayrıdır.
- Mevcut analizler otomatik güncellenmez veya üzerine yazılmaz.
- Kaynak künyeleri model tarafından üretilmiş araştırma metnidir; harici katalog/edisyon doğrulaması yapılmış olduğu anlamına gelmez. Belirsiz sayfa ve cilt bilgileri kesin bilgi olarak sunulmamalıdır.
- Manuel düzeltme ve değerlendirmeler, asıl analiz kaydını değiştirmeden `research/v24/revisions/{sure}/{ayet}/{zaman}.json` altında saklanır.


## Aday dilbilim kaynakları — henüz uygulamaya bağlanmadı
- Lane’s Arabic-English Lexicon, klasik Arapça köklerin sözlük anlam alanlarını incelemek için başvurulabilecek temel kaynaklardan biridir: https://www.laneslexicon.com/\n- Quranic Arabic Corpus (QAC), kelime düzeyinde morfoloji, sözdizimi ve anlamsal ontoloji sunan bir araştırma kaynağıdır: https://corpus.quran.com/documentation/
- QAC indirme sayfası veriyi GNU lisansı altında sunar; SSS sayfası araştırma verisinin ticari olmayan kullanım için olduğunu ve açıklamaların gözden geçirilmeye devam ettiğini belirtir: https://corpus.quran.com/download/default.jsp · https://corpus.quran.com/faq.jsp
- Lane’s Lexicon ve QAC henüz uygulamanın sunucu tarafındaki analiz akışına bağlanmamıştır; uygulama bu kaynakları otomatik taradığını iddia etmez. QAC verisi henüz 4T deposuna kopyalanmamış veya üretim promptuna kaynakmış gibi eklenmemiştir. Önce kullanım biçimi ve lisans uyumu netleştirilmeli; ardından kaynak sürümü, ayet/kelime kimliği, morfoloji/sözdizimi kanıtı ve atıf birlikte arşivlenmelidir.
- Bu kaynağın varlığı, tek başına sözlük anlamlarını veya klasik tefsir ihtilaflarını doğrulamaz. Sözlük ve tefsir katmanları ayrı, lisansı kontrol edilmiş kaynaklar gerektirir.

## Veri bütünlüğü ilkeleri
- Sure ve ayet numarası KFGQPC kaynağından alınır.
- Yapay zekâdan Arapça ayet yazması, düzeltmesi veya yeniden harekelemesi istenmez.
- Elmalılı meal metni AI tarafından üretilmez veya yeniden yazılmaz.
- Arşivdeki mevcut araştırma kayıtları korunur; revizyonlar ayrı dosyalardır.
- Nüzul sebebi, kronoloji, etimoloji ve tasavvufi yorumlarda kaynak desteği ve belirsizlik ayrıca belirtilir.

Resmî KFGQPC dijital mushaf kullanım sayfası: https://qurancomplex.gov.sa/mushaf-printing
