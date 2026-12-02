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

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "4T", archive: "GitHub JSON", aiConfigured: Boolean(AI_BASE_URL && AI_MODEL && process.env.AI_API_KEY) });
});

app.get("/api/ayah/:reference", async (req, res) => {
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
  const { reference, arabicText, translation } = req.body || {};
  if (!validReference(reference)) return res.status(400).json({ error: "Geçerli sure:ayet referansı gerekli." });

  try {
    const archived = await readArchive(reference);
    if (archived) return res.json({ source: "archive", document: archived });

    if (!arabicText || typeof arabicText !== "string" || arabicText.length > 1200) {
      return res.status(422).json({ error: "Arşivde bulunamadı. Güvenilir kaynaktan alınmış Arapça ayet metni gerekli (en fazla 1.200 karakter)." });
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
    document.arabic = arabicText;
    document.createdAt = new Date().toISOString();
    await saveArchive(reference, document);
    res.json({ source: "generated-and-archived", document });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.name === "AbortError" ? "Analiz zaman aşımına uğradı." : error.message });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`4T listening on ${PORT}`));
