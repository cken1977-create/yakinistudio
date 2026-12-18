import test from "node:test";
import assert from "node:assert/strict";
import {
  priceCart,
  validateCustomer,
  orderingWindow,
  assertOrderingOpen,
  assertPickupDayOpen,
  buildPaymentOrder,
  menu,
  money,
  OrderError,
} from "../lib/pricing.mjs";

const plateChoices = { drink: "mango-lemonade", side: "vegetable-medley", dessert: "peach-cobbler-pudding" };

function throwsOrder(fn, re) {
  assert.throws(fn, (err) => err instanceof OrderError && (!re || re.test(err.message)));
}

test("server price table matches the menu: plates $25, bowls $15, lemonades and dessert cups $4, sweet tea $2", () => {
  const m = menu();
  assert.equal(m["bayou-stuffed-chicken"].cents, 2500);
  assert.equal(m["jerk-honey-butter-salmon"].cents, 2500);
  assert.equal(m["green-chile-lemon-pepper-bowl"].cents, 1500);
  assert.equal(m["jerk-chicken-bowl"].cents, 1500);
  for (const id of ["blueberry-lemonade", "strawberry-lemonade", "mango-lemonade", "dessert-cup"]) {
    assert.equal(m[id].cents, 400, id);
  }
  assert.equal(m["sweet-tea"].cents, 200, "sweet-tea");
  assert.equal(m["soul-food-braised-oxtails"].cents, 2500);
  assert.equal(m["soul-food-smothered-turkey-wings"].cents, 2000);
  assert.equal(m["soul-food-extra-side"].cents, 400);
  assert.equal(m["soul-food-dessert"].cents, 500);
  assert.equal(Object.keys(m).length, 13);
});

test("server totals a mixed cart from its own price table", () => {
  const priced = priceCart({
    items: [
      { id: "bayou-stuffed-chicken", qty: 2, choices: plateChoices },
      { id: "jerk-chicken-bowl", qty: 1, choices: { base: "turmeric-basil-rice" } },
      { id: "sweet-tea", qty: 3 },
      { id: "dessert-cup", qty: 1, choices: { dessert: "lemon-pound-cake-pudding" } },
    ],
  });
  // 2 x 25 + 15 + 3 x 2 + 4 = 75
  assert.equal(priced.totalCents, 7500);
  assert.equal(money(priced.totalCents), "75.00");
  assert.equal(priced.lines[0].choiceText, "Drink: Mango lemonade, Side: Vegetable medley, Mini dessert cup: Peach Cobbler Cheesecake Pudding");
  assert.equal(priced.lines[1].choiceText, "Base: Turmeric basil rice");
});

test("prices and totals sent by the browser are ignored", () => {
  const priced = priceCart({
    items: [{ id: "jerk-honey-butter-salmon", qty: 1, choices: plateChoices, price: 0.01, unitCents: 1, lineCents: 1 }],
    total: 0.01,
    amount: "0.01",
  });
  assert.equal(priced.totalCents, 2500);
  const order = buildPaymentOrder(priced, validateCustomer({ customer: { name: "Test Buyer", phone: "505-555-0100", email: "buyer@example.com" }, pickupDay: "saturday" }), orderingWindow(new Date("2026-12-15T20:00:00Z")));
  assert.equal(order.purchase_units[0].amount.value, "25.00");
  assert.equal(order.purchase_units[0].items[0].unit_amount.value, "25.00");
  assert.match(order.purchase_units[0].description, /Pickup Saturday 2026-12-19 \| Test Buyer \| 505-555-0100/);
  assert.match(order.purchase_units[0].items[0].description, /Side: Vegetable medley/);
});

test("required choices are enforced: plate drink/side/dessert, bowl base, dessert flavor", () => {
  throwsOrder(() => priceCart({ items: [{ id: "bayou-stuffed-chicken", qty: 1, choices: { side: "vegetable-medley", dessert: "peach-cobbler-pudding" } }] }), /drink/);
  throwsOrder(() => priceCart({ items: [{ id: "bayou-stuffed-chicken", qty: 1, choices: { ...plateChoices, side: "fries" } }] }), /side/);
  throwsOrder(() => priceCart({ items: [{ id: "green-chile-lemon-pepper-bowl", qty: 1 }] }), /base/);
  throwsOrder(() => priceCart({ items: [{ id: "jerk-chicken-bowl", qty: 1, choices: { base: "white-rice" } }] }), /base/);
  throwsOrder(() => priceCart({ items: [{ id: "dessert-cup", qty: 1 }] }), /dessert/);
  throwsOrder(() => priceCart({ items: [{ id: "jerk-chicken-bowl", qty: 1, choices: { base: "garlic-mashed-potatoes", dessert: "peach-cobbler-pudding" } }] }), /dessert/);
});

test("unknown items, bad quantities and empty carts are rejected", () => {
  throwsOrder(() => priceCart({ items: [] }), /empty/);
  throwsOrder(() => priceCart({}), /empty/);
  throwsOrder(() => priceCart({ items: [{ id: "lobster", qty: 1 }] }), /not on the menu/);
  throwsOrder(() => priceCart({ items: [{ id: "__proto__", qty: 1 }] }), /not on the menu/);
  for (const qty of [0, -1, 1.5, "2", 51, null]) {
    throwsOrder(() => priceCart({ items: [{ id: "sweet-tea", qty }] }), /Quantity/);
  }
});

test("customer name, phone, email and pickup day are required (email carries the order confirmation)", () => {
  const ok = validateCustomer({ customer: { name: " Ada  Lovelace ", phone: "(505) 555-0100", email: " ada@example.com " }, pickupDay: "Friday" });
  assert.equal(ok.name, "Ada Lovelace");
  assert.equal(ok.pickupLabel, "Friday");
  assert.equal(ok.email, "ada@example.com");
  throwsOrder(() => validateCustomer({ customer: { name: "Ada", phone: "5055550100" }, pickupDay: "friday" }), /email/);
  assert.equal(validateCustomer({ customer: { name: "Ada", phone: "5055550100", email: "ada@example.com" }, pickupDay: "sunday" }).email, "ada@example.com");
  throwsOrder(() => validateCustomer({ customer: { phone: "5055550100" }, pickupDay: "friday" }), /name/);
  throwsOrder(() => validateCustomer({ customer: { name: "Ada", phone: "555" }, pickupDay: "friday" }), /phone/);
  throwsOrder(() => validateCustomer({ customer: { name: "Ada", phone: "5055550100", email: "nope" }, pickupDay: "friday" }), /email/);
  throwsOrder(() => validateCustomer({ customer: { name: "Ada", phone: "5055550100", email: "ada@example.com" }, pickupDay: "monday" }), /pickup day/);
  throwsOrder(() => validateCustomer({ customer: { name: "Ada", phone: "5055550100", email: "ada@example.com" } }), /pickup day/);
});

test("ordering closes Thursday 5:00 PM MST for that weekend and reopens Monday", () => {
  // Updated Dec 16 2026 for Clarence's per-day cutoffs: Friday pickup closes Thursday
  // 5:00 PM, Saturday pickup closes Friday 5:00 PM, Sunday pickup closes Saturday 5:00 PM.
  // December is MST (UTC-7).
  assert.equal(orderingWindow(new Date("2026-12-15T20:00:00Z")).open, true); // Tue
  assert.equal(orderingWindow(new Date("2026-12-17T23:59:00Z")).open, true); // Thu 4:59 PM MST
  assert.equal(orderingWindow(new Date("2026-12-18T00:00:00Z")).closed.friday, true); // Thu 5:00 PM MST closes Friday pickup
  assert.equal(orderingWindow(new Date("2026-12-18T00:00:00Z")).open, true); // Saturday and Sunday pickup still open
  assert.equal(orderingWindow(new Date("2026-12-19T19:00:00Z")).open, true); // Sat noon: Sunday pickup still open
  assert.equal(orderingWindow(new Date("2026-12-19T19:00:00Z")).closed.saturday, true);
  assert.equal(orderingWindow(new Date("2026-12-21T06:59:00Z")).dates.friday, "2026-12-25"); // Sun 11:59 PM MST shows next weekend
  assert.equal(orderingWindow(new Date("2026-12-21T07:00:00Z")).open, true); // Mon 12:00 AM MST
  assert.deepEqual(orderingWindow(new Date("2026-12-15T20:00:00Z")).dates, {
    friday: "2026-12-18",
    saturday: "2026-12-19",
    sunday: "2026-12-20",
  });
  assert.throws(() => assertPickupDayOpen(orderingWindow(new Date("2026-12-19T19:00:00Z")), "saturday"), (e) => e.status === 409 && e.code === "day_closed");
  // Summer is MDT (UTC-6): Thursday 5:00 PM local is 23:00 UTC.
  assert.equal(orderingWindow(new Date("2027-07-01T22:59:00Z")).closed.friday, false);
  assert.equal(orderingWindow(new Date("2027-07-01T23:00:00Z")).closed.friday, true);
});

test("sweet tea alone is priced at $2.00 by the server", () => {
  const priced = priceCart({ items: [{ id: "sweet-tea", qty: 1, price: 4 }] });
  assert.equal(priced.totalCents, 200);
  assert.equal(money(priced.totalCents), "2.00");
  const order = buildPaymentOrder(priced, validateCustomer({ customer: { name: "Test Buyer", phone: "505-555-0100", email: "buyer@example.com" }, pickupDay: "saturday" }), orderingWindow(new Date("2026-12-15T20:00:00Z")));
  assert.equal(order.purchase_units[0].amount.value, "2.00");
  assert.equal(order.purchase_units[0].items[0].unit_amount.value, "2.00");
});
