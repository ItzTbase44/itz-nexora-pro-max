import type { Env, TelegramUpdate } from "./env";
import { handleTelegramUpdate } from "./bot";
import { isTelegramUpdate } from "./telegram";
import { ingestAuthorizedTelegramMedia } from "./ingestion";
import { runScheduledWork } from "./scheduler";
import {
  createMediaSession,
  endMediaSession,
  getPrivateThumbnail,
  listPrivateMedia,
  recordProgress,
  reportMedia,
  streamPrivateMedia,
  updateFavorite,
} from "./media-library";

const MAX_WEBHOOK_BYTES = 256 * 1024;
const corsHeaders = {
  "access-control-allow-headers": "authorization,content-type",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
  "vary": "origin",
};
function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
function cors(response: Response, request: Request, env: Env): Response {
  const origin = request.headers.get("origin");
  const headers = new Headers(response.headers);
  if (origin && (origin === env.MINI_APP_ORIGIN || origin === new URL(request.url).origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
  }
  for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

async function handleWebhook(request: Request, env: Env): Promise<Response> {
  if (request.headers.get("x-telegram-bot-api-secret-token") !== env.TELEGRAM_WEBHOOK_SECRET) {
    return json({ error: "unauthorized" }, 401);
  }
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_WEBHOOK_BYTES) return json({ error: "payload_too_large" }, 413);
  const rawBody = await readBoundedBody(request);
  if (rawBody === null) return json({ error: "payload_too_large_or_invalid_encoding" }, 413);
  let update: unknown;
  try {
    update = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!isTelegramUpdate(update)) return json({ error: "invalid_update" }, 400);

  const inserted = await env.DB.prepare(
    `INSERT INTO webhook_inbox (update_id, state, last_attempt_at)
     VALUES (?, 'processing', datetime('now'))
     ON CONFLICT(update_id) DO UPDATE SET
       state = 'processing',
       last_attempt_at = datetime('now'),
       error_code = NULL
     WHERE webhook_inbox.attempts < 5
       AND (webhook_inbox.state = 'failed'
         OR (webhook_inbox.state = 'processing'
           AND webhook_inbox.last_attempt_at < datetime('now', '-5 minutes')))`,
  ).bind(update.update_id).run();
  if (inserted.meta.changes === 0) return json({ ok: true, duplicate: true });

  try {
    await handleTelegramUpdate(env, update as TelegramUpdate);
    const message = (update as TelegramUpdate).message ?? (update as TelegramUpdate).channel_post;
    if (message) await ingestAuthorizedTelegramMedia(env, message);
    await env.DB.prepare(
      "UPDATE webhook_inbox SET state = 'processed', processed_at = datetime('now') WHERE update_id = ?",
    ).bind(update.update_id).run();
    return json({ ok: true });
  } catch (error) {
    await env.DB.prepare(
      "UPDATE webhook_inbox SET state = 'failed', attempts = attempts + 1, error_code = ? WHERE update_id = ?",
    ).bind(error instanceof Error ? error.name.slice(0, 64) : "unknown", update.update_id).run();
    console.error(JSON.stringify({ event: "telegram_update_failed", updateId: update.update_id }));
    return json({ error: "update_processing_failed" }, 500);
  }
}

async function readBoundedBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_WEBHOOK_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return "";
  }
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/healthz" && request.method === "GET") {
    return json({ status: "ok", service: "nexora-worker" });
  }
  if (url.pathname === "/telegram/webhook" && request.method === "POST") {
    return handleWebhook(request, env);
  }
  if (url.pathname.startsWith("/api/") && ["POST", "PUT", "DELETE"].includes(request.method)) {
    const origin = request.headers.get("origin");
    if (!origin || (origin !== env.MINI_APP_ORIGIN && origin !== url.origin)) {
      return json({ error: "origin_not_allowed" }, 403);
    }
  }
  if (url.pathname === "/api/session" && request.method === "POST") {
    return createMediaSession(request, env);
  }
  if (url.pathname === "/api/session" && request.method === "DELETE") {
    return endMediaSession(request, env);
  }
  if (url.pathname === "/api/media" && request.method === "GET") {
    return listPrivateMedia(request, env);
  }
  if (url.pathname === "/api/favorites" && request.method === "GET") {
    return listPrivateMedia(request, env, "favorites");
  }
  if (url.pathname === "/api/history" && request.method === "GET") {
    return listPrivateMedia(request, env, "history");
  }
  const mediaMatch = /^\/api\/media\/([a-zA-Z0-9_-]{1,128})\/(stream|thumbnail|favorite|progress|report)$/.exec(url.pathname);
  if (mediaMatch) {
    const mediaId = decodeURIComponent(mediaMatch[1]);
    switch (mediaMatch[2]) {
      case "stream":
        if (request.method === "GET") return streamPrivateMedia(request, env, mediaId);
        break;
      case "thumbnail":
        if (request.method === "GET") return getPrivateThumbnail(request, env, mediaId);
        break;
      case "favorite":
        if (request.method === "PUT") return updateFavorite(request, env, mediaId, true);
        if (request.method === "DELETE") return updateFavorite(request, env, mediaId, false);
        break;
      case "progress":
        if (request.method === "POST") return recordProgress(request, env, mediaId);
        break;
      case "report":
        if (request.method === "POST") return reportMedia(request, env, mediaId);
        break;
    }
  }
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return json({ error: "not_found" }, 404);
  }
  if (env.ASSETS && (request.method === "GET" || request.method === "HEAD")) {
    return env.ASSETS.fetch(request);
  }
  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return cors(new Response(null, { status: 204 }), request, env);
    }
    const response = await route(request, env);
    return cors(response, request, env);
  },
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await env.DB.prepare("DELETE FROM idempotency_keys WHERE expires_at < datetime('now')").run();
    await env.DB.prepare("DELETE FROM web_sessions WHERE expires_at < datetime('now')").run();
    await env.DB.prepare(
      "DELETE FROM webhook_inbox WHERE state IN ('processed', 'failed') AND received_at < datetime('now', '-30 days')",
    ).run();
    await runScheduledWork(env);
  },
};
