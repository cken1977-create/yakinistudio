import { capturePaymentOrder, getPaymentOrder } from "../../lib/paypal.mjs";
import { sendJson, readJson, sameOrigin } from "../../lib/http.mjs";
import { notifyOrderPaid, parseOrderDescription } from "../../lib/notify.mjs";
import { capacityFromEnv } from "../../lib/capacity-blob.mjs";
import { soldOutCaptureMessage, CAPTURE_UNAVAILABLE_MESSAGE, isIsoDate } from "../../lib/capacity.mjs";
import { pickupDateClosed, pickupDayClosedMessage } from "../../lib/pricing.mjs";
import { checkoutNow, testSoldOutDays } from "../../lib/checkout-clock.mjs";

const ORDER_ID = /^[A-Z0-9]{6,36}$/i;
/**
 * PayPal's capture response is the minimal representation by default: it carries
 * the capture id and amount, but not the purchase unit description (pickup day,
 * name, phone, email) or the items. Those were saved when the order was created
 * and are on the order fetched just before capture. Rebuild the full order so
 * the confirmation and owner alert emails, and the confirmation page, have them.
 */
export function orderWithDetails(captured, before) {
  const capUnit = captured?.purchase_units?.[0] || {};
  const beforeUnit = before?.purchase_units?.[0] || {};
  const unit = { ...beforeUnit, ...capUnit };
  if (!capUnit.description && beforeUnit.description) unit.description = beforeUnit.description;
  if (!capUnit.custom_id && beforeUnit.custom_id) unit.custom_id = beforeUnit.custom_id;
  if (!(Array.isArray(capUnit.items) && capUnit.items.length) && Array.isArray(beforeUnit.items)) unit.items = beforeUnit.items;
  if (!capUnit.amount && beforeUnit.amount) unit.amount = beforeUnit.amount;
  const rest = (captured?.purchase_units || before?.purchase_units || []).slice(1);
  return {
    ...(before || {}),
    ...(captured || {}),
    id: captured?.id || before?.id,
    status: captured?.status || before?.status,
    purchase_units: [unit, ...rest],
  };
}

const NOT_CHARGED = "The payment did not go through. You have not been charged. Please try again or text us your order.";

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
export async function handleCaptureOrder(req, res, deps = {}) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" });
  if (!sameOrigin(req)) return sendJson(res, 403, { error: "forbidden" });
  const now = deps.now || checkoutNow();
  const getOrder = deps.getPaymentOrder || getPaymentOrder;
  const capture = deps.capturePaymentOrder || capturePaymentOrder;
  const notify = deps.notifyOrderPaid || notifyOrderPaid;
  const capacity = deps.capacity || (await capacityFromEnv());
  let claimed = null;
  try {
    const body = await readJson(req);
    const orderId = typeof body?.orderId === "string" ? body.orderId.trim() : "";
    if (!ORDER_ID.test(orderId)) return sendJson(res, 400, { error: "invalid_order", message: "Missing order." });

    const existing = await getOrder(orderId);
    if (!existing.ok || !existing.data) {
      return sendJson(res, 402, { error: "capture_failed", message: NOT_CHARGED });
    }
    const who = parseOrderDescription(existing.data.purchase_units?.[0]?.description);
    const date = who.pickupDate;
    const dayLabel = who.pickupDay || "That day";

    if (existing.data.status === "COMPLETED") {
      if (isIsoDate(date)) await capacity.ensurePaid({ date, orderId, now: now() }).catch(() => {});
      return sendJson(res, 200, summary(existing.data));
    }
    if (!isIsoDate(date)) {
      return sendJson(res, 409, { error: "capacity_unavailable", message: CAPTURE_UNAVAILABLE_MESSAGE });
    }
    // The pickup day's own cutoff can pass while the customer is paying. Refuse
    // before capture so no money is taken for a day that has closed.
    if (pickupDateClosed(date, now())) {
      const dayId = String(who.pickupDay || "").toLowerCase();
      return sendJson(res, 409, {
        error: "day_closed",
        message: pickupDayClosedMessage(dayId).replace(" Please choose another pickup day or call", " You have not been charged. Please choose another pickup day or call"),
      });
    }
    const testSoldOut = testSoldOutDays().includes(String(who.pickupDay || "").toLowerCase());
    if (testSoldOut) {
      return sendJson(res, 409, { error: "sold_out", message: soldOutCaptureMessage(dayLabel) });
    }

    let claim;
    try {
      claim = await capacity.claimPaid({ date, orderId, now: now() });
    } catch (err) {
      console.error("capacity claim failed", err?.code || err?.name || "error");
      return sendJson(res, 503, { error: "capacity_unavailable", message: CAPTURE_UNAVAILABLE_MESSAGE });
    }
    if (!claim.ok) {
      if (claim.reason === "sold_out") {
        return sendJson(res, 409, { error: "sold_out", message: soldOutCaptureMessage(dayLabel) });
      }
      return sendJson(res, 503, { error: "capacity_unavailable", message: CAPTURE_UNAVAILABLE_MESSAGE });
    }
    claimed = { date, orderId };

    const result = await capture(orderId);
    if (result.ok && result.data?.status === "COMPLETED") {
      claimed = null;
      const full = orderWithDetails(result.data, existing.data);
      await notify(full);
      return sendJson(res, 200, summary(full));
    }
    const issue = result.data?.details?.[0]?.issue;
    if (issue === "ORDER_ALREADY_CAPTURED") {
      const again = await getOrder(orderId);
      if (again.ok && again.data?.status === "COMPLETED") {
        claimed = null;
        return sendJson(res, 200, summary(orderWithDetails(again.data, existing.data)));
      }
    }
    console.error("capture failed", result.status, result.data?.name, issue);
    if (claimed) await capacity.releasePaid(claimed).catch(() => {});
    claimed = null;
    return sendJson(res, 402, { error: "capture_failed", message: NOT_CHARGED });
  } catch (err) {
    if (claimed) await capacity.releasePaid({ ...claimed, now: now() }).catch(() => {});
    const status = err?.status && err.status >= 400 ? err.status : 500;
    console.error("capture error", err?.code || err?.name || "error");
    return sendJson(res, status, { error: err?.code || "server_error", message: "The payment could not be confirmed. Please text us your order." });
  }
}

export default function handler(req, res) {
  return handleCaptureOrder(req, res);
}
