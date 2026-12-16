import { capturePaymentOrder, getPaymentOrder } from "../../lib/paypal.mjs";
import { sendJson, readJson, sameOrigin } from "../../lib/http.mjs";
import { notifyOrderPaid } from "../../lib/notify.mjs";

const ORDER_ID = /^[A-Z0-9]{6,36}$/i;

function summary(order) {
  const unit = order?.purchase_units?.[0] || {};
  const capture = unit?.payments?.captures?.[0] || null;
  return {
    id: order?.id,
    status: order?.status,
    total: capture?.amount?.value || unit?.amount?.value || null,
    currency: capture?.amount?.currency_code || unit?.amount?.currency_code || "USD",
    pickup: unit?.description || "",
    items: (unit?.items || []).map((i) => ({ name: i.name, qty: i.quantity, choices: i.description || "" })),
  };
}

/** Capture an approved payment order and return the confirmation details. */
export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" });
  if (!sameOrigin(req)) return sendJson(res, 403, { error: "forbidden" });
  try {
    const body = await readJson(req);
    const orderId = typeof body?.orderId === "string" ? body.orderId.trim() : "";
    if (!ORDER_ID.test(orderId)) return sendJson(res, 400, { error: "invalid_order", message: "Missing order." });
    const result = await capturePaymentOrder(orderId);
    if (result.ok && result.data?.status === "COMPLETED") {
      // Emails never block or fail the capture response.
      await notifyOrderPaid(result.data);
      return sendJson(res, 200, summary(result.data));
    }
    const issue = result.data?.details?.[0]?.issue;
    if (issue === "ORDER_ALREADY_CAPTURED") {
      const existing = await getPaymentOrder(orderId);
      if (existing.ok && existing.data?.status === "COMPLETED") return sendJson(res, 200, summary(existing.data));
    }
    console.error("capture failed", result.status, result.data?.name, issue);
    return sendJson(res, 402, {
      error: "capture_failed",
      message: "The payment did not go through. You have not been charged. Please try again or text us your order.",
    });
  } catch (err) {
    const status = err?.status && err.status >= 400 ? err.status : 500;
    console.error("capture error", err?.code || err?.message);
    return sendJson(res, status, { error: err?.code || "server_error", message: "The payment could not be confirmed. Please text us your order." });
  }
}
