import type { Env, TelegramUpdate } from "./env";

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  parameters?: { retry_after?: number };
}

export class TelegramApiError extends Error {
  constructor(
    message: string,
    readonly errorCode: number,
    readonly retryAfterSeconds: number | null,
  ) {
    super(message);
    this.name = "TelegramApiError";
  }
}

export async function telegram<T>(
  env: Env,
  method: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const result = (await response.json()) as TelegramResponse<T>;
  if (!response.ok || !result.ok || result.result === undefined) {
    throw new TelegramApiError(
      `Telegram ${method} failed (${response.status}): ${result.description ?? "unknown error"}`,
      response.status,
      Number.isSafeInteger(result.parameters?.retry_after) ? result.parameters?.retry_after ?? null : null,
    );
  }
  return result.result;
}

export function isTelegramUpdate(value: unknown): value is TelegramUpdate {
  if (typeof value !== "object" || value === null) return false;
  const update = value as Record<string, unknown>;
  if (!Number.isSafeInteger(update.update_id) || Number(update.update_id) < 0) return false;
  const isMessage = (candidate: unknown): boolean => {
    if (typeof candidate !== "object" || candidate === null) return false;
    const message = candidate as Record<string, unknown>;
    if (!Number.isSafeInteger(message.message_id) || typeof message.chat !== "object" || message.chat === null) return false;
    const chat = message.chat as Record<string, unknown>;
    return Number.isSafeInteger(chat.id) &&
      ["private", "group", "supergroup", "channel"].includes(String(chat.type)) &&
      Number.isSafeInteger(message.date) &&
      (message.text === undefined || typeof message.text === "string" && message.text.length <= 4096) &&
      (message.caption === undefined || typeof message.caption === "string" && message.caption.length <= 1024);
  };
  if (update.message !== undefined && !isMessage(update.message)) return false;
  if (update.channel_post !== undefined && !isMessage(update.channel_post)) return false;
  if (update.callback_query !== undefined) {
    if (typeof update.callback_query !== "object" || update.callback_query === null) return false;
    const callback = update.callback_query as Record<string, unknown>;
    if (typeof callback.id !== "string" || callback.id.length < 1 || callback.id.length > 256) return false;
    if (typeof callback.from !== "object" || callback.from === null ||
        !Number.isSafeInteger((callback.from as Record<string, unknown>).id)) return false;
    if (callback.message !== undefined && !isMessage(callback.message)) return false;
    if (callback.data !== undefined && (typeof callback.data !== "string" || callback.data.length > 256)) return false;
  }
  return update.message !== undefined || update.channel_post !== undefined || update.callback_query !== undefined;
}

export async function reply(
  env: Env,
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<void> {
  await telegram(env, "sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}
