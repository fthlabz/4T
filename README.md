# 4T — Tilavet · Tertil · Tedebbür · Tezekkür

4T, iPhone öncelikli bir Kur'an okuma ve araştırma uygulamasıdır.

## Veri mimarisi
- Arapça metin: KFGQPC Hafs Smart v8, 6.236 ayetlik yerel JSON arşivi: `data/quran/hafs_smart_v8.json`.
- Türkçe meal: Elmalılı Muhammed Hamdi Yazır'ın özgün Türkçe metni, 6.236 ayetlik yerel JSON arşivi: `data/quran/elmalili_original_tr.json`.
- Arapça metin ve meal AI ile üretilmez veya yeniden yazılmaz.
- AI yalnızca kullanıcı bir ayette “Detaylı” seçeneğine bastığında, arşivde kayıt yoksa araştırma üretir.
- v24 araştırmaları yalnızca GitHub `research-archive` dalındaki `research/v24/` klasörüne ayet başına JSON olarak yazılır ve yalnızca aynı klasörden okunur. v23 ve daha eski sürümlerin kayıtları okunmaz, dönüştürülmez veya üzerine yazılmaz. v24 kayıtları create-only mantığıyla korunur; analiz kayıtları uygulamanın `main` dalına yazılmaz.
- Aynı ayet için eşzamanlı isteklerde ikinci istek arşiv kaydını bekler ve oluşan kaydı döndürür.
- Kaynak künyeleri model tarafından doğrulanmış kabul edilmez. Emin olunmayan sayfa/cilt/madde bilgisi üretilmemesi istenir.
- Manuel düzeltmeler, asıl analiz JSON'unu değiştirmeden `research/v24/revisions/` altında ayrı JSON dosyaları olarak saklanır.

## Akademik kaynak kapsamı — mevcut sınır
- Mevcut üretim isteğine hedef ayet, aynı surenin yakın beşer ayeti ve Elmalılı karşılaştırma metni verilir.
- Uygulama şu anda sözlükleri, Câhiliye şiir arşivlerini, sarf-nahiv kaynaklarını, klasik tefsirleri veya akademik corpusları otomatik olarak sorgulamaz.
- Bu nedenle mevcut çıktı, dış kaynaklardan doğrulanmış kapsamlı akademik araştırma olarak tanımlanamaz. Prompt da sağlanmayan kaynakların tarandığını iddia etmeyi yasaklar.
- Kaynak temelli akademik üretim için sonraki aşamada lisans ve erişim koşulları kontrol edilmiş kaynakların gerçek retrieval katmanı, ayet/kelime bazlı kanıt eşlemesi ve kaynak izleri eklenmelidir.

## API
- `GET /api/health` — servis ve yapılandırma durumu.
- `GET /api/source/2:255` — KFGQPC yerel Arapça metni.
- `GET /api/source/surah/2` — surenin Arapça metni.
- `GET /api/translation/2:255` ve `/api/translation/surah/2` — yerel Elmalılı meali.
- `GET /api/ayah/2:255` — arşivlenmiş araştırma.
- `POST /api/analyze` — hız ve günlük maliyet sınırlarıyla ilk analiz üretimi.
- `POST /api/revisions/2:255` — mevcut analizi değiştirmeyen manuel revizyon kaydı.

## Güvenlik ve maliyet sınırları
- Express, Render proxy arkasında istemci IP'sini doğru kullanmak için `trust proxy=1` ayarıyla çalışır.
- API genel sınırı IP başına dakikada 60 istektir; eski sayaç girdileri temizlenir.
- Yeni AI analizleri: IP başına dakikada 3; IP ve servis toplam günlük sınırı `ANALYZE_DAILY_LIMIT` ile ayarlanır (varsayılan 25, üst sınır 50).
- Günlük sayaçlar tek Render sürecinin belleğinde tutulur; süreç yeniden başladığında sıfırlanır. Kalıcı veya çoklu instance kotası değildir.
- İstek gövdesi 80 KB, AI tamamlanma çıktısı varsayılan 6.000 token (3.000–8.000 aralığında `AI_MAX_TOKENS` ile yapılandırılabilir) ile sınırlandırılır.
- Her lafzî kelime kaydında Arapça kök, Latin harfli kök gösterimi ve kökün temel anlam alanları saklanır. Ekranda yalnızca kök ve anlam listesi gösterilir; mevcut meal ve lafzî karşılıklar korunur. Kökü bulunmayan edat/harflerde kök alanı boş bırakılır; kök uydurulmaz.
- Astra modeli sunucu tarafında engellenmiştir.

## Render yapılandırması
Build command: `npm install`  
Start command: `npm start`  
Node.js: 20+

Render Environment değişkenleri:
- `GITHUB_TOKEN`: bu depoda Contents read/write yetkili fine-grained token.
- `GITHUB_OWNER=fthlabz`
- `GITHUB_REPO=4T`
- `ARCHIVE_BRANCH=research-archive` — AI araştırma ve revizyon arşivi dalı.
- `AI_BASE_URL=https://api.openai.com/v1`
- `AI_MODEL=gpt-6-luna`
- `AI_API_KEY`: gizli OpenAI API anahtarı.
- `ANALYZE_DAILY_LIMIT=25` — isteğe bağlı, toplam günlük analiz üst sınırı.
- `AI_MAX_TOKENS=6000` — varsayılan tamamlanma token sınırı; 3.000–8.000 aralığında.

Gerçek anahtarları GitHub'a veya frontend koduna koymayın. `.env` ve `.env.*` dosyaları Git tarafından yok sayılır; örnek `.env.example` hariç tutulur.

## Yerel çalıştırma
1. Node.js 20+
2. `npm ci`
3. `.env.example` dosyasını `.env` olarak kopyalayıp sunucu değişkenlerini girin.
4. `npm start`

Kaynakların kökeni ve veri bütünlüğü için [SOURCES.md](SOURCES.md) dosyasına bakın.
