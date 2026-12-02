# 4T — Tilavet · Tertil · Tedebbür · Tezekkür

A mobile-first Qur'an research workspace. This repository is separate from the older `igra-oku` project.

## Current foundation
- Responsive, dark, iPhone-first home screen.
- KFGQPC Hafs Smart v8 Arabic source, pinned to a fixed upstream commit.
- Hafs Smart font is used to render the source's original font-encoded `aya_text`.
- Search and surah browsing display source Arabic verse-by-verse, with a separate Türkiye Diyanet Vakfı meal line when the meal provider is available.\n- Each verse has its own “Detaylı” control; research is generated on first request as bullet points, then read from its immutable GitHub JSON archive.
- The home screen does not expose a random-verse feature.
- Express API keeps all credentials on the server.
- GitHub JSON archive is cache-first and create-only: an existing ayah record is never overwritten.
- Request rate limit and request-body limit are enabled; AI output is capped at 3,500 tokens.

## API
- `GET /api/health` — service status.
- `GET /api/source/2:255` — source text from KFGQPC.\n- `GET /api/source/surah/2` — complete surah, verse by verse.\n- `GET /api/translation/2:255` and `/api/translation/surah/2` — Türkiye Diyanet Vakfı meal data via the documented KuranApp data service.
- `GET /api/random` — randomly selected source ayah.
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
- `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`: leave blank until the exact analysis provider/model is approved.
- `AI_MAX_TOKENS`: server-side hard cap, maximum 3,500.

Never place credentials in frontend code or commit real secrets. AI is not enabled until provider configuration is supplied. The Arabic source text is never generated, rewritten, or corrected by AI.

See [SOURCES.md](SOURCES.md) for source provenance and integrity rules. The meal endpoint is a third-party data service, not an official Diyanet API; verify its returned text against the Türkiye Diyanet Vakfı publication before treating it as canonical.
