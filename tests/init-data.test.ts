import { describe, expect, it } from "vitest";
import { verifyMiniAppInitData } from "../src/worker/init-data";

async function signedInitData(botToken: string, authDate: number, user = { id: 12345, first_name: "Synthetic" }) {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: "AAE-synthetic",
    user: JSON.stringify(user),
  });
  const checkString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const encoder = new TextEncoder();
  const importHmac = (raw: Uint8Array) =>
    crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const webAppKey = await importHmac(encoder.encode("WebAppData"));
  const secret = new Uint8Array(await crypto.subtle.sign("HMAC", webAppKey, encoder.encode(botToken)));
  const dataKey = await importHmac(secret);
  const hash = new Uint8Array(await crypto.subtle.sign("HMAC", dataKey, encoder.encode(checkString)));
  params.set("hash", Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(""));
  return params.toString();
}

describe("Telegram Mini App initData verification", () => {
  it("accepts correctly signed, fresh user data", async () => {
    const now = 1_800_000_000;
    const data = await signedInitData("synthetic-test-token", now - 60);
    await expect(verifyMiniAppInitData(data, "synthetic-test-token", now))
      .resolves.toMatchObject({ id: 12345, first_name: "Synthetic" });
  });

  it("rejects tampered, stale, future-dated, and malformed data", async () => {
    const now = 1_800_000_000;
    const valid = await signedInitData("synthetic-test-token", now);
    await expect(verifyMiniAppInitData(valid.replace("Synthetic", "Altered"), "synthetic-test-token", now)).resolves.toBeNull();
    await expect(verifyMiniAppInitData(await signedInitData("synthetic-test-token", now - 86_401), "synthetic-test-token", now)).resolves.toBeNull();
    await expect(verifyMiniAppInitData(await signedInitData("synthetic-test-token", now + 31), "synthetic-test-token", now)).resolves.toBeNull();
    await expect(verifyMiniAppInitData("hash=bad", "synthetic-test-token", now)).resolves.toBeNull();
  });
});
