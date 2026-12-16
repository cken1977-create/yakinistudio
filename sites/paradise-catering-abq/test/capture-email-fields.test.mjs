import test from "node:test";
import assert from "node:assert/strict";
import { handleCaptureOrder } from "../api/checkout/capture-order.js";
import { handleCreateOrder } from "../api/checkout/create-order.js";
import { notifyOrderPaid } from "../lib/notify.mjs";
import { runCapacity } from "../lib/capacity.mjs";

// Regression for the Dec 16 2026 live $2 test order 6J367853EC595144A:
// the owner alert arrived with every field blank and no customer confirmation
// was sent, because PayPal's capture response omits description and items.

const NOW = new Date("2026-12-16T21:54:00Z"); // Wed Dec 16, Friday Dec 18 still open
const ORDER_ID = "6J367853EC595144A";
const DESCRIPTION = "Pickup Friday 2026-12-18 | Clarence Test | 5055550123 | clarence@yakinidigital.com";

function mockRes() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.json = b ? JSON.parse(b) : null; },
  };
}
function post(body) {
  return { method: "POST", headers: { host: "paradiseabq.com" }, body };
}

/** Full order as returned by GET /v2/checkout/orders/{id} before capture. */
function approvedFull() {
  return {
    id: ORDER_ID,
    status: "APPROVED",
    purchase_units: [{
      reference_id: "default",
      description: DESCRIPTION,
      custom_id: "Friday|5055550123|Clarence Test",
      amount: { currency_code: "USD", value: "2.00" },
      items: [{ name: "Sweet tea", quantity: "1", unit_amount: { currency_code: "USD", value: "2.00" } }],
    }],
  };
}

/** Minimal capture response PayPal returns by default (no description, no items). */
function minimalCapture() {
  return {
    id: ORDER_ID,
    status: "COMPLETED",
    purchase_units: [{
      reference_id: "default",
      payments: { captures: [{ id: "18V57252JX846184W", status: "COMPLETED", amount: { currency_code: "USD", value: "2.00" } }] },
    }],
    payer: { email_address: "payer@example.com" },
  };
}

function memoryStore() {
  const data = new Map();
  return {
    async readLedger(date) { const v = data.get(date); return v ? { etag: v.etag, ledger: JSON.parse(v.body) } : { etag: null, ledger: null }; },
    async writeLedger(date, ledger, etag) {
      const cur = data.get(date);
      if (etag ? !cur || cur.etag !== etag : !!cur) { const e = new Error("conflict"); e.code = "conflict"; throw e; }
      data.set(date, { etag: String(Number(cur?.etag || 0) + 1), body: JSON.stringify(ledger) });
    },
    async listPhoneOrders() { return []; },
  };
}

test("capture passes the customer, pickup day and items to notifications even when PayPal's capture response is minimal", async () => {
  const notified = [];
  const res = mockRes();
  await handleCaptureOrder(post({ orderId: ORDER_ID }), res, {
    now: () => NOW,
    capacity: runCapacity(memoryStore()),
    getPaymentOrder: async () => ({ ok: true, data: approvedFull() }),
    capturePaymentOrder: async () => ({ ok: true, status: 201, data: minimalCapture() }),
    notifyOrderPaid: async (order) => { notified.push(order); return {}; },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(notified.length, 1);
  const unit = notified[0].purchase_units[0];
  assert.equal(unit.description, DESCRIPTION);
  assert.equal(unit.items.length, 1);
  assert.equal(unit.items[0].name, "Sweet tea");
  assert.equal(unit.payments.captures[0].id, "18V57252JX846184W");
  assert.equal(res.json.pickup, DESCRIPTION);
  assert.equal(res.json.items.length, 1);
  assert.equal(res.json.total, "2.00");
});

test("owner alert has every field and the customer confirmation is sent after a minimal capture response", async () => {
  let notifiedOrder = null;
  const res = mockRes();
  await handleCaptureOrder(post({ orderId: ORDER_ID }), res, {
    now: () => NOW,
    capacity: runCapacity(memoryStore()),
    getPaymentOrder: async () => ({ ok: true, data: approvedFull() }),
    capturePaymentOrder: async () => ({ ok: true, status: 201, data: minimalCapture() }),
    notifyOrderPaid: async (order) => { notifiedOrder = order; return {}; },
  });
  const sent = [];
  const fetcher = async (_url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200 }; };
  const out = await notifyOrderPaid(notifiedOrder, {
    env: { RESEND_API_KEY: "test-key", EMAIL_FROM: "Paradise Catering ABQ <sales@paradiseabq.com>", ORDER_ALERT_EMAILS: "owner@example.com" },
    fetcher,
    log: { log() {}, error() {} },
  });
  assert.equal(out.email.customer.sent, true);
  assert.equal(out.email.owner.sent, true);
  const customer = sent.find((m) => m.to.includes("clarence@yakinidigital.com"));
  const owner = sent.find((m) => m.to.includes("owner@example.com"));
  assert.ok(customer, "customer confirmation sent to the checkout email");
  assert.ok(owner, "owner alert sent");
  for (const body of [owner.text, owner.html]) {
    assert.match(body, /Clarence Test/);
    assert.match(body, /5055550123/);
    assert.match(body, /clarence@yakinidigital\.com/);
    assert.match(body, /Friday, December 18, 2026/);
    assert.match(body, /Sweet tea/);
    assert.match(body, /\$2\.00/);
  }
  assert.match(owner.subject, /Clarence Test/);
  assert.match(customer.text, /Sweet tea/);
  assert.match(customer.text, /Friday, December 18, 2026/);
});

test("create-order refuses to start checkout without a valid email", async () => {
  let created = 0;
  const capacity = runCapacity(memoryStore());
  for (const email of [undefined, "", "   ", "not-an-email"]) {
    const res = mockRes();
    await handleCreateOrder(post({
      items: [{ id: "sweet-tea", qty: 1 }],
      pickupDay: "friday",
      customer: { name: "Clarence Test", phone: "5055550123", ...(email === undefined ? {} : { email }) },
    }), res, {
      now: () => NOW,
      capacity,
      createPaymentOrder: async () => { created += 1; return { ok: true, data: { id: "X", status: "CREATED" } }; },
    });
    assert.equal(res.statusCode, 400, "email " + JSON.stringify(email));
    assert.match(res.json.message, /email/i);
  }
  assert.equal(created, 0);
});
