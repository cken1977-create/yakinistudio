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
  "Paradise Catering ABQ. Smoked and fire-grilled plates and bowls for pickup in Albuquerque. Call or text (505) 750-9202.";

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
${robots}    <meta name="theme-color" content="#0F0F0F">
    <meta property="og:title" content="Paradise Catering ABQ">
    <meta property="og:description" content="${escapeHtml(DESCRIPTION)}">
    <meta property="og:type" content="website">
    <meta property="og:image" content="${escapeHtml(cfg.HERO_IMAGE.src)}">
    <meta property="og:image:alt" content="${escapeHtml(SALMON_ALT)}">
    <link rel="icon" href="favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="apple-touch-icon.png">
    <link rel="preload" href="fonts/cormorant-garamond-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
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
      .hero {
        position: relative;
        display: grid;
        grid-template-columns: 1fr;
        min-height: 100vh;
        min-height: 100dvh;
        background: var(--charcoal);
        overflow: hidden;
        perspective: 1400px;
      }
      .layer-back {
        position: absolute;
        inset: 0;
        z-index: 0;
        overflow: hidden;
        pointer-events: none;
      }
      .plate-stage {
        position: relative;
        grid-column: 1;
        grid-row: 1;
        aspect-ratio: 4 / 3;
        min-height: 0;
        z-index: 1;
        transform-style: preserve-3d;
      }
      .plate-glow, .plate-shadow { position: absolute; pointer-events: none; z-index: 0; }
      .plate-glow {
        left: 10%;
        right: 10%;
        top: 8%;
        bottom: 16%;
        background: radial-gradient(ellipse at center, rgba(212, 84, 31, 0.62), rgba(227, 169, 72, 0.28) 48%, transparent 72%);
        filter: blur(18px);
      }
      .plate-shadow {
        left: 16%;
        right: 16%;
        bottom: 5%;
        height: 12%;
        background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.7), transparent 70%);
      }
      .plate-photos {
        position: absolute;
        inset: 5% 4% 7%;
        z-index: 1;
        overflow: hidden;
      }
      .shot {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
      }
      .shot-b { opacity: 0; animation: plate-cross 16s ease-in-out infinite; }
      .shot img {
        width: auto;
        height: auto;
        max-width: min(100%, 760px);
        max-height: 100%;
        object-fit: contain;
        object-position: center;
        -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 16%, #000 84%, transparent 100%), radial-gradient(ellipse at 50% 58%, #000 62%, transparent 90%);
        mask-image: linear-gradient(to bottom, transparent 0%, #000 16%, #000 84%, transparent 100%), radial-gradient(ellipse at 50% 58%, #000 62%, transparent 90%);
        -webkit-mask-composite: source-in;
        mask-composite: intersect;
        animation: ken 26s ease-in-out infinite alternate;
      }
      .plate-vignette {
        position: absolute;
        inset: 0;
        z-index: 2;
        pointer-events: none;
        background: radial-gradient(ellipse at 50% 58%, transparent 54%, rgba(15, 15, 15, 0.2) 78%, rgba(15, 15, 15, 0) 100%);
      }
      @keyframes ken { from { transform: scale(1); } to { transform: scale(1.06); } }
      @keyframes plate-cross {
        0%, 38% { opacity: 0; }
        50%, 86% { opacity: 1; }
        100% { opacity: 0; }
      }
      .layer-front {
        position: relative;
        grid-column: 1;
        grid-row: 2;
        z-index: 2;
        background: transparent;
        padding: 22px 16px 32px;
      }
      #embers { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
      .wisp {
        position: absolute;
        width: 46%;
        height: 22%;
        background: radial-gradient(ellipse at center, rgba(251, 235, 217, 0.16), transparent 70%);
        filter: blur(14px);
        animation: wisp 18s ease-in-out infinite alternate;
      }
      .wisp-b { left: 40%; top: 30%; animation-duration: 24s; opacity: 0.7; }
      @keyframes wisp { from { transform: translate3d(0, 8px, 0); } to { transform: translate3d(-18px, -22px, 0); } }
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
      .hero-ui { position: relative; z-index: 1; }
      .wordmark { color: inherit; text-decoration: none; display: inline-block; }
      .wordmark-name {
        display: block;
        font-family: var(--display);
        font-weight: 500;
        font-size: clamp(2.6rem, 8vw, 3.6rem);
        line-height: 0.9;
        color: var(--gold-bright);
      }
      .wordmark-label {
        display: block;
        margin-top: 8px;
        color: var(--gold);
        font-family: var(--mono);
        font-size: 0.72rem;
        letter-spacing: 0.16em;
        text-transform: uppercase;
      }
      .hero h1, .hero h1 .line, .hero h1 .accent {
        opacity: 1;
        animation: none;
      }
      .hero h1, .hero h1 .line {
        color: #fbebd9;
        -webkit-text-fill-color: #fbebd9;
      }
      .hero h1 .line { display: block; }
      .hero h1 .accent {
        color: #e3a948;
        -webkit-text-fill-color: #e3a948;
      }
      .hero-copy { text-align: left; max-width: min(100%, 680px); padding-bottom: 4vh; }
      .hero h1 {
        text-transform: none;
        font-weight: 500;
        font-size: clamp(2.45rem, 6.2vw, 5.15rem);
        line-height: 0.96;
        color: var(--cream);
        margin: 0 0 14px;
      }
      .hero .sub { color: var(--cream); font-size: 1.15rem; max-width: 28em; }
      .hero .btn {
        width: min(280px, 100%);
        margin-top: 8px;
        background: var(--orange);
        color: var(--ink);
        border-color: var(--orange);
      }
      .hero .order-notice {
        background: rgba(15, 15, 15, 0.72);
        color: var(--cream);
        border: 1px solid var(--gold);
        text-align: left;
        margin: 22px 0 0;
      }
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
      .cards { display: grid; gap: 18px; perspective: 900px; }
      .card {
        background: var(--panel);
        border: 1px solid #2c2c2c;
        min-width: 0;
        box-shadow: 0 16px 36px rgba(0, 0, 0, 0.38), 0 0 0 1px rgba(227, 169, 72, 0.28);
        transition: transform 0.45s ease, box-shadow 0.45s ease;
      }
      .card picture { display: block; overflow: hidden; }
      .card img { width: 100%; background: #141414; transform: scale(1.03); transition: transform 0.6s ease; }
      .card:hover {
        transform: translateY(-8px) rotateX(3deg);
        box-shadow: 0 24px 48px rgba(0, 0, 0, 0.5), 0 0 22px rgba(212, 84, 31, 0.22);
      }
      .card:hover img { transform: scale(1.08) translateY(-8px); }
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
        .hero { grid-template-columns: minmax(340px, 46%) 1fr; }
        .plate-stage { order: 0; grid-column: 2; grid-row: 1; aspect-ratio: auto; min-height: 100vh; min-height: 100dvh; }
        .plate-photos { inset: 7% 5% 10%; }
        .plate-glow { left: 8%; right: 8%; top: 6%; bottom: 14%; }
        .layer-front { grid-column: 1; grid-row: 1; min-height: 100vh; min-height: 100dvh; display: flex; align-items: stretch; }
        .hero-ui { display: flex; flex-direction: column; justify-content: space-between; width: 100%; padding: 28px 28px 40px; }
        .hero-copy > .btn { width: min(280px, 100%); }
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
        .hero h1 .line,
        .shot img,
        .shot-b,
        .wisp,
        main > section:not(.hero),
        .bar,
        .card,
        .card img {
          animation: none;
          opacity: 1;
          transform: none;
          transition: none;
        }
        .shot-b { opacity: 0; }
      }
    </style>
  </head>
  <body>
    <a class="skip" href="#order">Skip to order</a>
    <main>
      <section class="hero" id="top" aria-labelledby="page-title">
        <div class="layer-back" aria-hidden="true">
          <div class="wisp"></div>
          <div class="wisp wisp-b"></div>
          <div class="ember-still">
            <i style="left:18%;bottom:22%"></i>
            <i style="left:36%;bottom:48%"></i>
            <i style="left:58%;bottom:30%"></i>
            <i style="left:74%;bottom:16%"></i>
          </div>
          <canvas id="embers"></canvas>
        </div>
        <div class="plate-stage">
          <div class="plate-glow" aria-hidden="true"></div>
          <div class="plate-shadow" aria-hidden="true"></div>
          <div class="plate-photos">
            <picture class="shot">
              ${cfg.HERO_IMAGE.webpSrcset ? `<source type="image/webp" srcset="${escapeHtml(cfg.HERO_IMAGE.webpSrcset)}" sizes="(max-width: 899px) 100vw, 58vw">` : ""}
              <img src="${escapeHtml(cfg.HERO_IMAGE.src)}"${cfg.HERO_IMAGE.srcset ? ` srcset="${escapeHtml(cfg.HERO_IMAGE.srcset)}" sizes="(max-width: 899px) 100vw, 58vw"` : ""} width="${cfg.HERO_IMAGE.width}" height="${cfg.HERO_IMAGE.height}" alt="${escapeHtml(cfg.HERO_IMAGE.alt)}" fetchpriority="high" decoding="async">
            </picture>
            ${cfg.HERO_IMAGE.crossfadeSrc ? `<picture class="shot shot-b">
              ${cfg.HERO_IMAGE.crossfadeWebp ? `<source type="image/webp" srcset="${escapeHtml(cfg.HERO_IMAGE.crossfadeWebp)}">` : ""}
              <img src="${escapeHtml(cfg.HERO_IMAGE.crossfadeSrc)}" width="${cfg.HERO_IMAGE.crossfadeWidth}" height="${cfg.HERO_IMAGE.crossfadeHeight}" alt="${escapeHtml(cfg.HERO_IMAGE.crossfadeAlt)}" decoding="async">
            </picture>` : ""}
            <div class="plate-vignette" aria-hidden="true"></div>
          </div>
        </div>
        <div class="layer-front">
          <div class="hero-ui">
            <div>
              <a class="wordmark" href="#top">
                <span class="wordmark-name">Paradise Catering</span>
                <span class="wordmark-label">ABQ · Smoked &amp; Fire-Grilled</span>
              </a>
              ${orderNotice()}
            </div>
            <div class="hero-copy">
              <h1 id="page-title"><span class="line">Smoked &amp; <span class="accent">fire-grilled.</span></span><span class="line">Plated for the people you love.</span></h1>
              <p class="sub">Plates, bowls, and catering for pickup in Albuquerque.</p>
              <a class="btn" href="#order">Order Now</a>
            </div>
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
    <script src="hero.js" defer></script>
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
  ["assets/images/salmon.jpg", "public/images/salmon.jpg"],
  ["assets/images/salmon.webp", "public/images/salmon.webp"],
  ["assets/images/salmon-full.jpg", "public/images/salmon-full.jpg"],
  ["assets/images/salmon-full.webp", "public/images/salmon-full.webp"],
  ["assets/images/chicken-hero.jpg", "public/images/chicken-hero.jpg"],
  ["assets/images/chicken-hero.webp", "public/images/chicken-hero.webp"],
  ["assets/images/chicken.jpg", "public/images/chicken.jpg"],
  ["assets/images/chicken.webp", "public/images/chicken.webp"],
  ["assets/images/favicon.png", "public/favicon.png"],
  ["assets/images/apple-touch-icon.png", "public/apple-touch-icon.png"],
  ["assets/fonts/cormorant-garamond-latin.woff2", "public/fonts/cormorant-garamond-latin.woff2"],
  ["assets/fonts/inter-latin.woff2", "public/fonts/inter-latin.woff2"],
  ["assets/fonts/jetbrains-mono-latin.woff2", "public/fonts/jetbrains-mono-latin.woff2"],
  ["assets/fonts/OFL.txt", "public/fonts/OFL.txt"],
  ["assets/favicon.svg", "public/favicon.svg"],
  ["assets/hero.js", "public/hero.js"],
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
