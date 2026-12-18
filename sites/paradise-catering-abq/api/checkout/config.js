import { credentials, paypalEnv } from "../../lib/paypal.mjs";
import { orderingWindow, menu, DRINKS, PLATE_SIDES, DESSERTS, BOWL_BASES, PICKUP_DAYS, SOUL_FOOD_SIDES, SOUL_FOOD_DESSERTS, SOUL_FOOD_SUNDAY_CUTOFF } from "../../lib/pricing.mjs";
import { sendJson } from "../../lib/http.mjs";
import { capacityFromEnv } from "../../lib/capacity-blob.mjs";
import { checkoutNow, testSoldOutDays } from "../../lib/checkout-clock.mjs";

/** Public checkout settings: the browser client id (public by design), window status, menu choices, sold-out days. */
export async function handleConfig(req, res, deps = {}) {
  if (req.method !== "GET") return sendJson(res, 405, { error: "method_not_allowed" });
  const creds = deps.credentials ? deps.credentials() : credentials();
  const now = deps.now || checkoutNow();
  const w = orderingWindow(now());
  const table = menu();
  const items = Object.fromEntries(Object.entries(table).map(([id, it]) => [id, { name: it.name, kind: it.kind, price: it.cents / 100 }]));
  let capacityAvailable = false;
  let soldOut = { friday: false, saturday: false, sunday: false };
  try {
    const capacity = deps.capacity || (await capacityFromEnv());
    const flags = await capacity.soldOutFlags(w.dates, now());
    if (flags.ok) {
      capacityAvailable = true;
      soldOut = flags.soldOut;
    }
  } catch (err) {
    console.error("capacity config failed", err?.code || err?.name || "error");
    capacityAvailable = false;
  }
  const forcedSoldOut = testSoldOutDays();
  if (forcedSoldOut.length) {
    // Preview-only: show the forced sold-out days even if the count cannot be read.
    if (!capacityAvailable) soldOut = { friday: false, saturday: false, sunday: false };
    capacityAvailable = true;
    for (const day of forcedSoldOut) soldOut[day] = true;
  }
  const closed = { ...(w.closed || {}) };
  return sendJson(res, 200, {
    available: Boolean(creds),
    clientId: creds ? creds.id : null,
    env: deps.paypalEnv ? deps.paypalEnv() : paypalEnv(),
    open: w.open,
    dates: w.dates,
    cutoff: w.cutoff,
    cutoffs: w.cutoffs,
    closed,
    capacityAvailable,
    soldOut,
    items,
    choices: { drinks: DRINKS, sides: PLATE_SIDES, desserts: DESSERTS, bases: BOWL_BASES, days: PICKUP_DAYS, soulFoodSides: SOUL_FOOD_SIDES, soulFoodDesserts: SOUL_FOOD_DESSERTS },
    soulFoodSundayCutoff: SOUL_FOOD_SUNDAY_CUTOFF.text,
  });
}

export default function handler(req, res) {
  return handleConfig(req, res);
}
