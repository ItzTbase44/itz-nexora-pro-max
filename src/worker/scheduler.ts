import type { Env } from "./env";
import { TelegramApiError, telegram } from "./telegram";

interface BulkJob {
  id: string;
  tenant_id: string;
  source_chat_id: string;
  target_chat_id: string;
}

interface BulkItem {
  source_message_id: number;
  attempts: number;
}

interface ScheduledPost {
  id: string;
  tenant_id: string;
  chat_id: string;
  payload_json: string;
}

function nextAttemptSeconds(error: unknown, attempts: number): number {
  if (error instanceof TelegramApiError && error.retryAfterSeconds !== null) {
    return Math.max(1, Math.min(error.retryAfterSeconds, 86_400));
  }
  return Math.min(300 * 2 ** Math.max(0, attempts - 1), 86_400);
}

function errorCode(error: unknown): string {
  if (error instanceof TelegramApiError) return `telegram_${error.errorCode}`;
  if (error instanceof Error) return error.name.slice(0, 64);
  return "unknown";
}

async function globalStop(env: Env): Promise<boolean> {
  const control = await env.DB.prepare(
    "SELECT emergency_stop, maintenance_mode FROM global_controls WHERE id = 1",
  ).first<{ emergency_stop: number; maintenance_mode: number }>();
  return control?.emergency_stop === 1 || control?.maintenance_mode === 1;
}

async function processBulkJob(env: Env, job: BulkJob, leaseId: string): Promise<number> {
  await env.DB.prepare(
    `UPDATE bulk_forward_items SET state = 'failed', attempts = 3,
        error_code = 'delivery_state_unknown',
        updated_at = datetime('now')
      WHERE job_id = ? AND state = 'processing'`,
  ).bind(job.id).run();
  const items = await env.DB.prepare(
    `SELECT source_message_id, attempts FROM bulk_forward_items
      WHERE job_id = ? AND state IN ('pending', 'failed') AND attempts < 3
      ORDER BY source_message_id LIMIT 20`,
  ).bind(job.id).all<BulkItem>();
  let processed = 0;
  for (const item of items.results) {
    const claimed = await env.DB.prepare(
      `UPDATE bulk_forward_items SET state = 'processing', attempts = attempts + 1,
          updated_at = datetime('now')
        WHERE job_id = ? AND source_message_id = ? AND state IN ('pending', 'failed')`,
    ).bind(job.id, item.source_message_id).run();
    if (!claimed.meta.changes) continue;
    const reservation = await env.DB.prepare(
      `INSERT OR IGNORE INTO bulk_forwarded_messages
         (job_id, source_message_id, target_chat_id, target_message_id)
       VALUES (?, ?, ?, 0)`,
    ).bind(job.id, item.source_message_id, job.target_chat_id).run();
    if (!reservation.meta.changes) {
      const prior = await env.DB.prepare(
        `SELECT target_message_id FROM bulk_forwarded_messages
          WHERE job_id = ? AND source_message_id = ?`,
      ).bind(job.id, item.source_message_id).first<{ target_message_id: number }>();
      const isConfirmed = Boolean(prior?.target_message_id);
      await env.DB.prepare(
        `UPDATE bulk_forward_items SET state = ?, target_message_id = ?,
            error_code = ?, updated_at = datetime('now')
          WHERE job_id = ? AND source_message_id = ?`,
      ).bind(isConfirmed ? "completed" : "failed", isConfirmed ? prior?.target_message_id : null,
        isConfirmed ? null : "delivery_state_unknown", job.id, item.source_message_id).run();
      continue;
    }

    try {
      const copied = await telegram<{ message_id: number }>(env, "copyMessage", {
        chat_id: job.target_chat_id,
        from_chat_id: job.source_chat_id,
        message_id: item.source_message_id,
      });
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE bulk_forwarded_messages SET target_message_id = ?
            WHERE job_id = ? AND source_message_id = ?`,
        ).bind(copied.message_id, job.id, item.source_message_id),
        env.DB.prepare(
          `UPDATE bulk_forward_items SET state = 'completed', target_message_id = ?,
              error_code = NULL, updated_at = datetime('now')
            WHERE job_id = ? AND source_message_id = ?`,
        ).bind(copied.message_id, job.id, item.source_message_id),
        env.DB.prepare(
          `UPDATE bulk_forward_jobs SET completed_count = completed_count + 1,
              updated_at = datetime('now')
            WHERE id = ? AND lease_id = ?`,
        ).bind(job.id, leaseId),
      ]);
      processed += 1;
    } catch (error) {
      const attempts = item.attempts + 1;
      const retrySeconds = nextAttemptSeconds(error, attempts);
      await env.DB.prepare(
        `DELETE FROM bulk_forwarded_messages
          WHERE job_id = ? AND source_message_id = ? AND target_message_id = 0`,
      ).bind(job.id, item.source_message_id).run();
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE bulk_forward_items SET state = ?, error_code = ?, updated_at = datetime('now')
            WHERE job_id = ? AND source_message_id = ?`,
        ).bind(attempts >= 3 ? "failed" : "pending", errorCode(error), job.id, item.source_message_id),
        env.DB.prepare(
          `UPDATE bulk_forward_jobs SET failed_count = failed_count + ?,
              last_error_code = ?, available_at = datetime('now', '+' || ? || ' seconds'),
              state = ?, updated_at = datetime('now')
            WHERE id = ? AND lease_id = ?`,
        ).bind(attempts >= 3 ? 1 : 0, errorCode(error), retrySeconds,
          attempts >= 3 ? "running" : "queued", job.id, leaseId),
      ]);
      if (error instanceof TelegramApiError && error.retryAfterSeconds !== null) break;
    }
  }

  const remaining = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM bulk_forward_items
      WHERE job_id = ? AND state IN ('pending', 'processing')`,
  ).bind(job.id).first<{ count: number }>();
  const failed = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM bulk_forward_items
      WHERE job_id = ? AND state = 'failed'`,
  ).bind(job.id).first<{ count: number }>();
  if (remaining?.count === 0) {
    await env.DB.prepare(
      `UPDATE bulk_forward_jobs SET state = ?, lease_id = NULL, lease_until = NULL,
          updated_at = datetime('now')
        WHERE id = ? AND lease_id = ?`,
    ).bind(failed?.count ? "failed" : "completed", job.id, leaseId).run();
  } else {
    await env.DB.prepare(
      `UPDATE bulk_forward_jobs SET lease_id = NULL, lease_until = NULL,
          updated_at = datetime('now')
        WHERE id = ? AND lease_id = ?`,
    ).bind(job.id, leaseId).run();
  }
  return processed;
}

export async function processBulkQueue(env: Env, budget = 1): Promise<number> {
  if (await globalStop(env)) return 0;
  let processed = 0;
  for (let index = 0; index < Math.min(Math.max(budget, 0), 5); index += 1) {
    const job = await env.DB.prepare(
      `SELECT j.id, j.tenant_id, j.source_chat_id, j.target_chat_id
         FROM bulk_forward_jobs j
         JOIN tenants t ON t.id = j.tenant_id AND t.status = 'active'
         JOIN connected_chats s ON s.tenant_id = j.tenant_id AND s.telegram_chat_id = j.source_chat_id
         JOIN connected_chats d ON d.tenant_id = j.tenant_id AND d.telegram_chat_id = j.target_chat_id
        WHERE j.state IN ('queued', 'running') AND j.available_at <= datetime('now')
          AND (j.lease_until IS NULL OR j.lease_until < datetime('now'))
        ORDER BY j.created_at LIMIT 1`,
    ).first<BulkJob>();
    if (!job) break;
    const leaseId = crypto.randomUUID();
    const claimed = await env.DB.prepare(
      `UPDATE bulk_forward_jobs SET state = 'running', lease_id = ?,
          lease_until = datetime('now', '+10 minutes'), updated_at = datetime('now')
        WHERE id = ? AND (lease_until IS NULL OR lease_until < datetime('now'))
          AND state IN ('queued', 'running')`,
    ).bind(leaseId, job.id).run();
    if (!claimed.meta.changes) continue;
    processed += await processBulkJob(env, job, leaseId);
  }
  return processed;
}

async function parsePostPayload(payloadJson: string): Promise<{ text: string }> {
  let value: unknown;
  try {
    value = JSON.parse(payloadJson);
  } catch {
    throw new Error("invalid_post_payload");
  }
  if (typeof value !== "object" || value === null ||
      typeof (value as Record<string, unknown>).text !== "string") {
    throw new Error("invalid_post_payload");
  }
  const text = (value as Record<string, unknown>).text as string;
  if (!text.trim() || text.length > 4096) throw new Error("invalid_post_payload");
  return { text };
}

export async function processScheduledPosts(env: Env, budget = 5): Promise<number> {
  if (await globalStop(env)) return 0;
  await env.DB.prepare(
    `UPDATE scheduled_delivery_state SET state = 'dead_letter', lease_id = NULL,
        lease_until = NULL, last_error_code = 'delivery_state_unknown',
        updated_at = datetime('now')
      WHERE state = 'processing' AND lease_until < datetime('now')`,
  ).run();
  const due = await env.DB.prepare(
    `SELECT p.id, p.tenant_id, p.chat_id, p.payload_json
       FROM scheduled_posts p
       JOIN tenants t ON t.id = p.tenant_id
       JOIN connected_chats c ON c.tenant_id = p.tenant_id
                              AND c.telegram_chat_id = p.chat_id
       LEFT JOIN scheduled_delivery_state d ON d.post_id = p.id
      WHERE t.status = 'active'
        AND p.status IN ('approved', 'scheduled')
        AND p.scheduled_for <= datetime('now')
        AND p.next_attempt_at <= datetime('now')
        AND (d.post_id IS NULL OR (d.state IN ('queued', 'retry') AND d.available_at <= datetime('now')))
      ORDER BY p.scheduled_for LIMIT ?`,
  ).bind(Math.min(Math.max(budget, 0), 10)).all<ScheduledPost>();
  let published = 0;
  for (const post of due.results) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO scheduled_delivery_state (post_id, state)
       VALUES (?, 'queued')`,
    ).bind(post.id).run();
    const leaseId = crypto.randomUUID();
    const claim = await env.DB.prepare(
      `UPDATE scheduled_delivery_state SET state = 'processing', lease_id = ?,
          lease_until = datetime('now', '+2 minutes'), attempts = attempts + 1,
          updated_at = datetime('now')
        WHERE post_id = ? AND (state IN ('queued', 'retry')
          AND available_at <= datetime('now')
          OR state = 'processing' AND lease_until < datetime('now'))`,
    ).bind(leaseId, post.id).run();
    if (!claim.meta.changes) continue;
    try {
      const payload = await parsePostPayload(post.payload_json);
      const result = await telegram<{ message_id: number }>(env, "sendMessage", {
        chat_id: post.chat_id,
        text: payload.text,
        disable_web_page_preview: true,
      });
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE scheduled_posts SET status = 'published', published_message_id = ?,
              last_error_code = NULL, updated_at = datetime('now')
            WHERE id = ? AND tenant_id = ?`,
        ).bind(result.message_id, post.id, post.tenant_id),
        env.DB.prepare(
          `UPDATE scheduled_delivery_state SET state = 'completed', lease_id = NULL,
              lease_until = NULL, updated_at = datetime('now')
            WHERE post_id = ? AND lease_id = ?`,
        ).bind(post.id, leaseId),
      ]);
      published += 1;
    } catch (error) {
      const attempts = (await env.DB.prepare(
        "SELECT attempts FROM scheduled_delivery_state WHERE post_id = ? AND lease_id = ?",
      ).bind(post.id, leaseId).first<{ attempts: number }>())?.attempts ?? 1;
      const dead = attempts >= 5 || error instanceof Error && error.message === "invalid_post_payload";
      const delay = nextAttemptSeconds(error, attempts);
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE scheduled_delivery_state SET state = ?, lease_id = NULL, lease_until = NULL,
              available_at = datetime('now', '+' || ? || ' seconds'), last_error_code = ?,
              updated_at = datetime('now') WHERE post_id = ? AND lease_id = ?`,
        ).bind(dead ? "dead_letter" : "retry", delay, errorCode(error), post.id, leaseId),
        env.DB.prepare(
          `UPDATE scheduled_posts SET attempts = ?, next_attempt_at = datetime('now', '+' || ? || ' seconds'),
              last_error_code = ?, updated_at = datetime('now')
            WHERE id = ? AND tenant_id = ?`,
        ).bind(attempts, delay, errorCode(error), post.id, post.tenant_id),
      ]);
      console.error(JSON.stringify({ event: dead ? "scheduled_post_dead_letter" : "scheduled_post_retry", postId: post.id, errorCode: errorCode(error) }));
    }
  }
  return published;
}

export async function runScheduledWork(env: Env): Promise<void> {
  await Promise.all([
    processBulkQueue(env, 1),
    processScheduledPosts(env, 5),
  ]);
}
