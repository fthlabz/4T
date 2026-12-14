import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const server = await readFile(new URL("../server.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

assert.match(server, /const ANALYSIS_SCHEMA_VERSION = "2026-12-14-v23"/);
assert.match(server, /research\/v23\/\$\{surah\}-\$\{ayah\}\.json/);
assert.match(server, /app\.post\("\/api\/analyze", analyzeRateLimit/);
assert.doesNotMatch(server, /ANALYZE_ACCESS_TOKEN|requireAnalysisAccess/);
assert.match(server, /alternativeMeanings/);
assert.match(server, /reasoning_effort: "medium"/);
assert.match(server, /Parantez kullanımı serbesttir/);
assert.doesNotMatch(server, /parantez içi açıklama yok/);
assert.match(server, /ana meal cümlesinde ilgili kelimenin hemen yanında kısa parantez içinde de göster/);
assert.match(server, /üç kur’ \(adet dönemi \/ temizlik dönemi\)/);
assert.match(server, /ma’rûf \(örfe uygun \/ makul olan biçim\)/);
assert.doesNotMatch(server, /2026-12-14-v22|research\/v22|2026-12-14-v21|research\/v21/);
assert.match(html, /className="lexical-table"/);
assert.match(html, /textContent=meanings\.join\(" \/ "\)/);
assert.doesNotMatch(html, /getAnalysisAccessToken|4t-analysis-token|contextualChoice|transliteration/);

const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
assert.ok(scripts.length > 0, "index.html must contain its application script");
for (const [index, match] of scripts.entries()) {
  new vm.Script(match[1], { filename: `index-inline-${index}.js` });
}
console.log("4T static validation passed: server syntax, inline scripts, v23 schema and two-column UI.");
