import type { Env, MediaItem } from "./env";
import { verifyMiniAppInitData } from "./init-data";

const textEncoder = new TextEncoder();
const TOKEN_TTL_SECONDS = 300;

interface StreamClaims {
  mediaId: string;
  tenantId: string;
  userId: number;
  exp: number;
}

interface TenantRow {
  tenant_id: string;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sign(value: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, textEncoder.encode(value)));
}

async function verifySignature(value: string, signature: string, secret: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  try {
    return await crypto.subtle.verify("HMAC", key, fromBase64Url(signature), textEncoder.encode(value));
  } catch {
    return false;
  }
}

export async function makeStreamToken(
  claims: StreamClaims,
  secret: string,
): Promise<string> {
  const payload = base64Url(textEncoder.encode(JSON.stringify(claims)));
  return `${payload}.${base64Url(await sign(payload, secret))}`;
}

async function readStreamToken(token: string, secret: string): Promise<StreamClaims | null> {
  if (token.length > 2048) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || !(await verifySignature(payload, signature, secret))) return null;
  try {
    const claims: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    if (typeof claims !== "object" || claims === null) return null;
    const data = claims as Record<string, unknown>;
    if (
      typeof data.mediaId !== "string" ||
      typeof data.tenantId !== "string" ||
      !Number.isSafeInteger(data.userId) ||
      !Number.isSafeInteger(data.exp) ||
      Number(data.exp) <= Math.floor(Date.now() / 1000)
    ) return null;
    return data as unknown as StreamClaims;
  } catch {
    return null;
  }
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

function parseRange(value: string | null, size: number): { start: number; end: number } | null | "invalid" {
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

export async function handleMediaRequest(
  request: Request,
  env: Env,
  mediaId: string,
  action: "list" | "token" | "stream",
): Promise<Response> {
  if (action === "stream") return streamMedia(request, env, mediaId);
  const user = await authenticate(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  const tenants = await authorizedTenants(env, user.id);
  if (tenants.length === 0) return json({ error: "no_media_access" }, 403);
  const tenantIds = tenants.map(({ tenant_id }) => tenant_id);

  if (action === "list") {
    const requestedLimit = Number(new URL(request.url).searchParams.get("limit") ?? "24");
    const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 48) : 24;
    const cursor = new URL(request.url).searchParams.get("cursor");
    const cursorDate = cursor && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(cursor) ? cursor : null;
    const placeholders = tenantIds.map(() => "?").join(",");
    const statement = env.DB.prepare(
      `SELECT id, title, media_type, content_type, byte_size, duration_seconds, width, height,
              access_class, created_at
         FROM media_items
        WHERE tenant_id IN (${placeholders})
          AND moderation_state = 'approved'
          AND redistribution_permitted = 1
          AND access_class = 'general'
          AND (? IS NULL OR created_at < ?)
        ORDER BY created_at DESC
        LIMIT ?`,
    ).bind(...tenantIds, cursorDate, cursorDate, limit + 1);
    const rows = (await statement.all<MediaItem>()).results;
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return json({
      items: items.map((item) => ({
        ...item,
        thumbnailUrl: item.media_type === "video" ? `/api/media/${encodeURIComponent(item.id)}/thumbnail` : null,
        streamTokenUrl: `/api/media/${encodeURIComponent(item.id)}/stream-token`,
      })),
      nextCursor: hasMore ? items.at(-1)?.created_at ?? null : null,
    });
  }

  const item = await env.DB.prepare(
    `SELECT id, tenant_id, access_class
       FROM media_items
      WHERE id = ? AND tenant_id IN (${tenantIds.map(() => "?").join(",")})
        AND moderation_state = 'approved' AND redistribution_permitted = 1`,
  ).bind(mediaId, ...tenantIds).first<{ id: string; tenant_id: string; access_class: string }>();
  if (!item) return json({ error: "not_found" }, 404);
  if (item.access_class !== "general") return json({ error: "age_verification_required" }, 403);
  const token = await makeStreamToken({
    mediaId: item.id,
    tenantId: item.tenant_id,
    userId: user.id,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  }, env.MEDIA_SIGNING_SECRET);
  return json({ url: `/api/media/${encodeURIComponent(item.id)}/stream?token=${encodeURIComponent(token)}`, expiresIn: TOKEN_TTL_SECONDS });
}

async function streamMedia(request: Request, env: Env, mediaId: string): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token");
  const claims = token ? await readStreamToken(token, env.MEDIA_SIGNING_SECRET) : null;
  if (!claims || claims.mediaId !== mediaId) return new Response("Unauthorized", { status: 401 });
  const item = await env.DB.prepare(
    `SELECT object_key, content_type, byte_size
       FROM media_items
      WHERE id = ? AND tenant_id = ? AND moderation_state = 'approved'
        AND redistribution_permitted = 1 AND access_class = 'general'`,
  ).bind(mediaId, claims.tenantId).first<{ object_key: string; content_type: string; byte_size: number }>();
  if (!item) return new Response("Not found", { status: 404 });
  const range = parseRange(request.headers.get("range"), item.byte_size);
  const commonHeaders = new Headers({
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "content-type": item.content_type,
    "content-disposition": "inline",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  });
  if (range === "invalid") {
    commonHeaders.set("content-range", `bytes */${item.byte_size}`);
    return new Response(null, { status: 416, headers: commonHeaders });
  }
  const object = range
    ? await env.MEDIA.get(item.object_key, { range: { offset: range.start, length: range.end - range.start + 1 } })
    : await env.MEDIA.get(item.object_key);
  if (!object) return new Response("Not found", { status: 404 });
  if (range) {
    commonHeaders.set("content-range", `bytes ${range.start}-${range.end}/${item.byte_size}`);
    commonHeaders.set("content-length", String(range.end - range.start + 1));
    return new Response(object.body, { status: 206, headers: commonHeaders });
  }
  commonHeaders.set("content-length", String(item.byte_size));
  return new Response(object.body, { headers: commonHeaders });
}
