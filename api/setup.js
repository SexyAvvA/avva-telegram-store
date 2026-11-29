export default async function handler(req, res) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || req.query.key !== secret) {
    return res.status(401).send("Unauthorized");
  }
  const url = "https://api.telegram.org/bot" + process.env.BOT_TOKEN + "/setWebhook";
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: "https://avva-telegram-store.vercel.app/api/webhook",
      secret_token: secret,
      drop_pending_updates: true
    })
  });
  const result = await response.json();
  return res.status(response.ok && result.ok ? 200 : 502).json(result);
}