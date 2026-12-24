/* NDL Android bridge — routes <a download> / blob saves to the native Gallery. (c) 2026 Nguyễn Đức Lương */
(function () {
  var B = window.NDLBridge;
  window.NDL_NATIVE = Boolean(B);
  window.NDL_TIER = (B && B.getTier && B.getTier()) || (new URLSearchParams(location.search).get("tier")) || "pro";
  if (!B) return;

  function abToB64(u8) {
    var s = "", CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }

  window.NDLSaveBlob = function (blob, filename, silent) {
    return new Promise(function (resolve, reject) {
      var mime = blob.type || (/\.png$/i.test(filename) ? "image/png" : /\.jpe?g$/i.test(filename) ? "image/jpeg" : /\.(mp4|m4v)$/i.test(filename) ? "video/mp4" : /\.webm$/i.test(filename) ? "video/webm" : "application/octet-stream");
      var id = B.saveBegin(filename || ("NDL_" + Date.now()), mime);
      if (!id) { reject(new Error("Chưa có quyền lưu tệp, hãy thử lại.")); return; }
      blob.arrayBuffer().then(function (buf) {
        var u8 = new Uint8Array(buf), CHUNK = 384 * 1024, off = 0;
        function next() {
          if (off >= u8.length) { B.saveEnd(id, !silent); resolve(true); return; }
          var part = u8.subarray(off, Math.min(u8.length, off + CHUNK));
          off += CHUNK;
          if (!B.saveChunk(id, abToB64(part))) { reject(new Error("Lỗi ghi tệp")); return; }
          setTimeout(next, 0);
        }
        next();
      }).catch(reject);
    });
  };

  function handleAnchor(a) {
    var href = a.getAttribute("href") || "";
    if (!a.hasAttribute("download") || !/^(blob:|data:)/.test(href)) return false;
    var name = a.getAttribute("download") || ("NDL_" + Date.now());
    fetch(href).then(function (r) { return r.blob(); })
      .then(function (b) { return window.NDLSaveBlob(b, name); })
      .catch(function (e) { B.toast("Không lưu được: " + e.message); });
    return true;
  }

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (handleAnchor(this)) return;
    return origClick.apply(this, arguments);
  };
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (a && handleAnchor(a)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
})();
