import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const server = await readFile(new URL("../server.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
const sources = await readFile(new URL("../SOURCES.md", import.meta.url), "utf8");

assert.ok(server.includes('const ANALYSIS_SCHEMA_VERSION = "2026-12-23-v24"'));
assert.ok(server.includes('return `research/v24/${surah}-${ayah}.json`;'));
assert.ok(server.includes('archiveVersion: "v24"'));
assert.ok(server.includes("rootArabic") && server.includes("rootTransliteration") && server.includes("rootMeanings"));
assert.ok(server.includes("document.arabicEmlaey = verse.aya_text_emlaey"));
assert.ok(server.includes("archived.arabicEmlaey = verse.aya_text_emlaey"));
assert.ok(server.includes("function restoreWordHarakat(document, verse)"));
assert.ok(server.includes("entry.arabic = sourceWords[match]"));
assert.ok(server.includes("restoreWordHarakat(archived, verse)"));
assert.ok(server.includes("const sourceWords = verse.aya_text_emlaey.split(/\\s+/).filter(Boolean)"));
assert.ok(server.includes("document.wordAnalysis = matched"));
assert.ok(server.includes("AYET SINIRI — KESİN KURAL"));
assert.ok(server.includes("wordAnalysis dizisinde yalnızca AYET bölümündeki kelimeler bulunmalı"));

assert.ok(html.includes('font-family:"hafssmart8","Geeza Pro","Noto Naskh Arabic",serif'));


assert.ok(server.includes("AI_MAX_TOKENS || 6000"));
assert.ok(server.includes("Math.min(8000, Math.max(3000"));

assert.ok(!server.includes("research/v23/") && !server.includes("research/v22/") && !server.includes("research/v21/"));
assert.ok(html.includes("Arapça kökü:") && html.includes("Bu kökten gelen anlamlar:"));
assert.ok(html.includes("rootMeanings"));
assert.ok(html.includes("doc.arabicEmlaey||doc.arabic||\"\""));

assert.ok(html.includes('navigator.share({title:"4T · AI Akademik Çeviri",text:shareText})'));
assert.ok(html.includes('.join("\\n\\n")'));
assert.ok(html.includes('lines.push("Arapça kökü: "'));

assert.ok(readme.includes("research/v24/") && readme.includes("yalnızca aynı klasörden okunur"));
assert.ok(sources.includes("research/v24/"));
assert.ok(!(readme + sources).includes("research/v23/") && !(readme + sources).includes("research/v22/") && !(readme + sources).includes("research/v21/"));

const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
assert.ok(scripts.length > 0, "index.html must contain its application script");
for (const [index, match] of scripts.entries()) {
  new vm.Script(match[1], { filename: "index-inline-" + index + ".js" });
}
console.log("4T v24 static validation passed: isolated archive, root meanings schema, and lexical UI.");
