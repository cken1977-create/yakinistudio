import test from "node:test";
import assert from "node:assert/strict";
import { priceOrder, orderWindow, pickupFor, closedDayMessage } from "../lib/menu.js";

// All times below are written in UTC; MT is UTC-7 in December 2026.
const at = (iso) => Date.parse(iso);

test("Soul Food Sunday prices: oxtails $25, turkey wings $20, extra side $4, dessert $5", () => {
  const ox = priceOrder([{ type: "sfs-plate", entree: "Braised Oxtails", side1: "Mac & Cheese", side2: "Candied Yams", quantity: 1 }]);
  assert.equal(ox.ok, true, ox.problems.join(" "));
  assert.equal(ox.lines[0].unitPrice, 25);
  assert.deepEqual([ox.lines[0].choices.side1, ox.lines[0].choices.side2], ["Mac & Cheese", "Candied Yams"]);
  assert.equal(ox.lines[0].choices.includes, "served over rice with cornbread");
  const tw = priceOrder([{ type: "sfs-plate", entree: "Smothered Turkey Wings", sides: ["Smoked Collards", "Candied Yams"], quantity: 3 }]);
  assert.equal(tw.ok, true, tw.problems.join(" "));
  assert.equal(tw.total, 60);
  const side = priceOrder([{ type: "sfs-side", side: "smoked collards", quantity: 2 }]);
  assert.equal(side.total, 8);
  const d1 = priceOrder([{ type: "sfs-dessert", flavor: "Peach Cobbler Pudding", quantity: 1 }]);
  assert.equal(d1.lines[0].item, "Peach Cobbler Pudding (Soul Food Sunday dessert)");
  assert.equal(d1.total, 5);
  const d2 = priceOrder([{ type: "sfs-dessert", flavor: "lemon blueberry cheesecake pudding", quantity: 1 }]);
  assert.equal(d2.lines[0].item, "Lemon Blueberry Cheesecake Pudding (Soul Food Sunday dessert)");
  assert.equal(d2.total, 5);
});

test("Deisha's order as the call analysis recorded it (type plate, both sides in one field) prices at $25", () => {
  const p = priceOrder([{ side: "Mac and cheese and candied yams", type: "plate", entree: "Braised Oxtails", quantity: 1 }]);
  assert.equal(p.ok, true, p.problems.join(" "));
  assert.equal(p.lines[0].type, "sfs-plate");
  assert.deepEqual([p.lines[0].choices.side1, p.lines[0].choices.side2], ["Mac & Cheese", "Candied Yams"]);
  assert.equal(p.total, 25);
});

test("Soul Food Sunday plate needs two sides; the same side twice is allowed", () => {
  const one = priceOrder([{ type: "sfs-plate", entree: "oxtails", side: "mac and cheese", quantity: 1 }]);
  assert.equal(one.ok, false);
  assert.ok(one.problems.some((p) => p.includes("TWO sides")));
  const twice = priceOrder([{ type: "sfs-plate", entree: "oxtails", side: "mac and cheese twice", quantity: 1 }]);
  assert.equal(twice.ok, true, twice.problems.join(" "));
  assert.deepEqual([twice.lines[0].choices.side1, twice.lines[0].choices.side2], ["Mac & Cheese", "Mac & Cheese"]);
  const bad = priceOrder([{ type: "sfs-plate", entree: "oxtails", side1: "mac and cheese", side2: "vegetable medley", quantity: 1 }]);
  assert.equal(bad.ok, false);
});

test("weekly menu pricing is unchanged", () => {
  const p = priceOrder([{ type: "plate", entree: "bayou", drink: "sweet tea", side: "corn", dessert: "peach cobbler pudding", quantity: 1 }, { type: "addon", addon: "sweet tea", quantity: 1 }]);
  assert.equal(p.ok, true, p.problems.join(" "));
  assert.equal(p.total, 27);
  const cup = priceOrder([{ type: "addon", addon: "dessert cup", flavor: "lemon blueberry cheesecake pudding", quantity: 1 }]);
  assert.equal(cup.total, 4);
});

test("check_order_window: per-day cutoffs and dates, Thursday 4:59 PM MT all open", () => {
  const w = orderWindow(at("2026-12-17T23:59:00Z"));
  assert.deepEqual(w.dates, { friday: "2026-12-18", saturday: "2026-12-19", sunday: "2026-12-20" });
  assert.deepEqual(w.closed, { friday: false, saturday: false, sunday: false });
  assert.equal(w.thisWeekendOpen, true);
  assert.deepEqual(w.cutoffs, { Friday: "Thursday 5:00 PM MT", Saturday: "Friday 5:00 PM MT", Sunday: "Saturday 6:00 PM MT" });
});

test("check_order_window: Thursday 5:00 PM MT closes Friday only", () => {
  const w = orderWindow(at("2026-12-18T00:00:00Z"));
  assert.deepEqual(w.closed, { friday: true, saturday: false, sunday: false });
  assert.equal(w.days.Friday.status, "closed");
  assert.equal(w.days.Saturday.status, "open");
  assert.equal(w.thisWeekendOpen, false);
});

test("check_order_window: Friday 5:00 PM MT closes Saturday; Sunday stays open until Saturday 6:00 PM MT", () => {
  const w = orderWindow(at("2026-12-19T00:00:00Z"));
  assert.deepEqual(w.closed, { friday: true, saturday: true, sunday: false });
  const sat = orderWindow(at("2026-12-20T00:59:00Z")); // Saturday 5:59 PM MT
  assert.equal(sat.closed.sunday, false);
  assert.equal(sat.dates.sunday, "2026-12-20");
  assert.equal(sat.days.Sunday.menu, "Soul Food Sunday");
  assert.equal(sat.days.Sunday.pickup, "Sunday 3:00-5:00 PM at 900 Valencia Dr SE, Albuquerque");
});

test("check_order_window: Saturday 6:00 PM MT closes Soul Food Sunday and rolls to next weekend", () => {
  const w = orderWindow(at("2026-12-20T01:00:00Z"));
  assert.deepEqual(w.dates, { friday: "2026-12-25", saturday: "2026-12-26", sunday: "2026-12-27" });
  assert.deepEqual(w.closed, { friday: false, saturday: false, sunday: false });
});

test("check_order_window on Sunday Dec 20 9:40 AM MT (Deisha's call) offers next weekend", () => {
  const w = orderWindow(at("2026-12-20T16:40:00Z"));
  assert.deepEqual(w.dates, { friday: "2026-12-25", saturday: "2026-12-26", sunday: "2026-12-27" });
  assert.match(w.nowMountain, /Sunday, December 20 at 9:40 AM MT/);
});

test("pickupFor: Sunday on Sunday morning is closed and names next Sunday", () => {
  const p = pickupFor("Sunday", at("2026-12-20T16:40:00Z"));
  assert.equal(p.closed, true);
  assert.equal(p.date, "Sunday, December 20");
  assert.equal(p.nextDate, "Sunday, December 27");
  assert.equal(closedDayMessage(p), "Sunday (Soul Food Sunday) pickup on Sunday, December 20 is closed. Sunday orders close Saturday 6:00 PM MT. The next available Sunday pickup is Sunday, December 27.");
  const n = pickupFor("next Sunday", at("2026-12-20T16:40:00Z"));
  assert.equal(n.open, true);
  assert.equal(n.date, "Sunday, December 27");
});

test("pickupFor: Friday and Saturday close at their own cutoffs", () => {
  assert.equal(pickupFor("Friday", at("2026-12-17T23:59:00Z")).open, true);
  const fri = pickupFor("Friday", at("2026-12-18T00:00:00Z"));
  assert.equal(fri.closed, true);
  assert.equal(fri.nextDate, "Friday, December 25");
  assert.equal(pickupFor("Saturday", at("2026-12-18T23:59:00Z")).open, true); // Friday 4:59 PM MT
  const sat = pickupFor("Saturday", at("2026-12-19T00:00:00Z")); // Friday 5:00 PM MT
  assert.equal(sat.closed, true);
  assert.equal(sat.nextDate, "Saturday, December 26");
  assert.equal(pickupFor("Sunday", at("2026-12-19T23:00:00Z")).open, true); // Saturday 4:00 PM MT
  assert.equal(pickupFor("Monday", at("2026-12-19T23:00:00Z")), null);
});

test("cutoffs follow America/Denver across the March daylight saving change", () => {
  // DST starts Sunday March 14 2027. Saturday March 13 6:00 PM MST = 01:00 UTC March 14.
  assert.equal(pickupFor("Sunday", at("2027-03-14T00:59:00Z")).open, true);
  assert.equal(pickupFor("Sunday", at("2027-03-14T01:00:00Z")).closed, true);
  // The Sunday after (March 21) is on MDT: Saturday March 20 6:00 PM MDT = 00:00 UTC March 21.
  assert.equal(pickupFor("Sunday", at("2027-03-20T23:59:00Z")).open, true);
  assert.equal(pickupFor("Sunday", at("2027-03-21T00:00:00Z")).closed, true);
  // Friday March 19 2027 pickup closes Thursday March 18 5:00 PM MDT = 23:00 UTC.
  assert.equal(pickupFor("Friday", at("2027-03-18T22:59:00Z")).open, true);
  assert.equal(pickupFor("Friday", at("2027-03-18T23:00:00Z")).closed, true);
});

test("pickupFor accepts an explicit date, so a caller can choose the next open Sunday by date", () => {
  const t = at("2026-12-20T23:31:00Z"); // Sunday Dec 20, 4:31 PM MT
  for (const d of ["Sunday, December 27", "December 27", "12/27", "next Sunday"]) {
    const p = pickupFor(d, t);
    assert.equal(p.open, true, d);
    assert.equal(p.day, "Sunday");
    assert.equal(p.date, "Sunday, December 27");
  }
  assert.equal(pickupFor("Sunday December 20", t).closed, true);
  assert.equal(pickupFor("Monday, December 28", t), null);
});
