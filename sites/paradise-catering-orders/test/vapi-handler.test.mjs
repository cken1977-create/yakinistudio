import test from "node:test";
import assert from "node:assert/strict";
import { mem } from "./helpers/blob-mock.mjs";

process.env.VAPI_WEBHOOK_SECRET = "test-secret";
delete process.env.RESEND_API_KEY;
delete process.env.ALERT_FROM;
const { default: handler, handleEndOfCall } = await import("../api/vapi.js");
const { listOrders } = await import("../lib/store.js");

function mockRes() {
  const res = { code: 0, body: null };
  res.status = (c) => { res.code = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.send = (b) => { res.body = b; return res; };
  res.setHeader = () => {};
  return res;
}

async function tool(name, args, { secret = "test-secret", call = { id: "call-1", customer: { number: "+150****0000" } } } = {}) {
  const res = mockRes();
  await handler({ method: "POST", headers: { "x-vapi-secret": secret }, body: { message: { type: "tool-calls", call, toolCallList: [{ id: "tc1", function: { name, arguments: args } }] } } }, res);
  if (res.code !== 200) return { code: res.code, body: res.body };
  return JSON.parse(res.body.results[0].result);
}

const RealDate = Date;
function setNow(iso) {
  const fixed = Date.parse(iso);
  globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } };
}
function resetNow() { globalThis.Date = RealDate; }

const DEISHA = [{ side: "Mac and cheese and candied yams", type: "plate", entree: "Braised Oxtails", quantity: 1 }];
const OX = [{ type: "sfs-plate", entree: "Braised Oxtails", side1: "Mac & Cheese", side2: "Candied Yams", quantity: 1 }];

test("tool endpoint still rejects a missing secret", async () => {
  const r = await tool("check_order_window", {}, { secret: "wrong" });
  assert.equal(r.code, 401);
});

test("submit_order saves a Soul Food Sunday order with pickup details and alerts path", async () => {
  mem.clear();
  setNow("2026-12-23T19:00:00Z"); // Wednesday Dec 23, 12:00 PM MT
  try {
    const r = await tool("submit_order", { items: [...OX, { type: "sfs-side", side: "Smoked Collards", quantity: 1 }, { type: "sfs-dessert", flavor: "Peach Cobbler Pudding", quantity: 1 }], customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Sunday", source: "test" });
    assert.equal(r.saved, true, JSON.stringify(r));
    assert.equal(r.total, 34);
    assert.equal(r.pickupDay, "Sunday");
    assert.equal(r.pickupDate, "Sunday, December 27");
    assert.equal(r.pickupDetails, "Sunday 3:00-5:00 PM at 900 Valencia Dr SE, Albuquerque");
    const orders = await listOrders();
    assert.equal(orders.length, 1);
    assert.equal(orders[0].menu, "Soul Food Sunday");
    assert.equal(orders[0].pickupDetails, "Sunday 3:00-5:00 PM at 900 Valencia Dr SE, Albuquerque");
    assert.equal(orders[0].status, "unpaid");
    assert.ok(orders[0].alert && orders[0].alert.sent === false);
    assert.ok([...mem.keys()][0].startsWith("orders/"));
  } finally { resetNow(); }
});

test("submit_order rejects Soul Food Sunday on Sunday morning after the Saturday 6 PM cutoff, naming next Sunday", async () => {
  mem.clear();
  setNow("2026-12-20T16:40:00Z"); // Sunday Dec 20, 9:40 AM MT
  try {
    const r = await tool("submit_order", { items: DEISHA, customerName: "Deisha Jones", customerPhone: "5052899761", pickupDay: "Sunday" });
    assert.equal(r.saved, false);
    assert.ok(r.problems.some((p) => p.includes("Sunday (Soul Food Sunday) pickup on Sunday, December 20 is closed") && p.includes("Saturday 6:00 PM MT") && p.includes("Sunday, December 27")), JSON.stringify(r));
    assert.equal(r.nextAvailable, "Sunday, December 27");
    assert.equal(mem.size, 0);
  } finally { resetNow(); }
});

test("submit_order rejects closed Friday and closed Saturday with the next available date", async () => {
  mem.clear();
  const weekly = [{ type: "plate", entree: "bayou", drink: "sweet tea", side: "corn", dessert: "peach cobbler pudding", quantity: 1 }];
  setNow("2026-12-18T18:00:00Z"); // Friday Dec 18, 11 AM MT
  try {
    const f = await tool("submit_order", { items: weekly, customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Friday" });
    assert.equal(f.saved, false);
    assert.ok(f.problems.some((p) => p.includes("Friday pickup on Friday, December 18 is closed") && p.includes("Friday, December 25")), JSON.stringify(f));
    const s = await tool("submit_order", { items: weekly, customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Saturday" });
    assert.equal(s.saved, true, JSON.stringify(s)); // Saturday still open until Friday 5 PM MT
    assert.equal(s.pickupDate, "Saturday, December 19");
  } finally { resetNow(); }
  setNow("2026-12-19T01:00:00Z"); // Friday Dec 18, 6 PM MT
  try {
    const s = await tool("submit_order", { items: weekly, customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Saturday" });
    assert.equal(s.saved, false);
    assert.ok(s.problems.some((p) => p.includes("Saturday pickup on Saturday, December 19 is closed") && p.includes("Saturday, December 26")), JSON.stringify(s));
    const sun = await tool("submit_order", { items: OX, customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Sunday" });
    assert.equal(sun.saved, true, JSON.stringify(sun)); // Soul Food Sunday open until Saturday 6 PM MT
  } finally { resetNow(); }
});

test("submit_order keeps Sunday for Soul Food Sunday only and Friday/Saturday for the weekly menu", async () => {
  mem.clear();
  setNow("2026-12-23T19:00:00Z");
  try {
    const weekly = [{ type: "bowl", entree: "jerk chicken", base: "rice", quantity: 1 }];
    const a = await tool("submit_order", { items: weekly, customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Sunday" });
    assert.equal(a.saved, false);
    assert.ok(a.problems.some((p) => p.includes("Sunday pickup is Soul Food Sunday only")), JSON.stringify(a));
    const b = await tool("submit_order", { items: OX, customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Saturday" });
    assert.equal(b.saved, false);
    assert.ok(b.problems.some((p) => p.includes("Soul Food Sunday items are for Sunday pickup only")), JSON.stringify(b));
    const c = await tool("submit_order", { items: [{ type: "sfs-dessert", flavor: "peach cobbler", quantity: 1 }], customerName: "Test Caller", customerPhone: "5055550142", pickupDay: "Sunday" });
    assert.equal(c.saved, false);
    assert.ok(c.problems.some((p) => p.includes("needs at least one Soul Food Sunday plate")), JSON.stringify(c));
    assert.equal(mem.size, 0);
  } finally { resetNow(); }
});

test("price_order checks the pickup day when given, and still prices without one", async () => {
  setNow("2026-12-20T16:40:00Z");
  try {
    const p = await tool("price_order", { items: OX, pickupDay: "Sunday" });
    assert.equal(p.ok, false);
    assert.ok(p.problems.some((x) => x.includes("is closed")));
  } finally { resetNow(); }
  const q = await tool("price_order", { items: OX });
  assert.equal(q.ok, true, JSON.stringify(q));
  assert.equal(q.total, 25);
  const w = await tool("check_order_window", {});
  assert.ok(w.days && w.days.Sunday && typeof w.days.Sunday.open === "boolean");
});

test("end-of-call safety net saves a Soul Food Sunday order that submit_order never saved", async () => {
  mem.clear();
  setNow("2026-12-23T19:00:00Z");
  try {
    const msg = { type: "end-of-call-report", call: { id: "call-deisha-next", customer: { number: "+150****9761" } }, artifact: { messages: [] },
      analysis: { summary: "Ordered one braised oxtails plate.", structuredData: { items: DEISHA, status: "transferred", customerName: "Deisha Jones", customerPhone: "5052899761", pickupDay: "Sunday" } } };
    const r = await handleEndOfCall(msg);
    assert.equal(r.captured, true, JSON.stringify(r));
    assert.ok(!r.callback);
    const orders = await listOrders();
    assert.equal(orders.length, 1);
    assert.equal(orders[0].total, 25);
    assert.equal(orders[0].capturedBy, "end-of-call-report");
    assert.equal(orders[0].pickupDetails, "Sunday 3:00-5:00 PM at 900 Valencia Dr SE, Albuquerque");
    const again = await handleEndOfCall(msg);
    assert.equal(again.captured, false);
    assert.equal((await listOrders()).length, 1); // no duplicate on retry; marker hidden from the list
  } finally { resetNow(); }
});

test("end-of-call safety net does nothing when submit_order saved the order, and records a callback when the day is closed", async () => {
  mem.clear();
  setNow("2026-12-23T19:00:00Z");
  try {
    const saved = await handleEndOfCall({ call: { id: "c-saved" }, artifact: { messages: [
      { role: "tool_calls", toolCalls: [{ id: "t9", function: { name: "submit_order" } }] },
      { role: "tool_call_result", toolCallId: "t9", name: "submit_order", result: JSON.stringify({ saved: true, orderNumber: "1234" }) },
    ] }, analysis: { structuredData: { items: OX, customerName: "Saved Caller", customerPhone: "5055550142", pickupDay: "Sunday" } } });
    assert.equal(saved.captured, false);
    assert.equal(mem.size, 0);
  } finally { resetNow(); }
  setNow("2026-12-20T16:40:00Z");
  try {
    const late = await handleEndOfCall({ call: { id: "c-late", customer: { number: "+150****9761" } }, artifact: { messages: [] },
      analysis: { structuredData: { items: DEISHA, customerName: "Deisha Jones", customerPhone: "5052899761" } } });
    assert.equal(late.captured, true);
    assert.equal(late.callback, true);
    const orders = await listOrders();
    assert.equal(orders.length, 1);
    assert.equal(orders[0].status, "callback");
    assert.ok(orders[0].notes.includes("is closed"));
    const none = await handleEndOfCall({ call: { id: "c-none" }, analysis: { structuredData: { status: "incomplete" } } });
    assert.equal(none.captured, false);
  } finally { resetNow(); }
});

test("end-of-call report reaches the handler only with the secret", async () => {
  const res = mockRes();
  await handler({ method: "POST", headers: {}, body: { message: { type: "end-of-call-report" } } }, res);
  assert.equal(res.code, 401);
});
