/**
 * Paradise Catering ABQ — server-side menu, price table and order rules.
 *
 * This is the ONLY place the checkout prices come from. The browser sends item
 * ids, quantities and choices; the server looks up every price here and builds
 * the payment amount itself. Nothing priced by the browser is trusted.
 *
 * Prices are whole US cents.
 */
import * as siteConfig from "../site.config.mjs";

/** Add-on drink flavors double as the included plate drink choices. */
export const DRINKS = [
  { id: "blueberry-lemonade", label: "Blueberry lemonade" },
  { id: "strawberry-lemonade", label: "Strawberry lemonade" },
  { id: "mango-lemonade", label: "Mango lemonade" },
  { id: "sweet-tea", label: "Sweet tea" },
];

export const PLATE_SIDES = [
  { id: "vegetable-medley", label: "Vegetable medley" },
  { id: "creole-street-corn", label: "Creole street corn" },
];

export const DESSERTS = [
  { id: "peach-cobbler-pudding", label: "Peach Cobbler Cheesecake Pudding" },
  { id: "lemon-pound-cake-pudding", label: "Lemon Blueberry Cheesecake Pudding" },
];

export const BOWL_BASES = [
  { id: "garlic-mashed-potatoes", label: "Garlic mashed potatoes" },
  { id: "turmeric-basil-rice", label: "Turmeric basil rice" },
];

export const PICKUP_DAYS = [
  { id: "friday", label: "Friday" },
  { id: "saturday", label: "Saturday" },
  { id: "sunday", label: "Sunday" },
];

/** Choices each kind of item must carry. */
export const CHOICE_RULES = {
  plate: [
    { key: "drink", label: "Drink", options: DRINKS },
    { key: "side", label: "Side", options: PLATE_SIDES },
    { key: "dessert", label: "Mini dessert cup", options: DESSERTS },
  ],
  bowl: [{ key: "base", label: "Base", options: BOWL_BASES }],
  lemonade: [],
  tea: [],
  dessert: [{ key: "dessert", label: "Dessert cup", options: DESSERTS }],
};

function dollars(text, fallbackCents) {
  const m = String(text ?? "").match(/(\d+(?:\.\d{1,2})?)/);
  if (!m) return fallbackCents;
  return Math.round(Number(m[1]) * 100);
}

/**
 * The menu. Display prices on the page come from site.config.mjs; the checkout
 * reads the same fields so the page and the charge can never drift apart.
 */
export function menu(cfg = siteConfig) {
  const plate = dollars(cfg.PLATE_PRICE, 2500);
  const bowl = dollars(cfg.BOWL_PRICE, 1500);
  const addon = dollars(cfg.ADDON_PRICE, 400);
  const sweetTea = dollars(cfg.SWEET_TEA_PRICE, 200);
  return {
    "bayou-stuffed-chicken": { name: "Bayou Stuffed Chicken", kind: "plate", cents: plate },
    "jerk-honey-butter-salmon": { name: "Jerk Honey Butter Glazed Salmon with blackened shrimp", kind: "plate", cents: plate },
    "green-chile-lemon-pepper-bowl": { name: "Green Chile Lemon Pepper Bowl", kind: "bowl", cents: bowl },
    "jerk-chicken-bowl": { name: "Jerk Chicken Bowl", kind: "bowl", cents: bowl },
    "blueberry-lemonade": { name: "Blueberry lemonade", kind: "lemonade", cents: addon },
    "strawberry-lemonade": { name: "Strawberry lemonade", kind: "lemonade", cents: addon },
    "mango-lemonade": { name: "Mango lemonade", kind: "lemonade", cents: addon },
    "sweet-tea": { name: "Sweet tea", kind: "tea", cents: sweetTea },
    "dessert-cup": { name: "Dessert cup", kind: "dessert", cents: addon },
  };
}

export const MAX_QTY_PER_LINE = 50;
export const MAX_LINES = 40;

export class OrderError extends Error {
  constructor(message, status = 400, code = "invalid_order") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function money(cents) {
  return (cents / 100).toFixed(2);
}

function cleanText(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function labelFor(options, id) {
  const found = options.find((o) => o.id === id);
  return found ? found.label : null;
}

/**
 * Validate a cart and price it from the server price table.
 * Input: { items: [{ id, qty, choices: { drink?, side?, dessert?, base? } }] }
 * Any price, total or amount sent by the browser is ignored.
 */
export function priceCart(input, cfg = siteConfig) {
  const table = menu(cfg);
  const items = Array.isArray(input?.items) ? input.items : null;
  if (!items || items.length === 0) throw new OrderError("Your cart is empty.");
  if (items.length > MAX_LINES) throw new OrderError("Too many different items in one order.");

  const lines = items.map((raw, index) => {
    const id = typeof raw?.id === "string" ? raw.id : "";
    const item = Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
    if (!item) throw new OrderError(`Item ${index + 1} is not on the menu.`);
    const qty = raw?.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
      throw new OrderError(`Quantity for ${item.name} must be a whole number from 1 to ${MAX_QTY_PER_LINE}.`);
    }
    const given = raw?.choices && typeof raw.choices === "object" ? raw.choices : {};
    const rules = CHOICE_RULES[item.kind];
    const choices = [];
    for (const rule of rules) {
      const label = labelFor(rule.options, given[rule.key]);
      if (!label) throw new OrderError(`Choose a ${rule.label.toLowerCase()} for ${item.name}.`);
      choices.push({ key: rule.key, label: rule.label, value: label });
    }
    // Bowls never carry a dessert; plates always carry their included mini dessert.
    if (item.kind === "bowl" && given.dessert) {
      throw new OrderError("Bowls do not come with a dessert. Add a dessert cup instead.");
    }
    const lineCents = item.cents * qty;
    return {
      id,
      name: item.name,
      kind: item.kind,
      qty,
      unitCents: item.cents,
      lineCents,
      choices,
      choiceText: choices.map((c) => `${c.label}: ${c.value}`).join(", "),
    };
  });

  const subtotalCents = lines.reduce((sum, l) => sum + l.lineCents, 0);
  if (subtotalCents <= 0) throw new OrderError("Your cart is empty.");
  return { lines, subtotalCents, totalCents: subtotalCents, currency: "USD" };
}

/** Customer details: name, phone and email required (the order confirmation goes by email). Pickup day required. */
export function validateCustomer(input) {
  const c = input?.customer && typeof input.customer === "object" ? input.customer : {};
  const name = cleanText(c.name, 80);
  const phone = cleanText(c.phone, 30);
  const email = cleanText(c.email, 120);
  const pickupDay = typeof input?.pickupDay === "string" ? input.pickupDay.trim().toLowerCase() : "";
  if (name.length < 2) throw new OrderError("Please enter your name.");
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) throw new OrderError("Please enter a phone number we can reach you at.");
  if (!email) throw new OrderError("Please enter your email so we can send your order confirmation.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new OrderError("That email address does not look right.");
  const day = PICKUP_DAYS.find((d) => d.id === pickupDay);
  if (!day) throw new OrderError("Please choose a pickup day: Friday, Saturday or Sunday.");
  return { name, phone, email, pickupDay: day.id, pickupLabel: day.label };
}

const DENVER = "America/Denver";
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function denverParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: DENVER,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return {
    weekday: WEEKDAY_INDEX[get("weekday")],
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

function addDays(y, m, d, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

function iso(p) {
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * Ordering window for weekend pickup, Albuquerque time.
 * Orders for a weekend close Thursday 5:00 PM. From Thursday 5:00 PM through
 * Sunday, online checkout for that weekend is closed and opens again Monday
 * for the next weekend.
 */
export function orderingWindow(now = new Date()) {
  const p = denverParts(now);
  const wd = p.weekday;
  const afterThursdayCutoff = wd === 4 && (p.hour > 17 || (p.hour === 17 && p.minute >= 0));
  const open = wd === 1 || wd === 2 || wd === 3 || (wd === 4 && !afterThursdayCutoff);
  // Friday of the weekend being ordered (only meaningful while open).
  const daysToFriday = (5 - wd + 7) % 7;
  const friday = addDays(p.year, p.month, p.day, daysToFriday === 0 && wd !== 5 ? 7 : daysToFriday);
  const dates = {
    friday: iso(friday),
    saturday: iso(addDays(friday.year, friday.month, friday.day, 1)),
    sunday: iso(addDays(friday.year, friday.month, friday.day, 2)),
  };
  return { open, dates, cutoff: "Thursday 5:00 PM MST" };
}

export function assertOrderingOpen(now = new Date()) {
  const w = orderingWindow(now);
  if (!w.open) {
    throw new OrderError(
      "Online ordering for this weekend closed Thursday at 5:00 PM MST. Call (505) 895-9558 and we'll help.",
      409,
      "ordering_closed",
    );
  }
  return w;
}

/** Short text for the payment record: who, phone, pickup day. Max 127 chars. */
export function orderSummaryText(customer, window) {
  const date = window?.dates?.[customer.pickupDay] ?? "";
  const bits = [
    `Pickup ${customer.pickupLabel}${date ? " " + date : ""}`,
    customer.name,
    customer.phone,
  ];
  if (customer.email) bits.push(customer.email);
  return bits.join(" | ").slice(0, 127);
}

function clip(text, max) {
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}

/** Build the payment order body from server-priced lines. */
export function buildPaymentOrder(priced, customer, window) {
  const items = priced.lines.map((l) => ({
    name: clip(l.name, 127),
    ...(l.choiceText ? { description: clip(l.choiceText, 127) } : {}),
    quantity: String(l.qty),
    unit_amount: { currency_code: "USD", value: money(l.unitCents) },
    category: "PHYSICAL_GOODS",
  }));
  return {
    intent: "CAPTURE",
    purchase_units: [
      {
        description: orderSummaryText(customer, window),
        custom_id: clip(`${customer.pickupLabel}|${customer.phone}|${customer.name}`, 127),
        amount: {
          currency_code: "USD",
          value: money(priced.totalCents),
          breakdown: { item_total: { currency_code: "USD", value: money(priced.subtotalCents) } },
        },
        items,
      },
    ],
    payment_source: undefined,
  };
}
