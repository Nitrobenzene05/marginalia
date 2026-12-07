# 派活单：发布流水线（Windows + macOS → 草稿 Release）和发布说明

类型：简单
档位：中 —— 配置项都写死在规范里，但 workflow 有三个 job，还要处理 Secret。

## 背景
0.8.1 加应用内更新，规范在 `plans/20261207-v81-spec.md` §4。以后 Windows 安装包也在 GitHub Actions 上构建（本机路径过长，NSIS 会失败）。

## 要做什么
- 新建 `.github/workflows/release.yml`，删除 `.github/workflows/mac.yml`（规范 §4）。
- `README.md`、`README.ja.md`：加「发布新版」一节（规范 §4 第二条）。

## 不要做
- 只改上面这些文件。不碰 `package.json`、`electron/`、`public/`、`tests/`。
- 不要推送、不要打标签、不要发布。

## 验收标准
- [ ] `node --test tests/mac-build.test.mjs` 全部通过
- [ ] 用 `npx --yes @action-validator/cli .github/workflows/release.yml`（或同类工具）校验 YAML，回执写出结果；装不上就说明，并写明你人工核对了哪些
- [ ] 回执写明：`publish` job 怎么拿到两边的产物；`GOOGLE_CLIENT_JSON` 没配置时怎么跳过

## 相关文件
- 现有 `.github/workflows/mac.yml`
- 规范 `plans/20261207-v81-spec.md` §4
