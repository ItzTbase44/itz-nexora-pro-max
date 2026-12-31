import type { Env, TelegramUpdate } from "./env";
import { reply, telegram } from "./telegram";

const sections = [
  ["group", "Group Manager"],
  ["channel", "Channel Manager"],
  ["forward", "Auto Forward Pro Max"],
  ["bulk", "Bulk Forward"],
  ["ai", "AI Intelligence"],
  ["automation", "Automation"],
  ["network", "Community Network"],
  ["studio", "Post Studio"],
  ["media", "Media Hub"],
  ["analytics", "Analytics"],
  ["diagnostics", "Diagnostics"],
  ["settings", "Settings"],
  ["subscription", "Subscription"],
  ["owner", "Owner Console"],
] as const;

const sectionTranslations: Record<string, readonly string[]> = {
  bn: ["গ্রুপ ম্যানেজার", "চ্যানেল ম্যানেজার", "অটো ফরওয়ার্ড", "বাল্ক ফরওয়ার্ড", "এআই ইন্টেলিজেন্স", "অটোমেশন", "কমিউনিটি নেটওয়ার্ক", "পোস্ট স্টুডিও", "মিডিয়া হাব", "অ্যানালিটিক্স", "ডায়াগনস্টিকস", "সেটিংস", "সাবস্ক্রিপশন", "ওনার কনসোল"],
  ar: ["إدارة المجموعة", "إدارة القناة", "التحويل التلقائي", "التحويل الجماعي", "الذكاء الاصطناعي", "الأتمتة", "شبكة المجتمع", "استوديو المنشورات", "مركز الوسائط", "التحليلات", "التشخيص", "الإعدادات", "الاشتراك", "لوحة المالك"],
  hi: ["ग्रुप मैनेजर", "चैनल मैनेजर", "ऑटो फ़ॉरवर्ड", "बल्क फ़ॉरवर्ड", "एआई इंटेलिजेंस", "ऑटोमेशन", "कम्युनिटी नेटवर्क", "पोस्ट स्टूडियो", "मीडिया हब", "एनालिटिक्स", "डायग्नोस्टिक्स", "सेटिंग्स", "सब्सक्रिप्शन", "ओनर कंसोल"],
  ur: ["گروپ مینیجر", "چینل مینیجر", "آٹو فارورڈ", "بلک فارورڈ", "اے آئی انٹیلیجنس", "آٹومیشن", "کمیونٹی نیٹ ورک", "پوسٹ اسٹوڈیو", "میڈیا ہب", "تجزیات", "تشخیص", "ترتیبات", "سبسکرپشن", "مالک کنسول"],
};

const copy = {
  en: {
    start: "Nexora is connected. Choose a section to inspect. Management actions are only enabled after a community is explicitly connected and authorized.",
    status: "Bot is online. No live community integrations are configured yet.",
    choose: "Nexora — One Bot. Every Community. Total Control.\nChoose a section. Unconfigured modules are informational only.",
    unavailable: "This module is not configured in this deployment. No action was performed.",
    denied: "Only an owner-configured account can access this menu.",
    actionUnavailable: "This action is unavailable.",
  },
  bn: {
    start: "Nexora সংযুক্ত। একটি বিভাগ বেছে নিন। কমিউনিটি স্পষ্টভাবে সংযুক্ত ও অনুমোদিত হলেই ব্যবস্থাপনার কাজ সক্রিয় হবে।",
    status: "বট অনলাইন। কোনো লাইভ কমিউনিটি সংযোগ কনফিগার করা নেই।",
    choose: "Nexora — একটি বট। প্রতিটি কমিউনিটি। সম্পূর্ণ নিয়ন্ত্রণ।\nএকটি বিভাগ বেছে নিন।",
    unavailable: "এই স্থাপনায় মডিউলটি কনফিগার করা নেই। কোনো কাজ করা হয়নি।",
    denied: "শুধু মালিক-অনুমোদিত অ্যাকাউন্ট এই মেনু ব্যবহার করতে পারে।",
    actionUnavailable: "এই কাজটি উপলব্ধ নয়।",
  },
  ar: {
    start: "Nexora متصل. اختر قسمًا للاطلاع عليه. لا تُفعّل إجراءات الإدارة إلا بعد ربط المجتمع وتفويضه صراحةً.",
    status: "البوت متصل. لم يتم إعداد أي مجتمع مباشر بعد.",
    choose: "Nexora — بوت واحد. كل مجتمع. تحكم كامل.\nاختر قسمًا. الوحدات غير المُعدة للمعلومات فقط.",
    unavailable: "هذه الوحدة غير مُعدة في هذا النشر. لم يتم تنفيذ أي إجراء.",
    denied: "يمكن للحساب الذي أعده المالك فقط استخدام هذه القائمة.",
    actionUnavailable: "هذا الإجراء غير متاح.",
  },
  hi: {
    start: "Nexora जुड़ा है। देखने के लिए कोई अनुभाग चुनें। प्रबंधन तभी सक्षम होगा जब समुदाय स्पष्ट रूप से जुड़ा और अधिकृत हो।",
    status: "बॉट ऑनलाइन है। कोई लाइव समुदाय कनेक्शन कॉन्फ़िगर नहीं है।",
    choose: "Nexora — एक बॉट। हर समुदाय। पूरा नियंत्रण।\nकोई अनुभाग चुनें। बिना कॉन्फ़िगर मॉड्यूल केवल जानकारी देते हैं।",
    unavailable: "यह मॉड्यूल इस डिप्लॉयमेंट में कॉन्फ़िगर नहीं है। कोई कार्रवाई नहीं हुई।",
    denied: "इस मेनू का उपयोग केवल मालिक द्वारा कॉन्फ़िगर किया गया खाता कर सकता है।",
    actionUnavailable: "यह कार्रवाई उपलब्ध नहीं है।",
  },
  ur: {
    start: "Nexora منسلک ہے۔ دیکھنے کے لیے ایک سیکشن منتخب کریں۔ انتظامی کارروائیاں صرف کمیونٹی کی واضح اجازت کے بعد فعال ہوں گی۔",
    status: "بوٹ آن لائن ہے۔ کوئی فعال کمیونٹی کنکشن ترتیب نہیں دیا گیا۔",
    choose: "Nexora — ایک بوٹ۔ ہر کمیونٹی۔ مکمل کنٹرول۔\nایک سیکشن منتخب کریں۔",
    unavailable: "یہ ماڈیول اس تعیناتی میں ترتیب نہیں دیا گیا۔ کوئی کارروائی نہیں ہوئی۔",
    denied: "صرف مالک کا منظور کردہ اکاؤنٹ یہ مینو استعمال کر سکتا ہے۔",
    actionUnavailable: "یہ کارروائی دستیاب نہیں۔",
  },
} as const;

function locale(languageCode?: string): keyof typeof copy {
  const language = languageCode?.split("-", 1)[0]?.toLowerCase();
  return language && language in copy ? language as keyof typeof copy : "en";
}

function sectionLabel(key: string, language: keyof typeof copy): string {
  const index = sections.findIndex(([sectionKey]) => sectionKey === key);
  return index < 0 ? key : sectionTranslations[language]?.[index] ?? sections[index]?.[1] ?? key;
}

function menuMarkup(miniAppOrigin: string, language: keyof typeof copy): Record<string, unknown> {
  const keyboard: Array<Array<Record<string, unknown>>> = [];
  for (let index = 0; index < sections.length; index += 2) {
    keyboard.push(sections.slice(index, index + 2).map(([key]) => ({
      text: sectionLabel(key, language),
      callback_data: `nav:${key}`,
    })));
  }
  if (/^https:\/\//.test(miniAppOrigin) && !miniAppOrigin.endsWith(".invalid")) {
    keyboard.push([{ text: "Open Media Library", web_app: { url: miniAppOrigin } }]);
  }
  return { inline_keyboard: keyboard };
}

function homeMarkup(): Record<string, unknown> {
  return { inline_keyboard: [[{ text: "Back to Home", callback_data: "nav:home" }]] };
}

function parseTelegramId(value: string | undefined): number | null {
  if (!value || !/^\d{1,20}$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

async function connectedAdminTenant(env: Env, chatId: number, userId: number): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT tm.tenant_id
       FROM tenant_members tm
       JOIN connected_chats cc ON cc.tenant_id = tm.tenant_id
       JOIN tenants t ON t.id = tm.tenant_id
      WHERE cc.telegram_chat_id = ? AND tm.telegram_user_id = ?
        AND tm.role IN ('owner', 'admin') AND t.status = 'active'`,
  ).bind(String(chatId), String(userId)).first<{ tenant_id: string }>();
  return row?.tenant_id ?? null;
}

async function recordModeration(
  env: Env,
  tenantId: string,
  chatId: number,
  actorId: number,
  targetId: number,
  action: "warn" | "mute" | "ban" | "unban" | "kick",
  reason: string,
  expiresAt: string | null,
): Promise<void> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO moderation_events
       (id, tenant_id, chat_id, target_user_id, actor_user_id, action, reason, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, tenantId, String(chatId), String(targetId), String(actorId), action, reason, expiresAt).run();
  await env.DB.prepare(
    `INSERT INTO audit_events (id, tenant_id, actor_telegram_user_id, action, target)
     VALUES (?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), tenantId, String(actorId), `moderation.${action}`, String(targetId)).run();
}

async function handleGroupCommand(env: Env, message: NonNullable<TelegramUpdate["message"]>, command: string, args: string[]): Promise<void> {
  const actor = message.from;
  if (!actor || !["group", "supergroup"].includes(message.chat.type)) {
    await reply(env, message.chat.id, "This command is only available in a group or supergroup.");
    return;
  }
  if (!(await isAuthorizedForChat(env, message.chat.id, actor.id))) {
    await reply(env, message.chat.id, "Only a current group administrator can use this command.");
    return;
  }
  const chatId = message.chat.id;

  if (command === "/connect") {
    const tenantId = `telegram-chat:${chatId}`;
    await env.DB.prepare(
      "INSERT INTO tenants (id, name) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
    ).bind(tenantId, message.chat.title ?? `Telegram community ${chatId}`).run();
    await env.DB.prepare(
      "INSERT INTO tenant_members (tenant_id, telegram_user_id, role) VALUES (?, ?, 'owner') ON CONFLICT(tenant_id, telegram_user_id) DO NOTHING",
    ).bind(tenantId, String(actor.id)).run();
    await env.DB.prepare(
      `INSERT INTO connected_chats (tenant_id, telegram_chat_id, kind, title, connected_by)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(tenant_id, telegram_chat_id) DO UPDATE SET title = excluded.title`,
    ).bind(tenantId, String(chatId), message.chat.type, message.chat.title ?? "Telegram community", String(actor.id)).run();
    await env.DB.prepare(
      "INSERT INTO tenant_settings (tenant_id) VALUES (?) ON CONFLICT(tenant_id) DO NOTHING",
    ).bind(tenantId).run();
    await reply(env, chatId, "Community connected. This Telegram administrator is the initial tenant owner; only explicitly approved, permitted features are enabled.");
    return;
  }

  const tenantId = await connectedAdminTenant(env, chatId, actor.id);
  if (!tenantId) {
    await reply(env, chatId, "Connect this community with /connect first. Existing tenant ownership is not reassigned.");
    return;
  }
  const targetId = parseTelegramId(args[0]);
  if (!targetId) {
    await reply(env, chatId, `Usage: ${command} <telegram_user_id>${command === "/mute" ? " <minutes>" : command === "/ban" ? " [hours]" : ""}`);
    return;
  }

  const reason = args.slice(command === "/mute" || command === "/ban" ? 2 : 1).join(" ").trim().slice(0, 500) || "No reason provided";
  let expiresAt: string | null = null;
  if (command === "/warn") {
    await recordModeration(env, tenantId, chatId, actor.id, targetId, "warn", args.slice(1).join(" ").slice(0, 500) || "No reason provided", null);
    await reply(env, chatId, `Warning recorded for user ${targetId}.`);
    return;
  }
  if (command === "/mute") {
    const minutes = Number(args[1]);
    if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 43_200) {
      await reply(env, chatId, "Mute duration must be between 1 and 43200 minutes.");
      return;
    }
    const untilDate = Math.floor(Date.now() / 1000) + minutes * 60;
    expiresAt = new Date(untilDate * 1000).toISOString();
    await telegram(env, "restrictChatMember", {
      chat_id: chatId,
      user_id: targetId,
      until_date: untilDate,
      use_independent_chat_permissions: true,
      permissions: {
        can_send_messages: false,
        can_send_audios: false,
        can_send_documents: false,
        can_send_photos: false,
        can_send_videos: false,
        can_send_video_notes: false,
        can_send_voice_notes: false,
        can_send_polls: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
      },
    });
    await recordModeration(env, tenantId, chatId, actor.id, targetId, "mute", reason, expiresAt);
    await reply(env, chatId, `User ${targetId} muted for ${minutes} minutes.`);
    return;
  }
  if (command === "/ban") {
    const hoursText = args[1];
    const payload: Record<string, unknown> = { chat_id: chatId, user_id: targetId };
    if (hoursText) {
      const hours = Number(hoursText);
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 8_760) {
        await reply(env, chatId, "Ban duration must be between 1 and 8760 hours.");
        return;
      }
      const untilDate = Math.floor(Date.now() / 1000) + hours * 3_600;
      payload.until_date = untilDate;
      expiresAt = new Date(untilDate * 1000).toISOString();
    }
    await telegram(env, "banChatMember", payload);
    await recordModeration(env, tenantId, chatId, actor.id, targetId, "ban", reason, expiresAt);
    await reply(env, chatId, `User ${targetId} banned${expiresAt ? ` until ${expiresAt}` : ""}.`);
    return;
  }
  if (command === "/kick") {
    await telegram(env, "banChatMember", { chat_id: chatId, user_id: targetId });
    await recordModeration(env, tenantId, chatId, actor.id, targetId, "kick", reason, null);
    await telegram(env, "unbanChatMember", { chat_id: chatId, user_id: targetId, only_if_banned: true });
    await reply(env, chatId, `User ${targetId} removed from the community.`);
    return;
  }
  if (command === "/unban") {
    await telegram(env, "unbanChatMember", { chat_id: chatId, user_id: targetId, only_if_banned: true });
    await recordModeration(env, tenantId, chatId, actor.id, targetId, "unban", reason, null);
    await reply(env, chatId, `User ${targetId} unbanned.`);
  }
}

async function isAuthorizedForChat(env: Env, chatId: number, userId: number): Promise<boolean> {
  if (chatId > 0) {
    return (env.OWNER_TELEGRAM_IDS ?? "").split(",").map((id) => id.trim()).includes(String(userId));
  }
  const member = await telegram<{ status: string }>(env, "getChatMember", {
    chat_id: chatId,
    user_id: userId,
  });
  return member.status === "administrator" || member.status === "creator";
}

async function answerCallback(env: Env, callbackId: string, text?: string): Promise<void> {
  await telegram(env, "answerCallbackQuery", {
    callback_query_id: callbackId,
    ...(text ? { text, show_alert: true } : {}),
  });
}

export async function handleTelegramUpdate(env: Env, update: TelegramUpdate): Promise<void> {
  const message = update.message;
  if (message?.text?.startsWith("/")) {
    const language = locale(message.from?.language_code);
    const messages = copy[language];
    const command = message.text.split(/\s+/, 1)[0]?.split("@", 1)[0]?.toLowerCase();
    if (command === "/start" || command === "/help") {
      await reply(env, message.chat.id, messages.start, menuMarkup(env.MINI_APP_ORIGIN, language));
    } else if (command === "/status") {
      await reply(env, message.chat.id, messages.status);
    } else if (["/connect", "/warn", "/mute", "/ban", "/kick", "/unban"].includes(command ?? "")) {
      const parts = message.text.trim().split(/\s+/);
      await handleGroupCommand(env, message, command ?? "", parts.slice(1));
    }
    return;
  }

  const callback = update.callback_query;
  if (!callback) return;
  const language = locale(callback.from.language_code);
  const messages = copy[language];
  const [verb, key] = (callback.data ?? "").split(":");
  const known = key === "home" || sections.some(([sectionKey]) => sectionKey === key);
  if (verb !== "nav" || !known || !callback.message) {
    await answerCallback(env, callback.id, messages.actionUnavailable);
    return;
  }
  const authorized = await isAuthorizedForChat(env, callback.message.chat.id, callback.from.id);
  if (!authorized) {
    await answerCallback(env, callback.id, messages.denied);
    return;
  }
  await answerCallback(env, callback.id);
  if (key === "home") {
    await telegram(env, "editMessageText", {
      chat_id: callback.message.chat.id,
      message_id: callback.message.message_id,
      text: messages.choose,
      reply_markup: menuMarkup(env.MINI_APP_ORIGIN, language),
    });
    return;
  }
  if (!sections.some(([sectionKey]) => sectionKey === key)) return;
  await telegram(env, "editMessageText", {
    chat_id: callback.message.chat.id,
    message_id: callback.message.message_id,
    text: `${sectionLabel(key, language)}\n\n${messages.unavailable}`,
    reply_markup: homeMarkup(),
  });
}
