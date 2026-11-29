export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  const supplied = String(req.query?.key || "");
  if (!process.env.WEBHOOK_SECRET || supplied !== process.env.WEBHOOK_SECRET) {
    return res.status(403).send("Forbidden");
  }
  if (!process.env.BOT_TOKEN) return res.status(500).send("BOT_TOKEN is missing");
  const host = process.env.VERCEL_URL || "avva-telegram-store-avazxonorip05-7026.vercel.app";
  const webhookUrl = `https://${host}/api/webhook`;
  try {
    const response = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/setWebhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: process.env.WEBHOOK_SECRET,
        allowed_updates: ["message", "callback_query"]
      })
    });
    const data = await response.json();
    return res.status(response.ok && data.ok ? 200 : 502).json({ ok: data.ok, description: data.description || "Webhook setup response", webhookUrl });
  } catch (error) {
    return res.status(500).send("Telegram webhook setup failed");
  }
}