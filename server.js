import express from "express";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const OWNER = process.env.GITHUB_OWNER || "fthlabz";
const REPO = process.env.GITHUB_REPO || "4T";
const ARCHIVE_BRANCH = process.env.ARCHIVE_BRANCH || "research-archive";
const ANALYZE_DAILY_LIMIT = Math.min(50, Math.max(1, Number(process.env.ANALYZE_DAILY_LIMIT || 25)));
const AI_BASE_URL = (process.env.AI_BASE_URL || "").replace(/\/$/, "");
const AI_MODEL = process.env.AI_MODEL || "";
const AI_MODEL_BLOCKED = /astra/i.test(AI_MODEL);
const MAX_TOKENS = Math.min(8000, Math.max(3000, Number(process.env.AI_MAX_TOKENS || 6000)));
const ANALYSIS_SCHEMA_VERSION = "2026-12-23-v24";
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
  if (minute.count > 3) return res.status(429).json({ error: "Bir dakikada en fazla 3 yeni akademik çeviri isteği gönderilebilir." });
  const day = new Date().toISOString().slice(0, 10);
  if (analyzeDaily.day !== day) analyzeDaily = { day, total: 0, byIp: new Map() };
  const ipCount = analyzeDaily.byIp.get(ip) || 0;
  if (analyzeDaily.total >= ANALYZE_DAILY_LIMIT) return res.status(429).json({ error: "Günlük toplam yeni çeviri sınırına ulaşıldı. Arşiv kayıtları okunmaya devam eder." });
  if (ipCount >= ANALYZE_DAILY_LIMIT) return res.status(429).json({ error: "Bu bağlantı için günlük yeni çeviri sınırına ulaşıldı." });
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
  const reference = String(surahNumber) + ":" + String(ayahNumber);
  const text = byReference.get(reference);
  if (!text) {
    const error = new Error("Elmalılı arşivinde " + reference + " ayeti bulunamadı.");
    error.status = 404;
    throw error;
  }
  return text;
}

async function getElmaliliRange(surahNumber, ayahNumber) {
  const { byReference } = await getElmaliliArchive();
  const reference = String(surahNumber) + ":" + String(ayahNumber);
  const translation = byReference.get(reference);
  if (!translation) {
    const error = new Error("Elmalılı arşivinde " + reference + " ayeti bulunamadı.");
    error.status = 404;
    throw error;
  }
  let from = ayahNumber;
  let to = ayahNumber;
  while (from > 1 && byReference.get(String(surahNumber) + ":" + String(from - 1)) === translation) from--;
  while (byReference.get(String(surahNumber) + ":" + String(to + 1)) === translation) to++;
  return { from, to, translation };
}

async function getElmaliliSurah(surahNumber) {
  const { byReference } = await getElmaliliArchive();
  const translations = {};
  for (const [reference, text] of byReference) {
    const [surah, ayah] = reference.split(":").map(Number);
    if (surah === surahNumber) translations[String(ayah)] = text;
  }
  if (!Object.keys(translations).length) throw new Error("Elmalılı arşivinde bu sureye ait meal bulunamadı.");
  const ranges = {};
  for (const [ayahText, text] of Object.entries(translations)) {
    const ayah = Number(ayahText);
    let from = ayah;
    let to = ayah;
    while (from > 1 && translations[String(from - 1)] === text) from--;
    while (translations[String(to + 1)] === text) to++;
    ranges[ayahText] = { from, to };
  }
  return { translations, ranges };
}

function arabicBase(value) {
  return String(value || "").normalize("NFD")
    .replace(/[\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0640]/g, "")
    .replace(/[\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]/g, "")
    .replace(/[۞۩،؛,.!?؟]/g, "")
    .normalize("NFC");
}
function restoreWordHarakat(document, verse) {
  if (!Array.isArray(document?.wordAnalysis) || !verse?.aya_text_emlaey) return document;
  const sourceWords = verse.aya_text_emlaey.split(/\s+/).filter(Boolean);
  const base = arabicBase;
  const variants = value => {
    const v = base(value);
    const out = [v];
    if (/^[وفبكل]/.test(v)) out.push(v.slice(1));
    if (/^[وف][ال]/.test(v)) out.push(v.slice(1));
    return out;
  };
  const used = new Set();
  const matched = [];
  for (const entry of document.wordAnalysis) {
    if (!entry || typeof entry.arabic !== "string") continue;
    const wanted = variants(entry.arabic);
    let match = -1;
    for (let i = 0; i < sourceWords.length; i++) {
      if (used.has(i)) continue;
      const actual = variants(sourceWords[i]);
      if (wanted.some(value => actual.includes(value))) { match = i; break; }
    }
    if (match >= 0) {
      entry.arabic = sourceWords[match];
      used.add(match);
      matched.push(entry);
    }
  }
  document.wordAnalysis = matched;
  return document;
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
  return `research/v24/${surah}-${ayah}.json`;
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
  if (!response.ok) throw new Error(`v24 çeviri arşivi okunamadı (GitHub ${response.status}).`);
  const file = await response.json();
  const document = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  if (document.analysisSchemaVersion !== ANALYSIS_SCHEMA_VERSION || document.reference !== reference) return null;
  if (typeof document.translation !== "string" || !document.translation.trim()) return null;
  if (!Array.isArray(document.wordAnalysis) || document.wordAnalysis.length === 0 || document.wordAnalysis.some(item => !item || typeof item.arabic !== "string" || !item.arabic.trim() || typeof item.literalMeaning !== "string" || !item.literalMeaning.trim() || !Array.isArray(item.alternativeMeanings) || !(typeof item.rootArabic === "string" || item.rootArabic === null) || !(typeof item.rootTransliteration === "string" || item.rootTransliteration === null) || !Array.isArray(item.rootMeanings) || item.rootMeanings.some(value => typeof value !== "string"))) return null;
  return document;
}
async function saveArchive(reference, document) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}`;
  const headers = { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}` };
  const existing = await fetch(`${url}?ref=${encodeURIComponent(ARCHIVE_BRANCH)}`, { headers });
  if (existing.ok) {
    const error = new Error("Bu ayetin v24 akademik çevirisi zaten mevcut; hiçbir kayıt üzerine yazılmadı.");
    error.status = 409;
    throw error;
  }
  if (existing.status !== 404) throw new Error("v24 arşivinde mevcut kayıt kontrol edilemedi.");
  const body = {
    message: `Write v24 academic Quran translation ${reference}`,
    content: Buffer.from(JSON.stringify(document, null, 2), "utf8").toString("base64"),
    branch: ARCHIVE_BRANCH
  };
  await githubRequest(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function saveRevision(reference, revision) {
  const [surah, ayah] = reference.split(":").map(Number);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const revisionPath = `research/v24/revisions/${surah}/${ayah}/${timestamp}.json`;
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
    archiveBranch: ARCHIVE_BRANCH,
    archiveVersion: "v24"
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
    res.json({ surah: number, source: ELMALILI_SOURCE, sourceUrl: "https://github.com/fthlabz/4T/blob/main/data/quran/elmalili_original_tr.json", sourceVersion: ELMALILI_VERSION, translations: translations.translations, ranges: translations.ranges });
  } catch (error) { res.status(error.name === "AbortError" ? 504 : 502).json({ error: error.message }); }
});
app.get("/api/translation/:reference", async (req, res) => {
  try {
    const verse = await getSourceVerse(req.params.reference);
    const range = await getElmaliliRange(verse.sura_no, verse.aya_no);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json({ reference: `${verse.sura_no}:${verse.aya_no}`, translation: range.translation, range: { from: range.from, to: range.to }, source: ELMALILI_SOURCE, sourceUrl: "https://github.com/fthlabz/4T/blob/main/data/quran/elmalili_original_tr.json", sourceVersion: ELMALILI_VERSION });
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
    const verse = await getSourceVerse(req.params.reference);
    const document = await readArchive(req.params.reference);
    if (!document) return res.status(404).json({ error: "Bu ayetin analizi henüz arşivde yok.", reference: req.params.reference });
    document.arabicEmlaey = verse.aya_text_emlaey;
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
    if (archived) { archived.arabicEmlaey = verse.aya_text_emlaey; restoreWordHarakat(archived, verse); return res.json({ source: "archive", document: archived }); }
    const running = analysisLocks.get(reference);
    if (running) {
      await running;
      const completed = await readArchive(reference);
      if (completed) { completed.arabicEmlaey = verse.aya_text_emlaey; restoreWordHarakat(completed, verse); return res.json({ source: "archive", document: completed }); }
    }
    activeLock = new Promise(resolve => { releaseLock = resolve; });
    analysisLocks.set(reference, activeLock);
    if (!process.env.GITHUB_TOKEN) return res.status(503).json({ error: "GitHub arşiv anahtarı tanımlı değil; analiz başlatılmadı." });
    if (AI_MODEL_BLOCKED) return res.status(403).json({ error: "Astra modeli 4T projesinde devre dışıdır." });
    if (!AI_BASE_URL || !AI_MODEL || !process.env.AI_API_KEY) return res.status(503).json({ error: "AI sağlayıcısı henüz yapılandırılmadı." });

    const elmaliliCurrent = await getElmaliliAyah(verse.sura_no, verse.aya_no).catch(() => "");
    const prompt = `4T v24 için verilen tek ayetin akademik temelli, doğal, eksiksiz ve Arapça metne sadık Türkçe çevirisini üret.
Görevin: Hafs rivayetine göre verilen Arapça ayeti, aşağıdaki dilbilimsel ve bağlamsal denetimlerden geçirerek Türkçeye çevir.
Yalnızca üç veri katmanı üret: (1) nihai Türkçe akademik meal, (2) ayetteki her anlamlı Arapça kelime/ifade biriminin lafzî karşılığı, (3) her kelimenin Arapça kökü ve kökün temel anlam alanı. Lafzî karşılık ile kök incelemesini birbirine karıştırma. Meal içinde, anlamı gerçekten etkileyen güçlü alternatifleri ilgili ifadenin hemen yanında kısa parantezle belirt. Parantez kullanımı serbesttir; gerektiğinde zorunludur. Parantezsiz çıktı şartı yoktur. Uzun tefsir, kaynakça veya ayet dışı açıklama üretme.

METODOLOJİ — ÇEVİRİDEN ÖNCE ARKA PLANDA UYGULA:

1. LEXİKOLOJİ VE KELİME BİÇİMİ
- Her anlam taşıyan kelimenin kökünü, türemiş biçimini, veznini/kalıbını ve cümledeki görevini değerlendir. Her kelime için kök harflerini ayrı ayrı belirle; kök ile türemiş kelimenin ayetteki biçimini karıştırma.
- Kökün sözlükteki genel anlamını, türemiş kelimenin kullanımını ve bu ayetteki bağlamsal anlamı birbirinden ayır. Kök anlamını doğrudan ayete yükleme.
- Bir kelimenin anlam alanını belirle; bağlamın desteklemediği sözlük anlamlarını çeviriye taşıma.
- İsim, fiil, masdar, ism-i fail/meful ve diğer türemiş biçimlerin anlam farklarını gözet.

2. TARİHÎ DİL VE CÂHİLİYE ARAPÇASI
- İslam öncesi Arapçadaki kullanımı ancak güvenilir biçimde belgelenmiş şiir, sözlük veya dil malzemesiyle destekleniyorsa dikkate al.
- Sonraki dönem sözlük açıklamasını otomatik olarak Câhiliye dönemine ait kanıt gibi sunma.
- Tarihî kullanım ile Kur'an dönemindeki kullanımın aynı olduğunu varsayma; anlam sürekliliği veya değişimi için kanıt yoksa çıkarım yapma.

3. KUR'AN İÇİ ANLAM VE ÇAPRAZ BAĞLAM
- Kelimenin ve ifadenin Kur'an'ın diğer yerlerindeki kullanımını, modelin güvenilir dilsel bilgisini kullanarak karşılaştır; yalnızca aynı kökü taşıyan ayetleri değil, aynı konuyu ve düşünce akışını açıklayan ilgili ayetleri de dikkate al. Sana ayrıca verilen yakın ayetleri doğrudan kullan. Erişmediğin bir veri tabanını taradığını veya bütün Kur'an ayetlerini teknik olarak sorguladığını iddia etme. Hatırlanan ayet referansından emin değilsen numara verme.
- Aynı kelimenin farklı bağlamlarda farklı anlam kazanabileceğini gözet. Bir ayetteki anlamı başka ayete otomatik olarak kopyalama.
- Kelime anlamı, cümle anlamı ve pasajın ana konusu arasında tutarlılık kur.

4. SARF VE NAHİV
- Fiilin zamanını, kipini, çatı/etken-edilgen yapısını, şahsını ve sayısını değerlendir.
- Özne, nesne, meful, mübteda-haber, sıfat-mevsuf, izafet ve cümle bağlantılarını doğru belirle.
- Zamirlerin muhtemel merciini, tekil-çoğul ve eril-dişil uyumunu denetle.
- Harf-i cerleri, bağlaçları, olumsuzluk ve şart edatlarını, vurgu parçacıklarını ve bunların anlam üzerindeki etkisini çeviride koru.
- Takdim-tehir, hazif (metinde bulunmayan unsur), takdir ve cümle içi vurgu ihtimallerini değerlendir; metinde bulunmayan ifadeyi kesin bilgi gibi ekleme.

5. BELÂGAT VE İFADE ÜSLUBU
- Yalnızca metinsel dayanağı varsa teşbih, istiare, mecaz, kinaye, yemin, tekrar, karşıtlık, takdim-tehir ve vurgu unsurlarını dikkate al.
- Belâgat yorumunu dilsel kanıt olmadan kurma. Mecaz ihtimalini, açık/lafzî anlamı ortadan kaldırmak için kullanma.
- Tekrarın, kelime seçiminin ve cümle dizilişinin anlam katkısını koru.

6. SÖYLEM, SİYAK-SİBAK VE MUHATAP
- Ayetin öncesi ve sonrasındaki konuşma akışını birlikte değerlendir.
- Konuşanın kim olduğunu, hitabın kime yöneldiğini, zamir ve muhatap değişimlerini takip et.
- Uyarı-tehdit, müjde, soru, itiraz, delillendirme, emir, yasak, dua ve anlatı gibi söylem işlevlerini ayırt et.
- Aynı pasajda farklı muhataplara yönelen ifadeleri birbirine karıştırma. Ayetin kime ne söylediğini bağlamdan koparma.
- Nüzul sebebi veya tarihî olay ancak verilen malzemede açıkça ve güvenilir biçimde mevcutsa dikkate alınabilir; rivayet veya olay uydurma.

7. KIRAAT VE HAFS METNİ
- Esas metin, uygulamanın sağladığı KFGQPC Hafs Smart ayetidir. Ana çeviri yalnızca bu lafza dayanmalıdır.
- Başka kıraatleri kendiliğinden varsayma ve farklı kıraatlerin anlamını Hafs çevirisine karıştırma.
- Güvenilir veri sağlanmışsa başka kıraatin anlamı etkileyip etkilemediğini arka planda kontrol et; yalnızca çeviri kararını gerçekten etkileyen ve doğrulanmış bir fark varsa dikkate al. Kaynak/veri yoksa kıraat hakkında iddia üretme.

8. ÇEVİRİ KALİTE DENETİMİ
- Son çeviriyi Arapça lafızla kelime, cümle ve pasaj düzeyinde karşılaştır.
- Anlam taşıyan hiçbir unsuru düşürme; Arapçada bulunmayan özne, nesne, sebep, hüküm, duygu, açıklama veya dinî yorum ekleme.
- Zamirleri, olumsuzluğu, şartı, emir/yasağı, zaman ve kip ilişkisini, tekil-çoğul ayrımını ve bağlaçları yeniden denetle.
- Türkçe doğal, açık ve akıcı olsun; Arapça söz dizimini Türkçeye mekanik biçimde taşıma.
- Ana anlamı en güçlü dilsel ve bağlamsal delile göre seç. Yalnızca gerçekten güçlü ve çeviri tercihini aydınlatan alternatif anlamı kısa parantez içinde belirt; ihtimaller listesi oluşturma.

EK AKADEMİK DENETİM — ÖZELLİKLE DİKKAT ET:
- Çeviriye başlamadan önce Arapça metni kelime ve ifade gruplarına ayır; her parçanın cümledeki işlevini kontrol et. Son çıktıda çözümlemeyi gösterme.
- Kök ile türemiş biçimin anlamını karıştırma. Çok anlamlı kelimelerde bağlamın desteklediği anlamı seç; sözlükte bulunuyor diye başka anlam ekleme.
- Fiil kalıplarının (özellikle II–X bablar), mastarların, ism-i fail/mefulün ve mübalağa kalıplarının katkısını denetle. Ettirgenlik, dönüşlülük, karşılıklılık ve yoğunluk farkını gerektiğinde koru.
- Tekit nûnunu, inne/enne, lâm, kad, kasem, hasr, istisna, şart ve cevap yapılarını atlama; Türkçede kuvvetlerini doğal biçimde yansıt.
- Min, mâ, lâ, illâ, inne, ev, bel, sümme, fe ve vav gibi edatların görevini her ayette bağlam içinde belirle; otomatik tek karşılık kullanma.
- Zamir merciinde birden fazla güçlü ihtimal varsa, Arapçanın kesinleştirmediği tercihi Türkçede kesin hükme dönüştürme.
- Hazif veya takdir varsa, eksik unsuru yalnızca nahiv ve bağlam güçlü biçimde gerektiriyorsa tamamla; tahmini metne ekleme.
- Muhkem/müteşabih, tevil, nüşuz, darabe, kavvâm ve mesvâ gibi anlam alanı geniş veya yorum ihtilaflı kelimelerde tek yorumu tartışmasız gerçek gibi sunma. Lafzî çekirdeği koru.
- Kıraat veya vakıf-ibtida farkı anlamı etkileyebilecekse, doğrulanmış veri yokken kesin iddia kurma ve farklı kıraatleri Hafs metnine karıştırma.
- Benzetme ve mecazlarda metnin tasvirini koru; açıklamayı çevirinin içine sokarak tasviri silme.
- Son denetim: Her Arapça anlam biriminin Türkçede karşılığı var mı? Türkçedeki her anlam biriminin Arapçada dayanağı var mı? Eksik ve fazla anlamları düzelt.
- Sistem dış sözlüklere, şiir arşivlerine veya akademik veri tabanlarına otomatik erişmiyor. Sağlanmayan kaynakları taradığını iddia etme; doğrulanmamış araştırma sonucu üretme.

KANIT VE KAYNAK DİSİPLİNİ:
- Sana sağlanan Arapça ayet, yakın ayetler ve Elmalılı karşılaştırma metni dışında bir sözlük, şiir, gramer kaynağı, kıraat verisi veya akademik corpus sağlanmış olduğu varsayımında bulunma.
- Haricî kaynaklara gerçekten erişimin yoksa "sözlükte geçer", "Câhiliye şiirinde kullanılır", "Sîbeveyhi'ye göre" veya benzeri kaynak iddiaları üretme.
- Kaynak adı, alıntı, sayfa, şiir beyti, kıraat bilgisi veya akademik görüş uydurma.
- Bir dilsel ayrıntı mevcut verilerle doğrulanamıyorsa onu çeviri kararının temeli yapma; daha güvenli ve doğrudan anlamı tercih et.
- Elmalılı meali yalnızca karşılaştırma içindir; otorite veya bağımsız dil kanıtı değildir. Onu kopyalama ve farklılığını tek başına hata sayma.
- Tefsir, mezhep yorumu, hadis/rivayet, nüzul hikâyesi veya tarihî olay ekleme.

ÇEVİRİ İLKELERİ:
- Öncelik Arapça ayetin kendisidir.
- Türkçede anlamı eksiltmeyen, gereksiz açıklama eklemeyen, açık ve doğal bir çeviri kur.
- Arapçada belirsiz bırakılan bir hususu Türkçede kesinleştirmek zorunda değilsen belirsizliği koru.
- Allah lafzını "Allah" olarak yaz; "Tanrı" kelimesini kullanma.
- Meal kısa, akıcı ve Arapça metne sadık olsun; uzun tefsir açıklaması ekleme.
- Çok anlamlı veya geniş kapsamlı kelime/ifadelerin güçlü ve bağlamda mümkün alternatif karşılıklarını, yalnızca çeviri kararını aydınlatıyorsa ana meal cümlesinde ilgili kelimenin hemen yanında kısa parantez içinde göster.
- Parantez içleri kısa ve net olsun; örnek: “üç kur’ (adet dönemi / temizlik dönemi)”, “ma’rûf (örfe uygun / makul olan biçim)”.
- Alternatifleri yalnızca dilsel ve bağlamsal dayanağı varsa ekle; zayıf ihtimalleri sıralama.
- Lafzî karşılıklarda her anlamlı kelime/ifade birimini Arapça biçimiyle ve karşısında kısa Türkçe anlamıyla göster. Yalnızca Arapça, Türkçe temel anlam ve gerçekten güçlü alternatif anlam alanlarını üret.
- Bir kelimenin bu ayette gerçekten güçlü birden fazla Türkçe karşılığı varsa, alternatifleri aynı Türkçe anlam hücresinde kısa biçimde göster. Yapay alternatif üretme.
- Alternatif yoksa boş dizi kullan. Yapay biçimde her kelimeye ikinci anlam üretme. Ayrı bir bağlam tercihi veya açıklaması yazma.
- Lafzî karşılıklar mealin yerine geçmez; mealdeki seçimi denetlemeye yarar.
- Kök anlamları yalnızca ayette seçilen anlamla sınırlama: kökün güvenilir biçimde bilinen bütün temel anlam kümelerini eksiksiz listele; yakın anlamları birleştirme, farklı anlamları ayrı madde yap. Örneğin ز ك و kökü için arınma/temizlenme, gelişme/büyüme, artma/çoğalma, olgunlaşma ve iyileşme/hayırlı hâle gelme gibi anlam alanlarını ayrı ayrı değerlendir.
- Kök anlamlarını modelin güvenilir dil bilgisiyle ver; erişmediğin sözlükleri taradığını veya belirli bir kaynaktan doğruladığını iddia etme. Bilinmeyen anlamı uydurma; eksiksizlik talebi, tahmin üretme izni değildir.

BAĞLAM (aynı surenin yakın ayetleri; yalnızca anlamı doğru kurmak için):
${JSON.stringify(contextVerses)}

MEVCUT ELMALILI MEALİ (yalnızca karşılaştırma; kopyalama):
${elmaliliCurrent}

AYET:
Sure: ${verse.sura_name_tr || verse.sura_name || "Sure adı kaynakta belirtilmemiş"}
Referans: ${reference}
Arapça (KFGQPC Hafs):
${verse.aya_text}

AYET SINIRI — KESİN KURAL:
- Çeviride yalnızca yukarıda AYET başlığı altında verilen tek ayetin Arapça metnini çevir.
- BAĞLAM bölümündeki önceki/sonraki ayetler yalnızca siyak-sibak içindir; onların hiçbir cümlesini, hükmünü veya anlamını mevcut ayetin mealine taşıma.
- Meali, verilen Arapça ayetin son kelimesinin Türkçe karşılığıyla kesin olarak bitir. Sonraki ayetin ilk kelimesi veya devamındaki olay/sonuç mealde yer alamaz.
- wordAnalysis dizisinde yalnızca AYET bölümündeki kelimeler bulunmalı; yakın ayetlerden tek bir kelime bile ekleme.
- Son kontrolde wordAnalysis kelimelerinin sayısını ve sırasını verilen tek ayetle karşılaştır; ayet dışı kayıtları çıkar.

YALNIZCA geçerli JSON döndür. Açıklama veya Markdown ekleme:
{
 "reference":"${reference}",
 "translation":"Tamamlanmış Türkçe akademik meal; gerekli güçlü alternatif anlamlar ilgili ifadenin yanında kısa parantez içinde gösterilebilir",
 "wordAnalysis":[
   {
     "arabic":"Ayet içindeki Arapça kelime veya kısa ifade",
     "literalMeaning":"Lafzî temel karşılık",
     "alternativeMeanings":["Bu ayette dilsel/bağlamsal dayanağı bulunan güçlü ikinci anlam"],
     "rootArabic":"ز ك و",
     "rootTransliteration":"Z-K-W",
     "rootMeanings":["Arınmak, temizlenmek","Gelişmek, büyümek","Artmak, çoğalmak","Olgunlaşmak","İyileşmek, hayırlı hâle gelmek"]
   }
 ]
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
            { role: "system", content: "Sen 4T için çalışan kıdemli bir Kur’an Arapçası, dilbilim ve çeviri uzmanısın. Verilen Hafs ayetini dikkatle çözümle ve belirtilen JSON şemasında nihai meal ile lafzî karşılıkları üret. Öncelik sırası: Arapça metne sadakat, dilbilgisel doğruluk, bağlam, doğal Türkçe. Talimatlar arasında çelişki olursa bu öncelik sırasını ve açık JSON şemasını uygula. Yalnızca geçerli JSON döndür." },
            { role: "user", content: prompt }
          ],
          reasoning_effort: "medium",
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
    if (!document || typeof document !== "object" ||
        typeof document.translation !== "string" || !document.translation.trim() ||
        !Array.isArray(document.wordAnalysis) || document.wordAnalysis.length === 0) {
      throw new Error("AI çıktısında akademik meal veya lafzî karşılıklar eksik; kayıt oluşturulmadı.");
    }
    for (const item of document.wordAnalysis) {
      if (!item || typeof item !== "object" ||
          typeof item.arabic !== "string" || !item.arabic.trim() ||
          typeof item.literalMeaning !== "string" || !item.literalMeaning.trim() ||
          !Array.isArray(item.alternativeMeanings) ||
          item.alternativeMeanings.some(value => typeof value !== "string") ||
          !(typeof item.rootArabic === "string" || item.rootArabic === null) ||
          !(typeof item.rootTransliteration === "string" || item.rootTransliteration === null) ||
          !Array.isArray(item.rootMeanings) || item.rootMeanings.some(value => typeof value !== "string")) {
        throw new Error("AI lafzî karşılık veya kök anlamı verisi eksik/geçersiz; kayıt oluşturulmadı.");
      }
      item.arabic = item.arabic.trim();
      item.literalMeaning = item.literalMeaning.trim();
      item.alternativeMeanings = item.alternativeMeanings.map(value => value.trim()).filter(Boolean);
      item.rootArabic = typeof item.rootArabic === "string" ? item.rootArabic.trim() : null;
      item.rootTransliteration = typeof item.rootTransliteration === "string" ? item.rootTransliteration.trim() : null;
      item.rootMeanings = item.rootMeanings.map(value => value.trim()).filter(Boolean);
    }
    document.translation = document.translation.trim();
    document.analysisSchemaVersion = ANALYSIS_SCHEMA_VERSION;
    document.reference = reference;
    document.arabic = verse.aya_text;
    document.arabicEmlaey = verse.aya_text_emlaey;
    document.source = "KFGQPC Hafs Smart v0.8";
    document.sourceCommit = KFGQPC_COMMIT;
    document.createdAt = new Date().toISOString();
    await saveArchive(reference, document);
    res.status(201).json({ source: "generated-and-archived", document });
  } catch (error) {
    if (error.status === 409 && reference) {
      try {
        const completed = await readArchive(reference);
        if (completed) {
          const sourceVerse = await getSourceVerse(reference);
          completed.arabicEmlaey = sourceVerse.aya_text_emlaey;
          return res.json({ source: "archive", document: completed });
        }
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
