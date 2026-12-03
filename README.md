# 4T — Tilavet · Tertil · Tedebbür · Tezekkür

A mobile-first Qur'an research workspace. This repository is separate from the older `igra-oku` project.

## Current foundation
- Responsive, dark, iPhone-first home screen.
- KFGQPC Hafs Smart v8 Arabic text is archived locally at `data/quran/hafs_smart_v8.json` (6,236 verses, 114 surahs), pinned to a fixed upstream commit.
- Hafs Smart font is used to render the source's original font-encoded `aya_text`.
- Search and surah browsing read Arabic text from the repository archive. The separate, exact-ayah Diyanet İşleri Başkanlığı Meali (Yeni) is still retrieved from the third-party structured API; it is not yet stored in the repository.
- Each verse has its own “Detaylı” control; research is generated on first request as bullet points, then read from its immutable GitHub JSON archive.
- The home screen does not expose a random-verse feature.
- Express API keeps all credentials on the server.
- GitHub JSON archive is cache-first and create-only: an existing ayah record is never overwritten.
- Request rate limit and request-body limit are enabled; AI output is capped at 3,500 tokens.

## API
- `GET /api/health` — service status.
- `GET /api/source/2:255` — source text from the local KFGQPC archive.
- `GET /api/source/surah/2` — complete surah from the local KFGQPC archive.
- `GET /api/translation/2:255` and `/api/translation/surah/2` — exact-ayah Diyanet İşleri Başkanlığı Meali through AlQuran Cloud API.
- `GET /api/ayah/2:255` — archived analysis.
- `POST /api/analyze` — return archived analysis first; if absent, generate and archive only when the AI provider is configured.

## Run locally
1. Node.js 20+
2. `npm install`
3. Copy `.env.example` to `.env` and add server-side secrets.
4. `npm start`

## Render
Connect this repository as a Node Web Service. Build command: `npm install`; start command: `npm start`.

## Environment
- `GITHUB_TOKEN`: fine-grained token with Contents read/write access to this repository.
- `GITHUB_OWNER=fthlabz`
- `GITHUB_REPO=4T`
- `GITHUB_BRANCH=main`
- `AI_BASE_URL=https://api.openai.com/v1`
- `AI_MODEL=gpt-6-luna`
- `AI_API_KEY`: OpenAI API key stored only in Render Environment.
- `AI_MAX_TOKENS`: server-side hard cap, maximum 3,500.

Never place credentials in frontend code or commit real secrets. The configured analysis model is GPT-6 Luna. The API request uses reasoning effort `low`, JSON response mode, and a 3,500-token completion cap. The Arabic source text and displayed Diyanet meal are never generated, rewritten, or corrected by AI.

See [SOURCES.md](SOURCES.md) for source provenance and integrity rules. Arabic text is served from the repository archive. The Turkish meal is retrieved from the Kuran Meali API `diyanetisleriyeni` edition and isolated by ayah number; it is never substituted with adjacent verses or AI-generated text.


## Meal source
The displayed translation uses the Diyanet İşleri Başkanlığı Meali (Yeni) edition (`diyanetisleriyeni`) via the structured Kuran Meali API. Each translation is keyed to its own surah and verse number; the previous `tr.diyanet` source was removed because it repeated multi-verse passages across adjacent verses.
