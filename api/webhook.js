const TG = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

async function telegram(method, data) {
  const response = await fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram ${method} failed: ${result.description || response.statusText}`);
  }
  return result;
}

async function db(path, method = "GET", body) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase request failed (${response.status}): ${raw}`);
  }
  return raw ? JSON.parse(raw) : [];
}


function makeAvvaPost(rawText) {
  const lines = String(rawText || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const labels = {
    color: /^(?:цвет|color)\s*[:—-]/i,
    fit: /^(?:посадка|фасон|fit)\s*[:—-]/i,
    sizes: /^(?:размеры|размер|sizes)\s*[:—-]/i,
    material: /^(?:материал|состав|material)\s*[:—-]/i,
    price: /^(?:цена|стоимость|price)\s*[:—-]/i,
    delivery: /^(?:доставка|delivery)\s*[:—-]/i
  };
  const numberedFields = { 2: "color", 3: "fit", 4: "sizes", 5: "material", 6: "price" };
  const values = {};
  const description = [];
  let title = "";
  for (const originalLine of lines) {
    const numbered = originalLine.match(/^\s*(\d+)[.)]\s*(.*)$/);
    const line = numbered ? numbered[2].trim() : originalLine;
    if (!line) continue;
    if (numbered && numbered[1] === "1") {
      title = line.replace(/^(?:название|товар|name)\s*[:—-]\s*/i, "").trim();
      continue;
    }
    if (numbered && numbered[1] === "7") {
      description.push(line.replace(/^(?:особенности|описание|features|description)\s*[:—-]\s*/i, "").trim());
      continue;
    }
    const numberedKey = numbered ? numberedFields[Number(numbered[1])] : null;
    const key = numberedKey || Object.keys(labels).find(name => labels[name].test(line));
    if (key) values[key] = line.replace(/^[^:—-]+[:—-]\s*/, "").trim();
    else if (!title && !/^(?:описание|товар)\s*[:—-]/i.test(line)) {
      title = line.replace(/^(?:описание|товар|название)\s*[:—-]\s*/i, "").trim();
    } else description.push(line);
  }
  const detail = description.join(" ");
  return [
    "AVvA® — NEW DROP", "",
    (title || "NEW DROP").toUpperCase(),
    detail ? "\n\n" + detail : "", "",
    "• Цвет: " + (values.color || "уточняется"),
    "• Фасон: " + (values.fit || "уточняется"),
    "• Размеры: " + (values.sizes || "уточняются"),
    "• Материал: " + (values.material || "уточняется"),
    "• Цена: " + (values.price || "уточняется"),
    values.delivery ? "• Доставка: " + values.delivery : "",
    "", "Заказать: https://t.me/AvvA_store_bot",
    "Вопросы и связь: https://t.me/justavva", "",
    "AVvA — Wear your identity."
  ].filter(Boolean).join("\n");
}

function requiredEnv() {
  const names = [
    "BOT_TOKEN",
    "OWNER_CHAT_ID",
    "CHANNEL_ID",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "WEBHOOK_SECRET"
  ];
  const missing = names.filter(name => !process.env[name]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).send("AvvA bot is running");
  }

  try {
    if (!process.env.BOT_TOKEN || !process.env.WEBHOOK_SECRET) {
      throw new Error("Missing BOT_TOKEN or WEBHOOK_SECRET");
    }

    if (
      req.headers["x-telegram-bot-api-secret-token"] !== process.env.WEBHOOK_SECRET
    ) {
      return res.status(401).send("Unauthorized");
    }

    const update = req.body || {};

    // Allow the owner to retrieve their Telegram chat ID before OWNER_CHAT_ID is configured.
    if (/^\/id(?:@\w+)?(?:\s|$)/i.test(update.message?.text || "")) {
      const chatId = String(update.message.chat.id);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `Твой Chat ID: ${chatId}`
      });
      return res.status(200).send("OK");
    }

    requiredEnv();
    const owner = String(process.env.OWNER_CHAT_ID);
    const channel = process.env.CHANNEL_ID;

    if (update.message) {
      const message = update.message;
      const chatId = String(message.chat.id);
      const rawText = message.caption || message.text || '';
      const photo = message.photo?.[message.photo.length - 1]?.file_id || null;

      if (chatId !== owner) {
        await telegram('sendMessage', { chat_id: chatId, text: 'Доступ запрещён.' });
        return res.status(200).send('OK');
      }

      if (message.text === '/start' || message.text === '/help') {
        await telegram('sendMessage', {
          chat_id: chatId,
          text: 'AvvA Studio готов к работе.\n\nОтправь фото товара — я задам вопросы о товаре, соберу описание и пришлю предпросмотр. Также можно отправить готовое описание текстом.'
        });
        return res.status(200).send('OK');
      }

      if (!rawText && !photo) {
        await telegram('sendMessage', { chat_id: chatId, text: 'Отправь фото товара или готовое описание текстом.' });
        return res.status(200).send('OK');
      }

      // Photo starts a guided product-details conversation in the owner's private chat.
      if (photo) {
        const saved = await db('drafts', 'POST', [{
          owner_chat_id: chatId,
          text: '__AWAITING_PRODUCT_DETAILS__' + (rawText ? '\n' + rawText : ''),
          photo_file_id: photo,
          status: 'draft'
        }]);
        const draft = Array.isArray(saved) ? saved[0] : null;
        if (!draft?.id) throw new Error('Supabase did not return the pending draft.');
        await telegram('sendMessage', {
          chat_id: chatId,
          text: 'Фото получил! Заполни данные одним сообщением (можно просто по номерам):\n\n1. Название товара\n2. Цвет\n3. Фасон / посадка\n4. Размеры\n5. Материал\n6. Цена\n7. Особенности или описание\n\nЕсли чего-то не знаешь — напиши «не знаю». Я не буду придумывать характеристики.'
        });
        return res.status(200).send('OK');
      }

      // Complete the newest pending photo draft when the owner replies with details.
      const pending = await db(
        `drafts?owner_chat_id=eq.${encodeURIComponent(owner)}&status=eq.draft&text=like.${encodeURIComponent('__AWAITING_PRODUCT_DETAILS__%')}&order=id.desc&limit=1&select=*`
      );
      const pendingDraft = Array.isArray(pending) ? pending[0] : null;
      if (pendingDraft) {
        const previousCaption = String(pendingDraft.text || '').split('\n').slice(1).join('\n').trim();
        const combinedDetails = [previousCaption, rawText].filter(Boolean).join('\n');
        const formatted = makeAvvaPost(combinedDetails);
        await db(`drafts?id=eq.${encodeURIComponent(pendingDraft.id)}&status=eq.draft`, 'PATCH', { text: formatted });
        const previewText = `ПРЕДПРОСМОТР AVVA STUDIO\n\n${formatted}\n\nОпубликовать?`;
        const keyboard = { inline_keyboard: [[
          { text: 'Опубликовать', callback_data: `publish:${pendingDraft.id}` },
          { text: 'Отклонить', callback_data: `reject:${pendingDraft.id}` }
        ]] };
        await telegram('sendPhoto', {
          chat_id: chatId,
          photo: pendingDraft.photo_file_id,
          caption: previewText.length <= 1024 ? previewText : `${previewText.slice(0, 980)}…\nПолный текст отправлю отдельным сообщением.`,
          reply_markup: keyboard
        });
        if (previewText.length > 1024) await telegram('sendMessage', { chat_id: chatId, text: formatted });
        return res.status(200).send('OK');
      }

      const formatted = makeAvvaPost(rawText);
      const saved = await db('drafts', 'POST', [{ owner_chat_id: chatId, text: formatted, photo_file_id: null, status: 'draft' }]);
      const draft = Array.isArray(saved) ? saved[0] : null;
      if (!draft?.id) throw new Error('Supabase did not return the created draft.');
      await telegram('sendMessage', {
        chat_id: chatId,
        text: `ПРЕДПРОСМОТР AVVA STUDIO\n\n${formatted}\n\nОпубликовать?`,
        reply_markup: { inline_keyboard: [[
          { text: 'Опубликовать', callback_data: `publish:${draft.id}` },
          { text: 'Отклонить', callback_data: `reject:${draft.id}` }
        ]] }
      });
    }
    if (update.callback_query) {
      const query = update.callback_query;
      const chatId = String(query.message?.chat?.id || "");

      if (chatId !== owner) {
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Доступ запрещён."
        });
        return res.status(200).send("OK");
      }

      const [action, id] = String(query.data || "").split(":");
      if (!["publish", "reject"].includes(action) || !/^\d+$/.test(id || "")) {
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Некорректная команда."
        });
        return res.status(200).send("OK");
      }

      const rows = await db(
        `drafts?id=eq.${encodeURIComponent(id)}&owner_chat_id=eq.${encodeURIComponent(owner)}&status=eq.draft&select=*`
      );
      const draft = Array.isArray(rows) ? rows[0] : null;

      if (!draft) {
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Черновик уже обработан."
        });
        return res.status(200).send("OK");
      }

      if (action === "reject") {
        await db(`drafts?id=eq.${encodeURIComponent(id)}&status=eq.draft`, "PATCH", {
          status: "rejected"
        });
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Отклонено"
        });
        await telegram("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: query.message.message_id,
          reply_markup: { inline_keyboard: [] }
        });
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Черновик отклонён. В канал ничего не отправлено."
        });
      }

      if (action === "publish") {
        const claimed = await db(
          `drafts?id=eq.${encodeURIComponent(id)}&status=eq.draft&select=id`,
          "PATCH",
          { status: "publishing" }
        );
        if (!Array.isArray(claimed) || claimed.length === 0) {
          await telegram("answerCallbackQuery", {
            callback_query_id: query.id,
            text: "Этот черновик уже обрабатывается."
          });
          return res.status(200).send("OK");
        }

        try {
          if (draft.photo_file_id) {
            await telegram("sendPhoto", {
              chat_id: channel,
              photo: draft.photo_file_id,
              ...(draft.text && draft.text.length <= 1024 ? { caption: draft.text } : {})
            });
            if (draft.text && draft.text.length > 1024) {
              await telegram("sendMessage", { chat_id: channel, text: draft.text });
            }
          } else {
            await telegram("sendMessage", {
              chat_id: channel,
              text: draft.text || ""
            });
          }

          await db(`drafts?id=eq.${encodeURIComponent(id)}&status=eq.publishing`, "PATCH", {
            status: "published",
            published_at: new Date().toISOString()
          });
          await telegram("answerCallbackQuery", {
            callback_query_id: query.id,
            text: "Опубликовано!"
          });
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Публикация успешно размещена в канале."
          });
        } catch (publishError) {
          await db(`drafts?id=eq.${encodeURIComponent(id)}&status=eq.publishing`, "PATCH", {
            status: "failed"
          });
          await telegram("answerCallbackQuery", {
            callback_query_id: query.id,
            text: "Не удалось опубликовать."
          });
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Ошибка публикации. Черновик помечен как failed. Проверь права бота в канале и логи."
          });
          throw publishError;
        }

        await telegram("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: query.message.message_id,
          reply_markup: { inline_keyboard: [] }
        });
      }
    }

    return res.status(200).send("OK");
  } catch (error) {
    console.error("AvvA webhook error:", error);
    return res.status(500).send("Webhook processing failed");
  }
}
