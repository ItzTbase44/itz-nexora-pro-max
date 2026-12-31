import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/worker/env";
import worker from "../src/worker";

function envWithDb(db: D1Database): Env {
  return {
    DB: db,
    MEDIA: {} as R2Bucket,
    TELEGRAM_BOT_TOKEN: "synthetic-token",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-webhook-secret",
    MEDIA_SIGNING_SECRET: "synthetic-signing-secret",
    OWNER_TELEGRAM_IDS: "12345",
    MINI_APP_ORIGIN: "http://localhost:5173",
  };
}

describe("Telegram webhook boundary", () => {
  it("rejects an incorrect secret before touching the database", async () => {
    const prepare = vi.fn(() => { throw new Error("database must not be accessed"); });
    const response = await worker.fetch(new Request("https://nexora.test/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "wrong" },
      body: JSON.stringify({ update_id: 1 }),
    }), envWithDb({ prepare } as unknown as D1Database));
    expect(response.status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("rejects malformed updates and acknowledges duplicate update IDs", async () => {
    const prepare = vi.fn(() => ({
      bind: () => ({
        run: async () => ({ meta: { changes: 0 } }),
      }),
    }));
    const env = envWithDb({ prepare } as unknown as D1Database);
    const headers = {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": "synthetic-webhook-secret",
    };
    const malformed = await worker.fetch(new Request("https://nexora.test/telegram/webhook", {
      method: "POST",
      headers,
      body: "{invalid",
    }), env);
    expect(malformed.status).toBe(400);

    const invalidShape = await worker.fetch(new Request("https://nexora.test/telegram/webhook", {
      method: "POST",
      headers,
      body: JSON.stringify({ update_id: 46, message: { text: "/start" } }),
    }), env);
    expect(invalidShape.status).toBe(400);

    const duplicate = await worker.fetch(new Request("https://nexora.test/telegram/webhook", {
      method: "POST",
      headers,
      body: JSON.stringify({
        update_id: 45,
        channel_post: {
          message_id: 1,
          date: 1_700_000_000,
          chat: { id: -1001, type: "channel" },
        },
      }),
    }), env);
    expect(duplicate.status).toBe(200);
    await expect(duplicate.json()).resolves.toEqual({ ok: true, duplicate: true });
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("rejects oversized payloads before parsing or database access", async () => {
    const prepare = vi.fn(() => { throw new Error("database must not be accessed"); });
    const response = await worker.fetch(new Request("https://nexora.test/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "synthetic-webhook-secret" },
      body: "x".repeat(256 * 1024 + 1),
    }), envWithDb({ prepare } as unknown as D1Database));
    expect(response.status).toBe(413);
    expect(prepare).not.toHaveBeenCalled();
  });
});
