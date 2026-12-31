const encoder = new TextEncoder();

async function hmac(keyBytes: Uint8Array, value: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(value));
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

export interface VerifiedMiniAppUser {
  id: number;
  first_name: string;
  username?: string;
}

export async function verifyMiniAppInitData(
  initData: string,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<VerifiedMiniAppUser | null> {
  if (!initData || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const suppliedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  const userValue = params.get("user");
  if (!suppliedHash || !/^[a-f0-9]{64}$/i.test(suppliedHash)) return null;
  if (!Number.isSafeInteger(authDate) || authDate > nowSeconds + 30 || nowSeconds - authDate > 86400) return null;
  if (!userValue) return null;

  params.delete("hash");
  const checkString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = new Uint8Array(await hmac(encoder.encode("WebAppData"), botToken));
  const expectedHash = toHex(await hmac(secretKey, checkString));
  if (!constantTimeEqual(expectedHash, suppliedHash.toLowerCase())) return null;

  try {
    const user: unknown = JSON.parse(userValue);
    if (
      typeof user !== "object" ||
      user === null ||
      !Number.isSafeInteger((user as Record<string, unknown>).id) ||
      typeof (user as Record<string, unknown>).first_name !== "string"
    ) return null;
    const data = user as Record<string, unknown>;
    return {
      id: data.id as number,
      first_name: data.first_name as string,
      ...(typeof data.username === "string" ? { username: data.username } : {}),
    };
  } catch {
    return null;
  }
}
