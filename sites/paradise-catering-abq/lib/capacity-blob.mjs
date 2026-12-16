/**
 * Ledger storage on the existing private order store.
 *
 * Production writes capacity/<YYYY-MM-DD>.json. Preview and local development
 * use a different prefix so a test checkout cannot take a live slot.
 * Phone orders stay under orders/ and are only read.
 *
 * Writes use compare-and-swap (ifMatch). The first create for a date uses
 * allowOverwrite: false so two checkouts cannot both create the ledger.
 * Missing BLOB_READ_WRITE_TOKEN fails closed.
 */

import { runCapacity, unavailableCapacity, isIsoDate, conflictError } from "./capacity.mjs";

const PAGE_CAP = 50;

export function ledgerPrefix(env = process.env) {
  const name = String(env.VERCEL_ENV || "development");
  if (name === "production") return "capacity/";
  if (name === "preview") return "capacity-preview/";
  if (name === "development") return "capacity-development/";
  return "capacity-other/";
}

export function blobToken(env = process.env) {
  return String(env.BLOB_READ_WRITE_TOKEN || "").trim();
}

function unreadable(message) {
  const err = new Error(message || "unreadable");
  err.code = "unreadable";
  return err;
}

function isNotFound(err) {
  const name = err?.name || "";
  if (name === "BlobNotFoundError") return true;
  return /does not exist/i.test(String(err?.message || ""));
}

function isConflict(err) {
  if (!err) return false;
  if (err.code === "conflict") return true;
  if (err.name === "BlobPreconditionFailedError") return true;
  const msg = String(err.message || "").toLowerCase();
  if (msg.includes("already exists") || msg.includes("precondition") || msg.includes("etag mismatch")) return true;
  const status = err.status || err.statusCode;
  return status === 409 || status === 412;
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Math.min(limit, items.length);
  async function worker() {
    while (next < items.length) {
      const idx = next;
      next += 1;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

export function createBlobCapacity(client, { token, prefix, pageSize = 1000 } = {}) {
  if (!prefix || prefix.startsWith("orders")) throw new Error("bad ledger prefix");
  const auth = { token };

  function pathname(date) {
    if (!isIsoDate(date)) throw unreadable("bad date");
    return prefix + date + ".json";
  }

  async function readLedger(date) {
    const got = await client.get(pathname(date), { access: "private", useCache: false, ...auth });
    if (!got) return { etag: null, ledger: null };
    if (got.statusCode === 304 || !got.stream || !got.blob?.etag) throw unreadable("ledger unreadable");
    const text = await new Response(got.stream).text();
    try {
      return { etag: got.blob.etag, ledger: JSON.parse(text) };
    } catch {
      throw unreadable("ledger unreadable");
    }
  }

  async function writeLedger(date, ledger, etag) {
    const path = pathname(date);
    const body = JSON.stringify(ledger);
    const common = {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 60,
      multipart: false,
      ...auth,
    };
    try {
      const blob = etag
        ? await client.put(path, body, { ...common, allowOverwrite: true, ifMatch: etag })
        : await client.put(path, body, { ...common, allowOverwrite: false });
      if (!blob?.etag) throw unreadable("ledger write missing etag");
      return { etag: blob.etag };
    } catch (err) {
      if (err?.code === "unreadable") throw err;
      if (isConflict(err)) throw conflictError();
      try {
        const probed = await client.get(path, { access: "private", useCache: false, ...auth });
        if (probed) throw conflictError();
      } catch (probeErr) {
        if (probeErr?.code === "conflict") throw probeErr;
        if (!isNotFound(probeErr)) throw err;
      }
      throw err;
    }
  }

  async function listPhoneOrders() {
    const orders = [];
    let cursor;
    for (let page = 0; page < PAGE_CAP; page++) {
      const res = await client.list({ prefix: "orders/", cursor, limit: pageSize, ...auth });
      const blobs = (res?.blobs || []).filter((b) => b?.pathname && b.pathname.startsWith("orders/") && b.pathname.endsWith(".json"));
      const parsed = await mapPool(blobs, 8, async (b) => {
        let got;
        try {
          got = await client.get(b.pathname, { access: "private", useCache: false, ...auth });
        } catch (err) {
          if (isNotFound(err)) return null;
          throw err;
        }
        if (!got || !got.stream) return null;
        try {
          return JSON.parse(await new Response(got.stream).text());
        } catch {
          return null;
        }
      });
      for (const order of parsed) if (order && typeof order === "object") orders.push(order);
      if (!res?.hasMore) return orders;
      if (!res.cursor || res.cursor === cursor) throw unreadable("phone order list did not advance");
      cursor = res.cursor;
    }
    throw unreadable("phone order list truncated");
  }

  return runCapacity({ readLedger, writeLedger, listPhoneOrders });
}

export async function capacityFromEnv(env = process.env) {
  const token = blobToken(env);
  if (!token) return unavailableCapacity();
  const client = await import("@vercel/blob");
  return createBlobCapacity(client, { token, prefix: ledgerPrefix(env) });
}
