// Spec: plans/20261207-v80-spec.md §2.1, plans/20261207-v81-spec.md §2.4
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuTemplate, translator } from '../electron/menu.mjs';

const CJK = /[㐀-鿿]/u;
function recorder() {
  const calls = [];
  const actions = {
    menu: a => calls.push(['menu', a]),
    openWeb: () => calls.push(['openWeb']),
    openRepo: () => calls.push(['openRepo']),
    openIssues: () => calls.push(['openIssues']),
    openDataDir: () => calls.push(['openDataDir']),
    checkUpdates: () => calls.push(['checkUpdates']),
    installUpdate: () => calls.push(['installUpdate']),
  };
  return { calls, actions };
}
const walk = (items, out = []) => {
  for (const item of items) { out.push(item); if (Array.isArray(item.submenu)) walk(item.submenu, out); }
  return out;
};
const roles = items => items.map(i => i.type === 'separator' ? '-' : i.role ?? 'click');

test('Windows menu keeps the 0.7.2 columns and adds Help', () => {
  const { actions } = recorder();
  const m = menuTemplate({ platform: 'win32', lang: 'zh-CN', actions });
  assert.deepEqual(m.map(i => i.label), ['文件', '编辑', '视图', '帮助']);
  assert.deepEqual(roles(m[0].submenu), ['click', '-', 'quit']);
  assert.equal(m[0].submenu[0].label, '在浏览器中打开网页版');
  assert.deepEqual(roles(m[1].submenu), ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'selectAll']);
  assert.deepEqual(roles(m[2].submenu), ['reload', 'toggleDevTools', '-', 'resetZoom', 'zoomIn', 'zoomOut', '-', 'togglefullscreen']);
  const ja = menuTemplate({ platform: 'win32', lang: 'ja', actions });
  assert.deepEqual(ja.map(i => i.label), ['ファイル', '編集', '表示', 'ヘルプ']);
  assert.equal(m[3].submenu[0].label, '检查更新…');
});

test('Mac menu has the six standard columns', () => {
  const { actions } = recorder();
  const m = menuTemplate({ platform: 'darwin', lang: 'zh-CN', actions });
  assert.deepEqual(m.map(i => i.label), ['Marginalia', '文件', '编辑', '视图', '窗口', '帮助']);
  assert.deepEqual(roles(m[0].submenu), ['about', 'click', '-', 'click', '-', 'services', '-', 'hide', 'hideOthers', 'unhide', '-', 'quit']);
  assert.equal(m[0].submenu[1].label, '检查更新…');
  assert.equal(m[0].submenu[3].accelerator, 'CmdOrCtrl+,');
  assert.ok(m[1].submenu.some(i => i.role === 'close'));
  assert.deepEqual(roles(m[4].submenu), ['minimize', 'zoom', '-', 'front']);
});

test('Mac menu never uses the window-zoom roles and routes zoom to the reader', () => {
  const { calls, actions } = recorder();
  const all = walk(menuTemplate({ platform: 'darwin', lang: 'zh-CN', actions }));
  for (const role of ['zoomIn', 'zoomOut', 'resetZoom']) assert.ok(!all.some(i => i.role === role), role);
  const byAcc = acc => all.find(i => i.accelerator === acc);
  byAcc('CmdOrCtrl+=').click(); byAcc('CmdOrCtrl+-').click(); byAcc('CmdOrCtrl+0').click();
  byAcc('CmdOrCtrl+,').click(); byAcc('CmdOrCtrl+O').click();
  assert.deepEqual(calls, [['menu', 'zoom-in'], ['menu', 'zoom-out'], ['menu', 'zoom-reset'], ['menu', 'open-settings'], ['menu', 'open-import']]);
});

test('Mac help menu opens the repository, issues and data folder', () => {
  const { calls, actions } = recorder();
  const m = menuTemplate({ platform: 'darwin', lang: 'zh-CN', actions });
  for (const item of m[5].submenu) if (item.click) item.click();
  assert.deepEqual(calls.map(c => c[0]).sort(), ['openDataDir', 'openIssues', 'openRepo']);
});

test('Mac menu leaves out the deferred page-switch items', () => {
  const { actions } = recorder();
  const labels = walk(menuTemplate({ platform: 'darwin', lang: 'zh-CN', actions })).map(i => i.label).filter(Boolean);
  for (const gone of ['回到书库', '找论文', '开始复习']) assert.ok(!labels.includes(gone), gone);
  assert.ok(!walk(menuTemplate({ platform: 'darwin', lang: 'zh-CN', actions })).some(i => /^CmdOrCtrl\+[123]$/.test(i.accelerator ?? '')));
});

test('every labelled Mac menu item is translated into Japanese', () => {
  const { actions } = recorder();
  const zh = walk(menuTemplate({ platform: 'darwin', lang: 'zh-CN', actions }));
  const ja = walk(menuTemplate({ platform: 'darwin', lang: 'ja', actions }));
  assert.equal(zh.length, ja.length);
  zh.forEach((item, i) => {
    if (item.type === 'separator') return;
    assert.ok(item.label, `item ${i} (${item.role}) needs a label`);
    if (CJK.test(item.label)) assert.notEqual(ja[i].label, item.label, `untranslated: ${item.label}`);
  });
});

test('translator fills placeholders and falls back to the source text', () => {
  assert.equal(translator('zh-CN')('端口 {0} 被其他程序占用。关掉占用它的程序后再打开 Marginalia。', 5178), '端口 5178 被其他程序占用。关掉占用它的程序后再打开 Marginalia。');
  assert.equal(translator('ja')('退出'), '終了');
  assert.equal(translator('ja')('未收录的句子'), '未收录的句子');
});

test('the update item follows the updater state', () => {
  const { calls, actions } = recorder();
  const item = (update, lang = 'zh-CN') => menuTemplate({ platform: 'darwin', lang, actions, update })[0].submenu[1];
  assert.equal(item(undefined).label, '检查更新…');
  assert.equal(item({ phase: 'downloading', version: '0.8.1', percent: 42 }).label, '正在下载更新 (42%)…');
  assert.equal(item({ phase: 'ready', version: '0.8.1' }).label, '重启并安装更新 (0.8.1)…');
  assert.equal(item({ phase: 'ready', version: '0.8.1' }, 'ja').label, '再起動してアップデート (0.8.1)…');
  item(undefined).click(); item({ phase: 'ready', version: '0.8.1' }).click();
  assert.deepEqual(calls, [['checkUpdates'], ['installUpdate']]);
});
