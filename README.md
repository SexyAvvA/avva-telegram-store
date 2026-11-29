# AvvA Telegram Publisher

A small private Telegram publishing bot for the AvvA channel. It accepts a finished text post or a product photo with a caption, sends a preview to the owner, and publishes only after the owner taps **Publish**.

## Important boundaries

- This bot does not log into or control your personal Telegram account.
- Customer replies remain manual, as requested.
- The bot does not invent product details or generate marketing copy by itself. Prepare the bilingual copy with ChatGPT, then send it to the bot for preview and approval.
- Never paste the bot token, Supabase service-role key, or webhook secret into a chat or public repository.
- Telegram must allow the bot to post in the channel. Add `@AvvA_store_bot` as an administrator of `@streetwearandclassic` with **Post Messages** permission.

## 1. Create the database

1. Create a Supabase project.
2. Open **SQL Editor**.
3. Run the contents of the root-level `schema.sql` file in this repository.
4. In Project Settings → API, copy the Project URL and the `service_role` key. Keep the service-role key private.

## 2. Deploy to Vercel

1. Upload this project to a private GitHub repository.
2. In Vercel, import that repository and deploy it.
3. In Vercel → Project → Settings → Environment Variables, add:

| Variable | Value |
|---|---|
| `BOT_TOKEN` | Token from BotFather |
| `CHANNEL_ID` | `@streetwearandclassic` |
| `OWNER_CHAT_ID` | Your numeric Telegram chat ID (get it in step 3) |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` key |
| `WEBHOOK_SECRET` | A long random string using A-Z, a-z, 0-9, `_` or `-` |

For the first deployment, `OWNER_CHAT_ID` can be temporarily set to `0`. Deploy, then do step 3, update it to your numeric ID, and redeploy.

## 3. Get your Telegram chat ID

1. Open your bot in Telegram and press **Start**.
2. Send `/id`.
3. The bot replies with your numeric chat ID.
4. Put that number in Vercel as `OWNER_CHAT_ID` and redeploy.

If the bot has no reply yet, the webhook is not connected or the deployment is not live. Continue to step 4 after the first deployment.

## 4. Set the Telegram webhook

Open a terminal (or use a trusted API client) and send this request, replacing the placeholders:

```bash
curl -X POST "https://api.telegram.org/bot< BOT_TOKEN >/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<YOUR-VERCEL-DOMAIN>/api/webhook",
    "secret_token": "<WEBHOOK_SECRET>"
  }'
```

Remove the spaces inside `< BOT_TOKEN >`; the final URL must be `https://api.telegram.org/botYOUR_TOKEN/setWebhook`.

Telegram should return `"ok": true`. Do not share the completed URL or token.

Check webhook status (keep the token private):

```bash
curl "https://api.telegram.org/botYOUR_TOKEN/getWebhookInfo"
```

## 5. Test safely

1. Send `/start` to the bot.
2. Send a test message such as `TEST — AvvA draft. Do not treat as a real product.`
3. Confirm the bot sends a preview with **Publish** and **Reject** buttons.
4. Tap **Reject** first and confirm nothing appears in the channel.
5. Send another test post and tap **Publish**; confirm it appears in `@streetwearandclassic`.

## How to use it

- Text-only post: send the final bilingual copy to the bot.
- Photo post: send a product photo with the final bilingual copy as the caption.
- The bot sends a preview to the configured owner chat.
- The post is published only after **Publish** is tapped.
- **Reject** marks it rejected and does not publish it.

Photo captions are limited to 1,024 characters by Telegram. Text messages are limited to 4,096 characters.

## Suggested bilingual post structure

```text
NEW DROP — [PRODUCT NAME]

RU
[Краткое описание на русском]
Размеры: [размеры]
Цена: [цена]
Заказ: @streetwearandclassic

UZ
[Mahsulot haqida qisqa ma’lumot]
O‘lchamlar: [o‘lchamlar]
Narx: [narx]
Buyurtma: @streetwearandclassic

AvvA — Less, but better.
```

Only publish confirmed prices, sizes, stock status, fabric composition, and delivery terms. Do not claim an item is in stock if it is a pre-order.

## Troubleshooting

- **Bot does not answer:** confirm Vercel deployment succeeded, environment variables are set, webhook URL is correct, and `getWebhookInfo` has no pending error.
- **Bot says private:** `OWNER_CHAT_ID` does not match the chat ID that sent the message.
- **Bot cannot publish:** confirm it is a channel administrator with Post Messages permission and `CHANNEL_ID` is exactly `@streetwearandclassic`.
- **Database error:** confirm the SQL schema ran and the Supabase URL/service-role key are correct.
- **Webhook unauthorized:** `WEBHOOK_SECRET` in Vercel must exactly match the `secret_token` used in `setWebhook`.

This starter project intentionally has no public customer-facing commands, no customer inbox automation, and no automatic publishing without owner approval.