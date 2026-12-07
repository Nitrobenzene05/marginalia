# 派活单：应用内更新 · 主进程

类型：复杂
档位：重 —— 跨平台更新、替换应用本体、回滚和提权，出错会让用户的应用打不开，第一次就要做对。

## 背景
0.8.1 加应用内更新，规范在 `plans/20261207-v81-spec.md`（用户已裁定）。本单负责主进程和 preload。页面那张单按同一份规范的 §1 接口并行实现。

## 要做什么
- 新建 `electron/updater.mjs`（规范 §2.1）、`electron/updater-win.mjs`（§2.2）、`electron/updater-mac.mjs`（§2.3）。
- 改 `electron/main.mjs`：接入 updater，注册 §1 的 IPC，写 boot-ok，`before-quit` 时处理「退出时安装」，状态变化时重建菜单。
- 改 `electron/menu.mjs`（§2.4，中日文案照 `plans/20261207-2320-gemini.md` 要点 7-B）。
- 改 `electron/preload.cjs`（§1）。

## 接口（必须严格遵守）
规范 §1（IPC、`UpdaterState`）和 §2 里列出的导出函数签名。

## 设计规范
- 不涉及界面；菜单文案用 `design-copywriting`。

## 不要做
- 只改 `electron/` 下的文件。不碰 `public/`、`package.json`、`.github/`、`README*`、`tests/`（测试已写好，不许改断言）。
- 不加 `electron-updater` 以外的依赖（已装好）。
- 下载和替换的过程不能碰 `userData/data`，也不能碰 IndexedDB。
- 没有新版时，Windows 和 Mac 的行为要和 0.8.0 一样（除了多出的菜单项）。

## 验收标准
- [ ] `node --test tests/updater.test.mjs tests/mac-menu.test.mjs` 全部通过
- [ ] `npm test` 中，除 `release-notes.test.mjs`、`mac-build.test.mjs`、`i18n.test.mjs`（属于别的单）外全部通过
- [ ] 回执写明：Mac 替换脚本的完整文本示例（appPath 带空格的情况）；管理员授权框被取消时怎么处理；Windows 上 `quitAndInstall` 之前怎么关掉本地服务、释放端口
- [ ] 回执写明：你在 Windows 上实际跑过哪些部分，哪些只能在 Mac 上验证

## 相关文件
- `electron/main.mjs`（约 290 行）、`electron/menu.mjs`、`electron/preload.cjs`
- 规范 `plans/20261207-v81-spec.md` §1、§2；方案 B 要点 8、风险 1–6
