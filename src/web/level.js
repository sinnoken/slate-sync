// level.js — 水平儀頁面：用手機的加速度計（重力方向）量 Roll／Pitch，用方向感測器量相對 Yaw；可開後鏡頭疊上電子水平。
// 建置時由 scripts/build.mjs 打包後內嵌進 src/web/sync-level.html。
//
// 角度定義（以螢幕目前的方向為準，直拿、橫拿都一樣）：
//   Roll：螢幕平面內的傾斜，右邊高為 +。Pitch：螢幕往後仰為 +。Yaw：手機背面（鏡頭）的水平朝向，順時針為 +，只有相對值。
// 手機直立時方向感測器的 beta／gamma 會遇到萬向鎖，所以 Roll／Pitch 直接由重力向量計算；Yaw 由完整旋轉矩陣算鏡頭方向。
var $ = function (id) { return document.getElementById(id); };
var D = 180 / Math.PI;
var SMOOTH = 0.12;        // exponential smoothing factor per sensor event
var OK_DEG = 0.1;         // a reading within this many degrees counts as level

// ---- i18n: every page uses the same detection; the choice is shared through localStorage ----
var LANGS = ['zh-Hant', 'en', 'ja', 'ko'];
function pickLang() {
  try { var s = localStorage.getItem('slate-lang'); if (LANGS.indexOf(s) >= 0) return s; } catch (e) {}
  var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  for (var i = 0; i < list.length; i++) {
    var l = String(list[i]).toLowerCase();
    if (l.indexOf('zh') === 0) return 'zh-Hant';
    if (l.indexOf('ja') === 0) return 'ja';
    if (l.indexOf('ko') === 0) return 'ko';
    if (l.indexOf('en') === 0) return 'en';
  }
  return 'en';
}
// 所有語言的 key 必須相同；字串裡的 {name} 由 t() 代入。
var I18N = {
  'zh-Hant': {
    appTitle: '水平儀', homeAria: '首頁',
    roll: 'Roll（左右）', rollD: '右邊高為 +；點一下凍結', pitch: 'Pitch（前後）', pitchD: '螢幕往後仰為 +；點一下凍結',
    yaw: 'Yaw（轉向）', yawD: '相對值，順時針為 +；點一下歸零', total: '總傾斜',
    viewAria: '顯示', viewNums: '數值', viewCam: '相機', start: '開始',
    cal1: '校正 ①', cal2: '校正 ②', calOn: '已校正', calOff: '未校正', held: '凍結中', holdAria: 'Roll 與 Pitch：點一下凍結或解除', yawZeroAria: 'Yaw：點一下歸零',
    hintStart: '按「開始」或點一下數字，並在跳出的視窗允許「動作與方向」。手機像相機一樣拿：直拿、橫拿都可以，螢幕朝自己。',
    hintRun: '讀取中。第一次使用建議先校正：放在一個面上按「校正 ①」。',
    hintNoData: '收不到感測器資料：請用 https 網址，並在 Safari／Chrome 直接開啟，不要在其他 App 內開。',
    hintDenied: '感測器權限被拒：請到瀏覽器的網站設定允許「動作與方向」，再重新整理。',
    hintNoSensor: '這個瀏覽器讀不到動作感測器。',
    hintMeasure: '量測中，別碰手機…',
    hintCal1Done: '① 完成。原地把手機轉 180°（螢幕朝另一邊），放回同一位置，再按「校正 ②」。',
    hintCalDone: '校正完成：手機本身的偏差已扣除，之後會記住。長按「校正 ①」可清除。',
    hintCalCleared: '已清除校正。',
    hintShake: '手機在晃動，請放穩。',
    hintCam: '相機模式：長線是水平線（Roll），兩側小標記是 Pitch；對準時變綠。',
    hintCamFail: '開不了相機：需要 https 網址並允許相機權限。',
    hintHold: '已凍結 Roll 與 Pitch，再點一次解除。', hintYawZero: 'Yaw 已歸零。Yaw 會隨時間慢慢漂移，用前再歸零一次。',
    hintWakeFail: '提醒：無法自動保持螢幕常亮，請在手機設定中暫時關閉自動鎖定。'
  },
  en: {
    appTitle: 'Level', homeAria: 'Home',
    roll: 'Roll (side to side)', rollD: '+ when the right side is higher. Tap to hold', pitch: 'Pitch (front to back)', pitchD: '+ when the screen leans back. Tap to hold',
    yaw: 'Yaw (turn)', yawD: 'Relative, + clockwise. Tap to zero', total: 'Total tilt',
    viewAria: 'View', viewNums: 'Numbers', viewCam: 'Camera', start: 'Start',
    cal1: 'Calibrate ①', cal2: 'Calibrate ②', calOn: 'Calibrated', calOff: 'Not calibrated', held: 'Held', holdAria: 'Roll and pitch: tap to hold or release', yawZeroAria: 'Yaw: tap to zero',
    hintStart: 'Tap “Start” or the readings, then allow “Motion & Orientation” when asked. Hold the phone like a camera, upright or sideways, screen facing you.',
    hintRun: 'Reading. On first use, calibrate: set the phone on a surface and tap “Calibrate ①”.',
    hintNoData: 'No sensor data: open the page from an https address, directly in Safari or Chrome, not inside another app.',
    hintDenied: 'Sensor access was denied: allow “Motion & Orientation” in the browser’s site settings, then reload.',
    hintNoSensor: 'This browser cannot read the motion sensors.',
    hintMeasure: 'Measuring, don’t touch the phone…',
    hintCal1Done: '① done. Turn the phone 180° where it stands (screen facing the other way), put it back in the same place and tap “Calibrate ②”.',
    hintCalDone: 'Calibrated: the phone’s own offset is removed and remembered. Long-press “Calibrate ①” to clear it.',
    hintCalCleared: 'Calibration cleared.',
    hintShake: 'The phone is moving; hold it still.',
    hintCam: 'Camera view: the long line is the horizon (roll), the side marks show pitch; they turn green when level.',
    hintCamFail: 'Cannot open the camera: it needs an https address and camera permission.',
    hintHold: 'Roll and pitch are held; tap again to release.', hintYawZero: 'Yaw set to 0. Yaw drifts slowly; zero it again before use.',
    hintWakeFail: 'Note: the screen cannot be kept on automatically; turn off auto-lock in the phone’s settings for now.'
  },
  ja: {
    appTitle: '水準器', homeAria: 'ホーム',
    roll: 'ロール（左右）', rollD: '右が高いと +。タップで固定', pitch: 'ピッチ（前後）', pitchD: '画面が後ろに傾くと +。タップで固定',
    yaw: 'ヨー（向き）', yawD: '相対値、時計回りが +。タップで 0 に', total: '合計の傾き',
    viewAria: '表示', viewNums: '数値', viewCam: 'カメラ', start: '開始',
    cal1: '校正 ①', cal2: '校正 ②', calOn: '校正済み', calOff: '未校正', held: '固定中', holdAria: 'ロールとピッチ：タップで固定／解除', yawZeroAria: 'ヨー：タップで 0 に',
    hintStart: '「開始」か数値をタップし、表示されたら「モーションと画面の向き」を許可してください。カメラのように縦でも横でも構え、画面を自分に向けます。',
    hintRun: '読み取り中。初回は校正をおすすめします：平らな面に置いて「校正 ①」を押します。',
    hintNoData: 'センサーのデータが届きません：https のアドレスで、Safari／Chrome から直接開いてください（他のアプリ内では不可）。',
    hintDenied: 'センサーへのアクセスが拒否されました：ブラウザのサイト設定で「モーションと画面の向き」を許可し、再読み込みしてください。',
    hintNoSensor: 'このブラウザではモーションセンサーを読み取れません。',
    hintMeasure: '測定中、触らないでください…',
    hintCal1Done: '① 完了。その場でスマートフォンを 180° 回し（画面を反対側に向け）、同じ位置に置いて「校正 ②」を押します。',
    hintCalDone: '校正しました：本体のずれを差し引き、記憶します。「校正 ①」の長押しで解除します。',
    hintCalCleared: '校正を解除しました。',
    hintShake: 'スマートフォンが動いています。静止させてください。',
    hintCam: 'カメラ表示：長い線が水平線（ロール）、両側の印がピッチです。水平になると緑になります。',
    hintCamFail: 'カメラを開けません：https のアドレスとカメラの許可が必要です。',
    hintHold: 'ロールとピッチを固定しました。もう一度タップで解除します。', hintYawZero: 'ヨーを 0 にしました。ヨーは少しずつずれるので、使う前に再度 0 にしてください。',
    hintWakeFail: '注意：画面を自動で点灯したままにできません。端末の設定で自動ロックを一時的にオフにしてください。'
  },
  ko: {
    appTitle: '수평계', homeAria: '홈',
    roll: '롤(좌우)', rollD: '오른쪽이 높으면 +. 누르면 고정', pitch: '피치(앞뒤)', pitchD: '화면이 뒤로 기울면 +. 누르면 고정',
    yaw: '요(방향)', yawD: '상대값, 시계 방향이 +. 누르면 0', total: '전체 기울기',
    viewAria: '보기', viewNums: '숫자', viewCam: '카메라', start: '시작',
    cal1: '보정 ①', cal2: '보정 ②', calOn: '보정됨', calOff: '보정 안 됨', held: '고정됨', holdAria: '롤과 피치: 눌러서 고정 또는 해제', yawZeroAria: '요: 눌러서 0으로',
    hintStart: '"시작"이나 숫자를 누르고, 창이 뜨면 "동작 및 방향"을 허용하세요. 카메라처럼 세로나 가로로 들고 화면이 자신을 향하게 합니다.',
    hintRun: '읽는 중. 처음에는 보정을 권장합니다: 평평한 면에 놓고 "보정 ①"을 누르세요.',
    hintNoData: '센서 데이터가 없습니다: https 주소로, 다른 앱 안이 아닌 Safari／Chrome에서 직접 여세요.',
    hintDenied: '센서 접근이 거부되었습니다: 브라우저의 사이트 설정에서 "동작 및 방향"을 허용한 뒤 새로고침하세요.',
    hintNoSensor: '이 브라우저는 동작 센서를 읽을 수 없습니다.',
    hintMeasure: '측정 중, 휴대폰을 건드리지 마세요…',
    hintCal1Done: '① 완료. 그 자리에서 휴대폰을 180° 돌려(화면이 반대쪽을 향하게) 같은 위치에 놓고 "보정 ②"를 누르세요.',
    hintCalDone: '보정 완료: 휴대폰 자체의 오차를 빼고 기억합니다. "보정 ①"을 길게 누르면 해제됩니다.',
    hintCalCleared: '보정을 해제했습니다.',
    hintShake: '휴대폰이 움직이고 있습니다. 고정해 주세요.',
    hintCam: '카메라 보기: 긴 선이 수평선(롤), 양쪽 표시가 피치입니다. 수평이 되면 초록색이 됩니다.',
    hintCamFail: '카메라를 열 수 없습니다: https 주소와 카메라 권한이 필요합니다.',
    hintHold: '롤과 피치를 고정했습니다. 다시 누르면 해제됩니다.', hintYawZero: '요를 0으로 했습니다. 요는 조금씩 흐르므로 사용 전에 다시 0으로 하세요.',
    hintWakeFail: '참고: 화면을 자동으로 켜 둘 수 없습니다. 휴대폰 설정에서 자동 잠금을 잠시 끄세요.'
  }
};
var lang = pickLang();
function t(key, vars) {
  var s = I18N[lang][key];
  if (s === undefined) s = I18N.en[key];
  if (s === undefined) s = I18N['zh-Hant'][key];
  if (s === undefined) return key;
  return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? String(vars[k]) : m; }) : s;
}
function applyI18n() {
  document.documentElement.lang = lang;
  document.title = t('appTitle');
  var els = document.querySelectorAll('[data-i18n]'), i, j;
  for (i = 0; i < els.length; i++) els[i].textContent = t(els[i].getAttribute('data-i18n'));
  els = document.querySelectorAll('[data-i18n-attr]');
  for (i = 0; i < els.length; i++) {
    var pairs = els[i].getAttribute('data-i18n-attr').split(';');
    for (j = 0; j < pairs.length; j++) { var p = pairs[j].split(':'); els[i].setAttribute(p[0].trim(), t(p[1].trim())); }
  }
  renderStatic();
}
window.addEventListener('storage', function (e) { if (e.key === 'slate-lang' || e.key === null) { lang = pickLang(); applyI18n(); } });

// ---- State ----
var grav = null;          // smoothed "up" vector in screen coordinates (x right, y up, z out of the screen)
var sign = 0;             // +1 or -1: platforms disagree on the sign of accelerationIncludingGravity
var hs = null, hc = null; // smoothed sin/cos of the heading
var cal = { r: 0, p: 0, ok: false }, cal1 = null, yaw0 = 0;
var held = null, hold = false, view = 'nums', stream = null, running = false, hintKey = 'hintStart';
try { var sv = JSON.parse(localStorage.getItem('level-cal') || 'null'); if (sv && typeof sv.r === 'number' && typeof sv.p === 'number') cal = { r: sv.r, p: sv.p, ok: true }; } catch (e) {}

function setHint(key, warn) { hintKey = key; $('hint').textContent = key ? t(key) : ''; $('hint').classList.toggle('warn', !!warn); }
function screenAngle() {
  var o = screen.orientation;
  return ((o && typeof o.angle === 'number') ? o.angle : (window.orientation || 0)) / D;
}

// ---- Sensors ----
function onMotion(e) {
  var a = e.accelerationIncludingGravity;
  if (!a || a.x === null || a.x === undefined) return;
  var ang = screenAngle();
  // device axes -> screen axes, so "up on the screen" is +y whichever way the phone is held
  var v = [a.x * Math.cos(ang) - a.y * Math.sin(ang), a.x * Math.sin(ang) + a.y * Math.cos(ang), a.z];
  if (!sign) { if (Math.abs(v[1]) > 6) sign = v[1] > 0 ? 1 : -1; else return; }
  v = v.map(function (x) { return x * sign; });
  grav = grav ? grav.map(function (x, i) { return x + SMOOTH * (v[i] - x); }) : v;
  render();
}
function onOrientation(e) {
  if (e.alpha === null || e.alpha === undefined) return;
  var a = e.alpha / D, b = e.beta / D, c = e.gamma / D;
  // Direction out of the phone's back in east/north, from the full Z-X'-Y'' rotation (composing it has no gimbal lock).
  var X = Math.cos(a) * -Math.sin(c) - Math.sin(a) * Math.sin(b) * Math.cos(c);
  var Y = Math.sin(a) * -Math.sin(c) + Math.cos(a) * Math.sin(b) * Math.cos(c);
  if (Math.hypot(X, Y) < 0.2) return;   // lying flat: the back points down and has no heading
  var h = Math.atan2(X, Y);
  hs = hs === null ? Math.sin(h) : hs + SMOOTH * (Math.sin(h) - hs);
  hc = hc === null ? Math.cos(h) : hc + SMOOTH * (Math.cos(h) - hc);
}
function heading() { return hs === null ? null : ((Math.atan2(hs, hc) * D) % 360 + 360) % 360; }
function angles() {
  if (!grav) return null;
  var x = grav[0], y = grav[1], z = grav[2], n = Math.hypot(x, y, z);
  return { r: Math.atan2(x, y) * D, p: Math.atan2(z, Math.hypot(x, y)) * D, n: n };
}

// ---- Rendering ----
var sgn = function (v, d) { return (v >= 0 ? '+' : '') + v.toFixed(d); };
function setVal(el, text) { el.firstChild.nodeValue = text; }
function render() {
  var m = angles(); if (!m) return;
  // Hold freezes roll and pitch only; yaw keeps updating.
  if (!hold || !held) held = { r: m.r - (cal.ok ? cal.r : 0), p: m.p - (cal.ok ? cal.p : 0) };
  var r = held.r, p = held.p, tot = Math.hypot(r, p), h = heading();
  var y = h === null ? null : ((h - yaw0 + 540) % 360) - 180;
  setVal($('vRoll'), sgn(r, 2)); setVal($('vPitch'), sgn(p, 2)); setVal($('vYaw'), y === null ? '---.-' : sgn(y, 1));
  $('vRoll').classList.toggle('ok', Math.abs(r) < OK_DEG); $('vPitch').classList.toggle('ok', Math.abs(p) < OK_DEG);
  $('vTot').textContent = tot.toFixed(2) + '°'; $('vTot').classList.toggle('ok', tot < OK_DEG);
  $('gRoll').setAttribute('transform', 'rotate(' + (-r * 4).toFixed(2) + ')');
  $('gPitch').setAttribute('transform', 'rotate(' + (-p * 4).toFixed(2) + ')');
  $('gYaw').setAttribute('transform', 'rotate(' + (y === null ? 0 : y).toFixed(1) + ')');
  $('cR').textContent = 'R ' + sgn(r, 2) + '°'; $('cP').textContent = 'P ' + sgn(p, 2) + '°'; $('cY').textContent = 'Y ' + (y === null ? '--' : sgn(y, 1)) + '°';
  if (view === 'cam') drawOverlay(r, p, tot);
  var shaking = m.n < 8 || m.n > 11.6;
  if (shaking && hintKey !== 'hintMeasure') setHint('hintShake', true);
  else if (!shaking && hintKey === 'hintShake') setHint(view === 'cam' ? 'hintCam' : 'hintRun');
}
function drawOverlay(r, p, tot) {
  var ov = $('ov'), W = ov.clientWidth || innerWidth, H = ov.clientHeight || innerHeight, cx = W / 2, cy = H / 2;
  var colR = Math.abs(r) < OK_DEG ? '#3ddc97' : '#ffffff', colP = Math.abs(p) < OK_DEG ? '#3ddc97' : '#ffd400';
  var L = Math.min(W / 2 - 60, H * 0.42), pk = Math.min(H * 0.035, 14), py = Math.max(-10, Math.min(10, p)) * pk, aH = Math.min(H * 0.22, 150);
  ov.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  var o = '<g stroke="rgba(255,255,255,.5)" stroke-width="1">';
  for (var k = 1; k <= 2; k++) o += '<line x1="' + W * k / 3 + '" y1="0" x2="' + W * k / 3 + '" y2="' + H + '"/><line x1="0" y1="' + H * k / 3 + '" x2="' + W + '" y2="' + H * k / 3 + '"/>';
  o += '</g><g stroke="#fff" stroke-width="2.5" fill="none"><path d="M' + (cx - 34) + ' ' + (cy - 18) + ' h-10 v36 h10"/><path d="M' + (cx + 34) + ' ' + (cy - 18) + ' h10 v36 h-10"/></g>';
  o += '<g transform="rotate(' + (-r).toFixed(2) + ' ' + cx + ' ' + cy + ')"><line x1="' + (cx - L) + '" y1="' + cy + '" x2="' + (cx - 46) + '" y2="' + cy + '" stroke="' + colR + '" stroke-width="3"/>' +
    '<line x1="' + (cx + 46) + '" y1="' + cy + '" x2="' + (cx + L) + '" y2="' + cy + '" stroke="' + colR + '" stroke-width="3"/>' +
    '<path d="M' + (cx - L - 14) + ' ' + (cy - 7) + ' l12 7 l-12 7z" fill="' + colR + '"/><path d="M' + (cx + L + 14) + ' ' + (cy - 7) + ' l-12 7 l12 7z" fill="' + colR + '"/></g>';
  [-1, 1].forEach(function (sx) {
    var x = cx + sx * (L + 30);
    o += '<path d="M' + x + ' ' + (cy - aH / 2) + ' q' + sx * 14 + ' ' + aH / 2 + ' 0 ' + aH + '" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="8" stroke-linecap="round"/>';
    o += '<line x1="' + (x + sx * 2) + '" y1="' + cy + '" x2="' + (x + sx * 16) + '" y2="' + cy + '" stroke="#fff" stroke-width="1.5"/>';
    o += '<rect x="' + (x + sx * 7 - 7) + '" y="' + (cy - py - 2.5) + '" width="14" height="5" rx="2" fill="' + colP + '"/>';
  });
  if (tot < OK_DEG) o += '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="#3ddc97"/>';
  ov.innerHTML = o;
}
function renderStatic() {
  $('calState').textContent = t(cal.ok ? 'calOn' : 'calOff'); $('calState').classList.toggle('on', cal.ok);
  $('cal').textContent = t(cal1 ? 'cal2' : 'cal1');
  $('holdState').hidden = !hold; $('nums').classList.toggle('held', hold);
  $('cR').classList.toggle('held', hold); $('cP').classList.toggle('held', hold);
  if (hintKey) $('hint').textContent = t(hintKey);
  var ticks = '';
  for (var k = 0; k < 24; k++) {
    var L = k % 6 === 0 ? 8 : 4, a = k * 15 / D;
    ticks += '<line x1="' + (Math.sin(a) * 46).toFixed(1) + '" y1="' + (-Math.cos(a) * 46).toFixed(1) + '" x2="' + (Math.sin(a) * (46 - L)).toFixed(1) +
      '" y2="' + (-Math.cos(a) * (46 - L)).toFixed(1) + '" stroke="#4a4f57" stroke-width="1.5"/>';
  }
  $('gTicks').innerHTML = ticks;
}

// ---- Actions ----
function keepAwake() {
  if (!('wakeLock' in navigator)) return;
  navigator.wakeLock.request('screen').catch(function () { setHint('hintWakeFail', true); });
}
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && running) keepAwake(); });
// iOS asks for "Motion & Orientation" only from requestPermission() called inside a tap, and shows one prompt for both
// event types. Ask for motion first, inside the tap; the orientation request then resolves from the same grant.
// Calling both at once can make the second one reject on iOS, which used to end in a "denied" hint with no prompt shown.
// quiet: a call made without a tap (on load); it starts the sensors only where no prompt is needed or access was
// already granted, and changes no hint otherwise.
function ask(E) { return E && typeof E.requestPermission === 'function' ? E.requestPermission() : Promise.resolve('granted'); }
function start(quiet) {
  if (running) { keepAwake(); return Promise.resolve(true); }
  if (!('DeviceMotionEvent' in window)) { if (!quiet) setHint('hintNoSensor', true); return Promise.resolve(false); }
  return ask(window.DeviceMotionEvent).then(function (motion) {
    if (motion === 'denied') { if (!quiet) setHint('hintDenied', true); return false; }
    ask(window.DeviceOrientationEvent).catch(function () {});   // only yaw needs it
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOrientation);
    running = true;
    setTimeout(function () { if (!grav) setHint('hintNoData', true); }, 2500);
    keepAwake();
    $('start').hidden = true;
    setHint('hintRun');
    return true;
  }, function () { if (!quiet) setHint('hintDenied', true); return false; });
}
$('start').addEventListener('click', function () { start(false); });
// A tap anywhere on the readings starts too, so the prompt appears whatever the user tries first.
$('stage').addEventListener('click', function () { if (!running) start(false); });

function average(ms) {
  return new Promise(function (res) {
    var rs = [], ps = [], t0 = performance.now();
    (function tick() {
      var m = angles(); if (m) { rs.push(m.r); ps.push(m.p); }
      if (performance.now() - t0 < ms) setTimeout(tick, 40);
      else res(rs.length ? { r: rs.reduce(function (s, x) { return s + x; }, 0) / rs.length, p: ps.reduce(function (s, x) { return s + x; }, 0) / ps.length } : null);
    })();
  });
}
// Two-position reversal: turning the phone 180° about the vertical flips the true roll and pitch but not the phone's own
// offset, so the mean of the two readings is that offset.
var pressTimer = null, longPressed = false;
$('cal').addEventListener('pointerdown', function () {
  longPressed = false;
  pressTimer = setTimeout(function () {
    longPressed = true; cal = { r: 0, p: 0, ok: false }; cal1 = null;
    try { localStorage.removeItem('level-cal'); } catch (e) {}
    setHint('hintCalCleared'); renderStatic(); render();
  }, 800);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { $('cal').addEventListener(ev, function () { clearTimeout(pressTimer); }); });
$('cal').addEventListener('click', function () {
  if (longPressed) return;
  (grav ? Promise.resolve(true) : start(false)).then(function (ok) {
    if (!ok || !grav) return;
    setHint('hintMeasure');
    $('cal').disabled = true;
    average(1500).then(function (m) {
      $('cal').disabled = false;
      if (!m) { setHint('hintNoData', true); return; }
      if (!cal1) { cal1 = m; setHint('hintCal1Done'); }
      else {
        cal = { r: (cal1.r + m.r) / 2, p: (cal1.p + m.p) / 2, ok: true }; cal1 = null;
        try { localStorage.setItem('level-cal', JSON.stringify({ r: cal.r, p: cal.p })); } catch (e) {}
        setHint('hintCalDone');
      }
      renderStatic(); render();
    });
  });
});
function zeroYaw() { var h = heading(); if (h === null) { setHint(running ? 'hintNoData' : 'hintStart', true); return; } yaw0 = h; setHint('hintYawZero'); render(); }
function toggleHold() {
  hold = !hold; held = null;
  var m = angles(); if (hold && m) held = { r: m.r - (cal.ok ? cal.r : 0), p: m.p - (cal.ok ? cal.p : 0) };   // freeze what is on screen now
  renderStatic(); setHint(hold ? 'hintHold' : (view === 'cam' ? 'hintCam' : 'hintRun')); if (!hold) render(); }
// The readings are the controls: Roll or Pitch toggles hold, Yaw zeroes it (number view and camera bar alike).
// Before the sensors run, a tap on the stage starts them instead (see start()).
function tapTarget(el, fn) {
  el.addEventListener('click', function (e) { if (!running) return; e.stopPropagation(); fn(); });
  el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (running) fn(); else start(false); } });
}
['rRoll', 'rPitch', 'cR', 'cP'].forEach(function (id) { tapTarget($(id), toggleHold); });
['rYaw', 'cY'].forEach(function (id) { tapTarget($(id), zeroYaw); });

function setView(v) {
  view = v;
  Array.prototype.forEach.call($('viewSeg').children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === v); });
  $('nums').hidden = v !== 'nums'; $('cam').hidden = v !== 'cam';
  if (v === 'cam') {
    start(false).then(function (ok) {
      if (!ok) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setHint('hintCamFail', true); return; }
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (s) {
        if (view !== 'cam') { s.getTracks().forEach(function (tr) { tr.stop(); }); return; }
        stream = s; $('vid').srcObject = s; setHint('hintCam'); render();
      }, function () { setHint('hintCamFail', true); });
    });
  } else {
    if (stream) { stream.getTracks().forEach(function (tr) { tr.stop(); }); stream = null; }
    setHint(running ? 'hintRun' : 'hintStart');
  }
}
Array.prototype.forEach.call($('viewSeg').children, function (b) { b.addEventListener('click', function () { setView(b.getAttribute('data-v')); }); });
window.addEventListener('resize', function () { render(); });

applyI18n();
setHint('hintStart');
start(true);   // Android and desktop need no prompt; on iOS this works only if access was already granted
// Installable app: offline cache (only where a service worker can run: https or localhost).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(function () {});
}
