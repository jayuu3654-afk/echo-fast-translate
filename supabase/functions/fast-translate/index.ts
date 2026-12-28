// Echo Fast Translate — Pure Bolt / Supabase Edge Function
// Uses Google Translate's zero-key GTX web endpoint (`translate.googleapis.com`).
// Zero Railway · Zero Docker · Zero Login · Zero API Key.
//
// Routes:
//   GET  /fast-translate/health
//   GET  /fast-translate/translate?text=Hello+world&to=hi&from=auto
//   POST /fast-translate/translate   { "text": "...", "to": "hi" } OR { "lines": ["..."], "to": "hi" }
//   GET  /fast-translate/history

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const GTX_URL = "https://translate.googleapis.com/translate_a/single";
const CLIENTS5_URL = "https://clients5.google.com/translate_a/t";

async function gtxTranslate(text: string, to: string, from = "auto"): Promise<{ translated: string; detected: string; engine: string }> {
  const attempts: Array<{ name: string; run: () => Promise<{ translated: string; detected: string }> }> = [
    {
      name: "clients5-chrome-ex",
      run: async () => {
        const params = new URLSearchParams({
          client: "dict-chrome-ex",
          sl: from || "auto",
          tl: to || "en",
          q: text,
        });
        const res = await fetch(`${CLIENTS5_URL}?${params.toString()}`, {
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        if (!res.ok) throw new Error(`clients5 HTTP ${res.status}`);
        const data = await res.json();
        const first = Array.isArray(data) ? data[0] : null;
        if (Array.isArray(first) && typeof first[0] === "string") {
          return { translated: first[0], detected: typeof first[1] === "string" ? first[1] : from };
        }
        if (typeof first === "string") {
          return { translated: first, detected: from };
        }
        throw new Error("clients5 unexpected response");
      },
    },
    {
      name: "gtx-chrome-ex",
      run: async () => {
        const params = new URLSearchParams({
          client: "dict-chrome-ex",
          sl: from || "auto",
          tl: to || "en",
          dt: "t",
          q: text,
        });
        const res = await fetch(`${GTX_URL}?${params.toString()}`, {
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        if (!res.ok) throw new Error(`dict-chrome-ex HTTP ${res.status}`);
        const data = await res.json();
        const segments = Array.isArray(data?.[0]) ? data[0] : [];
        const translated = segments
          .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
          .join("");
        const detected = typeof data?.[2] === "string" ? data[2] : from;
        return { translated, detected };
      },
    },
    {
      name: "gtx",
      run: async () => {
        const params = new URLSearchParams({
          client: "gtx",
          sl: from || "auto",
          tl: to || "en",
          dt: "t",
          q: text,
        });
        const res = await fetch(`${GTX_URL}?${params.toString()}`, {
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        if (!res.ok) throw new Error(`gtx HTTP ${res.status}`);
        const data = await res.json();
        const segments = Array.isArray(data?.[0]) ? data[0] : [];
        const translated = segments
          .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
          .join("");
        const detected = typeof data?.[2] === "string" ? data[2] : from;
        return { translated, detected };
      },
    },
  ];

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const out = await attempt.run();
      if (out.translated) return { ...out, engine: attempt.name };
    } catch (err) {
      errors.push(`${attempt.name}: ${String(err)}`);
    }
  }
  throw new Error(`All translate upstreams failed (${errors.join(" | ")})`);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/fast-translate/, "") || "/";

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseKey =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

  try {
    if (path === "/" || path === "/health") {
      return json({
        status: "ok",
        service: "echo-fast-translate",
        engine: "google-translate-gtx-free",
        zero_key_ready: true,
        db_connected: Boolean(supabase),
        quick_browser_test: "/fast-translate/translate?text=Hello%20world%20I%20love%20music&to=hi",
      });
    }

    if (path === "/translate" && (req.method === "GET" || req.method === "POST")) {
      let sourceText = "";
      let inputLines: string[] | null = null;
      let to = "hi";
      let from = "auto";

      if (req.method === "GET") {
        sourceText = (url.searchParams.get("text") ?? url.searchParams.get("q") ?? "").trim();
        to = (url.searchParams.get("to") ?? url.searchParams.get("tl") ?? "hi").trim();
        from = (url.searchParams.get("from") ?? url.searchParams.get("sl") ?? "auto").trim();
      } else {
        const body = await req.json();
        to = String(body.to ?? body.tl ?? body.target ?? "hi").trim();
        from = String(body.from ?? body.sl ?? body.source ?? "auto").trim();
        if (Array.isArray(body.lines)) {
          inputLines = body.lines.map((l: unknown) => String(l ?? ""));
          sourceText = inputLines.join("\n");
        } else {
          sourceText = String(body.text ?? body.q ?? "").trim();
        }
      }

      if (!sourceText.trim()) {
        return json({ error: "Missing text or lines" }, 400);
      }

      // 1. Check Postgres cache first
      if (supabase) {
        const { data: cached } = await supabase
          .from("translation_cache")
          .select("translated_text, detected_lang")
          .eq("target_lang", to)
          .eq("source_text", sourceText)
          .limit(1)
          .maybeSingle();
        if (cached?.translated_text) {
          const lines = inputLines ? cached.translated_text.split("\n") : cached.translated_text.split("\n");
          return json({
            translated: cached.translated_text,
            lines,
            target_lang: to,
            detected_lang: cached.detected_lang ?? from,
            cached: true,
          });
        }
      }

      // 2. Translate live via zero-key fallback chain (clients5 -> dict-chrome-ex -> gtx)
      const { translated, detected, engine } = await gtxTranslate(sourceText, to, from);
      const lines = translated.split("\n");

      // 3. Save in Postgres cache
      if (supabase && translated.trim()) {
        await supabase.from("translation_cache").insert({
          source_text: sourceText,
          target_lang: to,
          source_lang: from,
          detected_lang: detected,
          translated_text: translated,
        });
      }

      return json({
        translated,
        lines,
        target_lang: to,
        detected_lang: detected,
        engine,
        cached: false,
      });
    }

    if (path === "/history" && req.method === "GET") {
      if (!supabase) return json({ error: "Database not configured" }, 503);
      const { data } = await supabase
        .from("translation_cache")
        .select("source_text,translated_text,target_lang,detected_lang,created_at")
        .order("created_at", { ascending: false })
        .limit(25);
      return json({ translations: data ?? [] });
    }

    return json({ error: "Unknown route", path }, 404);
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
