# 派活单：按账号分库 + 同步合并

类型：复杂

## 背景
Marginalia 加了 Google 账号登录。每个账号在本机用独立的 IndexedDB 库；书架（读过的文章）和收藏词通过本地服务的 `/api/google/sync/*` 同步到用户 Drive 的 appDataFolder，多台电脑之间按「后写者胜」合并。本单做存储层和同步逻辑，界面由主控接线。

## 要做什么
1. 改 `public/core/store.js`（保持现有导出的签名和语义不变，下面是新增与调整）：
   - 分库：新增 `useDatabase(name)`，关闭当前连接、之后的操作都用新库名。默认库名 `marginalia`。新增 `currentDatabase()` 返回当前库名。
   - 时间戳：`savePaper`、`saveWord`、`updateWord`、`importVocab` 写入时都设置 `updatedAt = Date.now()`。
   - 软删除：`deletePaper(id)` / `deleteWord(word)` 不再真删，改成写墓碑 `{ id|word, deletedAt: now, updatedAt: now }`（去掉其他字段）。`getPaper`/`getWord` 遇到墓碑返回 `undefined`；`listPapers`/`listWords`/`exportAll` 不含墓碑。`updateWord(old)`（撤销删除用）覆盖墓碑即恢复。`saveWord` 遇到墓碑按新词处理（不要合并墓碑的字段）。
   - 新增 `touchPaper(id, fields)`：只合并 `openedAt`、`progress`（0~1）这类轻字段并更新 `updatedAt`；论文不存在或是墓碑时什么都不做。
   - 新增同步用的三个函数（见接口）：`exportSyncState`、`applySyncState`、`mergeFromDatabase`。
   - 数据库版本仍为 1，不加新的 object store。
2. 新建 `public/core/sync.js`：纯合并函数 + 同步编排（依赖注入，不直接 import store 或 fetch）。
3. 新建 `tests/sync.test.mjs`：用内存假 store 和假 api 测合并与编排（Node 里没有 IndexedDB，store.js 本身不测）。

## 接口（必须严格遵守）
```
// ---------- store.js 新增 ----------
useDatabase(name: string): void
currentDatabase(): string
touchPaper(id: string, fields: { openedAt?: number, progress?: number }): Promise<void>

exportSyncState(): Promise<{ papers: PaperMeta[], words: WordEntry[] }>
   // 含墓碑。PaperMeta = 论文记录去掉 pdf 和 sections/outline/references 等大字段后的元数据：
   //   { id, title, authors, disciplines, source, addedAt, openedAt, progress, updatedAt, deletedAt?, hasPdf: boolean }
   // WordEntry = 收藏词完整记录（含 srs、updatedAt、deletedAt?）
applySyncState({ papers?: PaperMeta[], words?: WordEntry[] }): Promise<void>
   // 原样写入（保留传入的 updatedAt，不改成现在）。
   // 论文：本地已有完整记录时只合并元数据字段，保留本地的 pdf 和正文；本地没有时写入元数据（标记 stub: true，表示正文未下载）；
   // 墓碑直接覆盖。
savePaperFromSync(paper): Promise<void>
   // 写入从云端下载的完整论文（无 pdf），保留传入 updatedAt，去掉 stub；若本地已有 pdf 则保留本地 pdf。
mergeFromDatabase(name: string): Promise<{ papers: number, words: number }>
   // 把另一个库（如访客库 marginalia）的全部记录按后写者胜合并进当前库，返回实际写入条数。不删除源库。

// ---------- sync.js ----------
export const FILES = { library: 'library.json', vocab: 'vocab.json', paper: id => `paper-${id}.json` }
export const TOMBSTONE_TTL = 90 * 24 * 3600 * 1000

export function mergeRecords(local: Record[], remote: Record[], key: 'id' | 'word', now = Date.now())
  → { merged: Record[], toLocal: Record[], remoteChanged: boolean }
  // 按 key 对齐；updatedAt 大者胜（相等时保留本地）；缺 updatedAt 视为 0。
  // 墓碑也按 updatedAt 比较。merged 里去掉 deletedAt 早于 now - TOMBSTONE_TTL 的墓碑。
  // toLocal = 远端胜出且与本地不同的记录；remoteChanged = merged 与 remote 有任何差异（新增、更新、删去过期墓碑）。

export async function syncNow({ api, store, onProgress? })
  // api:   { list(): Promise<{files:[{name, modifiedTime}]}>, get(name): Promise<object|null>, put(name, obj): Promise<void> }
  // store: { exportSyncState, applySyncState, getPaper, savePaperFromSync }
  // 步骤：
  //  1. 并行 get library.json / vocab.json（null 视为空）；格式 { version: 1, papers: PaperMeta[] } / { version: 1, words: WordEntry[] }
  //  2. 与 store.exportSyncState() 分别 mergeRecords；toLocal 交给 store.applySyncState
  //  3. remoteChanged 时 put 合并后的文件
  //  4. 合并后未删除的论文：本地是 stub 或本地没有、且云端有 paper-<id>.json → get 后 savePaperFromSync
  //     本地有完整记录、云端没有 paper-<id>.json，或本地 updatedAt 比云端文件 modifiedTime 新 → put（去掉 pdf 字段）
  //  5. onProgress?.({ step, done, total }) 可选回调
  // 返回 { papers: { pulled, pushed }, words: { pulled, pushed }, files: { downloaded, uploaded } }
  // 任一步抛错就向上抛（由界面显示），已完成的写入不回滚。
```

## 设计规范
- 不涉及界面。代码风格跟随现有 store.js（无分号的那种）或 sync.js 自选一种但同文件统一。

## 不要做
- 只改 `public/core/store.js`，新建 `public/core/sync.js`、`tests/sync.test.mjs`。
- 不要碰 `server.mjs`、`google.mjs`、`tests/google.test.mjs`（另一张单在改），不要碰 `public/app.js`（主控在改）。
- 不引入依赖。

## 验收标准
- [ ] `node --test tests/` 全部通过（现有 58 个 + 新测试；另一张单可能同时在加测试，互不影响）。
- [ ] `node --input-type=module --check < public/core/store.js` 无语法错误。
- [ ] sync 测试至少覆盖：本地新 / 远端新 / 双方都改取新者 / 相等保留本地；墓碑胜过旧记录、旧墓碑被新记录复活；过期墓碑被清理且 remoteChanged=true；syncNow 首次（云端空）全量上传；另一台机器拉取后 stub 论文被补全；本地论文更新后重新上传；put 的论文不含 pdf。
- [ ] 回执 notes 写清 store.js 每个导出的行为变化。

## 相关文件
- `public/core/store.js`
- 方案：`plans/2026-12-05-claude-app.md`
