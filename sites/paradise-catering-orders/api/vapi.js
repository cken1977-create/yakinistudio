import { priceOrder, orderWindow, pickupFor, closedDayMessage, digitsOnly, isSoulFoodLine, SFS_PICKUP } from "../lib/menu.js";
import { saveOrder, readOrder } from "../lib/store.js";
import { alertClarence } from "../lib/notify.js";

function newId(nowMs) {
  const d = new Date(nowMs - 7 * 3600 * 1000);
  const mmdd = String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCDate()).padStart(2, "0");
  const four = String(Math.floor(1000 + Math.random() * 9000));
  return mmdd + "-" + four;
}

// Sunday pickup sells Soul Food Sunday only; Friday and Saturday sell the weekly menu only (same rule as paradiseabq.com).
export function menuDayProblems(lines, pickupId) {
  const soul = lines.filter(isSoulFoodLine);
  const weekly = lines.filter((l) => !isSoulFoodLine(l));
  const problems = [];
  if (pickupId === "sunday" && weekly.length) problems.push("Sunday pickup is Soul Food Sunday only. These are Friday/Saturday menu items: " + weekly.map((l) => l.item).join(", ") + ". Offer the Soul Food Sunday menu, or Friday or Saturday pickup.");
  if (pickupId && pickupId !== "sunday" && soul.length) problems.push("Soul Food Sunday items are for Sunday pickup only: " + soul.map((l) => l.item).join(", ") + ". Choose Sunday pickup, or order from the Friday/Saturday menu.");
  if (pickupId === "sunday" && soul.length && !soul.some((l) => l.type === "sfs-plate")) problems.push("A Soul Food Sunday order needs at least one Soul Food Sunday plate (Braised Oxtails or Smothered Turkey Wings).");
  if (!pickupId && soul.length && weekly.length) problems.push("This order mixes Soul Food Sunday items (Sunday pickup only) with Friday/Saturday menu items. They cannot go on the same order.");
  return problems;
}

function pickupDayArg(args) {
  return args.pickupDay ?? args.pickup_day ?? null;
}

async function saveAndAlert(order) {
  await saveOrder(order);
  let alert = { sent: false };
  try { alert = await alertClarence(order); } catch (e) { alert = { sent: false, reason: String(e) }; }
  order.alert = alert;
  await saveOrder(order);
  return order;
}

// Shared by submit_order and the end-of-call safety net.
export async function placeOrder(args, call, now, opts = {}) {
  const p = priceOrder(args.items);
  const dayArg = pickupDayArg(args);
  const pickup = dayArg ? pickupFor(dayArg, now) : null;
  const phone = digitsOnly(args.customerPhone || call?.customer?.number);
  const problems = [...p.problems];
  if (!args.customerName || String(args.customerName).trim().length < 2) problems.push("Need the customer's name.");
  if (phone.length !== 10) problems.push("Need a 10-digit phone number.");
  if (!pickup) problems.push("Pickup day must be Friday, Saturday or Sunday.");
  if (pickup && p.lines.length) problems.push(...menuDayProblems(p.lines, pickup.id));
  else if (!pickup && p.lines.length) problems.push(...menuDayProblems(p.lines, null));
  if (pickup && pickup.closed) problems.push(closedDayMessage(pickup));
  if (problems.length) return { saved: false, problems, ...(pickup && pickup.closed ? { closedPickupDay: pickup.day, nextAvailable: pickup.nextDate, openPickupDays: orderWindow(now).openPickupDays } : {}) };
  const soulFood = pickup.id === "sunday";
  const order = {
    id: newId(now),
    createdAt: new Date(now).toISOString(),
    source: args.source === "test" ? "test" : "phone",
    status: "unpaid",
    customerName: String(args.customerName).trim(),
    customerPhone: phone.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3"),
    callerId: call?.customer?.number || null,
    pickupDay: pickup.day,
    pickupDate: pickup.date,
    pickupIsoDate: pickup.isoDate,
    forNextWeekend: false,
    ...(soulFood ? { menu: "Soul Food Sunday", pickupDetails: SFS_PICKUP.text } : {}),
    ...(opts.via ? { capturedBy: opts.via } : {}),
    lines: p.lines,
    total: p.total,
    notes: args.notes ? String(args.notes).slice(0, 500) : "",
    callId: call?.id || null,
  };
  await saveAndAlert(order);
  return { saved: true, orderId: order.id, orderNumber: order.id.split("-")[1], orderNumberToSay: order.id.split("-")[1].split("").join(", "), total: order.total, pickupDay: order.pickupDay, pickupDate: order.pickupDate, status: "unpaid",
    ...(soulFood ? { pickupDetails: SFS_PICKUP.text } : {}),
    tellCaller: soulFood
      ? "Order saved. Soul Food Sunday pickup is " + SFS_PICKUP.text + ". The team will text how to pay with the confirmation, and will confirm the details."
      : "Order saved. The team will text the pickup spot and how to pay with the confirmation, and will confirm the details." };
}

async function handleTool(name, args, call) {
  const now = Date.now();
  if (name === "check_order_window") return orderWindow(now);
  if (name === "price_order") {
    const p = priceOrder(args.items);
    const dayArg = pickupDayArg(args);
    const pickup = dayArg ? pickupFor(dayArg, now) : null;
    const problems = [...p.problems];
    if (p.lines.length) problems.push(...menuDayProblems(p.lines, pickup ? pickup.id : null));
    if (pickup && pickup.closed) problems.push(closedDayMessage(pickup));
    return { ...p, ok: problems.length === 0, problems, totalSpoken: "$" + p.total, ...(pickup ? { pickupDay: pickup.day, pickupDate: pickup.date, pickupOpen: pickup.open, ...(pickup.id === "sunday" ? { pickupDetails: SFS_PICKUP.text } : {}) } : {}), orderWindow: orderWindow(now) };
  }
  if (name === "submit_order") {
    const r = await placeOrder(args, call, now);
    const { orderId, ...rest } = r;
    return rest;
  }
  return { error: "unknown tool " + name };
}

function submitOrderSaved(messages) {
  const ids = new Set();
  for (const m of messages || []) for (const tc of m?.toolCalls || m?.toolCallList || []) {
    if ((tc?.function?.name || tc?.name) === "submit_order") ids.add(tc.id);
  }
  if (!ids.size) return false;
  // Saved only if a submit_order result says so; a submit that came back with problems did not save.
  let sawResult = false;
  for (const m of messages || []) {
    const isResult = m?.role === "tool_call_result" || m?.name === "submit_order" && m?.result !== undefined;
    if (!isResult) continue;
    if (m.toolCallId && !ids.has(m.toolCallId) && m.name !== "submit_order") continue;
    if (!m.toolCallId && m.name !== "submit_order") continue;
    sawResult = true;
    let r = m.result;
    if (typeof r === "string") { try { r = JSON.parse(r); } catch { /* plain text */ } }
    if (r && typeof r === "object" && r.saved === true) return true;
    if (typeof r === "string" && /"saved"\s*:\s*true/.test(r)) return true;
  }
  return !sawResult; // submit was called but no result recorded: assume it saved, to avoid duplicates
}

// End-of-call safety net. If a call ends with an order in its structured data (items, name, phone, pickup day)
// but submit_order never saved it, save it as a phone order and alert the team, so no phone order is missed.
// Needs the assistant's serverUrl pointed at this endpoint with "end-of-call-report" in serverMessages.
export async function handleEndOfCall(msg, now = Date.now()) {
  const call = msg.call || {};
  const callId = call.id || msg.callId || null;
  const messages = msg.artifact?.messages || msg.messages || [];
  const submitted = submitOrderSaved(messages);
  const sd = msg.analysis?.structuredData || msg.artifact?.analysis?.structuredData || {};
  const items = Array.isArray(sd.items) ? sd.items : [];
  if (!items.length) return { ok: true, captured: false, reason: "no order items in call" };
  if (submitted) return { ok: true, captured: false, reason: "submit_order handled this call" };
  const markerId = callId ? "call-" + String(callId).replace(/[^a-zA-Z0-9-]/g, "") : null;
  if (markerId && (await readOrder(markerId))) return { ok: true, captured: false, reason: "already processed" };
  const pickupDay = sd.pickupDay || (items.some((it) => /oxtail|ox tail|turkey/i.test(String(it?.entree || "")) || String(it?.type || "").startsWith("sfs")) ? "Sunday" : null);
  const args = { items, customerName: sd.customerName, customerPhone: sd.customerPhone, pickupDay, notes: "Captured from the end-of-call report because submit_order did not save it. Call summary: " + String(msg.analysis?.summary || msg.summary || "").slice(0, 300) };
  const r = await placeOrder(args, { ...call, id: callId }, now, { via: "end-of-call-report" });
  if (r.saved) {
    if (markerId) await saveOrder({ id: markerId, createdAt: new Date(now).toISOString(), status: "marker", orderId: r.orderId });
    return { ok: true, captured: true, orderId: r.orderId };
  }
  // Could not save a valid order: still record a callback request so the team can follow up.
  const phone = digitsOnly(sd.customerPhone || call?.customer?.number);
  const cb = {
    id: newId(now),
    createdAt: new Date(now).toISOString(),
    source: "phone",
    status: "callback",
    customerName: sd.customerName ? String(sd.customerName).trim() : "(name not given)",
    customerPhone: phone.length === 10 ? phone.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3") : String(call?.customer?.number || ""),
    callerId: call?.customer?.number || null,
    pickupDay: pickupDay ? String(pickupDay) : "(not given)",
    pickupDate: "",
    lines: items.map((it) => ({ quantity: Number(it?.quantity) || 1, item: [it?.entree, it?.addon, it?.flavor].filter(Boolean).join(" ") || String(it?.type || "item"), choices: Object.fromEntries(Object.entries(it || {}).filter(([k, v]) => ["side", "sides", "side1", "side2", "drink", "dessert", "base"].includes(k) && v).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)])), lineTotal: 0 })),
    total: 0,
    notes: "Phone order NOT saved by submit_order. Problems: " + r.problems.join(" ") + " Call summary: " + String(msg.analysis?.summary || "").slice(0, 300),
    callId,
    capturedBy: "end-of-call-report",
  };
  await saveAndAlert(cb);
  if (markerId) await saveOrder({ id: markerId, createdAt: new Date(now).toISOString(), status: "marker", orderId: cb.id });
  return { ok: true, captured: true, callback: true, orderId: cb.id, problems: r.problems };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const secret = process.env.VAPI_WEBHOOK_SECRET;
  if (!secret || req.headers["x-vapi-secret"] !== secret) return res.status(401).json({ error: "unauthorized" });
  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  const msg = body.message || {};
  if (msg.type === "tool-calls") {
    const results = [];
    for (const tc of msg.toolCallList || msg.toolCalls || []) {
      const fn = tc.function || {};
      let args = fn.arguments ?? tc.arguments ?? {};
      if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = {}; } }
      let result;
      try { result = await handleTool(fn.name || tc.name, args, msg.call); } catch (e) { result = { error: "Could not process that just now: " + String(e).slice(0, 200) }; }
      results.push({ toolCallId: tc.id, result: JSON.stringify(result) });
    }
    return res.status(200).json({ results });
  }
  if (msg.type === "end-of-call-report") {
    try { return res.status(200).json(await handleEndOfCall(msg)); } catch (e) { console.error("end-of-call capture failed", String(e).slice(0, 200)); return res.status(200).json({ ok: false }); }
  }
  return res.status(200).json({ ok: true });
}
