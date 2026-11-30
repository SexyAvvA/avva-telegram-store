import { timingSafeEqual } from 'node:crypto';
import { db, telegram } from './webhook.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.AVVA_SITES_BRIDGE_SECRET;
  const auth = req.headers.authorization;
  if (!secret || typeof auth !== 'string' || auth.length > 256) return res.status(401).json({ error: 'Unauthorized' });
  const expected = Buffer.from('Bearer ' + secret);
  const supplied = Buffer.from(auth);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return res.status(401).json({ error: 'Unauthorized' });
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const [products, orders, notifications, webhook] = await Promise.all([
      db('products?select=id,title,price_uzs,sizes,colors,stock_by_variant,status&order=id.desc&limit=100'),
      db('orders?select=id,order_number,subtotal_uzs,delivery_fee_uzs,delivery_confirmed_at,total_uzs,status,payment_status,updated_at&order=id.desc&limit=50'),
      db('notification_outbox?select=order_id,status,attempts,last_error_code&event=eq.new_order&order=id.desc&limit=50'),
      telegram('getWebhookInfo', {}).then(({ result }) => {
        let route = null;
        try { const u = new URL(result.url); route = u.origin + u.pathname; } catch {}
        return { route, pending: result.pending_update_count, lastErrorAt: result.last_error_date ?? null };
      }).catch(() => null)
    ]);
    return res.status(200).json({ products, orders, notifications, webhook });
  } catch (error) {
    console.error("AvvA bridge dependency unavailable", { status: Number(error?.status) || null, timeout: error?.name === "TimeoutError" });
    return res.status(502).json({ error: 'Store unavailable' });
  }
}
