import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ORDER_CAP,
  HOLD_TTL_MS,
  soldOutMessage,
  soldOutCaptureMessage,
  CAPACITY_UNAVAILABLE_MESSAGE,
  CAPTURE_UNAVAILABLE_MESSAGE,
  longPickupLabel,
  phoneOrderCountsToward,
  countPhoneOrders,
  runCapacity,
  unavailableCapacity,
  usageCount,
} from "../lib/capacity.mjs";
import { createBlobCapacity, capacityFromEnv, ledgerPrefix } from "../lib/capacity-blob.mjs";
import { orderingWindow, buildPaymentOrder, priceCart, validateCustomer } from "../lib/pricing.mjs";
import { parseOrderDescription } from "../lib/notify.mjs";
import { handleCreateOrder } from "../api/checkout/create-order.js";
import { handleCaptureOrder } from "../api/checkout/capture-order.js";
import { handleConfig } from "../api/checkout/config.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const NOW = new Date("2026-12-15T20:00:00Z");
const FRIDAY = "2026-12-18";
const SATURDAY = "2026-12-19";
const SUNDAY = "2026-12-20";
const NEXT_FRIDAY = "2026-12-25";

function memoryStore({ phoneOrders = [], delayMs = 0 } = {}) {
  const blobs = new Map();
  let seq = 0;
  return {
    phoneOrders,
    async readLedger(date) {
      const row = blobs.get(date);
      if (!row) return { etag: null, ledger: null };
      return { etag: row.etag, ledger: JSON.parse(row.body) };
    },
    async writeLedger(date, ledger, etag) {
      const before = blobs.get(date)?.etag ?? null;
      await Promise.resolve();
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      const current = blobs.get(date)?.etag ?? null;
      if (current !== etag || before !== etag) {
        const err = new Error("conflict");
        err.code = "conflict";
        throw err;
      }
      const next = "e" + ++seq;
      blobs.set(date, { etag: next, body: JSON.stringify(ledger) });
      return { etag: next };
    },
    async listPhoneOrders() {
      return phoneOrders;
    },
    snapshot(date) {
      const row = blobs.get(date);
      return row ? JSON.parse(row.body) : null;
    },
  };
}

function fakeBlob({ delayMs = 0 } = {}) {
  const map = new Map();
  let seq = 0;
  return {
    map,
    async get(pathname) {
      await Promise.resolve();
      const cur = map.get(pathname);
      if (!cur) return null;
      return { statusCode: 200, stream: new Blob([cur.body]).stream(), blob: { etag: cur.etag, pathname } };
    },
    async put(pathname, body, opts) {
      const before = map.get(pathname)?.etag ?? null;
      await Promise.resolve();
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      const cur = map.get(pathname);
      const current = cur?.etag ?? null;
      if (opts.ifMatch) {
        if (!cur || cur.etag !== opts.ifMatch || before !== opts.ifMatch) {
          const err = new Error("Precondition failed: ETag mismatch.");
          err.name = "BlobPreconditionFailedError";
          throw err;
        }
      } else if (opts.allowOverwrite === false && (cur || before)) {
        const err = new Error("The blob already exists");
        err.status = 409;
        throw err;
      }
      const etag = "e" + ++seq;
      map.set(pathname, { etag, body: String(body) });
      return { etag, pathname };
    },
    async list({ prefix, cursor, limit }) {
      const all = [...map.keys()].filter((key) => key.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const size = limit || 1000;
      const slice = all.slice(start, start + size);
      return {
        blobs: slice.map((pathname) => ({ pathname })),
        hasMore: start + slice.length < all.length,
        cursor: String(start + slice.length),
      };
    },
  };
}

function phone(overrides = {}) {
  return {
    id: "1216-1001",
    status: "unpaid",
    source: "phone",
    pickupDay: "Friday",
    pickupDate: "Friday, December 18",
    forNextWeekend: true,
    lines: [{ quantity: 4, item: "Bayou Stuffed Chicken" }],
    ...overrides,
  };
}

function mockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(key, value) { this.headers[key] = value; },
    end(body) { this.body = body; this.json = JSON.parse(body); },
  };
}

function orderBody(pickupDay = "friday", qty = 1) {
  return {
    items: [{ id: "sweet-tea", qty }],
    pickupDay,
    customer: { name: "Ada Lovelace", phone: "5055550100", email: "ada@example.com" },
  };
}

function post(body) {
  return { method: "POST", headers: { host: "paradiseabq.com" }, body };
}

function approvedOrder(id, date = FRIDAY, day = "Friday") {
  return {
    id,
    status: "APPROVED",
    purchase_units: [{
      description: `Pickup ${day} ${date} | Ada Lovelace | 5055550100 | ada@example.com`,
      amount: { currency_code: "USD", value: "2.00" },
      items: [{ name: "Sweet tea", quantity: "1" }],
    }],
  };
}

function completedOrder(id, date = FRIDAY, day = "Friday") {
  const order = approvedOrder(id, date, day);
  order.status = "COMPLETED";
  order.purchase_units[0].payments = { captures: [{ id: "CAP" + id, amount: { currency_code: "USD", value: "2.00" } }] };
  return order;
}

async function fillPaid(cap, date, n, now = NOW) {
  for (let i = 0; i < n; i++) {
    const claim = await cap.claimPaid({ date, orderId: "PAID" + String(i).padStart(4, "0"), now });
    assert.equal(claim.ok, true, "fill " + i);
  }
}

test("the cap is 30 orders and sold-out copy names the day and the phone number", () => {
  assert.equal(ORDER_CAP, 30);
  const message = soldOutMessage("Friday");
  assert.equal(message, "Friday is sold out. Please choose another pickup day or call (505) 895-9558.");
  assert.match(soldOutCaptureMessage("Saturday"), /You have not been charged/);
  for (const text of [message, soldOutCaptureMessage("Sunday"), CAPACITY_UNAVAILABLE_MESSAGE, CAPTURE_UNAVAILABLE_MESSAGE]) {
    assert.doesNotMatch(text, /vercel|supabase|paypal|blob|stripe/i);
  }
});

test("phone orders count by the pickup date, not the weekday, and skip test and canceled", () => {
  assert.equal(longPickupLabel(FRIDAY), "Friday, December 18");
  assert.equal(longPickupLabel(SATURDAY), "Saturday, December 19");
  assert.equal(phoneOrderCountsToward(phone(), FRIDAY), true);
  assert.equal(phoneOrderCountsToward(phone({ pickupDate: "Friday, December 18, 2026" }), FRIDAY), true);
  assert.equal(phoneOrderCountsToward(phone({ pickupDate: FRIDAY }), FRIDAY), true);
  assert.equal(phoneOrderCountsToward(phone({ status: "paid" }), FRIDAY), true);
  assert.equal(phoneOrderCountsToward(phone({ status: "picked-up" }), FRIDAY), true);
  assert.equal(phoneOrderCountsToward(phone({ status: "test" }), FRIDAY), false);
  assert.equal(phoneOrderCountsToward(phone({ source: "test", status: "unpaid" }), FRIDAY), false);
  assert.equal(phoneOrderCountsToward(phone({ status: "canceled" }), FRIDAY), false);
  assert.equal(phoneOrderCountsToward(phone({ status: "cancelled" }), FRIDAY), false);
  assert.equal(phoneOrderCountsToward(phone({ pickupDate: "Saturday, December 19", forNextWeekend: true }), FRIDAY), false);
  assert.equal(phoneOrderCountsToward(phone({ pickupDate: "Friday, December 18, 2025" }), FRIDAY), false);
  assert.equal(phoneOrderCountsToward(phone({ pickupDay: "Friday", pickupDate: "" }), FRIDAY), false);
  const orders = [phone({ id: "a" }), phone({ id: "a" }), phone({ id: "b", lines: [{ quantity: 12 }] })];
  assert.equal(countPhoneOrders(orders, FRIDAY), 2);
});

test("a full pickup date refuses a new hold, and the next weekend is a different key", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP);
  const refused = await cap.placeHold({ date: FRIDAY, now: NOW });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "sold_out");
  assert.equal(store.snapshot(FRIDAY).paid.length, ORDER_CAP);

  const next = orderingWindow(new Date("2026-12-22T20:00:00Z"));
  assert.equal(next.dates.friday, NEXT_FRIDAY);
  assert.notEqual(next.dates.friday, orderingWindow(NOW).dates.friday);
  const fresh = await cap.placeHold({ date: next.dates.friday, now: new Date("2026-12-22T20:00:00Z") });
  assert.equal(fresh.ok, true);
  assert.equal(store.snapshot(NEXT_FRIDAY).holds.length, 1);
  assert.equal(store.snapshot(FRIDAY).paid.length, ORDER_CAP);
});

test("expired holds stop counting so an abandoned checkout does not block the day", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  for (let i = 0; i < ORDER_CAP; i++) {
    const hold = await cap.placeHold({ date: SATURDAY, now: NOW });
    assert.equal(hold.ok, true);
  }
  const blocked = await cap.placeHold({ date: SATURDAY, now: NOW });
  assert.equal(blocked.reason, "sold_out");
  const later = new Date(NOW.getTime() + HOLD_TTL_MS);
  const opened = await cap.placeHold({ date: SATURDAY, now: later });
  assert.equal(opened.ok, true);
  const ledger = store.snapshot(SATURDAY);
  assert.equal(ledger.holds.length, 1);
  assert.equal(usageCount(ledger, 0, later), 1);
});

test("concurrent claims cannot take more than 30 slots", async () => {
  const store = memoryStore({ delayMs: 1 });
  const cap = runCapacity(store);
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => cap.claimPaid({
    date: SUNDAY,
    orderId: "RACE" + String(i).padStart(4, "0"),
    now: NOW,
  })));
  const ok = results.filter((r) => r.ok);
  const sold = results.filter((r) => r.reason === "sold_out");
  assert.equal(ok.length, ORDER_CAP);
  assert.equal(sold.length, 10);
  assert.equal(results.filter((r) => !r.ok && r.reason !== "sold_out").length, 0);
  const paid = store.snapshot(SUNDAY).paid;
  assert.equal(paid.length, ORDER_CAP);
  assert.equal(new Set(paid).size, ORDER_CAP);
});

test("two claims at 29 leave exactly one success", async () => {
  const store = memoryStore({ delayMs: 2 });
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP - 1);
  const [a, b] = await Promise.all([
    cap.claimPaid({ date: FRIDAY, orderId: "LAST0001", now: NOW }),
    cap.claimPaid({ date: FRIDAY, orderId: "LAST0002", now: NOW }),
  ]);
  const wins = [a, b].filter((r) => r.ok);
  assert.equal(wins.length, 1);
  assert.equal(store.snapshot(FRIDAY).paid.length, ORDER_CAP);
});

test("a retried write does not record the same hold twice", async () => {
  const store = memoryStore();
  const original = store.writeLedger.bind(store);
  let writes = 0;
  store.writeLedger = async (date, ledger, etag) => {
    writes += 1;
    if (writes === 1) {
      const err = new Error("conflict");
      err.code = "conflict";
      throw err;
    }
    return original(date, ledger, etag);
  };
  const cap = runCapacity(store);
  const hold = await cap.placeHold({ date: FRIDAY, now: NOW });
  assert.equal(hold.ok, true);
  assert.equal(store.snapshot(FRIDAY).holds.length, 1);
});

test("confirmed phone orders for that date fill the cap; test orders do not", async () => {
  const confirmed = Array.from({ length: ORDER_CAP }, (_, i) => phone({ id: "p" + i, status: i % 2 ? "paid" : "unpaid" }));
  const tests = Array.from({ length: ORDER_CAP }, (_, i) => phone({ id: "t" + i, source: "test", status: "unpaid" }));
  const full = runCapacity(memoryStore({ phoneOrders: confirmed }));
  assert.equal((await full.placeHold({ date: FRIDAY, now: NOW })).reason, "sold_out");
  const ignored = runCapacity(memoryStore({ phoneOrders: tests }));
  assert.equal((await ignored.placeHold({ date: FRIDAY, now: NOW })).ok, true);
  const otherDay = runCapacity(memoryStore({ phoneOrders: confirmed.map((o) => ({ ...o, pickupDate: "Saturday, December 19" })) }));
  assert.equal((await otherDay.placeHold({ date: FRIDAY, now: NOW })).ok, true);
  assert.equal((await otherDay.placeHold({ date: SATURDAY, now: NOW })).reason, "sold_out");
});

test("an active hold converts to a paid slot at the cap, and a failed capture gives the slot back", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP - 1);
  const hold = await cap.placeHold({ date: FRIDAY, now: NOW });
  assert.equal(hold.ok, true);
  await cap.attachHold({ date: FRIDAY, holdId: hold.holdId, orderId: "HELD000001", now: NOW });
  assert.equal((await cap.placeHold({ date: FRIDAY, now: NOW })).reason, "sold_out");
  const claim = await cap.claimPaid({ date: FRIDAY, orderId: "HELD000001", now: NOW });
  assert.equal(claim.ok, true);
  assert.equal(store.snapshot(FRIDAY).paid.includes("HELD000001"), true);
  assert.equal(store.snapshot(FRIDAY).holds.length, 0);
  await cap.releasePaid({ date: FRIDAY, orderId: "HELD000001", now: NOW });
  assert.equal(store.snapshot(FRIDAY).paid.includes("HELD000001"), false);
  const again = await cap.claimPaid({ date: FRIDAY, orderId: "NEXT000001", now: NOW });
  assert.equal(again.ok, true);
});

test("blob ledger keys are the pickup date and compare-and-swap stays at 30", async () => {
  const client = fakeBlob({ delayMs: 1 });
  client.map.set("orders/bad.json", { etag: "bad", body: "not-json" });
  client.map.set("orders/phone.json", { etag: "ph", body: JSON.stringify(phone({ id: "phone-1", pickupDate: "Sunday, December 20" })) });
  const cap = createBlobCapacity(client, { token: "test-token", prefix: "capacity/", pageSize: 1 });
  const flags = await cap.soldOutFlags({ friday: FRIDAY, saturday: SATURDAY, sunday: SUNDAY }, NOW);
  assert.equal(flags.ok, true);
  assert.deepEqual(flags.soldOut, { friday: false, saturday: false, sunday: false });

  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => cap.claimPaid({
    date: FRIDAY,
    orderId: "BLOB" + String(i).padStart(4, "0"),
    now: NOW,
  })));
  assert.equal(results.filter((r) => r.ok).length, ORDER_CAP);
  assert.equal(results.filter((r) => r.reason === "sold_out").length, 10);
  const raw = client.map.get("capacity/" + FRIDAY + ".json");
  assert.ok(raw);
  assert.equal(JSON.parse(raw.body).paid.length, ORDER_CAP);
  assert.equal(client.map.has("capacity/friday.json"), false);
  assert.equal([...client.map.keys()].some((key) => key.startsWith("orders/") && key !== "orders/bad.json" && key !== "orders/phone.json"), false);

  const shared = fakeBlob();
  const preview = createBlobCapacity(shared, { token: "test-token", prefix: "capacity-preview/" });
  const previewHold = await preview.placeHold({ date: FRIDAY, now: NOW });
  assert.equal(previewHold.ok, true);
  assert.equal(shared.map.has("capacity-preview/" + FRIDAY + ".json"), true);
  assert.equal(shared.map.has("capacity/" + FRIDAY + ".json"), false);
});

test("ledger prefixes keep preview writes off the production count", () => {
  assert.equal(ledgerPrefix({ VERCEL_ENV: "production" }), "capacity/");
  assert.equal(ledgerPrefix({ VERCEL_ENV: "preview" }), "capacity-preview/");
  assert.equal(ledgerPrefix({ VERCEL_ENV: "development" }), "capacity-development/");
  assert.equal(ledgerPrefix({}), "capacity-development/");
});

test("checkout fails closed when the order store is not configured", async () => {
  const cap = await capacityFromEnv({});
  const flags = await cap.soldOutFlags({ friday: FRIDAY, saturday: SATURDAY, sunday: SUNDAY }, NOW);
  assert.equal(flags.ok, false);
  let paypalCalls = 0;
  const res = mockRes();
  await handleCreateOrder(post(orderBody()), res, {
    now: () => NOW,
    capacity: unavailableCapacity(),
    createPaymentOrder: async () => { paypalCalls += 1; return { ok: true, data: { id: "SHOULDNOT", status: "CREATED" } }; },
  });
  assert.equal(paypalCalls, 0);
  assert.equal(res.statusCode, 503);
  assert.equal(res.json.message, CAPACITY_UNAVAILABLE_MESSAGE);
  assert.equal(res.json.error, "capacity_unavailable");
});

test("create-order refuses a sold-out day before creating a payment order", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP);
  let paypalCalls = 0;
  const res = mockRes();
  await handleCreateOrder(post(orderBody("friday", 10)), res, {
    now: () => NOW,
    capacity: cap,
    createPaymentOrder: async () => { paypalCalls += 1; throw new Error("payment must not be called"); },
  });
  assert.equal(paypalCalls, 0);
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "sold_out");
  assert.equal(res.json.message, soldOutMessage("Friday"));
  assert.equal(store.snapshot(FRIDAY).holds.length, 0);
});

test("create-order stores the pickup date on the payment order and one hold per order", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  let sent = null;
  const res = mockRes();
  await handleCreateOrder(post(orderBody("saturday", 10)), res, {
    now: () => NOW,
    capacity: cap,
    createPaymentOrder: async (order) => {
      sent = order;
      return { ok: true, data: { id: "TEA0000001", status: "CREATED" } };
    },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.id, "TEA0000001");
  assert.match(sent.purchase_units[0].description, /Pickup Saturday 2026-12-19/);
  assert.equal(sent.purchase_units[0].items[0].quantity, "10");
  const ledger = store.snapshot(SATURDAY);
  assert.equal(ledger.holds.length, 1);
  assert.equal(ledger.holds[0].orderId, "TEA0000001");
  assert.equal(JSON.stringify(ledger).includes("Ada"), false);
  const who = parseOrderDescription(sent.purchase_units[0].description);
  assert.equal(who.pickupDate, SATURDAY);
});

test("a long customer record still keeps the pickup date for capture", () => {
  const customer = validateCustomer({
    customer: { name: "A".repeat(80), phone: "5055550100", email: "a".repeat(40) + "@example.com" },
    pickupDay: "friday",
  });
  const order = buildPaymentOrder(priceCart(orderBody()), customer, orderingWindow(NOW));
  assert.equal(parseOrderDescription(order.purchase_units[0].description).pickupDate, FRIDAY);
});

test("invalid carts do not take a slot", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  let paypalCalls = 0;
  const res = mockRes();
  const body = orderBody();
  body.customer.phone = "5";
  await handleCreateOrder(post(body), res, {
    now: () => NOW,
    capacity: cap,
    createPaymentOrder: async () => { paypalCalls += 1; return { ok: true, data: { id: "NOPE000001", status: "CREATED" } }; },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(paypalCalls, 0);
  assert.equal(store.snapshot(FRIDAY), null);
});

test("concurrent create-order calls cannot start more than 30 payments", async () => {
  const store = memoryStore({ delayMs: 1 });
  const cap = runCapacity(store);
  let paypalCalls = 0;
  const responses = await Promise.all(Array.from({ length: 40 }, async (_, i) => {
    const res = mockRes();
    await handleCreateOrder(post(orderBody("friday")), res, {
      now: () => NOW,
      capacity: cap,
      createPaymentOrder: async () => {
        paypalCalls += 1;
        return { ok: true, data: { id: "CR" + String(i).padStart(6, "0"), status: "CREATED" } };
      },
    });
    return res;
  }));
  const created = responses.filter((r) => r.statusCode === 200);
  const sold = responses.filter((r) => r.statusCode === 409);
  assert.equal(created.length, ORDER_CAP);
  assert.equal(sold.length, 10);
  assert.equal(paypalCalls, ORDER_CAP);
  assert.equal(store.snapshot(FRIDAY).holds.length, ORDER_CAP);
  for (const res of sold) assert.equal(res.json.message, soldOutMessage("Friday"));
});

test("capture refuses a full day before charging and releases the slot if capture fails", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP);
  let captures = 0;
  const full = mockRes();
  await handleCaptureOrder(post({ orderId: "FULL000001" }), full, {
    now: () => NOW,
    capacity: cap,
    getPaymentOrder: async () => ({ ok: true, data: approvedOrder("FULL000001") }),
    capturePaymentOrder: async () => { captures += 1; throw new Error("must not capture"); },
  });
  assert.equal(captures, 0);
  assert.equal(full.statusCode, 409);
  assert.equal(full.json.message, soldOutCaptureMessage("Friday"));
  assert.equal(store.snapshot(FRIDAY).paid.includes("FULL000001"), false);

  const openStore = memoryStore();
  const openCap = runCapacity(openStore);
  let failedCaptures = 0;
  const failed = mockRes();
  await handleCaptureOrder(post({ orderId: "FAIL000001" }), failed, {
    now: () => NOW,
    capacity: openCap,
    getPaymentOrder: async () => ({ ok: true, data: approvedOrder("FAIL000001") }),
    capturePaymentOrder: async () => {
      failedCaptures += 1;
      return { ok: false, status: 422, data: { name: "UNPROCESSABLE_ENTITY" } };
    },
  });
  assert.equal(failedCaptures, 1);
  assert.equal(failed.statusCode, 402);
  assert.match(failed.json.message, /have not been charged/);
  assert.equal(openStore.snapshot(FRIDAY).paid.includes("FAIL000001"), false);
  const retry = await openCap.claimPaid({ date: FRIDAY, orderId: "FAIL000002", now: NOW });
  assert.equal(retry.ok, true);
});

test("capture claims the held slot before charging, and does not charge a day that filled later", async () => {
  const store = memoryStore({ delayMs: 1 });
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP - 1);
  const mine = await cap.placeHold({ date: FRIDAY, now: NOW });
  await cap.attachHold({ date: FRIDAY, holdId: mine.holdId, orderId: "HELD000009", now: NOW });
  let captures = 0;
  const [kept, lost] = await Promise.all([
    (async () => {
      const res = mockRes();
      await handleCaptureOrder(post({ orderId: "HELD000009" }), res, {
        now: () => NOW,
        capacity: cap,
        getPaymentOrder: async () => ({ ok: true, data: approvedOrder("HELD000009") }),
        capturePaymentOrder: async () => {
          captures += 1;
          return { ok: true, data: completedOrder("HELD000009") };
        },
        notifyOrderPaid: async () => ({}),
      });
      return res;
    })(),
    (async () => {
      const res = mockRes();
      await handleCaptureOrder(post({ orderId: "LATE000009" }), res, {
        now: () => NOW,
        capacity: cap,
        getPaymentOrder: async () => ({ ok: true, data: approvedOrder("LATE000009") }),
        capturePaymentOrder: async () => {
          captures += 1;
          return { ok: true, data: completedOrder("LATE000009") };
        },
        notifyOrderPaid: async () => ({}),
      });
      return res;
    })(),
  ]);
  const statuses = [kept.statusCode, lost.statusCode].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(captures, 1);
  assert.equal(store.snapshot(FRIDAY).paid.length, ORDER_CAP);
  assert.equal(store.snapshot(FRIDAY).paid.includes("HELD000009"), true);
  assert.equal(store.snapshot(FRIDAY).paid.includes("LATE000009"), false);
});

test("capture reads the stored pickup date, so a later weekend is not charged for an earlier full day", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP);
  let captured = null;
  const res = mockRes();
  await handleCaptureOrder(post({ orderId: "NEXT000009" }), res, {
    now: () => new Date("2026-12-22T20:00:00Z"),
    capacity: cap,
    getPaymentOrder: async () => ({ ok: true, data: approvedOrder("NEXT000009", NEXT_FRIDAY, "Friday") }),
    capturePaymentOrder: async (id) => {
      captured = id;
      return { ok: true, data: completedOrder(id, NEXT_FRIDAY, "Friday") };
    },
    notifyOrderPaid: async () => ({}),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(captured, "NEXT000009");
  assert.equal(store.snapshot(FRIDAY).paid.length, ORDER_CAP);
  assert.deepEqual(store.snapshot(NEXT_FRIDAY).paid, ["NEXT000009"]);
});

test("capture does not charge when the pickup date cannot be recovered", async () => {
  const cap = runCapacity(memoryStore());
  let captures = 0;
  const res = mockRes();
  await handleCaptureOrder(post({ orderId: "NODATE0001" }), res, {
    now: () => NOW,
    capacity: cap,
    getPaymentOrder: async () => ({
      ok: true,
      data: { id: "NODATE0001", status: "APPROVED", purchase_units: [{ description: "Pickup Friday | Ada | 5055550100" }] },
    }),
    capturePaymentOrder: async () => { captures += 1; throw new Error("must not capture"); },
  });
  assert.equal(captures, 0);
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.message, CAPTURE_UNAVAILABLE_MESSAGE);
});

test("an already completed payment is not captured again", async () => {
  const store = memoryStore();
  const cap = runCapacity(store);
  let captures = 0;
  const res = mockRes();
  await handleCaptureOrder(post({ orderId: "DONE000001" }), res, {
    now: () => NOW,
    capacity: cap,
    getPaymentOrder: async () => ({ ok: true, data: completedOrder("DONE000001") }),
    capturePaymentOrder: async () => { captures += 1; throw new Error("must not capture"); },
    notifyOrderPaid: async () => { throw new Error("must not email again"); },
  });
  assert.equal(captures, 0);
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.status, "COMPLETED");
  assert.deepEqual(store.snapshot(FRIDAY).paid, ["DONE000001"]);
});

test("config reports sold-out pickup dates and pauses when the count cannot be read", async () => {
  const confirmed = Array.from({ length: ORDER_CAP }, (_, i) => phone({
    id: "sun" + i,
    status: "picked-up",
    pickupDate: "Sunday, December 20",
    pickupDay: "Sunday",
  }));
  const store = memoryStore({ phoneOrders: confirmed });
  const cap = runCapacity(store);
  await fillPaid(cap, FRIDAY, ORDER_CAP);
  const res = mockRes();
  await handleConfig({ method: "GET", headers: { host: "paradiseabq.com" } }, res, {
    now: () => NOW,
    capacity: cap,
    credentials: () => null,
    paypalEnv: () => "sandbox",
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.capacityAvailable, true);
  assert.equal(res.json.soldOut.friday, true);
  assert.equal(res.json.soldOut.saturday, false);
  assert.equal(res.json.soldOut.sunday, true);
  assert.equal(res.json.dates.friday, FRIDAY);
  assert.equal(res.json.open, true);

  const paused = mockRes();
  await handleConfig({ method: "GET", headers: { host: "paradiseabq.com" } }, paused, {
    now: () => NOW,
    capacity: unavailableCapacity(),
    credentials: () => ({ id: "public" }),
    paypalEnv: () => "sandbox",
  });
  assert.equal(paused.json.capacityAvailable, false);
  assert.equal(paused.json.available, true);

  const broken = runCapacity({
    async readLedger() { throw new Error("store down"); },
    async writeLedger() { throw new Error("store down"); },
    async listPhoneOrders() { throw new Error("store down"); },
  });
  const down = mockRes();
  await handleConfig({ method: "GET", headers: { host: "paradiseabq.com" } }, down, {
    now: () => NOW,
    capacity: broken,
    credentials: () => null,
    paypalEnv: () => "sandbox",
  });
  assert.equal(down.json.capacityAvailable, false);
});

test("the cart marks sold-out days and will not check out on one", async () => {
  const cart = await readFile(join(root, "assets", "cart.js"), "utf8");
  assert.match(cart, /Sold out/);
  assert.match(cart, /disabled/);
  assert.match(cart, /capacityAvailable === false/);
  assert.match(cart, /is sold out\. Please choose another pickup day or call " \+ PHONE_DISPLAY \+ "\./);
  assert.match(cart, /PHONE_DISPLAY = "\(505\) 895-9558"/);
  assert.match(cart, /Friday, Saturday and Sunday are sold out for this weekend/);
  assert.doesNotMatch(cart, /supabase|vercel blob|BLOB_/i);
});
