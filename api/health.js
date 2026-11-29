export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ status: "method_not_allowed" });
  }

  const checks = {
    botTokenConfigured: Boolean(process.env.BOT_TOKEN),
    ownerConfigured: Boolean(process.env.OWNER_CHAT_ID),
    channelConfigured: Boolean(process.env.CHANNEL_ID),
    supabaseConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    webhookSecretConfigured: Boolean(process.env.WEBHOOK_SECRET)
  };

  const result = { status: "degraded", checks };

  try {
    if (!checks.botTokenConfigured) throw new Error("Bot token is not configured");
    const base = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;
    const meResponse = await fetch(`${base}/getMe`);
    const me = await meResponse.json();
    if (!meResponse.ok || !me.ok) throw new Error("Telegram bot authentication failed");
    result.bot = { connected: true, username: me.result.username };

    const webhookResponse = await fetch(`${base}/getWebhookInfo`);
    const webhook = await webhookResponse.json();
    if (!webhookResponse.ok || !webhook.ok) throw new Error("Could not verify Telegram webhook");
    const expectedUrl = "https://avva-telegram-store.vercel.app/api/webhook";
    result.webhook = {
      configured: webhook.result.url === expectedUrl,
      pendingUpdates: webhook.result.pending_update_count || 0,
      lastErrorAt: webhook.result.last_error_date || null,
      lastError: webhook.result.last_error_message || null
    };

    if (checks.channelConfigured) {
      const memberResponse = await fetch(`${base}/getChatMember?chat_id=${encodeURIComponent(process.env.CHANNEL_ID)}&user_id=${me.result.id}`);
      const member = await memberResponse.json();
      if (!memberResponse.ok || !member.ok) {
        result.channel = { accessible: false, canPost: false };
      } else {
        const admin = ["administrator", "creator"].includes(member.result.status);
        result.channel = {
          accessible: true,
          isAdministrator: admin,
          canPost: admin && member.result.can_post_messages !== false
        };
      }
    }

    if (checks.supabaseConfigured) {
      const dbResponse = await fetch(`${process.env.SUPABASE_URL}/rest/v1/drafts?select=id&limit=1`, {
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
        }
      });
      result.database = { connected: dbResponse.ok };
    }
  } catch (error) {
    result.error = error.message;
  }

  const healthy =
    checks.botTokenConfigured &&
    checks.ownerConfigured &&
    checks.channelConfigured &&
    checks.supabaseConfigured &&
    checks.webhookSecretConfigured &&
    result.bot?.connected === true &&
    result.webhook?.configured === true &&
    result.channel?.canPost === true &&
    result.database?.connected === true;

  result.status = healthy ? "ok" : "degraded";
  return res.status(healthy ? 200 : 503).json(result);
}
