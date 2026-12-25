(function(){
  var t = window.NDL_TIER || 'pro';
  document.documentElement.setAttribute('data-ndl-tier', t);
  window.addEventListener('DOMContentLoaded', function(){
    var tag = document.querySelector('.pro-tag');
    if (tag) {
      tag.textContent = t === 'lite' ? 'LITE' : 'PRO';
      if (t === 'lite') tag.style.background = 'linear-gradient(135deg,#22c55e,#0ea5e9)';
    }
    if (t === 'lite') {
      var up = document.getElementById('expUpscale2x');
      if (up) { up.checked = false; up.disabled = true; up.title = 'Bản Lite tắt Upscale 4K để bảo vệ RAM máy tầm trung'; }
    }
  });
})();
