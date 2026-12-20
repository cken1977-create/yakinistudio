// Order alert email to Clarence's own address only. Sends only when RESEND_API_KEY and ALERT_FROM are set.
const TO = "cken1977@gmail.com";
export async function alertClarence(order) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.ALERT_FROM;
  if (!key || !from) return { sent: false, reason: "email sender not configured" };
  const lines = order.lines.map((l) => "- " + l.quantity + " x " + l.item + (Object.keys(l.choices || {}).length ? " (" + Object.entries(l.choices).filter(([k]) => k !== "includes").map(([k, v]) => k + ": " + v).join(", ") + ")" : "") + " = $" + l.lineTotal).join("\n");
  const text = "New phone order " + order.id + " - " + order.status.toUpperCase() + "\n\n" +
    "Name: " + order.customerName + "\nPhone: " + order.customerPhone + "\nPickup: " + order.pickupDay + ", " + order.pickupDate + (order.pickupDetails ? "\nPickup details: " + order.pickupDetails : "") + (order.menu ? "\nMenu: " + order.menu : "") + (order.capturedBy ? "\nCaptured by: " + order.capturedBy + " (submit_order did not save it during the call)" : "") + "\n\n" + lines +
    "\n\nTotal: $" + order.total + "\nPayment: UNPAID (send the pay link)\n" + (order.notes ? "Notes: " + order.notes + "\n" : "") +
    "\nAll orders: " + (process.env.ORDERS_PAGE_URL || "");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [TO], subject: (order.status === "callback" ? "Phone order NOT saved - call back " : "Phone order ") + order.id + ": $" + order.total + " " + order.pickupDay + (order.menu ? " " + order.menu : "") + (order.status === "callback" ? "" : " (UNPAID)"), text }),
  });
  return { sent: r.ok, status: r.status };
}
