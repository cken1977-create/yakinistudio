# Paradise Catering ABQ phone orders backend

Backend for Savannah, the Paradise Catering ABQ phone order line (Vapi assistant "Paradise Catering ABQ Orders").
Deployed as the Vercel project paradise-catering-orders (team brsa-registry) at
https://paradise-catering-orders.vercel.app. That Vercel project is not connected to GitHub: it is deployed
from this folder with the Vercel CLI, so merging a PR here does not deploy it by itself.

- POST /api/vapi: Vapi tool calls (check_order_window, price_order, submit_order) and, when the
  assistant's serverUrl points here with end-of-call-report, the end-of-call safety net. Requires the
  x-vapi-secret header (VAPI_WEBHOOK_SECRET).
- /orders?key=...: private order list (ORDERS_KEY). Orders are stored in the private Blob store under orders/.

## Menus and cutoffs (America/Denver)
- Friday and Saturday pickup: weekly menu (plates, bowls, add-ons).
- Sunday pickup: Soul Food Sunday only. Braised Oxtails plate $25, Smothered Turkey Wings plate $20
  (served over rice with cornbread, two sides from Mac & Cheese, Smoked Collards, Candied Yams; same side twice OK),
  extra side $4, dessert $5 (Peach Cobbler Pudding or Lemon Blueberry Cheesecake Pudding).
  Pickup Sunday 3:00-5:00 PM at 900 Valencia Dr SE, Albuquerque.
- Friday orders close Thursday 5:00 PM MT, Saturday orders close Friday 5:00 PM MT,
  Sunday (Soul Food Sunday) orders close Saturday 6:00 PM MT. submit_order rejects a closed pickup day and
  names the next available date.

## Tests
npm test
