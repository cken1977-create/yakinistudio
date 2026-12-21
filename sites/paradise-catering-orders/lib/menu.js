// Paradise Catering ABQ menu + pricing. Prices are fixed here; the AI never does the math.
export const PRICES = { plate: 25, bowl: 15, addon: 4, sweetTea: 2 };

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

function pick(value, options) {
  const v = norm(value);
  if (!v) return null;
  for (const o of options) {
    if (o.keys.some((k) => v.includes(k))) return o.label;
  }
  return null;
}

export const PLATE_ENTREES = [
  { label: "Bayou Stuffed Chicken", keys: ["bayou", "stuffed"] },
  { label: "Jerk Honey Butter Glazed Salmon with blackened shrimp", keys: ["salmon", "shrimp", "honey butter"] },
];
export const BOWL_ENTREES = [
  { label: "Green Chile Lemon Pepper", keys: ["green chile", "green chili", "lemon pepper"] },
  { label: "Jerk Chicken", keys: ["jerk chicken", "jerk"] },
];
export const DRINKS = [
  { label: "Blueberry lemonade", keys: ["blueberry"] },
  { label: "Strawberry lemonade", keys: ["strawberry"] },
  { label: "Mango lemonade", keys: ["mango"] },
  { label: "Sweet tea", keys: ["tea"] },
];
export const SIDES = [
  { label: "Vegetable medley", keys: ["vegetable", "veggie", "medley"] },
  { label: "Creole street corn", keys: ["corn", "creole"] },
];
export const DESSERTS = [
  { label: "Peach Cobbler Cheesecake Pudding", keys: ["peach", "cobbler"] },
  { label: "Lemon Blueberry Cheesecake Pudding", keys: ["lemon pound", "pound cake", "lemon", "blueberry cheesecake"] },
];
export const BASES = [
  { label: "Garlic mashed potatoes", keys: ["potato", "mashed", "garlic"] },
  { label: "Turmeric basil rice", keys: ["rice", "turmeric", "basil"] },
];

function qtyOf(q) {
  const n = Math.floor(Number(q ?? 1));
  return Number.isFinite(n) && n >= 1 && n <= 50 ? n : null;
}

// items: [{type:"plate"|"bowl"|"addon", entree, drink, side, dessert, base, addon, flavor, quantity}]
export function priceOrder(items) {
  const lines = [];
  const problems = [];
  if (!Array.isArray(items) || items.length === 0) problems.push("No items in the order yet.");
  (items || []).forEach((it, i) => {
    const n = i + 1;
    const type = norm(it?.type);
    const qty = qtyOf(it?.quantity);
    if (!qty) problems.push("Item " + n + ": quantity must be a whole number from 1 to 50.");
    const sfsFirst = isSfsType(type, it) ? priceSoulFoodItem(it, type, n, qty, problems) : undefined;
    if (sfsFirst !== undefined) {
      if (sfsFirst && qty) lines.push(sfsFirst);
    } else if (type === "plate") {
      const entree = pick(it.entree, PLATE_ENTREES);
      const drink = pick(it.drink, DRINKS);
      const side = pick(it.side, SIDES);
      const dessert = pick(it.dessert, DESSERTS);
      if (!entree) problems.push("Item " + n + " (plate): need the entree: Bayou Stuffed Chicken, or Jerk Honey Butter Glazed Salmon with blackened shrimp.");
      if (!drink) problems.push("Item " + n + " (plate): need the drink: blueberry, strawberry or mango lemonade, or sweet tea.");
      if (!side) problems.push("Item " + n + " (plate): need the side: vegetable medley or Creole street corn.");
      if (!dessert) problems.push("Item " + n + " (plate): need the dessert cup: Peach Cobbler Cheesecake Pudding, or Lemon Blueberry Cheesecake Pudding.");
      if (entree && drink && side && dessert && qty) lines.push({ type: "plate", item: entree, choices: { drink, side, dessert, includes: "garlic toast, mango pineapple slaw" }, quantity: qty, unitPrice: PRICES.plate, lineTotal: qty * PRICES.plate });
    } else if (type === "bowl") {
      const entree = pick(it.entree, BOWL_ENTREES);
      const base = pick(it.base, BASES);
      if (!entree) problems.push("Item " + n + " (bowl): need the bowl: Green Chile Lemon Pepper, or Jerk Chicken.");
      if (!base) problems.push("Item " + n + " (bowl): need the base: garlic mashed potatoes or turmeric basil rice.");
      if (entree && base && qty) lines.push({ type: "bowl", item: entree + " bowl", choices: { base }, quantity: qty, unitPrice: PRICES.bowl, lineTotal: qty * PRICES.bowl });
    } else if (type === "addon" || type === "add on" || type === "add-on") {
      const raw = norm(it.addon) + " " + norm(it.flavor);
      let label = null;
      if (raw.includes("dessert") || raw.includes("pudding") || raw.includes("cobbler") || raw.includes("pound")) {
        const d = pick(raw, DESSERTS);
        if (!d) problems.push("Item " + n + " (add-on dessert cup): need which one: Peach Cobbler Cheesecake Pudding, or Lemon Blueberry Cheesecake Pudding.");
        else label = d + " (dessert cup)";
      } else {
        const d = pick(raw, DRINKS);
        if (!d) problems.push("Item " + n + " (add-on): need which add-on: blueberry, strawberry or mango lemonade, sweet tea, or a dessert cup.");
        else label = d;
      }
      const unit = label === "Sweet tea" ? PRICES.sweetTea : PRICES.addon;
      if (label && qty) lines.push({ type: "addon", item: label, choices: {}, quantity: qty, unitPrice: unit, lineTotal: qty * unit });
    } else {
      const sfs = priceSoulFoodItem(it, type, n, qty, problems);
      if (sfs !== undefined) { if (sfs && qty) lines.push(sfs); }
      else problems.push("Item " + n + ": type must be plate, bowl, addon, sfs-plate, sfs-side or sfs-dessert.");
    }
  });
  const total = lines.reduce((s, l) => s + l.lineTotal, 0);
  return { ok: problems.length === 0, problems, lines, total };
}

// ---------------------------------------------------------------------------
// Soul Food Sunday (Sunday pickup only). Prices match paradiseabq.com checkout.
export const SFS_PRICES = { oxtails: 25, turkeyWings: 20, extraSide: 4, dessert: 5 };
export const SFS_PLATES = [
  { label: "Braised Oxtails plate (Soul Food Sunday)", keys: ["oxtail", "ox tail"], price: SFS_PRICES.oxtails },
  { label: "Smothered Turkey Wings plate (Soul Food Sunday)", keys: ["turkey"], price: SFS_PRICES.turkeyWings },
];
export const SFS_SIDES = [
  { label: "Mac & Cheese", keys: ["mac"] },
  { label: "Smoked Collards", keys: ["collard", "greens"] },
  { label: "Candied Yams", keys: ["yam"] },
];
export const SFS_DESSERTS = [
  { label: "Peach Cobbler Pudding", keys: ["peach", "cobbler"] },
  { label: "Lemon Blueberry Cheesecake Pudding", keys: ["lemon", "blueberry"] },
];
export const SFS_PICKUP = { time: "3:00-5:00 PM", place: "900 Valencia Dr SE, Albuquerque", text: "Sunday 3:00-5:00 PM at 900 Valencia Dr SE, Albuquerque" };
const SFS_SIDE_LIST = "Mac & Cheese, Smoked Collards, or Candied Yams";

function sfsPlateOf(it) {
  const e = norm(it?.entree) + " " + norm(it?.item) + " " + norm(it?.plate);
  for (const o of SFS_PLATES) if (o.keys.some((k) => e.includes(k))) return o;
  return null;
}

// Soul Food Sunday types: "sfs-plate", "sfs-side" (extra side), "sfs-dessert".
// Also accepts type "plate" with a Soul Food Sunday entree (Braised Oxtails / Smothered Turkey Wings),
// which is how the call analysis records them.
function isSfsType(type, it) {
  const t = type.replace(/-/g, " ");
  if (t.startsWith("sfs") || t.includes("soul food")) return true;
  if (type === "plate" && sfsPlateOf(it)) return true;
  return false;
}

// Finds each Soul Food Sunday side named in a text, in the order spoken. "mac twice" counts twice.
function sfsSidesIn(text) {
  const v = norm(text);
  if (!v) return [];
  const hits = [];
  for (const o of SFS_SIDES) for (const k of o.keys) {
    let i = v.indexOf(k);
    while (i !== -1) { hits.push({ i, label: o.label }); i = v.indexOf(k, i + k.length); }
  }
  hits.sort((a, b) => a.i - b.i);
  const out = hits.map((h) => h.label);
  if (out.length === 1 && /\b(twice|double|two|both)\b/.test(v)) out.push(out[0]);
  return out;
}

function sfsPlateSides(it) {
  const list = [];
  if (Array.isArray(it.sides)) for (const x of it.sides) list.push(...sfsSidesIn(x));
  if (it.side1 || it.side2) { list.push(...sfsSidesIn(it.side1), ...sfsSidesIn(it.side2)); }
  if (!list.length && it.side) list.push(...sfsSidesIn(it.side));
  return list;
}

// Returns undefined when the item is not a Soul Food Sunday item, null when it is one with problems, or the priced line.
function priceSoulFoodItem(it, type, n, qty, problems) {
  if (!isSfsType(type, it)) return undefined;
  const t = type.replace(/-/g, " ");
  const before = problems.length;
  const what = [it.addon, it.flavor, it.side, it.dessert, it.item, it.entree].map(norm).join(" ");
  const plate = sfsPlateOf(it);
  const wantsSide = t.includes("side") && !t.includes("plate");
  const wantsDessert = t.includes("dessert");
  if (plate && !wantsSide && !wantsDessert) {
    const sides = sfsPlateSides(it);
    if (sides.length < 2) problems.push("Item " + n + " (" + plate.label + "): need TWO sides from " + SFS_SIDE_LIST + ". The same side twice is okay.");
    if (problems.length > before) return null;
    return { type: "sfs-plate", menu: "soul-food-sunday", item: plate.label, choices: { side1: sides[0], side2: sides[1], includes: "served over rice with cornbread" }, quantity: qty, unitPrice: plate.price, lineTotal: qty * plate.price };
  }
  if (wantsDessert || (!wantsSide && (what.includes("dessert") || what.includes("pudding") || what.includes("cobbler") || what.includes("cheesecake")))) {
    const d = pick(what, SFS_DESSERTS);
    if (!d) { problems.push("Item " + n + " (Soul Food Sunday dessert): need which one: Peach Cobbler Pudding, or Lemon Blueberry Cheesecake Pudding."); return null; }
    return { type: "sfs-dessert", menu: "soul-food-sunday", item: d + " (Soul Food Sunday dessert)", choices: {}, quantity: qty, unitPrice: SFS_PRICES.dessert, lineTotal: qty * SFS_PRICES.dessert };
  }
  if (wantsSide || sfsSidesIn(what).length) {
    const sides = sfsSidesIn(what);
    if (!sides.length) { problems.push("Item " + n + " (Soul Food Sunday extra side): need which side: " + SFS_SIDE_LIST + "."); return null; }
    return { type: "sfs-side", menu: "soul-food-sunday", item: sides[0] + " (Soul Food Sunday extra side)", choices: {}, quantity: qty, unitPrice: SFS_PRICES.extraSide, lineTotal: qty * SFS_PRICES.extraSide };
  }
  problems.push("Item " + n + " (Soul Food Sunday): need the plate: Braised Oxtails ($25) or Smothered Turkey Wings ($20), or an extra side, or a dessert.");
  return null;
}

export function isSoulFoodLine(line) {
  return String(line?.type || "").startsWith("sfs-");
}

// ---------------------------------------------------------------------------
// Order windows, Albuquerque (America/Denver) time, matching paradiseabq.com:
// Friday pickup closes Thursday 5:00 PM MT, Saturday pickup closes Friday 5:00 PM MT,
// Sunday pickup (Soul Food Sunday) closes Saturday 6:00 PM MT.
const DENVER = "America/Denver";
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_IDS = ["friday", "saturday", "sunday"];
const DAY_NAMES = { friday: "Friday", saturday: "Saturday", sunday: "Sunday" };
export const DAY_CUTOFFS = {
  friday: { text: "Thursday 5:00 PM MT" },
  saturday: { text: "Friday 5:00 PM MT" },
  sunday: { text: "Saturday 6:00 PM MT" },
};
export const CUTOFFS_TEXT = "Friday orders close Thursday 5:00 PM MT, Saturday orders close Friday 5:00 PM MT, Sunday (Soul Food Sunday) orders close Saturday 6:00 PM MT";

export function denverParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: DENVER, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { weekday: WEEKDAY_INDEX[get("weekday")], year: Number(get("year")), month: Number(get("month")), day: Number(get("day")), hour: Number(get("hour")), minute: Number(get("minute")) };
}
function addDays(y, m, d, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}
function iso(p) { return p.year + "-" + String(p.month).padStart(2, "0") + "-" + String(p.day).padStart(2, "0"); }
function localKey(y, m, d, hour, minute) { return (((y * 100 + m) * 100 + d) * 100 + hour) * 100 + minute; }
function spoken(isoDate) {
  return new Date(isoDate + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
}

export function pickupDateClosed(isoDate, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ""))) return true;
  const [y, m, d] = isoDate.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const hour = weekday === 0 ? 18 : 17;
  const before = addDays(y, m, d, -1);
  const p = denverParts(now);
  return localKey(p.year, p.month, p.day, p.hour, p.minute) >= localKey(before.year, before.month, before.day, hour, 0);
}

// Same window as paradiseabq.com /api/checkout/config: the coming weekend stays on offer until
// Sunday's Saturday 6:00 PM cutoff passes; the Sunday date on offer rolls to the next Sunday then.
export function weekendWindow(now = new Date()) {
  const p = denverParts(now);
  const wd = p.weekday;
  const back = wd === 0 ? -2 : wd === 6 ? -1 : 5 - wd;
  let friday = addDays(p.year, p.month, p.day, back);
  if (pickupDateClosed(iso(addDays(friday.year, friday.month, friday.day, 2)), now)) friday = addDays(friday.year, friday.month, friday.day, 7);
  const ahead = (7 - wd) % 7;
  let sunday = addDays(p.year, p.month, p.day, ahead);
  if (pickupDateClosed(iso(sunday), now)) sunday = addDays(sunday.year, sunday.month, sunday.day, 7);
  const dates = { friday: iso(friday), saturday: iso(addDays(friday.year, friday.month, friday.day, 1)), sunday: iso(sunday) };
  const closed = {};
  for (const d of DAY_IDS) closed[d] = pickupDateClosed(dates[d], now);
  return { open: DAY_IDS.some((d) => !closed[d]), dates, closed };
}

export function orderWindow(nowMs = Date.now()) {
  const now = new Date(nowMs);
  const w = weekendWindow(now);
  const days = {};
  for (const d of DAY_IDS) {
    days[DAY_NAMES[d]] = {
      date: spoken(w.dates[d]),
      isoDate: w.dates[d],
      open: !w.closed[d],
      status: w.closed[d] ? "closed" : "open",
      cutoff: DAY_CUTOFFS[d].text,
      menu: d === "sunday" ? "Soul Food Sunday" : "weekly menu (plates, bowls, add-ons)",
      ...(d === "sunday" ? { pickup: SFS_PICKUP.text } : {}),
    };
  }
  const openDays = DAY_IDS.filter((d) => !w.closed[d]).map((d) => spoken(w.dates[d]));
  return {
    nowMountain: now.toLocaleString("en-US", { timeZone: DENVER, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) + " MT",
    // Kept for the current phone prompt: true while Friday pickup (Thursday 5:00 PM MT cutoff) is still open.
    thisWeekendOpen: !w.closed.friday,
    cutoff: CUTOFFS_TEXT,
    cutoffs: { Friday: DAY_CUTOFFS.friday.text, Saturday: DAY_CUTOFFS.saturday.text, Sunday: DAY_CUTOFFS.sunday.text },
    pickupDates: { Friday: spoken(w.dates.friday), Saturday: spoken(w.dates.saturday), Sunday: spoken(w.dates.sunday) },
    dates: { ...w.dates },
    closed: { ...w.closed },
    days,
    openPickupDays: openDays,
    tellCaller: openDays.length ? "Open for pickup: " + openDays.join("; ") + "." : "All pickup days are closed right now.",
  };
}

const MONTHS = { january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12 };
// A calendar date named by the caller, e.g. "Sunday, December 27", "December 27th" or "12/27". Null if none or not a real date.
function explicitDate(day, p) {
  const raw = String(day ?? "").toLowerCase();
  let y = null, m = null, d = null;
  let mm = raw.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (mm) { y = Number(mm[1]); m = Number(mm[2]); d = Number(mm[3]); }
  if (!mm) {
    mm = raw.match(/\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
    if (mm) { m = MONTHS[mm[1]]; d = Number(mm[2]); }
  }
  if (!mm) {
    mm = raw.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (mm) { m = Number(mm[1]); d = Number(mm[2]); if (mm[3]) y = Number(mm[3]) < 100 ? 2000 + Number(mm[3]) : Number(mm[3]); }
  }
  if (!m || !d || m > 12 || d > 31) return null;
  if (!y) { y = p.year; if (m < p.month - 6) y += 1; }
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return iso({ year: y, month: m, day: d });
}

function dayIdOf(day) {
  const d = norm(day);
  if (d.includes("fri")) return "friday";
  if (d.includes("sat")) return "saturday";
  if (d.includes("sun")) return "sunday";
  return null;
}

function plusWeek(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return iso(addDays(y, m, d, 7));
}

// Resolves the pickup day the caller asked for to the nearest upcoming date of that weekday (today counts).
// If that date's cutoff has passed, it is reported as closed (never silently moved to next week) and
// nextDate is the next date that weekday is available. "next Sunday" means the Sunday after the nearest one.
export function pickupFor(day, nowMs = Date.now()) {
  const now = new Date(nowMs);
  const p = denverParts(now);
  let id = dayIdOf(day);
  if (!id && explicitDate(day, p)) id = "friday"; // date only, e.g. "December 27"; the weekday comes from the date
  if (!id) return null;
  const target = { friday: 5, saturday: 6, sunday: 0 }[id];
  let date = iso(addDays(p.year, p.month, p.day, (target - p.weekday + 7) % 7));
  const explicit = explicitDate(day, p);
  if (explicit) date = explicit;
  else if (/\bnext\b/.test(norm(day))) date = plusWeek(date);
  let useId = id;
  if (explicit) {
    const [yy, mm2, dd] = date.split("-").map(Number);
    const wd = new Date(Date.UTC(yy, mm2 - 1, dd)).getUTCDay();
    const byWd = { 5: "friday", 6: "saturday", 0: "sunday" }[wd];
    if (!byWd) return null; // a date that is not a pickup day
    useId = byWd;
  }
  const closed = pickupDateClosed(date, now);
  let nextDate = date;
  while (pickupDateClosed(nextDate, now)) nextDate = plusWeek(nextDate);
  return { id: useId, day: DAY_NAMES[useId], date: spoken(date), isoDate: date, closed, open: !closed, nextDate: spoken(nextDate), nextIsoDate: nextDate, cutoff: DAY_CUTOFFS[useId].text, thisWeekend: !weekendWindow(now).closed.friday };
}

export function closedDayMessage(pickup) {
  const name = pickup.id === "sunday" ? "Sunday (Soul Food Sunday)" : pickup.day;
  return name + " pickup on " + pickup.date + " is closed. " + pickup.day + " orders close " + pickup.cutoff + ". The next available " + pickup.day + " pickup is " + pickup.nextDate + ".";
}

export function digitsOnly(p) {
  const d = String(p ?? "").replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
}

// Catering prices, LOCKED by Clarence Dec 15, 2026. Pickup price per guest. Minimum 10 guests.
// Standing catering menu APPROVED by Clarence Dec 15, 2026 (11:13 PM MT). Separate from the weekly plates.
export const CATERING = {
  lockedOn: "2026-12-15",
  standingMenuApprovedOn: "2026-12-15",
  minGuests: 10,
  packages: {
    gathering: { label: "The Gathering", meats: 1, sides: 2, includes: "1 meat, 2 sides of your choice, bread of your choice; dessert optional (+$3 per guest)" },
    spread: { label: "The Spread", meats: 2, sides: 3, includes: "2 meats, 3 sides of your choice, bread of your choice, salad of your choice; dessert optional (+$3 per guest)" },
    feast: { label: "The Feast", meats: 3, sides: 3, includes: "3 meats, 3 sides of your choice, bread of your choice, salad of your choice, 1 dessert of your choice" },
  },
  // pickup price per guest by package and tier
  prices: {
    gathering: { 1: 17, 2: 21, 3: 23, 4: 29 },
    spread: { 1: 24, 2: 28, 3: 30, 4: 36 },
    feast: { 1: 29, 2: 33, 3: 35, 4: 39 },
  },
  tiers: {
    1: ["chicken thigh", "chicken breast", "chicken leg quarter", "jerk chicken", "wings", "pulled pork"],
    2: ["pork ribs", "smoked sausage", "catfish", "turkey breast"],
    3: ["sirloin", "flank steak", "shrimp", "lamb", "brisket", "Bayou Stuffed Chicken"],
    4: ["beef short rib", "salmon", "salmon with blackened shrimp", "oxtail"],
  },
  // Tier 4 meats offered only with The Gathering (1 meat)
  gatheringOnlyMeats: ["oxtail", "salmon with blackened shrimp"],
  choices: {
    sides: {
      standard: ["red beans and rice", "smothered greens", "candied yams", "garlic mashed potatoes", "turmeric basil rice", "vegetable medley", "Creole street corn", "baked mac and cheese", "dirty rice", "jambalaya rice", "cabbage", "potato salad", "black-eyed peas", "fried okra", "cornbread dressing", "Cajun potatoes"],
      premium: ["green beans with smoked turkey", "sausage over rice"],
    },
    salads: ["mango pineapple slaw", "classic coleslaw", "garden salad", "pasta salad", "Cajun potato salad"],
    breads: ["garlic toast", "cornbread", "honey butter rolls", "Hawaiian rolls"],
    desserts: ["Peach Cobbler Cheesecake Pudding", "Lemon Blueberry Cheesecake Pudding", "peach cobbler", "sweet potato pie", "pound cake", "red velvet cake", "bread pudding", "butter cake"],
    drinks: ["blueberry lemonade", "strawberry lemonade", "mango lemonade", "sweet tea"],
  },
  premiumSideAddPerGuest: 2,
  dessertAddPerGuest: 3, // The Gathering and The Spread only; The Feast includes 1 dessert
  service: {
    pickup: { label: "Pickup", addPerGuest: 0 },
    dropoff: { label: "Drop-off", addPerGuest: 2 },
    full: { label: "Full service", addPerGuest: 6 },
  },
  depositNote: "Deposit and final details confirmed when we call you back.",
};

const MEAT_KEYS = [
  [4, "salmon with blackened shrimp", ["salmon with blackened shrimp", "salmon and shrimp", "salmon shrimp"]],
  [4, "beef short rib", ["short rib"]],
  [4, "oxtail", ["oxtail", "ox tail"]],
  [4, "salmon", ["salmon"]],
  [3, "Bayou Stuffed Chicken", ["bayou", "stuffed chicken"]],
  [3, "flank steak", ["flank"]],
  [3, "sirloin", ["sirloin"]],
  [3, "shrimp", ["shrimp"]],
  [3, "lamb", ["lamb"]],
  [3, "brisket", ["brisket"]],
  [2, "pork ribs", ["rib"]],
  [2, "smoked sausage", ["sausage", "andouille"]],
  [2, "catfish", ["catfish"]],
  [2, "turkey breast", ["turkey"]],
  [1, "chicken leg quarter", ["leg quarter"]],
  [1, "chicken thigh", ["thigh"]],
  [1, "chicken breast", ["breast"]],
  [1, "jerk chicken", ["jerk"]],
  [1, "wings", ["wing"]],
  [1, "pulled pork", ["pulled pork", "pork"]],
  [1, "chicken", ["chicken"]],
];

export function cateringMeat(name) {
  const v = norm(name);
  if (!v) return null;
  for (const [tier, label, keys] of MEAT_KEYS) if (keys.some((k) => v.includes(k))) return { meat: label, tier };
  return null;
}

function cateringPackage(p) {
  const v = norm(p);
  if (v.includes("gathering") || v === "package 1") return "gathering";
  if (v.includes("spread") && !v.includes("bowl") && !v.includes("plate")) return "spread";
  if (v.includes("feast")) return "feast";
  // earlier names, kept as aliases
  if (v.includes("bowl")) return "gathering";
  if (v.includes("plate")) return "spread";
  return null;
}

function listOf(x) {
  return Array.isArray(x) ? x : x ? [x] : [];
}

function isPremiumSide(x) {
  const v = norm(x);
  return CATERING.choices.sides.premium.some((q) => v.includes(norm(q)));
}

function cateringService(s) {
  const v = norm(s);
  if (!v || v.includes("pick")) return "pickup";
  if (v.includes("drop")) return "dropoff";
  if (v.includes("full") || v.includes("staff")) return "full";
  return null;
}

// req: {package, meats:[..], guests, service, sides:[..], dessert}. Tier is the highest tier among the meats chosen.
// Oxtail and salmon with blackened shrimp only with The Gathering. Premium side: +$2 per guest (once).
// Dessert add-on: +$3 per guest on The Gathering and The Spread; The Feast includes 1 dessert.
export function priceCatering(req = {}) {
  const problems = [];
  const pkg = cateringPackage(req.package);
  if (!pkg) problems.push("Need the package: The Gathering, The Spread, or The Feast.");
  const guests = Math.floor(Number(req.guests));
  if (!Number.isFinite(guests) || guests < 1) problems.push("Need the guest count.");
  else if (guests < CATERING.minGuests) problems.push("Catering minimum is " + CATERING.minGuests + " guests.");
  const svc = cateringService(req.service);
  if (!svc) problems.push("Need the service: pickup, drop-off, or full service.");
  const rawMeats = listOf(req.meats);
  const meats = [];
  if (rawMeats.length === 0) problems.push("Need the meat choice.");
  for (const m of rawMeats) {
    const hit = cateringMeat(m);
    if (!hit) problems.push("Meat not on the catering list: " + String(m));
    else meats.push(hit);
  }
  if (pkg) {
    const want = CATERING.packages[pkg].meats;
    if (meats.length > 0 && meats.length !== want) problems.push(CATERING.packages[pkg].label + " needs " + want + (want === 1 ? " meat." : " meats."));
    if (pkg !== "gathering") {
      for (const m of meats) if (CATERING.gatheringOnlyMeats.includes(m.meat)) problems.push(m.meat[0].toUpperCase() + m.meat.slice(1) + " is offered only with The Gathering. Choose The Gathering or a different meat.");
    }
  }
  if (problems.length) return { ok: false, problems };
  const tier = Math.max(...meats.map((m) => m.tier));
  const base = CATERING.prices[pkg][tier];
  const add = CATERING.service[svc].addPerGuest;
  const sides = listOf(req.sides);
  const premiumSides = sides.filter(isPremiumSide);
  const premiumAdd = premiumSides.length ? CATERING.premiumSideAddPerGuest : 0;
  const wantsDessert = req.dessert === true || (typeof req.dessert === "string" && norm(req.dessert) !== "" && !["no", "none", "false"].includes(norm(req.dessert)));
  const dessertAdd = wantsDessert && pkg !== "feast" ? CATERING.dessertAddPerGuest : 0;
  const perGuest = base + add + premiumAdd + dessertAdd;
  return {
    ok: true,
    problems: [],
    package: CATERING.packages[pkg].label,
    meats: meats.map((m) => m.meat),
    tier,
    service: CATERING.service[svc].label,
    guests,
    pickupPricePerGuest: base,
    serviceAddPerGuest: add,
    premiumSides,
    premiumSideAddPerGuest: premiumAdd,
    dessert: wantsDessert ? (typeof req.dessert === "string" ? req.dessert : true) : null,
    dessertAddPerGuest: dessertAdd,
    perGuest,
    total: perGuest * guests,
    estimateOnly: true,
    depositNote: CATERING.depositNote,
  };
}
