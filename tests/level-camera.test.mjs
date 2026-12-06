// level-camera.test.mjs — 水平儀相機開關（src/web/level-camera.js）：同一時間只開一個串流，背景不佔相機。不開瀏覽器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraController, pictureState } from '../src/web/level-camera.js';

// 假的 getUserMedia：回傳可手動完成的 promise，記下開了幾次、每個串流是否被關掉。
function fakeCamera() {
  const calls = [];
  const gum = () => new Promise((resolve, reject) => {
    const s = { stopped: false, getTracks: () => [{ stop: () => { s.stopped = true; } }] };
    calls.push({ s, resolve: () => resolve(s), reject });
  });
  const shown = [];
  return { calls, shown, cam: cameraController(gum, s => shown.push(s)) };
}

test('等待權限時再開一次，不會開第二個串流', async () => {
  const { calls, shown, cam } = fakeCamera();
  const a = cam.open(), b = cam.open();
  assert.equal(calls.length, 1);
  calls[0].resolve();
  assert.equal(await a, calls[0].s); assert.equal(await b, calls[0].s);
  assert.deepEqual(shown, [calls[0].s]);
  assert.equal(cam.active(), true);
  assert.equal(await cam.open(), calls[0].s);   // 已經開著：直接回傳同一個
  assert.equal(calls.length, 1);
});

test('等待中切到背景：串流回來時立刻關掉，不顯示', async () => {
  const { calls, shown, cam } = fakeCamera();
  const a = cam.open();
  cam.close();
  calls[0].resolve();
  assert.equal(await a, null);
  assert.equal(calls[0].s.stopped, true);
  assert.deepEqual(shown, []);
  assert.equal(cam.active(), false);
});

test('切到背景再回來（等待中）：沿用同一個請求，最後只有一個串流在跑', async () => {
  const { calls, cam } = fakeCamera();
  cam.open(); cam.close(); const b = cam.open();
  assert.equal(calls.length, 1);
  calls[0].resolve();
  assert.equal(await b, calls[0].s);
  assert.equal(calls[0].s.stopped, false);
  assert.equal(cam.active(), true);
});

test('關掉後停止串流並清除畫面，再開會重新請求', async () => {
  const { calls, shown, cam } = fakeCamera();
  const a = cam.open(); calls[0].resolve(); await a;
  cam.close();
  assert.equal(calls[0].s.stopped, true);
  assert.deepEqual(shown, [calls[0].s, null]);
  const b = cam.open(); assert.equal(calls.length, 2);
  calls[1].resolve(); assert.equal(await b, calls[1].s);
});

test('失敗時把原本的錯誤傳出去，之後可以再試', async () => {
  const { calls, cam } = fakeCamera();
  const a = cam.open();
  calls[0].reject({ name: 'NotReadableError' });
  await assert.rejects(a, { name: 'NotReadableError' });
  assert.equal(cam.active(), false);
  cam.open(); assert.equal(calls.length, 2);
});

test('畫面判斷：沒有影格、沒在播放或沒有尺寸為 none，全黑為 dark，其餘為 ok', () => {
  const base = { width: 1280, paused: false, frames: 30, luma: 90 };
  assert.equal(pictureState(base), 'ok');
  assert.equal(pictureState({ ...base, width: 0 }), 'none');
  assert.equal(pictureState({ ...base, paused: true }), 'none');
  assert.equal(pictureState({ ...base, frames: 0 }), 'none');
  assert.equal(pictureState({ ...base, frames: null }), 'ok');   // 瀏覽器不支援計數：不當成沒有影格
  assert.equal(pictureState({ ...base, luma: 2 }), 'dark');
  assert.equal(pictureState({ ...base, luma: null }), 'ok');
});
