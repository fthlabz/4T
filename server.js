import express from "express";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const OWNER = process.env.GITHUB_OWNER || "fthlabz";
const REPO = process.env.GITHUB_REPO || "4T";
const BRANCH = process.env.GITHUB_BRANCH || "main";
const AI_BASE_URL = (process.env.AI_BASE_URL || "").replace(/\/$/, "");
const AI_MODEL = process.env.AI_MODEL || "";
const AI_MODEL_BLOCKED = /astra/i.test(AI_MODEL);
const MAX_TOKENS = Math.min(3500, Math.max(500, Number(process.env.AI_MAX_TOKENS || 3500)));
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KFGQPC_COMMIT = "25f2f8886d6ad0b47190f252d9d7fb1e296f3231";
const KFGQPC_ARCHIVE_PATH = path.join(__dirname, "data", "quran", "hafs_smart_v8.json");

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use(express.json({ limit: "80kb" }));
const requestCounts = new Map();
app.use("/api", (req, res, next) => {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = requestCounts.get(key) || { start: now, count: 0 };
  if (now - entry.start > 60000) { entry.start = now; entry.count = 0; }
  entry.count += 1;
  requestCounts.set(key, entry);
  if (entry.count > 20) return res.status(429).json({ error: "Çok sık istek gönderildi. Bir dakika sonra tekrar dene." });
  next();
});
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
const SIMPLIFIED_MEAL_API = "https://kuran-meali.com.tr/api/v1";
const SIMPLIFIED_MEAL_SOURCE = "Elmalılı Hamdi Yazır Meali — Sadeleştirilmiş";
const SIMPLIFIED_MEAL_SOURCE_URL = "https://kuran-meali.com.tr/gelistiriciler";
const simplifiedMealCache = new Map();

async function fetchSimplifiedMeal(pathname) {
  const cached = simplifiedMealCache.get(pathname);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`${SIMPLIFIED_MEAL_API}${pathname}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!response.ok) throw new Error(`Sadeleştirilmiş meal servisi HTTP ${response.status} yanıtı verdi.`);
    const payload = await response.json();
    if (!payload || payload.success === false || !payload.data) {
      throw new Error("Sadeleştirilmiş meal servisinden geçerli veri alınamadı.");
    }
    simplifiedMealCache.set(pathname, { value: payload.data, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return payload.data;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Sadeleştirilmiş meal servisi zaman aşımına uğradı.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function findSimplifiedTranslation(translations) {
  if (Array.isArray(translations)) {
    const item = translations.find(entry =>
      entry?.slug === "elmalilisade" ||
      /elmalılı.*sadeleştirilmiş/i.test(entry?.name || "")
    );
    return typeof item?.text === "string" ? item.text.trim() : "";
  }
  if (translations && typeof translations === "object") {
    const item = translations.elmalilisade;
    if (typeof item === "string") return item.trim();
    if (typeof item?.text === "string") return item.text.trim();
  }
  return "";
}

async function getSimplifiedAyah(surahNumber, ayahNumber) {
  const data = await fetchSimplifiedMeal(`/verses/${surahNumber}/${ayahNumber}?translations=elmalilisade`);
  const text = findSimplifiedTranslation(data.translations);
  if (!text) throw new Error(`Sadeleştirilmiş mealde ${surahNumber}:${ayahNumber} kaydı bulunamadı.`);
  return text;
}

async function getSimplifiedSurah(surahNumber) {
  const data = await fetchSimplifiedMeal(`/surahs/${surahNumber}?translations=elmalilisade&all=1`);
  if (!Array.isArray(data.verses)) throw new Error("Sadeleştirilmiş meal servisinin sure yanıtı beklenen biçimde değil.");
  const translations = {};
  for (const verse of data.verses) {
    const number = Number(verse.verse_number ?? verse.ayah_number ?? verse.number);
    const text = findSimplifiedTranslation(verse.translations);
    if (Number.isInteger(number) && number > 0 && text) translations[String(number)] = text;
  }
  if (!Object.keys(translations).length) throw new Error("Bu sure için sadeleştirilmiş meal verisi bulunamadı.");
  return translations;
}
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
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}?ref=${encodeURIComponent(BRANCH)}`;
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
  const existing = await fetch(`${url}?ref=${encodeURIComponent(BRANCH)}`, { headers });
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
        branch: BRANCH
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

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "4T",
    source: "Local KFGQPC Hafs Smart archive",
    simplifiedMealSource: SIMPLIFIED_MEAL_SOURCE,
    simplifiedMealApi: SIMPLIFIED_MEAL_API,
    archiveConfigured: Boolean(process.env.GITHUB_TOKEN),
    analysisConfigured: Boolean(AI_BASE_URL && AI_MODEL && !AI_MODEL_BLOCKED && process.env.AI_API_KEY)
  });
});
app.get("/api/source/:reference", async (req, res) => {
  try {
    const verse = await getSourceVerse(req.params.reference);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.json(publicVerse(verse));
  } catch (error) { res.status(error.status || 502).json({ error: error.message }); }
});
app.get("/api/translation/simplified/surah/:number", async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isInteger(number) || number < 1 || number > 114) return res.status(400).json({ error: "Geçerli bir sure numarası girin." });
    const translations = await getSimplifiedSurah(number);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json({
      surah: number,
      source: SIMPLIFIED_MEAL_SOURCE,
      sourceUrl: SIMPLIFIED_MEAL_SOURCE_URL,
      provider: "KuranMeali.com.tr Açık API",
      translations
    });
  } catch (error) { res.status(502).json({ error: error.message }); }
});
app.get("/api/translation/simplified/:reference", async (req, res) => {
  try {
    const verse = await getSourceVerse(req.params.reference);
    const translation = await getSimplifiedAyah(verse.sura_no, verse.aya_no);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json({
      reference: `${verse.sura_no}:${verse.aya_no}`,
      translation,
      source: SIMPLIFIED_MEAL_SOURCE,
      sourceUrl: SIMPLIFIED_MEAL_SOURCE_URL,
      provider: "KuranMeali.com.tr Açık API"
    });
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
app.get("/api/random", async (_req, res) => {
  try {
    const { rows } = await getQuranSource();
    const verse = rows[Math.floor(Math.random() * rows.length)];
    res.setHeader("Cache-Control", "no-store");
    res.json(publicVerse(verse));
  } catch (error) { res.status(502).json({ error: error.message }); }
});
app.get("/api/ayah/:reference", async (req, res) => {
  try {
    await getSourceVerse(req.params.reference);
    const document = await readArchive(req.params.reference);
    if (!document) return res.status(404).json({ error: "Bu ayetin analizi henüz arşivde yok.", reference: req.params.reference });
    res.json(document);
  } catch (error) { res.status(error.status || 502).json({ error: error.message }); }
});
app.post("/api/analyze", async (req, res) => {
  const reference = req.body?.reference;
  try {
    const verse = await getSourceVerse(reference);
    const archived = await readArchive(reference);
    if (archived) return res.json({ source: "archive", document: archived });
    if (!process.env.GITHUB_TOKEN) return res.status(503).json({ error: "GitHub arşiv anahtarı tanımlı değil; analiz başlatılmadı." });
    if (AI_MODEL_BLOCKED) return res.status(403).json({ error: "Astra modeli 4T projesinde devre dışıdır." });
    if (!AI_BASE_URL || !AI_MODEL || !process.env.AI_API_KEY) return res.status(503).json({ error: "AI sağlayıcısı henüz yapılandırılmadı." });

    const prompt = `4T Kur'an araştırma motorusun. Türkçe ve geçerli JSON üret. Verilen Arapça kaynak metni aynen koru; asla yeniden yazma. Kaynak gösteremediğin bilgiyi kesin sunma; bilinmeyen veya ihtilaflı konuyu açıkça belirt. Hadis, tefsir rivayeti ve Kur'an metnini birbirine karıştırma. İşari/tasavvufi yorumları dil ve rivayet analizinden ayrı tut.

Referans: ${reference}
KFGQPC Hafs Smart kaynak metni: ${verse.aya_text}
İmlaî arama metni: ${verse.aya_text_emlaey}

Yalnızca JSON döndür:
{
 "reference": "${reference}",
 "arabic": ${JSON.stringify(verse.aya_text)},
 "translation": "",
 "sections": {
  "lafzi_meal": "",
  "sarf_nahiv": "",
  "etimoloji_cahiliye": "",
  "kuran_ici_kok_ve_kavram_agi": "",
  "nuzul_kronolojisi": "",
  "esbab_i_nuzul": "",
  "siyak_sibak": "",
  "kuranin_kuranla_tefsiri": "",
  "belagat": "",
  "ontolojik_ahlaki_hukuki": "",
  "isari_tasavvufi": "",
  "semantik_karsitlik": {"tibak":"","mukabele":"","mesani":""}
 },
 "sources": [],
 "uncertainties": []
}
Kaynak künyelerini eser, müellif ve mümkünse bölüm/cilt/sayfa düzeyinde yaz; kaynak uydurma. Her sections alanını Türkçe, akademik ve maddeli yaz: her maddenin başına "- " koy ve maddeleri satır sonuyla ayır. Her başlıkta konuya uygun sayıda madde üret; veri veya kaynak yoksa kesin hüküm vermek yerine "Kaynaklarda doğrulanamadı" diye belirt. İhtilaflı nüzul rivayetlerini kesin bilgi gibi yazma.`;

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
    if (typeof raw !== "string" || !raw.trim()) throw new Error("AI yanıtı boş döndü.");
    const cleaned = raw.replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\`\`\`\s*$/, "");
    const document = JSON.parse(cleaned);
    if (!document || typeof document !== "object" || !document.sections) throw new Error("AI analiz çıktısının yapısı geçersiz.");
    document.reference = reference;
    document.arabic = verse.aya_text;
    document.source = "KFGQPC Hafs Smart v0.8";
    document.sourceCommit = KFGQPC_COMMIT;
    document.createdAt = new Date().toISOString();
    await saveArchive(reference, document);
    res.status(201).json({ source: "generated-and-archived", document });
  } catch (error) {
    res.status(error.status || 502).json({
      error: error.name === "AbortError" ? "Analiz zaman aşımına uğradı." : error.message
    });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`4T listening on ${PORT}`));
