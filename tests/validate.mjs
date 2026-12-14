import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const server = await readFile(new URL("../server.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

assert.match(server, /const ANALYSIS_SCHEMA_VERSION = "2026-12-14-v22"/);
assert.match(server, /research\/v22\/\$\{surah\}-\$\{ayah\}\.json/);
assert.match(server, /app\.post\("\/api\/analyze", analyzeRateLimit/);
assert.doesNotMatch(server, /ANALYZE_ACCESS_TOKEN|requireAnalysisAccess/);
assert.match(server, /alternativeMeanings/);
assert.match(server, /research\/v22/);
assert.match(server, /AI_MAX_TOKENS \|\| 2200/);
assert.match(server, /Math\.abs\(row\.aya_no - verse\.aya_no\) <= 2/);
assert.doesNotMatch(server, /LEXİKOLOJİ VE KELİME BİÇİMİ|CÂHİLİYE ARAPÇASI|KANIT VE KAYNAK DİSİPLİNİ/);
assert.match(html, /className="lexical-table"/);
assert.match(html, /textContent=meanings\.join\(" \/ "\)/);
assert.doesNotMatch(html, /getAnalysisAccessToken|4t-analysis-token|contextualChoice|transliteration/);

const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
assert.ok(scripts.length > 0, "index.html must contain its application script");
for (const [index, match] of scripts.entries()) {
  new vm.Script(match[1], { filename: `index-inline-${index}.js` });
}
console.log("4T static validation passed: server syntax, inline scripts, v22 schema and two-column UI.");
