import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  orderingWindow,
  pickupDateClosed,
  assertPickupDayOpen,
  assertOrderingOpen,
} from "../lib/pricing.mjs";
import { checkoutNow, testSoldOutDays, isTestSoldOutDate } from "../lib/checkout-clock.mjs";
import { runCapacity } from "../lib/capacity.mjs";
import { handleCreateOrder } from "../api/checkout/create-order.js";
import { handleCaptureOrder } from "../api/checkout/capture-order.js";
import { handleConfig } from "../api/checkout/config.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// Weekend of Fri Dec 18, Sat Dec 19, Sun Dec 20 2026 (MST, UTC-7).
const TUE = "2026-12-15T20:00:00Z";
const THU_459 = "2026-12-17T23:59:00Z";
const THU_500 = "2026-12-18T00:00:00Z";
const FRI_459 = "2026-12-18T23:59:00Z";
const FRI_500 = "2026-12-19T00:00:00Z";
const SAT_459 = "2026-12-19T23:59:00Z";
const SAT_500 = "2026-12-20T00:00:00Z";

function closedAt(iso) {
  return orderingWindow(new Date(iso)).closed;
}

test("each pickup day closes at 5:00 PM MT the day before (winter, MST)", () => {
  assert.deepEqual(closedAt(TUE), { friday: false, saturday: false, sunday: false });
  assert.deepEqual(closedAt(THU_459), { friday: false, saturday: false, sunday: false });
  assert.deepEqual(closedAt(THU_500), { friday: true, saturday: false, sunday: false });
  assert.deepEqual(closedAt(FRI_459), { friday: true, saturday: false, sunday: false });
  assert.deepEqual(closedAt(FRI_500), { friday: true, saturday: true, sunday: false });
  assert.deepEqual(closedAt(SAT_459), { friday: true, saturday: true, sunday: false });
  const w = orderingWindow(new Date(SAT_459));
  assert.deepEqual(w.dates, { friday: "2026-12-18", saturday: "2026-12-19", sunday: "2026-12-20" });
});

test("after Saturday 6:00 PM MT the window moves to the next weekend, with every day open", () => {
  // Soul Food Sunday closes Saturday 6:00 PM MT (Clarence, Dec 17 2026): at Saturday 5:00 PM this weekend still shows.
  const at5 = orderingWindow(new Date(SAT_500));
  assert.deepEqual(at5.dates, { friday: "2026-12-18", saturday: "2026-12-19", sunday: "2026-12-20" });
  assert.deepEqual(at5.closed, { friday: true, saturday: true, sunday: false });
  const w = orderingWindow(new Date("2026-12-20T01:00:00Z")); // Sat Dec 19 6:00 PM MST
  assert.deepEqual(w.dates, { friday: "2026-12-25", saturday: "2026-12-26", sunday: "2026-12-27" });
  assert.deepEqual(w.closed, { friday: false, saturday: false, sunday: false });
  const sun = orderingWindow(new Date("2026-12-20T20:00:00Z"));
  assert.equal(sun.dates.friday, "2026-12-25");
  const nextThu = orderingWindow(new Date("2026-12-25T00:00:00Z")); // Thu Dec 24 5:00 PM MST
  assert.equal(nextThu.dates.friday, "2026-12-25");
  assert.equal(nextThu.closed.friday, true);
});

test("cutoffs follow Mountain Daylight Time in summer (MDT, UTC-6)", () => {
  // Thursday July 1 2027.
  assert.equal(orderingWindow(new Date("2027-07-01T22:59:00Z")).closed.friday, false); // 4:59 PM MDT
  assert.equal(orderingWindow(new Date("2027-07-01T23:00:00Z")).closed.friday, true); // 5:00 PM MDT
  // The same UTC clock time in winter is only 3:59 PM MST, so Friday is still open.
  assert.equal(pickupDateClosed("2026-12-18", new Date("2026-12-17T22:59:00Z")), false);
  // Friday July 2 2027 closes Saturday pickup at 5:00 PM MDT.
  assert.equal(pickupDateClosed("2027-07-03", new Date("2027-07-02T22:59:00Z")), false);
  assert.equal(pickupDateClosed("2027-07-03", new Date("2027-07-02T23:00:00Z")), true);
  // Saturday July 3 2027 closes Soul Food Sunday pickup at 6:00 PM MDT, then next weekend shows.
  assert.equal(orderingWindow(new Date("2027-07-03T22:59:00Z")).dates.sunday, "2027-07-04");
  assert.equal(orderingWindow(new Date("2027-07-03T23:00:00Z")).dates.sunday, "2027-07-04"); // Sat 5:00 PM MDT, still open
  assert.equal(pickupDateClosed("2027-07-04", new Date("2027-07-03T23:59:00Z")), false); // Sat 5:59 PM MDT
  assert.equal(pickupDateClosed("2027-07-04", new Date("2027-07-04T00:00:00Z")), true); // Sat 6:00 PM MDT
  assert.equal(orderingWindow(new Date("2027-07-03T23:59:00Z")).dates.friday, "2027-07-02");
  assert.equal(orderingWindow(new Date("2027-07-04T00:00:00Z")).dates.friday, "2027-07-09");
});

test("cutoffs stay at 5:00 PM local across the daylight saving changes", () => {
  // Spring forward: Sunday March 14 2027. Thursday March 11 is MST, Thursday March 18 is MDT.
  assert.equal(pickupDateClosed("2027-03-12", new Date("2027-03-11T23:59:00Z")), false); // Thu 4:59 PM MST
  assert.equal(pickupDateClosed("2027-03-12", new Date("2027-03-12T00:00:00Z")), true); // Thu 5:00 PM MST
  assert.equal(pickupDateClosed("2027-03-19", new Date("2027-03-18T22:59:00Z")), false); // Thu 4:59 PM MDT
  assert.equal(pickupDateClosed("2027-03-19", new Date("2027-03-18T23:00:00Z")), true); // Thu 5:00 PM MDT
  // Fall back: Sunday November 1 2026. Thursday October 29 is MDT, Thursday November 5 is MST.
  assert.equal(pickupDateClosed("2026-10-30", new Date("2026-10-29T22:59:00Z")), false); // Thu 4:59 PM MDT
  assert.equal(pickupDateClosed("2026-10-30", new Date("2026-10-29T23:00:00Z")), true); // Thu 5:00 PM MDT
  assert.equal(pickupDateClosed("2026-11-06", new Date("2026-11-05T23:59:00Z")), false); // Thu 4:59 PM MST
  assert.equal(pickupDateClosed("2026-11-06", new Date("2026-11-06T00:00:00Z")), true); // Thu 5:00 PM MST
  // Sunday of the change weekend rolls to the next weekend at Saturday 6 PM local (Soul Food Sunday).
  // Saturday March 13 2027 is still MST; clocks move forward early Sunday March 14.
  assert.equal(orderingWindow(new Date("2027-03-13T23:59:00Z")).dates.sunday, "2027-03-14"); // Sat 4:59 PM MST
  assert.equal(orderingWindow(new Date("2027-03-14T00:00:00Z")).dates.friday, "2027-03-12"); // Sat 5:00 PM MST, Sunday still open
  assert.equal(orderingWindow(new Date("2027-03-14T00:59:00Z")).dates.sunday, "2027-03-14"); // Sat 5:59 PM MST
  assert.equal(orderingWindow(new Date("2027-03-14T01:00:00Z")).dates.friday, "2027-03-19"); // Sat 6:00 PM MST
});

test("a closed pickup day is refused with its own cutoff, and an unknown date is closed", () => {
  const w = orderingWindow(new Date(FRI_500));
  assert.throws(() => assertPickupDayOpen(w, "friday"), (e) => e.code === "day_closed" && /Thursday at 5:00 PM MT/.test(e.message));
  assert.throws(() => assertPickupDayOpen(w, "saturday"), (e) => e.code === "day_closed" && /Friday at 5:00 PM MT/.test(e.message));
  assert.equal(assertPickupDayOpen(w, "sunday"), w);
  assert.equal(pickupDateClosed("", new Date(TUE)), true);
  assert.equal(assertOrderingOpen(new Date(SAT_459)).open, true);
});

test("preview test clock and sold-out overrides work only on preview deployments", () => {
  const preview = { VERCEL_ENV: "preview", PARADISE_TEST_NOW: FRI_500, PARADISE_TEST_SOLD_OUT: "saturday" };
  assert.equal(checkoutNow(preview)().toISOString(), "2026-12-19T00:00:00.000Z");
  assert.deepEqual(testSoldOutDays(preview), ["saturday"]);
  assert.deepEqual(testSoldOutDays({ VERCEL_ENV: "preview", PARADISE_TEST_SOLD_OUT: "all" }), ["friday", "saturday", "sunday"]);
  assert.equal(isTestSoldOutDate({ saturday: "2026-12-19" }, "2026-12-19", preview), true);
  for (const envName of ["production", "development", ""]) {
    const env = { ...preview, VERCEL_ENV: envName };
    assert.ok(Math.abs(checkoutNow(env)().getTime() - Date.now()) < 5000, envName);
    assert.deepEqual(testSoldOutDays(env), [], envName);
  }
  assert.ok(Math.abs(checkoutNow({ VERCEL_ENV: "preview", PARADISE_TEST_NOW: "nope" })().getTime() - Date.now()) < 5000);
});

function memoryCapacity() {
  const blobs = new Map();
  let seq = 0;
  return runCapacity({
    async readLedger(date) {
      const row = blobs.get(date);
      return row ? { etag: row.etag, ledger: JSON.parse(row.body) } : { etag: null, ledger: null };
    },
    async writeLedger(date, ledger, etag) {
      const current = blobs.get(date)?.etag ?? null;
      if (current !== etag) {
        const err = new Error("conflict");
        err.code = "conflict";
        throw err;
      }
      const next = "e" + ++seq;
      blobs.set(date, { etag: next, body: JSON.stringify(ledger) });
      return { etag: next };
    },
    async listPhoneOrders() { return []; },
  });
}

function mockRes() {
  return {
    statusCode: 0,
    setHeader() {},
    end(body) { this.body = body; this.json = JSON.parse(body); },
  };
}

function post(body) {
  return { method: "POST", headers: { host: "paradiseabq.com" }, body };
}

function orderBody(pickupDay) {
  return {
    // Sunday pickup sells Soul Food Sunday only (Dec 17 2026).
    items: pickupDay === "sunday"
      ? [{ id: "soul-food-braised-oxtails", qty: 1, choices: { side1: "mac-and-cheese", side2: "candied-yams" } }]
      : [{ id: "sweet-tea", qty: 1 }],
    pickupDay,
    customer: { name: "Ada Lovelace", phone: "5055550100", email: "ada@example.com" },
  };
}

test("create-order refuses a pickup day after its cutoff and still takes the days still open", async () => {
  let created = 0;
  const deps = (iso) => ({
    now: () => new Date(iso),
    capacity: memoryCapacity(),
    createPaymentOrder: async () => { created += 1; return { ok: true, status: 201, data: { id: "ORDER" + created, status: "CREATED" } }; },
  });
  let res = mockRes();
  await handleCreateOrder(post(orderBody("friday")), res, deps(THU_500));
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "day_closed");
  assert.match(res.json.message, /Friday pickup is closed/);
  assert.equal(created, 0);

  res = mockRes();
  await handleCreateOrder(post(orderBody("saturday")), res, deps(THU_500));
  assert.equal(res.statusCode, 200);
  assert.equal(created, 1);

  res = mockRes();
  await handleCreateOrder(post(orderBody("saturday")), res, deps(FRI_500));
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "day_closed");

  res = mockRes();
  await handleCreateOrder(post(orderBody("sunday")), res, deps(SAT_459));
  assert.equal(res.statusCode, 200);
  assert.equal(created, 2);

  res = mockRes();
  await handleCreateOrder(post(orderBody("friday")), res, deps(THU_459));
  assert.equal(res.statusCode, 200);
  assert.equal(created, 3);
});

test("capture refuses an approved order whose pickup day closed before payment, without charging", async () => {
  let captures = 0;
  const approved = (day, date) => ({
    id: "ORDERCAP1",
    status: "APPROVED",
    purchase_units: [{ description: `Pickup ${day} ${date} | Ada Lovelace | 5055550100 | ada@example.com`, amount: { value: "2.00" }, items: [] }],
  });
  const run = async (iso, day, date) => {
    const res = mockRes();
    await handleCaptureOrder(post({ orderId: "ORDERCAP1" }), res, {
      now: () => new Date(iso),
      capacity: memoryCapacity(),
      getPaymentOrder: async () => ({ ok: true, data: approved(day, date) }),
      capturePaymentOrder: async () => { captures += 1; return { ok: true, data: { ...approved(day, date), status: "COMPLETED" } }; },
      notifyOrderPaid: async () => {},
    });
    return res;
  };
  let res = await run(THU_500, "Friday", "2026-12-18");
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "day_closed");
  assert.match(res.json.message, /You have not been charged/);
  res = await run(SAT_500, "Sunday", "2026-12-20"); // Sat 5:00 PM: Soul Food Sunday still open until 6:00 PM
  assert.equal(res.statusCode, 200);
  assert.equal(captures, 1);
  res = await run("2026-12-20T01:00:00Z", "Sunday", "2026-12-20"); // Sat 6:00 PM MST
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "day_closed");
  assert.equal(captures, 1, "no capture after the Saturday 6 PM cutoff");

  res = await run(FRI_459, "Saturday", "2026-12-19");
  assert.equal(res.statusCode, 200);
  assert.equal(captures, 2);
});

test("capture of an order that is already paid still returns the confirmation after the cutoff", async () => {
  const res = mockRes();
  await handleCaptureOrder(post({ orderId: "ORDERDONE" }), res, {
    now: () => new Date(SAT_500),
    capacity: memoryCapacity(),
    getPaymentOrder: async () => ({
      ok: true,
      data: { id: "ORDERDONE", status: "COMPLETED", purchase_units: [{ description: "Pickup Sunday 2026-12-20 | Ada | 5055550100", payments: { captures: [{ amount: { value: "2.00" } }] } }] },
    }),
    capturePaymentOrder: async () => { throw new Error("must not capture again"); },
  });
  assert.equal(res.statusCode, 200);
});

test("config reports each day's closed state and the per-day cutoffs", async () => {
  const res = { statusCode: 0, setHeader() {}, end(b) { this.json = JSON.parse(b); } };
  await handleConfig({ method: "GET", headers: {} }, res, {
    now: () => new Date(FRI_500),
    credentials: () => null,
    capacity: memoryCapacity(),
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json.closed, { friday: true, saturday: true, sunday: false });
  assert.equal(res.json.cutoffs.sunday, "Saturday 6:00 PM MT");
  assert.equal(res.json.open, true);
});

test("page and cart copy no longer say all orders close Thursday", async () => {
  const files = ["site.config.mjs", "build.mjs", "assets/cart.js", "lib/pricing.mjs"];
  for (const f of files) {
    const text = await readFile(join(root, f), "utf8");
    assert.doesNotMatch(text, /Order by Thu(rsday)? 5|· Orders close Thursday|closed Thursday at 5:00 PM MST|ORDER_BY = "Thursday/i, f);
  }
  const cart = await readFile(join(root, "assets", "cart.js"), "utf8");
  assert.match(cart, /Friday orders close Thursday 5:00 PM MT, Saturday orders close Friday 5:00 PM MT, Sunday \(Soul Food Sunday\) orders close Saturday 6:00 PM MT/);
  assert.match(cart, /isClosed\(dayId\)/);
  assert.match(cart, /closed · orders closed |Closed · orders closed /);
});
