import test from "node:test";
import assert from "node:assert/strict";
import { notifyOrderPaid, orderRecord, customerEmail, ownerAlert, ownerAlertShortText, ownerRecipients } from "../lib/notify.mjs";

const captured = {
  id: "5O190127TN364715T",
  status: "COMPLETED",
  purchase_units: [
    {
      description: "Pickup Saturday 2026-12-19 | Ada Lovelace | (505) 555-0100 | ada@example.com",
      amount: { currency_code: "USD", value: "31.00" },
      items: [
        { name: "Bayou Stuffed Chicken", quantity: "1", description: "Drink: Sweet tea, Side: Red beans and rice, Mini dessert: Peach Cobbler Cheesecake Pudding", unit_amount: { currency_code: "USD", value: "25.00" } },
        { name: "Jerk Chicken Bowl", quantity: "1", description: "Base: Rice", unit_amount: { currency_code: "USD", value: "15.00" } },
      ],
      payments: { captures: [{ id: "3C679366HH908993F", amount: { currency_code: "USD", value: "40.00" } }] },
    },
  ],
};

const quiet = { log() {}, error() {} };

test("order record reads customer, pickup day, items and PayPal ids from the captured order", () => {
  const rec = orderRecord(captured);
  assert.equal(rec.name, "Ada Lovelace");
  assert.equal(rec.phone, "(505) 555-0100");
  assert.equal(rec.email, "ada@example.com");
  assert.equal(rec.pickupDayText, "Saturday, December 19, 2026");
  assert.equal(rec.items.length, 2);
  assert.equal(rec.total, "40.00");
  assert.equal(rec.orderId, "5O190127TN364715T");
  assert.equal(rec.captureId, "3C679366HH908993F");
});

test("customer confirmation is branded and lists items, choices, total, pickup and phone, with no vendor names", () => {
  const mail = customerEmail(orderRecord(captured));
  for (const part of [mail.subject, mail.text, mail.html]) assert.match(part, /Paradise Catering ABQ/);
  for (const part of [mail.text, mail.html]) {
    assert.match(part, /Bayou Stuffed Chicken/);
    assert.match(part, /Drink: Sweet tea/);
    assert.match(part, /Mini dessert: Peach Cobbler Cheesecake Pudding/);
    assert.match(part, /Jerk Chicken Bowl/);
    assert.match(part, /\$40\.00/);
    assert.match(part, /Saturday, December 19, 2026/);
    assert.match(part, /3:00–5:00 PM at 900 Valencia Dr SE, Albuquerque/);
    assert.match(part, /\(505\) 895-9558/);
    assert.doesNotMatch(part, /resend|paypal|chixn|golden ember/i);
  }
});

test("owner alert is built to cook from: name, phone, pickup day, items, choices, total, PayPal ids", () => {
  const rec = orderRecord(captured);
  const mail = ownerAlert(rec);
  for (const part of [mail.text, mail.html]) {
    assert.match(part, /Ada Lovelace/);
    assert.match(part, /\(505\) 555-0100/);
    assert.match(part, /Saturday, December 19, 2026/);
    assert.match(part, /Drink: Sweet tea, Side: Red beans and rice/);
    assert.match(part, /\$40\.00/);
    assert.match(part, /5O190127TN364715T/);
    assert.match(part, /3C679366HH908993F/);
  }
  assert.match(ownerAlertShortText(rec), /Ada Lovelace.*pickup Saturday/);
});

test("notifications email the customer and the owner addresses from ORDER_ALERT_EMAILS", async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization }); return { ok: true, status: 200 }; };
  const env = { RESEND_API_KEY: "test-key", EMAIL_FROM: "Paradise Catering ABQ <orders@example.com>", ORDER_ALERT_EMAILS: "owner1@example.com, owner2@example.com" };
  const res = await notifyOrderPaid(captured, { env, fetcher, log: quiet });
  assert.equal(res.email.customer.sent, true);
  assert.equal(res.email.owner.sent, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body.to, ["ada@example.com"]);
  assert.deepEqual(calls[1].body.to, ["owner1@example.com", "owner2@example.com"]);
  assert.equal(calls[1].body.reply_to, "ada@example.com");
  assert.deepEqual(ownerRecipients({ ORDER_ALERT_EMAILS: "bad, x@example.com" }), ["x@example.com"]);
});

test("missing email settings or a failing email service never throws", async () => {
  const none = await notifyOrderPaid(captured, { env: {}, fetcher: async () => { throw new Error("should not be called"); }, log: quiet });
  assert.equal(none.email.customer.reason, "email_not_configured");
  const noOwner = await notifyOrderPaid(captured, { env: { RESEND_API_KEY: "k", EMAIL_FROM: "a@example.com" }, fetcher: async () => ({ ok: true, status: 200 }), log: quiet });
  assert.equal(noOwner.email.customer.sent, true);
  assert.equal(noOwner.email.owner.reason, "no_owner_recipients");
  const failing = await notifyOrderPaid(captured, { env: { RESEND_API_KEY: "k", EMAIL_FROM: "a@example.com", ORDER_ALERT_EMAILS: "o@example.com" }, fetcher: async () => { throw new Error("network"); }, log: quiet });
  assert.equal(failing.email.customer.sent, false);
  assert.equal(failing.email.owner.sent, false);
  const broken = await notifyOrderPaid(null, { env: {}, fetcher: async () => ({ ok: true }), log: quiet });
  assert.ok(broken);
});
