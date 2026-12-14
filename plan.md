# 当前大任务滚动计划（M1：档位 2 / Phase 1）

> 本文为当前唯一活动大任务 `M1` 的滚动计划，遵循用户级全局规范 `~/.codex/AGENTS.md`、[项目协作规范](AGENTS.md)（`version=2.2.0`）与 [自动台账协作流程](docs/agents-workflow.md)（`version=2.2.0`）。子任务状态仅在下文计划清单表维护；本计划不预拆后续暂缓大任务 `M2`–`M5`。

## 1. 基线、路径与有效约束

- **所属大任务**：`M1` — PR/MR 核心正确性缺陷修复与 GitLab 基础流程对齐（档位 2 / Phase 1）
- **唯一台账路径**：`D:\Dev\AiCode\Github-Operate\target.md`、`D:\Dev\AiCode\Github-Operate\plan.md`
- **实施工作树与分支**：`D:\Dev\AiCode\Github-Operate`（分支 `main`）
- **固定开发基线 SHA**：`3e325e5d196e1c1f1ef7f25866358263071ced13`
- **有效规范及版本**：
  - `~/.codex/AGENTS.md`（用户级全局规范）
  - `D:\Dev\AiCode\Github-Operate\AGENTS.md`（`my-agents-auto version=2.2.0`）
  - `D:\Dev\AiCode\Github-Operate\docs\agents-workflow.md`（`my-agents-auto version=2.2.0`）
- **当前授权状态**：用户于 2026-12-14 明确授权按 `docs/agents-workflow.md`（`2.2.0`）实施 `M1`（开发 → 验证 → 独立 A 审核与必要返修直至 `M1` 关闭）。`T1.1`–`T1.4` 全部完成开发、自检与全量网页回归验证并转 `🔎 待审核`，交独立 A 执行首轮整批审核（主会话停写）。
- **专项硬约束**：
  1. **严禁制造不可验证的中间状态**：每个子任务须在自身范围内同步维护对应测试，保证每个业务候选提交均通过对应单元与浏览器冒烟门禁。
  2. **保护 `inspect().commits` 正序契约**：`webui/pull-requests.js` 中 `merge()` 的 `rebase` 重放依赖 `inspect().commits` 按提交顺序从旧到新遍历；提交倒序仅能在视图层（`webui/pull-request-view.js`）渲染时反转。
  3. **保留 `(source, target)` 判重与安全删分支语义**：不得按原 P6 封死同源不同目标 MR，须保留现有多 MR 依赖下跳过自动删除远程来源分支的测试语义。
  4. **验证目录隔离**：执行测试前确保 `TEMP`/`TMP`/`TMPDIR` 指向项目内 `target/webui-validation/`，不写入项目外路径；不覆盖、不暂存用户原有 `command.md` 及其他无关未跟踪文件。
  5. **UI 布局与响应式底线**：桌面端 `1366×768` 必须支持真实鼠标滚轮到达关键操作与合并区，手机端 `390×844` 所有视图横向溢出 `<= 1px`；文本全部通过 `textContent` 渲染。

## 2. 计划清单表

| 子任务 | 名称 | 状态 | 执行方与阶段 | 前置依赖 | 固定业务候选 SHA | 审退计数（主会话 / B1 / B2） | 升级阶段 |
|---|---|---|---|---|---|---|---|
| T1.1 | 平台状态机核心缺陷修复与契约加固（P1、S2、S1 契约、Assignee） | 🔎 待审核 | 独立 A · 首轮独立审核 | 无 | `7497248ec64675ab04c58cb17595dc053f32be8f` | 0 / 0 / 0 | 常规 |
| T1.2 | 工作台模拟栏瘦身、`!N` 全栈统一与入口/列表引导修复（P3、P5、推送直达） | 🔎 待审核 | 独立 A · 首轮独立审核 | T1.1 | `156340373531ed8bbc55538d329bc312c2ba2685` | 0 / 0 / 0 | 常规 |
| T1.3 | 新建 MR 两步流程、跨分支草稿隔离与表单校验（P2、P4、自动标题与草稿联动） | 🔎 待审核 | 独立 A · 首轮独立审核 | T1.2 | `d2a285e26cc5ac6868fab145fbbff2f153b2c063` | 0 / 0 / 0 | 常规 |
| T1.4 | 详情页版本绑定审核、缺失/回退态闭环、活动流去重、视图提交倒序与文档同步 | 🔎 待审核 | 独立 A · 首轮独立审核 | T1.3 | `cc45a426af71ec06b227f0b927b049f9eddeedb7` | 0 / 0 / 0 | 常规 |

## 3. 子任务拆分与验收明细

### T1.1：平台状态机核心缺陷修复与契约加固（P1、S2、S1 契约、Assignee）

- **目标文件**：`webui/pull-requests.js`、`webui/tests/pull-requests.test.cjs`
- **实施边界**：
  1. **P1（来源回退不误判为外部合并）**：改造 `sync()` 外部合并判定为保守条件 `head && base && previousBase && head === request.head && base !== request.base && !repository.isAncestor(head, previousBase) && repository.isAncestor(head, base)`（其中 `previousBase = request.base || request.lastBase`）；来源回退后保持 `status = 'open'`，不写入 `merged`，也不清空已有讨论与历史事件；继续满足目标删除后重建的外部合并测试。同时优化 `reopen()` 在无新增提交时的报错文案，区分“已通过外部路径合入”与“来源当前无相对目标的新增提交”。
  2. **S2（空版本禁止正式批准）**：`dispatch()` 中 `review` 在 `decision !== 'comment'` 时校验 `request.head && request.base && view.mergeBase`，缺失分支或无有效基线时明确拒绝；`eligibility()` 有效批准统计要求 `Boolean(request.head && view.mergeBase)`，彻底杜绝 `null === null` 命中有效批准。
  3. **S1（平台版本校验契约加固）**：核实并保持 `dispatch()` 对 `payload.version`（`head`、`base` 及可选 `mergeBase`）的严格校验，支持 UI 传入查看时的实际版本并在版本漂移时拒绝旧审核提交；预留数据结构以兼容后续 `M2` 批量审核。
  4. **经办人（Assignee）轻量字段**：`create` 支持可选 `assignee`（校验合法身份或空值，默认发起人），提供更新经办人的最小平台能力（仅作者或负责人可调整并记入时间线），明确其仅表示跟进责任人，不影响审批权与合并权。
  5. **本步暂不更改 `#N → !N` 文案**：确保平台层修复完全兼容当前冒烟测试，避免制造中间态破坏。
- **验收条款与必跑验证**：
  - 新增单测覆盖：P1 来源回退 → 二次 `sync()`（如 `git status`）→ 目标推进无关提交仍保持 `open` → 恢复并真实合入目标后正确标 `merged`；S2 删除来源远程分支后尝试批准被拒且 `approvals.length === 0`；S1 旧 `version` 拒绝；Assignee 合法与非法身份校验。
  - 验证命令：`node --test webui/tests/*.test.cjs` 与 `node --test webui/tests/pull-requests-smoke.cjs` 全通过。

### T1.2：工作台模拟栏瘦身、`!N` 全栈统一与入口/列表引导修复（P3、P5、推送直达）

- **目标文件**：`webui/pull-requests.js`（仅 `#N → !N` 文案）、`webui/app.js`、`webui/repo-browser.js`、`webui/pull-request-view.js`、`webui/pull-requests.css`、`webui/tests/pull-requests.test.cjs`、`webui/tests/pull-requests-smoke.cjs`
- **实施边界**：
  1. **全栈统一 `!N` 编号**：平台输出、错误提示、合并提交信息（`Merge MR !N` / `(!N)`）、终端平台日志、撤销预览、MR 列表行、详情导航、详情标题及代码页横幅全部统一为 `!N`，消除 `#1` / `!1` 混用。
  2. **顶部紧凑「练习模拟栏」**：收敛原占竖向空间的 `pr-undo-preview` 与 `pr-settings`，在弹窗内以清晰的视觉边界将“当前身份一键切换 + 撤销上一步及紧凑预览 + 折叠「项目设置（分支保护）」”归入练习模拟栏，下方呈现干净的 GitLab 代码/合并请求工作区。
  3. **P3（代码页横幅优先当前分支与多 MR 引导）**：重构 `renderCodeBanner()` 查找顺序——优先检查当前浏览分支是否已有开放 MR（单条显示「查看合并请求 !N」直达详情；多条展示目标分支及对应 `!N` 可选入口）；若无再检查当前分支是否可新建 MR；仅当当前分支既无开放 MR 也无可建提交时，才兜底展示其他分支候选。
  4. **终端 `git push` 直达入口**：在 `app.js` 终端输出渲染中，当成功推送非公共功能分支且 `prReady` 时，附加离线可点击的快捷引导按钮（当前分支已有开放 MR 时显示「查看合并请求 !N」，否则显示「为 `<分支>` 创建合并请求」直达新建页并预填分支）；该按钮仅作 DOM 交互辅助，不污染纯文本历史复制内容。
  5. **P5（准确开放数与「待我审核」筛选）**：顶栏触发按钮由 `（N 待审）` 改为准确开放数（如 `代码仓库（N 开放）`）；MR 列表新增「待我审核」筛选页签，按“开放、非草稿、非本人发起、已指派为审核人、且当前轮尚未完成批准或要求修改”精准统计。
- **验收条款与必跑验证**：
  - 更新受 `!N` 和顶栏文案影响的既有单测与冒烟断言；新增回归覆盖 P3（浏览已有 MR 的分支 B 不再推荐分支 A；同源多开放 MR 横幅可选查看）、P5（草稿/已批准不计为待我审核；要求修改后不占审核人待办）、终端 `git push` 快捷按钮（不污染复制历史）以及桌面 `1366×768` 滚轮与手机 `390×844` 零横向溢出。
  - 验证命令：`node --test webui/tests/*.test.cjs webui/tests/pull-requests-smoke.cjs webui/tests/browser-smoke.cjs webui/tests/command-undo-smoke.cjs webui/tests/startup-smoke.cjs` 全通过。

### T1.3：新建 MR 两步流程、跨分支草稿隔离与表单校验（P2、P4、自动标题与草稿联动）

- **目标文件**：`webui/pull-request-view.js`、`webui/pull-requests.css`、`webui/tests/pull-requests-smoke.cjs`
- **实施边界**：
  1. **两步创建流与入口分流**：
     - 列表页「新建合并请求」先进入 **Step 1（选择并比较分支）**：选择已推送的来源与目标分支，展示两端最新提交及差异摘要，主按钮为「比较分支并继续」（仅切换表单步骤，不分配 `!N` 编号，支持返回列表）；
     - 推送横幅与终端 `git push` 链接直达 **Step 2（填写合并请求）**：顶部展示 `source → target` 与「更改分支」链接（可回到 Step 1），保留变更摘要/文件与提交预览；调整表单结构，确保桌面 `1366×768` 与手机 `390×844` 下「创建合并请求」主按钮位于经办人、审核人、合并选项及差异摘要之后，不易遗漏默认选项。
  2. **P2（草稿按 `(actor, source, target)` 隔离）**：按 `(actor, source, target)` 维度保存标题、说明、草稿、`assignee`、`reviewers`、`deleteSource`、`squash`；切换不同分支组合时不继承旧分支标题和自动删分支勾选，回到原分支组合自动恢复草稿；同时保持 `capture()` / `restore()` 深拷贝与撤销快照不互相污染。
  3. **P4（无效比较拦截提交）**：Step 1 与 Step 2 对同分支、无待合入提交、同源同目标重复等无效比较均禁用继续/提交按钮并在 `submit` 事件拦截回车提交（不触发失败平台写操作，不污染撤销栈）；同源同目标重复时直接提供「查看合并请求 !N」按钮；同源不同目标已有开放 MR 时展示清晰的非阻塞提醒与原 MR 链接（不误导未实现的“编辑目标分支”）。
  4. **自动预填可编辑标题与 `Draft:` 联动**：首次进入某有效分支组合且作者未手动改写时，自动预填标题（单提交取首行提交说明，多提交取首条非空提交说明或可读分支名）；「标记为草稿」复选框与标题 `Draft:` 前缀双向联动，去掉草稿前缀后若标题为空则禁用创建按钮。
- **验收条款与必跑验证**：
  - 适配 `pull-requests-smoke.cjs` 的 `create()` 流程并新增回归覆盖：列表两步入口与推送直达入口、P2 双分支交替不串标题和 `deleteSource` 且返回原分支恢复、P4 无效比较禁提交且撤销栈不变、同源同目标直达与同源不同目标非阻塞提醒、`Draft:` 双向联动与空标题禁用、桌面 `1366×768` 与手机 `390×844` 零横向溢出。
  - 验证命令：`node --test webui/tests/*.test.cjs webui/tests/pull-requests-smoke.cjs webui/tests/command-undo-smoke.cjs` 全通过。

### T1.4：详情页版本绑定审核、缺失/回退态闭环、活动流去重、视图提交倒序与文档同步

- **目标文件**：`webui/pull-request-view.js`、`webui/pull-requests.css`、`README.md`、`webui/tests/pull-requests-smoke.cjs`
- **实施边界**：
  1. **S1（UI 侧审核草稿版本绑定闭环）**：打开/编辑审核面板或勾选审核结论时绑定当时查看的 `{ head, base, mergeBase }`；当来源推送或比较基线发生变化时，保留旧草稿文本供参考、自动清除“批准/要求修改”结论并明确提示版本变化（例如“原版本 C4 之后有新提交 C5，请查看改动后重新选择结论”）；提交审核时向 `act('review', ...)` 显式传入绑定的查看版本而非现取最新提交，杜绝旧稿批准新版；草稿数据结构预留扩展位以承接 `M2` 批量审核。
  2. **S2（UI 侧缺失分支保护）**：当来源或目标远程分支已删除或 `view.mergeBase` 不可用时，隐藏/禁用概览快捷批准与正式审核结论入口，展示缺失分支名称及恢复指引，同时保留历史信息与普通讨论。
  3. **P1（UI 侧回退无待合入提交提示）**：当开放 MR 来源回退导致 `view.commits.length === 0` 时，在合并检查清单与变更页清晰提示“来源当前没有相对目标的新增提交，历史讨论已保留，继续推送后可恢复评审”；同步修正 `closedState()` 在关闭态来源回退（非外部合入）时的说明文案。
  4. **概览活动流去重、经办人展示与视图提交倒序**：
     - 整合概览页评论、审核意见、行内讨论与系统事件，消除同一条评审/评论全文在讨论区与活动记录重复出现；
     - 在侧边栏与概览元信息展示轻量经办人（Assignee，作者/负责人可调整）并清晰区分审核人（Reviewers）；
     - 详情提交页与创建预览提交列表**仅在视图层**按从新到旧倒序展示（不修改 `pull-requests.js` 中 `inspect().commits` 的正序数组，保障 `rebase` 合并重放不受影响）。
  5. **文档与整批验收同步**：同步更新 [README.md](README.md) 中「PR 审核练习」章节的流程与说明；执行全量网页回归门禁（全部 `*.test.cjs` 与 `*-smoke.cjs`，含 `service-smoke.cjs`）。
- **验收条款与必跑验证**：
  - 新增端到端回归覆盖：S1（C4 选中批准草稿 → 作者推 C5 → 审核人结论重置且旧稿不能直接批准 C5）、S2（删源远程分支后无批准按钮且有效批准为 0）、P1（源回退后仍开放且展示无待合入提交提示）、活动流不重复全文、提交页新到旧倒序、Assignee 展示与调整。
  - 整批终验命令（在 `target/webui-validation/` 隔离环境与配置 `GIT_PLAYGROUND_CHROMIUM` 下）：
    `node --test webui/tests/*.test.cjs webui/tests/*-smoke.cjs` 全通过，且 `git diff --check` 与 UTF-8 编码核验通过。

## 4. 交审自检记录

> 每次交审前由主会话将原验收条款、关键实现选择、边界、已知风险与验证结果绑定到固定业务候选 SHA。当前尚未进入开发阶段。

| 轮次 | 子任务 | 固定业务候选 SHA | 关键实现与边界说明 | 验证命令与结果 | 已知风险 / 限制 |
|---|---|---|---|---|---|
| 1 | T1.1 | `7497248ec64675ab04c58cb17595dc053f32be8f` | [webui/pull-requests.js](webui/pull-requests.js)：P1 改用保守外部合并判据（`head===request.head && base!==request.base && !isAncestor(head, previousBase) && isAncestor(head, base)`）并新增 `reopenState()` 区分外部合入与来源撤回；S2 缺失分支/基线时拒绝正式审核且 `eligibility()` 强制 `request.head && view.mergeBase` 杜绝 `null===null`；S1 在 `dispatch()` 补充可选 `version.mergeBase` 校验；新增 `assignee`（默认发起人、不授予自批或越权合并）。本步暂不改 `#N→!N` 文案，保持现有测试零破坏。 | `webui/tests/*.test.cjs`（含 `git-reference.test.cjs`）+ `pull-requests.test.cjs` + `pull-requests-smoke.cjs` 全通过（PR 单测与冒烟 46/46、非 git-reference 全量单测 288/288、UTF-8 与 `git diff --check` 通过） | `#N→!N` 全栈统一与 UI 侧 S1/S2/P1 展示分别在 T1.2/T1.4 收口 |
| 1 | T1.2 | `156340373531ed8bbc55538d329bc312c2ba2685` | 全栈统一 `!N` 编号（含合并提交与终端平台日志）；[webui/repo-browser.js](webui/repo-browser.js) 挂载紧凑「练习模拟栏」（三身份一键切换 + 撤销预览 + 折叠 `#pr-project-settings`，且代码页撤销不逃逸焦点）；P3 重构 `renderCodeBanner()` 优先当前分支已有单/多开放 MR 再兜底其他分支；[webui/app.js](webui/app.js) 终端 `git push` 成功渲染离线快捷入口（不污染历史复制）；P5 顶栏改准确开放数，列表增「待我审核」筛选并单次缓存 `inspect()`。 | 非 git-reference 全部单测 + `pull-requests-smoke.cjs` + `browser-smoke.cjs` + `command-undo-smoke.cjs` + `startup-smoke.cjs` 共 340/340 全通过（含 `1366×768` 滚轮与 `390×844` 零横向溢出、UTF-8 与 `git diff --check` 通过） | 两步创建流与 P2/P4 在 T1.3 收口；全量含 `git-reference.test.cjs` 与 `service-smoke.cjs` 在 T1.4 终验 |
| 1 | T1.3 | `d2a285e26cc5ac6868fab145fbbff2f153b2c063` | [webui/pull-request-view.js](webui/pull-request-view.js)：列表入口拆为 Step 1（选择并比较分支，不占编号）→ Step 2（填写表单 + 变更预览 + 底部主提交按钮），横幅/终端推送入口直达 Step 2 且可「更改分支」；P2 按 `(actor, source, target)` 隔离创建草稿与 `deleteSource`；P4 禁用无效比较的继续与提交并拦截回车提交（不污染撤销栈），同源同目标直达原 MR，同源不同目标展示非阻塞提醒；自动预填可编辑标题并实现 `Draft:` 前缀与草稿开关双向联动（就绪时自动去前缀）；发起页支持选择经办人。 | 非 git-reference 全部单测 + `pull-requests-smoke.cjs` + `command-undo-smoke.cjs` + `startup-smoke.cjs` 共 322/322 全通过（含手机 `390×844` 按钮顺序与零横向溢出、UTF-8 与 `git diff --check` 通过） | S1/S2/P1 详情页闭环、活动流去重、视图提交倒序、文档同步及全量回归在 T1.4 收口 |
| 1 | T1.4 | `cc45a426af71ec06b227f0b927b049f9eddeedb7` | [webui/pull-request-view.js](webui/pull-request-view.js) + [webui/pull-requests.js](webui/pull-requests.js) + [README.md](README.md)：S1 `act()` 尊重调用方显式绑定版本，`buildReviewPanel()` 绑定 `{ head, base, mergeBase }`，版本漂移时保留旧意见供参考并清除旧结论、展示 `#pr-review-stale` 警告且未重新确认前按旧版本送平台拦截，概览快捷批准同步绑定渲染时版本；S2/P1 缺失分支或无待合入提交时隐藏快捷批准并展示缺失/回退提示（含侧边栏与讨论区防 `null===null`）；活动流 `timeline` 过滤已在讨论区完整展示的 `comment`/`reply` 且 `review` 事件不复写正文；侧边栏展示并支持作者/负责人调整经办人；仅在视图层倒序展示提交（保护 `inspect().commits` 正序供 `rebase` 重放）；同步更新 [README.md](README.md)。 | 完整网页回归 `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'`（含 `git-reference.test.cjs`、`browser-smoke.cjs`、`command-undo-smoke.cjs`、`pull-requests-smoke.cjs`、`service-smoke.cjs`、`startup-smoke.cjs`）共 **374/374 全通过**；全部修改文件无 BOM UTF-8 校验及 `git diff --check` 通过；临时产物均位于 `target/webui-validation/` | 纯 `webui/` 与文档改动，未触及桌面打包/服务路由/发布流程，故未执行 `npm run dist:win` 或升级夹具验证；工作区既有未提交文件（`command.md` 等）保持未动 |

## 5. 审核、补证、复议与升级修复登记

> 登记每次委派的任务标识、驱动与模型选项、实例、固定候选、审退去重键 `(子任务, 候选 SHA, 轮次)` 及交接依据。当前尚未发起审核或修复委派。

| 轮次 | 阶段 | 角色 | 任务标识 / 线程链接 | 实例与配置 | 目标范围与固定候选 | 去重键 | 交接依据与结果 |
|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — |

## 6. 冻结意见、逐条核验与异议复验流水

> 首审、常规/专项复验与异议复议的冻结意见及逐条核验记录集中登记于此，仅独立审核方 A 可修正、撤回或关闭冻结意见。当前暂无意见记录。
