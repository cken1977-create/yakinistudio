/**
 * Paradise Catering ABQ
 * Edit this file, then run: node build.mjs
 *
 * Everything a person can change without touching the page layout lives here:
 * phone, pickup details, prices, payment links, the Facebook page, search
 * indexing, and the prefilled text messages.
 */

/** Shown on the page, exactly like this. */
export const PHONE_DISPLAY = "(505) 750-9202";

/** Used for call and text links. Country code required. */
export const PHONE_E164 = "+15057509202";

/**
 * Pickup date.
 * null or "" shows "Coming soon".
 */
export const PICKUP_DATE = "Friday / Saturday / Sunday";

/**
 * Pickup time and place.
 * null or "" shows "Coming soon".
 */
export const PICKUP_TIME_PLACE = null;

/**
 * Order-by deadline.
 * null or "" shows "Coming soon".
 */
export const ORDER_BY = null;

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

/** Price for each add-on, including the dessert cup. */
export const ADDON_PRICE = "$4";

/**
 * Payment links. Leave each one "" until a real link exists.
 * An empty link makes that button open a text message to PHONE_E164.
 * A filled link opens in a new tab.
 * Each button is independent: filling one does not change the other two.
 */
export const PLATES_ORDER_URL = "";
export const BOWLS_ORDER_URL = "";
export const ADDONS_ORDER_URL = "";

/**
 * PayPal checkout link for each menu item. Leave "" until the link exists.
 * An empty link makes that item's button open a text message to PHONE_E164.
 * A filled link opens PayPal checkout in a new tab, with a text option under it.
 */
export const CHICKEN_PLATE_ORDER_URL = "";
export const SALMON_PLATE_ORDER_URL = "";
export const GREEN_CHILE_BOWL_ORDER_URL = "";
export const JERK_BOWL_ORDER_URL = "";
export const BLUEBERRY_LEMONADE_ORDER_URL = "";
export const STRAWBERRY_LEMONADE_ORDER_URL = "";
export const MANGO_LEMONADE_ORDER_URL = "";
export const SWEET_TEA_ORDER_URL = "";
export const DESSERT_CUP_ORDER_URL = "";

/**
 * Customer contact email.
 * Leave "" and no email shows anywhere. Fill it in and it appears in the
 * order section and the footer as a mailto link.
 */
export const CONTACT_EMAIL = "";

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
export const INDEXABLE = false;

/**
 * Prefilled text messages. The link uses ?&body= so the draft shows up
 * on both iPhone and Android.
 */
export const SMS_GENERAL = "Hi, I'd like to preorder from Paradise Catering ABQ";
export const SMS_PLATES = "Hi, I'd like to preorder plates from Paradise Catering ABQ";
export const SMS_BOWLS = "Hi, I'd like to preorder a bowl from Paradise Catering ABQ";
export const SMS_ADDONS = "Hi, I'd like to add extras from Paradise Catering ABQ";
export const SMS_BOOKING = "Hi, I'd like to book catering with Paradise Catering ABQ";
