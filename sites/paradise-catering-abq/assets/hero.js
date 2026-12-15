(function () {
  var canvas = document.getElementById("embers");
  var stage = document.querySelector(".hero-stage");
  if (!canvas || !stage) return;

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var phone = window.matchMedia("(max-width: 700px)").matches;
  var gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
  });
  if (!gl) {
    canvas.remove();
    return;
  }

  var count = phone ? 64 : 150;
  var dprCap = phone ? 1.25 : 1.75;
  var vs = [
    "attribute float aX;",
    "attribute float aPhase;",
    "attribute float aHue;",
    "uniform float uTime;",
    "uniform float uScroll;",
    "uniform vec2 uMouse;",
    "uniform float uSize;",
    "varying float vHue;",
    "varying float vLife;",
    "void main(){",
    "float speed = 0.035 + aPhase * 0.05;",
    "float life = fract(aPhase + uTime * speed + uScroll * 0.22);",
    "float sway = sin(uTime * 0.35 + aPhase * 6.28318) * 0.018;",
    "float x = aX + sway + uMouse.x * (0.02 + life * 0.04);",
    "float y = life * 2.0 - 1.0 + uMouse.y * 0.03;",
    "gl_Position = vec4(x * 2.0 - 1.0, y, 0.0, 1.0);",
    "gl_PointSize = (1.6 + aHue * 3.4 + life * 2.2) * uSize;",
    "vHue = aHue;",
    "vLife = life;",
    "}",
  ].join("\n");
  var fs = [
    "precision mediump float;",
    "varying float vHue;",
    "varying float vLife;",
    "void main(){",
    "vec2 p = gl_PointCoord * 2.0 - 1.0;",
    "float d = dot(p, p);",
    "if (d > 1.0) discard;",
    "float glow = smoothstep(1.0, 0.15, d);",
    "vec3 gold = vec3(0.953, 0.851, 0.545);",
    "vec3 ember = vec3(0.878, 0.42, 0.18);",
    "vec3 color = mix(gold, ember, vHue);",
    "float fade = smoothstep(0.0, 0.08, vLife) * smoothstep(1.0, 0.82, vLife);",
    "gl_FragColor = vec4(color, glow * fade);",
    "}",
  ].join("\n");

  function shader(type, source) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    return sh;
  }
  var program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vs));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    canvas.remove();
    return;
  }
  gl.useProgram(program);

  var data = new Float32Array(count * 3);
  for (var i = 0; i < count; i++) {
    data[i * 3] = Math.random();
    data[i * 3 + 1] = Math.random();
    data[i * 3 + 2] = Math.random() > 0.72 ? 1 : Math.random() * 0.35;
  }
  var buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  var stride = 12;
  function bind(name, offset) {
    var loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 1, gl.FLOAT, false, stride, offset);
  }
  bind("aX", 0);
  bind("aPhase", 4);
  bind("aHue", 8);

  var uTime = gl.getUniformLocation(program, "uTime");
  var uScroll = gl.getUniformLocation(program, "uScroll");
  var uMouse = gl.getUniformLocation(program, "uMouse");
  var uSize = gl.getUniformLocation(program, "uSize");
  var ridge = document.querySelector(".ridge");
  var city = document.querySelector(".city");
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

  function frame(now) {
    if (!start) start = now;
    var t = reduce ? 0 : (now - start) / 1000;
    smoothX += (mouseX - smoothX) * 0.06;
    smoothY += (mouseY - smoothY) * 0.06;
    resize();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uTime, t);
    gl.uniform1f(uScroll, scroll);
    gl.uniform2f(uMouse, smoothX, smoothY);
    gl.uniform1f(uSize, (phone ? 1 : 1.35) * Math.min(window.devicePixelRatio || 1, dprCap));
    gl.drawArrays(gl.POINTS, 0, count);
    if (ridge) {
      ridge.style.transform = "translate3d(" + (-smoothX * 14) + "px," + (smoothY * 8 + scroll * 18) + "px,0)";
    }
    if (city) {
      city.style.transform = "translate3d(" + (-smoothX * 26) + "px," + (smoothY * 12 + scroll * 8) + "px,0)";
    }
    if (!reduce) requestAnimationFrame(frame);
  }

  document.documentElement.classList.add("embers-live");
  if (!reduce) {
    window.addEventListener("pointermove", function (event) {
      var w = window.innerWidth || 1;
      var h = window.innerHeight || 1;
      mouseX = (event.clientX / w) * 2 - 1;
      mouseY = (event.clientY / h) * 2 - 1;
    }, { passive: true });
    window.addEventListener("scroll", function () {
      var height = window.innerHeight || 1;
      scroll = Math.min(window.scrollY / height, 1.4);
    }, { passive: true });
  }
  requestAnimationFrame(frame);
})();
