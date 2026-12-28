# Echo Fast Translate (Separate Pure Bolt / Supabase Service)

Ultra-fast, zero-key, zero-login translation Edge Function using `translate.googleapis.com` (GTX) with automatic Supabase Postgres caching.

Built separately from `echo-free-ai-hub` so it can be deployed on its own Bolt/Supabase account.

## Routes
- `GET /fast-translate/health` — Status & DB check
- `GET /fast-translate/translate?text=Hello%20world&to=hi` — Instant browser test
- `POST /fast-translate/translate` — JSON `{ "text": "...", "to": "hi" }` or `{ "lines": ["line 1", "line 2"], "to": "hi" }`
- `GET /fast-translate/history` — Recent cached translations from Postgres

## Exact Prompt to Give Bolt AI (New Account)

```text
Import the database schema from supabase/schema.sql and deploy the Edge Function from supabase/functions/fast-translate/index.ts from https://github.com/jayuu3654-afk/echo-fast-translate .

Create a public callable browser link and test these live URLs:
- /health
- /translate?text=Hello%20world%20I%20love%20music&to=hi
- /history

Also show me the exact base URL so I can plug it into my Android app.
```
