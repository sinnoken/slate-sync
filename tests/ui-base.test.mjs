// ui-base.test.mjs — 場記板與水平儀共用的版面（src/web/ui-base.css，docs/slate-ui.md「共用版面」）：兩個範本都有插槽、
// 共用元素用同一組選擇器，頁面自己的 <style> 不重新設定 base 已設定的屬性（刻意覆寫列在 OVERRIDES）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_CSS, BASE_SLOT, cssRules, pageStyle, readTemplate } from './lib/page-css.mjs';

const PAGES = ['sync-slate.html', 'sync-level.html'];

// Deliberate overrides: "page | @media | selector | property" -> reason.
const OVERRIDES = new Map([
  ['sync-level.html |  | .seg | overflow',
    '水平儀的分段按鈕不裁切，焦點外框才不會被切掉；兩端按鈕自己做圓角（.seg button:first-child／:last-child）'],
]);

test('用到共用版面的範本正好有一個 ui-base 插槽，放在頁面 <style> 之前；分析器沒有', () => {
  for (const name of PAGES) {
    const html = readTemplate(name);
    assert.equal(html.split(BASE_SLOT).length, 2, name);
    assert.ok(html.indexOf(BASE_SLOT) < html.indexOf('<style>'), `${name}：插槽要在 <style> 之前，頁面規則才能覆寫`);
  }
  assert.ok(!readTemplate('sync-analyzer.html').includes(BASE_SLOT));
});

test('兩頁的標題列都是 header.top，共用同一組內距與置中欄', () => {
  for (const name of PAGES) assert.match(readTemplate(name), /<header class="top">/, name);
  const base = cssRules(BASE_CSS);
  for (const sel of ['header.top', 'footer'])
    assert.ok(base.some(r => r.sel === sel && r.props.get('padding-right')?.includes('safe-area-inset-right')), sel);
});

test('頁面 <style> 不重新設定 base 已設定的屬性（刻意覆寫除外）', () => {
  const base = new Map();
  for (const r of cssRules(BASE_CSS)) {
    const k = `${r.media} | ${r.sel}`;
    base.set(k, new Set([...(base.get(k) || []), ...r.props.keys()]));
  }
  const used = new Set();
  for (const name of PAGES) {
    for (const r of cssRules(pageStyle(readTemplate(name)))) {
      const props = base.get(`${r.media} | ${r.sel}`);
      if (!props) continue;
      for (const p of r.props.keys()) {
        if (!props.has(p)) continue;
        const k = `${name} | ${r.media} | ${r.sel} | ${p}`;
        assert.ok(OVERRIDES.has(k), `${k} 重複設定 ui-base.css 的屬性；共用的值改在 ui-base.css，刻意覆寫加進 OVERRIDES`);
        used.add(k);
      }
    }
  }
  for (const k of OVERRIDES.keys()) assert.ok(used.has(k), `OVERRIDES 的 ${k} 已不存在，移除它`);
});
