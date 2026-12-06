// level-math.js — 水平儀的計算：重力向量換成 Roll／Pitch、方向感測器換成鏡頭朝向與相對 Yaw、轉 Pan 校正的圓擬合、
// 換偏差時凍結讀數的換算。只有計算，不碰 DOM，單元測試直接 import。角度定義見 level.js 開頭。
var D = 180 / Math.PI;

// Device axes -> screen axes (ang: the screen's rotation in radians, screen.orientation.angle), so "up on the screen"
// is +y whichever way the phone is held.
export function toScreen(x, y, z, ang) { return [x * Math.cos(ang) - y * Math.sin(ang), x * Math.sin(ang) + y * Math.cos(ang), z]; }

// v: the "up" vector in screen coordinates (x right, y up, z out of the screen), any length.
// Roll: tilt within the screen plane, + when the right side is higher. Pitch: elevation of the rear camera's axis above the
// horizon, + when the lens points up (the screen then faces slightly down, so the up vector's z, out of the screen, is < 0).
export function rollOf(v) { return Math.atan2(v[0], v[1]) * D; }
export function pitchOf(v) { return -Math.atan2(v[2], Math.hypot(v[0], v[1])) * D; }
export function totalTilt(r, p) { return Math.hypot(r, p); }

// The reading with the phone's offset removed (cal.ok false: nothing removed).
export function corrected(m, cal) { return { r: m.r - (cal.ok ? cal.r : 0), p: m.p - (cal.ok ? cal.p : 0) }; }

// Switch offsets from cal to next; a held reading moves by the change in offset, so it still shows the same frozen tilt.
export function heldAfterCal(held, cal, next) {
  return { r: held.r + (cal.ok ? cal.r : 0) - (next.ok ? next.r : 0), p: held.p + (cal.ok ? cal.p : 0) - (next.ok ? next.p : 0) };
}

// Heading (radians, clockwise from north) of the direction out of the phone's back, from deviceorientation's alpha / beta /
// gamma in degrees, via the full Z-X'-Y'' rotation (composing it has no gimbal lock). null when lying flat: the back points
// down and has no heading.
export function headingOf(alpha, beta, gamma) {
  var a = alpha / D, b = beta / D, c = gamma / D;
  var X = Math.cos(a) * -Math.sin(c) - Math.sin(a) * Math.sin(b) * Math.cos(c);
  var Y = Math.sin(a) * -Math.sin(c) + Math.cos(a) * Math.sin(b) * Math.cos(c);
  if (Math.hypot(X, Y) < 0.2) return null;
  return Math.atan2(X, Y);
}
// Smoothed sin / cos of the heading -> degrees in [0, 360); null before the first reading.
export function headingDeg(hs, hc) { return hs === null ? null : ((Math.atan2(hs, hc) * D) % 360 + 360) % 360; }
// Yaw relative to the zero point yaw0 (both in [0, 360)), in [-180, 180); null without a heading.
export function yawOf(h, yaw0) { return h === null ? null : ((h - yaw0 + 540) % 360) - 180; }

export function solve4(A, y) {   // Gaussian elimination with partial pivoting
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
// Pan calibration (see level.js): pts are [θ (radians), roll, pitch]; hand is +1 or −1, the rotation's handedness.
// Least squares for (o_r, o_p, a, b); returns the centre o, the head's tilt |T| and the residual, or null if degenerate.
export function fitCircle(pts, hand) {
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
