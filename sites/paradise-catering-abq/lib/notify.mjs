/**
 * Order notifications sent after a successful payment capture.
 *
 * Channels are separate so a text alert can be added later (once Paradise has
 * its own texting registration) without changing the capture flow.
 *
 * Email goes out through the transactional email HTTPS API the repo already
 * uses, configured by env vars:
 *   RESEND_API_KEY       API key
 *   EMAIL_FROM           verified sender, e.g. "Paradise Catering ABQ <orders@example.com>"
 *   ORDER_ALERT_EMAILS   owner alert recipients, comma separated
 * If a variable is missing, that email is skipped and logged. Nothing here throws.
 */

const EMAIL_API = "https://api.resend.com/emails";
const TIMEOUT_MS = 8000;

export const BRAND = "Paradise Catering ABQ";
export const PHONE_DISPLAY = "(505) 895-9558";
export const PHONE_TEL = "tel:+15058959558";
export const PICKUP_TIME_PLACE = "3:00–5:00 PM at 900 Valencia Dr SE, Albuquerque";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** Read the customer back from the PayPal order description written at create time. */
export function parseOrderDescription(description) {
  const parts = String(description || "").split("|").map((p) => p.trim());
  const pickup = parts[0] || "";
  const name = parts[1] || "";
  const phone = parts[2] || "";
  const email = parts.slice(3).join("|").trim();
  const m = pickup.match(/^Pickup\s+(\S+)(?:\s+(\d{4}-\d{2}-\d{2}))?/i);
  return {
    pickup,
    pickupDay: m ? m[1] : "",
    pickupDate: m && m[2] ? m[2] : "",
    name,
    phone,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
  };
}

function formatDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** One normalized order record used by every channel. */
export function orderRecord(order) {
  const unit = order?.purchase_units?.[0] || {};
  const capture = unit?.payments?.captures?.[0] || null;
  const who = parseOrderDescription(unit.description);
  const items = (unit.items || []).map((i) => ({
    name: i.name || "",
    qty: String(i.quantity || "1"),
    choices: i.description || "",
    unit: i.unit_amount?.value || "",
  }));
  const total = capture?.amount?.value || unit?.amount?.value || "";
  const dayText = [who.pickupDay, formatDate(who.pickupDate)].filter(Boolean).join(", ");
  return {
    orderId: order?.id || "",
    captureId: capture?.id || "",
    total,
    currency: capture?.amount?.currency_code || unit?.amount?.currency_code || "USD",
    items,
    ...who,
    pickupDayText: dayText || who.pickup,
  };
}

function money(v) {
  return v ? "$" + v : "";
}

function itemsText(items) {
  return items.map((i) => "- " + i.qty + " x " + i.name + (i.unit ? " (" + money(i.unit) + " each)" : "") + (i.choices ? "\n    " + i.choices : "")).join("\n");
}

function itemsHtml(items) {
  return items
    .map((i) => '<li style="margin:0 0 8px"><b>' + esc(i.qty) + ' &times; ' + esc(i.name) + '</b>' + (i.unit ? " &middot; " + esc(money(i.unit)) + " each" : "") + (i.choices ? '<br><span style="color:#444">' + esc(i.choices) + '</span>' : "") + '</li>')
    .join("");
}

export function customerEmail(rec) {
  const subject = "Your " + BRAND + " order is confirmed";
  const text = [
    "Thank you, " + (rec.name || "friend") + "! Your " + BRAND + " order is confirmed and paid.",
    "",
    "Your order:",
    itemsText(rec.items),
    "",
    "Total paid: " + money(rec.total),
    "Pickup: " + rec.pickupDayText + ", " + PICKUP_TIME_PLACE,
    "Order ID: " + rec.orderId,
    "",
    "Questions? Call to order: " + PHONE_DISPLAY,
    "",
    BRAND,
  ].join("\n");
  const html = '<div style="background:#0F0F0F;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#FBEBD9">'
    + '<div style="max-width:560px;margin:0 auto;background:#171717;border:1px solid #2C2C2C;border-radius:10px;padding:24px">'
    + '<p style="margin:0 0 4px;color:#E3A948;letter-spacing:2px;font-size:12px;text-transform:uppercase">' + esc(BRAND) + '</p>'
    + '<h1 style="margin:0 0 16px;font-size:24px;color:#FBEBD9">Thank you, your order is confirmed!</h1>'
    + '<p style="margin:0 0 16px">Hi ' + esc(rec.name || "there") + ', we have received your payment. Here is your order.</p>'
    + '<ul style="list-style:none;padding:0;margin:0 0 16px;color:#FBEBD9">' + itemsHtml(rec.items) + '</ul>'
    + '<p style="margin:0 0 6px"><b>Total paid:</b> ' + esc(money(rec.total)) + '</p>'
    + '<p style="margin:0 0 6px"><b>Pickup:</b> ' + esc(rec.pickupDayText) + '</p>'
    + '<p style="margin:0 0 6px"><b>Pickup time and place:</b> ' + esc(PICKUP_TIME_PLACE) + '</p>'
    + '<p style="margin:0 0 16px"><b>Order ID:</b> ' + esc(rec.orderId) + '</p>'
    + '<p style="margin:0;border-top:1px solid #2C2C2C;padding-top:14px">Questions? Call to order: <a href="' + PHONE_TEL + '" style="color:#E3A948">' + PHONE_DISPLAY + '</a></p>'
    + '</div></div>';
  return { subject, text, html };
}

export function ownerAlert(rec) {
  const subject = "New " + BRAND + " order: " + (rec.name || "customer") + " · " + rec.pickupDayText + " · " + money(rec.total);
  const text = [
    "NEW ORDER TO COOK: " + BRAND,
    "",
    "Customer: " + rec.name,
    "Phone: " + rec.phone,
    "Email: " + (rec.email || "(none)"),
    "Pickup: " + rec.pickupDayText + ", " + PICKUP_TIME_PLACE,
    "",
    "Items:",
    itemsText(rec.items),
    "",
    "Total paid: " + money(rec.total),
    "PayPal order ID: " + rec.orderId,
    "PayPal capture ID: " + (rec.captureId || "(not returned)"),
  ].join("\n");
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:600px">'
    + '<h2 style="margin:0 0 12px">New order to cook: ' + esc(BRAND) + '</h2>'
    + '<p style="margin:0 0 4px"><b>Customer:</b> ' + esc(rec.name) + '</p>'
    + '<p style="margin:0 0 4px"><b>Phone:</b> ' + esc(rec.phone) + '</p>'
    + '<p style="margin:0 0 4px"><b>Email:</b> ' + esc(rec.email || "(none)") + '</p>'
    + '<p style="margin:0 0 12px"><b>Pickup:</b> ' + esc(rec.pickupDayText) + ', ' + esc(PICKUP_TIME_PLACE) + '</p>'
    + '<ul style="padding-left:18px;margin:0 0 12px">' + itemsHtml(rec.items) + '</ul>'
    + '<p style="margin:0 0 4px"><b>Total paid:</b> ' + esc(money(rec.total)) + '</p>'
    + '<p style="margin:0 0 4px"><b>PayPal order ID:</b> ' + esc(rec.orderId) + '</p>'
    + '<p style="margin:0"><b>PayPal capture ID:</b> ' + esc(rec.captureId || "(not returned)") + '</p>'
    + '</div>';
  return { subject, text, html };
}

/** Short plain summary, ready for a future text alert channel. */
export function ownerAlertShortText(rec) {
  const items = rec.items.map((i) => i.qty + "x " + i.name + (i.choices ? " (" + i.choices + ")" : "")).join("; ");
  return BRAND + " order: " + rec.name + ", " + rec.phone + ", pickup " + rec.pickupDayText + ". " + items + ". Total " + money(rec.total) + ".";
}

async function sendEmail({ to, subject, text, html, replyTo }, env, fetcher) {
  const key = String(env.RESEND_API_KEY || "").trim();
  const from = String(env.EMAIL_FROM || "").trim();
  if (!key || !from) return { sent: false, reason: "email_not_configured" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetcher(EMAIL_API, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: controller.signal,
    });
    if (!res.ok) return { sent: false, reason: "email_api_" + res.status };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err?.name === "AbortError" ? "email_timeout" : "email_error" };
  } finally {
    clearTimeout(timer);
  }
}

export function ownerRecipients(env) {
  return String(env.ORDER_ALERT_EMAILS || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

/** Email channel. Later channels (for example text) can be added beside it. */
export const channels = {
  async email(rec, env, fetcher) {
    const out = { customer: { sent: false, reason: "no_customer_email" }, owner: { sent: false, reason: "no_owner_recipients" } };
    if (rec.email) out.customer = await sendEmail({ to: [rec.email], ...customerEmail(rec) }, env, fetcher);
    const owners = ownerRecipients(env);
    if (owners.length) out.owner = await sendEmail({ to: owners, replyTo: rec.email || undefined, ...ownerAlert(rec) }, env, fetcher);
    return out;
  },
};

/** Send all notifications. Never throws. */
export async function notifyOrderPaid(order, { env = process.env, fetcher = fetch, log = console } = {}) {
  try {
    const rec = orderRecord(order);
    const results = {};
    for (const [name, channel] of Object.entries(channels)) {
      try {
        results[name] = await channel(rec, env, fetcher);
      } catch (err) {
        results[name] = { error: "channel_failed" };
      }
    }
    log.log?.("order notifications", rec.orderId, JSON.stringify(results));
    return results;
  } catch (err) {
    log.error?.("order notifications failed", err?.message);
    return { error: "notify_failed" };
  }
}
