const TG = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

async function telegram(method, data) {
  const r = await fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  return r.json();
}

async function db(path, method = "GET", body) {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return r.json();
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).send("AvvA bot is running");

  if (
    req.headers["x-telegram-bot-api-secret-token"] !==
    process.env.WEBHOOK_SECRET
  ) return res.status(401).send("Unauthorized");

  const update = req.body;
  const owner = String(process.env.OWNER_CHAT_ID || "");
  const channel = process.env.CHANNEL_ID;

  try {
    if (update.message) {
      const m = update.message;
      const chatId = String(m.chat.id);
      const text = m.caption || m.text || "";

      if (m.text === "/id") {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: `Твой Chat ID: ${chatId}`
        });
        return res.status(200).send("OK");
      }

      if (chatId !== owner) {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Доступ запрещён."
        });
        return res.status(200).send("OK");
      }

      if (m.text === "/start" || m.text === "/help") {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "AvvA Studio готов к работе.\n\nОтправь фото товара с описанием или просто текст. Я подготовлю публикацию для проверки."
        });
        return res.status(200).send("OK");
      }

      const photo = m.photo?.[m.photo.length - 1]?.file_id || null;

      if (!text && !photo) {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Отправь текст или фото товара с описанием."
        });
        return res.status(200).send("OK");
      }

      const saved = await db("drafts", "POST", [{
        owner_chat_id: chatId,
        text,
        photo_file_id: photo,
        status: "draft"
      }]);

      const draft = saved[0];

      const preview = {
        chat_id: chatId,
        text: `ПРЕДПРОСМОТР AVVA STUDIO\n\n${text || "Без описания"}\n\nОпубликовать?`,
        reply_markup: {
          inline_keyboard: [[
            { text: "Опубликовать", callback_data: `publish:${draft.id}` },
            { text: "Отклонить", callback_data: `reject:${draft.id}` }
          ]]
        }
      };

      if (photo) {
        await telegram("sendPhoto", {
          chat_id: chatId,
          photo,
          caption: preview.text,
          reply_markup: preview.reply_markup
        });
      } else {
        await telegram("sendMessage", preview);
      }
    }

    if (update.callback_query) {
      const q = update.callback_query;
      const chatId = String(q.message.chat.id);

      if (chatId !== owner) {
        await telegram("answerCallbackQuery", {
          callback_query_id: q.id,
          text: "Доступ запрещён."
        });
        return res.status(200).send("OK");
      }

      const [action, id] = q.data.split(":");
      const rows = await db(
        `drafts?id=eq.${encodeURIComponent(id)}&owner_chat_id=eq.${encodeURIComponent(owner)}&status=eq.draft`
      );
      const draft = rows[0];

      if (!draft) {
        await telegram("answerCallbackQuery", {
          callback_query_id: q.id,
          text: "Черновик уже обработан."
        });
        return res.status(200).send("OK");
      }

      if (action === "reject") {
        await db(`drafts?id=eq.${id}`, "PATCH", {
          status: "rejected"
        });

        await telegram("answerCallbackQuery", {
          callback_query_id: q.id,
          text: "Отклонено"
        });

        await telegram("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: q.message.message_id,
          reply_markup: { inline_keyboard: [] }
        });

        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Черновик отклонён."
        });
      }

      if (action === "publish") {
        await db(`drafts?id=eq.${id}`, "PATCH", {
          status: "publishing"
        });

        const result = draft.photo_file_id
          ? await telegram("sendPhoto", {
              chat_id: channel,
              photo: draft.photo_file_id,
              caption: draft.text || ""
            })
          : await telegram("sendMessage", {
              chat_id: channel,
              text: draft.text
            });

        if (result.ok) {
          await db(`drafts?id=eq.${id}`, "PATCH", {
            status: "published",
            published_at: new Date().toISOString()
          });

          await telegram("answerCallbackQuery", {
            callback_query_id: q.id,
            text: "Опубликовано!"
          });

          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Публикация успешно размещена в канале."
          });
        } else {
          await db(`drafts?id=eq.${id}`, "PATCH", {
            status: "failed"
          });

          await telegram("answerCallbackQuery", {
            callback_query_id: q.id,
            text: "Ошибка публикации."
          });

          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Не удалось опубликовать. Проверь права бота в канале."
          });
        }

        await telegram("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: q.message.message_id,
          reply_markup: { inline_keyboard: [] }
        });
      }
    }

    return res.status(200).send("OK");
  } catch (error) {
    console.error(error);
    return res.status(200).send("OK");
  }
}
