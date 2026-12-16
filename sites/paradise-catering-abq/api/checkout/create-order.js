import { priceCart, validateCustomer, assertOrderingOpen, buildPaymentOrder, money, OrderError } from "../../lib/pricing.mjs";
import { createPaymentOrder } from "../../lib/paypal.mjs";
import { sendJson, readJson, sameOrigin } from "../../lib/http.mjs";

/**
 * Create a payment order. The amount is computed here from the server price
 * table; any price or total in the request is ignored.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" });
  if (!sameOrigin(req)) return sendJson(res, 403, { error: "forbidden" });
  try {
    const body = await readJson(req);
    if (!body) throw new OrderError("Could not read the order.");
    const window = assertOrderingOpen();
    const priced = priceCart(body);
    const customer = validateCustomer(body);
    const order = buildPaymentOrder(priced, customer, window);
    delete order.payment_source;
    const result = await createPaymentOrder(order);
    if (!result.ok || !result.data?.id) {
      console.error("create order failed", result.status, result.data?.name, result.data?.details?.[0]?.issue);
      return sendJson(res, 502, { error: "checkout_unavailable", message: "Checkout could not start. Please text us your order." });
    }
    return sendJson(res, 200, {
      id: result.data.id,
      status: result.data.status,
      total: money(priced.totalCents),
      currency: "USD",
      lines: priced.lines.map((l) => ({ name: l.name, qty: l.qty, unit: money(l.unitCents), choices: l.choiceText })),
    });
  } catch (err) {
    if (err instanceof OrderError) return sendJson(res, err.status, { error: err.code, message: err.message });
    const status = err?.status && err.status >= 400 ? err.status : 500;
    console.error("create order error", err?.code || err?.message);
    return sendJson(res, status, { error: err?.code || "server_error", message: "Checkout could not start. Please text us your order." });
  }
}
