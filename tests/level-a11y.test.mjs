// level-a11y.test.mjs — 水平儀（src/web/sync-level.html、level.js）的螢幕報讀標記：靜態掃描，不開瀏覽器。
// 讀數按鈕的名稱要來自看得到的標籤與數值，不能被 aria-label 蓋掉；操作說明放在 aria-describedby。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/web/sync-level.html', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../src/web/level.js', import.meta.url), 'utf8');
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? m[1] : null; };
// Every role="button" start tag, and the markup after it (its first child tells whether it shows a reading).
const buttons = [...html.matchAll(/<(div|span)\b[^>]*\brole="button"[^>]*>/g)].map(m => ({ tag: m[0], rest: html.slice(m.index + m[0].length) }));
const holdIds = JSON.parse(js.match(/HOLD_IDS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));

test('每個 role=button 都可聚焦、有名稱來源與操作說明', () => {
  assert.ok(buttons.length >= 8);
  for (const { tag } of buttons) {
    const id = attr(tag, 'id');
    assert.equal(attr(tag, 'tabindex'), '0', id);
    const desc = attr(tag, 'aria-describedby');
    assert.ok(desc, `${id} 缺 aria-describedby`);
    for (const ref of desc.split(/\s+/)) assert.match(html, new RegExp(`id="${ref}"[^>]*data-i18n="`), `${id} 的描述 ${ref} 不存在或沒有翻譯`);
  }
});

test('顯示數值的按鈕不用 aria-label 蓋掉內容', () => {
  for (const { tag, rest } of buttons) {
    const id = attr(tag, 'id'), shows = /^\s*(<div class="k"|[RPY] --)/.test(rest);
    if (shows) assert.equal(attr(tag, 'aria-label'), null, `${id} 的 aria-label 會蓋掉數值`);
    else assert.ok(attr(tag, 'data-i18n-attr')?.includes('aria-label:'), `${id} 沒有可見文字，要有翻譯的 aria-label`);
  }
});

test('會切換凍結的按鈕都有 aria-pressed，且程式會更新它', () => {
  for (const id of holdIds) {
    const b = buttons.find(x => attr(x.tag, 'id') === id);
    assert.ok(b, `${id} 不是 role=button`);
    assert.equal(attr(b.tag, 'aria-pressed'), 'false', id);
  }
  assert.match(js, /HOLD_IDS\.forEach\(function \(id\) \{ \$\(id\)\.setAttribute\('aria-pressed', hold\)/);
  for (const id of ['rYaw', 'cY']) assert.equal(attr(buttons.find(x => attr(x.tag, 'id') === id).tag, 'aria-pressed'), null, id);
});

test('數值不是 live region', () => {
  for (const { tag } of buttons) assert.equal(attr(tag, 'aria-live'), null, attr(tag, 'id'));
  assert.equal([...html.matchAll(/aria-live="[^"]*"/g)].length, 1);
  assert.match(html, /id="hint" aria-live="polite"/);
});

test('已校正時開始後的提示改用操作說明', () => {
  assert.match(js, /function modeHint\(\) \{ return view === 'cam' && cam\.active\(\) \? 'hintCam' : cal\.ok \? 'hintRunCal' : 'hintRun'; \}/);
  assert.doesNotMatch(js, /setHint\(running \? 'hintRun'/);
});
