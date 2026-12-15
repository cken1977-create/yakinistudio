/**
 * Builds the Paradise Catering ABQ page into public/.
 * No packages. Run: node build.mjs
 */
import { mkdir, writeFile, rm, cp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as fileConfig from "./site.config.mjs";

const root = dirname(fileURLToPath(import.meta.url));

export function valuesFrom(mod) {
  return {
    PHONE_DISPLAY: mod.PHONE_DISPLAY,
    PHONE_E164: mod.PHONE_E164,
    PICKUP_DATE: mod.PICKUP_DATE,
    PICKUP_TIME_PLACE: mod.PICKUP_TIME_PLACE,
    ORDER_BY: mod.ORDER_BY,
    PLATE_PRICE: mod.PLATE_PRICE,
    BOWL_PRICE: mod.BOWL_PRICE,
    ADDON_PRICE: mod.ADDON_PRICE,
    PLATES_ORDER_URL: mod.PLATES_ORDER_URL,
    BOWLS_ORDER_URL: mod.BOWLS_ORDER_URL,
    ADDONS_ORDER_URL: mod.ADDONS_ORDER_URL,
    FACEBOOK_URL: mod.FACEBOOK_URL,
    INDEXABLE: mod.INDEXABLE,
    SMS_GENERAL: mod.SMS_GENERAL,
    SMS_PLATES: mod.SMS_PLATES,
    SMS_BOWLS: mod.SMS_BOWLS,
    SMS_ADDONS: mod.SMS_ADDONS,
    SMS_BOOKING: mod.SMS_BOOKING,
  };
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** sms: link whose body draft opens on iPhone (?&body=) and Android (body query). */
export function smsHref(e164, body) {
  const encoded = encodeURIComponent(body).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `sms:${e164}?&body=${encoded}`;
}

function blank(value) {
  return value == null || String(value).trim() === "";
}

function coming(value) {
  return blank(value) ? "Coming soon" : String(value).trim();
}

function platePrice(value) {
  return blank(value) ? "Price coming soon" : String(value).trim();
}

function orderAction(cfg, url, smsBody) {
  const href = blank(url) ? "" : String(url).trim();
  if (href) {
    return {
      href,
      extra: ` target="_blank" rel="noopener noreferrer"`,
      help: "Pay securely with PayPal",
    };
  }
  return {
    href: smsHref(cfg.PHONE_E164, smsBody),
    extra: "",
    help: "Text us your order and we'll confirm",
  };
}

const DESCRIPTION =
  "Paradise Catering ABQ, from the kitchen of Paradise Chixn. Plates, bowls, and chef-driven catering in Albuquerque. Call or text (505) 750-9202.";

const ORDER_NOTICE =
  "Pickup only, no delivery · Pickup Friday, Saturday or Sunday · Order by Thursday 5:00 PM MST";

function orderNotice() {
  return `<p class="order-notice">${escapeHtml(ORDER_NOTICE)}</p>`;
}

const HERO_ALT = "Close-up of glazed salmon topped with shrimp over yellow rice";
const SALMON_ALT = "Glazed salmon with shrimp and yellow rice on a white plate";
const CHICKEN_ALT =
  "Stuffed chicken breast with orange sauce and green onions on mashed potatoes";

function choiceSide() {
  return `<div class="choice">
        <p class="choice-title">Choose 1 side</p>
        <ul>
          <li>Vegetable medley</li>
          <li>Creole street corn</li>
        </ul>
      </div>`;
}

function choiceBase() {
  return `<div class="choice">
            <p>Served over your choice of: Garlic Mashed Potatoes or Turmeric Basil Rice (required)</p>
          </div>`;
}

function phonePair(cfg, smsBody) {
  const tel = escapeHtml(`tel:${cfg.PHONE_E164}`);
  const sms = escapeHtml(smsHref(cfg.PHONE_E164, smsBody));
  const label = escapeHtml(cfg.PHONE_DISPLAY);
  return `<div class="pair">
        <a class="btn btn-line" href="${tel}" aria-label="Call ${label}">Call</a>
        <a class="btn btn-line" href="${sms}" aria-label="Text ${label}">Text</a>
      </div>`;
}

export function renderPage(cfg) {
  const phone = escapeHtml(cfg.PHONE_DISPLAY);
  const tel = escapeHtml(`tel:${cfg.PHONE_E164}`);
  const plates = orderAction(cfg, cfg.PLATES_ORDER_URL, cfg.SMS_PLATES);
  const bowls = orderAction(cfg, cfg.BOWLS_ORDER_URL, cfg.SMS_BOWLS);
  const addons = orderAction(cfg, cfg.ADDONS_ORDER_URL, cfg.SMS_ADDONS);
  const generalSms = escapeHtml(smsHref(cfg.PHONE_E164, cfg.SMS_GENERAL));
  const bookingSms = escapeHtml(smsHref(cfg.PHONE_E164, cfg.SMS_BOOKING));
  const robots = cfg.INDEXABLE
    ? ""
    : `    <meta name="robots" content="noindex, nofollow">\n`;
  const price = escapeHtml(platePrice(cfg.PLATE_PRICE));
  const bowlPrice = escapeHtml(cfg.BOWL_PRICE);
  const addonPrice = escapeHtml(cfg.ADDON_PRICE);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Paradise Catering ABQ</title>
    <meta name="description" content="${escapeHtml(DESCRIPTION)}">
${robots}    <meta name="theme-color" content="#0f0f0f">
    <meta property="og:title" content="Paradise Catering ABQ">
    <meta property="og:description" content="${escapeHtml(DESCRIPTION)}">
    <meta property="og:type" content="website">
    <meta property="og:image" content="images/hero.jpg">
    <meta property="og:image:alt" content="${escapeHtml(HERO_ALT)}">
    <link rel="icon" href="favicon.png" type="image/png">
    <link rel="apple-touch-icon" href="apple-touch-icon.png">
    <link rel="preload" href="fonts/anton-latin.woff2" as="font" type="font/woff2" crossorigin>
    <style>
      @font-face {
        font-family: "Anton";
        font-style: normal;
        font-weight: 400;
        font-display: swap;
        src: url("fonts/anton-latin.woff2") format("woff2");
      }
      :root {
        --charcoal: #0f0f0f;
        --panel: #171717;
        --ink: #0f0f0f;
        --cream: #fbebd9;
        --orange: #d4541f;
        --gold: #e3a948;
        --line: #2c2c2c;
        --display: "Anton", "Arial Narrow", Impact, sans-serif;
        --body: "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif;
      }
      *, *::before, *::after { box-sizing: border-box; }
      html { scroll-behavior: smooth; }
      body {
        margin: 0;
        background: var(--charcoal);
        color: var(--cream);
        font-family: var(--body);
        font-size: 1.0625rem;
        line-height: 1.5;
        overflow-wrap: break-word;
      }
      img { max-width: 100%; height: auto; display: block; }
      a { color: var(--gold); }
      a:focus-visible {
        outline: 3px solid var(--gold);
        outline-offset: 3px;
      }
      [id] { scroll-margin-top: 16px; }
      .skip {
        position: absolute;
        left: 12px;
        top: -48px;
        background: var(--gold);
        color: var(--ink);
        padding: 10px 14px;
        z-index: 2;
        text-decoration: none;
        font-family: var(--display);
        letter-spacing: 0.04em;
      }
      .skip:focus { top: 12px; }
      .wrap { width: min(1080px, calc(100% - 32px)); margin-inline: auto; }
      .site-header { padding: 22px 0 6px; text-align: center; }
      .logo-link { display: inline-block; }
      .logo { width: min(300px, 78vw); height: auto; margin-inline: auto; }
      .hero-copy { text-align: center; }
      .eyebrow {
        margin: 0;
        color: var(--gold);
        font-family: var(--display);
        font-size: 1rem;
        letter-spacing: 0.16em;
        text-transform: uppercase;
      }
      h1, h2, h3 { font-family: var(--display); font-weight: 400; text-transform: uppercase; letter-spacing: 0.02em; }
      h1 {
        margin: 8px 0 10px;
        font-size: clamp(2.7rem, 12vw, 5.25rem);
        line-height: 0.9;
        text-wrap: balance;
      }
      .sub { margin: 0 0 18px; font-size: 1.15rem; }
      .hero-frame { margin: 8px 0 18px; }
      .hero-frame img { width: 100%; height: auto; background: #141414; }
      .slash {
        height: 10px;
        background: linear-gradient(100deg, var(--orange) 0 74%, var(--gold) 74% 100%);
      }
      .btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        min-height: 52px;
        padding: 12px 16px;
        background: var(--orange);
        color: var(--ink);
        border: 2px solid var(--orange);
        font-family: var(--display);
        font-size: 1.35rem;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        text-decoration: none;
        text-align: center;
      }
      .btn:hover { box-shadow: inset 0 -5px 0 var(--gold); }
      .btn-line {
        background: transparent;
        color: var(--cream);
        font-size: 1.2rem;
      }
      .btn-line:hover { background: var(--orange); color: var(--ink); }
      .phone-line, .cta-line { margin: 16px 0 0; font-size: 1.125rem; }
      .order-notice {
        margin: 0 auto 14px;
        max-width: 40rem;
        padding: 14px 16px;
        background: var(--orange);
        color: var(--ink);
        font-weight: 700;
        font-size: 1.0625rem;
        line-height: 1.35;
        text-align: center;
      }
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        width: min(560px, 100%);
        margin: 10px auto 0;
      }
      .tiles, .addon-list, .pillars, .spreads, .styles, .events {
        list-style: none;
        margin: 18px 0 0;
        padding: 0;
        display: grid;
        gap: 10px;
      }
      .tile, .addon-list li, .pillars li, .spreads li, .styles li, .events li, .order-card {
        background: var(--panel);
        min-width: 0;
      }
      .tile, .addon-list li, .order-card { border-top: 4px solid var(--orange); padding: 14px; text-align: left; }
      .tile .k, .choice-title, .spread-name, .style-name {
        margin: 0 0 4px;
        color: var(--gold);
        font-family: var(--display);
        letter-spacing: 0.06em;
        text-transform: uppercase;
        font-size: 1.05rem;
      }
      .tile .v { margin: 0; font-size: 1.15rem; }
      section { padding: 34px 0; }
      h2 {
        margin: 0;
        font-size: clamp(2.2rem, 9vw, 3.5rem);
        line-height: 0.92;
        text-wrap: balance;
      }
      .bar {
        height: 6px;
        margin: 12px 0 16px;
        background: linear-gradient(100deg, var(--orange) 0 88px, #2a2a2a 88px 100%);
      }
      .lede { margin: 0 0 16px; }
      .cards { display: grid; gap: 18px; }
      .card { background: var(--panel); border: 1px solid var(--line); min-width: 0; }
      .card img { width: 100%; background: #141414; }
      .card-body { padding: 16px; }
      h3 { margin: 0 0 8px; font-size: clamp(1.55rem, 6vw, 2rem); line-height: 1; }
      .price {
        display: inline-block;
        margin: 0 0 10px;
        padding: 7px 10px;
        background: var(--gold);
        color: var(--ink);
        font-family: var(--display);
        letter-spacing: 0.04em;
        font-size: 1.05rem;
      }
      .card-body p { margin: 0; }
      .includes {
        margin-top: 18px;
        display: grid;
        gap: 16px;
        padding: 16px;
        background: var(--panel);
        border: 1px solid var(--line);
        border-top: 4px solid var(--orange);
      }
      .includes h3 { color: var(--gold); font-size: 1.3rem; }
      .includes ul, .choice ul { margin: 0; padding-left: 1.15rem; }
      .includes li + li, .choice li + li { margin-top: 4px; }
      .choice {
        margin-top: 12px;
        padding: 12px 14px;
        background: #121212;
        border-left: 4px solid var(--gold);
      }
      .includes .choice { margin-top: 0; }
      .choice p { margin: 0; }
      .mini-dessert {
        margin: 0;
        padding-top: 12px;
        border-top: 1px solid var(--line);
      }
      .upsell { margin: 16px 0 0; }
      .upsell a {
        display: inline-flex;
        align-items: center;
        min-height: 48px;
        font-family: var(--display);
        letter-spacing: 0.04em;
        text-transform: uppercase;
        font-size: 1.25rem;
        text-underline-offset: 4px;
      }
      .help { margin: 10px 0 0; }
      .always { margin: 16px 0 0; font-size: 1.125rem; text-align: center; }
      .pillars li, .spreads li, .styles li, .events li {
        padding: 12px 14px;
        border-left: 4px solid var(--gold);
      }
      .tag, .style-note { margin: 4px 0 0; }
      h3.group { margin: 22px 0 8px; font-size: 1.45rem; color: var(--gold); }
      .site-footer {
        padding: 8px 0 40px;
        border-top: 4px solid var(--orange);
      }
      .site-footer .wrap { display: grid; gap: 4px; padding-top: 18px; }
      .site-footer a {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        width: fit-content;
        max-width: 100%;
      }
      .fine { margin: 0; }
      @media (min-width: 800px) {
        .logo { width: 360px; }
        .hero-frame img { max-height: 520px; object-fit: cover; object-position: center; }
        .hero-copy > .btn { width: min(420px, 100%); margin-inline: auto; }
        .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .cards, .includes { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .mini-dessert { grid-column: 1 / -1; }
        .order-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
        .spreads, .styles { grid-template-columns: 1fr 1fr; }
      }
      @media (max-width: 799px) {
        .order-grid { display: grid; gap: 14px; }
      }
      @media (prefers-reduced-motion: reduce) {
        html { scroll-behavior: auto; }
      }
    </style>
  </head>
  <body>
    <a class="skip" href="#order">Skip to order</a>
    <header class="site-header" id="top">
      <div class="wrap">
        <a class="logo-link" href="#top">
          <img class="logo" src="images/logo.png" width="880" height="466" alt="Paradise Chixn logo">
        </a>
      </div>
    </header>
    <main>
      <section class="hero" aria-labelledby="page-title">
        <div class="wrap hero-copy">
          <p class="eyebrow">Albuquerque</p>
          <h1 id="page-title">Paradise Catering ABQ</h1>
          <p class="sub">from the kitchen of Paradise Chixn</p>
        </div>
        <div class="hero-frame">
          <picture>
            <source type="image/webp" srcset="images/hero-800.webp 800w, images/hero.webp 1600w" sizes="100vw">
            <img src="images/hero.jpg" srcset="images/hero-800.jpg 800w, images/hero.jpg 1600w" sizes="100vw" width="1600" height="900" alt="${escapeHtml(HERO_ALT)}" fetchpriority="high" decoding="async">
          </picture>
          <div class="slash" aria-hidden="true"></div>
        </div>
        <div class="wrap hero-copy">
          ${orderNotice()}
          <a class="btn" href="#order">Order Now</a>
          <p class="phone-line">Call or text ${phone}</p>
          ${phonePair(cfg, cfg.SMS_GENERAL)}
          <ul class="tiles">
            <li class="tile">
              <p class="k">Pickup date</p>
              <p class="v">${escapeHtml(coming(cfg.PICKUP_DATE))}</p>
            </li>
            <li class="tile">
              <p class="k">Pickup time &amp; place</p>
              <p class="v">${escapeHtml(coming(cfg.PICKUP_TIME_PLACE))}</p>
            </li>
            <li class="tile">
              <p class="k">Order by</p>
              <p class="v">${escapeHtml(coming(cfg.ORDER_BY))}</p>
            </li>
          </ul>
        </div>
      </section>

      <section id="plates">
        <div class="wrap">
          <p class="eyebrow">This week's menu</p>
          <h2>Plates</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede">One size.</p>
          <div class="cards">
            <article class="card">
              <picture>
                <source srcset="images/chicken.webp" type="image/webp">
                <img src="images/chicken.jpg" width="1100" height="1150" alt="${escapeHtml(CHICKEN_ALT)}" loading="lazy" decoding="async">
              </picture>
              <div class="card-body">
                <p class="price">${price}</p>
                <h3>Bayou Stuffed Chicken</h3>
                <p>Stuffed with alligator, andouille, cream cheese &amp; jalapeños, served over garlic mashed potatoes.</p>
              </div>
            </article>
            <article class="card">
              <picture>
                <source srcset="images/salmon.webp" type="image/webp">
                <img src="images/salmon.jpg" width="1200" height="900" alt="${escapeHtml(SALMON_ALT)}" loading="lazy" decoding="async">
              </picture>
              <div class="card-body">
                <p class="price">${price}</p>
                <h3>Jerk Honey Butter Glazed Salmon</h3>
                <p>With blackened shrimp, served over turmeric basil rice.</p>
              </div>
            </article>
          </div>
          <div class="includes">
            <div>
              <h3>Every plate includes</h3>
              <ul>
                <li>Garlic toast</li>
                <li>Mango pineapple slaw</li>
                <li>A drink</li>
              </ul>
            </div>
            ${choiceSide()}
            <p class="mini-dessert">Mini dessert cup: Peach Cobbler Pudding or Lemon Pound Cake Pudding with Blueberries</p>
          </div>
        </div>
      </section>

      <section id="bowls">
        <div class="wrap">
          <h2>Bowls</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede">One size, ${bowlPrice} flat.</p>
          <div class="cards">
            <article class="card">
              <div class="card-body">
                <p class="price">${bowlPrice}</p>
                <h3>Green Chile Lemon Pepper Bowl</h3>
                ${choiceBase()}
              </div>
            </article>
            <article class="card">
              <div class="card-body">
                <p class="price">${bowlPrice}</p>
                <h3>Jerk Chicken Bowl</h3>
                ${choiceBase()}
              </div>
            </article>
          </div>
          <p class="upsell"><a href="#addons">Add a dessert cup for ${addonPrice}</a></p>
        </div>
      </section>

      <section id="addons">
        <div class="wrap">
          <h2>Add-ons</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede">${addonPrice} each.</p>
          <ul class="addon-list">
            <li>Fresh-squeezed specialty lemonade — Blueberry, Strawberry, Mango</li>
            <li>Sweet tea</li>
            <li>Extra dessert cup — Peach cobbler pudding or Lemon pound cake pudding with blueberries</li>
          </ul>
        </div>
      </section>

      <section id="order">
        <div class="wrap">
          <h2>Order</h2>
          <div class="bar" aria-hidden="true"></div>
          ${orderNotice()}
          <div class="order-grid">
            <div class="order-card" id="order-plates">
              <h3>Plates</h3>
              <a class="btn" href="${escapeHtml(plates.href)}"${plates.extra}>Order Now</a>
              <p class="help">${escapeHtml(plates.help)}</p>
            </div>
            <div class="order-card" id="order-bowls">
              <h3>Bowls</h3>
              <a class="btn" href="${escapeHtml(bowls.href)}"${bowls.extra}>Order a Bowl</a>
              <p class="help">${escapeHtml(bowls.help)}</p>
            </div>
            <div class="order-card" id="order-addons">
              <h3>Extras</h3>
              <a class="btn" href="${escapeHtml(addons.href)}"${addons.extra}>Add extras</a>
              <p class="help">${escapeHtml(addons.help)}</p>
            </div>
          </div>
          <p class="always">Or call or text ${phone}</p>
          ${phonePair(cfg, cfg.SMS_GENERAL)}
        </div>
      </section>

      <section id="catering">
        <div class="wrap">
          <h2>Catering</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede">Paradise Catering ABQ — chef-driven catering in Albuquerque</p>
          <ul class="pillars">
            <li>Smoked &amp; Fire-Grilled Chicken Spreads</li>
            <li>Southern Creole / Bayou Specialties</li>
            <li>Custom Themed Menus built around your event, guest count and flavors</li>
          </ul>
          <h3 class="group">Themed spreads</h3>
          <ul class="spreads">
            <li>
              <p class="spread-name">Southern Creole</p>
              <p class="tag">New Orleans soul, Albuquerque fire.</p>
            </li>
            <li>
              <p class="spread-name">Caribbean &amp; Jerk</p>
              <p class="tag">Jerk heat, island sweet.</p>
            </li>
            <li>
              <p class="spread-name">New Mexican</p>
              <p class="tag">Red or green? Christmas.</p>
            </li>
            <li>
              <p class="spread-name">Soul Food Sunday</p>
              <p class="tag">Sunday comfort, any day.</p>
            </li>
            <li>
              <p class="spread-name">Brunch</p>
              <p class="tag">Morning meetings, showers and celebrations.</p>
            </li>
            <li>
              <p class="spread-name">Paradise Grill House</p>
              <p class="tag">Al faham, mandi and family trays.</p>
            </li>
            <li>
              <p class="spread-name">Truck Favorites</p>
              <p class="tag">Chixn is what we do.</p>
            </li>
          </ul>
          <h3 class="group">Service styles</h3>
          <ul class="styles">
            <li>
              <p class="style-name">Drop-off pans</p>
              <p class="style-note">Hot pans delivered ready to serve.</p>
            </li>
            <li>
              <p class="style-name">Buffet set-up</p>
              <p class="style-note">Buffet line with chafers, serving pieces, and sauces.</p>
            </li>
            <li>
              <p class="style-name">Family-style</p>
              <p class="style-note">Shared platters brought to each table.</p>
            </li>
            <li>
              <p class="style-name">Plated</p>
              <p class="style-note">Individually plated courses.</p>
            </li>
            <li>
              <p class="style-name">The truck at your event</p>
              <p class="style-note">Paradise Chixn serves fresh off the fire.</p>
            </li>
          </ul>
          <h3 class="group">Events</h3>
          <ul class="events">
            <li>Weddings</li>
            <li>Corporate events and office lunches</li>
            <li>Church events</li>
            <li>Private parties</li>
            <li>Family gatherings</li>
            <li>Showers and brunches</li>
          </ul>
          <p class="cta-line">Call or text ${phone} to book</p>
          ${phonePair(cfg, cfg.SMS_BOOKING)}
        </div>
      </section>
    </main>
    <footer class="site-footer">
      <div class="wrap">
        <a href="${escapeHtml(cfg.FACEBOOK_URL)}" target="_blank" rel="noopener noreferrer">Facebook</a>
        <a href="${tel}">${phone}</a>
        <p class="fine">Albuquerque, NM</p>
        <p class="fine">© Paradise Catering ABQ</p>
      </div>
    </footer>
  </body>
</html>
`;
}

export function renderRobots(cfg) {
  if (cfg.INDEXABLE) {
    return "User-agent: *\nAllow: /\n";
  }
  return "User-agent: *\nDisallow: /\n";
}

export function renderVercel(cfg) {
  const doc = {
    buildCommand: "node build.mjs",
    outputDirectory: "public",
  };
  if (!cfg.INDEXABLE) {
    doc.headers = [
      {
        source: "/(.*)",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  }
  return doc;
}

const COPIES = [
  ["assets/images/logo.png", "public/images/logo.png"],
  ["assets/images/hero.jpg", "public/images/hero.jpg"],
  ["assets/images/hero.webp", "public/images/hero.webp"],
  ["assets/images/hero-800.jpg", "public/images/hero-800.jpg"],
  ["assets/images/hero-800.webp", "public/images/hero-800.webp"],
  ["assets/images/salmon.jpg", "public/images/salmon.jpg"],
  ["assets/images/salmon.webp", "public/images/salmon.webp"],
  ["assets/images/chicken.jpg", "public/images/chicken.jpg"],
  ["assets/images/chicken.webp", "public/images/chicken.webp"],
  ["assets/images/favicon.png", "public/favicon.png"],
  ["assets/images/apple-touch-icon.png", "public/apple-touch-icon.png"],
  ["assets/fonts/anton-latin.woff2", "public/fonts/anton-latin.woff2"],
  ["assets/fonts/OFL.txt", "public/fonts/OFL.txt"],
];

export async function build(cfg = valuesFrom(fileConfig)) {
  const out = join(root, "public");
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, "images"), { recursive: true });
  await mkdir(join(out, "fonts"), { recursive: true });
  for (const [from, to] of COPIES) {
    await cp(join(root, from), join(root, to));
  }
  await writeFile(join(out, "index.html"), renderPage(cfg));
  await writeFile(join(out, "robots.txt"), renderRobots(cfg));
  await writeFile(join(root, "vercel.json"), `${JSON.stringify(renderVercel(cfg), null, 2)}\n`);
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  build().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
