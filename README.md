# 4T — Tilavet · Tertil · Tedebbür · Tezekkür

4T is a mobile-first Quran study workspace. It is a new, separate project; the older `igra-oku` repository is not used or modified.

## Architecture

- Express serves the mobile-first interface from `public/`.
- `server.js` provides archive and analysis API routes.
- Each completed ayah analysis is stored as an individual JSON document at `archives/{surah}/{ayah}.json`.
- Cache-first: `POST /api/analyze` checks GitHub before any AI call. Existing analyses are returned directly.
- Provider credentials remain server-side and are never sent to the browser.

## Environment variables

Required for archive writes:
- `GITHUB_TOKEN`: fine-grained token with Contents read/write access to this repository.

Required before AI analysis can run:
- `AI_BASE_URL`: OpenAI-compatible API base URL, without trailing slash.
- `AI_API_KEY`: provider key.
- `AI_MODEL`: exact approved model identifier.

Optional: `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `PORT`.

Do not commit secrets. Add them only in Render's environment settings.

## Run

```bash
npm install
npm start
```

## Deploy to Render

Create a Web Service connected to this repository. Build command: `npm install`. Start command: `npm start`. Runtime: Node 20+.

## Current boundary

The initial foundation includes the responsive home screen, health endpoint, GitHub JSON archive reader/writer, and cache-first analysis route. A verified Quran text source and complete surah/ayah index must be integrated before enabling random daily ayahs or generating analysis. The application must never invent Arabic Quran text. Research citations and uncertainty markers are required.
