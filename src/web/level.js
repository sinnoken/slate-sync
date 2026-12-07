// level.js — 水平儀頁面：用手機的加速度計（重力方向）量 Roll／Pitch，用方向感測器量相對 Yaw；可開後鏡頭疊上電子水平。
// 建置時由 scripts/build.mjs 打包後內嵌進 src/web/sync-level.html。
//
// 角度定義（以螢幕目前的方向為準，直拿、橫拿都一樣）：
//   Roll：螢幕平面內的傾斜，右邊高為 +。Pitch：鏡頭（手機背面）的仰角，朝上為 +。Yaw：手機背面（鏡頭）的水平朝向，順時針為 +，只有相對值。
// 手機直立時方向感測器的 beta／gamma 會遇到萬向鎖，所以 Roll／Pitch 直接由重力向量計算；Yaw 由完整旋轉矩陣算鏡頭方向。
// 不碰 DOM 的計算在 level-math.js。
import { corrected, fitCircle, headingDeg, headingOf, heldAfterCal, pitchOf, rollOf, toScreen, totalTilt, yawOf } from './level-math.js';
import { cameraController, pictureState } from './level-camera.js';

var $ = function (id) { return document.getElementById(id); };
var D = 180 / Math.PI;
var SMOOTH = 0.12;        // exponential smoothing factor per sensor event
var OK_DEG = 0.1;         // a reading within this many degrees counts as level
var BUB_R = 17.8, BUB_MAX = 5;   // bubble travel (svg units) and the tilt that reaches the edge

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
    roll: 'Roll（左右）', pitch: 'Pitch（俯仰）',
    yaw: 'Yaw（轉向）', total: '總傾斜',
    viewAria: '顯示', viewNums: '數值', viewCam: '相機', start: '開始',
    cal: '校正', calDone: '完成', calReset: '重設', calOn: '已校正', calOff: '未校正', held: '凍結中', dialAria: '儀表', holdHelp: '點一下凍結或解除 Roll 與 Pitch', yawHelp: '點一下把 Yaw 歸零',
    hintStart: '按「開始」或點一下數字，並在跳出的視窗允許「動作與方向」。手機像相機一樣拿：直拿、橫拿都可以，螢幕朝自己。',
    hintRun: '讀取中。要準到 0.1° 請先校正：手機固定在雲台上，按「校正」後慢慢轉 Pan。',
    hintRunCal: '讀取中。點數值凍結 Roll 與 Pitch，點 Yaw 歸零，點空白處隱藏按鈕。',
    hintNoData: '收不到感測器資料：請用 https 網址，並在 Safari／Chrome 直接開啟，不要在其他 App 內開；橫拿時請先關閉螢幕方向鎖定。',
    hintDenied: '感測器權限被拒：請到瀏覽器的網站設定允許「動作與方向」，再重新整理。',
    hintNoSensor: '這個瀏覽器讀不到動作感測器。',
    hintCalTurn: '慢慢轉 Pan：已轉 {deg}°。轉滿一圈自動完成；轉過 90° 也可以按「完成」。',
    hintCalShort: '只轉了 {deg}°，至少要 90°。已取消，請再試一次。',
    hintCalNoisy: '讀數不穩（殘差 {rms}°），沒有存。請把手機夾牢、轉慢一點再試。',
    hintCalDone: '校正完成：扣除手機偏差 Roll {r}°、Pitch {p}°（校正時腳架傾斜 {tilt}°）。之後會記住。',
    hintCalNoYaw: '讀不到方向感測器，沒辦法用轉 Pan 校正。',
    hintCalReset: '已恢復預設：不扣任何偏差。',
    hintShake: '手機在晃動，請放穩。',
    hintCam: '相機模式：長線是水平線（Roll），兩側標記是 Pitch，對準時變綠；點畫面可隱藏按鈕。',
    hintCamFail: '開不了相機（{err}）：需要 https 網址並允許相機權限。',
    hintCamNoPicture: '相機已開啟但沒有畫面：{info}',
    hintCamTap: '點一下畫面開始顯示相機預覽。',
    hintCamDark: '相機畫面全黑：鏡頭可能被遮住，或選到不能用的鏡頭（{info}）。',
    hintHold: '已凍結 Roll 與 Pitch，再點一次解除。', hintYawZero: 'Yaw 已歸零。Yaw 會隨時間慢慢漂移，用前再歸零一次。',
    hintWakeFail: '提醒：無法自動保持螢幕常亮，請在手機設定中暫時關閉自動鎖定。'
  },
  en: {
    appTitle: 'Level', homeAria: 'Home',
    roll: 'Roll', pitch: 'Pitch',
    yaw: 'Yaw', total: 'Total tilt',
    viewAria: 'View', viewNums: 'Numbers', viewCam: 'Camera', start: 'Start',
    cal: 'Calibrate', calDone: 'Done', calReset: 'Reset', calOn: 'Calibrated', calOff: 'Not calibrated', held: 'Held', dialAria: 'Dial', holdHelp: 'Tap to hold or release roll and pitch', yawHelp: 'Tap to set yaw to 0',
    hintStart: 'Tap “Start” or the readings, then allow “Motion & Orientation” when asked. Hold the phone like a camera, upright or sideways, screen facing you.',
    hintRun: 'Reading. For 0.1° accuracy, calibrate first: fix the phone on the head, tap “Calibrate” and pan slowly.',
    hintRunCal: 'Reading. Tap a reading to hold roll and pitch, tap Yaw to zero it, tap an empty spot to hide the buttons.',
    hintNoData: 'No sensor data: open the page from an https address, directly in Safari or Chrome, not inside another app; to hold it sideways, turn off the screen rotation lock first.',
    hintDenied: 'Sensor access was denied: allow “Motion & Orientation” in the browser’s site settings, then reload.',
    hintNoSensor: 'This browser cannot read the motion sensors.',
    hintCalTurn: 'Pan slowly: {deg}° so far. A full turn finishes by itself; past 90° you can tap “Done”.',
    hintCalShort: 'Only {deg}° turned; at least 90° is needed. Cancelled, try again.',
    hintCalNoisy: 'The readings were unsteady ({rms}° residual), nothing saved. Clamp the phone firmly and pan more slowly.',
    hintCalDone: 'Calibrated: removing the phone’s offset of roll {r}°, pitch {p}° (the head was tilted {tilt}° meanwhile). Remembered.',
    hintCalNoYaw: 'No orientation sensor, so pan calibration is not possible.',
    hintCalReset: 'Back to default: no offset removed.',
    hintShake: 'The phone is moving; hold it still.',
    hintCam: 'Camera view: the long line is the horizon (roll), the side marks show pitch, green when level; tap the picture to hide the buttons.',
    hintCamFail: 'Cannot open the camera ({err}): it needs an https address and camera permission.',
    hintCamNoPicture: 'The camera is on but shows no picture: {info}',
    hintCamTap: 'Tap the screen to show the camera preview.',
    hintCamDark: 'The camera picture is black: the lens may be covered, or an unusable lens was picked ({info}).',
    hintHold: 'Roll and pitch are held; tap again to release.', hintYawZero: 'Yaw set to 0. Yaw drifts slowly; zero it again before use.',
    hintWakeFail: 'Note: the screen cannot be kept on automatically; turn off auto-lock in the phone’s settings for now.'
  },
  ja: {
    appTitle: '水準器', homeAria: 'ホーム',
    roll: 'ロール（左右）', pitch: 'ピッチ（上下）',
    yaw: 'ヨー（向き）', total: '合計の傾き',
    viewAria: '表示', viewNums: '数値', viewCam: 'カメラ', start: '開始',
    cal: '校正', calDone: '完了', calReset: 'リセット', calOn: '校正済み', calOff: '未校正', held: '固定中', dialAria: 'メーター', holdHelp: 'タップでロールとピッチを固定／解除', yawHelp: 'タップでヨーを 0 に',
    hintStart: '「開始」か数値をタップし、表示されたら「モーションと画面の向き」を許可してください。カメラのように縦でも横でも構え、画面を自分に向けます。',
    hintRun: '読み取り中。0.1° の精度には校正が必要です：雲台に固定し「校正」を押してゆっくりパンします。',
    hintRunCal: '読み取り中。数値をタップでロールとピッチを固定、ヨーをタップで 0、空いている所をタップでボタンを隠します。',
    hintNoData: 'センサーのデータが届きません：https のアドレスで、Safari／Chrome から直接開いてください（他のアプリ内では不可）。横向きで使うときは先に画面の回転ロックをオフにしてください。',
    hintDenied: 'センサーへのアクセスが拒否されました：ブラウザのサイト設定で「モーションと画面の向き」を許可し、再読み込みしてください。',
    hintNoSensor: 'このブラウザではモーションセンサーを読み取れません。',
    hintCalTurn: 'ゆっくりパン：{deg}° 回転。一周で自動的に完了。90° 以上なら「完了」も押せます。',
    hintCalShort: '{deg}° しか回っていません（90° 以上必要）。中止しました。もう一度どうぞ。',
    hintCalNoisy: '読み取りが不安定（残差 {rms}°）なので保存しませんでした。しっかり固定し、ゆっくり回してください。',
    hintCalDone: '校正しました：ロール {r}°、ピッチ {p}° のずれを差し引きます（校正中の雲台の傾き {tilt}°）。記憶します。',
    hintCalNoYaw: '方位センサーが読めないため、パン校正はできません。',
    hintCalReset: '初期状態に戻しました：ずれは差し引きません。',
    hintShake: 'スマートフォンが動いています。静止させてください。',
    hintCam: 'カメラ表示：長い線が水平線（ロール）、両側の印がピッチで、水平になると緑。映像をタップでボタンを隠します。',
    hintCamFail: 'カメラを開けません（{err}）：https のアドレスとカメラの許可が必要です。',
    hintCamNoPicture: 'カメラは起動していますが映像がありません：{info}',
    hintCamTap: '画面をタップするとカメラのプレビューが表示されます。',
    hintCamDark: 'カメラの映像が真っ黒です：レンズがふさがれているか、使えないレンズが選ばれています（{info}）。',
    hintHold: 'ロールとピッチを固定しました。もう一度タップで解除します。', hintYawZero: 'ヨーを 0 にしました。ヨーは少しずつずれるので、使う前に再度 0 にしてください。',
    hintWakeFail: '注意：画面を自動で点灯したままにできません。端末の設定で自動ロックを一時的にオフにしてください。'
  },
  ko: {
    appTitle: '수평계', homeAria: '홈',
    roll: '롤(좌우)', pitch: '피치(상하)',
    yaw: '요(방향)', total: '전체 기울기',
    viewAria: '보기', viewNums: '숫자', viewCam: '카메라', start: '시작',
    cal: '보정', calDone: '완료', calReset: '초기화', calOn: '보정됨', calOff: '보정 안 됨', held: '고정됨', dialAria: '계기판', holdHelp: '눌러서 롤과 피치를 고정 또는 해제', yawHelp: '눌러서 요를 0으로',
    hintStart: '"시작"이나 숫자를 누르고, 창이 뜨면 "동작 및 방향"을 허용하세요. 카메라처럼 세로나 가로로 들고 화면이 자신을 향하게 합니다.',
    hintRun: '읽는 중. 0.1° 정확도가 필요하면 먼저 보정하세요: 헤드에 고정하고 "보정"을 누른 뒤 천천히 팬하세요.',
    hintRunCal: '읽는 중. 숫자를 누르면 롤과 피치를 고정, 요를 누르면 0, 빈 곳을 누르면 버튼을 숨깁니다.',
    hintNoData: '센서 데이터가 없습니다: https 주소로, 다른 앱 안이 아닌 Safari／Chrome에서 직접 여세요. 가로로 들 때는 먼저 화면 회전 잠금을 끄세요.',
    hintDenied: '센서 접근이 거부되었습니다: 브라우저의 사이트 설정에서 "동작 및 방향"을 허용한 뒤 새로고침하세요.',
    hintNoSensor: '이 브라우저는 동작 센서를 읽을 수 없습니다.',
    hintCalTurn: '천천히 팬: {deg}° 회전. 한 바퀴면 자동 완료, 90° 이상이면 "완료"를 눌러도 됩니다.',
    hintCalShort: '{deg}°만 돌렸습니다(90° 이상 필요). 취소했으니 다시 시도하세요.',
    hintCalNoisy: '읽기가 불안정해(잔차 {rms}°) 저장하지 않았습니다. 휴대폰을 단단히 고정하고 더 천천히 돌리세요.',
    hintCalDone: '보정 완료: 롤 {r}°, 피치 {p}°의 오차를 뺍니다(보정 중 헤드 기울기 {tilt}°). 기억합니다.',
    hintCalNoYaw: '방향 센서를 읽을 수 없어 팬 보정을 할 수 없습니다.',
    hintCalReset: '기본값으로 되돌렸습니다: 오차를 빼지 않습니다.',
    hintShake: '휴대폰이 움직이고 있습니다. 고정해 주세요.',
    hintCam: '카메라 보기: 긴 선이 수평선(롤), 양쪽 표시가 피치이며 수평이면 초록색. 화면을 누르면 버튼을 숨깁니다.',
    hintCamFail: '카메라를 열 수 없습니다({err}): https 주소와 카메라 권한이 필요합니다.',
    hintCamNoPicture: '카메라가 켜졌지만 화면이 없습니다: {info}',
    hintCamTap: '화면을 누르면 카메라 미리보기가 표시됩니다.',
    hintCamDark: '카메라 화면이 검은색입니다: 렌즈가 가려졌거나 사용할 수 없는 렌즈가 선택되었습니다({info}).',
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
var HOLD_IDS = ['dial', 'rRoll', 'rPitch', 'rTot', 'cR', 'cP'];   // the readings that toggle hold
var held = null, hold = false, view = 'nums', running = false, hintKey = 'hintStart', preShake = null;
try { var sv = JSON.parse(localStorage.getItem('level-cal-v2') || 'null'); if (sv && typeof sv.r === 'number' && typeof sv.p === 'number') cal = { r: sv.r, p: sv.p, ok: true }; } catch (e) {}

// Mode descriptions, as opposed to feedback (calibration progress and result, hold, yaw zero, errors): only these give
// way to the readings when the phone is held sideways.
var INFO_HINTS = ['hintStart', 'hintRun', 'hintRunCal', 'hintCam'];
// Feedback that must be read in full even sideways, like warnings: the calibration result carries the offsets.
var FULL_HINTS = ['hintCalDone'];
function setHint(key, warn, vars) {
  hintKey = key; hintVars = vars || null; $('hint').textContent = key ? t(key, hintVars) : '';
  $('hint').classList.toggle('warn', !!warn);
  $('hint').classList.toggle('info', INFO_HINTS.indexOf(key) >= 0);
  $('hint').classList.toggle('full', FULL_HINTS.indexOf(key) >= 0);
}
function screenAngle() {
  var o = screen.orientation;
  return ((o && typeof o.angle === 'number') ? o.angle : (window.orientation || 0)) / D;
}

// ---- Sensors ----
function onMotion(e) {
  var a = e.accelerationIncludingGravity;
  if (!a || a.x === null || a.x === undefined) return;
  var v = toScreen(a.x, a.y, a.z, screenAngle());
  if (!sign) { if (Math.abs(v[1]) > 6) sign = v[1] > 0 ? 1 : -1; else return; }
  v = v.map(function (x) { return x * sign; });
  if (calRun) calSample(v);
  grav = grav ? grav.map(function (x, i) { return x + SMOOTH * (v[i] - x); }) : v;
  scheduleRender();
}
// Sensors fire at up to 100 Hz; draw at most once per frame (the camera overlay is rebuilt on every draw).
var frame = 0;
function scheduleRender() { if (!frame) frame = requestAnimationFrame(function () { frame = 0; render(); }); }
function onOrientation(e) {
  if (e.alpha === null || e.alpha === undefined) return;
  var h = headingOf(e.alpha, e.beta, e.gamma);
  if (h === null) return;   // lying flat: the back points down and has no heading
  rawHead = h;
  hs = hs === null ? Math.sin(h) : hs + SMOOTH * (Math.sin(h) - hs);
  hc = hc === null ? Math.cos(h) : hc + SMOOTH * (Math.cos(h) - hc);
}
function heading() { return headingDeg(hs, hc); }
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
  el.classList.toggle('ok', now); $('dial').classList.toggle('ok-' + id, now);
  if (now && running) {
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
    if (navigator.vibrate) try { navigator.vibrate(10); } catch (e) {}
  }
}
function render() {
  var m = angles(); if (!m) return;
  $('dial').classList.remove('idle');
  // Hold freezes roll and pitch only; yaw keeps updating.
  if (!hold || !held) held = corrected(m, cal);
  var r = held.r, p = held.p, tot = totalTilt(r, p), y = yawOf(heading(), yaw0);
  setVal($('vRoll'), sgn(r, 2)); setVal($('vPitch'), sgn(p, 2)); setVal($('vYaw'), y === null ? '---.-' : sgn(y, 1));
  setVal($('vTot'), tot.toFixed(2));
  atZero('rRoll', Math.abs(r)); atZero('rPitch', Math.abs(p)); atZero('rYaw', y === null ? Infinity : Math.abs(y)); atZero('rTot', tot);
  // Bubble: drifts to the high side, seen from above with "away from you" at the top (right side high → right;
  // lens up → the far side is high → up). Square-root scale so 0.1° is still visible; edge of travel at 5°.
  var k = BUB_R * Math.sqrt(Math.min(tot, BUB_MAX) / BUB_MAX) / (tot || 1);
  $('gBub').setAttribute('cx', (r * k).toFixed(2)); $('gBub').setAttribute('cy', (-p * k).toFixed(2));
  $('gRoll').setAttribute('transform', 'rotate(' + (-r * 4).toFixed(2) + ')');
  // Pitch: the horizon as the camera sees it (lens up moves it down), 2.8 units per degree in the 29.2-radius disc.
  $('gPitch').setAttribute('transform', 'translate(0 ' + Math.max(-25.2, Math.min(25.2, p * 2.8)).toFixed(2) + ')');
  $('gYaw').setAttribute('transform', 'rotate(' + (y === null ? 0 : y).toFixed(1) + ')');
  $('cR').textContent = 'R ' + sgn(r, 2) + '°'; $('cP').textContent = 'P ' + sgn(p, 2) + '°'; $('cY').textContent = 'Y ' + (y === null ? '--' : sgn(y, 1)) + '°';
  if (view === 'cam') drawOverlay(r, p, tot);
  var shaking = m.n < 8 || m.n > 11.6;
  if (hintKey === 'hintNoData') setHint(modeHint());   // readings arrived after all (e.g. the phone was lying flat at first)
  if (shaking && !calRun) {
    if (hintKey !== 'hintShake') preShake = { key: hintKey, warn: $('hint').classList.contains('warn'), vars: hintVars };
    setHint('hintShake', true);
  } else if (!shaking && hintKey === 'hintShake') {
    var s = preShake; preShake = null;   // back to what was shown before (calibration result, camera error, hold, ...)
    if (s) setHint(s.key, s.warn, s.vars); else setHint(modeHint());
  }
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
  $('holdState').hidden = !hold; $('nums').classList.toggle('held', hold); $('dial').classList.toggle('held', hold);
  HOLD_IDS.forEach(function (id) { $(id).setAttribute('aria-pressed', hold); });
  $('cR').classList.toggle('held', hold); $('cP').classList.toggle('held', hold);
  if (hintKey) $('hint').textContent = t(hintKey, hintVars);
}

// ---- Actions ----
function keepAwake() {
  if (!('wakeLock' in navigator)) return;
  navigator.wakeLock.request('screen').catch(function () { setHint('hintWakeFail', true); });
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') { if (running) keepAwake(); if (view === 'cam') openCam(); }
  else cam.close();   // don't hold the camera in the background
});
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
    if (!quiet) setTimeout(function () { if (!grav) setHint('hintNoData', true); }, 2500);
    keepAwake();
    $('start').hidden = true;
    // The camera opens in parallel and may already have failed: keep that error visible.
    if (hintKey !== 'hintCamFail') setHint(modeHint());
    return true;
  }, function () { if (!quiet) setHint('hintDenied', true); return false; });
}
// Full screen, as the slate does on "Start": only from inside a tap; where it is not supported (iPhone) or the app
// already runs full screen, nothing happens.
function goFullscreen() {
  try {
    var el = document.documentElement, rf = el.requestFullscreen || el.webkitRequestFullscreen;
    if (rf && !(document.fullscreenElement || document.webkitFullscreenElement)) { var p = rf.call(el); if (p && p.catch) p.catch(function () {}); }
  } catch (e) { /* not allowed here: the page works the same without it */ }
}
// start() first: requestFullscreen() uses up the tap's user activation, and iOS asks for motion access only inside it.
$('start').addEventListener('click', function () { start(false); goFullscreen(); });
// A tap anywhere on the readings starts too, so the prompt appears whatever the user tries first. Once running, a tap
// on an empty spot (not a reading, the dial or the camera bar, which have their own actions) hides the header and
// footer, like the slate's clean mode; another tap or Esc brings them back. Not remembered.
$('stage').addEventListener('click', function (e) {
  if (!running) { start(false); goFullscreen(); return; }
  if (e.target.closest('.tap, button, a') || calRun) return;   // not while calibrating: "Done" and the progress would hide
  var on = !document.body.classList.contains('clean');
  if (on) goFullscreen();   // where the sensors started on their own (Android, desktop) this is the tap that can ask for it
  setClean(on);
});
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('clean')) setClean(false); });
function setClean(on) { document.body.classList.toggle('clean', on); render(); }

// ---- Pan calibration ----
// With the phone clamped on a head, panning turns the head's own tilt T around in the phone's frame while the phone's
// offset o (sensor, case, clamp) stays put, so the readings trace a circle: (r, p)(θ) = o + rot(±θ)·T. θ comes from the
// orientation sensor, which makes the model linear in (o_r, o_p, a, b); a least-squares fit over the whole arc gives the
// centre o. Any arc from 90° works (wider is better), the head needn't be level and the turn needn't be even or exact.
// The rotation's handedness depends on the platform's sensor conventions, so both are fitted and the better one kept.
var MIN_SPAN = 90, FULL_SPAN = 350, MAX_RMS = 0.2;
function calSample(v) {
  var n = Math.hypot(v[0], v[1], v[2]);
  if (rawHead === null || Math.abs(n - calRun.g) > 0.3) return;                             // moving: not pure gravity
  if (grav && Math.hypot(v[0] - grav[0], v[1] - grav[1], v[2] - grav[2]) > 0.25) return;   // a jolt
  var d = rawHead - calRun.last; d = Math.atan2(Math.sin(d), Math.cos(d));
  calRun.last = rawHead; calRun.th += d;
  calRun.lo = Math.min(calRun.lo, calRun.th); calRun.hi = Math.max(calRun.hi, calRun.th);
  calRun.pts.push([calRun.th, rollOf(v), pitchOf(v)]);
  var span = (calRun.hi - calRun.lo) * D, now = performance.now();
  if (span >= FULL_SPAN) { finishCal(); return; }
  if (now - calRun.shown > 200) { calRun.shown = now; setHint('hintCalTurn', false, { deg: Math.round(span) }); }
}
// Switch offsets; a held reading moves by the change in offset, so it still shows the same frozen tilt.
function setCal(c) {
  if (hold && held) held = heldAfterCal(held, cal, c);
  cal = c;
}
function startCal() {
  if (rawHead === null) { setHint('hintCalNoYaw', true); return; }
  calRun = { pts: [], th: 0, lo: 0, hi: 0, last: rawHead, shown: 0, g: Math.hypot(grav[0], grav[1], grav[2]) };
  setHint('hintCalTurn', false, { deg: 0 }); renderStatic();
}
function finishCal() {
  var run = calRun, span = (run.hi - run.lo) * D; calRun = null;
  if (span < MIN_SPAN) { setHint('hintCalShort', true, { deg: Math.round(span) }); renderStatic(); return; }
  var a = fitCircle(run.pts, 1), b = fitCircle(run.pts, -1), f = !a ? b : !b ? a : (a.rms <= b.rms ? a : b);
  if (!f || f.rms > MAX_RMS) { setHint('hintCalNoisy', true, { rms: f ? f.rms.toFixed(2) : '?' }); renderStatic(); return; }
  setCal({ r: f.r, p: f.p, ok: true });
  try { localStorage.setItem('level-cal-v2', JSON.stringify({ r: cal.r, p: cal.p })); } catch (e) {}
  setHint('hintCalDone', false, { r: sgn(f.r, 2), p: sgn(f.p, 2), tilt: f.tilt.toFixed(2) });
  renderStatic(); render();
}
$('cal').addEventListener('click', function () {
  if (calRun) { finishCal(); return; }
  if (grav) { startCal(); return; }
  // Not started yet: this tap only starts the sensors (no reading has arrived at this point, so it is too early to
  // call it "no data"; start() checks after 2.5 s). Already running without data: say so now.
  var was = running;
  start(false).then(function (ok) { if (ok && was) setHint('hintNoData', true); });
});
// Back to the default: no offset removed.
$('calReset').addEventListener('click', function () {
  setCal({ r: 0, p: 0, ok: false });
  try { localStorage.removeItem('level-cal-v2'); } catch (e) {}
  setHint('hintCalReset'); renderStatic(); render();
});
function zeroYaw() { var h = heading(); if (h === null) { setHint(running ? 'hintNoData' : 'hintStart', true); return; } yaw0 = h; setHint('hintYawZero'); render(); }
function toggleHold() {
  hold = !hold; held = null;
  var m = angles(); if (hold && m) held = corrected(m, cal);   // freeze what is on screen now
  renderStatic(); setHint(hold ? 'hintHold' : modeHint()); if (!hold) render(); }
// The resting hint for the current view; the camera one only while the camera is actually showing.
// Once calibrated, the calibration advice would contradict the "Calibrated" badge: explain the taps instead.
function modeHint() { return view === 'cam' && cam.active() ? 'hintCam' : cal.ok ? 'hintRunCal' : 'hintRun'; }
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
HOLD_IDS.forEach(function (id) { tapTarget($(id), toggleHold); });
['rYaw', 'cY'].forEach(function (id) { tapTarget($(id), zeroYaw); });

function setView(v) {
  view = v;
  Array.prototype.forEach.call($('viewSeg').children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === v); });
  $('nums').hidden = v !== 'nums'; $('cam').hidden = v !== 'cam';
  if (v === 'cam') {
    // The camera doesn't wait for the sensors: where motion access is denied (Chromium now has requestPermission too),
    // the picture still opens and the hint says what is missing.
    start(false);
    primeVideo();
    openCam();
  } else {
    cam.close();
    setHint(running ? modeHint() : 'hintStart');
  }
}
var cam = cameraController(function () {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject({ name: 'NotSupportedError' });
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
}, function (s) { $('vid').srcObject = s; });
function openCam() {
  cam.open().then(function (s) {
    if (!s || view !== 'cam') return;
    if (running) setHint('hintCam');
    render();
    checkPicture(s);
  }, function (e) { if (view === 'cam') setHint('hintCamFail', true, { err: (e && e.name) || '?' }); });
}
// Browsers that block autoplay (Brave on Android, checked on a phone) refuse any play() outside a user gesture, muted
// video and the autoplay attribute included, so the stream ran behind a paused, black video. A play() inside the tap on
// "Camera" lets this element play later, also when the page comes back from the background; a rejection here is expected
// (there is no source yet).
function primeVideo() {
  var v = $('vid'); v.muted = true;
  var p = v.play(); if (p && p.catch) p.catch(function () {});
}
// Still refused: ask for one tap and play inside it (capture phase, before the readings' own tap handlers).
function playOnTap(v) {
  setHint('hintCamTap', true);
  document.addEventListener('click', function resume(e) {
    document.removeEventListener('click', resume, true);
    if (e.target.closest('#cam') && !e.target.closest('.tap')) e.stopPropagation();   // this tap only starts the preview, not clean mode
    v.play().then(function () { if (/^hintCam(Tap|NoPicture|Dark)$/.test(hintKey)) setHint(modeHint()); },
      // This tap may be the one on "Numbers": closing the camera aborts the pending play(), which is no error.
      function (e) { if (view === 'cam' && v.srcObject) setHint('hintCamFail', true, { err: 'play ' + e.name }); });
  }, true);
}
// A camera that is on can still show nothing (no frames, playback not started, or a depth lens with black frames on
// some multi-camera phones). Start playback explicitly, then after 3 s say what the browser reports so it can be fixed.
var checkedStream = null;
function checkPicture(s) {
  if (s === checkedStream) return;   // tapping "Camera" again returns the same stream: one check is enough
  checkedStream = s;
  var v = $('vid'), frames = null, playErr = '';
  var pl = v.play();
  if (pl && pl.catch) pl.catch(function (e) { playErr = e.name; if (e.name === 'NotAllowedError' && v.srcObject === s && v.paused) playOnTap(v); });
  if (v.requestVideoFrameCallback) {
    frames = 0;
    var tick = function () { frames++; if (frames < 30) v.requestVideoFrameCallback(tick); };
    v.requestVideoFrameCallback(tick);
  }
  setTimeout(function () {
    if (view !== 'cam' || v.srcObject !== s || hintKey === 'hintCamTap') return;   // waiting for the tap: that hint stays
    var luma = null;
    try {
      var c = document.createElement('canvas'); c.width = c.height = 16;
      var g = c.getContext('2d'); g.drawImage(v, 0, 0, 16, 16);
      var d = g.getImageData(0, 0, 16, 16).data, sum = 0;
      for (var i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
      luma = sum / (d.length / 4) / 3;
    } catch (e) { /* no frame to draw yet: leave luma unknown */ }
    var st = pictureState({ width: v.videoWidth, paused: v.paused, frames: frames, luma: luma });
    if (st === 'ok') return;
    var tr = s.getVideoTracks()[0] || {};
    var info = (tr.label || '?') + ' · ' + v.videoWidth + '×' + v.videoHeight + ' · ' + (v.paused ? 'paused' : 'playing') +
      (playErr ? ' (' + playErr + ')' : '') + ' · frames ' + (frames === null ? '?' : frames) +
      (tr.muted ? ' · muted' : '') + ' · ' + (tr.readyState || '?') + (luma === null ? '' : ' · luma ' + luma.toFixed(0));
    setHint(st === 'dark' ? 'hintCamDark' : 'hintCamNoPicture', true, { info: info });
  }, 3000);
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
