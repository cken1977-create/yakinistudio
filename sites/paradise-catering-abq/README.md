# Paradise Catering ABQ

One-page ordering and catering site. The page is plain HTML written by `node build.mjs` from `site.config.mjs`. There is no framework. Checkout uses one package, `@vercel/blob`, to enforce the pickup-day order cap.

## Edit pickup info and prices

Open `site.config.mjs`. That file is the only place those values live.

- `PICKUP_DATE`, `PICKUP_TIME_PLACE`, `ORDER_BY` — leave `null` or `""` and the page says "Coming soon". Put the real text in quotes when you have it.
- `PLATE_PRICE` — leave `null` and both plates say "Price coming soon". Plates have one size. When the price is decided, set a quoted amount and both plates show that amount.
- `BOWL_PRICE`, `ADDON_PRICE` and `SWEET_TEA_PRICE` — shown on the bowls, the add-ons (sweet tea has its own $2 price), and the "Add a dessert cup" note.
- Checkout is an on-site cart. Each menu item has an "Add … to cart" button. The customer picks the plate drink, side and mini dessert, or the bowl base, then the pickup day (Friday, Saturday or Sunday), name and phone (email optional), and pays with the payment buttons in the cart.
- The server routes in `api/checkout/` (`config`, `create-order`, `capture-order`) price every order from `lib/pricing.mjs`, which reads `PLATE_PRICE`, `BOWL_PRICE` and `ADDON_PRICE` from this file. Prices sent by the browser are ignored.
- Payment keys are read from the host environment: `PAYPAL_YAKINI_CLIENT_ID` and `PAYPAL_YAKINI_SECRET`. Set `PAYPAL_ENV=sandbox` to use the sandbox; otherwise live is used.
- Each pickup day has its own cutoff, 5:00 PM Albuquerque time the day before: Friday pickup closes Thursday 5:00 PM, Saturday pickup closes Friday 5:00 PM, and Sunday pickup closes Saturday 5:00 PM. After Saturday 5:00 PM the cart offers the next weekend. If checkout cannot load, the cart shows "Call to order: (505) 895-9558".
- Each pickup date accepts 30 online and phone orders combined. A sold-out day is marked "Sold out" and the server refuses a new order for that date. The count is the pickup date (for example 2026-12-18), so the next weekend starts over. The private order store must be connected to this project or checkout refuses orders and asks the customer to call. The connection provides `BLOB_READ_WRITE_TOKEN`. Do not put that value in the repo.
- Without JavaScript, each item button calls the phone ordering line, (505) 895-9558. (505) 895-9558 is the only phone number on the site, and the site has no texting links.
- `SMS_GENERAL`, `SMS_PLATES`, `SMS_BOWLS`, `SMS_ADDONS`, `SMS_BOOKING` — the prefilled text messages.
- `FACEBOOK_URL` and the phone constants are here too.

After a change, rebuild:

```
node build.mjs
```

That writes `public/index.html`, `public/robots.txt`, and `vercel.json`.

## Turn indexing on at launch

`INDEXABLE` is `false`. The page sends three "please don't index this" signals: a meta robots tag, `robots.txt` with `Disallow: /`, and an `X-Robots-Tag` header.

Set `INDEXABLE` to `true`, run `node build.mjs`, and commit both `site.config.mjs` and `vercel.json`. The header lives in `vercel.json`, which the build rewrites from the flag. Commit `vercel.json` before you deploy. The host reads that file from the project, not from the build output, so a build that only changes the header during deploy will not update the header until the next deploy.

Check it locally:

```
node --test
```

## Preview

Create the preview with this folder as its own project, not the repository root.

- Root directory: `sites/paradise-catering-abq`
- Build command: `node build.mjs`
- Output directory: `public`

Serve `public/` locally with any static file server after the build.

## A custom domain later

Add the domain in the host project's domain settings when you are ready. This folder does not hard-code a web address, and the page should not gain one until that domain is live.

## Hero video and photos

The top of the page plays `assets/hero/hero.mp4` (and a WebM fallback) muted behind the headline. Both are cuts of Clarence's own montage, with no audio. `poster.jpg` shows until the video plays. `red-beans.jpg` is the still shown instead of the video when the visitor asks for reduced motion or has Save-Data on. `frame-a.jpg` and `frame-b.jpg` are stills for the "From our kitchen" strip.

To swap the video, replace the files in `assets/hero/` (keep each video under about 4 MB), then run `node build.mjs`. The paths live in `HERO_MEDIA` in `build.mjs`.

Motion: the load-in, headline words, ember glow, light sweep, button pulse, price marquee, and scroll reveals all use transform and opacity. Every one switches off under reduced motion. The reveals only run when JavaScript is on, so the page stays fully readable without it.

## Photos and type

Food photos are the two real plates in `assets/originals/`. The build ships resized copies only. The two bowls now use photo cards too (bowl-green-chile-lemon-pepper and bowl-jerk-chicken, each in jpg and webp at 1080 and 640 wide, cropped to 5:4 from the approved bowl images). Headings use Cormorant Garamond, body text uses Inter, and small labels use JetBrains Mono. The files are in `assets/fonts/` and load with font-display swap.
