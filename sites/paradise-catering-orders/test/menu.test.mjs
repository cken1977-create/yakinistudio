import test from "node:test";
import assert from "node:assert/strict";
import { priceOrder, DESSERTS } from "../lib/menu.js";

const PEACH = "Peach Cobbler Cheesecake Pudding";
const LEMON = "Lemon Blueberry Cheesecake Pudding";

test("dessert cup labels use the cheesecake pudding names", () => {
  assert.deepEqual(DESSERTS.map((d) => d.label), [PEACH, LEMON]);
});

for (const [said, want] of [
  ["peach cobbler pudding", PEACH],
  ["Peach Cobbler Cheesecake Pudding", PEACH],
  ["lemon pound cake pudding with blueberries", LEMON],
  ["Lemon Blueberry Cheesecake Pudding", LEMON],
  ["lemon blueberry cheesecake pudding", LEMON],
]) {
  test(`plate dessert "${said}" prices as ${want}`, () => {
    const p = priceOrder([{ type: "plate", entree: "bayou", drink: "sweet tea", side: "corn", dessert: said, quantity: 1 }]);
    assert.equal(p.ok, true, p.problems.join(" "));
    assert.equal(p.lines[0].choices.dessert, want);
    assert.equal(p.total, 25);
  });
  test(`dessert cup add-on "${said}" is $4 and named ${want}`, () => {
    const p = priceOrder([{ type: "addon", addon: "dessert cup", flavor: said, quantity: 1 }]);
    assert.equal(p.ok, true, p.problems.join(" "));
    assert.equal(p.lines[0].item, want + " (dessert cup)");
    assert.equal(p.lines[0].unitPrice, 4);
    assert.equal(p.total, 4);
  });
}

test("sweet tea add-on stays $2 and lemonade add-on stays $4", () => {
  assert.equal(priceOrder([{ type: "addon", addon: "sweet tea", quantity: 1 }]).total, 2);
  assert.equal(priceOrder([{ type: "addon", addon: "mango lemonade", quantity: 1 }]).total, 4);
});

import { CATERING, priceCatering, cateringMeat } from "../lib/menu.js";

test("catering locked prices match the Dec 15 table", () => {
  assert.deepEqual(CATERING.prices.gathering, { 1: 17, 2: 21, 3: 23, 4: 29 });
  assert.deepEqual(CATERING.prices.spread, { 1: 24, 2: 28, 3: 30, 4: 36 });
  assert.deepEqual(CATERING.prices.feast, { 1: 29, 2: 33, 3: 35, 4: 39 });
  assert.equal(CATERING.minGuests, 10);
  assert.equal(CATERING.service.dropoff.addPerGuest, 2);
  assert.equal(CATERING.service.full.addPerGuest, 6);
});

test("catering meats map to the locked tiers", () => {
  assert.equal(cateringMeat("jerk chicken").tier, 1);
  assert.equal(cateringMeat("pork ribs").tier, 2);
  assert.equal(cateringMeat("Bayou Stuffed Chicken").tier, 3);
  assert.equal(cateringMeat("brisket").tier, 3);
  assert.equal(cateringMeat("Jerk Honey Butter Glazed Salmon with blackened shrimp").tier, 4);
  assert.equal(cateringMeat("oxtail").tier, 4);
  assert.equal(cateringMeat("lobster"), null);
});

test("25 guests The Spread (earlier name Plate Spread) Tier 1 pickup is $600", () => {
  const q = priceCatering({ package: "Plate Spread", meats: ["pulled pork", "jerk chicken"], guests: 25, service: "pickup" });
  assert.equal(q.package, "The Spread");
  assert.equal(q.ok, true);
  assert.equal(q.perGuest, 24);
  assert.equal(q.total, 600);
});

test("catering service add-ons and Feast tiers", () => {
  const d = priceCatering({ package: "feast", meats: ["wings", "salmon", "pulled pork"], guests: 50, service: "drop-off" });
  assert.equal(d.tier, 4);
  assert.equal(d.perGuest, 41);
  assert.equal(d.total, 2050);
  const f = priceCatering({ package: "bowl", meats: ["brisket"], guests: 10, service: "full service" });
  assert.equal(f.package, "The Gathering");
  assert.equal(f.perGuest, 29);
  assert.equal(f.total, 290);
});

test("catering under 10 guests or unknown meat is rejected", () => {
  assert.equal(priceCatering({ package: "plate", meats: ["wings"], guests: 8, service: "pickup" }).ok, false);
  assert.equal(priceCatering({ package: "plate", meats: ["lobster"], guests: 20, service: "pickup" }).ok, false);
  assert.equal(priceCatering({ package: "feast", meats: ["wings"], guests: 20, service: "pickup" }).ok, false);
});

test("standing catering menu: packages, choices and approved defaults", () => {
  assert.equal(CATERING.standingMenuApprovedOn, "2026-12-15");
  assert.deepEqual(Object.values(CATERING.packages).map((p) => [p.label, p.meats, p.sides]), [["The Gathering", 1, 2], ["The Spread", 2, 3], ["The Feast", 3, 3]]);
  assert.equal(CATERING.choices.sides.standard.length + CATERING.choices.sides.premium.length, 18);
  assert.deepEqual(CATERING.choices.sides.premium, ["green beans with smoked turkey", "sausage over rice"]);
  assert.equal(CATERING.choices.salads.length, 5);
  assert.equal(CATERING.choices.breads.length, 4);
  assert.equal(CATERING.choices.desserts.length, 8);
  assert.ok(!CATERING.choices.desserts.some((d) => /banana/i.test(d)));
  assert.equal(CATERING.choices.drinks.length, 4);
  assert.equal(CATERING.premiumSideAddPerGuest, 2);
  assert.equal(CATERING.dessertAddPerGuest, 3);
  assert.deepEqual(CATERING.gatheringOnlyMeats, ["oxtail", "salmon with blackened shrimp"]);
});

test("standing menu: 25 guests The Spread Tier 1 pickup is $600", () => {
  const q = priceCatering({ package: "The Spread", meats: ["pulled pork", "wings"], guests: 25, service: "pickup" });
  assert.equal(q.ok, true);
  assert.equal(q.perGuest, 24);
  assert.equal(q.total, 600);
});

test("mixed tiers are priced at the highest-tier meat", () => {
  const q = priceCatering({ package: "The Feast", meats: ["pulled pork", "pork ribs", "brisket"], guests: 20, service: "pickup" });
  assert.equal(q.tier, 3);
  assert.equal(q.perGuest, 35);
  assert.equal(q.total, 700);
});

test("oxtail and salmon with blackened shrimp only with The Gathering", () => {
  for (const pkg of ["The Spread", "The Feast"]) {
    const meats = pkg === "The Spread" ? ["oxtail", "wings"] : ["oxtail", "wings", "pulled pork"];
    const q = priceCatering({ package: pkg, meats, guests: 20, service: "pickup" });
    assert.equal(q.ok, false);
    assert.ok(q.problems.some((p) => p.includes("offered only with The Gathering")));
  }
  const s = priceCatering({ package: "The Spread", meats: ["salmon with blackened shrimp", "wings"], guests: 20, service: "pickup" });
  assert.equal(s.ok, false);
  const g = priceCatering({ package: "The Gathering", meats: ["oxtail"], guests: 20, service: "pickup" });
  assert.equal(g.ok, true);
  assert.equal(g.perGuest, 29);
  const salmon = priceCatering({ package: "The Feast", meats: ["salmon", "beef short rib", "wings"], guests: 20, service: "pickup" });
  assert.equal(salmon.ok, true);
  assert.equal(salmon.perGuest, 39);
});

test("premium side +$2 once and dessert add-on +$3 on The Gathering and The Spread", () => {
  const q = priceCatering({ package: "The Spread", meats: ["pulled pork", "wings"], guests: 25, service: "pickup", sides: ["green beans with smoked turkey", "sausage over rice", "cabbage"], dessert: "peach cobbler" });
  assert.equal(q.premiumSideAddPerGuest, 2);
  assert.equal(q.dessertAddPerGuest, 3);
  assert.equal(q.perGuest, 29);
  assert.equal(q.total, 725);
  const std = priceCatering({ package: "The Gathering", meats: ["wings"], guests: 10, service: "drop-off", sides: ["cabbage", "dirty rice"], dessert: "no" });
  assert.equal(std.perGuest, 19);
  const f = priceCatering({ package: "The Feast", meats: ["wings", "pulled pork", "jerk chicken"], guests: 10, service: "pickup", dessert: "pound cake" });
  assert.equal(f.dessertAddPerGuest, 0);
  assert.equal(f.perGuest, 29);
});
