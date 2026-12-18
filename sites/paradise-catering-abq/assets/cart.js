/* Paradise Catering ABQ on-site cart and checkout.
   The browser only sends item ids, quantities and choices. The server prices the order. */
(function () {
  "use strict";
  var fab = document.getElementById("cart-fab");
  var drawer = document.getElementById("cart-drawer");
  var overlay = document.getElementById("cart-overlay");
  var body = document.getElementById("cart-body");
  var countEl = document.getElementById("cart-count");
  var closeBtn = document.getElementById("cart-close");
  var modal = document.getElementById("cart-modal");
  var modalCard = document.getElementById("cart-modal-card");
  if (!fab || !drawer || !body) return;

  var PHONE_TEL = "tel:+15058959558";
  var PHONE_DISPLAY = "(505) 895-9558";
  var STORE_KEY = "paradise-cart-v1";

  var ITEMS = {
    "bayou-stuffed-chicken": { name: "Bayou Stuffed Chicken", kind: "plate", price: 25 },
    "jerk-honey-butter-salmon": { name: "Jerk Honey Butter Glazed Salmon with blackened shrimp", kind: "plate", price: 25 },
    "green-chile-lemon-pepper-bowl": { name: "Green Chile Lemon Pepper Bowl", kind: "bowl", price: 15 },
    "jerk-chicken-bowl": { name: "Jerk Chicken Bowl", kind: "bowl", price: 15 },
    "blueberry-lemonade": { name: "Blueberry lemonade", kind: "lemonade", price: 4 },
    "strawberry-lemonade": { name: "Strawberry lemonade", kind: "lemonade", price: 4 },
    "mango-lemonade": { name: "Mango lemonade", kind: "lemonade", price: 4 },
    "sweet-tea": { name: "Sweet tea", kind: "tea", price: 2 },
    "dessert-cup": { name: "Dessert cup", kind: "dessert", price: 4 },
    "soul-food-braised-oxtails": { name: "Braised Oxtails plate", kind: "sfs-plate", price: 25, menu: "soul-food-sunday" },
    "soul-food-smothered-turkey-wings": { name: "Smothered Turkey Wings plate", kind: "sfs-plate", price: 20, menu: "soul-food-sunday" },
    "soul-food-extra-side": { name: "Extra side (Soul Food Sunday)", kind: "sfs-side", price: 4, menu: "soul-food-sunday" },
    "soul-food-dessert": { name: "Dessert (Soul Food Sunday)", kind: "sfs-dessert", price: 5, menu: "soul-food-sunday" }
  };
  var DRINKS = [
    ["blueberry-lemonade", "Blueberry lemonade"],
    ["strawberry-lemonade", "Strawberry lemonade"],
    ["mango-lemonade", "Mango lemonade"],
    ["sweet-tea", "Sweet tea"]
  ];
  var SIDES = [["vegetable-medley", "Vegetable medley"], ["creole-street-corn", "Creole street corn"]];
  var DESSERTS = [["peach-cobbler-pudding", "Peach Cobbler Cheesecake Pudding"], ["lemon-pound-cake-pudding", "Lemon Blueberry Cheesecake Pudding"]];
  var BASES = [["garlic-mashed-potatoes", "Garlic mashed potatoes"], ["turmeric-basil-rice", "Turmeric basil rice"]];
  var SFS_SIDES = [["mac-and-cheese", "Mac & Cheese"], ["smoked-collards", "Smoked Collards"], ["candied-yams", "Candied Yams"]];
  var SFS_DESSERTS = [["peach-cobbler-pudding", "Peach Cobbler Pudding"], ["lemon-blueberry-cheesecake-pudding", "Lemon Blueberry Cheesecake Pudding"]];
  var DAYS = [["friday", "Friday"], ["saturday", "Saturday"], ["sunday", "Sunday"]];
  var RULES = {
    plate: [
      { key: "drink", label: "Drink (included)", options: DRINKS },
      { key: "side", label: "Side (included)", options: SIDES },
      { key: "dessert", label: "Mini dessert cup (included)", options: DESSERTS }
    ],
    bowl: [{ key: "base", label: "Base (required)", options: BASES }],
    lemonade: [],
    tea: [],
    dessert: [{ key: "dessert", label: "Flavor", options: DESSERTS }],
    "sfs-plate": [
      { key: "side1", label: "First side (required)", options: SFS_SIDES },
      { key: "side2", label: "Second side (required)", options: SFS_SIDES }
    ],
    "sfs-side": [{ key: "side", label: "Side (required)", options: SFS_SIDES }],
    "sfs-dessert": [{ key: "flavor", label: "Dessert (required)", options: SFS_DESSERTS }]
  };
  var INCLUDES = {
    plate: "Includes garlic toast, mango pineapple slaw, a drink, one side and a mini dessert cup.",
    bowl: "Pick your base. No dessert comes with bowls; add a dessert cup for $4.",
    "sfs-plate": "Soul Food Sunday, Sunday pickup only. Served over rice with corn bread. Choose two sides."
  };

  var state = {
    lines: load(),
    config: null,
    configError: false,
    customer: { name: "", phone: "", email: "" },
    pickupDay: "",
    view: "cart",
    message: "",
    confirmation: null,
    sdkPromise: null,
    buttonsRendered: false
  };

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (l) { return l && ITEMS[l.id] && Number.isInteger(l.qty) && l.qty > 0; });
    } catch (e) { return []; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.lines)); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return "$" + n.toFixed(2).replace(/\.00$/, ""); }
  function labelOf(options, id) {
    for (var i = 0; i < options.length; i++) if (options[i][0] === id) return options[i][1];
    return "";
  }
  function choiceText(line) {
    var item = ITEMS[line.id];
    return (RULES[item.kind] || []).map(function (r) {
      return r.label.replace(/ \(.*\)$/, "") + ": " + labelOf(r.options, line.choices && line.choices[r.key]);
    }).join(" · ");
  }
  function keyOf(id, choices) {
    var c = choices || {};
    return id + "|" + Object.keys(c).sort().map(function (k) { return k + "=" + c[k]; }).join("&");
  }
  function count() { return state.lines.reduce(function (n, l) { return n + l.qty; }, 0); }
  function total() { return state.lines.reduce(function (n, l) { return n + ITEMS[l.id].price * l.qty; }, 0); }
  function updateCount() { countEl.textContent = String(count()); }

  function addLine(id, choices, qty) {
    var key = keyOf(id, choices);
    var found = null;
    state.lines.forEach(function (l) { if (l.key === key) found = l; });
    if (found) found.qty = Math.min(50, found.qty + qty);
    else state.lines.push({ key: key, id: id, qty: qty, choices: choices || {} });
    save();
    updateCount();
  }

  /* ---------- choice modal ---------- */
  var lastFocus = null;
  function openChoices(id, editKey) {
    var item = ITEMS[id];
    if (!item) return;
    var rules = RULES[item.kind] || [];
    var existing = null;
    if (editKey) state.lines.forEach(function (l) { if (l.key === editKey) existing = l; });
    lastFocus = document.activeElement;
    var html = '<div class="cart-modal-head"><h2 id="cart-modal-title">' + esc(item.name) + '</h2>' +
      '<button type="button" class="cart-modal-close" data-modal-close aria-label="Close">&times;</button></div>' +
      '<p class="cart-modal-price">' + money(item.price) + (INCLUDES[item.kind] ? " · " + esc(INCLUDES[item.kind]) : "") + '</p>' +
      '<form id="choice-form" novalidate>';
    rules.forEach(function (r) {
      var current = existing && existing.choices ? existing.choices[r.key] : "";
      html += '<div class="cart-field"><label for="choice-' + r.key + '">' + esc(r.label) + '</label>' +
        '<select class="choice-select" id="choice-' + r.key + '" name="' + r.key + '" required>' +
        '<option value="">Choose one</option>' +
        r.options.map(function (o) {
          return '<option value="' + o[0] + '"' + (o[0] === current ? " selected" : "") + '>' + esc(o[1]) + '</option>';
        }).join("") + '</select></div>';
    });
    var q = existing ? existing.qty : 1;
    html += '<div class="cart-field"><label for="choice-qty">Quantity</label>' +
      '<select class="choice-select" id="choice-qty" name="qty">' +
      [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20].map(function (n) {
        return '<option value="' + n + '"' + (n === q ? " selected" : "") + '>' + n + '</option>';
      }).join("") + '</select></div>' +
      '<p class="cart-error" id="choice-error" hidden></p>' +
      '<button type="submit" class="btn">' + (existing ? "Save choices" : "Add to cart") + '</button></form>';
    modalCard.innerHTML = html;
    modal.hidden = false;
    document.body.classList.add("cart-locked");
    var first = modalCard.querySelector("select, button");
    if (first) first.focus();

    modalCard.querySelector("#choice-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var choices = {};
      var missing = null;
      rules.forEach(function (r) {
        var v = modalCard.querySelector("#choice-" + r.key).value;
        if (!v && !missing) missing = r;
        choices[r.key] = v;
      });
      if (missing) {
        var err = modalCard.querySelector("#choice-error");
        err.textContent = "Please choose: " + missing.label.replace(/ \(.*\)$/, "") + ".";
        err.hidden = false;
        modalCard.querySelector("#choice-" + missing.key).focus();
        return;
      }
      var qty = parseInt(modalCard.querySelector("#choice-qty").value, 10) || 1;
      if (existing) {
        state.lines = state.lines.filter(function (l) { return l.key !== editKey; });
        save();
      }
      addLine(id, choices, qty);
      closeModal();
      if (existing) render();
      else openCart();
    });
  }
  function closeModal() {
    modal.hidden = true;
    if (drawer.hidden) document.body.classList.remove("cart-locked");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* ---------- drawer ---------- */
  function openCart() {
    state.view = state.confirmation ? "confirm" : "cart";
    drawer.hidden = false;
    overlay.hidden = false;
    document.body.classList.add("cart-locked");
    render();
    closeBtn.focus();
    loadConfig();
  }
  function closeCart() {
    drawer.hidden = true;
    overlay.hidden = true;
    document.body.classList.remove("cart-locked");
    fab.focus();
  }

  function loadConfig() {
    return fetch("/api/checkout/config", { headers: { Accept: "application/json" } })
      .then(function (r) { if (!r.ok) throw new Error("config " + r.status); return r.json(); })
      .then(function (cfg) {
        state.config = cfg;
        if (cfg.items) Object.keys(cfg.items).forEach(function (id) { if (ITEMS[id]) ITEMS[id].price = Number(cfg.items[id].price) || ITEMS[id].price; });
        if (!drawer.hidden) render();
      })
      .catch(function () {
        if (!state.config) state.configError = true;
        if (!drawer.hidden) render();
      });
  }

  function fallbackHtml(lead) {
    return '<p class="cart-fallback">' + esc(lead) + ' Call to order: <a href="' + esc(PHONE_TEL) + '">' + PHONE_DISPLAY + '</a> and we\'ll take your order.</p>';
  }

  function linesHtml() {
    if (!state.lines.length) return '<p class="cart-empty">Your cart is empty. Add a plate, bowl or add-on from the menu.</p>';
    return '<ul class="cart-lines">' + state.lines.map(function (l) {
      var item = ITEMS[l.id];
      var ch = choiceText(l);
      var hasChoices = (RULES[item.kind] || []).length > 0;
      return '<li class="cart-line" data-key="' + esc(l.key) + '">' +
        '<div class="cart-line-top"><p class="cart-line-name">' + esc(item.name) + '</p><p class="cart-line-price">' + money(item.price * l.qty) + '</p></div>' +
        (ch ? '<ul class="cart-line-choices"><li>' + esc(ch) + '</li></ul>' : "") +
        '<div class="cart-line-actions"><span class="qty">' +
        '<button type="button" data-dec aria-label="Fewer ' + esc(item.name) + '">−</button>' +
        '<output aria-label="Quantity">' + l.qty + '</output>' +
        '<button type="button" data-inc aria-label="More ' + esc(item.name) + '">+</button></span>' +
        (hasChoices ? '<button type="button" class="cart-link-btn" data-edit>Change choices</button>' : "") +
        '<button type="button" class="cart-link-btn" data-remove>Remove</button></div></li>';
    }).join("") + '</ul>';
  }

  function isSoldOut(dayId) {
    var sold = state.config && state.config.soldOut;
    return !!(sold && sold[dayId]);
  }

  function capacityPaused() {
    return !!(state.config && state.config.capacityAvailable === false);
  }

  function dayName(dayId) {
    for (var i = 0; i < DAYS.length; i++) if (DAYS[i][0] === dayId) return DAYS[i][1];
    return "That day";
  }

  // Soul Food Sunday orders close Saturday 6:00 PM MT (Clarence, Dec 17 2026). Friday and Saturday close 5 PM the day before.
  var CUTOFF_DAY = { friday: "Thursday", saturday: "Friday", sunday: "Saturday" };
  var CUTOFF_TIME = { friday: "5:00 PM", saturday: "5:00 PM", sunday: "6:00 PM" };
  var CUTOFF_SHORT = { friday: "5 PM", saturday: "5 PM", sunday: "6 PM" };
  var WEEKLY_CUTOFF_NOTE = "Friday orders close Thursday 5:00 PM MT, Saturday orders close Friday 5:00 PM MT, Sunday (Soul Food Sunday) orders close Saturday 6:00 PM MT";

  function menuOf(id) { return ITEMS[id] && ITEMS[id].menu === "soul-food-sunday" ? "soul-food-sunday" : "weekly"; }
  function cartMenus() {
    var m = { weekly: false, soulFood: false, soulFoodPlate: false };
    state.lines.forEach(function (l) {
      if (menuOf(l.id) === "soul-food-sunday") {
        m.soulFood = true;
        if (ITEMS[l.id].kind === "sfs-plate") m.soulFoodPlate = true;
      } else m.weekly = true;
    });
    return m;
  }
  function dayLabel(dayId) {
    return dayId === "sunday" ? "Sunday (Soul Food Sunday)" : dayName(dayId);
  }
  /* Why a pickup day cannot take this cart, or "" when it can. */
  function menuBlock(dayId) {
    var m = cartMenus();
    if (dayId === "sunday" && m.weekly) return "Sunday pickup is Soul Food Sunday only. Remove the weekly menu items to pick Sunday, or choose Friday or Saturday.";
    if (dayId !== "sunday" && m.soulFood) return "Soul Food Sunday items are for Sunday pickup only.";
    return "";
  }
  function cartMenuProblem() {
    var m = cartMenus();
    if (m.weekly && m.soulFood) return "Weekly menu items are for Friday or Saturday pickup, and Soul Food Sunday items are for Sunday pickup. Please order them separately.";
    if (m.soulFood && !m.soulFoodPlate) return "Please add a Soul Food Sunday plate to your order.";
    return "";
  }

  function isClosed(dayId) {
    var closed = state.config && state.config.closed;
    return !!(closed && closed[dayId]);
  }

  function isUnavailableDay(dayId) {
    return isSoldOut(dayId) || isClosed(dayId);
  }

  function closedText(dayId) {
    return dayName(dayId) + " pickup is closed. Ordering for " + dayName(dayId) + " pickup closed " +
      (CUTOFF_DAY[dayId] || "the day before") + " at " + (CUTOFF_TIME[dayId] || "5:00 PM") + " MT. Please choose another pickup day or call " + PHONE_DISPLAY + ".";
  }

  function soldOutText(dayId) {
    return dayName(dayId) + " is sold out. Please choose another pickup day or call " + PHONE_DISPLAY + ".";
  }

  function everyDaySoldOut() {
    return DAYS.every(function (d) { return isSoldOut(d[0]); });
  }

  function everyDayUnavailable() {
    return DAYS.every(function (d) { return isUnavailableDay(d[0]) || !!menuBlock(d[0]); });
  }

  function unavailableSummary() {
    var closedNames = [];
    var soldNames = [];
    DAYS.forEach(function (d) {
      if (isClosed(d[0])) closedNames.push(d[1]);
      else if (isSoldOut(d[0])) soldNames.push(d[1]);
    });
    var m = cartMenus();
    if (m.soulFood && !m.weekly && isSoldOut("sunday")) return "Sunday (Soul Food Sunday) is sold out for this weekend. Please call " + PHONE_DISPLAY + ".";
    if (m.weekly && !m.soulFood && (isClosed("friday") || isSoldOut("friday")) && (isClosed("saturday") || isSoldOut("saturday"))) {
      return "Friday and Saturday pickup are closed or sold out for this weekend, and Sunday pickup is Soul Food Sunday only. Please call " + PHONE_DISPLAY + ".";
    }
    if (!closedNames.length && soldNames.length === 3) return "Friday, Saturday and Sunday are sold out for this weekend. Please call " + PHONE_DISPLAY + ".";
    var parts = [];
    if (closedNames.length) parts.push(closedNames.join(" and ") + (closedNames.length > 1 ? " pickups are" : " pickup is") + " closed");
    if (soldNames.length) parts.push(soldNames.length === 3 ? "Friday, Saturday and Sunday" : soldNames.join(" and ") + (soldNames.length > 1 ? " are" : " is") + " sold out");
    return parts.join(", and ") + " for this weekend. Please call " + PHONE_DISPLAY + ".";
  }

  function checkoutFormHtml() {
    var c = state.customer;
    var dates = (state.config && state.config.dates) || {};
    if (isUnavailableDay(state.pickupDay) || menuBlock(state.pickupDay)) state.pickupDay = "";
    var menus = cartMenus();
    if (!state.pickupDay && menus.soulFood && !menus.weekly && !isUnavailableDay("sunday")) state.pickupDay = "sunday";
    return '<h3 class="cart-section-title">Pickup day</h3>' +
      '<fieldset class="pickup-days"><legend class="cart-legend">Pickup only, choose a day (required)</legend>' +
      DAYS.map(function (d) {
        var date = dates[d[0]] ? " · " + formatDate(dates[d[0]]) : "";
        var sold = isSoldOut(d[0]);
        var closed = isClosed(d[0]);
        var blocked = menuBlock(d[0]);
        var off = sold || closed || !!blocked;
        var tag = closed ? ' <span class="sold-out-tag">Closed · orders closed ' + CUTOFF_DAY[d[0]] + ' ' + CUTOFF_SHORT[d[0]] + '</span>'
          : (sold ? ' <span class="sold-out-tag">Sold out</span>' : ' <span class="cutoff-tag">Order by ' + CUTOFF_DAY[d[0]] + ' ' + CUTOFF_SHORT[d[0]] + '</span>');
        if (blocked && !sold && !closed) tag = ' <span class="cutoff-tag">' + esc(blocked) + '</span>';
        return '<label class="' + (off ? "is-sold-out" : "") + '"' + (off ? ' aria-disabled="true"' : "") + '><input type="radio" name="pickupDay" value="' + d[0] + '"' + (off ? " disabled" : "") + (state.pickupDay === d[0] && !off ? " checked" : "") + '> ' + esc(dayLabel(d[0])) + esc(date) + tag + '</label>';
      }).join("") + '</fieldset>' +
      '<h3 class="cart-section-title">Your details</h3>' +
      '<div class="cart-field"><label for="cust-name">Name (required)</label><input id="cust-name" name="name" autocomplete="name" maxlength="80" value="' + esc(c.name) + '"></div>' +
      '<div class="cart-field"><label for="cust-phone">Phone (required)</label><input id="cust-phone" name="phone" type="tel" autocomplete="tel" maxlength="30" value="' + esc(c.phone) + '"></div>' +
      '<div class="cart-field"><label for="cust-email">Email (required, for your confirmation)</label><input id="cust-email" name="email" type="email" autocomplete="email" maxlength="120" value="' + esc(c.email) + '"></div>';
  }

  function formatDate(iso) {
    var p = iso.split("-");
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return months[Number(p[1]) - 1] + " " + Number(p[2]);
  }

  function render() {
    if (state.view === "confirm" && state.confirmation) return renderConfirm();
    var html = '<p class="cart-note">Pickup only · Friday, Saturday or Sunday, 3:00–5:00 PM · 900 Valencia Dr SE, Albuquerque · Friday orders close Thursday 5:00 PM MT, Saturday orders close Friday 5:00 PM MT, Sunday (Soul Food Sunday) orders close Saturday 6:00 PM MT</p>';
    html += linesHtml();
    if (state.lines.length) {
      html += '<div class="cart-totals"><div class="cart-total-row"><span>Total</span><b id="cart-total">' + money(total()) + '</b></div></div>';
      html += '<div id="checkout-area">';
      var menuProblem = cartMenuProblem();
      if (menuProblem) {
        html += '<p class="cart-error" id="cart-menu-problem">' + esc(menuProblem) + '</p>' + fallbackHtml("Need help?");
      } else if (state.config && state.config.open === false) {
        html += '<p class="cart-error">Online ordering is closed right now. ' + WEEKLY_CUTOFF_NOTE + '.</p>' +
          fallbackHtml("Need to order?");
      } else if (capacityPaused()) {
        html += '<p class="cart-error">Online ordering is unavailable right now. Please call ' + PHONE_DISPLAY + '.</p>' +
          fallbackHtml("Need to order?");
      } else if (everyDayUnavailable()) {
        html += checkoutFormHtml();
        html += '<p class="cart-error">' + esc(unavailableSummary()) + '</p>' +
          fallbackHtml("Need to order?");
      } else {
        html += checkoutFormHtml();
        html += '<div class="pay-buttons" id="pay-buttons"></div>';
        html += '<p class="cart-error" id="pay-error"' + (state.message ? "" : " hidden") + '>' + esc(state.message) + '</p>';
        html += '<div id="pay-fallback"></div>';
        if (state.configError || (state.config && !state.config.available)) {
          html += fallbackHtml("Checkout isn't available right now.");
        } else {
          html += '<p class="cart-fallback">Call to order: <a href="' + esc(PHONE_TEL) + '">' + PHONE_DISPLAY + '</a></p>';
        }
      }
      html += '</div>';
    }
    body.innerHTML = html;
    state.buttonsRendered = false;
    bindForm();
    if (state.lines.length && !cartMenuProblem() && state.config && state.config.available && state.config.open !== false && !capacityPaused() && !everyDayUnavailable()) mountButtons();
  }

  function readForm() {
    var n = body.querySelector("#cust-name");
    if (!n) return;
    state.customer.name = n.value;
    state.customer.phone = body.querySelector("#cust-phone").value;
    state.customer.email = body.querySelector("#cust-email").value;
    var day = body.querySelector('input[name="pickupDay"]:checked');
    state.pickupDay = day ? day.value : "";
  }

  function bindForm() {
    ["#cust-name", "#cust-phone", "#cust-email"].forEach(function (sel) {
      var el = body.querySelector(sel);
      if (el) el.addEventListener("input", readForm);
    });
    Array.prototype.forEach.call(body.querySelectorAll('input[name="pickupDay"]'), function (el) {
      el.addEventListener("change", readForm);
    });
  }

  function validateLocal() {
    readForm();
    if (capacityPaused()) return "Online ordering is unavailable right now. Please call " + PHONE_DISPLAY + ".";
    if (!state.pickupDay) return "Please choose a pickup day: Friday, Saturday or Sunday.";
    if (menuBlock(state.pickupDay)) return menuBlock(state.pickupDay);
    if (isClosed(state.pickupDay)) return closedText(state.pickupDay);
    if (isSoldOut(state.pickupDay)) return soldOutText(state.pickupDay);
    if (state.customer.name.trim().length < 2) return "Please enter your name.";
    var digits = state.customer.phone.replace(/\D/g, "");
    if (digits.length < 10) return "Please enter a phone number we can reach you at.";
    var em = state.customer.email.trim();
    if (!em) return "Please enter your email so we can send your order confirmation.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return "That email address does not look right.";
    return "";
  }

  function showError(msg, withFallback) {
    state.message = msg || "";
    var el = body.querySelector("#pay-error");
    if (el) { el.textContent = state.message; el.hidden = !state.message; }
    var fb = body.querySelector("#pay-fallback");
    if (fb) fb.innerHTML = withFallback ? fallbackHtml("Having trouble checking out?") : "";
  }

  function payload() {
    return {
      items: state.lines.map(function (l) { return { id: l.id, qty: l.qty, choices: l.choices || {} }; }),
      pickupDay: state.pickupDay,
      customer: { name: state.customer.name, phone: state.customer.phone, email: state.customer.email }
    };
  }

  function loadSdk() {
    if (state.sdkPromise) return state.sdkPromise;
    state.sdkPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://www.paypal.com/sdk/js?client-id=" + encodeURIComponent(state.config.clientId) +
        "&currency=USD&intent=capture&components=buttons&enable-funding=card&disable-funding=paylater";
      s.onload = function () { window.paypal && window.paypal.Buttons ? resolve(window.paypal) : reject(new Error("sdk")); };
      s.onerror = function () { reject(new Error("sdk load")); };
      document.head.appendChild(s);
      setTimeout(function () { if (!(window.paypal && window.paypal.Buttons)) reject(new Error("sdk timeout")); }, 15000);
    });
    return state.sdkPromise;
  }

  function mountButtons() {
    var box = body.querySelector("#pay-buttons");
    if (!box) return;
    loadSdk().then(function (paypal) {
      box = body.querySelector("#pay-buttons");
      if (!box || state.buttonsRendered) return;
      state.buttonsRendered = true;
      box.innerHTML = "";
      paypal.Buttons({
        style: { layout: "vertical", shape: "rect", label: "checkout" },
        onClick: function (data, actions) {
          var err = validateLocal();
          if (err) { showError(err); return actions.reject(); }
          showError("");
          return actions.resolve();
        },
        createOrder: function () {
          return fetch("/api/checkout/create-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload())
          }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) {
              if (!r.ok || !d.id) {
                var e = new Error(d.message || "Checkout could not start.");
                e.userMessage = d.message;
                e.status = r.status;
                throw e;
              }
              var t = body.querySelector("#cart-total");
              if (t && d.total) t.textContent = "$" + d.total;
              return d.id;
            });
          });
        },
        onApprove: function (data) {
          return fetch("/api/checkout/capture-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: data.orderID })
          }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) {
              if (!r.ok) {
                var e = new Error(d.message || "Payment not completed.");
                e.userMessage = d.message;
                throw e;
              }
              state.confirmation = d;
              state.lines = [];
              save();
              updateCount();
              state.view = "confirm";
              renderConfirm();
            });
          });
        },
        onCancel: function () { showError("Checkout was cancelled. Your cart is saved."); },
        onError: function (err) {
          showError((err && err.userMessage) || "Checkout had a problem. Your cart is saved.", true);
        }
      }).render(box).catch(function () {
        showError("Checkout could not load.", true);
      });
    }).catch(function () {
      showError("Checkout could not load.", true);
    });
  }

  function renderConfirm() {
    var d = state.confirmation || {};
    var items = (d.items || []).map(function (i) {
      return '<li>' + esc(i.qty) + ' × ' + esc(i.name) + (i.choices ? '<br><small>' + esc(i.choices) + '</small>' : "") + '</li>';
    }).join("");
    body.innerHTML = '<div class="cart-confirm"><h3>Thank you, your order is in!</h3>' +
      '<p>Order ID</p><p class="order-id" id="confirm-order-id">' + esc(d.id) + '</p>' +
      (d.pickup ? '<p>' + esc(d.pickup) + '</p>' : "") +
      (items ? '<ul>' + items + '</ul>' : "") +
      (d.total ? '<p>Paid: <b>$' + esc(d.total) + '</b></p>' : "") +
      '<p>Pickup is Friday, Saturday or Sunday, 3:00–5:00 PM, at 900 Valencia Dr SE, Albuquerque. Questions? Call to order: <a href="tel:+15058959558">(505) 895-9558</a>.</p>' +
      '<button type="button" class="btn" id="confirm-done" style="border:0;cursor:pointer">Done</button></div>';
    var done = body.querySelector("#confirm-done");
    if (done) done.addEventListener("click", function () { state.confirmation = null; state.view = "cart"; closeCart(); });
  }

  /* ---------- events ---------- */
  document.addEventListener("click", function (ev) {
    var add = ev.target.closest && ev.target.closest("[data-add]");
    if (add) {
      ev.preventDefault();
      state.confirmation = null;
      openChoices(add.getAttribute("data-add"));
      return;
    }
    if (ev.target.closest && ev.target.closest("[data-modal-close]")) { closeModal(); return; }
    if (ev.target === modal) { closeModal(); return; }
    var lineEl = ev.target.closest && ev.target.closest(".cart-line");
    if (!lineEl) return;
    var key = lineEl.getAttribute("data-key");
    var line = null;
    state.lines.forEach(function (l) { if (l.key === key) line = l; });
    if (!line) return;
    if (ev.target.closest("[data-inc]")) line.qty = Math.min(50, line.qty + 1);
    else if (ev.target.closest("[data-dec]")) line.qty -= 1;
    else if (ev.target.closest("[data-remove]")) line.qty = 0;
    else if (ev.target.closest("[data-edit]")) { readForm(); openChoices(line.id, key); return; }
    else return;
    if (line.qty <= 0) state.lines = state.lines.filter(function (l) { return l !== line; });
    readForm();
    save();
    updateCount();
    render();
  });
  fab.addEventListener("click", openCart);
  closeBtn.addEventListener("click", closeCart);
  overlay.addEventListener("click", closeCart);
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    if (!modal.hidden) closeModal();
    else if (!drawer.hidden) closeCart();
  });

  function fitViewport() {
    var vv = window.visualViewport;
    var w = vv ? vv.width : window.innerWidth;
    var h = vv ? vv.height : window.innerHeight;
    var root = document.documentElement.style;
    root.setProperty("--vvw", Math.round(w) + "px");
    root.setProperty("--vvh", Math.round(h) + "px");
  }
  fitViewport();
  window.addEventListener("resize", fitViewport);
  window.addEventListener("orientationchange", fitViewport);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitViewport);
    window.visualViewport.addEventListener("scroll", fitViewport);
  }

  updateCount();
  loadConfig();
})();
