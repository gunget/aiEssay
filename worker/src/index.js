import { DurableObject } from "cloudflare:workers";

const PRODUCTION_ORIGINS = new Set([
  "https://gunget.github.io",
]);

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (PRODUCTION_ORIGINS.has(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin),
    },
  });
}

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export class Counter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS counts (id INTEGER PRIMARY KEY, value INTEGER NOT NULL)"
    );
    ctx.storage.sql.exec(
      "INSERT OR IGNORE INTO counts (id, value) VALUES (1, 0)"
    );
  }

  getValue() {
    const rows = this.ctx.storage.sql
      .exec("SELECT value FROM counts WHERE id = 1")
      .toArray();
    return rows.length ? Number(rows[0].value) : 0;
  }

  hit() {
    this.ctx.storage.sql.exec(
      "UPDATE counts SET value = value + 1 WHERE id = 1"
    );
    return this.getValue();
  }

  reset() {
    this.ctx.storage.sql.exec("UPDATE counts SET value = 0 WHERE id = 1");
    return 0;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (request.method === "OPTIONS") {
      if (origin && !isAllowedOrigin(origin)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin),
      });
    }

    if (origin && !isAllowedOrigin(origin)) {
      return jsonResponse({ error: "origin_not_allowed" }, 403, origin);
    }

    const stub = env.COUNTER_DO.get(env.COUNTER_DO.idFromName("ai-essay-complete-v1"));

    if (url.pathname === "/get" && request.method === "GET") {
      const value = await stub.getValue();
      return jsonResponse({ value }, 200, origin);
    }

    if (url.pathname === "/hit" && request.method === "POST") {
      const value = await stub.hit();
      return jsonResponse({ value }, 200, origin);
    }

    if (url.pathname === "/reset" && request.method === "POST") {
      const expected = env.RESET_PASSWORD;
      if (!expected) {
        return jsonResponse({ error: "reset_password_not_configured" }, 503, origin);
      }
      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!token || !timingSafeEqual(token, expected)) {
        return jsonResponse({ error: "unauthorized" }, 401, origin);
      }
      const value = await stub.reset();
      return jsonResponse({ value }, 200, origin);
    }

    return jsonResponse({ error: "not_found" }, 404, origin);
  },
};
