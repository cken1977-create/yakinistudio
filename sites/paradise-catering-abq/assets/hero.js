(function () {
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var phone = window.matchMedia("(max-width: 899px)").matches;
  var canvas = document.getElementById("embers");
  var stage = document.querySelector(".layer-back");

  function showSections() {
    var sections = document.querySelectorAll("main > section:not(.hero), .bar, .card");
    if (reduce || !("IntersectionObserver" in window)) {
      for (var i = 0; i < sections.length; i++) sections[i].classList.add("shown");
      return;
    }
    var watch = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          entries[i].target.classList.add("shown");
          watch.unobserve(entries[i].target);
        }
      }
    }, { threshold: 0.08 });
    for (var j = 0; j < sections.length; j++) watch.observe(sections[j]);
  }

  function smoothScroll() {
    if (reduce || phone) return;
    var target = window.scrollY;
    var current = window.scrollY;
    var max = function () {
      return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    };
    var ticking = false;
    function tick() {
      current += (target - current) * 0.12;
      if (Math.abs(target - current) < 0.4) {
        current = target;
        ticking = false;
      }
      window.scrollTo(0, current);
      if (ticking) requestAnimationFrame(tick);
    }
    function go() {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(tick);
      }
    }
    window.addEventListener("wheel", function (event) {
      event.preventDefault();
      target = Math.max(0, Math.min(max(), target + event.deltaY));
      go();
    }, { passive: false });
    document.addEventListener("click", function (event) {
      var link = event.target.closest && event.target.closest("a[href^='#']");
      if (!link) return;
      var id = link.getAttribute("href").slice(1);
      var el = document.getElementById(id);
      if (!el) return;
      event.preventDefault();
      target = Math.max(0, Math.min(max(), el.getBoundingClientRect().top + window.scrollY - 12));
      go();
    });
  }

  function initVideo() {
    var video = document.querySelector(".hero-video");
    if (!video) return;
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    var saver = !!(conn && conn.saveData);
    if (reduce || saver) {
      document.documentElement.classList.add("still");
      video.remove();
      return;
    }
    video.muted = true;
    video.defaultMuted = true;
    var kinds = [["data-mp4", "video/mp4"], ["data-webm", "video/webm"]];
    for (var k = 0; k < kinds.length; k++) {
      var url = video.getAttribute(kinds[k][0]);
      if (!url) continue;
      var src = document.createElement("source");
      src.src = url;
      src.type = kinds[k][1];
      video.appendChild(src);
    }
    video.load();
    var go = video.play();
    if (go && go.catch) go.catch(function () {});
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        var on = entries[0].isIntersecting;
        if (on) {
          var p = video.play();
          if (p && p.catch) p.catch(function () {});
        } else {
          video.pause();
        }
      }, { threshold: 0.05 }).observe(video);
    }
  }

  function initMagnet() {
    if (reduce || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    var btn = document.querySelector(".hero .btn");
    if (!btn) return;
    var offX = 0;
    var offY = 0;
    window.addEventListener("pointermove", function (event) {
      var r = btn.getBoundingClientRect();
      var cx = r.left + r.width / 2 - offX;
      var cy = r.top + r.height / 2 - offY;
      var dx = event.clientX - cx;
      var dy = event.clientY - cy;
      var reach = Math.max(r.width, 240) * 0.75;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < reach) {
        var pull = 1 - dist / reach;
        offX = Math.max(-18, Math.min(18, dx * 0.3 * (0.4 + pull)));
        offY = Math.max(-10, Math.min(10, dy * 0.4 * (0.4 + pull)));
      } else {
        offX = 0;
        offY = 0;
      }
      btn.style.setProperty("--mx", offX.toFixed(1) + "px");
      btn.style.setProperty("--my", offY.toFixed(1) + "px");
    }, { passive: true });
  }

  initVideo();
  initMagnet();

  if (!reduce) document.documentElement.classList.add("motion");
  showSections();
  smoothScroll();

  if (!canvas || !stage) return;
  var gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false });
  if (!gl) {
    canvas.remove();
    return;
  }

  var count = phone ? 110 : 320;
  var dprCap = phone ? 1.25 : 1.6;
  var vs = [
    "precision mediump float;",
    "attribute float aX;",
    "attribute float aPhase;",
    "attribute float aHue;",
    "attribute float aDepth;",
    "uniform float uTime;",
    "uniform float uScroll;",
    "uniform vec2 uMouse;",
    "uniform float uSize;",
    "varying float vHue;",
    "varying float vLife;",
    "varying float vDepth;",
    "varying float vX;",
    "void main(){",
    "float speed = mix(0.016, 0.12, aDepth);",
    "float life = fract(aPhase + uTime * speed + uScroll * mix(0.12, 0.9, aDepth));",
    "float sway = sin(uTime * (0.45 + aDepth * 1.4) + aPhase * 6.28318) * mix(0.006, 0.034, aDepth);",
    "float x = aX + sway + uMouse.x * mix(0.02, 0.09, aDepth);",
    "float y = life * 2.0 - 1.0 - uScroll * mix(0.08, 0.7, aDepth) + uMouse.y * 0.05;",
    "y = mod(y + 3.0, 2.0) - 1.0;",
    "gl_Position = vec4(x * 2.0 - 1.0, y, 0.0, 1.0);",
    "gl_PointSize = mix(1.1, 8.0, aDepth) * uSize * (0.55 + life * 0.7);",
    "vHue = aHue; vLife = life; vDepth = aDepth; vX = x;",
    "}",
  ].join("\n");
  var fs = [
    "precision mediump float;",
    "varying float vHue;",
    "varying float vLife;",
    "varying float vDepth;",
    "varying float vX;",
    "uniform float uPanelX;",
    "uniform float uTime;",
    "void main(){",
    "vec2 p = gl_PointCoord * 2.0 - 1.0;",
    "float stretch = vHue > 0.82 ? 0.42 : 1.0;",
    "p.y *= stretch;",
    "float d = dot(p, p);",
    "if (d > 1.0) discard;",
    "float halo = pow(smoothstep(1.0, 0.0, d), mix(1.55, 0.55, vDepth));",
    "float core = smoothstep(0.35, 0.0, d);",
    "float flick = 0.62 + 0.38 * sin(uTime * (3.5 + vDepth * 8.0) + vLife * 24.0);",
    "vec3 gold = vec3(0.976, 0.89, 0.62);",
    "vec3 ember = vec3(0.92, 0.38, 0.14);",
    "vec3 color = mix(gold, ember, vHue) * flick;",
    "float near = smoothstep(0.34, 0.0, abs(vX - uPanelX));",
    "color *= 1.0 + near * 0.9;",
    "float fade = smoothstep(0.0, 0.06, vLife) * smoothstep(1.0, 0.78, vLife);",
    "gl_FragColor = vec4(color, (halo * 0.72 + core) * fade * (1.0 + near * 0.6));",
    "}",
  ].join("\n");

  function shader(type, source) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    return sh;
  }
  var program = gl.createProgram();
  var vert = shader(gl.VERTEX_SHADER, vs);
  var frag = shader(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    canvas.remove();
    return;
  }
  gl.useProgram(program);

  var data = new Float32Array(count * 4);
  for (var i = 0; i < count; i++) {
    var depth = Math.pow(Math.random(), 0.72);
    data[i * 4] = Math.random();
    data[i * 4 + 1] = Math.random();
    data[i * 4 + 2] = Math.random() > 0.86 ? 1 : Math.random() * 0.4;
    data[i * 4 + 3] = depth;
  }
  var buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  function bind(name, offset) {
    var loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 1, gl.FLOAT, false, 16, offset);
  }
  bind("aX", 0);
  bind("aPhase", 4);
  bind("aHue", 8);
  bind("aDepth", 12);

  var uTime = gl.getUniformLocation(program, "uTime");
  var uScroll = gl.getUniformLocation(program, "uScroll");
  var uMouse = gl.getUniformLocation(program, "uMouse");
  var uSize = gl.getUniformLocation(program, "uSize");
  var uPanelX = gl.getUniformLocation(program, "uPanelX");
  var heroEl = document.querySelector(".hero");
  var heroOn = true;
  if (heroEl && "IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      heroOn = entries[0].isIntersecting;
    }, { threshold: 0 }).observe(heroEl);
  }
  var back = document.querySelector(".layer-back");
  var plate = document.querySelector(".hero-media");
  var front = document.querySelector(".layer-front");
  var tilt = phone ? 0 : 1;
  var mouseX = 0;
  var mouseY = 0;
  var smoothX = 0;
  var smoothY = 0;
  var scroll = 0;
  var start = 0;

  function resize() {
    var rect = stage.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    var w = Math.max(1, Math.floor(rect.width * dpr));
    var h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function place(el, x, y) {
    if (el) el.style.transform = "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0)";
  }

  function frame(now) {
    if (!start) start = now;
    var t = reduce ? 1.2 : (now - start) / 1000;
    if (!heroOn && !reduce) {
      requestAnimationFrame(frame);
      return;
    }
    smoothX += (mouseX - smoothX) * 0.08;
    smoothY += (mouseY - smoothY) * 0.08;
    resize();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uTime, t);
    if (plate && !phone) {
      var pr = plate.getBoundingClientRect();
      var sr = stage.getBoundingClientRect();
      gl.uniform1f(uPanelX, (pr.left + pr.width / 2 - sr.left) / Math.max(1, sr.width));
    } else {
      gl.uniform1f(uPanelX, 5.0);
    }
    gl.uniform1f(uScroll, scroll);
    gl.uniform2f(uMouse, smoothX, smoothY);
    gl.uniform1f(uSize, (phone ? 1.05 : 1.45) * Math.min(window.devicePixelRatio || 1, dprCap));
    gl.drawArrays(gl.POINTS, 0, count);
    var sink = scroll * (phone ? 18 : 36);
    place(back, -smoothX * 10, smoothY * 6 + sink * 0.35);
    if (plate && !phone) {
      var rx = (-smoothY * 5 * tilt).toFixed(2);
      var ry = (smoothX * 7 * tilt).toFixed(2);
      plate.style.transform = "translate3d(" + (smoothX * 8).toFixed(2) + "px," + (-sink * 0.55).toFixed(2) + "px,0) rotateX(" + rx + "deg) rotateY(" + ry + "deg)";
    }
    if (!phone) place(front, smoothX * 8, -sink * 1.15);
    if (!reduce) requestAnimationFrame(frame);
  }

  document.documentElement.classList.add("embers-live");
  if (!reduce) {
    window.addEventListener("pointermove", function (event) {
      mouseX = (event.clientX / (window.innerWidth || 1)) * 2 - 1;
      mouseY = (event.clientY / (window.innerHeight || 1)) * 2 - 1;
    }, { passive: true });
    window.addEventListener("scroll", function () {
      scroll = Math.min(window.scrollY / (window.innerHeight || 1), 1.6);
    }, { passive: true });
  }
  requestAnimationFrame(frame);
})();
