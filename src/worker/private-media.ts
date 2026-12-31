import type { Env, MediaItem } from "./env";
import { verifyMiniAppInitData } from "./init-data";

interface TenantRow {
  tenant_id: string;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

async function authenticate(request: Request, env: Env) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("tma ")) return null;
  return verifyMiniAppInitData(authorization.slice(4), env.TELEGRAM_BOT_TOKEN);
}

async function authorizedTenants(env: Env, userId: number): Promise<TenantRow[]> {
  const result = await env.DB.prepare(
    `SELECT tm.tenant_id
       FROM tenant_members tm
       JOIN tenants t ON t.id = tm.tenant_id
      WHERE tm.telegram_user_id = ? AND t.status = 'active'`,
  ).bind(String(userId)).all<TenantRow>();
  return result.results;
}

export function parseByteRange(value: string | null, size: number): { start: number; end: number } | null | "invalid" {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2]) || value.includes(",")) return "invalid";
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) {
    return "invalid";
  }
  return { start, end: Math.min(end, size - 1) };
}

export async function listPrivateMedia(request: Request, env: Env): Promise<Response> {
  const user = await authenticate(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  const tenants = await authorizedTenants(env, user.id);
  if (tenants.length === 0) return json({ error: "no_media_access" }, 403);
  const requestedLimit = Number(new URL(request.url).searchParams.get("limit") ?? "24");
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 48) : 24;
  const cursor = new URL(request.url).searchParams.get("cursor");
  const cursorDate = cursor && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(cursor) ? cursor : null;
  const tenantIds = tenants.map(({ tenant_id }) => tenant_id);
  const rows = (await env.DB.prepare(
    `SELECT id, title, media_type, content_type, byte_size, duration_seconds, width, height,
            access_class, created_at
       FROM media_items
      WHERE tenant_id IN (${tenantIds.map(() => "?").join(",")})
        AND moderation_state = 'approved'
        AND redistribution_permitted = 1
        AND access_class = 'general'
        AND (? IS NULL OR created_at < ?)
      ORDER BY created_at DESC
      LIMIT ?`,
  ).bind(...tenantIds, cursorDate, cursorDate, limit + 1).all<MediaItem>()).results;
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  return json({ items, nextCursor: hasMore ? items.at(-1)?.created_at ?? null : null });
}

export async function streamPrivateMedia(request: Request, env: Env, mediaId: string): Promise<Response> {
  const user = await authenticate(request, env);
  if (!user) return new Response("Unauthorized", { status: 401, headers: { "cache-control": "no-store" } });
  const tenants = await authorizedTenants(env, user.id);
  if (tenants.length === 0) return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
  const item = await env.DB.prepare(
    `SELECT object_key, content_type, byte_size, access_class
       FROM media_items
      WHERE id = ? AND tenant_id IN (${tenants.map(() => "?").join(",")})
        AND moderation_state = 'approved' AND redistribution_permitted = 1`,
  ).bind(mediaId, ...tenants.map(({ tenant_id }) => tenant_id))
    .first<{ object_key: string; content_type: string; byte_size: number; access_class: string }>();
  if (!item) return new Response("Not found", { status: 404 });
  if (item.access_class !== "general") return new Response("Age verification required", { status: 403 });

  const range = parseByteRange(request.headers.get("range"), item.byte_size);
  const headers = new Headers({
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "content-type": item.content_type,
    "content-disposition": "inline",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  });
  if (range === "invalid") {
    headers.set("content-range", `bytes */${item.byte_size}`);
    return new Response(null, { status: 416, headers });
  }
  const object = range
    ? await env.MEDIA.get(item.object_key, { range: { offset: range.start, length: range.end - range.start + 1 } })
    : await env.MEDIA.get(item.object_key);
  if (!object) return new Response("Not found", { status: 404 });
  if (range) {
    headers.set("content-range", `bytes ${range.start}-${range.end}/${item.byte_size}`);
    headers.set("content-length", String(range.end - range.start + 1));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("content-length", String(item.byte_size));
  return new Response(object.body, { headers });
}
