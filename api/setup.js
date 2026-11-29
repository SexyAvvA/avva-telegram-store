export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || req.query.key !== secret) return res.status(401).send("Unauthorized");
  const token = process.env.BOT_TOKEN;
  if (!token) return res.status(500).send("BOT_TOKEN missing");
  const webhookUrl = "https://avva-telegram-store-avazxonorip05-7026.vercel.app/api/webhook";
  const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"]
    })
  });
  const result = await response.json();
  return res.status(response.ok && result.ok ? 200 : 502).json({ ok: result.ok, description: result.description || "Webhook setup result", webhookUrl });
}