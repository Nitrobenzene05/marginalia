// Spec: plans/20261207-v81-spec.md §3
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notesToHtml, pickLanguage, summary } from '../public/core/release-notes.js';

const bilingual = '<!-- lang:zh -->\n- 新增应用内更新\n<!-- lang:ja -->\n- アプリ内アップデートを追加\n';

test('pickLanguage returns the section for the interface language', () => {
  assert.match(pickLanguage(bilingual, 'zh-CN'), /新增应用内更新/);
  assert.doesNotMatch(pickLanguage(bilingual, 'zh-CN'), /アプリ内/);
  assert.match(pickLanguage(bilingual, 'ja'), /アプリ内アップデート/);
  const headed = '## 中文\n- 甲\n## 日本語\n- 乙\n';
  assert.match(pickLanguage(headed, 'ja'), /乙/);
  assert.doesNotMatch(pickLanguage(headed, 'ja'), /甲/);
});

test('pickLanguage falls back to the whole text', () => {
  assert.equal(pickLanguage('- 只有一种语言', 'ja').trim(), '- 只有一种语言');
});

test('notesToHtml renders the safe subset and escapes everything else', () => {
  const html = notesToHtml('### 新功能\n- **更新** 用 `ditto`\n- 见 [说明](https://github.com/x)\n<script>alert(1)</script>\n[坏](javascript:alert(1))\n<img src=x onerror=alert(1)>');
  assert.match(html, /<h3>新功能<\/h3>/);
  assert.match(html, /<li><strong>更新<\/strong> 用 <code>ditto<\/code><\/li>/);
  assert.match(html, /<a href="https:\/\/github\.com\/x"/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /&lt;script&gt;/);
});

test('summary takes the first point without markdown', () => {
  assert.equal(summary('### 新功能\n- **Mac** 也能自动更新\n- 第二条'), 'Mac 也能自动更新');
  assert.equal(summary('- ' + '长'.repeat(80), 10), '长'.repeat(10) + '…');
});
