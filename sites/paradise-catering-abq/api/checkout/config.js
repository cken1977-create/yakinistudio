import { credentials, paypalEnv } from "../../lib/paypal.mjs";
import { orderingWindow, menu, DRINKS, PLATE_SIDES, DESSERTS, BOWL_BASES, PICKUP_DAYS } from "../../lib/pricing.mjs";
import { sendJson } from "../../lib/http.mjs";

/** Public checkout settings: the browser client id (public by design), window status, menu choices. */
export default function handler(req, res) {
  if (req.method !== "GET") return sendJson(res, 405, { error: "method_not_allowed" });
  const creds = credentials();
  const w = orderingWindow();
  const table = menu();
  const items = Object.fromEntries(Object.entries(table).map(([id, it]) => [id, { name: it.name, kind: it.kind, price: it.cents / 100 }]));
  return sendJson(res, 200, {
    available: Boolean(creds),
    clientId: creds ? creds.id : null,
    env: paypalEnv(),
    open: w.open,
    dates: w.dates,
    cutoff: w.cutoff,
    items,
    choices: { drinks: DRINKS, sides: PLATE_SIDES, desserts: DESSERTS, bases: BOWL_BASES, days: PICKUP_DAYS },
  });
}
