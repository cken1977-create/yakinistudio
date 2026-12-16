/**
 * Server-side calls to the payment provider. The secret never leaves the server.
 * PAYPAL_ENV=sandbox switches to the sandbox host; anything else is live.
 */
const HOSTS = {
  live: "https://api-m.paypal.com",
  sandbox: "https://api-m.sandbox.paypal.com",
};

export function paypalEnv() {
  return String(process.env.PAYPAL_ENV || "live").toLowerCase() === "sandbox" ? "sandbox" : "live";
}

export function paypalHost() {
  return HOSTS[paypalEnv()];
}

export function credentials() {
  const id = process.env.PAYPAL_YAKINI_CLIENT_ID || "";
  const secret = process.env.PAYPAL_YAKINI_SECRET || "";
  if (!id || !secret) return null;
  return { id, secret };
}

async function accessToken() {
  const creds = credentials();
  if (!creds) {
    const err = new Error("Checkout is not configured.");
    err.status = 503;
    err.code = "not_configured";
    throw err;
  }
  const res = await fetch(paypalHost() + "/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(creds.id + ":" + creds.secret).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const err = new Error("Could not reach checkout.");
    err.status = 502;
    err.code = "auth_failed";
    throw err;
  }
  return data.access_token;
}

async function call(path, body, extraHeaders = {}) {
  const token = await accessToken();
  const res = await fetch(paypalHost() + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function createPaymentOrder(order, requestId) {
  return call("/v2/checkout/orders", order, requestId ? { "PayPal-Request-Id": requestId } : {});
}

export function getPaymentOrder(id) {
  return call("/v2/checkout/orders/" + encodeURIComponent(id));
}

export function capturePaymentOrder(id) {
  return call("/v2/checkout/orders/" + encodeURIComponent(id) + "/capture", {});
}
