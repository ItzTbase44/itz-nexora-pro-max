import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/worker/env";
import {
  createMediaSession,
  listPrivateMedia,
  parseByteRange,
  reportMedia,
  streamPrivateMedia,
} from "../src/worker/media-library";

async function signedInitData(botToken: string, authDate: number): Promise<string> {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    user: JSON.stringify({ id: 7001, first_name: "Synthetic" }),
  });
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const secret = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(botToken)));
  const dataKey = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const checkString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const hash = new Uint8Array(await crypto.subtle.sign("HMAC", dataKey, encoder.encode(checkString)));
  params.set("hash", Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(""));
  return params.toString();
}

function fakeEnv(overrides: {
  membership?: boolean;
  media?: boolean;
  session?: boolean;
  accessClass?: "general" | "age_restricted";
} = {}): Env {
  const membership = overrides.membership ?? true;
  const mediaExists = overrides.media ?? true;
  const sessionExists = overrides.session ?? true;
  const db = {
    prepare(sql: string) {
      return {
        bind(..._values: unknown[]) {
          return {
            async all() {
              return { results: membership ? [{ tenant_id: "tenant-1" }] : [] };
            },
            async first() {
              if (sql.includes("web_sessions")) return sessionExists ? { telegram_user_id: "7001" } : null;
              if (sql.includes("FROM media_items") && mediaExists &&
                  (overrides.accessClass !== "age_restricted" || !sql.includes("access_class = 'general'"))) {
                return {
                  tenant_id: "tenant-1",
                  object_key: "private/tenant-1/media-1",
                  content_type: "video/mp4",
                  byte_size: 100,
                  access_class: overrides.accessClass ?? "general",
                };
              }
              return null;
            },
            async run() {
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return {
    DB: db,
    MEDIA: {
      async get(_key: string, options?: { range?: { offset: number; length: number } }) {
        const start = options?.range?.offset ?? 0;
        const end = options?.range ? start + options.range.length - 1 : 99;
        return {
          body: new Blob([new Uint8Array(Math.max(0, end - start + 1))]).stream(),
        };
      },
    } as R2Bucket,
    TELEGRAM_BOT_TOKEN: "synthetic-token",
    TELEGRAM_WEBHOOK_SECRET: "synthetic-webhook-secret",
    MEDIA_SIGNING_SECRET: "unused-legacy-placeholder",
    OWNER_TELEGRAM_IDS: "",
    MINI_APP_ORIGIN: "https://library.test",
  };
}

afterEach(() => vi.restoreAllMocks());

describe("private media sessions and stream authorization", () => {
  it("issues only an HttpOnly cookie after fresh Telegram identity and membership verification", async () => {
    const now = Math.floor(Date.now() / 1000);
    vi.useFakeTimers();
    vi.setSystemTime(now * 1000);
    const response = await createMediaSession(new Request("https://library.test/api/session", {
      method: "POST",
      headers: {
        origin: "https://library.test",
        authorization: `tma ${await signedInitData("synthetic-token", now)}`,
      },
    }), fakeEnv());
    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Secure");
    expect(cookie).not.toContain("token=");
    vi.useRealTimers();
  });

  it("rejects foreign origins and signed identities without tenant membership", async () => {
    const now = Math.floor(Date.now() / 1000);
    const headers = { authorization: `tma ${await signedInitData("synthetic-token", now)}` };
    const foreign = await createMediaSession(new Request("https://library.test/api/session", {
      method: "POST",
      headers: { ...headers, origin: "https://attacker.test" },
    }), fakeEnv());
    expect(foreign.status).toBe(403);

    const noTenant = await createMediaSession(new Request("https://library.test/api/session", {
      method: "POST",
      headers,
    }), fakeEnv({ membership: false }));
    expect(noTenant.status).toBe(403);
  });

  it("reauthorizes each byte-range request and implements 206 and 416", async () => {
    const request = new Request("https://library.test/api/media/media-1/stream", {
      headers: { cookie: `nexora_session=${"a".repeat(64)}`, range: "bytes=10-19" },
    });
    const response = await streamPrivateMedia(request, fakeEnv(), "media-1");
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 10-19/100");
    expect(response.headers.get("content-length")).toBe("10");
    expect(response.headers.get("cache-control")).toContain("no-store");

    const invalid = await streamPrivateMedia(new Request(request.url, {
      headers: { cookie: `nexora_session=${"a".repeat(64)}`, range: "bytes=101-" },
    }), fakeEnv(), "media-1");
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("content-range")).toBe("bytes */100");
  });

  it("denies missing session, revoked membership, and missing media", async () => {
    const noCookie = await streamPrivateMedia(new Request("https://library.test/api/media/media-1/stream"), fakeEnv(), "media-1");
    expect(noCookie.status).toBe(401);
    const revoked = await streamPrivateMedia(new Request("https://library.test/api/media/media-1/stream", {
      headers: { cookie: `nexora_session=${"a".repeat(64)}` },
    }), fakeEnv({ membership: false }), "media-1");
    expect(revoked.status).toBe(401);
    const missing = await streamPrivateMedia(new Request("https://library.test/api/media/media-1/stream", {
      headers: { cookie: `nexora_session=${"a".repeat(64)}` },
    }), fakeEnv({ media: false }), "media-1");
    expect(missing.status).toBe(404);
    const expired = await streamPrivateMedia(new Request("https://library.test/api/media/media-1/stream", {
      headers: { cookie: `nexora_session=${"a".repeat(64)}` },
    }), fakeEnv({ session: false }), "media-1");
    expect(expired.status).toBe(401);
    const ageRestricted = await streamPrivateMedia(new Request("https://library.test/api/media/media-1/stream", {
      headers: { cookie: `nexora_session=${"a".repeat(64)}` },
    }), fakeEnv({ accessClass: "age_restricted" }), "media-1");
    expect(ageRestricted.status).toBe(404);
  });
});

describe("byte range edge cases", () => {
  it("parses suffix, open-ended, bounded and rejects multiple ranges", () => {
    expect(parseByteRange("bytes=-12", 100)).toEqual({ start: 88, end: 99 });
    expect(parseByteRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
    expect(parseByteRange("bytes=5-200", 100)).toEqual({ start: 5, end: 99 });
    expect(parseByteRange("bytes=1-3,5-9", 100)).toBe("invalid");
  });
});

describe("private media catalog query binding", () => {
  it("binds catalog filters to the correct tenant and user predicates", async () => {
    let catalogBindings: unknown[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            if (sql.includes("FROM media_items m")) catalogBindings = values;
            return {
              async first() {
                return { telegram_user_id: "7001" };
              },
              async all() {
                if (sql.includes("FROM tenant_members")) return { results: [{ tenant_id: "tenant-1" }] };
                return { results: [] };
              },
            };
          },
        };
      },
    } as unknown as D1Database;
    const env = { ...fakeEnv(), DB: db };
    const response = await listPrivateMedia(new Request("https://library.test/api/media?q=tea&type=video", {
      headers: { cookie: `nexora_session=${"a".repeat(64)}` },
    }), env, "favorites");

    expect(response.status).toBe(200);
    expect(catalogBindings).toEqual(["7001", "tenant-1", "%tea%", "video", "7001", 25]);
  });
});

describe("private media reporting", () => {
  it("persists one validated report per user and media without exposing other tenants", async () => {
    const writes: unknown[][] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first() {
                if (sql.includes("web_sessions")) return { telegram_user_id: "7001" };
                if (sql.includes("FROM media_items")) return { tenant_id: "tenant-1" };
                return null;
              },
              async all() {
                return { results: [{ tenant_id: "tenant-1" }] };
              },
              async run() {
                writes.push(values);
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    } as unknown as D1Database;
    const response = await reportMedia(new Request("https://library.test/api/media/media-1/report", {
      method: "POST",
      headers: {
        cookie: `nexora_session=${"a".repeat(64)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ reason: "privacy" }),
    }), { ...fakeEnv(), DB: db }, "media-1");

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true, duplicate: false });
    expect(writes[0]).toHaveLength(5);
    expect(writes[0].slice(1)).toEqual(["tenant-1", "media-1", "7001", "privacy"]);
  });

  it("rejects invalid report categories before writing", async () => {
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              async first() {
                if (sql.includes("web_sessions")) return { telegram_user_id: "7001" };
                if (sql.includes("FROM media_items")) return { tenant_id: "tenant-1" };
                return null;
              },
              async all() { return { results: [{ tenant_id: "tenant-1" }] }; },
              async run() { throw new Error("invalid reports must not be written"); },
            };
          },
        };
      },
    } as unknown as D1Database;
    const response = await reportMedia(new Request("https://library.test/api/media/media-1/report", {
      method: "POST",
      headers: {
        cookie: `nexora_session=${"a".repeat(64)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ reason: "anything" }),
    }), { ...fakeEnv(), DB: db }, "media-1");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_report_reason" });
  });
});
