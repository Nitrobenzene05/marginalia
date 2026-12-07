# 派活单：Mac 打包配置、图标、DMG 背景和 GitHub Actions

类型：简单
档位：中 —— 配置项写死在规范里，但要生成两张图，还要写 CI。

## 背景
Marginalia 0.8.0 要出 macOS 版，规范在 `plans/20261207-v80-spec.md`。dmg 只能在 macOS 上打包，所以由 GitHub Actions 构建。不签名，只做 ad-hoc 签名。

## 要做什么
- `package.json`：规范 §4.1（版本号、`dist:mac`、`build.mac`、`build.fileAssociations`、`build.dmg`）。
- `.gitignore`：给三张 PNG 加例外（规范 §4.1 末条）。
- `scripts/make-icon.mjs` 另外输出 `build/icon-mac.png`；新建 `scripts/make-dmg-bg.mjs`（规范 §4.2，视觉照 `plans/20261207-2122-gemini.md` §6）。在本机用 `npx electron scripts/make-icon.mjs` 和 `npx electron scripts/make-dmg-bg.mjs` 各跑一次，生成 PNG。
- 新建 `.github/workflows/mac.yml`（规范 §4.3）。

## 设计规范
- `design` 入口；DMG 背景用 `design-ui`、`design-typography`（中日双语提示，字号 12px，对比度 ≥ 4.5:1）。

## 不要做
- 不碰 `electron/`、`public/`、`README*`、`folder-sync.mjs`、`tests/`。
- `build.win`、`build.nsis`、`dist` 脚本不能变；`build/icon.png` 的输出也不能变。
- 不要推送，不要发布。

## 验收标准
- [ ] `node --test tests/mac-build.test.mjs` 全部通过
- [ ] `npm run dist` 在 Windows 上仍然能打出 `release/Marginalia-Setup-0.8.0.exe`
- [ ] 回执附上 `build/icon-mac.png` 和 `build/dmg-bg@2x.png` 的路径，我要看图

## 相关文件
- 规范 `plans/20261207-v80-spec.md` §4
- `scripts/make-icon.mjs`（40 行）
