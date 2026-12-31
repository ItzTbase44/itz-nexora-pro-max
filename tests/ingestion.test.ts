import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env, TelegramMessage } from "../src/worker/env";
import { ingestAuthorizedTelegramMedia } from "../src/worker/ingestion";

function fakeEnv(options: { enabled?: boolean; insertChanges?: number } = {}) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const puts: Array<{ key: string; metadata?: R2PutOptions }> = [];
  const env = {
    DB: {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first() {
                if (sql.includes("media_redistribution_enabled")) {
                  return options.enabled === false ? null : {
                    tenant_id: "tenant-1",
                    media_redistribution_enabled: 1,
                  };
                }
                return null;
              },
              async run() {
                statements.push({ sql, values });
                return {
                  meta: {
                    changes: sql.includes("INSERT OR IGNORE INTO media_items")
                      ? options.insertChanges ?? 1
                      : 1,
                  },
                };
              },
            };
          },
        };
      },
    } as unknown as D1Database,
    MEDIA: {
      async put(key: string, _value: ReadableStream | ArrayBuffer | string, options?: R2PutOptions) {
        puts.push({ key, metadata: options });
      },
      async delete(_key: string) { return; },
    } as unknown as R2Bucket,
    TELEGRAM_BOT_TOKEN: "synthetic-token",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-secret",
    MEDIA_SIGNING_SECRET: "synthetic-signing-secret",
    OWNER_TELEGRAM_IDS: "",
    MINI_APP_ORIGIN: "https://library.test",
  } satisfies Env;
  return { env, statements, puts };
}

function photoMessage(): TelegramMessage {
  return {
    message_id: 55,
    date: 1,
    chat: { id: -1001, type: "supergroup", title: "Synthetic group" },
    from: { id: 21, first_name: "Synthetic" },
    caption: "A permitted test photo",
    media_group_id: "album-1",
    photo: [{ file_id: "synthetic-photo-id", file_unique_id: "synthetic-photo-unique", width: 80, height: 60, file_size: 4 }],
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("authorized Telegram media ingestion", () => {
  it("streams opted-in, unprotected media into private R2 and records pending moderation", async () => {
    const fetches: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetches.push(url);
      if (url.endsWith("/getFile")) {
        return Response.json({ ok: true, result: { file_path: "photos/synthetic_1.jpg", file_size: 4 } });
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        headers: { "content-length": "4" },
      });
    }));
    const { env, statements, puts } = fakeEnv();
    await ingestAuthorizedTelegramMedia(env, photoMessage());
    expect(fetches).toHaveLength(2);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.key).toMatch(/^tenant-1\/media\//);
    expect(puts[0]?.metadata?.httpMetadata).toMatchObject({ contentType: "image/jpeg" });
    const insert = statements.find(({ sql }) => sql.includes("INSERT OR IGNORE INTO media_items"));
    expect(insert?.values).toContain("A permitted test photo");
    expect(insert?.sql).toContain("'pending'");
    expect(insert?.sql).toContain("redistribution_permitted");
    expect(insert?.values).toContain("tenant-1:-1001:album-1");
  });

  it("does not fetch protected media or ingest without explicit tenant opt-in", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { env } = fakeEnv({ enabled: false });
    await ingestAuthorizedTelegramMedia(env, photoMessage());
    await ingestAuthorizedTelegramMedia(env, { ...photoMessage(), has_protected_content: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("deduplicates Telegram source messages before transferring the same file again", async () => {
    const fetch = vi.fn(async () => Response.json({
      ok: true,
      result: { file_path: "photos/synthetic_1.jpg", file_size: 4 },
    }));
    vi.stubGlobal("fetch", fetch);
    const { env, statements, puts } = fakeEnv({ insertChanges: 0 });
    await ingestAuthorizedTelegramMedia(env, photoMessage());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(puts).toHaveLength(0);
    expect(statements.some(({ sql }) => sql.includes("bytes_used = MAX(0, bytes_used - ?"))).toBe(true);
  });

  it("rejects unsafe paths and over-limit Telegram file metadata", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      ok: true,
      result: { file_path: "../private/file.jpg", file_size: 4 },
    })));
    const { env } = fakeEnv();
    await expect(ingestAuthorizedTelegramMedia(env, photoMessage())).rejects.toThrow("valid file path");
  });
});
