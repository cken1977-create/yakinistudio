import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, writeFile, stat } from "node:fs/promises";
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as cfg from "../site.config.mjs";
import { renderPage, renderRobots, renderVercel, valuesFrom } from "../build.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const configPath = join(root, "site.config.mjs");
const indexPath = join(root, "public", "index.html");

const BANNED = [
  "vercel",
  "supabase",
  "stripe",
  "gohighlevel",
  "next",
  "react",
  "webpack",
  "netlify",
  "cloudflare",
  "github",
  "namecheap",
  "tailwind",
  "nodejs",
];

const BOWL_BASE =
  "Served over your choice of: Garlic Mashed Potatoes or Turmeric Basil Rice (required)";
const MINI =
  "Mini dessert cup: Peach Cobbler Cheesecake Pudding or Lemon Blueberry Cheesecake Pudding";

function runBuild() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["build.mjs"], { cwd: root });
    let err = "";
    child.stderr.on("data", (d) => {
      err += d;
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(err || `build exited ${code}`));
    });
  });
}

function section(html, id) {
  const match = html.match(new RegExp(`<section id="${id}"[ >][\\s\\S]*?</section>`));
  assert.ok(match, `missing section ${id}`);
  return match[0];
}

function card(html, id) {
  const match = html.match(new RegExp(`<div class="order-card" id="${id}">[\\s\\S]*?(?=<div class="order-card"|</div>\\s*</div>\\s*<p class="always")`));
  assert.ok(match, `missing card ${id}`);
  return match[0];
}

function assertNoVendors(html) {
  for (const word of BANNED) {
    assert.doesNotMatch(html, new RegExp(`\\b${word}\\b`, "i"), word);
  }
}

function assertDefaultPage(html) {
  assert.match(html, /lang="en"/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /name="description"/);
  assert.match(html, /property="og:image" content="images\/salmon-full\.jpg"/);
  assert.doesNotMatch(html, /noindex, nofollow/); // production is indexable (Dec 16 2026)
  assert.match(html, /rel="canonical" href="https:\/\/paradiseabq\.com\/"/i);
  assert.doesNotMatch(html, /paradisecateringabq\.com/i);
  assert.match(html, /mailto:sales@paradiseabq\.com/i); // sales email on the site (Dec 16 2026)
  assert.match(html, /<script src="hero\.js" defer><\/script>/);
  assert.doesNotMatch(html, /Price coming soon/);
  assert.doesNotMatch(html, /smaller portion/i);
  assert.doesNotMatch(html, /paypal/i);
  assertNoVendors(html);

  // 8 before Soul Food Sunday; the Braised Oxtails plate ($25) adds the section card and the order card.
  assert.equal(html.match(/\$25/g)?.length, 10);
  assert.equal(section(html, "soul-food-sunday").match(/\$25/g)?.length, 1);
  assert.equal(section(html, "plates").match(/\$25/g)?.length, 2);
  const marquee = html.match(/<div class="marquee">[\s\S]*?<\/ul>\s*<\/div>\s*<\/div>/)?.[0] ?? "";
  assert.equal(marquee.match(/\$25/g)?.length, 4);
  assert.equal(marquee.match(/\$15/g)?.length, 4);
  assert.match(marquee, /Bayou Stuffed Chicken/);
  assert.match(marquee, /Green Chile Lemon Pepper Bowl/);
  assert.equal(marquee.match(/aria-hidden="true"/g)?.length, 1);
  // Pickup time and place (3:00-5:00 PM, 900 Valencia Dr SE) and the Thursday 5 PM MST order-by are now filled in (Clarence, Dec 16 11:27 AM), so nothing shows "Coming soon".
  assert.equal(html.match(/Coming soon/g)?.length ?? 0, 0);
  assert.match(html, /Pickup time &amp; place<\/p>\s*<p class="v">3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque<\/p>/);
  assert.match(html, /Order by<\/p>\s*<p class="v">5:00 PM MT the day before pickup<\/p>/); // per-day cutoffs, Dec 16 2026
  assert.match(html, /Friday \/ Saturday \/ Sunday/);
  assert.equal(
    html.split("Pickup only, no delivery · Pickup Friday, Saturday or Sunday, 3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque · Friday orders close Thu 5 PM, Saturday orders close Fri 5 PM, Sunday (Soul Food Sunday) orders close Sat 6 PM (MT)").length - 1,
    2,
  );
  assert.match(html, /\$15/);
  assert.match(html, /Add a dessert cup for \$4/);

  assert.match(html, /Paradise Catering/);
  assert.match(html, /ABQ · Smoked &amp; Fire-Grilled/);
  const h1 = html.match(/<h1 id="page-title">([\s\S]*?)<\/h1>/)?.[1] ?? "";
  assert.equal(
    h1.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(),
    "Smoked & fire-grilled. Plated for the people you love.",
  );
  assert.match(h1, /<span class="w accent" style="--i:2" data-t="fire-grilled\.">fire-grilled\.<\/span>/);
  assert.match(html, /Plated<\/span> <span class="w" style="--i:4">for/);
  assert.doesNotMatch(h1, /opacity/);
  assert.doesNotMatch(html, /\.hero h1[^{]*\{[^}]*opacity:\s*0\s*;/);

  // hero video: muted autoplay loop, poster, still for reduced-motion / Save-Data
  const video = html.match(/<video [^>]*>/)?.[0] ?? "";
  for (const attr of ["muted", "loop", "playsinline", "autoplay", 'poster="hero/poster.jpg"', 'data-mp4="hero/hero.mp4"', 'data-webm="hero/hero.webm"']) {
    assert.ok(video.includes(attr), attr);
  }
  assert.match(html, /<img class="hero-still" src="hero\/red-beans\.jpg"/);
  assert.match(html, /prefers-reduced-motion: reduce\) \{[\s\S]*?\.hero-video \{ display: none; \}[\s\S]*?\.hero-still \{ display: block; \}/);
  assert.match(html, /html\.still \.hero-video \{ display: none; \}/);
  assert.match(html, /class="intro"/);
  assert.match(html, /intro-run/);
  assert.match(html, /@keyframes heat/);
  assert.match(html, /@keyframes marquee/);
  assert.doesNotMatch(html, /pit-smoked|saffron|mandi rice|Golden Ember|Chixn/i);
  assert.doesNotMatch(html, /-webkit-text-fill-color:\s*transparent/);
  assert.doesNotMatch(html, /line-in/);
  assert.match(html, /scale\(1\.06\)/);
  assert.match(html, /color: #fbebd9/);
  assert.doesNotMatch(html, /Golden Ember/);
  assert.match(html, /font-family: "Inter"/);
  assert.match(html, /font-family: "JetBrains Mono"/);
  assert.match(html, /font-family: "Cormorant Garamond"/);
  assert.doesNotMatch(html, /chixn/i);
  assert.match(html, /id="embers"/);
  assert.match(html, /class="hero-media"/);
  assert.match(html, /images\/salmon-full\.jpg/);
  assert.doesNotMatch(html, /skyline/);
  assert.match(html, /src="hero\.js" defer/);
  assert.match(html, /Paradise Catering ABQ — chef-driven catering in Albuquerque/);
  assert.match(html, /Bayou Stuffed Chicken/);
  assert.match(html, /alligator, andouille, cream cheese &amp; jalapeños, served over garlic mashed potatoes/);
  assert.match(html, /Jerk Honey Butter Glazed Salmon/);
  assert.match(html, /blackened shrimp, served over turmeric basil rice/);
  assert.match(html, /Garlic toast/);
  assert.match(html, /Mango pineapple slaw/);
  assert.match(html, /Choose 1 side/);
  assert.match(html, /Vegetable medley/);
  assert.match(html, /Creole street corn/);
  assert.ok(html.includes(MINI), MINI);
  assert.match(html, /Green Chile Lemon Pepper Bowl/);
  assert.match(html, /Jerk Chicken Bowl/);
  assert.equal(html.split(BOWL_BASE).length - 1, 2);

  const bowls = section(html, "bowls");
  assert.equal(bowls.split(BOWL_BASE).length - 1, 2);
  assert.match(bowls, /href="#addons">Add a dessert cup for \$4/);
  assert.doesNotMatch(bowls, /garlic toast/i);
  assert.doesNotMatch(bowls, /slaw/i);
  assert.doesNotMatch(bowls, /drink/i);
  assert.doesNotMatch(bowls, /mini dessert/i);
  assert.doesNotMatch(bowls, /Choose 1 side/);
  // Bowls now carry real photo menu cards (Clarence's request, Dec 15 2026), replacing the old "no bowl photo" rule.
  assert.equal((bowls.match(/<img /g) || []).length, 2);
  for (const name of ["bowl-green-chile-lemon-pepper", "bowl-jerk-chicken"]) {
    assert.match(bowls, new RegExp('<source type="image/webp" srcset="images/' + name + '-640\\.webp 640w, images/' + name + '\\.webp 1080w" sizes="[^"]+">'));
    assert.match(bowls, new RegExp('<img src="images/' + name + '\\.jpg" srcset="images/' + name + '-640\\.jpg 640w, images/' + name + '\\.jpg 1080w" sizes="[^"]+" width="1080" height="864" alt="[^"]+" loading="lazy"'));
    for (const ext of ["jpg", "webp"]) {
      for (const suffix of ["", "-640"]) {
        assert.ok(statSync(join(root, "public", "images", name + suffix + "." + ext)).size > 0, name + suffix + "." + ext);
      }
    }
  }
  const bowlCards = bowls.split('<article class="card">').slice(1).map((c) => c.split("</article>")[0]);
  assert.equal(bowlCards.length, 2);
  for (const c of bowlCards) {
    assert.match(c, /<picture>/);
    assert.match(c, /<p class="price">\$15<\/p>/);
    assert.ok(c.includes(BOWL_BASE));
    assert.doesNotMatch(c, /dessert/i);
  }
  assert.doesNotMatch(html, /chixn/i);

  const plates = section(html, "plates");
  assert.ok(plates.includes(MINI), "plates mini dessert");
  assert.match(plates, /Choose 1 side/);
  const chickenAt = plates.indexOf("images/chicken.jpg");
  const chickenName = plates.indexOf("Bayou Stuffed Chicken");
  const salmonAt = plates.indexOf("images/salmon.jpg");
  const salmonName = plates.indexOf("Jerk Honey Butter Glazed Salmon");
  assert.ok(chickenAt !== -1 && chickenAt < chickenName);
  assert.ok(salmonAt !== -1 && salmonAt < salmonName);
  assert.ok(chickenName < salmonAt);

  assert.doesNotMatch(html, /images\/hero\.jpg/);
  assert.match(html, /src="images\/chicken\.jpg" width="1100" height="1150" alt="[^"]+" loading="lazy"/);
  assert.match(html, /src="images\/salmon\.jpg" width="1200" height="900" alt="[^"]+" loading="lazy"/);

  assert.match(html, /href="https:\/\/www\.facebook\.com\/profile\.php\?id=61597364224626"/);
  assert.match(html, /Albuquerque, NM/);
  assert.match(html, /© Paradise Catering ABQ/);
  assert.match(html, /\(505\) 895-9558/);
  assert.match(html, /href="tel:\+15058959558"/);
  assert.match(html, /Call to order: <a href="tel:\+15058959558">\(505\) 895-9558<\/a>/);

  for (const id of ["order-plates", "order-bowls", "order-addons"]) {
    const block = card(html, id);
    assert.doesNotMatch(block, /href="sms:/);
    assert.match(block, /Add items to your cart and check out on this page\./);
    assert.doesNotMatch(block, /Pay securely with PayPal/);
    assert.doesNotMatch(block, /target="_blank"/);
  }
  // Each menu item has its own button. Per-item payment links were dropped Dec 15 2026 for an
  // on-site cart: every item button now adds that item to the cart (call link to the phone ordering line without JavaScript).
  assert.match(card(html, "order-plates"), />Add Bayou Stuffed Chicken to cart</);
  assert.match(card(html, "order-plates"), />Add Jerk Honey Butter Glazed Salmon to cart</);
  assert.match(card(html, "order-bowls"), />Add Green Chile Lemon Pepper Bowl to cart</);
  assert.match(card(html, "order-bowls"), />Add Jerk Chicken Bowl to cart</);
  for (const label of ["Blueberry Lemonade", "Strawberry Lemonade", "Mango Lemonade", "Sweet Tea", "Dessert Cup"]) {
    assert.ok(card(html, "order-addons").includes(">Add " + label + " to cart<"), label);
  }
  // 18 before Soul Food Sunday; its 4 items each have a button in the section and in the order card.
  assert.equal((html.match(/<div class="checkout">/g) || []).length, 26);
  for (const id of ["soul-food-braised-oxtails", "soul-food-smothered-turkey-wings", "soul-food-extra-side", "soul-food-dessert"]) {
    assert.equal((html.match(new RegExp('data-add="' + id + '"', "g")) || []).length, 2, id);
  }
  assert.equal((html.match(/href="mailto:sales@paradiseabq\.com"/g) || []).length, 2); // order section and footer (Dec 16 2026)
  assert.equal((html.match(/class="contact-email"/g) || []).length, 2);
  const order = section(html, "order");
  assert.match(order, /Call to order: <a href="tel:\+15058959558">\(505\) 895-9558<\/a>/);
  assert.match(order, /href="tel:\+15058959558"/);
  assert.doesNotMatch(order, /href="sms:/);
  // The single "Order Now" button was replaced by two equal hero choices (Clarence, Dec 15 9:15 PM).
  assert.match(html, /<a class="btn hero-choice" href="#plates">[\s\S]*?Order Plates[\s\S]*?<\/a>/);
  assert.match(html, /<a class="btn hero-choice hero-choice-catering" href="#catering">[\s\S]*?>Catering<[\s\S]*?<\/a>/);
  assert.doesNotMatch(html, />Order Now<\/a>/);
}

test("built page, indexing flag, and cart checkout", async () => {
  const original = await readFile(configPath, "utf8");
  const snap = valuesFrom(cfg);
  try {
    await runBuild();
    const html = await readFile(indexPath, "utf8");
    const robots = await readFile(join(root, "public", "robots.txt"), "utf8");
    const vercel = await readFile(join(root, "vercel.json"), "utf8");
    assertDefaultPage(html);
    assert.match(robots, /Allow:\s*\//); // production is indexable (Dec 16 2026)
    assert.match(robots, /Sitemap: https:\/\/paradiseabq\.com\/sitemap\.xml/);
    assert.doesNotMatch(robots, /Disallow/);
    assert.doesNotMatch(vercel, /X-Robots-Tag/);
    assert.doesNotMatch(vercel, /noindex, nofollow/);
    assert.match(vercel, /"buildCommand": "node build\.mjs"/);
    assert.match(vercel, /"outputDirectory": "public"/);

    const unpriced = renderPage({ ...snap, PLATE_PRICE: null });
    assert.match(unpriced, /Price coming soon/);
    // Soul Food Sunday's Braised Oxtails plate is $25 on its own, so check the weekly plates and marquee.
    assert.doesNotMatch(section(unpriced, "plates"), /\$25/);
    assert.doesNotMatch(unpriced.match(/<div class="marquee">[\s\S]*?<\/ul>\s*<\/div>\s*<\/div>/)?.[0] ?? "", /\$25/);

    const priced = renderPage({ ...snap, PLATE_PRICE: "$28" });
    assert.match(priced, /\$28/);
    assert.doesNotMatch(priced, /Price coming soon/);
    assert.doesNotMatch(section(priced, "plates"), /\$25/);
    assert.doesNotMatch(priced.match(/<div class="marquee">[\s\S]*?<\/ul>\s*<\/div>\s*<\/div>/)?.[0] ?? "", /\$25/);

    const open = renderPage({ ...snap, INDEXABLE: true });
    assert.doesNotMatch(open, /noindex/);
    assert.doesNotMatch(renderRobots({ INDEXABLE: true }), /Disallow/);
    assert.doesNotMatch(JSON.stringify(renderVercel({ INDEXABLE: true })), /noindex/);
    assert.match(renderRobots({ INDEXABLE: true }), /Allow:\s*\//);

    const dated = renderPage({ ...snap, PICKUP_DATE: "Friday", PICKUP_TIME_PLACE: "", ORDER_BY: null });
    assert.match(dated, /Friday/);
    assert.equal(dated.match(/Coming soon/g)?.length, 2);

    // The payment-link approach is gone: no per-item payment link settings, no outbound checkout links.
    for (const key of Object.keys(cfg)) assert.doesNotMatch(key, /ORDER_URL$/, key);
    assert.doesNotMatch(html, /Order with PayPal/);
    assert.doesNotMatch(html, /class="btn btn-buy"[^>]*target="_blank"/);
    assert.equal((html.match(/data-add="/g) || []).length, 26); // 18 weekly + 8 Soul Food Sunday (Dec 17 2026)
    assert.match(html, /<script src="cart\.js" defer><\/script>/);
    assert.match(html, /id="cart-drawer"/);
    assert.match(html, /id="cart-fab"/);
    const cart = await readFile(join(root, "public", "cart.js"), "utf8");
    assert.match(cart, /\/api\/checkout\/create-order/);
    assert.match(cart, /\/api\/checkout\/capture-order/);
    assert.match(cart, /Sold out/);
    assert.match(cart, /capacityAvailable/);
    assert.match(cart, /is sold out\. Please choose another pickup day or call " \+ PHONE_DISPLAY \+ "\./);
    assert.match(cart, /PHONE_DISPLAY = "\(505\) 895-9558"/);
    assert.match(cart, /enable-funding=card/);
    assert.doesNotMatch(cart, /sms:/);
    assert.match(cart, /tel:\+15058959558/);
    assert.doesNotMatch(cart, /chixn|golden ember/i);

    const emailed = original.replace(`export const CONTACT_EMAIL = "sales@paradiseabq.com";`, `export const CONTACT_EMAIL = "orders@example.com";`); // contact email is now sales@ (Dec 16 2026)
    assert.notEqual(emailed, original);
    await writeFile(configPath, emailed);
    await runBuild();
    const withEmail = await readFile(indexPath, "utf8");
    assert.equal(withEmail.match(/href="mailto:orders@example\.com"/g)?.length, 2);
  } finally {
    await writeFile(configPath, original);
    await runBuild();
  }

  const restored = await readFile(configPath, "utf8");
  assert.equal(restored, original);
  const html = await readFile(indexPath, "utf8");
  assert.doesNotMatch(html, /example\.com/);
  assert.match(card(html, "order-plates"), /href="tel:\+15058959558"/);
  assert.match(card(html, "order-bowls"), /href="tel:\+15058959558"/);
  assert.match(card(html, "order-addons"), /href="tel:\+15058959558"/);
});

test("hero media files are web sized and the script honors reduced motion and Save-Data", async () => {
  const { stat } = await import("node:fs/promises");
  await runBuild();
  for (const name of ["hero.mp4", "hero.webm"]) {
    const info = await stat(join(root, "public", "hero", name));
    assert.ok(info.size > 100000 && info.size < 4 * 1024 * 1024, `${name} ${info.size}`);
  }
  for (const name of ["poster.jpg", "red-beans.jpg", "frame-a.jpg", "frame-b.jpg"]) {
    const info = await stat(join(root, "public", "hero", name));
    assert.ok(info.size > 10000 && info.size < 1024 * 1024, `${name} ${info.size}`);
  }
  const script = await readFile(join(root, "public", "hero.js"), "utf8");
  assert.match(script, /saveData/);
  assert.match(script, /prefers-reduced-motion: reduce/);
  assert.match(script, /classList\.add\("still"\)/);
  assert.match(script, /video\.muted = true/);
});

test("sweet tea shows $2 everywhere and the other add-ons stay $4", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const addons = section(html, "addons");
  assert.match(addons, /Lemonades &amp; dessert cups \$4 · Sweet tea \$2/);
  assert.doesNotMatch(addons, /\$4 each/);
  const tea = addons.split('<h3>Sweet tea</h3>')[1]?.split("</article>")[0] ?? "";
  assert.match(tea, /<p class="price">\$2<\/p>/);
  for (const name of ["Blueberry lemonade", "Strawberry lemonade", "Mango lemonade"]) {
    const c = addons.split("<h3>" + name + "</h3>")[1]?.split("</article>")[0] ?? "";
    assert.match(c, /<p class="price">\$4<\/p>/, name);
  }
  assert.match(addons, /<h3>Extra dessert cup<\/h3>\s*<p class="price">\$4<\/p>/);
  assert.match(card(html, "order-addons"), /Sweet tea <span>\$2<\/span>/);
  assert.match(card(html, "order-addons"), /Blueberry lemonade <span>\$4<\/span>/);
  const marquee = html.match(/<div class="marquee">[\s\S]*?<\/ul>\s*<\/div>\s*<\/div>/)?.[0] ?? "";
  assert.equal(marquee.match(/Sweet tea<\/b> <i>\$2<\/i>/g)?.length, 2);
  const cart = await readFile(join(root, "public", "cart.js"), "utf8");
  assert.match(cart, /"sweet-tea": \{ name: "Sweet tea", kind: "tea", price: 2 \}/);
});

test("(505) 895-9558 is the only phone number on the site, and there is no texting", async () => {
  await runBuild();
  const files = ["index.html", "cart.js", "robots.txt"];
  const digits = (t) => t.replace(/\D/g, "");
  for (const f of files) {
    const text = await readFile(join(root, "public", f), "utf8");
    assert.doesNotMatch(text, /sms:/i, f + " has a texting link");
    assert.doesNotMatch(text, /750\D{0,3}9202|281\D{0,3}731\D{0,3}7591|832\D{0,3}230\D{0,3}2778/, f + " has an old phone number");
    // Every US phone number written on the page must be the phone ordering line.
    const found = text.match(/(?:\+?1[\s.\-]?)?\(?\b\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4}\b/g) || [];
    for (const m of found) {
      const d = digits(m).replace(/^1(?=\d{10}$)/, "");
      if (d.length !== 10) continue;
      // Skip dates and ids that are not phone numbers: require a phone-like separator or tel: context.
      if (!/[\s.\-()]/.test(m) && !text.includes("tel:+1" + d)) continue;
      assert.equal(d, "5058959558", f + " shows another phone number: " + m);
    }
    for (const m of text.match(/tel:\+?\d+/g) || []) {
      assert.equal(digits(m), "15058959558", f + " has another tel link: " + m);
    }
  }
  const html = await readFile(indexPath, "utf8");
  assert.match(html, /Call to order: <a href="tel:\+15058959558">\(505\) 895-9558<\/a>/);
  assert.doesNotMatch(html, /aria-label="Text /);
  assert.doesNotMatch(html, />Text</);
});

test("hero offers two equal choices, Order Plates and Catering", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const hero = html.slice(html.indexOf('class="hero-choices"'), html.indexOf('class="hero-textline"'));
  assert.ok(hero.includes('href="#plates"') && hero.includes("Order Plates"), "hero has Order Plates");
  assert.ok(hero.includes('href="#catering"') && hero.includes(">Catering<"), "hero has Catering");
  assert.match(html, /id="plates"/);
  assert.match(html, /id="catering"/);
});

test("sticky top nav links to Plates, Bowls, Add-ons, Made with these hands, Catering and Order", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const start = html.indexOf('<header class="topnav"');
  assert.ok(start > 0, "top nav exists");
  const nav = html.slice(start, html.indexOf("</header>", start));
  for (const [href, label] of [["#plates", "Plates"], ["#bowls", "Bowls"], ["#addons", "Add-ons"], ["#hands", "Made with these hands"], ["#catering", "Catering"], ["#order", "Order"]]) {
    assert.ok(nav.includes('href="' + href + '"'), "nav links to " + href);
    assert.ok(nav.includes(">" + label + "<"), "nav shows " + label);
    assert.match(html, new RegExp('id="' + href.slice(1) + '"'), "target " + href + " exists");
  }
  assert.ok(nav.includes('id="topnav-cart"'), "nav has the cart");
  assert.ok(nav.includes('id="topnav-toggle"'), "nav has a phone menu button");
});

test("Made with these hands uses only Clarence's real food photos and video", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const start = html.indexOf('<section id="hands"');
  assert.ok(start > 0, "hands section exists");
  const sec = html.slice(start, html.indexOf("</section>", start));
  assert.ok(sec.includes("Made with these hands"));
  assert.ok(sec.includes("From our kitchen and our catering events"));
  assert.ok(start < html.indexOf('<section id="plates">'), "hands sits before Plates");
  const imgs = [...sec.matchAll(/src="(hands\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(new Set(imgs).size >= 8, "at least 8 real stills");
  assert.ok(sec.includes("<video"), "hands includes his food video");
  assert.doesNotMatch(sec, /images\/(drink|dessert)-/);
  assert.doesNotMatch(sec, /catering-bg\//);
  assert.doesNotMatch(sec, /\bAI\b/);
  for (const f of new Set(imgs)) await readFile(join(root, "public", f));
});

test("catering section top has an intro, Start your catering order, and the crossfading backgrounds", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const start = html.indexOf('<section id="catering"');
  const sec = html.slice(start, html.indexOf('id="catering-details"', start));
  assert.ok(sec.includes('<a class="btn catering-start" href="#catering-details">Start your catering order</a>'));
  assert.equal((sec.match(/class="cb-slide/g) || []).length, 4);
  assert.ok(sec.includes("Call to order:"));
  for (let i = 1; i <= 4; i++) await readFile(join(root, "public", "catering-bg", "catering-bg-" + i + ".webp"));
  await readFile(join(root, "public", "nav.js"));
});

const cateringSec = (html) => {
  const start = html.indexOf('id="catering-prices"');
  assert.ok(start > html.indexOf('id="catering-details"'), "price explainer is inside the catering details");
  return html.slice(start, html.indexOf('<h3 class="group">What we cater</h3>', start));
};

test("catering section explains the packages, locked tier prices, 10-guest minimum and service add-ons", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const sec = cateringSec(html);
  for (const name of ["The Gathering", "The Spread", "The Feast"]) assert.ok(sec.includes("<h4>" + name + "</h4>"), name);
  assert.ok(sec.includes("<li>1 meat of your choice</li>"));
  assert.ok(sec.includes("<li>2 meats of your choice</li>"));
  assert.ok(sec.includes("<li>3 meats of your choice</li>"));
  assert.ok(sec.includes("<li>2 sides of your choice</li>"));
  assert.equal(sec.split("<li>3 sides of your choice</li>").length - 1, 2);
  const rows = [
    ["Tier 1", "$17", "$24", "$29"],
    ["Tier 2", "$21", "$28", "$33"],
    ["Tier 3", "$23", "$30", "$35"],
    ["Tier 4", "$29", "$36", "$39"],
  ];
  for (const [tier, b, p, f] of rows) {
    const i = sec.indexOf('<th scope="row">' + tier);
    assert.ok(i > 0, tier);
    const row = sec.slice(i, sec.indexOf("</tr>", i));
    const nums = [...row.matchAll(/class="num">(\$\d+)</g)].map((m) => m[1]);
    assert.deepEqual(nums, [b, p, f], tier + " prices");
  }
  for (const meat of ["pulled pork", "Pork ribs", "smoked sausage", "catfish", "turkey breast", "brisket", "Bayou Stuffed Chicken", "oxtail", "salmon with blackened shrimp"]) {
    assert.ok(sec.includes(meat), meat);
  }
  assert.ok(sec.includes("Minimum 10 guests"));
  assert.doesNotMatch(sec, /15 guests|15-guest/);
  assert.ok(sec.includes("Drop-off: +$2 per guest"));
  assert.ok(sec.includes("Full service: +$6 per guest"));
  assert.ok(sec.includes("25 &times; $24 = $600"));
  assert.ok(sec.includes("Deposit and final details confirmed when we call you back."));
  assert.doesNotMatch(sec, /deposit[^<]*\d+\s*%|\d+\s*%[^<]*deposit/i);
  assert.ok(sec.includes('<a class="btn" href="tel:+15058959558">Call to order: (505) 895-9558</a>'));
  assert.doesNotMatch(sec, /sms:|checkout|text us/i);
  assert.doesNotMatch(sec, /chixn|golden ember/i);
});

test("catering section shows the approved standing menu, separate from the weekly plates", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const sec = cateringSec(html);
  assert.ok(sec.includes("Catering is planned ahead from our standing catering menu. It is separate from our weekly plates, which change each week."));
  for (const old of ["Bowl Spread", "Plate Spread", "<h4>Feast</h4>", "1 base: garlic mashed potatoes or turmeric basil rice", "Garlic toast and mango pineapple slaw", "1 side: vegetable medley or Creole street corn", "Dessert cup and drink"]) {
    assert.ok(!sec.includes(old), "old weekly-plate card text gone: " + old);
  }
  assert.ok(sec.includes("Dessert optional: +$3 per guest"));
  assert.ok(sec.includes("1 dessert of your choice, included"));
  assert.ok(sec.includes("*Oxtail and salmon with blackened shrimp are offered only with The Gathering."));
  assert.ok(sec.includes("priced at the highest tier you choose"));
  assert.ok(sec.includes("Example: 25 guests, The Spread, Tier 1, pickup"));
  assert.doesNotMatch(sec, /suggested/i);
});

test("catering choice lists: sides with premium marked, salads, breads, desserts, drinks", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const sec = cateringSec(html);
  const groups = [...sec.matchAll(/<details class="cp-group"[^>]*>\s*<summary><span>([^<]+)<\/span>[\s\S]*?<ul class="cp-chips">([\s\S]*?)<\/ul>/g)];
  const byName = Object.fromEntries(groups.map((g) => [g[1], g[2]]));
  assert.deepEqual(Object.keys(byName), ["Sides", "Salads", "Breads", "Desserts", "Drinks"]);
  const items = (g) => [...byName[g].matchAll(/<li(?: class="cp-prem")?>([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.equal(items("Sides").length, 18);
  assert.equal(items("Salads").length, 5);
  assert.equal(items("Breads").length, 4);
  assert.equal(items("Desserts").length, 8);
  assert.equal(items("Drinks").length, 4);
  for (const s of ["Red beans and rice", "Smothered greens", "Candied yams", "Sausage over rice (premium)", "Baked mac and cheese", "Cajun potatoes", "Cornbread dressing"]) assert.ok(items("Sides").includes(s), s);
  const prem = [...byName["Sides"].matchAll(/<li class="cp-prem">([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(prem, ["Green beans with smoked turkey (premium)", "Sausage over rice (premium)"]);
  assert.ok(items("Salads").includes("Mango pineapple slaw") && items("Salads").includes("Cajun potato salad"));
  assert.ok(items("Breads").includes("Garlic toast") && items("Breads").includes("Hawaiian rolls"));
  for (const d of ["Peach Cobbler Cheesecake Pudding", "Lemon Blueberry Cheesecake Pudding", "Peach cobbler", "Red velvet cake", "Butter cake"]) assert.ok(items("Desserts").includes(d), d);
  assert.ok(!items("Desserts").some((d) => /banana/i.test(d)), "no banana pudding");
  assert.ok(sec.includes("Premium sides (green beans with smoked turkey, sausage over rice) are +$2 per guest."));
  assert.ok(sec.includes("Dessert add-on for The Gathering and The Spread: +$3 per guest."));
  assert.doesNotMatch(sec, /suggested/i);
});

test("dessert cup flavors are listed once, cleanly, and add-on cards are not squeezed into the plate grid", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const dStart = html.indexOf('class="card addon-card addon-card-dessert"');
  assert.ok(dStart > 0, "dessert card exists");
  const card = html.slice(dStart, html.indexOf("</article>", dStart));
  const desc = card.match(/<p class="desc">([\s\S]*?)<\/p>/);
  assert.ok(desc, "dessert card has a description");
  assert.equal(desc[1].trim(), "Peach Cobbler Cheesecake Pudding or Lemon Blueberry Cheesecake Pudding. Pick your flavor in the cart.");
  assert.equal((desc[1].match(/Peach Cobbler Cheesecake Pudding/g) || []).length, 1);
  assert.equal((desc[1].match(/Lemon Blueberry Cheesecake Pudding/g) || []).length, 1);
  assert.doesNotMatch(card, /banana/i);
  const addons = html.slice(html.indexOf('<section id="addons"'), html.indexOf("</section>", html.indexOf('<section id="addons"')));
  assert.doesNotMatch(addons, /banana/i);

  // The 12-column side-by-side card layout (wide screens) belongs to the plate cards only.
  // Applied to every .cards .card it squeezed the drink and dessert add-on cards into ~20-40px columns.
  const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
  const twelve = [...css.matchAll(/([^{}]+)\{[^{}]*grid-template-columns:\s*repeat\(12,[^{}]*\}/g)].map((m) => m[1].trim());
  assert.ok(twelve.length >= 1, "plate 12-column layout still exists");
  for (const sel of twelve) {
    for (const part of sel.split(",")) assert.match(part.trim(), /#plates\b/, "12-column card grid must be scoped to #plates: " + part.trim());
  }
});

test("Plated by hand section is gone, and no photo appears twice on the page", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  assert.doesNotMatch(html, /Plated by hand/);
  assert.doesNotMatch(html, /id="kitchen"/);
  assert.doesNotMatch(html, /href="#kitchen"/);
  assert.doesNotMatch(html, /hero\/(frame-a|frame-b)\.jpg/);

  const hands = html.slice(html.indexOf('<section id="hands"'), html.indexOf("</section>", html.indexOf('<section id="hands"')));
  for (const name of ["hands-oxtails-rice-plate", "hands-oxtail-pan", "hands-short-rib-grits", "hands-gumbo-rice", "hands-tomahawk-mac", "hands-glazed-wings-pan", "hands-fish-orzo", "hands-blackened-fish-dirty-rice", "hands-sausage-orange-sauce"]) {
    assert.ok(hands.includes('src="hands/' + name + '.jpg"'), "hands shows " + name);
    await readFile(join(root, "public", "hands", name + ".webp"));
  }
  for (const name of ["hands-video-e9066bc9", "hands-video-49a0bba6", "hands-video-85c443d5"]) {
    assert.ok(hands.includes('src="hands/' + name + '.mp4"'), "hands shows " + name);
    await readFile(join(root, "public", "hands", name + ".mp4"));
    await readFile(join(root, "public", "hands", name + "-poster.jpg"));
  }
  assert.equal((hands.match(/<video/g) || []).length, 3);
  assert.doesNotMatch(hands, /hero\/hero\.(mp4|webm)/, "the hero video is not repeated in the gallery");

  // Every image the page shows (img src, and video posters) must be a different photo.
  // Responsive sizes (-640, -800) and .webp versions of the same photo count as that one photo.
  const body = html.slice(html.indexOf("<body"));
  const refs = [...body.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1])
    .concat([...body.matchAll(/<video[^>]*\sposter="([^"]+)"/g)].map((m) => m[1]));
  const key = (src) => src.replace(/\.(webp|jpg|jpeg|png)$/i, "").replace(/-(640|800)$/, "");
  const seen = new Map();
  for (const src of refs) {
    const k = key(src);
    seen.set(k, (seen.get(k) || 0) + 1);
  }
  const repeated = [...seen].filter(([, n]) => n > 1).map(([k, n]) => k + " x" + n);
  assert.deepEqual(repeated, [], "image sources repeated on the page");

  // Same photo saved under different names: compare decoded pixels at a small size.
  const { createHash } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const byPixels = new Map();
  for (const src of new Set(refs)) {
    let file = join(root, "public", src);
    let raw;
    try {
      raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "scale=32:32,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 });
    } catch {
      continue; // ffmpeg not installed: the source check above still applies
    }
    const h = createHash("sha1").update(raw).digest("hex");
    byPixels.set(h, [...(byPixels.get(h) || []), src]);
  }
  const samePhoto = [...byPixels.values()].filter((list) => list.length > 1);
  assert.deepEqual(samePhoto, [], "same photo used under different names");
});

test("Made with these hands shows every photo whole in a masonry layout, with no cover crops", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
  assert.match(css, /\.hands-grid \{[^}]*columns:\s*2;/, "hands grid uses masonry columns");
  assert.doesNotMatch(css, /\.hands-tile picture, \.hands-tile img[^{]*\{[^}]*object-fit:\s*cover/, "gallery photos are not cover-cropped");
  assert.doesNotMatch(css, /\.hands-grid \{[^}]*grid-auto-rows/, "gallery rows are not fixed-height");
  const start = html.indexOf('<section id="hands"');
  const sec = html.slice(start, html.indexOf("</section>", start));
  const photos = [...sec.matchAll(/<img width="(\d+)" height="(\d+)" src="(hands\/[^"]+\.jpg)"/g)];
  assert.equal(photos.length, 9, "all 9 gallery photos carry their natural width and height");
  for (const [, w, h, src] of photos) {
    const buf = await readFile(join(root, "public", src));
    // JPEG SOF dimensions
    let i = 2, dw = 0, dh = 0;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { dh = buf.readUInt16BE(i + 5); dw = buf.readUInt16BE(i + 7); break; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    assert.equal(Number(w), dw, src + " width matches the file");
    assert.equal(Number(h), dh, src + " height matches the file");
  }
  // Video tiles keep the 9c5b3e4 behavior.
  assert.equal((sec.match(/<video muted loop playsinline preload="none"/g) || []).length, 3);
});

test("pickup time and place appear in the notices, pickup tiles, and cart", async () => {
  await runBuild();
  const html = await readFile(indexPath, "utf8");
  const cart = await readFile(join(root, "public", "cart.js"), "utf8");
  assert.equal(html.split("3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque").length - 1, 4, "hero notice, pickup tile, order notice, Soul Food Sunday");
  assert.ok(html.includes("Friday / Saturday / Sunday"), "Friday-Sunday stays");
  assert.ok(cart.includes("Pickup only · Friday, Saturday or Sunday, 3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque · Friday orders close Thursday 5:00 PM MT, Saturday orders close Friday 5:00 PM MT, Sunday (Soul Food Sunday) orders close Saturday 6:00 PM MT"));
  assert.ok(cart.includes("Pickup is Friday, Saturday or Sunday, 3:00–5:00 PM, at 900 Valencia Dr SE, Albuquerque."));
  assert.doesNotMatch(cart, /text you/i);
  assert.doesNotMatch(html, /Coming soon/);
});

test("checkout requires the customer's email so the order confirmation can be sent", async () => {
  await runBuild();
  const cart = await readFile(join(root, "public", "cart.js"), "utf8");
  assert.ok(cart.includes("Email (required, for your confirmation)"));
  assert.doesNotMatch(cart, /Email \(optional\)/);
  assert.ok(cart.includes('if (!em) return "Please enter your email so we can send your order confirmation.";'));
});
