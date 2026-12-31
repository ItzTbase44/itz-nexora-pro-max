export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS?: Fetcher;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  MEDIA_SIGNING_SECRET: string;
  OWNER_TELEGRAM_IDS?: string;
  MINI_APP_ORIGIN: string;
}

export interface TelegramUser {
  id: number;
  first_name: string;
  username?: string;
  language_code?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
  caption?: string;
  has_protected_content?: boolean;
  message_thread_id?: number;
  media_group_id?: string;
  photo?: Array<{ file_id: string; file_unique_id: string; width: number; height: number; file_size?: number }>;
  video?: TelegramFileAttachment;
  audio?: TelegramFileAttachment;
  document?: TelegramFileAttachment;
}

export interface TelegramFileAttachment {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  duration?: number;
  width?: number;
  height?: number;
  thumbnail?: { file_id: string; file_unique_id: string; width: number; height: number; file_size?: number };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  channel_post?: TelegramMessage;
  callback_query?: {
    id: string;
    from: TelegramUser;
    data?: string;
    message?: TelegramMessage;
  };
}

export interface MediaItem {
  id: string;
  title: string;
  media_type: "photo" | "video" | "audio" | "document";
  content_type: string;
  byte_size: number;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  access_class: "general" | "age_restricted";
  created_at: string;
}
