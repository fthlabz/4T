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
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.disable("x-powered-by");
app.use((req, res, next) => { res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin"); res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()"); next(); });
app.use(express.json({ limit: "80kb" }));
const requestCounts = new Map();
app.use("/api", (req, res, next) => { const key = req.ip || "unknown"; const now = Date.now(); const entry = requestCounts.get(key) || { start: now, count: 0 }; if (now - entry.start > 60000) { entry.start = now; entry.count = 0; } entry.count += 1; requestCounts.set(key, entry); if (entry.count > 20) return res.status(429).json({ error: "Çok sık istek gönderildi. Bir dakika sonra tekrar dene." }); next(); });
app.use(express.static(path.join(__dirname, "public")));

const KFGQPC_SOURCE_URL = "https://raw.githubusercontent.com/ibnhazm/KFGQPC/25f2f8886d6ad0b47190f252d9d7fb1e296f3231/hafs-smart/data/hafs_smart_v8.json";
let quranSourcePromise;
async function getQuranSource() {
  if (!quranSourcePromise) {
    quranSourcePromise = fetch(KFGQPC_SOURCE_URL).then(async response => {
      if (!response.ok) throw new Error("KFGQPC ayet kaynağına ulaşılamadı.");
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length < 6000) throw new Error("KFGQPC kaynak verisi doğrulanamadı.");
      return rows;
    }).catch(error => { quranSourcePromise = null; throw error; });
  }
  return quranSourcePromise;
}
async function getSourceVerse(reference) {
  const [surah, ayah] = reference.split(":").map(Number);
  const rows = await getQuranSource();
  const verse = rows.find(row => row.sura_no === surah && row.aya_no === ayah);
  if (!verse || !verse.aya_text || !verse.aya_text_emlaey) throw new Error("Bu ayet KFGQPC kaynak dosyasında bulunamadı.");
  return verse;
}
function validReference(value) {
  if (typeof value !== "string" || !/^\d{1,3}:\d{1,3}$/.test(value)) return false;
  const [surah, ayah] = value.split(":").map(Number);
  return surah >= 1 && surah <= 114 && ayah >= 1 && ayah <= 286;
}

function archivePath(reference) {
  const [surah, ayah] = reference.split(":").map(Number);
  return `archives/${surah}/${ayah}.json`;
}

async function githubRequest(url, options = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN sunucu ortam değişkeni tanımlı değil.");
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
    throw new Error(`GitHub API ${response.status}: ${detail.slice(0, 400)}`);
  }
  return response.status === 204 ? null : response.json();
}

async function readArchive(reference) {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${archivePath(reference)}?ref=${encodeURIComponent(BRANCH)}`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {})
    }
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Arşiv okunamadı (GitHub ${response.status}).`);
  const file = await response.json();
  return JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
}

async function saveArchive(reference, document) {
  const filePath = archivePath(reference);
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${filePath}`;
  // Create-only write: never overwrite an existing ayah research record.
  const current = await fetch(`${url}?ref=${encodeURIComponent(BRANCH)}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  });
  if (current.ok) { const error = new Error("Bu ayetin arşiv kaydı zaten var; mevcut kayıt korunuyor."); error.status = 409; throw error; }
  if (current.status !== 404) throw new Error("Arşiv kaydı kontrol edilemedi.");
  const body = { message: `Archive Quran analysis ${reference}`, content: Buffer.from(JSON.stringify(document, null, 2), "utf8").toString("base64"), branch: BRANCH };
  try {
    await githubRequest(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (error) {
    if (/422/.test(error.message)) { const conflict = new Error("Ayet analizi eşzamanlı olarak arşivlendi; mevcut kayıt korunuyor."); conflict.status = 409; throw conflict; }
    throw error;
  }
}

app.get("/api/source/:reference", async (req, res) => {
  const reference = req.params.reference;
  if (!validReference(reference)) return res.status(400).json({ error: "Geçersiz sure:ayet referansı." });
  try {
    const verse = await getSourceVerse(reference);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.json({ reference, arabic: verse.aya_text, arabic_emlaey: verse.aya_text_emlaey, surahName: verse.sura_name_ar, page: verse.page, source: "KFGQPC Hafs Smart v8" });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

app.get("/api/daily", async (_req, res) => {
  try {
    const rows = await getQuranSource();
    const verse = rows[Math.floor(Math.random() * rows.length)];
    res.setHeader("Cache-Control", "no-store");
    res.json({ reference: String(verse.sura_no) + ":" + String(verse.aya_no), arabic: verse.aya_text, arabic_emlaey: verse.aya_text_emlaey, surahName: verse.sura_name_ar, page: verse.page, source: "KFGQPC Hafs Smart v8" });
  } catch (error) { res.status(502).json({ error: error.message }); }
});
const KFGQPC_DATA_URL = "https://raw.githubusercontent.com/ibnhazm/KFGQPC/25f2f8886d6ad0b47190f252d9d7fb1e296f3231/hafs-smart/data/hafs_smart_v8.json";\nlet quranDataPromise;\nasync function getQuranData() {\n  if (!quranDataPromise) {\n    quranDataPromise = (async () => {\n      const controller = new AbortController();\n      const timer = setTimeout(() => controller.abort(), 20000);\n      try {\n        const response = await fetch(KFGQPC_DATA_URL, { signal: controller.signal });\n        if (!response.ok) throw new Error("KFGQPC kaynağına ulaşılamadı.");\n        const rows = await response.json();\n        if (!Array.isArray(rows) || rows.length !== 6236) throw new Error("KFGQPC veri bütünlüğü doğrulanamadı.");\n        const map = new Map();\n        for (const row of rows) {\n          if (Number.isInteger(row.sura_no) && Number.isInteger(row.aya_no) && typeof row.aya_text === "string" && typeof row.aya_text_emlaey === "string") map.set(`${row.sura_no}:${row.aya_no}`, row);\n        }\n        if (map.size !== 6236) throw new Error("KFGQPC ayet sayısı doğrulaması başarısız.");\n        return map;\n      } finally { clearTimeout(timer); }\n    })().catch(error => { quranDataPromise = undefined; throw error; });\n  }\n  return quranDataPromise;\n}\nfunction publicAyah(row) { return { reference: `${row.sura_no}:${row.aya_no}`, surah: row.sura_no, ayah: row.aya_no, surahNameArabic: row.sura_name_ar, juz: row.jozz, page: row.page, arabic: row.aya_text, arabicEmlaey: row.aya_text_emlaey, source: "KFGQPC Hafs Smart v0.8", sourceCommit: "25f2f8886d6ad0b47190f252d9d7fb1e296f3231" }; }\n\napp.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "4T", archive: "GitHub JSON", aiConfigured: Boolean(AI_BASE_URL && AI_MODEL && process.env.AI_API_KEY) });
});

app.get("/api/source/:reference", async (req, res) => {\n  const reference = req.params.reference;\n  if (!validReference(reference)) return res.status(400).json({ error: "Sure:Ayet biçiminde geçerli bir referans girin." });\n  try {\n    const rows = await getQuranData();\n    const row = rows.get(reference);\n    if (!row) return res.status(404).json({ error: "Bu surede böyle bir ayet numarası yok." });\n    res.set("Cache-Control", "public, max-age=86400");\n    res.json(publicAyah(row));\n  } catch (error) { res.status(502).json({ error: error.message }); }\n});\n\napp.get("/api/random", async (_req, res) => {\n  try {\n    const rows = await getQuranData();\n    const values = Array.from(rows.values());\n    const row = values[Math.floor(Math.random() * values.length)];\n    res.set("Cache-Control", "no-store");\n    res.json(publicAyah(row));\n  } catch (error) { res.status(502).json({ error: error.message }); }\n});\n\napp.get("/api/ayah/:reference", async (req, res) => {
  const reference = req.params.reference;
  if (!validReference(reference)) return res.status(400).json({ error: "Sure:Ayet biçiminde bir referans girin. Örnek: 2:255" });
  try {
    const document = await readArchive(reference);
    if (!document) return res.status(404).json({ error: "Bu ayetin analizi henüz arşivde yok.", reference });
    res.json(document);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.post("/api/analyze", async (req, res) => {
  const { reference, translation } = req.body || {};
  if (!validReference(reference)) return res.status(400).json({ error: "Geçerli sure:ayet referansı gerekli." });

  try {
    const archived = await readArchive(reference);
    if (archived) return res.json({ source: "archive", document: archived });

    const sourceVerse = await getSourceVerse(reference);
    const arabicText = sourceVerse.aya_text_emlaey;
    if (!process.env.GITHUB_TOKEN) {
      return res.status(503).json({ error: "GitHub arşiv yazma anahtarı tanımlı değil; maliyet oluşturmamak için analiz başlatılmadı." });
    }
    if (!AI_BASE_URL || !AI_MODEL || !process.env.AI_API_KEY) {
      return res.status(503).json({ error: "AI sağlayıcısı henüz sunucu ortam değişkenleriyle yapılandırılmadı." });
    }

    const prompt = `Sen 4T adlı Kur'an araştırma sisteminin ihtiyatlı araştırma motorusun. Yalnızca verilen ayeti incele. Arapça metni asla değiştirme. Kaynakta doğrulanamayan bilgiyi kesinmiş gibi sunma; ihtilafları ve belirsizliği açıkça belirt. Hadisleri Kur'an metniyle karıştırma. Esbâb-ı nüzûl ve nüzul kronolojisinde kaynak yoksa bunu açıkça söyle. Tasavvufi/işari yorumları klasik rivayet ve dil analizinden ayrı etiketle. Türkçe yanıt ver ve geçerli JSON üret.

Referans: ${reference}
Arapça kaynak metin (dokunma): ${arabicText}
Mevcut meal (varsa): ${translation || "Belirtilmedi"}

Şu JSON yapısını doldur:
{
 "reference": "${reference}",
 "arabic": "${arabicText}",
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
Kaynak künyelerini mümkün olduğunca eser, müellif ve bölüm/cilt/sayfa düzeyinde belirt; uydurma kaynak üretme. Bilmediğin yerde boş dizi veya açık belirsizlik kullan.`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    let aiResponse;
    try {
      aiResponse = await fetch(`${AI_BASE_URL}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.AI_API_KEY}`
        },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: [
            { role: "system", content: "Çıktı yalnızca geçerli JSON olmalı." },
            { role: "user", content: prompt }
          ],
          temperature: 0.2,
          max_tokens: Math.min(3500, Math.max(500, Number(process.env.AI_MAX_TOKENS || 3500)))
        })
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!aiResponse.ok) throw new Error(`AI sağlayıcısı ${aiResponse.status} yanıtı verdi.`);
    const result = await aiResponse.json();
    const raw = result.choices?.[0]?.message?.content;
    if (!raw) throw new Error("AI yanıtı boş döndü.");
    const cleaned = raw.replace(/^\`\`\`json\s*/i, "").replace(/\`\`\`\s*$/, "");
    const document = JSON.parse(cleaned);
    document.reference = reference;
    document.arabic = sourceVerse.aya_text;
    document.arabic_emlaey = sourceVerse.aya_text_emlaey;
    document.source = "KFGQPC Hafs Smart v8";
    document.createdAt = new Date().toISOString();
    await saveArchive(reference, document);
    res.json({ source: "generated-and-archived", document });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.name === "AbortError" ? "Analiz zaman aşımına uğradı." : error.message });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`4T listening on ${PORT}`));
