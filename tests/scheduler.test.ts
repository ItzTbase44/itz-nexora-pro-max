import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/worker/env";
import { processBulkQueue, processScheduledPosts } from "../src/worker/scheduler";

function envWithDb(db: D1Database): Env {
  return {
    DB: db,
    MEDIA: {} as R2Bucket,
    TELEGRAM_BOT_TOKEN: "synthetic-token",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-secret",
    MEDIA_SIGNING_SECRET: "synthetic-signing-secret",
    OWNER_TELEGRAM_IDS: "",
    MINI_APP_ORIGIN: "https://library.test",
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("bounded durable job scheduler", () => {
  it("does not execute queued Telegram jobs while global stop is active", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const db = {
      prepare(sql: string) {
        return {
          async first() {
            return sql.includes("global_controls") ? { emergency_stop: 1, maintenance_mode: 0 } : null;
          },
          bind() {
            return {};
          },
        };
      },
    } as unknown as D1Database;
    const env = envWithDb(db);
    await expect(processBulkQueue(env)).resolves.toBe(0);
    await expect(processScheduledPosts(env)).resolves.toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("publishes approved due text only to an active tenant's connected chat", async () => {
    const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
    const batches: string[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        method: String(input).split("/").at(-1) ?? "",
        payload: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return Response.json({ ok: true, result: { message_id: 808 } });
    }));
    const db = {
      prepare(sql: string) {
        return {
          sql,
          async first() {
            if (sql.includes("global_controls")) return { emergency_stop: 0, maintenance_mode: 0 };
            return null;
          },
          async run() {
            return { meta: { changes: 1 } };
          },
          bind(..._values: unknown[]) {
            return {
              sql,
              async first() {
                if (sql.includes("global_controls")) return { emergency_stop: 0, maintenance_mode: 0 };
                return null;
              },
              async all() {
                if (sql.includes("FROM scheduled_posts p")) {
                  return { results: [{
                    id: "post-1",
                    tenant_id: "tenant-1",
                    chat_id: "-100123",
                    payload_json: JSON.stringify({ text: "Synthetic approved post" }),
                  }] };
                }
                return { results: [] };
              },
              async run() { return { meta: { changes: 1 } }; },
            };
          },
        };
      },
      async batch(statements: D1PreparedStatement[]) {
        batches.push(statements.map((statement) => (statement as unknown as { sql: string }).sql));
        return [];
      },
    } as unknown as D1Database;
    const count = await processScheduledPosts(envWithDb(db));
    expect(count).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("sendMessage");
    expect(calls[0]?.payload).toMatchObject({ chat_id: "-100123", text: "Synthetic approved post" });
    expect(batches).toHaveLength(1);
    expect(batches[0]?.join("\n")).toContain("published_message_id");
    expect(batches[0]?.join("\n")).toContain("state = 'completed'");
  });

  it("applies Telegram retry_after without losing the queued post", async () => {
    const fetch = vi.fn(async () => Response.json({
      ok: false,
      error_code: 429,
      description: "Too Many Requests",
      parameters: { retry_after: 42 },
    }, { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    const scheduledStatements: string[] = [];
    const db = {
      prepare(sql: string) {
        return {
          sql,
          async first() {
            if (sql.includes("global_controls")) return { emergency_stop: 0, maintenance_mode: 0 };
            return null;
          },
          async run() {
            scheduledStatements.push(sql);
            return { meta: { changes: 1 } };
          },
          bind(..._values: unknown[]) {
            return {
              sql,
              async first() {
                if (sql.includes("global_controls")) return { emergency_stop: 0, maintenance_mode: 0 };
                if (sql.includes("SELECT attempts")) return { attempts: 1 };
                return null;
              },
              async all() {
                return { results: sql.includes("FROM scheduled_posts p") ? [{
                  id: "post-2",
                  tenant_id: "tenant-1",
                  chat_id: "-100123",
                  payload_json: JSON.stringify({ text: "Retry post" }),
                }] : [] };
              },
              async run() {
                scheduledStatements.push(sql);
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
      async batch(statements: D1PreparedStatement[]) {
        scheduledStatements.push(...statements.map((statement) => (statement as unknown as { sql: string }).sql));
        return [];
      },
    } as unknown as D1Database;
    await expect(processScheduledPosts(envWithDb(db))).resolves.toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(scheduledStatements.some((sql) => sql.includes("state = ?"))).toBe(true);
  });
});
