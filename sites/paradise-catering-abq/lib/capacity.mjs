/**
 * Per-pickup-date order cap for Paradise Catering ABQ.
 *
 * The cap is 30 orders (not plates) for one pickup date. The date is the
 * ISO day from orderingWindow(), so the next weekend starts at zero.
 *
 * A ledger for that date is updated with compare-and-swap. Unpaid checkout
 * holds expire so an abandoned cart cannot block the day. A paid slot is
 * claimed before the payment is captured. Confirmed phone orders for the
 * same date count too. Test and canceled phone orders do not.
 *
 * If the count cannot be read or written, checkout fails closed: the server
 * refuses the order instead of guessing there is room.
 */

export const ORDER_CAP = 30;
export const HOLD_TTL_MS = 15 * 60 * 1000;
export const CAPACITY_ATTEMPTS = 64;

export const PHONE_DISPLAY = "(505) 895-9558";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONFIRMED_PHONE = new Set(["unpaid", "paid", "picked-up", "picked up", "pickedup"]);

export function soldOutMessage(dayLabel) {
  const day = dayLabel || "That day";
  return `${day} is sold out. Please choose another pickup day or call ${PHONE_DISPLAY}.`;
}

export function soldOutCaptureMessage(dayLabel) {
  const day = dayLabel || "That day";
  return `${day} is sold out. You have not been charged. Please choose another pickup day or call ${PHONE_DISPLAY}.`;
}

export const CAPACITY_UNAVAILABLE_MESSAGE = `Online ordering is unavailable right now. Please call ${PHONE_DISPLAY}.`;
export const CAPTURE_UNAVAILABLE_MESSAGE = `We could not confirm this pickup day. You have not been charged. Please call ${PHONE_DISPLAY}.`;

export function isIsoDate(value) {
  return ISO_DATE.test(String(value || ""));
}

export function longPickupLabel(isoDate) {
  if (!isIsoDate(isoDate)) return "";
  const d = new Date(isoDate + "T12:00:00Z");
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
}

function normText(value) {
  return String(value || "").toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ").trim();
}

/** Phone orders store a display date such as "Saturday, December 19". */
export function pickupTextMatchesDate(text, isoDate) {
  if (!isIsoDate(isoDate)) return false;
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (raw === isoDate) return true;
  const base = normText(longPickupLabel(isoDate));
  const n = normText(raw);
  if (!base) return false;
  if (n === base) return true;
  if (n === `${base} ${isoDate.slice(0, 4)}`) return true;
  return false;
}

/**
 * A phone order counts when it is a real order for this pickup date.
 * Unpaid phone orders are included: the kitchen is already cooking them.
 * Status or source "test", and canceled orders, are not.
 */
export function phoneOrderCountsToward(order, isoDate) {
  if (!order || typeof order !== "object") return false;
  const status = String(order.status || "").trim().toLowerCase();
  const source = String(order.source || "").trim().toLowerCase();
  if (source === "test" || status === "test" || status === "canceled" || status === "cancelled") return false;
  if (!CONFIRMED_PHONE.has(status)) return false;
  return pickupTextMatchesDate(order.pickupDate, isoDate);
}

export function countPhoneOrders(orders, isoDate) {
  const seen = new Set();
  let n = 0;
  for (const order of Array.isArray(orders) ? orders : []) {
    if (!phoneOrderCountsToward(order, isoDate)) continue;
    const id = String(order.id || "");
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    n += 1;
  }
  return n;
}

export function newHoldId() {
  return "h_" + crypto.randomUUID().replace(/-/g, "");
}

function asMs(now) {
  if (now instanceof Date) return now.getTime();
  const n = Number(now);
  return Number.isFinite(n) ? n : Date.now();
}

export function normalizeLedger(ledger, date) {
  const paid = [];
  const seen = new Set();
  const src = ledger && typeof ledger === "object" ? ledger : {};
  for (const id of Array.isArray(src.paid) ? src.paid : []) {
    const s = String(id || "");
    if (!s || seen.has(s)) continue;
    seen.add(s);
    paid.push(s);
  }
  const holds = [];
  const holdIds = new Set();
  for (const h of Array.isArray(src.holds) ? src.holds : []) {
    if (!h || typeof h !== "object") continue;
    const id = String(h.id || "");
    const expiresAt = Number(h.expiresAt);
    if (!id || holdIds.has(id) || !Number.isFinite(expiresAt)) continue;
    holdIds.add(id);
    holds.push({ id, orderId: h.orderId ? String(h.orderId) : null, expiresAt });
  }
  return { v: 1, date, paid, holds };
}

function prune(ledger, nowMs) {
  return { ...ledger, holds: ledger.holds.filter((h) => h.expiresAt > nowMs) };
}

export function usageCount(ledger, phoneCount, now) {
  const norm = prune(normalizeLedger(ledger, ledger?.date || ""), asMs(now));
  return norm.paid.length + norm.holds.length + (Number(phoneCount) || 0);
}

function conflictError() {
  const err = new Error("conflict");
  err.code = "conflict";
  return err;
}

/**
 * store:
 *   readLedger(date) -> { etag: string|null, ledger: object|null }
 *   writeLedger(date, ledger, etag) -> { etag }  throws { code: "conflict" }
 *   listPhoneOrders() -> object[]
 */
export function runCapacity(store) {
  async function commit(date, apply) {
    if (!isIsoDate(date)) return { ok: false, reason: "unavailable" };
    for (let attempt = 0; attempt < CAPACITY_ATTEMPTS; attempt++) {
      const phoneOrders = await store.listPhoneOrders();
      const phoneCount = countPhoneOrders(phoneOrders, date);
      const current = await store.readLedger(date);
      const outcome = apply(current.ledger, phoneCount);
      if (!outcome.write) return outcome;
      try {
        await store.writeLedger(date, outcome.ledger, current.etag);
        return outcome;
      } catch (err) {
        if (err?.code !== "conflict") throw err;
      }
    }
    return { ok: false, reason: "unavailable" };
  }

  return {
    async placeHold({ date, now = new Date() }) {
      const holdId = newHoldId();
      const t = asMs(now);
      return commit(date, (raw, phoneCount) => {
        const ledger = prune(normalizeLedger(raw, date), t);
        if (ledger.holds.some((h) => h.id === holdId)) return { write: false, ok: true, holdId, ledger };
        if (ledger.paid.length + ledger.holds.length + phoneCount >= ORDER_CAP) {
          return { write: false, ok: false, reason: "sold_out" };
        }
        ledger.holds.push({ id: holdId, orderId: null, expiresAt: t + HOLD_TTL_MS });
        return { write: true, ok: true, holdId, ledger };
      });
    },

    async attachHold({ date, holdId, orderId, now = new Date() }) {
      const t = asMs(now);
      return commit(date, (raw) => {
        const ledger = prune(normalizeLedger(raw, date), t);
        const hold = ledger.holds.find((h) => h.id === holdId);
        if (!hold) return { write: false, ok: false, reason: "missing_hold" };
        if (hold.orderId === orderId) return { write: false, ok: true, ledger };
        if (hold.orderId) return { write: false, ok: false, reason: "missing_hold" };
        hold.orderId = orderId;
        return { write: true, ok: true, ledger };
      });
    },

    async releaseHold({ date, holdId, now = new Date() }) {
      const t = asMs(now);
      return commit(date, (raw) => {
        const ledger = prune(normalizeLedger(raw, date), t);
        if (!ledger.holds.some((h) => h.id === holdId)) return { write: false, ok: true, ledger };
        ledger.holds = ledger.holds.filter((h) => h.id !== holdId);
        return { write: true, ok: true, ledger };
      });
    },

    async claimPaid({ date, orderId, now = new Date() }) {
      const t = asMs(now);
      return commit(date, (raw, phoneCount) => {
        const ledger = prune(normalizeLedger(raw, date), t);
        if (ledger.paid.includes(orderId)) return { write: false, ok: true, already: true, ledger };
        const mine = ledger.holds.findIndex((h) => h.orderId === orderId);
        const others = ledger.holds.filter((h) => h.orderId !== orderId);
        if (mine === -1 && ledger.paid.length + others.length + phoneCount >= ORDER_CAP) {
          return { write: false, ok: false, reason: "sold_out" };
        }
        if (mine !== -1) ledger.holds.splice(mine, 1);
        ledger.paid.push(orderId);
        return { write: true, ok: true, already: false, ledger };
      });
    },

    async releasePaid({ date, orderId, now = new Date() }) {
      const t = asMs(now);
      return commit(date, (raw) => {
        const ledger = prune(normalizeLedger(raw, date), t);
        if (!ledger.paid.includes(orderId)) return { write: false, ok: true, ledger };
        ledger.paid = ledger.paid.filter((id) => id !== orderId);
        return { write: true, ok: true, ledger };
      });
    },

    /** Record an order that is already paid, even if that reveals a count over the cap. */
    async ensurePaid({ date, orderId, now = new Date() }) {
      const t = asMs(now);
      return commit(date, (raw) => {
        const ledger = prune(normalizeLedger(raw, date), t);
        if (ledger.paid.includes(orderId)) return { write: false, ok: true, ledger };
        ledger.holds = ledger.holds.filter((h) => h.orderId !== orderId);
        ledger.paid.push(orderId);
        return { write: true, ok: true, ledger };
      });
    },

    async soldOutFlags(dates, now = new Date()) {
      const t = asMs(now);
      const phoneOrders = await store.listPhoneOrders();
      const soldOut = {};
      for (const day of ["friday", "saturday", "sunday"]) {
        const date = dates?.[day];
        if (!isIsoDate(date)) {
          soldOut[day] = true;
          continue;
        }
        const current = await store.readLedger(date);
        const ledger = prune(normalizeLedger(current.ledger, date), t);
        const phoneCount = countPhoneOrders(phoneOrders, date);
        soldOut[day] = ledger.paid.length + ledger.holds.length + phoneCount >= ORDER_CAP;
      }
      return { ok: true, soldOut };
    },
  };
}

export function unavailableCapacity() {
  const no = async () => ({ ok: false, reason: "unavailable" });
  return {
    placeHold: no,
    attachHold: no,
    releaseHold: async () => ({ ok: true }),
    claimPaid: no,
    releasePaid: async () => ({ ok: true }),
    ensurePaid: no,
    soldOutFlags: async () => ({ ok: false, soldOut: { friday: true, saturday: true, sunday: true } }),
  };
}

export { conflictError };
