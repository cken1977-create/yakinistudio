/**
 * Paradise Catering ABQ
 * Edit this file, then run: node build.mjs
 *
 * Everything a person can change without touching the page layout lives here:
 * phone, pickup details, prices, the Facebook page, search
 * indexing, and the prefilled text messages.
 */

/** Shown on the page, exactly like this. */
export const PHONE_DISPLAY = "(505) 895-9558";

/** Used for call and text links. Country code required. */
export const PHONE_E164 = "+15058959558";

/**
 * Pickup date.
 * null or "" shows "Coming soon".
 */
export const PICKUP_DATE = "Friday / Saturday / Sunday";

/**
 * Pickup time and place.
 * null or "" shows "Coming soon".
 */
export const PICKUP_TIME_PLACE = "3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque";

/**
 * Order-by deadline.
 * null or "" shows "Coming soon".
 */
export const ORDER_BY = "5:00 PM MT the day before pickup";

/**
 * Price for both plates. There is one size.
 * null or "" shows "Price coming soon".
 * "$25" is the current price and shows on both plates.
 */
export const PLATE_PRICE = "$25";

/**
 * The share-preview photograph (og:image). The hero itself is the video in
 * assets/hero/ (see README). To swap this photo, put the new file in
 * assets/images/ and change src. Then run node build.mjs.
 */
export const HERO_IMAGE = {
  src: "images/salmon-full.jpg",
  srcset: "",
  webpSrcset: "images/salmon-full.webp 1600w",
  width: 1600,
  height: 1200,
  alt: "Glazed salmon with shrimp and yellow rice on a white plate",
  crossfadeSrc: "images/chicken-hero.jpg",
  crossfadeWebp: "images/chicken-hero.webp",
  crossfadeWidth: 1400,
  crossfadeHeight: 1463,
  crossfadeAlt: "Stuffed chicken breast with orange sauce and green onions on mashed potatoes",
};

/** Price for both bowls. One size. */
export const BOWL_PRICE = "$15";

/** Price for each lemonade and dessert cup add-on. */
export const ADDON_PRICE = "$4";

/** Soul Food Sunday prices (Sunday pickup, orders close Saturday 6:00 PM MT). */
export const SOUL_FOOD_OXTAIL_PRICE = "$25";
export const SOUL_FOOD_TURKEY_PRICE = "$20";
export const SOUL_FOOD_EXTRA_SIDE_PRICE = "$4";
export const SOUL_FOOD_DESSERT_PRICE = "$5";

/** Price for a sweet tea add-on (changed from $4 to $2 on Dec 15 2026). */
export const SWEET_TEA_PRICE = "$2";

/**
 * Checkout is an on-site cart. Prices above are used both on the page and by
 * the server when it prices an order (see lib/pricing.mjs). Payment keys live
 * only in the host's environment settings, never in this file.
 */

/**
 * Customer contact email.
 * Leave "" and no email shows anywhere. Fill it in and it appears in the
 * order section and the footer as a mailto link.
 */
export const CONTACT_EMAIL = "sales@paradiseabq.com";

/** Facebook page. */
export const FACEBOOK_URL = "https://www.facebook.com/profile.php?id=61597364224626";

/**
 * Search indexing.
 * false: meta robots noindex,nofollow, robots.txt Disallow, and an
 *        X-Robots-Tag response header. This is the preview / pre-launch state.
 * true:  those three are removed. Set this at launch, run node build.mjs,
 *        and commit site.config.mjs together with vercel.json (the build
 *        rewrites the header in vercel.json from this flag).
 */
export const INDEXABLE = true;

/**
 * Prefilled text messages. The link uses ?&body= so the draft shows up
 * on both iPhone and Android.
 */
export const SMS_GENERAL = "Hi, I'd like to preorder from Paradise Catering ABQ";
export const SMS_PLATES = "Hi, I'd like to preorder plates from Paradise Catering ABQ";
export const SMS_BOWLS = "Hi, I'd like to preorder a bowl from Paradise Catering ABQ";
export const SMS_ADDONS = "Hi, I'd like to add extras from Paradise Catering ABQ";
export const SMS_BOOKING = "Hi, I'd like to book catering with Paradise Catering ABQ";
