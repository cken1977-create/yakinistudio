/**
 * Clock and sold-out overrides for preview smoke tests.
 *
 * PARADISE_TEST_NOW (an ISO timestamp) and PARADISE_TEST_SOLD_OUT (for example
 * "friday,saturday" or "all") are read only when VERCEL_ENV is "preview".
 * Production and local development always use the real clock and the real count.
 */

export function testOverridesAllowed(env = process.env) {
  return String(env.VERCEL_ENV || "") === "preview";
}

export function checkoutNow(env = process.env) {
  if (testOverridesAllowed(env)) {
    const raw = String(env.PARADISE_TEST_NOW || "").trim();
    if (raw) {
      const fixed = new Date(raw);
      if (!Number.isNaN(fixed.getTime())) return () => fixed;
    }
  }
  return () => new Date();
}

export function testSoldOutDays(env = process.env) {
  if (!testOverridesAllowed(env)) return [];
  const raw = String(env.PARADISE_TEST_SOLD_OUT || "").toLowerCase();
  const wanted = raw.split(/[,\s]+/).filter(Boolean);
  if (wanted.includes("all")) return ["friday", "saturday", "sunday"];
  return ["friday", "saturday", "sunday"].filter((day) => wanted.includes(day));
}

export function isTestSoldOutDate(dates, date, env = process.env) {
  return testSoldOutDays(env).some((day) => dates?.[day] === date);
}
