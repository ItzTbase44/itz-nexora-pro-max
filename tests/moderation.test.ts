import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env, TelegramUpdate } from "../src/worker/env";
import { handleTelegramUpdate } from "../src/worker/bot";

function makeEnv() {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const env = {
    DB: {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async run() {
                statements.push({ sql, values });
                return { meta: { changes: 1 } };
              },
              async first() {
                return { tenant_id: "tenant-1" };
              },
            };
          },
        };
      },
    } as unknown as D1Database,
    MEDIA: {} as R2Bucket,
    TELEGRAM_BOT_TOKEN: "synthetic-token",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-webhook-secret",
    MEDIA_SIGNING_SECRET: "synthetic-signing-secret",
    OWNER_TELEGRAM_IDS: "",
    MINI_APP_ORIGIN: "https://library.example.invalid",
  } satisfies Env;
  return { env, statements };
}

function groupUpdate(command: string, chatId = -10012345): TelegramUpdate {
  return {
    update_id: 501,
    message: {
      message_id: 9,
      date: 1,
      chat: { id: chatId, type: "supergroup", title: "Synthetic community" },
      from: { id: 7001, first_name: "Synthetic admin" },
      text: command,
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("group moderation commands", () => {
  it("connects a community only after Telegram confirms the actor is an administrator", async () => {
    const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        method: String(input).split("/").at(-1) ?? "",
        payload: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return Response.json({ ok: true, result: { status: "administrator" } });
    }));
    const { env, statements } = makeEnv();
    await handleTelegramUpdate(env, groupUpdate("/connect"));
    expect(calls[0]?.method).toBe("getChatMember");
    expect(statements.map(({ sql }) => sql)).toHaveLength(4);
    expect(statements[0]?.sql).toContain("INSERT INTO tenants");
    expect(statements[1]?.sql).toContain("INSERT INTO tenant_members");
    expect(statements[3]?.sql).toContain("INSERT INTO tenant_settings");
    expect(calls.at(-1)?.method).toBe("sendMessage");
  });

  it("records warnings and performs a bounded mute using Telegram moderation APIs", async () => {
    const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = String(input).split("/").at(-1) ?? "";
      calls.push({ method, payload: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Response.json({ ok: true, result: { status: "administrator" } });
    }));
    const { env, statements } = makeEnv();
    await handleTelegramUpdate(env, groupUpdate("/warn 9876 repeated spam"));
    expect(statements.some(({ sql, values }) => sql.includes("INSERT INTO moderation_events") && values.includes("warn"))).toBe(true);

    await handleTelegramUpdate(env, groupUpdate("/mute 9876 15 flooding"));
    const mute = calls.find(({ method }) => method === "restrictChatMember");
    expect(mute?.payload.user_id).toBe(9876);
    expect(mute?.payload.until_date).toEqual(expect.any(Number));
    expect((mute?.payload.permissions as Record<string, unknown>).can_send_messages).toBe(false);
    expect(statements.some(({ sql, values }) => sql.includes("INSERT INTO moderation_events") && values.includes("mute"))).toBe(true);
  });

  it("rejects malformed or excessive durations without making a moderation API call", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const method = String(input).split("/").at(-1) ?? "";
      calls.push(method);
      return Response.json({ ok: true, result: { status: "administrator" } });
    }));
    const { env } = makeEnv();
    await handleTelegramUpdate(env, groupUpdate("/mute 9876 0"));
    await handleTelegramUpdate(env, groupUpdate("/ban 9876 9000"));
    expect(calls).not.toContain("restrictChatMember");
    expect(calls).not.toContain("banChatMember");
  });

  it("does not execute moderation for non-admins", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const method = String(input).split("/").at(-1) ?? "";
      calls.push(method);
      return Response.json({ ok: true, result: { status: "member" } });
    }));
    const { env, statements } = makeEnv();
    await handleTelegramUpdate(env, groupUpdate("/ban 9876"));
    expect(calls).toEqual(["getChatMember", "sendMessage"]);
    expect(statements).toHaveLength(0);
  });
});
