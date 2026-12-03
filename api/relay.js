export const config = {
  runtime: 'edge',
};

export default async function handler(request) {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-relay-key, x-relay-target, anthropic-version",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // ۱. بررسی رمز امنیتی RELAY_KEY
  const relayKey = request.headers.get("x-relay-key");
  if (process.env.RELAY_KEY && relayKey !== process.env.RELAY_KEY) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  // ۲. خواندن آدرس مقصد از هدر x-relay-target
  const target = request.headers.get("x-relay-target");
  if (!target) {
    return new Response("Vercel Relay is active. Send x-relay-target header.", {
      status: 200,
      headers: corsHeaders
    });
  }

  let targetUrl;
  try {
    targetUrl = new URL(target);
  } catch {
    return new Response("Invalid x-relay-target URL", { status: 400, headers: corsHeaders });
  }

  // ۳. ساخت هدرهای تمیز و تزریق کلید مربوط به هر سرویس
  const cleanHeaders = new Headers();
  cleanHeaders.set("Content-Type", request.headers.get("Content-Type") || "application/json");
  cleanHeaders.set("Accept", "application/json");

  // الف) سرویس OpenAI
  if (targetUrl.hostname.endsWith("openai.com")) {
    if (process.env.OPENAI_API_KEY) {
      cleanHeaders.set("Authorization", `Bearer ${process.env.OPENAI_API_KEY}`);
    }
  }

  // ب) سرویس Anthropic (Claude)
  if (targetUrl.hostname.endsWith("anthropic.com")) {
    if (process.env.ANTHROPIC_API_KEY) {
      cleanHeaders.set("x-api-key", process.env.ANTHROPIC_API_KEY);
    }
    cleanHeaders.set("anthropic-version", request.headers.get("anthropic-version") || "2023-06-01");
  }

  // ج) سرویس Perplexity
  if (targetUrl.hostname.endsWith("perplexity.ai")) {
    if (process.env.PPLX_RELAY_KEY) {
      cleanHeaders.set("Authorization", `Bearer ${process.env.PPLX_RELAY_KEY}`);
    }
    cleanHeaders.set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
    cleanHeaders.set("Origin", "https://console.perplexity.ai");
    cleanHeaders.set("Referer", "https://console.perplexity.ai/");
  }

  // ۴. ارسال درخواست از سرور آمریکا به مقصد و برگرداندن پاسخ
  const response = await fetch(targetUrl.toString(), {
    method: request.method,
    headers: cleanHeaders,
    body: request.method !== "GET" && request.method !== "HEAD" ? request.body : undefined,
  });

  const newResponseHeaders = new Headers(response.headers);
  Object.entries(corsHeaders).forEach(([k, v]) => newResponseHeaders.set(k, v));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newResponseHeaders
  });
}
