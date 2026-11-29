const TG = "https://api.telegram.org";
const DB_TABLE = "drafts";

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

async function telegram(method, payload) {
  const token = env("BOT_TOKEN");
  const response = await fetch(`${TG}/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(`Telegram ${method} failed: ${data.description || response.status}`);
  }
  return data.result;
}

async function db(path, options = {}) {
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation",
      ...(options.headers || {})
    }
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`Database request failed (${response.status}): ${raw}`);
  return raw ? JSON.parse(raw) : [];
}

function isOwner(chatId) {
  return String(chatId) === String(process.env.OWNER_CHAT_ID || "");
}

function cleanText(text) {
  return String(text || "").trim();
}

async function sendMessage(chatId, text, extra = {}) {
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...extra
  });
}

async function handleMessage(message) {
  const chatId = message.chat?.id;
  const text = cleanText(message.text);
  if (!chatId) return;

  if (text === "/id" || text.startsWith("/id@")) {
    await sendMessage(chatId, `Your Telegram chat ID: ${chatId}\\n\\nAdd this number as OWNER_CHAT_ID in your hosting environment, then redeploy.`);
    return;
  }

  if (text === "/start" || text.startsWith("/start@")) {
    if (!process.env.OWNER_CHAT_ID) {
      await sendMessage(chatId, `AvvA Publisher is online.\\n\\nYour chat ID is: ${chatId}\\nSet this as OWNER_CHAT_ID in Vercel, then redeploy. Keep your bot token private.`);
      return;
    }
    if (!isOwner(chatId)) {
      await sendMessage(chatId, "This bot is private.");
      return;
    }
    await sendMessage(chatId,
      "AvvA Publisher is ready.\\n\\nSend a product photo with its finished bilingual caption, or send text only. I will show you a preview with Publish / Reject buttons. Nothing goes to the channel until you approve it.\\n\\nCommands: /help"
    );
    return;
  }

  if (text === "/help" || text.startsWith("/help@")) {
    if (!isOwner(chatId)) return sendMessage(chatId, "This bot is private.");
    await sendMessage(chatId,
      "How to publish:\\n1. Prepare the Russian + Uzbek product text with ChatGPT.\\n2. Send the photo with that text as its caption, or send text only.\\n3. Check the preview.\\n4. Tap Publish or Reject.\\n\\nFor a photo post, Telegram caption limit is 1,024 characters. For text-only posts, the limit is 4,096 characters.\\n\\nCommands: /start, /help, /id"
    );
    return;
  }

  if (!process.env.OWNER_CHAT_ID) {
    await sendMessage(chatId, "Setup is not finished. Send /id and give the chat ID to the person configuring the bot. Never share your bot token.");
    return;
  }
  if (!isOwner(chatId)) {
    await sendMessage(chatId, "This bot is private.");
    return;
  }

  const photos = message.photo || [];
  const photo = photos.length ? photos[photos.length - 1] : null;
  const caption = cleanText(message.caption || message.text);

  if (!photo && !caption) {
    await sendMessage(chatId, "Send a product photo with a caption, or send a text-only post.");
    return;
  }
  if (photo && caption.length > 1024) {
    await sendMessage(chatId, "This caption is over Telegram's 1,024-character photo-caption limit. Shorten it or send a text-only post.");
    return;
  }
  if (!photo && caption.length > 4096) {
    await sendMessage(chatId, "This text is over Telegram's 4,096-character limit. Please shorten it.");
    return;
  }

  const rows = await db(DB_TABLE, {
    method: "POST",
    body: JSON.stringify([{
      owner_chat_id: String(chatId),
      media_type: photo ? "photo" : "text",
      file_id: photo ? photo.file_id : null,
      caption,
      status: "pending"
    }])
  });
  const draft = rows[0];
  const keyboard = {
    inline_keyboard: [[
      { text: "✅ Publish", callback_data: `a:${draft.id}` },
      { text: "✖ Reject", callback_data: `r:${draft.id}` }
    ]]
  };

  if (photo) {
    await telegram("sendPhoto", {
      chat_id: chatId,
      photo: photo.file_id,
      caption: caption || "Photo post preview",
      reply_markup: keyboard
    });
  } else {
    await sendMessage(chatId, `PREVIEW — AvvA channel\\n\\n${caption}`, {
      reply_markup: keyboard
    });
  }
}

async function handleCallback(callback) {
  const chatId = callback.message?.chat?.id;
  if (!chatId || !isOwner(chatId)) {
    await telegram("answerCallbackQuery", {
      callback_query_id: callback.id,
      text: "Not authorized.",
      show_alert: true
    });
    return;
  }

  const match = /^(a|r):([0-9a-f-]{36})$/i.exec(callback.data || "");
  if (!match) {
    await telegram("answerCallbackQuery", { callback_query_id: callback.id, text: "Invalid action." });
    return;
  }

  const action = match[1];
  const id = match[2];
  const drafts = await db(`${DB_TABLE}?id=eq.${encodeURIComponent(id)}&owner_chat_id=eq.${encodeURIComponent(String(chatId))}&select=*`);
  const draft = drafts[0];

  if (!draft || draft.status !== "pending") {
    await telegram("answerCallbackQuery", {
      callback_query_id: callback.id,
      text: "This draft has already been processed or no longer exists.",
      show_alert: true
    });
    return;
  }

  if (action === "a") {
    const channel = env("CHANNEL_ID");
    if (draft.media_type === "photo") {
      await telegram("sendPhoto", {
        chat_id: channel,
        photo: draft.file_id,
        caption: draft.caption
      });
    } else {
      await sendMessage(channel, draft.caption);
    }
  }

  await db(`${DB_TABLE}?id=eq.${encodeURIComponent(id)}&status=eq.pending`, {
    method: "PATCH",
    body: JSON.stringify({
      status: action === "a" ? "published" : "rejected",
      processed_at: new Date().toISOString()
    })
  });

  await telegram("answerCallbackQuery", {
    callback_query_id: callback.id,
    text: action === "a" ? "Published to AvvA." : "Draft rejected."
  });

  try {
    await telegram("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: callback.message.message_id,
      reply_markup: { inline_keyboard: [] }
    });
  } catch (_) {}

  await sendMessage(chatId, action === "a"
    ? "✅ Published to @streetwearandclassic."
    : "Draft rejected. It was not published.");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(200).send("AvvA Publisher webhook is running.");
    return;
  }

  const expected = process.env.WEBHOOK_SECRET;
  const supplied = req.headers["x-telegram-bot-api-secret-token"];
  if (!expected || supplied !== expected) {
    res.status(401).send("Unauthorized");
    return;
  }

  try {
    const update = req.body;
    if (update?.message) await handleMessage(update.message);
    if (update?.callback_query) await handleCallback(update.callback_query);
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(200).json({ ok: true, note: "Update received; check deployment logs." });
  }
}