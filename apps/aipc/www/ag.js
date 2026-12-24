/* AIPC — Trợ Lý AI AG Android Companion & Standalone Mobile AI (Lite & Pro).
 * 100% self-contained, Android 7.0+ (API 24+) compatible, zero unhandled rejections.
 * (c) 2026 Nguyễn Đức Lương
 */
(function () {
  "use strict";

  var STORE_ORIGIN = "https://luongai-store.ndl16022001.workers.dev";
  var TIER = window.NDL_TIER === "lite" ? "lite" : "pro";
  var IS_PRO = TIER === "pro";
  var $ = function (id) { return document.getElementById(id); };

  var LS_CFG = "aipc_ag_cfg_v1";
  var LS_PCS = "aipc_ag_pcs_v1";
  var LS_CHAT = "aipc_ag_chat_v1";

  var cfg = {
    theme: "dark",
    autoTts: true,
    licenseKey: "",
    licenseInfo: "",
    geminiKey: "",
    liveQuality: IS_PRO ? "hd" : "balanced"
  };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(LS_CFG) || "{}")); } catch (e) {}
  function saveCfg() {
    try {
      localStorage.setItem(LS_CFG, JSON.stringify(cfg));
      localStorage.setItem("ndl_live_quality", cfg.liveQuality);
    } catch (e) {}
  }

  var pcs = [];
  try { pcs = JSON.parse(localStorage.getItem(LS_PCS) || "[]"); if (!Array.isArray(pcs)) pcs = []; } catch (e) { pcs = []; }
  function savePcs() { try { localStorage.setItem(LS_PCS, JSON.stringify(pcs)); } catch (e) {} }

  var chatHist = [];
  try { chatHist = JSON.parse(localStorage.getItem(LS_CHAT) || "[]"); if (!Array.isArray(chatHist)) chatHist = []; } catch (e) { chatHist = []; }
  function saveChat() { try { localStorage.setItem(LS_CHAT, JSON.stringify(chatHist.slice(-24))); } catch (e) {} }

  var toastTimer = 0;
  function toast(msg) {
    var el = $("toast");
    if (!el) return;
    el.textContent = String(msg || "");
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtMd(s) {
    return escHtml(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, '<code style="background:rgba(56,189,248,0.14);padding:1px 5px;border-radius:5px;">$1</code>');
  }

  function fetchWithTimeout(url, opts, ms) {
    var timeoutMs = ms || 6000;
    if (typeof AbortController !== "undefined") {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs);
      var merged = Object.assign({}, opts || {}, { signal: ctrl.signal });
      return fetch(url, merged).then(function (r) { clearTimeout(timer); return r; }, function (err) { clearTimeout(timer); throw err; });
    }
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error("timeout")); } }, timeoutMs);
      fetch(url, opts || {}).then(function (r) { if (!done) { done = true; clearTimeout(t); resolve(r); } }, function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  function copyText(txt) {
    var s = String(txt || "").trim();
    if (!s) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () { toast("Đã sao chép!"); }).catch(function () { fallbackCopy(s); });
    } else {
      fallbackCopy(s);
    }
  }
  function fallbackCopy(s) {
    var ta = document.createElement("textarea");
    ta.value = s; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Đã sao chép!"); } catch (e) {}
    ta.remove();
  }

  // ---------- Theme & Edition Setup ----------
  function applyTheme() {
    if (cfg.theme === "light") document.documentElement.setAttribute("data-theme", "light");
    else document.documentElement.removeAttribute("data-theme");
    $("themeBtn").textContent = cfg.theme === "light" ? "☀️" : "🌙";
    $("ttsAutoBtn").classList.toggle("off", !cfg.autoTts);
    $("ttsAutoBtn").textContent = cfg.autoTts ? "🔊" : "🔇";
  }

  $("themeBtn").onclick = function () {
    cfg.theme = cfg.theme === "light" ? "dark" : "light";
    saveCfg(); applyTheme();
  };
  $("ttsAutoBtn").onclick = function () {
    cfg.autoTts = !cfg.autoTts;
    if (!cfg.autoTts && window.NDLStopSpeak) window.NDLStopSpeak();
    saveCfg(); applyTheme();
    toast(cfg.autoTts ? "🔊 Đã bật tự động đọc câu trả lời AI" : "🔇 Đã tắt tự động đọc");
  };

  var tierPill = $("tierPill");
  if (IS_PRO) {
    tierPill.textContent = "PRO HD";
    $("editionHeadline").textContent = "🔑 AIPC — Trợ Lý AG PRO HD (Android 10+)";
    $("editionDesc").textContent = "Bản Pro mở khóa xem Live màn hình AG nét căng 1080p/2K (4:4:4 Chroma), đọc ảnh độ phân giải cao & kết nối đa máy tính.";
  } else {
    tierPill.textContent = "LITE";
    tierPill.classList.add("lite");
    $("editionHeadline").textContent = "🔑 AIPC — Trợ Lý AG LITE (Android 7.0+)";
    $("editionDesc").textContent = "Bản Lite siêu nhẹ tối ưu RAM cho điện thoại Android tầm trung (RAM 3–4GB), mượt mà không nóng máy.";
  }

  // ---------- Navigation ----------
  var activeTab = "ai";
  function switchTab(id) {
    activeTab = id;
    document.querySelectorAll(".pane").forEach(function (p) { p.classList.toggle("active", p.id === "pane-" + id); });
    document.querySelectorAll(".tab-item").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-tab") === id); });
    if (id === "pc") refreshAllPcs();
  }
  document.querySelectorAll(".tab-item").forEach(function (b) {
    b.onclick = function () { switchTab(b.getAttribute("data-tab")); };
  });

  var sp = new URLSearchParams(location.search);
  if (sp.get("offline") === "1") {
    $("offlineBanner").classList.remove("hidden");
    switchTab("pc");
  }

  // ---------- AI Engine (Gemini Direct + LuongAI Store Cloud 70B Zero-Config Fallback) ----------
  function callAiEngine(promptText, historyArr, imageObj, systemInstruction) {
    var gemKey = (cfg.geminiKey || "").trim();
    var sys = systemInstruction || "Bạn là Trợ Lý AI AG thông minh bằng tiếng Việt (thuộc hệ sinh thái AIPC — Nguyễn Đức Lương). Trả lời chính xác, rõ ràng, thân thiện, trình bày gọn đẹp dễ đọc trên điện thoại.";

    // 1. Direct Gemini Flash when user configured their personal Gemini Key (supports Vision images too!)
    if (gemKey) {
      var contents = [];
      (historyArr || []).slice(-8).forEach(function (h) {
        if (h && h.text) contents.push({ role: h.role === "bot" ? "model" : "user", parts: [{ text: String(h.text).slice(0, 1200) }] });
      });
      var userParts = [];
      if (imageObj && imageObj.b64) {
        userParts.push({ inline_data: { mime_type: imageObj.mime || "image/jpeg", data: imageObj.b64 } });
      }
      userParts.push({ text: promptText });
      contents.push({ role: "user", parts: userParts });

      return fetchWithTimeout(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(gemKey),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: sys }] },
            contents: contents,
            generationConfig: { temperature: 0.55, maxOutputTokens: 900 }
          })
        },
        18000
      ).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
       .then(function (res) {
         var txt = res.ok && res.d && res.d.candidates && res.d.candidates[0] && res.d.candidates[0].content
           ? res.d.candidates[0].content.parts.map(function (p) { return p.text || ""; }).join("").trim()
           : "";
         if (txt) return txt;
         return callStoreCloudAi(promptText, historyArr, sys, Boolean(imageObj));
       }).catch(function () {
         return callStoreCloudAi(promptText, historyArr, sys, Boolean(imageObj));
       });
    }

    return callStoreCloudAi(promptText, historyArr, sys, Boolean(imageObj));
  }

  function callStoreCloudAi(promptText, historyArr, sys, hadImage) {
    if (hadImage) {
      return Promise.resolve("📷 Để Trợ Lý AG đọc hình ảnh / hóa đơn trực tiếp trên điện thoại, bạn hãy vào tab **🔑 Bản Quyền** dán **Gemini API Key miễn phí** (lấy trong 20 giây), hoặc kết nối vào máy tính đang chạy **AIPC.exe** nhé!");
    }
    return fetchWithTimeout(
      STORE_ORIGIN + "/api/ag-mobile/chat",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: promptText,
          system: sys,
          license_key: cfg.licenseKey || "",
          tier: TIER,
          history: (historyArr || []).slice(-6).map(function (h) {
            return { role: h.role === "bot" ? "model" : "user", text: String(h.text || "").slice(0, 700) };
          })
        })
      },
      16000
    ).then(function (r) { return r.json(); })
     .then(function (d) {
       if (!d || !d.ok || !d.reply) throw new Error((d && d.message) || "Máy chủ AI đang bận, vui lòng thử lại sau vài giây.");
       return d.reply;
     });
  }

  // ---------- Tab 1: AI Chat & Image / Voice ----------
  var pendingImg = null;

  function renderChat() {
    var box = $("chatBox");
    box.innerHTML = "";
    if (!chatHist.length) {
      chatHist.push({
        role: "bot",
        text: "Xin chào! Em là **Trợ Lý AI AG** trên Android (" + (IS_PRO ? "Bản **PRO HD**" : "Bản **LITE**") + ").\n• Bấm **🎙️** để ra lệnh bằng giọng nói tiếng Việt.\n• Sang tab **🖥️ Kết Nối PC** để quét QR điều khiển máy tính & xem Live màn hình AG nét căng!"
      });
    }
    chatHist.forEach(function (m) {
      var div = document.createElement("div");
      div.className = "msg " + (m.role === "user" ? "user" : "bot");
      div.innerHTML = m.role === "bot" ? fmtMd(m.text) : escHtml(m.text);
      if (m.role === "bot") {
        var tools = document.createElement("div");
        tools.className = "msg-tools";
        var bSpeak = document.createElement("button");
        bSpeak.type = "button"; bSpeak.textContent = "🔊 Đọc";
        bSpeak.onclick = function () { window.NDLSpeakText(m.text, "vi-VN", 1.06); };
        var bCopy = document.createElement("button");
        bCopy.type = "button"; bCopy.textContent = "📋 Chép";
        bCopy.onclick = function () { copyText(m.text); };
        tools.appendChild(bSpeak);
        tools.appendChild(bCopy);
        div.appendChild(tools);
      }
      box.appendChild(div);
    });
    box.scrollTop = box.scrollHeight;
  }

  var chatBusy = false;
  function sendChatMessage(overrideText) {
    if (chatBusy) return;
    var inp = $("chatInput");
    var txt = (typeof overrideText === "string" ? overrideText : inp.value).trim();
    if (!txt && !pendingImg) return;
    if (!txt && pendingImg) txt = "Hãy đọc và phân tích chi tiết nội dung trong bức ảnh này bằng tiếng Việt.";
    inp.value = "";

    var imgSnap = pendingImg;
    clearPendingImg();

    var historyBefore = chatHist.slice();
    chatHist.push({ role: "user", text: (imgSnap ? "📷 [Ảnh đính kèm] " : "") + txt });
    chatHist.push({ role: "bot", text: "⏳ Trợ Lý AG đang suy nghĩ..." });
    renderChat();
    chatBusy = true;

    callAiEngine(txt, historyBefore, imgSnap)
      .then(function (reply) {
        chatHist[chatHist.length - 1] = { role: "bot", text: reply };
        saveChat();
        renderChat();
        if (cfg.autoTts && window.NDLSpeakText) window.NDLSpeakText(reply, "vi-VN", 1.06);
      })
      .catch(function (err) {
        chatHist[chatHist.length - 1] = { role: "bot", text: "⚠️ Không kết nối được máy chủ AI (" + (err.message || "kiểm tra mạng Wi-Fi/4G") + "). Vui lòng thử lại nhé!" };
        renderChat();
      })
      .then(function () { chatBusy = false; });
  }

  $("btnSendChat").onclick = function () { sendChatMessage(); };
  $("chatInput").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChatMessage(); }
  });
  $("btnClearChat").onclick = function () {
    chatHist = []; saveChat();
    if (window.NDLStopSpeak) window.NDLStopSpeak();
    renderChat(); toast("Đã làm mới cuộc trò chuyện");
  };
  document.querySelectorAll("#quickPrompts .chip").forEach(function (c) {
    c.onclick = function () { sendChatMessage(c.getAttribute("data-q")); };
  });

  $("btnVoiceChat").onclick = function () {
    if (window.NDLStopSpeak) window.NDLStopSpeak();
    window.NDLListenVoice("vi-VN", "Hãy nói yêu cầu cho Trợ Lý AG...")
      .then(function (spoken) {
        if (spoken && spoken.trim()) {
          $("chatInput").value = spoken.trim();
          sendChatMessage(spoken.trim());
        }
      })
      .catch(function (e) { toast("Không nhận được giọng nói: " + e.message); });
  };

  function clearPendingImg() {
    pendingImg = null;
    $("imgPreviewBar").classList.add("hidden");
    $("imgFileInput").value = "";
  }
  $("btnRemoveImg").onclick = clearPendingImg;
  $("btnPickImg").onclick = function () { $("imgFileInput").click(); };
  $("imgFileInput").onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var maxSide = IS_PRO ? 1560 : 1024;
    var reader = new FileReader();
    reader.onload = function () {
      var im = new Image();
      im.onload = function () {
        var sc = Math.min(1, maxSide / Math.max(im.width, im.height));
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(im.width * sc));
        cv.height = Math.max(1, Math.round(im.height * sc));
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        var dataUrl = cv.toDataURL("image/jpeg", IS_PRO ? 0.85 : 0.78);
        pendingImg = { mime: "image/jpeg", b64: dataUrl.split(",")[1], preview: dataUrl };
        $("imgPreviewEl").src = dataUrl;
        $("imgPreviewName").textContent = f.name || "Ảnh đã chọn";
        $("imgPreviewBar").classList.remove("hidden");
      };
      im.src = reader.result;
    };
    reader.readAsDataURL(f);
  };

  // ---------- Tab 2: Smart PC Connection & Live AG ----------
  function normalizePcUrl(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    var urlMatch = s.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch) s = urlMatch[0];
    s = s.replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(s)) {
      if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(s)) {
        if (s.indexOf(":") < 0) s += ":8765";
        s = "http://" + s;
      } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(:\d+)?/.test(s)) {
        s = "https://" + s;
      } else {
        return "";
      }
    }
    try {
      var u = new URL(s);
      return u.origin;
    } catch (e) {
      return "";
    }
  }

  function probePc(baseUrl, timeoutMs) {
    var t0 = Date.now();
    return fetchWithTimeout(baseUrl + "/api/status", {
      method: "GET",
      headers: { "ngrok-skip-browser-warning": "true" }
    }, timeoutMs || 2800).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json().then(function (d) {
        return { online: true, ms: Date.now() - t0, name: (d && (d.app_name || d.hostname)) || "" };
      });
    }).catch(function () {
      return { online: false, ms: 0, name: "" };
    });
  }

  function upsertPc(url, name) {
    var clean = normalizePcUrl(url);
    if (!clean) { toast("Địa chỉ IP hoặc Link chưa đúng định dạng!"); return null; }
    var existing = null;
    for (var i = 0; i < pcs.length; i++) {
      if (pcs[i].url === clean) { existing = pcs[i]; break; }
    }
    if (existing) {
      if (name) existing.name = name;
    } else {
      existing = { url: clean, name: name || ("Máy tính " + (pcs.length + 1)), online: false, ms: 0 };
      pcs.unshift(existing);
    }
    savePcs();
    renderPcs();
    return existing;
  }

  function openPcTarget(pc, goLiveScreen) {
    toast("Đang kiểm tra kết nối tới " + pc.name + "...");
    saveCfg();
    probePc(pc.url, 3800).then(function (st) {
      pc.online = st.online; pc.ms = st.ms;
      renderPcs();
      if (!st.online) {
        toast("⚠️ Máy tính chưa phản hồi! Kiểm tra AIPC.exe đã bật trên PC hoặc quét lại QR 4G/5G mới.");
        return;
      }
      $("statusSub").textContent = "🟢 Đã nối " + pc.name + " (" + st.ms + "ms)";
      var target = pc.url + (goLiveScreen ? "/?autolive=1" : "/");
      if (window.NDLBridge && window.NDLBridge.openRemotePc) {
        window.NDLBridge.openRemotePc(target);
      } else {
        location.href = target;
      }
    });
  }

  function renderPcs() {
    var box = $("pcList");
    if (!pcs.length) {
      box.innerHTML = '<div style="font-size:12.8px;color:var(--muted);text-align:center;padding:12px 4px;">Chưa lưu máy tính nào. Hãy bấm <b>📷 Quét Mã QR PC</b> hoặc <b>📡 Tự Tìm PC Wi-Fi</b> ở trên!</div>';
      return;
    }
    box.innerHTML = "";
    pcs.forEach(function (pc, idx) {
      var item = document.createElement("div");
      item.className = "pc-item";
      item.innerHTML =
        '<div class="pc-top">' +
          '<span class="pc-name">' + escHtml(pc.name) + '</span>' +
          '<span class="st-dot ' + (pc.online ? "on" : "off") + '">' + (pc.online ? ("🟢 Online • " + pc.ms + "ms") : "⚪ Chưa nối") + '</span>' +
        '</div>' +
        '<div class="pc-url">' + escHtml(pc.url) + '</div>' +
        '<div class="row">' +
          '<button class="btn btn-sm btn-primary" data-act="open" style="flex:1;">🎛️ Điều Khiển PC</button>' +
          '<button class="btn btn-sm btn-blue" data-act="live" style="flex:1;">📺 Xem Live AG</button>' +
          '<button class="btn btn-sm btn-ghost" data-act="del" title="Xóa">🗑️</button>' +
        '</div>';
      item.querySelector('[data-act="open"]').onclick = function () { openPcTarget(pc, false); };
      item.querySelector('[data-act="live"]').onclick = function () { openPcTarget(pc, false); };
      item.querySelector('[data-act="del"]').onclick = function () {
        pcs.splice(idx, 1); savePcs(); renderPcs();
      };
      box.appendChild(item);
    });
  }

  function refreshAllPcs() {
    renderPcs();
    pcs.forEach(function (pc) {
      probePc(pc.url, 2600).then(function (st) {
        pc.online = st.online; pc.ms = st.ms;
        if (st.name && pc.name.indexOf("Máy tính ") === 0) pc.name = st.name;
        savePcs(); renderPcs();
      });
    });
  }

  $("btnAddPc").onclick = function () {
    var u = $("pcUrlInput").value.trim();
    var n = $("pcNameInput").value.trim();
    var item = upsertPc(u, n);
    if (item) {
      $("pcUrlInput").value = "";
      $("pcNameInput").value = "";
      openPcTarget(item, false);
    }
  };
  $("btnRefreshPcs").onclick = function () { toast("Đang kiểm tra các máy tính..."); refreshAllPcs(); };

  // Fast Parallel Wi-Fi LAN Scanner (scans 192.168.1.x & 192.168.0.x port 8765)
  var scanningLan = false;
  $("btnScanLan").onclick = function () {
    if (scanningLan) return;
    scanningLan = true;
    var stEl = $("lanScanStatus");
    stEl.textContent = "📡 Đang dò tìm máy tính chạy AIPC.exe trong mạng Wi-Fi...";
    var prefixes = ["192.168.1.", "192.168.0.", "192.168.31.", "10.0.0."];
    var candidates = [];
    prefixes.forEach(function (pf) {
      for (var i = 2; i <= 45; i++) candidates.push("http://" + pf + i + ":8765");
      for (var j = 100; j <= 130; j++) candidates.push("http://" + pf + j + ":8765");
    });

    var found = null, ptr = 0, active = 0;
    function pump() {
      if (found || ptr >= candidates.length) {
        if (active === 0) {
          scanningLan = false;
          if (found) {
            stEl.textContent = "✅ Đã tìm thấy máy tính tại " + found.url + "!";
            var saved = upsertPc(found.url, found.name || "PC Wi-Fi");
            if (saved) { saved.online = true; saved.ms = found.ms; renderPcs(); toast("🎉 Đã tìm thấy PC trong mạng Wi-Fi!"); }
          } else {
            stEl.textContent = "Chưa thấy PC trên dải Wi-Fi nhanh. Bạn hãy bấm Quét Mã QR hoặc gõ trực tiếp IP hiển thị trên AIPC.exe nhé!";
          }
        }
        return;
      }
      while (active < 28 && ptr < candidates.length && !found) {
        (function (u) {
          active++;
          probePc(u, 900).then(function (res) {
            active--;
            if (res.online && !found) found = { url: u, name: res.name, ms: res.ms };
            pump();
          });
        })(candidates[ptr++]);
      }
    }
    pump();
  };

  // QR Scanner (Live Camera BarcodeDetector + Image Picker Fallback)
  var qrStream = null, qrLoopTimer = 0;
  function closeQrModal() {
    clearTimeout(qrLoopTimer);
    if (qrStream) { qrStream.getTracks().forEach(function (t) { t.stop(); }); qrStream = null; }
    $("qrModal").classList.add("hidden");
  }
  $("btnCloseQr").onclick = closeQrModal;

  function onQrDecoded(raw) {
    var clean = normalizePcUrl(raw);
    if (!clean) { toast("Mã QR không chứa đường dẫn AIPC hợp lệ"); return false; }
    closeQrModal();
    var pc = upsertPc(clean, "PC Quét QR");
    if (pc) openPcTarget(pc, false);
    return true;
  }

  $("btnScanQr").onclick = function () {
    $("qrModal").classList.remove("hidden");
    var vid = $("qrVideo");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("qrHintTxt").textContent = "Máy không mở được Camera trực tiếp — hãy bấm Chọn ảnh chụp QR bên dưới.";
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      .then(function (s) {
        qrStream = s;
        vid.srcObject = s;
        vid.play().catch(function () {});
        if (typeof window.BarcodeDetector === "function") {
          var det = new window.BarcodeDetector({ formats: ["qr_code"] });
          var tick = function () {
            if (!qrStream) return;
            if (vid.readyState >= 2) {
              det.detect(vid).then(function (codes) {
                if (codes && codes.length && codes[0].rawValue) {
                  if (onQrDecoded(codes[0].rawValue)) return;
                }
                qrLoopTimer = setTimeout(tick, 220);
              }).catch(function () { qrLoopTimer = setTimeout(tick, 350); });
            } else {
              qrLoopTimer = setTimeout(tick, 220);
            }
          };
          tick();
        } else {
          $("qrHintTxt").textContent = "WebView máy này chưa bật bộ giải QR trực tiếp — hãy chụp ảnh QR hoặc dán Link 4G/5G vào ô nhập!";
        }
      })
      .catch(function () {
        $("qrHintTxt").textContent = "Chưa cấp quyền Camera — hãy cho phép quyền Camera hoặc chọn ảnh chụp mã QR.";
      });
  };

  $("btnPickQrImg").onclick = function () { $("qrImgInput").click(); };
  $("qrImgInput").onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    if (typeof window.BarcodeDetector !== "function") {
      toast("Máy chưa hỗ trợ đọc ảnh QR — vui lòng copy Link 4G/5G dán vào ô nhập.");
      return;
    }
    createImageBitmap(f).then(function (bmp) {
      var det = new window.BarcodeDetector({ formats: ["qr_code"] });
      return det.detect(bmp);
    }).then(function (codes) {
      if (codes && codes.length && codes[0].rawValue) onQrDecoded(codes[0].rawValue);
      else toast("Không tìm thấy mã QR rõ nét trong ảnh vừa chọn.");
    }).catch(function () { toast("Không đọc được ảnh QR này."); });
    e.target.value = "";
  };

  // ---------- Tab 3: 2-Way Voice Translator & Natural TTS ----------
  var lastTransText = "", lastTransLang = "en-US";
  function getPairMeta() {
    var parts = ($("transLangSel").value || "en-US|Tiếng Anh").split("|");
    return { code: parts[0], label: parts[1] || "Tiếng Anh" };
  }
  $("transLangSel").onchange = function () {
    $("btnSpeakForeign").textContent = "🎙️ Nói " + getPairMeta().label;
  };

  function runTranslation(sourceText, fromVi) {
    var txt = String(sourceText || "").trim();
    if (!txt) return;
    var pair = getPairMeta();
    var targetLabel = fromVi ? pair.label : "Tiếng Việt";
    var targetLangCode = fromVi ? pair.code : "vi-VN";
    $("transResultBox").classList.remove("hidden");
    $("transSrcTxt").textContent = "🗣️ Gốc: " + txt;
    $("transDstTxt").textContent = "⏳ Đang dịch sang " + targetLabel + "...";

    var sys = "Bạn là máy phiên dịch giọng nói tức thì. CHỈ trả về duy nhất câu bản dịch tự nhiên, chuẩn xác sang " + targetLabel + " (không giải thích, không ngoặc kép).";
    callAiEngine(txt, [], null, sys)
      .then(function (translated) {
        var clean = String(translated || "").trim().replace(/^["']|["']$/g, "");
        $("transDstTxt").textContent = clean;
        lastTransText = clean;
        lastTransLang = targetLangCode;
        window.NDLSpeakText(clean, targetLangCode, 1.02);
      })
      .catch(function (e) {
        $("transDstTxt").textContent = "⚠️ Lỗi dịch: " + (e.message || "Kiểm tra kết nối mạng");
      });
  }

  $("btnSpeakVi").onclick = function () {
    window.NDLListenVoice("vi-VN", "Nói Tiếng Việt để dịch sang " + getPairMeta().label + "...")
      .then(function (t) { if (t) runTranslation(t, true); })
      .catch(function (e) { toast(e.message); });
  };
  $("btnSpeakForeign").onclick = function () {
    var pair = getPairMeta();
    window.NDLListenVoice(pair.code, "Speak " + pair.label + "...")
      .then(function (t) { if (t) runTranslation(t, false); })
      .catch(function (e) { toast(e.message); });
  };
  $("btnDoTransText").onclick = function () {
    var val = $("transTextInput").value.trim();
    if (!val) return toast("Nhập câu cần dịch trước nhé!");
    var hasViTone = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i.test(val);
    runTranslation(val, hasViTone);
  };
  $("btnReplayTrans").onclick = function () {
    if (lastTransText) window.NDLSpeakText(lastTransText, lastTransLang, 1.02);
  };
  $("btnCopyTrans").onclick = function () { copyText(lastTransText); };

  $("btnPlayTts").onclick = function () {
    var txt = $("ttsReadInput").value.trim();
    if (!txt) return toast("Dán văn bản cần đọc vào ô trước nhé!");
    var rate = parseFloat($("ttsRateSel").value || "1.05");
    var isVi = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i.test(txt);
    window.NDLSpeakText(txt, isVi ? "vi-VN" : "en-US", rate);
    toast("🔊 Đang đọc văn bản...");
  };
  $("btnStopTts").onclick = function () { window.NDLStopSpeak(); toast("Đã dừng đọc"); };

  // ---------- Tab 4: License Verification & Settings ----------
  function syncCfgForm() {
    $("licKeyInput").value = cfg.licenseKey || "";
    $("geminiKeyInput").value = cfg.geminiKey || "";
    $("liveQualSel").value = cfg.liveQuality || (IS_PRO ? "hd" : "balanced");
    var box = $("licStatusBox");
    if (cfg.licenseInfo) {
      box.className = "lic-badge ok";
      box.textContent = "✅ " + cfg.licenseInfo;
    } else {
      box.className = "lic-badge unverified";
      box.textContent = "Chưa kích hoạt License Key (Đang dùng chế độ miễn phí)";
    }
  }

  $("btnVerifyKey").onclick = function () {
    var key = $("licKeyInput").value.trim();
    if (key.length < 10) return toast("Vui lòng dán đầy đủ chuỗi License Key (AIPC-...)!");
    var btn = $("btnVerifyKey");
    btn.disabled = true; btn.textContent = "Đang xác thực...";
    fetchWithTimeout(STORE_ORIGIN + "/api/ag-mobile/verify-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ license_key: key })
    }, 10000)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) throw new Error((d && d.message) || "License Key không hợp lệ");
        cfg.licenseKey = key;
        cfg.licenseInfo = d.summary || "ĐÃ KÍCH HOẠT BẢN QUYỀN CHÍNH HÃNG";
        saveCfg(); syncCfgForm();
        toast("🎉 Kích hoạt bản quyền thành công!");
      })
      .catch(function (e) { toast("❌ " + e.message); })
      .then(function () { btn.disabled = false; btn.textContent = "✅ Kích Hoạt Bản Quyền"; });
  };

  $("btnSaveCfg").onclick = function () {
    cfg.geminiKey = $("geminiKeyInput").value.trim();
    cfg.liveQuality = $("liveQualSel").value;
    saveCfg();
    toast("✅ Đã lưu cài đặt thiết bị!");
  };

  function openExternal(url) {
    if (window.NDLBridge && window.NDLBridge.openUrl) window.NDLBridge.openUrl(url);
    else window.open(url, "_blank");
  }
  $("btnOpenStore").onclick = function () { openExternal(STORE_ORIGIN + "/#catalog"); };
  $("btnGetGeminiKey").onclick = function () { openExternal("https://aistudio.google.com/apikey"); };
  $("btnZaloSupport").onclick = function () { openExternal("https://zalo.me/0376011602"); };
  $("btnGuideWeb").onclick = function () { openExternal(STORE_ORIGIN + "/huong-dan#aipc"); };

  window.NDLOnBack = function () {
    if (!$("qrModal").classList.contains("hidden")) { closeQrModal(); return true; }
    if (activeTab !== "ai") { switchTab("ai"); return true; }
    return false;
  };

  // ---------- Boot ----------
  applyTheme();
  syncCfgForm();
  renderChat();
  renderPcs();
})();
