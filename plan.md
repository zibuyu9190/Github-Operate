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
- **授权与交接**　用户于 2026-12-14 明确授权按 `docs/agents-workflow.md`（`2.2.0`）实施 `M1`，涵盖开发、验证、独立 A 审核与必要返修直至关闭。主会话在交审提交 `7332324` 后停写。第 3 轮独立 A 复验见第 5、6 节。保留本计划，未授权展开后续大任务。
- **专项硬约束**：
  1. **严禁制造不可验证的中间状态**：每个子任务须在自身范围内同步维护对应测试，保证每个业务候选提交均通过对应单元与浏览器冒烟门禁。
  2. **保护 `inspect().commits` 正序契约**：`webui/pull-requests.js` 中 `merge()` 的 `rebase` 重放依赖 `inspect().commits` 按提交顺序从旧到新遍历；提交倒序仅能在视图层（`webui/pull-request-view.js`）渲染时反转。
  3. **保留 `(source, target)` 判重与安全删分支语义**：不得按原 P6 封死同源不同目标 MR，须保留现有多 MR 依赖下跳过自动删除远程来源分支的测试语义。
  4. **验证目录隔离**：执行测试前确保 `TEMP`/`TMP`/`TMPDIR` 指向项目内 `target/webui-validation/`，不写入项目外路径；不覆盖、不暂存用户原有 `command.md` 及其他无关未跟踪文件。
  5. **UI 布局与响应式底线**：桌面端 `1366×768` 必须支持真实鼠标滚轮到达关键操作与合并区，手机端 `390×844` 所有视图横向溢出 `<= 1px`；文本全部通过 `textContent` 渲染。

## 2. 计划清单表

| 子任务 | 名称 | 状态 | 执行方与阶段 | 前置依赖 | 固定业务候选 SHA | 审退计数（主会话 / B1 / B2） | 升级阶段 |
|---|---|---|---|---|---|---|---|
| T1.1 | 平台状态机核心缺陷修复与契约加固（P1、S2、S1 契约、Assignee） | ✅ 已完成 | 独立 A · 第 3 轮核实未受影响，保留首审结论，见第 5 节 | 无 | `7497248ec64675ab04c58cb17595dc053f32be8f` | 0 / 0 / 0 | 常规 |
| T1.2 | 工作台模拟栏瘦身、`!N` 全栈统一与入口/列表引导修复（P3、P5、推送直达） | ✅ 已完成 | 独立 A · 第 3 轮复验通过，A2-01 已关闭，见第 5、6 节 | T1.1 | `3dedb1b036d4d56276e572e6cdb215126a3a4809` | 2 / 0 / 0 | 常规 |
| T1.3 | 新建 MR 两步流程、跨分支草稿隔离与表单校验（P2、P4、自动标题与草稿联动） | ✅ 已完成 | 独立 A · 第 3 轮复验通过，A1-06 已关闭，见第 5、6 节 | T1.2 | `f4661e8c261f7a2c6452450c79c17a96580aeca0` | 2 / 0 / 0 | 常规 |
| T1.4 | 详情页版本绑定审核、缺失/回退态闭环、活动流去重、视图提交倒序与文档同步 | ✅ 已完成 | 独立 A · 第 3 轮核实未受影响，保留第 2 轮结论，见第 5、6 节 | T1.3 | `ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7` | 1 / 0 / 0 | 常规 |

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

> 每次交审前由主会话将原验收条款、关键实现选择、边界、已知风险与验证结果绑定到固定业务候选 SHA。下表保留交审时的判断。

| 轮次 | 子任务 | 固定业务候选 SHA | 关键实现与边界说明 | 验证命令与结果 | 已知风险 / 限制 |
|---|---|---|---|---|---|
| 1 | T1.1 | `7497248ec64675ab04c58cb17595dc053f32be8f` | [webui/pull-requests.js](webui/pull-requests.js)：P1 改用保守外部合并判据（`head===request.head && base!==request.base && !isAncestor(head, previousBase) && isAncestor(head, base)`）并新增 `reopenState()` 区分外部合入与来源撤回；S2 缺失分支/基线时拒绝正式审核且 `eligibility()` 强制 `request.head && view.mergeBase` 杜绝 `null===null`；S1 在 `dispatch()` 补充可选 `version.mergeBase` 校验；新增 `assignee`（默认发起人、不授予自批或越权合并）。本步暂不改 `#N→!N` 文案，保持现有测试零破坏。 | `webui/tests/*.test.cjs`（含 `git-reference.test.cjs`）+ `pull-requests.test.cjs` + `pull-requests-smoke.cjs` 全通过（PR 单测与冒烟 46/46、非 git-reference 全量单测 288/288、UTF-8 与 `git diff --check` 通过） | `#N→!N` 全栈统一与 UI 侧 S1/S2/P1 展示分别在 T1.2/T1.4 收口 |
| 1 | T1.2 | `156340373531ed8bbc55538d329bc312c2ba2685` | 全栈统一 `!N` 编号（含合并提交与终端平台日志）；[webui/repo-browser.js](webui/repo-browser.js) 挂载紧凑「练习模拟栏」（三身份一键切换 + 撤销预览 + 折叠 `#pr-project-settings`，且代码页撤销不逃逸焦点）；P3 重构 `renderCodeBanner()` 优先当前分支已有单/多开放 MR 再兜底其他分支；[webui/app.js](webui/app.js) 终端 `git push` 成功渲染离线快捷入口（不污染历史复制）；P5 顶栏改准确开放数，列表增「待我审核」筛选并单次缓存 `inspect()`。 | 非 git-reference 全部单测 + `pull-requests-smoke.cjs` + `browser-smoke.cjs` + `command-undo-smoke.cjs` + `startup-smoke.cjs` 共 340/340 全通过（含 `1366×768` 滚轮与 `390×844` 零横向溢出、UTF-8 与 `git diff --check` 通过） | 两步创建流与 P2/P4 在 T1.3 收口；全量含 `git-reference.test.cjs` 与 `service-smoke.cjs` 在 T1.4 终验 |
| 1 | T1.3 | `d2a285e26cc5ac6868fab145fbbff2f153b2c063` | [webui/pull-request-view.js](webui/pull-request-view.js)：列表入口拆为 Step 1（选择并比较分支，不占编号）→ Step 2（填写表单 + 变更预览 + 底部主提交按钮），横幅/终端推送入口直达 Step 2 且可「更改分支」；P2 按 `(actor, source, target)` 隔离创建草稿与 `deleteSource`；P4 禁用无效比较的继续与提交并拦截回车提交（不污染撤销栈），同源同目标直达原 MR，同源不同目标展示非阻塞提醒；自动预填可编辑标题并实现 `Draft:` 前缀与草稿开关双向联动（就绪时自动去前缀）；发起页支持选择经办人。 | 非 git-reference 全部单测 + `pull-requests-smoke.cjs` + `command-undo-smoke.cjs` + `startup-smoke.cjs` 共 322/322 全通过（含手机 `390×844` 按钮顺序与零横向溢出、UTF-8 与 `git diff --check` 通过） | S1/S2/P1 详情页闭环、活动流去重、视图提交倒序、文档同步及全量回归在 T1.4 收口 |
| 1 | T1.4 | `cc45a426af71ec06b227f0b927b049f9eddeedb7` | [webui/pull-request-view.js](webui/pull-request-view.js) + [webui/pull-requests.js](webui/pull-requests.js) + [README.md](README.md)：S1 `act()` 尊重调用方显式绑定版本，`buildReviewPanel()` 绑定 `{ head, base, mergeBase }`，版本漂移时保留旧意见供参考并清除旧结论、展示 `#pr-review-stale` 警告且未重新确认前按旧版本送平台拦截，概览快捷批准同步绑定渲染时版本；S2/P1 缺失分支或无待合入提交时隐藏快捷批准并展示缺失/回退提示（含侧边栏与讨论区防 `null===null`）；活动流 `timeline` 过滤已在讨论区完整展示的 `comment`/`reply` 且 `review` 事件不复写正文；侧边栏展示并支持作者/负责人调整经办人；仅在视图层倒序展示提交（保护 `inspect().commits` 正序供 `rebase` 重放）；同步更新 [README.md](README.md)。 | 完整网页回归 `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'`（含 `git-reference.test.cjs`、`browser-smoke.cjs`、`command-undo-smoke.cjs`、`pull-requests-smoke.cjs`、`service-smoke.cjs`、`startup-smoke.cjs`）共 **374/374 全通过**；全部修改文件无 BOM UTF-8 校验及 `git diff --check` 通过；临时产物均位于 `target/webui-validation/` | 纯 `webui/` 与文档改动，未触及桌面打包/服务路由/发布流程，故未执行 `npm run dist:win` 或升级夹具验证；工作区既有未提交文件（`command.md` 等）保持未动 |
| 2 | T1.2 | `1263516e683ac03bc7d50cbc2d1de35db07ec282` | [webui/pull-request-view.js](webui/pull-request-view.js) + [webui/pull-requests.css](webui/pull-requests.css) + [webui/graph-viewer.css](webui/graph-viewer.css)：A1-01 `needsMyReview()` 对 `changes` 核对当前有效版本（含 `head`/`mergeBase`/`commits.length`），补推新版后重入待我审核且保留原合并门禁；A1-02 `startCreateFor()` 同时校验 `source` 与 `target` 存在且不同，目标已删时返回列表并报明确错误，不误导至排序首项；A1-03 为 `.terminal-mr-shortcut`/`.terminal-mr-btn` 补齐 `max-width:100%` 与 `overflow-wrap:anywhere`；A1-04 为 `.pr-undo-preview`（限高 `2.9em` 内部滚动、保留完整 `title`/文本）、`#pr-undo-close-note` 及 `.repo-sim-bar`（`max-height:28dvh`）约束占高，不改撤销数据结构。 | `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/pull-requests-smoke.cjs' 'webui/tests/browser-smoke.cjs' 'webui/tests/command-undo-smoke.cjs' 'webui/tests/startup-smoke.cjs'` 共 **375/375 全通过**（含真实 Git 对照与 4 项新增 T1.2 返修回归）；无 BOM UTF-8 与 `git diff --check` 通过 | 表单内已选分支失效恢复、创建页长文本断行与 A1-05～07 在 T1.3 收口；未改动 `webui/pull-requests.js`（T1.1 不受影响） |
| 2 | T1.3 | `19d560c55654194dce22d4ec4e705d9d7f28805a` | [webui/pull-request-view.js](webui/pull-request-view.js) + [webui/pull-requests.css](webui/pull-requests.css)：A1-02 `renderCreate()` 检出已选来源/目标缺失时强制退回 Step 1、以空占位项禁继续与提交且保留原有效草稿；A1-03 为 `.pr-ref`/`.pr-route-alert`/`.pr-compose-route-text`/表单卡片补齐 `min-width:0;max-width:100%;overflow-wrap:anywhere`；A1-05 `openRequest()` 在已位于 MR 页签时显式 `update()`，使两步重复与同源其他目标链接直达详情并隐藏创建页；A1-06 切换草稿复选框标记 `draft.titleTouched=true` 杜绝重绘回弹；A1-07 保留完整标题、增设 `#pr-create-title-error` 超限提示、超 160 字符禁提交并拦截 Enter/submit 不污撤销栈。 | `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/pull-requests-smoke.cjs' 'webui/tests/command-undo-smoke.cjs' 'webui/tests/startup-smoke.cjs'` 共 **358/358 全通过**（含真实 Git 对照与 A1-02/03/05/06/07 全部新增回归）；无 BOM UTF-8 与 `git diff --check` 通过 | A1-08/09 与全量网页回归（含 `browser-smoke.cjs` 与 `service-smoke.cjs`）在 T1.4 收口；未改动 `webui/pull-requests.js`（T1.1 不受影响） |
| 2 | T1.4 | `ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7` | [webui/pull-request-view.js](webui/pull-request-view.js) + [webui/pull-requests.css](webui/pull-requests.css)：A1-08 `renderDiscussion()` 保留每人当前正式结论并新增 `.pr-review-history` 区块单独展示同一审核人早期轮次正式审核（标注「历史审核（要求修改/批准改动）」及原提交版本），每条正文在可见概览恰出现 1 次且保留普通评论/行内讨论/回复去重与既有权限门禁；A1-09 `buildReviewPanel()` 按 `head`、`base`、`mergeBase` 实际变化动态构造 `#pr-review-stale` 提示，来源不变而目标独立推进或快进推进共同祖先时明确指明变动字段（不再输出相同来源版本），并保留旧正文、清空旧结论与平台版本拦截。 | 完整 CI 网页回归 `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'`（含 `git-reference.test.cjs` 及全部 5 项 `*-smoke.cjs`）共 **379/379 全通过**（0 失败，0 跳过）；全部修改文件无 BOM UTF-8 与 `git diff --check` 通过；临时产物均位于 `target/webui-validation/` | 本轮返修仅涉及 `webui/pull-request-view.js`、`webui/pull-requests.css`、`webui/graph-viewer.css`、`webui/tests/pull-requests-smoke.cjs`，未改动 `webui/pull-requests.js`（T1.1 保持有效通过）、桌面打包、静态路由或发布脚本；工作区既有用户文件保持未动 |
| 3 | T1.2 | `3dedb1b036d4d56276e572e6cdb215126a3a4809` | [webui/graph-viewer.css](webui/graph-viewer.css)：A2-01 为 `.repo-mr-banner`、`.repo-mr-banner-copy`、`.repo-mr-banner-actions` 及 `.repo-mr-banner-actions .button` 补齐 `max-width:100%`、`min-width:0`、`white-space:normal`、`overflow-wrap:anywhere`，消除 390px 下同源长目标多 MR 按钮右裁与横向溢出（不依赖隐藏溢出、不截断目标名）。 | `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/pull-requests-smoke.cjs' 'webui/tests/browser-smoke.cjs' 'webui/tests/command-undo-smoke.cjs' 'webui/tests/startup-smoke.cjs'` 共 **379/379 全通过**（含真实 Git 对照与 A2-01 390px 同源双目标双容器宽差及双按钮跳转回归）；无 BOM UTF-8 与 `git diff --check` 通过 | 仅改 `.repo-mr-banner*` 样式与冒烟用例，未触及 `pull-requests.js`（T1.1）与详情审核逻辑（T1.4）；A1-06 与全量回归（含 `service-smoke.cjs`）在 T1.3 收口 |
| 3 | T1.3 | `f4661e8c261f7a2c6452450c79c17a96580aeca0` | [webui/pull-request-view.js](webui/pull-request-view.js)：A1-06 新增 `DRAFT_PREFIXES = /^(?:\s*(?:Draft:|\[Draft\]|\(Draft\))\s*)+/i` 供 `stripDraftPrefix()` 一次剥离全部连续前导草稿标记，确保取消草稿后直接创建、切提交预览再创建、更改目标分支切回创建三条路径均保持标题、复选框、实际 `draft` 与可见状态一致，且仅填重复前缀时禁提交不污撤销。 | 完整 CI 网页回归 `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'`（含 `git-reference.test.cjs` 及全部 5 项 `*-smoke.cjs`）共 **380/380 全通过**（0 失败，0 跳过）；无 BOM UTF-8 与 `git diff --check` 通过；临时产物均位于 `target/webui-validation/` | 本轮仅改 `webui/graph-viewer.css`、`webui/pull-request-view.js`（仅 `stripDraftPrefix`）与 `webui/tests/pull-requests-smoke.cjs`，未改动 `webui/pull-requests.js`（T1.1）及详情审核/历史/文档路径（T1.4），工作区既有用户文件保持未动 |

## 5. 审核、补证、复议与升级修复登记

2026-12-14 首审任务 [M1 Round 1 independent review by A (Codex xhigh)](t3-thread://v2/fb6af18b-d395-4400-867b-9609ad6cc3bf/thread:delegated-task:command%3Amcp%3A485773c8-fff8-4d49-8c2b-c2ecae7ddfbf%3Adelegate-task%3A77d11fb4-40f4-412a-835f-dc230f421d6f)，任务标识 `node:delegated-task:command%3Amcp%3A485773c8-fff8-4d49-8c2b-c2ecae7ddfbf%3Adelegate-task%3A77d11fb4-40f4-412a-835f-dc230f421d6f`。以下四行属同一 `review` 委派，驱动 `codex`，实例 `codex`，模型 `gpt-6.3-astra`，选项 `{"reasoningEffort":"xhigh"}`。

| 轮次 | 阶段 | 角色 | 任务标识 / 线程链接 | 实例与配置 | 目标范围与固定候选 | 去重键 | 交接依据与结果 |
|---|---|---|---|---|---|---|---|
| 1 | 整批首审 | A | 上述任务 | 同上 | T1.1 平台 | `(T1.1, 7497248ec64675ab04c58cb17595dc053f32be8f, 1)` | 平台契约通过，见下方独立证据 |
| 1 | 整批首审 | A | 上述任务 | 同上 | T1.2 工作台与入口 | `(T1.2, 156340373531ed8bbc55538d329bc312c2ba2685, 1)` | A1-01～04 |
| 1 | 整批首审 | A | 上述任务 | 同上 | T1.3 两步创建 | `(T1.3, d2a285e26cc5ac6868fab145fbbff2f153b2c063, 1)` | A1-02、03、05～07 |
| 1 | 整批首审 | A | 上述任务 | 同上 | T1.4 详情与整体衔接 | `(T1.4, cc45a426af71ec06b227f0b927b049f9eddeedb7, 1)` | A1-08、09，整批不关闭 |

### 2026-12-14 第 1 轮独立证据

- 按第 1～3 节、总纲及两份 `2.2.0` 规则核对 `main`，开发基线 `3e325e5d196e1c1f1ef7f25866358263071ced13`，交审台账 `8a5200eace43372dfe25b2d28fe1989ce5feee1f`。实测工作树的 `webui/` 与 `README.md` 等同整批业务候选 `cc45a426af71ec06b227f0b927b049f9eddeedb7`。原有 `command.md` 和未跟踪项隔离，初始暂存区为空。
- PowerShell 7.6.4、Node v25.1.0、本机 Chrome。核实目录真路径、测试写入与服务回环地址，`TEMP`、`TMP`、`TMPDIR` 指向仓库内 `target/webui-validation/`。在根目录运行 `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'`，374/374 通过，0 跳过，含真实 Git 对照、五项冒烟与 1366×768 实际滚轮到达合并区。`git diff --check 3e325e5...8a5200e`、12 个差异文件严格无 BOM UTF-8 检查通过。未涉及安装、打包、发布，未运行 Windows 安装升级验收。
- 将三个中间提交的 `webui/` 原始文件分别读入验证目录的独立子目录，从根目录用 `node --test --test-concurrency=3` 指定各副本下全部 `*.test.cjs` 及第 3 节各项要求的冒烟脚本。`7497248` 加 PR 冒烟 334/334，`1563403` 加 PR、浏览器、命令撤销及启动冒烟 371/371，`d2a285e` 加 PR 和命令撤销冒烟 348/348，均含真实 Git 对照，0 跳过。日志为验证目录下 `M1-A1-gate-<短 SHA>.log`。
- **T1.1** 核对 `sync()`、`reopenState()`、`dispatch()`、`eligibility()` 与 `normalizeAssignee()`。来源回退、重复同步及目标无关推进仍开放，真实合入与目标重建保留比较范围。缺失分支拒绝正式审核，空版本批准数为 0，旧版本拒绝且回滚。经办人默认、清空、非法值和权限验证通过，保留同源多目标与被依赖分支的自动删除保护。
- **整批衔接** 核查 `!N` 在平台、日志、撤销、列表、详情、横幅与合并提交中的使用，讨论号及检查号另计。P3 当前分支与多 MR 选择、历史复制、正常两步创建、S1 来源变化、S2 删源、P1 回退及关闭说明均有通过证据。独立 Chrome 探测复核跨身份和目标的标题、说明、经办人、审核人及合并选项，创建撤销和重置撤销均恢复，输入 `<b>MRtext</b>`、`<code>body</code>` 仅显示文字。普通手机视图测得宽差均为 0。创建预览和提交页均为 C4、C3，平台 `inspect()` 为 C3、C4，`rebase` 实际按原消息顺序生成 C2 → C5 → C6，终树含第二次改动。
- 额外探测在验证目录中从固定提交读取静态资源，本机 Chrome 通过离线页面操作模拟仓库。原始本地日志为 `M1-A1-tests.log`、`M1-A1-probes.log`、`M1-A1-extra.log`、`M1-A1-routes.log`、`M1-A1-bar.log`、`M1-A1-length.log`，均在 `target/webui-validation/`，不随台账提交。下列复现步骤不依赖这些临时文件。主会话按第 5 节核验意见后再结算审退，每个去重键至多计一次，本次 A 未改计数。

### 2026-12-14 主会话第 1 轮审退结算与阶段判定

- 已核对 A 提交台账 `df60ba069129df3685a0803329ff950cae564288` 中 9 条冻结意见均具备第 5 节要求的 6 项明细，并逐条对照固定候选源码与原验收独立核验（详见第 6 节），全部 9 条结论为 **已认同**（适用场景 B）。
- 按去重键结算第 1 轮主会话审退计数：`T1.1` 通过维持 `0 / 0 / 0`；`(T1.2, 156340373531ed8bbc55538d329bc312c2ba2685, 1)` 计为 `1 / 0 / 0`；`(T1.3, d2a285e26cc5ac6868fab145fbbff2f153b2c063, 1)` 计为 `1 / 0 / 0`；`(T1.4, cc45a426af71ec06b227f0b927b049f9eddeedb7, 1)` 计为 `1 / 0 / 0`。
- 阈值判定：三项待修复子任务均未达到 B1 升级阈值（3 次），进入**常规返修阶段**，由主会话按序 `T1.2 → T1.3 → T1.4` 逐项修复并验证提交，整批交独立 A 第 2 轮复验；不修改 `webui/pull-requests.js`（保持已通过的 `T1.1` 不受影响）。

### 2026-12-14 第 2 轮整批复验

独立 A 任务 [M1 Round 2 independent re-verification by A (Codex xhigh)](t3-thread://v2/fb6af18b-d395-4400-867b-9609ad6cc3bf/thread:delegated-task:command%3Amcp%3A14216dbb-be6b-4845-9362-97abc1237523%3Adelegate-task%3Am1-round2-review-a-codex-xhigh)，任务标识 `node:delegated-task:command%3Amcp%3A14216dbb-be6b-4845-9362-97abc1237523%3Adelegate-task%3Am1-round2-review-a-codex-xhigh`。本轮单独委派 `role=review`，驱动和实例均为 `codex`，模型 `gpt-6.3-astra`，选项 `{"reasoningEffort":"xhigh"}`，共用 `main` 工作树。按第 1～3 节、首审台账 `df60ba069129df3685a0803329ff950cae564288` 与交审台账 `b6bc00bf28bbaf6e74e8554359f46af9641aa833` 复验。开发基线 `3e325e5d196e1c1f1ef7f25866358263071ced13`，整批修复前 `cc45a426af71ec06b227f0b927b049f9eddeedb7`，修复后 `ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7`。

| 子任务 | 修复前固定候选 | 第 2 轮去重键（含复验候选） | 复验结果与证据 |
|---|---|---|---|
| T1.1 | `7497248ec64675ab04c58cb17595dc053f32be8f` | `(T1.1, 7497248ec64675ab04c58cb17595dc053f32be8f, 2)` | 未返修，仅核实影响，保留首审通过。平台文件在两轮整批尖端及本轮两项中间候选的 Git 对象均为 `918804a2537baffb21384dec440f9cc4a108e5d2`。 |
| T1.2 | `156340373531ed8bbc55538d329bc312c2ba2685` | `(T1.2, 1263516e683ac03bc7d50cbc2d1de35db07ec282, 2)` | 375/375。原四条均通过，P3 多目标按钮在手机端被裁，详见 A2-01。 |
| T1.3 | `d2a285e26cc5ac6868fab145fbbff2f153b2c063` | `(T1.3, 19d560c55654194dce22d4ec4e705d9d7f28805a, 2)` | 358/358。原单前缀用例通过，重复前缀仍可使预览改变实际创建状态，详见 A1-06。 |
| T1.4 | `cc45a426af71ec06b227f0b927b049f9eddeedb7` | `(T1.4, ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7, 2)` | 379/379。版本绑定、缺失与回退、审核历史去重、经办人、视图倒序与文档复核通过，见 A1-08、09。 |

**独立运行与证据范围**

- 已完整读取全局规范、两份 `2.2.0` 项目规范及活动台账。初始暂存区为空，工作树 `webui/`、`README.md` 与整批候选一致。核对逐项提交差异及 `cc45a42..ab3a5d8`，本轮业务仅改两个样式文件、`pull-request-view.js` 及 `pull-requests-smoke.cjs`，后者增加 429 行、未删断言。`git diff --check 3e325e5 b6bc00b` 通过，开发基线至交审的 12 个差异文件逐一严格校验无 BOM UTF-8，内容与交审提交一致。
- 在项目根目录使用 PowerShell 7.6.4、Node v25.1.0、Git 2.40.0.windows.1、Playwright 和 `GIT_PLAYGROUND_CHROMIUM=C:\Program Files\Google\Chrome\Application\chrome.exe`。核实真实路径、临时 Git 仓库、浏览器和回环服务配置，`TEMP`、`TMP`、`TMPDIR` 均指向 `D:\Dev\AiCode\Github-Operate\target\webui-validation`。运行 `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'`，379 项全通过，含真实 Git 对照、五项冒烟、1366×768 真实滚轮到达检查与合并区。
- 另从 Git 原始对象导出 `1263516`、`19d560c` 的 `webui/` 至验证目录下独立子目录。根目录运行 `node --test --test-concurrency=3`，分别指定对应副本的全部 `*.test.cjs` 和第 4 节各自列出的冒烟脚本，结果见上表。三次运行均 0 失败、0 跳过。日志为验证目录下 `M1-A2-tests.log`、`M1-A2-gate-1263516.log`、`M1-A2-gate-19d560c.log`。打包、安装升级、发布不在本次变更范围。
- 另以本机 Chrome 对照修复前后原始页面，模拟操作仅在离线页面中执行。结合平台单测核对 P1 重复同步、模拟器内通过其他路径合入与重建目标，S2 缺失分支禁批，S1 版本漂移拦截，经办人与合并权限隔离，同源多目标判重及删分支保护。跨身份、跨目标的草稿和创建撤销、重置撤销均保留，输入标签仅显示文本。普通手机填写、详情各页与列表的 `#pr-panel` 宽差均为 0。提交预览和详情显示 C4、C3，平台 `inspect()` 仍返回 C3、C4，模拟 `rebase` 生成 C2 → C5 → C6，消息及终树次序正确。对照证据在 `M1-A2-compare.log`、`M1-A2-edges.log`、`M1-A2-prefix.log`、`M1-A2-prefix-routes.log`，均为验证目录内临时产物，第 6 节提供独立复现步骤。
- **整批结论**　关闭 8 条首审意见，A1-06 未关闭，新增 A2-01 为原验收漏检。现有回归通过，额外复现仍违反第 1、3 节，未满足场景 A。A 不调整计数，交主会话逐条核验并按第 2 轮去重键结算。未涉及补证、复议或升级修复。

### 2026-12-14 主会话第 2 轮审退结算与阶段判定

- 已核对 A 提交台账 `ecfcd86194e51f42e23f3120b6b785855c89ae81` 中 `A1-06`（未关闭）与 `A2-01`（新增）均具备第 5 节全部 6 项明细，并对照源码与原验收逐条独立核验（详见第 6 节），两条意见结论均为 **已认同**（适用场景 B）。
- 按第 2 轮去重键结算主会话审退计数：`T1.1` 保留通过维持 `0 / 0 / 0`；`T1.4` 复验通过维持 `1 / 0 / 0`；`(T1.2, 1263516e683ac03bc7d50cbc2d1de35db07ec282, 2)` 计为 `2 / 0 / 0`；`(T1.3, 19d560c55654194dce22d4ec4e705d9d7f28805a, 2)` 计为 `2 / 0 / 0`。
- 阈值与影响判定：`T1.2` 与 `T1.3` 均未达到 B1 升级阈值（3 次），由主会话按序 `T1.2 → T1.3` 执行第 3 轮常规返修；本次返修仅涉及 `.repo-mr-banner*` 样式与创建页 `stripDraftPrefix()`，不改动 `webui/pull-requests.js`（`T1.1` 不受影响）与详情审核/历史/文档路径（`T1.4` 保持通过并在终验运行全量 380+ 网页回归确认零回归）。

### 2026-12-14 第 3 轮整批复验

独立 A 任务 [M1 Round 3 independent re-verification by A (Codex xhigh)](t3-thread://v2/fb6af18b-d395-4400-867b-9609ad6cc3bf/thread:delegated-task:command%3Amcp%3A2819dc20-ec60-4aea-ba13-4d18596865a2%3Adelegate-task%3Am1-round3-review-a-codex-xhigh)，任务标识 `node:delegated-task:command%3Amcp%3A2819dc20-ec60-4aea-ba13-4d18596865a2%3Adelegate-task%3Am1-round3-review-a-codex-xhigh`。本轮为新委派 `role=review`，驱动 `codex`，核对实例 `providerInstanceId=codex`、模型 `gpt-6.3-astra`、选项 `{"reasoningEffort":"xhigh"}`。沿用 `main` 工作树，已完整读取全局规范、两份 `2.2.0` 项目规范与唯一活动台账。

**交接依据**　开发基线 `3e325e5d196e1c1f1ef7f25866358263071ced13`，第 2 轮审核台账 `ecfcd86194e51f42e23f3120b6b785855c89ae81`，本轮交审及审核基线 `73323243cc01a8c8fe3796e7a8349aa57a7311b6`。整批业务从 `ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7` 到 `f4661e8c261f7a2c6452450c79c17a96580aeca0`。初始暂存区为空，工作树业务文件与候选一致。原有 `command.md` 和未跟踪项不在审核写入范围。

| 子任务 | 修复前固定候选 | 第 3 轮去重键（含复验候选） | 独立结论 |
|---|---|---|---|
| T1.2 | `1263516e683ac03bc7d50cbc2d1de35db07ec282` | `(T1.2, 3dedb1b036d4d56276e572e6cdb215126a3a4809, 3)` | 专项 379/379，整批与原始页面对照通过，关闭 A2-01。 |
| T1.3 | `19d560c55654194dce22d4ec4e705d9d7f28805a` | `(T1.3, f4661e8c261f7a2c6452450c79c17a96580aeca0, 3)` | 整批 380/380，三条创建路径及边界对照通过，关闭 A1-06。 |

**独立验证**

- 核对两项修复各自的提交和整批差异。`3dedb1b` 仅修改代码页横幅样式并新增 48 行冒烟断言及操作，`f4661e8` 仅修改创建页去前缀处理并新增 56 行冒烟操作及断言。两次均未删除原有测试。`git diff --check 3e325e5 7332324` 通过，12 个差异文件逐个核验严格无 BOM UTF-8 并比对交审内容。
- 从根目录执行，PowerShell 7.6.4、Node v25.1.0、Git 2.40.0.windows.1、Playwright 1.65.1，`GIT_PLAYGROUND_CHROMIUM=C:\Program Files\Google\Chrome\Application\chrome.exe`（Chrome 158.0.8127.108）。核实目录真路径、测试写入、临时 Git 仓库及回环服务，`TEMP`、`TMP`、`TMPDIR` 均指向 `D:\Dev\AiCode\Github-Operate\target\webui-validation`，副本测试自行创建的子目录仍位于此目录内。
- `node --test --test-concurrency=3 'webui/tests/*.test.cjs' 'webui/tests/*-smoke.cjs'` 在最终业务候选上 380/380 通过，覆盖 21 个单测文件和全部 5 个冒烟脚本，含真实 Git 对照、启动降级、回环服务、撤销、1366×768 真实滚轮及 390×844 布局。另从 Git 原始对象导出 `3dedb1b` 的 `webui/`，将第 4 节 T1.2 第 3 轮命令各路径加前缀 `target/webui-validation/M1-A3/3dedb1b/` 执行，379/379 通过。两次均 0 失败、0 跳过、0 取消。
- 从固定提交读取离线页面，独立用 Chrome 核验第 6 节两项复现与边界。验证目录下的 `M1-A3-tests.log`、`M1-A3/gate-3dedb1b.log`、`M1-A3/banner.log`、`M1-A3/draft.log`、`M1-A3/integration.log` 为本地临时证据，不随台账提交。
- **T1.1**　保留 `7497248ec64675ab04c58cb17595dc053f32be8f` 首审通过结论。`webui/pull-requests.js` 在 `ab3a5d8`、`3dedb1b`、`f4661e8` 的对象均为 `918804a2537baffb21384dec440f9cc4a108e5d2`。复核 `sync()`、`dispatch()`、`eligibility()`、`merge()` 与单测，覆盖回退再同步、真实合入判定、缺失版本禁批、版本校验、经办人权限和依赖分支保留。
- **T1.4**　保留 `ab3a5d88fc999b3dac26a20e5d6dcbf75e8cb1d7` 第 2 轮通过结论。详情、审核、历史与 README 未改。复核冒烟第 1309 行起的缺失、回退、来源与目标版本漂移、共同祖先提示和历史意见。额外在 390×844 从取消双前缀、同源两目标横幅进入 !1，C3 旧稿在 C4 被拒，重新批准后两轮意见在可见概览各一次。详情顺序 C4、C3，平台 `inspect()` 顺序 C3、C4。模拟变基重放为 C2 → C5 → C6，提交消息及终树正确，勾选自动删除后 !2 仍开放，来源仍在 C4。以上验证依据为页面实测与断言，练习内的模拟检查不计作项目测试。

**整批结论**　符合流程第 5 节场景 A。四项候选均有效通过，A1-01～09 与 A2-01 共 10 条冻结意见全部关闭，无新增阻断。按 T1.1 至 T1.4 顺序保留主会话 / B1 / B2 历史计数 `0/0/0`、`2/0/0`、`2/0/0`、`1/0/0`，本轮不计审退，未触发补证、复议或升级修复。按第 7 节先提交本计划，再由总纲引用该提交。未打包、安装升级、推送或发布。

## 6. 冻结意见、逐条核验与异议复验流水

> 首审、常规/专项复验与异议复议的冻结意见及逐条核验记录集中登记于此，仅独立审核方 A 可修正、撤回或关闭冻结意见。

以下 A1 编号保留 2026-12-14 第 1 轮首审原文和主会话核验记录，原文行号以 `cc45a42` 为准。各条标题下补记同日第 2 轮独立 A 复验结果，复验行号以 `ab3a5d8` 为准，另注中间候选。下述练习操作仅在离线模拟器执行，回归用例补入 `webui/tests/pull-requests-smoke.cjs`，保留原断言与第 3 节门禁。

### A1-01 · 已关闭

**第 2 轮复验**　`1563403` 和 `cc45a42` 补推后待办仍为 0。`1263516` 和整批的 `needsMyReview()` 按来源和共同祖先判断当前轮。冒烟第 793～837 行及独立对照确认 C3 要求修改后为 0，作者直接补推 C4 后为 1，列表有 !1 且原要求仍阻断合并，原审核人批准后回到 0。

1. **影响**　T1.2，指派审核人的待办列表与计数。
2. **依据**　T1.2 第 5 条要求按当前轮统计。要求修改后本轮不占待办，新来源提交需要原审核人复审，旧要求仍阻止合并。
3. **落点**　`webui/pull-request-view.js:649–670` 的 `needsMyReview()` → `renderList()`，`1563403` 第 542 行同样提前返回。冒烟第 765–790 行在推送前先批准，覆盖不到此分支。
4. **实测**　指派 `remote` 审核 `feature-order → dev`，C3 要求修改后计数为 0，作者直接补推 C4。`1563403` 与 `cc45a42` 均显示「开放 1、待我审核 0」，审核记录只有 C3 的要求修改，合并仍要求原审核人批准。预期 C4 尚未审核，待办应有 !1，计数 1。
5. **根因**　`changes` 无条件返回 `false`，把持续有效的合并阻断等同于审核人已看过后续版本。只有 `approve` 分支核对版本。
6. **修复边界**　只调整当前轮待办判断。补测要求修改 → 同版仍为 0 → 实际补推后列表和计数为 1 → 原人重新审核后为 0。不得解除历史要求、放宽合并门禁或引入 M2 复审功能。
- **主会话独立核验（2026-12-14）**：A1-01 待审筛选遗漏补推复审｜原验收为 T1.2 第 5 条“当前轮尚未完成批准或要求修改”，首轮判断遗漏了 `changes` 后作者直接补推新提交的场景｜核查 `webui/pull-request-view.js:649-661` 确认第 654 行 `if (review.decision === 'changes') return false;` 未比对 `review.head` 与 `review.mergeBase`，反查冒烟第 765-790 行确实在补推前先改成了 `approve`，无其他保护路径｜确属事实缺陷且阻断 P5 验收｜仅修改 `needsMyReview()` 对 `changes` 比较当前版本（要求存在有效 `head`/`mergeBase` 且有待合入提交，避免空提交回退误提醒），保留原合并门禁与 `inspect()` 单次缓存｜**已认同**，原实现未区分“当前轮已要求修改”与“新版补推待复审”。

### A1-02 · 已关闭

**第 2 轮复验**　原候选删除 `dev` 后会改投 `aaa`。`1263516` 的 `startCreateFor()` 已拦截旧终端按钮并明确回到列表，原表单重入由 `19d560c` 的 `renderCreate()` 补齐。分别删除来源、目标及两者后复测，整批旧入口均提示失效，重入比较步缺项为空且禁继续、禁提交，强制触发提交事件也未分配编号或改变撤销项。显式改选可继续，恢复 `dev` 可找回原稿。见冒烟第 838～861、1025～1069 行。

1. **影响**　T1.2 的终端直达目标，T1.3 的已选分支恢复与无效比较拦截。
2. **依据**　T1.2 第 4 条要求直达预填分支。T1.3 第 1～3 条要求按已选来源与目标组合填单，失效比较不能提交。
3. **落点**　`webui/pull-request-view.js:19–22,367–382,425–435,747–756,310–325`，`renderPushShortcut()` → `startCreateFor()` → `renderCreate()` → `options()`。`1563403` 对应第 266、330、641 行。
4. **实测**　从 `dev` 分别推送带独立提交的 `aaa` 和 `feature-order`，点终端「为 feature-order 创建合并请求（→ dev）」后关闭弹窗，在模拟器删除远程 `dev`。重新打开原表单或再点旧按钮均改成 `feature-order → aaa`。`1563403`、`d2a285e`、`cc45a42` 实测均可向 `aaa` 新建。预期提示原目标失效，需重新确认有效分支。
5. **根因**　直达只验证来源。选项缺失时自动选排序第一项并回写路由，提交检查拿到的是替换后的有效组合。
6. **修复边界**　T1.2 补旧入口目标删除回归，阻止误导至其他目标。T1.3 补填单时关闭再删分支、重入原表单回归，明确重新选择前不得分配编号、提交或污染撤销。保留有效组合的草稿和同源多目标能力。
- **主会话独立核验（2026-12-14）**：A1-02 目标删除后静默替换分支｜原验收为 T1.2 第 4 条与 T1.3 第 1–3 条，首轮仅校验了来源分支｜核查 `webui/pull-request-view.js:367-376` 仅校验 `remote.branches` 中存在 `source` 未校验 `target`；第 753–756 行经 `options()`（第 19–22 行）在 `value` 缺失时静默回退至排序首项 `rows[0][0]` 并直接写回 `route.target`，无拦截逻辑｜确属事实缺陷且会导致误向其他目标建 MR，必须阻断｜T1.2 在 `startCreateFor()` 同时校验 `source` 与 `target` 存在且不同（缺失目标返回列表并报明确错误）；T1.3 在 `renderCreate()` 检出已选来源/目标消失时退回 Step 1、以空占位项阻断继续与提交、不覆盖有效草稿｜**已认同**，原实现未处理目标分支被删后的路由恢复边界。

### A1-03 · 已关闭

**第 2 轮复验**　390×844 下沿用 56 字符来源与 125 字符标题。`1263516` 的终端宽差由 30 降至 0 px，`19d560c` 的填写步及重复比较步宽差分别由 36、174 降至 0 px，整批三处均为 0。按钮可操作，未缩减输入上限。见冒烟第 863～882、1140～1152、1186～1203 行。另见 A2-01 的多目标代码页按钮，属独立入口。

1. **影响**　T1.2 新增终端快捷按钮、T1.3 比较提示与填单路由在手机端溢出。
2. **依据**　第 1 节硬约束 5 及 T1.2、T1.3 手机验收要求 390×844 下横向宽差不超过 1 px。
3. **落点**　`webui/pull-requests.css:63–64,89,118,123–124`，对应 `webui/pull-request-view.js:430–434,795–819,833–837`。冒烟第 777、833 行仅量弹窗或短文本填单。
4. **实测**　390×844 下从 `dev` 推送有提交的 56 字符分支（`f` 后接 55 个 `x`）。`#terminal` 的 `scrollWidth - clientWidth` 从基线 0 到 `1563403` 和整批的 30 px（398−368）。进入填写步，`d2a285e` 与整批的 `#pr-panel` 为 36 px。创建 125 个 `t` 为标题的 MR 后再新建同组合，比较步为 174 px，普通 `feature-order` 也可复现。均应 ≤1 px。
5. **根因**　新增按钮、分支标记和重复提示的连续文本不能在可用宽度内断行。外层弹窗宽差为 0，无法证明内部滚动容器合格。
6. **修复边界**　T1.2 测量终端，T1.3 分别测量上述两步 `#pr-panel`，按合法长输入补浏览器回归，宽差 ≤1 px 且按钮与文本可读可用。不以剪裁或缩小合法输入上限规避。代码页旧横幅在基线已有同类溢出，未归入本次新增缺陷。
- **主会话独立核验（2026-12-14）**：A1-03 手机端长分支与长标题横向溢出｜原验收为第 1 节硬约束 5（`390×844` 横向溢出 `<= 1px`）｜核查 `webui/pull-requests.css:63-64,89,118,123-124`，`.terminal-mr-btn`、`.pr-ref`、`.pr-route-alert` 子文本及 `.pr-compose-route-text` 均缺少 `min-width: 0`、`max-width: 100%`、`overflow-wrap: anywhere` / `white-space: normal`，连续字母分支名与长标题无法折行；原冒烟仅测短文本｜确属事实缺陷并直接违反硬约束 5｜T1.2 修复终端快捷区样式并补 56 字符分支 `#terminal` 宽差回归；T1.3 修复 `.pr-ref` / `.pr-route-alert` / 路由卡片断行并补比较步与填写步 `#pr-panel` 长输入回归，不截断合法输入｜**已认同**，首轮 CSS 与冒烟未覆盖合法长连续输入。

### A1-04 · 已关闭

**第 2 轮复验**　390×844 下以 1200 个「修」作提交消息，`1563403` 和 `cc45a42` 的模拟栏高 976 px、两页可用高度均为 0。`1263516` 与整批模拟栏高约 101 px，两页各约 606 px。冒烟第 883～931 行验证完整撤销文本、关窗提示、打开 `hello.txt`、切换 MR 及撤销恢复分支并关闭弹窗。

1. **影响**　T1.2 顶部模拟栏能把代码区和 MR 工作区高度挤至 0。
2. **依据**　T1.2 第 2 条要求紧凑预览及可操作的下方工作区，`webui/commands.js:7` 允许 2000 字符以内的命令。
3. **落点**　`webui/app.js:90–95` 的 `readUndo()` → `webui/pull-request-view.js:631–634`，`webui/graph-viewer.css:63–64,82` 和 `webui/pull-requests.css:15–20,49–50`。
4. **实测**　390×844 下推送功能分支，再编辑、暂存，用 1200 个「修」作提交消息，模拟提交成功后打开代码仓库并切换 MR。基线代码区 707 px、MR 区 706 px。`1563403` 与整批的 `#repo-sim-bar` 高 976 px，`.repo-code-panel`、`#pr-panel` 各自激活时均为 0 px，无法使用。预期两区均能浏览和操作。
5. **根因**　整条命令写入不可收缩的顶栏，预览只换行、未限制高度，弹窗固定高度且隐藏溢出。
6. **修复边界**　约束模拟栏预览占高，保留可查的完整操作与关闭提示。补长命令打开两页、可见并能操作及撤销的浏览器回归，保留桌面真实滚轮，不修改命令历史与撤销数据。
- **主会话独立核验（2026-12-14）**：A1-04 长撤销预览挤占工作区至 0 高度｜原验收为 T1.2 第 2 条紧凑模拟栏与下方可操作工作区｜核查 `webui/graph-viewer.css:64,82` 与 `webui/pull-requests.css:49-50`，`.repository-browser` 固定视口高度并 `overflow: hidden`，`.repo-sim-bar` 为 `flex: none` 且 `.pr-undo-preview` 仅折行不限高，`app.js:91-95` 将完整命令直接写入预览，长提交消息必然把下方 `flex: 1; min-height: 0` 工作区压扁至 0｜确属严重布局缺陷，必须阻断｜在 T1.2 为 `.pr-undo-preview` 增加限高与内部纵向滚动（保留完整文本与 `title`），超长且会关窗时附加可见关闭提示，并为 `.repo-sim-bar` 增设最大视口占比保护；补 1200 字符提交后两页高度、可操作与撤销回归，保留桌面滚轮且不改撤销数据｜**已认同**，首轮未测 2000 字符边界命令在固定高度弹窗内的占高。

### A1-05 · 已关闭

**第 2 轮复验**　`d2a285e` 与 `cc45a42` 点击后只留隐藏旧标题。`19d560c` 和整批在当前页签调用 `openRequest()` 后实际重绘。比较步和填写步的重复、其他目标链接均可进入 !1 的可见概览，创建区隐藏，编号和撤销项不变。见冒烟第 1018～1022、1070～1111 行及额外填写步其他目标链接探测。

1. **影响**　T1.3 两步表单内的「查看合并请求 !N」和同源其他目标的「查看 !N」无法进入详情。
2. **依据**　T1.3 第 3 条和 P4 验收要求重复组合直达原 MR，其他目标有可用的原 MR 链接。
3. **落点**　`webui/pull-request-view.js:795–819` 的 `renderRouteAlert()` → `openRequest()`（385–399）→ `webui/repo-browser.js:440–444` 的 `open()`。冒烟第 878–879 行仅断言 `textContent()`。
4. **实测**　建 `feature-order → dev` 的 !1，从详情再新建，点击 `#pr-open-duplicate`。`d2a285e` 和整批均是比较页仍可见、`#pr-detail` 和 `#pr-request-title` 不可见，隐藏标题却仍含 `!1`。目标改 `main` 点其他目标链接、从旧终端入口进填写步点 `#pr-compose-open-duplicate` 也停在表单。预期立即显示 !1 的概览并隐藏新建页。
5. **根因**　只改内部选择后调用宿主 `open('pr')`，同页签且弹窗已开时直接返回，未触发 `onShow()` 或重绘。测试读到了上次隐藏的标题。
6. **修复边界**　保证同页签导航刷新可见内容，补两步重复及其他目标链接回归，断言目标编号、详情和概览可见、创建区隐藏、编号与撤销不变。保留代码页和终端跨页签跳转。
- **主会话独立核验（2026-12-14）**：A1-05 创建页原 MR 链接点击无效｜原验收为 T1.3 第 3 条重复直达与其他目标原 MR 链接可用｜核查 `webui/pull-request-view.js:385-399` 与 `webui/repo-browser.js:440-444`，当弹窗已打开且已在 `pr` 页签时，`host.open('pr')` 直接 `return` 不执行 `onShow()`/`update()`，导致创建页保持可见、详情页保持隐藏；复核冒烟第 878–879 行确未校验 `.isVisible()`，读到隐藏旧 DOM 造成假通过｜确属核心交互失效，必须阻断｜在同页签已激活时显式刷新 `update()` 并清错误反馈（同时保护独立弹窗与跨页签跳转），在 T1.3 补齐 Step 1 重复、Step 2 重复与同源其他目标链接的可见性及撤销不变回归｜**已认同**，原实现误以为 `host.open('pr')` 每次都会触发 `onShow()` 重绘。

### A1-06 · 已关闭

**第 3 轮复验**　按第 2 轮明细重做三条创建路径。`19d560c`、`ab3a5d8` 和 `3dedb1b` 均保留 `Draft: Order`，直接创建、切提交预览、切换目标再返回的 `request.draft` 依次为 `false/true/true`。`f4661e8` 的 `webui/pull-request-view.js:31–34,302–310,329–342,866–875,962–969` 在显式取消时剥离所有连续前导标记，重绘沿用改后标题，按钮和提交事件按同一规则判空。三次独立页面实测取消后和提交前均为 `Order`、未勾选，实际 `request.title="Order"`、`request.draft=false`、目标 `dev`，可见 `Order !1` 与「开放」。见 `webui/tests/pull-requests-smoke.cjs:1161–1242` 及第 5 节独立对照。

**边界**　单前缀、混合大小写及括号标记均通过，正文中间的 `Draft:` 保留。改投 `main` 可见未编辑的自动标题，另存标题与删分支选择后回 `dev` 不串稿，创建撤销后两个组合仍分别恢复。四种仅含标记的输入在回车和 `requestSubmit()` 下均未创建或改变撤销项，取消勾选后空标题仍禁提交。160 字符加前缀至 167 禁提交且不截断，取消后恢复可用，153 加前缀至 160 可创建草稿。

**第 2 轮复验**　单前缀原例已修复。合法的重复前缀仍使取消草稿后的实际创建状态随只读预览改变，沿用本条原通过标准。第 1 轮记录保留如下，本轮六项明细见本节末。

1. **影响**　T1.3 取消自动标题里的草稿标记后，切换预览会恢复勾选。
2. **依据**　T1.3 第 2、4 条要求按组合保存标题和草稿选择，`Draft:` 与复选框双向联动。
3. **落点**　`webui/pull-request-view.js:283–299,866–882`，草稿 `change` 与 `syncCreatePreview()` 的自动标题分支。
4. **实测**　唯一提交说明为 `Draft: Order`，进入填写步，取消草稿后为 `Order`、未勾选。切到提交预览，`d2a285e` 和整批均恢复为 `Draft: Order`、已勾选。预期保持用户刚选的就绪状态。
5. **根因**　复选框更新 `draft.title` 却没有记录用户已改动自动标题，重绘重新取提交消息，前缀再次覆盖用户选择。
6. **修复边界**　保留显式切换结果，补预览切换、返回原组合并创建的回归，验证标题和 `draft` 一致，保留未编辑组合的自动预填。
- **主会话独立核验（2026-12-14）**：A1-06 取消自动标题草稿标记后重绘回弹｜原验收为 T1.3 第 2、4 条草稿保存与 `Draft:` 双向联动｜核查 `webui/pull-request-view.js:292-299` 与 `867-873`，复选框 `change` 仅写 `draft.draft` 与 `draft.title` 而未置 `draft.titleTouched = true`，后续 `syncCreatePreview()` 重新从提交说明生成 `Draft: ...` 并使第 873 行 `DRAFT_PREFIX.test(...)` 再次勾选草稿｜确属状态回弹缺陷，必须阻断｜在 `draft` 复选框 `change` 时同步标记 `draft.titleTouched = true`，在 T1.3 补测 `Draft:` 提交说明取消草稿 → 切预览 → 切分支返回 → 实际创建回归，保留未编辑组合的自动预填｜**已认同**，首轮遗漏了“仅通过复选框而非输入框修改自动标题”的状态标记。

### A1-07 · 已关闭

**第 2 轮复验**　`d2a285e`、`cc45a42` 的 167 字符标题按回车会登记失败撤销。`19d560c` 与整批均保留全文、提示 167 超过 160，提交按钮禁用，回车及派发提交事件均未改变 MR 或撤销项。取消前缀后原 160 字符可用，153 字符加前缀恰好 160 并可创建草稿。见冒烟第 1153～1185 行。

1. **影响**　T1.3 勾选草稿后标题超过平台限制，失败提交进入撤销栈。
2. **依据**　T1.3 表单校验和草稿双向联动，`webui/pull-requests.js:355–356` 要求标题至多 160 字符。有效输入经新增联动后不应形成可提交的非法标题。
3. **落点**　`webui/pull-request-view.js:231,292–299,310–325,789–793` → `webui/app.js:458–467` 的平台调用和撤销登记。
4. **实测**　有效组合填入 160 个 `a`，勾选草稿并按 Enter。基线和 `1563403` 标题 160 字符、创建成功。`d2a285e` 和整批变成 167，按钮仍可用，点击或回车均报「标题不能为空，最多 160 个字符」，未创建却出现 `MR · 创建 PR` 撤销项。
5. **根因**　脚本加前缀不受输入框 `maxLength` 限制，按钮和提交只校验非空及比较状态。
6. **修复边界**　保留平台 160 字符上限、不默默截断用户标题。补 153 与 160 字符加前缀、取消前缀及按钮和回车回归。合法标题可创建，超限时提示且不调用平台、不新增撤销。
- **主会话独立核验（2026-12-14）**：A1-07 草稿前缀致标题超 160 字符并污染撤销栈｜原验收为 T1.3 表单校验、草稿联动及平台 160 字符契约｜核查 `webui/pull-request-view.js:295-296,316,792` 与 `webui/app.js:458-466`，JS 拼接 `'Draft: '` 绕过 `maxLength=160` 达到 167 字符，而 `syncCreateSubmitState()` 与 `submit` 仅判非空未校验 `trim().length <= 160`，导致调用平台失败并由 `runPlatformAction()` 记入 `MR · 创建 PR` 撤销项｜确属边界校验漏洞且破坏撤销栈干净性，必须阻断｜在 T1.3 保留用户完整标题不静默截断，增加 `#pr-create-title-error` 超限提示、超 160 字符时禁用提交并拦截 Enter（不调用平台、不记撤销），补 153/160 字符加/去前缀及按钮/回车回归｜**已认同**，首轮忽略了程序自动加前缀与 `maxLength` 边界的冲突。

### A1-08 · 已关闭

**第 2 轮复验**　`cc45a42` 中 C3 的 `FirstReviewR1` 在 C4 快捷批准后从可见概览消失。`ab3a5d8` 的 `renderDiscussion()` 区分当期和历史意见，复测快捷批准前后可见正文各 1 次。另在 C4 提交带正文的正式批准，`innerText` 中两轮正文各 1 次，历史区可见，有效批准 1/1。普通评论、行讨论与回复未重复。见冒烟第 1304～1346 行。

1. **影响**　T1.4 活动流去重后，同一审核人的早期正式意见在概览消失。
2. **依据**　T1.4 第 4 条要求整合审核意见、避免全文重复，第 2～3 条要求保留历史。每条有正文的已提交意见应可查一次。
3. **落点**　`webui/pull-requests.js:319–320` 的 `review` 事件 → `webui/pull-request-view.js:986–990,1301–1313,1604–1612` 的 `latestReviews()`、`renderDiscussion()` 和 `renderTimeline()`。冒烟第 945–948 行仅排除时间线重复。
4. **实测**　`remote` 对 C3 要求修改并写 `FirstReviewR1`，作者补推 C4，原人快捷批准。基线与 `1563403` 概览正文出现次数从 2 变 1，整批从 1 变 0。`request.reviews` 仍有两条，事件仅有「要求修改」「批准改动」。预期两次均为 1。
5. **根因**　时间线移除了所有正式审核正文，讨论区仅展示每人的最后一条正式审核，先前意见失去唯一展示位置。
6. **修复边界**　区分历史意见和当前有效结论，补同一审核人要求修改、补推、再批准的回归，断言各正文在可见概览恰一次、最新批准有效，保留普通评论、行讨论和回复去重，不改变权限和门禁。
- **主会话独立核验（2026-12-14）**：A1-08 活动流去重误隐早期正式审核正文｜原验收为 T1.4 第 4 条消除重复全文并保留历史｜核查 `webui/pull-requests.js:319-320` 与 `webui/pull-request-view.js:1304-1309`，时间线不再携带 `review.body`，而 `renderDiscussion()` 仅渲染 `latestReviews()`（每人最后一条），导致同一审核人先前轮次填写的正文在概览页完全不可见，即使 `request.reviews` 仍保存了完整历史｜确属去重过头引起的信息丢失回归，必须阻断｜仅修改 `webui/pull-request-view.js` 的 `renderDiscussion()`（不改动 `pull-requests.js`），在展示每人当前正式结论的同时，将 `request.reviews` 中非最新轮次的正式审核标注为「历史审核」独立渲染一次，补同一审核人多轮审核正文恰出现 1 次及评论/回复去重回归｜**已认同**，首轮去重未核对同一审核人提交多轮正式审核的覆盖场景。

### A1-09 · 已关闭

**第 2 轮复验**　`cc45a42` 在目标单独推进或快进时仅提示来源自身到自身。`ab3a5d8` 的 `buildReviewPanel()` 按实际变化字段提示，来源 C4 不变时可区分目标 C2 → C5 与目标、共同祖先同时 C2 → C3。旧正文保留，批准取消，直接提交被拒，审核记录为 0。来源 C4 → C5 的旧稿拦截与重新确认通过。见冒烟第 1248～1270、1347～1406 行。

1. **影响**　T1.4 仅目标或共同祖先改变时，S1 提示显示相同来源版本，未指明实际变化。
2. **依据**　T1.4 第 1 条明确要求来源或比较基线变化时清除旧结论、保留旧稿并明确提示版本变化。
3. **落点**　`webui/pull-request-view.js:1483–1506` 的 `buildReviewPanel()` 比较三元组，但 `#pr-review-stale` 只使用 `head`。冒烟第 925–943 行仅测来源推送。
4. **实测**　从 `dev` 的 C2 做 C3、C4，在 C4 审核面板填意见、选批准但不提交。作者在模拟器把 `dev` 快进到 C3 并推送。来源仍为 C4，`base` 和 `mergeBase` 从 C2 到 C3，提示却为「原审核草稿基于 C4，当前已更新至 C4」。仅目标独立前进也复现。实测结论已清、直接提交被拒，预期同时明确指出变动的目标或比较基线。
5. **根因**　失效判定涵盖三字段，提示文字仅格式化来源字段，来源未变时两端相同。
6. **修复边界**　按实际差异说明目标或基线变化，补来源不变、目标前进和共同祖先前进回归，确认提示可辨、保留正文、结论清空、旧稿直交仍被拒。无需调整平台版本校验。
- **主会话独立核验（2026-12-14）**：A1-09 比较基线变化时过期提示文案错误｜原验收为 T1.4 第 1 条来源或比较基线变化时明确提示版本变化｜核查 `webui/pull-request-view.js:1490,1503` 与 `webui/pull-requests.js:249-256`，判定与平台拦截均覆盖 `(head, base, mergeBase)` 三元组，但第 1503 行硬编码输出 `savedVersion.head` 与 `request.head`，导致仅 `base` 或 `mergeBase` 推进时出现“基于 C4，当前已更新至 C4”的自相矛盾提示｜确属事实缺陷，违反 T1.4 第 1 条明确提示要求，必须阻断｜在 `buildReviewPanel()` 按实际发生变化的字段动态拼接来源、目标及比较基线（共同祖先）前后版本，补来源不变下目标独立推进与目标快进致共同祖先前进两类回归，不改动平台版本校验｜**已认同**，首轮文案拼接只考虑了来源推进分支。

### 2026-12-14 第 2 轮阻断明细

下列明细保留第 2 轮冻结原文及主会话核验记录。第 3 轮结果见各条标题和复验段落。

#### A1-06 · 已关闭

**第 3 轮复验**　原意见在第 2 轮未关闭并已认同。本轮三条路径和边界结果见上方 A1-06，仍按同一编号计一条。

1. **影响**　T1.3 自动标题、草稿开关、预览重绘及实际创建。用户已经取消草稿，只读操作仍能改变 MR 是否送审。
2. **依据**　第 3 节 T1.3 第 2、4 条及 A1-06 第 6 项要求保存显式选择，切换预览、返回原分支组合和创建时标题与 `draft` 一致。重复 `Draft:` 的提交说明是合法输入。
3. **落点**　`19d560c` 与 `ab3a5d8` 的 `webui/pull-request-view.js:31–32,300–308,338–342,959–967`。复选框 `change` 调用 `stripDraftPrefix()`，`syncCreatePreview()` 根据剩余标题重设复选框，`submit` 读取 `this.draft.checked`。`webui/tests/pull-requests-smoke.cjs:1113–1139` 只测单前缀。
4. **实测与预期**　在离线页面从 `dev` 新建 `feature-order`，改 `hello.txt`、暂存，以 `Draft: Draft: Order` 为唯一提交说明并推送。点终端快捷按钮，取消「标记为草稿」。在独立新页面分别重做上述步骤，随后直接创建、先点「提交（1）」再创建、先「更改分支」将目标从 `dev` 切到 `main` 再回 `dev` 并继续创建。`19d560c` 与 `ab3a5d8` 三次均显示 `Draft: Order !1`，状态却分别为开放、草稿、草稿，实际 `draft` 为 `false/true/true`。预期三条路径均保留取消结果、标题与就绪状态一致。单前缀 `Draft: Order` 对照已能创建就绪的 `Order !1`。
5. **根因及上轮偏差**　`d2a285e`、`cc45a42` 重绘会重新取原提交说明并恢复勾选。`19d560c` 在切换时设置 `titleTouched=true`，阻止了重新取标题，但只去掉一次前缀。取消后标题仍为 `Draft: Order`、勾选为假，重绘时 `Boolean(draft.draft) || DRAFT_PREFIX.test(this.title.value)` 又把勾选变为真。`ab3a5d8` 未改此路径。
6. **最小边界与通过标准**　仅调整创建时标题和草稿状态的联动，保证显式取消后连续标记不触发再次勾选，保留实际标题正文。补上三条路径的浏览器回归，断言复选框、实际 `request.title`、`request.draft` 和可见状态一致。保留单前缀、去掉前缀后空标题禁提交、160 字符限制、未手改标题的自动预填与跨组合隔离。无需改平台权限或详情审核流程。
- **主会话第 2 轮独立核验（2026-12-14）**：A1-06 连续草稿前缀致取消草稿后重绘回弹｜原验收为 T1.3 第 2、4 条草稿持久化与双向联动｜核查 `webui/pull-request-view.js:31-32` 与 `966`，`DRAFT_PREFIX` 无重复量词，`stripDraftPrefix('Draft: Draft: Order')` 仅剥离一层返回 `'Draft: Order'`，使第 966 行 `DRAFT_PREFIX.test(...)` 在预览重绘或重入分支时重新勾选草稿，且三条路径出现 `draft: false/true/true` 分裂；核查全部 5 处引用均位于 T1.3 创建表单内｜确属事实缺陷并直接破坏显式取消一致性，必须阻断｜将 `stripDraftPrefix()` 改为循环/重复量词剥离全部前导草稿标记（`^(?:\s*(?:Draft:|\[Draft\]|\(Draft\))\s*)+`），补三条路径及纯重复前缀空标题禁提交回归，不触及平台文件或 T1.4｜**已认同**，第 2 轮修复仅考虑单层前缀，漏掉合法重复前缀。

#### A2-01 · 已关闭

**第 3 轮复验**　`webui/graph-viewer.css:93–97` 约束横幅、文案、操作组及按钮的可用宽度，按钮可在长目标内换行。沿用下方 56 字符目标在 390×844 复现，`1263516` 和 `ab3a5d8` 的横幅与代码区均为 `412/372`，按钮右侧越界 39.97 px。`3dedb1b` 和 `f4661e8` 两处均为 `372/372`，按钮宽 344 px、换两行、右侧余 14 px。独立测量每行文字矩形均在按钮与代码区内，逐一点击可见 `Order !1`、`Second !2` 对应概览。冒烟 `webui/tests/pull-requests-smoke.cjs:933–979` 按相反顺序跳转也通过。整批另测短目标 `target-a`、60 个 `W` 的上限目标及 1366×768 原例，双容器宽差均 0 px，两个入口均有效。保留分支长度、同源多目标和自动删除保护。

1. **影响**　T1.2 的 P3 代码页同源多目标 MR 选择。新增按钮右端被裁，不能完整辨认目标。
2. **依据**　第 1 节硬约束 5 及第 3 节 T1.2 第 3 条与手机验收。390×844 各视图横向宽差须 ≤1 px，多条开放 MR 须展示目标及对应 `!N` 可选入口。`webui/simulator.js:138–140` 允许 60 字符以内的合法分支名。按流程第 5 节登记为可复现的核心验收漏检。
3. **落点**　`webui/pull-request-view.js:507–522` 的 `renderCodeBanner()` 多条分支（`1263516` 第 483～498 行）→ `.repo-mr-banner-actions` → `.button.quiet.small`。`webui/graph-viewer.css:92–95,208` 及 `webui/styles.css:233–243` 决定宽度和裁剪。`webui/tests/pull-requests-smoke.cjs:735–747` 只用 `dev/main`，第 863～881 行的长分支仅测终端。
4. **实测与预期**　390×844 离线页面，从 `dev` 建目标分支（`f` 后接 55 个 `x`），不加提交直接推送。再从 `dev` 建 `feature-order`，改 `hello.txt`、暂存、提交并推送。先建 `feature-order → dev`，标题 `Order`，再建 `feature-order → 长目标`，标题 `Second`。从 !2 点击「浏览分支代码」，确认选中 `branch:feature-order`。`#repo-mr-banner` 和 `.repo-code-panel` 的 `scrollWidth/clientWidth` 在 `3e325e5` 均为 `372/372`，在 `1563403`、`cc45a42`、`1263516`、`ab3a5d8` 均为 `412/372`，超出 40 px。!2 按钮宽约 398 px，右边缘超出代码区约 40 px。外层弹窗仍为 `372/372`，点击可见部分可打开 !2。短目标 `target-a` 对照宽差为 0。预期完整显示目标与编号，两处宽差均 ≤1 px。
5. **根因及上轮偏差**　开发基线只有单个查看入口。`1563403` 新增按目标逐一列出的操作组，容器能在按钮之间折行，单个按钮仍应用 `.button` 的 `white-space: nowrap`，长目标撑开操作组，代码区 `overflow: hidden` 裁掉超出部分。`1263516` 为 A1-03 修了终端按钮，`19d560c` 修了创建页路由及 `.pr-ref`，都未覆盖这个独立的代码页按钮。该漏检从首轮起存在，区别于 A1-03 已修三处及下述基线长标题问题。
6. **最小边界与通过标准**　限于 P3 操作组与按钮适配，允许长目标在可用宽度内换行。补同源双目标手机冒烟，测量上述两个内部容器，断言宽差 ≤1 px、两个按钮文字完整且各能跳至对应的可见详情。保留同源多目标与自动删分支保护，不截断目标、不降低合法长度上限，不靠隐藏溢出通过。
- **主会话第 2 轮独立核验（2026-12-14）**：A2-01 P3 多目标横幅按钮在 390px 溢出被裁｜原验收为第 1 节硬约束 5 及 T1.2 第 3 条多 MR 入口｜核查 `webui/pull-request-view.js:507-522`、`webui/graph-viewer.css:93-95` 与 `webui/styles.css:233-243`，新增多目标 `.repo-mr-banner-actions` 按钮沿用全局 `.button` 的 `white-space: nowrap` 且缺 `max-width: 100%` / `overflow-wrap: anywhere`，56 字符目标分支名撑破横幅并被 `.repo-code-panel` 裁剪（基线同场景 372/372 无此按钮）｜确属本任务引入的响应式溢出缺陷，必须阻断｜在 `webui/graph-viewer.css` 为 `.repo-mr-banner`、`.repo-mr-banner-copy`、`.repo-mr-banner-actions` 及 `.repo-mr-banner-actions .button` 补齐 `min-width: 0`、`max-width: 100%`、`white-space: normal` 与 `overflow-wrap: anywhere`，补 390px 同源双目标双容器宽差与双按钮跳转回归｜**已认同**，第 2 轮返修漏查了代码页多目标横幅按钮样式。

**非阻断基线限制**　另以单条 MR、普通来源、125 个 `t` 作标题进入代码页，`3e325e5` 和 `ab3a5d8` 的单条横幅均为 `543/372`，宽差 171 px。此为既有标题问题，未列入 A2-01，未另建任务。

**第 3 轮复测及非阻断观察**

- 原单条长标题例在 `3e325e5`、`ab3a5d8` 复现，`f4661e8` 实测横幅和代码区均为 `372/372`，标题换行完整，按钮可达详情。共享文案样式已覆盖此例，无需另立任务。
- 若创建时保留 `Draft: Draft: Order` 并以草稿提交，之后才从详情点击「准备好审核」，`19d560c`、`ab3a5d8` 和 `f4661e8` 均显示 `Draft: Order !1` 和「开放」，实际 `draft=false`，其他身份可批准。`webui/pull-request-view.js:1013` 调用 `webui/pull-requests.js:295–301`，该动作只去掉一层标记，单前缀对照显示 `Order !1`。此处没有创建表单重绘或送审状态分裂，未推翻 T1.3 第 4 条的复选框联动验收，本轮未改该路径。仅记录显示差异，不新增冻结意见或任务。
