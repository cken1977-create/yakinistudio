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
  "Mini dessert cup: Peach Cobbler Pudding or Lemon Pound Cake Pudding with Blueberries";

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
  const match = html.match(new RegExp(`<section id="${id}">[\\s\\S]*?</section>`));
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
  assert.match(html, /noindex, nofollow/);
  assert.doesNotMatch(html, /rel="canonical"/i);
  assert.doesNotMatch(html, /paradisecateringabq\.com/i);
  assert.doesNotMatch(html, /mailto:/i);
  assert.match(html, /<script src="hero\.js" defer><\/script>/);
  assert.doesNotMatch(html, /Price coming soon/);
  assert.doesNotMatch(html, /smaller portion/i);
  assert.doesNotMatch(html, /paypal/i);
  assertNoVendors(html);

  assert.equal(html.match(/\$25/g)?.length, 8);
  assert.equal(section(html, "plates").match(/\$25/g)?.length, 2);
  const marquee = html.match(/<div class="marquee">[\s\S]*?<\/ul>\s*<\/div>\s*<\/div>/)?.[0] ?? "";
  assert.equal(marquee.match(/\$25/g)?.length, 4);
  assert.equal(marquee.match(/\$15/g)?.length, 4);
  assert.match(marquee, /Bayou Stuffed Chicken/);
  assert.match(marquee, /Green Chile Lemon Pepper Bowl/);
  assert.equal(marquee.match(/aria-hidden="true"/g)?.length, 1);
  assert.equal(html.match(/Coming soon/g)?.length, 2);
  assert.match(html, /Friday \/ Saturday \/ Sunday/);
  assert.equal(
    html.split("Pickup only, no delivery · Pickup Friday, Saturday or Sunday · Order by Thursday 5:00 PM MST").length - 1,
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
  assert.match(html, /\(505\) 750-9202/);
  assert.match(html, /href="tel:\+15057509202"/);
  assert.match(html, /Call or text \(505\) 750-9202 to book/);

  for (const id of ["order-plates", "order-bowls", "order-addons"]) {
    const block = card(html, id);
    assert.match(block, /href="sms:\+15057509202\?&amp;body=/);
    assert.match(block, /Text us your order and we&#39;ll confirm/);
    assert.doesNotMatch(block, /Pay securely with PayPal/);
    assert.doesNotMatch(block, /target="_blank"/);
  }
  // Each menu item now has its own order button (per-item PayPal checkout, Dec 15 2026).
  assert.match(card(html, "order-plates"), />Order Bayou Stuffed Chicken</);
  assert.match(card(html, "order-plates"), />Order Jerk Honey Butter Glazed Salmon</);
  assert.match(card(html, "order-bowls"), />Order Green Chile Lemon Pepper Bowl</);
  assert.match(card(html, "order-bowls"), />Order Jerk Chicken Bowl</);
  for (const label of ["Blueberry Lemonade", "Strawberry Lemonade", "Mango Lemonade", "Sweet Tea", "Dessert Cup"]) {
    assert.ok(card(html, "order-addons").includes(">Order " + label + "<"), label);
  }
  assert.equal((html.match(/<div class="checkout">/g) || []).length, 18);
  assert.doesNotMatch(html, /mailto:/);
  assert.doesNotMatch(html, /class="contact-email"/);
  const order = section(html, "order");
  assert.match(order, /Or call or text \(505\) 750-9202/);
  assert.match(order, /href="tel:\+15057509202"/);
  assert.match(order, /href="sms:\+15057509202\?&amp;body=/);
  assert.match(html, /<a class="btn" href="#order">Order Now<\/a>/);
}

test("built page, indexing flag, and payment-link switches", async () => {
  const original = await readFile(configPath, "utf8");
  const snap = valuesFrom(cfg);
  try {
    await runBuild();
    const html = await readFile(indexPath, "utf8");
    const robots = await readFile(join(root, "public", "robots.txt"), "utf8");
    const vercel = await readFile(join(root, "vercel.json"), "utf8");
    assertDefaultPage(html);
    assert.match(robots, /Disallow:\s*\//);
    assert.match(vercel, /X-Robots-Tag/);
    assert.match(vercel, /noindex, nofollow/);
    assert.match(vercel, /"buildCommand": "node build\.mjs"/);
    assert.match(vercel, /"outputDirectory": "public"/);

    const unpriced = renderPage({ ...snap, PLATE_PRICE: null });
    assert.match(unpriced, /Price coming soon/);
    assert.doesNotMatch(unpriced, /\$25/);

    const priced = renderPage({ ...snap, PLATE_PRICE: "$28" });
    assert.match(priced, /\$28/);
    assert.doesNotMatch(priced, /Price coming soon/);
    assert.doesNotMatch(priced, /\$25/);

    const open = renderPage({ ...snap, INDEXABLE: true });
    assert.doesNotMatch(open, /noindex/);
    assert.doesNotMatch(renderRobots({ INDEXABLE: true }), /Disallow/);
    assert.doesNotMatch(JSON.stringify(renderVercel({ INDEXABLE: true })), /noindex/);
    assert.match(renderRobots({ INDEXABLE: true }), /Allow:\s*\//);

    const dated = renderPage({ ...snap, PICKUP_DATE: "Friday", PICKUP_TIME_PLACE: "", ORDER_BY: null });
    assert.match(dated, /Friday/);
    assert.equal(dated.match(/Coming soon/g)?.length, 2);

    const cases = [
      ["CHICKEN_PLATE_ORDER_URL", "https://example.com/chicken"],
      ["SALMON_PLATE_ORDER_URL", "https://example.com/salmon"],
      ["GREEN_CHILE_BOWL_ORDER_URL", "https://example.com/green-chile"],
      ["JERK_BOWL_ORDER_URL", "https://example.com/jerk-bowl"],
      ["BLUEBERRY_LEMONADE_ORDER_URL", "https://example.com/blueberry"],
      ["STRAWBERRY_LEMONADE_ORDER_URL", "https://example.com/strawberry"],
      ["MANGO_LEMONADE_ORDER_URL", "https://example.com/mango"],
      ["SWEET_TEA_ORDER_URL", "https://example.com/sweet-tea"],
      ["DESSERT_CUP_ORDER_URL", "https://example.com/dessert"],
    ];
    for (const [key, sample] of cases) {
      const replaced = original.replace(
        `export const ${key} = "";`,
        `export const ${key} = "${sample}";`,
      );
      assert.notEqual(replaced, original, key);
      await writeFile(configPath, replaced);
      await runBuild();
      const next = await readFile(indexPath, "utf8");
      const esc = sample.replace(/\//g, "\\/");
      const links = next.match(new RegExp(`<a class="btn btn-buy" href="${esc}" target="_blank" rel="noopener noreferrer" aria-label="Order [^"]+ with PayPal">Order with PayPal</a>`, "g")) || [];
      assert.equal(links.length, 2, key);
      assert.equal(next.match(/Order with PayPal/g)?.length, 2, key);
      assert.equal(next.match(/class="checkout-alt">or text <a href="sms:\+15057509202/g)?.length, 2, key);
      assert.equal(next.match(/href="sms:\+15057509202\?&amp;body=/g)?.length >= 16, true, key);
      assert.match(section(next, "order"), /Or call or text \(505\) 750-9202/);
    }

    const emailed = original.replace(`export const CONTACT_EMAIL = "";`, `export const CONTACT_EMAIL = "orders@example.com";`);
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
  assert.match(card(html, "order-plates"), /href="sms:\+15057509202\?&amp;body=/);
  assert.match(card(html, "order-bowls"), /href="sms:\+15057509202\?&amp;body=/);
  assert.match(card(html, "order-addons"), /href="sms:\+15057509202\?&amp;body=/);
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
