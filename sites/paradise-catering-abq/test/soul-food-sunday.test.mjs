import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  priceCart,
  assertCartMatchesPickupDay,
  orderingWindow,
  pickupDateClosed,
  pickupDayClosedMessage,
  SOUL_FOOD_SUNDAY_CUTOFF,
  buildPaymentOrder,
} from "../lib/pricing.mjs";
import { handleCreateOrder } from "../api/checkout/create-order.js";
import { handleConfig } from "../api/checkout/config.js";
import { runCapacity } from "../lib/capacity.mjs";
import { renderPage } from "../build.mjs";
import * as cfg from "../site.config.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// Weekend of Fri Dec 18, Sat Dec 19, Sun Dec 20 2026 (MST, UTC-7).
const TUE = "2026-12-15T20:00:00Z";
const THU_500 = "2026-12-18T00:00:00Z";
const SAT_559 = "2026-12-20T00:59:00Z";
const SAT_600 = "2026-12-20T01:00:00Z";

const oxtails = (choices = { side1: "mac-and-cheese", side2: "smoked-collards" }, qty = 1) => ({ id: "soul-food-braised-oxtails", qty, choices });
const wings = (choices = { side1: "candied-yams", side2: "candied-yams" }, qty = 1) => ({ id: "soul-food-smothered-turkey-wings", qty, choices });
const customer = { name: "Ada Lovelace", phone: "5055550100", email: "ada@example.com" };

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
  return { statusCode: 0, setHeader() {}, end(body) { this.body = body; this.json = JSON.parse(body); } };
}
const post = (body) => ({ method: "POST", headers: { host: "paradiseabq.com" }, body });

async function create(body, iso, capacity = memoryCapacity()) {
  let created = 0;
  const res = mockRes();
  await handleCreateOrder(post(body), res, {
    now: () => new Date(iso),
    capacity,
    createPaymentOrder: async (order) => { created += 1; res.paymentOrder = order; return { ok: true, status: 201, data: { id: "ORDER" + created, status: "CREATED" } }; },
  });
  res.created = created;
  return res;
}

test("Soul Food Sunday cutoff is one named constant: Saturday 6:00 PM MT", () => {
  assert.equal(SOUL_FOOD_SUNDAY_CUTOFF.dayName, "Saturday");
  assert.equal(SOUL_FOOD_SUNDAY_CUTOFF.hour, 18);
  assert.equal(SOUL_FOOD_SUNDAY_CUTOFF.text, "Saturday 6:00 PM MT");
  assert.equal(pickupDateClosed("2026-12-20", new Date(SAT_559)), false);
  assert.equal(pickupDateClosed("2026-12-20", new Date(SAT_600)), true);
  // Friday and Saturday keep 5:00 PM the day before.
  assert.equal(pickupDateClosed("2026-12-18", new Date(THU_500)), true);
  assert.equal(pickupDateClosed("2026-12-19", new Date("2026-12-19T00:00:00Z")), true);
  assert.match(pickupDayClosedMessage("sunday"), /Saturday at 6:00 PM MT/);
  assert.match(pickupDayClosedMessage("saturday"), /Friday at 5:00 PM MT/);
});

test("Soul Food Sunday stays on this Sunday until Saturday 6:00 PM MT, then moves to next Sunday", () => {
  assert.equal(orderingWindow(new Date(TUE)).dates.sunday, "2026-12-20");
  assert.equal(orderingWindow(new Date(THU_500)).dates.sunday, "2026-12-20"); // Thursday 5 PM does not close Sunday
  assert.equal(orderingWindow(new Date(SAT_559)).dates.sunday, "2026-12-20");
  const after = orderingWindow(new Date(SAT_600));
  assert.deepEqual(after.dates, { friday: "2026-12-25", saturday: "2026-12-26", sunday: "2026-12-27" });
  assert.equal(after.cutoffs.sunday, "Saturday 6:00 PM MT");
});

test("Soul Food Sunday prices: oxtails $25, turkey wings $20, extra side $4, dessert $5", () => {
  const priced = priceCart({
    items: [
      oxtails(undefined, 2),
      wings(),
      { id: "soul-food-extra-side", qty: 1, choices: { side: "candied-yams" } },
      { id: "soul-food-dessert", qty: 1, choices: { flavor: "peach-cobbler-pudding" } },
    ],
  });
  assert.deepEqual(priced.lines.map((l) => l.unitCents), [2500, 2000, 400, 500]);
  assert.equal(priced.totalCents, 5000 + 2000 + 400 + 500);
  assert.equal(priced.lines[0].choiceText, "First side: Mac & Cheese, Second side: Smoked Collards");
  assert.equal(priced.lines[3].choiceText, "Dessert: Peach Cobbler Pudding");
  const order = buildPaymentOrder(priced, { ...customer, pickupDay: "sunday", pickupLabel: "Sunday" }, orderingWindow(new Date(TUE)));
  assert.equal(order.purchase_units[0].amount.value, "79.00");
});

test("each Soul Food Sunday plate needs two side picks", () => {
  assert.throws(() => priceCart({ items: [oxtails({})] }), /Choose a first side/);
  assert.throws(() => priceCart({ items: [oxtails({ side1: "mac-and-cheese" })] }), /Choose a second side/);
  assert.throws(() => priceCart({ items: [wings({ side1: "vegetable-medley", side2: "mac-and-cheese" })] }), /Choose a first side/);
  assert.throws(() => priceCart({ items: [{ id: "soul-food-extra-side", qty: 1 }] }), /Choose a side/);
  assert.throws(() => priceCart({ items: [{ id: "soul-food-dessert", qty: 1 }] }), /Choose a dessert/);
  assert.equal(priceCart({ items: [wings()] }).totalCents, 2000); // same side twice is allowed
});

test("Sunday pickup sells Soul Food Sunday only; Friday and Saturday sell the weekly menu only", () => {
  const sfs = priceCart({ items: [oxtails()] });
  const weekly = priceCart({ items: [{ id: "sweet-tea", qty: 1 }] });
  const mixed = priceCart({ items: [oxtails(), { id: "sweet-tea", qty: 1 }] });
  assert.equal(assertCartMatchesPickupDay(sfs, "sunday"), sfs);
  assert.equal(assertCartMatchesPickupDay(weekly, "friday"), weekly);
  assert.equal(assertCartMatchesPickupDay(weekly, "saturday"), weekly);
  assert.throws(() => assertCartMatchesPickupDay(weekly, "sunday"), (e) => e.code === "menu_day_mismatch");
  assert.throws(() => assertCartMatchesPickupDay(sfs, "friday"), (e) => e.code === "menu_day_mismatch");
  assert.throws(() => assertCartMatchesPickupDay(sfs, "saturday"), (e) => e.code === "menu_day_mismatch");
  assert.throws(() => assertCartMatchesPickupDay(mixed, "sunday"), (e) => e.code === "menu_day_mismatch");
  assert.throws(() => assertCartMatchesPickupDay(priceCart({ items: [{ id: "soul-food-dessert", qty: 1, choices: { flavor: "peach-cobbler-pudding" } }] }), "sunday"), (e) => e.code === "plate_required");
});

test("create-order enforces the menu per pickup day and the Saturday 6:00 PM MT Sunday cutoff", async () => {
  let res = await create({ items: [oxtails(), wings(), { id: "soul-food-dessert", qty: 2, choices: { flavor: "lemon-blueberry-cheesecake-pudding" } }], pickupDay: "sunday", customer }, TUE);
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.total, "55.00");
  assert.match(res.paymentOrder.purchase_units[0].description, /Pickup Sunday 2026-12-20/);

  res = await create({ items: [oxtails()], pickupDay: "sunday", customer }, SAT_559);
  assert.equal(res.statusCode, 200);

  res = await create({ items: [{ id: "bayou-stuffed-chicken", qty: 1, choices: { drink: "sweet-tea", side: "vegetable-medley", dessert: "peach-cobbler-pudding" } }], pickupDay: "sunday", customer }, TUE);
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "menu_day_mismatch");
  assert.equal(res.created, 0);

  res = await create({ items: [oxtails()], pickupDay: "friday", customer }, TUE);
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "menu_day_mismatch");

  res = await create({ items: [oxtails({ side1: "mac-and-cheese" })], pickupDay: "sunday", customer }, TUE);
  assert.equal(res.statusCode, 400);
  assert.equal(res.created, 0);

  // After Saturday 6 PM the next Soul Food Sunday (Dec 27) is offered.
  res = await create({ items: [oxtails()], pickupDay: "sunday", customer }, SAT_600);
  assert.equal(res.statusCode, 200);
  assert.match(res.paymentOrder.purchase_units[0].description, /Pickup Sunday 2026-12-27/);
});

test("the 30-order cap still applies to Soul Food Sunday pickup dates", async () => {
  const capacity = memoryCapacity();
  let last;
  for (let i = 0; i < 30; i++) {
    last = await create({ items: [oxtails()], pickupDay: "sunday", customer }, TUE, capacity);
    assert.equal(last.statusCode, 200, "order " + (i + 1));
  }
  const res = await create({ items: [wings()], pickupDay: "sunday", customer }, TUE, capacity);
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.error, "sold_out");
  const cfg = mockRes();
  await handleConfig({ method: "GET", headers: {} }, cfg, { now: () => new Date(TUE), credentials: () => null, capacity });
  assert.equal(cfg.json.soldOut.sunday, true);
  assert.equal(cfg.json.soldOut.friday, false);
});

test("the page shows the Soul Food Sunday menu with the Saturday 6 PM deadline and Clarence's real photos", async () => {
  const html = renderPage(cfg);
  const sfs = html.match(/<section id="soul-food-sunday"[\s\S]*?<\/section>/)[0];
  for (const text of ["Braised Oxtails plate", "$25", "Smothered Turkey Wings plate", "$20", "Served over rice with corn bread", "Mac &amp; Cheese", "Smoked Collards", "Candied Yams", "Extra side", "$4", "Dessert", "$5", "Peach Cobbler Pudding or Lemon Blueberry Cheesecake Pudding", "Sunday pickup 3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque · Soul Food Sunday orders close Saturday 6:00 PM MT"]) {
    assert.ok(sfs.includes(text), text);
  }
  assert.ok(sfs.includes("images/soul-food-braised-oxtails.jpg"));
  assert.ok(sfs.includes("images/soul-food-smothered-turkey-wings.jpg"));
  assert.doesNotMatch(html, /Chixn|Golden Ember|banana pudding|navy/i);
  const cart = await readFile(join(root, "assets", "cart.js"), "utf8");
  assert.match(cart, /sunday: "Saturday"/);
  assert.match(cart, /sunday: "6 PM"/);
  assert.doesNotMatch(cart + html, /Sunday[^.]{0,40}close[sd]? (Sat 5 PM|Saturday 5:00 PM)/);
});
