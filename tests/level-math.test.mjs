// level-math.test.mjs — 水平儀的計算（src/web/level-math.js）：Roll／Pitch 的正負方向（level.js 開頭的角度定義）、
// 鏡頭朝向與相對 Yaw、轉 Pan 校正的圓擬合，以及換偏差時凍結讀數不變。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/web/level-math.js';

const R = Math.PI / 180, G = 9.81;
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg ?? ''} got ${got}, want ${want} ± ${tol}`);
// The up vector in screen coordinates for a phone whose right side is up by roll° and whose lens is up by pitch°.
function upOnScreen(roll, pitch) {
  const h = Math.cos(pitch * R);
  return [G * h * Math.sin(roll * R), G * h * Math.cos(roll * R), -G * Math.sin(pitch * R)];
}
// Screen -> device axes, the inverse of toScreen, to feed toScreen what the sensor would report.
const toDevice = (v, ang) => [v[0] * Math.cos(ang) + v[1] * Math.sin(ang), -v[0] * Math.sin(ang) + v[1] * Math.cos(ang), v[2]];

test('直拿：手機正立、螢幕朝自己時 Roll 與 Pitch 都是 0', () => {
  const v = m.toScreen(0, G, 0, 0);
  near(m.rollOf(v), 0, 1e-9); near(m.pitchOf(v), 0, 1e-9);
});

test('Roll：右邊高為 +，左邊高為 −；Pitch：鏡頭朝上為 +（螢幕略朝下，向上向量的 z < 0）', () => {
  near(m.rollOf(upOnScreen(5, 0)), 5, 1e-9, 'right side up');
  near(m.rollOf(upOnScreen(-3, 0)), -3, 1e-9, 'left side up');
  near(m.pitchOf(upOnScreen(0, 4)), 4, 1e-9, 'lens up');
  near(m.pitchOf(upOnScreen(0, -2)), -2, 1e-9, 'lens down');
  assert.ok(upOnScreen(0, 4)[2] < 0);
  const v = upOnScreen(1.5, -0.7);
  near(m.rollOf(v), 1.5, 1e-9); near(m.pitchOf(v), -0.7, 1e-9);
  near(m.totalTilt(3, 4), 5, 1e-12);
});

test('Roll／Pitch 與向量長度無關（加速度計的單位、搖晃造成的長度變化不影響角度）', () => {
  const v = upOnScreen(2, 1), w = v.map(x => x * 0.37);
  near(m.rollOf(w), m.rollOf(v), 1e-9); near(m.pitchOf(w), m.pitchOf(v), 1e-9);
});

test('橫拿：toScreen 依螢幕方向轉軸，同樣的傾斜在 0°、90°、180°、270° 讀數相同', () => {
  for (const deg of [0, 90, 180, 270, -90]) {
    const ang = deg * R, d = toDevice(upOnScreen(2.5, -1.2), ang), v = m.toScreen(d[0], d[1], d[2], ang);
    near(m.rollOf(v), 2.5, 1e-9, `angle ${deg}`); near(m.pitchOf(v), -1.2, 1e-9, `angle ${deg}`);
  }
  // Landscape at 90°: the device's +x (its right edge when upright) points up on the screen.
  const v = m.toScreen(G, 0, 0, 90 * R);
  near(m.rollOf(v), 0, 1e-9); near(v[1], G, 1e-9);
});

test('鏡頭朝向：alpha 0 直立朝北、alpha 90 朝西（順時針度數 270）；平放時沒有朝向', () => {
  near(m.headingDeg(Math.sin(m.headingOf(0, 90, 0)), Math.cos(m.headingOf(0, 90, 0))), 0, 1e-9);
  const h = m.headingOf(90, 90, 0);
  near(m.headingDeg(Math.sin(h), Math.cos(h)), 270, 1e-9);
  assert.equal(m.headingOf(30, 0, 0), null);
  assert.equal(m.headingOf(30, 5, 3), null);
  assert.equal(m.headingDeg(null, null), null);
});

test('相對 Yaw：落在 [−180, 180)，跨過 0°／360° 不跳號', () => {
  assert.equal(m.yawOf(10, 350), 20);
  assert.equal(m.yawOf(350, 10), -20);
  assert.equal(m.yawOf(100, 100), 0);
  assert.equal(m.yawOf(280, 100), -180);
  assert.equal(m.yawOf(null, 0), null);
});

// Pan calibration samples: (r, p)(θ) = o + rot(hand·θ)·T, θ from 0 to span degrees, plus deterministic noise.
function arc(o, T, span, hand, noise, n = 200) {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  const pts = [];
  for (let i = 0; i < n; i++) {
    const th = span * R * i / (n - 1), c = Math.cos(th), s = Math.sin(th) * hand;
    pts.push([th, o.r + T.a * c - T.b * s + noise * rnd(), o.p + T.a * s + T.b * c + noise * rnd()]);
  }
  return pts;
}
// What finishCal keeps: the better of the two handednesses.
function bestFit(pts) {
  const a = m.fitCircle(pts, 1), b = m.fitCircle(pts, -1);
  return !a ? b : !b ? a : (a.rms <= b.rms ? a : b);
}

test('fitCircle：兩種旋轉方向、90° 與 350° 弧，擬合出的偏差 o 在 0.02° 內', () => {
  const o = { r: 0.8, p: -0.5 }, T = { a: 1.2, b: -1.6 };   // head tilt |T| = 2°
  for (const hand of [1, -1]) for (const span of [90, 350]) {
    const label = `hand ${hand}, ${span}°`;
    const exact = m.fitCircle(arc(o, T, span, hand, 0), hand);
    near(exact.r, o.r, 1e-9, label); near(exact.p, o.p, 1e-9, label); near(exact.tilt, 2, 1e-9, label); near(exact.rms, 0, 1e-9, label);
    const f = bestFit(arc(o, T, span, hand, 0.02));   // ±0.01° noise, the size of a steady phone's jitter
    near(f.r, o.r, 0.02, label); near(f.p, o.p, 0.02, label); near(f.tilt, 2, 0.05, label);
    assert.ok(f.rms < 0.2, `${label}: rms ${f.rms} must pass MAX_RMS`);
    assert.ok(m.fitCircle(arc(o, T, span, hand, 0.02), -hand).rms > f.rms, `${label}: the wrong handedness fits worse`);
  }
});

test('fitCircle：頭本身水平（T = 0）時偏差就是讀數的平均', () => {
  const f = bestFit(arc({ r: -0.3, p: 0.4 }, { a: 0, b: 0 }, 120, 1, 0.02));
  near(f.r, -0.3, 0.01); near(f.p, 0.4, 0.01); near(f.tilt, 0, 0.02);
});

test('fitCircle：退化輸入（沒有樣本、只有一個角度）回傳 null', () => {
  assert.equal(m.fitCircle([], 1), null);
  assert.equal(m.fitCircle([[0.5, 1, 2]], 1), null);
  assert.equal(m.fitCircle([[0.5, 1, 2], [0.5, 1.1, 2.1], [0.5, 0.9, 1.9]], -1), null);
});

test('solve4：解已知方程組；奇異矩陣回傳 null', () => {
  const A = [[4, 1, 0, 2], [1, 3, 1, 0], [0, 1, 5, 1], [2, 0, 1, 6]], x = [1, -2, 0.5, 3];
  const y = A.map(row => row.reduce((s, a, i) => s + a * x[i], 0));
  m.solve4(A, y).forEach((v, i) => near(v, x[i], 1e-12));
  assert.equal(m.solve4([[1, 2, 0, 0], [2, 4, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], [1, 2, 3, 4]), null);
});

test('凍結換算：換偏差（套用、換成另一組、重設）後，凍結的讀數換算回原始傾斜不變', () => {
  const raw = { r: 1.234, p: -0.567 };
  const cals = [{ r: 0, p: 0, ok: false }, { r: 0.8, p: -0.5, ok: true }, { r: -0.2, p: 0.3, ok: true }, { r: 5, p: 5, ok: false }];
  for (const from of cals) for (const to of cals) {
    const held = m.corrected(raw, from), next = m.heldAfterCal(held, from, to), want = m.corrected(raw, to);
    near(next.r, want.r, 1e-12); near(next.p, want.p, 1e-12);
  }
  assert.deepEqual(m.corrected(raw, { r: 9, p: 9, ok: false }), raw, '未校正時不扣任何偏差');
});
