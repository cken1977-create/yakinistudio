import { priceCart, validateCustomer, assertCartMatchesPickupDay, assertOrderingOpen, assertPickupDayOpen, buildPaymentOrder, money, OrderError } from "../../lib/pricing.mjs";
import { checkoutNow, isTestSoldOutDate } from "../../lib/checkout-clock.mjs";
import { createPaymentOrder } from "../../lib/paypal.mjs";
import { sendJson, readJson, sameOrigin } from "../../lib/http.mjs";
import { capacityFromEnv } from "../../lib/capacity-blob.mjs";
import { soldOutMessage, CAPACITY_UNAVAILABLE_MESSAGE } from "../../lib/capacity.mjs";

/**
 * Create a payment order. The amount is computed here from the server price
 * table; any price or total in the request is ignored.
 * A sold-out pickup day is refused before a payment order is created.
 */
export async function handleCreateOrder(req, res, deps = {}) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" });
  if (!sameOrigin(req)) return sendJson(res, 403, { error: "forbidden" });
  const now = deps.now || checkoutNow();
  const create = deps.createPaymentOrder || createPaymentOrder;
  const capacity = deps.capacity || (await capacityFromEnv());
  let holdId = null;
  let holdDate = null;
  try {
    const body = await readJson(req);
    if (!body) throw new OrderError("Could not read the order.");
    const window = assertOrderingOpen(now());
    const priced = priceCart(body);
    const customer = validateCustomer(body);
    const date = window.dates?.[customer.pickupDay];
    if (!date) throw new OrderError("Please choose a pickup day: Friday, Saturday or Sunday.");
    assertPickupDayOpen(window, customer.pickupDay);
    assertCartMatchesPickupDay(priced, customer.pickupDay);
    if (isTestSoldOutDate(window.dates, date)) throw new OrderError(soldOutMessage(customer.pickupLabel), 409, "sold_out");

    let hold;
    try {
      hold = await capacity.placeHold({ date, now: now() });
    } catch (err) {
      console.error("capacity hold failed", err?.code || err?.name || "error");
      throw new OrderError(CAPACITY_UNAVAILABLE_MESSAGE, 503, "capacity_unavailable");
    }
    if (!hold.ok) {
      if (hold.reason === "sold_out") throw new OrderError(soldOutMessage(customer.pickupLabel), 409, "sold_out");
      throw new OrderError(CAPACITY_UNAVAILABLE_MESSAGE, 503, "capacity_unavailable");
    }
    holdId = hold.holdId;
    holdDate = date;

    const order = buildPaymentOrder(priced, customer, window);
    delete order.payment_source;
    const result = await create(order);
    if (!result.ok || !result.data?.id) {
      console.error("create order failed", result.status, result.data?.name, result.data?.details?.[0]?.issue);
      throw new OrderError("Checkout could not start. Please text us your order.", 502, "checkout_unavailable");
    }
    let attached;
    try {
      attached = await capacity.attachHold({ date, holdId, orderId: result.data.id, now: now() });
    } catch (err) {
      console.error("capacity attach failed", err?.code || err?.name || "error");
      throw new OrderError(CAPACITY_UNAVAILABLE_MESSAGE, 503, "capacity_unavailable");
    }
    if (!attached.ok) throw new OrderError(CAPACITY_UNAVAILABLE_MESSAGE, 503, "capacity_unavailable");
    holdId = null;
    return sendJson(res, 200, {
      id: result.data.id,
      status: result.data.status,
      total: money(priced.totalCents),
      currency: "USD",
      lines: priced.lines.map((l) => ({ name: l.name, qty: l.qty, unit: money(l.unitCents), choices: l.choiceText })),
    });
  } catch (err) {
    if (holdId && holdDate) {
      await capacity.releaseHold({ date: holdDate, holdId, now: now() }).catch(() => {});
    }
    if (err instanceof OrderError) return sendJson(res, err.status, { error: err.code, message: err.message });
    const status = err?.status && err.status >= 400 ? err.status : 500;
    console.error("create order error", err?.code || err?.name || "error");
    return sendJson(res, status, { error: err?.code || "server_error", message: "Checkout could not start. Please text us your order." });
  }
}

export default function handler(req, res) {
  return handleCreateOrder(req, res);
}
