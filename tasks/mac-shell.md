# 派活单：Mac 版外壳（菜单、窗口、生命周期、打开文件）

类型：复杂
档位：重 —— 要改主进程生命周期并接 IPC，Windows 不能回归，第一次就要做对。

## 背景
Marginalia 0.8.0 要出 macOS 版。用户已裁定方案，规范在 `plans/20261207-v80-spec.md`。本单只负责 Electron 主进程和 preload。

## 要做什么
- 新建 `electron/menu.mjs`，实现规范 §2.1（`translator`、`menuTemplate`），把 `main.mjs` 里的 `JA` 表和 `L` 搬过去。中日菜单文案照 `plans/20261207-2122-gemini.md` §2 的表格，去掉规范里写明不做的项。
- 改 `electron/main.mjs`，实现规范 §2.2 的全部条目。
- 改 `electron/preload.cjs`，实现规范 §1 的新字段。sandbox preload 里 `process.platform` 可用。

## 接口（必须严格遵守）
见规范 §1、§2.1。IPC 通道名和 action 字符串必须一字不差，页面那张单按同一份规范并行实现。

## 设计规范
- `design-copywriting`：Mac 菜单项写法要和系统一致（「关于 Marginalia」「设置…」「隐藏 Marginalia」）。

## 不要做
- 只改 `electron/main.mjs`、`electron/menu.mjs`、`electron/preload.cjs`。不碰 `public/`、`package.json`、`tests/`（测试已写好，不许改断言）。
- Windows 上的菜单、关窗退出、窗口外观都不能变。
- 不加新依赖。

## 验收标准
- [ ] `node --test tests/mac-menu.test.mjs` 全部通过
- [ ] `npm test` 中，除 `platform.test.mjs`、`mac-build.test.mjs` 和 folder-sync 的 darwin 用例（属于别的单）外全部通过
- [ ] 在 Windows 上 `npx electron .` 能正常启动，菜单和以前一样（回执里说明你怎么确认的）
- [ ] 回执写明：`open-file` 冷启动排队怎么实现；`window.json` 的存放路径

## 相关文件
- `electron/main.mjs`（167 行，全读）、`electron/preload.cjs`
- 规范 `plans/20261207-v80-spec.md` §1、§2
