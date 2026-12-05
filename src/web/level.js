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
var BUB_R = 38, BUB_MAX = 5;   // bubble travel (svg units) and the tilt that reaches the edge
function bubR(deg) { return BUB_R * Math.sqrt(deg / BUB_MAX); }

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
    roll: 'Roll（左右）', rollD: '右邊高為 +；點一下凍結', pitch: 'Pitch（俯仰）', pitchD: '鏡頭朝上為 +；點一下凍結',
    yaw: 'Yaw（轉向）', yawD: '相對值，順時針為 +；點一下歸零', total: '總傾斜', totalD: '泡泡偏向較高的一側；內圈 0.1°',
    viewAria: '顯示', viewNums: '數值', viewCam: '相機', start: '開始',
    cal: '校正', calDone: '完成', calReset: '重設', calOn: '已校正', calOff: '未校正', held: '凍結中', holdAria: 'Roll 與 Pitch：點一下凍結或解除', yawZeroAria: 'Yaw：點一下歸零',
    hintStart: '按「開始」或點一下數字，並在跳出的視窗允許「動作與方向」。手機像相機一樣拿：直拿、橫拿都可以，螢幕朝自己。',
    hintRun: '讀取中。要準到 0.1° 請先校正：手機固定在雲台上，按「校正」後慢慢轉 Pan。',
    hintNoData: '收不到感測器資料：請用 https 網址，並在 Safari／Chrome 直接開啟，不要在其他 App 內開。',
    hintDenied: '感測器權限被拒：請到瀏覽器的網站設定允許「動作與方向」，再重新整理。',
    hintNoSensor: '這個瀏覽器讀不到動作感測器。',
    hintCalTurn: '慢慢轉 Pan：已轉 {deg}°。轉滿一圈自動完成；轉過 90° 也可以按「完成」。',
    hintCalShort: '只轉了 {deg}°，至少要 90°。已取消，請再試一次。',
    hintCalNoisy: '讀數不穩（殘差 {rms}°），沒有存。請把手機夾牢、轉慢一點再試。',
    hintCalDone: '校正完成：扣除手機偏差 Roll {r}°、Pitch {p}°（校正時腳架傾斜 {tilt}°）。之後會記住。',
    hintCalNoYaw: '讀不到方向感測器，沒辦法用轉 Pan 校正。',
    hintCalReset: '已恢復預設：不扣任何偏差。',
    hintShake: '手機在晃動，請放穩。',
    hintCam: '相機模式：長線是水平線（Roll），兩側小標記是 Pitch；對準時變綠。',
    hintCamFail: '開不了相機：需要 https 網址並允許相機權限。',
    hintHold: '已凍結 Roll 與 Pitch，再點一次解除。', hintYawZero: 'Yaw 已歸零。Yaw 會隨時間慢慢漂移，用前再歸零一次。',
    hintWakeFail: '提醒：無法自動保持螢幕常亮，請在手機設定中暫時關閉自動鎖定。'
  },
  en: {
    appTitle: 'Level', homeAria: 'Home',
    roll: 'Roll (side to side)', rollD: '+ when the right side is higher. Tap to hold', pitch: 'Pitch (up and down)', pitchD: '+ when the lens points up. Tap to hold',
    yaw: 'Yaw (turn)', yawD: 'Relative, + clockwise. Tap to zero', total: 'Total tilt', totalD: 'The bubble drifts to the high side; inner ring 0.1°',
    viewAria: 'View', viewNums: 'Numbers', viewCam: 'Camera', start: 'Start',
    cal: 'Calibrate', calDone: 'Done', calReset: 'Reset', calOn: 'Calibrated', calOff: 'Not calibrated', held: 'Held', holdAria: 'Roll and pitch: tap to hold or release', yawZeroAria: 'Yaw: tap to zero',
    hintStart: 'Tap “Start” or the readings, then allow “Motion & Orientation” when asked. Hold the phone like a camera, upright or sideways, screen facing you.',
    hintRun: 'Reading. For 0.1° accuracy, calibrate first: fix the phone on the head, tap “Calibrate” and pan slowly.',
    hintNoData: 'No sensor data: open the page from an https address, directly in Safari or Chrome, not inside another app.',
    hintDenied: 'Sensor access was denied: allow “Motion & Orientation” in the browser’s site settings, then reload.',
    hintNoSensor: 'This browser cannot read the motion sensors.',
    hintCalTurn: 'Pan slowly: {deg}° so far. A full turn finishes by itself; past 90° you can tap “Done”.',
    hintCalShort: 'Only {deg}° turned; at least 90° is needed. Cancelled, try again.',
    hintCalNoisy: 'The readings were unsteady ({rms}° residual), nothing saved. Clamp the phone firmly and pan more slowly.',
    hintCalDone: 'Calibrated: removing the phone’s offset of roll {r}°, pitch {p}° (the head was tilted {tilt}° meanwhile). Remembered.',
    hintCalNoYaw: 'No orientation sensor, so pan calibration is not possible.',
    hintCalReset: 'Back to default: no offset removed.',
    hintShake: 'The phone is moving; hold it still.',
    hintCam: 'Camera view: the long line is the horizon (roll), the side marks show pitch; they turn green when level.',
    hintCamFail: 'Cannot open the camera: it needs an https address and camera permission.',
    hintHold: 'Roll and pitch are held; tap again to release.', hintYawZero: 'Yaw set to 0. Yaw drifts slowly; zero it again before use.',
    hintWakeFail: 'Note: the screen cannot be kept on automatically; turn off auto-lock in the phone’s settings for now.'
  },
  ja: {
    appTitle: '水準器', homeAria: 'ホーム',
    roll: 'ロール（左右）', rollD: '右が高いと +。タップで固定', pitch: 'ピッチ（上下）', pitchD: 'レンズが上向きで +。タップで固定',
    yaw: 'ヨー（向き）', yawD: '相対値、時計回りが +。タップで 0 に', total: '合計の傾き', totalD: '泡は高い側へ寄ります。内側の円が 0.1°',
    viewAria: '表示', viewNums: '数値', viewCam: 'カメラ', start: '開始',
    cal: '校正', calDone: '完了', calReset: 'リセット', calOn: '校正済み', calOff: '未校正', held: '固定中', holdAria: 'ロールとピッチ：タップで固定／解除', yawZeroAria: 'ヨー：タップで 0 に',
    hintStart: '「開始」か数値をタップし、表示されたら「モーションと画面の向き」を許可してください。カメラのように縦でも横でも構え、画面を自分に向けます。',
    hintRun: '読み取り中。0.1° の精度には校正が必要です：雲台に固定し「校正」を押してゆっくりパンします。',
    hintNoData: 'センサーのデータが届きません：https のアドレスで、Safari／Chrome から直接開いてください（他のアプリ内では不可）。',
    hintDenied: 'センサーへのアクセスが拒否されました：ブラウザのサイト設定で「モーションと画面の向き」を許可し、再読み込みしてください。',
    hintNoSensor: 'このブラウザではモーションセンサーを読み取れません。',
    hintCalTurn: 'ゆっくりパン：{deg}° 回転。一周で自動的に完了。90° 以上なら「完了」も押せます。',
    hintCalShort: '{deg}° しか回っていません（90° 以上必要）。中止しました。もう一度どうぞ。',
    hintCalNoisy: '読み取りが不安定（残差 {rms}°）なので保存しませんでした。しっかり固定し、ゆっくり回してください。',
    hintCalDone: '校正しました：ロール {r}°、ピッチ {p}° のずれを差し引きます（校正中の雲台の傾き {tilt}°）。記憶します。',
    hintCalNoYaw: '方位センサーが読めないため、パン校正はできません。',
    hintCalReset: '初期状態に戻しました：ずれは差し引きません。',
    hintShake: 'スマートフォンが動いています。静止させてください。',
    hintCam: 'カメラ表示：長い線が水平線（ロール）、両側の印がピッチです。水平になると緑になります。',
    hintCamFail: 'カメラを開けません：https のアドレスとカメラの許可が必要です。',
    hintHold: 'ロールとピッチを固定しました。もう一度タップで解除します。', hintYawZero: 'ヨーを 0 にしました。ヨーは少しずつずれるので、使う前に再度 0 にしてください。',
    hintWakeFail: '注意：画面を自動で点灯したままにできません。端末の設定で自動ロックを一時的にオフにしてください。'
  },
  ko: {
    appTitle: '수평계', homeAria: '홈',
    roll: '롤(좌우)', rollD: '오른쪽이 높으면 +. 누르면 고정', pitch: '피치(상하)', pitchD: '렌즈가 위를 향하면 +. 누르면 고정',
    yaw: '요(방향)', yawD: '상대값, 시계 방향이 +. 누르면 0', total: '전체 기울기', totalD: '거품은 높은 쪽으로 갑니다. 안쪽 원이 0.1°',
    viewAria: '보기', viewNums: '숫자', viewCam: '카메라', start: '시작',
    cal: '보정', calDone: '완료', calReset: '초기화', calOn: '보정됨', calOff: '보정 안 됨', held: '고정됨', holdAria: '롤과 피치: 눌러서 고정 또는 해제', yawZeroAria: '요: 눌러서 0으로',
    hintStart: '"시작"이나 숫자를 누르고, 창이 뜨면 "동작 및 방향"을 허용하세요. 카메라처럼 세로나 가로로 들고 화면이 자신을 향하게 합니다.',
    hintRun: '읽는 중. 0.1° 정확도가 필요하면 먼저 보정하세요: 헤드에 고정하고 "보정"을 누른 뒤 천천히 팬하세요.',
    hintNoData: '센서 데이터가 없습니다: https 주소로, 다른 앱 안이 아닌 Safari／Chrome에서 직접 여세요.',
    hintDenied: '센서 접근이 거부되었습니다: 브라우저의 사이트 설정에서 "동작 및 방향"을 허용한 뒤 새로고침하세요.',
    hintNoSensor: '이 브라우저는 동작 센서를 읽을 수 없습니다.',
    hintCalTurn: '천천히 팬: {deg}° 회전. 한 바퀴면 자동 완료, 90° 이상이면 "완료"를 눌러도 됩니다.',
    hintCalShort: '{deg}°만 돌렸습니다(90° 이상 필요). 취소했으니 다시 시도하세요.',
    hintCalNoisy: '읽기가 불안정해(잔차 {rms}°) 저장하지 않았습니다. 휴대폰을 단단히 고정하고 더 천천히 돌리세요.',
    hintCalDone: '보정 완료: 롤 {r}°, 피치 {p}°의 오차를 뺍니다(보정 중 헤드 기울기 {tilt}°). 기억합니다.',
    hintCalNoYaw: '방향 센서를 읽을 수 없어 팬 보정을 할 수 없습니다.',
    hintCalReset: '기본값으로 되돌렸습니다: 오차를 빼지 않습니다.',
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
var cal = { r: 0, p: 0, ok: false }, yaw0 = 0, hintVars = null;
var rawHead = null, calRun = null;   // unsmoothed heading (radians), and the pan calibration in progress
var held = null, hold = false, view = 'nums', stream = null, running = false, hintKey = 'hintStart';
try { var sv = JSON.parse(localStorage.getItem('level-cal-v2') || 'null'); if (sv && typeof sv.r === 'number' && typeof sv.p === 'number') cal = { r: sv.r, p: sv.p, ok: true }; } catch (e) {}

function setHint(key, warn, vars) { hintKey = key; hintVars = vars || null; $('hint').textContent = key ? t(key, hintVars) : ''; $('hint').classList.toggle('warn', !!warn); }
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
  if (calRun) calSample(v);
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
  rawHead = h;
  hs = hs === null ? Math.sin(h) : hs + SMOOTH * (Math.sin(h) - hs);
  hc = hc === null ? Math.cos(h) : hc + SMOOTH * (Math.cos(h) - hc);
}
function heading() { return hs === null ? null : ((Math.atan2(hs, hc) * D) % 360 + 360) % 360; }
// Roll: tilt within the screen plane, + when the right side is higher. Pitch: elevation of the rear camera's axis above the
// horizon, + when the lens points up (the screen then faces slightly down, so the up vector's z, out of the screen, is < 0).
function rollOf(v) { return Math.atan2(v[0], v[1]) * D; }
function pitchOf(v) { return -Math.atan2(v[2], Math.hypot(v[0], v[1])) * D; }
function angles() {
  if (!grav) return null;
  var x = grav[0], y = grav[1], z = grav[2], n = Math.hypot(x, y, z);
  return { r: rollOf(grav), p: pitchOf(grav), n: n };
}

// ---- Rendering ----
var sgn = function (v, d) { var s = v.toFixed(d); if (Number(s) === 0) s = (0).toFixed(d); return (s.charAt(0) === '-' ? '' : '+') + s; };   // no “-0.0”
function setVal(el, text) { el.firstChild.nodeValue = text; }
// Every block uses the same rule: green within OK_DEG of zero, back to its colour past 1.5 × OK_DEG (so noise at the
// edge doesn't flicker), with one green pulse and a short vibration (where supported) on reaching zero.
var zeroState = {};
function atZero(id, dev) {
  var was = !!zeroState[id], now = was ? dev < OK_DEG * 1.5 : dev < OK_DEG;
  if (now === was) return;
  zeroState[id] = now; var el = $(id);
  el.classList.toggle('ok', now);
  if (now && running) {
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
    if (navigator.vibrate) try { navigator.vibrate(10); } catch (e) {}
  }
}
function render() {
  var m = angles(); if (!m) return;
  // Hold freezes roll and pitch only; yaw keeps updating.
  if (!hold || !held) held = { r: m.r - (cal.ok ? cal.r : 0), p: m.p - (cal.ok ? cal.p : 0) };
  var r = held.r, p = held.p, tot = Math.hypot(r, p), h = heading();
  var y = h === null ? null : ((h - yaw0 + 540) % 360) - 180;
  setVal($('vRoll'), sgn(r, 2)); setVal($('vPitch'), sgn(p, 2)); setVal($('vYaw'), y === null ? '---.-' : sgn(y, 1));
  setVal($('vTot'), tot.toFixed(2));
  atZero('rRoll', Math.abs(r)); atZero('rPitch', Math.abs(p)); atZero('rYaw', y === null ? Infinity : Math.abs(y)); atZero('rTot', tot);
  // Bubble: drifts to the high side, seen from above with "away from you" at the top (right side high → right;
  // lens up → the far side is high → up). Square-root scale so 0.1° is still visible; edge at 5°.
  var k = BUB_R * Math.sqrt(Math.min(tot, BUB_MAX) / BUB_MAX) / (tot || 1);
  $('gBub').setAttribute('cx', (r * k).toFixed(2)); $('gBub').setAttribute('cy', (-p * k).toFixed(2));
  $('gRoll').setAttribute('transform', 'rotate(' + (-r * 4).toFixed(2) + ')');
  // Pitch dial: the horizon as the camera sees it; lens up moves the horizon down.
  $('gPitch').setAttribute('transform', 'translate(0 ' + Math.max(-40, Math.min(40, p * 4)).toFixed(2) + ')');
  $('gYaw').setAttribute('transform', 'rotate(' + (y === null ? 0 : y).toFixed(1) + ')');
  $('cR').textContent = 'R ' + sgn(r, 2) + '°'; $('cP').textContent = 'P ' + sgn(p, 2) + '°'; $('cY').textContent = 'Y ' + (y === null ? '--' : sgn(y, 1)) + '°';
  if (view === 'cam') drawOverlay(r, p, tot);
  var shaking = m.n < 8 || m.n > 11.6;
  if (shaking && !calRun) setHint('hintShake', true);
  else if (!shaking && hintKey === 'hintShake') setHint(view === 'cam' ? 'hintCam' : 'hintRun');
}
function drawOverlay(r, p, tot) {
  var ov = $('ov'), W = ov.clientWidth || innerWidth, H = ov.clientHeight || innerHeight, cx = W / 2, cy = H / 2;
  var colR = Math.abs(r) < OK_DEG ? '#3ddc97' : '#ffffff', colP = Math.abs(p) < OK_DEG ? '#3ddc97' : '#ffd400';
  var L = Math.min(W / 2 - 60, H * 0.42), pk = Math.min(H * 0.035, 14), py = -Math.max(-10, Math.min(10, p)) * pk, aH = Math.min(H * 0.22, 150);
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
  $('cal').textContent = t(calRun ? 'calDone' : 'cal');
  $('calReset').hidden = !cal.ok || !!calRun;
  $('holdState').hidden = !hold; $('nums').classList.toggle('held', hold);
  $('cR').classList.toggle('held', hold); $('cP').classList.toggle('held', hold);
  if (hintKey) $('hint').textContent = t(hintKey, hintVars);
  var ticks = '';
  for (var k = 0; k < 24; k++) {
    var L = k % 6 === 0 ? 8 : 4, a = k * 15 / D;
    ticks += '<line x1="' + (Math.sin(a) * 46).toFixed(1) + '" y1="' + (-Math.cos(a) * 46).toFixed(1) + '" x2="' + (Math.sin(a) * (46 - L)).toFixed(1) +
      '" y2="' + (-Math.cos(a) * (46 - L)).toFixed(1) + '" stroke="#4a4f57" stroke-width="2"/>';
  }
  $('gTicks').innerHTML = ticks;
  [['ring01', 0.1], ['ring05', 0.5], ['ring2', 2]].forEach(function (q) { $(q[0]).setAttribute('r', bubR(q[1]).toFixed(1)); });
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

// ---- Pan calibration ----
// With the phone clamped on a head, panning turns the head's own tilt T around in the phone's frame while the phone's
// offset o (sensor, case, clamp) stays put, so the readings trace a circle: (r, p)(θ) = o + rot(±θ)·T. θ comes from the
// orientation sensor, which makes the model linear in (o_r, o_p, a, b); a least-squares fit over the whole arc gives the
// centre o. Any arc from 90° works (wider is better), the head needn't be level and the turn needn't be even or exact.
// The rotation's handedness depends on the platform's sensor conventions, so both are fitted and the better one kept.
var MIN_SPAN = 90, FULL_SPAN = 350, MAX_RMS = 0.2;
function calSample(v) {
  var n = Math.hypot(v[0], v[1], v[2]);
  if (rawHead === null || Math.abs(n - 9.81) > 0.3) return;                                // moving: not pure gravity
  if (grav && Math.hypot(v[0] - grav[0], v[1] - grav[1], v[2] - grav[2]) > 0.25) return;   // a jolt
  var d = rawHead - calRun.last; d = Math.atan2(Math.sin(d), Math.cos(d));
  calRun.last = rawHead; calRun.th += d;
  calRun.lo = Math.min(calRun.lo, calRun.th); calRun.hi = Math.max(calRun.hi, calRun.th);
  calRun.pts.push([calRun.th, rollOf(v), pitchOf(v)]);
  var span = (calRun.hi - calRun.lo) * D, now = performance.now();
  if (span >= FULL_SPAN) { finishCal(); return; }
  if (now - calRun.shown > 200) { calRun.shown = now; setHint('hintCalTurn', false, { deg: Math.round(span) }); }
}
function solve4(A, y) {   // Gaussian elimination with partial pivoting
  var M = A.map(function (row, i) { return row.concat([y[i]]); }), n = 4, i, j, k;
  for (i = 0; i < n; i++) {
    var piv = i; for (k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[piv][i])) piv = k;
    var tmp = M[i]; M[i] = M[piv]; M[piv] = tmp;
    if (Math.abs(M[i][i]) < 1e-9) return null;
    for (k = i + 1; k < n; k++) { var f = M[k][i] / M[i][i]; for (j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  var x = [0, 0, 0, 0];
  for (i = n - 1; i >= 0; i--) { var s = M[i][n]; for (j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}
function fitCircle(pts, hand) {
  var A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], y = [0, 0, 0, 0], rows = [];
  pts.forEach(function (q) {
    var c = Math.cos(q[0]), s = Math.sin(q[0]) * hand;
    rows.push([[1, 0, c, -s], q[1]], [[0, 1, s, c], q[2]]);   // r = o_r + a·cos − b·sin ;  p = o_p + a·sin + b·cos
  });
  rows.forEach(function (rw) { for (var i = 0; i < 4; i++) { y[i] += rw[0][i] * rw[1]; for (var j = 0; j < 4; j++) A[i][j] += rw[0][i] * rw[0][j]; } });
  var x = solve4(A, y); if (!x) return null;
  var ss = 0; rows.forEach(function (rw) { var e = rw[1]; for (var i = 0; i < 4; i++) e -= rw[0][i] * x[i]; ss += e * e; });
  return { r: x[0], p: x[1], tilt: Math.hypot(x[2], x[3]), rms: Math.sqrt(ss / rows.length) };
}
function startCal() {
  if (rawHead === null) { setHint('hintCalNoYaw', true); return; }
  calRun = { pts: [], th: 0, lo: 0, hi: 0, last: rawHead, shown: 0 };
  setHint('hintCalTurn', false, { deg: 0 }); renderStatic();
}
function finishCal() {
  var run = calRun, span = (run.hi - run.lo) * D; calRun = null;
  if (span < MIN_SPAN) { setHint('hintCalShort', true, { deg: Math.round(span) }); renderStatic(); return; }
  var a = fitCircle(run.pts, 1), b = fitCircle(run.pts, -1), f = !a ? b : !b ? a : (a.rms <= b.rms ? a : b);
  if (!f || f.rms > MAX_RMS) { setHint('hintCalNoisy', true, { rms: f ? f.rms.toFixed(2) : '?' }); renderStatic(); return; }
  cal = { r: f.r, p: f.p, ok: true }; held = null;
  try { localStorage.setItem('level-cal-v2', JSON.stringify({ r: cal.r, p: cal.p })); } catch (e) {}
  setHint('hintCalDone', false, { r: sgn(f.r, 2), p: sgn(f.p, 2), tilt: f.tilt.toFixed(2) });
  renderStatic(); render();
}
$('cal').addEventListener('click', function () {
  if (calRun) { finishCal(); return; }
  (grav ? Promise.resolve(true) : start(false)).then(function (ok) { if (ok && grav) startCal(); else if (ok) setHint('hintNoData', true); });
});
// Back to the default: no offset removed.
$('calReset').addEventListener('click', function () {
  cal = { r: 0, p: 0, ok: false }; held = null;
  try { localStorage.removeItem('level-cal-v2'); } catch (e) {}
  setHint('hintCalReset'); renderStatic(); render();
});
function zeroYaw() { var h = heading(); if (h === null) { setHint(running ? 'hintNoData' : 'hintStart', true); return; } yaw0 = h; setHint('hintYawZero'); render(); }
function toggleHold() {
  hold = !hold; held = null;
  var m = angles(); if (hold && m) held = { r: m.r - (cal.ok ? cal.r : 0), p: m.p - (cal.ok ? cal.p : 0) };   // freeze what is on screen now
  renderStatic(); setHint(hold ? 'hintHold' : (view === 'cam' ? 'hintCam' : 'hintRun')); if (!hold) render(); }
// The readings are the controls: Roll, Pitch or the total tilt toggles hold, Yaw zeroes it (number view and camera bar alike).
// Before the sensors run, a tap on the stage starts them instead (see start()).
// A short yellow flash on the tapped reading, plus a tick of vibration where the phone supports it (not iOS Safari).
function flash(el) {
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
}
function tapTarget(el, fn) {
  el.addEventListener('click', function (e) { if (!running) return; e.stopPropagation(); fn(); flash(el); });
  el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (running) { fn(); flash(el); } else start(false); } });
}
['rRoll', 'rPitch', 'rTot', 'cR', 'cP'].forEach(function (id) { tapTarget($(id), toggleHold); });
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
