import { listOrders, readOrder, saveOrder, deleteOrder } from "../lib/store.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function page(orders) {
  const rows = orders.map((o) => {
    const items = o.lines.map((l) => esc(l.quantity + " × " + l.item) + (Object.entries(l.choices || {}).filter(([k]) => k !== "includes").length ? "<br><small>" + esc(Object.entries(l.choices).filter(([k]) => k !== "includes").map(([k, v]) => k + ": " + v).join(" · ")) + "</small>" : "")).join("<hr>");
    return "<tr class='" + esc(o.status) + "'><td><b>" + esc(o.id) + "</b><br><small>" + esc(new Date(o.createdAt).toLocaleString("en-US", { timeZone: "America/Denver" })) + " MT</small></td><td>" + esc(o.customerName) + "<br>" + esc(o.customerPhone) + "</td><td>" + esc(o.pickupDay) + "<br><small>" + esc(o.pickupDate) + (o.forNextWeekend ? " (next weekend)" : "") + (o.pickupDetails ? "<br><small>" + esc(o.pickupDetails) + "</small>" : "") + "</small></td><td>" + items + "</td><td><b>$" + esc(o.total) + "</b></td><td>" + esc(o.status.toUpperCase()) + (o.source === "test" ? " (test)" : "") + "</td></tr>";
  }).join("");
  return "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='robots' content='noindex,nofollow'><title>Phone orders · Paradise Catering ABQ</title><style>body{font-family:system-ui,sans-serif;background:#0F0F0F;color:#FBEBD9;margin:0;padding:16px}h1{color:#E3A948;font-size:22px}table{width:100%;border-collapse:collapse;background:#171717}td,th{border-bottom:1px solid #2C2C2C;padding:10px;vertical-align:top;text-align:left;font-size:14px}th{color:#E3A948}small{color:#cbb8a4}hr{border:0;border-top:1px solid #2C2C2C}.unpaid td:last-child{color:#D4541F;font-weight:700}.test{opacity:.45}</style></head><body><h1>Phone orders</h1><p>" + orders.filter((o) => o.status !== "test").length + " orders. Newest first. Refresh to update.</p><table><tr><th>Order</th><th>Customer</th><th>Pickup</th><th>Items</th><th>Total</th><th>Status</th></tr>" + (rows || "<tr><td colspan=6>No orders yet.</td></tr>") + "</table></body></html>";
}

export default async function handler(req, res) {
  const key = process.env.ORDERS_KEY;
  const given = req.query.key || req.headers["x-orders-key"];
  if (!key || given !== key) return res.status(401).send("Not authorized");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method === "POST") {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const { id, action, status } = body;
    if (!id) return res.status(400).json({ error: "id required" });
    if (action === "delete") { await deleteOrder(id); return res.json({ deleted: id }); }
    const o = await readOrder(id);
    if (!o) return res.status(404).json({ error: "not found" });
    if (!["unpaid", "paid", "picked-up", "canceled", "test", "callback"].includes(status)) return res.status(400).json({ error: "bad status" });
    o.status = status; o.updatedAt = new Date().toISOString();
    await saveOrder(o);
    return res.json(o);
  }
  const all = await listOrders();
  if (req.query.format === "json") return res.json(all);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(page(all));
}
