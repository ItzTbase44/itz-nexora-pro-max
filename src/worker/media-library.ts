import type { Env, MediaItem } from "./env";
import { verifyMiniAppInitData } from "./init-data";

const SESSION_SECONDS = 30 * 60;
const encoder = new TextEncoder();

interface TenantRow {
  tenant_id: string;
}

interface SessionUser {
  id: number;
  tenants: TenantRow[];
}

interface MediaRow extends MediaItem {
  has_thumbnail: number;
  progress_seconds: number | null;
  is_favorite: number;
  sort_at: string;
}

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const resultHeaders = new Headers(headers);
  resultHeaders.set("cache-control", "no-store");
  resultHeaders.set("x-content-type-options", "nosniff");
  resultHeaders.set("referrer-policy", "no-referrer");
  return Response.json(data, { status, headers: resultHeaders });
}

function cookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const [key, ...valueParts] = part.trim().split("=");
    if (key === name) return valueParts.join("=") || null;
  }
  return null;
}

async function digest(value: string): Promise<string> {
  const result = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function memberships(env: Env, userId: number): Promise<TenantRow[]> {
  const result = await env.DB.prepare(
    `SELECT tm.tenant_id
       FROM tenant_members tm
       JOIN tenants t ON t.id = tm.tenant_id
      WHERE tm.telegram_user_id = ? AND t.status = 'active'`,
  ).bind(String(userId)).all<TenantRow>();
  return result.results;
}

async function sessionUser(request: Request, env: Env): Promise<SessionUser | null> {
  const token = cookieValue(request, "nexora_session");
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await env.DB.prepare(
    `SELECT telegram_user_id FROM web_sessions
      WHERE token_hash = ? AND expires_at > datetime('now')`,
  ).bind(await digest(token)).first<{ telegram_user_id: string }>();
  if (!row || !/^\d{1,20}$/.test(row.telegram_user_id)) return null;
  const id = Number(row.telegram_user_id);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const tenants = await memberships(env, id);
  return tenants.length ? { id, tenants } : null;
}

function cookieHeader(token: string | null, request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  if (!token) return `nexora_session=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
  return `nexora_session=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${SESSION_SECONDS}${secure}`;
}

export async function createMediaSession(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && origin !== env.MINI_APP_ORIGIN && origin !== new URL(request.url).origin) {
    return json({ error: "origin_not_allowed" }, 403);
  }
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("tma ")) return json({ error: "unauthorized" }, 401);
  const user = await verifyMiniAppInitData(authorization.slice(4), env.TELEGRAM_BOT_TOKEN);
  if (!user) return json({ error: "unauthorized" }, 401);
  const tenantRows = await memberships(env, user.id);
  if (!tenantRows.length) return json({ error: "no_media_access" }, 403);
  const token = randomToken();
  await env.DB.prepare(
    `INSERT INTO web_sessions (token_hash, telegram_user_id, expires_at)
     VALUES (?, ?, datetime('now', ?))`,
  ).bind(await digest(token), String(user.id), `+${SESSION_SECONDS} seconds`).run();
  return json({ ok: true, expiresIn: SESSION_SECONDS }, 200, {
    "set-cookie": cookieHeader(token, request),
  });
}

export async function endMediaSession(request: Request, env: Env): Promise<Response> {
  const token = cookieValue(request, "nexora_session");
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    await env.DB.prepare("DELETE FROM web_sessions WHERE token_hash = ?").bind(await digest(token)).run();
  }
  return json({ ok: true }, 200, { "set-cookie": cookieHeader(null, request) });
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

function cursorParts(cursor: string | null): { date: string; id: string } | null {
  if (!cursor) return null;
  const separator = cursor.indexOf("~");
  if (separator <= 0) return null;
  const date = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date) || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
  return { date, id };
}

export async function listPrivateMedia(request: Request, env: Env, view: "library" | "favorites" | "history" = "library"): Promise<Response> {
  const user = await sessionUser(request, env);
  if (!user) return json({ error: "session_expired" }, 401);
  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") ?? "24");
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 48) : 24;
  const cursor = cursorParts(url.searchParams.get("cursor"));
  const search = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const mediaType = url.searchParams.get("type");
  const tenantIds = user.tenants.map(({ tenant_id }) => tenant_id);
  const sortColumn = view === "history" ? "h.updated_at" : "m.created_at";
  const params: unknown[] = [...tenantIds];
  const where: string[] = [
    `m.tenant_id IN (${tenantIds.map(() => "?").join(",")})`,
    "m.moderation_state = 'approved'",
    "m.redistribution_permitted = 1",
    "m.access_class = 'general'",
  ];
  if (search) {
    where.push("LOWER(m.title) LIKE ? ESCAPE '\\'");
    const escaped = search.toLocaleLowerCase().replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
    params.push(`%${escaped}%`);
  }
  if (mediaType && ["photo", "video", "audio", "document"].includes(mediaType)) {
    where.push("m.media_type = ?");
    params.push(mediaType);
  }
  let join = "";
  if (view === "favorites") {
    join = "JOIN media_favorites f ON f.media_id = m.id AND f.tenant_id = m.tenant_id";
    where.push("f.telegram_user_id = ?");
    params.push(String(user.id));
  } else if (view === "history") {
    join = "JOIN media_watch_history h ON h.media_id = m.id AND h.tenant_id = m.tenant_id";
    where.push("h.telegram_user_id = ?");
    params.push(String(user.id));
  }
  if (cursor) {
    where.push(`(${sortColumn} < ? OR (${sortColumn} = ? AND m.id < ?))`);
    params.push(cursor.date, cursor.date, cursor.id);
  }
  params.push(limit + 1);
  const result = await env.DB.prepare(
    `SELECT m.id, m.title, m.media_type, m.content_type, m.byte_size, m.duration_seconds,
            m.width, m.height, m.access_class, m.created_at,
            CASE WHEN m.thumbnail_key IS NOT NULL THEN 1 ELSE 0 END AS has_thumbnail,
            ${sortColumn} AS sort_at,
            ${view === "history" ? "h.progress_seconds" : "NULL AS progress_seconds"},
            EXISTS(SELECT 1 FROM media_favorites f2
                    WHERE f2.tenant_id = m.tenant_id AND f2.media_id = m.id
                      AND f2.telegram_user_id = ?) AS is_favorite
       FROM media_items m ${join}
      WHERE ${where.join(" AND ")}
      ORDER BY ${sortColumn} DESC, m.id DESC
      LIMIT ?`,
  ).bind(String(user.id), ...params).all<MediaRow>();
  const rows = result.results;
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit).map((item) => ({
    ...item,
    streamUrl: `/api/media/${encodeURIComponent(item.id)}/stream`,
    thumbnailUrl: item.media_type === "photo" || item.has_thumbnail
      ? `/api/media/${encodeURIComponent(item.id)}/thumbnail`
      : null,
  }));
  const last = items.at(-1);
  return json({
    items,
    nextCursor: hasMore && last ? `${last.sort_at}~${last.id}` : null,
  });
}

async function authorizedItem(request: Request, env: Env, mediaId: string, select: string) {
  const user = await sessionUser(request, env);
  if (!user) return { response: json({ error: "session_expired" }, 401) } as const;
  const tenantIds = user.tenants.map(({ tenant_id }) => tenant_id);
  const item = await env.DB.prepare(
    `SELECT ${select} FROM media_items
      WHERE id = ? AND tenant_id IN (${tenantIds.map(() => "?").join(",")})
        AND moderation_state = 'approved' AND redistribution_permitted = 1
        AND access_class = 'general'`,
  ).bind(mediaId, ...tenantIds).first<Record<string, unknown>>();
  if (!item) return { response: new Response("Not found", { status: 404 }) } as const;
  return { user, item } as const;
}

export async function streamPrivateMedia(request: Request, env: Env, mediaId: string): Promise<Response> {
  const auth = await authorizedItem(request, env, mediaId, "object_key, content_type, byte_size");
  if ("response" in auth && auth.response) return auth.response;
  const { item } = auth;
  const byteSize = Number(item.byte_size);
  if (!Number.isSafeInteger(byteSize) || byteSize < 0) return new Response("Invalid media metadata", { status: 500 });
  const range = parseByteRange(request.headers.get("range"), byteSize);
  const headers = new Headers({
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "content-type": String(item.content_type),
    "content-disposition": "inline",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "vary": "cookie",
  });
  if (range === "invalid") {
    headers.set("content-range", `bytes */${byteSize}`);
    return new Response(null, { status: 416, headers });
  }
  const key = String(item.object_key);
  const object = range
    ? await env.MEDIA.get(key, { range: { offset: range.start, length: range.end - range.start + 1 } })
    : await env.MEDIA.get(key);
  if (!object) return new Response("Not found", { status: 404, headers });
  if (range) {
    headers.set("content-range", `bytes ${range.start}-${range.end}/${byteSize}`);
    headers.set("content-length", String(range.end - range.start + 1));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("content-length", String(byteSize));
  return new Response(object.body, { headers });
}

export async function getPrivateThumbnail(request: Request, env: Env, mediaId: string): Promise<Response> {
  const auth = await authorizedItem(request, env, mediaId, "object_key, thumbnail_key, content_type");
  if ("response" in auth && auth.response) return auth.response;
  const key = typeof auth.item.thumbnail_key === "string" ? auth.item.thumbnail_key : null;
  const mediaType = String(auth.item.content_type);
  if (!key && !mediaType.startsWith("image/")) return new Response("Thumbnail unavailable", { status: 404 });
  const object = await env.MEDIA.get(key ?? String(auth.item.object_key));
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: {
      "cache-control": "private, no-store",
      "content-type": key ? "image/jpeg" : mediaType,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "vary": "cookie",
    },
  });
}

export async function updateFavorite(request: Request, env: Env, mediaId: string, favorite: boolean): Promise<Response> {
  const auth = await authorizedItem(request, env, mediaId, "tenant_id");
  if ("response" in auth && auth.response) return auth.response;
  if (favorite) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO media_favorites (tenant_id, telegram_user_id, media_id)
       VALUES (?, ?, ?)`,
    ).bind(String(auth.item.tenant_id), String(auth.user.id), mediaId).run();
  } else {
    await env.DB.prepare(
      "DELETE FROM media_favorites WHERE tenant_id = ? AND telegram_user_id = ? AND media_id = ?",
    ).bind(String(auth.item.tenant_id), String(auth.user.id), mediaId).run();
  }
  return json({ ok: true, favorite });
}

export async function reportMedia(request: Request, env: Env, mediaId: string): Promise<Response> {
  const auth = await authorizedItem(request, env, mediaId, "tenant_id");
  if ("response" in auth && auth.response) return auth.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (typeof body !== "object" || body === null) return json({ error: "invalid_report" }, 400);
  const reason = (body as Record<string, unknown>).reason;
  if (!["unsafe", "copyright", "privacy", "incorrect"].includes(String(reason))) {
    return json({ error: "invalid_report_reason" }, 400);
  }
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const inserted = await env.DB.prepare(
    `INSERT INTO media_reports (id, tenant_id, media_id, reporter_telegram_user_id, reason)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  ).bind(id, String(auth.item.tenant_id), mediaId, String(auth.user.id), reason).run();
  return json({ ok: true, duplicate: inserted.meta.changes === 0 }, inserted.meta.changes === 0 ? 200 : 201);
}

export async function recordProgress(request: Request, env: Env, mediaId: string): Promise<Response> {
  const auth = await authorizedItem(request, env, mediaId, "tenant_id, duration_seconds");
  if ("response" in auth && auth.response) return auth.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (typeof body !== "object" || body === null || !Number.isSafeInteger((body as Record<string, unknown>).progressSeconds)) {
    return json({ error: "invalid_progress" }, 400);
  }
  const seconds = Number((body as Record<string, unknown>).progressSeconds);
  if (seconds < 0 || seconds > 86_400) return json({ error: "invalid_progress" }, 400);
  const duration = Number(auth.item.duration_seconds);
  const completed = Number.isFinite(duration) && duration > 0 && seconds >= duration - 5;
  await env.DB.prepare(
    `INSERT INTO media_watch_history
       (tenant_id, telegram_user_id, media_id, progress_seconds, completed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(tenant_id, telegram_user_id, media_id) DO UPDATE SET
       progress_seconds = excluded.progress_seconds,
       completed_at = excluded.completed_at,
       updated_at = datetime('now')`,
  ).bind(
    String(auth.item.tenant_id),
    String(auth.user.id),
    mediaId,
    seconds,
    completed ? new Date().toISOString() : null,
  ).run();
  return json({ ok: true });
}
