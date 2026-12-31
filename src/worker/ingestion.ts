import type { Env, TelegramFileAttachment, TelegramMessage } from "./env";

const TELEGRAM_BOT_API_MAX_FILE_SIZE = 20 * 1024 * 1024;
const DEFAULT_TENANT_QUOTA = 100 * 1024 * 1024;

interface IngestionSettings {
  tenant_id: string;
  media_redistribution_enabled: number;
}

interface MediaCandidate {
  attachment: TelegramFileAttachment;
  type: "photo" | "video" | "audio" | "document";
  contentType: string;
}

function candidate(message: TelegramMessage): MediaCandidate | null {
  if (message.photo?.length) {
    const largest = message.photo.at(-1);
    if (!largest) return null;
    return {
      attachment: largest,
      type: "photo",
      contentType: "image/jpeg",
    };
  }
  for (const [type, attachment] of [
    ["video", message.video],
    ["audio", message.audio],
    ["document", message.document],
  ] as const) {
    if (!attachment) continue;
    const mime = attachment.mime_type?.toLowerCase() ?? "application/octet-stream";
    if (
      mime === "image/svg+xml" ||
      mime === "text/html" ||
      mime === "application/xhtml+xml" ||
      mime.includes("javascript")
    ) return null;
    return { attachment, type, contentType: mime };
  }
  return null;
}

function safeTelegramPath(path: string): boolean {
  return /^[a-zA-Z0-9_./-]{1,512}$/.test(path) && !path.split("/").includes("..");
}

async function telegramGetFile(env: Env, fileId: string): Promise<{ file_path?: string; file_size?: number }> {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file_id: fileId }),
  });
  if (!response.ok) throw new Error(`Telegram getFile failed (${response.status})`);
  const payload = await response.json() as { ok?: boolean; result?: { file_path?: string; file_size?: number } };
  if (!payload.ok || !payload.result?.file_path || !safeTelegramPath(payload.result.file_path)) {
    throw new Error("Telegram did not provide a valid file path");
  }
  return payload.result;
}

async function telegramFileInfo(
  env: Env,
  fileId: string,
): Promise<{ path: string; size: number }> {
  const file = await telegramGetFile(env, fileId);
  if (!Number.isSafeInteger(file.file_size) || !file.file_size || file.file_size > TELEGRAM_BOT_API_MAX_FILE_SIZE) {
    throw new Error("Media exceeds the standard Telegram Bot API download limit");
  }
  return { path: file.file_path as string, size: file.file_size };
}

async function storeTelegramFile(
  env: Env,
  path: string,
  size: number,
  key: string,
  contentType: string,
): Promise<void> {
  const url = `https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${path}`;
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Telegram file download failed (${response.status})`);
  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize !== size) {
    await response.body.cancel();
    throw new Error("Telegram file size did not match the authorized metadata");
  }
  await env.MEDIA.put(key, response.body, {
    httpMetadata: { contentType },
    customMetadata: { source: "telegram-authorized-update" },
  });
}

async function reserveStorage(env: Env, tenantId: string, bytes: number): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE tenant_storage_usage SET bytes_used = bytes_used + ?, updated_at = datetime('now')
      WHERE tenant_id = ? AND bytes_used + ? <= quota_bytes`,
  ).bind(bytes, tenantId, bytes).run();
  return result.meta.changes > 0;
}

async function releaseStorage(env: Env, tenantId: string, bytes: number): Promise<void> {
  await env.DB.prepare(
    `UPDATE tenant_storage_usage
        SET bytes_used = MAX(0, bytes_used - ?), updated_at = datetime('now')
      WHERE tenant_id = ?`,
  ).bind(bytes, tenantId).run();
}

async function storeThumbnail(
  env: Env,
  tenantId: string,
  mediaId: string,
  attachment: NonNullable<TelegramFileAttachment["thumbnail"]>,
): Promise<void> {
  const key = `${tenantId}/thumbnails/${mediaId}.jpg`;
  let reserved = false;
  let size = 0;
  try {
    const file = await telegramFileInfo(env, attachment.file_id);
    size = file.size;
    reserved = await reserveStorage(env, tenantId, size);
    if (!reserved) return;
    await storeTelegramFile(env, file.path, size, key, "image/jpeg");
    await env.DB.prepare("UPDATE media_items SET thumbnail_key = ? WHERE id = ?")
      .bind(key, mediaId).run();
  } catch (error) {
    if (reserved) await releaseStorage(env, tenantId, size);
    await env.MEDIA.delete(key);
    console.error(JSON.stringify({
      event: "media_thumbnail_failed",
      mediaId,
      errorCode: error instanceof Error ? error.name.slice(0, 64) : "unknown",
    }));
  }
}

export async function ingestAuthorizedTelegramMedia(env: Env, message: TelegramMessage): Promise<void> {
  const selected = candidate(message);
  if (!selected || message.has_protected_content || !["group", "supergroup", "channel"].includes(message.chat.type)) return;
  const settings = await env.DB.prepare(
    `SELECT cc.tenant_id, ts.media_redistribution_enabled
       FROM connected_chats cc
       JOIN tenant_settings ts ON ts.tenant_id = cc.tenant_id
       JOIN tenants t ON t.id = cc.tenant_id
      WHERE cc.telegram_chat_id = ? AND t.status = 'active'
        AND ts.media_ingest_enabled = 1 AND ts.media_redistribution_enabled = 1
      LIMIT 1`,
  ).bind(String(message.chat.id)).first<IngestionSettings>();
  if (!settings) return;

  const fileInfo = await telegramFileInfo(env, selected.attachment.file_id);
  const reportedSize = selected.attachment.file_size;
  if (reportedSize !== undefined && reportedSize !== fileInfo.size) {
    throw new Error("Telegram media size did not match update metadata");
  }
  const id = crypto.randomUUID();
  const objectKey = `${settings.tenant_id}/media/${id}`;
  const title = message.caption?.trim().slice(0, 240) ||
    selected.attachment.file_name?.trim().slice(0, 240) ||
    `${selected.type} ${message.chat.title ?? "community"} ${message.message_id}`;
  const width = selected.attachment.width ?? null;
  const height = selected.attachment.height ?? null;
  const duration = selected.attachment.duration ?? null;
  const albumId = message.media_group_id ? `${settings.tenant_id}:${message.chat.id}:${message.media_group_id}` : null;

  await env.DB.prepare(
    `INSERT OR IGNORE INTO tenant_storage_usage (tenant_id, bytes_used, quota_bytes)
     VALUES (?, 0, ?)`,
  ).bind(settings.tenant_id, DEFAULT_TENANT_QUOTA).run();
  const reserved = await reserveStorage(env, settings.tenant_id, fileInfo.size);
  if (!reserved) return;
  let recordInserted = false;
  try {
    const inserted = await env.DB.prepare(
      `INSERT OR IGNORE INTO media_items
         (id, tenant_id, source_chat_id, source_message_id, object_key, media_type, title,
          caption, content_type, byte_size, duration_seconds, width, height, album_id,
          moderation_state, redistribution_permitted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1)`,
    ).bind(
      id,
      settings.tenant_id,
      String(message.chat.id),
      message.message_id,
      objectKey,
      selected.type,
      title,
      message.caption ?? null,
      selected.contentType,
      fileInfo.size,
      duration,
      width,
      height,
      albumId,
    ).run();
    if (!inserted.meta.changes) {
      await releaseStorage(env, settings.tenant_id, fileInfo.size);
      return;
    }
    recordInserted = true;
    await storeTelegramFile(env, fileInfo.path, fileInfo.size, objectKey, selected.contentType);
    if (selected.type === "video" && selected.attachment.thumbnail?.file_id) {
      await storeThumbnail(env, settings.tenant_id, id, selected.attachment.thumbnail);
    }
  } catch (error) {
    if (recordInserted) {
      await env.MEDIA.delete(objectKey);
      await env.DB.prepare("DELETE FROM media_items WHERE id = ?").bind(id).run();
    }
    await releaseStorage(env, settings.tenant_id, fileInfo.size);
    throw error;
  }
}
