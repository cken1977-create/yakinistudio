/* Paradise Catering ABQ top nav, catering background crossfade, and hands gallery video. */
(function () {
  "use strict";
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var nav = document.getElementById("topnav");
  var toggle = document.getElementById("topnav-toggle");
  var menu = document.getElementById("topnav-menu");
  if (nav && toggle && menu) {
    var setOpen = function (open) {
      nav.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    };
    toggle.addEventListener("click", function () { setOpen(!nav.classList.contains("open")); });
    menu.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("a, button")) setOpen(false);
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
    document.addEventListener("click", function (e) {
      if (nav.classList.contains("open") && !nav.contains(e.target)) setOpen(false);
    });
  }
  var navCart = document.getElementById("topnav-cart");
  if (navCart) {
    var sync = function () {
      var c = document.getElementById("cart-count");
      var n = document.getElementById("topnav-cart-count");
      if (c && n) n.textContent = c.textContent;
    };
    navCart.addEventListener("click", function () {
      var fab = document.getElementById("cart-fab");
      if (fab) fab.click();
    });
    var c = document.getElementById("cart-count");
    if (c && "MutationObserver" in window) new MutationObserver(sync).observe(c, { childList: true, characterData: true, subtree: true });
    sync();
  }

  var slides = document.querySelectorAll(".catering-bg .cb-slide");
  if (slides.length > 1 && !reduce) {
    var i = 0;
    setInterval(function () {
      slides[i].classList.remove("on");
      i = (i + 1) % slides.length;
      slides[i].classList.add("on");
    }, 6000);
  }

  var vids = document.querySelectorAll(".hands-video video");
  if (vids.length && !reduce && !("connection" in navigator && navigator.connection && navigator.connection.saveData)) {
    vids.forEach(function (vid) {
      vid.muted = true;
      if ("IntersectionObserver" in window) {
        new IntersectionObserver(function (entries) {
          if (entries[0].isIntersecting) { var p = vid.play(); if (p && p.catch) p.catch(function () {}); }
          else vid.pause();
        }, { threshold: 0.2 }).observe(vid);
      }
    });
  }
})();
