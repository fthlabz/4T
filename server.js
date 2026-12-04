import express from "express";
import { timingSafeEqual } from "node:crypto";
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
const MAX_TOKENS = Math.min(12000, Math.max(4000, Number(process.env.AI_MAX_TOKENS || 10000)));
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

function hasValidAnalysisAccess(req) {
  const expected = process.env.ANALYZE_ACCESS_TOKEN || "";
  const supplied = req.get("x-4t-access-key") || "";
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}
function requireAnalysisAccess(req, res, next) {
  if (!process.env.ANALYZE_ACCESS_TOKEN) return res.status(503).json({ error: "Analiz erişim anahtarı Render ortamında tanımlanmamış." });
  if (!hasValidAnalysisAccess(req)) return res.status(401).json({ error: "Analiz erişim anahtarı geçersiz. Yeniden gir." });
  next();
}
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
function archivePath(reference) {
  const [surah, ayah] = reference.split(":").map(Number);
  return `archives/${surah}/${ayah}.json`;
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
  const allowed = ["lafzi_anlam_ve_baglam","anahtar_kavramlar_ve_kok_agi","belagat_ve_semantik_gerilim","hukuki_ahlaki_cikarimlar","derin_sembolik_okuma"];
  const sections = {};
  for (const key of allowed) if (document.sections && Object.prototype.hasOwnProperty.call(document.sections, key)) sections[key] = document.sections[key];
  if (Object.keys(sections).length === 0) return null;
  return { ...document, sections };
}
async function saveArchive(reference, document) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}`;
  const headers = { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}` };
  const existing = await fetch(`${url}?ref=${encodeURIComponent(ARCHIVE_BRANCH)}`, { headers });
  if (existing.ok) {
    const error = new Error("Bu ayetin arşiv kaydı zaten var; mevcut kayıt korunuyor.");
    error.status = 409;
    throw error;
  }
  if (existing.status !== 404) throw new Error("Arşivde mevcut kayıt kontrol edilemedi.");
  try {
    await githubRequest(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Add Quran research ${reference}`,
        content: Buffer.from(JSON.stringify(document, null, 2), "utf8").toString("base64"),
        branch: ARCHIVE_BRANCH
      })
    });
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
    analysisAccessConfigured: Boolean(process.env.ANALYZE_ACCESS_TOKEN),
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
app.post("/api/analyze", requireAnalysisAccess, analyzeRateLimit, async (req, res) => {
  const reference = req.body?.reference;
  let activeLock = null;
  let releaseLock = null;
  try {
    const verse = await getSourceVerse(reference);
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

    const prompt = `4T için yalnızca aşağıdaki BEŞ ana başlıkta ayet merkezli, kısa ve derinlikli bir araştırma üret. Başlık ekleme, çıkarma, bölme veya birleştirme. Her başlıkta en fazla 2-4 kısa madde kullan; ayetle ilgisizse zorla doldurma.

GENEL KURALLAR:
- Arapça ayet metnini aynen koru.
- Elmalılı meali uygulamanın yerel arşivinden gösterilir; sen birinci başlık altında kelime kelime lafzî karşılığı ve kısa lafzî anlamı üret.
- Birinci başlıkta meâl, lafzî karşılık, siyak-sibak ve nüzul bağlamını birlikte ele al. Nüzul sebebi/tarihi hakkında güvenilir bilgi yoksa rivayet veya tarih uydurma; bunu kısa ve açık belirt.
- İkinci başlıkta anahtar kelimelerin kökünü, etimolojisini ve Kur’an içindeki kullanımlarını karşılaştır.
- Üçüncü başlıkta belâgat, vurgu, ifade tercihleri, zıtlıklar ve semantik gerilimi birlikte incele.
- Dördüncü başlıkta ayetin açıkça ortaya koyduğu hukuki ve ahlaki kural, sınır veya sorumluluğu ayır. Açık hüküm yoksa fıkhî hüküm icat etme.
- Beşinci başlıkta metne dayalı derin/sembolik okumayı sun; bunu kesin tarihsel bilgi veya ayetin tek anlamı gibi gösterme.
- Aynı bilgiyi farklı başlıklarda tekrarlama. Kaynakça, dipnot, ek başlık veya altıncı bölüm oluşturma.
- Ayet dışı bilgi, rivayet, tarih, kıraat, şiir veya kaynak uydurma. Kesin olmayan yorumu kesin bilgi gibi sunma.
- Çıktı yalnızca geçerli JSON olsun.

Referans: ${reference}
KFGQPC Hafs Smart kaynak metni: ${verse.aya_text}
İmlaî arama metni: ${verse.aya_text_emlaey}

JSON ŞEMASI:
{
 "reference":"${reference}",
 "arabic":${JSON.stringify(verse.aya_text)},
 "sections":{
  "lafzi_anlam_ve_baglam":[],
  "anahtar_kavramlar_ve_kok_agi":[],
  "belagat_ve_semantik_gerilim":[],
  "hukuki_ahlaki_cikarimlar":[],
  "derin_sembolik_okuma":[]
 }
}

ÇIKTI KISITLARI:
- sections yalnızca yukarıdaki beş anahtarı içersin.
- Her madde kısa, açık ve ayete doğrudan bağlı olsun.
- sources, uncertainties, dipnot, bibliyografya veya başka alan üretme.`;mport express from "express";
import { timingSafeEqual } from "node:crypto";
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
const MAX_TOKENS = Math.min(12000, Math.max(4000, Number(process.env.AI_MAX_TOKENS || 10000)));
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

function hasValidAnalysisAccess(req) {
  const expected = process.env.ANALYZE_ACCESS_TOKEN || "";
  const supplied = req.get("x-4t-access-key") || "";
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}
function requireAnalysisAccess(req, res, next) {
  if (!process.env.ANALYZE_ACCESS_TOKEN) return res.status(503).json({ error: "Analiz erişim anahtarı Render ortamında tanımlanmamış." });
  if (!hasValidAnalysisAccess(req)) return res.status(401).json({ error: "Analiz erişim anahtarı geçersiz. Yeniden gir." });
  next();
}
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
function archivePath(reference) {
  const [surah, ayah] = reference.split(":").map(Number);
  return `archives/${surah}/${ayah}.json`;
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
  return JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
}
async function saveArchive(reference, document) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}`;
  const headers = { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}` };
  const existing = await fetch(`${url}?ref=${encodeURIComponent(ARCHIVE_BRANCH)}`, { headers });
  if (existing.ok) {
    const error = new Error("Bu ayetin arşiv kaydı zaten var; mevcut kayıt korunuyor.");
    error.status = 409;
    throw error;
  }
  if (existing.status !== 404) throw new Error("Arşivde mevcut kayıt kontrol edilemedi.");
  try {
    await githubRequest(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `Add Quran research ${reference}`,
        content: Buffer.from(JSON.stringify(document, null, 2), "utf8").toString("base64"),
        branch: ARCHIVE_BRANCH
      })
    });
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
    analysisAccessConfigured: Boolean(process.env.ANALYZE_ACCESS_TOKEN),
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
app.post("/api/analyze", requireAnalysisAccess, analyzeRateLimit, async (req, res) => {
  const reference = req.body?.reference;
  let activeLock = null;
  let releaseLock = null;
  try {
    const verse = await getSourceVerse(reference);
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

    const prompt = `4T akademik Kur'an araştırma motorusun. Kullanıcının belirlediği 14 maddelik çerçeveyi ayrıntılı, numaralı başlıklar ve madde işaretleriyle uygula. Dil Türkçe; terminoloji akademik ve tutarlı olsun.

ARAŞTIRMA YÖNTEMİ VE KAYNAK HİYERARŞİSİ:
1) Önce ayetin Arapça lafzını, sure içi bağlamını ve Kur'an içi paralellerini esas al.
2) Klasik İslam kaynaklarını doğrudan ilgili ayet/bölüm üzerinden değerlendir: Taberî, Mâtürîdî, Zemahşerî, Râzî, Kurtubî, İbn Atıyye, İbn Kesîr, Ebû Hayyân, Beğavî, Âlûsî; işârî yorumda Kuşeyrî ve İbn Acîbe. Her müfessir her ayet için zorunlu değildir; gerçekten katkı sunduğu yerde kullan.
3) Dil ve sözlükte Sîbeveyhi, Halîl b. Ahmed (Kitâbü'l-Ayn), İbn Fâris (Mekâyîsü'l-Luğa), Râgıb el-İsfahânî (el-Müfredât), İbn Manzûr (Lisânü'l-Arab), Zebîdî (Tâcü'l-Arûs), Lane (Arabic-English Lexicon) ve Hans Wehr'i uygun oldukları kapsamda kullan. Kur'an'a özgü anlam için genel sözlük anlamını tek başına yeterli sayma.
4) Akademik/filolojik araştırmada şu uluslararası kaynakları dikkate al:
- Corpus Coranicum (Berlin-Brandenburg Academy of Sciences and Humanities projesinin devam eden açık dijital yayını): erken mushaf tanıkları, yazma katalogları, kıraat/okuma varyantları, Kur'an çevresindeki metinler ve kronolojik-edebî sure yorumları. https://corpuscoranicum.org/en
- Quranic Arabic Corpus (University of Leeds araştırma projesi): kelime bazında morfoloji, i'rab/sentaks, bağımlılık ağacı ve kavram ontolojisi. https://corpus.quran.com/documentation/
- Brill Qur'anic Studies Online: Encyclopaedia of the Qur'an, Dictionary of Qur'anic Usage, Qur'an Concordance ve hadis referans araçları. Bazı içerikler abonelik gerektirir; erişilmemiş maddeyi okunmuş gibi aktarma. https://brill.com/qso
- International Qur'anic Studies Association (IQSA): hakemli yayınlar ve alanın araştırma kaynaklarına yönlendirmeler. https://iqsaweb.org/publications/links/
- Journal of Qur'anic Studies (SOAS / Edinburgh University Press): hakemli akademik makaleler; yalnızca gerçekten erişilen makaleyi belirli iddia için kullan.
- Modern akademik literatürden, soruya göre Andrew Rippin (tafsir ve esbâb literatürü), Nicolai Sinai ve Angelika Neuwirth (Kur'an'ın edebî/tarihsel bağlamı), Behnam Sadeghi (kronoloji/metin tarihi), Gabriel Said Reynolds (tarihsel bağlam ve tefsir tarihi), François Déroche (erken mushaflar) gibi araştırmacıların ilgili çalışmalarını değerlendir. İsimleri otorite süsü olarak kullanma; ilgili eser ve iddia bağlantısı olmalı.
5) Esbâb-ı nüzûl ve hadis için Vâhidî, Süyûtî, Taberî ve klasik hadis külliyatını; rivayet isnadı, varyantı ve hadis değerlendirmesini birbirinden ayırarak incele. Andrew Rippin'in "The Function of asbāb al-nuzūl in Qur'anic exegesis" çalışması esbâb rivayetlerinin tefsirdeki işlevini metodolojik olarak değerlendirmek için kullanılabilir.
6) Câhiliye şiiri, lehçe ve geç antik çağ paralellerinde Corpus Coranicum'un "Texts from the World of the Qur'an" veritabanı ve hakemli filolojik yayınlar gibi birincil/akademik kanıt ara. Benzerlik tek başına doğrudan alıntı, etki veya tarihsel bağ kanıtı değildir.
7) Bir kaynak ücretli/kapalıysa, tam metnine erişimin yoksa veya ilgili maddeyi kontrol etmediysen "bu kaynakta doğrulandı" deme. Bibliyografik olarak bilinen kaynak ile bu ayet için fiilen incelenmiş kaynak ayrımını açık tut.

KATI DOĞRULUK KURALLARI:
- Verilen Arapça ayet metnini aynen koru; değiştirme veya tamamlamaya çalışma.
- Temel meal AI tarafından üretilmez; uygulamanın yerel Elmalılı meal kaynağından gelir. Bu bölümde yalnızca kelime kelime lafzî çeviri ve dil çözümlemesi yap.
- Rivayet, nüzul olayı, tarih, lehçe, kıraat, şiir beyti, kök sayısı, gramer kuralı, eser/sayfa/cilt/hadis numarası UYDURMA.
- Bir eserin adını bilmek, o eserdeki ilgili bilgiyi doğrulamış olmak değildir. Erişmediğin metni okumuş gibi gösterme.
- Her önemli iddiayı mümkünse müellif, eser, sure/ayet veya bölüm bilgisiyle ilişkilendir. Erişmediğin sayfa numarasını üretme.
- Kaynaktan doğrudan gelen bilgi, müfessirin yorumu, modern akademik değerlendirme ve senin analitik çıkarımını açıkça ayır.
- İhtilaflı rivayetleri tek görüş gibi sunma. Rivayet metni, isnat ve müellifin sıhhat/değerlendirmesini ayrı göster.
- Kaynak bulamadığında boşluk doldurma; "Bu konuda doğrudan doğrulanabilir kaynak bulunamadı" de.
- İşârî yorumları zahirî/lügavî anlamdan ayrı tut. Fıkhî görüşü mezhep ve müellif nispetiyle ver.
- Ayette bulunmayan odak kelime veya yapay belagat sanatı icat etme.
- Her başlık ayrıntılı olsun; genel-geçer, kısa ve yüzeysel paragraflarla geçiştirme.

Referans: ${reference}
KFGQPC Hafs Smart kaynak metni: ${verse.aya_text}
İmlaî arama metni: ${verse.aya_text_emlaey}

JSON ŞEMASI:
{
 "reference":"${reference}",
 "arabic":${JSON.stringify(verse.aya_text)},
 "sections":{
  "lafzi_meal":"",
  "sarf_nahiv":"",
  "etimoloji_cahiliye":"",
  "kuran_ici_kok_ve_kavram_agi":"",
  "nuzul_kronolojisi":"",
  "esbab_i_nuzul":"",
  "siyak_sibak":"",
  "kuranin_kuranla_tefsiri":"",
  "belagat":"",
  "ontolojik_ahlaki_hukuki":"",
  "isari_tasavvufi":"",
  "semantik_karsitlik":{"tibak":"","mukabele":"","mesani":""},
  "odak_kelime_incelemesi":""
 },
 "sources":[
  {"author":"","work":"","specific_reference":"","supports":"","source_type":"primary|academic|corpus|lexicon|hadith","access_status":"consulted|bibliographic_only|not_accessible","url":""}
 ],
 "uncertainties":[]
}

BÖLÜM DÜZENİ:
2. Temel Meal ve Lafzî (Kelime Kelime) Çeviri: Uygulama Elmalılı mealini ayrı gösterir. Burada ayetteki tüm kelime, edat, zamir ve fiilleri mushaf sırasıyla Arapça yazım, okunuş ve bağlamdaki karşılığıyla açıkla.
3. Morfolojik (Sarf) ve Nahiv (Sentaktik) Analizi: Kök, bâb, vezin, çekim, i'rab, cümle görevi; yalnızca gerçekten gerekli ve doğrulanabilen kıraat notları.
4. Etimoloji ve Câhiliye Dönemi Kullanımı: Klasik sözlüklerdeki kök anlamları, erken Arapça ve doğrulanabilen Câhiliye kullanımı. Şiir/lehçe örneği için kaynak belirt.
5. Kur’an İçi Kök ve Kavram Ağı: Kökün Kur'an'daki kullanımları, referansları ve bağlam farklılıkları. Sayısal sıklığı doğrulamadan sayı verme.
6. Nüzul Kronolojisi: Sure/ayet tarihlendirmesi, kullanılan kronoloji geleneği ve modern akademik ihtilaflar.
7. Esbâb-ı Nüzûl ve Tarihsel Bağlam: Rivayet, ravi, eser, isnat/değerlendirme ve tarihsel bağlam. Özel sebep yoksa açıkça belirt.
8. Siyak ve Sibak: Önceki/sonraki ayetler, sure içi yapı ve söylem ilişkisi.
9. Kur’an'ın Kur’an'la Tefsiri: Paralel ayetleri Arapça ibare, referans ve ilişki gerekçesiyle ver.
10. Belâgat ve Edebî Analiz: Tespit edilen sanat/üslup ve dilsel gerekçesi; kaynak yoksa sanat icat etme.
11. Ontolojik, Ahlaki ve Hukuki Çıkarımlar: Açık anlam, tefsir yorumu ve fıkhî çıkarımı ayrı etiketle.
12. İşârî ve Tasavvufî Yorum: Yalnızca belirli müfessir ve eserlerde izlenebilen yorumlar.
13. Semantik Karşıtlık ve Kavramsal Çiftler (Mesânî): Tıbâk, mukabele, mesânîyi ayrı incele; bulunmuyorsa bulunmadığını söyle.
14. Ayetin Özü Olan Kelimenin İncelemesi: Ayetin içinden merkezi kelimeyi gerekçeyle seç; kök, sarf, nahiv, sözlük, kıraat, lehçe ve tarihsel kullanıma önceki bölümleri tekrar etmeden derinlemesine bak.

ÇIKTI KURALI:
- sections alanı 3–14 arasındaki bütün başlıkları eksiksiz taşısın; lafzi_meal 2. bölümün lafzî alt bölümüdür.
- Her bölümde madde işaretleri kullan ve birden çok alt iddia varsa ayrı satırlara böl.
- sources dizisi, analizde fiilen kullanılan ve iddiaları destekleyen kaynakları en sona taşımak üzere hazırlanır. Her kaynak için müellif/kurum, eser/veri tabanı, tam olarak hangi iddiayı desteklediği, kaynak türü ve erişim durumunu yaz.
- Yalnızca bibliyografik olarak bilinen fakat bu analizde kontrol edilmeyen kaynakları "bibliographic_only" diye işaretle; bunları fiilen kullanılmış kaynak gibi sunma.
- uncertainties dizisine doğrulanamayan, ihtilaflı veya erişilemeyen önemli noktaları ekle.
- Çıktı yalnızca geçerli JSON olsun; JSON dışında açıklama yazma.`;



    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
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
    const document = JSON.parse(cleaned);
    if (!document || typeof document !== "object" || !document.sections) throw new Error("AI analiz çıktısının yapısı geçersiz.");
    delete document.translation;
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


app.post("/api/revisions/:reference", requireAnalysisAccess, async (req, res) => {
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
