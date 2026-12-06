// 水平儀相機的暫時除錯面板：找出 Android 上預覽暫停（play() 被拒、NotAllowedError）的根因後移除。
// 網址加 ?debug=1 開啟、?debug=0 關閉，設定存在 localStorage（PWA 與瀏覽器分頁共用）。
// 面板逐行列出影片元素與鏡頭 track 的事件、頁面前景／背景切換、程式呼叫 play() 的結果與瀏覽器版本，給使用者截圖回報。
var KEY = 'level-debug', on = false, t0 = 0, lines = [], box = null;

export function debugInit() {
  try {
    var m = /[?&]debug=([01])/.exec(location.search);
    if (m) { if (m[1] === '1') localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); }
    on = localStorage.getItem(KEY) === '1';
  } catch (e) { on = /[?&]debug=1/.test(location.search); }
  if (!on) return;
  t0 = performance.now();
  box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99;margin:0;max-height:45vh;overflow:auto;' +
    'background:rgba(0,0,0,.8);color:#9f9;font:11px/1.3 monospace;padding:4px 6px;white-space:pre-wrap;pointer-events:none';
  document.body.appendChild(box);
  var ua = navigator.userAgentData && navigator.userAgentData.brands
    ? navigator.userAgentData.brands.map(function (b) { return b.brand + ' ' + b.version; }).join(', ') : '';
  debugLog('ua ' + (ua || navigator.userAgent));
  debugLog('standalone ' + (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
  document.addEventListener('visibilitychange', function () { debugLog('page ' + document.visibilityState); });
  var v = document.getElementById('vid');
  ['play', 'playing', 'pause', 'waiting', 'stalled', 'suspend', 'emptied', 'loadedmetadata', 'loadeddata', 'canplay', 'ended', 'error']
    .forEach(function (ev) { v.addEventListener(ev, function () { debugLog('video ' + ev + (v.paused ? ' (paused)' : '')); }); });
}

export function debugOn() { return on; }

// A/B switch for the root cause, only while debugging: ?debug=1&prime=0 skips the play() in the "Camera" tap.
export function debugNoPrime() { return on && /[?&]prime=0/.test(location.search); }

export function debugLog(msg) {
  if (!on) return;
  lines.push(((performance.now() - t0) / 1000).toFixed(2) + ' ' + msg);
  if (lines.length > 60) lines.shift();
  box.textContent = lines.join('\n');
  box.scrollTop = box.scrollHeight;
}

// Camera track events: mute/unmute show whether the camera stopped delivering frames.
export function debugTrack(s) {
  if (!on || !s) return;
  s.getVideoTracks().forEach(function (tr) {
    var st = tr.getSettings ? tr.getSettings() : {};
    debugLog('track ' + tr.label + ' ' + (st.width || '?') + 'x' + (st.height || '?') + ' muted=' + tr.muted + ' ' + tr.readyState);
    ['mute', 'unmute', 'ended'].forEach(function (ev) { tr.addEventListener(ev, function () { debugLog('track ' + ev); }); });
  });
}
