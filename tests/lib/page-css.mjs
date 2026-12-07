// page-css.mjs — 讀範本的 CSS：共用的 src/web/ui-base.css（建置時內嵌在頁面 <style> 之前）與頁面自己的 <style>。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './root.mjs';

export const BASE_SLOT = '<link rel="stylesheet" href="ui-base.css">';
export const BASE_CSS = fs.readFileSync(path.join(ROOT, 'src', 'web', 'ui-base.css'), 'utf8');

export const readTemplate = name => fs.readFileSync(path.join(ROOT, 'src', 'web', name), 'utf8');
// The page's own <style> (the templates have exactly one).
export const pageStyle = html => html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
// What the built page applies, in cascade order: the shared sheet, then the page's own rules.
export const mergedCss = html => BASE_CSS + '\n' + pageStyle(html);

// Flat list of rules: { media, sel, props: Map(prop -> value) }, one entry per selector of a selector list.
// Only plain rules and one level of @media occur in these sheets.
export function cssRules(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  let media = '', i = 0;
  for (;;) {
    const open = css.indexOf('{', i), close = css.indexOf('}', i);
    if (close >= 0 && (open < 0 || close < open)) { media = ''; i = close + 1; continue; }
    if (open < 0) return out;
    const head = css.slice(i, open).trim().replace(/\s+/g, ' ');
    if (head.startsWith('@media')) { media = head; i = open + 1; continue; }
    const end = css.indexOf('}', open);
    const props = new Map(css.slice(open + 1, end).split(';').filter(d => d.includes(':'))
      .map(d => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim().replace(/\s+/g, ' ')]));
    for (const sel of head.split(',')) out.push({ media, sel: sel.trim(), props });
    i = end + 1;
  }
}
