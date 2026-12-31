import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env, TelegramUpdate } from "../src/worker/env";
import { handleTelegramUpdate } from "../src/worker/bot";

const fakeEnv = (): Env => ({
  DB: {} as D1Database,
  MEDIA: {} as R2Bucket,
  TELEGRAM_BOT_TOKEN: "synthetic-test-token",
  TELEGRAM_WEBHOOK_SECRET: "synthetic-webhook-secret",
  MEDIA_SIGNING_SECRET: "synthetic-media-secret",
  OWNER_TELEGRAM_IDS: "12345",
  MINI_APP_ORIGIN: "https://library.example.invalid",
});

afterEach(() => vi.unstubAllGlobals());

describe("Telegram command and callback registry", () => {
  it("answers /start with the registered menu", async () => {
    const requests: Array<{ method: string; payload: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(_input);
      requests.push({ method: url.split("/").at(-1) ?? "", payload: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Response.json({ ok: true, result: true });
    }));
    const update: TelegramUpdate = {
      update_id: 1,
      message: { message_id: 2, date: 1, chat: { id: 12345, type: "private" }, from: { id: 12345, first_name: "Synthetic" }, text: "/start" },
    };
    await handleTelegramUpdate(fakeEnv(), update);
    expect(requests[0]?.method).toBe("sendMessage");
    const markup = requests[0]?.payload.reply_markup as { inline_keyboard: Array<Array<{ callback_data?: string }>> };
    const callbacks = markup.inline_keyboard.flat().map((button) => button.callback_data).filter(Boolean);
    expect(callbacks).toContain("nav:group");
    expect(callbacks).toContain("nav:owner");
    expect(callbacks).toHaveLength(14);
  });

  it("localizes the start menu for supported Telegram language codes", async () => {
    const requests: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ ok: true, result: true });
    }));
    await handleTelegramUpdate(fakeEnv(), {
      update_id: 2,
      message: { message_id: 2, date: 1, chat: { id: 12345, type: "private" }, from: { id: 12345, first_name: "Synthetic", language_code: "ar" }, text: "/start" },
    });
    const payload = requests[0];
    expect(payload?.text).toContain("متصل");
    const markup = payload?.reply_markup as { inline_keyboard: Array<Array<{ text: string }>> };
    expect(markup.inline_keyboard.flat()[0]?.text).toBe("إدارة المجموعة");
  });

  it("handles all module and home callbacks and acknowledges unauthorized users", async () => {
    const requests: Array<{ method: string; payload: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(_input);
      requests.push({ method: url.split("/").at(-1) ?? "", payload: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Response.json({ ok: true, result: true });
    }));
    const env = fakeEnv();
    const keys = ["group", "channel", "forward", "bulk", "ai", "automation", "network", "studio", "media", "analytics", "diagnostics", "settings", "subscription", "owner", "home"];
    for (const [index, key] of keys.entries()) {
      const update: TelegramUpdate = {
        update_id: index + 10,
        callback_query: {
          id: `callback-${index}`,
          from: { id: 12345, first_name: "Synthetic" },
          data: `nav:${key}`,
          message: { message_id: index + 20, date: 1, chat: { id: 12345, type: "private" } },
        },
      };
      await handleTelegramUpdate(env, update);
    }
    const edits = requests.filter(({ method }) => method === "editMessageText");
    expect(edits).toHaveLength(keys.length);
    expect(edits.slice(0, -1).every(({ payload }) => String(payload.text).includes("This module is not configured"))).toBe(true);

    await handleTelegramUpdate({ ...env, OWNER_TELEGRAM_IDS: "" }, {
      update_id: 99,
      callback_query: {
        id: "unauthorized",
        from: { id: 999, first_name: "Synthetic" },
        data: "nav:owner",
        message: { message_id: 1, date: 1, chat: { id: 12345, type: "private" } },
      },
    });
    const denial = requests.at(-1);
    expect(denial?.method).toBe("answerCallbackQuery");
    expect(denial?.payload.text).toContain("owner-configured account");
  });
});
