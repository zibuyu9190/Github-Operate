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
- **当前授权状态**：用户于 2026-12-14 明确授权按 `docs/agents-workflow.md`（`2.2.0`）实施 `M1`（开发 → 验证 → 独立 A 审核与必要返修直至 `M1` 关闭）。第 1 轮整批审核的证据与冻结意见见第 5、6 节。A 提交台账并停写后由主会话逐条独立核验。
- **专项硬约束**：
  1. **严禁制造不可验证的中间状态**：每个子任务须在自身范围内同步维护对应测试，保证每个业务候选提交均通过对应单元与浏览器冒烟门禁。
  2. **保护 `inspect().commits` 正序契约**：`webui/pull-requests.js` 中 `merge()` 的 `rebase` 重放依赖 `inspect().commits` 按提交顺序从旧到新遍历；提交倒序仅能在视图层（`webui/pull-request-view.js`）渲染时反转。
  3. **保留 `(source, target)` 判重与安全删分支语义**：不得按原 P6 封死同源不同目标 MR，须保留现有多 MR 依赖下跳过自动删除远程来源分支的测试语义。
  4. **验证目录隔离**：执行测试前确保 `TEMP`/`TMP`/`TMPDIR` 指向项目内 `target/webui-validation/`，不写入项目外路径；不覆盖、不暂存用户原有 `command.md` 及其他无关未跟踪文件。
  5. **UI 布局与响应式底线**：桌面端 `1366×768` 必须支持真实鼠标滚轮到达关键操作与合并区，手机端 `390×844` 所有视图横向溢出 `<= 1px`；文本全部通过 `textContent` 渲染。

## 2. 计划清单表

| 子任务 | 名称 | 状态 | 执行方与阶段 | 前置依赖 | 固定业务候选 SHA | 审退计数（主会话 / B1 / B2） | 升级阶段 |
|---|---|---|---|---|---|---|---|
| T1.1 | 平台状态机核心缺陷修复与契约加固（P1、S2、S1 契约、Assignee） | ✅ 已完成 | 独立 A · 首审通过，见第 5 节 | 无 | `7497248ec64675ab04c58cb17595dc053f32be8f` | 0 / 0 / 0 | 常规 |
| T1.2 | 工作台模拟栏瘦身、`!N` 全栈统一与入口/列表引导修复（P3、P5、推送直达） | 🛠️ 待修复 | 独立 A · 首审 A1-01～04 | T1.1 | `156340373531ed8bbc55538d329bc312c2ba2685` | 0 / 0 / 0 | 常规 |
| T1.3 | 新建 MR 两步流程、跨分支草稿隔离与表单校验（P2、P4、自动标题与草稿联动） | 🛠️ 待修复 | 独立 A · 首审 A1-02、03、05～07 | T1.2 | `d2a285e26cc5ac6868fab145fbbff2f153b2c063` | 0 / 0 / 0 | 常规 |
| T1.4 | 详情页版本绑定审核、缺失/回退态闭环、活动流去重、视图提交倒序与文档同步 | 🛠️ 待修复 | 独立 A · 首审 A1-08、09 | T1.3 | `cc45a426af71ec06b227f0b927b049f9eddeedb7` | 0 / 0 / 0 | 常规 |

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

## 6. 冻结意见、逐条核验与异议复验流水

> 首审、常规/专项复验与异议复议的冻结意见及逐条核验记录集中登记于此，仅独立审核方 A 可修正、撤回或关闭冻结意见。

以下为 2026-12-14 第 1 轮首审，均无上轮返修。行号以 `cc45a42` 为准，另注中间候选供对照。下述练习操作仅在离线模拟器执行，回归用例补入 `webui/tests/pull-requests-smoke.cjs`，保留原断言与第 3 节门禁。

### A1-01 · 待确认

1. **影响**　T1.2，指派审核人的待办列表与计数。
2. **依据**　T1.2 第 5 条要求按当前轮统计。要求修改后本轮不占待办，新来源提交需要原审核人复审，旧要求仍阻止合并。
3. **落点**　`webui/pull-request-view.js:649–670` 的 `needsMyReview()` → `renderList()`，`1563403` 第 542 行同样提前返回。冒烟第 765–790 行在推送前先批准，覆盖不到此分支。
4. **实测**　指派 `remote` 审核 `feature-order → dev`，C3 要求修改后计数为 0，作者直接补推 C4。`1563403` 与 `cc45a42` 均显示「开放 1、待我审核 0」，审核记录只有 C3 的要求修改，合并仍要求原审核人批准。预期 C4 尚未审核，待办应有 !1，计数 1。
5. **根因**　`changes` 无条件返回 `false`，把持续有效的合并阻断等同于审核人已看过后续版本。只有 `approve` 分支核对版本。
6. **修复边界**　只调整当前轮待办判断。补测要求修改 → 同版仍为 0 → 实际补推后列表和计数为 1 → 原人重新审核后为 0。不得解除历史要求、放宽合并门禁或引入 M2 复审功能。

### A1-02 · 待确认

1. **影响**　T1.2 的终端直达目标，T1.3 的已选分支恢复与无效比较拦截。
2. **依据**　T1.2 第 4 条要求直达预填分支。T1.3 第 1～3 条要求按已选来源与目标组合填单，失效比较不能提交。
3. **落点**　`webui/pull-request-view.js:19–22,367–382,425–435,747–756,310–325`，`renderPushShortcut()` → `startCreateFor()` → `renderCreate()` → `options()`。`1563403` 对应第 266、330、641 行。
4. **实测**　从 `dev` 分别推送带独立提交的 `aaa` 和 `feature-order`，点终端「为 feature-order 创建合并请求（→ dev）」后关闭弹窗，在模拟器删除远程 `dev`。重新打开原表单或再点旧按钮均改成 `feature-order → aaa`。`1563403`、`d2a285e`、`cc45a42` 实测均可向 `aaa` 新建。预期提示原目标失效，需重新确认有效分支。
5. **根因**　直达只验证来源。选项缺失时自动选排序第一项并回写路由，提交检查拿到的是替换后的有效组合。
6. **修复边界**　T1.2 补旧入口目标删除回归，阻止误导至其他目标。T1.3 补填单时关闭再删分支、重入原表单回归，明确重新选择前不得分配编号、提交或污染撤销。保留有效组合的草稿和同源多目标能力。

### A1-03 · 待确认

1. **影响**　T1.2 新增终端快捷按钮、T1.3 比较提示与填单路由在手机端溢出。
2. **依据**　第 1 节硬约束 5 及 T1.2、T1.3 手机验收要求 390×844 下横向宽差不超过 1 px。
3. **落点**　`webui/pull-requests.css:63–64,89,118,123–124`，对应 `webui/pull-request-view.js:430–434,795–819,833–837`。冒烟第 777、833 行仅量弹窗或短文本填单。
4. **实测**　390×844 下从 `dev` 推送有提交的 56 字符分支（`f` 后接 55 个 `x`）。`#terminal` 的 `scrollWidth - clientWidth` 从基线 0 到 `1563403` 和整批的 30 px（398−368）。进入填写步，`d2a285e` 与整批的 `#pr-panel` 为 36 px。创建 125 个 `t` 为标题的 MR 后再新建同组合，比较步为 174 px，普通 `feature-order` 也可复现。均应 ≤1 px。
5. **根因**　新增按钮、分支标记和重复提示的连续文本不能在可用宽度内断行。外层弹窗宽差为 0，无法证明内部滚动容器合格。
6. **修复边界**　T1.2 测量终端，T1.3 分别测量上述两步 `#pr-panel`，按合法长输入补浏览器回归，宽差 ≤1 px 且按钮与文本可读可用。不以剪裁或缩小合法输入上限规避。代码页旧横幅在基线已有同类溢出，未归入本次新增缺陷。

### A1-04 · 待确认

1. **影响**　T1.2 顶部模拟栏能把代码区和 MR 工作区高度挤至 0。
2. **依据**　T1.2 第 2 条要求紧凑预览及可操作的下方工作区，`webui/commands.js:7` 允许 2000 字符以内的命令。
3. **落点**　`webui/app.js:90–95` 的 `readUndo()` → `webui/pull-request-view.js:631–634`，`webui/graph-viewer.css:63–64,82` 和 `webui/pull-requests.css:15–20,49–50`。
4. **实测**　390×844 下推送功能分支，再编辑、暂存，用 1200 个「修」作提交消息，模拟提交成功后打开代码仓库并切换 MR。基线代码区 707 px、MR 区 706 px。`1563403` 与整批的 `#repo-sim-bar` 高 976 px，`.repo-code-panel`、`#pr-panel` 各自激活时均为 0 px，无法使用。预期两区均能浏览和操作。
5. **根因**　整条命令写入不可收缩的顶栏，预览只换行、未限制高度，弹窗固定高度且隐藏溢出。
6. **修复边界**　约束模拟栏预览占高，保留可查的完整操作与关闭提示。补长命令打开两页、可见并能操作及撤销的浏览器回归，保留桌面真实滚轮，不修改命令历史与撤销数据。

### A1-05 · 待确认

1. **影响**　T1.3 两步表单内的「查看合并请求 !N」和同源其他目标的「查看 !N」无法进入详情。
2. **依据**　T1.3 第 3 条和 P4 验收要求重复组合直达原 MR，其他目标有可用的原 MR 链接。
3. **落点**　`webui/pull-request-view.js:795–819` 的 `renderRouteAlert()` → `openRequest()`（385–399）→ `webui/repo-browser.js:440–444` 的 `open()`。冒烟第 878–879 行仅断言 `textContent()`。
4. **实测**　建 `feature-order → dev` 的 !1，从详情再新建，点击 `#pr-open-duplicate`。`d2a285e` 和整批均是比较页仍可见、`#pr-detail` 和 `#pr-request-title` 不可见，隐藏标题却仍含 `!1`。目标改 `main` 点其他目标链接、从旧终端入口进填写步点 `#pr-compose-open-duplicate` 也停在表单。预期立即显示 !1 的概览并隐藏新建页。
5. **根因**　只改内部选择后调用宿主 `open('pr')`，同页签且弹窗已开时直接返回，未触发 `onShow()` 或重绘。测试读到了上次隐藏的标题。
6. **修复边界**　保证同页签导航刷新可见内容，补两步重复及其他目标链接回归，断言目标编号、详情和概览可见、创建区隐藏、编号与撤销不变。保留代码页和终端跨页签跳转。

### A1-06 · 待确认

1. **影响**　T1.3 取消自动标题里的草稿标记后，切换预览会恢复勾选。
2. **依据**　T1.3 第 2、4 条要求按组合保存标题和草稿选择，`Draft:` 与复选框双向联动。
3. **落点**　`webui/pull-request-view.js:283–299,866–882`，草稿 `change` 与 `syncCreatePreview()` 的自动标题分支。
4. **实测**　唯一提交说明为 `Draft: Order`，进入填写步，取消草稿后为 `Order`、未勾选。切到提交预览，`d2a285e` 和整批均恢复为 `Draft: Order`、已勾选。预期保持用户刚选的就绪状态。
5. **根因**　复选框更新 `draft.title` 却没有记录用户已改动自动标题，重绘重新取提交消息，前缀再次覆盖用户选择。
6. **修复边界**　保留显式切换结果，补预览切换、返回原组合并创建的回归，验证标题和 `draft` 一致，保留未编辑组合的自动预填。

### A1-07 · 待确认

1. **影响**　T1.3 勾选草稿后标题超过平台限制，失败提交进入撤销栈。
2. **依据**　T1.3 表单校验和草稿双向联动，`webui/pull-requests.js:355–356` 要求标题至多 160 字符。有效输入经新增联动后不应形成可提交的非法标题。
3. **落点**　`webui/pull-request-view.js:231,292–299,310–325,789–793` → `webui/app.js:458–467` 的平台调用和撤销登记。
4. **实测**　有效组合填入 160 个 `a`，勾选草稿并按 Enter。基线和 `1563403` 标题 160 字符、创建成功。`d2a285e` 和整批变成 167，按钮仍可用，点击或回车均报「标题不能为空，最多 160 个字符」，未创建却出现 `MR · 创建 PR` 撤销项。
5. **根因**　脚本加前缀不受输入框 `maxLength` 限制，按钮和提交只校验非空及比较状态。
6. **修复边界**　保留平台 160 字符上限、不默默截断用户标题。补 153 与 160 字符加前缀、取消前缀及按钮和回车回归。合法标题可创建，超限时提示且不调用平台、不新增撤销。

### A1-08 · 待确认

1. **影响**　T1.4 活动流去重后，同一审核人的早期正式意见在概览消失。
2. **依据**　T1.4 第 4 条要求整合审核意见、避免全文重复，第 2～3 条要求保留历史。每条有正文的已提交意见应可查一次。
3. **落点**　`webui/pull-requests.js:319–320` 的 `review` 事件 → `webui/pull-request-view.js:986–990,1301–1313,1604–1612` 的 `latestReviews()`、`renderDiscussion()` 和 `renderTimeline()`。冒烟第 945–948 行仅排除时间线重复。
4. **实测**　`remote` 对 C3 要求修改并写 `FirstReviewR1`，作者补推 C4，原人快捷批准。基线与 `1563403` 概览正文出现次数从 2 变 1，整批从 1 变 0。`request.reviews` 仍有两条，事件仅有「要求修改」「批准改动」。预期两次均为 1。
5. **根因**　时间线移除了所有正式审核正文，讨论区仅展示每人的最后一条正式审核，先前意见失去唯一展示位置。
6. **修复边界**　区分历史意见和当前有效结论，补同一审核人要求修改、补推、再批准的回归，断言各正文在可见概览恰一次、最新批准有效，保留普通评论、行讨论和回复去重，不改变权限和门禁。

### A1-09 · 待确认

1. **影响**　T1.4 仅目标或共同祖先改变时，S1 提示显示相同来源版本，未指明实际变化。
2. **依据**　T1.4 第 1 条明确要求来源或比较基线变化时清除旧结论、保留旧稿并明确提示版本变化。
3. **落点**　`webui/pull-request-view.js:1483–1506` 的 `buildReviewPanel()` 比较三元组，但 `#pr-review-stale` 只使用 `head`。冒烟第 925–943 行仅测来源推送。
4. **实测**　从 `dev` 的 C2 做 C3、C4，在 C4 审核面板填意见、选批准但不提交。作者在模拟器把 `dev` 快进到 C3 并推送。来源仍为 C4，`base` 和 `mergeBase` 从 C2 到 C3，提示却为「原审核草稿基于 C4，当前已更新至 C4」。仅目标独立前进也复现。实测结论已清、直接提交被拒，预期同时明确指出变动的目标或比较基线。
5. **根因**　失效判定涵盖三字段，提示文字仅格式化来源字段，来源未变时两端相同。
6. **修复边界**　按实际差异说明目标或基线变化，补来源不变、目标前进和共同祖先前进回归，确认提示可辨、保留正文、结论清空、旧稿直交仍被拒。无需调整平台版本校验。
