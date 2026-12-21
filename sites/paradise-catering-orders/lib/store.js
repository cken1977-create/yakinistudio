import { put, list, get, del } from "@vercel/blob";
const PREFIX = "orders/";

export async function saveOrder(order) {
  await put(PREFIX + order.id + ".json", JSON.stringify(order, null, 2), {
    access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true,
  });
  return order;
}

export async function readOrder(id) {
  const r = await get(PREFIX + id + ".json", { access: "private", useCache: false });
  if (!r) return null;
  const text = await new Response(r.stream).text();
  return JSON.parse(text);
}

export async function listOrders() {
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
    for (const b of page.blobs) {
      try {
        const r = await get(b.pathname, { access: "private", useCache: false });
        if (r) {
          const o = JSON.parse(await new Response(r.stream).text());
          if (o && o.status !== "marker") out.push(o); // end-of-call dedupe markers are not orders
        }
      } catch (e) { /* skip unreadable */ }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return out;
}

export async function deleteOrder(id) {
  await del(PREFIX + id + ".json");
}
