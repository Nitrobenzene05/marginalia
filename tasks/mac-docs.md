# 派活单：Mac 网盘探测和 README 安装说明

类型：简单
档位：轻 —— 文案已经写好，代码改动在一个函数里。

## 背景
Marginalia 0.8.0 要出 macOS 版，规范在 `plans/20261207-v80-spec.md` §5。

## 要做什么
- `folder-sync.mjs`：`cloudFolders` 在 darwin 上补扫 `~/Library/CloudStorage` 下的 OneDrive / Dropbox，Google Drive 的子目录名补上 `マイドライブ`、`我的雲端硬碟`；`setFolder` 的路径报错在 darwin 上换示例路径。
- `README.md`、`README.ja.md`：加 macOS 安装一节，正文用 `plans/20261207-2122-gemini.md` §5 的中日成品文案，dmg 文件名用 `Marginalia-x.y.z-arm64.dmg` / `Marginalia-x.y.z-x64.dmg`；快捷键改成 `Ctrl + O` / `⌘O`，`Alt` 后面注明 macOS 为 `Option`。「数据位置」那句先查代码（`electron/main.mjs` 的 `dataDir`、`public/core/` 的存储）确认属实，不对就改成对的。

## 不要做
- 只改 `folder-sync.mjs`、`README.md`、`README.ja.md`。不碰 `tests/`（测试已写好）。
- Windows 上的探测顺序和报错文案不变。

## 验收标准
- [ ] `node --test tests/folder-sync.test.mjs` 全部通过
- [ ] 回执写明数据位置那句你核对的结果

## 相关文件
- `folder-sync.mjs` 第 40–75 行、第 108 行
