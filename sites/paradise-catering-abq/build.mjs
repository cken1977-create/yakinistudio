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
    SWEET_TEA_PRICE: mod.SWEET_TEA_PRICE,
    SOUL_FOOD_OXTAIL_PRICE: mod.SOUL_FOOD_OXTAIL_PRICE,
    SOUL_FOOD_TURKEY_PRICE: mod.SOUL_FOOD_TURKEY_PRICE,
    SOUL_FOOD_EXTRA_SIDE_PRICE: mod.SOUL_FOOD_EXTRA_SIDE_PRICE,
    SOUL_FOOD_DESSERT_PRICE: mod.SOUL_FOOD_DESSERT_PRICE,
    CONTACT_EMAIL: mod.CONTACT_EMAIL,
    FACEBOOK_URL: mod.FACEBOOK_URL,
    INDEXABLE: mod.INDEXABLE,
    SMS_GENERAL: mod.SMS_GENERAL,
    SMS_PLATES: mod.SMS_PLATES,
    SMS_BOWLS: mod.SMS_BOWLS,
    SMS_ADDONS: mod.SMS_ADDONS,
    SMS_BOOKING: mod.SMS_BOOKING,
    HERO_IMAGE: mod.HERO_IMAGE,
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

const DESCRIPTION =
  "Paradise Catering ABQ. Smoked and fire-grilled plates and bowls for pickup in Albuquerque. Call to order: (505) 895-9558.";

const ORDER_NOTICE =
  "Pickup only, no delivery · Pickup Friday, Saturday or Sunday, 3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque · Friday orders close Thu 5 PM, Saturday orders close Fri 5 PM, Sunday (Soul Food Sunday) orders close Sat 6 PM (MT)";

function orderNotice() {
  return `<p class="order-notice">${escapeHtml(ORDER_NOTICE)}</p>`;
}

const HERO_ALT = "Close-up of glazed salmon topped with shrimp over yellow rice";
const GREEN_CHILE_BOWL_ALT =
  "Two seasoned chicken thighs in green chile lemon pepper sauce over garlic mashed potatoes in a bowl, with a charred lemon half and cilantro";
const JERK_BOWL_ALT =
  "Sliced jerk chicken over yellow turmeric rice in a bowl, with lime wedges, scallions, cilantro and a small cup of sauce";
const SALMON_ALT = "Glazed salmon with shrimp and yellow rice on a white plate";
const CHICKEN_ALT =
  "Stuffed chicken breast with orange sauce and green onions on mashed potatoes";

const HERO_MEDIA = {
  mp4: "hero/hero.mp4",
  webm: "hero/hero.webm",
  poster: "hero/poster.jpg",
  still: "hero/red-beans.jpg",
  stillAlt: "Red beans and rice with a grilled sausage link, fried fish and fried shrimp in a white bowl on dark wood",
};

function marqueeGroup(cfg, hidden) {
  const plate = blank(cfg.PLATE_PRICE) ? "" : cfg.PLATE_PRICE;
  const items = [
    ["Bayou Stuffed Chicken", plate],
    ["Jerk Honey Butter Glazed Salmon", plate],
    ["Green Chile Lemon Pepper Bowl", cfg.BOWL_PRICE],
    ["Jerk Chicken Bowl", cfg.BOWL_PRICE],
    ["Dessert cup", cfg.ADDON_PRICE],
    ["Sweet tea", cfg.SWEET_TEA_PRICE],
  ];
  const lis = items
    .map(([name, p]) => `<li><b>${escapeHtml(name)}</b>${blank(p) ? "" : ` <i>${escapeHtml(p)}</i>`}</li>`)
    .join("");
  return `<ul class="marquee-group"${hidden ? ' aria-hidden="true"' : ""}>${lis}</ul>`;
}

function choiceSide() {
  return `<div class="choice">
        <p class="choice-title">Choose 1 side</p>
        <ul>
          <li>Vegetable medley</li>
          <li>Creole street corn</li>
        </ul>
      </div>`;
}

const ADDON_SIZES = "(min-width: 1100px) 280px, (min-width: 640px) 44vw, calc(100vw - 32px)";
const THUMB_SIZES = "(min-width: 900px) 120px, 88px";

const ADDON_PHOTOS = {
  "drink-blueberry-lemonade": "Clear cup of blueberry lemonade with ice, fresh blueberries and a lemon wheel on a dark wood table",
  "drink-strawberry-lemonade": "Clear cup of strawberry lemonade with ice, fresh strawberries and a lemon wheel on a dark wood table",
  "drink-mango-lemonade": "Clear cup of mango lemonade with ice, fresh mango chunks and a lemon wheel on a dark wood table",
  "drink-sweet-tea": "Clear cup of sweet tea with ice, a lemon wheel and mint on a dark wood table",
  "dessert-peach-cobbler-cheesecake-pudding": "Clear cup of creamy layered cheesecake pudding topped with peach cobbler, crumble and whipped cream on a dark wood table",
  "dessert-lemon-blueberry-cheesecake-pudding": "Clear cup of creamy layered cheesecake pudding topped with lemon pound cake pieces, blueberries and whipped cream on a dark wood table",
};

function addonPicture(name, sizes) {
  const alt = escapeHtml(ADDON_PHOTOS[name]);
  return `<picture>
                <source type="image/webp" srcset="images/${name}-640.webp 640w, images/${name}.webp 1080w" sizes="${sizes}">
                <img src="images/${name}.jpg" srcset="images/${name}-640.jpg 640w, images/${name}.jpg 1080w" sizes="${sizes}" width="1080" height="864" alt="${alt}" loading="lazy" decoding="async">
              </picture>`;
}

function addonCard(name, title, priceHtml, button) {
  return `<article class="card addon-card">
              ${addonPicture(name, ADDON_SIZES)}
              <div class="card-body">
                <div class="card-top">
                  <h3>${title}</h3>
                  <p class="price">${priceHtml}</p>
                </div>
                ${button}
              </div>
            </article>`;
}

function includeThumb(name, label) {
  return `<li>${addonPicture(name, THUMB_SIZES)}<span>${label}</span></li>`;
}

const BOWL_SIZES = "(min-width: 900px) 560px, (min-width: 640px) 46vw, calc(100vw - 32px)";

function soulFoodPicture(name, alt) {
  return `<picture>
                <source type="image/webp" srcset="images/${name}-640.webp 640w, images/${name}.webp 1080w" sizes="${BOWL_SIZES}">
                <img src="images/${name}.jpg" srcset="images/${name}-640.jpg 640w, images/${name}.jpg 1080w" sizes="${BOWL_SIZES}" width="1080" height="608" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">
              </picture>`;
}

function choiceBase() {
  return `<div class="choice">
            <p>Served over your choice of: Garlic Mashed Potatoes or Turmeric Basil Rice (required)</p>
          </div>`;
}

// On-site cart. Each menu item gets an "Add to cart" button; choices are picked in the cart.
// Without JavaScript the button is a text-message link to the business phone.
const ADD_LABELS = {
  "bayou-stuffed-chicken": "Bayou Stuffed Chicken",
  "jerk-honey-butter-salmon": "Jerk Honey Butter Glazed Salmon",
  "green-chile-lemon-pepper-bowl": "Green Chile Lemon Pepper Bowl",
  "jerk-chicken-bowl": "Jerk Chicken Bowl",
  "blueberry-lemonade": "Blueberry Lemonade",
  "strawberry-lemonade": "Strawberry Lemonade",
  "mango-lemonade": "Mango Lemonade",
  "sweet-tea": "Sweet Tea",
  "dessert-cup": "Dessert Cup",
  "soul-food-braised-oxtails": "Braised Oxtails Plate",
  "soul-food-smothered-turkey-wings": "Smothered Turkey Wings Plate",
  "soul-food-extra-side": "Soul Food Sunday Extra Side",
  "soul-food-dessert": "Soul Food Sunday Dessert",
};

function itemCheckout(cfg, id, smsBody) {
  const label = ADD_LABELS[id];
  // Without JavaScript the button calls the phone ordering line (no texting, Dec 15 2026).
  const sms = escapeHtml("tel:" + cfg.PHONE_E164);
  const name = escapeHtml(label);
  return `<div class="checkout">
                <a class="btn btn-buy" href="${sms}" data-add="${id}" aria-label="Add ${name} to cart">Add ${name} to cart</a>
              </div>`;
}

function contactEmail(cfg) {
  if (blank(cfg.CONTACT_EMAIL)) return "";
  const email = escapeHtml(String(cfg.CONTACT_EMAIL).trim());
  return `<a class="contact-email" href="mailto:${email}">${email}</a>`;
}

function phonePair(cfg, smsBody) {
  const tel = escapeHtml(`tel:${cfg.PHONE_E164}`);
  const label = escapeHtml(cfg.PHONE_DISPLAY);
  return `<div class="pair">
        <a class="btn btn-line" href="${tel}" aria-label="Call ${label}">Call</a>
      </div>`;
}

export function renderPage(cfg) {
  const phone = escapeHtml(cfg.PHONE_DISPLAY);
  const tel = escapeHtml(`tel:${cfg.PHONE_E164}`);
  const generalSms = escapeHtml(smsHref(cfg.PHONE_E164, cfg.SMS_GENERAL));
  const bookingSms = escapeHtml(smsHref(cfg.PHONE_E164, cfg.SMS_BOOKING));
  const robots = isIndexable(cfg)
    ? ""
    : `    <meta name="robots" content="noindex, nofollow">\n`;
  const price = escapeHtml(platePrice(cfg.PLATE_PRICE));
  const bowlPrice = escapeHtml(cfg.BOWL_PRICE);
  const sfsOxtail = escapeHtml(platePrice(cfg.SOUL_FOOD_OXTAIL_PRICE));
  const sfsTurkey = escapeHtml(platePrice(cfg.SOUL_FOOD_TURKEY_PRICE));
  const sfsSide = escapeHtml(platePrice(cfg.SOUL_FOOD_EXTRA_SIDE_PRICE));
  const sfsDessert = escapeHtml(platePrice(cfg.SOUL_FOOD_DESSERT_PRICE));
  const addonPrice = escapeHtml(cfg.ADDON_PRICE);
  const sweetTeaPrice = escapeHtml(cfg.SWEET_TEA_PRICE);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Paradise Catering ABQ</title>
    <meta name="description" content="${escapeHtml(DESCRIPTION)}">
    <link rel="canonical" href="${SITE_URL}/">
${robots}    <meta name="theme-color" content="#0F0F0F">
    <script>
      (function () {
        var root = document.documentElement;
        if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        root.classList.add("intro-run");
        setTimeout(function () { root.classList.remove("intro-run"); }, 2400);
      })();
    </script>
    <meta property="og:title" content="Paradise Catering ABQ">
    <meta property="og:description" content="${escapeHtml(DESCRIPTION)}">
    <meta property="og:type" content="website">
    <meta property="og:image" content="${escapeHtml(cfg.HERO_IMAGE.src)}">
    <meta property="og:image:alt" content="${escapeHtml(SALMON_ALT)}">
    <link rel="icon" href="favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="apple-touch-icon.png">
    <link rel="preload" href="fonts/cormorant-garamond-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="hero/poster.jpg" as="image" fetchpriority="high">
    <style>
      @font-face {
        font-family: "Cormorant Garamond";
        font-style: normal;
        font-weight: 500;
        font-display: swap;
        src: url("fonts/cormorant-garamond-latin.woff2") format("woff2");
      }
      @font-face {
        font-family: "Inter";
        font-style: normal;
        font-weight: 400;
        font-display: swap;
        src: url("fonts/inter-latin.woff2") format("woff2");
      }
      @font-face {
        font-family: "JetBrains Mono";
        font-style: normal;
        font-weight: 400;
        font-display: swap;
        src: url("fonts/jetbrains-mono-latin.woff2") format("woff2");
      }
      :root {
        --charcoal: #0f0f0f;
        --panel: #171717;
        --ink: #0f0f0f;
        --cream: #fbebd9;
        --orange: #d4541f;
        --gold: #e3a948;
        --gold-bright: #fbebd9;
        --line: #2c2c2c;
        --display: "Cormorant Garamond", Georgia, serif;
        --body: "Inter", "Segoe UI", sans-serif;
        --mono: "JetBrains Mono", ui-monospace, monospace;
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
      .hero {
        padding: 0;
        position: relative;
        min-height: 100vh;
        min-height: 100svh;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        background: var(--charcoal);
        overflow: hidden;
        isolation: isolate;
        perspective: 1400px;
      }
      .intro {
        position: fixed;
        inset: 0;
        z-index: 100;
        pointer-events: none;
        display: none;
        animation: intro-gone 0.01s linear 1.3s forwards;
      }
      html.intro-run .intro { display: block; }
      .intro i {
        position: absolute;
        left: 0;
        right: 0;
        height: 50.5%;
        background: #0f0f0f;
        animation: curtain 0.8s cubic-bezier(0.7, 0, 0.2, 1) 0.4s both;
      }
      .intro .cu-top { top: 0; --to: -101%; }
      .intro .cu-bot { bottom: 0; --to: 101%; }
      .intro .flare {
        position: absolute;
        left: -10%;
        right: -10%;
        top: calc(50% - 2px);
        height: 4px;
        background: linear-gradient(90deg, transparent, #d4541f 25%, #fbebd9 50%, #e3a948 75%, transparent);
        box-shadow: 0 0 60px 18px rgba(212, 84, 31, 0.8), 0 0 140px 50px rgba(227, 169, 72, 0.35);
        transform-origin: center;
        animation: flare-line 1.05s ease-out both;
      }
      @keyframes curtain { from { transform: translate3d(0, 0, 0); } to { transform: translate3d(0, var(--to), 0); } }
      @keyframes flare-line {
        0% { transform: scaleX(0); opacity: 0; }
        30% { transform: scaleX(1); opacity: 1; }
        62% { transform: scaleX(1.05) scaleY(1.6); opacity: 1; }
        100% { transform: scaleX(1.1) scaleY(0.4); opacity: 0; }
      }
      @keyframes intro-gone { to { visibility: hidden; } }
      .hero-media {
        position: absolute;
        inset: 0;
        z-index: 1;
      }
      .media-glow { display: none; }
      .media-frame {
        --rot: 0deg;
        position: absolute;
        inset: 0;
        overflow: hidden;
        background: #141414;
      }
      html.intro-run .media-frame { animation: frame-in 0.9s cubic-bezier(0.2, 0.8, 0.2, 1) 0.45s both; }
      @keyframes frame-in {
        from { opacity: 0; transform: scale(0.86) rotate(var(--rot)); }
        to { opacity: 1; transform: scale(1) rotate(var(--rot)); }
      }
      .hero-video, .hero-still {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: 50% 38%;
      }
      .hero-still { display: none; }
      html.still .hero-video { display: none; }
      html.still .hero-still { display: block; }
      .media-shade {
        position: absolute;
        inset: 0;
        pointer-events: none;
        background:
          linear-gradient(to top, #0f0f0f 0%, rgba(15, 15, 15, 0.94) 28%, rgba(15, 15, 15, 0.7) 44%, rgba(15, 15, 15, 0) 66%),
          linear-gradient(to bottom, rgba(15, 15, 15, 0.7), rgba(15, 15, 15, 0) 20%);
      }
      .media-cap { display: none; }
      .layer-back {
        position: absolute;
        inset: 0;
        z-index: 2;
        overflow: hidden;
        pointer-events: none;
        -webkit-mask-image: linear-gradient(to top, #000 0%, #000 30%, transparent 52%);
        mask-image: linear-gradient(to top, #000 0%, #000 30%, transparent 52%);
      }
      #embers { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
      .wisp {
        position: absolute;
        width: 60%;
        height: 26%;
        background: radial-gradient(ellipse at center, rgba(212, 84, 31, 0.2), transparent 70%);
        filter: blur(14px);
        animation: wisp 18s ease-in-out infinite alternate;
      }
      .wisp-a { left: 0; bottom: 0; }
      .wisp-b { left: 40%; top: 30%; animation-duration: 24s; opacity: 0.7; }
      @keyframes wisp { from { transform: translate3d(0, 8px, 0); } to { transform: translate3d(-18px, -22px, 0); } }
      .sweep {
        position: absolute;
        top: -20%;
        bottom: -20%;
        left: -45%;
        width: 40%;
        background: linear-gradient(100deg, transparent, rgba(212, 84, 31, 0.16) 40%, rgba(227, 169, 72, 0.12) 60%, transparent);
        transform: translate3d(0, 0, 0) skewX(-18deg);
        animation: sweep 10s ease-in-out 2s infinite;
        will-change: transform;
      }
      @keyframes sweep {
        0% { transform: translate3d(0, 0, 0) skewX(-18deg); }
        55%, 100% { transform: translate3d(480%, 0, 0) skewX(-18deg); }
      }
      .ember-still { position: absolute; inset: 0; }
      html.embers-live .ember-still { display: none; }
      .ember-still i {
        position: absolute;
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: #d4541f;
        box-shadow: 0 0 10px #e3a948;
      }
      .layer-front {
        position: relative;
        z-index: 3;
        flex: 1;
        display: flex;
        padding: 0 18px 22px;
      }
      .hero-ui {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding-top: 18px;
        min-width: 0;
      }
      .wordmark { color: inherit; text-decoration: none; display: inline-block; }
      .wordmark-name {
        display: block;
        font-family: var(--display);
        font-weight: 500;
        font-size: clamp(2rem, 7.6vw, 3.4rem);
        line-height: 0.9;
        color: var(--gold-bright);
        text-shadow: 0 2px 18px rgba(0, 0, 0, 0.8);
      }
      .wordmark-label {
        display: block;
        margin-top: 8px;
        color: var(--gold);
        font-family: var(--mono);
        font-size: 0.68rem;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        text-shadow: 0 1px 12px rgba(0, 0, 0, 0.9);
      }
      .hero-copy { text-align: left; max-width: 100%; }
      .hero .order-notice {
        margin: 0 0 14px;
        padding: 9px 0 0;
        max-width: 34rem;
        background: none;
        border: 0;
        border-top: 1px solid var(--gold);
        color: var(--gold);
        font-family: var(--mono);
        font-weight: 400;
        font-size: 0.66rem;
        letter-spacing: 0.12em;
        line-height: 1.55;
        text-align: left;
        text-transform: uppercase;
      }
      .hero h1 {
        text-transform: none;
        font-weight: 500;
        font-size: clamp(2.5rem, 11.6vw, 4.6rem);
        line-height: 0.9;
        letter-spacing: -0.015em;
        color: var(--cream);
        margin: 0 0 14px;
        text-shadow: 0 3px 26px rgba(0, 0, 0, 0.55);
      }
      .hero h1 .line { display: block; color: #fbebd9; }
      .hero h1 .line-b { font-size: 0.5em; line-height: 1.08; letter-spacing: 0.005em; margin-top: 0.3em; }
      .hero h1 .w {
        display: inline-block;
        color: #fbebd9;
      }
      html.intro-run .hero h1 .w {
        animation: word-rise 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) both;
        animation-delay: calc(0.5s + var(--i, 0) * 0.07s);
      }
      @keyframes word-rise {
        from { opacity: 0; transform: translate3d(0, 0.55em, 0); }
        to { opacity: 1; transform: translate3d(0, 0, 0); }
      }
      .hero h1 .accent {
        position: relative;
        isolation: isolate;
        white-space: nowrap;
        color: #e3a948;
        text-shadow: none;
        filter: drop-shadow(0 0 16px rgba(212, 84, 31, 0.55));
      }
      @supports ((-webkit-background-clip: text) or (background-clip: text)) {
        .hero h1 .accent {
          color: transparent;
          background-image: linear-gradient(100deg, #d4541f 0%, #e3a948 28%, #f6cf7a 50%, #e3a948 72%, #d4541f 100%);
          background-size: 220% 100%;
          -webkit-background-clip: text;
          background-clip: text;
          animation: heat 6s linear infinite;
        }
        html.intro-run .hero h1 .accent {
          animation: word-rise 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) both, heat 6s linear infinite;
          animation-delay: calc(0.5s + var(--i, 0) * 0.07s), 0s;
        }
      }
      @keyframes heat { from { background-position: 0% 50%; } to { background-position: 220% 50%; } }
      .hero h1 .accent::before {
        content: attr(data-t);
        position: absolute;
        left: 0;
        top: 0;
        z-index: -1;
        color: #d4541f;
        filter: blur(16px);
        opacity: 0.55;
        animation: flicker 3.2s ease-in-out 1.4s infinite;
        pointer-events: none;
      }
      @keyframes flicker {
        0%, 100% { opacity: 0.5; }
        18% { opacity: 0.85; }
        27% { opacity: 0.42; }
        46% { opacity: 0.8; }
        61% { opacity: 0.5; }
        78% { opacity: 0.9; }
      }
      .hero .sub { color: var(--cream); font-size: 1.05rem; max-width: 28em; margin: 0 0 16px; text-shadow: 0 1px 14px rgba(0, 0, 0, 0.8); }
      .hero .btn {
        --mx: 0px;
        --my: 0px;
        --lift: 0px;
        position: relative;
        width: 100%;
        min-height: 66px;
        margin-top: 4px;
        background: var(--orange);
        color: var(--ink);
        border-color: var(--orange);
        font-size: 1.8rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        box-shadow: 0 12px 40px rgba(212, 84, 31, 0.5), 0 0 0 1px rgba(227, 169, 72, 0.5);
        transform: translate3d(var(--mx), calc(var(--my) - var(--lift)), 0);
        transition: transform 0.22s ease-out, background-color 0.2s ease;
      }
      .hero .btn:hover { --lift: 4px; background: #e0612a; }
      .hero .btn::after {
        content: "";
        position: absolute;
        inset: -7px;
        border: 2px solid rgba(227, 169, 72, 0.85);
        pointer-events: none;
        animation: pulse 2.4s ease-out 1.8s infinite;
      }
      @keyframes pulse {
        0% { transform: scale(1); opacity: 0.85; }
        70%, 100% { transform: scale(1.1, 1.3); opacity: 0; }
      }
      .hero-textline {
        margin: 12px 0 0;
        font-family: var(--mono);
        font-size: 0.78rem;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--cream);
        text-shadow: 0 1px 12px rgba(0, 0, 0, 0.9);
      }
      .hero-textline a { color: var(--gold); text-underline-offset: 4px; }
      .marquee {
        position: relative;
        overflow: hidden;
        background: var(--charcoal);
        padding: 18px 0 16px;
        border-bottom: 1px solid var(--line);
      }
      .marquee::before, .marquee::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        height: 3px;
        background: linear-gradient(90deg, #d4541f, #e3a948 50%, #d4541f);
      }
      .marquee::before { top: 0; }
      .marquee::after { bottom: 0; }
      .marquee-track {
        display: flex;
        width: max-content;
        animation: marquee 46s linear infinite;
        will-change: transform;
      }
      .marquee-group {
        display: flex;
        align-items: baseline;
        flex: none;
        margin: 0;
        padding: 0;
        list-style: none;
        white-space: nowrap;
      }
      .marquee-group li {
        font-family: var(--display);
        font-weight: 500;
        font-size: clamp(1.7rem, 6vw, 3rem);
        line-height: 1.1;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: var(--cream);
      }
      .marquee-group li b { font-weight: 500; }
      .marquee-group li i { font-style: normal; color: var(--gold); margin-left: 0.4em; }
      .marquee-group li::after {
        content: "—";
        margin: 0 0.7em;
        color: var(--orange);
      }
      @keyframes marquee { to { transform: translate3d(-50%, 0, 0); } }
      .eyebrow {
        margin: 0;
        color: var(--gold);
        font-family: var(--display);
        font-size: 1rem;
        letter-spacing: 0.16em;
        text-transform: uppercase;
      }
      h1, h2, h3 { font-family: var(--display); font-weight: 500; text-transform: none; letter-spacing: 0; color: var(--gold-bright); }
      h1 {
        margin: 8px 0 10px;
        font-size: clamp(2.7rem, 12vw, 5.25rem);
        line-height: 0.9;
        text-wrap: balance;
      }
      .sub { margin: 0 0 18px; font-size: 1.15rem; }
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
        font-weight: 700;
      }
      .btn:hover { box-shadow: inset 0 -5px 0 var(--gold); }
      .order-card .checkout { margin: 8px 0 14px; }
      .order-item { margin: 14px 0 0; font-family: var(--display); font-size: 1.45rem; line-height: 1.1; }
      .order-item span { color: var(--gold); margin-left: 6px; }
      .checkout { margin-top: 18px; display: grid; gap: 6px; justify-items: start; }
      .btn-buy { width: auto; min-width: min(100%, 260px); min-height: 52px; padding: 12px 26px; }
      .checkout-alt { margin: 0; font-size: 1rem; color: #d9c9b4; }
      .checkout-alt a { color: var(--cream); text-underline-offset: 3px; }
      .addon-list li .checkout { margin-top: 12px; }
      .addon-sub { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 14px; }
      .addon-sub li { border: 0; padding: 0; }
      .addon-flavor { margin: 0; }
      .contact-email { overflow-wrap: anywhere; }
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
      .tile .k, .choice-title, .eyebrow {
        margin: 0 0 4px;
        color: var(--gold);
        font-family: var(--mono);
        letter-spacing: 0.08em;
        text-transform: uppercase;
        font-size: 0.72rem;
      }
      .spread-name, .style-name {
        margin: 0 0 4px;
        color: var(--gold-bright);
        font-family: var(--display);
        font-size: 1.45rem;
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
        height: 3px;
        width: 100%;
        margin: 12px 0 16px;
        background: linear-gradient(90deg, #d4541f, #e3a948 42%, transparent 88%);
        transform-origin: left center;
      }
      html.motion .bar { transform: scaleX(0); }
      html.motion .bar.shown { transform: scaleX(1); transition: transform 0.9s ease; }
      html.motion main > section:not(.hero) {
        opacity: 0;
        transform: translateY(28px);
      }
      html.motion main > section:not(.hero).shown {
        opacity: 1;
        transform: none;
        transition: opacity 0.7s ease, transform 0.7s ease;
      }
      .lede { margin: 0 0 16px; }
      .cards { display: grid; gap: clamp(56px, 10vw, 110px); margin-top: 34px; }
      .card {
        position: relative;
        display: grid;
        min-width: 0;
        background: none;
        border: 0;
        box-shadow: none;
      }
      .card picture {
        display: block;
        overflow: hidden;
        box-shadow: 0 34px 70px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(227, 169, 72, 0.4);
      }
      .card picture img {
        width: 100%;
        aspect-ratio: 5 / 4;
        object-fit: cover;
        background: #141414;
        transition: transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1);
      }
      .card:hover picture img { transform: scale(1.06); }
      .card-body { padding: 22px 0 0; min-width: 0; }
      .card-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 18px;
        padding-bottom: 10px;
        margin-bottom: 12px;
        border-bottom: 1px solid var(--gold);
      }
      h3 { margin: 0; font-size: clamp(1.9rem, 7vw, 3rem); line-height: 1; }
      .price {
        margin: 0;
        color: var(--gold);
        font-family: var(--display);
        font-size: clamp(2.2rem, 8vw, 3.6rem);
        line-height: 1;
        letter-spacing: 0.01em;
      }
      .card-body p { margin: 0; }
      .card-body .desc { font-size: 1.1rem; max-width: 30em; color: #ecdcc7; }
      .includes {
        margin-top: clamp(48px, 8vw, 90px);
        display: grid;
        gap: 22px;
        padding: 22px 0 0;
        background: none;
        border: 0;
        border-top: 1px solid var(--gold);
      }
      .includes h3 { color: var(--gold); font-size: 1.5rem; margin-bottom: 8px; }
      .includes ul, .choice ul { margin: 0; padding-left: 1.15rem; }
      .includes li + li, .choice li + li { margin-top: 4px; }
      .choice { margin-top: 12px; padding: 0 0 0 14px; background: none; border-left: 2px solid var(--gold); }
      .includes .choice { margin-top: 0; }
      .choice p { margin: 0; }
      .mini-dessert { margin: 0; padding-top: 14px; border-top: 1px solid var(--line); }
      .addon-group { margin: 22px 0 0; padding-top: 14px; border-top: 1px solid var(--gold); font-size: 1.1rem; color: var(--cream); }
      .addon-cards { grid-template-columns: 1fr; gap: clamp(40px, 7vw, 64px); margin-top: 22px; }
      .addon-dessert { grid-template-columns: 1fr; margin-top: clamp(44px, 7vw, 72px); }
      .addon-card h3 { font-size: clamp(1.6rem, 4.6vw, 2.1rem); }
      .addon-card .price { font-size: clamp(1.7rem, 4.6vw, 2.2rem); }
      .addon-card .card-top { gap: 12px; }
      .addon-pair { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(10px, 2vw, 18px); }
      .addon-pair figure { margin: 0; min-width: 0; }
      .addon-pair figcaption { margin-top: 10px; font-family: var(--display); font-size: clamp(1.15rem, 3.4vw, 1.5rem); line-height: 1.1; color: var(--cream); }
      .include-thumbs { list-style: none; margin: 14px 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
      .include-thumbs-dessert { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 260px; gap: 10px; }
      .include-thumbs li { min-width: 0; }
      .include-thumbs picture { display: block; overflow: hidden; box-shadow: 0 12px 26px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(227, 169, 72, 0.4); }
      .include-thumbs img { display: block; width: 100%; height: auto; aspect-ratio: 5 / 4; object-fit: cover; background: #141414; }
      .include-thumbs span { display: block; margin-top: 6px; font-size: 0.82rem; line-height: 1.2; color: #ecdcc7; }
      .mini-dessert p { margin: 0; }
      @media (min-width: 640px) {
        .addon-cards { grid-template-columns: 1fr 1fr; column-gap: clamp(24px, 4vw, 44px); }
      }
      @media (min-width: 1100px) {
        .addon-cards { grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: clamp(22px, 2.6vw, 36px); }
        .addon-dessert { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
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
      #bowls .cards { gap: clamp(48px, 9vw, 90px); margin-top: 26px; }
      #bowls .card { display: block; }
      #bowls .card-body { padding: 22px 0 0; }
      #bowls h3 { font-size: clamp(1.9rem, 6.4vw, 2.7rem); }
      #bowls .price { font-size: clamp(2.1rem, 7vw, 3.2rem); }
      #bowls .choice { margin-top: 0; }
      #bowls .choice p { font-size: 1.05rem; color: #ecdcc7; }
      #bowls .upsell { margin-top: clamp(28px, 5vw, 48px); padding-top: 14px; border-top: 1px solid var(--line); }
      @media (min-width: 640px) {
        #bowls .cards { grid-template-columns: 1fr 1fr; column-gap: clamp(28px, 4vw, 56px); align-items: start; }
        #bowls h3 { min-height: 2em; }
      }
      .kitchen-grid { display: grid; gap: 14px; margin-top: 26px; grid-template-columns: 1fr 1fr; }
      .kitchen-grid figure { position: relative; margin: 0; overflow: hidden; box-shadow: 0 24px 50px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(227, 169, 72, 0.35); }
      .kitchen-grid img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform 0.9s cubic-bezier(0.2, 0.7, 0.2, 1); }
      .kitchen-grid figure:hover img { transform: scale(1.06); }
      .k-a { grid-column: 1 / -1; aspect-ratio: 4 / 4.4; }
      .k-b, .k-c { aspect-ratio: 1 / 1; }
      .k-c { margin-top: 28px; }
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
      .tiles, .addon-list, .pillars, .spreads, .styles, .events { gap: 0; }
      .tile, .addon-list li, .pillars li, .spreads li, .styles li, .events li, .order-card {
        background: none;
        border: 0;
        border-bottom: 1px solid var(--line);
        padding: 14px 0;
      }
      .tile { border-top: 1px solid var(--gold); border-bottom: 0; }
      .tile .v { font-family: var(--display); font-size: 1.7rem; line-height: 1.1; color: var(--cream); }
      .addon-list li { font-size: 1.1rem; }
      .addon-list li:first-child { border-top: 1px solid var(--gold); }
      .pillars li { font-family: var(--display); font-size: 1.5rem; line-height: 1.15; color: var(--cream); }
      .events li { font-size: 1.1rem; }
      .order-card { border-bottom: 0; border-top: 1px solid var(--gold); padding: 20px 0 8px; }
      .order-card .btn { min-height: 58px; }
      .tag, .style-note { margin: 2px 0 0; color: #d9c9b4; }
      html.motion .card picture { opacity: 0; transform: translate3d(-80px, 36px, 0) scale(0.92); }
      html.motion .card:nth-child(even) picture { transform: translate3d(80px, 36px, 0) scale(0.92); }
      html.motion .card .card-body { opacity: 0; transform: translate3d(0, 48px, 0); }
      html.motion .card.shown picture {
        opacity: 1;
        transform: none;
        transition: opacity 0.9s ease, transform 1.1s cubic-bezier(0.2, 0.7, 0.2, 1);
      }
      html.motion .card.shown .card-body {
        opacity: 1;
        transform: none;
        transition: opacity 0.9s ease 0.2s, transform 1.1s cubic-bezier(0.2, 0.7, 0.2, 1) 0.2s;
      }
      @media (min-width: 640px) {
        .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px; }
        .kitchen-grid { grid-template-columns: 5fr 3.5fr; grid-template-rows: auto auto; }
        .k-a { grid-column: 1; grid-row: 1 / span 2; aspect-ratio: auto; min-height: 520px; }
        .k-b { grid-column: 2; grid-row: 1; aspect-ratio: 4 / 3; }
        .k-c { grid-column: 2; grid-row: 2; aspect-ratio: 4 / 3; margin-top: 0; }
        .order-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px; }
        .spreads, .styles { grid-template-columns: 1fr 1fr; column-gap: 40px; }
        .includes { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 36px; }
        .mini-dessert { border-top: 0; padding-top: 0; }
      }
      @media (max-width: 639px) {
        .order-grid { display: grid; gap: 18px; }
      }
      @media (min-width: 900px) {
        .hero { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr); align-items: center; }
        .intro .flare { height: 5px; }
        .layer-back { z-index: 0; -webkit-mask-image: none; mask-image: none; }
        .hero-media {
          position: relative;
          inset: auto;
          grid-area: 1 / 2 / 2 / 3;
          justify-self: end;
          margin-right: clamp(16px, 2vw, 36px);
          width: min(29vw, 450px);
          height: min(84vh, 820px);
          z-index: 1;
        }
        .media-glow {
          display: block;
          position: absolute;
          inset: -10% -28%;
          z-index: -1;
          background: radial-gradient(ellipse at 50% 55%, rgba(212, 84, 31, 0.62), rgba(227, 169, 72, 0.24) 46%, transparent 70%);
          filter: blur(34px);
          animation: glow-breathe 5s ease-in-out infinite;
        }
        @keyframes glow-breathe { 0%, 100% { opacity: 0.7; } 50% { opacity: 1; } }
        .media-frame {
          --rot: 1.4deg;
          border-radius: 28px 28px 28px 120px;
          box-shadow: 0 50px 110px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(227, 169, 72, 0.45), 0 0 90px rgba(212, 84, 31, 0.3);
        }
        .media-shade {
          background:
            linear-gradient(to right, rgba(15, 15, 15, 0.78), rgba(15, 15, 15, 0) 30%),
            linear-gradient(to top, rgba(15, 15, 15, 0.5), rgba(15, 15, 15, 0) 22%);
        }
        .media-cap {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          position: absolute;
          left: 0;
          right: 0;
          top: calc(100% + 18px);
          margin: 0;
          padding-top: 10px;
          border-top: 1px solid var(--gold);
          color: var(--gold);
          font-family: var(--mono);
          font-size: 0.68rem;
          letter-spacing: 0.16em;
          text-transform: uppercase;
        }
        .layer-front {
          grid-area: 1 / 1 / 2 / -1;
          align-self: stretch;
          padding: 0 0 0 clamp(24px, 4vw, 72px);
          pointer-events: none;
        }
        .hero-ui { padding: 30px 0 clamp(40px, 7vh, 72px); }
        .hero-ui a { pointer-events: auto; }
        .wordmark-name { font-size: clamp(2.4rem, 3.4vw, 3.6rem); }
        .hero-copy { max-width: min(66vw, 1040px); }
        .hero .order-notice { font-size: 0.7rem; margin-bottom: 22px; }
        .hero h1 {
          font-size: clamp(3.4rem, 7.8vw, 8.8rem);
          line-height: 0.86;
          margin-bottom: 22px;
        }
        .hero h1 .line-a { white-space: nowrap; }
        .hero h1 .line-b { font-size: 0.4em; }
        .hero .sub { font-size: 1.2rem; }
        .hero .btn { width: min(360px, 100%); min-height: 72px; font-size: 1.9rem; }
        /* Only the plate cards use the 12-column side-by-side layout; add-on and dessert cards stack normally. */
        #plates .cards .card { grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: center; }
        #plates .card picture { grid-column: 1 / 8; grid-row: 1; }
        #plates .card .card-body {
          grid-column: 7 / 13;
          grid-row: 1;
          z-index: 2;
          padding: 34px 38px;
          background: rgba(15, 15, 15, 0.93);
          border-left: 3px solid var(--orange);
          box-shadow: 0 30px 60px rgba(0, 0, 0, 0.55);
        }
        #plates .card:nth-child(even) picture { grid-column: 6 / 13; }
        #plates .card:nth-child(even) .card-body { grid-column: 1 / 7; }
        .marquee-group li { font-size: clamp(2.2rem, 3.6vw, 3.6rem); }
        #plates .wrap, #bowls .wrap, #kitchen .wrap { width: min(1240px, calc(100% - 64px)); }
      }
      @media (prefers-reduced-motion: reduce) {
        html { scroll-behavior: auto; }
        .intro { display: none; }
        .hero-video { display: none; }
        .hero-still { display: block; }
        .media-frame, .hero h1 .w, .hero h1 .accent, .hero h1 .accent::before, .hero .btn::after,
        .wisp, .sweep, .media-glow, .marquee-track {
          animation: none;
        }
        .hero h1 .w { opacity: 1; transform: none; }
        .hero .btn::after { display: none; }
        .sweep { display: none; }
        .marquee-track { width: auto; flex-wrap: wrap; justify-content: center; }
        .marquee-group[aria-hidden] { display: none; }
        .marquee-group { flex-wrap: wrap; justify-content: center; white-space: normal; }
        main > section:not(.hero), .bar, .card picture, .card .card-body, .card img, .kitchen-grid img {
          animation: none;
          opacity: 1;
          transform: none;
          transition: none;
        }
      }

      /* On-site cart and checkout */
      .cart-fab {
        position: fixed;
        right: 16px;
        bottom: calc(16px + env(safe-area-inset-bottom, 0px));
        z-index: 60;
        display: none;
        align-items: center;
        gap: 10px;
        min-height: 52px;
        padding: 10px 20px;
        border: 2px solid var(--gold);
        border-radius: 999px;
        background: linear-gradient(180deg, #e0622c, var(--orange));
        color: var(--ink);
        font-family: var(--display);
        font-size: 1.25rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
        box-shadow: 0 14px 30px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(251, 235, 217, 0.35);
      }
      html.js .cart-fab { display: inline-flex; }
      .cart-fab .cart-count {
        min-width: 28px;
        height: 28px;
        padding: 0 7px;
        border-radius: 999px;
        background: var(--charcoal);
        color: var(--gold);
        font-family: var(--mono);
        font-size: 0.9rem;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .cart-fab:focus-visible { outline: 3px solid var(--cream); outline-offset: 3px; }
      .cart-overlay {
        position: fixed;
        inset: 0;
        z-index: 70;
        background: rgba(0, 0, 0, 0.7);
      }
      .cart-drawer {
        position: fixed;
        top: 0;
        right: 0;
        bottom: 0;
        z-index: 80;
        width: min(460px, 100vw);
        display: flex;
        flex-direction: column;
        background: var(--panel);
        color: var(--cream);
        border-left: 1px solid var(--line);
        box-shadow: -30px 0 60px rgba(0, 0, 0, 0.7);
        overflow: hidden;
      }
      .cart-drawer[hidden], .cart-overlay[hidden], .cart-modal[hidden] { display: none; }
      /* Size overlays to the visible screen (visual viewport), not the layout viewport. */
      .cart-overlay, .cart-modal { right: auto; bottom: auto; width: var(--vvw, 100vw); height: var(--vvh, 100vh); }
      .cart-drawer { right: auto; bottom: auto; left: calc(var(--vvw, 100vw) - min(460px, var(--vvw, 100vw))); width: min(460px, var(--vvw, 100vw)); height: var(--vvh, 100vh); }
      .cart-fab { right: auto; bottom: auto; left: calc(var(--vvw, 100vw) - 16px); top: calc(var(--vvh, 100vh) - 16px - env(safe-area-inset-bottom, 0px)); transform: translate(-100%, -100%); }
      .cart-modal-card { max-height: calc(var(--vvh, 100vh) - 32px); }
      .cart-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 16px 18px;
        border-bottom: 1px solid var(--line);
        background: var(--charcoal);
      }
      .cart-head h2 { margin: 0; font-size: 2rem; }
      .cart-close, .cart-modal-close {
        width: 44px;
        height: 44px;
        border: 1px solid var(--line);
        background: var(--panel);
        color: var(--cream);
        font-size: 1.6rem;
        line-height: 1;
        cursor: pointer;
      }
      .cart-body { flex: 1; overflow-y: auto; padding: 16px 18px 28px; -webkit-overflow-scrolling: touch; }
      .cart-note {
        margin: 0 0 14px;
        padding: 10px 12px;
        border-left: 3px solid var(--gold);
        background: var(--charcoal);
        font-size: 0.95rem;
      }
      .cart-empty { margin: 20px 0; color: #d9c9b4; }
      .cart-lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
      .cart-line {
        padding: 12px 14px;
        background: var(--charcoal);
        border: 1px solid var(--line);
        box-shadow: 0 8px 18px rgba(0, 0, 0, 0.45);
      }
      .cart-line-top { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
      .cart-line-name { margin: 0; font-family: var(--display); font-size: 1.3rem; line-height: 1.1; }
      .cart-line-price { margin: 0; color: var(--gold); font-weight: 700; white-space: nowrap; }
      .cart-line-choices { margin: 6px 0 0; padding: 0; list-style: none; font-size: 0.92rem; color: #d9c9b4; }
      .cart-line-actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
      .qty { display: inline-flex; align-items: center; border: 1px solid var(--line); }
      .qty button {
        width: 40px;
        height: 40px;
        border: 0;
        background: var(--panel);
        color: var(--cream);
        font-size: 1.3rem;
        cursor: pointer;
      }
      .qty output { min-width: 36px; text-align: center; font-family: var(--mono); }
      .cart-link-btn {
        border: 0;
        background: none;
        color: var(--gold);
        text-decoration: underline;
        text-underline-offset: 3px;
        font: inherit;
        font-size: 0.95rem;
        cursor: pointer;
        padding: 8px 4px;
      }
      .cart-totals { margin: 16px 0 0; border-top: 1px solid var(--line); padding-top: 12px; }
      .cart-total-row { display: flex; justify-content: space-between; font-family: var(--display); font-size: 1.6rem; }
      .cart-total-row b { color: var(--gold); }
      .cart-section-title { margin: 22px 0 8px; font-family: var(--display); font-size: 1.5rem; color: var(--gold); }
      .cart-field { display: grid; gap: 4px; margin: 0 0 12px; }
      .cart-field label, .cart-legend { font-size: 0.95rem; font-weight: 700; }
      .cart-field input, .cart-field select, .choice-select {
        width: 100%;
        min-height: 46px;
        padding: 8px 10px;
        border: 1px solid #4a4a4a;
        background: var(--charcoal);
        color: var(--cream);
        font: inherit;
        font-size: 1rem;
      }
      .cart-field input:focus-visible, .choice-select:focus-visible { outline: 3px solid var(--gold); outline-offset: 1px; }
      .pickup-days { border: 0; margin: 0 0 12px; padding: 0; display: grid; gap: 6px; }
      .pickup-days label {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border: 1px solid var(--line);
        background: var(--charcoal);
        cursor: pointer;
      }
      .pickup-days input { width: 20px; height: 20px; accent-color: #d4541f; }
      .pickup-days label.is-sold-out { cursor: not-allowed; opacity: 0.55; }
      .pickup-days label.is-sold-out input { cursor: not-allowed; }
      .cutoff-tag {
        margin-left: auto;
        color: var(--cream);
        font-family: var(--mono);
        font-size: 0.68rem;
        letter-spacing: 0.04em;
      }
      .sold-out-tag {
        margin-left: auto;
        color: var(--gold);
        font-family: var(--mono);
        font-size: 0.72rem;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .pay-buttons { margin-top: 14px; min-height: 50px; }
      .cart-error {
        margin: 10px 0 0;
        padding: 10px 12px;
        border: 1px solid var(--orange);
        background: rgba(212, 84, 31, 0.15);
      }
      .cart-fallback { margin: 14px 0 0; font-size: 0.98rem; }
      .cart-confirm { text-align: center; padding: 10px 0; }
      .cart-confirm h3 { font-family: var(--display); font-size: 2rem; margin: 0 0 8px; color: var(--gold); }
      .cart-confirm .order-id { font-family: var(--mono); font-size: 1.1rem; color: var(--cream); }
      .cart-confirm ul { list-style: none; padding: 0; margin: 14px 0; text-align: left; display: grid; gap: 8px; }
      .cart-modal {
        position: fixed;
        inset: 0;
        z-index: 90;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 16px;
        background: rgba(0, 0, 0, 0.72);
      }
      @media (min-width: 640px) { .cart-modal { align-items: center; } }
      .cart-modal-card {
        width: min(480px, 100%);
        max-height: calc(100dvh - 32px);
        overflow-y: auto;
        background: var(--panel);
        border: 1px solid var(--gold);
        box-shadow: 0 30px 70px rgba(0, 0, 0, 0.75);
        padding: 18px;
      }
      .cart-modal-card h2 { margin: 0; font-size: 1.9rem; }
      .cart-modal-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 6px; }
      .cart-modal-price { margin: 0 0 12px; color: var(--gold); font-weight: 700; }
      .cart-modal .btn { border: 0; cursor: pointer; margin-top: 6px; }
      body.cart-locked { overflow: hidden; }

      /* Soul Food Sunday */
      .sfs .sfs-tag { font-style: italic; color: var(--gold); }
      .sfs-when { margin: 0 0 22px; color: var(--cream); font-weight: 600; }
      .sfs .card picture img { aspect-ratio: 16 / 9; object-fit: cover; width: 100%; height: auto; }
      .sfs-extras { display: grid; gap: 16px; margin-top: 28px; }
      .sfs-extra { background: var(--panel, #171717); border: 1px solid var(--line); padding: 16px; }
      .sfs-extra .desc { margin: 4px 0 10px; }
      .sfs-note { margin-top: 22px; }
      @media (min-width: 640px) { .sfs-extras { grid-template-columns: 1fr 1fr; } }

      /* sticky top nav */
      [id] { scroll-margin-top: 80px; }
      .topnav {
        position: sticky; top: 0; z-index: 60;
        background: rgba(15, 15, 15, 0.92);
        -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
        border-bottom: 1px solid var(--line);
      }
      .topnav-bar {
        display: flex; align-items: center; gap: 10px;
        max-width: 1200px; margin: 0 auto; padding: 8px 14px; min-height: 58px;
      }
      .topnav-brand {
        font-family: var(--display); font-size: 1.25rem; letter-spacing: 0.06em;
        color: var(--cream); text-decoration: none; text-transform: uppercase; margin-right: auto; white-space: nowrap;
      }
      .topnav-brand small { color: var(--gold); font-size: 0.85em; }
      .topnav-menu a, .topnav-cart, .topnav-toggle {
        font-family: var(--mono, var(--display)); font-size: 0.86rem; letter-spacing: 0.08em; text-transform: uppercase;
        color: var(--cream); text-decoration: none;
      }
      .topnav-cart, .topnav-toggle {
        background: transparent; border: 1px solid var(--line); border-radius: 6px; cursor: pointer;
        min-height: 42px; padding: 8px 12px; display: inline-flex; align-items: center; gap: 6px;
      }
      .topnav-cart-count {
        display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 5px;
        border-radius: 11px; background: var(--orange); color: var(--ink); font-weight: 700;
      }
      .topnav-cart { display: none; }
      html.js .topnav-cart { display: inline-flex; }
      .topnav-order { color: var(--gold) !important; }
      .tt-bars, .tt-bars::before, .tt-bars::after { display: block; width: 16px; height: 2px; background: var(--gold); position: relative; }
      .tt-bars::before, .tt-bars::after { content: ""; position: absolute; left: 0; }
      .tt-bars::before { top: -5px; } .tt-bars::after { top: 5px; }
      @media (max-width: 899px) {
        .topnav-menu {
          display: none; position: absolute; left: 0; right: 0; top: 100%;
          flex-direction: column; background: #0F0F0F; border-bottom: 1px solid var(--line);
          padding: 6px 14px 12px;
        }
        .topnav.open .topnav-menu { display: flex; }
        .topnav-menu a { padding: 14px 4px; border-bottom: 1px solid var(--line); font-size: 1rem; }
        .topnav-menu a:last-child { border-bottom: 0; }
      }
      @media (min-width: 900px) {
        .topnav-toggle { display: none; }
        .topnav-menu { display: flex; align-items: center; gap: 22px; }
        .topnav-menu a:hover { color: var(--gold); }
      }

      /* hero choices */
      .hero-choices { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 18px 0 12px; }
      .hero-choice {
        flex-direction: column; gap: 2px; min-height: 104px; padding: 14px 10px; text-align: center; text-decoration: none;
        border-radius: 10px;
        background: linear-gradient(180deg, #E0602A 0%, var(--orange) 55%, #B9431A 100%);
        box-shadow: 0 10px 30px rgba(212, 84, 31, 0.35), inset 0 1px 0 rgba(251, 235, 217, 0.25);
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }
      .hero-choice:hover, .hero-choice:focus-visible { transform: translateY(-2px); box-shadow: 0 14px 36px rgba(212, 84, 31, 0.5); }
      .hero-choice-catering {
        background: linear-gradient(180deg, #1F1A14 0%, var(--panel) 100%);
        border-color: var(--gold); color: var(--cream);
        box-shadow: 0 10px 30px rgba(227, 169, 72, 0.18), inset 0 1px 0 rgba(227, 169, 72, 0.25);
      }
      .hero-choice .hc-kicker { font-family: var(--mono, var(--display)); font-size: 0.68rem; letter-spacing: 0.16em; text-transform: uppercase; opacity: 0.85; }
      .hero-choice .hc-title { font-size: clamp(1.35rem, 5.6vw, 1.9rem); line-height: 1; text-transform: uppercase; }
      .hero-choice-catering .hc-title { color: var(--gold); }
      .hero-choice .hc-note { font-family: var(--body, inherit); font-size: 0.78rem; letter-spacing: 0.02em; text-transform: none; opacity: 0.85; }
      @media (max-width: 359px) { .hero-choices { grid-template-columns: 1fr; } }

      /* made with these hands */
      .hands { background: var(--ink); padding: 56px 0 64px; border-top: 1px solid var(--line); overflow: hidden; }
      .hands-head { max-width: 1200px; margin: 0 auto 24px; padding: 0 16px; }
      .hands-head h2 { margin: 6px 0 10px; }
      /* Masonry columns: every photo keeps its natural aspect ratio, so nothing is cropped and there are no gaps. */
      .hands-grid {
        columns: 2; column-gap: 8px; padding: 0 8px; max-width: 1600px; margin: 0 auto;
      }
      .hands-tile { position: relative; margin: 0 0 8px; overflow: hidden; border-radius: 8px; background: var(--panel); border: 1px solid var(--line); break-inside: avoid; -webkit-column-break-inside: avoid; page-break-inside: avoid; }
      .hands-tile picture, .hands-tile img { display: block; width: 100%; height: auto; }
      .hands-video video { display: block; width: 100%; height: 100%; object-fit: cover; }
      .hands-video { aspect-ratio: 9 / 16; }
      .hands-tile img, .hands-video video { transition: transform 1.2s cubic-bezier(0.2, 0.7, 0.2, 1), filter 0.6s ease; }
      .hands-tile::after {
        content: ""; position: absolute; inset: 0; pointer-events: none;
        background: linear-gradient(180deg, rgba(15, 15, 15, 0) 55%, rgba(15, 15, 15, 0.55) 100%);
      }
      @media (hover: hover) {
        .hands-tile:hover img, .hands-tile:hover video { filter: saturate(1.12) contrast(1.04); }
      }
      @supports (animation-timeline: view()) {
        @media (prefers-reduced-motion: no-preference) {
          .hands-tile { animation: hands-rise linear both; animation-timeline: view(); animation-range: entry 0% entry 60%; }
        }
      }
      @keyframes hands-rise { from { opacity: 0; transform: translateY(36px) scale(0.96); } to { opacity: 1; transform: none; } }
      @keyframes hands-drift { from { transform: scale(1.12) translateY(-2%); } to { transform: scale(1.02) translateY(2%); } }
      @media (min-width: 640px) {
        .hands-grid { columns: 3; column-gap: 10px; padding: 0 10px; }
        .hands-tile { margin-bottom: 10px; }
      }
      @media (min-width: 1100px) {
        .hands-grid { columns: 4; }
      }

      /* catering top with background */
      #catering { padding-top: 0; }
      .catering-hero { position: relative; isolation: isolate; overflow: hidden; padding: 88px 0 72px; border-bottom: 1px solid var(--line); }
      .catering-bg, .catering-shade { position: absolute; inset: 0; z-index: -1; }
      .cb-slide { position: absolute; inset: 0; opacity: 0; transition: opacity 1.8s ease; }
      .cb-slide.on { opacity: 1; }
      .cb-slide picture, .cb-slide img { display: block; width: 100%; height: 100%; object-fit: cover; }
      .cb-slide.on img { animation: cb-zoom 8s linear both; }
      @keyframes cb-zoom { from { transform: scale(1); } to { transform: scale(1.06); } }
      .catering-shade {
        background:
          linear-gradient(90deg, rgba(15, 15, 15, 0.94) 0%, rgba(15, 15, 15, 0.82) 55%, rgba(15, 15, 15, 0.6) 100%),
          linear-gradient(180deg, rgba(15, 15, 15, 0.6) 0%, rgba(15, 15, 15, 0.2) 50%, rgba(15, 15, 15, 0.95) 100%);
      }
      .catering-intro { position: relative; max-width: 1200px; }
      .catering-intro h2 { text-shadow: 0 2px 16px rgba(0, 0, 0, 0.8); }
      .catering-lead { max-width: 560px; color: var(--cream); font-size: 1.08rem; margin: 0 0 22px; text-shadow: 0 1px 10px rgba(0, 0, 0, 0.9); }
      .catering-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px; }
      .catering-start { width: auto; min-width: 260px; border-radius: 8px; box-shadow: 0 10px 30px rgba(212, 84, 31, 0.4); text-decoration: none; }
      .catering-call { margin: 0; color: var(--cream); }
      .catering-call a { color: var(--gold); text-underline-offset: 4px; }
      #catering-details { padding-top: 40px; }

      /* catering packages and locked prices */
      .catering-prices { margin: 0 0 36px; }
      .cp-planned { margin: 0 0 10px; padding: 10px 14px; border-left: 4px solid var(--gold); background: var(--panel); color: var(--cream); font-weight: 600; }
      .cp-groups { display: grid; gap: 10px; }
      .cp-group { border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
      .cp-group summary { cursor: pointer; list-style: none; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 12px 16px; color: var(--cream); font-weight: 600; font-size: 1.05rem; }
      .cp-group summary::-webkit-details-marker { display: none; }
      .cp-group summary::after { content: "+"; color: var(--gold); font-size: 1.3rem; line-height: 1; }
      .cp-group[open] summary::after { content: "−"; }
      .cp-group .cp-count { margin-left: auto; color: var(--gold); font-weight: 400; font-size: 0.88rem; text-align: right; }
      .cp-chips { list-style: none; margin: 0; padding: 0 14px 14px; display: flex; flex-wrap: wrap; gap: 8px; }
      .cp-chips li { margin: 0; padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--charcoal); color: var(--cream); font-size: 0.92rem; line-height: 1.3; }
      .cp-chips li.cp-prem { border-color: var(--gold); color: var(--gold); }
      .cp-choices-note { margin: 0 0 10px; }
      .catering-prices .cp-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 18px; }
      .catering-prices h3.group { margin-top: 0; font-size: 1.9rem; }
      .cp-min { margin: 0; padding: 6px 14px; border: 1px solid var(--gold); border-radius: 999px; color: var(--gold); font-size: 0.95rem; letter-spacing: 0.02em; }
      .cp-lead { max-width: 720px; margin: 6px 0 18px; color: var(--cream); }
      .cp-packages { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .cp-packages li { background: var(--panel); border: 1px solid var(--line); border-top: 4px solid var(--orange); border-radius: 10px; padding: 18px 18px 16px; }
      .cp-packages h4 { margin: 0 0 4px; font-family: var(--display); font-size: 1.55rem; color: var(--cream); font-weight: 600; }
      .cp-from { margin: 0 0 10px; color: var(--gold); font-size: 0.95rem; }
      .cp-from strong { font-size: 1.35rem; }
      .cp-packages ul { margin: 0; padding-left: 18px; color: var(--cream); }
      .cp-packages li li { background: none; border: 0; border-radius: 0; padding: 2px 0; }
      .cp-sub { margin: 28px 0 10px; font-family: var(--display); font-size: 1.4rem; color: var(--gold); font-weight: 600; }
      .cp-table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
      .cp-table { width: 100%; border-collapse: collapse; min-width: 560px; }
      .cp-table th, .cp-table td { padding: 12px 14px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line); color: var(--cream); }
      .cp-table thead th { color: var(--gold); font-weight: 600; background: var(--charcoal); }
      .cp-table td.num, .cp-table th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .cp-table tbody tr:last-child td, .cp-table tbody tr:last-child th { border-bottom: 0; }
      .cp-table tbody th { font-weight: 600; color: var(--cream); white-space: nowrap; }
      .cp-table .cp-tier-meats { color: var(--cream); }
      .cp-note { margin: 8px 0 0; font-size: 0.92rem; color: var(--cream); opacity: 0.85; }
      .cp-service { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .cp-service li { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; color: var(--cream); }
      .cp-service strong { display: block; color: var(--gold); font-size: 1.1rem; margin-bottom: 4px; }
      .cp-example { margin: 26px 0 0; padding: 18px 20px; border-left: 4px solid var(--gold); background: var(--panel); border-radius: 0 10px 10px 0; color: var(--cream); }
      .cp-example p { margin: 0; }
      .cp-example .cp-example-total { margin-top: 6px; font-family: var(--display); font-size: 1.5rem; color: var(--gold); }
      .cp-deposit { margin: 14px 0 0; color: var(--cream); }
      .cp-cta { margin: 22px 0 0; display: flex; flex-wrap: wrap; align-items: center; gap: 12px 18px; }
      .cp-cta .btn { width: auto; min-width: 280px; border-radius: 8px; text-decoration: none; }
      @media (max-width: 860px) {
        .cp-packages, .cp-service { grid-template-columns: 1fr; }
      }
      @media (max-width: 639px) {
        .cp-table { min-width: 0; table-layout: fixed; }
        .cp-table th, .cp-table td { padding: 10px 6px; font-size: 0.84rem; overflow-wrap: normal; }
        .cp-table th:first-child, .cp-table td:first-child { width: 22%; }
        .cp-table th.num, .cp-table td.num { width: 15%; }
        .cp-table td.num, .cp-table th.num { white-space: normal; }
        .cp-table tbody th { white-space: normal; }
        .cp-cta .btn { width: 100%; }
        .catering-prices h3.group { font-size: 1.6rem; }
      }
      @media (max-width: 639px) {
        .catering-hero { padding: 64px 0 52px; }
        .catering-shade { background: linear-gradient(180deg, rgba(15, 15, 15, 0.82) 0%, rgba(15, 15, 15, 0.78) 60%, rgba(15, 15, 15, 0.96) 100%); }
        .catering-start { width: 100%; }
      }
      @media (prefers-reduced-motion: reduce) {
        .cb-slide.on img { animation: none; }
        .hands-tile img, .hands-video video { transition: none; }
      }
    </style>
  </head>
  <body>
    <div class="intro" aria-hidden="true"><i class="cu-top"></i><i class="cu-bot"></i><span class="flare"></span></div>
    <a class="skip" href="#order">Skip to order</a>
    <header class="topnav" id="topnav">
      <div class="topnav-bar">
        <a class="topnav-brand" href="#top"><span>Paradise Catering</span> <small>ABQ</small></a>
        <nav class="topnav-menu" id="topnav-menu" aria-label="Main">
          <a href="#plates">Plates</a>
          <a href="#soul-food-sunday">Soul Food Sunday</a>
          <a href="#bowls">Bowls</a>
          <a href="#addons">Add-ons</a>
          <a href="#hands">Made with these hands</a>
          <a href="#catering">Catering</a>
          <a href="#order" class="topnav-order">Order</a>
        </nav>
        <button type="button" class="topnav-cart" id="topnav-cart" aria-haspopup="dialog" aria-controls="cart-drawer">Cart <span class="topnav-cart-count" id="topnav-cart-count">0</span></button>
        <button type="button" class="topnav-toggle" id="topnav-toggle" aria-expanded="false" aria-controls="topnav-menu"><span class="tt-bars" aria-hidden="true"></span>Menu</button>
      </div>
    </header>
    <main>
      <section class="hero" id="top" aria-labelledby="page-title">
        <div class="layer-back" aria-hidden="true">
          <div class="wisp wisp-a"></div>
          <div class="wisp wisp-b"></div>
          <div class="sweep"></div>
          <div class="ember-still">
            <i style="left:18%;bottom:22%"></i>
            <i style="left:36%;bottom:48%"></i>
            <i style="left:58%;bottom:30%"></i>
            <i style="left:74%;bottom:16%"></i>
          </div>
          <canvas id="embers"></canvas>
        </div>
        <div class="hero-media">
          <div class="media-glow" aria-hidden="true"></div>
          <div class="media-frame">
            <video class="hero-video" muted loop playsinline autoplay preload="auto" poster="${HERO_MEDIA.poster}" width="720" height="1280" aria-hidden="true" tabindex="-1" data-mp4="${HERO_MEDIA.mp4}" data-webm="${HERO_MEDIA.webm}"></video>
            <img class="hero-still" src="${HERO_MEDIA.still}" width="1200" height="2133" alt="${escapeHtml(HERO_MEDIA.stillAlt)}" loading="lazy" decoding="async">
            <div class="media-shade" aria-hidden="true"></div>
          </div>
          <p class="media-cap" aria-hidden="true"><span>Fri · Sat · Sun pickup</span><span>Order by 5pm the day before</span></p>
        </div>
        <div class="layer-front">
          <div class="hero-ui">
            <a class="wordmark" href="#top">
              <span class="wordmark-name">Paradise Catering</span>
              <span class="wordmark-label">ABQ · Smoked &amp; Fire-Grilled</span>
            </a>
            <div class="hero-copy">
              ${orderNotice()}
              <h1 id="page-title"><span class="line line-a"><span class="w" style="--i:0">Smoked</span> <span class="w" style="--i:1">&amp;</span> <span class="w accent" style="--i:2" data-t="fire-grilled.">fire-grilled.</span></span> <span class="line line-b"><span class="w" style="--i:3">Plated</span> <span class="w" style="--i:4">for</span> <span class="w" style="--i:5">the</span> <span class="w" style="--i:6">people</span> <span class="w" style="--i:7">you</span> <span class="w" style="--i:8">love.</span></span></h1>
              <p class="sub">Plates, bowls, and catering for pickup in Albuquerque.</p>
              <div class="hero-choices" role="group" aria-label="Choose what to order">
                <a class="btn hero-choice" href="#plates"><span class="hc-kicker">Weekend pickup</span><span class="hc-title">Order Plates</span><span class="hc-note">Plates &amp; bowls</span></a>
                <a class="btn hero-choice hero-choice-catering" href="#catering"><span class="hc-kicker">Events &amp; parties</span><span class="hc-title">Catering</span><span class="hc-note">Spreads for a crowd</span></a>
              </div>
              <p class="hero-textline">Call to order: <a href="${tel}">${phone}</a></p>
            </div>
          </div>
        </div>
      </section>
      <div class="marquee">
        <div class="marquee-track">
          ${marqueeGroup(cfg, false)}
          ${marqueeGroup(cfg, true)}
        </div>
      </div>
      <section id="hands" class="hands" aria-labelledby="hands-title">
        <div class="hands-head">
          <p class="eyebrow">From our kitchen and our catering events</p>
          <h2 id="hands-title">Made with these hands</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede">Real food, cooked by Clarence. Weekend plates and bowls are on the menu below; some dishes shown here are from our catering events.</p>
        </div>
        <div class="hands-grid">
          <figure class="hands-tile hn-1">
            <picture>
              <source type="image/webp" srcset="hands/hands-oxtails-rice-plate.webp">
              <img width="900" height="1600" src="hands/hands-oxtails-rice-plate.jpg" alt="Braised oxtails over rice with smothered greens and macaroni and cheese on a white plate" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hn-2">
            <picture>
              <source type="image/webp" srcset="hands/hands-oxtail-pan.webp">
              <img width="747" height="1600" src="hands/hands-oxtail-pan.jpg" alt="Pan of slow-braised oxtails in a rich brown gravy" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hands-video hn-3">
            <video muted loop playsinline preload="none" poster="hands/hands-video-e9066bc9-poster.jpg" width="540" height="960" aria-label="Clarence's video of salmon, wings and other dishes from the Paradise Catering ABQ kitchen">
              <source src="hands/hands-video-e9066bc9.mp4" type="video/mp4">
            </video>
          </figure>
          <figure class="hands-tile hn-4">
            <picture>
              <source type="image/webp" srcset="hands/hands-short-rib-grits.webp">
              <img width="900" height="1600" src="hands/hands-short-rib-grits.jpg" alt="Braised short rib over creamy grits with gravy" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hn-5">
            <picture>
              <source type="image/webp" srcset="hands/hands-gumbo-rice.webp">
              <img width="900" height="1600" src="hands/hands-gumbo-rice.jpg" alt="Bowl of gumbo with a scoop of white rice, shrimp and sausage" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hn-6">
            <picture>
              <source type="image/webp" srcset="hands/hands-tomahawk-mac.webp">
              <img width="900" height="1600" src="hands/hands-tomahawk-mac.jpg" alt="Tomahawk steak with macaroni and cheese, mashed potatoes and green beans" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hands-video hn-7">
            <video muted loop playsinline preload="none" poster="hands/hands-video-49a0bba6-poster.jpg" width="540" height="960" aria-label="Clarence's video of glazed salmon and butter-poached lobster from the Paradise Catering ABQ kitchen">
              <source src="hands/hands-video-49a0bba6.mp4" type="video/mp4">
            </video>
          </figure>
          <figure class="hands-tile hn-8">
            <picture>
              <source type="image/webp" srcset="hands/hands-glazed-wings-pan.webp">
              <img width="1200" height="1600" src="hands/hands-glazed-wings-pan.jpg" alt="Foil pan of glazed, charred chicken wings and drumsticks" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hn-9">
            <picture>
              <source type="image/webp" srcset="hands/hands-fish-orzo.webp">
              <img width="900" height="1600" src="hands/hands-fish-orzo.jpg" alt="Seared fish fillet over golden orzo with sauteed greens and cherry tomatoes" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hn-10">
            <picture>
              <source type="image/webp" srcset="hands/hands-blackened-fish-dirty-rice.webp">
              <img width="1600" height="900" src="hands/hands-blackened-fish-dirty-rice.jpg" alt="Blackened fish fillet with dirty rice and crawfish cream sauce, topped with green onion" loading="lazy" decoding="async">
            </picture>
          </figure>
          <figure class="hands-tile hands-video hn-11">
            <video muted loop playsinline preload="none" poster="hands/hands-video-85c443d5-poster.jpg" width="540" height="960" aria-label="Clarence's video of red beans and rice, oxtails, gumbo and short rib from the Paradise Catering ABQ kitchen">
              <source src="hands/hands-video-85c443d5.mp4" type="video/mp4">
            </video>
          </figure>
          <figure class="hands-tile hn-12">
            <picture>
              <source type="image/webp" srcset="hands/hands-sausage-orange-sauce.webp">
              <img width="1200" height="1600" src="hands/hands-sausage-orange-sauce.jpg" alt="Grilled sausage plate with parmesan and orange sauce, dirty rice and green beans" loading="lazy" decoding="async">
            </picture>
          </figure>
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
                <div class="card-top">
                  <h3>Bayou Stuffed Chicken</h3>
                  <p class="price">${price}</p>
                </div>
                <p class="desc">Stuffed with alligator, andouille, cream cheese &amp; jalapeños, served over garlic mashed potatoes.</p>
                ${itemCheckout(cfg, "bayou-stuffed-chicken", "Hi, I'd like to preorder the Bayou Stuffed Chicken plate from Paradise Catering ABQ")}
              </div>
            </article>
            <article class="card">
              <picture>
                <source srcset="images/salmon.webp" type="image/webp">
                <img src="images/salmon.jpg" width="1200" height="900" alt="${escapeHtml(SALMON_ALT)}" loading="lazy" decoding="async">
              </picture>
              <div class="card-body">
                <div class="card-top">
                  <h3>Jerk Honey Butter Glazed Salmon</h3>
                  <p class="price">${price}</p>
                </div>
                <p class="desc">With blackened shrimp, served over turmeric basil rice.</p>
                ${itemCheckout(cfg, "jerk-honey-butter-salmon", "Hi, I'd like to preorder the Jerk Honey Butter Glazed Salmon plate from Paradise Catering ABQ")}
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
            <div class="mini-dessert">
              <p>Mini dessert cup: Peach Cobbler Cheesecake Pudding or Lemon Blueberry Cheesecake Pudding</p>
            </div>
          </div>
        </div>
      </section>


      <section id="soul-food-sunday" class="sfs" aria-labelledby="sfs-title">
        <div class="wrap">
          <p class="eyebrow">Sunday pickup only</p>
          <h2 id="sfs-title">Soul Food Sunday</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede sfs-tag">Plated for the people you love.</p>
          <p class="sfs-when">Sunday pickup 3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque · Soul Food Sunday orders close Saturday 6:00 PM MT</p>
          <div class="cards">
            <article class="card">
              ${soulFoodPicture("soul-food-braised-oxtails", "Braised oxtails in brown gravy over rice, with collard greens, macaroni and cheese and candied yams, on a dark table")}
              <div class="card-body">
                <div class="card-top">
                  <h3>Braised Oxtails plate</h3>
                  <p class="price">${sfsOxtail}</p>
                </div>
                <p class="desc">Served over rice with corn bread, plus your choice of two sides.</p>
                ${itemCheckout(cfg, "soul-food-braised-oxtails", "")}
              </div>
            </article>
            <article class="card">
              ${soulFoodPicture("soul-food-smothered-turkey-wings", "Smothered turkey wing in gravy over rice, with smoked collard greens, candied yams and a slice of corn bread")}
              <div class="card-body">
                <div class="card-top">
                  <h3>Smothered Turkey Wings plate</h3>
                  <p class="price">${sfsTurkey}</p>
                </div>
                <p class="desc">Served over rice with corn bread, plus your choice of two sides.</p>
                ${itemCheckout(cfg, "soul-food-smothered-turkey-wings", "")}
              </div>
            </article>
          </div>
          <div class="includes sfs-includes">
            <div>
              <h3>Every plate comes with</h3>
              <ul>
                <li>Served over rice with corn bread</li>
              </ul>
            </div>
            <div class="choice">
              <p class="choice-title">Choice of two sides (required)</p>
              <ul>
                <li>Mac &amp; Cheese</li>
                <li>Smoked Collards</li>
                <li>Candied Yams</li>
              </ul>
            </div>
          </div>
          <div class="sfs-extras">
            <div class="sfs-extra">
              <p class="order-item">Extra side <span>${sfsSide}</span></p>
              <p class="desc">Mac &amp; Cheese, Smoked Collards or Candied Yams.</p>
              ${itemCheckout(cfg, "soul-food-extra-side", "")}
            </div>
            <div class="sfs-extra">
              <p class="order-item">Dessert <span>${sfsDessert}</span></p>
              <p class="desc">Peach Cobbler Pudding or Lemon Blueberry Cheesecake Pudding.</p>
              ${itemCheckout(cfg, "soul-food-dessert", "")}
            </div>
          </div>
          <p class="help sfs-note">Soul Food Sunday items are for Sunday pickup. Friday and Saturday pickups are the weekly plates and bowls. Call to order: <a href="${tel}">${phone}</a></p>
        </div>
      </section>

      <section id="bowls">
        <div class="wrap">
          <h2>Bowls</h2>
          <div class="bar" aria-hidden="true"></div>
          <p class="lede">One size, ${bowlPrice} flat.</p>
          <div class="cards">
            <article class="card">
              <picture>
                <source type="image/webp" srcset="images/bowl-green-chile-lemon-pepper-640.webp 640w, images/bowl-green-chile-lemon-pepper.webp 1080w" sizes="${BOWL_SIZES}">
                <img src="images/bowl-green-chile-lemon-pepper.jpg" srcset="images/bowl-green-chile-lemon-pepper-640.jpg 640w, images/bowl-green-chile-lemon-pepper.jpg 1080w" sizes="${BOWL_SIZES}" width="1080" height="864" alt="${escapeHtml(GREEN_CHILE_BOWL_ALT)}" loading="lazy" decoding="async">
              </picture>
              <div class="card-body">
                <div class="card-top">
                  <h3>Green Chile Lemon Pepper Bowl</h3>
                  <p class="price">${bowlPrice}</p>
                </div>
                ${choiceBase()}
                ${itemCheckout(cfg, "green-chile-lemon-pepper-bowl", "Hi, I'd like to preorder the Green Chile Lemon Pepper Bowl from Paradise Catering ABQ")}
              </div>
            </article>
            <article class="card">
              <picture>
                <source type="image/webp" srcset="images/bowl-jerk-chicken-640.webp 640w, images/bowl-jerk-chicken.webp 1080w" sizes="${BOWL_SIZES}">
                <img src="images/bowl-jerk-chicken.jpg" srcset="images/bowl-jerk-chicken-640.jpg 640w, images/bowl-jerk-chicken.jpg 1080w" sizes="${BOWL_SIZES}" width="1080" height="864" alt="${escapeHtml(JERK_BOWL_ALT)}" loading="lazy" decoding="async">
              </picture>
              <div class="card-body">
                <div class="card-top">
                  <h3>Jerk Chicken Bowl</h3>
                  <p class="price">${bowlPrice}</p>
                </div>
                ${choiceBase()}
                ${itemCheckout(cfg, "jerk-chicken-bowl", "Hi, I'd like to preorder the Jerk Chicken Bowl from Paradise Catering ABQ")}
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
          <p class="lede">Lemonades &amp; dessert cups ${addonPrice} · Sweet tea ${sweetTeaPrice}</p>
          <p class="addon-group">Fresh-squeezed specialty lemonade — Blueberry, Strawberry, Mango</p>
          <div class="cards addon-cards">
            ${addonCard("drink-blueberry-lemonade", "Blueberry lemonade", addonPrice, itemCheckout(cfg, "blueberry-lemonade", "Hi, I'd like to add a blueberry lemonade from Paradise Catering ABQ"))}
            ${addonCard("drink-strawberry-lemonade", "Strawberry lemonade", addonPrice, itemCheckout(cfg, "strawberry-lemonade", "Hi, I'd like to add a strawberry lemonade from Paradise Catering ABQ"))}
            ${addonCard("drink-mango-lemonade", "Mango lemonade", addonPrice, itemCheckout(cfg, "mango-lemonade", "Hi, I'd like to add a mango lemonade from Paradise Catering ABQ"))}
            ${addonCard("drink-sweet-tea", "Sweet tea", sweetTeaPrice, itemCheckout(cfg, "sweet-tea", "Hi, I'd like to add a sweet tea from Paradise Catering ABQ"))}
          </div>
          <div class="cards addon-dessert">
            <article class="card addon-card addon-card-dessert">
              <div class="addon-pair">
                <figure>
                  ${addonPicture("dessert-peach-cobbler-cheesecake-pudding", ADDON_SIZES)}
                  <figcaption>Peach Cobbler Cheesecake Pudding</figcaption>
                </figure>
                <figure>
                  ${addonPicture("dessert-lemon-blueberry-cheesecake-pudding", ADDON_SIZES)}
                  <figcaption>Lemon Blueberry Cheesecake Pudding</figcaption>
                </figure>
              </div>
              <div class="card-body">
                <div class="card-top">
                  <h3>Extra dessert cup</h3>
                  <p class="price">${addonPrice}</p>
                </div>
                <p class="desc">Peach Cobbler Cheesecake Pudding or Lemon Blueberry Cheesecake Pudding. Pick your flavor in the cart.</p>
                ${itemCheckout(cfg, "dessert-cup", "Hi, I'd like to add a dessert cup from Paradise Catering ABQ")}
              </div>
            </article>
          </div>
        </div>
      </section>

      <section id="pickup">
        <div class="wrap">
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

      <section id="order">
        <div class="wrap">
          <h2>Order</h2>
          <div class="bar" aria-hidden="true"></div>
          ${orderNotice()}
          <div class="order-grid">
            <div class="order-card" id="order-plates">
              <h3>Plates</h3>
              <p class="order-item">Bayou Stuffed Chicken <span>${price}</span></p>
               ${itemCheckout(cfg, "bayou-stuffed-chicken", "Hi, I'd like to preorder the Bayou Stuffed Chicken plate from Paradise Catering ABQ")}
               <p class="order-item">Jerk Honey Butter Glazed Salmon <span>${price}</span></p>
               ${itemCheckout(cfg, "jerk-honey-butter-salmon", "Hi, I'd like to preorder the Jerk Honey Butter Glazed Salmon plate from Paradise Catering ABQ")}
              <p class="help">Add items to your cart and check out on this page.</p>
            </div>
            <div class="order-card" id="order-soul-food-sunday">
              <h3>Soul Food Sunday <small>(Sunday pickup)</small></h3>
              <p class="order-item">Braised Oxtails plate <span>${sfsOxtail}</span></p>
               ${itemCheckout(cfg, "soul-food-braised-oxtails", "")}
               <p class="order-item">Smothered Turkey Wings plate <span>${sfsTurkey}</span></p>
               ${itemCheckout(cfg, "soul-food-smothered-turkey-wings", "")}
               <p class="order-item">Extra side <span>${sfsSide}</span></p>
               ${itemCheckout(cfg, "soul-food-extra-side", "")}
               <p class="order-item">Dessert <span>${sfsDessert}</span></p>
               ${itemCheckout(cfg, "soul-food-dessert", "")}
              <p class="help">Sunday pickup 3:00–5:00 PM. Soul Food Sunday orders close Saturday 6:00 PM MT.</p>
            </div>
            <div class="order-card" id="order-bowls">
              <h3>Bowls</h3>
              <p class="order-item">Green Chile Lemon Pepper Bowl <span>${bowlPrice}</span></p>
               ${itemCheckout(cfg, "green-chile-lemon-pepper-bowl", "Hi, I'd like to preorder the Green Chile Lemon Pepper Bowl from Paradise Catering ABQ")}
               <p class="order-item">Jerk Chicken Bowl <span>${bowlPrice}</span></p>
               ${itemCheckout(cfg, "jerk-chicken-bowl", "Hi, I'd like to preorder the Jerk Chicken Bowl from Paradise Catering ABQ")}
              <p class="help">Add items to your cart and check out on this page.</p>
            </div>
            <div class="order-card" id="order-addons">
              <h3>Extras</h3>
              <p class="order-item">Blueberry lemonade <span>${addonPrice}</span></p>
               ${itemCheckout(cfg, "blueberry-lemonade", "Hi, I'd like to add a blueberry lemonade from Paradise Catering ABQ")}
               <p class="order-item">Strawberry lemonade <span>${addonPrice}</span></p>
               ${itemCheckout(cfg, "strawberry-lemonade", "Hi, I'd like to add a strawberry lemonade from Paradise Catering ABQ")}
               <p class="order-item">Mango lemonade <span>${addonPrice}</span></p>
               ${itemCheckout(cfg, "mango-lemonade", "Hi, I'd like to add a mango lemonade from Paradise Catering ABQ")}
               <p class="order-item">Sweet tea <span>${sweetTeaPrice}</span></p>
               ${itemCheckout(cfg, "sweet-tea", "Hi, I'd like to add a sweet tea from Paradise Catering ABQ")}
               <p class="order-item">Dessert cup <span>${addonPrice}</span></p>
               ${itemCheckout(cfg, "dessert-cup", "Hi, I'd like to add a dessert cup from Paradise Catering ABQ")}
              <p class="help">Add items to your cart and check out on this page.</p>
            </div>
          </div>
          <p class="always">Call to order: <a href="${tel}">${phone}</a></p>
          ${phonePair(cfg, cfg.SMS_GENERAL)}
          ${contactEmail(cfg) ? `<p class="always contact-line">Email ${contactEmail(cfg)}</p>` : ""}
        </div>
      </section>

      <section id="catering">
        <div class="catering-hero">
          <div class="catering-bg" aria-hidden="true">
          <div class="cb-slide on">
            <picture>
              <source type="image/webp" srcset="catering-bg/catering-bg-1-800.webp 800w, catering-bg/catering-bg-1.webp 1280w" sizes="100vw">
              <img src="catering-bg/catering-bg-1.jpg" srcset="catering-bg/catering-bg-1-800.jpg 800w, catering-bg/catering-bg-1.jpg 1280w" sizes="100vw" width="1280" height="720" alt="" loading="lazy" decoding="async">
            </picture>
          </div>
          <div class="cb-slide">
            <picture>
              <source type="image/webp" srcset="catering-bg/catering-bg-2-800.webp 800w, catering-bg/catering-bg-2.webp 1280w" sizes="100vw">
              <img src="catering-bg/catering-bg-2.jpg" srcset="catering-bg/catering-bg-2-800.jpg 800w, catering-bg/catering-bg-2.jpg 1280w" sizes="100vw" width="1280" height="720" alt="" loading="lazy" decoding="async">
            </picture>
          </div>
          <div class="cb-slide">
            <picture>
              <source type="image/webp" srcset="catering-bg/catering-bg-3-800.webp 800w, catering-bg/catering-bg-3.webp 1280w" sizes="100vw">
              <img src="catering-bg/catering-bg-3.jpg" srcset="catering-bg/catering-bg-3-800.jpg 800w, catering-bg/catering-bg-3.jpg 1280w" sizes="100vw" width="1280" height="720" alt="" loading="lazy" decoding="async">
            </picture>
          </div>
          <div class="cb-slide">
            <picture>
              <source type="image/webp" srcset="catering-bg/catering-bg-4-800.webp 800w, catering-bg/catering-bg-4.webp 1280w" sizes="100vw">
              <img src="catering-bg/catering-bg-4.jpg" srcset="catering-bg/catering-bg-4-800.jpg 800w, catering-bg/catering-bg-4.jpg 1280w" sizes="100vw" width="1280" height="720" alt="" loading="lazy" decoding="async">
            </picture>
          </div>
          </div>
          <div class="catering-shade" aria-hidden="true"></div>
          <div class="wrap catering-intro">
            <p class="eyebrow">Catering for events in Albuquerque</p>
            <h2>Catering</h2>
            <div class="bar" aria-hidden="true"></div>
            <p class="lede">Paradise Catering ABQ — chef-driven catering in Albuquerque</p>
            <p class="catering-lead">Weddings, corporate lunches, church events and family celebrations. Pick a themed spread and a service style, and we build the menu around your event and guest count.</p>
            <div class="catering-actions">
              <a class="btn catering-start" href="#catering-details">Start your catering order</a>
              <p class="catering-call">Call to order: <a href="${tel}">${phone}</a></p>
            </div>
          </div>
        </div>
        <div class="wrap" id="catering-details">
          <div class="catering-prices" id="catering-prices">
            <div class="cp-head">
              <h3 class="group">Catering packages and prices</h3>
              <p class="cp-min">Minimum 10 guests</p>
            </div>
            <p class="cp-planned">Catering is planned ahead from our standing catering menu. It is separate from our weekly plates, which change each week.</p>
            <p class="cp-lead">Pick a package, then choose your meats, sides and more from the lists below. Every package has a per-guest price that includes Tier 1 meats. Premium meats move you up a tier. Prices below are per guest for pickup.</p>
            <ul class="cp-packages">
              <li>
                <h4>The Gathering</h4>
                <p class="cp-from">From <strong>$17</strong> per guest</p>
                <ul>
                  <li>1 meat of your choice</li>
                  <li>2 sides of your choice</li>
                  <li>Bread of your choice</li>
                  <li>Dessert optional: +$3 per guest</li>
                </ul>
              </li>
              <li>
                <h4>The Spread</h4>
                <p class="cp-from">From <strong>$24</strong> per guest</p>
                <ul>
                  <li>2 meats of your choice</li>
                  <li>3 sides of your choice</li>
                  <li>Bread of your choice</li>
                  <li>Salad of your choice</li>
                  <li>Dessert optional: +$3 per guest</li>
                </ul>
              </li>
              <li>
                <h4>The Feast</h4>
                <p class="cp-from">From <strong>$29</strong> per guest</p>
                <ul>
                  <li>3 meats of your choice</li>
                  <li>3 sides of your choice</li>
                  <li>Bread of your choice</li>
                  <li>Salad of your choice</li>
                  <li>1 dessert of your choice, included</li>
                </ul>
              </li>
            </ul>

            <h4 class="cp-sub">Meat tiers</h4>
            <div class="cp-table-wrap">
              <table class="cp-table">
                <thead>
                  <tr><th scope="col">Tier</th><th scope="col">Meats</th><th scope="col" class="num">The<br>Gathering</th><th scope="col" class="num">The<br>Spread</th><th scope="col" class="num">The<br>Feast</th></tr>
                </thead>
                <tbody>
                  <tr><th scope="row">Tier 1<br>Included</th><td class="cp-tier-meats">Chicken thigh, breast or leg quarter; jerk chicken; wings; pulled pork</td><td class="num">$17</td><td class="num">$24</td><td class="num">$29</td></tr>
                  <tr><th scope="row">Tier 2<br>+$4</th><td class="cp-tier-meats">Pork ribs; smoked sausage; catfish; turkey breast</td><td class="num">$21</td><td class="num">$28</td><td class="num">$33</td></tr>
                  <tr><th scope="row">Tier 3<br>+$6</th><td class="cp-tier-meats">Sirloin; flank steak; shrimp; lamb; brisket; Bayou Stuffed Chicken</td><td class="num">$23</td><td class="num">$30</td><td class="num">$35</td></tr>
                  <tr><th scope="row">Tier 4<br>+$12 (+$10 The Feast)</th><td class="cp-tier-meats">Beef short rib; salmon; salmon with blackened shrimp*; oxtail*</td><td class="num">$29</td><td class="num">$36</td><td class="num">$39</td></tr>
                </tbody>
              </table>
            </div>
            <p class="cp-note">Prices are per guest, pickup. *Oxtail and salmon with blackened shrimp are offered only with The Gathering. If you choose meats from different tiers, the package is priced at the highest tier you choose.</p>

            <h4 class="cp-sub" id="catering-choices">Your choices</h4>
            <p class="cp-note cp-choices-note">Tap a group to see the choices.</p>
            <div class="cp-groups">
              <details class="cp-group" open>
                <summary><span>Sides</span><span class="cp-count">18 choices, pick 2 or 3</span></summary>
                <ul class="cp-chips"><li>Red beans and rice</li><li>Smothered greens</li><li>Candied yams</li><li>Garlic mashed potatoes</li><li>Turmeric basil rice</li><li>Vegetable medley</li><li>Creole street corn</li><li>Baked mac and cheese</li><li>Dirty rice</li><li>Jambalaya rice</li><li>Cabbage</li><li>Potato salad</li><li>Black-eyed peas</li><li>Fried okra</li><li>Cornbread dressing</li><li>Cajun potatoes</li><li class="cp-prem">Green beans with smoked turkey (premium)</li><li class="cp-prem">Sausage over rice (premium)</li></ul>
              </details>
              <details class="cp-group">
                <summary><span>Salads</span><span class="cp-count">5 choices, The Spread and The Feast</span></summary>
                <ul class="cp-chips"><li>Mango pineapple slaw</li><li>Classic coleslaw</li><li>Garden salad</li><li>Pasta salad</li><li>Cajun potato salad</li></ul>
              </details>
              <details class="cp-group">
                <summary><span>Breads</span><span class="cp-count">4 choices</span></summary>
                <ul class="cp-chips"><li>Garlic toast</li><li>Cornbread</li><li>Honey butter rolls</li><li>Hawaiian rolls</li></ul>
              </details>
              <details class="cp-group">
                <summary><span>Desserts</span><span class="cp-count">8 choices, 1 on The Feast</span></summary>
                <ul class="cp-chips"><li>Peach Cobbler Cheesecake Pudding</li><li>Lemon Blueberry Cheesecake Pudding</li><li>Peach cobbler</li><li>Sweet potato pie</li><li>Pound cake</li><li>Red velvet cake</li><li>Bread pudding</li><li>Butter cake</li></ul>
              </details>
              <details class="cp-group">
                <summary><span>Drinks</span><span class="cp-count">4 choices, available separately</span></summary>
                <ul class="cp-chips"><li>Blueberry lemonade</li><li>Strawberry lemonade</li><li>Mango lemonade</li><li>Sweet tea</li></ul>
              </details>
            </div>
            <p class="cp-note">Premium sides (green beans with smoked turkey, sausage over rice) are +$2 per guest. Dessert add-on for The Gathering and The Spread: +$3 per guest.</p>

            <h4 class="cp-sub">Service</h4>
            <ul class="cp-service">
              <li><strong>Pickup</strong>Included in the prices above.</li>
              <li><strong>Drop-off: +$2 per guest</strong>Added to the pickup price.</li>
              <li><strong>Full service: +$6 per guest</strong>Added to the pickup price.</li>
            </ul>

            <div class="cp-example">
              <p>Example: 25 guests, The Spread, Tier 1, pickup</p>
              <p class="cp-example-total">25 &times; $24 = $600</p>
            </div>
            <p class="cp-deposit">Deposit and final details confirmed when we call you back.</p>
            <div class="cp-cta">
              <a class="btn" href="${tel}">Call to order: ${phone}</a>
            </div>
          </div>
          <h3 class="group">What we cater</h3>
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
              <p class="tag">The truck menu, scaled for a crowd.</p>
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
              <p class="style-note">Served fresh off the fire.</p>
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
          <p class="cta-line">Call to order: <a href="${tel}">${phone}</a></p>
          ${phonePair(cfg, cfg.SMS_BOOKING)}
        </div>
      </section>
    </main>
    <footer class="site-footer">
      <div class="wrap">
        <a href="${escapeHtml(cfg.FACEBOOK_URL)}" target="_blank" rel="noopener noreferrer">Facebook</a>
        <a href="${tel}">${phone}</a>
        ${contactEmail(cfg)}
        <p class="fine">Albuquerque, NM</p>
        <p class="fine">© Paradise Catering ABQ</p>
      </div>
    </footer>
    <script src="hero.js" defer></script>
    <script src="nav.js" defer></script>
    <button type="button" class="cart-fab" id="cart-fab" aria-haspopup="dialog" aria-controls="cart-drawer">Cart <span class="cart-count" id="cart-count">0</span></button>
    <div class="cart-overlay" id="cart-overlay" hidden></div>
    <aside class="cart-drawer" id="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" hidden>
      <div class="cart-head">
        <h2 id="cart-title">Your cart</h2>
        <button type="button" class="cart-close" id="cart-close" aria-label="Close cart">&times;</button>
      </div>
      <div class="cart-body" id="cart-body"></div>
    </aside>
    <div class="cart-modal" id="cart-modal" hidden>
      <div class="cart-modal-card" role="dialog" aria-modal="true" aria-labelledby="cart-modal-title" id="cart-modal-card"></div>
    </div>
    <script>document.documentElement.classList.add("js");</script>
    <script src="cart.js" defer></script>
  </body>
</html>
`;
}

export const SITE_URL = "https://paradiseabq.com";

/**
 * Production is indexable when INDEXABLE is true. Vercel preview and
 * development builds stay noindex so only paradiseabq.com is listed.
 */
export function isIndexable(cfg, env = process.env) {
  if (!cfg.INDEXABLE) return false;
  const vercelEnv = String(env.VERCEL_ENV || "");
  return vercelEnv !== "preview" && vercelEnv !== "development";
}

export function renderRobots(cfg, env = process.env) {
  if (isIndexable(cfg, env)) {
    return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  }
  return "User-agent: *\nDisallow: /\n";
}

export function renderSitemap() {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${SITE_URL}/</loc>\n  </url>\n</urlset>\n`;
}

export function renderVercel(cfg, env = process.env) {
  const doc = {
    buildCommand: "node build.mjs",
    outputDirectory: "public",
  };
  if (!isIndexable(cfg, env)) {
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
  ["assets/images/salmon.jpg", "public/images/salmon.jpg"],
  ["assets/images/salmon.webp", "public/images/salmon.webp"],
  ["assets/images/salmon-full.jpg", "public/images/salmon-full.jpg"],
  ["assets/images/salmon-full.webp", "public/images/salmon-full.webp"],
  ["assets/images/chicken-hero.jpg", "public/images/chicken-hero.jpg"],
  ["assets/images/chicken-hero.webp", "public/images/chicken-hero.webp"],
  ["assets/images/chicken.jpg", "public/images/chicken.jpg"],
  ["assets/images/chicken.webp", "public/images/chicken.webp"],
  ["assets/images/bowl-green-chile-lemon-pepper.jpg", "public/images/bowl-green-chile-lemon-pepper.jpg"],
  ["assets/images/bowl-green-chile-lemon-pepper.webp", "public/images/bowl-green-chile-lemon-pepper.webp"],
  ["assets/images/bowl-green-chile-lemon-pepper-640.jpg", "public/images/bowl-green-chile-lemon-pepper-640.jpg"],
  ["assets/images/bowl-green-chile-lemon-pepper-640.webp", "public/images/bowl-green-chile-lemon-pepper-640.webp"],
  ["assets/images/bowl-jerk-chicken.jpg", "public/images/bowl-jerk-chicken.jpg"],
  ["assets/images/soul-food-smothered-turkey-wings.jpg", "public/images/soul-food-smothered-turkey-wings.jpg"],
  ["assets/images/soul-food-smothered-turkey-wings.webp", "public/images/soul-food-smothered-turkey-wings.webp"],
  ["assets/images/soul-food-smothered-turkey-wings-640.jpg", "public/images/soul-food-smothered-turkey-wings-640.jpg"],
  ["assets/images/soul-food-smothered-turkey-wings-640.webp", "public/images/soul-food-smothered-turkey-wings-640.webp"],
  ["assets/images/soul-food-braised-oxtails.jpg", "public/images/soul-food-braised-oxtails.jpg"],
  ["assets/images/soul-food-braised-oxtails.webp", "public/images/soul-food-braised-oxtails.webp"],
  ["assets/images/soul-food-braised-oxtails-640.jpg", "public/images/soul-food-braised-oxtails-640.jpg"],
  ["assets/images/soul-food-braised-oxtails-640.webp", "public/images/soul-food-braised-oxtails-640.webp"],
  ["assets/images/bowl-jerk-chicken.webp", "public/images/bowl-jerk-chicken.webp"],
  ["assets/images/bowl-jerk-chicken-640.jpg", "public/images/bowl-jerk-chicken-640.jpg"],
  ["assets/images/bowl-jerk-chicken-640.webp", "public/images/bowl-jerk-chicken-640.webp"],
  ["assets/images/drink-blueberry-lemonade.jpg", "public/images/drink-blueberry-lemonade.jpg"],
  ["assets/images/drink-blueberry-lemonade.webp", "public/images/drink-blueberry-lemonade.webp"],
  ["assets/images/drink-blueberry-lemonade-640.jpg", "public/images/drink-blueberry-lemonade-640.jpg"],
  ["assets/images/drink-blueberry-lemonade-640.webp", "public/images/drink-blueberry-lemonade-640.webp"],
  ["assets/images/drink-strawberry-lemonade.jpg", "public/images/drink-strawberry-lemonade.jpg"],
  ["assets/images/drink-strawberry-lemonade.webp", "public/images/drink-strawberry-lemonade.webp"],
  ["assets/images/drink-strawberry-lemonade-640.jpg", "public/images/drink-strawberry-lemonade-640.jpg"],
  ["assets/images/drink-strawberry-lemonade-640.webp", "public/images/drink-strawberry-lemonade-640.webp"],
  ["assets/images/drink-mango-lemonade.jpg", "public/images/drink-mango-lemonade.jpg"],
  ["assets/images/drink-mango-lemonade.webp", "public/images/drink-mango-lemonade.webp"],
  ["assets/images/drink-mango-lemonade-640.jpg", "public/images/drink-mango-lemonade-640.jpg"],
  ["assets/images/drink-mango-lemonade-640.webp", "public/images/drink-mango-lemonade-640.webp"],
  ["assets/images/drink-sweet-tea.jpg", "public/images/drink-sweet-tea.jpg"],
  ["assets/images/drink-sweet-tea.webp", "public/images/drink-sweet-tea.webp"],
  ["assets/images/drink-sweet-tea-640.jpg", "public/images/drink-sweet-tea-640.jpg"],
  ["assets/images/drink-sweet-tea-640.webp", "public/images/drink-sweet-tea-640.webp"],
  ["assets/images/dessert-peach-cobbler-cheesecake-pudding.jpg", "public/images/dessert-peach-cobbler-cheesecake-pudding.jpg"],
  ["assets/images/dessert-peach-cobbler-cheesecake-pudding.webp", "public/images/dessert-peach-cobbler-cheesecake-pudding.webp"],
  ["assets/images/dessert-peach-cobbler-cheesecake-pudding-640.jpg", "public/images/dessert-peach-cobbler-cheesecake-pudding-640.jpg"],
  ["assets/images/dessert-peach-cobbler-cheesecake-pudding-640.webp", "public/images/dessert-peach-cobbler-cheesecake-pudding-640.webp"],
  ["assets/images/dessert-lemon-blueberry-cheesecake-pudding.jpg", "public/images/dessert-lemon-blueberry-cheesecake-pudding.jpg"],
  ["assets/images/dessert-lemon-blueberry-cheesecake-pudding.webp", "public/images/dessert-lemon-blueberry-cheesecake-pudding.webp"],
  ["assets/images/dessert-lemon-blueberry-cheesecake-pudding-640.jpg", "public/images/dessert-lemon-blueberry-cheesecake-pudding-640.jpg"],
  ["assets/images/dessert-lemon-blueberry-cheesecake-pudding-640.webp", "public/images/dessert-lemon-blueberry-cheesecake-pudding-640.webp"],
  ["assets/images/favicon.png", "public/favicon.png"],
  ["assets/images/apple-touch-icon.png", "public/apple-touch-icon.png"],
  ["assets/fonts/cormorant-garamond-latin.woff2", "public/fonts/cormorant-garamond-latin.woff2"],
  ["assets/fonts/inter-latin.woff2", "public/fonts/inter-latin.woff2"],
  ["assets/fonts/jetbrains-mono-latin.woff2", "public/fonts/jetbrains-mono-latin.woff2"],
  ["assets/fonts/OFL.txt", "public/fonts/OFL.txt"],
  ["assets/favicon.svg", "public/favicon.svg"],
  ["assets/hero.js", "public/hero.js"],
  ["assets/cart.js", "public/cart.js"],
  ["assets/nav.js", "public/nav.js"],
  ["assets/hands/hands-oxtails-rice-plate.jpg", "public/hands/hands-oxtails-rice-plate.jpg"],
  ["assets/hands/hands-oxtails-rice-plate.webp", "public/hands/hands-oxtails-rice-plate.webp"],
  ["assets/hands/hands-oxtail-pan.jpg", "public/hands/hands-oxtail-pan.jpg"],
  ["assets/hands/hands-oxtail-pan.webp", "public/hands/hands-oxtail-pan.webp"],
  ["assets/hands/hands-short-rib-grits.jpg", "public/hands/hands-short-rib-grits.jpg"],
  ["assets/hands/hands-short-rib-grits.webp", "public/hands/hands-short-rib-grits.webp"],
  ["assets/hands/hands-gumbo-rice.jpg", "public/hands/hands-gumbo-rice.jpg"],
  ["assets/hands/hands-gumbo-rice.webp", "public/hands/hands-gumbo-rice.webp"],
  ["assets/hands/hands-tomahawk-mac.jpg", "public/hands/hands-tomahawk-mac.jpg"],
  ["assets/hands/hands-tomahawk-mac.webp", "public/hands/hands-tomahawk-mac.webp"],
  ["assets/hands/hands-glazed-wings-pan.jpg", "public/hands/hands-glazed-wings-pan.jpg"],
  ["assets/hands/hands-glazed-wings-pan.webp", "public/hands/hands-glazed-wings-pan.webp"],
  ["assets/hands/hands-fish-orzo.jpg", "public/hands/hands-fish-orzo.jpg"],
  ["assets/hands/hands-fish-orzo.webp", "public/hands/hands-fish-orzo.webp"],
  ["assets/hands/hands-blackened-fish-dirty-rice.jpg", "public/hands/hands-blackened-fish-dirty-rice.jpg"],
  ["assets/hands/hands-blackened-fish-dirty-rice.webp", "public/hands/hands-blackened-fish-dirty-rice.webp"],
  ["assets/hands/hands-sausage-orange-sauce.jpg", "public/hands/hands-sausage-orange-sauce.jpg"],
  ["assets/hands/hands-sausage-orange-sauce.webp", "public/hands/hands-sausage-orange-sauce.webp"],
  ["assets/hands/hands-video-e9066bc9.mp4", "public/hands/hands-video-e9066bc9.mp4"],
  ["assets/hands/hands-video-e9066bc9-poster.jpg", "public/hands/hands-video-e9066bc9-poster.jpg"],
  ["assets/hands/hands-video-e9066bc9-poster.webp", "public/hands/hands-video-e9066bc9-poster.webp"],
  ["assets/hands/hands-video-49a0bba6.mp4", "public/hands/hands-video-49a0bba6.mp4"],
  ["assets/hands/hands-video-49a0bba6-poster.jpg", "public/hands/hands-video-49a0bba6-poster.jpg"],
  ["assets/hands/hands-video-49a0bba6-poster.webp", "public/hands/hands-video-49a0bba6-poster.webp"],
  ["assets/hands/hands-video-85c443d5.mp4", "public/hands/hands-video-85c443d5.mp4"],
  ["assets/hands/hands-video-85c443d5-poster.jpg", "public/hands/hands-video-85c443d5-poster.jpg"],
  ["assets/hands/hands-video-85c443d5-poster.webp", "public/hands/hands-video-85c443d5-poster.webp"],
  ["assets/catering-bg/catering-bg-1.jpg", "public/catering-bg/catering-bg-1.jpg"],
  ["assets/catering-bg/catering-bg-1.webp", "public/catering-bg/catering-bg-1.webp"],
  ["assets/catering-bg/catering-bg-1-800.jpg", "public/catering-bg/catering-bg-1-800.jpg"],
  ["assets/catering-bg/catering-bg-1-800.webp", "public/catering-bg/catering-bg-1-800.webp"],
  ["assets/catering-bg/catering-bg-2.jpg", "public/catering-bg/catering-bg-2.jpg"],
  ["assets/catering-bg/catering-bg-2.webp", "public/catering-bg/catering-bg-2.webp"],
  ["assets/catering-bg/catering-bg-2-800.jpg", "public/catering-bg/catering-bg-2-800.jpg"],
  ["assets/catering-bg/catering-bg-2-800.webp", "public/catering-bg/catering-bg-2-800.webp"],
  ["assets/catering-bg/catering-bg-3.jpg", "public/catering-bg/catering-bg-3.jpg"],
  ["assets/catering-bg/catering-bg-3.webp", "public/catering-bg/catering-bg-3.webp"],
  ["assets/catering-bg/catering-bg-3-800.jpg", "public/catering-bg/catering-bg-3-800.jpg"],
  ["assets/catering-bg/catering-bg-3-800.webp", "public/catering-bg/catering-bg-3-800.webp"],
  ["assets/catering-bg/catering-bg-4.jpg", "public/catering-bg/catering-bg-4.jpg"],
  ["assets/catering-bg/catering-bg-4.webp", "public/catering-bg/catering-bg-4.webp"],
  ["assets/catering-bg/catering-bg-4-800.jpg", "public/catering-bg/catering-bg-4-800.jpg"],
  ["assets/catering-bg/catering-bg-4-800.webp", "public/catering-bg/catering-bg-4-800.webp"],
  ["assets/hero/hero.mp4", "public/hero/hero.mp4"],
  ["assets/hero/hero.webm", "public/hero/hero.webm"],
  ["assets/hero/poster.jpg", "public/hero/poster.jpg"],
  ["assets/hero/red-beans.jpg", "public/hero/red-beans.jpg"],
  ["assets/hero/frame-a.jpg", "public/hero/frame-a.jpg"],
  ["assets/hero/frame-b.jpg", "public/hero/frame-b.jpg"],
];

export async function build(cfg = valuesFrom(fileConfig)) {
  const out = join(root, "public");
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, "images"), { recursive: true });
  await mkdir(join(out, "fonts"), { recursive: true });
  await mkdir(join(out, "hero"), { recursive: true });
  await mkdir(join(out, "hands"), { recursive: true });
  await mkdir(join(out, "catering-bg"), { recursive: true });
  for (const [from, to] of COPIES) {
    await cp(join(root, from), join(root, to));
  }
  await writeFile(join(out, "index.html"), renderPage(cfg));
  await writeFile(join(out, "robots.txt"), renderRobots(cfg));
  await writeFile(join(out, "sitemap.xml"), renderSitemap());
  await writeFile(join(root, "vercel.json"), `${JSON.stringify(renderVercel(cfg), null, 2)}\n`);
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  build().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
