import express from "express";
import path from "node:path";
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
const KFGQPC_URL = `https://raw.githubusercontent.com/ibnhazm/KFGQPC/${KFGQPC_COMMIT}/hafs-smart/data/hafs_smart_v8.json`;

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
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetch(KFGQPC_URL, { signal: controller.signal });
        if (!response.ok) throw new Error("KFGQPC ayet kaynağına ulaşılamadı.");
        const rows = await response.json();
        if (!Array.isArray(rows) || rows.length !== 6236) throw new Error("KFGQPC kaynak verisinin bütünlük kontrolü başarısız.");
        const byReference = new Map();
        for (const row of rows) {
          if (Number.isInteger(row.sura_no) && Number.isInteger(row.aya_no) &&
              typeof row.aya_text === "string" && row.aya_text.length > 0 &&
              typeof row.aya_text_emlaey === "string" && row.aya_text_emlaey.length > 0) {
            byReference.set(`${row.sura_no}:${row.aya_no}`, row);
          }
        }
        if (byReference.size !== 6236) throw new Error("KFGQPC ayet sayısı doğrulanamadı.");
        return { rows, byReference };
      } finally { clearTimeout(timer); }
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
const DIYANET_SURAH_SLUGS = [
  "Fâtiha","Bakara","Âl-i İmrân","Nisâ","Mâide","En'âm","A'râf","Enfâl","Tevbe","Yûnus",
  "Hûd","Yûsuf","Ra'd","İbrâhîm","Hicr","Nahl","İsrâ","Kehf","Meryem","Tâhâ",
  "Enbiyâ","Hac","Mü'minûn","Nûr","Furkân","Şuarâ","Neml","Kasas","Ankebût","Rûm",
  "Lokmân","Secde","Ahzâb","Sebe","Fâtır","Yâsîn","Sâffât","Sâd","Zümer","Mü'min",
  "Fussilet","Şûrâ","Zuhruf","Duhân","Câsiye","Ahkâf","Muhammed","Fetih","Hucurât","Kâf",
  "Zâriyât","Tûr","Necm","Kamer","Rahmân","Vâkıa","Hadîd","Mücâdele","Haşr","Mümtehine",
  "Saf","Cuma","Münâfikûn","Tegâbün","Talâk","Tahrîm","Mülk","Kalem","Hâkka","Meâric",
  "Nûh","Cin","Müzzemmil","Müddessir","Kıyâme","İnsân","Mürselât","Nebe","Nâziât","Abese",
  "Tekvîr","İnfitâr","Mutaffifîn","İnşikâk","Burûc","Târık","A'lâ","Gâşiye","Fecr","Beled",
  "Şems","Leyl","Duhâ","İnşirâh","Tîn","Alak","Kadir","Beyyine","Zilzâl","Âdiyât",
  "Kâria","Tekâsür","Asr","Hümeze","Fîl","Kureyş","Mâûn","Kevser","Kâfirûn","Nasr",
  "Tebbet","İhlâs","Felak","Nâs"
];
const diyanetPageCache = new Map();

function decodeHtml(value) {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
}
function extractDiyanetMeals(html) {
  const text = decodeHtml(html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/section|\/article)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
  ).replace(/[\t\r ]+/g, " ").replace(/\n\s*/g, "\n");
  const meals = new Map();
  const pattern = /(?:^|\n)\s*(\d{1,3})\s*\.?\s*Meal\s*\n([\s\S]*?)(?=\n\s*\d{1,3}\s*\.?\s*(?:Ayet|Meal)\b|$)/g;
  for (const match of text.matchAll(pattern)) {
    const number = Number(match[1]);
    const meal = match[2].replace(/\s+/g, " ").trim();
    if (number > 0 && meal) meals.set(number, meal);
  }
  return meals;
}
async function fetchDiyanetPage(surahNumber, ayahNumber) {
  const cacheKey = `${surahNumber}:${ayahNumber}`;
  if (diyanetPageCache.has(cacheKey)) return diyanetPageCache.get(cacheKey);
  const task = (async () => {
    const slug = DIYANET_SURAH_SLUGS[surahNumber - 1];
    if (!slug) throw new Error("Diyanet sure adresi bulunamadı.");
    const pathName = encodeURIComponent(`${slug}-Sûresi-${surahNumber}`);
    const url = `https://kuran.diyanet.gov.tr/mushaf/kuran-meal-1/${pathName}/ayet-${ayahNumber}/diyanet-isleri-baskanligi-meali-1`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { "Accept": "text/html", "User-Agent": "Mozilla/5.0 (compatible; 4T Quran Reader)" }
      });
      if (!response.ok) throw new Error(`Diyanet meal sayfası HTTP ${response.status} döndürdü.`);
      const html = await response.text();
      const meals = extractDiyanetMeals(html);
      if (!meals.size) throw new Error("Diyanet sayfasından ayet meali ayrıştırılamadı.");
      return meals;
    } finally { clearTimeout(timer); }
  })().catch(error => { diyanetPageCache.delete(cacheKey); throw error; });
  diyanetPageCache.set(cacheKey, task);
  if (diyanetPageCache.size > 500) diyanetPageCache.delete(diyanetPageCache.keys().next().value);
  return task;
}
async function getDiyanetTranslations(surahNumber) {
  const { rows } = await getQuranSource();
  const surahRows = rows.filter(row => row.sura_no === surahNumber);
  if (!surahRows.length) throw new Error("Sure için Kur'an kaynak kaydı bulunamadı.");
  const pageStarts = new Map();
  for (const row of surahRows) {
    const page = Number(row.page);
    if (!pageStarts.has(page) || row.aya_no < pageStarts.get(page)) pageStarts.set(page, row.aya_no);
  }
  const translations = new Map();
  const pages = [...pageStarts.entries()];
  for (let i = 0; i < pages.length; i += 4) {
    const batch = pages.slice(i, i + 4);
    const results = await Promise.all(batch.map(([page, firstAyah]) => fetchDiyanetPage(surahNumber, firstAyah)));
    for (const result of results) for (const [ayah, meal] of result) translations.set(ayah, meal);
  }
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
    source: "KFGQPC Hafs Smart",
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
app.get("/api/translation/surah/:number", async (req, res) => {
  try {
    const number = Number(req.params.number);
    if (!Number.isInteger(number) || number < 1 || number > 114) return res.status(400).json({ error: "Geçerli bir sure numarası girin." });
    const translations = await getDiyanetTranslations(number);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.json({ surah: number, source: "Diyanet İşleri Başkanlığı Meali", sourceUrl: "https://kuran.diyanet.gov.tr", translations: Object.fromEntries(translations) });
  } catch (error) { res.status(error.name === "AbortError" ? 504 : 502).json({ error: error.message }); }
});
app.get("/api/translation/:reference", async (req, res) => {
  try {
    const verse = await getSourceVerse(req.params.reference);
    const translations = await fetchDiyanetPage(verse.sura_no, verse.aya_no);
    const meal = translations.get(verse.aya_no);
    if (!meal) return res.status(404).json({ error: `Diyanet'in resmi meali bu sayfada ${req.params.reference} ayeti için bulunamadı.` });
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.json({ reference: req.params.reference, translation: meal, source: "Diyanet İşleri Başkanlığı Meali", sourceUrl: "https://kuran.diyanet.gov.tr" });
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
  "semantik_karsitlik": {"tibak":"","mukabele":"","mesani":""},
  "odak_kelime": {"kelime":"","lehce":"","kok":"","islam_oncesi_kullanim":"","mastar":"","gramer":""}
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
