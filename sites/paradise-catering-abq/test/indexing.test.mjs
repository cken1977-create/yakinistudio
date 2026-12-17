import test from "node:test";
import assert from "node:assert/strict";
import { renderPage, renderRobots, renderVercel, renderSitemap, isIndexable, valuesFrom } from "../build.mjs";
import * as cfg from "../site.config.mjs";

const snap = valuesFrom(cfg);

test("production is indexable: robots allows all and names the sitemap, no noindex header", () => {
  assert.equal(cfg.INDEXABLE, true);
  assert.equal(isIndexable(snap, { VERCEL_ENV: "production" }), true);
  assert.equal(isIndexable(snap, {}), true);
  const robots = renderRobots(snap, { VERCEL_ENV: "production" });
  assert.match(robots, /User-agent: \*\nAllow: \//);
  assert.match(robots, /Sitemap: https:\/\/paradiseabq\.com\/sitemap\.xml/);
  assert.doesNotMatch(robots, /Disallow/);
  assert.doesNotMatch(JSON.stringify(renderVercel(snap, { VERCEL_ENV: "production" })), /noindex/);
  assert.doesNotMatch(renderPage(snap), /noindex/);
});

test("preview and development builds stay noindex", () => {
  for (const VERCEL_ENV of ["preview", "development"]) {
    assert.equal(isIndexable(snap, { VERCEL_ENV }), false, VERCEL_ENV);
    assert.match(renderRobots(snap, { VERCEL_ENV }), /Disallow: \//, VERCEL_ENV);
    assert.match(JSON.stringify(renderVercel(snap, { VERCEL_ENV })), /noindex, nofollow/, VERCEL_ENV);
  }
  const before = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "preview";
    assert.match(renderPage(snap), /<meta name="robots" content="noindex, nofollow">/);
  } finally {
    if (before === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = before;
  }
});

test("sitemap lists the production homepage", () => {
  assert.match(renderSitemap(), /<loc>https:\/\/paradiseabq\.com\/<\/loc>/);
  assert.match(renderSitemap(), /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
});

test("title, description, and canonical name Paradise Catering ABQ and paradiseabq.com", () => {
  const html = renderPage(snap);
  assert.match(html, /<title>Paradise Catering ABQ<\/title>/);
  assert.match(html, /<meta name="description" content="Paradise Catering ABQ\./);
  assert.match(html, /<link rel="canonical" href="https:\/\/paradiseabq\.com\/">/);
});

test("sales@paradiseabq.com is a mailto link in the order section and footer, and catering stays call-only", async () => {
  const html = renderPage(snap);
  const order = html.slice(html.indexOf('<section id="order"'), html.indexOf('<section id="catering"'));
  const footer = html.slice(html.indexOf('<footer class="site-footer">'));
  const catering = html.slice(html.indexOf('<section id="catering"'), html.indexOf('<footer class="site-footer">'));
  assert.match(order, /Call to order: <a href="tel:\+15058959558">\(505\) 895-9558<\/a>/);
  assert.match(order, /href="mailto:sales@paradiseabq\.com">sales@paradiseabq\.com</);
  assert.match(footer, /href="tel:\+15058959558"/);
  assert.match(footer, /href="mailto:sales@paradiseabq\.com">sales@paradiseabq\.com</);
  assert.doesNotMatch(catering, /mailto:/);
  assert.equal((html.match(/mailto:/g) || []).length, 2);
});
