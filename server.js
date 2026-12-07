import express from "express";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const OWNER = process.env.GITHUB_OWNER || "fthlabz";
const REPO = process.env.GITHUB_REPO || "4T";
const ARCHIVE_BRANCH = process.env.ARCHIVE_BRANCH || "research-archive";
const configuredDailyLimit = Number(process.env.ANALYZE_DAILY_LIMIT || 25);
const ANALYZE_DAILY_LIMIT = Number.isFinite(configuredDailyLimit) ? Math.min(100, Math.max(1, configuredDailyLimit)) : 25;
const AI_BASE_URL = (process.env.AI_BASE_URL || "").replace(/\/$/, "");
const AI_MODEL = process.env.AI_MODEL || "";
const AI_MODEL_BLOCKED = /astra/i.test(AI_MODEL);
const MAX_TOKENS = Math.min(6400, Math.max(3200, Number(process.env.AI_MAX_TOKENS || 6000)));
const ANALYSIS_SCHEMA_VERSION = "2026-12-06-v12";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KFGQPC_COMMIT = "25f2f8886d6ad0b47190f252d9d7fb1e296f3231";
const KFGQPC_ARCHIVE_PATH = path.join(__dirname, "data", "quran", "hafs_smart_v8.json");

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use(express.json({ limit: "80kb" }));
const requestCounts = new Map();
const analyzeMinuteCounts = new Map();
let analyzeDaily = { day: new Date().toISOString().slice(0, 10), total: 0, byIp: new Map() };
const analysisLocks = new Map();

app.use("/api", (req, res, next) => {
  const key = req.ip || "unknown";
  const now = Date.now();
  for (const [ip, entry] of requestCounts) if (now - entry.start > 60000) requestCounts.delete(ip);
  const entry = requestCounts.get(key) || { start: now, count: 0 };
  if (now - entry.start > 60000) { entry.start = now; entry.count = 0; }
  entry.count += 1;
  requestCounts.set(key, entry);
  if (entry.count > 60) return res.status(429).json({ error: "Çok sık istek gönderildi. Bir dakika sonra tekrar dene." });
  next();
});

function analyzeRateLimit(req, res, next) {
  const ip = req.ip || "unknown";
  const now = Date.now();
  for (const [key, entry] of analyzeMinuteCounts) if (now - entry.start > 60000) analyzeMinuteCounts.delete(key);
  const minute = analyzeMinuteCounts.get(ip) || { start: now, count: 0 };
  if (now - minute.start > 60000) { minute.start = now; minute.count = 0; }
  minute.count += 1;
  analyzeMinuteCounts.set(ip, minute);
  if (minute.count > 3) return res.status(429).json({ error: "Bir dakikada en fazla 3 yeni analiz isteği gönderilebilir." });
  const day = new Date().toISOString().slice(0, 10);
  if (analyzeDaily.day !== day) analyzeDaily = { day, total: 0, byIp: new Map() };
  const ipCount = analyzeDaily.byIp.get(ip) || 0;
  if (analyzeDaily.total >= ANALYZE_DAILY_LIMIT) return res.status(429).json({ error: "Günlük toplam yeni analiz sınırına ulaşıldı. Arşiv kayıtları okunmaya devam eder." });
  if (ipCount >= 5) return res.status(429).json({ error: "Bu bağlantı için günlük yeni analiz sınırına ulaşıldı." });
  analyzeDaily.total += 1;
  analyzeDaily.byIp.set(ip, ipCount + 1);
  next();
}
app.use(express.static(path.join(__dirname, "public")));

let sourcePromise;
async function getQuranSource() {
  if (!sourcePromise) {
    sourcePromise = (async () => {
      const raw = await readFile(KFGQPC_ARCHIVE_PATH, "utf8");
      const rows = JSON.parse(raw);
      if (!Array.isArray(rows) || rows.length !== 6236) {
        throw new Error("Yerel KFGQPC arşivinin bütünlük kontrolü başarısız.");
      }
      const byReference = new Map();
      for (const row of rows) {
        if (Number.isInteger(row.sura_no) && Number.isInteger(row.aya_no) &&
            typeof row.aya_text === "string" && row.aya_text.length > 0 &&
            typeof row.aya_text_emlaey === "string" && row.aya_text_emlaey.length > 0) {
          byReference.set(`${row.sura_no}:${row.aya_no}`, row);
        }
      }
      if (byReference.size !== 6236) throw new Error("Yerel KFGQPC arşivindeki ayet sayısı doğrulanamadı.");
      return { rows, byReference };
    })().catch(error => { sourcePromise = null; throw error; });
  }
  return sourcePromise;
}
function validSyntax(value) {
  return typeof value === "string" && /^\d{1,3}:\d{1,3}$/.test(value);
}
async function getSourceVerse(reference) {
  if (!validSyntax(reference)) {
    const error = new Error("Sure:Ayet biçiminde geçerli bir referans girin.");
    error.status = 400;
    throw error;
  }
  const source = await getQuranSource();
  const verse = source.byReference.get(reference);
  if (!verse) {
    const error = new Error("Bu surede böyle bir ayet numarası yok.");
    error.status = 404;
    throw error;
  }
  return verse;
}
const ELMALILI_ARCHIVE_PATH = path.join(__dirname, "data", "quran", "elmalili_original_tr.json");
const ELMALILI_SOURCE = "Elmalılı Muhammed Hamdi Yazır — özgün Türkçe meali";
const ELMALILI_VERSION = "1935–1938 özgün metin · Türkiye'de kamu malı";
let elmaliliArchivePromise;

async function getElmaliliArchive() {
  if (!elmaliliArchivePromise) {
    elmaliliArchivePromise = (async () => {
      const raw = await readFile(ELMALILI_ARCHIVE_PATH, "utf8");
      const archive = JSON.parse(raw);
      if (!Array.isArray(archive.verses) || archive.verses.length !== 6236) {
        throw new Error("Elmalılı yerel meal arşivinin bütünlük kontrolü başarısız.");
      }
      const byReference = new Map();
      for (const item of archive.verses) {
        if (!Array.isArray(item) || item.length !== 3) continue;
        const [surah, ayah, text] = item;
        if (!Number.isInteger(surah) || surah < 1 || surah > 114 ||
            !Number.isInteger(ayah) || ayah < 1 ||
            typeof text !== "string" || !text.trim()) continue;
        const reference = `${surah}:${ayah}`;
        if (byReference.has(reference)) throw new Error(`Elmalılı arşivinde yinelenen ayet: ${reference}`);
        byReference.set(reference, text);
      }
      if (byReference.size !== 6236) throw new Error("Elmalılı arşivindeki 6.236 ayetin tamamı doğrulanamadı.");
      return { archive, byReference };
    })().catch(error => { elmaliliArchivePromise = null; throw error; });
  }
  return elmaliliArchivePromise;
}

async function getElmaliliAyah(surahNumber, ayahNumber) {
  const { byReference } = await getElmaliliArchive();
  const reference = `${surahNumber}:${ayahNumber}`;
  const text = byReference.get(reference);
  if (!text) {
    const error = new Error(`Elmalılı arşivinde ${reference} ayeti bulunamadı.`);
    error.status = 404;
    throw error;
  }
  return text;
}

async function getElmaliliSurah(surahNumber) {
  const { byReference } = await getElmaliliArchive();
  const translations = {};
  for (const [reference, text] of byReference) {
    const [surah, ayah] = reference.split(":").map(Number);
    if (surah === surahNumber) translations[String(ayah)] = text;
  }
  if (!Object.keys(translations).length) throw new Error("Elmalılı arşivinde bu sureye ait meal bulunamadı.");
  return translations;
}

function publicVerse(verse) {
  return {
    reference: `${verse.sura_no}:${verse.aya_no}`,
    surah: verse.sura_no,
    ayah: verse.aya_no,
    surahNameArabic: verse.sura_name_ar,
    juz: verse.jozz,
    page: verse.page,
    arabic: verse.aya_text,
    arabicEmlaey: verse.aya_text_emlaey,
    source: "KFGQPC Hafs Smart v0.8",
    sourceCommit: KFGQPC_COMMIT
  };
}
function replaceForbiddenTerm(value) {
  if (typeof value === "string") {
    return value.replace(/(?<![\p{L}\p{N}_])Tanrı(?:(['’])(nın|nin|nun|nün|ya|ye|yı|yi|yu|yü|dan|den|dır|dir|dur|dür|yla|yle))?(?![\p{L}\p{N}_])/giu, (_match, quote, suffix) => {
      if (!suffix) return "Allah";
      const forms = { nın:"'ın", nin:"'in", nun:"'un", nün:"'ün", ya:"'a", ye:"'e", yı:"'ı", yi:"'i", yu:"'u", yü:"'ü", dan:"'tan", den:"'ten", dır:"'tır", dir:"'tir", dur:"'tur", dür:"'tür", yla:"'la", yle:"'le" };
      return "Allah" + (forms[suffix.toLowerCase()] || "");
    });
  }
  if (Array.isArray(value)) return value.map(replaceForbiddenTerm);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceForbiddenTerm(item)]));
  }
  return value;
}
function archivePath(reference) {
  const [surah, ayah] = reference.split(":").map(Number);
  return `research/${surah}-${ayah}.json`;
}
async function githubRequest(url, options = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GitHub arşiv yazma anahtarı sunucuda tanımlı değil.");
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const detail = await response.text();
    const error = new Error(`GitHub arşiv işlemi başarısız (${response.status}): ${detail.slice(0, 250)}`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
async function readArchive(reference) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}?ref=${encodeURIComponent(ARCHIVE_BRANCH)}`;
  const headers = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(url, { headers });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Arşiv okunamadı (GitHub ${response.status}).`);
  const file = await response.json();
  const document = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  // Yalnızca bu uygulamanın güncel araştırma şeması kabul edilir.
  // Eski sürüm veya başka bir referansa ait kayıt hiçbir koşulda kullanıcıya gösterilmez.
  if (document.analysisSchemaVersion !== ANALYSIS_SCHEMA_VERSION || document.reference !== reference) return null;
  const allowed = ["kelime_kelime_anlam","ayet_konusu_capraz_baglam","siyak_sibak","dil_bilimi","inis_bilgisi"];
  const sections = {};
  for (const key of allowed) {
    if (!document.sections || !Object.prototype.hasOwnProperty.call(document.sections, key)) return null;
    sections[key] = document.sections[key];
  }
  return { ...document, sections };
}
async function saveArchive(reference, document) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}`;
  const headers = { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}` };
  const existing = await fetch(`${url}?ref=${encodeURIComponent(ARCHIVE_BRANCH)}`, { headers });
  if (existing.ok) {
    // Herhangi bir kayıt varsa üzerine yazma. Eski şema, yeni şema veya bozuk JSON fark etmeksizin
    // kullanıcının arşiv verisi otomatik olarak değiştirilmez.
    const error = new Error("Bu ayet için arşivde zaten bir dosya var; mevcut kayıt korunuyor.");
    error.status = 409;
    throw error;
  } else if (existing.status !== 404) {
    throw new Error("Arşivde mevcut kayıt kontrol edilemedi.");
  }
  try {
    const body = {
      message: `Add Quran research ${reference} (${ANALYSIS_SCHEMA_VERSION})`,
      content: Buffer.from(JSON.stringify(document, null, 2), "utf8").toString("base64"),
      branch: ARCHIVE_BRANCH
    };
    await githubRequest(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (error) {
    if (error.status === 422) {
      const conflict = new Error("Bu ayetin kaydı eşzamanlı oluşturuldu; mevcut kayıt korundu.");
      conflict.status = 409;
      throw conflict;
    }
    throw error;
  }
}


async function saveRevision(reference, revision) {
  const [surah, ayah] = reference.split(":").map(Number);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const revisionPath = `revisions/${surah}/${ayah}/${timestamp}.json`;
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${revisionPath}`;
  await githubRequest(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: `Add research revision note ${reference}`,
      content: Buffer.from(JSON.stringify(revision, null, 2), "utf8").toString("base64"),
      branch: ARCHIVE_BRANCH
    })
  });
  return revisionPath;
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "4T",
    source: "Local KFGQPC Hafs Smart archive",
    archiveConfigured: Boolean(process.env.GITHUB_TOKEN),
    analysisConfigured: Boolean(AI_BASE_URL && AI_MODEL && !AI_MODEL_BLOCKED && process.env.AI_API_KEY),
    archiveBranch: ARCHIVE_BRANCH
  });
});
app.get("/api/source/:reference", async (req, res) => {
  try {
    const verse = await getSourceVerse(req.params.reference);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.json(publicVerse(verse));
  } catch (error) { res.status(error.status || 502).json({ error: error.message }); }
});
app.get("/api/translation/surah/:number", async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isInteger(number) || number < 1 || number > 114) return res.status(400).json({ error: "Geçerli bir sure numarası girin." });
    const translations = await getElmaliliSurah(number);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json({ surah: number, source: ELMALILI_SOURCE, sourceUrl: "https://github.com/fthlabz/4T/blob/main/data/quran/elmalili_original_tr.json", sourceVersion: ELMALILI_VERSION, translations });
  } catch (error) { res.status(error.name === "AbortError" ? 504 : 502).json({ error: error.message }); }
});
app.get("/api/translation/:reference", async (req, res) => {
  try {
    const verse = await getSourceVerse(req.params.reference);
    const meal = await getElmaliliAyah(verse.sura_no, verse.aya_no);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json({ reference: `${verse.sura_no}:${verse.aya_no}`, translation: meal, source: ELMALILI_SOURCE, sourceUrl: "https://github.com/fthlabz/4T/blob/main/data/quran/elmalili_original_tr.json", sourceVersion: ELMALILI_VERSION });
  } catch (error) { res.status(error.status || (error.name === "AbortError" ? 504 : 502)).json({ error: error.message }); }
});
app.get("/api/source/surah/:number", async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isInteger(number) || number < 1 || number > 114) {
      return res.status(400).json({ error: "Geçerli bir sure numarası girin." });
    }
    const { rows } = await getQuranSource();
    const verses = rows.filter(row => row.sura_no === number).map(publicVerse);
    if (!verses.length) return res.status(404).json({ error: "Sure kaynağı bulunamadı." });
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.json({ surah: number, nameArabic: verses[0].surahNameArabic, count: verses.length, verses });
  } catch (error) { res.status(error.status || 502).json({ error: error.message }); }
});
app.get("/api/ayah/:reference", async (req, res) => {
  try {
    await getSourceVerse(req.params.reference);
    const document = await readArchive(req.params.reference);
    if (!document) return res.status(404).json({ error: "Bu ayetin analizi henüz arşivde yok.", reference: req.params.reference });
    res.json(document);
  } catch (error) { res.status(error.status || 502).json({ error: error.message }); }
});
app.post("/api/analyze", analyzeRateLimit, async (req, res) => {
  const reference = req.body?.reference;
  let activeLock = null;
  let releaseLock = null;
  try {
    const verse = await getSourceVerse(reference);
    const sourceArchive = await getQuranSource();
    const contextVerses = await Promise.all(sourceArchive.rows.filter(row => row.sura_no === verse.sura_no && Math.abs(row.aya_no - verse.aya_no) <= 5).map(async row => ({ ayah: row.aya_no, arabic: row.aya_text, translation: await getElmaliliAyah(row.sura_no, row.aya_no).catch(() => "") })));
    const archived = await readArchive(reference);
    if (archived) return res.json({ source: "archive", document: archived });
    const running = analysisLocks.get(reference);
    if (running) {
      await running;
      const completed = await readArchive(reference);
      if (completed) return res.json({ source: "archive", document: completed });
    }
    activeLock = new Promise(resolve => { releaseLock = resolve; });
    analysisLocks.set(reference, activeLock);
    if (!process.env.GITHUB_TOKEN) return res.status(503).json({ error: "GitHub arşiv anahtarı tanımlı değil; analiz başlatılmadı." });
    if (AI_MODEL_BLOCKED) return res.status(403).json({ error: "Astra modeli 4T projesinde devre dışıdır." });
    if (!AI_BASE_URL || !AI_MODEL || !process.env.AI_API_KEY) return res.status(503).json({ error: "AI sağlayıcısı henüz yapılandırılmadı." });

    const prompt = `4T için yalnızca aşağıdaki beş bölümden oluşan, ayet merkezli, güvenilir ve anlaşılır bir araştırma hazırla. Türkçe yaz. Gereksiz akademik anlatımdan kaçın. Her bölüm kısa, net ve okuyucunun Arapça bilmediği varsayımıyla hazırlanmalı. Ayetin bütün kelimelerini atlama; kelime listesi gerektiğinde diğer bölümlerden uzun olabilir.

KESİN SINIR:
- Tefsir, müfessir görüşü, dinî hüküm, ahlaki öğüt, tasavvufî/işârî/sembolik yorum üretme.
- Eski araştırma şablonunu kullanma. Sarf, nahiv, belâgat, Câhiliye şiiri, kök ağı, hukuki/ahlaki çıkarım veya derin sembolik okuma başlıkları oluşturma.
- Üstte gösterilen Arapça ayeti veya Elmalılı mealini tekrar etme.
- Sure ve ayet referanslarını "2:3" biçiminde değil, "Bakara suresinin 3. ayeti" şeklinde yaz.
- Kaynak, rivayet, ayet bağlantısı veya dil bilgisi iddiası uydurma.

1. KELİME KELİME ANLAM:
- Ayetteki bütün Arapça kelimeleri, ayetteki sıralarıyla tek tek yaz; hiçbir kelimeyi atlama.
- Her kelimenin karşısına yalnızca o kelimenin biçimi için güvenilir klasik Arapça sözlüklerde (özellikle Lisânü’l-Arab, Tâcü’l-Arûs, Müfredât ve temel sözlükler) doğrulanabilen gerçek Türkçe anlamlarını yaz.
- Bir kelimenin birden fazla gerçek sözlük anlamı varsa bunları aynı satırda virgülle ayırarak göster. Anlamları kökün bütün türevleriyle karıştırma; aynı kökten gelen fakat incelenen kelime biçimine ait olmayan anlamları ekleme.
- Tahmin, serbest çağrışım, tefsir yorumu veya sırf listeyi uzatmak için anlam üretme. Sözlük dayanağı bulunmayan karşılığı yazma.
- "Tanrı" kelimesini hiçbir bölümde kullanma. الله ve Allah için yalnızca "Allah" yaz. بالله gibi çekimli biçimleri "Allah'a", "Allah ile" gibi doğru Türkçe karşılıklarla ver.
- الصلاة ve الزكاة gibi kelimelerde doğrulanmış sözlük anlamlarının gerçek çeşitliliğini göster; örnekleri otomatik kalıp olarak uygulama. Her kelimeyi kendi biçimine ve sözlük kayıtlarına göre değerlendir.
- Kesin biçim: "Arapça kelime — Türkçe anlam 1, Türkçe anlam 2, Türkçe anlam 3".
- "Bu ayetteki karşılığı", "bağlamdaki anlamı", "burada şu anlama gelir" gibi ikinci bir açıklama veya etiket kesinlikle yazma. Her kelimenin anlamlarını bir kez ver; aynı anlamı başka ifadeyle tekrar etme.
- Bu bölümde yalnızca kelime ve Türkçe anlamları bulunsun. Açıklama cümlesi, tefsir, gramer, bağlam yorumu veya başka ayet bağlantısı ekleme.
2. AYETİN KONUSU VE KUR'AN'DA ÇAPRAZ BAĞLAM:
- Önce ayetin ana konusunu ve ele aldığı meseleyi bir-iki cümleyle belirle.
- Ardından bu konunun Kur'an'ın başka sure ve ayetlerinde nerelerde ele alındığını araştır. Çapraz bağlam kelimelerin birebir tekrarını listelemek değildir; ayetin konusu ve düşünce akışı bakımından gerçek ilişkili ayetleri bul.
- Her bağlantıda sure adı ve ayet numarasını yaz; ilgili ayetin konuyla ilişkisini ve aynı konuyu hangi açıdan ele aldığını kısa, açık Türkçeyle açıkla.
- İlgisiz ayetleri sırf benzer bir kelime geçtiği için ekleme. Emin olmadığın referansı verme.

3. AYETİN BAĞLAMI (SİYAK-SİBAK):
- Bu bölüm tek başlık ve tek JSON girdisi olacak. Başlık tam olarak "Ayetin Bağlamı (Siyak-Sibak)" olsun.
- İncelenen ayeti merkez al; önceki ve sonraki ayetleri yalnızca bu ayetin doğru anlaşılmasına katkı sağladıkları ölçüde kullan.
- Gerekli yakın ayetlerin hem Arapça metnini hem Elmalılı mealini BAĞLAM VERİSİ'nden oku. Bağlamı tahmin etme; ayetlerin gerçek içeriğine dayan.
- Kısa ve tek bir bütün hâlinde açıkla: Öncesinde hangi konu/ifade hazırlanıyor, incelenen ayet bu akışta ne söylüyor, sonrasında konu nasıl devam ediyor? Bu üç aşamayı ayrı ayrı başlıklandırma veya üç ayrı özet yazma.
- Mevcut ayeti tek başına okuyan kişinin yanlış anlamasını önleyecek kadar açıklama yap; ayetin anlamını genişletip başka bir konuya dönüştürme.
- Yalnızca anlam için gerekli ayet aralığını belirt. Her yakın ayeti tek tek sıralama; örneğin "Bakara suresinin 183-186. ayetlerinde..." biçiminde topluca referans ver.
- Önceki veya sonraki ayetle anlamlı bir bağ yoksa yapay bağ kurma; bunu kısa ve açık biçimde belirt.
- Hedef: ayetin öncesi ve sonrasıyla birlikte ne anlattığını okuyucuya tek okumada kavratmak. Kısa, öz ve ayete özgü yaz.

4. DİL BİLİMİ VE ANLAMIN AÇIKLANMASI:
- Bu bölüm yalnızca ayetin Arapça kuruluşunun anlamı nasıl oluşturduğunu açıklasın. Kelime kelime bölümündeki sözlük anlamlarını yeniden listeleme; meal veya tefsir tekrarı yapma.
- Açıklamaları ayetteki somut Arapça kelime ve ifadelere dayandır. Her tespitte ilgili Arapça ifadeyi göster, Türkçe temel karşılığını ver ve cümledeki işlevinin anlamı nasıl etkilediğini açıkla.
- Fiil, özne, nesne, zamir göndergesi, tekil-çoğul, belirli-belirsiz kullanım, olumsuzluk, bağlaç, vurgu ve kelime sırası gibi özellikleri yalnızca ayette gerçekten varsa ve anlamı açıklıyorsa ele al.
- Kelimenin sözlükteki geniş anlamı ile bu cümlede kazandığı anlamı ayır. Kelimenin sözlük anlamları zaten ilk bölümde verildiğinden burada yalnızca bağlam ve cümle içindeki kullanımını açıkla.
- Kelimesi kelimesine Türkçe aktarım ile doğal Türkçe ifade arasında anlam farkı varsa, farkı kısa örnekle göster.
- Arapça bilmeyen bir okuyucunun anlayacağı sade Türkçe kullan. Teknik terim kullanman gerekirse hemen Türkçesini açıkla; gramer dersi, terim yığını veya soyut akademik anlatım yazma.
- Aynı açıklamayı farklı başlıklarda tekrarlama. Her alt başlık farklı bir noktayı açıklasın; ayette açıklanmaya değer bir özellik yoksa o alt başlığı doldurmak için yapay yorum üretme.
- Doğrulanmamış etimoloji, kök iddiası, dilbilgisi kuralı veya metinde bulunmayan unsur ekleme. Emin olmadığın tespiti yazma.
- Üç alt başlığı ve sırasını aynen koru:
  1) "Dil bilimi ve anlamın açıklanması": Ayetin cümle kuruluşunun genel anlam akışını sade biçimde açıkla.
  2) "Kelime ve ifade incelemesi": Anlamı belirleyen önemli kelime/ifadelerin cümledeki kullanımını ayrı ayrı açıkla; sözlük listesini tekrar etme.
  3) "Cümle yapısı ve anlam etkisi": Özne-fiil-nesne ilişkisi, zamirler, bağlaçlar, olumsuzluk, vurgu ve kelime sırasının anlam üzerindeki somut etkisini açıkla.
- Bu üç başlığı birleştirme, silme, yeniden adlandırma veya başka başlık ekleme. İçerikleri birbirini tekrar etmeyecek şekilde temiz ve ayete özgü tut.

5. İNİŞ BİLGİSİ:
- "Mekki / Medeni" ve "İniş sebebi" alt başlıklarını koru; birbirine karıştırma.
- MEKKÎ / MEDENÎ: Yalnızca "Mekkî" veya "Medenî" demekle yetinme. Önce hicretten önce/sonra oluşunu belirt; ardından ayetin/surenin bilinen tarihsel dönemini ve güvenilir kaynakların ilişkilendirdiği olay veya şartları bir-iki kısa cümleyle açıkla.
- Tarihsel çerçeve için varsa savaş, hicret, antlaşma, Müslüman topluluğun oluşumu, müşrik baskısı veya belirli bir olayla ilişkisini belirt. Olayın ayetin inişine doğrudan sebep olduğu kanıtlanmıyorsa "şu olaydan sonra/şu dönemde" gibi kronolojik bağ kur; "bu olay sebebiyle indi" deme.
- Ayetin kesin iniş tarihi bilinmiyorsa kesin tarih uydurma. Sure genel olarak Mekkî/Medenî kabul ediliyorsa bunu açıkça "sure genel sınıflandırmasına göre" diye belirt; ayetin özel zamanı konusunda kesinlik iddia etme.
- Dönem veya olay bağlantısı kaynaklarda ihtilaflıysa bunu kısa biçimde belirt. Sırf boşluğu doldurmak için tarihsel arka plan üretme.
- İNİŞ SEBEBİ: Bu başlıkta önce klasik esbâb-ı nüzûl kaynaklarında ve güvenilir hadis/tefsir rivayetlerinde ayete doğrudan bağlanan anlatımları araştır. Özellikle Vâhidî, Süyûtî, Taberî ve ilgili sahih hadis kaynaklarında aktarılan rivayetleri dikkate al.
- Bir rivayet varsa olayın özünü, rivayetin kime dayandırıldığını ve kaynağını kısa biçimde yaz. Rivayetin sıhhat durumu veya isnadı hakkında kaynakta değerlendirme varsa bunu belirt; farklı rivayetler varsa aralarındaki farkı karıştırmadan özetle.
- Ayetin konusuyla ilgili genel tarihsel olayları, doğrudan nüzul sebebi rivayetiymiş gibi sunma. Birden fazla rivayeti tek kesin olay gibi birleştirme.
- Kaynakta açıkça sebeb-i nüzul rivayeti bulunmadığını doğrulamadan "Bu ayet için doğrulanmış özel bir iniş sebebi bilinmiyor." deme. Kaynaklarda özel bir rivayet bulunamadığında daha ihtiyatlı biçimde "İncelenen kaynaklarda bu ayete bağlanan özel bir nüzul rivayeti tespit edilemedi." yaz.
- "Her ayetin mutlaka özel bir nüzul sebebi vardır" varsayımını da yapma. Rivayet varsa aktar; yoksa yokluğunu kaynak taramasının sınırını belirterek ifade et.
- Sure sınıflandırmasını özel iniş sebebi gibi sunma.

BAĞLAM VERİSİ:
${JSON.stringify(contextVerses)}

İNCELEME:
Sure adı: ${verse.sura_name_tr || verse.sura_name || "Sure adı kaynakta belirtilmemiş"}
Sure ve ayet: ${reference}
Arapça: ${verse.aya_text}

YALNIZCA geçerli JSON döndür. Şema:
{
 "reference":"${reference}",
 "arabic":${JSON.stringify(verse.aya_text)},
 "sections":{
  "kelime_kelime_anlam":[{"heading":"Kelime kelime anlam","content":"..."}],
  "ayet_konusu_capraz_baglam":[{"heading":"Ayetin konusu","content":"..."},{"heading":"Kur'an'da çapraz bağlam","content":"..."}],
  "siyak_sibak":[{"heading":"Ayetin Bağlamı (Siyak-Sibak)","content":"..."}],
  "dil_bilimi":[{"heading":"Dil bilimi ve anlamın açıklanması","content":"..."},{"heading":"Kelime ve ifade incelemesi","content":"..."},{"heading":"Cümle yapısı ve anlam etkisi","content":"..."}],
  "inis_bilgisi":[{"heading":"Mekki / Medeni","content":"..."},{"heading":"İniş sebebi","content":"..."}]
 }
}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    let response;
    try {
      response = await fetch(`${AI_BASE_URL}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.AI_API_KEY}` },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: [
            { role: "system", content: "Yanıtın yalnızca geçerli JSON olsun." },
            { role: "user", content: prompt }
          ],
          reasoning_effort: "low",
          max_completion_tokens: MAX_TOKENS,
          response_format: { type: "json_object" }
        })
      });
    } finally { clearTimeout(timer); }
    if (!response.ok) {
      const providerError = await response.json().catch(() => null);
      const detail = providerError?.error?.message || providerError?.message || "Sağlayıcı ayrıntı vermedi.";
      const error = new Error(`OpenAI API ${response.status}: ${String(detail).slice(0, 700)}`);
      error.status = response.status;
      throw error;
    }
    const payload = await response.json();
    const raw = payload.choices?.[0]?.message?.content;
    if (typeof raw !== "string" || !raw.trim()) { const finish = payload.choices?.[0]?.finish_reason || "bilinmiyor"; const usage = payload.usage?.completion_tokens; throw new Error(`AI yanıtı boş döndü (finish_reason: ${finish}${usage != null ? `, completion_tokens: ${usage}` : ""}).`); }
    const cleaned = raw.replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\`\`\`\s*$/, "");
    const document = replaceForbiddenTerm(JSON.parse(cleaned));
    if (!document || typeof document !== "object" || !document.sections) throw new Error("AI analiz çıktısının yapısı geçersiz.");
    delete document.translation;
    document.analysisSchemaVersion = ANALYSIS_SCHEMA_VERSION;
    document.reference = reference;
    document.arabic = verse.aya_text;
    document.source = "KFGQPC Hafs Smart v0.8";
    document.sourceVerification = "AI tarafından üretilmiştir; bağımsız kaynak doğrulaması yapılmamıştır.";
    document.sourceCommit = KFGQPC_COMMIT;
    document.createdAt = new Date().toISOString();
    await saveArchive(reference, document);
    res.status(201).json({ source: "generated-and-archived", document });
  } catch (error) {
    if (error.status === 409 && reference) {
      try {
        const completed = await readArchive(reference);
        if (completed) return res.json({ source: "archive", document: completed });
      } catch {}
    }
    res.status(error.status || 502).json({
      error: error.name === "AbortError" ? "Analiz zaman aşımına uğradı." : error.message
    });
  } finally {
    if (activeLock) {
      if (analysisLocks.get(reference) === activeLock) analysisLocks.delete(reference);
      releaseLock?.();
    }
  }
});


app.post("/api/revisions/:reference", async (req, res) => {
  try {
    await getSourceVerse(req.params.reference);
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    const corrections = req.body?.corrections;
    if (!note || note.length > 2000) return res.status(400).json({ error: "Düzeltme notu 1–2.000 karakter olmalı." });
    if (corrections != null && (typeof corrections !== "object" || Array.isArray(corrections))) {
      return res.status(400).json({ error: "Düzeltmeler JSON nesnesi olmalı." });
    }
    const revision = {
      reference: req.params.reference,
      note,
      corrections: corrections || {},
      createdAt: new Date().toISOString(),
      type: "manual-review-revision",
      supersedes: "none; original archive record remains immutable"
    };
    const path = await saveRevision(req.params.reference, revision);
    res.status(201).json({ ok: true, path, revision });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`4T listening on ${PORT}`));
