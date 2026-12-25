/* NDLPro Cam for Android — realtime 3D LUT film camera (WebGL). (c) 2026 Nguyễn Đức Lương */
(function () {
  "use strict";
  var TIER = window.NDL_TIER === "lite" ? "lite" : "pro";
  var IS_PRO = TIER === "pro";
  var CFG = IS_PRO
    ? { prevW: 1920, prevH: 1080, photoMax: 4096, fps: 30, vbps: 12000000, label: "PRO • Android 10+" }
    : { prevW: 1280, prevH: 720, photoMax: 2048, fps: 30, vbps: 5000000, label: "LITE • Android 7+" };

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $("view"), video = $("src");
  var LS_KEY = "ndlcam_state_v1", LS_CUBES = "ndlcam_cubes_v1";

  var state = {
    lut: "kodak-portra-400", intensity: 100, exposure: 0, temp: 0, contrast: 0, sat: 0, vignette: 0, grain: 0, bloom: 0,
    facing: "environment", ratio: "4:3", frame: "none", timer: 0, grid: false, mode: "photo", zoom: 1,
  };
  try { Object.assign(state, JSON.parse(localStorage.getItem(LS_KEY) || "{}")); } catch (e) {}
  if (!IS_PRO) { state.grain = 0; state.bloom = 0; }
  function persist() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }

  var customCubes = [];
  try { customCubes = JSON.parse(localStorage.getItem(LS_CUBES) || "[]"); } catch (e) { customCubes = []; }

  // ---------------- UI helpers ----------------
  var toastTimer = 0;
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("show"); }, 1800);
  }
  $("tierBadge").textContent = CFG.label;
  if (!IS_PRO) document.querySelectorAll(".pro-only").forEach(function (el) { el.style.display = "none"; });

  // ---------------- WebGL renderer ----------------
  var gl = canvas.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: false, premultipliedAlpha: false });
  if (!gl) { $("permMsg").textContent = "Máy không hỗ trợ WebGL — vui lòng cập nhật Android System WebView / Chrome."; $("permBox").classList.remove("hidden"); return; }

  var VS = "attribute vec2 p; varying vec2 v; void main(){ v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }";
  var FS = [
    "precision mediump float;",
    IS_PRO ? "#define PRO 1" : "",
    "varying vec2 v;",
    "uniform sampler2D uSrc; uniform sampler2D uLut;",
    "uniform float uSize, uInt, uExp, uTemp, uCon, uSat, uVig, uGrain, uBloom, uTime, uMirror, uFlipY;",
    "uniform vec2 uScale, uOff, uTexel;",
    "vec3 lut(vec3 c){ c = clamp(c, 0.0, 1.0); float s = uSize; float b = c.b * (s - 1.0); float b0 = floor(b); float b1 = min(b0 + 1.0, s - 1.0); float f = b - b0;",
    "  float x = c.r * (s - 1.0) + 0.5; float y = (c.g * (s - 1.0) + 0.5) / s;",
    "  vec3 a = texture2D(uLut, vec2((b0 * s + x) / (s * s), y)).rgb; vec3 d = texture2D(uLut, vec2((b1 * s + x) / (s * s), y)).rgb; return mix(a, d, f); }",
    "float hash(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }",
    "void main(){",
    "  vec2 uv = v; if (uFlipY > 0.5) uv.y = 1.0 - uv.y; if (uMirror > 0.5) uv.x = 1.0 - uv.x;",
    "  uv = uOff + uv * uScale;",
    "  vec3 c = texture2D(uSrc, uv).rgb;",
    "  c *= exp2(uExp);",
    "  c += vec3(uTemp * 0.07, uTemp * 0.01, -uTemp * 0.07);",
    "  c = mix(c, lut(c), uInt);",
    "  c = (c - 0.5) * (1.0 + uCon) + 0.5;",
    "  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, 1.0 + uSat);",
    "#ifdef PRO",
    "  if (uBloom > 0.001) { vec3 h = vec3(0.0); vec2 r = uTexel * 9.0;",
    "    h += texture2D(uSrc, uv + vec2(r.x, 0.0)).rgb; h += texture2D(uSrc, uv - vec2(r.x, 0.0)).rgb;",
    "    h += texture2D(uSrc, uv + vec2(0.0, r.y)).rgb; h += texture2D(uSrc, uv - vec2(0.0, r.y)).rgb;",
    "    h *= 0.25; float hl = max(0.0, dot(h, vec3(0.333)) - 0.62) * 2.6; c += vec3(1.0, 0.45, 0.28) * hl * uBloom * 0.55; }",
    "  if (uGrain > 0.001) { float n = hash(v * 731.0) - 0.5; c += n * uGrain * 0.16 * (1.0 - l * 0.5); }",
    "#endif",
    "  if (uVig > 0.001) { vec2 d = v - 0.5; c *= 1.0 - smoothstep(0.25, 0.85, length(d) * 1.25) * uVig; }",
    "  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);",
    "}",
  ].join("\n");

  function sh(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  var prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var aP = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(aP);
  gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
  var U = {};
  ["uSrc", "uLut", "uSize", "uInt", "uExp", "uTemp", "uCon", "uSat", "uVig", "uGrain", "uBloom", "uTime", "uMirror", "uFlipY", "uScale", "uOff", "uTexel"].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });

  function mkTex() {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  var srcTex = mkTex(), lutTex = mkTex(), lutSize = 17;
  gl.uniform1i(U.uSrc, 0); gl.uniform1i(U.uLut, 1);

  function findCustom(id) { for (var i = 0; i < customCubes.length; i++) if (customCubes[i].id === id) return customCubes[i]; return null; }
  function uploadLut(id) {
    var data;
    var cc = findCustom(id);
    try {
      data = cc ? LUTEngine.parseCubeLUT(cc.text) : LUTEngine.getBuiltinLUT(id);
    } catch (e) { data = LUTEngine.IDENTITY_LUT; }
    lutSize = data.size;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, data.size * data.size, data.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data.data);
    gl.activeTexture(gl.TEXTURE0);
  }

  // crop math: returns uv scale/offset to center-crop a srcW x srcH source to aspect `aspect` (w/h), plus digital zoom
  function cropFor(srcW, srcH, aspect, zoom) {
    var sa = srcW / srcH, sx = 1, sy = 1;
    if (aspect > sa) sy = sa / aspect; else sx = aspect / sa;
    sx /= zoom; sy /= zoom;
    return { sx: sx, sy: sy, ox: (1 - sx) / 2, oy: (1 - sy) / 2 };
  }
  function targetAspect(srcW, srcH) {
    var portrait = srcH > srcW;
    var r = state.ratio === "16:9" ? 16 / 9 : state.ratio === "1:1" ? 1 : state.ratio === "FULL" ? (srcW / srcH) : 4 / 3;
    if (state.ratio === "FULL") return r;
    return portrait ? 1 / r : r;
  }

  var digitalZoom = 1;
  function setUniforms(srcW, srcH, outW, outH, mirror, time) {
    var cr = cropFor(srcW, srcH, outW / outH, digitalZoom);
    gl.uniform2f(U.uScale, cr.sx, cr.sy);
    gl.uniform2f(U.uOff, cr.ox, cr.oy);
    gl.uniform2f(U.uTexel, 1 / srcW, 1 / srcH);
    gl.uniform1f(U.uSize, lutSize);
    gl.uniform1f(U.uInt, state.intensity / 100);
    gl.uniform1f(U.uExp, state.exposure / 10);
    gl.uniform1f(U.uTemp, state.temp / 100);
    gl.uniform1f(U.uCon, state.contrast / 100);
    gl.uniform1f(U.uSat, state.sat / 100);
    gl.uniform1f(U.uVig, state.vignette / 100);
    gl.uniform1f(U.uGrain, IS_PRO ? state.grain / 100 : 0);
    gl.uniform1f(U.uBloom, IS_PRO ? state.bloom / 100 : 0);
    gl.uniform1f(U.uTime, time % 1000);
    gl.uniform1f(U.uMirror, mirror ? 1 : 0);
    gl.uniform1f(U.uFlipY, 1);
  }

  // ---------------- Camera ----------------
  var stream = null, track = null, caps = {}, running = false, rafId = 0, imageCapture = null;
  function stopCamera() {
    running = false; cancelAnimationFrame(rafId);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; track = null; imageCapture = null;
  }
  function startCamera() {
    stopCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("permMsg").textContent = "Thiết bị không hỗ trợ Camera trong ứng dụng. Hãy cập nhật Android System WebView.";
      $("permBox").classList.remove("hidden");
      return Promise.resolve();
    }
    var c = { audio: false, video: { facingMode: { ideal: state.facing }, width: { ideal: CFG.prevW }, height: { ideal: CFG.prevH }, frameRate: { ideal: CFG.fps } } };
    return navigator.mediaDevices.getUserMedia(c).then(function (s) {
      stream = s; track = s.getVideoTracks()[0];
      try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch (e) { caps = {}; }
      try { imageCapture = window.ImageCapture ? new ImageCapture(track) : null; } catch (e) { imageCapture = null; }
      video.srcObject = s;
      $("permBox").classList.add("hidden");
      $("btnTorch").style.opacity = caps.torch ? "1" : ".35";
      return video.play().catch(function () {}).then(function () { running = true; applyZoom(state.zoom); loop(); });
    }).catch(function (e) {
      $("permMsg").textContent = "Không mở được Camera (" + (e && e.name ? e.name : "lỗi") + "). Hãy cấp quyền Camera cho NDLPro Cam rồi bấm thử lại.";
      $("permBox").classList.remove("hidden");
    });
  }

  function loop(t) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (video.readyState < 2 || !video.videoWidth) return;
    var vw = video.videoWidth, vh = video.videoHeight;
    var a = targetAspect(vw, vh);
    var maxW = Math.min(vw, Math.round(vh * a));
    var outW = maxW, outH = Math.round(maxW / a);
    if (canvas.width !== outW || canvas.height !== outH) { canvas.width = outW; canvas.height = outH; }
    gl.viewport(0, 0, outW, outH);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video); } catch (e) { return; }
    setUniforms(vw, vh, outW, outH, state.facing === "user", (t || 0) / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function applyZoom(z) {
    state.zoom = z; persist();
    document.querySelectorAll("#zoomRow button").forEach(function (b) { b.classList.toggle("active", Number(b.dataset.z) === Math.round(z)); });
    if (track && caps.zoom && caps.zoom.max > 1) {
      var nz = Math.max(caps.zoom.min || 1, Math.min(caps.zoom.max, z));
      digitalZoom = z / nz;
      track.applyConstraints({ advanced: [{ zoom: nz }] }).catch(function () { digitalZoom = z; });
    } else {
      digitalZoom = z;
    }
  }

  // ---------------- Capture ----------------
  function renderStillToCanvas(source, sw, sh) {
    // Render a full-resolution still (ImageBitmap/Image/Video) through the same grading pipeline.
    var a = targetAspect(sw, sh);
    var w = Math.min(sw, Math.round(sh * a)), h = Math.round(w / a);
    var scale = Math.min(1, CFG.photoMax / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);
    var maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    var srcSrc = source, ssw = sw, ssh = sh;
    if (Math.max(sw, sh) > maxTex) {
      var k = maxTex / Math.max(sw, sh), tmp = document.createElement("canvas");
      tmp.width = Math.round(sw * k); tmp.height = Math.round(sh * k);
      tmp.getContext("2d").drawImage(source, 0, 0, tmp.width, tmp.height);
      srcSrc = tmp; ssw = tmp.width; ssh = tmp.height;
    }
    var prevW = canvas.width, prevH = canvas.height;
    canvas.width = w; canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, srcSrc);
    setUniforms(ssw, ssh, w, h, state.facing === "user", performance.now() / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    var out = document.createElement("canvas"); out.width = w; out.height = h;
    out.getContext("2d").drawImage(canvas, 0, 0);
    canvas.width = prevW; canvas.height = prevH;
    return out;
  }

  function lutName() {
    var cc = findCustom(state.lut); if (cc) return cc.name;
    if (state.lut === "none") return "Gốc";
    var l = LUTEngine.BUILTIN_LUTS.find(function (x) { return x.id === state.lut; });
    return l ? l.name : "NDL";
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function stamp() { var d = new Date(); return d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate()) + "  " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }

  function applyFrame(img) {
    if (state.frame === "none") return img;
    var w = img.width, h = img.height, m = Math.round(Math.min(w, h) * 0.045);
    var dark = state.frame === "leicaB";
    var polaroid = state.frame === "polaroid";
    var bottom = polaroid ? Math.round(h * 0.2) : Math.round(Math.min(w, h) * 0.13);
    var c = document.createElement("canvas"); c.width = w + m * 2; c.height = h + m + bottom;
    var x = c.getContext("2d");
    x.fillStyle = dark ? "#0b0b0b" : (polaroid ? "#f6f3ea" : "#ffffff"); x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, m, m);
    var fs = Math.round(bottom * (polaroid ? 0.16 : 0.24));
    var cy = h + m + bottom / 2;
    x.textBaseline = "middle";
    x.fillStyle = dark ? "#f5f5f5" : "#111";
    x.font = "700 " + fs + "px system-ui, sans-serif";
    if (polaroid) {
      x.textAlign = "center"; x.fillText(lutName(), c.width / 2, cy - fs * 0.6);
      x.font = "400 " + Math.round(fs * 0.75) + "px system-ui, sans-serif"; x.fillStyle = "#666";
      x.fillText("NDLPro Cam  •  " + stamp(), c.width / 2, cy + fs * 0.7);
    } else {
      x.textAlign = "left"; x.fillText("NDLPro Cam", m, cy - fs * 0.55);
      x.font = "400 " + Math.round(fs * 0.7) + "px system-ui, sans-serif"; x.fillStyle = dark ? "#aaa" : "#666";
      x.fillText(lutName() + "  •  " + stamp(), m, cy + fs * 0.6);
      x.beginPath(); x.fillStyle = "#e11d2a"; x.arc(c.width - m - fs * 0.6, cy, fs * 0.55, 0, Math.PI * 2); x.fill();
      x.textAlign = "right"; x.fillStyle = dark ? "#f5f5f5" : "#111"; x.font = "600 " + Math.round(fs * 0.7) + "px system-ui, sans-serif";
      x.fillText(TIER.toUpperCase() + " • " + (state.zoom || 1) + "x", c.width - m - fs * 1.5, cy);
    }
    return c;
  }

  var lastUrl = "", lastIsVideo = false;
  function setThumb(url, isVideo, posterCanvas) {
    if (lastUrl) { try { URL.revokeObjectURL(lastUrl); } catch (e) {} }
    lastUrl = url; lastIsVideo = isVideo;
    $("thumbImg").src = posterCanvas ? posterCanvas.toDataURL("image/jpeg", 0.6) : url;
  }

  function saveBlob(blob, name) {
    if (window.NDLSaveBlob) return window.NDLSaveBlob(blob, name).catch(function (e) { toast(e.message); });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    return Promise.resolve();
  }

  function flash() { var f = document.createElement("div"); f.className = "flash"; document.getElementById("app").appendChild(f); setTimeout(function () { f.remove(); }, 300); }

  var busy = false;
  function takePhoto() {
    if (busy || !running) return;
    busy = true; flash();
    var p;
    if (imageCapture && imageCapture.takePhoto && state.facing !== "user") {
      p = imageCapture.takePhoto().then(function (blob) { return createImageBitmap(blob); }).then(function (bmp) {
        return renderStillToCanvas(bmp, bmp.width, bmp.height);
      }).catch(function () { return renderStillToCanvas(video, video.videoWidth, video.videoHeight); });
    } else {
      p = Promise.resolve(renderStillToCanvas(video, video.videoWidth, video.videoHeight));
    }
    p.then(function (graded) {
      var out = applyFrame(graded);
      return new Promise(function (res) { out.toBlob(function (b) { res({ b: b, c: out }); }, "image/jpeg", IS_PRO ? 0.95 : 0.9); });
    }).then(function (r) {
      var name = "NDLPro_" + Date.now() + ".jpg";
      setThumb(URL.createObjectURL(r.b), false);
      return saveBlob(r.b, name);
    }).catch(function (e) { toast("Lỗi chụp: " + (e && e.message ? e.message : e)); })
      .then(function () { busy = false; });
  }

  // ---------------- Video recording ----------------
  var recorder = null, recChunks = [], recStart = 0, recTimer = 0, audioStream = null;
  function pickMime() {
    var list = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    for (var i = 0; i < list.length; i++) if (window.MediaRecorder && MediaRecorder.isTypeSupported(list[i])) return list[i];
    return "";
  }
  function startRec() {
    if (!window.MediaRecorder || !canvas.captureStream) { toast("Máy chưa hỗ trợ quay video trong app"); return; }
    var vs = canvas.captureStream(CFG.fps);
    var go = function (aStream) {
      audioStream = aStream;
      var tracks = vs.getVideoTracks().concat(aStream ? aStream.getAudioTracks() : []);
      var ms = new MediaStream(tracks), mime = pickMime();
      try { recorder = new MediaRecorder(ms, mime ? { mimeType: mime, videoBitsPerSecond: CFG.vbps } : { videoBitsPerSecond: CFG.vbps }); }
      catch (e) { toast("Không khởi tạo được bộ quay"); return; }
      recChunks = [];
      recorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) recChunks.push(ev.data); };
      recorder.onstop = finishRec;
      recorder.start(1000);
      recStart = Date.now();
      $("recBadge").classList.remove("hidden");
      $("btnShutter").classList.add("recording");
      recTimer = setInterval(function () { var s = Math.floor((Date.now() - recStart) / 1000); $("recTime").textContent = pad2(Math.floor(s / 60)) + ":" + pad2(s % 60); }, 500);
    };
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }).then(go).catch(function () { toast("Quay không tiếng (chưa cấp quyền Micro)"); go(null); });
  }
  function stopRec() { if (recorder && recorder.state !== "inactive") recorder.stop(); }
  function finishRec() {
    clearInterval(recTimer);
    $("recBadge").classList.add("hidden");
    $("btnShutter").classList.remove("recording");
    if (audioStream) { audioStream.getTracks().forEach(function (t) { t.stop(); }); audioStream = null; }
    var mime = (recorder && recorder.mimeType) || "video/webm";
    var blob = new Blob(recChunks, { type: mime.split(";")[0] });
    recorder = null;
    var poster = document.createElement("canvas"); poster.width = 160; poster.height = Math.round(160 * canvas.height / Math.max(1, canvas.width));
    try { poster.getContext("2d").drawImage(canvas, 0, 0, poster.width, poster.height); } catch (e) {}
    setThumb(URL.createObjectURL(blob), true, poster);
    toast("Đang lưu video...");
    saveBlob(blob, "NDLPro_" + Date.now() + (mime.indexOf("mp4") >= 0 ? ".mp4" : ".webm"));
  }

  // ---------------- Shutter / timer ----------------
  function withTimer(fn) {
    if (!state.timer) return fn();
    var n = state.timer, el = $("countdown");
    el.textContent = n;
    var iv = setInterval(function () {
      n--; if (n <= 0) { clearInterval(iv); el.textContent = ""; fn(); } else el.textContent = n;
    }, 1000);
  }
  $("btnShutter").onclick = function () {
    if (state.mode === "photo") return withTimer(takePhoto);
    if (recorder) return stopRec();
    withTimer(startRec);
  };

  // ---------------- LUT strip ----------------
  function allLuts() {
    var list = [{ id: "none", name: "Gốc", accent: ["#888", "#333"] }];
    customCubes.forEach(function (c) { list.push({ id: c.id, name: c.name, accent: ["#22d3ee", "#6366f1"] }); });
    LUTEngine.BUILTIN_LUTS.forEach(function (l) { list.push({ id: l.id, name: l.name, accent: l.accent || ["#999", "#444"] }); });
    return list;
  }
  function renderStrip() {
    var el = $("lutStrip"); el.innerHTML = "";
    allLuts().forEach(function (l) {
      var d = document.createElement("button"); d.className = "lut" + (l.id === state.lut ? " active" : "");
      d.dataset.id = l.id;
      d.innerHTML = '<div class="sw" style="background:linear-gradient(135deg,' + l.accent[0] + "," + l.accent[1] + ')"></div><span></span>';
      d.querySelector("span").textContent = l.name;
      d.onclick = function () { selectLut(l.id); };
      el.appendChild(d);
    });
    var act = el.querySelector(".active"); if (act) act.scrollIntoView({ inline: "center", block: "nearest" });
  }
  function selectLut(id, silent) {
    state.lut = id; persist(); uploadLut(id);
    var activeBtn = null;
    document.querySelectorAll(".lut").forEach(function (b) {
      var on = b.dataset.id === id;
      b.classList.toggle("active", on);
      if (on) activeBtn = b;
    });
    if (activeBtn) { try { activeBtn.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }); } catch (e) {} }
    if (!silent) toast(lutName());
  }

  // ---------------- Controls ----------------
  var sliders = ["Intensity", "Exposure", "Temp", "Contrast", "Sat", "Vignette", "Grain", "Bloom"];
  function fmt(k, v) { return k === "Intensity" ? v + "%" : k === "Exposure" ? (v > 0 ? "+" : "") + (v / 10).toFixed(1) : (v > 0 ? "+" : "") + v; }
  function syncSliders() {
    sliders.forEach(function (k) { var key = k.charAt(0).toLowerCase() + k.slice(1); var s = $("s" + k); s.value = state[key]; $("v" + k).textContent = fmt(k, state[key]); });
  }
  sliders.forEach(function (k) {
    var key = k.charAt(0).toLowerCase() + k.slice(1);
    $("s" + k).addEventListener("input", function (e) { state[key] = Number(e.target.value); $("v" + k).textContent = fmt(k, state[key]); persist(); });
  });
  $("btnReset").onclick = function () { Object.assign(state, { intensity: 100, exposure: 0, temp: 0, contrast: 0, sat: 0, vignette: 0, grain: 0, bloom: 0 }); syncSliders(); persist(); };
  $("btnPro").onclick = function () { var p = $("proPanel"); p.classList.toggle("hidden"); this.classList.toggle("on", !p.classList.contains("hidden")); };
  $("btnImport").onclick = function () { $("cubeInput").click(); };

  // ---------------- AI Auto-Director ----------------
  var aiLastResult = null, aiActiveIdx = 0, aiRunSeq = 0, aiAutoInterval = 0, aiContinuous = false;
  function applyAiVariant(idx, silent) {
    if (!aiLastResult || !aiLastResult.variants || !aiLastResult.variants[idx]) return;
    aiActiveIdx = idx;
    var v = aiLastResult.variants[idx];
    state.intensity = v.intensity;
    state.exposure = v.exposure;
    state.temp = v.temp;
    state.contrast = v.contrast;
    state.sat = v.sat;
    state.vignette = v.vignette;
    state.grain = IS_PRO ? v.grain : 0;
    state.bloom = IS_PRO ? v.bloom : 0;
    selectLut(v.lut, true);
    syncSliders();
    persist();
    renderAiHud();
    if (!silent) toast("✨ " + v.lutName);
  }
  function renderAiHud() {
    if (!aiLastResult) return;
    $("aiHud").classList.remove("hidden");
    $("btnAiCam").classList.add("on");
    $("aiHudBadge").textContent = "✨ " + (aiLastResult.source === "cloud" ? aiLastResult.model : "AI 429 LUTs");
    $("aiHudScene").textContent = aiLastResult.scene || "Đã tối ưu cảnh";
    $("aiAutoToggle").classList.toggle("on", aiContinuous);
    var box = $("aiVariants");
    box.innerHTML = "";
    (aiLastResult.variants || []).forEach(function (v, idx) {
      var b = document.createElement("button");
      b.className = "ai-var-btn" + (idx === aiActiveIdx ? " active" : "");
      var st = document.createElement("strong"); st.textContent = v.label || ("Kiểu " + (idx + 1));
      var sm = document.createElement("small"); sm.textContent = v.lutName || v.lut;
      b.appendChild(st); b.appendChild(sm);
      b.onclick = function () { applyAiVariant(idx, false); };
      box.appendChild(b);
    });
  }
  function runAiDirector(useCloud, silent) {
    if (!window.NDLProCamAI) return toast("AI Engine chưa sẵn sàng");
    if (!running || video.readyState < 2 || !video.videoWidth) return toast("Chờ camera sẵn sàng...");
    var seq = ++aiRunSeq;
    $("btnAiCam").classList.add("loading");
    window.NDLProCamAI.optimizeFrame(video, {
      isPro: IS_PRO,
      useCloud: useCloud !== false,
      onInstant: function (instantRes) {
        if (seq !== aiRunSeq) return;
        aiLastResult = instantRes;
        applyAiVariant(0, silent);
      },
    }).then(function (finalRes) {
      if (seq !== aiRunSeq) return;
      $("btnAiCam").classList.remove("loading");
      if (finalRes && finalRes.source === "cloud") {
        aiLastResult = finalRes;
        applyAiVariant(0, silent);
        if (!silent) toast("✨ Vision AI (" + finalRes.model + "): " + finalRes.active.lutName);
      }
    }).catch(function () {
      if (seq === aiRunSeq) $("btnAiCam").classList.remove("loading");
    });
  }
  function stopAiContinuous() {
    aiContinuous = false;
    if (aiAutoInterval) { clearInterval(aiAutoInterval); aiAutoInterval = 0; }
    if ($("aiAutoToggle")) $("aiAutoToggle").classList.remove("on");
  }
  if ($("btnAiCam")) {
    $("btnAiCam").onclick = function () { runAiDirector(true, false); };
  }
  if ($("aiAutoToggle")) {
    $("aiAutoToggle").onclick = function () {
      if (aiContinuous) {
        stopAiContinuous();
        toast("Đã tắt AI tự động liên tục");
      } else {
        aiContinuous = true;
        $("aiAutoToggle").classList.add("on");
        toast("Bật AI tự thích nghi khung cảnh (3.5s)");
        runAiDirector(false, true);
        aiAutoInterval = setInterval(function () {
          if (running && !recorder && !busy) runAiDirector(false, true);
        }, 3500);
      }
    };
  }
  if ($("aiHudClose")) {
    $("aiHudClose").onclick = function () {
      stopAiContinuous();
      $("aiHud").classList.add("hidden");
      $("btnAiCam").classList.remove("on");
    };
  }

  $("cubeInput").onchange = function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    f.text().then(function (text) {
      var parsed = LUTEngine.parseCubeLUT(text);
      var id = "cube-" + Date.now();
      var name = (parsed.title || f.name.replace(/\.cube$/i, "")).slice(0, 24);
      customCubes.unshift({ id: id, name: name, text: text });
      customCubes = customCubes.slice(0, 12);
      try { localStorage.setItem(LS_CUBES, JSON.stringify(customCubes)); } catch (err) { toast("Bộ nhớ đầy — LUT chỉ dùng tạm"); }
      renderStrip(); selectLut(id);
    }).catch(function (err) { toast(err.message || "File .cube không hợp lệ"); });
    e.target.value = "";
  };

  function cycle(list, cur) { var i = list.indexOf(cur); return list[(i + 1) % list.length]; }
  function syncTop() {
    $("btnGrid").classList.toggle("on", state.grid); $("grid").classList.toggle("hidden", !state.grid);
    $("btnTimer").querySelector("small").textContent = state.timer + "s"; $("btnTimer").classList.toggle("on", state.timer > 0);
    $("btnRatio").querySelector("small").textContent = state.ratio;
    var fl = { none: "KHÔNG", leicaW: "LEICA W", leicaB: "LEICA B", polaroid: "POLAROID" };
    $("btnFrame").querySelector("small").textContent = fl[state.frame] || "KHÔNG"; $("btnFrame").classList.toggle("on", state.frame !== "none");
  }
  $("btnGrid").onclick = function () { state.grid = !state.grid; persist(); syncTop(); };
  $("btnTimer").onclick = function () { state.timer = cycle([0, 3, 10], state.timer); persist(); syncTop(); };
  $("btnRatio").onclick = function () { state.ratio = cycle(["4:3", "16:9", "1:1", "FULL"], state.ratio); persist(); syncTop(); };
  $("btnFrame").onclick = function () { state.frame = cycle(["none", "leicaW", "leicaB", "polaroid"], state.frame); persist(); syncTop(); toast($("btnFrame").querySelector("small").textContent); };
  var torchOn = false;
  $("btnTorch").onclick = function () {
    if (!track || !caps.torch) return toast("Camera này không có đèn");
    torchOn = !torchOn;
    track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(function () {});
    this.classList.toggle("on", torchOn); this.querySelector("small").textContent = torchOn ? "BẬT" : "TẮT";
  };
  $("btnFlip").onclick = function () { state.facing = state.facing === "user" ? "environment" : "user"; persist(); torchOn = false; startCamera(); };
  document.querySelectorAll("#zoomRow button").forEach(function (b) { b.onclick = function () { applyZoom(Number(b.dataset.z)); }; });
  document.querySelectorAll(".modes button").forEach(function (b) {
    b.onclick = function () {
      if (recorder) return;
      state.mode = b.dataset.mode; persist();
      document.querySelectorAll(".modes button").forEach(function (x) { x.classList.toggle("active", x === b); });
      $("btnShutter").classList.toggle("video", state.mode === "video");
    };
  });
  $("btnThumb").onclick = function () {
    if (!lastUrl) return;
    $("viewer").classList.remove("hidden");
    if (lastIsVideo) { $("viewerImg").removeAttribute("src"); $("viewerVid").style.display = "block"; $("viewerVid").src = lastUrl; $("viewerVid").play().catch(function () {}); }
    else { $("viewerVid").style.display = "none"; $("viewerImg").src = lastUrl; }
  };
  function closeViewer() { $("viewer").classList.add("hidden"); try { $("viewerVid").pause(); } catch (e) {} }
  $("viewerClose").onclick = closeViewer;
  $("btnStart").onclick = function () { startCamera(); };

  // tap to focus + pinch zoom
  var pinch = null;
  canvas.addEventListener("touchstart", function (e) {
    if (e.touches.length === 2) {
      var dx = e.touches[0].clientX - e.touches[1].clientX, dy = e.touches[0].clientY - e.touches[1].clientY;
      pinch = { d: Math.hypot(dx, dy), z: state.zoom };
    }
  }, { passive: true });
  canvas.addEventListener("touchmove", function (e) {
    if (pinch && e.touches.length === 2) {
      var dx = e.touches[0].clientX - e.touches[1].clientX, dy = e.touches[0].clientY - e.touches[1].clientY;
      var z = Math.max(1, Math.min(8, pinch.z * Math.hypot(dx, dy) / pinch.d));
      applyZoom(Math.round(z * 10) / 10);
    }
  }, { passive: true });
  canvas.addEventListener("touchend", function () { if (pinch) setTimeout(function () { pinch = null; }, 60); });
  canvas.addEventListener("click", function (e) {
    if (pinch) return;
    var r = $("focusRing"); r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
    r.classList.add("show"); setTimeout(function () { r.classList.remove("show"); }, 900);
    if (track && caps.focusMode) {
      var pt = { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
      var adv = { pointsOfInterest: [pt] };
      if (caps.focusMode.indexOf("single-shot") >= 0) adv.focusMode = "single-shot";
      track.applyConstraints({ advanced: [adv] }).catch(function () {});
    }
  });

  // Android lifecycle hooks (called by native shell)
  window.NDLOnPause = function () { stopAiContinuous(); if (recorder) stopRec(); stopCamera(); };
  window.NDLOnResume = function () { if (!running && $("permBox").classList.contains("hidden")) startCamera(); };
  window.NDLOnBack = function () {
    if (!$("viewer").classList.contains("hidden")) { closeViewer(); return true; }
    if (!$("proPanel").classList.contains("hidden")) { $("btnPro").click(); return true; }
    if (!$("aiHud").classList.contains("hidden")) { $("aiHudClose").click(); return true; }
    return false;
  };
  document.addEventListener("visibilitychange", function () { if (document.hidden) window.NDLOnPause(); else window.NDLOnResume(); });

  // ---------------- Boot ----------------
  if (!findCustom(state.lut) && state.lut !== "none" && !LUTEngine.BUILTIN_LUTS.some(function (l) { return l.id === state.lut; })) state.lut = "none";
  uploadLut(state.lut);
  renderStrip(); syncSliders(); syncTop();
  document.querySelectorAll(".modes button").forEach(function (x) { x.classList.toggle("active", x.dataset.mode === state.mode); });
  $("btnShutter").classList.toggle("video", state.mode === "video");
  startCamera();
})();
